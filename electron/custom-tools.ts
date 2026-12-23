import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { withDeskToolEnv, withoutWorkhorsePrivateEnv } from "./desk-path";
import { groupSpawnOptions, stopProcessGroup, trackProcessGroup } from "./process-registry";
import { permissionPolicyAnswer, looksLikeWriteTool, autoAllowPermission, type PermissionAnswer } from "../src/lib/permissions";
import { judgeComputerTool } from "../src/lib/computer-seat";
import type { ComputerSeat } from "../src/lib/computer-seat";
import { runComputerAction, shellGuiBlock, type ComputerIo } from "./computer-host";
import {
  deskRoleOf,
  toolsForDeskRole,
  workerOmittedToolError,
  type DeskRole,
} from "../src/lib/subagents";
import type { ChatImage, ModelInputCapabilities, PermissionGrant, PermissionMode, SandboxProfile } from "../src/lib/types";
import type { CustomHttpTool } from "./custom-http";
import { handleWorkhorseRpc } from "./workhorse-mcp";
import { CHROME_DESK_TOOLS, classifyChromeTool } from "../src/lib/browser-access";
import { captureRewindFile } from "./rewind-files";
import { attachedChromeTools } from "./chrome-host";
import { extractAudioClip, extractVideoFrames, formatMediaSummary, probeMediaFile } from "./media-bridge";
import { rasterExtension, readImageFileText, readRasterBatch } from "./image-text";
import { perceiveMedia } from "./media-sense";

export type CustomToolUse = {
  id: string;
  name: string;
  input: Record<string, unknown>;
};

export type CustomToolResult = {
  id: string;
  name: string;
  content: string;
  isError?: boolean;
  images?: ChatImage[];
};

export const MAX_CUSTOM_TOOL_RESULT_CHARS = 64_000;

/*
 * A cut measured in UTF-16 units can land between the two halves of an emoji
 * and leave one half behind. JSON carries it as a lone \ud83c escape, and a
 * host that requires well-formed text rejects the whole request — then every
 * later request in the turn, since the transcript still holds it.
 */
function highSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function lowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** At most `max` units from the start, never ending on half a character. */
export function headWithoutSplit(text: string, max: number): string {
  if (max <= 0) return "";
  if (text.length <= max) return text;
  return text.slice(0, highSurrogate(text.charCodeAt(max - 1)) ? max - 1 : max);
}

/** At most `max` units from the end, never starting on half a character. */
export function tailWithoutSplit(text: string, max: number): string {
  if (max <= 0) return "";
  if (text.length <= max) return text;
  const start = text.length - max;
  return text.slice(lowSurrogate(text.charCodeAt(start)) ? start + 1 : start);
}

export function limitCustomToolResult(
  result: CustomToolResult,
  maxChars = MAX_CUSTOM_TOOL_RESULT_CHARS,
): CustomToolResult {
  if (result.content.length <= maxChars) return result;
  const marker = `\n\n[Workhorse truncated ${result.content.length - maxChars} characters. Narrow the search or request a smaller range.]\n\n`;
  const available = Math.max(0, maxChars - marker.length);
  const head = Math.ceil(available * 0.75);
  const tail = available - head;
  return {
    ...result,
    content: `${headWithoutSplit(result.content, head)}${marker}${tailWithoutSplit(result.content, tail)}`,
  };
}

/** What `run_command` keeps and how long it may run. Both were `exec` defaults. */
const RUN_COMMAND_MAX_OUTPUT = 1024 * 1024;
const RUN_COMMAND_TIMEOUT_MS = 120_000;

export type CustomToolPolicy = {
  mode?: PermissionMode;
  sandbox?: SandboxProfile;
  computer?: ComputerSeat;
  /** Injected in tests. Production uses the IO Electron main bound. */
  computerIo?: ComputerIo;
  platform?: NodeJS.Platform;
  grants?: PermissionGrant[];
  cwd?: string;
  folders?: string[];
  sessionId?: string;
  parentId?: string;
  hidden?: boolean;
  role?: DeskRole;
  signal?: AbortSignal;
  /** Paths of media attached to this chat session so inspect_media can inspect them even with Sandbox on. */
  allowedMediaPaths?: string[];
  /** Optional co-resident perception endpoint used by inspect_media for see/ocr/listen/watch. */
  mediaSense?: {
    baseUrl: string;
    apiKey: string;
    model?: string;
    inputs?: Partial<ModelInputCapabilities>;
    fetchImpl?: typeof fetch;
  };
};

const WORKSPACE_TOOLS: { name: string; description: string; input_schema: Record<string, unknown> }[] = [
  {
    name: "list_dir",
    description:
      "List files and folders. Omit path to list this chat’s Working directory. Relative paths are from that cwd. Absolute paths work when Sandbox is Off (machine-wide) or the path is inside a linked folder.",
    input_schema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Directory to list. Omit for cwd. Relative to cwd, or absolute when Sandbox allows.",
        },
      },
    },
  },
  {
    name: "read_file",
    description: "Read a text file from the linked workspace. Supports optional 1-based startLine/endLine slicing.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "File path" },
        startLine: { type: "number", description: "Optional 1-based start line (inclusive)" },
        endLine: { type: "number", description: "Optional 1-based end line (inclusive)" },
        limit: { type: "number", description: "Optional max characters" },
      },
      required: ["path"],
    },
  },
  {
    name: "edit_file",
    description: "Replace an exact string block in an existing workspace file without rewriting the whole file.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "File path" },
        oldText: { type: "string", description: "Exact existing text to replace" },
        newText: { type: "string", description: "Replacement text" },
        replaceAll: { type: "boolean", description: "Optional: replace every occurrence instead of requiring a single match" },
      },
      required: ["path", "oldText", "newText"],
    },
  },
  {
    name: "write_file",
    description: "Create or overwrite a text file in the workspace.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "File path" },
        content: { type: "string", description: "Full file contents" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "search_files",
    description: "Search text across files in a workspace directory (ignores node_modules and .git).",
    input_schema: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Literal substring or regex pattern to match" },
        path: { type: "string", description: "Directory or file to search (defaults to cwd)" },
        regex: { type: "boolean", description: "Treat pattern as a regular expression" },
        maxResults: { type: "number", description: "Maximum matching lines to return (default 60, max 200)" },
      },
      required: ["pattern"],
    },
  },
  {
    name: "computer",
    description:
      "Drive a desktop app on this Mac or Windows machine. Actions: frontmost, screenshot, click, type, key, scroll. Runs only when this chat's Computer switch is on and Sandbox is Off. Plan, Read-only, and Strict refuse. The first use of an app asks on the permission card. Browsers, the Workhorse window, and typing into a terminal or IDE are refused.",
    input_schema: {
      type: "object",
      properties: {
        action: { type: "string", description: "frontmost, screenshot, click, type, key, or scroll" },
        app: { type: "string", description: "Application name, such as Finder or Explorer" },
        x: { type: "number" },
        y: { type: "number" },
        text: { type: "string" },
        key: { type: "string" },
        dx: { type: "number" },
        dy: { type: "number" },
      },
      required: ["action"],
    },
  },
  {
    name: "run_command",
    description: "Run a shell command in the linked working directory and return stdout/stderr.",
    input_schema: {
      type: "object",
      properties: {
        command: { type: "string", description: "Shell command" },
        cwd: { type: "string", description: "Optional working directory" },
      },
      required: ["command"],
    },
  },
  {
    name: "inspect_media",
    description:
      "Inspect a local image, video, or audio file. Modes: 'see' answers visual questions on an image or video keyframes; 'ocr' reads visible text verbatim; 'listen' listens natively to speech, tone, music, and sound effects (not just a transcript); 'watch' combines video frames and audio together; 'frames' extracts timestamped keyframes; 'probe' / 'audio' return container and stream metadata.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to the local image, video, or audio file" },
        mode: {
          type: "string",
          description: "see | ocr | listen | watch | frames | probe | audio (default: frames)",
        },
        question: {
          type: "string",
          description: "What to look for, read, or listen for in the image, audio, or video",
        },
        startSec: { type: "number", description: "Optional start timestamp in seconds" },
        endSec: { type: "number", description: "Optional end timestamp in seconds" },
        count: { type: "number", description: "Number of frames to extract (1-8, default 6)" },
        maxWidth: { type: "number", description: "Max frame width in pixels (320-1280, default 1024)" },
      },
      required: ["path"],
    },
  },
  ...CHROME_DESK_TOOLS,
];

const DESK_TOOLS: { name: string; description: string; input_schema: Record<string, unknown> }[] = [
  {
    name: "workhorse_list_tools",
    description:
      "List every tool this Workhorse chat can call (workspace + desk). Call this first if you are unsure what is available.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "workhorse_capabilities",
    description:
      "Return the Workhorse Link contract: protocolVersion, desk status, offered capabilities, and exact callable tool names.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "workhorse_list_chats",
    description: "List live sidebar chats with session IDs, titles, models, and previews.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "workhorse_read_chat",
    description: "Read another sidebar chat by session ID or title.",
    input_schema: {
      type: "object",
      properties: { chat: { type: "string" }, limit: { type: "number" } },
      required: ["chat"],
    },
  },
  {
    name: "workhorse_ask_chat",
    description: "Ask another live chat by session ID or title and return its real reply.",
    input_schema: {
      type: "object",
      properties: {
        chat: { type: "string", description: "Session ID or visible title" },
        message: { type: "string", description: "Question or request for that chat" },
      },
      required: ["chat", "message"],
    },
  },
  {
    name: "workhorse_spawn_agent",
    description:
      "Spawn Grok, Codex, Claude, or another desk bot as an in-chat subagent. To run several at once, call this once per slice with wait=false, then stop. The desk joins reports later. wait=true blocks until that one worker finishes. Sol and Terra are Codex models. Never invent a reply.",
    input_schema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "Full task for the subagent" },
        description: { type: "string", description: "Short 3–5 word label" },
        worker: {
          type: "string",
          description:
            "Name of a worker already on this chat (Wren, Wanda). Pass it to continue the same topic with what that worker learned. Leave empty to mint a new name for a new topic — a new worker starts with a clear head. Do not name an idle worker just to save a start. A busy worker still gets a colleague.",
        },
        provider: {
          type: "string",
          description: "grok, codex, claude, cursor, or custom. Only for a user's assignment or a workhorse_find_bots pick",
        },
        model: {
          type: "string",
          description:
            "Exact model id (e.g. DeepSeek-Flash, MiniMax-M4). On multi-model custom bots, pass the specific model id—not the bot slot name. Only for a user's assignment or a workhorse_find_bots pick.",
        },
        permission: { type: "string", description: "Ignored. This chat's Permission is the person's setting; the worker copies it. Do not pass permission." },
        sandbox: { type: "string", description: "Ignored. This chat's Sandbox is the person's setting; the worker copies it. Do not pass sandbox." },
        computer: {
          type: "boolean",
          description:
            "Omit to hand this chat's Computer down to the worker. Pass false to leave Computer off on that worker. Passing true cannot turn Computer on when this chat has it off.",
        },
        route: { type: "string", description: "auto, quick, balanced, or deep" },
        role: { type: "string", description: "Optional: auditor when this slice checks another worker's output" },
        domain: {
          type: "string",
          description: "Optional: coding, image-generation, writing, visual, data, or general. The kind of work this slice is; omit to read it from the prompt",
        },
        planStepId: { type: "string", description: "Optional executable plan step id" },
        rationale: { type: "string", description: "Why this agent fits this step" },
        skills: { type: "array", items: { type: "string" }, description: "Exact installed skill names from workhorse_list_skills" },
        capabilities: { type: "array", items: { type: "string" }, description: "Desired expertise; free-form" },
        tools: { type: "array", items: { type: "string" }, description: "Required tools" },
        constraints: { type: "array", items: { type: "string" }, description: "Assignment boundaries" },
        paths: { type: "array", items: { type: "string" }, description: "Expected repo-relative paths this worker owns and may modify" },
        doneWhen: { type: "string", description: "Explicit completion condition for this slice" },
        verifyCommand: { type: "string", description: "Exact command the worker should run before reporting complete" },
        exclude: { type: "array", items: { type: "string" }, description: "Provider, model, or bot terms this worker and its descendants must avoid" },
        after: {
          type: "array",
          items: { type: "string" },
          description:
            "Names of this chat's workers that must finish first, such as a release note after the code it describes. The desk queues this one, starts it when they are done, and hands it their reports",
        },
        files: { type: "array", items: { type: "string" }, description: "Files to attach to the worker" },
        chat: { type: "string", description: "Optional existing chat or vendor name to copy" },
        effort: { type: "string", description: "Optional override. Omit to keep a reused worker's thinking level; otherwise derived from quick, balanced, or deep" },
        fast: {
          type: "boolean",
          description:
            "Fast call option when Grok, Claude, or Cursor offers it. Omit to keep a reused worker's Fast setting.",
        },
        timeoutSeconds: { type: "number", description: "Ignored. The desk does not stop a worker on a runtime limit. The worker runs until it finishes or is cancelled." },
        tokenBudget: {
          type: "number",
          description:
            "Ignored. The desk does not stop a worker on a token ceiling. This chat's billed spend is on the meter.",
        },
        isolation: { type: "string", description: "worktree or shared. Omit to inherit this chat's workspace: isolated worktree stays a worktree, local folder stays the local folder. Nested helpers are always shared." },
        seed: {
          type: "string",
          description: "inherit (default) may reuse an idle worker. fresh starts cold with only a handoff — no parent conversation.",
        },
        handoff: {
          type: "object",
          description: "Bounded report for seed=fresh: status, summary, evidence, nextSteps, blocker.",
        },
        loop: {
          type: "object",
          description: "Opt-in adaptive sequential mission config (acceptanceCriteria, maxIterations, maxCostUsd, maxTokens).",
        },
        missionIteration: {
          type: "object",
          description: "Optional inherited adaptive mission manifest.",
        },
        folder: { type: "string", description: "Optional absolute folder the worker must use as cwd" },
        wait: {
          type: "boolean",
          description: "true (default) wait for this worker’s report. false start it and return immediately so you can spawn more.",
        },
      },
      required: ["prompt"],
    },
  },
  {
    name: "workhorse_await_agents",
    description:
      "Status of this chat’s worker lineup. Default returns immediately (who is running, finished reports). Pass wait=true only if the user asked you to sit until they finish. Never treat a timeout as a bot-setup failure. Do not ask the user to pick 1/2/3.",
    input_schema: {
      type: "object",
      properties: {
        wait: { type: "boolean", description: "false (default) status now. true wait until terminal or timeoutSeconds." },
        timeoutSeconds: { type: "number", description: "Only with wait=true. 30-3600 seconds. Default 600." },
        workerIds: { type: "array", items: { type: "string" }, description: "Optional subset of worker IDs from this wave" },
      },
    },
  },
  {
    name: "workhorse_agent_status",
    description:
      "Follow through on a delegated worker or asked chat by session/task id: returns status, next (wait, done, failed), spend, and report.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Task, worker, or asked-chat id" },
        fromSessionId: { type: "string", description: "Optional parent chat id" },
      },
      required: ["id"],
    },
  },
  {
    name: "workhorse_cancel_agent",
    description: "Cancel a running Workhorse worker or external task by id.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Task or worker id" },
        fromSessionId: { type: "string", description: "Optional parent chat id" },
      },
      required: ["id"],
    },
  },
  {
    name: "workhorse_list_bots",
    description:
      "List built-in vendors and custom desk slots with leftover/Watch status. leftoverPercent is that vendor’s plan remaining overall, not this prompt. Do not spawn or ask a row whose canCall is false. To choose who should take a task, call workhorse_find_bots.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "workhorse_query_capacity",
    description:
      "Discover Workhorse subscriptions, models, authentication readiness, client transport, leftover and callability, plus separate custom API accounts.",
    input_schema: {
      type: "object",
      properties: {
        provider: { type: "string", description: "Optional vendor or custom account id" },
        callableOnly: { type: "boolean", description: "If true, return only rows you can call now" },
      },
    },
  },
  {
    name: "workhorse_token_usage",
    description:
      "Read this desk's billed token total from the same ledger as Settings → Usage. totalTokens and billed are fresh input, output, and cache writes for range (default all). cacheReadTokens is listed separately and is not part of the total. models is the per-model breakdown. Nothing is reserved or changed. This is not plan leftover.",
    input_schema: {
      type: "object",
      properties: {
        range: {
          type: "string",
          enum: ["today", "week", "month", "all"],
          description: "Which stretch to total. Default all, the whole ledger.",
        },
      },
    },
  },
  {
    name: "workhorse_mcp_inventory",
    description: "Read configured MCP servers and observed tool schemas without starting servers or granting access.",
    input_schema: {
      type: "object",
      properties: { sessionId: { type: "string", description: "Optional Workhorse chat id" } },
    },
  },
  {
    name: "workhorse_find_bots",
    description:
      "Search this desk for who should take a task. Returns the bots the desk would pick, in order, with each one's score for the task's domain and its source, its plan terms (leftover, time to reset, pace, 5h window, workers already on it), and a squad spread over pools. Call it before staffing workers, then spawn one worker per squad row with that row's provider and model. Nothing is spawned or reserved.",
    input_schema: {
      type: "object",
      properties: {
        task: { type: "string", description: "The work, as a sentence or the slice prompt" },
        squad: { type: "number", description: "How many workers you mean to start, 1-8. Default 1." },
        domain: { type: "string", description: "Optional: coding, image-generation, writing, visual, data, or general" },
        tier: { type: "string", description: "Optional: quick, balanced, or deep" },
        needs: {
          type: "object",
          description: "Inputs every pick must accept",
          properties: {
            images: { type: "boolean" },
            documents: { type: "boolean" },
            audio: { type: "boolean" },
            video: { type: "boolean" },
          },
        },
        exclude: { type: "array", items: { type: "string" }, description: "Provider, model, or bot terms to leave out" },
      },
    },
  },
  {
    name: "workhorse_bot_knowledge",
    description:
      "Read Settings → Bot knowledge for this desk. Returns domain scores, where each score came from, plan leftover, and the usage weight orchestration takes off each weekly, monthly, and 5h plan. Nothing is spawned or reserved. Keys and URLs are not returned. Call it to see who fits a domain and tier. Call workhorse_find_bots when you are staffing a squad.",
    input_schema: {
      type: "object",
      properties: {
        task: { type: "string", description: "Optional work, as a sentence. Domain and tier are read from it when you omit them." },
        domain: { type: "string", description: "coding, computer-use, research, image-generation, writing, visual, data, or general. Default coding." },
        domains: {
          type: "array",
          items: { type: "string" },
          description: "Score these domains together, as the Settings pane does when more than one is selected.",
        },
        tier: { type: "string", description: "quick, balanced, or deep. Default balanced." },
      },
    },
  },
  {
    name: "workhorse_continue_mission",
    description:
      "Mission chats only. After a worker wave has reported, continue the mission with only the work that remains. Workhorse keeps the mission's criteria, exclusions, and coordinating brain.",
    input_schema: {
      type: "object",
      properties: {
        previousWorkerIds: { type: "array", items: { type: "string" }, description: "Worker ids from the pass that just finished" },
        previousPass: { type: "number", description: "Pass number reported by that worker wave" },
        remainingWork: { type: "string", description: "What remains after weighing the evidence" },
        evidence: { type: "array", items: { type: "string" }, description: "Optional verified facts" },
        description: { type: "string", description: "Short 3-5 word label" },
        loop: {
          type: "object",
          description: "Optional raised maxCostUsd / maxTokens ceilings",
          properties: { maxCostUsd: { type: "number" }, maxTokens: { type: "number" } },
        },
        computer: { type: "boolean", description: "Omit to keep Computer inheritance; false leaves Computer off on the next wave" },
        isolation: { type: "string", description: "worktree or shared" },
        folder: { type: "string", description: "Optional absolute working folder" },
        paths: {
          type: "array",
          items: { type: "string" },
          description: "Optional replacement file/folder path scope for the next pass; omit to inherit prior pass paths, pass [] to lift restrictions",
        },
        verifyCommand: {
          type: "string",
          description: "Optional replacement verification command for the next pass",
        },
        route: { type: "string", description: "Omit to keep the prior brain; auto, quick, balanced, or deep opts into routing" },
      },
      required: ["previousWorkerIds", "previousPass", "remainingWork"],
    },
  },
  {
    name: "workhorse_probe_runtime",
    description: "Probe local Godot, Android, iOS, and configured MCP capability before assigning device work.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "workhorse_plan",
    description: "Import, inspect, approve, run, or update this chat's executable plan.",
    input_schema: {
      type: "object",
      properties: {
        action: { type: "string", description: "import, view, approve, start, pause, resume, revise, reopen, status, evidence, complete, block, or cancel" },
        path: { type: "string", description: "Markdown path for import" },
        stepId: { type: "string", description: "Plan step id" },
        title: { type: "string", description: "Revised step title" },
        details: { type: "string", description: "Revised step details" },
        dependsOn: { type: "array", items: { type: "string" }, description: "Revised prerequisite step ids" },
        evidenceRequired: { type: "boolean", description: "Require evidence before completion" },
        status: { type: "string", description: "ready, running, completed, failed, blocked, or cancelled" },
        kind: { type: "string", description: "note, file, test, screenshot, or runtime" },
        label: { type: "string", description: "Short evidence label" },
        value: { type: "string", description: "Evidence value or block reason" },
      },
      required: ["action"],
    },
  },
  {
    name: "workhorse_list_projects",
    description: "List Workhorse projects (name + linked folders). Use before and after creating a project. Do not tell the user a project exists unless it appears here.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "workhorse_create_project",
    description:
      "Create a Workhorse project (a named desk entry under Projects, not a file). Pass the exact name. Folder is optional at create time. If you found a folder, pass that absolute path — if the project already exists, this links the folder onto it and moves this chat there. Then call workhorse_list_projects and only report success if that name appears. Never invent a created project.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Project name" },
        folder: { type: "string", description: "Optional folder to link" },
      },
      required: ["name"],
    },
  },
  {
    name: "workhorse_move_chat",
    description:
      "Move a chat into a project. Omit chat to move this chat. Pass the visible project name.",
    input_schema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project name or id" },
        chat: { type: "string", description: "Optional chat title. Defaults to this chat." },
      },
      required: ["project"],
    },
  },
  {
    name: "workhorse_rename_chat",
    description: "Rename a live chat. Omit chat to rename this chat. Pass the new title in name. Do not delete and recreate.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "New chat title" },
        chat: { type: "string", description: "Optional exact title or id. Defaults to this chat." },
      },
      required: ["name"],
    },
  },
  {
    name: "workhorse_rename_project",
    description:
      "Rename a Workhorse project in place. Omit project to rename this chat’s project. Pass the new name. Do not delete and recreate. Then call workhorse_list_projects. Only say the new name if Visible sidebar names include it.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "New project name" },
        project: { type: "string", description: "Optional project name or id. Defaults to this chat’s project." },
      },
      required: ["name"],
    },
  },
  {
    name: "workhorse_delete_chat",
    description:
      "Delete another live chat by exact title or id, or delete every loose chat (not in a project) with scope=loose. To delete many chats, pass ids once so the desk removes them in one save. Do not fire one delete per chat; a burst stalls the desk. Never omit chat to delete yourself. A bulk list must not delete this chat even if it says “this one”. scope=loose never deletes this chat. onlyThis=true only when the user asked to delete this chat alone.",
    input_schema: {
      type: "object",
      properties: {
        chat: { type: "string", description: "Exact chat title or id of another chat." },
        ids: {
          type: "array",
          items: { type: "string" },
          description: "Many chat ids or exact titles. One call deletes them together.",
        },
        scope: {
          type: "string",
          description: "loose — delete every chat that is not in a project, except this chat. Do not ask which ones.",
        },
        onlyThis: {
          type: "boolean",
          description: "true only if the user asked to delete this chat alone.",
        },
      },
    },
  },
  {
    name: "workhorse_delete_project",
    description:
      "Delete a Workhorse project. chats=keep leaves its chats loose; chats=remove deletes those chats too.",
    input_schema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project name or id" },
        chats: { type: "string", description: "keep (default) or remove" },
      },
      required: ["project"],
    },
  },
  {
    name: "workhorse_request_vendor",
    description:
      "Do not use this to unlock a spawn. If the daily bank is spent or canCall is false, that vendor is a no-go — skip it. Never ask the user to Allow a spawn.",
    input_schema: {
      type: "object",
      properties: {
        vendor: { type: "string", description: "grok, codex, claude, or cursor" },
        reason: { type: "string", description: "Why you need that vendor" },
      },
      required: ["vendor"],
    },
  },
  {
    name: "workhorse_request_permission",
    description:
      "Raise this chat’s Permission and/or Sandbox only when Plan or Read-only/Strict is blocking a write you must do now. Never use this to lower limits. A card appears above the composer. Wait for Elevate or Deny.",
    input_schema: {
      type: "object",
      properties: {
        permission: {
          type: "string",
          description: "ask, accept-edits, or always-approve",
        },
        sandbox: { type: "string", description: "off or workspace" },
        reason: { type: "string", description: "Why you need the extra access" },
      },
    },
  },
  {
    name: "workhorse_list_skills",
    description: "List desk skills from Grok, Codex, Claude, Cursor, and Workhorse. Call when the request is an installed workflow or Workhorse skill radar listed a genuine match. Do not list skills for generic chat.",
    input_schema: { type: "object", properties: { origin: { type: "string", description: "Optional filter: grok, codex, claude, cursor, or workhorse" } } },
  },
  {
    name: "workhorse_read_skill",
    description: "Read one matching SKILL.md by name or origin:name before acting.",
    input_schema: { type: "object", properties: { skill: { type: "string" } }, required: ["skill"] },
  },
  {
    name: "workhorse_list_api_tools",
    description: "List configured external API tools (such as Lovart, MiniMax Media, Fal.ai) enabled for this runtime and their actions.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "workhorse_call_api_tool",
    description: "Invoke one configured external API tool action with optional body/query/pathParams/saveTo. Secrets stay in Workhorse vault.",
    input_schema: {
      type: "object",
      properties: {
        tool: { type: "string" },
        action: { type: "string" },
        body: { type: "object" },
        query: { type: "object" },
        pathParams: { type: "object" },
        saveTo: { type: "string" },
      },
      required: ["tool", "action"],
    },
  },
];

/**
 * Whether this role's catalog carried the tool. The catalog is the offer, and a
 * name from outside it is refused rather than run: only a worker's omissions
 * used to be checked, so an auditor or helper that guessed `write_file`, or
 * named an MCP tool it was never shown, had the call executed anyway.
 */
export function customToolOffered(name: string, role: DeskRole): boolean {
  return toolsForDeskRole([{ name }], role).length > 0;
}

export function customToolNotOffered(name: string, role: DeskRole): string {
  if (role === "worker") return workerOmittedToolError(name);
  return `This ${role} was not offered ${name}. Use only the tools listed for this turn.`;
}

export function isFanOutDeskTool(name: string): boolean {
  const key = normalizeCustomToolName(name);
  return key === "workhorse_spawn_agent";
}

/** Consecutive spawn_agent calls in one model turn run as one parallel group. */
export function groupFanOutToolUses<T extends { name: string }>(uses: T[]): T[][] {
  const groups: T[][] = [];
  for (const use of uses) {
    const last = groups[groups.length - 1];
    if (isFanOutDeskTool(use.name) && last && last.every((item) => isFanOutDeskTool(item.name))) {
      last.push(use);
    } else {
      groups.push([use]);
    }
  }
  return groups;
}

export function customHttpTools(extra: CustomHttpTool[] = [], opts?: { role?: DeskRole }): CustomHttpTool[] {
  const base = [...WORKSPACE_TOOLS, ...DESK_TOOLS];
  const names = new Set(base.map((tool) => tool.name));
  const merged = [...base, ...extra.filter((tool) => !names.has(tool.name))];
  return toolsForDeskRole(merged, opts?.role ?? "orchestrator");
}

export function customHttpToolsOpenAi(extra: CustomHttpTool[] = [], opts?: { role?: DeskRole }): Record<string, unknown>[] {
  return customHttpTools(extra, opts).map((tool) => ({
    type: "function",
    function: { name: tool.name, description: tool.description, parameters: tool.input_schema },
  }));
}

export function normalizeCustomToolName(name: string): string {
  const raw = name.trim();
  const key = raw.replace(/[\s-]+/g, "_");
  const lower = key.toLowerCase();
  if (lower === "workhorselistbots" || lower === "workhorse_listbots") return "workhorse_list_bots";
  if (lower === "workhorselistchats" || lower === "workhorse_listchats") return "workhorse_list_chats";
  if (lower === "workhorselistskills" || lower === "workhorse_listskills") return "workhorse_list_skills";
  if (lower === "workhorsereadskill" || lower === "workhorse_readskill") return "workhorse_read_skill";
  if (lower === "workhorselistapitools" || lower === "workhorse_listapitools" || lower === "list_api_tools") {
    return "workhorse_list_api_tools";
  }
  if (lower === "workhorsecallapitool" || lower === "workhorse_callapitool" || lower === "call_api_tool") {
    return "workhorse_call_api_tool";
  }
  if (lower === "workhorselisttools" || lower === "workhorse_listtools") return "workhorse_list_tools";
  if (lower === "workhorseaskchat" || lower === "workhorse_askchat") return "workhorse_ask_chat";
  if (lower === "workhorsespawnagent" || lower === "workhorse_spawnagent") return "workhorse_spawn_agent";
  if (lower === "workhorseawaitagents" || lower === "workhorse_awaitagents") return "workhorse_await_agents";
  if (lower === "workhorsereadchat" || lower === "workhorse_readchat") return "workhorse_read_chat";
  if (lower === "workhorsecreateproject" || lower === "workhorse_createproject") return "workhorse_create_project";
  if (lower === "workhorsemovechat" || lower === "workhorse_movechat") return "workhorse_move_chat";
  if (lower === "workhorserenamechat" || lower === "workhorse_renamechat") return "workhorse_rename_chat";
  if (lower === "workhorserenameproject" || lower === "workhorse_renameproject") return "workhorse_rename_project";
  if (lower === "workhorsedeletechat" || lower === "workhorse_deletechat") return "workhorse_delete_chat";
  if (lower === "workhorsedeleteproject" || lower === "workhorse_deleteproject") return "workhorse_delete_project";
  if (
    lower === "workhorserequestpermission" ||
    lower === "workhorse_requestpermission" ||
    lower === "request_permission" ||
    lower === "requestpermission"
  ) {
    return "workhorse_request_permission";
  }
  if (
    lower === "workhorserequestvendor" ||
    lower === "workhorse_requestvendor" ||
    lower === "request_vendor" ||
    lower === "requestvendor"
  ) {
    return "workhorse_request_vendor";
  }
  if (lower === "workhorselistprojects" || lower === "workhorse_listprojects") return "workhorse_list_projects";
  if (lower === "workhorsecapabilities" || lower === "workhorse_capabilities") return "workhorse_capabilities";
  if (lower === "workhorseagentstatus" || lower === "workhorse_agentstatus") return "workhorse_agent_status";
  if (lower === "workhorsecancelagent" || lower === "workhorse_cancelagent") return "workhorse_cancel_agent";
  if (lower === "workhorsequerycapacity" || lower === "workhorse_querycapacity") return "workhorse_query_capacity";
  if (lower === "workhorsetokenusage" || lower === "workhorse_tokenusage" || lower === "token_usage") {
    return "workhorse_token_usage";
  }
  if (lower === "workhorsemcpinventory" || lower === "workhorse_mcpinventory") return "workhorse_mcp_inventory";
  if (lower === "workhorsebotknowledge" || lower === "workhorse_botknowledge") return "workhorse_bot_knowledge";
  if (lower === "listdir" || lower === "list_directory") return "list_dir";
  if (lower === "readfile" || lower === "read") return "read_file";
  if (lower === "editfile" || lower === "edit" || lower === "str_replace") return "edit_file";
  if (lower === "writefile" || lower === "write") return "write_file";
  if (lower === "workhorsecomputer" || lower === "workhorse_computer") return "computer";
  if (lower === "searchfiles" || lower === "grep" || lower === "ripgrep" || lower === "rg") return "search_files";
  if (lower === "runcommand" || lower === "bash" || lower === "shell") return "run_command";
  return key;
}

export function toolDetail(use: CustomToolUse): { detail: string; path?: string } {
  const name = normalizeCustomToolName(use.name);
  const input = use.input ?? {};
  if (name === "run_command") {
    const command = typeof input.command === "string" ? input.command : "";
    return { detail: command || "run command", path: typeof input.cwd === "string" ? input.cwd : undefined };
  }
  if (name === "computer") {
    const action = typeof input.action === "string" ? input.action : "computer";
    const app = typeof input.app === "string" ? input.app.trim() : "";
    // The card and the 24h grant are per app. The key is computer:<app>.
    return { detail: app || action };
  }
  if (name === "workhorse_spawn_agent") {
    const provider = typeof input.provider === "string" ? input.provider.trim() : "";
    const chat = typeof input.chat === "string" ? input.chat.trim() : "";
    const description = typeof input.description === "string" ? input.description.trim() : "";
    return { detail: provider || chat || description || "another agent" };
  }
  if (name === "workhorse_ask_chat") {
    const chat = typeof input.chat === "string" ? input.chat.trim() : "";
    return { detail: chat || "another chat" };
  }
  if (name === "workhorse_call_api_tool") {
    const tool = typeof input.tool === "string" ? input.tool.trim() : "";
    const action = typeof input.action === "string" ? input.action.trim() : "";
    const saveTo = typeof input.saveTo === "string" && input.saveTo.trim() ? input.saveTo.trim() : undefined;
    const label = tool && action ? `${tool}:${action}` : tool || action || name;
    return { detail: label, ...(saveTo ? { path: saveTo } : {}) };
  }
  const filePath = typeof input.path === "string" ? input.path : undefined;
  return { detail: filePath || name, path: filePath };
}

/** Policy used for custom HTTP tools. Reads auto-run; writes follow Permission/Sandbox. */
export function customToolPolicy(
  use: CustomToolUse,
  policy: CustomToolPolicy,
): PermissionAnswer | "ask" {
  const name = normalizeCustomToolName(use.name);
  const { detail, path: filePath } = toolDetail({ ...use, name });
  if (name === "computer") {
    const verdict = judgeComputerTool(use.input, {
      computer: policy.computer,
      mode: policy.mode,
      sandbox: policy.sandbox,
      grants: policy.grants,
    });
    if (verdict.kind === "block") return "deny";
    if (verdict.kind === "ask") return "ask";
    return "once";
  }
  const forced = permissionPolicyAnswer({
    mode: policy.mode ?? "ask",
    sandbox: policy.sandbox ?? "off",
    tool: name,
    detail,
    path: filePath,
  });
  if (forced) return forced;
  if ((policy.mode ?? "ask") === "always-approve") return "once";
  if (!looksLikeWriteTool(name, detail, filePath)) return "once";
  return autoAllowPermission({ tool: name, detail, path: filePath, grants: policy.grants }) ?? "ask";
}

export function parseLeftoverToolCalls(text: string): CustomToolUse[] {
  const found: CustomToolUse[] = [];
  const re = /<tool[_-]?call\b[^>]*>([\s\S]*?)<\/tool[_-]?call>/gi;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = re.exec(text))) {
    const body = match[1]?.trim() ?? "";
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(body) as Record<string, unknown>;
    } catch {
      const nameMatch = body.match(/"name"\s*:\s*"([^"]+)"/);
      const argsMatch = body.match(/"arguments"\s*:\s*(\{[\s\S]*\})/);
      if (nameMatch) {
        let args: Record<string, unknown> = {};
        if (argsMatch) {
          try {
            args = JSON.parse(argsMatch[1]) as Record<string, unknown>;
          } catch {
            args = {};
          }
        }
        parsed = { name: nameMatch[1], arguments: args };
      }
    }
    if (!parsed) continue;
    const name = typeof parsed.name === "string" ? parsed.name : "";
    if (!name) continue;
    const args =
      parsed.arguments && typeof parsed.arguments === "object" && !Array.isArray(parsed.arguments)
        ? (parsed.arguments as Record<string, unknown>)
        : parsed.input && typeof parsed.input === "object" && !Array.isArray(parsed.input)
          ? (parsed.input as Record<string, unknown>)
          : {};
    found.push({ id: `xml_${index++}`, name: normalizeCustomToolName(name), input: args });
  }
  return found;
}

export function parseAnthropicToolUseBlock(block: unknown): CustomToolUse | null {
  if (!block || typeof block !== "object") return null;
  const record = block as Record<string, unknown>;
  if (record.type !== "tool_use") return null;
  const name = typeof record.name === "string" ? record.name : "";
  if (!name) return null;
  const input =
    record.input && typeof record.input === "object" && !Array.isArray(record.input)
      ? (record.input as Record<string, unknown>)
      : {};
  const id = typeof record.id === "string" && record.id ? record.id : `tool_${name}`;
  return { id, name: normalizeCustomToolName(name), input };
}

export function parseOpenAiToolCall(raw: unknown): CustomToolUse | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const fn = record.function && typeof record.function === "object" ? (record.function as Record<string, unknown>) : record;
  const name = typeof fn.name === "string" ? fn.name : typeof record.name === "string" ? record.name : "";
  if (!name) return null;
  let input: Record<string, unknown> = {};
  const args = fn.arguments ?? record.arguments ?? record.input;
  if (typeof args === "string") {
    try {
      const parsed = JSON.parse(args) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) input = parsed as Record<string, unknown>;
    } catch {
      input = {};
    }
  } else if (args && typeof args === "object" && !Array.isArray(args)) {
    input = args as Record<string, unknown>;
  }
  const id = typeof record.id === "string" && record.id ? record.id : `call_${name}`;
  return { id, name: normalizeCustomToolName(name), input };
}

/**
 * The real path, not the spelling of it. A symlink on POSIX or a junction on
 * Windows sits inside the workspace and points anywhere; comparing normalized
 * strings says it is contained when it is not. A worker that reads a file
 * carrying hostile instructions can then write outside the sandbox without any
 * other foothold, which is the shortest real attack on this app.
 *
 * A write target usually does not exist yet, so resolve the nearest ancestor
 * that does and keep the remainder: a new file cannot be contained by a
 * directory that is itself a link out.
 *
 * "Does not exist" has to mean nothing is there. A link whose target is
 * missing fails to resolve too, and walking up past it measured the folder the
 * link sits in — so `notes.txt -> ../../.zshenv` read as inside, and the write
 * followed the link and created the file out there. An entry that is present
 * but will not resolve is refused instead.
 */
function realPathOrNearest(
  target: string,
  realpath: (value: string) => string,
  lstat: (value: string) => unknown,
): string {
  const tail: string[] = [];
  let current = path.normalize(target);
  for (;;) {
    try {
      return tail.length === 0 ? realpath(current) : path.join(realpath(current), ...tail.slice().reverse());
    } catch {
      let present = true;
      try {
        lstat(current);
      } catch {
        present = false;
      }
      if (present) throw new Error(`Path is a link that does not resolve: ${current}`);
      const parent = path.dirname(current);
      if (parent === current) return path.normalize(target);
      tail.push(path.basename(current));
      current = parent;
    }
  }
}

/**
 * A contained write opens the file without following a link at the last step.
 * The containment check measured the path a moment earlier; a link planted
 * there in between would otherwise carry the write wherever it points. A link
 * that was already there has been measured, so it is resolved first and the
 * file it names is the one opened. Windows has no O_NOFOLLOW, so there the
 * plain write stands.
 */
function writeWithoutFollowing(filePath: string, content: string): void {
  const noFollow = fs.constants.O_NOFOLLOW;
  if (typeof noFollow !== "number") {
    fs.writeFileSync(filePath, content, "utf8");
    return;
  }
  let target = filePath;
  try {
    if (fs.lstatSync(filePath).isSymbolicLink()) target = fs.realpathSync(filePath);
  } catch {
    // Nothing there yet: the open below creates it.
  }
  const { O_WRONLY, O_CREAT, O_TRUNC } = fs.constants;
  const handle = fs.openSync(target, O_WRONLY | O_CREAT | O_TRUNC | noFollow, 0o666);
  try {
    fs.writeFileSync(handle, content, "utf8");
  } finally {
    fs.closeSync(handle);
  }
}

/** Windows and macOS treat these as one path, so containment has to as well. */
function samePathCase(value: string, platform: NodeJS.Platform): string {
  return platform === "win32" ? value.toLowerCase() : value;
}

export function resolveWorkspacePath(
  requested: string | undefined,
  cwd: string,
  folders: string[],
  sandbox: SandboxProfile,
  options?: { realpath?: (value: string) => string; lstat?: (value: string) => unknown; platform?: NodeJS.Platform },
): string {
  const base = cwd.trim() || process.cwd();
  const raw = (requested ?? "").trim() || base;
  const abs = path.normalize(path.isAbsolute(raw) ? raw : path.join(base, raw));
  if (sandbox === "off") return abs;
  const realpath = options?.realpath ?? ((value: string) => fs.realpathSync(value));
  const lstat = options?.lstat ?? ((value: string) => fs.lstatSync(value));
  const platform = options?.platform ?? process.platform;
  const real = samePathCase(realPathOrNearest(abs, realpath, lstat), platform);
  const roots = [base, ...folders.map((item) => item.trim()).filter(Boolean)]
    .map((item) => samePathCase(realPathOrNearest(path.normalize(item), realpath, lstat), platform));
  const allowed = roots.some((root) => real === root || real.startsWith(`${root}${path.sep}`));
  if (!allowed) throw new Error(`Path is outside the workspace: ${abs}`);
  return abs;
}

export async function executeCustomTool(
  use: CustomToolUse,
  policy: CustomToolPolicy,
): Promise<CustomToolResult> {
  const name = normalizeCustomToolName(use.name);
  const cwd = policy.cwd?.trim() || process.cwd();
  const folders = policy.folders ?? [];
  const sandbox = policy.sandbox ?? "off";
  const role = policy.role ?? deskRoleOf({ parentId: policy.parentId, hidden: policy.hidden });
  try {
    if (typeof use.input?.__toolArgsError === "string" && use.input.__toolArgsError) {
      return { id: use.id, name, content: use.input.__toolArgsError, isError: true };
    }
    const chromeInput = use.input ?? {};
    const chrome = classifyChromeTool(name, typeof chromeInput.action === "string" ? chromeInput.action : undefined);
    if (chrome.kind === "evaluate") {
      return { id: use.id, name, content: chrome.message, isError: true };
    }
    if (chrome.kind === "allow") {
      if (!customToolOffered(name, role)) {
        return { id: use.id, name, content: customToolNotOffered(name, role), isError: true };
      }
      const run = attachedChromeTools();
      if (!run) return { id: use.id, name, content: "Chrome is not attached.", isError: true };
      const result = await run({
        sessionId: policy.sessionId ?? "",
        tool: name,
        args: chromeInput,
        permissionMode: policy.mode,
        sandbox: policy.sandbox,
        attachRealProfile: chromeInput.attachRealProfile === true,
        realProfileDir: typeof chromeInput.realProfileDir === "string" ? chromeInput.realProfileDir : undefined,
      });
      return { id: use.id, name, content: result.ok ? result.content : result.message, isError: !result.ok };
    }
    if (!customToolOffered(name, role)) {
      return { id: use.id, name, content: customToolNotOffered(name, role), isError: true };
    }
    if (name === "workhorse_list_tools") {
      return {
        id: use.id,
        name,
        content: JSON.stringify(
          customHttpTools([], { role }).map((tool) => ({ name: tool.name, description: tool.description })),
          null,
          2,
        ),
      };
    }
    if (name.startsWith("workhorse_")) {
      const rpc = await handleWorkhorseRpc(
        {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: use.input ?? {} },
        },
        { fromSessionId: policy.sessionId },
      );
      const result = rpc && typeof rpc === "object" ? (rpc as { result?: { content?: { text?: string }[] }; error?: { message?: string } }) : {};
      if (result.error?.message) throw new Error(result.error.message);
      const text = result.result?.content?.map((item) => item.text ?? "").join("\n") ?? "";
      return { id: use.id, name, content: text || "(empty)" };
    }
    if (name === "list_dir") {
      const dir = resolveWorkspacePath(typeof use.input.path === "string" ? use.input.path : cwd, cwd, folders, sandbox);
      const entries = fs.readdirSync(dir, { withFileTypes: true }).slice(0, 200);
      const lines = entries.map((entry) => `${entry.isDirectory() ? "dir" : "file"} ${entry.name}`);
      return { id: use.id, name, content: lines.join("\n") || "(empty directory)" };
    }
    if (name === "read_file") {
      const filePath = resolveWorkspacePath(typeof use.input.path === "string" ? use.input.path : "", cwd, folders, sandbox);
      const limit = typeof use.input.limit === "number" && use.input.limit > 0 ? Math.round(use.input.limit) : 80_000;
      const raw = fs.readFileSync(filePath, "utf8");
      const hasStart = typeof use.input.startLine === "number" && Number.isFinite(use.input.startLine);
      const hasEnd = typeof use.input.endLine === "number" && Number.isFinite(use.input.endLine);
      let text = raw;
      if (hasStart || hasEnd) {
        const lines = raw.split(/\r?\n/);
        const start = hasStart ? Math.max(1, Math.floor(use.input.startLine as number)) : 1;
        const end = hasEnd ? Math.min(lines.length, Math.max(start, Math.floor(use.input.endLine as number))) : lines.length;
        text = lines.slice(start - 1, end).join("\n");
      }
      return { id: use.id, name, content: text.length > limit ? `${headWithoutSplit(text, limit)}\n…` : text };
    }
    if (name === "edit_file") {
      const filePath = resolveWorkspacePath(typeof use.input.path === "string" ? use.input.path : "", cwd, folders, sandbox);
      const oldText = typeof use.input.oldText === "string" ? use.input.oldText : "";
      const newText = typeof use.input.newText === "string" ? use.input.newText : "";
      const replaceAll = use.input.replaceAll === true;
      if (!oldText) throw new Error("oldText is required");
      const current = fs.readFileSync(filePath, "utf8");
      const firstIndex = current.indexOf(oldText);
      if (firstIndex < 0) {
        return { id: use.id, name, content: `oldText not found in ${filePath}`, isError: true };
      }
      let next = current;
      let count = 1;
      if (replaceAll) {
        const parts = current.split(oldText);
        count = parts.length - 1;
        next = parts.join(newText);
      } else {
        const secondIndex = current.indexOf(oldText, firstIndex + oldText.length);
        if (secondIndex >= 0) {
          return {
            id: use.id,
            name,
            content: `oldText matches multiple locations in ${filePath}; provide more context or set replaceAll=true`,
            isError: true,
          };
        }
        next = `${current.slice(0, firstIndex)}${newText}${current.slice(firstIndex + oldText.length)}`;
      }
      captureRewindFile(policy.sessionId, filePath);
      if (sandbox === "off") fs.writeFileSync(filePath, next, "utf8");
      else writeWithoutFollowing(filePath, next);
      return { id: use.id, name, content: `Edited ${filePath} (${count} replacement${count === 1 ? "" : "s"})` };
    }
    if (name === "search_files") {
      const root = resolveWorkspacePath(typeof use.input.path === "string" && use.input.path.trim() ? use.input.path : cwd, cwd, folders, sandbox);
      const pattern = typeof use.input.pattern === "string" ? use.input.pattern : "";
      if (!pattern) throw new Error("pattern is required");
      const useRegex = use.input.regex === true;
      const rawMax = typeof use.input.maxResults === "number" && Number.isFinite(use.input.maxResults) ? Math.floor(use.input.maxResults) : 60;
      const maxResults = Math.min(200, Math.max(1, rawMax));
      let re: RegExp | null = null;
      if (useRegex) {
        try {
          re = new RegExp(pattern);
        } catch (error) {
          return { id: use.id, name, content: `Invalid regex pattern: ${error instanceof Error ? error.message : String(error)}`, isError: true };
        }
      }
      const skipDirs = new Set([".git", "node_modules", "dist", "dist-electron", "release"]);
      const matches: string[] = [];
      let scannedFiles = 0;
      const MAX_SCAN_FILES = 2000;
      const MAX_FILE_BYTES = 1024 * 1024;
      const scanFile = (file: string) => {
        if (scannedFiles >= MAX_SCAN_FILES || matches.length >= maxResults) return;
        scannedFiles += 1;
        let stat: fs.Stats;
        try {
          stat = fs.statSync(file);
        } catch {
          return;
        }
        if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return;
        let buf: Buffer;
        try {
          buf = fs.readFileSync(file);
        } catch {
          return;
        }
        if (buf.includes(0)) return;
        const lines = buf.toString("utf8").split(/\r?\n/);
        const rel = path.relative(root, file) || path.basename(file);
        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i] ?? "";
          const hit = re ? re.test(line) : line.includes(pattern);
          if (!hit) continue;
          matches.push(`${rel}:${i + 1}: ${line.slice(0, 240)}`);
          if (matches.length >= maxResults) return;
        }
      };
      const walk = (entry: string) => {
        if (scannedFiles >= MAX_SCAN_FILES || matches.length >= maxResults) return;
        let stat: fs.Stats;
        try {
          stat = fs.lstatSync(entry);
        } catch {
          return;
        }
        if (stat.isSymbolicLink() && sandbox !== "off") return;
        if (stat.isFile()) {
          scanFile(entry);
          return;
        }
        if (!stat.isDirectory()) return;
        let children: fs.Dirent[] = [];
        try {
          children = fs.readdirSync(entry, { withFileTypes: true });
        } catch {
          return;
        }
        for (const child of children) {
          if (matches.length >= maxResults || scannedFiles >= MAX_SCAN_FILES) break;
          if (child.isDirectory() && skipDirs.has(child.name)) continue;
          walk(path.join(entry, child.name));
        }
      };
      walk(root);
      return { id: use.id, name, content: matches.length > 0 ? matches.join("\n") : "(no matches)" };
    }
    if (name === "inspect_media") {
      const requested = typeof use.input.path === "string" ? use.input.path.trim() : "";
      if (!requested) throw new Error("path is required");
      const allowed = (policy.allowedMediaPaths ?? []).some(
        (candidate) => samePathCase(path.normalize(candidate), policy.platform ?? process.platform) === samePathCase(path.normalize(requested), policy.platform ?? process.platform),
      );
      const filePath = allowed
        ? path.normalize(requested)
        : resolveWorkspacePath(requested, cwd, folders, sandbox);
      const inspectMode = typeof use.input.mode === "string" ? use.input.mode.trim().toLowerCase() : "frames";
      const question = typeof use.input.question === "string" ? use.input.question.trim() : "";
      const startSec = typeof use.input.startSec === "number" ? use.input.startSec : undefined;
      const endSec = typeof use.input.endSec === "number" ? use.input.endSec : undefined;
      const count = typeof use.input.count === "number" ? use.input.count : 6;
      const maxWidth = typeof use.input.maxWidth === "number" ? use.input.maxWidth : 1024;
      const senseCfg = policy.mediaSense
        ? {
            baseUrl: policy.mediaSense.baseUrl,
            apiKey: policy.mediaSense.apiKey,
            model: policy.mediaSense.model,
            signal: policy.signal,
          }
        : undefined;
      const senseFetch = policy.mediaSense?.fetchImpl ?? fetch;

      const loadImageAttachment = (imgPath: string): { image?: ChatImage; error?: string } => {
        if (!fs.existsSync(imgPath)) return { error: `Media file not found: ${imgPath}` };
        const stat = fs.statSync(imgPath);
        if (!stat.isFile()) return { error: `Not a file: ${imgPath}` };
        if (stat.size <= 0 || stat.size > 12 * 1024 * 1024) {
          return { error: `Image size out of range (max 12 MB): ${imgPath}` };
        }
        const bytes = fs.readFileSync(imgPath);
        const ext = rasterExtension(bytes);
        if (!ext) return { error: `Unsupported raster image format: ${imgPath}` };
        const mimeByExt: Record<string, string> = {
          ".png": "image/png",
          ".jpg": "image/jpeg",
          ".gif": "image/gif",
          ".bmp": "image/bmp",
          ".webp": "image/webp",
        };
        return {
          image: {
            id: `img-${path.basename(imgPath)}`,
            name: path.basename(imgPath),
            mimeType: mimeByExt[ext] ?? "image/png",
            data: bytes.toString("base64"),
            size: bytes.length,
            kind: "image",
            sourcePath: imgPath,
          },
        };
      };

      const isImagePath = /\.(?:png|jpe?g|webp|gif|bmp)$/i.test(filePath);

      if (inspectMode === "probe") {
        if (isImagePath) {
          const loaded = loadImageAttachment(filePath);
          if (!loaded.image) return { id: use.id, name, content: loaded.error ?? "Failed to read image.", isError: true };
          return {
            id: use.id,
            name,
            content: `Image ${loaded.image.name} (${loaded.image.mimeType}, ${Math.round((loaded.image.size ?? 0) / 1024)} KB)`,
          };
        }
        const probe = await probeMediaFile(filePath);
        if (!probe.ok) return { id: use.id, name, content: probe.message, isError: true };
        return { id: use.id, name, content: formatMediaSummary(filePath, probe, []) };
      }

      if (inspectMode === "audio" || inspectMode === "listen") {
        const probe = await probeMediaFile(filePath);
        if (!probe.ok) return { id: use.id, name, content: probe.message, isError: true };
        const summary = formatMediaSummary(filePath, probe, []);
        if (inspectMode === "audio" && (!question || !senseCfg || probe.audioTracks.length === 0)) {
          return { id: use.id, name, content: summary };
        }
        if (probe.audioTracks.length === 0) {
          return { id: use.id, name, content: `${summary}\n\nNo audio stream found in ${path.basename(filePath)}.`, isError: true };
        }
        const clip = await extractAudioClip(filePath, { startSec, endSec, maxDurationSec: 90, format: "wav" });
        if (!clip.ok) {
          return { id: use.id, name, content: `${summary}\n\nAudio extraction failed: ${clip.error}`, isError: true };
        }
        if (!senseCfg) {
          return {
            id: use.id,
            name,
            content: `${summary}\n\nNo multimodal perception endpoint is configured to listen to this audio.`,
          };
        }
        const meta = `${summary}\nExtracted audio slice: start=${clip.startSec}s, duration=${clip.durationSec.toFixed(1)}s, 16kHz mono WAV`;
        const heard = await perceiveMedia(
          senseCfg,
          { kind: "listen", question: question || undefined, metadata: meta, audio: { data: clip.data, format: clip.format } },
          senseFetch,
        );
        if (!heard.ok) {
          return { id: use.id, name, content: `${meta}\n\n${heard.error}` };
        }
        return { id: use.id, name, content: `${meta}\n\nAudio perception (${heard.model}):\n${heard.text}` };
      }

      if (inspectMode === "ocr") {
        if (isImagePath) {
          const loaded = loadImageAttachment(filePath);
          if (!loaded.image) return { id: use.id, name, content: loaded.error ?? "Failed to read image.", isError: true };
          const localOcr = await readImageFileText(filePath);
          if (localOcr.trim() && (!question || !senseCfg)) {
            return { id: use.id, name, content: `Local OCR (${loaded.image.name}):\n${localOcr}` };
          }
          if (senseCfg) {
            const vlmOcr = await perceiveMedia(
              senseCfg,
              {
                kind: "ocr",
                question: question || undefined,
                metadata: `Image: ${loaded.image.name}`,
                images: [loaded.image],
              },
              senseFetch,
            );
            if (vlmOcr.ok) {
              const combined = localOcr.trim()
                ? `Local OCR (${loaded.image.name}):\n${localOcr}\n\nVision OCR (${vlmOcr.model}):\n${vlmOcr.text}`
                : `Vision OCR (${vlmOcr.model}):\n${vlmOcr.text}`;
              return { id: use.id, name, content: combined };
            }
            if (localOcr.trim()) return { id: use.id, name, content: `Local OCR (${loaded.image.name}):\n${localOcr}` };
            return { id: use.id, name, content: `No legible text extracted (${vlmOcr.error}).` };
          }
          return {
            id: use.id,
            name,
            content: localOcr.trim()
              ? `Local OCR (${loaded.image.name}):\n${localOcr}`
              : `No text could be read from ${loaded.image.name}.`,
          };
        }
        const extracted = await extractVideoFrames(filePath, { startSec, endSec, count, maxWidth });
        if (!extracted.probe?.ok && !extracted.ok) {
          return { id: use.id, name, content: extracted.error || extracted.manifest, isError: true };
        }
        const batch = await readRasterBatch(
          extracted.frames.map((frame, i) => ({ id: String(i), bytes: Buffer.from(frame.data, "base64") })),
        );
        const frameText = extracted.frames
          .map((frame, i) => {
            const txt = batch.get(String(i))?.trim();
            return txt ? `[${frame.name}]\n${txt}` : "";
          })
          .filter(Boolean)
          .join("\n\n");
        if (frameText && (!question || !senseCfg)) {
          return { id: use.id, name, content: `${extracted.manifest}\n\nLocal OCR:\n${frameText}` };
        }
        if (senseCfg && extracted.frames.length > 0) {
          const vlmOcr = await perceiveMedia(
            senseCfg,
            { kind: "ocr", question: question || undefined, metadata: extracted.manifest, images: extracted.frames },
            senseFetch,
          );
          if (vlmOcr.ok) {
            return {
              id: use.id,
              name,
              content: frameText
                ? `${extracted.manifest}\n\nLocal OCR:\n${frameText}\n\nVision OCR (${vlmOcr.model}):\n${vlmOcr.text}`
                : `${extracted.manifest}\n\nVision OCR (${vlmOcr.model}):\n${vlmOcr.text}`,
            };
          }
        }
        return { id: use.id, name, content: frameText ? `${extracted.manifest}\n\nLocal OCR:\n${frameText}` : extracted.manifest };
      }

      if (inspectMode === "see" && isImagePath) {
        const loaded = loadImageAttachment(filePath);
        if (!loaded.image) return { id: use.id, name, content: loaded.error ?? "Failed to read image.", isError: true };
        const meta = `Image: ${loaded.image.name} (${loaded.image.mimeType}, ${Math.round((loaded.image.size ?? 0) / 1024)} KB)`;
        if (senseCfg) {
          const seen = await perceiveMedia(
            senseCfg,
            { kind: "see", question: question || undefined, metadata: meta, images: [loaded.image] },
            senseFetch,
          );
          if (seen.ok) {
            return {
              id: use.id,
              name,
              content: `${meta}\n\nVisual inspection (${seen.model}):\n${seen.text}`,
              ...(policy.mediaSense?.inputs?.images !== false ? { images: [loaded.image] } : {}),
            };
          }
        }
        const ocrFallback = await readImageFileText(filePath);
        return {
          id: use.id,
          name,
          content: ocrFallback.trim()
            ? `${meta}\n\nLocal OCR fallback:\n${ocrFallback}`
            : `${meta}\n\nNo visual perception model is available on this endpoint and no legible text was found locally.`,
          ...(policy.mediaSense?.inputs?.images !== false ? { images: [loaded.image] } : {}),
        };
      }

      if (inspectMode === "watch") {
        const extracted = await extractVideoFrames(filePath, { startSec, endSec, count, maxWidth });
        if (!extracted.probe?.ok && !extracted.ok) {
          return { id: use.id, name, content: extracted.error || extracted.manifest, isError: true };
        }
        const hasAudio = Boolean(extracted.probe?.ok && extracted.probe.audioTracks.length > 0);
        const clip = hasAudio
          ? await extractAudioClip(filePath, { startSec, endSec, maxDurationSec: 90, format: "wav" })
          : undefined;
        const meta = clip?.ok
          ? `${extracted.manifest}\nExtracted audio slice: start=${clip.startSec}s, duration=${clip.durationSec.toFixed(1)}s, 16kHz mono WAV`
          : extracted.manifest;
        if (senseCfg && (extracted.frames.length > 0 || clip?.ok)) {
          const watched = await perceiveMedia(
            senseCfg,
            {
              kind: "watch",
              question: question || undefined,
              metadata: meta,
              images: extracted.frames,
              ...(clip?.ok ? { audio: { data: clip.data, format: clip.format } } : {}),
            },
            senseFetch,
          );
          if (watched.ok) {
            return {
              id: use.id,
              name,
              content: `${meta}\n\nAudiovisual inspection (${watched.model}):\n${watched.text}`,
              ...(extracted.frames.length > 0 && policy.mediaSense?.inputs?.images !== false ? { images: extracted.frames } : {}),
            };
          }
          return { id: use.id, name, content: `${meta}\n\n${watched.error}` };
        }
        return {
          id: use.id,
          name,
          content: meta,
          ...(extracted.frames.length > 0 ? { images: extracted.frames } : {}),
        };
      }

      const extracted = await extractVideoFrames(filePath, { startSec, endSec, count, maxWidth });
      if (!extracted.probe?.ok && !extracted.ok) {
        return { id: use.id, name, content: extracted.error || extracted.manifest, isError: true };
      }
      if ((inspectMode === "see" || policy.mediaSense?.inputs?.images === false) && senseCfg && extracted.frames.length > 0) {
        const seen = await perceiveMedia(
          senseCfg,
          { kind: "see", question: question || undefined, metadata: extracted.manifest, images: extracted.frames },
          senseFetch,
        );
        if (seen.ok) {
          return {
            id: use.id,
            name,
            content: `${extracted.manifest}\n\nVisual inspection (${seen.model}):\n${seen.text}`,
            ...(policy.mediaSense?.inputs?.images !== false ? { images: extracted.frames } : {}),
          };
        }
      }
      return {
        id: use.id,
        name,
        content: extracted.manifest,
        ...(extracted.frames.length > 0 ? { images: extracted.frames } : {}),
      };
    }
    if (name === "write_file") {
      const filePath = resolveWorkspacePath(typeof use.input.path === "string" ? use.input.path : "", cwd, folders, sandbox);
      const content = typeof use.input.content === "string" ? use.input.content : "";
      captureRewindFile(policy.sessionId, filePath);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      if (sandbox === "off") fs.writeFileSync(filePath, content, "utf8");
      else writeWithoutFollowing(filePath, content);
      return { id: use.id, name, content: `Wrote ${filePath} (${content.length} chars)` };
    }
    if (name === "computer") {
      const raw = use.input ?? {};
      const result = await runComputerAction(
        {
          action: typeof raw.action === "string" ? raw.action : "",
          app: typeof raw.app === "string" ? raw.app : undefined,
          x: typeof raw.x === "number" ? raw.x : undefined,
          y: typeof raw.y === "number" ? raw.y : undefined,
          text: typeof raw.text === "string" ? raw.text : undefined,
          key: typeof raw.key === "string" ? raw.key : undefined,
          dx: typeof raw.dx === "number" ? raw.dx : undefined,
          dy: typeof raw.dy === "number" ? raw.dy : undefined,
          computer: policy.computer,
          mode: policy.mode,
          sandbox: policy.sandbox,
          allowed: true,
        },
        policy.computerIo,
      );
      return { id: use.id, name, content: result.message, isError: !result.ok };
    }
    if (name === "run_command") {
      const command = typeof use.input.command === "string" ? use.input.command : "";
      if (!command.trim()) throw new Error("command is required");
      const refusal = shellGuiBlock({
        command,
        computer: policy.computer,
        mode: policy.mode,
        sandbox: policy.sandbox,
        platform: policy.platform,
      });
      if (refusal) return { id: use.id, name, content: refusal, isError: true };
      const runCwd = resolveWorkspacePath(typeof use.input.cwd === "string" ? use.input.cwd : cwd, cwd, folders, sandbox);
      return await new Promise<CustomToolResult>((resolve) => {
        /*
         * `exec` used to run this, and its `timeout` and `signal` both stop the
         * shell by pid — the one process a runaway command is not. The shell
         * exits, the loop it started is reparented to init, and it runs on.
         * `exec` also drops `detached` on the floor (execFile forwards only a
         * fixed set of options), so the shell could never lead a group. `spawn`
         * with a shell does honour it: cancel and timeout take the group.
         */
        let timer: NodeJS.Timeout | undefined;
        let stopped = false;
        let out = "";
        const child = spawn(command, {
          cwd: runCwd,
          shell: true,
          // A custom bot writes this command, so the shell is the agent's. It
          // gets the same environment a vendor child gets — the person's login
          // and PATH, without the desk's bridge token, state paths or the
          // vendor login in its vault. With no `env` at all it inherited the
          // lot, and `printenv WORKHORSE_BRIDGE_TOKEN` was a valid command.
          env: withDeskToolEnv(withoutWorkhorsePrivateEnv(process.env)),
          stdio: ["ignore", "pipe", "pipe"],
          ...groupSpawnOptions(),
        });
        const collect = (chunk: Buffer | string) => {
          if (out.length >= RUN_COMMAND_MAX_OUTPUT) return;
          out += String(chunk);
          if (out.length > RUN_COMMAND_MAX_OUTPUT) out = headWithoutSplit(out, RUN_COMMAND_MAX_OUTPUT);
        };
        // Decoded per stream, so a character split across two pipe reads is
        // joined again. String(chunk) decoded each read alone and turned the
        // halves of an é or a € into replacement marks.
        child.stdout?.setEncoding("utf8");
        child.stderr?.setEncoding("utf8");
        child.stdout?.on("data", collect);
        child.stderr?.on("data", collect);
        function stop() {
          stopped = true;
          stopProcessGroup(child);
        }
        function finish(code: number | null, signal: NodeJS.Signals | null, error?: Error) {
          if (timer) clearTimeout(timer);
          policy.signal?.removeEventListener("abort", stop);
          const cancelled = Boolean(policy.signal?.aborted) || stopped;
          const text = out.trim();
          const failed = Boolean(error) || cancelled || (code ?? 0) !== 0;
          const why = error
            ? error.message.slice(0, 1_000)
            : cancelled
              ? "Command cancelled"
              : `(exit ${code ?? signal ?? 0})`;
          resolve({ id: use.id, name, content: text || why, ...(failed ? { isError: true } : {}) });
        }
        child.on("error", (error) => finish(null, null, error));
        child.on("close", (code, signal) => finish(code, signal));
        trackProcessGroup(child, policy.sessionId ?? "");
        if (policy.signal?.aborted) stop();
        else policy.signal?.addEventListener("abort", stop, { once: true });
        timer = setTimeout(stop, RUN_COMMAND_TIMEOUT_MS);
      });
    }
    throw new Error(`Unknown tool ${name}`);
  } catch (error) {
    return {
      id: use.id,
      name,
      content: error instanceof Error ? error.message : String(error),
      isError: true,
    };
  }
}

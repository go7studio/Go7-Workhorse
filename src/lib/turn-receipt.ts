import { pathFromToolText, splitToolLine, stripPathSizeSuffix, toolIsFinished } from "./grok-events";
import { editPathKey, fileNameFromPath, isWriteToolTitle, looksLikePath, writeChangeKind } from "./project-edits";
import { workerNameFromTitle } from "./subagents";
import { canonicalToolKey, prettyToolStatus, toolNameKey } from "./tool-labels";
import { explicitToolPath, isToolPath } from "./tool-path";
import type { TranscriptBlock } from "./turns";
import type { ChatMessage } from "./types";

export type TurnReceiptFile = {
  path: string;
  displayPath: string;
  name: string;
  kind: "created" | "edited";
  edits: number;
  failed: boolean;
};

export type TurnReceiptCommand = {
  id: string;
  label: string;
  status: "passed" | "failed" | "running";
  isCheck: boolean;
};

export type TurnReceiptWorker = {
  childId: string;
  name: string;
  model?: string;
  status: string;
  folder?: string;
  changedFiles?: string[];
  conflictFiles?: string[];
  leftInFolder?: number;
  verification?: { label: string; tone: "pass" | "fail" | "warn"; title: string } | null;
};

export type TurnReceiptVerifyState = "passed" | "failed" | "unverified" | "commands" | "workers";

export type TurnReceipt = {
  files: TurnReceiptFile[];
  commands: TurnReceiptCommand[];
  checks: TurnReceiptCommand[];
  workers: TurnReceiptWorker[];
  conflicts: string[];
  uncommittedCount: number;
  uncommittedWorktrees: number;
  verifyState: TurnReceiptVerifyState;
  verifyLabel: string;
  verifyTone: "pass" | "fail" | "warn" | "neutral";
};

const EXECUTE_HEAD = /^(?:execute|execute_command|bash|shell|zsh|cmd|powershell|pwsh|terminal|exec|run_command|runcommand|run_terminal_command|command)$/;

const DESK_TOOL_KEYS = new Set([
  "list_chats",
  "read_chat",
  "ask_chat",
  "spawn_agent",
  "spawn_subagent",
  "get_command_or_subagent_output",
  "await_agents",
  "list_bots",
  "query_capacity",
  "token_usage",
  "delegate",
  "list_tools",
  "detect_custom",
  "setup_custom_bot",
  "delete_bot",
  "list_references",
  "add_reference",
  "delete_reference",
  "list_skills",
  "read_skill",
  "list_api_tools",
  "call_api_tool",
  "list_projects",
  "create_project",
  "move_chat",
  "rename_chat",
  "rename_project",
  "delete_chat",
  "delete_project",
  "request_permission",
  "request_vendor",
]);

const CHECK_COMMAND_RE =
  /\b(?:npm\s+(?:test|run\s+(?:verify|test|build|lint|typecheck|check|probe:sqlite|eval:validate)\b)|pnpm\s+(?:test|build|lint|typecheck|verify)|yarn\s+(?:test|build|lint|typecheck|verify)|bun\s+(?:test|run\s+(?:test|build|lint|typecheck|verify))|npx\s+(?:tsc|tsx\b[^\n]*\.test\.ts|vitest|jest|playwright|eslint)|tsc\b|node\s+--test\b|tsx\s+[^\n]*\.test\.ts\b|vitest\b|jest\b|pytest\b|cargo\s+(?:test|check|clippy)\b|go\s+test\b|eslint\b|ruff\s+check\b|mypy\b|swift\s+(?:build|test)\b|codesign\s+--verify\b)/i;

export function isExecuteToolTitle(title: string): boolean {
  const trimmed = title.trim();
  if (!trimmed || isWriteToolTitle(trimmed)) return false;
  if (/^\s*workhorse[_.:]/i.test(trimmed)) return false;
  const canonical = canonicalToolKey(trimmed);
  if (DESK_TOOL_KEYS.has(canonical)) return false;
  const key = toolNameKey(trimmed);
  if (!key) return false;
  if (EXECUTE_HEAD.test(key)) return true;
  const head = key.split("_")[0] ?? "";
  return EXECUTE_HEAD.test(head) || trimmed.toLowerCase().startsWith("execute `");
}

export function isCheckCommand(text: string): boolean {
  return CHECK_COMMAND_RE.test(text);
}

/** Reject echo/printf-only commands so `echo "npm test"` cannot fake verification. */
export function isEchoOnlyCommand(command: string): boolean {
  const firstLine = command.split(/\r?\n/).find((line) => line.trim())?.trim() ?? "";
  if (!firstLine) return false;
  const cleaned = firstLine.replace(/^\$\s*/, "").trim();
  if (!/^(?:echo|printf)\b/i.test(cleaned)) return false;
  return !/[;&|]{1,2}|`|\$\(/.test(cleaned);
}

export function extractRawExecuteCommand(
  title: string,
  status: string,
  detail: string,
  toolDetail?: string,
): string {
  const backtick = title.match(/`([^`]+)`/)?.[1]?.trim();
  if (backtick) return backtick;
  const source = (
    detail ||
    toolDetail ||
    (status && !toolIsFinished(status) && prettyToolStatus(status) !== "failed" ? status : "") ||
    title
  ).trim();
  const firstLine = source.split(/\r?\n/).find((line) => line.trim())?.trim() || source;
  return firstLine.replace(/^\$\s*/, "");
}

/** False when a reused child moved onto a different correlated run than the marker recorded. */
export function workerMatchesMarker(
  marker: { correlationId?: string },
  child?: { agentRun?: { correlationId?: string } } | null,
): boolean {
  const markerCorr = marker.correlationId?.trim();
  const childCorr = child?.agentRun?.correlationId?.trim();
  if (!markerCorr || !childCorr) return true;
  return markerCorr === childCorr;
}

/** True only when a tool list still has an unrecovered write or command failure on its latest attempt. */
export function hasUnresolvedToolFailure(
  tools: ReadonlyArray<Pick<ChatMessage, "text" | "toolStatus" | "toolDetail">>,
  cwd?: string,
): boolean {
  const writeFailed = new Map<string, boolean>();
  const cmdFailed = new Map<string, boolean>();
  for (const msg of tools) {
    const line = splitToolLine(msg.text);
    const statusLabel = prettyToolStatus(line.status || msg.toolStatus || "");
    const failed = msg.toolStatus === "failed" || statusLabel === "failed";
    if (isWriteToolTitle(line.title)) {
      const resolved = resolveWritePath(msg.text, line.title, line.status, line.detail, msg.toolDetail);
      const key = resolved ? editPathKey(resolved) : "";
      if (key) writeFailed.set(key, failed);
      continue;
    }
    if (isExecuteToolTitle(line.title)) {
      const rawCmd = extractRawExecuteCommand(line.title, line.status, line.detail, msg.toolDetail);
      const key = `${cwd ?? ""}\0${rawCmd.trim()}`;
      cmdFailed.set(key, failed);
    } else if (failed) {
      return true;
    }
  }
  return [...writeFailed.values()].some(Boolean) || [...cmdFailed.values()].some(Boolean);
}

/** Strip cwd prefix using slash-normalized matching so Windows and POSIX paths format consistently. */
export function displayRelativePath(filePath: string, cwd?: string): string {
  const cleaned = stripPathSizeSuffix(filePath).trim();
  if (!cleaned) return "";
  const base = (cwd ?? "").trim();
  if (!base) return cleaned;
  const normFile = cleaned.replaceAll("\\", "/").replace(/\/{2,}/g, "/").replace(/\/+$/, "");
  const normBase = base.replaceAll("\\", "/").replace(/\/{2,}/g, "/").replace(/\/+$/, "");
  if (!normBase) return cleaned;
  if (normFile.toLowerCase() === normBase.toLowerCase()) return cleaned;
  if (normFile.toLowerCase().startsWith(`${normBase.toLowerCase()}/`)) {
    return normFile.slice(normBase.length + 1);
  }
  return cleaned;
}

function resolveWritePath(rawText: string, title: string, status: string, detail: string, toolDetail?: string): string {
  const fromDetail = explicitToolPath(toolDetail);
  if (fromDetail) return stripPathSizeSuffix(fromDetail);
  const fromRaw = pathFromToolText(rawText);
  if (fromRaw && isToolPath(fromRaw)) return stripPathSizeSuffix(fromRaw);
  const candidate = detail || (looksLikePath(status) ? status : "") || pathFromToolText(title);
  if (candidate && isToolPath(candidate)) return stripPathSizeSuffix(candidate);
  return "";
}

function summarizeCommandLabel(title: string, status: string, detail: string, toolDetail?: string): string {
  const backtick = title.match(/`([^`]+)`/)?.[1]?.trim();
  if (backtick) return backtick.length <= 110 ? backtick : `${backtick.slice(0, 107).trimEnd()}...`;
  const source = (detail || toolDetail || (status && !toolIsFinished(status) && prettyToolStatus(status) !== "failed" ? status : "") || title).trim();
  const firstLine = source.split(/\r?\n/).find((line) => line.trim())?.trim() || source;
  const cleaned = firstLine.replace(/^\$\s*/, "");
  return cleaned.length <= 110 ? cleaned : `${cleaned.slice(0, 107).trimEnd()}...`;
}

/**
 * Derive a compact, factual Turn Receipt strictly from recorded tool and worker activity on one reply block.
 */
export function buildTurnReceipt(
  block: Extract<TranscriptBlock, { type: "reply" }>,
  options?: { cwd?: string; workers?: TurnReceiptWorker[] },
): TurnReceipt | null {
  const fileMap = new Map<string, TurnReceiptFile>();
  const commandMap = new Map<string, { command: TurnReceiptCommand; stepIndex: number }>();
  let lastEditStepIndex = -1;

  for (let stepIndex = 0; stepIndex < block.steps.length; stepIndex += 1) {
    const step = block.steps[stepIndex];
    if (!step || step.type !== "tool") continue;
    const msg = step.message;
    const line = splitToolLine(msg.text);
    const statusLabel = prettyToolStatus(line.status || msg.toolStatus || "");
    const failed = msg.toolStatus === "failed" || statusLabel === "failed";
    const running = !toolIsFinished(msg.toolStatus || line.status);

    if (isWriteToolTitle(line.title)) {
      const resolved = resolveWritePath(msg.text, line.title, line.status, line.detail, msg.toolDetail);
      if (!resolved) continue;
      const key = editPathKey(resolved);
      if (!key) continue;
      lastEditStepIndex = stepIndex;
      const kind = writeChangeKind(line.title, line.detail || msg.toolDetail || "") ?? "edited";
      const existing = fileMap.get(key);
      if (existing) {
        existing.edits += 1;
        // Latest write attempt determines whether the file edit ended failed.
        existing.failed = failed;
      } else {
        const displayPath = displayRelativePath(resolved, options?.cwd);
        fileMap.set(key, {
          path: resolved,
          displayPath: displayPath || resolved,
          name: fileNameFromPath(resolved) || resolved,
          kind,
          edits: 1,
          failed,
        });
      }
      continue;
    }

    if (isExecuteToolTitle(line.title)) {
      const rawCmd = extractRawExecuteCommand(line.title, line.status, line.detail, msg.toolDetail);
      const label = summarizeCommandLabel(line.title, line.status, line.detail, msg.toolDetail);
      const isCheck =
        !isEchoOnlyCommand(rawCmd) &&
        isCheckCommand(`${line.title}\n${line.detail}\n${msg.toolDetail ?? ""}\n${label}`);
      const cmdKey = `${options?.cwd?.trim() ?? ""}\0${rawCmd.trim() || msg.id}`;
      commandMap.set(cmdKey, {
        command: {
          id: msg.id,
          label,
          status: failed ? "failed" : running ? "running" : "passed",
          isCheck,
        },
        stepIndex,
      });
    }
  }

  const commandEntries = [...commandMap.values()];
  const commands = commandEntries.map((entry) => entry.command);

  const workers: TurnReceiptWorker[] = options?.workers ?? block.subagents.map((msg) => ({
    childId: msg.subagentSessionId ?? msg.id,
    name: workerNameFromTitle(msg.fromTitle || msg.text || "") || msg.fromTitle || msg.text || "Worker",
    status: msg.toolStatus || "completed",
  }));

  const conflictSet = new Set<string>();
  let uncommittedCount = 0;
  const dirtyWorktreeKeys = new Set<string>();
  const defaultCwd = options?.cwd?.trim();
  for (const worker of workers) {
    const workerCwd = worker.folder?.trim() || defaultCwd;
    if (typeof worker.leftInFolder === "number" && worker.leftInFolder > 0) {
      const wtKey = worker.folder?.trim() || worker.childId;
      if (!dirtyWorktreeKeys.has(wtKey)) {
        dirtyWorktreeKeys.add(wtKey);
        uncommittedCount += worker.leftInFolder;
      }
    }
    for (const conflict of worker.conflictFiles ?? []) {
      const cleaned = conflict.trim();
      if (cleaned) conflictSet.add(displayRelativePath(cleaned, workerCwd) || cleaned);
    }
    for (const changed of worker.changedFiles ?? []) {
      const cleaned = stripPathSizeSuffix(changed).trim();
      if (!cleaned) continue;
      const isAbsolute = cleaned.startsWith("/") || /^[A-Za-z]:[\\/]/.test(cleaned);
      const resolved =
        isAbsolute || !workerCwd
          ? cleaned
          : `${workerCwd.replace(/[\\/]+$/, "")}${workerCwd.includes("\\") ? "\\" : "/"}${cleaned.replace(/^[\\/]+/, "")}`;
      const key = editPathKey(resolved);
      if (!key || fileMap.has(key)) continue;
      const displayPath = displayRelativePath(resolved, workerCwd);
      fileMap.set(key, {
        path: resolved,
        displayPath: displayPath || cleaned,
        name: fileNameFromPath(resolved) || cleaned,
        kind: "edited",
        edits: 1,
        failed: false,
      });
    }
  }

  const files = [...fileMap.values()];
  const conflicts = [...conflictSet];
  const uncommittedWorktrees = dirtyWorktreeKeys.size;
  if (files.length === 0 && commands.length === 0 && workers.length === 0) return null;

  const checks = commands.filter((cmd) => cmd.isCheck);
  const failedChecks = checks.filter((cmd) => cmd.status === "failed");
  const failedCommands = commands.filter((cmd) => cmd.status === "failed");
  const failedWorkers = workers.filter(
    (worker) =>
      worker.status === "failed" ||
      worker.verification?.tone === "fail",
  );
  const verifiedWorkers = workers.filter((worker) => worker.verification?.tone === "pass");
  const passedCheckEntries = commandEntries.filter(
    (entry) => entry.command.isCheck && entry.command.status === "passed",
  );
  const freshPassedChecks =
    lastEditStepIndex >= 0
      ? passedCheckEntries.filter((entry) => entry.stepIndex > lastEditStepIndex).map((entry) => entry.command)
      : passedCheckEntries.map((entry) => entry.command);
  const failedFiles = files.filter((file) => file.failed);

  let verifyState: TurnReceiptVerifyState;
  let verifyLabel: string;
  let verifyTone: TurnReceipt["verifyTone"];

  if (failedChecks.length > 0) {
    verifyState = "failed";
    verifyTone = "fail";
    verifyLabel = `${failedChecks.length} ${failedChecks.length === 1 ? "check" : "checks"} failed`;
  } else if (failedCommands.length > 0) {
    verifyState = "failed";
    verifyTone = "fail";
    verifyLabel = `${failedCommands.length} ${failedCommands.length === 1 ? "command" : "commands"} failed`;
  } else if (failedWorkers.length > 0) {
    verifyState = "failed";
    verifyTone = "fail";
    verifyLabel = `${failedWorkers.length} ${failedWorkers.length === 1 ? "worker" : "workers"} failed`;
  } else if (failedFiles.length > 0) {
    verifyState = "failed";
    verifyTone = "fail";
    verifyLabel = `${failedFiles.length} ${failedFiles.length === 1 ? "edit" : "edits"} failed`;
  } else if (freshPassedChecks.length > 0) {
    verifyState = "passed";
    verifyTone = "pass";
    verifyLabel = `${freshPassedChecks.length} ${freshPassedChecks.length === 1 ? "check" : "checks"} passed`;
  } else if (verifiedWorkers.length > 0) {
    verifyState = "passed";
    verifyTone = "pass";
    verifyLabel = `Verified (${verifiedWorkers.length})`;
  } else if (files.length > 0) {
    verifyState = "unverified";
    verifyTone = "warn";
    verifyLabel = "No checks run";
  } else if (commands.length > 0) {
    verifyState = "commands";
    verifyTone = "neutral";
    verifyLabel = `${commands.length} ${commands.length === 1 ? "command" : "commands"}`;
  } else {
    verifyState = "workers";
    verifyTone = "neutral";
    verifyLabel = "";
  }

  return {
    files,
    commands,
    checks,
    workers,
    conflicts,
    uncommittedCount,
    uncommittedWorktrees,
    verifyState,
    verifyLabel,
    verifyTone,
  };
}

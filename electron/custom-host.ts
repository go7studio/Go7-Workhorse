import type { ChatImage, CrewMode, EffortLevel, McpServerConfig, PermissionGrant, PermissionMode, SandboxProfile, SessionSecurityPolicy } from "../src/lib/types";
import { buildPolicyContext } from "../src/lib/context-preface";
import { isDeskNoticeText } from "../src/lib/custom-history";
import {
  classifyElevationInput,
  elevationForBlock,
  READ_ONLY_SHELL_HINT,
  securityPolicyAnswer,
  type PermissionAnswer,
} from "../src/lib/permissions";
import { uid } from "../src/lib/id";
import { deskRoleOf, parseProviderId } from "../src/lib/subagents";
import { vendorDeclinedForBot } from "../src/lib/vendor-decline";
import { judgeComputerTool, residentComputerSeat, userDeclinedComputer } from "../src/lib/computer-seat";
import { answerComputerPermission } from "./computer-host";
import type { ComputerSeat } from "../src/lib/computer-seat";
import { withCrewModeHint, withCustomPeerHint, withHandoffHint, withLooseDeleteHint, withPermissionHint, withSpawnHint, withWriteLimitHint } from "../src/lib/workhorse-rules";
import { hydrateChatImages, hydrateHistoryMessage } from "./attachment-store";
import { enrichAttachmentsForTurn } from "./media-bridge";
import { resolveCustomApi } from "./custom-http";
import { spawnCwd } from "./spawn-cwd";
import type { GrokPromptResult } from "./grok-agent";
import type { GrokEventSink } from "./grok-host";
import { CUSTOM_NOT_CONFIGURED, streamCustomHttp, type CustomChatMessage, type CustomHttpConfig, type CustomHttpUsage } from "./custom-http";
import {
  customToolNotOffered,
  customToolOffered,
  customToolPolicy,
  executeCustomTool,
  normalizeCustomToolName,
  groupFanOutToolUses,
  headWithoutSplit,
  limitCustomToolResult,
  tailWithoutSplit,
  toolDetail,
  type CustomToolResult,
  type CustomToolUse,
} from "./custom-tools";
import { McpToolBridge } from "./mcp-tool-bridge";
import { restrictMcpServersToTools } from "../src/lib/mcp-servers";

export type CustomPromptInput = {
  sessionId: string;
  projectId?: string;
  text: string;
  images?: ChatImage[];
  model: string;
  effort: EffortLevel | null;
  cwd: string;
  mode?: PermissionMode;
  sandbox?: SandboxProfile;
  computer?: ComputerSeat;
  preface?: string;
  history?: CustomChatMessage[];
  mcpServers?: McpServerConfig[];
  securityPolicy?: SessionSecurityPolicy;
  permissionGrants?: PermissionGrant[];
  folders?: string[];
  parentId?: string;
  hidden?: boolean;
  role?: import("../src/lib/workhorse-rules").DeskRole;
  crewModes?: CrewMode[];
  spawnNames?: string[];
  customBotId?: string;
  config: CustomHttpConfig;
};

/**
 * Foreign rows are merged onto a custom list after the slice filter. Run the
 * filter again here. ACP cannot enforce a subset, so this is custom only.
 */
export function customTurnMcpServers(servers: readonly McpServerConfig[] | undefined): McpServerConfig[] {
  const list = servers ?? [];
  const wanted = [...new Set(list.flatMap((server) => server.sliceTools ?? []).map((item) => item.trim()).filter(Boolean))];
  const restricted = wanted.length > 0 ? restrictMcpServersToTools(list, wanted, "custom") : list;
  return restricted.map((server) => {
    if (server.sliceTools === undefined) return server;
    const next = { ...server };
    delete next.sliceTools;
    return next;
  });
}

export function customPrefaceForLimits(
  preface: string | undefined,
  mode?: PermissionMode,
  sandbox?: SandboxProfile,
  computer?: ComputerSeat,
): string {
  // Threaded, never read ambiently inside the shared lib — that lib also runs
  // in the renderer, where process.platform is not the machine's answer.
  const policy = buildPolicyContext({ mode, sandbox, computer, platform: process.platform });
  const head = preface?.trim() ?? "";
  if (!head) return policy;
  if (head.includes("This chat’s live desk limits")) return head;
  return `${head}\n\n${policy}`;
}

export const CUSTOM_TURN_SAFETY_DEFAULTS = {
  emergencyModelCalls: 512,
  maxElapsedMs: 2 * 60 * 60 * 1000,
  repeatedToolRounds: 5,
  failedToolRounds: 8,
  unfulfilledContinuations: 4,
  maxTranscriptChars: 240_000,
} as const;

type ResolvedCustomTurnSafety = {
  [Key in keyof typeof CUSTOM_TURN_SAFETY_DEFAULTS]: number;
};

export type CustomTurnSafetyOptions = Partial<ResolvedCustomTurnSafety> & {
  now?: () => number;
  executeTool?: typeof executeCustomTool;
};

type SafetyPause = "elapsed" | "emergency-calls" | "repeated-tools" | "failed-tools" | "no-tool-progress";

const CONTINUE_NUDGE =
  "Continue. You said you would keep looking — run the next tool now. Do not stop after announcing a search.";

export const TOKEN_LIMIT_TOOL_NUDGE =
  "Your previous response hit the output token limit (finish_reason=length) before completing its tool call, so nothing was written. Do not write the entire file in one huge tool call — split the work into smaller write_file / edit_file steps and call the first tool now.";

/** True when the model asked the user to pick or invited a next prompt — do not auto-continue. */
export function looksLikeWaitingOnUser(text: string): boolean {
  const hay = text.trim();
  if (!hay) return false;
  if (/\?\s*$/.test(hay)) return true;
  if (
    /\b(which direction|pick one|say which|tell me which|which one|which should i|your (?:pick|choice)|want me to|say the word|let me know|tell me if|just ask|feel free to ask)\b/i.test(
      hay,
    )
  ) {
    return true;
  }
  return /(?:^|\n)\s*(?:\d+[.)]|[-*])\s+\S[\s\S]{0,800}\b(which|pick|say which|want me)\b/i.test(hay);
}

/** Post-dispatch last-act: “I’ll check back” / status snapshot — do not CONTINUE_NUDGE. */
export function looksLikeDispatchCheckBack(text: string): boolean {
  const hay = text.trim();
  if (!hay) return false;
  return (
    /\b(check back|circle back|get back to you|status snapshot|sit tight|stand by)\b/i.test(hay) ||
    /\bi(?:'ll| will) wait\b/i.test(hay) ||
    /\bworkers? (are|is) (out|running|started|on (it|the))\b/i.test(hay)
  );
}

export function spawnDispatchStarted(result: { name?: string; content?: string; isError?: boolean }): boolean {
  if (result.isError) return false;
  const name = (result.name ?? "").toLowerCase();
  if (!name.includes("spawn")) return false;
  const content = result.content ?? "";
  try {
    const parsed = JSON.parse(content) as { started?: unknown };
    return parsed.started === true;
  } catch {
    return /"started"\s*:\s*true/.test(content);
  }
}

/** After all spawn calls in a dispatch round succeed with wait=false, the orchestrator turn is over. */
export function shouldEndDispatchTurn(
  results: Array<{ name?: string; content?: string; isError?: boolean }>,
): boolean {
  return results.length > 0 && results.every(spawnDispatchStarted);
}

/**
 * A dispatch turn ends on purpose the moment the workers are away, so the model
 * is never asked for a closing line. When it also wrote no prose — it thought,
 * then spawned — the chat used to show "finished without a visible reply" over
 * a turn that had just started seven workers. Say what it did instead.
 */
export function dispatchSummary(
  results: Array<{ name?: string; content?: string; isError?: boolean }>,
): string {
  const titles = results
    .filter(spawnDispatchStarted)
    .map((result) => {
      try {
        const parsed = JSON.parse(result.content ?? "") as { title?: unknown; worker?: unknown; bot?: unknown };
        const title = typeof parsed.title === "string" ? parsed.title.trim() : "";
        const worker = typeof parsed.worker === "string" ? parsed.worker.trim() : "";
        const bot = typeof parsed.bot === "string" ? parsed.bot.trim() : "";
        // This line is what the next turn remembers of the wave. It names who
        // runs each slice so a later "who did what" is read, not recalled.
        if (worker && bot) return title ? `${worker} on ${bot} (${title})` : `${worker} on ${bot}`;
        return title;
      } catch {
        return "";
      }
    })
    .filter(Boolean);
  if (titles.length === 0) return "";
  const shown = titles.slice(0, 4).join(", ");
  const rest = titles.length - 4;
  const list = rest > 0 ? `${shown} and ${rest} more` : shown;
  return `Started ${titles.length} ${titles.length === 1 ? "worker" : "workers"}: ${list}.`;
}

/** Worker already wrote enough of a report — do not keep nudging or safety-pause it. */
export function workerHasDeliverableReport(text: string): boolean {
  const hay = text.replace(/\n*Workhorse paused[\s\S]*$/i, "").trim();
  if (hay.length >= 600) return true;
  if ((hay.match(/res:\/\//g) ?? []).length >= 6) return true;
  return false;
}

export function looksLikeUnfinishedDeskTurn(
  text: string,
  stopReason?: string,
  role?: import("../src/lib/workhorse-rules").DeskRole,
): boolean {
  const reason = (stopReason ?? "").toLowerCase();
  if (reason === "max_tokens" || reason === "length") return true;
  const hay = text.trim();
  if (!hay) return false;
  if (hay.length >= 600) return false;
  if (looksLikeWaitingOnUser(hay)) return false;
  if (looksLikeDispatchCheckBack(hay)) return false;
  if (role === "worker" && workerHasDeliverableReport(hay)) return false;
  return /\b(?:(?:let me|i(?:'ll| will)|i am going to|next i(?:'ll| will)|going to)\s+(?:search|look(?:ing)?|check|read|open|inspect|run|list|find|scan|dig|keep (?:looking|searching)|try (?:another|reading|searching|checking)|take a look)|search more|look(?:ing)? more broadly|dig (?:deeper|further)|keep (?:looking|searching))\b/i.test(
    hay,
  );
}

function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, ordered(item)]),
  );
}

function shortFingerprint(value: unknown): string {
  const raw = JSON.stringify(ordered(value));
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function customToolRoundFingerprint(toolUses: CustomToolUse[], results: CustomToolResult[]): string {
  return shortFingerprint(
    toolUses.map((use, index) => ({
      name: use.name,
      input: use.input,
      result: results[index]
        ? { content: results[index].content, isError: results[index].isError === true }
        : null,
    })),
  );
}

function transcriptChars(messages: CustomChatMessage[]): number {
  return messages.reduce((total, message) => {
    let size = message.text.length;
    if (message.toolUses?.length) size += JSON.stringify(message.toolUses).length;
    if (message.toolResults?.length) {
      for (const result of message.toolResults) {
        size += result.content.length + result.name.length + 32;
      }
    }
    return total + size;
  }, 0);
}

function checkpointLine(message: CustomChatMessage): string {
  if (message.toolUses?.length) {
    return message.toolUses
      .map((tool) => `Called ${tool.name} with ${headWithoutSplit(JSON.stringify(ordered(tool.input)), 600)}`)
      .join("\n");
  }
  if (message.toolResults?.length) {
    return message.toolResults
      .map((result) => `${result.isError ? "Failed" : "Result from"} ${result.name}: ${headWithoutSplit(result.content, 900)}`)
      .join("\n");
  }
  return headWithoutSplit(message.text.trim(), 900);
}

export function compactCustomTurnTranscript(
  messages: CustomChatMessage[],
  baseMessageCount: number,
  maxChars: number = CUSTOM_TURN_SAFETY_DEFAULTS.maxTranscriptChars,
): CustomChatMessage[] {
  if (transcriptChars(messages) <= maxChars || messages.length <= baseMessageCount + 8) return messages;
  const recentStart = Math.max(baseMessageCount, messages.length - 8);
  const older = messages.slice(baseMessageCount, recentStart);
  const summary = tailWithoutSplit(older.map(checkpointLine).filter(Boolean).join("\n"), 24_000);
  const checkpoint = `Workhorse continuation checkpoint. Older tool transcript was compacted to protect the model context. Preserve this progress and continue the original task:\n${summary}`;
  const base = messages.slice(0, baseMessageCount);
  const lastBase = base.at(-1);
  if (lastBase?.role === "user") {
    base[base.length - 1] = { ...lastBase, text: `${lastBase.text}\n\n${checkpoint}` };
  } else {
    base.push({ role: "user", text: checkpoint });
  }
  return [...base, ...messages.slice(recentStart)];
}

export function isMalformedToolCallError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /malformed\b.*\btool\s*call|invalid\s+tool\s*call|tool[_ ]call.*parse|text outside a parameter/i.test(msg);
}

export function isStreamIdleTimeoutError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return (error instanceof Error && error.name === "TimeoutError") || /custom model stream timed out/i.test(msg);
}

export function isContextLengthError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /longer than the model'?s context length|maximum context length|context[_ ]length[_ ]exceeded|prompt is too long|too many tokens|exceeds? (?:the )?(?:max(?:imum)? )?context/i.test(
    msg,
  );
}

/**
 * Offload remaining inlined attachment text onto disk paths, compact older
 * in-turn tool messages, and drop the oldest replayed history turns so a
 * custom HTTP turn that hit a context-length HTTP 400 can retry cleanly.
 */
export function shrinkMessagesForContextRetry(
  messages: CustomChatMessage[],
  baseMessageCount: number,
  attempt: number,
): { messages: CustomChatMessage[]; baseMessageCount: number; changed: boolean } {
  let next = messages.map((m) => ({ ...m }));
  let nextBase = Math.min(baseMessageCount, next.length);
  let changed = false;

  for (let i = 0; i < next.length; i += 1) {
    const imgs = next[i]!.images;
    if (!imgs?.length) continue;
    let imagesChanged = false;
    const updatedImages = imgs.map((img) => {
      if (!img.text || img.directory || img.text.startsWith("Direct attention:")) return img;
      if (img.sourcePath) {
        imagesChanged = true;
        return { ...img, kind: img.kind ?? ("file" as const), text: undefined };
      }
      if (attempt >= 2 && img.text.length > 4_000) {
        imagesChanged = true;
        return {
          ...img,
          text: `${img.text.slice(0, 4_000)}\n… [truncated ${img.text.length - 4_000} chars to fit model context]`,
        };
      }
      return img;
    });
    if (imagesChanged) {
      next[i] = { ...next[i]!, images: updatedImages };
      changed = true;
    }
  }

  if (next.length > nextBase) {
    const beforeChars = transcriptChars(next);
    const compacted = compactCustomTurnTranscript(next, nextBase, attempt === 1 ? 48_000 : 16_000);
    if (compacted.length < next.length || transcriptChars(compacted) < beforeChars) {
      next = compacted;
      changed = true;
    }
  }

  if (nextBase > 1) {
    let drop = attempt === 1 ? Math.max(1, Math.ceil((nextBase - 1) / 2)) : nextBase - 1;
    if (attempt === 1) {
      while (drop < nextBase - 1 && next[drop]?.role === "assistant") drop += 1;
    }
    if (drop > 0) {
      next = next.slice(drop);
      nextBase -= drop;
      changed = true;
    }
  }

  return { messages: next, baseMessageCount: nextBase, changed };
}

function safetyPauseMessage(reason: SafetyPause): string {
  if (reason === "repeated-tools") {
    return "Workhorse paused because the same tool action kept returning the same result. Your work was not marked complete; adjust the request or send Continue to try a different approach.";
  }
  if (reason === "failed-tools") {
    return "Workhorse paused after repeated tool failures. Your work was not marked complete; fix the failing access or command, then send Continue.";
  }
  if (reason === "no-tool-progress") {
    return "Workhorse paused because the model repeatedly promised another action without calling a tool. Your work was not marked complete; send Continue to retry.";
  }
  return "Workhorse paused after an unusually long continuous run. Progress is preserved in this chat; send Continue to resume.";
}

/** The longest argument preview a permission card carries. */
export const MCP_ARGUMENTS_PREVIEW_CHARS = 400;

/** An MCP call's arguments as the card shows them: compact JSON, clipped. */
export function mcpArgumentsPreview(input: Record<string, unknown> | undefined): string | undefined {
  let text: string;
  try {
    text = JSON.stringify(input ?? {});
  } catch {
    return undefined;
  }
  if (!text || text === "{}") return undefined;
  return text.length > MCP_ARGUMENTS_PREVIEW_CHARS ? `${text.slice(0, MCP_ARGUMENTS_PREVIEW_CHARS - 1)}…` : text;
}

function positiveLimit(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Custom HTTP has no session_info / generated_title. Models rename via workhorse_rename_chat. */
export class CustomSessionHost {
  private tails = new Map<string, Promise<unknown>>();
  private aborts = new Map<string, AbortController>();
  /**
   * Open permission cards, each with the chat it belongs to. One host serves
   * every custom chat, and Stop on one of them used to answer every card on
   * the desk with deny — another chat's write failed while its card stayed up.
   */
  private waiting = new Map<string, { sessionId: string; resolve: (answer: PermissionAnswer) => void }>();

  /**
   * The sessions this host is still driving. Custom HTTP keeps no agent slot,
   * so the in-flight abort controller is the handle: it is set when the turn
   * starts and deleted in the same finally that ends it. Without this a custom
   * worker — every synthetic bot on the desk — was still declared dead by a
   * window reload, which is the whole bug the ACP hosts were fixed for.
   */
  liveSessionIds(): string[] {
    return [...this.aborts.keys()];
  }
  private readonly stream: typeof streamCustomHttp;
  private readonly safety: ResolvedCustomTurnSafety;
  private readonly now: () => number;
  private readonly executeTool: typeof executeCustomTool;

  constructor(stream = streamCustomHttp, options: CustomTurnSafetyOptions = {}) {
    this.stream = stream;
    this.executeTool = options.executeTool ?? executeCustomTool;
    this.safety = {
      emergencyModelCalls: positiveLimit(options.emergencyModelCalls, CUSTOM_TURN_SAFETY_DEFAULTS.emergencyModelCalls),
      maxElapsedMs: positiveLimit(options.maxElapsedMs, CUSTOM_TURN_SAFETY_DEFAULTS.maxElapsedMs),
      repeatedToolRounds: positiveLimit(options.repeatedToolRounds, CUSTOM_TURN_SAFETY_DEFAULTS.repeatedToolRounds),
      failedToolRounds: positiveLimit(options.failedToolRounds, CUSTOM_TURN_SAFETY_DEFAULTS.failedToolRounds),
      unfulfilledContinuations: positiveLimit(
        options.unfulfilledContinuations,
        CUSTOM_TURN_SAFETY_DEFAULTS.unfulfilledContinuations,
      ),
      maxTranscriptChars: positiveLimit(options.maxTranscriptChars, CUSTOM_TURN_SAFETY_DEFAULTS.maxTranscriptChars),
    };
    this.now = options.now ?? Date.now;
  }

  answerPermission(requestId: string, answer: PermissionAnswer): boolean {
    const wait = this.waiting.get(requestId);
    if (!wait) return answerComputerPermission(requestId, answer);
    this.waiting.delete(requestId);
    wait.resolve(answer);
    return true;
  }

  async prompt(input: CustomPromptInput, emit: GrokEventSink): Promise<GrokPromptResult> {
    const previous = this.tails.get(input.sessionId) ?? Promise.resolve();
    const run = previous.then(
      () => this.promptUnlocked(input, emit),
      () => this.promptUnlocked(input, emit),
    );
    this.tails.set(
      input.sessionId,
      run.then(
        () => undefined,
        () => undefined,
      ),
    );
    return run;
  }

  private async promptUnlocked(input: CustomPromptInput, emit: GrokEventSink): Promise<GrokPromptResult> {
    this.aborts.get(input.sessionId)?.abort();
    const abort = new AbortController();
    this.aborts.set(input.sessionId, abort);
    try {
      return await this.promptWithAbort(input, emit, abort);
    } finally {
      // The abort handle is this host's answer to "is this run still live", so
      // it has to be dropped on EVERY exit. Setup below can throw before the
      // turn's own try block, and a leaked handle would make a finished worker
      // read as running for the life of the desk.
      if (this.aborts.get(input.sessionId) === abort) this.aborts.delete(input.sessionId);
    }
  }

  private async promptWithAbort(
    input: CustomPromptInput,
    emit: GrokEventSink,
    abort: AbortController,
  ): Promise<GrokPromptResult> {
    const filteredHistory: typeof input.history = [];
    for (const item of input.history ?? []) {
      if (item.role !== "user" && item.role !== "assistant") continue;
      if (item.role === "assistant" && isDeskNoticeText(item.text ?? "")) {
        // Drop the unpaired user prompt whose only reply was that desk notice.
        const prev = filteredHistory[filteredHistory.length - 1];
        if (prev?.role === "user") filteredHistory.pop();
        continue;
      }
      filteredHistory.push(item);
    }
    const history = filteredHistory.map((item) => hydrateHistoryMessage(item));
    const priorUserTexts = history.filter((item) => item.role === "user").map((item) => item.text ?? "");
    let mode = input.mode ?? "ask";
    let sandbox = input.sandbox ?? "off";
    const computerSeatNow = () => residentComputerSeat(input.sessionId)?.computer ?? (input.computer === "on" ? "on" : "off");
    const role = input.role ?? deskRoleOf({ parentId: input.parentId, hidden: input.hidden });
    const turnImages = input.images?.length
      ? hydrateChatImages(
          await enrichAttachmentsForTurn(input.images, {
            allowImages: input.config.inputs?.images !== false,
            allowAudio: input.config.inputs?.audio === true,
            api: resolveCustomApi(input.config),
          }),
        )
      : [];
    const allowedMediaPaths = [...new Set(
      [...(input.images ?? []), ...turnImages]
        .flatMap((img) => [img.sourcePath, img.mediaPath])
        .filter((p): p is string => Boolean(p?.trim())),
    )];
    let messages: CustomChatMessage[] = [
      ...history,
      {
        role: "user",
        text: withCrewModeHint(
          withLooseDeleteHint(
            withCustomPeerHint(
              withSpawnHint(withPermissionHint(withHandoffHint(withWriteLimitHint(input.text, mode, sandbox)), role), role, priorUserTexts),
              role,
            ),
            role,
          ),
          input.crewModes,
          role,
          input.spawnNames,
        ),
        ...(turnImages.length > 0 ? { images: turnImages } : {}),
      },
    ];
    let baseMessageCount = messages.length;
    const preface = customPrefaceForLimits(input.preface, input.mode, input.sandbox, input.computer);
    /*
     * The folder this turn works in, checked the way every other vendor host
     * checks it. Claude and Codex route their cwd through spawnCwd so a folder
     * that has moved names itself; this host passed the raw path, so the same
     * missing folder came back as an ENOENT naming the command instead.
     *
     * Every place the folder leaves this function goes through here: the MCP
     * bridge, the roots the security policy measures a path against, and each
     * tool call. A dead folder reaching the bridge was the gap — the bridge
     * launches its own servers in that directory, so it must not be handed one
     * that is not there. Read at each use, not once, so a folder deleted
     * part-way through a turn is caught on the next call rather than never.
     */
    const toolCwd = () => spawnCwd(input.cwd) ?? input.cwd;
    // Auditor and helper are not offered MCP schemas, and a guessed call is refused.
    // Building the bridge would still start every server.
    const skipMcp = role === "auditor" || role === "helper";
    const mcp = skipMcp
      ? null
      : new McpToolBridge(customTurnMcpServers(input.mcpServers), { cwd: toolCwd(), sessionId: input.sessionId });
    const mcpTools = mcp ? await mcp.tools() : [];
    let text = "";
    const startedAt = this.now();
    let modelCalls = 0;
    let previousToolRound = "";
    let repeatedToolRounds = 0;
    let failedToolRounds = 0;
    let unfulfilledContinuations = 0;
    let previousContinuation = "";
    let malformedToolRetries = 0;
    let streamTimeoutRetries = 0;
    let contextOverflowRetries = 0;
    let safetyPause: SafetyPause | null = null;
    // Every HTTP call in the tool loop is its own bill, and goes out on its own
    // tagged `request` so the store adds them. Folding them into one snapshot
    // here lost the count: replace-if-nonzero kept only the last request, and
    // the store then guessed the rest from the sizes. The last prompt's size is
    // also the context the model holds now, which is a gauge, sent once at the
    // end.
    let lastUsage: CustomHttpUsage | undefined;
    let requestsBilled = 0;
    const emitRequestUsage = (usage: CustomHttpUsage) => {
      lastUsage = usage;
      requestsBilled += 1;
      emit({
        type: "usage",
        sessionId: input.sessionId,
        model: input.model || input.config.model,
        projectId: input.projectId,
        provider: "custom",
        customBotId: input.customBotId,
        source: "request",
        ...usage,
      });
    };
    const emitTurnUsage = () => {
      if (!lastUsage || requestsBilled === 0) return;
      emit({
        type: "usage",
        sessionId: input.sessionId,
        model: input.model || input.config.model,
        projectId: input.projectId,
        provider: "custom",
        customBotId: input.customBotId,
        source: "gauge",
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        contextUsed: lastUsage.inputTokens + lastUsage.cacheReadTokens,
      });
    };
    try {
      while (true) {
        if (abort.signal.aborted) throw new Error("cancelled");
        if (this.now() - startedAt >= this.safety.maxElapsedMs) {
          safetyPause = "elapsed";
          break;
        }
        if (modelCalls >= this.safety.emergencyModelCalls) {
          safetyPause = "emergency-calls";
          break;
        }
        modelCalls += 1;
        let roundChunkStarted = false;
        let emittedRoundText = false;
        let roundText = "";
        let roundThought = "";
        let result: Awaited<ReturnType<typeof streamCustomHttp>>;
        try {
          result = await this.stream(
            {
              ...input.config,
              model: input.model || input.config.model,
            },
            {
              messages,
              preface,
              effort: input.effort,
              signal: abort.signal,
              tools: mcpTools,
              role,
              sessionUser: input.sessionId,
            },
            {
              onChunk: (chunk) => {
                if (!chunk) return;
                emittedRoundText = true;
                roundText += chunk;
                const out = !roundChunkStarted && text ? `\n\n${chunk.trimStart()}` : chunk;
                roundChunkStarted = true;
                text += out;
                emit({ type: "chunk", sessionId: input.sessionId, text: out, textMode: "delta" });
              },
              onThought: (chunk) => {
                if (!chunk) return;
                roundThought += chunk;
                emit({ type: "thought", sessionId: input.sessionId, text: chunk, textMode: "delta" });
              },
            },
          );
        } catch (error) {
          if (abort.signal.aborted) throw error;
          const msg = error instanceof Error ? error.message : String(error);
          if (isMalformedToolCallError(error) && malformedToolRetries < 2) {
            malformedToolRetries += 1;
            emit({
              type: "thought",
              sessionId: input.sessionId,
              text: `\nRecovering from malformed tool call (${msg}); retrying cleanly…`,
              textMode: "delta",
            });
            messages = [
              ...messages,
              ...(roundText.trim() || roundThought.trim()
                ? [{ role: "assistant" as const, text: roundText.trim() || "(incomplete tool call)", ...(roundThought.trim() ? { reasoning: roundThought.trim() } : {}) }]
                : []),
              {
                role: "user" as const,
                text: `Your previous tool call failed host parsing (${msg}). Retry the tool call cleanly using valid parameter tags/JSON, and split very large edits into smaller calls if needed.`,
              },
            ];
            messages = compactCustomTurnTranscript(messages, baseMessageCount, this.safety.maxTranscriptChars);
            continue;
          }
          if (isStreamIdleTimeoutError(error) && streamTimeoutRetries < 1) {
            streamTimeoutRetries += 1;
            emit({
              type: "thought",
              sessionId: input.sessionId,
              text: `\nModel stream timed out (${msg}); retrying once…`,
              textMode: "delta",
            });
            messages = [
              ...messages,
              ...(roundText.trim() || roundThought.trim()
                ? [{ role: "assistant" as const, text: roundText.trim() || "(timed-out turn)", ...(roundThought.trim() ? { reasoning: roundThought.trim() } : {}) }]
                : []),
              {
                role: "user" as const,
                text: `The previous model stream timed out before finishing (${msg}). Continue cleanly — if you were writing a very large file in one tool call, split it into smaller write_file/edit_file steps.`,
              },
            ];
            messages = compactCustomTurnTranscript(messages, baseMessageCount, this.safety.maxTranscriptChars);
            continue;
          }
          if (isContextLengthError(error) && contextOverflowRetries < 2) {
            contextOverflowRetries += 1;
            const shrunk = shrinkMessagesForContextRetry(messages, baseMessageCount, contextOverflowRetries);
            if (shrunk.changed) {
              messages = shrunk.messages;
              baseMessageCount = shrunk.baseMessageCount;
              emit({
                type: "thought",
                sessionId: input.sessionId,
                text: `\nInput exceeded the model context window (${msg}); trimmed older history and offloaded large file bytes to disk paths, retrying…`,
                textMode: "delta",
              });
              continue;
            }
          }
          throw error;
        }
        malformedToolRetries = 0;
        streamTimeoutRetries = 0;
        contextOverflowRetries = 0;
        if (!emittedRoundText && result.text) {
          text = text ? `${text}\n\n${result.text.trimStart()}` : result.text;
        }
        if (result.usage) emitRequestUsage(result.usage);
        const toolUses = result.toolUses ?? [];
        if (toolUses.length === 0) {
          if (looksLikeUnfinishedDeskTurn(result.text || text, result.stopReason, role)) {
            const continuation = (result.text || text).trim().toLowerCase().replace(/\s+/g, " ");
            const tokenLimited = ["max_tokens", "length"].includes((result.stopReason ?? "").toLowerCase());
            if (!tokenLimited || !continuation || continuation === previousContinuation) {
              unfulfilledContinuations += 1;
            } else {
              unfulfilledContinuations = 0;
            }
            previousContinuation = continuation;
            if (unfulfilledContinuations >= this.safety.unfulfilledContinuations) {
              safetyPause = "no-tool-progress";
              break;
            }
            const truncatedBeforeTool = tokenLimited && !result.text.trim();
            messages = [
              ...messages,
              truncatedBeforeTool
                ? {
                    role: "assistant" as const,
                    text: "(response truncated at max_tokens before completing a tool call)",
                    ...(result.thought ? { reasoning: result.thought } : {}),
                  }
                : { role: "assistant" as const, text: result.text || text, reasoning: result.thought },
              { role: "user" as const, text: truncatedBeforeTool ? TOKEN_LIMIT_TOOL_NUDGE : CONTINUE_NUDGE },
            ];
            messages = compactCustomTurnTranscript(messages, baseMessageCount, this.safety.maxTranscriptChars);
            continue;
          }
          break;
        }
        unfulfilledContinuations = 0;
        previousContinuation = "";
        const results: CustomToolResult[] = [];
        const toolGroups = groupFanOutToolUses(toolUses);
        const executeSpawnUse = async (use: CustomToolUse): Promise<CustomToolResult> => {
          const detail = toolDetail(use);
          emit({
            type: "tool",
            sessionId: input.sessionId,
            toolCallId: use.id,
            title: use.name,
            status: "running",
            detail: detail.detail,
          });
          const executed = limitCustomToolResult(
            await this.executeTool(use, {
              mode,
              sandbox,
              cwd: toolCwd(),
              sessionId: input.sessionId,
              folders: input.folders,
              parentId: input.parentId,
              hidden: input.hidden,
              role,
              signal: abort.signal,
              allowedMediaPaths,
            }),
          );
          emit({
            type: "tool",
            sessionId: input.sessionId,
            toolCallId: use.id,
            title: use.name,
            status: executed.isError ? "failed" : "completed",
            detail: executed.content.slice(0, 240),
          });
          return executed;
        };
        for (const group of toolGroups) {
          // Stop ends the batch, not only the call in flight. The loop used to
          // check only between model calls, so after Stop killed a command the
          // write queued behind it in the same reply still ran.
          if (abort.signal.aborted) throw new Error("cancelled");
          if (group.length > 1 && group.every((use) => use.name === "workhorse_spawn_agent" || use.name.endsWith("spawn_agent"))) {
            results.push(...(await Promise.all(group.map((use) => executeSpawnUse(use)))));
            continue;
          }
          const use = group[0]!;
          const detail = toolDetail(use);
          emit({
            type: "tool",
            sessionId: input.sessionId,
            toolCallId: use.id,
            title: use.name,
            status: "running",
            detail: detail.detail,
          });
          // A role runs only what its catalog offered — MCP tools included, and
          // before any card, so nobody is asked to approve a call that must
          // not run for this seat.
          if (!customToolOffered(use.name, role)) {
            results.push({ id: use.id, name: use.name, content: customToolNotOffered(use.name, role), isError: true });
            emit({
              type: "tool",
              sessionId: input.sessionId,
              toolCallId: use.id,
              title: use.name,
              status: "failed",
              detail: "not offered to this role",
            });
            continue;
          }
          const spawnTarget =
            use.name === "workhorse_request_vendor"
              ? parseProviderId(String(use.input.vendor ?? use.input.provider ?? use.input.name ?? ""))
              : null;
          if (spawnTarget && spawnTarget !== "custom") {
            const vendorName = { grok: "Grok", claude: "Claude", codex: "Codex", cursor: "Cursor", gemini: "Gemini" }[spawnTarget];
            const requestId = uid("perm");
            emit({
              type: "permission",
              sessionId: input.sessionId,
              requestId,
              tool: use.name,
              detail: `${vendorName} will run inside this conversation.`,
              vendor: { provider: spawnTarget, name: vendorName, status: "ok" },
            });
            const answer = await new Promise<PermissionAnswer>((resolve) => {
              this.waiting.set(requestId, { sessionId: input.sessionId, resolve });
            });
            if (answer === "deny") {
              results.push({
                id: use.id,
                name: use.name,
                content: vendorDeclinedForBot(vendorName),
                isError: true,
              });
              emit({
                type: "tool",
                sessionId: input.sessionId,
                toolCallId: use.id,
                title: use.name,
                status: "failed",
                detail: `${vendorName} denied`,
              });
              continue;
            }
            if (use.name === "workhorse_request_vendor") {
              results.push({
                id: use.id,
                name: use.name,
                content: JSON.stringify({
                  ok: true,
                  allowed: true,
                  vendor: vendorName,
                  howToUse: `${vendorName} is allowed for this chat. Spawn or ask it now.`,
                }),
              });
              emit({
                type: "tool",
                sessionId: input.sessionId,
                toolCallId: use.id,
                title: use.name,
                status: "completed",
                detail: `${vendorName} allowed`,
              });
              continue;
            }
          }
          if (use.name === "workhorse_request_permission") {
            const classified = classifyElevationInput(use.input, { mode, sandbox });
            if (classified.kind !== "raise" || !classified.need) {
              const downgrade = classified.kind === "downgrade";
              results.push({
                id: use.id,
                name: use.name,
                content: JSON.stringify({
                  ok: true,
                  alreadyElevated: !downgrade,
                  refusedDowngrade: downgrade,
                  mode,
                  sandbox,
                  howToUse: downgrade
                    ? "This tool only raises access. You cannot lower Permission or Sandbox from here. The user does that in This chat. Do not offer to dial limits back."
                    : "This chat already has that access. Do not offer to lower Permission or Sandbox.",
                }),
              });
              emit({
                type: "tool",
                sessionId: input.sessionId,
                toolCallId: use.id,
                title: use.name,
                status: "completed",
                detail: downgrade ? "refused downgrade" : "already elevated",
              });
              continue;
            }
            const need = classified.need;
            const requestId = uid("perm");
            const reason =
              typeof use.input.reason === "string" && use.input.reason.trim()
                ? use.input.reason.trim()
                : detail.detail || "needs more access to finish the work";
            emit({
              type: "permission",
              sessionId: input.sessionId,
              requestId,
              tool: use.name,
              detail: reason,
              elevate: need,
            });
            const answer = await new Promise<PermissionAnswer>((resolve) => {
              this.waiting.set(requestId, { sessionId: input.sessionId, resolve });
            });
            if (answer === "deny") {
              results.push({
                id: use.id,
                name: use.name,
                content: JSON.stringify({ ok: false, denied: true, howToUse: "The user kept the current desk limits." }),
                isError: true,
              });
              emit({
                type: "tool",
                sessionId: input.sessionId,
                toolCallId: use.id,
                title: use.name,
                status: "failed",
                detail: "denied",
              });
              continue;
            }
            if (need.mode) mode = need.mode;
            if (need.sandbox) sandbox = need.sandbox;
            results.push({
              id: use.id,
              name: use.name,
              content: JSON.stringify({
                ok: true,
                elevated: true,
                mode,
                sandbox,
                howToUse: "Elevated. Continue the work.",
              }),
            });
            emit({
              type: "tool",
              sessionId: input.sessionId,
              toolCallId: use.id,
              title: use.name,
              status: "completed",
              detail: "elevated",
            });
            continue;
          }
          if (normalizeCustomToolName(use.name) === "computer") {
            const liveSeat = residentComputerSeat(input.sessionId);
            const verdict = judgeComputerTool(use.input, {
              computer: computerSeatNow(),
              mode: liveSeat?.mode ?? mode,
              sandbox: liveSeat?.sandbox ?? sandbox,
              grants: liveSeat?.permissionGrants ?? input.permissionGrants,
            });
            if (verdict.kind === "block") {
              results.push({ id: use.id, name: use.name, content: verdict.message, isError: true });
              emit({
                type: "tool",
                sessionId: input.sessionId,
                toolCallId: use.id,
                title: use.name,
                status: "failed",
                detail: "denied",
              });
              continue;
            }
          }
          const security = securityPolicyAnswer({
            policy: input.securityPolicy,
            tool: use.name,
            detail: detail.detail,
            path: detail.path,
            roots: [toolCwd(), ...(input.folders ?? [])],
          });
          const liveSeat = residentComputerSeat(input.sessionId);
          const decision = security.answer === "deny"
            ? "deny"
            : mcp?.has(use.name)
            ? mode === "always-approve"
              ? "once"
              : mode === "plan" || sandbox === "read-only" || sandbox === "strict"
                ? "deny"
                : "ask"
            : customToolPolicy(use, {
                mode: liveSeat?.mode ?? mode,
                sandbox: liveSeat?.sandbox ?? sandbox,
                computer: computerSeatNow(),
                grants: liveSeat?.permissionGrants
                  ? (liveSeat.permissionGrants as import("../src/lib/types").PermissionGrant[])
                  : input.permissionGrants,
                cwd: toolCwd(),
                sessionId: input.sessionId,
                folders: input.folders,
              });
          let answer: PermissionAnswer | "ask" = decision;
          const blocked = security.answer === "deny" ? null : elevationForBlock({
            mode,
            sandbox,
            tool: use.name,
            detail: detail.detail,
            path: detail.path,
          });
          // An MCP call's detail is its name alone, so the card asked the person
          // to approve `execute_command` without the command. The arguments ride
          // beside it for reading only: the detail, which the classifiers judge
          // and a session grant is keyed on, stays as it was.
          const preview = mcp?.has(use.name) ? mcpArgumentsPreview(use.input) : undefined;
          if (answer === "deny" && blocked) {
            const requestId = uid("perm");
            emit({
              type: "permission",
              sessionId: input.sessionId,
              requestId,
              tool: use.name,
              rawTool: use.name,
              detail: detail.detail,
              path: detail.path,
              ...(preview ? { preview } : {}),
              elevate: blocked,
            });
            answer = await new Promise<PermissionAnswer>((resolve) => {
              this.waiting.set(requestId, { sessionId: input.sessionId, resolve });
            });
            if (answer !== "deny") {
              if (blocked.mode) mode = blocked.mode;
              if (blocked.sandbox) sandbox = blocked.sandbox;
              answer = "once";
            }
          } else if (answer === "ask") {
            const requestId = uid("perm");
            emit({
              type: "permission",
              sessionId: input.sessionId,
              requestId,
              tool: use.name,
              rawTool: use.name,
              detail: detail.detail,
              path: detail.path,
              ...(preview ? { preview } : {}),
            });
            answer = await new Promise<PermissionAnswer>((resolve) => {
              this.waiting.set(requestId, { sessionId: input.sessionId, resolve });
            });
          }
          if (answer === "deny") {
            // The refusal is the only thing the bot reads back, so on a
            // read-only seat it carries the shape of a call that would work.
            // Told only "denied", a bot asked for the sandbox to be dropped
            // when the read it wanted was already allowed as a gh or git read.
            const denial = normalizeCustomToolName(use.name) === "computer"
              ? userDeclinedComputer(typeof use.input?.app === "string" ? use.input.app : "that app")
              : sandbox === "read-only" || sandbox === "strict"
              ? `Denied by permission/sandbox: ${use.name}. ${READ_ONLY_SHELL_HINT}`
              : `Denied by permission/sandbox: ${use.name}`;
            results.push({ id: use.id, name: use.name, content: denial, isError: true });
            emit({
              type: "tool",
              sessionId: input.sessionId,
              toolCallId: use.id,
              title: use.name,
              status: "failed",
              detail: "denied",
            });
            continue;
          }
          // An Allow that lands in the same moment as Stop does not run the call.
          if (abort.signal.aborted) throw new Error("cancelled");
          const executed = limitCustomToolResult(mcp !== null && mcp.has(use.name)
            ? await mcp.call(use, abort.signal)
            : await this.executeTool(use, {
                mode: liveSeat?.mode ?? mode,
                sandbox: liveSeat?.sandbox ?? sandbox,
                computer: computerSeatNow(),
                cwd: toolCwd(),
                sessionId: input.sessionId,
                folders: input.folders,
                parentId: input.parentId,
                hidden: input.hidden,
                role,
                signal: abort.signal,
                allowedMediaPaths,
                mediaSense: {
                  baseUrl: input.config.baseUrl,
                  apiKey: input.config.apiKey,
                  inputs: input.config.inputs,
                },
              }));
          if (abort.signal.aborted) throw new Error("cancelled");
          results.push(executed);
          emit({
            type: "tool",
            sessionId: input.sessionId,
            toolCallId: use.id,
            title: use.name,
            status: executed.isError ? "failed" : "completed",
            detail: executed.content.slice(0, 240),
          });
        }
        messages = [
          ...messages,
          {
            role: "assistant",
            text: result.text || "",
            toolUses,
            reasoning: result.thought,
            ...(result.thinking?.length ? { thinking: result.thinking } : {}),
          },
          { role: "user", text: "", toolResults: results },
        ];
        const roundFingerprint = customToolRoundFingerprint(toolUses, results);
        repeatedToolRounds = roundFingerprint === previousToolRound ? repeatedToolRounds + 1 : 1;
        previousToolRound = roundFingerprint;
        failedToolRounds = results.length > 0 && results.every((item) => item.isError) ? failedToolRounds + 1 : 0;
        if (repeatedToolRounds >= this.safety.repeatedToolRounds) {
          if (role === "worker" && workerHasDeliverableReport(text)) break;
          safetyPause = "repeated-tools";
          break;
        }
        if (failedToolRounds >= this.safety.failedToolRounds) {
          if (role === "worker" && workerHasDeliverableReport(text)) break;
          safetyPause = "failed-tools";
          break;
        }
        if (shouldEndDispatchTurn(results)) {
          if (!text.trim()) {
            const summary = dispatchSummary(results);
            if (summary) {
              text = summary;
              emit({ type: "chunk", sessionId: input.sessionId, text: summary, textMode: "delta" });
            }
          }
          break;
        }
        messages = compactCustomTurnTranscript(messages, baseMessageCount, this.safety.maxTranscriptChars);
      }
      if (safetyPause) {
        if (role === "worker" && workerHasDeliverableReport(text)) {
          emitTurnUsage();
          emit({ type: "done", sessionId: input.sessionId, stopReason: "end_turn" });
          return { text, stopReason: "end_turn" };
        }
        const message = safetyPauseMessage(safetyPause);
        const separator = text.trim() ? "\n\n" : "";
        const notice = `${separator}${message}`;
        text = `${text.trimEnd()}${notice}`;
        emit({ type: "chunk", sessionId: input.sessionId, text: notice, textMode: "delta" });
        emitTurnUsage();
        emit({ type: "done", sessionId: input.sessionId, stopReason: "safety_pause" });
        return { text, stopReason: "safety_pause" };
      }
      emitTurnUsage();
      emit({ type: "done", sessionId: input.sessionId, stopReason: "end_turn" });
      return { text, stopReason: "end_turn" };
    } catch (error) {
      if (abort.signal.aborted) {
        emitTurnUsage();
        emit({ type: "done", sessionId: input.sessionId, stopReason: "cancelled" });
        return { text, stopReason: "cancelled" };
      }
      const message = error instanceof Error ? error.message : String(error);
      emit({ type: "error", sessionId: input.sessionId, message: message || CUSTOM_NOT_CONFIGURED });
      throw error;
    } finally {
      mcp?.dispose();
      if (this.aborts.get(input.sessionId) === abort) this.aborts.delete(input.sessionId);
    }
  }

  cancel(sessionId: string): void {
    this.aborts.get(sessionId)?.abort();
    for (const [id, wait] of this.waiting) {
      if (wait.sessionId !== sessionId) continue;
      this.waiting.delete(id);
      wait.resolve("deny");
    }
  }
}

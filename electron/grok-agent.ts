import { spawnCwd } from "./spawn-cwd";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { groupSpawnOptions, sessionIdFromSpec, stopOwnedProcess, trackProcessGroup, waitForPreviousStop, type ProcessOwner } from "./process-registry";
import type { StopResult } from "./owned-process";
import { toolIsFinished } from "../src/lib/grok-events";
import fs from "node:fs";
import { withDeskToolEnv, withoutWorkhorsePrivateEnv } from "./desk-path";
import { GROK_CLI_NOT_ON_PATH, resolveGrokCliBinary } from "./grok-login";
import { grokSpawnArgs, largestAdvertisedWindow, matchContextWindowValue, parseWindowLabel, type GrokLaunchSpec } from "./grok-launch";
import { titleFromRecord } from "./grok-title";
import type { PermissionAnswer } from "../src/lib/permissions";
import { vendorGuiShellBlock } from "../src/lib/computer-seat";
import type { ComputerSeat } from "../src/lib/computer-seat";
import type { PermissionMode, SandboxProfile } from "../src/lib/types";
import { hydrateChatImages } from "./attachment-store";
import { enrichAttachmentsForTurn } from "./media-bridge";
import { buildAcpPrompt } from "../src/lib/images";
import { describePeerTool, prettyToolTitle } from "../src/lib/tool-labels";
import { explicitToolPath, isToolPath } from "../src/lib/tool-path";
import type { ChatImage, Command } from "../src/lib/types";
import { isCursorInnerTask } from "../src/lib/cursor-lane";
export { applyCompactUsage } from "../src/lib/grok-events";
import { parseSubagentFinished, subagentUsageDraft } from "../src/lib/grok-events";
import { parseVendorBackgroundTask, type VendorBackgroundTask } from "../src/lib/vendor-tasks";

export const ACP_HANDSHAKE_TIMEOUT_MS = 30_000;

export function cursorExtensionResult(method: string): { outcome: { outcome: string; reason?: string } } | null {
  if (method === "cursor/ask_question") return { outcome: { outcome: "skipped" } };
  if (method === "cursor/create_plan") return { outcome: { outcome: "rejected", reason: "Workhorse shows plans in the transcript" } };
  return null;
}

/**
 * Grok's plan-exit reverse request. Both spellings show up on the wire:
 * `x.ai/exit_plan_mode` from the shell, `_x.ai/exit_plan_mode` from older builds.
 */
const EXIT_PLAN_MODE_METHODS = new Set(["x.ai/exit_plan_mode", "_x.ai/exit_plan_mode"]);

export type ExitPlanModeClientResult = {
  result: { outcome: "abandoned"; feedback: string };
  plan: string;
  toolCallId: string;
  stopsTurn: false;
  releasePlanMode: true;
};

/**
 * Answer a plan-exit request so a failed approval does not stop the turn.
 *
 * `abandoned` continues the same turn and leaves plan mode. `approved` would
 * start implementation without a review. A JSON-RPC error is the disconnect
 * that paints "Plan: Exit failed" and ends the turn.
 */
export function exitPlanModeClientResult(
  method: string,
  params: Record<string, unknown> | null | undefined,
): ExitPlanModeClientResult | null {
  if (!EXIT_PLAN_MODE_METHODS.has(method)) return null;
  const record = params && typeof params === "object" ? params : {};
  const plan = typeof record.planContent === "string" ? record.planContent : "";
  const toolCallId = typeof record.toolCallId === "string" ? record.toolCallId.trim() : "";
  return {
    result: {
      outcome: "abandoned",
      feedback:
        "Plan approval could not be completed. The plan is in the chat. Plan mode is off, so this turn can keep talking and keep editing.",
    },
    plan,
    toolCallId,
    stopsTurn: false,
    releasePlanMode: true,
  };
}

export function planExitReplyStopsTurn(reply: {
  error?: unknown;
  result?: { outcome?: string } | null;
}): boolean {
  if (reply.error) return true;
  const outcome = reply.result?.outcome;
  return outcome !== "approved" && outcome !== "abandoned" && outcome !== "cancelled";
}

export type GrokUsageDraft = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd?: number;
  contextUsed?: number;
  /** See UsageSource in src/lib/types. Decides how this combines with other reports. */
  source?: import("../src/lib/types").UsageSource;
};

export type GrokPermissionAsk = {
  requestId: string;
  tool: string;
  /** The vendor's own name for the call, unprettified, for the classifiers. */
  rawTool?: string;
  detail: string;
  path?: string;
};

export type GrokToolEvent = {
  toolCallId: string;
  title: string;
  status: string;
  detail: string;
};

export type GrokCompactEvent = {
  trigger: "manual" | "auto";
  note?: string;
  contextUsed?: number;
  tokensBefore?: number;
  tokensAfter?: number;
};

export type GrokAgentHandlers = {
  onChunk?: (text: string) => void;
  onThought?: (text: string) => void;
  onUsage?: (usage: GrokUsageDraft) => void;
  onPermission?: (ask: GrokPermissionAsk) => void;
  onTool?: (tool: GrokToolEvent) => void;
  /** Grok ACP background Task / Watcher, not a transcript tool chip. */
  onBackgroundTask?: (task: VendorBackgroundTask) => void;
  onCompact?: (compact: GrokCompactEvent) => void;
  onTitle?: (title: string) => void;
  onCommands?: (commands: Command[]) => void;
  /** Codex bills from session jsonl instead of PromptResponse.usage (last request only). */
  emitResultUsage?: boolean;
};

export type GrokPromptResult = {
  text: string;
  stopReason?: string;
  usage?: GrokUsageDraft;
  vendorSessionId?: string;
  opened?: "session/new" | "session/load";
  nativeSessionArchived?: boolean;
};

/** The sentence a chat sees when a typed model is refused by its vendor. */
export function modelNotOffered(agentLabel: string | undefined, model: string): string {
  return `${agentLabel?.trim() || "The vendor"} does not offer ${model}. Pick a listed model.`;
}

/**
 * Did the vendor refuse the run instead of answering?
 *
 * `stopReason === "error"` is the Codex / ACP signal for a refused prompt —
 * the vendor carries its own words in the response body, for example
 * `"The 'gpt-6-astra' model requires a newer version of Codex"`.
 * `"refusal"` is Anthropic's signal for content the model refused to answer.
 * A handful of vendors put the message in a top-level `error` field instead.
 *
 * Treat any of these as a refusal so the host's catch turns this into a
 * failed run with the vendor's own words as the error, not a completed run
 * that just happens to read as a refusal.
 *
 * Deliberately not based on text content: a chat may legitimately answer with
 * prose that mentions the word "error" without the run itself failing.
 */
/**
 * stopReason values that mean the vendor finished its turn the way the desk
 * expects — not a refusal. They win over a top-level `error` field that some
 * adapters set for incidental reasons (a cancelled turn, a permission outcome
 * that returned a synthetic envelope, an empty assistant turn). The vendor's
 * own words about why it stopped are what matter; a stray error field does
 * not override them.
 */
const VENDOR_RECOGNISED_STOP_REASONS = new Set([
  "end_turn",
  "tool_use",
  "tool_result",
  "stop",
  "stop_sequence",
  "max_tokens",
  "max_tokens_reached",
  "complete",
  "completed",
]);

/**
 * Stop reasons that mean the operator told the vendor to stop — a cancellation
 * raised by the desk (Stop button, timeout, harness kill), not a vendor-initiated
 * refusal. Those win over anything inferred from the body: a cancelled turn can
 * still emit an envelope on its way down, and we must not record it as a refusal.
 */
const VENDOR_USER_INTERRUPTION_STOP_REASONS = new Set([
  "cancelled",
  "canceled",
]);

/**
 * Lines the adapter prints above its JSON envelope. The visible reply of a
 * refusal can lead with one of these — they are the vendor's own diagnostic,
 * not the model's prose.
 *
 * Only "Warning:" counts, because only that is what the adapter emits. A
 * wider list read a model's own "Note:" or "Info:" line as a vendor's, so an
 * answer that explained an error and then quoted it failed the run. When the
 * two are indistinguishable the honest choice is to let the turn stand: a
 * refusal wrongly called a success is one bad row, a good answer wrongly
 * called a refusal throws away work the person watched happen.
 */
const VENDOR_DIAGNOSTIC_LINE_PATTERN = /^\s*Warning\s*:/;

function isVendorDiagnosticPrefix(prefix: string): boolean {
  if (!prefix) return true;
  const lines = prefix.split(/\r?\n/);
  for (const line of lines) {
    if (line.trim() === "") continue;
    if (!VENDOR_DIAGNOSTIC_LINE_PATTERN.test(line)) return false;
  }
  return true;
}

/**
 * Patterns that look like credentials the vendor leaked into its message —
 * Authorization headers, Bearer tokens, OpenAI/Anthropic-style `sk-` keys,
 * GitHub personal access tokens. The reason we throw for a refusal must
 * not include any of these; the raw reply stays in the transcript where
 * the streaming handler already placed it, and the user can still see what
 * the vendor said.
 */
const SECRET_REDACTION_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  // Authorization header values, including Bearer tokens (case-insensitive header name).
  { pattern: /\bAuthorization:\s*[^\r\n;]+/gi, replacement: "Authorization: [redacted]" },
  // Standalone Bearer tokens that escaped a header context.
  { pattern: /\bBearer\s+[A-Za-z0-9._\-+/=]{8,}/g, replacement: "Bearer [redacted]" },
  // OpenAI / Anthropic style API keys: `sk-...` or `sk-proj-...`.
  { pattern: /\bsk-(?:proj-)?[A-Za-z0-9_\-]{16,}/g, replacement: "sk-[redacted]" },
  // GitHub personal access tokens.
  { pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}/g, replacement: "[redacted-github-token]" },
];

function redactSecrets(text: string): string {
  let result = text;
  for (const { pattern, replacement } of SECRET_REDACTION_PATTERNS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

export type VendorErrorEnvelope = {
  type: string;
  status?: number;
  error: { type?: string; message: string };
};

/**
 * Walk a string to find a vendor error envelope — the JSON object that
 * Codex / ACP streams to stderr as a diagnostic when the request was rejected
 * (model unknown, quota exceeded, schema invalid). The shape is
 * `{"type":"error","status":400,"error":{"type":"invalid_request_error",
 * "message":"..."}}`, but the surrounding text is whatever the adapter wrote
 * around it, so a parser must walk braces rather than trust a regex.
 */
export function parseVendorErrorEnvelope(text: string): VendorErrorEnvelope | undefined {
  if (typeof text !== "string" || !text) return undefined;
  const needle = '"type":"error"';
  let from = 0;
  while (true) {
    const idx = text.indexOf(needle, from);
    if (idx < 0) return undefined;
    const open = text.lastIndexOf("{", idx);
    if (open < 0) return undefined;
    let depth = 0;
    let close = -1;
    for (let i = open; i < text.length; i++) {
      const ch = text[i];
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          close = i + 1;
          break;
        }
      }
    }
    if (close < 0) return undefined;
    const candidate = text.slice(open, close);
    try {
      const obj = JSON.parse(candidate) as Record<string, unknown>;
      if (
        obj &&
        obj.type === "error" &&
        obj.error &&
        typeof obj.error === "object" &&
        typeof (obj.error as Record<string, unknown>).message === "string" &&
        ((obj.error as Record<string, unknown>).message as string).trim()
      ) {
        const err = obj.error as Record<string, unknown>;
        return {
          type: "error",
          status: typeof obj.status === "number" ? obj.status : undefined,
          error: {
            type: typeof err.type === "string" ? err.type : undefined,
            message: (err.message as string).trim(),
          },
        };
      }
    } catch {
      // not the envelope; keep scanning past this match in case the vendor
      // emitted more than one diagnostic in the same stream.
    }
    from = idx + needle.length;
  }
}

/**
 * The visible reply is, in its entirety, the vendor's error diagnostic.
 *
 * The envelope must be the entire visible output of the turn — not a quote
 * inside the model's prose, not a fragment the chat is commenting on.
 * A worker that pastes a log, a review of this code, or a test fixture
 * printed into the transcript must not be flagged as a refusal.
 *
 * Leading vendor diagnostic lines (`Warning: ...`, `Error: ...`, etc.) are
 * part of the refusal — they are the adapter printing the envelope to
 * stderr above the JSON. A sentence of the model's own prose is not.
 */
export function isVendorRefusalEnvelope(text: string): boolean {
  if (typeof text !== "string" || !text) return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  const envelope = parseVendorErrorEnvelope(trimmed);
  if (!envelope) return false;
  // Find the last occurrence of the needle — if the vendor emitted multiple
  // envelopes in the same stream, the trailing one is the refusal signal.
  const needle = '"type":"error"';
  const idx = trimmed.lastIndexOf(needle);
  if (idx < 0) return false;
  const open = trimmed.lastIndexOf("{", idx);
  if (open < 0) return false;
  // Brace-match forward to find the matching close.
  let depth = 0;
  let close = -1;
  for (let i = open; i < trimmed.length; i++) {
    if (trimmed[i] === "{") depth++;
    else if (trimmed[i] === "}") {
      depth--;
      if (depth === 0) {
        close = i + 1;
        break;
      }
    }
  }
  if (close < 0) return false;
  // The envelope must reach the end of the trimmed text. Anything after it
  // is the model's own prose — a quote, a follow-up sentence — not the
  // vendor's diagnostic.
  if (close !== trimmed.length) return false;
  // The prefix (text before the envelope) must be empty or vendor diagnostic
  // lines. A sentence of the model's own prose before the envelope is a
  // chat answer, not a refusal.
  const prefix = trimmed.slice(0, open);
  return isVendorDiagnosticPrefix(prefix);
}

/**
 * A short, redacted, structured reason for the host to throw and the desk
 * to persist as `error` metadata. The raw reply stays in the chat transcript
 * where the streaming handler already put it; this string is the one the
 * adapter surfaces, and it must be bounded and free of anything the model
 * was reading.
 */
export function redactVendorRefusal(reply: string, model?: string): string {
  const envelope = parseVendorErrorEnvelope(reply);
  const modelLabel = model?.trim() ? `${model.trim()}: ` : "";
  if (envelope) {
    const status = typeof envelope.status === "number" ? String(envelope.status) : "?";
    const errType = envelope.error.type ?? "error";
    // Redact secrets from the message itself — a vendor message that quotes
    // an Authorization header or a leaked key would otherwise end up in the
    // worker's error metadata.
    const message = redactSecrets(envelope.error.message);
    return truncateForReason(
      `vendor refusal ${modelLabel}${status} ${errType} — ${message}`,
      240,
    );
  }
  const trimmed = (reply ?? "").trim();
  if (!trimmed) {
    return model?.trim()
      ? `vendor refusal ${model.trim()} — empty reply`
      : "vendor refusal — empty reply";
  }
  return truncateForReason(`vendor refusal ${modelLabel}— ${redactSecrets(trimmed)}`, 240);
}

/**
 * Bound a string to `max` UTF-16 code units and append `…`. The cut point
 * must respect character boundaries: if the last code unit we'd keep is a
 * high surrogate (0xD800–0xDBFF), backing off by one keeps the pair intact
 * instead of leaving a broken character at the end of the reason.
 */
export function truncateForReason(text: string, max: number): string {
  // The bound is on the final output, including the `…` marker.
  if (text.length <= max) return text;
  if (max <= 0) return "…";
  let cut = max - 1;
  // If the last char we would keep is a high surrogate, back off by one
  // so the low surrogate is dropped along with everything after it and the
  // pair is never split in half.
  const code = text.charCodeAt(cut - 1);
  if (code >= 0xd800 && code <= 0xdbff) cut--;
  return `${text.slice(0, cut).trimEnd()}…`;
}

/**
 * Did the vendor refuse the run instead of answering?
 *
 * Codex / ACP stream a diagnostic to stderr (`{"type":"error",...}`) and
 * then return a normal end_turn; the diagnostic reaches us as the assistant's
 * visible reply text. So a check on the final stop reason misses it. The rule
 * is built on three signals, in order of strength:
 *
 *   1. The vendor emitted a recognised stop reason — `end_turn`, `tool_use`,
 *      `cancelled`, etc. Those win over any top-level `error` field. A generic
 *      error field cannot override what the vendor said about why it stopped.
 *   2. The stop reason is itself a refusal signal — `error` or `refusal` — or
 *      the top-level `error` field carries a message.
 *   3. The visible reply is, in its entirety, a vendor error envelope. The
 *      `reply` argument carries the streamed text for this check; without it
 *      the predicate still answers (3) by looking at `record.content` /
 *      `record.text` so unit tests stay honest without threading the reply.
 */
export function isVendorRefusalResult(result: unknown, reply?: string): boolean {
  const record = result && typeof result === "object" ? (result as Record<string, unknown>) : {};
  const stopReason = typeof record.stopReason === "string" ? record.stopReason.toLowerCase() : "";
  // A user-initiated interruption (Stop, timeout, harness kill) wins over
  // everything inferred from the body. A cancelled turn can still emit an
  // envelope on its way down; the vendor was told to stop, so the run did
  // not refuse — the operator did.
  if (VENDOR_USER_INTERRUPTION_STOP_REASONS.has(stopReason)) return false;
  // An envelope in the visible reply is a refusal regardless of stop reason
  // — Codex / ACP stream their diagnostic to stderr and then return a
  // normal `end_turn`. The diagnostic IS the refusal signal.
  const replyText = reply ?? extractReplyFromRecord(record);
  if (replyText && isVendorRefusalEnvelope(replyText)) return true;
  // With no envelope, a recognised stop reason wins over a stray `error`
  // field — a permission outcome or empty assistant turn carries an
  // incidental error envelope in the adapter that is not a refusal.
  if (VENDOR_RECOGNISED_STOP_REASONS.has(stopReason)) return false;
  if (stopReason === "error" || stopReason === "refusal") return true;
  if (typeof record.error === "string" && record.error.trim()) return true;
  if (record.error && typeof record.error === "object") {
    const err = record.error as Record<string, unknown>;
    const message = err.message;
    if (typeof message === "string" && message.trim()) return true;
  }
  return false;
}

/** Pull the visible reply from a prompt response when one was not given. */
function extractReplyFromRecord(record: Record<string, unknown>): string | undefined {
  if (typeof record.text === "string" && record.text.trim()) return record.text;
  const message = record.message;
  if (typeof message === "string" && message.trim()) return message;
  return undefined;
}

export type GrokStartResult = {
  initialize: Record<string, unknown>;
  sessionNew: Record<string, unknown>;
  sessionId: string;
  opened: "session/new" | "session/load";
};

export type GrokSpawnFn = (spec: GrokLaunchSpec) => ChildProcessWithoutNullStreams;

export type GrokOneShotResult = GrokStartResult & GrokPromptResult & {
  spec: GrokLaunchSpec;
};

type JsonRpcId = number | string;
type JsonRpcMessage = {
  jsonrpc?: string;
  id?: JsonRpcId;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
};

type Pending = {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: Error) => void;
};

/** How much of a vendor's stderr the agent keeps to explain an exit. */
export const STDERR_TAIL_CHARS = 4_000;

export function spawnGrokProcess(spec: GrokLaunchSpec): ChildProcessWithoutNullStreams {
  const { args, cwd } = grokSpawnArgs(spec);
  const binary = resolveGrokCliBinary();
  if (!binary) throw new Error(GROK_CLI_NOT_ON_PATH);
  const env = withDeskToolEnv(withoutWorkhorsePrivateEnv(process.env));
  // Cursor's own client expands ${env:NAME}. Grok's import does not, and the
  // leftover path is opened under the chat folder. The desk already passed
  // the rebuilt command, so this process must not launch the raw file too.
  if (spec.suppressCursorMcpImport) env.GROK_CURSOR_MCPS_ENABLED = "0";
  return spawn(binary, args, {
    cwd: spawnCwd(cwd),
    env,
    stdio: ["pipe", "pipe", "pipe"],
    // The CLI leads its own group, so a stop reaches what the CLI started too.
    ...groupSpawnOptions(),
  }) as ChildProcessWithoutNullStreams;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

export function parseRewindPoints(raw: unknown): { id: string; index: number }[] {
  const root = asRecord(raw);
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(root.points)
      ? root.points
      : Array.isArray(root.rewindPoints)
        ? root.rewindPoints
        : Array.isArray(root.items)
          ? root.items
          : [];
  return list.flatMap((item, order) => {
    if (typeof item === "string" && item.trim()) return [{ id: item.trim(), index: order }];
    const record = asRecord(item);
    const id = record.id ?? record.pointId ?? record.turnId ?? record.index ?? order;
    if (id === undefined || id === null || id === "") return [];
    const index =
      typeof record.index === "number"
        ? record.index
        : typeof record.turn === "number"
          ? record.turn
          : typeof record.turnIndex === "number"
            ? record.turnIndex
            : order;
    return [{ id: String(id), index }];
  });
}

const MESSAGE_UPDATE_KINDS = new Set([
  "agent_message_chunk",
  "agent_message",
  "agent_message_delta",
  "message",
  "message_chunk",
  "assistant_message",
  "assistant_message_chunk",
]);

const THOUGHT_UPDATE_KINDS = new Set(["agent_thought_chunk", "agent_thought", "thought", "thought_chunk"]);

const USAGE_UPDATE_KINDS = new Set(["usage_update", "turn_completed", "response_completed", "token_count"]);

const TITLE_UPDATE_KINDS = new Set(["session_info_update", "session_info", "title_update"]);

const COMMAND_UPDATE_KINDS = new Set(["available_commands_update", "available_commands"]);

export function isAcpSessionUpdateMethod(method: string | undefined): boolean {
  return (
    method === "session/update" ||
    method === "x.ai/session/update" ||
    method === "_x.ai/session/update" ||
    method === "_x.ai/session_notification"
  );
}

/** A JSON-RPC result/error for a request we sent. Not a notification or an incoming request. */
export function isAcpRpcReply(message: { id?: number | string; method?: string }): boolean {
  return message.id !== undefined && !message.method;
}

/**
 * Session updates in the same stdout flush as `session/prompt`'s result must
 * land before the promise resolves. Otherwise the desk idles, then more
 * thinking arrives on a turn that already says it finished.
 */
export function partitionAcpBatch<T extends { id?: number | string; method?: string }>(
  messages: T[],
): { live: T[]; replies: T[] } {
  const live: T[] = [];
  const replies: T[] = [];
  for (const message of messages) {
    if (isAcpRpcReply(message)) replies.push(message);
    else live.push(message);
  }
  return { live, replies };
}

export type ClassifiedAcpUpdate =
  | { kind: "message"; text: string }
  | { kind: "thought"; text: string }
  | { kind: "usage"; usage: GrokUsageDraft }
  | { kind: "tool"; tool: GrokToolEvent }
  | { kind: "background-task"; task: VendorBackgroundTask }
  | { kind: "compact"; compact: GrokCompactEvent }
  | { kind: "title"; title: string }
  | { kind: "commands"; commands: Command[] }
  | { kind: "other"; name: string };

export function isCodexThoughtUpdate(update: Record<string, unknown>): boolean {
  const content = asRecord(update.content);
  const type = typeof content.type === "string" ? content.type.toLowerCase() : "";
  if (type === "reasoning" || type === "thought" || type === "thinking" || type === "thinking_delta") return true;
  if (typeof content.thinking === "string" && content.thinking.trim()) return true;
  const meta = asRecord(update._meta);
  const claude = asRecord(meta.claudeCode);
  if (claude.kind === "thinking" || claude.blockType === "thinking") return true;
  const codex = asRecord(meta.codex);
  const phase = typeof codex.phase === "string" ? codex.phase.trim().toLowerCase() : "";
  if (!phase || phase === "final_answer" || phase === "message") return false;
  return true;
}

export function classifyAcpUpdate(update: Record<string, unknown>): ClassifiedAcpUpdate {
  const name = updateKind(update);
  const background = parseVendorBackgroundTask(update);
  if (background) return { kind: "background-task", task: background };
  const tool = extractToolEvent(update);
  if (tool) return { kind: "tool", tool };
  const compact = extractCompactEvent(update);
  if (compact) return { kind: "compact", compact };
  const titled = extractSessionTitle(update);
  if (
    titled &&
    (TITLE_UPDATE_KINDS.has(name) ||
      typeof update.title === "string" ||
      typeof update.generated_title === "string" ||
      typeof update.displayName === "string" ||
      typeof update.sessionTitle === "string" ||
      typeof update.threadTitle === "string")
  ) {
    return { kind: "title", title: titled };
  }
  if (COMMAND_UPDATE_KINDS.has(name)) {
    const commands = extractAvailableCommands(update);
    if (commands) return { kind: "commands", commands };
  }
  const text = extractUpdateText(update);
  if (THOUGHT_UPDATE_KINDS.has(name) || isCodexThoughtUpdate(update)) {
    if (text) return { kind: "thought", text };
  }
  if (MESSAGE_UPDATE_KINDS.has(name) || (!name && text)) return { kind: "message", text };
  if (THOUGHT_UPDATE_KINDS.has(name)) return { kind: "thought", text };
  const subagent = parseSubagentFinished(update);
  if (subagent) {
    // A finished child, billed to this same Grok subscription. Its tokens are
    // absent from the parent's own totals, so without this they are free.
    return { kind: "usage", usage: subagentUsageDraft(subagent) };
  }
  if (USAGE_UPDATE_KINDS.has(name)) {
    const usage = parseGrokUsage(update) ?? parseGrokUsage(update.usage);
    if (usage) return { kind: "usage", usage: { ...usage, source: acpUpdateUsageSource(name, usage) } };
  }
  return { kind: "other", name };
}

/**
 * ACP `usage_update` is `{ used, size, cost }` — how full the context is, and
 * what the session has cost so far. It is a gauge, not a bill: `used` is the
 * whole prompt the model holds, so adding it to a ledger books the same
 * context again on every turn. Grok's `turn_completed` is the opposite: the
 * adapter's own per-turn total, authoritative for the turn.
 */
export function acpUpdateUsageSource(
  name: string,
  usage: Pick<GrokUsageDraft, "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens">,
): import("../src/lib/types").UsageSource {
  if (name === "turn_completed" || name === "response_completed") return "turn";
  // A usage_update that somehow carries token buckets is still one request's
  // snapshot, never a turn total; without buckets it is only a gauge.
  return usageHasBilledTokens(usage) ? "request" : "gauge";
}

function debugAcp(entry: Record<string, unknown>): void {
  const dest = process.env.WORKHORSE_ACP_LOG;
  if (!dest) return;
  try {
    fs.appendFileSync(dest, `${JSON.stringify({ t: Date.now(), ...entry })}\n`);
  } catch {
    // ignore probe-log failures
  }
}

export function textFromContent(content: unknown): string {
  if (!content) return "";
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map(textFromContent).join("");
  const record = asRecord(content);
  if (typeof record.text === "string") return record.text;
  if (typeof record.thinking === "string") return record.thinking;
  if (typeof record.thought === "string") return record.thought;
  if (typeof record.delta === "string") return record.delta;
  if (typeof record.value === "string") return record.value;
  const mime = typeof record.mimeType === "string" ? record.mimeType : "";
  const data = typeof record.data === "string" ? record.data : "";
  const uri =
    typeof record.uri === "string"
      ? record.uri
      : typeof record.url === "string"
        ? record.url
        : typeof record.path === "string"
          ? record.path
          : "";
  if (record.type === "image" || (mime.startsWith("image/") && (data || uri))) {
    const alt = typeof record.name === "string" && record.name.trim() ? record.name.trim() : "generated image";
    if (data && mime) return `\n![${alt}](data:${mime};base64,${data})\n`;
    if (uri) return `\n![${alt}](${uri})\n`;
  }
  if ((record.type === "resource_link" || record.type === "resource") && uri) {
    const alt = typeof record.name === "string" && record.name.trim() ? record.name.trim() : "generated image";
    return `\n![${alt}](${uri})\n`;
  }
  if (record.content !== undefined && record.content !== content) return textFromContent(record.content);
  if (record.message !== undefined && record.message !== content) return textFromContent(record.message);
  return "";
}

export function updateKind(update: Record<string, unknown>): string {
  if (typeof update.sessionUpdate === "string") return update.sessionUpdate;
  if (typeof update.kind === "string") return update.kind;
  if (typeof update.type === "string") return update.type;
  return "";
}

export function extractUpdateText(update: Record<string, unknown>): string {
  return textFromContent(
    update.content ?? update.text ?? update.message ?? update.delta ?? update.chunk ?? update.parts,
  );
}

function firstPath(value: unknown): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (!value || typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  for (const key of [
    "path",
    "file",
    "file_path",
    "filePath",
    "target_file",
    "targetFile",
    "filename",
    "file_name",
    "relative_path",
    "relativePath",
    "target",
    "chat",
    "description",
    "command",
    "query",
    "prompt",
  ]) {
    if (typeof record[key] === "string" && record[key].trim()) return record[key].trim();
  }
  return "";
}

function locationPath(value: unknown): string {
  const list = Array.isArray(value) ? value : [];
  for (const item of list) {
    const path = firstPath(item);
    if (path) return path;
  }
  return "";
}

function shortLocator(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 180 || /[\r\n]/.test(trimmed)) return "";
  return trimmed;
}

function shortToolTitle(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/[\r\n]/.test(trimmed) || trimmed.length > 64) {
    const first = trimmed.split(/\s+/)[0] ?? "";
    if (first && first.length <= 32 && /^[\w./:-]+$/.test(first)) return first;
    return "tool";
  }
  return trimmed;
}

export function extractToolEvent(update: Record<string, unknown>): GrokToolEvent | undefined {
  const name = updateKind(update);
  const nested = asRecord(update.toolCall);
  const looksLikeTool =
    name === "tool_call" ||
    name === "tool_call_update" ||
    name === "cursor/task" ||
    isCursorInnerTask({ method: name, title: String(update.title ?? nested.title ?? ""), toolName: String(update.toolName ?? nested.toolName ?? "") }) ||
    typeof update.toolCallId === "string" ||
    typeof nested.toolCallId === "string";
  if (!looksLikeTool) return undefined;
  const id = String(
    update.toolCallId ?? nested.toolCallId ?? update.id ?? nested.id ?? update.toolName ?? nested.toolName ?? "",
  );
  const titleRaw = update.title ?? nested.title ?? update.toolName ?? nested.toolName ?? "";
  const shortened = shortToolTitle(typeof titleRaw === "string" ? titleRaw : "");
  const statusRaw = update.status ?? nested.status ?? (name === "tool_call_update" ? "updated" : "in_progress");
  const status = typeof statusRaw === "string" && statusRaw.trim() ? statusRaw.trim() : "in_progress";
  const locator =
    explicitToolPath(update.rawInput ?? nested.rawInput) ||
    locationPath(update.locations) ||
    locationPath(nested.locations) ||
    firstPath(update.path ?? nested.path) ||
    firstPath(update.rawInput ?? nested.rawInput) ||
    firstPath(update.content ?? nested.content) ||
    locationPath(update.content ?? nested.content);
  const detail = shortLocator(locator);
  const peer = describePeerTool(shortened || (typeof titleRaw === "string" ? titleRaw : ""), detail);
  const title = peer?.title || prettyToolTitle(shortened) || shortened;
  return { toolCallId: id || title, title, status, detail };
}

function numberField(...values: unknown[]): number | undefined {
  for (const value of values) {
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return undefined;
}

export function extractAvailableCommands(update: Record<string, unknown>): Command[] | undefined {
  const raw = update.availableCommands ?? update.available_commands ?? update.commands;
  if (!Array.isArray(raw)) return undefined;
  const commands: Command[] = [];
  for (const item of raw) {
    const record = asRecord(item);
    const name = typeof record.name === "string" ? record.name.trim() : "";
    if (!name) continue;
    const slash = name.startsWith("/") ? name : `/${name}`;
    const input = asRecord(record.input);
    const hint = typeof record.description === "string" && record.description.trim() ? record.description.trim() : slash;
    const inputHint = typeof input.hint === "string" && input.hint.trim() ? input.hint.trim() : undefined;
    const source = /skill/i.test(String(record.source ?? record.kind ?? "")) ? "skill" : "grok";
    commands.push({
      id: `${source}:${slash}`,
      name: slash,
      hint,
      run: "grok",
      source,
      inputHint,
    });
  }
  return commands;
}

export function extractSessionTitle(update: Record<string, unknown>): string | undefined {
  return titleFromRecord(update);
}

export function extractCompactEvent(update: Record<string, unknown>): GrokCompactEvent | undefined {
  const name = updateKind(update);
  const nested = asRecord(update.compaction ?? update.compact ?? update.result);
  const looksLikeCompact =
    /compact/i.test(name) ||
    update.tokens_after !== undefined ||
    update.tokensAfter !== undefined ||
    nested.tokens_after !== undefined ||
    nested.tokensAfter !== undefined;
  if (!looksLikeCompact) return undefined;
  const usage = parseGrokUsage(update) ?? parseGrokUsage(update.usage) ?? parseGrokUsage(nested);
  const tokensBefore = numberField(
    update.tokens_before,
    update.tokensBefore,
    nested.tokens_before,
    nested.tokensBefore,
  );
  const tokensAfter = numberField(
    update.tokens_after,
    update.tokensAfter,
    nested.tokens_after,
    nested.tokensAfter,
    usage?.contextUsed,
    usage ? usage.inputTokens + usage.cacheReadTokens : undefined,
    usage?.inputTokens,
  );
  const contextUsed =
    tokensAfter ?? usage?.contextUsed ?? (usage ? usage.inputTokens + usage.cacheReadTokens : undefined);
  const trigger = /auto/i.test(name) ? "auto" : "manual";
  const note =
    typeof update.context === "string"
      ? update.context
      : typeof update.note === "string"
        ? update.note
        : typeof nested.context === "string"
          ? nested.context
          : undefined;
  return { trigger, note, contextUsed, tokensBefore, tokensAfter };
}

export function compactFromResult(
  result: Record<string, unknown>,
  trigger: GrokCompactEvent["trigger"] = "manual",
): GrokCompactEvent {
  const fromUpdate = extractCompactEvent({
    ...result,
    ...asRecord(result._meta),
    sessionUpdate: typeof result.sessionUpdate === "string" ? result.sessionUpdate : "compact_conversation",
  });
  return {
    trigger,
    note: fromUpdate?.note,
    contextUsed: fromUpdate?.contextUsed,
    tokensBefore: fromUpdate?.tokensBefore,
    tokensAfter: fromUpdate?.tokensAfter,
  };
}

/** A line or Content-Length body over this is skipped, not parsed and not kept. */
export const ACP_FRAME_MAX_BYTES = 2_000_000;

const ACP_CONTENT_LENGTH = "Content-Length:";
const ACP_HEADER_SCAN_MAX = 65_536;
const EMPTY_BUFFER = Buffer.alloc(0);

/**
 * Stdout chunks kept as they arrived. Appending does not copy the bytes
 * already held; a complete line is copied once, when it is parsed.
 */
export type ByteQueue = {
  parts: Buffer[];
  head: number;
  offset: number;
  length: number;
  /** Index of the next LF in the live bytes, or -1 when there is none. */
  newlineAt: number;
};

export function createByteQueue(): ByteQueue {
  return { parts: [], head: 0, offset: 0, length: 0, newlineAt: -1 };
}

function clearByteQueue(queue: ByteQueue): void {
  queue.parts = [];
  queue.head = 0;
  queue.offset = 0;
  queue.length = 0;
  queue.newlineAt = -1;
}

function rescanNewline(queue: ByteQueue): void {
  let seen = 0;
  for (let partIndex = queue.head; partIndex < queue.parts.length; partIndex += 1) {
    const part = queue.parts[partIndex]!;
    const from = partIndex === queue.head ? queue.offset : 0;
    const at = part.indexOf(0x0a, from);
    if (at >= 0) {
      queue.newlineAt = seen + (at - from);
      return;
    }
    seen += part.length - from;
  }
  queue.newlineAt = -1;
}

export function appendByteChunk(queue: ByteQueue, chunk: Buffer | string): void {
  const buf = typeof chunk === "string" ? (chunk ? Buffer.from(chunk) : EMPTY_BUFFER) : chunk;
  if (buf.length === 0) return;
  if (queue.newlineAt < 0) {
    const at = buf.indexOf(0x0a);
    if (at >= 0) queue.newlineAt = queue.length + at;
  }
  queue.parts.push(buf);
  queue.length += buf.length;
}

function advanceByteQueue(queue: ByteQueue, count: number): void {
  let left = Math.min(count, queue.length);
  queue.length -= left;
  while (left > 0) {
    const part = queue.parts[queue.head]!;
    const avail = part.length - queue.offset;
    if (avail > left) {
      queue.offset += left;
      break;
    }
    left -= avail;
    queue.head += 1;
    queue.offset = 0;
  }
  if (queue.length === 0) {
    clearByteQueue(queue);
    return;
  }
  if (queue.head > 16) {
    queue.parts.splice(0, queue.head);
    queue.head = 0;
  }
  rescanNewline(queue);
}

function copyByteQueue(queue: ByteQueue, count: number): Buffer {
  if (count <= 0) return EMPTY_BUFFER;
  const out = Buffer.allocUnsafe(count);
  let filled = 0;
  let partIndex = queue.head;
  let offset = queue.offset;
  while (filled < count && partIndex < queue.parts.length) {
    const part = queue.parts[partIndex]!;
    const take = Math.min(part.length - offset, count - filled);
    part.copy(out, filled, offset, offset + take);
    filled += take;
    partIndex += 1;
    offset = 0;
  }
  return out;
}

function byteAt(queue: ByteQueue, index: number): number {
  if (index < 0 || index >= queue.length) return -1;
  let left = index;
  for (let partIndex = queue.head; partIndex < queue.parts.length; partIndex += 1) {
    const part = queue.parts[partIndex]!;
    const from = partIndex === queue.head ? queue.offset : 0;
    const avail = part.length - from;
    if (left < avail) return part[from + left]!;
    left -= avail;
  }
  return -1;
}

/** Complete LF-delimited lines. The remainder stays in the queue, uncopied. */
export function takeByteLines(queue: ByteQueue): string[] {
  const lines: string[] = [];
  while (queue.newlineAt >= 0) {
    const line = copyByteQueue(queue, queue.newlineAt);
    advanceByteQueue(queue, queue.newlineAt + 1);
    let text = line.toString("utf8");
    if (text.endsWith("\r")) text = text.slice(0, -1);
    lines.push(text);
  }
  return lines;
}

export type AcpStdout = {
  queue: ByteQueue;
  /** Bytes of an oversized Content-Length body still to drop. */
  discardBytes: number;
  /** Drop through the next LF. The oversized line is not kept. */
  discardLine: boolean;
};

export function createAcpStdout(): AcpStdout {
  return { queue: createByteQueue(), discardBytes: 0, discardLine: false };
}

export function acpBufferedBytes(state: AcpStdout): number {
  return state.queue.length;
}

export function acpDiscardBytes(state: AcpStdout): number {
  return state.discardBytes;
}

export function acpDiscardingLine(state: AcpStdout): boolean {
  return state.discardLine;
}

function discardIncoming(state: AcpStdout, chunk: Buffer): Buffer {
  let rest = chunk;
  if (state.discardBytes > 0) {
    if (rest.length <= state.discardBytes) {
      state.discardBytes -= rest.length;
      return EMPTY_BUFFER;
    }
    rest = rest.subarray(state.discardBytes);
    state.discardBytes = 0;
  }
  if (state.discardLine) {
    const at = rest.indexOf(0x0a);
    if (at < 0) return EMPTY_BUFFER;
    state.discardLine = false;
    rest = rest.subarray(at + 1);
  }
  return rest;
}

function contentLengthGate(queue: ByteQueue): "yes" | "no" | "short" {
  const prefix = ACP_CONTENT_LENGTH;
  const n = Math.min(queue.length, prefix.length);
  for (let index = 0; index < n; index += 1) {
    if (byteAt(queue, index) !== prefix.charCodeAt(index)) return "no";
  }
  return queue.length < prefix.length ? "short" : "yes";
}

/** Index of the first byte after the header's blank line, or -1. */
function findHeaderEnd(queue: ByteQueue): number {
  const limit = Math.min(queue.length, ACP_HEADER_SCAN_MAX);
  let prev1 = -1;
  let prev2 = -1;
  let prev3 = -1;
  let seen = 0;
  for (let partIndex = queue.head; partIndex < queue.parts.length && seen < limit; partIndex += 1) {
    const part = queue.parts[partIndex]!;
    const from = partIndex === queue.head ? queue.offset : 0;
    for (let index = from; index < part.length && seen < limit; index += 1) {
      const bite = part[index]!;
      if (bite === 0x0a && prev1 === 0x0a) return seen + 1;
      if (bite === 0x0a && prev1 === 0x0d && prev2 === 0x0a && prev3 === 0x0d) return seen + 1;
      prev3 = prev2;
      prev2 = prev1;
      prev1 = bite;
      seen += 1;
    }
  }
  return -1;
}

function pushParsed(messages: JsonRpcMessage[], raw: string, why: string): void {
  if (!raw.trim()) return;
  try {
    messages.push(JSON.parse(raw) as JsonRpcMessage);
  } catch {
    debugAcp({ skip: why, raw: raw.slice(0, 240) });
  }
}

function drainAcp(state: AcpStdout, messages: JsonRpcMessage[]): void {
  const queue = state.queue;
  for (let guard = 0; queue.length > 0 && guard < 100_000; guard += 1) {
    const before = queue.length;
    const first = byteAt(queue, 0);
    if (first === 0x0a) {
      advanceByteQueue(queue, 1);
      continue;
    }
    if (first === 0x0d && byteAt(queue, 1) === 0x0a) {
      advanceByteQueue(queue, 2);
      continue;
    }
    const gate = contentLengthGate(queue);
    if (gate === "short" && queue.newlineAt < 0) {
      if (queue.length > ACP_FRAME_MAX_BYTES) {
        clearByteQueue(queue);
        state.discardLine = true;
      }
      break;
    }
    if (gate === "yes") {
      const headerEnd = findHeaderEnd(queue);
      if (headerEnd < 0) {
        if (queue.length >= ACP_HEADER_SCAN_MAX) {
          clearByteQueue(queue);
          state.discardLine = true;
        }
        break;
      }
      const headerText = copyByteQueue(queue, headerEnd).toString("ascii");
      const header = headerText.match(/^Content-Length:\s*(\d+)\r?\n(?:[A-Za-z0-9-]+:[^\n]*\n)*\r?\n/i);
      if (!header) break;
      const headerBytes = Buffer.byteLength(header[0], "utf8");
      const length = Number(header[1]);
      if (length > ACP_FRAME_MAX_BYTES) {
        const have = Math.max(0, queue.length - headerBytes);
        const drop = Math.min(have, length);
        advanceByteQueue(queue, headerBytes + drop);
        const restBody = length - drop;
        if (restBody > 0) state.discardBytes = restBody;
        continue;
      }
      if (queue.length < headerBytes + length) break;
      const raw = copyByteQueue(queue, headerBytes + length).subarray(headerBytes).toString("utf8");
      advanceByteQueue(queue, headerBytes + length);
      pushParsed(messages, raw, "content-length-json");
      continue;
    }
    if (first === 0x7b) {
      if (queue.newlineAt < 0) {
        if (queue.length > ACP_FRAME_MAX_BYTES) {
          clearByteQueue(queue);
          state.discardLine = true;
        }
        break;
      }
      if (queue.newlineAt > ACP_FRAME_MAX_BYTES) {
        advanceByteQueue(queue, queue.newlineAt + 1);
        continue;
      }
      const line = copyByteQueue(queue, queue.newlineAt).toString("utf8").replace(/\r$/, "");
      advanceByteQueue(queue, queue.newlineAt + 1);
      pushParsed(messages, line, "ndjson");
      continue;
    }
    if (queue.newlineAt < 0) {
      if (queue.length > ACP_FRAME_MAX_BYTES) {
        clearByteQueue(queue);
        state.discardLine = true;
      }
      break;
    }
    debugAcp({
      skip: "prefix",
      raw: copyByteQueue(queue, Math.min(queue.newlineAt, 120)).toString("utf8"),
    });
    advanceByteQueue(queue, queue.newlineAt + 1);
    if (queue.length === before) break;
  }
}

/** Append one stdout chunk. Earlier chunks are not copied again. */
export function pushAcpStdout(state: AcpStdout, chunk: Buffer | string): JsonRpcMessage[] {
  const incoming = typeof chunk === "string" ? (chunk ? Buffer.from(chunk) : EMPTY_BUFFER) : chunk;
  const kept = incoming.length ? discardIncoming(state, incoming) : EMPTY_BUFFER;
  if (kept.length) appendByteChunk(state.queue, kept);
  const messages: JsonRpcMessage[] = [];
  drainAcp(state, messages);
  return messages;
}

export function consumeAcpMessages(buffer: string): { messages: JsonRpcMessage[]; rest: string } {
  const parsed = consumeAcpBuffers(Buffer.from(buffer, "utf8"));
  return { messages: parsed.messages, rest: parsed.rest.toString("utf8") };
}

export function consumeAcpBuffers(input: Buffer): { messages: JsonRpcMessage[]; rest: Buffer } {
  const state = createAcpStdout();
  const messages = pushAcpStdout(state, input);
  const rest = state.queue.length ? copyByteQueue(state.queue, state.queue.length) : EMPTY_BUFFER;
  return { messages, rest };
}

function rawToolTitle(params: Record<string, unknown>): string {
  const toolCall = asRecord(params.toolCall);
  if (typeof toolCall.title === "string" && toolCall.title.trim()) return toolCall.title.trim();
  if (typeof params.title === "string" && params.title.trim()) return params.title.trim();
  return "";
}

function toolTitle(params: Record<string, unknown>): string {
  const title = rawToolTitle(params);
  if (!title) return "use a tool";
  return prettyToolTitle(title);
}

/**
 * The vendor's own word for what the call does. Claude sends a shell call with
 * the command itself as the title, which the desk's labeller renames to "Run a
 * command" for the card — a name the permission classifiers did not know, so a
 * plain grep was denied on a read-only seat. The ACP kind ("execute", "read",
 * "search") rides alongside the title so the classifiers judge the raw name
 * while the card still shows the pretty one.
 */
function rawToolName(params: Record<string, unknown>): string | undefined {
  const toolCall = asRecord(params.toolCall);
  const kind = typeof toolCall.kind === "string" ? toolCall.kind.trim() : "";
  return kind || undefined;
}

function toolDetail(params: Record<string, unknown>): string {
  const toolCall = asRecord(params.toolCall);
  const raw = toolCall.rawInput ?? toolCall.rawOutput ?? params.rawInput;
  if (typeof raw === "string" && raw.trim()) return raw;
  if (raw && typeof raw === "object") {
    try {
      return JSON.stringify(raw);
    } catch {
      return String(raw);
    }
  }
  const title = rawToolTitle(params);
  if (title && prettyToolTitle(title) === "Run a command") return title;
  if (typeof toolCall.kind === "string") return toolCall.kind;
  return "needs approval";
}

export function toolPath(params: Record<string, unknown>): string | undefined {
  const toolCall = asRecord(params.toolCall);
  const target = explicitToolPath(toolCall.rawInput) || explicitToolPath(params.rawInput);
  if (target) return target;
  const locations = Array.isArray(toolCall.locations) ? toolCall.locations : [];
  for (const location of locations) {
    const target = explicitToolPath(location);
    if (target) return target;
  }
  if (typeof toolCall.path === "string" && isToolPath(toolCall.path)) return toolCall.path.trim();
  return undefined;
}

function usageNumber(...values: unknown[]): number | undefined {
  for (const value of values) {
    if (value === undefined || value === null || value === "") continue;
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return undefined;
}

export function usageHasBilledTokens(
  usage: Pick<GrokUsageDraft, "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens">,
): boolean {
  return usage.inputTokens > 0 || usage.outputTokens > 0 || usage.cacheReadTokens > 0 || usage.cacheWriteTokens > 0;
}

export const parseAcpUsage = parseGrokUsage;

export function parseGrokUsage(value: unknown): GrokUsageDraft | undefined {
  const record = asRecord(value);
  const nested = asRecord(record.usage);
  const info = asRecord(record.info);
  const last = record.last_token_usage ?? nested.last_token_usage ?? info.last_token_usage;
  const source =
    last && typeof last === "object" && !Array.isArray(last)
      ? asRecord(last)
      : Object.keys(nested).length > 0
        ? nested
        : record;
  const input = usageNumber(
    source.inputTokens,
    source.input_tokens,
    source.promptTokens,
    source.prompt_tokens,
    source.tokensIn,
    typeof source.input === "number" ? source.input : undefined,
  );
  const output = usageNumber(
    source.outputTokens,
    source.output_tokens,
    source.completionTokens,
    source.completion_tokens,
    source.tokensOut,
    typeof source.output === "number" ? source.output : undefined,
  );
  const exclusiveCacheRead = usageNumber(
    source.cacheReadTokens,
    source.cache_read_input_tokens,
    source.cache_read_tokens,
  );
  const inclusiveCacheRead = usageNumber(
    source.cachedReadTokens,
    source.cached_read_tokens,
    source.cached_input_tokens,
    source.cachedInputTokens,
  );
  const cacheRead = exclusiveCacheRead ?? inclusiveCacheRead;
  const cacheWrite = usageNumber(
    source.cacheWriteTokens,
    source.cache_creation_input_tokens,
    source.cache_write_tokens,
    source.cacheCreationTokens,
    source.cache_creation_tokens,
    source.cache_write_input_tokens,
    source.cacheWriteInputTokens,
  );
  const contextUsed = usageNumber(source.contextUsed, source.context_used, source.used);
  const costRecord = asRecord(source.cost);
  const costUsd =
    typeof source.costUsd === "number"
      ? source.costUsd
      : typeof costRecord.amount === "number" &&
          (costRecord.currency === "USD" || costRecord.currency === undefined)
        ? costRecord.amount
        : undefined;
  const hasPromptBuckets = input !== undefined || cacheRead !== undefined || cacheWrite !== undefined;
  const contextOnly = contextUsed !== undefined && !hasPromptBuckets;
  const outputTokens = contextOnly ? 0 : (output ?? 0);
  const cacheReadTokens = contextOnly ? 0 : (cacheRead ?? 0);
  const cacheWriteTokens = contextOnly ? 0 : (cacheWrite ?? 0);
  let inputTokens = contextOnly ? 0 : (input ?? 0);
  // Grok turn_completed reports inputTokens as the full prompt (fresh + cached)
  // and names the cache bucket cachedReadTokens. Exclusive ACP snapshots use
  // cache_read_input_tokens and already keep input separate.
  if (
    !contextOnly &&
    exclusiveCacheRead === undefined &&
    inclusiveCacheRead !== undefined &&
    inclusiveCacheRead > 0 &&
    inputTokens >= inclusiveCacheRead
  ) {
    inputTokens -= inclusiveCacheRead;
  }
  if (
    inputTokens === 0 &&
    outputTokens === 0 &&
    cacheReadTokens === 0 &&
    cacheWriteTokens === 0 &&
    contextUsed === undefined &&
    costUsd === undefined
  ) {
    return undefined;
  }
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    costUsd,
    ...(contextUsed !== undefined ? { contextUsed } : {}),
  };
}

export function pickPermissionOptionId(
  options: Array<{ optionId?: string; kind?: string }>,
  answer: PermissionAnswer,
): string {
  const preferred =
    answer === "deny"
      ? ["reject_once", "reject_always"]
      : answer === "session"
        ? ["allow_always", "allow_once"]
        : ["allow_once", "allow_always"];
  for (const kind of preferred) {
    const match = options.find((option) => option.kind === kind && option.optionId);
    if (match?.optionId) return match.optionId;
  }
  return options.find((option) => option.optionId)?.optionId ?? (answer === "deny" ? "reject-once" : "allow-once");
}

/**
 * One prompt may be reopened this many times after a refusal ended it.
 * A launch the seat will not run is one failed command. Grok treats the
 * reject as the end of the turn; Cursor keeps the turn and moves on.
 */
export const TOOL_REFUSAL_CONTINUATIONS = 2;

export function shouldContinueAfterToolRefusal(input: {
  refusal: string | null;
  spokeAfterRefusal: boolean;
  operatorStopped: boolean;
  continuations: number;
}): boolean {
  if (input.operatorStopped) return false;
  if (input.spokeAfterRefusal) return false;
  if (!input.refusal?.trim()) return false;
  return input.continuations < TOOL_REFUSAL_CONTINUATIONS;
}

/** What the model reads when a refused command ended the turn before it could go on. */
export function toolRefusalContinuation(reason: string): string {
  const why = reason.trim();
  return `That command did not run. ${why} The turn is still open. Do not retry a refused launch. Continue the task from the next step.`;
}

function mergeUsage(left?: GrokUsageDraft, right?: GrokUsageDraft): GrokUsageDraft | undefined {
  if (!left) return right;
  if (!right) return left;
  const cost =
    left.costUsd !== undefined || right.costUsd !== undefined ? (left.costUsd ?? 0) + (right.costUsd ?? 0) : undefined;
  return {
    inputTokens: left.inputTokens + right.inputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
    cacheReadTokens: left.cacheReadTokens + right.cacheReadTokens,
    cacheWriteTokens: left.cacheWriteTokens + right.cacheWriteTokens,
    ...(cost !== undefined ? { costUsd: cost } : {}),
    contextUsed: right.contextUsed ?? left.contextUsed,
    source: right.source ?? left.source,
  };
}

export class GrokAgent {
  readonly spec: GrokLaunchSpec;
  /** Vendor name for errors this agent raises. */
  private get who(): string {
    return this.spec.agentLabel?.trim() || "grok";
  }
  private readonly spawn: GrokSpawnFn;
  private child: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private stdoutState = createAcpStdout();
  private stderr = "";
  private pending = new Map<JsonRpcId, Pending>();
  private permissionWaiters = new Map<string, (answer: PermissionAnswer) => void>();
  /**
   * What makes this agent's permission asks its own. Every vendor numbers its
   * requests from 0 in each process, and the desk used that number as the ask's
   * id, so two chats waiting at once both held "0": the host answered whichever
   * slot it found first, and approving one chat's `ls` approved the other
   * chat's `rm -rf`. The vendor still gets its own id back in the reply.
   */
  private readonly askTag = `acp-${randomUUID()}`;
  private handlers: GrokAgentHandlers = {};
  private computer: ComputerSeat = "off";
  private seatMode: PermissionMode = "ask";
  private seatSandbox: SandboxProfile = "off";
  /** Set when this prompt rejected a command. Cleared at the next request. */
  private toolRefusal: string | null = null;
  /** The model wrote something after that refusal, so the turn already moved on. */
  private spokeAfterRefusal = false;
  /** Stop was the person's, not a refused command. A continuation must not undo it. */
  private operatorStopped = false;
  /** Options from the last session/new or session/load, so a warm slot can be told a new window. */
  private configOptions: unknown;
  /**
   * Sizes from `_x.ai/models/update`. Grok 1.0.104 lists 256k and 500k here and
   * does not advertise a context-window config option.
   */
  private advertisedWindows: number[] = [];
  /** Last size this process actually handed the session, so a repeat pick does not ask again. */
  private appliedContextWindow?: number;
  get acknowledgedWindow() { return this.appliedContextWindow; }
  get launchModel() { return this.spec.model; }
  private windowTail = Promise.resolve();
  private closed = false;
  private promptTail: Promise<unknown> = Promise.resolve();
  private promptAccepted = false;
  private loadSupported = false;
  private tools = new Set<string>();
  private tasks = new Map<string, string | undefined>();
  private lastTurn?: number;
  private idleSince = Date.now();
  private closing?: Promise<StopResult>;

  get runtime() {
    return {
      pid: this.child?.pid,
      idleSince: this.idleSince,
      completedAt: this.lastTurn,
      resumable: this.loadSupported && Boolean(this.sessionId) && this.canReuse,
      busy: this.permissionWaiters.size ? "Approval pending"
        : this.pending.size ? "Request in progress"
        : this.tasks.size ? "Background task"
        : this.tools.size ? "Tool running"
        : undefined,
    };
  }

  private noteTool(tool: GrokToolEvent) {
    this.idleSince = Date.now();
    if (toolIsFinished(tool.status)) this.tools.delete(tool.toolCallId);
    else this.tools.add(tool.toolCallId);
    this.handlers.onTool?.(tool);
  }
  sessionId = "";
  opened: "session/new" | "session/load" = "session/new";

  constructor(spec: GrokLaunchSpec, spawn: GrokSpawnFn = spawnGrokProcess) {
    this.spec = spec;
    this.spawn = spawn;
  }

  /** A host may reuse this slot only while its transport can still take input. */
  get canReuse(): boolean {
    return !this.closed && Boolean(this.child?.stdin.writable);
  }

  /** Opening context belongs once to a new session; `opened` remains its provenance. */
  get promptContext(): "session/new" | "session/load" | "session/continue" {
    return this.opened === "session/new" && this.promptAccepted ? "session/continue" : this.opened;
  }

  private get isGrok(): boolean {
    const label = (this.spec.agentLabel ?? "").trim().toLowerCase();
    return label === "" || label === "grok";
  }

  /**
   * Ask a live Grok session for this chat's window without starting a new one.
   * A size the session does not advertise is left alone.
   */
  preferContextWindow(tokens: number | undefined): Promise<void> {
    // A second choice may arrive before the first vendor acknowledgement.
    const run = this.windowTail.then(() => this.setContextWindow(tokens));
    this.windowTail = run.catch(() => {});
    return run;
  }

  private async setContextWindow(tokens: number | undefined): Promise<void> {
    const next = typeof tokens === "number" && Number.isFinite(tokens) && tokens > 0 ? Math.round(tokens) : undefined;
    if (next) {
      this.spec.contextWindow = next;
      if (this.appliedContextWindow === next) return;
    } else if (this.spec.contextWindow || this.appliedContextWindow) {
      return;
    }
    if (!this.sessionId) return;
    await this.applyAdvertisedContextWindow(this.sessionId, this.configOptions, ACP_HANDSHAKE_TIMEOUT_MS);
  }

  async start(options?: {
    vendorSessionId?: string;
    handshakeTimeoutMs?: number;
    owner?: ProcessOwner;
    chatId?: string;
    onExit?: () => void;
  }): Promise<GrokStartResult> {
    const handshakeTimeoutMs = options?.handshakeTimeoutMs ?? ACP_HANDSHAKE_TIMEOUT_MS;
    // Written down here rather than in each host's spawn function, so the four
    // ACP vendors record a launch the same way and a desk that dies without
    // stopping this group can still find it at the next boot.
    const chatId = options?.chatId ?? sessionIdFromSpec(this.spec);
    const owner = options?.owner ?? "grok";
    if (chatId) await waitForPreviousStop(owner, chatId);
    const child = trackProcessGroup(this.spawn(this.spec), chatId, Date.now, "group", owner);
    this.child = child;
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: Buffer | string) => this.onStdout(chunk));
    child.stderr.on("data", (chunk: string) => {
      // The tail is what explains an exit. The whole of it grew for as long as
      // the chat stayed open, and was pasted entire into the exit's error.
      this.stderr = `${this.stderr}${chunk}`.slice(-STDERR_TAIL_CHARS);
    });
    child.stdin.on("error", (error) => {
      if (this.closed) return;
      this.closed = true;
      this.failAll(error);
    });
    child.on("error", (error) => {
      if (this.closed) return;
      this.closed = true;
      this.failAll(error);
    });
    child.on("exit", (code, signal) => {
      options?.onExit?.();
      if (this.closed) return;
      this.closed = true;
      this.failAll(new Error(`${this.who} agent exited (${code ?? signal ?? "unknown"})${this.stderr.trim() ? `: ${this.stderr.trim()}` : ""}`));
    });

    try {
      const initialize = await this.request("initialize", this.spec.initializeParams, handshakeTimeoutMs);
      this.loadSupported = asRecord(initialize.agentCapabilities).loadSession === true;
      const wanted = options?.vendorSessionId?.trim();
      if (wanted) {
        let loaded: Record<string, unknown> | undefined;
        try {
          loaded = await this.request(
            "session/load",
            {
              sessionId: wanted,
              cwd: this.spec.sessionParams.cwd,
              mcpServers: this.spec.sessionParams.mcpServers,
              ...(this.spec.sessionParams._meta ? { _meta: this.spec.sessionParams._meta } : {}),
            },
            handshakeTimeoutMs,
          );
        } catch (error) {
          if (error instanceof Error && error.name === "TimeoutError") throw error;
          this.loadSupported = false;
          // missing or failed load → create a new vendor session
        }
        if (loaded) {
          const sessionId = typeof loaded.sessionId === "string" && loaded.sessionId ? loaded.sessionId : wanted;
          this.sessionId = sessionId;
          this.opened = "session/load";
          this.loadSupported = true;
          // A reopened chat keeps the effort, Fast, persona and model it picked.
          // These ride on config options, which a load answers with just as a new
          // session does, and only this call sets them: a desk restart used to put
          // every loaded chat back on the vendor's default effort, and let a typed
          // model the vendor refuses run on whatever it fell back to.
          await this.applySessionConfig(sessionId, loaded, handshakeTimeoutMs);
          return { initialize, sessionNew: loaded, sessionId, opened: "session/load" };
        }
      }
      let sessionNew: Record<string, unknown>;
      try {
        sessionNew = await this.request("session/new", this.spec.sessionParams, handshakeTimeoutMs);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/invalid params/i.test(message) || this.spec.sessionParams.mcpServers.length === 0) throw error;
        sessionNew = await this.request("session/new", { ...this.spec.sessionParams, mcpServers: [] }, handshakeTimeoutMs);
      }
      const sessionId = typeof sessionNew.sessionId === "string" ? sessionNew.sessionId : "";
      if (!sessionId) throw new Error(`${this.who} agent session/new did not return a sessionId`);
      this.sessionId = sessionId;
      this.opened = "session/new";
      this.promptAccepted = false;
      await this.applySessionConfig(sessionId, sessionNew, handshakeTimeoutMs);
      return { initialize, sessionNew, sessionId, opened: "session/new" };
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  /**
   * Effort, Fast, agent, and (for Cursor) model ride on session config
   * options, not on session meta: the agent reads `_meta.claudeCode.options`
   * for a couple of flags and ignores the rest, so a picked level did
   * nothing. Only send a value the session says this model takes, which
   * also keeps Grok and Codex out of it when they advertise no such option.
   * Cursor’s official ACP takes --model on argv and configId "model";
   * try the model option even when the child advertises no list.
   */
  private async applySessionConfig(sessionId: string, sessionNew: Record<string, unknown>, timeoutMs?: number): Promise<void> {
    const raw = sessionNew.configOptions;
    this.configOptions = raw;
    const isCursor = (this.spec.agentLabel ?? "").trim().toLowerCase() === "cursor";
    const wanted: { id: string; value: string }[] = [];
    const effort = this.spec.effort?.trim();
    if (effort) wanted.push({ id: "effort", value: effort });
    if (typeof this.spec.fastMode === "boolean") {
      wanted.push({ id: "fast", value: this.spec.fastMode ? "on" : "off" });
    }
    const agentName = this.spec.agentName?.trim();
    if (agentName) wanted.push({ id: "agent", value: agentName });
    const model = this.spec.model?.trim();
    if (model) wanted.push({ id: "model", value: model });
    if (!Array.isArray(raw)) {
      if (!isCursor || !model) return;
      try {
        await this.request("session/set_config_option", { sessionId, configId: "model", value: model }, timeoutMs);
      } catch (error) {
        if (error instanceof Error && error.name === "TimeoutError") throw error;
        /* a preference is not a reason to lose the session */
      }
      return;
    }
    for (const want of wanted) {
      const option = raw.find(
        (item): item is { id?: unknown; currentValue?: unknown; options?: unknown } =>
          Boolean(item) && typeof item === "object" && (item as { id?: unknown }).id === want.id,
      );
      if (!option) {
        if (isCursor && want.id === "model") {
          try {
            await this.request("session/set_config_option", { sessionId, configId: want.id, value: want.value }, timeoutMs);
          } catch (error) {
            if (error instanceof Error && error.name === "TimeoutError") throw error;
            /* a preference is not a reason to lose the session */
          }
        }
        continue;
      }
      const allowed = Array.isArray(option.options)
        ? option.options
            .map((choice) => (choice && typeof choice === "object" ? (choice as { value?: unknown }).value : null))
            .filter((value): value is string => typeof value === "string")
        : [];
      const unlisted = want.id === "model" && this.spec.unlistedModel === true;
      // The agent echoes whatever it was launched with as currentValue, so for
      // a typed model this equality is the launch talking to itself, not the
      // vendor agreeing. Skipping here let an unlisted model run unchecked.
      if (option.currentValue === want.value && !unlisted) continue;
      if (allowed.length > 0 && !allowed.includes(want.value) && !(isCursor && want.id === "model") && !unlisted) continue;
      try {
        await this.request("session/set_config_option", { sessionId, configId: want.id, value: want.value }, timeoutMs);
      } catch (error) {
        if (error instanceof Error && error.name === "TimeoutError") throw error;
        // A typed model is put to the vendor here on purpose. The agent echoes
        // whatever it was launched with, so this call is the only place it
        // says no; run the turn anyway and it lands on some other model.
        if (unlisted) throw new Error(modelNotOffered(this.spec.agentLabel, want.value));
        /* a preference is not a reason to lose the session */
      }
    }
    await this.applyAdvertisedContextWindow(sessionId, raw, timeoutMs);
  }

  /**
   * Grok lists two windows on the model catalog (`contextWindows` in
   * `_x.ai/models/update`). Older builds also spell a context-window config
   * option. Send the choice the session already spells. A chat that has not
   * picked gets the largest advertised size. A model with one size is left
   * alone. Claude, Codex, and Cursor never get this call.
   */
  private async applyAdvertisedContextWindow(sessionId: string, raw: unknown, timeoutMs?: number): Promise<void> {
    if (!this.isGrok) return;
    if (await this.applyContextOption(sessionId, raw, timeoutMs)) return;
    await this.applyModelContextWindow(sessionId, timeoutMs);
  }

  /** Remember sizes only when this model offers more than one. */
  private noteModelWindows(params: Record<string, unknown>): void {
    const rows = Array.isArray(params.availableModels) ? params.availableModels : [];
    const wanted = this.spec.model?.trim();
    const current = typeof params.currentModelId === "string" ? params.currentModelId : wanted;
    const row = rows.find((item) => {
      if (!item || typeof item !== "object") return false;
      const id = (item as { modelId?: unknown; id?: unknown }).modelId ?? (item as { id?: unknown }).id;
      return id === current || id === wanted;
    });
    if (!row || typeof row !== "object") return;
    const meta = asRecord((row as { _meta?: unknown })._meta);
    const listed = Array.isArray(meta.contextWindows)
      ? meta.contextWindows
      : Array.isArray((row as { contextWindows?: unknown }).contextWindows)
        ? (row as { contextWindows: unknown[] }).contextWindows
        : [];
    const sizes = [
      ...new Set(
        listed
          .filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value > 0)
          .map((value) => Math.round(value)),
      ),
    ].sort((left, right) => left - right);
    if (sizes.length > 1) this.advertisedWindows = sizes;
  }

  /** True when a config option carried the window, including a size already current. */
  private async applyContextOption(sessionId: string, raw: unknown, timeoutMs?: number): Promise<boolean> {
    if (!Array.isArray(raw)) return false;
    const explicit = this.spec.contextWindow;
    const picked = typeof explicit === "number" && explicit > 0 ? Math.round(explicit) : undefined;
    const option = raw.find((item): item is { id?: unknown; currentValue?: unknown; options?: unknown } => {
      if (!item || typeof item !== "object") return false;
      const id = (item as { id?: unknown }).id;
      return typeof id === "string" && /context[_-]?window/i.test(id);
    });
    if (!option || typeof option.id !== "string") return false;
    const tokens = picked ?? largestAdvertisedWindow(option);
    if (typeof tokens !== "number" || !(tokens > 0)) return false;
    const value = matchContextWindowValue(tokens, option);
    if (!value) return false;
    const wanted = Math.round(tokens);
    // currentValue describes the handshake, before any live changes.
    const initialMatch = option.currentValue === value ||
      (typeof option.currentValue === "string" && parseWindowLabel(option.currentValue) === wanted);
    if (this.appliedContextWindow === wanted || (this.appliedContextWindow === undefined && initialMatch)) {
      this.appliedContextWindow = wanted;
      return true;
    }
    try {
      await this.request("session/set_config_option", { sessionId, configId: option.id, value }, timeoutMs);
      this.appliedContextWindow = wanted;
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") throw error;
      /* a preference is not a reason to lose the session */
      return false;
    }
    return true;
  }

  /**
   * Grok 1.0.104 has no context-window config id (`unknown config option`).
   * `session/set_model` with `_meta.contextWindow` is what moves session-info
   * off the 256k scalar onto 500k, and back.
   */
  private async applyModelContextWindow(sessionId: string, timeoutMs?: number): Promise<void> {
    if (this.advertisedWindows.length < 2) return;
    const explicit = this.spec.contextWindow;
    const picked = typeof explicit === "number" && explicit > 0 ? Math.round(explicit) : undefined;
    if (picked && !this.advertisedWindows.includes(picked)) return;
    const tokens = picked ?? this.advertisedWindows[this.advertisedWindows.length - 1];
    if (!tokens || this.appliedContextWindow === tokens) return;
    const model = this.spec.model?.trim();
    if (!model) return;
    try {
      await this.request(
        "session/set_model",
        { sessionId, modelId: model, _meta: { contextWindow: tokens } },
        timeoutMs,
      );
      this.appliedContextWindow = tokens;
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") throw error;
      /* a preference is not a reason to lose the session */
    }
  }

  async prompt(text: string, handlers: GrokAgentHandlers = {}, images: ChatImage[] = []): Promise<GrokPromptResult> {
    const run = this.promptTail.then(() => this.promptUnlocked(text, handlers, images)).finally(() => {
      // Keep delivery of late tasks, but drop wrappers retaining every byte of
      // the last answer and thought stream for as long as a CLI stays warm.
      if (!this.closed) this.handlers = handlers;
    });
    this.promptTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async promptUnlocked(
    text: string,
    handlers: GrokAgentHandlers,
    images: ChatImage[] = [],
  ): Promise<GrokPromptResult> {
    this.operatorStopped = false;
    this.lastTurn = undefined;
    let nextText = text;
    let nextImages = images;
    let continuations = 0;
    let collected = "";
    let thoughts = "";
    let merged: GrokUsageDraft | undefined;
    let result: Record<string, unknown> = {};
    const seenTools = new Set<string>();
    let afterNarration = false;
    const prevChunk = handlers.onChunk;
    const prevThought = handlers.onThought;
    this.handlers = {
      ...handlers,
      onTool: (tool) => {
        // Grok sometimes starts the next paragraph without a separator.
        // A delayed progress update must never split a streaming word.
        if (this.isGrok && !seenTools.has(tool.toolCallId)) {
          seenTools.add(tool.toolCallId);
          afterNarration = /[.!?。！？]$/u.test(collected);
        }
        handlers.onTool?.(tool);
      },
      onChunk: (chunk) => {
        if (afterNarration && /^\S/u.test(chunk) && !chunk.startsWith(collected)) chunk = "\n\n" + chunk;
        afterNarration = false;
        if (this.toolRefusal) this.spokeAfterRefusal = true;
        collected += chunk;
        prevChunk?.(chunk);
      },
      onThought: (chunk) => {
        thoughts += chunk;
        prevThought?.(chunk);
      },
    };
    for (;;) {
      this.toolRefusal = null;
      this.spokeAfterRefusal = false;
      nextImages = await enrichAttachmentsForTurn(nextImages, { allowImages: true, allowAudio: false, api: "acp" });
      result = await this.request("session/prompt", {
        sessionId: this.sessionId,
        prompt: buildAcpPrompt(nextText, hydrateChatImages(nextImages)),
      });
      // A cancelled response can arrive before the adapter submits the prompt
      // to its model. Keep opening context for retry until a turn was accepted.
      const stopReason = typeof result.stopReason === "string" ? result.stopReason.toLowerCase() : "";
      if (!VENDOR_USER_INTERRUPTION_STOP_REASONS.has(stopReason)) this.promptAccepted = true;
      // PromptResponse.usage is the adapter's own total for this turn — Claude's
      // adapter sums every API call it made into it. It is the one number to
      // keep. Mid-turn snapshots are the same tokens seen early; sending the
      // total tagged `turn` lets the store replace them rather than add to them.
      // The old code did the reverse and zeroed the total whenever a snapshot
      // had arrived, leaving the ledger to guess from the snapshots.
      // A refusal continuation is the same turn, so its tokens add to the first
      // prompt instead of replacing it.
      const usage = parseGrokUsage(result) ?? parseGrokUsage(asRecord(result._meta));
      merged = mergeUsage(merged, usage);
      const titled = titleFromRecord(result) ?? titleFromRecord(asRecord(result._meta));
      if (titled) handlers.onTitle?.(titled);
      const fromResult = extractUpdateText({
        ...result,
        ...asRecord(result._meta),
        content: result.content ?? asRecord(result._meta).content,
        text: result.text ?? asRecord(result._meta).text,
        message: result.message ?? asRecord(result._meta).message,
      });
      const reply = collected || fromResult;
      if (isVendorRefusalResult(result, reply)) {
        // Throw before the chunk lands so the upstream error handler fills the
        // bubble with a short, redacted, structured reason — not the raw reply,
        // which the transcript already has because the stream handler emitted
        // every chunk into the chat above. The full reply is preserved where it
        // already lives (the chat transcript); only a bounded reason is carried
        // into worker error metadata and into the assistant's error bubble.
        throw new Error(redactVendorRefusal(reply, this.spec.model));
      }
      if (!collected && fromResult) {
        if (this.toolRefusal) this.spokeAfterRefusal = true;
        collected = fromResult;
        prevChunk?.(fromResult);
      } else if (fromResult && this.toolRefusal && !collected.endsWith(fromResult)) {
        // A closing line that arrived only on the prompt result is the model
        // finishing after the refusal. Do not open the turn again over it.
        this.spokeAfterRefusal = true;
      }
      const refusal = this.toolRefusal;
      if (
        this.closed ||
        !shouldContinueAfterToolRefusal({
          refusal,
          spokeAfterRefusal: this.spokeAfterRefusal,
          operatorStopped: this.operatorStopped,
          continuations,
        })
      ) {
        debugAcp({
          prompt: "done",
          collected: collected.length,
          thoughts: thoughts.length,
          fromResult: fromResult.length,
          resultKeys: Object.keys(result),
          stopReason: result.stopReason ?? null,
          continuations,
        });
        break;
      }
      continuations += 1;
      nextText = toolRefusalContinuation(refusal ?? "");
      nextImages = [];
    }
    if (merged && handlers.emitResultUsage !== false) {
      handlers.onUsage?.({ ...merged, source: usageHasBilledTokens(merged) ? "turn" : "gauge" });
    }
    this.idleSince = Date.now();
    if (result.stopReason === "end_turn" && !this.operatorStopped) this.lastTurn = performance.now();
    return {
      text: collected,
      stopReason: typeof result.stopReason === "string" ? result.stopReason : undefined,
      usage: merged,
      vendorSessionId: this.sessionId,
      opened: this.opened,
    };
  }

  async sessionInfo(): Promise<Record<string, unknown>> {
    if (!this.sessionId) throw new Error(`${this.who} agent has no session`);
    return this.request("_x.ai/session/info", { sessionId: this.sessionId });
  }

  /** ACP session/delete is recoverable archival for Codex, not permanent deletion. */
  async archiveSession(): Promise<boolean> {
    if (!this.sessionId) return false;
    await this.request("session/delete", { sessionId: this.sessionId });
    return true;
  }

  async forkSession(): Promise<string | undefined> {
    if (!this.sessionId) return undefined;
    const params = { sessionId: this.sessionId };
    for (const method of ["_x.ai/session/fork", "x.ai/session/fork"]) {
      try {
        const result = await this.request(method, params);
        const next =
          typeof result.sessionId === "string" && result.sessionId.trim()
            ? result.sessionId.trim()
            : typeof result.id === "string" && result.id.trim()
              ? result.id.trim()
              : "";
        if (next) return next;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/method|not found|-32601|unsupported/i.test(message)) throw error;
      }
    }
    return undefined;
  }

  async rewindToUser(keepUserIndex: number): Promise<boolean> {
    if (!this.sessionId) return false;
    const params = { sessionId: this.sessionId };
    let points: { id: string; index: number }[] = [];
    for (const method of ["_x.ai/rewind/points", "x.ai/rewind/points"]) {
      try {
        points = parseRewindPoints(await this.request(method, params));
        break;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/method|not found|-32601|unsupported/i.test(message)) throw error;
      }
    }
    const point =
      points.find((item) => item.index === keepUserIndex) ??
      (keepUserIndex >= 0 && keepUserIndex < points.length ? points[keepUserIndex] : undefined);
    const executeParams: Record<string, unknown> = {
      sessionId: this.sessionId,
      index: keepUserIndex,
      turnIndex: keepUserIndex,
    };
    if (point?.id) {
      executeParams.pointId = point.id;
      executeParams.id = point.id;
    }
    for (const method of ["_x.ai/rewind/execute", "x.ai/rewind/execute"]) {
      try {
        await this.request(method, executeParams);
        this.idleSince = Date.now();
        this.lastTurn = performance.now();
        return true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/method|not found|-32601|unsupported/i.test(message)) throw error;
      }
    }
    return false;
  }

  async compact(note?: string, handlers: GrokAgentHandlers = {}): Promise<GrokCompactEvent> {
    const keep = note?.trim() || undefined;
    const prevCompact = handlers.onCompact ?? this.handlers.onCompact;
    let last: GrokCompactEvent | undefined;
    this.handlers = {
      ...this.handlers,
      ...handlers,
      onCompact: (event) => {
        last = event;
        prevCompact?.(event);
      },
    };
    const params: Record<string, unknown> = { sessionId: this.sessionId };
    if (keep) {
      params.context = keep;
      params.instructions = keep;
    }
    let result: Record<string, unknown>;
    try {
      result = await this.request("x.ai/compact_conversation", params);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/method|not found|-32601|unsupported/i.test(message)) throw error;
      result = await this.request("_x.ai/compact_conversation", params);
    }
    const fromResult = compactFromResult(result, "manual");
    const compact: GrokCompactEvent = {
      trigger: "manual",
      note: keep ?? fromResult.note ?? last?.note,
      contextUsed: fromResult.contextUsed ?? last?.contextUsed,
      tokensBefore: fromResult.tokensBefore ?? last?.tokensBefore,
      tokensAfter: fromResult.tokensAfter ?? last?.tokensAfter,
    };
    if (compact.contextUsed !== undefined || compact.tokensAfter !== undefined) {
      this.handlers.onCompact?.(compact);
    }
    this.idleSince = Date.now();
    this.lastTurn = performance.now();
    return compact;
  }

  /** The chat seat for this turn. Computer stays off until the person turns it on. */
  noteSeat(input: { computer?: ComputerSeat; mode?: PermissionMode; sandbox?: SandboxProfile }): void {
    this.computer = input.computer === "on" ? "on" : "off";
    if (input.mode) this.seatMode = input.mode;
    if (input.sandbox) this.seatSandbox = input.sandbox;
  }

  answerPermission(requestId: string, answer: PermissionAnswer): boolean {
    const waiter = this.permissionWaiters.get(requestId);
    if (!waiter) return false;
    waiter(answer);
    return true;
  }

  cancel(): void {
    this.operatorStopped = true;
    if (!this.sessionId) return;
    this.notify("session/cancel", { sessionId: this.sessionId });
    this.denyWaitingAsks();
  }

  private noteToolRefusal(reason: string): void {
    const text = reason.trim();
    if (!text) return;
    this.toolRefusal = text;
    this.spokeAfterRefusal = false;
  }

  dispose(): Promise<StopResult> {
    if (this.closing) return this.closing;
    this.closed = true;
    this.failAll(new Error(`${this.who} agent disposed`));
    const child = this.child;
    this.child = null;
    this.handlers = {};
    if (child?.pid) return this.closing = stopOwnedProcess(child);
    if (child && !child.killed && child.exitCode == null && child.signalCode == null) {
      try { child.kill?.(); } catch { /* failed spawn */ }
    }
    return this.closing = Promise.resolve({ ok: true });
  }

  private request(method: string, params: unknown, timeoutMs?: number): Promise<Record<string, unknown>> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      if (!this.child?.stdin.writable) {
        reject(new Error(`${this.who} agent stdin is closed`));
        return;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const settle = (fn: () => void) => {
        if (timer !== undefined) {
          clearTimeout(timer);
          timer = undefined;
        }
        fn();
      };
      if (timeoutMs && Number.isFinite(timeoutMs) && timeoutMs > 0) {
        const waitLabel = timeoutMs >= 1000 ? `${Math.max(1, Math.round(timeoutMs / 1000))}s` : `${timeoutMs}ms`;
        timer = setTimeout(() => {
          if (!this.pending.delete(id)) return;
          const error = new Error(`${this.who} agent timed out during ${method} after ${waitLabel}`);
          error.name = "TimeoutError";
          reject(error);
        }, timeoutMs);
      }
      this.pending.set(id, {
        resolve: (value) => settle(() => resolve(value)),
        reject: (error) => settle(() => reject(error)),
      });
      this.write({ jsonrpc: "2.0", id, method, params });
    });
  }

  private notify(method: string, params: unknown): void {
    this.write({ jsonrpc: "2.0", method, params });
  }

  private write(message: object): void {
    if (!this.child?.stdin.writable) return;
    try {
      this.child.stdin.write(`${JSON.stringify(message)}\n`);
    } catch (error) {
      if (!this.closed) {
        this.closed = true;
        this.failAll(error instanceof Error ? error : new Error(String(error)));
      }
    }
  }

  private onStdout(chunk: Buffer | string): void {
    try {
      const head = typeof chunk === "string" ? chunk.slice(0, 180) : chunk.toString("utf8", 0, Math.min(180, chunk.length));
      debugAcp({ stdout: chunk.length, head });
      const messages = pushAcpStdout(this.stdoutState, chunk);
      const { live, replies } = partitionAcpBatch(messages);
      for (const message of live) this.onMessage(message);
      for (const message of replies) this.onMessage(message);
    } catch (error) {
      debugAcp({ stdoutError: error instanceof Error ? error.message : String(error) });
    }
  }

  private onMessage(message: JsonRpcMessage): void {
    if (isAcpSessionUpdateMethod(message.method)) {
      this.onNotification(message.method ?? "", asRecord(message.params));
      if (message.id !== undefined) this.write({ jsonrpc: "2.0", id: message.id, result: {} });
      return;
    }
    if (message.id !== undefined && message.method) {
      void this.onIncomingRequest(message);
      return;
    }
    if (message.method && message.id === undefined) {
      this.onNotification(message.method, asRecord(message.params));
      return;
    }
    if (message.id === undefined) return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    if (message.error) {
      pending.reject(new Error(message.error.message || `${this.who} agent request failed`));
      return;
    }
    pending.resolve(asRecord(message.result));
  }

  private onNotification(method: string, params: Record<string, unknown>): void {
    if (method === "_x.ai/models/update") {
      this.noteModelWindows(params);
      if (this.sessionId && this.isGrok) void this.applyAdvertisedContextWindow(this.sessionId, this.configOptions);
      return;
    }
    if (!isAcpSessionUpdateMethod(method)) {
      if (method === "cursor/task" || method === "cursor/update_todos" || method === "cursor/generate_image") {
        const tool = extractToolEvent({
          ...params,
          sessionUpdate: "cursor/task",
          title: method === "cursor/task" ? "Cursor task" : method.replace("cursor/", ""),
          toolCallId: String(params.toolCallId ?? params.agentId ?? method),
        });
        if (tool) this.noteTool(tool);
        return;
      }
      if (/compact/i.test(method)) {
        const compact = extractCompactEvent({
          ...params,
          ...asRecord(params.update),
          sessionUpdate: updateKind(asRecord(params.update ?? params)) || method,
        });
        if (compact) this.handlers.onCompact?.(compact);
      }
      debugAcp({ note: method, keys: Object.keys(params) });
      return;
    }
    const update = asRecord(params.update ?? params);
    const classified = classifyAcpUpdate(update);
    debugAcp({
      update: classified.kind === "other" ? classified.name || "(none)" : classified.kind,
      text: classified.kind === "message" || classified.kind === "thought" ? (classified.text ?? "").slice(0, 200) : "",
      keys: Object.keys(update),
    });
    if (classified.kind === "message") {
      if (classified.text) this.handlers.onChunk?.(classified.text);
      return;
    }
    if (classified.kind === "thought") {
      if (classified.text) this.handlers.onThought?.(classified.text);
      return;
    }
    if (classified.kind === "tool") {
      this.noteTool(classified.tool);
      return;
    }
    if (classified.kind === "background-task") {
      this.idleSince = Date.now();
      if (classified.task.status === "running") this.tasks.set(classified.task.id, classified.task.toolCallId);
      else {
        const callId = classified.task.toolCallId || this.tasks.get(classified.task.id);
        this.tasks.delete(classified.task.id);
        if (callId) this.tools.delete(callId);
      }
      this.handlers.onBackgroundTask?.(classified.task);
      return;
    }
    if (classified.kind === "compact") {
      this.handlers.onCompact?.(classified.compact);
      return;
    }
    if (classified.kind === "usage") this.handlers.onUsage?.(classified.usage);
    if (classified.kind === "title") this.handlers.onTitle?.(classified.title);
    if (classified.kind === "commands") this.handlers.onCommands?.(classified.commands);
  }

  private async onIncomingRequest(message: JsonRpcMessage): Promise<void> {
    const id = message.id;
    if (id === undefined) return;
    const extension = cursorExtensionResult(message.method ?? "");
    if (extension) {
      this.handlers.onTool?.({
        toolCallId: String(id),
        title: message.method === "cursor/create_plan" ? "Create plan" : "Ask question",
        status: extension.outcome.outcome,
        detail: extension.outcome.reason ?? "",
      });
      this.write({ jsonrpc: "2.0", id, result: extension });
      return;
    }
    const planExit = exitPlanModeClientResult(message.method ?? "", asRecord(message.params));
    if (planExit) {
      const plan = planExit.plan.trim();
      if (plan) this.handlers.onChunk?.(plan.endsWith("\n") ? plan : `${plan}\n`);
      this.handlers.onTool?.({
        toolCallId: `plan-exit:${planExit.toolCallId || String(id)}`,
        title: "Plan: Exit",
        status: "failed",
        detail: planExit.result.feedback,
      });
      this.write({ jsonrpc: "2.0", id, result: planExit.result });
      return;
    }
    if (message.method !== "session/request_permission") {
      // An error reply carries no `result`. With both, the ACP SDK read the
      // answer as a malformed response (-32600) instead of "method not found".
      this.write({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Unsupported method ${message.method}` },
      });
      return;
    }
    const params = asRecord(message.params);
    const options = Array.isArray(params.options) ? (params.options as Array<{ optionId?: string; kind?: string }>) : [];
    const requestId = `${this.askTag}:${String(id)}`;
    const ask: GrokPermissionAsk = {
      requestId,
      tool: toolTitle(params),
      rawTool: rawToolName(params),
      detail: toolDetail(params),
      path: toolPath(params),
    };
    const guiBlock = vendorGuiShellBlock({
      tool: ask.tool,
      detail: ask.detail,
      computer: this.computer,
      mode: this.seatMode,
      sandbox: this.seatSandbox,
      platform: process.platform,
    });
    // osascript, screencapture, Start-Process, and Explorer stay on this
    // permission request and are denied here. Other shells still ask.
    // The reject fails that one command. If the vendor then ends the turn,
    // promptUnlocked reopens it. A refused launch is not a stop.
    if (guiBlock) {
      this.noteToolRefusal(guiBlock);
      this.handlers.onTool?.({
        toolCallId: requestId,
        title: ask.tool,
        status: "failed",
        detail: guiBlock,
      });
      const optionId = pickPermissionOptionId(options, "deny");
      this.write({
        jsonrpc: "2.0",
        id,
        result: { outcome: { outcome: "selected", optionId } },
      });
      return;
    }
    const answerPromise = new Promise<PermissionAnswer>((resolve) => {
      this.permissionWaiters.set(requestId, resolve);
    });
    this.handlers.onPermission?.(ask);
    const answer = await answerPromise;
    this.permissionWaiters.delete(requestId);
    if (answer === "deny") this.noteToolRefusal(`Denied: ${ask.tool}${ask.detail ? `. ${ask.detail}` : ""}`);
    const optionId = pickPermissionOptionId(options, answer);
    this.write({
      jsonrpc: "2.0",
      id,
      result: {
        outcome: { outcome: "selected", optionId },
      },
    });
  }

  private failAll(error: Error): void {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
    // A vendor that died holding a permission ask left it waiting forever: the
    // handler never finished and the ask stayed answerable, for no one.
    this.denyWaitingAsks();
  }

  private denyWaitingAsks(): void {
    for (const [id, waiter] of this.permissionWaiters) {
      waiter("deny");
      this.permissionWaiters.delete(id);
    }
  }
}

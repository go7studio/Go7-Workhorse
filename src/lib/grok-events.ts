import type { ChatMessage, Session } from "./types";
import { uid } from "./id";
import { joinChatText } from "./markdown";
import { SUBAGENT_SPAWN_TITLE, isSubagentSpawnTitle } from "./tool-labels";

export type ToolRowInput = {
  toolCallId: string;
  title: string;
  status: string;
  detail: string;
};

export type CompactRowInput = {
  trigger?: "manual" | "auto";
  note?: string;
  contextUsed?: number;
  tokensBefore?: number;
  tokensAfter?: number;
};

const TOOL_LINE_LIMIT = 180;
const TOOL_DETAIL_LIMIT = 2400;

function trimToolDetail(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.length > TOOL_DETAIL_LIMIT ? `${trimmed.slice(0, TOOL_DETAIL_LIMIT - 1)}…` : trimmed;
}

/** True only for real line breaks. Do not treat Windows `\nothing.md` as a newline. */
export function hasLineBreak(value: string): boolean {
  return /[\r\n]/.test(value);
}

export function formatToolLine(title: string, status: string, detail: string): string {
  const head = status ? `${title} · ${status}` : title;
  const loc = detail.trim();
  if (!loc || loc.length > TOOL_LINE_LIMIT || hasLineBreak(loc)) return head;
  return `${head} — ${loc}`;
}

/** Last two path segments for a tool row. Keep the full path in stored text. */
export function shortDisplayPath(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const parts = trimmed.replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length <= 2) return trimmed;
  const tail = parts.slice(-2).join("/");
  return /^[A-Za-z]:[\\/]/.test(trimmed) ? tail.replace(/\//g, "\\") : tail;
}

/** Tool titles often keep `Wrote path (34441 chars)` — that suffix is not the file. */
const PATH_SIZE_SUFFIX = /\s+\((?:\d{1,3}(?:,\d{3})*|\d+)\s*chars\)$/i;

export function stripPathSizeSuffix(value: string): string {
  return value.replace(PATH_SIZE_SUFFIX, "").trim();
}

export function pathFromToolText(text: string): string {
  const { title, detail } = splitToolLine(text);
  const tick = title.match(/`([^`]+)`/)?.[1] ?? "";
  const win = title.match(/[A-Za-z]:[\\/][^\s`]+/)?.[0] ?? "";
  for (const raw of [detail, tick, win]) {
    const value = stripPathSizeSuffix(raw.trim().replace(/^`+|`+$/g, ""));
    if (!value || hasLineBreak(value)) continue;
    if (/^[A-Za-z]:[\\/]/.test(value) || value.includes("/") || value.includes("\\") || /\.[a-z0-9]{1,8}$/i.test(value)) {
      return value;
    }
  }
  return "";
}

export function collapseToolText(text: string, status?: string): string {
  const { title, status: lineStatus } = splitToolLine(text);
  const st = status ?? lineStatus;
  const path = pathFromToolText(text);
  if (path) {
    const verb = title.trim().split(/\s+/)[0]?.slice(0, 32) || "Write";
    return formatToolLine(verb, st, shortDisplayPath(path));
  }
  const short =
    title.length > 48 || hasLineBreak(title)
      ? title.split(/\s+/)[0]?.slice(0, 32) || "tool"
      : title;
  if (text.length <= TOOL_LINE_LIMIT && !hasLineBreak(text) && short === title) {
    return text;
  }
  return formatToolLine(short, st ?? "", "");
}

export function toolIsFinished(status?: string): boolean {
  const value = (status ?? "").toLowerCase().replaceAll("_", " ").trim();
  return (
    value === "completed" ||
    value === "complete" ||
    value === "failed" ||
    value === "error" ||
    value === "cancelled" ||
    value === "canceled" ||
    value === "denied"
  );
}

/** Keep the moment a tool row opened, and the span once it finishes. createdAt stays the last touch. */
export function toolTiming(
  message: Pick<ChatMessage, "startedAt" | "createdAt" | "workedMs" | "toolStatus">,
  status: string | undefined,
  now: number,
): { startedAt: number; workedMs?: number } {
  const startedAt =
    typeof message.startedAt === "number" && message.startedAt > 0
      ? message.startedAt
      : typeof message.createdAt === "number" && message.createdAt > 0
        ? message.createdAt
        : now;
  if (!toolIsFinished(status)) return { startedAt };
  if (toolIsFinished(message.toolStatus) && typeof message.workedMs === "number" && message.workedMs >= 0) {
    return { startedAt, workedMs: message.workedMs };
  }
  return { startedAt, workedMs: Math.max(0, Math.round(now - startedAt)) };
}

export function finishOpenToolMessages(
  messages: ChatMessage[],
  status: "failed" | "completed" | "cancelled",
  detail?: string,
  now = Date.now(),
): ChatMessage[] {
  return messages.map((message) => {
    if ((message.kind !== "tool" && message.kind !== "subagent") || toolIsFinished(message.toolStatus)) {
      return message;
    }
    const timing = toolTiming(message, status, now);
    if (message.kind === "subagent") {
      return {
        ...message,
        toolStatus: status,
        text: detail?.trim() || message.text,
        startedAt: timing.startedAt,
        ...(timing.workedMs !== undefined ? { workedMs: timing.workedMs } : {}),
      };
    }
    const { title, detail: previous } = splitToolLine(message.text);
    return {
      ...message,
      toolStatus: status,
      text: formatToolLine(title, status, detail?.trim() || previous),
      startedAt: timing.startedAt,
      ...(timing.workedMs !== undefined ? { workedMs: timing.workedMs } : {}),
    };
  });
}

function chipMatchesAskTurn(
  message: ChatMessage,
  input: { childId?: string; correlationId?: string; toolCallId?: string },
): boolean {
  const childId = input.childId?.trim() ?? "";
  if (!childId || message.subagentSessionId !== childId) return false;
  const correlationId = input.correlationId?.trim() ?? "";
  if (correlationId && message.correlationId && message.correlationId !== correlationId) return false;
  const toolCallId = input.toolCallId?.trim() ?? "";
  if (toolCallId && message.toolCallId && message.toolCallId !== toolCallId) return false;
  return true;
}

export function failPeerAskMessages(
  messages: ChatMessage[],
  input: { childId?: string; targetTitle?: string; error: string; correlationId?: string; toolCallId?: string },
): ChatMessage[] {
  const target = (input.targetTitle ?? "").trim().toLowerCase();
  const childId = input.childId?.trim() ?? "";
  return messages.map((message) => {
    if (message.kind === "subagent") {
      if (toolIsFinished(message.toolStatus)) return message;
      const matchesChild = chipMatchesAskTurn(message, input);
      const matchesTitle =
        Boolean(target) &&
        `${message.fromTitle ?? ""} ${message.text ?? ""}`.toLowerCase().includes(target);
      if (matchesChild || matchesTitle) {
        const timing = toolTiming(message, "failed", Date.now());
        return {
          ...message,
          toolStatus: "failed",
          text: input.error,
          startedAt: timing.startedAt,
          ...(timing.workedMs !== undefined ? { workedMs: timing.workedMs } : {}),
        };
      }
      return message;
    }
    if (message.kind !== "tool" || toolIsFinished(message.toolStatus)) return message;
    const { title, detail } = splitToolLine(message.text);
    const hay = `${title} ${detail}`.toLowerCase();
    const isAsk = /ask|call|spawn|asking|calling/i.test(title);
    if (isAsk && (!target || hay.includes(target) || Boolean(childId))) {
      const timing = toolTiming(message, "failed", Date.now());
      return {
        ...message,
        toolStatus: "failed",
        text: formatToolLine(title, "failed", detail || input.error),
        startedAt: timing.startedAt,
        ...(timing.workedMs !== undefined ? { workedMs: timing.workedMs } : {}),
      };
    }
    return message;
  });
}

export function applyFailedPeerAsk(
  sessions: Session[],
  input: {
    parentId?: string;
    childId?: string;
    targetTitle?: string;
    error: string;
    addMarker?: boolean;
    correlationId?: string;
    toolCallId?: string;
  },
): Session[] {
  const childId = input.childId?.trim() || "";
  const parentId = input.parentId?.trim() || "";
  const targetTitle = input.targetTitle?.trim() || "";
  return sessions.map((session) => {
    const isParent = Boolean(parentId && session.id === parentId);
    const isChild = Boolean(childId && session.id === childId);
    if (!isParent && !isChild) return session;
    let messages = failPeerAskMessages(session.messages, input);
    const marked = messages.some(
      (message) =>
        message.kind === "subagent" &&
        message.toolStatus === "failed" &&
        chipMatchesAskTurn(message, input),
    );
    const nameless = !targetTitle && !childId;
    if (isParent && input.addMarker !== false && !marked && !nameless) {
      messages = [
        ...messages,
        {
          id: uid("msg"),
          role: "system",
          kind: "subagent",
          fromTitle: targetTitle || "the other agent",
          subagentSessionId: childId || undefined,
          toolStatus: "failed",
          text: input.error,
          createdAt: Date.now(),
          ...(input.correlationId?.trim() ? { correlationId: input.correlationId.trim() } : {}),
          ...(input.toolCallId?.trim() ? { toolCallId: input.toolCallId.trim() } : {}),
        },
      ];
    }
    return {
      ...session,
      status: isChild && (session.status === "running" || session.status === "needs-input") ? "idle" : session.status,
      messages,
    };
  });
}

/**
 * What a vendor's own subagent spent.
 *
 * Grok fans a `/goal` out to its own subagents and reports each one on
 * `_x.ai/session/update` as `subagent_finished`. Those children run as separate
 * Grok sessions with separate ledgers, so the parent's turn totals do not
 * include them: on 2026-08-18 a four-way fan-out spent 404,686 tokens that the
 * desk never counted — 30% of the run, on our own subscription, invisible.
 */
export type SubagentReport = {
  subagentId: string;
  childSessionId?: string;
  description?: string;
  status?: string;
  toolCalls?: number;
  turns?: number;
  durationMs?: number;
  /** Grok's own figure for the child. Verified against a child's own ledger to 0.18%. */
  tokensUsed: number;
};

function positiveInt(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
}

function trimmed(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function parseSubagentFinished(update: unknown): SubagentReport | null {
  if (!update || typeof update !== "object") return null;
  const record = update as Record<string, unknown>;
  const kind = trimmed(record.sessionUpdate) ?? trimmed(record.update);
  if (kind !== "subagent_finished") return null;
  const subagentId = trimmed(record.subagent_id) ?? trimmed(record.subagentId);
  if (!subagentId) return null;
  const tokensUsed = positiveInt(record.tokens_used ?? record.tokensUsed);
  if (tokensUsed === undefined) return null;
  return {
    subagentId,
    tokensUsed,
    ...(trimmed(record.child_session_id ?? record.childSessionId)
      ? { childSessionId: trimmed(record.child_session_id ?? record.childSessionId)! }
      : {}),
    ...(trimmed(record.description) ? { description: trimmed(record.description)! } : {}),
    ...(trimmed(record.status) ? { status: trimmed(record.status)! } : {}),
    ...(positiveInt(record.tool_calls ?? record.toolCalls) !== undefined
      ? { toolCalls: positiveInt(record.tool_calls ?? record.toolCalls)! }
      : {}),
    ...(positiveInt(record.turns) !== undefined ? { turns: positiveInt(record.turns)! } : {}),
    ...(positiveInt(record.duration_ms ?? record.durationMs) !== undefined
      ? { durationMs: positiveInt(record.duration_ms ?? record.durationMs)! }
      : {}),
  };
}

/**
 * Book a subagent's spend.
 *
 * `tokens_used` is one number: Grok does not split it into prompt and
 * completion, and inventing a split would be a guess. It goes in whole as
 * input, so the chat's total is right even though the shape is unknown.
 *
 * The `subagent` source keeps it out of the turn fold. `finalizeTurnUsage`
 * keeps only the last `turn` draft, so a subagent queued as a turn would
 * either be dropped or would replace the parent's own — both wrong. This is a
 * finished child, already billed, and is recorded on its own.
 */
export function subagentUsageDraft(report: SubagentReport): {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  source: "subagent";
} {
  return {
    inputTokens: report.tokensUsed,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    source: "subagent",
  };
}

export function splitToolLine(text: string): { title: string; status: string; detail: string } {
  const [head, detail = ""] = text.split(" — ");
  const [title, status = ""] = head.split(" · ");
  return { title: title || text, status, detail };
}

export function formatCompactLine(compact: CompactRowInput): string {
  const after = compact.contextUsed ?? compact.tokensAfter;
  const before = compact.tokensBefore;
  const keep = compact.note?.trim();
  const suffix = keep ? ` Keeping: ${keep}` : "";
  if (before != null && after != null) {
    return `Compacted context ${before.toLocaleString()} → ${after.toLocaleString()} tokens.${suffix}`;
  }
  if (after != null) return `Compacted context to ${after.toLocaleString()} tokens.${suffix}`;
  return `${compact.trigger === "auto" ? "Conversation auto-compacted." : "Conversation compacted."}${suffix}`;
}

export function applyCompactUsage(
  previous: number,
  compact: Pick<CompactRowInput, "contextUsed" | "tokensAfter">,
): number {
  const reported = compact.contextUsed ?? compact.tokensAfter;
  if (typeof reported === "number" && Number.isFinite(reported) && reported >= 0) {
    return Math.round(reported);
  }
  return previous;
}

function titleFromToolLine(text: string): string {
  return text.split(" · ")[0]?.split(" — ")[0] ?? text;
}

function detailFromToolLine(text: string): string {
  const index = text.indexOf(" — ");
  return index >= 0 ? text.slice(index + 3) : "";
}

export function upsertToolMessage(messages: ChatMessage[], event: ToolRowInput, now = Date.now()): ChatMessage[] {
  const existing = event.toolCallId
    ? messages.findIndex((message) => message.kind === "tool" && message.toolCallId === event.toolCallId)
    : -1;
  const previous = existing >= 0 ? messages[existing] : undefined;
  // A vendor spawning its own subagent opens the row as `spawn_subagent`, then
  // renames it to the task ("Audit GA4 iOS Play"). Letting the rename win threw
  // away the only sign a helper had been started: four went out under one goal
  // on 2026-08-18 and the transcript showed four ordinary tool rows. Keep the
  // spawn as the title and let the task be the detail.
  const wasSubagentSpawn = Boolean(previous && isSubagentSpawnTitle(titleFromToolLine(previous.text)));
  const title = wasSubagentSpawn
    ? SUBAGENT_SPAWN_TITLE
    : event.title.trim() || (previous ? titleFromToolLine(previous.text) : "use a tool");
  const incoming = wasSubagentSpawn
    ? event.title.trim() || event.detail.trim()
    : event.detail.trim();
  const nextDetail = trimToolDetail(incoming) || previous?.toolDetail;
  const usable =
    incoming && incoming.length <= TOOL_LINE_LIMIT && !hasLineBreak(incoming)
      ? incoming
      : previous
        ? detailFromToolLine(collapseToolText(previous.text, event.status))
        : "";
  const text = formatToolLine(title, event.status, usable);
  if (existing >= 0) {
    return messages.map((message, index) => {
      if (index !== existing) return message;
      const timing = toolTiming(message, event.status, now);
      return {
        ...message,
        text,
        toolStatus: event.status,
        ...(nextDetail ? { toolDetail: nextDetail } : {}),
        createdAt: now,
        startedAt: timing.startedAt,
        ...(timing.workedMs !== undefined ? { workedMs: timing.workedMs } : {}),
      };
    });
  }
  const timing = toolTiming({ createdAt: now }, event.status, now);
  return [
    ...messages,
    {
      id: uid("msg"),
      role: "system",
      kind: "tool",
      toolCallId: event.toolCallId,
      toolStatus: event.status,
      ...(nextDetail ? { toolDetail: nextDetail } : {}),
      text,
      createdAt: now,
      startedAt: timing.startedAt,
      ...(timing.workedMs !== undefined ? { workedMs: timing.workedMs } : {}),
    },
  ];
}

export function mergeThoughtText(previous: string, incoming: string, textMode?: "delta"): string {
  if (!incoming) return previous;
  if (textMode === "delta") return `${previous}${incoming}`;
  if (!previous) return incoming;
  if (incoming === previous) return previous;
  const prev = previous.trim();
  const add = incoming.trim();
  if (!add) return previous;
  if (!prev) return incoming;
  if (add === prev) return previous;
  if (add.startsWith(prev)) return incoming.trimEnd();
  if (prev.startsWith(add)) return previous;
  if (previous.endsWith(incoming) || prev.endsWith(add)) return previous;
  if (add.length > 24 && prev.includes(add)) return previous;
  if (prev.length > 24 && add.includes(prev)) return incoming.trimEnd();
  return joinChatText(previous, incoming.startsWith("\n") ? incoming : incoming.replace(/^\s+/, " "));
}

export function collapseThoughtDisplay(text: string): string {
  if (!text) return "";
  const parts = text.replace(/\r\n/g, "\n").split(/\n\n+/);
  let merged = "";
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    merged = mergeThoughtText(merged, trimmed);
  }
  return collapseChainedSnapshots(merged);
}

/** Whether a snapshot extends the same thought instead of starting a new hop. */
export function thoughtGrows(previous: string, incoming: string): boolean {
  const have = collapseThoughtDisplay(previous).trim();
  const add = collapseThoughtDisplay(incoming).trim();
  return Boolean(have && add.length > have.length && add.startsWith(have));
}

/**
 * A user row, or assistant prose. Thought, tool, and compact rows stay inside
 * the hop, so a replay is matched only against that stretch.
 */
export function isThoughtHopBoundary(message: ChatMessage): boolean {
  if (message.role === "user") return true;
  if (message.role !== "assistant") return false;
  const kind = message.kind;
  return kind !== "thought" && kind !== "tool" && kind !== "compact";
}

/** Remove a completed hop replayed inside a later thought snapshot. */
export function stripRepeatedThought(incoming: string, previous: string): string {
  const have = collapseThoughtDisplay(previous).trim();
  if (!have) return incoming;
  if (incoming.trim() === have) return "";
  // Short streamed fragments may legitimately recur inside another word.
  if (have.length <= 24) return incoming;
  return incoming.split(have).join("").trimEnd();
}

function collapseChainedSnapshots(text: string): string {
  if (text.length < 48) return text;
  const firstLine = text.split("\n")[0]?.trim() ?? "";
  const probe = (firstLine.length >= 24 ? firstLine : text.slice(0, Math.min(80, Math.floor(text.length / 3)))).trim();
  if (probe.length < 24) return text;
  const last = text.lastIndexOf(probe);
  if (last <= 0) return text;
  const later = text.slice(last).trim();
  const earlier = text.slice(0, last).trim();
  if (!later || !earlier) return text;
  if (later.startsWith(earlier) || later.includes(earlier.slice(0, Math.min(earlier.length, 80)))) return later;
  if (earlier.startsWith(later)) return earlier;
  return text;
}

export function upsertThoughtMessage(
  messages: ChatMessage[],
  text: string,
  now = Date.now(),
  textMode?: "delta",
): ChatMessage[] {
  if (textMode === "delta") {
    if (!text) return messages;
    const last = messages[messages.length - 1];
    if (last?.kind === "thought") {
      const next = `${last.text}${text}`;
      if (!next.trim()) return messages;
      return messages.map((message, i) =>
        i === messages.length - 1 ? { ...message, text: next, createdAt: now } : message,
      );
    }
    if (!text.trim()) return messages;
    return [
      ...messages,
      {
        id: uid("msg"),
        role: "system",
        kind: "thought",
        text,
        createdAt: now,
      },
    ];
  }
  let add = text.trimEnd();
  const last = messages[messages.length - 1];
  // Only earlier thoughts in this hop are replays. Stop at the nearer of the
  // latest user row and the latest assistant prose, so a new hop does not walk
  // every older thought in the chat.
  for (let i = messages.length - (last?.kind === "thought" ? 2 : 1); i >= 0; i -= 1) {
    const message = messages[i];
    if (!message || isThoughtHopBoundary(message)) break;
    if (message.kind === "thought") add = stripRepeatedThought(add, message.text);
  }
  if (!add.trim()) return messages;
  if (last?.kind === "thought") {
    const next = mergeThoughtText(last.text, add);
    if (next === last.text) return messages;
    return messages.map((message, i) =>
      i === messages.length - 1 ? { ...message, text: next, createdAt: now } : message,
    );
  }
  return [
    ...messages,
    {
      id: uid("msg"),
      role: "system",
      kind: "thought",
      text: collapseThoughtDisplay(add) || add,
      createdAt: now,
    },
  ];
}

export function upsertCompactMessage(
  messages: ChatMessage[],
  compact: CompactRowInput,
  now = Date.now(),
): ChatMessage[] {
  const text = formatCompactLine(compact);
  const last = messages[messages.length - 1];
  if (last?.kind === "compact") {
    return messages.map((message, index) =>
      index === messages.length - 1 ? { ...message, text, createdAt: now } : message,
    );
  }
  return [
    ...messages,
    {
      id: uid("msg"),
      role: "system",
      kind: "compact",
      text,
      createdAt: now,
    },
  ];
}

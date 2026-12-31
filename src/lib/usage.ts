import { customBotEnabled, customBotServes, findCustomBotByModel } from "./custom-bots";
import { projectedOccupancyAfterCompact } from "./portable-compaction";
import { contextWindowFor, largestKnownContextWindow, modelsFor, normalizeModelId, usageModelKey, usageModelLabel, usageToneForModel } from "./models";
import { PROVIDERS } from "./providers";
import { vendorEnabled, vendorLabel, vendorTint } from "./settings";
import {
  cursorUsageLane,
  cursorWatchKeyLabel,
  cursorWatchLane,
  isCursorWatchKey,
  type CursorUsageLane,
  type CursorWatchKey,
} from "./cursor-lane";
import { agyGroupPlan, agyWatchKey, isAgyWatchKey } from "./agy-usage";
import { isGrokBotUrl, isLocalCustomUrl } from "./custom-http-identity";
import { estimateMessageTokens } from "./context-stats";
import type { TypicalRun } from "./model-prices";
import type { CustomBot, GrokPlanProduct, GrokPlanUsage, LlmLink, ProviderId, Session, Settings, UsageDraft, UsageEvent, UsagePlanWindow, UsageRange, UsageSource } from "./types";

export type { UsagePlanWindow };

export type UsageTotals = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
  costUsd: number;
  costKnown: boolean;
  events: number;
};

export type UsageGroup = UsageTotals & {
  key: string;
  label: string;
  provider: ProviderId;
  color?: string;
};

const EMPTY: UsageTotals = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  totalTokens: 0,
  costUsd: 0,
  costKnown: false,
  events: 0,
};

export function eventTotal(event: UsageEvent): number {
  return event.inputTokens + event.outputTokens + event.cacheWriteTokens;
}

/** Fallback when a vendor turn reports no billed tokens. ~4 characters per token. */
export function estimateTurnTokens(userText: string, assistantText: string): { inputTokens: number; outputTokens: number } {
  const tokens = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return 0;
    return Math.max(1, Math.round(trimmed.length / 4));
  };
  return { inputTokens: tokens(userText), outputTokens: tokens(assistantText) };
}

type CursorTurnMessage = {
  id?: string;
  role?: string;
  kind?: string;
  text?: string;
  thought?: string;
  images?: import("./types").ChatMessage["images"];
  createdAt?: number;
};

function messageAt(message: CursorTurnMessage): number {
  return typeof message.createdAt === "number" && message.createdAt > 0 ? message.createdAt : 0;
}

export function completedCursorTurns(
  messages: CursorTurnMessage[],
): Array<{ userText: string; assistantText: string; at: number }> {
  const turns: Array<{ userText: string; assistantText: string; at: number }> = [];
  let pending: { text: string; at: number } | undefined;
  let assistantParts: string[] = [];
  let assistantAt = 0;
  const flush = () => {
    if (!pending) return;
    const assistantText = assistantParts.join("\n").trim();
    if (assistantText) {
      turns.push({
        userText: pending.text,
        assistantText,
        at: assistantAt || pending.at,
      });
    }
    pending = undefined;
    assistantParts = [];
    assistantAt = 0;
  };
  for (const message of messages) {
    const text = (message.text ?? "").trim();
    if (message.role === "user" && text) {
      flush();
      pending = { text, at: messageAt(message) };
      continue;
    }
    if (!pending) continue;
    if (message.role === "assistant" || message.kind === "thought") {
      if (text) assistantParts.push(text);
      assistantAt = messageAt(message) || assistantAt;
    }
  }
  flush();
  return turns;
}

/** Character estimate for the current turn: this user, this assistant, then thoughts if Composer wrote no prose. */
export function estimateFromSessionTurn(input: {
  messages: CursorTurnMessage[];
  assistantId?: string;
  queuedText?: string;
}): { inputTokens: number; outputTokens: number } {
  const messages = input.messages;
  let assistantIndex = input.assistantId ? messages.findIndex((message) => message.id === input.assistantId) : -1;
  if (assistantIndex < 0) {
    assistantIndex = messages.reduce(
      (found, message, index) => (message.role === "assistant" && !message.kind ? index : found),
      -1,
    );
  }
  const before = assistantIndex >= 0 ? messages.slice(0, assistantIndex) : messages;
  const user = [...before].reverse().find((message) => message.role === "user");
  const assistant = assistantIndex >= 0 ? messages[assistantIndex] : undefined;
  const thoughts = (assistantIndex >= 0 ? messages.slice(assistantIndex + 1) : [])
    .filter((message) => message.kind === "thought")
    .map((message) => (message.text ?? "").trim())
    .filter(Boolean);
  const output = [(assistant?.text ?? "").trim(), (input.queuedText ?? "").trim(), ...thoughts]
    .filter(Boolean)
    .join("\n");
  return estimateTurnTokens(user?.text ?? "", output);
}

/**
 * One stored event for a finished turn. A vendor total wins. Cursor estimates
 * when ACP only sent a context gauge — otherwise Composer/API cards stay at
 * 0 in / 0 out. Grok, Claude, and Codex never invent a bill.
 */
export function settleTurnUsage(input: {
  pending: UsageDraft[];
  provider: ProviderId;
  model: string;
  projectId?: string;
  sessionId?: string;
  customBotId?: string;
  estimate?: { inputTokens: number; outputTokens: number };
}): UsageDraft | undefined {
  const folded = input.pending.length ? finalizeTurnUsage(input.pending) : undefined;
  if (folded && usageHasBilledTokens(folded)) {
    return {
      ...folded,
      lane: folded.provider === "cursor" ? folded.lane ?? cursorUsageLane(folded.model) : folded.lane,
    };
  }
  if (
    input.provider === "cursor" &&
    input.estimate &&
    usageHasBilledTokens({ ...input.estimate, cacheReadTokens: 0, cacheWriteTokens: 0 })
  ) {
    return {
      provider: input.provider,
      model: input.model,
      projectId: input.projectId,
      sessionId: input.sessionId,
      customBotId: input.customBotId,
      lane: cursorUsageLane(input.model),
      inputTokens: input.estimate.inputTokens,
      outputTokens: input.estimate.outputTokens,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      source: "estimate",
      contextUsed: folded?.contextUsed,
      costUsd: folded?.costUsd,
    };
  }
  return undefined;
}

/** Fill in Cursor turns that ACP never billed. Gauge/zero events do not satisfy turn count. */
export function backfillCursorUsage(
  sessions: Array<Pick<Session, "id" | "provider" | "model" | "projectId"> & { messages: CursorTurnMessage[] }>,
  usage: UsageEvent[],
): UsageEvent[] {
  const extras: UsageEvent[] = [];
  for (const session of sessions) {
    if (session.provider !== "cursor") continue;
    const turns = completedCursorTurns(session.messages);
    const billed = usage.filter(
      (event) => event.sessionId === session.id && event.provider === "cursor" && usageHasBilledTokens(event),
    );
    if (billed.length >= turns.length) continue;
    // Billed events cover the earliest completed turns. Skip those so a live
    // `use_*` row is not duplicated as `use_cursor_*_0` while a later turn
    // stays missing.
    for (const [index, turn] of turns.entries()) {
      if (index < billed.length) continue;
      const estimated = estimateTurnTokens(turn.userText, turn.assistantText);
      if (!usageHasBilledTokens(estimated)) continue;
      const id = `use_cursor_${session.id}_${index}`;
      if (usage.some((event) => event.id === id) || extras.some((event) => event.id === id)) continue;
      const occupying = estimateMessageTokens(
        session.messages.map((message) => ({
          text: message.text ?? "",
          kind: message.kind as import("./types").ChatMessage["kind"],
          thought: message.thought,
          images: message.images,
        })),
      ).tokens;
      const occupancy = occupancyFromUsage({}, contextWindowFor(session.provider, session.model), occupying);
      extras.push({
        id,
        at: turn.at || Date.now(),
        provider: "cursor",
        model: session.model,
        projectId: session.projectId ?? undefined,
        sessionId: session.id,
        lane: cursorUsageLane(session.model),
        inputTokens: estimated.inputTokens,
        outputTokens: estimated.outputTokens,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        source: "estimate",
        ...(occupancy ? { contextUsed: occupancy } : {}),
      });
    }
  }
  return extras;
}

export type CursorLedgerJoinRow = {
  eventId: string;
  at: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd?: number;
};

export type CursorLedgerSession = {
  id: string;
  vendorSessionId?: string;
  model: string;
  projectId?: string | null;
};

export function cursorLedgerUsageId(at: number, eventId: string): string {
  const safe = eventId.replace(/[^a-zA-Z0-9._-]/g, "_");
  return `use_cursor_ledger_${Math.round(at)}_${safe}`;
}

function cursorLedgerFingerprint(
  event: Pick<UsageEvent, "sessionId" | "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens">,
): string {
  return `${event.sessionId ?? ""}:${event.inputTokens}:${event.outputTokens}:${event.cacheReadTokens}:${event.cacheWriteTokens}`;
}

/** Keep a dashboard row only when its id is this desk's Cursor ACP session id. */
export function joinCursorLedgerEvents(input: {
  events: CursorLedgerJoinRow[];
  sessions: CursorLedgerSession[];
}): UsageEvent[] {
  const byVendor = new Map<string, CursorLedgerSession>();
  for (const session of input.sessions) {
    const vendorId = session.vendorSessionId?.trim();
    if (!vendorId) continue;
    byVendor.set(vendorId, session);
  }
  const booked: UsageEvent[] = [];
  const seen = new Set<string>();
  for (const event of input.events) {
    const session = byVendor.get(event.eventId);
    if (!session) continue;
    if (!usageHasBilledTokens(event)) continue;
    const id = cursorLedgerUsageId(event.at, event.eventId);
    if (seen.has(id)) continue;
    seen.add(id);
    booked.push({
      id,
      at: event.at > 0 ? event.at : Date.now(),
      provider: "cursor",
      model: session.model,
      projectId: session.projectId ?? undefined,
      sessionId: session.id,
      lane: cursorUsageLane(session.model),
      inputTokens: event.inputTokens,
      outputTokens: event.outputTokens,
      cacheReadTokens: event.cacheReadTokens,
      cacheWriteTokens: event.cacheWriteTokens,
      costUsd: event.costUsd,
      source: "request",
    });
  }
  return booked;
}

/**
 * Append joined ledger rows. Drop already-stored ids, ACP bills with the same
 * token fingerprint, and one Cursor estimate per new ledger row (oldest first).
 */
export function applyCursorLedger(existing: UsageEvent[], incoming: UsageEvent[]): UsageEvent[] {
  const ids = new Set(existing.map((event) => event.id));
  const fingerprints = new Set(
    existing
      .filter((event) => event.provider === "cursor" && event.source !== "estimate" && event.source !== "gauge")
      .map(cursorLedgerFingerprint),
  );
  const accepted: UsageEvent[] = [];
  for (const event of incoming) {
    if (ids.has(event.id)) continue;
    const fingerprint = cursorLedgerFingerprint(event);
    if (fingerprints.has(fingerprint)) continue;
    accepted.push(event);
    ids.add(event.id);
    fingerprints.add(fingerprint);
  }
  if (accepted.length === 0) return existing;
  const dropCount = new Map<string, number>();
  for (const event of accepted) {
    if (!event.sessionId) continue;
    dropCount.set(event.sessionId, (dropCount.get(event.sessionId) ?? 0) + 1);
  }
  const dropIds = new Set<string>();
  for (const [sessionId, count] of dropCount) {
    const estimates = existing
      .filter((event) => event.provider === "cursor" && event.source === "estimate" && event.sessionId === sessionId)
      .sort((left, right) => left.at - right.at);
    for (const event of estimates.slice(0, count)) dropIds.add(event.id);
  }
  const kept = existing.filter((event) => !dropIds.has(event.id));
  return [...accepted.sort((left, right) => right.at - left.at), ...kept];
}

function cursorLaneFromRecord(record: Record<string, unknown>, model: string): CursorUsageLane {
  const lane = record.lane;
  if (
    lane === "cursor-models" ||
    lane === "other-models" ||
    lane === "auto-cost" ||
    lane === "auto-routed" ||
    lane === "unknown"
  ) {
    return lane;
  }
  return cursorUsageLane(model);
}

export function contextFromEvent(event: { inputTokens: number; cacheReadTokens?: number }): number {
  return event.inputTokens + (event.cacheReadTokens ?? 0);
}

/** Window occupancy only. Ignores billed input+cache when it overshoots the model window. */
/** A billed compact is booked on the same bot that summarized. Never another ring. */
export function billedCompactUsage(input: {
  provider: ProviderId;
  model: string;
  sessionId: string;
  customBotId?: string;
  projectId?: string;
  inputTokens: number;
  outputTokens: number;
  at?: number;
  id?: string;
}): UsageEvent {
  return {
    id: input.id?.trim() || `use_compact_${input.sessionId}_${input.at ?? 0}`,
    at: input.at ?? Date.now(),
    provider: input.provider,
    model: input.model,
    sessionId: input.sessionId,
    ...(input.customBotId ? { customBotId: input.customBotId } : {}),
    ...(input.projectId ? { projectId: input.projectId } : {}),
    inputTokens: Math.max(0, Math.round(input.inputTokens)),
    outputTokens: Math.max(0, Math.round(input.outputTokens)),
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    source: "compact",
  };
}

/**
 * Excerpt compact never rewrites leftover. A billed summary adds a UsageEvent
 * on that same bot. Leftover percent stays the official meter — we do not
 * invent it from tokens.
 */
export function applyCompactOutcome(input: {
  leftoverPercent: number;
  contextUsed: number;
  windowSize: number;
  omittedMessages: number;
  keptMessages: number;
  summaryChars: number;
  billed?: Parameters<typeof billedCompactUsage>[0];
  usage: UsageEvent[];
}): { leftoverPercent: number; contextUsed: number; usage: UsageEvent[] } {
  const contextUsed = projectedOccupancyAfterCompact({
    contextUsed: input.contextUsed,
    windowSize: input.windowSize,
    omittedMessages: input.omittedMessages,
    keptMessages: input.keptMessages,
    summaryChars: input.summaryChars,
  });
  const usage = input.billed ? [...input.usage, billedCompactUsage(input.billed)] : input.usage;
  return { leftoverPercent: input.leftoverPercent, contextUsed, usage };
}

export function occupancyFromUsage(
  draft: { contextUsed?: number; inputTokens?: number; cacheReadTokens?: number },
  windowSize: number,
  occupyingTokens = 0,
): number | undefined {
  const window = Math.max(0, Math.round(windowSize));
  const reported = draft.contextUsed;
  // used=0 is missing occupancy, not an empty window.
  if (typeof reported === "number" && Number.isFinite(reported) && reported > 0) {
    const value = Math.round(reported);
    if (window === 0 || value <= window) return value;
  }
  const occupied = Math.max(0, Math.round(occupyingTokens));
  if (occupied > 0 && (window === 0 || occupied <= window)) return occupied;
  const billed = (draft.inputTokens ?? 0) + (draft.cacheReadTokens ?? 0);
  if (billed > 0 && (window === 0 || billed <= window)) return Math.round(billed);
  return undefined;
}

export function applyUsageContext(sessions: Session[], usage: UsageEvent[]): Session[] {
  const latest = new Map<string, UsageEvent>();
  for (const event of usage) {
    if (!event.sessionId || latest.has(event.sessionId)) continue;
    latest.set(event.sessionId, event);
  }
  return sessions.map((session) => {
    const event = latest.get(session.id);
    if (!event) {
      const window = contextWindowFor(session.provider, session.model, undefined, session.customBotId, session.contextWindow);
      if (window > 0 && session.contextUsed > window) return { ...session, contextUsed: 0 };
      return session;
    }
    const window = contextWindowFor(session.provider, session.model, undefined, session.customBotId, session.contextWindow);
    const occupancy = occupancyFromUsage(
      {
        contextUsed:
          event.contextUsed ?? (session.contextUsed > window && window > 0 ? undefined : session.contextUsed),
        inputTokens: event.inputTokens,
        cacheReadTokens: event.cacheReadTokens,
      },
      window,
    );
    if (occupancy === undefined) {
      return window > 0 && session.contextUsed > window ? { ...session, contextUsed: 0 } : session;
    }
    if (event.contextUsed !== undefined && session.contextUsed !== occupancy) {
      return { ...session, contextUsed: occupancy };
    }
    if (session.contextUsed !== occupancy && (session.contextUsed > occupancy * 1.5 || session.contextUsed > window)) {
      return { ...session, contextUsed: occupancy };
    }
    return session;
  });
}

export function rangeStart(range: UsageRange, now = Date.now()): number {
  if (range === "all") return 0;
  const date = new Date(now);
  if (range === "today") {
    date.setHours(0, 0, 0, 0);
    return date.getTime();
  }
  if (range === "week") return now - 7 * 24 * 60 * 60 * 1000;
  if (range === "month") return now - 30 * 24 * 60 * 60 * 1000;
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
}

/**
 * Clock for Usage buckets. `at: 0` and unix-seconds survived on disk, so the
 * chat meter counted them and This Stretch dropped them. Missing clocks land
 * on `now` (today). Seconds from 2020 onward become milliseconds.
 */
export function usageTimestamp(at: unknown, now = Date.now()): number {
  if (typeof at !== "number" || !Number.isFinite(at) || at <= 0) return now;
  if (at < 1e12) {
    const asMs = Math.round(at * 1000);
    const earliest = Date.UTC(2020, 0, 1);
    if (asMs >= earliest && asMs <= now + 24 * 60 * 60 * 1000) return asMs;
  }
  return at;
}

export function inRange(event: UsageEvent, range: UsageRange, now = Date.now()): boolean {
  return usageTimestamp(event.at, now) >= rangeStart(range, now);
}

function add(base: UsageTotals, event: UsageEvent): UsageTotals {
  const costKnown = base.costKnown || typeof event.costUsd === "number";
  return {
    inputTokens: base.inputTokens + event.inputTokens,
    outputTokens: base.outputTokens + event.outputTokens,
    cacheReadTokens: base.cacheReadTokens + event.cacheReadTokens,
    cacheWriteTokens: base.cacheWriteTokens + event.cacheWriteTokens,
    totalTokens: base.totalTokens + eventTotal(event),
    costUsd: base.costUsd + (event.costUsd ?? 0),
    costKnown,
    events: base.events + 1,
  };
}

export function rollup(events: UsageEvent[]): UsageTotals {
  return events.reduce(add, { ...EMPTY });
}

/** One model's measured draw per finished worker run, from this desk's own ledger. */
export type ModelRunDraw = {
  /** Median tokens a finished run took: fresh input, output and cache writes, as Usage totals them. */
  medianTokens: number;
  runs: number;
  /** Median output tokens a second over a whole run, tool time included. Absent until a run long enough to time. */
  outputPerSecond?: number;
};

/** Every measured model, and the desk's median run across all of them. */
export type RunDraws = {
  byModel: Record<string, ModelRunDraw>;
  deskMedianTokens: number;
  deskRuns: number;
  /** The desk's median run, part by part: what a typical run costs is priced on this. */
  typical?: TypicalRun;
  /** The desk's median output tokens a second, whatever model ran. */
  deskOutputPerSecond?: number;
};

/** How a run's model is keyed: vendor, model id as the desk writes it, and the bot for a custom row. */
export function runDrawKey(provider: ProviderId, model: string, customBotId?: string): string {
  return `${provider}|${normalizeModelId(provider, model).toLowerCase()}|${customBotId ?? ""}`;
}

/** Events a minute past a run's finish still belong to it: a vendor reports usage after its last word. */
const RUN_USAGE_GRACE_MS = 60_000;
/** A run shorter than this is too short to time. */
const RUN_TIMING_MIN_MS = 10_000;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/**
 * What each model's finished worker runs took, read from the desk's ledger. A
 * run is a worker chat whose last run completed; its draw is every billed
 * event on that chat from the run's start to a minute after it finished, and
 * its speed is the output tokens over the run's wall time. Rows the desk only
 * estimated from text length (Cursor's, before its own ledger lands) are left
 * out, as are runs that recorded nothing billed, and every other kind of chat.
 */
export function measureRunDraws(usage: readonly UsageEvent[], sessions: readonly Session[]): RunDraws {
  const runs = new Map<string, { key: string; start: number; end: number; ms: number; tokens: number; parts: TypicalRun }>();
  for (const session of sessions) {
    const run = session.agentRun;
    if (!session.parentId || run?.status !== "completed" || !run.finishedAt) continue;
    runs.set(session.id, {
      key: runDrawKey(session.provider, session.model, session.customBotId),
      start: run.startedAt,
      end: run.finishedAt + RUN_USAGE_GRACE_MS,
      ms: run.finishedAt - run.startedAt,
      tokens: 0,
      parts: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    });
  }
  for (const event of usage) {
    if (event.source === "estimate" || event.source === "gauge") continue;
    const run = event.sessionId ? runs.get(event.sessionId) : undefined;
    if (!run || event.at < run.start || event.at > run.end) continue;
    run.tokens += eventTotal(event);
    run.parts.input += event.inputTokens;
    run.parts.output += event.outputTokens;
    run.parts.cacheRead += event.cacheReadTokens;
    run.parts.cacheWrite += event.cacheWriteTokens;
  }
  const perModel = new Map<string, { tokens: number[]; speeds: number[] }>();
  const all: number[] = [];
  const speeds: number[] = [];
  const measured: TypicalRun[] = [];
  for (const run of runs.values()) {
    if (run.tokens <= 0) continue;
    const model = perModel.get(run.key) ?? { tokens: [], speeds: [] };
    model.tokens.push(run.tokens);
    if (run.ms >= RUN_TIMING_MIN_MS && run.parts.output > 0) {
      const speed = run.parts.output / (run.ms / 1000);
      model.speeds.push(speed);
      speeds.push(speed);
    }
    perModel.set(run.key, model);
    all.push(run.tokens);
    measured.push(run.parts);
  }
  const byModel: Record<string, ModelRunDraw> = {};
  for (const [key, model] of perModel) {
    byModel[key] = {
      medianTokens: median(model.tokens),
      runs: model.tokens.length,
      ...(model.speeds.length ? { outputPerSecond: median(model.speeds) } : {}),
    };
  }
  const part = (name: keyof TypicalRun) => median(measured.map((run) => run[name]));
  return {
    byModel,
    deskMedianTokens: all.length ? median(all) : 0,
    deskRuns: all.length,
    ...(measured.length
      ? { typical: { input: part("input"), output: part("output"), cacheRead: part("cacheRead"), cacheWrite: part("cacheWrite") } }
      : {}),
    ...(speeds.length ? { deskOutputPerSecond: median(speeds) } : {}),
  };
}

/** Billed spend for one chat. Total is in + out, same as Settings → Usage. */
export function chatSpend(events: UsageEvent[], sessionId: string | undefined): UsageTotals {
  if (!sessionId) return { ...EMPTY };
  return rollup(events.filter((event) => event.sessionId === sessionId));
}

/** What one session cost, shaped for a Link caller. Same ledger as the ChatSpend meter. */
export type SessionSpend = {
  tokens: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  costUsd?: number;
};

/**
 * Spend for one session. Undefined when the ledger holds nothing for it, so a
 * caller can tell "nothing recorded" from "recorded nothing". `costUsd` is
 * present only when the ledger knows the price: an unpriced vendor reads as no
 * cost at all, never as free.
 */
export function sessionSpend(events: UsageEvent[] | undefined, sessionId: string | undefined): SessionSpend | undefined {
  if (!sessionId || !events?.length) return undefined;
  const totals = chatSpend(events, sessionId);
  if (totals.events === 0) return undefined;
  return {
    tokens: totals.totalTokens,
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    cachedTokens: totals.cacheReadTokens,
    ...(totals.costKnown ? { costUsd: totals.costUsd } : {}),
  };
}

export type CrewSpendRow = {
  sessionId: string;
  label: string;
  kind: "chat" | "worker";
  totals: UsageTotals;
};

/** This chat first, then each orchestrated bot on its own session. */
export function crewSpendRows(
  events: UsageEvent[],
  chatId: string | undefined,
  workers: Array<{ id: string; label: string }>,
): CrewSpendRow[] {
  if (!chatId) return [];
  return [
    { sessionId: chatId, label: "This chat", kind: "chat", totals: chatSpend(events, chatId) },
    ...workers.map((worker) => ({
      sessionId: worker.id,
      label: worker.label,
      kind: "worker" as const,
      totals: chatSpend(events, worker.id),
    })),
  ];
}

export function crewSpendTotal(rows: CrewSpendRow[]): UsageTotals {
  return rows.reduce(
    (sum, row) => ({
      inputTokens: sum.inputTokens + row.totals.inputTokens,
      outputTokens: sum.outputTokens + row.totals.outputTokens,
      cacheReadTokens: sum.cacheReadTokens + row.totals.cacheReadTokens,
      cacheWriteTokens: sum.cacheWriteTokens + row.totals.cacheWriteTokens,
      totalTokens: sum.totalTokens + row.totals.totalTokens,
      costUsd: sum.costUsd + row.totals.costUsd,
      costKnown: sum.costKnown || row.totals.costKnown,
      events: sum.events + row.totals.events,
    }),
    { ...EMPTY },
  );
}

export function byProvider(events: UsageEvent[]): UsageGroup[] {
  return PROVIDERS.map((provider) => {
    const slice = events.filter((event) => event.provider === provider.id);
    return { key: provider.id, label: provider.name, provider: provider.id, ...rollup(slice) };
  });
}

export type DeskUsageCard = UsageGroup & {
  focus: ProviderId | `bot:${string}` | CursorWatchKey | "gemini:argon" | "gemini:third-party";
  color?: string;
};

const DESK_VENDORS: Exclude<ProviderId, "custom">[] = ["grok", "codex", "claude", "cursor", "gemini"];

export function usageProviderForSession(
  session?: { provider?: ProviderId } | null,
  fallback?: ProviderId,
): ProviderId {
  const provider = session?.provider ?? fallback;
  if (provider === "claude" || provider === "codex" || provider === "cursor" || provider === "gemini" || provider === "custom" || provider === "grok") {
    return provider;
  }
  return "grok";
}

/**
 * Which desk bot a usage report belongs to, and so which provider it files
 * under. The session's provider was trusted first, because custom-bot usage
 * once arrived on the Grok channel stamped `grok` while the session knew
 * better. The other case is now real too: a worker spawned by a Cursor
 * orchestrator reports under the orchestrator's session, so the session says
 * `cursor` while the report says `custom` and names Kimi. The model is the
 * fact both sides agree on — a report naming a custom bot's model is that
 * bot's, whatever session it arrived under.
 */
export function usageHomeForReport(
  report: { provider?: ProviderId; model: string; customBotId?: string },
  owner: { provider?: ProviderId; customBotId?: string } | null | undefined,
  bots: Pick<CustomBot, "id" | "name" | "model" | "models">[],
): { provider: ProviderId; customBotId?: string } {
  if (report.customBotId && bots.some((bot) => bot.id === report.customBotId)) {
    return { provider: "custom", customBotId: report.customBotId };
  }
  if (report.provider === "custom" || owner?.provider === "custom") {
    if (owner?.customBotId && bots.some((bot) => bot.id === owner.customBotId)) {
      return { provider: "custom", customBotId: owner.customBotId };
    }
    const matches = bots.filter(
      (bot) => bot.model === report.model || bot.id === report.model || bot.name === report.model || customBotServes(bot, report.model),
    );
    return { provider: "custom", ...(matches.length === 1 ? { customBotId: matches[0]!.id } : {}) };
  }
  return { provider: usageProviderForSession(undefined, report.provider ?? owner?.provider) };
}

export function customBotUsageEvents(
  events: UsageEvent[],
  bot: Pick<CustomBot, "id" | "name" | "model" | "models">,
): UsageEvent[] {
  return events.filter((event) => {
    if (event.provider !== "custom") return false;
    if (event.customBotId) return event.customBotId === bot.id;
    return event.model === bot.model || event.model === bot.id || event.model === bot.name || customBotServes(bot, event.model);
  });
}

/** Move MiniMax/custom tokens that were stored as Grok onto the matching desk bot. */
export function rehomeCustomUsage(
  events: UsageEvent[],
  bots: Pick<CustomBot, "id" | "name" | "model" | "models">[],
  sessions: Pick<Session, "id" | "provider" | "customBotId" | "model">[] = [],
): UsageEvent[] {
  if (events.length === 0 || (bots.length === 0 && sessions.length === 0)) return events;
  return events.map((event) => {
    // An event filed under a desk vendor whose model is a custom bot's is that
    // bot's: a Kimi worker under a Cursor orchestrator was stored as
    // cursor/hf:moonshotai/Kimi-K3. Only an exact model match moves it — a
    // Cursor event on a Cursor model must stay where it is.
    const namedBot = findCustomBotByModel(bots, event.model);
    if (namedBot && event.provider !== "custom") {
      const { lane: _lane, ...rest } = event;
      return { ...rest, provider: "custom", customBotId: namedBot.id };
    }
    if (event.provider === "claude" || event.provider === "codex" || event.provider === "cursor" || event.provider === "gemini") return event;
    const session = event.sessionId ? sessions.find((item) => item.id === event.sessionId) : undefined;
    if (session && session.provider !== "custom") return event;
    const sessionBotId = session?.provider === "custom" ? session.customBotId : undefined;
    const bot =
      bots.find((item) => item.id === event.customBotId || item.id === sessionBotId) ??
      findCustomBotByModel(bots, event.model) ??
      bots.find((item) => item.id === event.model || item.name === event.model);
    if (!bot) return event;
    if (!session && event.provider === "grok") return event;
    if (event.provider === "custom" && event.customBotId === bot.id) return event;
    return { ...event, provider: "custom", customBotId: bot.id };
  });
}

export function cursorLaneEvents(events: UsageEvent[], key: CursorWatchKey): UsageEvent[] {
  return events.filter((event) => {
    if (event.provider !== "cursor") return false;
    if (event.lane === "other-models" || event.lane === "auto-routed") return key === "cursor:other-models";
    if (event.lane === "cursor-models" || event.lane === "auto-cost") return key === "cursor:cursor-models";
    return cursorWatchLane(event.model) === key;
  });
}

export type UsageVisibilitySettings = {
  llms: Settings["llms"] | { grok: LlmLink; claude: LlmLink; codex: LlmLink; cursor?: LlmLink; gemini?: LlmLink };
  customBots: Array<Pick<CustomBot, "id" | "name" | "model" | "models" | "enabled">>;
};

/** Connected and still on. Off in Settings → LLMs means hidden from Usage too. */
export function usageEventVisible(
  event: Pick<UsageEvent, "provider" | "model" | "customBotId">,
  settings: UsageVisibilitySettings,
): boolean {
  if (event.provider === "custom") {
    const bot =
      settings.customBots.find((item) => item.id === event.customBotId) ??
      findCustomBotByModel(settings.customBots, event.model) ??
      settings.customBots.find((item) => item.id === event.model || item.name === event.model);
    return !bot || customBotEnabled(bot);
  }
  return vendorEnabled(settings.llms[event.provider]);
}

export function visibleUsageEvents<T extends Pick<UsageEvent, "provider" | "model" | "customBotId">>(
  events: T[],
  settings: UsageVisibilitySettings,
): T[] {
  return events.filter((event) => usageEventVisible(event, settings));
}

export function deskUsageCards(
  events: UsageEvent[],
  settings: {
    llms: Settings["llms"] | { grok: LlmLink; claude: LlmLink; codex: LlmLink; cursor?: LlmLink; gemini?: LlmLink };
    customBots: CustomBot[];
  },
): DeskUsageCard[] {
  const cards: DeskUsageCard[] = [];
  for (const id of DESK_VENDORS) {
    if (!vendorEnabled(settings.llms[id])) continue;
    if (id === "cursor") {
      for (const key of ["cursor:cursor-models", "cursor:other-models"] as const) {
        const slice = cursorLaneEvents(events, key);
        cards.push({
          key,
          focus: key,
          label: cursorWatchKeyLabel(key),
          provider: "cursor",
          color: vendorTint("cursor", settings.llms.cursor),
          ...rollup(slice),
        });
      }
      continue;
    }
    if (id === "gemini") {
      const rings = [
        { key: "gemini" as const, label: "Gemini" },
        { key: "gemini:argon" as const, label: "Gemini · Argon" },
        { key: "gemini:third-party" as const, label: "Gemini · Claude and GPT" },
      ];
      for (const ring of rings) {
        const slice = events.filter((event) => event.provider === "gemini" && agyWatchKey(event.model) === ring.key);
        cards.push({
          key: ring.key,
          focus: ring.key,
          label: ring.label,
          provider: "gemini",
          color: vendorTint("gemini", settings.llms.gemini),
          ...rollup(slice),
        });
      }
      continue;
    }
    const slice = events.filter((event) => event.provider === id);
    cards.push({
      key: id,
      focus: id,
      label: vendorLabel(id, settings.llms[id]),
      provider: id,
      color: vendorTint(id, settings.llms[id]),
      ...rollup(slice),
    });
  }
  for (const bot of settings.customBots) {
    if (!customBotEnabled(bot)) continue;
    cards.push({
      key: bot.id,
      focus: `bot:${bot.id}`,
      label: bot.name,
      provider: "custom",
      color: bot.color,
      ...rollup(customBotUsageEvents(events, bot)),
    });
  }
  return cards;
}

export function vendorUsedPercent(
  row: Pick<DeskUsageCard, "focus" | "provider" | "key">,
  plans: {
    grok?: GrokPlanUsage;
    codex?: GrokPlanUsage;
    claude?: GrokPlanUsage;
    cursor?: GrokPlanUsage;
    gemini?: GrokPlanUsage;
    custom?: Record<string, GrokPlanUsage | undefined>;
  },
  events: UsageEvent[] = [],
  budget?: number,
  bot?: Pick<CustomBot, "id" | "name" | "model">,
): number {
  const plan = leftoverForCard(row, plans);
  if (plan && Number.isFinite(plan.usedPercent)) {
    return Math.min(100, Math.max(0, plan.usedPercent));
  }
  // A Cursor pool spends against its own allowance, so only its own events
  // count toward the budget.
  const slice =
    row.provider === "custom" && bot
      ? customBotUsageEvents(events, bot)
      : isCursorWatchKey(String(row.focus))
        ? cursorLaneEvents(events, row.focus as CursorWatchKey)
        : isAgyWatchKey(String(row.focus)) || isAgyWatchKey(row.key)
          ? events.filter((event) => event.provider === "gemini" && agyWatchKey(event.model) === (isAgyWatchKey(String(row.focus)) ? row.focus : row.key))
          : events.filter((event) => event.provider === row.provider);
  const used = rollup(slice).totalTokens;
  if (budget && budget > 0 && used > 0) return Math.min(100, (used / budget) * 100);
  return 0;
}

export function colorLuma(color: string): number | null {
  const match = color.trim().match(/^#([0-9a-f]{3,8})$/i);
  if (!match) return null;
  let hex = match[1];
  if (hex.length === 3 || hex.length === 4) hex = [...hex].map((part) => part + part).join("").slice(0, 6);
  else hex = hex.slice(0, 6);
  const red = Number.parseInt(hex.slice(0, 2), 16) / 255;
  const green = Number.parseInt(hex.slice(2, 4), 16) / 255;
  const blue = Number.parseInt(hex.slice(4, 6), 16) / 255;
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function tideNeedsDarkInk(
  vendorColor: string,
  provider: ProviderId,
  theme: "light" | "dark" | "workhorse",
): boolean {
  const luma = colorLuma(vendorColor);
  if (luma != null) return luma > 0.58;
  if (provider === "grok") return theme !== "light";
  return false;
}

/** Remaining allowance for the This chat tide. 99% left fills the box. */
export function vendorTidePercent(
  row: Pick<DeskUsageCard, "focus" | "provider" | "key">,
  plans: {
    grok?: GrokPlanUsage;
    codex?: GrokPlanUsage;
    claude?: GrokPlanUsage;
    cursor?: GrokPlanUsage;
    gemini?: GrokPlanUsage;
    custom?: Record<string, GrokPlanUsage | undefined>;
  },
  events: UsageEvent[] = [],
  budget?: number,
  bot?: Pick<CustomBot, "id" | "name" | "model">,
): number {
  const plan = leftoverForCard(row, plans);
  if (plan && Number.isFinite(plan.leftPercent)) {
    return Math.min(100, Math.max(0, plan.leftPercent));
  }
  return Math.min(100, Math.max(0, 100 - vendorUsedPercent(row, plans, events, budget, bot)));
}

/**
 * Session setup paints a leftover percent only when that meter is known.
 * Cursor keeps its budget fallback. Grok, Claude, Codex, and a custom bot
 * with no settled plan paint nothing. The two Cursor pools stay separate.
 */
export function setupPaintsTide(
  provider: string,
  plan: { leftPercent?: number } | undefined,
): boolean {
  if (provider === "cursor") return true;
  if (provider === "grok" || provider === "claude" || provider === "codex" || provider === "custom") {
    return typeof plan?.leftPercent === "number" && Number.isFinite(plan.leftPercent);
  }
  return true;
}

export function leftoverForCard(
  row: Pick<DeskUsageCard, "focus" | "provider" | "key">,
  plans: {
    grok?: GrokPlanUsage;
    codex?: GrokPlanUsage;
    claude?: GrokPlanUsage;
    cursor?: GrokPlanUsage;
    gemini?: GrokPlanUsage;
    custom?: Record<string, GrokPlanUsage | undefined>;
  },
): GrokPlanUsage | undefined {
  if (row.focus.startsWith("bot:")) {
    const id = row.focus.slice(4);
    return plans.custom?.[row.key] ?? plans.custom?.[id] ?? plans.custom?.[row.focus];
  }
  if (isCursorWatchKey(String(row.focus))) {
    return cursorLanePlan(plans.cursor, row.focus as CursorWatchKey);
  }
  if (row.provider === "cursor") {
    return cursorLanePlan(plans.cursor, cursorWatchLane(row.key));
  }
  if (row.focus === "gemini:argon" || row.key === "gemini:argon") return agyGroupPlan(plans.gemini, "argon");
  if (row.focus === "gemini:third-party" || row.key === "gemini:third-party") return agyGroupPlan(plans.gemini, "third-party");
  if (row.provider === "gemini" || isAgyWatchKey(String(row.focus))) return agyGroupPlan(plans.gemini, "gemini");
  if (row.provider === "grok") return plans.grok;
  if (row.provider === "codex") return plans.codex;
  if (row.provider === "claude") return plans.claude;
  return undefined;
}

/**
 * Has this meter been fetched at least once? A settled fetch is known even when
 * it came back empty: a 404, an auth failure, or a dead socket is unknown, not
 * still loading. Built-in vendors read `vendorPlanKnown`, custom bots keep
 * their per-bot map.
 */
export function leftoverFetchKnown(input: {
  provider: ProviderId;
  botId?: string;
  vendorPlanKnown: Record<string, boolean>;
  customPlanKnown: Record<string, boolean>;
}): boolean {
  if (input.provider === "custom") return Boolean(input.botId && input.customPlanKnown[input.botId]);
  return Boolean(input.vendorPlanKnown[input.provider]);
}

/** Copy under the leftover ring when the weekly plan is missing. */
export function leftoverMissingCopy(input: {
  hasKey: boolean;
  fetchKnown: boolean;
  canLoad: boolean;
  planName: string;
}): string {
  if (!input.hasKey) return "This key isn't stored. Paste it on the bot in Settings to track leftover.";
  if (input.fetchKnown) return "Couldn't read weekly leftover for this key.";
  if (input.canLoad) return "Loading weekly plan usage…";
  return `Restart Workhorse to load ${input.planName} plan usage.`;
}

export function cursorLanePlan(plan: GrokPlanUsage | undefined, key: CursorWatchKey): GrokPlanUsage | undefined {
  if (!plan) return undefined;
  const productName = key === "cursor:other-models" ? "other-models" : "cursor-models";
  const product = plan.products.find((item) => item.product === productName);
  if (!product) return undefined;
  return {
    usedPercent: product.usagePercent,
    leftPercent: Math.max(0, 100 - product.usagePercent),
    period: "monthly",
    resetsAt: product.resetsAt ?? plan.resetsAt,
    ...(plan.observedAt ? { observedAt: plan.observedAt } : {}),
    prepaidBalance: 0,
    products: [product],
  };
}

/**
 * The moment a plan was read, stamped where it was read.
 *
 * Only the Grok fetcher stamped `observedAt`, so the expiry credit and the
 * stale mark were armed for one vendor of five. A plan handed back from a
 * cache keeps the stamp it was cached with; only a fresh parse gets now.
 */
export function planObservedNow<T extends { observedAt?: string }>(plan: T | undefined, now = Date.now()): T | undefined {
  if (!plan) return plan;
  if (plan.observedAt) return plan;
  return { ...plan, observedAt: new Date(now).toISOString() };
}

const TIME_WINDOW = /^(session|weekly(_all|_scoped)?|primary|interval|five_hour|5h)$/i;
const SHORT_WINDOW = /^(session|primary|interval|five_hour|5h)$/i;
/**
 * The allowance: what the subscription grants over its billing period. Codex
 * calls its weekly `primary`, so this is by product id, not by label.
 */
const ALLOWANCE_WINDOW = /^(weekly(_all)?|primary)$/i;
/** A rate limit that refills within hours. Not an allowance. */
const BURST_WINDOW = /^(session|interval|five_hour|5h)$/i;

function clampLeftover(value: number): number {
  return Math.min(100, Math.max(0, value));
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|::1|[a-z0-9-]+\.local)$/i;

/** An ordinary local model has no allowance. Grok Bot's separate weekly meter is carved out. */
export function isLocalEndpoint(baseUrl: string | undefined): boolean {
  if (!baseUrl?.trim()) return false;
  try {
    return !isGrokBotUrl(baseUrl) && LOCAL_HOST.test(new URL(baseUrl).hostname);
  } catch {
    return false;
  }
}

/** Loopback, mDNS (.local), LAN RFC1918/internal, or Tailscale (.ts.net / 100.64/10) host; excludes Grok Bot. */
export function isPrivateOrTailnetHost(baseUrl: string | undefined): boolean {
  return Boolean(baseUrl?.trim()) && isLocalCustomUrl(baseUrl!);
}

export type PlanAllowance =
  | { status: "known"; leftPercent: number; window?: GrokPlanProduct }
  | { status: "unmetered"; why: "declared" | "dead-gauge" | "local" }
  | { status: "unknown" };

/**
 * How much of this plan is left, decided once.
 *
 * The ring, the MCP capacity snapshot and routing each used to answer this
 * their own way and disagree. On 2026-08-20 one MiniMax plan — weekly 0%, 5h
 * 100% — read `0%` on the ring, `known: 100` to the MCP, and `unmetered` to
 * routing. Kimi, weekly 47% used, read `100%` on the ring because the ring
 * showed the 5h burst instead of the allowance.
 *
 * A burst window is a rate limit, not an allowance: spending it means wait
 * twenty minutes, not the subscription is gone.
 */
export function planAllowance(
  plan: GrokPlanUsage | undefined,
  options: { local?: boolean; provider?: ProviderId } = {},
): PlanAllowance {
  // A model on this machine has no cap to report and never will.
  if (options.local) return { status: "unmetered", why: "local" };
  if (!plan) return { status: "unknown" };
  const windows = planTimeWindows(plan);
  const allowance =
    options.provider === "claude"
      ? windows.find((item) => item.product === "weekly_all")
      : windows.find((item) => ALLOWANCE_WINDOW.test(item.product));
  if (allowance?.unlimited) return { status: "unmetered", why: "declared" };
  if (allowance) {
    // A gauge reading exactly zero while a burst window drains is not a full
    // allowance — it is a gauge that never moves. MiniMax reports an
    // unlimited weekly seat that way, with no flag to say so.
    const burstDrawn = windows.some(
      (item) => BURST_WINDOW.test(item.product) && !item.unlimited && item.usagePercent > 0,
    );
    if (allowance.usagePercent === 0 && burstDrawn) return { status: "unmetered", why: "dead-gauge" };
    return { status: "known", leftPercent: clampLeftover(100 - allowance.usagePercent), window: allowance };
  }
  const metered = windows.find((item) => !item.unlimited);
  if (metered) {
    return { status: "known", leftPercent: clampLeftover(100 - metered.usagePercent), window: metered };
  }
  if (windows.length > 0) return { status: "unmetered", why: "declared" };
  if (Number.isFinite(plan.leftPercent)) return { status: "known", leftPercent: clampLeftover(plan.leftPercent) };
  return { status: "unknown" };
}

export function isPlanTimeWindow(product: string): boolean {
  return TIME_WINDOW.test(product);
}

export function planTimeWindows(plan: GrokPlanUsage | undefined): GrokPlanProduct[] {
  return (plan?.products ?? []).filter((item) => isPlanTimeWindow(item.product));
}

export function weeklyPlanLeftover(plan: GrokPlanUsage | undefined): number | undefined {
  if (!plan) return undefined;
  const weekly = plan.products.find((item) => /weekly/i.test(item.product));
  if (weekly?.unlimited) return undefined;
  if (weekly) return Math.min(100, Math.max(0, 100 - weekly.usagePercent));
  if (plan.products.some((item) => item.unlimited && /weekly/i.test(item.product))) return undefined;
  if (Number.isFinite(plan.leftPercent)) return Math.min(100, Math.max(0, plan.leftPercent));
  return undefined;
}

export function isShortPlanWindow(product: string): boolean {
  return SHORT_WINDOW.test(product);
}

export const SHORT_WINDOW_STALE_MS = 5 * 3_600_000;

/**
 * Whether a short-rate (5h / session) snapshot is still governing right now:
 * future `resetsAt` holds active; elapsed `resetsAt` clears; missing/invalid
 * `resetsAt` clears ONLY when `observedAt` is valid, in the past, and strictly
 * older than `SHORT_WINDOW_STALE_MS` (5h). Missing, malformed, or future
 * `observedAt` fails closed.
 */
export function isShortWindowActive(
  window: { resetsAt?: string; observedAt?: string },
  now = Date.now(),
): boolean {
  const resetRaw = window.resetsAt?.trim();
  if (resetRaw) {
    const resetMs = Date.parse(resetRaw);
    if (Number.isFinite(resetMs)) return resetMs > now;
  }
  const observedRaw = window.observedAt?.trim();
  if (!observedRaw) return true;
  const observedMs = Date.parse(observedRaw);
  if (!Number.isFinite(observedMs) || observedMs > now) return true;
  return now - observedMs <= SHORT_WINDOW_STALE_MS;
}

/** When the short-rate window (5h / session / interval) is empty, spawns must stop even if weekly leftover remains. */
export function burstWindowBlocksCall(
  plan: GrokPlanUsage | undefined,
  spentPercent = 0.5,
  now?: number,
): { blocked: true; windowLabel: string; resetsAt?: string } | { blocked: false } {
  if (!plan) return { blocked: false };
  const pool = planTimeWindows(plan).length > 0 ? planTimeWindows(plan) : (plan.products ?? []);
  const burst = pool.find(
    (item) =>
      isShortPlanWindow(item.product) &&
      !item.unlimited &&
      !(item.product === "primary" && plan.period === "weekly" && !/5\s?h|5-hour|five hour/i.test(item.label ?? "")),
  );
  if (!burst) return { blocked: false };
  if (typeof now === "number" && !isShortWindowActive({ resetsAt: burst.resetsAt, observedAt: plan.observedAt }, now)) {
    return { blocked: false };
  }
  const left = clampLeftover(100 - burst.usagePercent);
  if (left > spentPercent) return { blocked: false };
  const windowLabel =
    burst.product === "five_hour" || burst.product === "primary" || burst.label === "5h"
      ? "5-hour"
      : burst.label?.trim() || "Short-rate";
  return { blocked: true, windowLabel, ...(burst.resetsAt ? { resetsAt: burst.resetsAt } : {}) };
}

export function planWindowPreference(product: string): UsagePlanWindow {
  return isShortPlanWindow(product) ? "short" : "weekly";
}

export function pickPreferredPlanWindow(
  plan: GrokPlanUsage | undefined,
  preference: UsagePlanWindow | undefined,
  provider?: ProviderId,
): GrokPlanProduct | undefined {
  const windows = planTimeWindows(plan);
  const pool = windows.length > 0 ? windows : (plan?.products ?? []);
  if (pool.length === 0) return undefined;
  if (preference === "short") {
    return pool.find((item) => isShortPlanWindow(item.product)) ?? pickPlanWindow(plan, undefined, provider);
  }
  if (preference === "weekly") {
    if (provider === "claude") {
      return pool.find((item) => item.product === "weekly_all") ?? pool.find((item) => ALLOWANCE_WINDOW.test(item.product)) ?? pool[0];
    }
    return (
      pool.find((item) => ALLOWANCE_WINDOW.test(item.product)) ??
      pool.find((item) => /weekly/i.test(item.product)) ??
      pickPlanWindow(plan, undefined, provider)
    );
  }
  return pickPlanWindow(plan, undefined, provider);
}

export function pickPlanWindow(
  plan: GrokPlanUsage | undefined,
  id?: string,
  provider?: ProviderId,
  preference?: UsagePlanWindow,
): GrokPlanProduct | undefined {
  const windows = planTimeWindows(plan);
  const pool = windows.length > 0 ? windows : (plan?.products ?? []);
  if (pool.length === 0) return undefined;
  if (id) {
    const hit = pool.find((item) => item.product === id);
    if (hit && (!preference || planWindowPreference(hit.product) === preference)) return hit;
  }
  if (preference) return pickPreferredPlanWindow(plan, preference, provider);
  if (provider === "claude") {
    return pool.find((item) => item.product === "weekly_all") ?? pool[0];
  }
  return (
    pool.find((item) => !item.unlimited && SHORT_WINDOW.test(item.product)) ??
    pool.find((item) => !item.unlimited) ??
    pool[0]
  );
}

export function pickClaudeWindow(
  plan: GrokPlanUsage | undefined,
  id?: string,
): GrokPlanProduct | undefined {
  return pickPlanWindow(plan, id, "claude");
}

function claudeWindowTab(item: GrokPlanProduct): string {
  if (item.product === "session") return item.label === "5h" ? "5h" : "Session";
  if (item.product === "weekly_all" || item.product === "weekly") return "Weekly";
  return item.label;
}

export function claudeWindowTabs(plan: GrokPlanUsage | undefined): { id: string; label: string }[] {
  return (plan?.products ?? []).map((item) => ({ id: item.product, label: claudeWindowTab(item) }));
}

export function planWindowChip(
  plan: GrokPlanUsage | undefined,
  options: { local?: boolean; provider?: ProviderId } = {},
): string | undefined {
  const windows = planTimeWindows(plan);
  // Cursor leftover is a monthly product pool, not a weekly/5h window. Without
  // this fallback the ring showed leftover while the line under it said
  // "No token data" — true of the ledger, a lie about the meter.
  const rows = windows.length > 0 ? windows : (plan?.products ?? []);
  if (rows.length === 0) return undefined;
  const allowance = planAllowance(plan, options);
  const deadGauge = allowance.status === "unmetered" && allowance.why === "dead-gauge";
  return rows
    .map((item) => {
      // Once the allowance is judged unmetered, its gauge stops being a
      // number worth printing: "Weekly: 0%" is the fiction we just saw through.
      const uncapped = item.unlimited || (deadGauge && ALLOWANCE_WINDOW.test(item.product));
      // Leftover, like the ring above it. This line used to print spend, so a
      // card read "53%" in the ring and "Weekly: 47%" underneath: two numbers,
      // opposite meanings, one card.
      return uncapped ? `${item.label}: ∞` : `${item.label}: ${Math.round(clampLeftover(100 - item.usagePercent))}%`;
    })
    .join(" · ");
}

/** All desk rings are leftover: 100% means the allowance is still full. ∞ means no cap. */
export function planRingView(
  row: Pick<DeskUsageCard, "focus" | "provider" | "key">,
  plans: Parameters<typeof leftoverForCard>[1],
  claudeWindow?: string,
  options: { local?: boolean; preference?: UsagePlanWindow } = {},
): { value: number; label: string; plan?: GrokPlanUsage; unmetered?: boolean } | undefined {
  const plan = leftoverForCard(row, plans);
  // A model on this machine reports no allowance because it has none. That is
  // an answer, not a gap, so it reads ∞ rather than the "…" of a meter we
  // tried and failed to read.
  if (!plan) return options.local ? { value: 1, label: "∞", unmetered: true } : undefined;
  // A window the person picked from the tabs wins: they asked for that one.
  const chosen = claudeWindow
    ? (plan.products ?? []).find((item) => item.product === claudeWindow)
    : options.preference === "short"
      ? pickPreferredPlanWindow(plan, "short", row.provider)
      : undefined;
  if (chosen) {
    if (chosen.unlimited) return { value: 1, label: "∞", plan, unmetered: true };
    const left = clampLeftover(100 - chosen.usagePercent);
    return { value: left / 100, label: `${Math.round(left)}%`, plan };
  }
  const allowance = planAllowance(plan, { ...options, provider: row.provider });
  if (allowance.status === "unmetered") return { value: 1, label: "∞", plan, unmetered: true };
  if (allowance.status === "known") {
    return { value: allowance.leftPercent / 100, label: `${Math.round(allowance.leftPercent)}%`, plan };
  }
  return undefined;
}

export function formatPlanReset(iso?: string, now = Date.now()): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const delta = date.getTime() - now;
  if (delta > 0 && delta < 12 * 60 * 60 * 1000) {
    // Round the whole span to minutes before splitting it. Rounding only the
    // remainder read 1 h 59 m 45 s as "1 hr 60 min".
    const total = Math.round(delta / 60_000);
    const hours = Math.floor(total / 60);
    const minutes = total % 60;
    if (hours <= 0) return `Resets in ${minutes} min`;
    return `Resets in ${hours} hr${minutes ? ` ${minutes} min` : ""}`;
  }
  return `Resets ${date.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}`;
}

export function formatPlanObservation(iso?: string, now = Date.now()): string {
  if (!iso) return "";
  const stamp = Date.parse(iso);
  if (!Number.isFinite(stamp)) return "";
  const minutes = Math.floor(Math.max(0, now - stamp) / 60_000);
  if (minutes < 1) return "Updated now";
  if (minutes < 60) return `Updated ${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Updated ${hours}h ago`;
  return `Updated ${Math.floor(hours / 24)}d ago`;
}

function customBotForEvent(event: UsageEvent, bots: HeatBotHint[]): HeatBotHint | undefined {
  if (event.customBotId) {
    const hit = bots.find((bot) => bot.id === event.customBotId);
    if (hit) return hit;
  }
  const slug = usageModelKey(event.model);
  return bots.find(
    (bot) =>
      usageModelKey(bot.model) === slug || usageModelKey(bot.name) === slug || bot.id === event.model,
  );
}

export function byModel(events: UsageEvent[], customBots: CustomBot[] = []): UsageGroup[] {
  const map = new Map<string, UsageGroup>();
  for (const event of events) {
    const provider = event.provider;
    const model = normalizeModelId(provider, event.model);
    const bot = provider === "custom" ? customBotForEvent(event, customBots) : undefined;
    const key = bot ? `bot:${bot.id}:${usageModelKey(model)}` : `${provider}:${usageModelKey(model)}`;
    const current = map.get(key) ?? {
      key,
      label: model,
      provider,
      ...(bot?.color ? { color: bot.color } : {}),
      ...EMPTY,
    };
    map.set(key, {
      ...add(current, event),
      key,
      label: model,
      provider,
      ...(current.color ? { color: current.color } : {}),
    });
  }
  return [...map.values()].sort((a, b) => b.totalTokens - a.totalTokens);
}

export type UsageDay = {
  key: string;
  letter: string;
  totalTokens: number;
};

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_LETTERS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

function startOfDay(now: number): Date {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  return date;
}

export function weekDays(events: UsageEvent[], now = Date.now()): UsageDay[] {
  return stretchBuckets(events, "week", now);
}

export function stretchBuckets(events: UsageEvent[], range: UsageRange, now = Date.now()): UsageDay[] {
  if (range === "today") {
    const start = startOfDay(now);
    const parts: { key: string; letter: string; fromHour: number }[] = [
      { key: "night", letter: "Night", fromHour: 0 },
      { key: "morning", letter: "Morning", fromHour: 6 },
      { key: "afternoon", letter: "Afternoon", fromHour: 12 },
      { key: "evening", letter: "Evening", fromHour: 18 },
    ];
    return parts.map((part) => {
      const from = start.getTime() + part.fromHour * 60 * 60 * 1000;
      const to = from + 6 * 60 * 60 * 1000;
      return {
        key: part.key,
        letter: part.letter,
        totalTokens: rollup(events.filter((event) => {
          const at = usageTimestamp(event.at, now);
          return at >= from && at < to;
        })).totalTokens,
      };
    });
  }

  if (range === "week") {
    const monday = startOfDay(now);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const days: UsageDay[] = [];
    for (let index = 0; index < 7; index += 1) {
      const day = new Date(monday);
      day.setDate(monday.getDate() + index);
      const from = day.getTime();
      const to = from + 24 * 60 * 60 * 1000;
      days.push({
        key: `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`,
        letter: DAY_NAMES[day.getDay()] ?? "Monday",
        totalTokens: rollup(events.filter((event) => {
          const at = usageTimestamp(event.at, now);
          return at >= from && at < to;
        })).totalTokens,
      });
    }
    return days;
  }

  if (range === "month") {
    const first = startOfDay(now);
    first.setDate(1);
    const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const weeks: UsageDay[] = [];
    for (let startDate = 1; startDate <= daysInMonth; startDate += 7) {
      const endDate = Math.min(startDate + 6, daysInMonth);
      const from = new Date(first.getFullYear(), first.getMonth(), startDate).getTime();
      const to = new Date(first.getFullYear(), first.getMonth(), endDate + 1).getTime();
      weeks.push({
        key: `${first.getFullYear()}-${first.getMonth() + 1}-w${startDate}`,
        letter: `${startDate}–${endDate}`,
        totalTokens: rollup(events.filter((event) => {
          const at = usageTimestamp(event.at, now);
          return at >= from && at < to;
        })).totalTokens,
      });
    }
    return weeks;
  }

  const cursor = startOfDay(now);
  cursor.setDate(1);
  cursor.setMonth(cursor.getMonth() - 11);
  const months: UsageDay[] = [];
  for (let index = 0; index < 12; index += 1) {
    const from = new Date(cursor.getFullYear(), cursor.getMonth() + index, 1).getTime();
    const to = new Date(cursor.getFullYear(), cursor.getMonth() + index + 1, 1).getTime();
    const stamp = new Date(from);
    months.push({
      key: `${stamp.getFullYear()}-${stamp.getMonth() + 1}`,
      letter: MONTH_LETTERS[stamp.getMonth()] ?? "J",
      totalTokens: rollup(events.filter((event) => {
        const at = usageTimestamp(event.at, now);
        return at >= from && at < to;
      })).totalTokens,
    });
  }
  return months;
}

export type HeatBot = {
  provider: ProviderId;
  key?: string;
  label: string;
  color?: string;
  tokens: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
};

type HeatBotHint = Pick<CustomBot, "id" | "name" | "model" | "color">;

export type VendorLooks = Partial<
  Record<Exclude<ProviderId, "custom">, Pick<LlmLink, "name" | "color">>
>;

export function heatCellBots(
  events: UsageEvent[],
  customBots: HeatBotHint[] = [],
  looks: VendorLooks = {},
): HeatBot[] {
  const rows = new Map<string, HeatBot>();
  for (const event of events) {
    const bot = customBotForEvent(event, customBots);
    // Composer-pool Cursor models keep Cursor grey. Do not paint Cursor Grok
    // as Grok white on the leftover ring's own card.
    const provider = bot
      ? "custom"
      : event.provider === "cursor" && cursorWatchLane(event.model) === "cursor:cursor-models"
        ? "cursor"
        : usageToneForModel(event.model, event.provider);
    const look = provider === "custom" ? undefined : looks[provider];
    const key = bot ? `bot:${bot.id}` : provider;
    const current = rows.get(key);
    const tokens = (current?.tokens ?? 0) + eventTotal(event);
    const inputTokens = (current?.inputTokens ?? 0) + event.inputTokens;
    const outputTokens = (current?.outputTokens ?? 0) + event.outputTokens;
    const cacheReadTokens = (current?.cacheReadTokens ?? 0) + (event.cacheReadTokens ?? 0);
    rows.set(key, {
      provider,
      key: bot?.id ?? current?.key,
      label: bot?.name || look?.name?.trim() || (provider === "custom" ? "Custom" : PROVIDERS.find((item) => item.id === provider)?.name || provider),
      color: bot?.color || look?.color || current?.color,
      tokens,
      inputTokens,
      outputTokens,
      cacheReadTokens,
    });
  }
  return [...rows.values()].filter((row) => row.tokens > 0);
}

export function vendorInk(provider: ProviderId, color?: string): string {
  return color && color.trim() ? color : `var(--${provider})`;
}

/** Sunset, magenta, violet, blue — the layers in the Workhorse mark. */
export const HORSE_NATIVE_INKS = ["#fc561e", "#f0245d", "#6f21e7", "#2040e0"] as const;

export type ProfileHorseInk = {
  key: string;
  label: string;
  color: string;
  tokens: number;
  share: number;
};

function withHorseShares(inks: Array<Omit<ProfileHorseInk, "share">>): ProfileHorseInk[] {
  const total = inks.reduce((sum, ink) => sum + ink.tokens, 0) || 1;
  return inks.map((ink) => ({ ...ink, share: ink.tokens / total }));
}

/** Unique inks for bots that have billed usage. Empty means show the native mark. */
export function profileHorseInks(
  usage: UsageEvent[],
  settings: {
    customBots: CustomBot[];
    llms: Settings["llms"];
  },
): ProfileHorseInk[] {
  const bots = heatCellBots(usage, settings.customBots, {
    grok: settings.llms.grok,
    claude: settings.llms.claude,
    codex: settings.llms.codex,
    cursor: settings.llms.cursor,
  });
  if (bots.length === 0) {
    return withHorseShares(
      HORSE_NATIVE_INKS.map((color, index) => ({
        key: `horse-${index}`,
        label: "Workhorse",
        color,
        tokens: 1,
      })),
    );
  }
  return withHorseShares(
    [...bots]
      .sort((a, b) => b.tokens - a.tokens)
      .map((bot) => ({
        key: bot.key ? `bot:${bot.key}` : bot.provider,
        label: bot.label,
        color: vendorInk(bot.provider, bot.color),
        tokens: bot.tokens,
      })),
  );
}

/** Keep 1% bots as a speck; drop true trace spend. */
export function profileHorseVisualInks(inks: ProfileHorseInk[]): ProfileHorseInk[] {
  const used = inks.filter((ink) => !ink.key.startsWith("horse-"));
  if (used.length === 0) return inks;
  const visible = used.filter((ink) => ink.share >= 0.01);
  const source = visible.length > 0 ? visible : used.slice(0, 1);
  return withHorseShares(
    source.map((ink) => ({
      key: ink.key,
      label: ink.label,
      color: ink.color,
      tokens: ink.tokens,
    })),
  );
}

export const HORSE_BLOB_COUNT = 64;

export type ProfileHorseBlob = {
  key: string;
  color: string;
  left: number;
  top: number;
  size: number;
  delay: number;
  duration: number;
  driftX: number;
  driftY: number;
};

/** Irregular drifting blobs. Count follows share; colors stay themselves. */
export function profileHorseBlobs(inks: ProfileHorseInk[], count = HORSE_BLOB_COUNT): ProfileHorseBlob[] {
  if (inks.length === 0) return [];
  const picks: ProfileHorseInk[] = [];
  const errors = inks.map(() => 0);
  for (let index = 0; index < count; index += 1) {
    let best = 0;
    for (let slot = 0; slot < inks.length; slot += 1) {
      errors[slot] += inks[slot].share;
      if (errors[slot] > errors[best]) best = slot;
    }
    errors[best] -= 1;
    picks.push(inks[best]);
  }
  return picks.map((ink, index) => {
    const radius = Math.sqrt((index + 0.5) / count) * 44;
    const angle = index * 2.399963229728653;
    const left = Math.min(92, Math.max(8, 50 + Math.cos(angle) * radius + (((index * 0.6180339887) % 1) - 0.5) * 16));
    const top = Math.min(92, Math.max(8, 50 + Math.sin(angle) * radius * 1.08 + (((index * 0.4142135623) % 1) - 0.5) * 16));
    const signX = index % 2 === 0 ? 1 : -1;
    const signY = index % 3 === 0 ? -1 : 1;
    return {
      key: `${ink.key}-${index}`,
      color: ink.color,
      left,
      top,
      size: 8 + ((index * 17) % 15),
      delay: -((index * 0.73) % 11),
      duration: 2.8 + ((index * 13) % 70) / 10,
      driftX: signX * (5 + ((index * 11) % 16) * 0.25),
      driftY: signY * (4.5 + ((index * 7) % 14) * 0.25),
    };
  });
}

export type ProfileHorseTip = {
  title: "Your Workhorse";
  blurb: string;
  parts: ProfileHorseInk[];
};

export function profileHorseTip(inks: ProfileHorseInk[]): ProfileHorseTip {
  const used = inks.filter((ink) => !ink.key.startsWith("horse-"));
  if (used.length === 0) {
    return {
      title: "Your Workhorse",
      blurb: "Your usage colors the mark.",
      parts: [],
    };
  }
  return {
    title: "Your Workhorse",
    blurb: "Made from the bots you have called.",
    parts: used,
  };
}

function pct(value: number): number {
  return Math.round(Math.min(100, Math.max(0, value)) * 100) / 100;
}

export type StretchBlend = UsageRange;

type HeatSlice = { color: string; start: number; end: number };

function heatSlices(bots: HeatBot[]): HeatSlice[] {
  const total = bots.reduce((sum, bot) => sum + bot.tokens, 0);
  if (total <= 0) return [];
  let at = 0;
  return bots.map((bot) => {
    const start = at;
    at += (bot.tokens / total) * 100;
    return { color: vendorInk(bot.provider, bot.color), start, end: at };
  });
}

/** Mix at each slice seam, in percent of the circle. */
const PIE_SEAM = (2 / 360) * 100;

function seamFade(span: number, neighbor: number): number {
  return Math.min(PIE_SEAM, Math.max(0, span) / 2, Math.max(0, neighbor) / 2);
}

function conicPie(slices: HeatSlice[]): string {
  if (slices.length === 0) return "";
  if (slices.length === 1) return `${slices[0].color} 0% 100%`;
  const spans = slices.map((slice) => Math.max(0, slice.end - slice.start));
  const stops = slices.map((slice, index) => {
    const fadeIn = seamFade(spans[index], spans[(index + slices.length - 1) % slices.length]);
    const fadeOut = seamFade(spans[index], spans[(index + 1) % slices.length]);
    return `${slice.color} ${pct(slice.start + fadeIn)}% ${pct(slice.end - fadeOut)}%`;
  });
  return `conic-gradient(from -90deg, ${stops.join(", ")})`;
}

/** Clock pie for every This-stretch range, with a hairline blend at each seam. */
export function cellDotBackground(
  cell: Pick<HeatCell, "tokens" | "bots" | "pad">,
  _peak: number,
  _blend: StretchBlend = "today",
): string | undefined {
  if (cell.pad || cell.tokens <= 0 || cell.bots.length === 0) return undefined;
  if (cell.bots.length === 1) {
    return vendorInk(cell.bots[0].provider, cell.bots[0].color);
  }
  const slices = heatSlices(cell.bots);
  if (slices.length === 0) return undefined;
  return conicPie(slices);
}

export type HeatCell = {
  key: string;
  tokens: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  bots: HeatBot[];
  label: string;
  pad?: boolean;
};

export type StretchHeatmap = {
  rows: number;
  columns: HeatCell[][];
  labels: { text: string; column: number }[];
};

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_FULL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function mondayOnOrBefore(date: Date): Date {
  const monday = startOfDay(date.getTime());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}

function sliceCell(
  events: UsageEvent[],
  from: number,
  to: number,
  key: string,
  label: string,
  pad = false,
  customBots: HeatBotHint[] = [],
  looks: VendorLooks = {},
  now = Date.now(),
): HeatCell {
  if (pad) {
    return { key, tokens: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, bots: [], label, pad: true };
  }
  const slice = events.filter((event) => {
    const at = usageTimestamp(event.at, now);
    return at >= from && at < to;
  });
  const totals = rollup(slice);
  return {
    key,
    tokens: totals.totalTokens,
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    cacheReadTokens: totals.cacheReadTokens,
    bots: heatCellBots(slice, customBots, looks),
    label,
    pad: false,
  };
}

function weekGrid(
  events: UsageEvent[],
  from: Date,
  to: Date,
  customBots: HeatBotHint[] = [],
  looks: VendorLooks = {},
  now = Date.now(),
): StretchHeatmap {
  const columns: HeatCell[][] = [];
  const labels: { text: string; column: number }[] = [];
  let cursor = mondayOnOrBefore(from);
  let lastMonth = -1;
  let column = 0;
  const end = to.getTime();
  const start = from.getTime();
  while (cursor.getTime() < end) {
    const cells: HeatCell[] = [];
    for (let offset = 0; offset < 7; offset += 1) {
      const day = new Date(cursor);
      day.setDate(cursor.getDate() + offset);
      const fromDay = day.getTime();
      const pad = fromDay < start || fromDay >= end;
      cells.push(
        sliceCell(
          events,
          fromDay,
          fromDay + 24 * 60 * 60 * 1000,
          `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`,
          `${MONTH_SHORT[day.getMonth()]} ${day.getDate()}`,
          pad,
          customBots,
          looks,
          now,
        ),
      );
    }
    if (cursor.getMonth() !== lastMonth && cursor.getTime() + 6 * 24 * 60 * 60 * 1000 >= start) {
      labels.push({ text: MONTH_FULL[cursor.getMonth()] ?? "", column });
      lastMonth = cursor.getMonth();
    }
    columns.push(cells);
    cursor = new Date(cursor);
    cursor.setDate(cursor.getDate() + 7);
    column += 1;
  }
  return { rows: 7, columns, labels };
}

export function stretchHeatmap(
  events: UsageEvent[],
  range: UsageRange,
  now = Date.now(),
  customBots: HeatBotHint[] = [],
  looks: VendorLooks = {},
): StretchHeatmap {
  if (range === "today") {
    const start = startOfDay(now);
    const columns: HeatCell[][] = [];
    const labels: { text: string; column: number }[] = [];
    for (let hour = 0; hour < 24; hour += 1) {
      const from = start.getTime() + hour * 60 * 60 * 1000;
      const clock = hour % 12 === 0 ? 12 : hour % 12;
      const stamp = `${clock} ${hour < 12 ? "AM" : "PM"}`;
      columns.push([sliceCell(events, from, from + 60 * 60 * 1000, `h${hour}`, stamp, false, customBots, looks, now)]);
      if (hour % 6 === 0) labels.push({ text: stamp, column: hour });
    }
    return { rows: 1, columns, labels };
  }

  if (range === "week") {
    const monday = mondayOnOrBefore(new Date(now));
    const columns: HeatCell[][] = [];
    const labels: { text: string; column: number }[] = [];
    for (let index = 0; index < 7; index += 1) {
      const day = new Date(monday);
      day.setDate(monday.getDate() + index);
      const from = day.getTime();
      const name = DAY_NAMES[day.getDay()] ?? "Monday";
      columns.push([
        sliceCell(
          events,
          from,
          from + 24 * 60 * 60 * 1000,
          `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`,
          name,
          false,
          customBots,
          looks,
          now,
        ),
      ]);
      labels.push({ text: name, column: index });
    }
    return { rows: 1, columns, labels };
  }

  if (range === "month") {
    const start = startOfDay(now);
    start.setDate(start.getDate() - 29);
    const columns: HeatCell[][] = [];
    const labels: { text: string; column: number }[] = [];
    for (let index = 0; index < 30; index += 1) {
      const day = new Date(start);
      day.setDate(start.getDate() + index);
      const from = day.getTime();
      const stamp = `${MONTH_SHORT[day.getMonth()]} ${day.getDate()}`;
      columns.push([
        sliceCell(
          events,
          from,
          from + 24 * 60 * 60 * 1000,
          `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`,
          stamp,
          false,
          customBots,
          looks,
          now,
        ),
      ]);
      if (index === 0 || day.getDate() === 1 || index % 5 === 0) {
        labels.push({
          text: index === 0 || day.getDate() === 1 ? stamp : String(day.getDate()),
          column: index,
        });
      }
    }
    return { rows: 1, columns, labels };
  }

  const start = startOfDay(now);
  start.setDate(1);
  start.setMonth(start.getMonth() - 11);
  const end = startOfDay(now);
  end.setDate(end.getDate() + 1);
  return weekGrid(events, start, end, customBots, looks, now);
}

export function heatmapPeak(map: StretchHeatmap): HeatCell | null {
  let peak: HeatCell | null = null;
  for (const column of map.columns) {
    for (const cell of column) {
      if (cell.pad) continue;
      if (!peak || cell.tokens > peak.tokens) peak = cell;
    }
  }
  return peak && peak.tokens > 0 ? peak : null;
}

/** Billed in + out across every live cell. Same total as the chat meter for events in this range. */
export function heatmapTotal(map: StretchHeatmap): number {
  let tokens = 0;
  for (const column of map.columns) {
    for (const cell of column) {
      if (cell.pad) continue;
      tokens += cell.tokens;
    }
  }
  return tokens;
}

export function heatLevel(tokens: number, peak: number): 0 | 1 | 2 | 3 | 4 {
  if (tokens <= 0 || peak <= 0) return 0;
  const ratio = tokens / peak;
  if (ratio > 0.75) return 4;
  if (ratio > 0.45) return 3;
  if (ratio > 0.2) return 2;
  return 1;
}

export function modelsForProvider(events: UsageEvent[], provider: ProviderId): UsageGroup[] {
  const live = byModel(events.filter((event) => event.provider === provider));
  const leftover = new Map(live.map((row) => [row.label, row]));
  const rows: UsageGroup[] = [];
  for (const model of modelsFor(provider)) {
    const found = leftover.get(model.id);
    leftover.delete(model.id);
    rows.push(
      found
        ? { ...found, label: model.name }
        : { key: `${provider}:${model.id}`, label: model.name, provider, ...EMPTY },
    );
  }
  for (const extra of leftover.values()) rows.push(extra);
  return rows;
}

export type RemainingUsage = {
  budget: number;
  spent: number;
  left: number;
  usedRatio: number;
  leftRatio: number;
};

export type DeskPulseLine = { id: string; text: string };

export function pulseChatCount(sessions: ReadonlyArray<{ hidden?: boolean; archivedAt?: number | null }>): number {
  let count = 0;
  for (const session of sessions) if (!session.hidden && !session.archivedAt) count++;
  return count;
}

export function deskPulseLines(input: {
  usage: Array<{
    at: number;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    costUsd?: number;
  }>;
  sessions: Array<{ hidden?: boolean; parentId?: string; archivedAt?: number | null }> | number;
  now?: number;
}): DeskPulseLine[] {
  const now = input.now ?? Date.now();
  const start = rangeStart("today", now);
  let todayTokens = 0;
  const all = { inputTokens: 0, outputTokens: 0, totalTokens: 0, events: input.usage.length };
  for (const event of input.usage) {
    // Same fresh-token accounting as eventTotal. Legacy pulse rows omit cache writes.
    const tokens = event.inputTokens + event.outputTokens + (event.cacheWriteTokens ?? 0);
    all.inputTokens += event.inputTokens;
    all.outputTokens += event.outputTokens;
    all.totalTokens += tokens;
    if (usageTimestamp(event.at, now) >= start) todayTokens += tokens;
  }
  const chats = typeof input.sessions === "number" ? input.sessions : pulseChatCount(input.sessions);
  const lines: DeskPulseLine[] = [];
  if (todayTokens > 0) lines.push({ id: "today", text: `${formatTokens(todayTokens)} today` });
  if (all.totalTokens > 0) lines.push({ id: "tokens", text: `${formatTokens(all.totalTokens)} tokens` });
  if (all.inputTokens > 0 || all.outputTokens > 0) {
    lines.push({
      id: "io",
      text: `${formatTokens(all.inputTokens)} in · ${formatTokens(all.outputTokens)} out`,
    });
  }
  lines.push({ id: "chats", text: chats === 1 ? "1 chat" : `${chats} chats` });
  if (all.events > 0) lines.push({ id: "turns", text: all.events === 1 ? "1 turn" : `${all.events} turns` });
  return lines;
}

export function formatTokens(value: number): string {
  // Each unit is picked by the number it will print, not the raw value, so a
  // count just under a boundary moves up a unit instead of printing "1000k"
  // (999,600) or "1000.0M".
  if (Math.round(value) < 1000) return String(Math.round(value));
  if (value < 9_950) return `${(value / 1000).toFixed(1)}k`;
  if (Math.round(value / 1000) < 1000) return `${Math.round(value / 1000)}k`;
  // A desk that has run for a year read 1657.5M, which is a number nobody can
  // hold. A billion gets its own letter.
  if (Number((value / 1_000_000).toFixed(1)) < 1000) return `${(value / 1_000_000).toFixed(1)}M`;
  return `${(value / 1_000_000_000).toFixed(2)}B`;
}

/** Settings → Usage drill-in facts. Empty billed events stay "-" / 0, not leftover %. */
export function usageFocusFacts(
  card: Pick<UsageTotals, "events" | "inputTokens" | "outputTokens">,
  focusedEvents: Array<{ sessionId?: string; contextUsed?: number; at: number }>,
): { apiTraffic: string; requests: number; chats: number; latestContext: string } {
  const latest = focusedEvents.reduce<{ at: number; used: number } | null>((kept, event) => {
    if (event.contextUsed === undefined) return kept;
    if (!kept || event.at > kept.at) return { at: event.at, used: event.contextUsed };
    return kept;
  }, null);
  return {
    apiTraffic: card.events > 0 ? formatTokens(card.inputTokens + card.outputTokens) : "-",
    requests: card.events,
    chats: new Set(focusedEvents.map((event) => event.sessionId).filter(Boolean)).size,
    latestContext: latest ? formatTokens(latest.used) : "-",
  };
}

/** The whole prompt the model held: fresh input plus what it read back from cache. */
export function promptTokens(row: { inputTokens: number; cacheReadTokens?: number }): number {
  return row.inputTokens + (row.cacheReadTokens ?? 0);
}

/**
 * "in" is fresh input only. Cache reads are the same context replayed each
 * turn, and were once folded into "in" — so a chat that read 74 new tokens
 * against 3.9M of cached history said "3.9M in", beside a total that left the
 * cache out. Now the two figures are named apart, and both add up to the total.
 */
export function formatIoLine(row: {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  events?: number;
}): string {
  if (row.events === 0) return "No token data";
  const cached = row.cacheReadTokens ?? 0;
  const parts = [`${formatTokens(row.inputTokens)} in`];
  if (cached > 0) parts.push(`${formatTokens(cached)} cached`);
  parts.push(`${formatTokens(row.outputTokens)} out`);
  return parts.join(" · ");
}

export const TOKEN_USAGE_NOTE =
  "totalTokens is fresh input plus output plus cache writes. cacheReadTokens is context replayed and is not part of totalTokens. This is the Settings → Usage ledger, not a plan leftover.";

export type TokenUsageModelRow = {
  provider: ProviderId;
  model: string;
  label: string;
  totalTokens: number;
  billed: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  events: number;
  detail: string;
};

export type TokenUsageReport = {
  range: UsageRange;
  /** The range Settings → Usage is showing, when the desk knows it. */
  screen?: UsageRange;
  totalTokens: number;
  billed: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  events: number;
  detail: string;
  summary: string;
  peak: { label: string; tokens: number; billed: string } | null;
  /** Set when the All-range dots cover less than the ledger. The headline on the page is this figure. */
  stretchTokens?: number;
  stretchBilled?: string;
  byRange: Record<UsageRange, { totalTokens: number; billed: string }>;
  models: TokenUsageModelRow[];
  modelsOmitted?: number;
  note: string;
};

export function parseTokenUsageRange(value: unknown): UsageRange | undefined {
  return value === "today" || value === "week" || value === "month" || value === "all" ? value : undefined;
}

/**
 * The billed total Settings → Usage prints, plus the model rows under it.
 * Cache reads stay out of `totalTokens`, the same way `eventTotal` does.
 */
export function tokenUsageReport(input: {
  events: UsageEvent[];
  settings: Pick<Settings, "llms" | "customBots">;
  range?: UsageRange;
  now?: number;
  screen?: UsageRange;
}): TokenUsageReport {
  const now = input.now ?? Date.now();
  const range = input.range ?? "all";
  const visible = visibleUsageEvents(input.events, input.settings);
  const ranged = visible.filter((event) => inRange(event, range, now));
  const totals = rollup(ranged);
  const modelsAll = byModel(ranged, input.settings.customBots).map((row) => ({
    provider: row.provider,
    model: row.label,
    label: usageModelLabel(row.provider, row.label),
    totalTokens: row.totalTokens,
    billed: formatTokens(row.totalTokens),
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    cacheReadTokens: row.cacheReadTokens,
    cacheWriteTokens: row.cacheWriteTokens,
    events: row.events,
    detail: formatIoLine(row),
  }));
  const models = modelsAll.slice(0, 40);
  const map = stretchHeatmap(ranged, range, now, input.settings.customBots);
  const stretchTokens = heatmapTotal(map);
  const peakCell = heatmapPeak(map);
  const peak =
    peakCell && peakCell.tokens < stretchTokens
      ? { label: peakCell.label, tokens: peakCell.tokens, billed: formatTokens(peakCell.tokens) }
      : null;
  const billed = formatTokens(totals.totalTokens);
  const byRange = {
    today: rangeSlice(visible, "today", now),
    week: rangeSlice(visible, "week", now),
    month: rangeSlice(visible, "month", now),
    all: rangeSlice(visible, "all", now),
  };
  const stretchNote = stretchTokens === totals.totalTokens ? "" : ` · ${formatTokens(stretchTokens)} on this stretch`;
  const summary = peak ? `${billed} billed · Peak ${peak.label} ${peak.billed}${stretchNote}` : `${billed} billed${stretchNote}`;
  return {
    range,
    ...(input.screen ? { screen: input.screen } : {}),
    totalTokens: totals.totalTokens,
    billed,
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    cacheReadTokens: totals.cacheReadTokens,
    cacheWriteTokens: totals.cacheWriteTokens,
    events: totals.events,
    detail: formatIoLine(totals),
    summary,
    peak,
    ...(stretchTokens === totals.totalTokens
      ? {}
      : { stretchTokens, stretchBilled: formatTokens(stretchTokens) }),
    byRange,
    models,
    ...(modelsAll.length > models.length ? { modelsOmitted: modelsAll.length - models.length } : {}),
    note: TOKEN_USAGE_NOTE,
  };
}

function rangeSlice(events: UsageEvent[], range: UsageRange, now: number): { totalTokens: number; billed: string } {
  const totalTokens = rollup(events.filter((event) => inRange(event, range, now))).totalTokens;
  return { totalTokens, billed: formatTokens(totalTokens) };
}

export function formatCost(totals: UsageTotals): string {
  if (!totals.costKnown) return "—";
  if (totals.costUsd < 0.01) return `$${totals.costUsd.toFixed(4)}`;
  return `$${totals.costUsd.toFixed(2)}`;
}

/**
 * One line of spend for the join report a parent reads. Tokens always, dollars
 * only when the ledger knows them. An unpriced vendor says so rather than
 * printing $0.00, which a parent would read as a free slice.
 */
export function formatSpendLine(spend: SessionSpend | undefined): string {
  if (!spend) return "spend: not recorded";
  const cost =
    typeof spend.costUsd === "number"
      ? formatCost({ ...EMPTY, costUsd: spend.costUsd, costKnown: true })
      : "cost not recorded";
  return `spend: ${formatTokens(spend.tokens)} tokens · ${cost}`;
}

export function usageHasBilledTokens(draft: {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}): boolean {
  return (
    (draft.inputTokens ?? 0) > 0 ||
    (draft.outputTokens ?? 0) > 0 ||
    (draft.cacheReadTokens ?? 0) > 0 ||
    (draft.cacheWriteTokens ?? 0) > 0
  );
}

export function addUsageDraft(base: UsageDraft, next: UsageDraft): UsageDraft {
  return {
    ...base,
    ...next,
    inputTokens: base.inputTokens + next.inputTokens,
    outputTokens: base.outputTokens + next.outputTokens,
    cacheReadTokens: (base.cacheReadTokens ?? 0) + (next.cacheReadTokens ?? 0),
    cacheWriteTokens: (base.cacheWriteTokens ?? 0) + (next.cacheWriteTokens ?? 0),
    costUsd: next.costUsd ?? base.costUsd,
    contextUsed: next.contextUsed ?? base.contextUsed,
  };
}

function draftBucket(draft: Pick<UsageDraft, "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens">) {
  return {
    inputTokens: draft.inputTokens,
    outputTokens: draft.outputTokens,
    cacheReadTokens: draft.cacheReadTokens ?? 0,
    cacheWriteTokens: draft.cacheWriteTokens ?? 0,
  };
}

function coversUsage(
  larger: ReturnType<typeof draftBucket>,
  smaller: ReturnType<typeof draftBucket>,
): boolean {
  return (
    larger.inputTokens >= smaller.inputTokens &&
    larger.outputTokens >= smaller.outputTokens &&
    larger.cacheReadTokens >= smaller.cacheReadTokens &&
    larger.cacheWriteTokens >= smaller.cacheWriteTokens
  );
}

/** Fold a later snapshot into the in-flight turn. Prefer a covering total over summing it. */
export function mergeUsageDraft(base: UsageDraft, next: UsageDraft): UsageDraft {
  return finalizeTurnUsage([base, next]);
}

function uniqueDrafts(drafts: UsageDraft[]): UsageDraft[] {
  const seen = new Set<string>();
  const unique: UsageDraft[] = [];
  for (const draft of drafts) {
    const bucket = draftBucket(draft);
    const key = `${bucket.inputTokens}:${bucket.outputTokens}:${bucket.cacheReadTokens}:${bucket.cacheWriteTokens}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(draft);
  }
  return unique;
}

function isCoveringTotal(
  candidate: ReturnType<typeof draftBucket>,
  otherSum: ReturnType<typeof draftBucket>,
): boolean {
  if (!coversUsage(candidate, otherSum)) return false;
  const close =
    candidate.inputTokens <= Math.max(otherSum.inputTokens * 1.15, otherSum.inputTokens + 32) &&
    candidate.outputTokens <= Math.max(otherSum.outputTokens * 1.15, otherSum.outputTokens + 16) &&
    candidate.cacheReadTokens <= Math.max(otherSum.cacheReadTokens * 1.15, otherSum.cacheReadTokens + 256);
  const broader = otherSum.cacheReadTokens > 0 && candidate.cacheReadTokens >= otherSum.cacheReadTokens * 2;
  return close || broader;
}

function isMonotoneCovering(drafts: UsageDraft[]): UsageDraft | undefined {
  if (drafts.length < 2) return undefined;
  for (let index = 1; index < drafts.length; index += 1) {
    const previous = draftBucket(drafts[index - 1]!);
    const current = draftBucket(drafts[index]!);
    if (!coversUsage(current, previous)) return undefined;
  }
  return drafts[drafts.length - 1];
}

function lastDefined<T>(drafts: UsageDraft[], pick: (draft: UsageDraft) => T | undefined): T | undefined {
  return drafts.reduce<T | undefined>((kept, draft) => pick(draft) ?? kept, undefined);
}

/**
 * Add the bills of one turn's distinct HTTP requests. Replayed input is billed
 * on every request unless the provider reports it in the cache bucket. A zero
 * cache count does not make an earlier request's input free. Context occupancy
 * stays separate: the trailing gauge describes only the final request.
 */
export function sumRequestBills(requests: UsageDraft[]): UsageDraft {
  return requests.reduce(addUsageDraft);
}

/**
 * Fold every usage report from one turn into the one event that gets stored.
 *
 * Reports carry a `source`, and the source decides how they combine:
 *
 * - a `turn` total is the vendor's own figure for the whole turn. It replaces
 *   everything else. If two arrive, the last wins — the adapter re-sent it,
 *   it did not bill twice.
 * - `request` reports are single HTTP bills. A tool loop makes many, and each
 *   is real work, so they add. Their prompts already split fresh input from
 *   cache reads (see parseCustomUsage), so summing does not re-book context.
 * - `gauge` reports carry contextUsed and cost, never tokens.
 * - an `estimate` only stands when nothing measured arrived.
 *
 * Reports without a source predate tagging. For those the old size-based
 * guess still runs below: it stays for events already on disk, and for any
 * adapter not yet tagging. Once a turn has one tagged report, tags rule.
 */
export function finalizeTurnUsage(drafts: UsageDraft[]): UsageDraft {
  if (drafts.length === 0) {
    return { provider: "grok", model: "", inputTokens: 0, outputTokens: 0 };
  }
  // A subagent is already-billed work from a separate child session. It is
  // recorded on its own, so it must never enter the fold: the fold returns a
  // single draft, and four children finishing in one turn would collapse to
  // one — or displace the parent's own turn.
  drafts = drafts.filter((draft) => draft.source !== "subagent");
  if (drafts.length === 0) return { provider: "grok", model: "", inputTokens: 0, outputTokens: 0 };
  if (drafts.some((draft) => draft.source)) {
    const contextUsed = lastDefined(drafts, (draft) => draft.contextUsed);
    const costUsd = lastDefined(drafts, (draft) => draft.costUsd);
    const trailer = { ...(contextUsed !== undefined ? { contextUsed } : {}), ...(costUsd !== undefined ? { costUsd } : {}) };
    const turns = drafts.filter((draft) => draft.source === "turn" && usageHasBilledTokens(draft));
    if (turns.length) return { ...turns[turns.length - 1]!, ...trailer };
    const requests = drafts.filter((draft) => draft.source === "request" && usageHasBilledTokens(draft));
    if (requests.length) return { ...sumRequestBills(requests), ...trailer };
    const untagged = drafts.filter((draft) => !draft.source && usageHasBilledTokens(draft));
    if (untagged.length) return { ...finalizeTurnUsage(untagged), ...trailer };
    const estimates = drafts.filter((draft) => draft.source === "estimate" && usageHasBilledTokens(draft));
    if (estimates.length) return { ...estimates[estimates.length - 1]!, ...trailer };
    // Only gauges: no tokens to book, but the context and cost are still true.
    return { ...drafts[drafts.length - 1]!, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, ...trailer };
  }
  const unique = uniqueDrafts(drafts);
  if (unique.length === 1) return unique[0];
  const monotone = isMonotoneCovering(unique);
  if (monotone) {
    return {
      ...monotone,
      ...draftBucket(monotone),
      costUsd: drafts.reduce((cost, draft) => draft.costUsd ?? cost, monotone.costUsd),
      contextUsed: drafts.reduce((used, draft) => draft.contextUsed ?? used, monotone.contextUsed),
    };
  }
  for (const candidate of unique) {
    const others = unique.filter((draft) => draft !== candidate);
    const otherSum = others.reduce(addUsageDraft);
    if (isCoveringTotal(draftBucket(candidate), draftBucket(otherSum))) {
      return {
        ...candidate,
        ...draftBucket(candidate),
        costUsd: drafts.reduce((cost, draft) => draft.costUsd ?? cost, candidate.costUsd),
        contextUsed: drafts.reduce((used, draft) => draft.contextUsed ?? used, candidate.contextUsed),
      };
    }
  }
  return unique.reduce(addUsageDraft);
}

/**
 * Workhorse used to add Grok's inclusive turn_completed prompt (fresh+cache)
 * on top of the exclusive last-request buckets, which stored
 * input = cache + 2*fresh and output = 2*out. Undo that when the cache
 * share is high enough that this cannot be a normal uncached exclusive turn.
 */
export function repairInflatedTurn<T extends { inputTokens: number; outputTokens: number; cacheReadTokens: number }>(
  event: T,
): T {
  const cache = event.cacheReadTokens;
  const input = event.inputTokens;
  const output = event.outputTokens;
  if (cache <= 0 || input <= cache || output < 2 || output % 2 !== 0) return event;
  const twiceFresh = input - cache;
  if (twiceFresh <= 0 || twiceFresh % 2 !== 0) return event;
  if (cache / input < 0.4) return event;
  return {
    ...event,
    inputTokens: twiceFresh / 2,
    outputTokens: output / 2,
  };
}

/** Two reports of one turn land this close together. */
const DUPLICATE_TURN_MS = 2000;
/** A turn's cached last request lands this close to its uncached snapshot. */
const CACHED_SIBLING_MS = 2500;

/**
 * The four token buckets as one key. Undefined when a bucket is NaN, which
 * never equals another bucket and so can never be a duplicate. Numbers cannot
 * contain the separator, so the session id is safe on the end.
 */
function usageBucketKey(event: UsageEvent): string | undefined {
  const { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens } = event;
  if (
    Number.isNaN(inputTokens) ||
    Number.isNaN(outputTokens) ||
    Number.isNaN(cacheReadTokens) ||
    Number.isNaN(cacheWriteTokens)
  ) {
    return undefined;
  }
  return `${inputTokens}|${outputTokens}|${cacheReadTokens}|${cacheWriteTokens}|${event.sessionId}`;
}

/**
 * Every event pair the collapse looks at, counted. The invariant this exists to
 * hold is a complexity class — "linear in the number of events", per
 * docs/PERFORMANCE.md — and a class is a count, not a duration. The budget used
 * to be milliseconds, which on a loaded runner is a statement about the runner.
 * A cross product examines n²/2 pairs; the bucketed sweep examines a bounded
 * multiple of n, and that gap is wide enough to read off the counter.
 *
 * One integer add per window step. Nothing here changes what the collapse
 * returns; `usageCollapseWork()` is read only by test/performance.test.ts.
 */
let usageCollapseSteps = 0;

/** Window steps taken since the process started. Tests read the delta across one call. */
export function usageCollapseWork(): number {
  return usageCollapseSteps;
}

/**
 * One turn reported twice: a later entry in the same session with the same
 * four buckets, within two seconds. "Later" is position in `events`, not clock
 * time — the log is stored newest first, and the trailing copy is the keeper.
 *
 * Bucketing by session and buckets, then walking each bucket in time order,
 * turns a cross product into one pass per bucket. `newestFirst` is a monotonic
 * queue of the positions still able to be the newest entry of a window, so the
 * window maximum is its front and each position enters and leaves once.
 */
function doubleReportedIds(events: UsageEvent[]): Set<string> {
  const buckets = new Map<string, number[]>();
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (!event.sessionId || !Number.isFinite(event.at)) continue;
    const key = usageBucketKey(event);
    if (key === undefined) continue;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(index);
    else buckets.set(key, [index]);
  }
  const drop = new Set<string>();
  for (const bucket of buckets.values()) {
    if (bucket.length < 2) continue;
    bucket.sort((left, right) => events[left]!.at - events[right]!.at);
    const newestFirst: number[] = [];
    let front = 0;
    let start = 0;
    let end = 0;
    for (let cursor = 0; cursor < bucket.length; cursor += 1) {
      usageCollapseSteps += 1;
      const at = events[bucket[cursor]!]!.at;
      while (end < bucket.length && events[bucket[end]!]!.at <= at + DUPLICATE_TURN_MS) {
        while (newestFirst.length > front && bucket[newestFirst[newestFirst.length - 1]!]! < bucket[end]!) {
          usageCollapseSteps += 1;
          newestFirst.pop();
        }
        usageCollapseSteps += 1;
        newestFirst.push(end);
        end += 1;
      }
      while (events[bucket[start]!]!.at < at - DUPLICATE_TURN_MS) {
        usageCollapseSteps += 1;
        if (newestFirst[front] === start) front += 1;
        start += 1;
      }
      if (bucket[newestFirst[front]!]! > bucket[cursor]!) drop.add(events[bucket[cursor]!]!.id);
    }
  }
  return drop;
}

/**
 * A cached last request shadows the uncached snapshot of the same turn: same
 * session, within 2.5 s, strictly fewer fresh input tokens and no more output.
 * Snapshots and cached siblings are disjoint, so each session sorts both lists
 * once and sweeps one window across them.
 */
function cacheShadowedIds(events: UsageEvent[]): Set<string> {
  const sessions = new Map<string, { snapshots: UsageEvent[]; cached: UsageEvent[] }>();
  for (const event of events) {
    if (!event.sessionId || !Number.isFinite(event.at)) continue;
    const cached = event.cacheReadTokens > 0;
    if (!cached && (event.cacheWriteTokens > 0 || event.inputTokens <= 0)) continue;
    let lane = sessions.get(event.sessionId);
    if (!lane) {
      lane = { snapshots: [], cached: [] };
      sessions.set(event.sessionId, lane);
    }
    (cached ? lane.cached : lane.snapshots).push(event);
  }
  const drop = new Set<string>();
  const byTime = (left: UsageEvent, right: UsageEvent) => left.at - right.at;
  for (const lane of sessions.values()) {
    if (!lane.snapshots.length || !lane.cached.length) continue;
    lane.snapshots.sort(byTime);
    lane.cached.sort(byTime);
    let start = 0;
    let end = 0;
    for (const snapshot of lane.snapshots) {
      while (end < lane.cached.length && lane.cached[end]!.at <= snapshot.at + CACHED_SIBLING_MS) {
        usageCollapseSteps += 1;
        end += 1;
      }
      while (start < end && lane.cached[start]!.at < snapshot.at - CACHED_SIBLING_MS) {
        usageCollapseSteps += 1;
        start += 1;
      }
      for (let cursor = start; cursor < end; cursor += 1) {
        usageCollapseSteps += 1;
        const sibling = lane.cached[cursor]!;
        if (
          sibling.id !== snapshot.id &&
          sibling.inputTokens < snapshot.inputTokens &&
          sibling.outputTokens <= snapshot.outputTokens
        ) {
          drop.add(snapshot.id);
          break;
        }
      }
    }
  }
  return drop;
}

export function collapseInflatedUsage(events: UsageEvent[]): UsageEvent[] {
  if (events.length < 2) return events.map(repairInflatedTurn);
  const drop = doubleReportedIds(events);
  const remaining = events.filter((event) => !drop.has(event.id));
  for (const id of cacheShadowedIds(remaining)) drop.add(id);
  return events.filter((event) => !drop.has(event.id)).map(repairInflatedTurn);
}

function asCursorLane(value: unknown): CursorUsageLane | undefined {
  if (
    value === "cursor-models" ||
    value === "other-models" ||
    value === "auto-cost" ||
    value === "auto-routed" ||
    value === "unknown"
  ) {
    return value;
  }
  return undefined;
}

/**
 * Before usage was tagged by source, the custom host stored its requests as
 * separate rows, each carrying the whole prompt so far, and this keeps only the
 * last of those. It cannot tell a request from a turn, so it runs on untagged
 * rows only. It used to run on tagged rows too, and every chat's prompt grows
 * turn by turn, so each launch folded a custom bot's whole chat into its last
 * turn and saved it that way: three turns of 3k, 6k and 9k in became one row
 * of 9k. A tagged row is one turn and stays.
 */
function collapseStackedCustomTurns(events: UsageEvent[]): UsageEvent[] {
  const drop = new Set<string>();
  const bySession = new Map<string, UsageEvent[]>();
  for (const event of events) {
    if (event.provider !== "custom" || !event.sessionId || event.source) continue;
    const list = bySession.get(event.sessionId) ?? [];
    list.push(event);
    bySession.set(event.sessionId, list);
  }
  for (const group of bySession.values()) {
    if (group.length < 2) continue;
    const ordered = [...group].sort((a, b) => a.at - b.at);
    let monotone = true;
    for (let index = 1; index < ordered.length; index += 1) {
      const previous = ordered[index - 1]!;
      const current = ordered[index]!;
      if (current.inputTokens + (current.cacheReadTokens ?? 0) < previous.inputTokens + (previous.cacheReadTokens ?? 0)) {
        monotone = false;
        break;
      }
    }
    if (!monotone) continue;
    const keep = ordered[ordered.length - 1]!;
    for (const event of ordered) {
      if (event.id !== keep.id) drop.add(event.id);
    }
  }
  return drop.size ? events.filter((event) => !drop.has(event.id)) : events;
}

const USAGE_SOURCES = new Set(["turn", "request", "gauge", "estimate", "subagent", "compact"]);

/**
 * One event stores one turn. A turn's fresh input can be at most one prompt,
 * and no prompt is wider than the widest window on the desk. An event past
 * that was written by the old fold summing every request's prompt in a tool
 * loop — a 21-turn Kimi chat stored 3.59M that way — and cannot be undone
 * exactly, because the per-request bills are gone. What is left is what the
 * model held at the end: contextUsed if it was kept, else the ceiling. That
 * still overstates the fresh input, but by at most one prompt, not twenty.
 */
export function repairSummedPromptTurn<T extends { inputTokens: number; contextUsed?: number; source?: UsageSource }>(
  event: T,
  ceiling = largestKnownContextWindow(),
): T {
  if (event.source && event.source !== "estimate") return event;
  if (event.inputTokens <= ceiling) return event;
  const held = event.contextUsed !== undefined && event.contextUsed > 0 ? Math.min(event.contextUsed, ceiling) : ceiling;
  return { ...event, inputTokens: held };
}

export function normalizeUsage(raw: unknown): UsageEvent[] {
  if (!Array.isArray(raw)) return [];
  const events: UsageEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    // Cursor estimates are the product fallback when ACP omits a bill. Drop
    // guessed rows for every other vendor so a missing count stays unknown.
    if (record.source === "estimate" && record.provider !== "cursor") {
      continue;
    }
    if (
      record.provider !== "grok" &&
      record.provider !== "claude" &&
      record.provider !== "codex" &&
      record.provider !== "custom" &&
      record.provider !== "cursor"
    ) {
      continue;
    }
    if (typeof record.model !== "string" || !record.model) continue;
    const tokenCount = (value: unknown) => {
      const number = Number(value);
      return Number.isFinite(number) ? Math.max(0, Math.round(number)) : 0;
    };
    const inputTokens = tokenCount(record.inputTokens);
    const outputTokens = tokenCount(record.outputTokens);
    const cacheReadTokens = tokenCount(record.cacheReadTokens);
    const cacheWriteTokens = tokenCount(record.cacheWriteTokens);
    const model = normalizeModelId(record.provider, record.model);
    const lane =
      record.provider === "cursor" ? asCursorLane(record.lane) ?? cursorUsageLane(model) : undefined;
    events.push({
      id: typeof record.id === "string" ? record.id : `use_${events.length}`,
      at: usageTimestamp(record.at),
      provider: record.provider,
      model,
      projectId: typeof record.projectId === "string" ? record.projectId : undefined,
      sessionId: typeof record.sessionId === "string" ? record.sessionId : undefined,
      customBotId: typeof record.customBotId === "string" && record.customBotId ? record.customBotId : undefined,
      lane: record.provider === "cursor" ? cursorLaneFromRecord(record, model) : undefined,
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      costUsd:
        typeof record.costUsd === "number" && Number.isFinite(record.costUsd) && record.costUsd >= 0
          ? record.costUsd
          : undefined,
      contextUsed:
        typeof record.contextUsed === "number" && Number.isFinite(record.contextUsed)
          ? Math.max(0, Math.round(record.contextUsed))
          : undefined,
      ...(typeof record.source === "string" && USAGE_SOURCES.has(record.source) ? { source: record.source as UsageSource } : {}),
      ...(lane ? { lane } : {}),
      ...(typeof record.crewId === "string" && record.crewId ? { crewId: record.crewId } : {}),
      ...(typeof record.deskId === "string" && record.deskId ? { deskId: record.deskId } : {}),
      ...(typeof record.humanId === "string" && record.humanId ? { humanId: record.humanId } : {}),
    });
  }
  return collapseStackedCustomTurns(collapseInflatedUsage(events)).map((event) => repairSummedPromptTurn(event));
}

function hashRollupKey(key: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Roll up usage events older than `retentionDays` into one daily bucket per
 * (UTC day, provider, model, project, customBotId, lane, source, crew).
 * Keeps recent events verbatim and returns the original array reference when
 * nothing needed collapsing.
 */
export function rollupAgedUsage(events: UsageEvent[], retentionDays: number, now = Date.now()): UsageEvent[] {
  if (!Number.isFinite(retentionDays) || retentionDays <= 0 || events.length <= 1) return events;
  const cutoff = now - Math.floor(retentionDays) * 24 * 60 * 60 * 1000;
  const recent: UsageEvent[] = [];
  const aged: UsageEvent[] = [];
  for (const event of events) {
    if (usageTimestamp(event.at, now) >= cutoff) recent.push(event);
    else aged.push(event);
  }
  if (aged.length <= 1) return events;

  const buckets = new Map<string, UsageEvent[]>();
  for (const event of aged) {
    const ts = usageTimestamp(event.at, now);
    const day = new Date(ts).toISOString().slice(0, 10);
    const key = [
      day,
      event.provider,
      event.model,
      event.projectId ?? "",
      event.customBotId ?? "",
      event.lane ?? "",
      event.source ?? "",
      event.crewId ?? "",
      event.deskId ?? "",
      event.humanId ?? "",
    ].join("\0");
    const list = buckets.get(key);
    if (list) list.push(event);
    else buckets.set(key, [event]);
  }

  let collapsedAny = false;
  for (const group of buckets.values()) {
    if (group.length > 1) {
      collapsedAny = true;
      break;
    }
  }
  if (!collapsedAny) return events;

  const rolledAged: UsageEvent[] = [];
  for (const [key, group] of buckets.entries()) {
    if (group.length === 1) {
      rolledAged.push(group[0]!);
      continue;
    }
    const first = group[0]!;
    const day = new Date(usageTimestamp(first.at, now)).toISOString().slice(0, 10);
    let maxAt = usageTimestamp(first.at, now);
    let inputTokens = 0;
    let outputTokens = 0;
    let cacheReadTokens = 0;
    let cacheWriteTokens = 0;
    let costUsd = 0;
    let hasCost = false;
    let sharedSessionId: string | undefined = first.sessionId;
    let sessionMixed = false;

    for (const item of group) {
      const ts = usageTimestamp(item.at, now);
      if (ts > maxAt) maxAt = ts;
      inputTokens += item.inputTokens;
      outputTokens += item.outputTokens;
      cacheReadTokens += item.cacheReadTokens;
      cacheWriteTokens += item.cacheWriteTokens;
      if (typeof item.costUsd === "number" && Number.isFinite(item.costUsd)) {
        costUsd += item.costUsd;
        hasCost = true;
      }
      if (!sessionMixed && item.sessionId !== sharedSessionId) {
        sessionMixed = true;
        sharedSessionId = undefined;
      }
    }

    rolledAged.push({
      id: `use_rollup_${day}_${first.provider}_${hashRollupKey(key)}`,
      at: maxAt,
      provider: first.provider,
      model: first.model,
      ...(first.projectId ? { projectId: first.projectId } : {}),
      ...(!sessionMixed && sharedSessionId ? { sessionId: sharedSessionId } : {}),
      ...(first.customBotId ? { customBotId: first.customBotId } : {}),
      ...(first.lane ? { lane: first.lane } : {}),
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      ...(hasCost ? { costUsd } : {}),
      ...(first.source ? { source: first.source } : {}),
      ...(first.crewId ? { crewId: first.crewId } : {}),
      ...(first.deskId ? { deskId: first.deskId } : {}),
      ...(first.humanId ? { humanId: first.humanId } : {}),
    });
  }

  rolledAged.sort((left, right) => right.at - left.at);
  return [...recent, ...rolledAged];
}

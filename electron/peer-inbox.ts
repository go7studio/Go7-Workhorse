import fs from "node:fs";
import path from "node:path";
import type { ChatImage, MissionIteration, WorkerHandoff, WorkerSeed } from "../src/lib/types";
import { atomicWriteJson, atomicWriteTextSync } from "./state-persistence";

export type PeerAction =
  | "list"
  | "create"
  | "delete"
  | "create-project"
  | "add-reference"
  | "list-references"
  | "delete-reference"
  | "select-project"
  | "list-projects"
  | "move-chat"
  | "rename-chat"
  | "rename-project"
  | "delete-chat"
  | "delete-project"
  | "await-agents"
  | "record-write"
  | "request-permission"
  | "request-vendor"
  | "plan"
  | "agent-status"
  | "cancel-agent"
  | "list-agents"
  | "list-external-agents"
  /** Rank the desk's bots for a task and suggest a squad. See src/lib/bot-search.ts. */
  | "find-bots"
  /** Read Settings → Bot knowledge: scores, plan terms, and usage weights. */
  | "bot-knowledge"
  /** Read the Settings → Usage billed token total. */
  | "token-usage"
  | "computer"
  | "viewer"
  /** Open a browser-rail page: start, review, terminal, preview, blender, or workshop. */
  | "browser-add"
  /** Open the browser pane at a width. The message is the pixel width. */
  | "resize-browser"
  /** Open a local picture in the photo editor. The message is the file path. */
  | "open-media"
  /** Open a local gif or video in the browser pane. The message is the file path. */
  | "open-clip"
  /** Show a chat by id or title so a landing check can run without a click. */
  | "select-chat"
  /** Put text in the unsent composer. name "pick" fills the highlighted slash command. */
  | "draft"
  /** Open Settings on a section, so a check can show Bot knowledge without a click. */
  | "open-settings"
  /** Open the rewind confirm on a chat's latest prompt. name "close" dismisses it. */
  | "open-rewind"
  /** List non-LLM external API tool connectors enabled for the caller runtime (no secrets). */
  | "list-api-tools"
  /** Execute a configured non-LLM external API tool connector action using main-process vault credentials. */
  | "call-api-tool"
  /** A read route answered from the desk's live state. See src/lib/link-read.ts. */
  | "link-read";

export type PeerAsk = {
  fromSessionId: string;
  toSessionId: string;
  message: string;
  /**
   * Send through the same path as the composer and return once the turn is
   * accepted. The model keeps running after this reply.
   */
  deliver?: "send";
  /** Cancel the live turn and send this text. Same path as the steer button. */
  steer?: boolean;
  mode?: "ask" | "spawn" | "bots";
  exposureProfile?: import("../src/lib/types").McpExposureProfile;
  traceId?: string;
  idempotencyKey?: string;
  origin?: import("../src/lib/types").CorrelationOrigin;
  visitedSystems?: import("../src/lib/types").CorrelationOrigin[];
  hopCount?: number;
  provider?: string;
  model?: string;
  description?: string;
  chat?: string;
  effort?: string;
  /** Fast call option when the vendor/model offers it. */
  fast?: boolean;
  timeoutSeconds?: number;
  tokenBudget?: number;
  isolation?: "worktree" | "shared";
  action?: PeerAction;
  viewerOperation?: "load" | "annotations" | "snapshot";
  assetPath?: string;
  outputPath?: string;
  clear?: boolean;
  name?: string;
  folder?: string;
  color?: string;
  baseUrl?: string;
  apiKey?: string;
  api?: string;
  contextWindow?: number;
  /** How many messages a `/link/chat/:id` read asks the desk to send back. */
  limit?: number;
  bot?: string;
  /** Name of the worker to hand this slice back to — Wren, Dexter, Marlow. */
  worker?: string;
  /**
   * Matching AgentRun.role. Delegate and spawn send auditor when the caller
   * said so. A nested child sends helper. The store stores auditor from this
   * field and computes helper for a nested spawn.
   */
  role?: "auditor" | "helper";
  /**
   * The seat this delegation asks its child to run under. Both are capped at
   * the desk default, never at the caller's own seat, so a call may raise a
   * child above a chat the person tightened. Silence inherits the caller.
   * `permission` never carries plan: a child that cannot write cannot deliver.
   */
  permission?: string;
  sandbox?: string;
  /**
   * Omit or true to hand this chat's Computer down. False leaves the worker
   * off. True cannot turn Computer on when this chat is off.
   */
  computer?: boolean;
  /**
   * The seat the wave being continued ran under, handed forward so a mission's
   * later passes are seated by the mission and not by the chat it was called
   * from. Only a continuation sends it, and an explicit permission/sandbox on
   * the same call still outranks it.
   */
  continuedAccess?: { mode?: string; sandbox?: string; pass?: number };
  /** Inherit reuses compatible context; fresh accepts only a structured handoff. */
  seed?: WorkerSeed;
  handoff?: WorkerHandoff;
  chats?: "keep" | "remove";
  /** delete-chat: many titles or ids removed in the same desk write. */
  ids?: string[];
  onlyThis?: boolean;
  scope?: string;
  wait?: boolean;
  /** Delegate calls ask the first worker to make and report a bounded execution strategy. */
  mission?: boolean;
  /** Present only for an explicitly enabled adaptive sequential mission. */
  missionIteration?: MissionIteration;
  /** Internal proof that Link observed every selected worker completed before this spawn. */
  missionContinuation?: { previousWorkerIds: string[]; completedWorkerIds: string[]; previousPass: number };
  /** Restrict await aggregation to these workers instead of the parent's full history. */
  workerIds?: string[];
  route?: "auto" | "quick" | "balanced" | "deep";
  planStepId?: string;
  planTitle?: string;
  planDetails?: string;
  planDependsOn?: string[];
  planEvidenceRequired?: boolean;
  rationale?: string;
  skills?: string[];
  skillFiles?: string[];
  capabilities?: string[];
  tools?: string[];
  constraints?: string[];
  paths?: string[];
  allowedBots?: string[];
  localOnly?: boolean;
  doneWhen?: string;
  verifyCommand?: string;
  exclude?: string[];
  /** spawn: this chat's workers (by name) that must finish before this one starts. */
  after?: string[];
  /** find-bots and bot-knowledge: the kind of work, when the caller knows it better than the task text says. */
  domain?: string;
  /** bot-knowledge: domains to score together, as the Settings pane does. */
  domains?: string[];
  /** find-bots: inputs every pick must accept. */
  needs?: { images?: boolean; documents?: boolean; audio?: boolean; video?: boolean };
  files?: string[];
  attachments?: ChatImage[];
  planOperation?: "import" | "view" | "approve" | "start" | "pause" | "resume" | "revise" | "reopen" | "status" | "evidence" | "complete" | "block" | "cancel";
  sourcePath?: string;
  planRun?: unknown;
  stepStatus?: string;
  evidenceKind?: string;
  evidenceLabel?: string;
  evidenceValue?: string;
};

export type PeerAskResult = { text: string } | { error: string };

export function peerAskTimeoutMs(ask: Pick<PeerAsk, "mode" | "action" | "timeoutSeconds" | "wait">): {
  timeoutMs: number;
  timeoutError: string;
} {
  if (ask.action === "request-permission" || ask.action === "request-vendor") {
    return { timeoutMs: 10 * 60 * 1_000, timeoutError: "Workhorse did not finish that desk request in time" };
  }
  if (ask.action === "await-agents") {
    if (ask.wait !== true) {
      return { timeoutMs: 15_000, timeoutError: "workers are still running" };
    }
    const seconds = typeof ask.timeoutSeconds === "number" ? ask.timeoutSeconds : 600;
    return {
      timeoutMs: Math.max(30, Math.min(3_600, seconds)) * 1_000,
      timeoutError: "workers are still running",
    };
  }
  if (ask.mode === "bots") {
    return { timeoutMs: 45_000, timeoutError: "Workhorse did not finish setting up that bot in time" };
  }
  if (ask.mode === "spawn" && typeof ask.timeoutSeconds === "number") {
    return {
      timeoutMs: Math.max(30, Math.min(3_600, ask.timeoutSeconds)) * 1_000,
      timeoutError: "the subagent did not answer in time",
    };
  }
  return {
    timeoutMs: 10 * 60 * 1_000,
    timeoutError: ask.mode === "spawn" ? "the subagent did not answer in time" : "the other chat did not answer in time",
  };
}

export type PeerAskHttpOutcome =
  | { ok: true; text: string }
  | { ok: false; error: string; retryable: boolean };

/** HTTP 4xx from the desk is a finished answer (watch hold, missing chat). Do not fall back to the inbox. */
export function interpretPeerAskHttp(
  status: number,
  payload: { text?: string; error?: string } | null | undefined,
): PeerAskHttpOutcome {
  const error = typeof payload?.error === "string" ? payload.error.trim() : "";
  const text = typeof payload?.text === "string" ? payload.text : "";
  if (status >= 200 && status < 300) {
    if (error) return { ok: false, error, retryable: false };
    return { ok: true, text };
  }
  const message = error || `ask failed (${status || 0})`;
  return { ok: false, error: message, retryable: status >= 500 || status === 0 };
}

export function isRetryablePeerAskTransport(error: unknown): boolean {
  if (!(error instanceof Error)) return true;
  const message = error.message.toLowerCase();
  return /aborted|abort|network|econnrefused|econnreset|etimedout|fetch|failed to fetch|socket|enotfound/i.test(
    message,
  );
}

export type BridgeRecord = {
  install?: "development" | "release";
  name?: string;
  url: string;
  token: string;
  inbox: string;
};

export function inboxDirFor(statePath: string): string {
  return path.join(path.dirname(statePath), "peer-inbox");
}

export function bridgeRecordPath(statePath: string): string {
  return path.join(path.dirname(statePath), "workhorse-bridge.json");
}

/** The record holds the bridge bearer token, so it is owner-only like the other secrets beside the state file. */
export const BRIDGE_RECORD_MODE = 0o600;

export type BridgeRecordIo = {
  mkdirSync(dir: string): void;
  writeFileSync(file: string, data: string, mode: number): void;
  chmodSync(file: string, mode: number): void;
};

/**
 * The inbox carries one chat's prompt to another and the reply back, so it is
 * owner-only like the bridge record beside it. It was created at the default
 * 0755 with 0644 files, readable by anyone who could reach the folder.
 */
export const INBOX_DIR_MODE = 0o700;
export const INBOX_FILE_MODE = 0o600;

function ensureInbox(dir: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: INBOX_DIR_MODE });
  try {
    // mkdir only sets the mode on a new folder; repair one an older build made.
    fs.chmodSync(dir, INBOX_DIR_MODE);
  } catch {
    /* Windows has no POSIX mode. */
  }
}

/**
 * Whole or not at all. The desk's watcher wakes when a request file is
 * created, which is before its bytes are in it: it read an empty file, answered
 * "Unexpected end of JSON input", and never looked at that request again. The
 * reply had the same gap on the asker's side. Each file is now written under a
 * temporary name the scan ignores and renamed into place.
 */
function writeInboxFile(file: string, value: unknown): void {
  atomicWriteJson(file, value, INBOX_FILE_MODE, { fsync: false });
}

function defaultBridgeRecordIo(): BridgeRecordIo {
  return {
    mkdirSync: (dir) => {
      ensureInbox(dir);
    },
    writeFileSync: (file, data, mode) => atomicWriteTextSync(file, data, mode, { fsync: false }),
    chmodSync: (file, mode) => fs.chmodSync(file, mode),
  };
}

export function writeBridgeRecord(
  statePath: string,
  info: Omit<BridgeRecord, "inbox">,
  io: BridgeRecordIo = defaultBridgeRecordIo(),
): BridgeRecord {
  const record: BridgeRecord = {
    ...(info.install && { install: info.install, name: info.name }),
    url: info.url,
    token: info.token,
    inbox: inboxDirFor(statePath),
  };
  const file = bridgeRecordPath(statePath);
  io.mkdirSync(record.inbox);
  io.writeFileSync(file, JSON.stringify(record, null, 2), BRIDGE_RECORD_MODE);
  try {
    // A write only sets the mode on a new file, so repair a file an older build left at 0644.
    io.chmodSync(file, BRIDGE_RECORD_MODE);
  } catch {
    /* Windows has no POSIX mode, so the chmod is a no-op there. */
  }
  return record;
}

export function readBridgeRecord(statePath?: string): BridgeRecord | null {
  const dest = statePath?.trim() || process.env.WORKHORSE_STATE_PATH?.trim();
  if (!dest) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(bridgeRecordPath(dest), "utf8")) as Partial<BridgeRecord>;
    if (!raw.url || !raw.token) return null;
    return {
      ...(raw.install === "development" || raw.install === "release" ? { install: raw.install, name: raw.name } : {}),
      url: raw.url,
      token: raw.token,
      inbox: raw.inbox || inboxDirFor(dest),
    };
  } catch {
    return null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * The answer, or nothing while there is none that parses. A reply read as it
 * was being written used to throw out of the wait, and the cleanup after it
 * deleted the real answer when it landed a moment later. Now the wait goes on.
 */
function readInboxAnswer(resPath: string): PeerAskResult | undefined {
  try {
    const parsed = JSON.parse(fs.readFileSync(resPath, "utf8")) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as PeerAskResult) : undefined;
  } catch {
    return undefined;
  }
}

/** The clock and the wait, so a test can put an answer in the window this used to throw away. */
export type InboxAskIo = { now?: () => number; sleep?: (ms: number) => Promise<void> };

export async function askViaInbox(
  inbox: string,
  ask: PeerAsk,
  timeoutMs = 10 * 60 * 1000,
  io: InboxAskIo = {},
): Promise<string> {
  const now = io.now ?? Date.now;
  const waitFor = io.sleep ?? sleep;
  ensureInbox(inbox);
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const reqPath = path.join(inbox, `${id}.req.json`);
  const resPath = path.join(inbox, `${id}.res.json`);
  // Stamped with the wall clock, which is the one the desk reads it by. A
  // request whose asker is gone was run whenever the desk next started: a
  // helper that exited mid-wait left the file behind, and nothing said how old
  // it was.
  const stamped = Date.now();
  writeInboxFile(reqPath, { ...ask, id, createdAt: stamped, deadline: stamped + timeoutMs });
  pendingRequests.add(reqPath);
  const start = now();
  const settle = (result: PeerAskResult): string => {
    if ("error" in result && result.error) throw new Error(result.error);
    return "text" in result ? result.text : "";
  };
  try {
    while (now() - start < timeoutMs) {
      const result = readInboxAnswer(resPath);
      if (result) return settle(result);
      await waitFor(80);
    }
    // One last look. The answer can land during that final sleep, or while a
    // busy machine overruns it, and throwing then loses a reply that arrived.
    const result = readInboxAnswer(resPath);
    if (result) return settle(result);
    if (fs.existsSync(resPath)) throw new Error("the other chat's answer could not be read");
    throw new Error("the other chat did not answer in time");
  } finally {
    pendingRequests.delete(reqPath);
    try {
      fs.unlinkSync(reqPath);
    } catch {
      /* ignore */
    }
    try {
      fs.unlinkSync(resPath);
    } catch {
      /* ignore */
    }
  }
}

/** Requests this process is still waiting on, so an exit can take them back. */
const pendingRequests = new Set<string>();

/**
 * Take back every request this process is still waiting on. A helper whose
 * host closed its stdin exits at once, and that skipped the cleanup above: the
 * request stayed in the inbox for the next desk to run, long after anyone was
 * waiting for it. Synchronous, so it can run from an exit handler.
 */
export function abandonInboxAsks(): void {
  for (const file of pendingRequests) {
    try {
      fs.unlinkSync(file);
    } catch {
      /* already answered and cleaned up */
    }
  }
  pendingRequests.clear();
}

/**
 * How often the inbox is read when nothing has woken it. This is the ceiling on
 * how long one chat waits to reach another while the bridge is down, so it is
 * not a knob to turn for tidiness. It was raised to five seconds beside a paint
 * fix and that broke the desk's own peer round trip on a loaded runner, on this
 * Mac and then on CI. Measured here: an empty readdir of that directory is
 * 0.0097ms at p50, so four a second costs 0.039ms of CPU per second, which is
 * 3.4 seconds of CPU in a day. That is what the five seconds bought.
 */
export const INBOX_SCAN_MS = 250;

/** A watcher the desk can drive, so a test can prove the scan answers without waiting on a clock. */
export type InboxWatchIo = {
  watch?: (dir: string, onChange: () => void) => { close: () => void; on: (event: "error", fn: () => void) => void };
  /** Runs `tick` every `ms` and returns the cancel. */
  schedule?: (tick: () => void, ms: number) => () => void;
  /** The wall clock a request's deadline is read against. */
  now?: () => number;
};

export function watchPeerInbox(
  inbox: string,
  handler: (ask: PeerAsk) => Promise<PeerAskResult>,
  io: InboxWatchIo = {},
): () => void {
  ensureInbox(inbox);
  const now = io.now ?? Date.now;
  const seen = new Set<string>();
  const scan = () => {
    let names: string[] = [];
    try {
      names = fs.readdirSync(inbox);
    } catch {
      return;
    }
    const present = new Set(names);
    for (const prev of seen) {
      if (!present.has(prev)) seen.delete(prev);
    }
    for (const name of names) {
      if (!name.endsWith(".req.json") || seen.has(name)) continue;
      seen.add(name);
      const reqPath = path.join(inbox, name);
      const resPath = reqPath.replace(/\.req\.json$/, ".res.json");
      void (async () => {
        try {
          // The file's id names the file, not the ask. Handed on, it took the
          // place of the id the desk waits on for the reply (main spreads the
          // ask over its own), so an ask that came this way was run and its
          // answer went to a waiter that did not exist.
          const { id: _file, createdAt: _created, deadline, ...ask } = JSON.parse(fs.readFileSync(reqPath, "utf8")) as PeerAsk & {
            id?: unknown;
            createdAt?: unknown;
            deadline?: unknown;
          };
          // Its asker has stopped waiting, so nobody is left to read the answer
          // and running it now would be work nobody asked for any more.
          if (typeof deadline === "number" && now() > deadline) {
            try {
              fs.unlinkSync(reqPath);
            } catch {
              /* the asker cleaned it up */
            }
            return;
          }
          const result = await handler(ask);
          writeInboxFile(resPath, result);
        } catch (error) {
          writeInboxFile(resPath, { error: error instanceof Error ? error.message : String(error) });
        }
      })();
    }
  };
  /*
   * `fs.watch` wakes this immediately when the filesystem tells us. The scan is
   * the floor under that, for a filesystem that does not deliver, a watch that
   * is late, and a machine busy enough that a queued event arrives after the
   * caller has given up. It reads a small directory and returns; see
   * INBOX_SCAN_MS for what that costs.
   */
  const schedule =
    io.schedule ??
    ((tick: () => void, ms: number) => {
      const timer = setInterval(tick, ms);
      timer.unref();
      return () => clearInterval(timer);
    });
  const stopScanning = schedule(scan, INBOX_SCAN_MS);
  let watcher: { close: () => void; on: (event: "error", fn: () => void) => void } | undefined;
  try {
    const watch =
      io.watch ??
      ((dir: string, onChange: () => void) => {
        const live = fs.watch(dir, onChange);
        live.unref();
        return live;
      });
    watcher = watch(inbox, scan);
    watcher.on("error", scan);
  } catch {
    /* No watch on this filesystem. The scan above is the whole signal. */
  }
  scan();
  return () => {
    stopScanning();
    watcher?.close();
  };
}

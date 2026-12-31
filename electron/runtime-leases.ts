import type { Session } from "../src/lib/types";
import type { GrokAgent } from "./grok-agent";
import { processActivity, retryProcessStop, type ProcessOwner } from "./process-registry";
import { processFamily, sampleProcesses, type ProcessSample, type StopResult } from "./owned-process";

type Vendor = Extract<ProcessOwner, "grok" | "claude" | "codex" | "cursor">;
type Slot = { sessionId: string; agent: GrokAgent; busy: boolean };
type Host = { runtimeSlots(): Slot[]; dispose(sessionId: string): Promise<StopResult> | undefined };
type Entry = { row: RuntimeRow; root: Root; live?: { host: Host; slot: Slot } };
type Context = {
  current: unknown;
  saved: readonly unknown[] | null;
  pending: unknown;
  /** Monotonic time the last successfully written snapshot was submitted. */
  savedAt: number;
};
type Root = ReturnType<typeof processActivity>[number];
export type RuntimeAction = "pin" | "unpin" | "release" | "retry";

export type RuntimeRow = {
  id: string;
  sessionId: string;
  owner: ProcessOwner;
  startedAt: number;
  idleSince?: number;
  status: string;
  pinned: boolean;
  canPin: boolean;
  canRelease: boolean;
  canRetry: boolean;
  processCount?: number;
  residentBytes?: number;
};
type ReleaseReason = "idle" | "limit" | "manual";
type Release = { sessionId: string; owner: ProcessOwner; reason: ReleaseReason; at: number };
export type RuntimeSnapshot = {
  rows: RuntimeRow[];
  recent: Release[];
  measurementError?: string;
  limit: number;
  graceMs: number;
  idleMs: number;
};
export const WARM_POLICY = { limit: 2, graceMs: 60_000, idleMs: 10 * 60_000 };

export function releaseCandidates(rows: RuntimeRow[], now: number) {
  return rows.filter(row => row.canRelease && !row.pinned && row.idleSince !== undefined)
    .sort((a, b) => b.idleSince! - a.idleSince!)
    .flatMap((row, index) => {
      const idle = now - row.idleSince!;
      if (idle >= WARM_POLICY.idleMs) return [{ id: row.id, reason: "idle" as ReleaseReason }];
      if (index >= WARM_POLICY.limit && idle >= WARM_POLICY.graceMs) return [{ id: row.id, reason: "limit" as ReleaseReason }];
      return [];
    });
}

function sessionsById(sessions: unknown): Map<string, Session> {
  const result = new Map<string, Session>();
  if (Array.isArray(sessions)) {
    for (const item of sessions) if (typeof item?.id === "string") result.set(item.id, item);
  }
  return result;
}

function matchingChat(chat: Session | undefined, owner: ProcessOwner, nativeId: string): chat is Session {
  return Boolean(chat && !chat.parentId && !chat.hidden && chat.provider === owner &&
    (!chat.vendorProvider || chat.vendorProvider === owner) && chat.vendorSessionId === nativeId);
}

export function protectionReason(
  slot: Slot, owner: ProcessOwner, current: Session | undefined, saved: Session | undefined,
  savedAt: number, approval: boolean,
): string | undefined {
  const { agent } = slot;
  const runtime = agent.runtime;
  if (approval || current?.status === "needs-input") return "Approval pending";
  if (runtime.busy) return runtime.busy;
  if (slot.busy || current?.status === "running") return "Working";
  if (!runtime.resumable) return "Resume unavailable";
  if (!matchingChat(current, owner, agent.sessionId) || !matchingChat(saved, owner, agent.sessionId) ||
      current.status !== "idle" || saved.status !== "idle" ||
      !runtime.completedAt || savedAt < runtime.completedAt) return "No confirmed checkpoint";
  if (current.queue?.length || current.goal?.status === "active" || current.planRun?.status === "running" ||
      current.scheduledRuns?.some(run => run.status === "running" || run.status === "queued") ||
      current.vendorTasks?.some(task => task.status === "running")) return "Background work";
  return undefined;
}

/**
 * Process identity belongs to Electron. The renderer gets opaque handles for
 * this launch only. At release time look up the slot, its live ACP work and
 * the durable checkpoint again before detaching it synchronously.
 */
export class RuntimeLeases {
  // Keep the choice through a same-vendor restart. It never follows a
  // different vendor into the next process and is forgotten on desk quit.
  private readonly pinned = new Set<string>();
  private recent: Release[] = [];
  private measurement?: Promise<ProcessSample[]>;

  constructor(
    private readonly hosts: Partial<Record<Vendor, Host>>,
    private readonly context: () => Context,
    private readonly now = Date.now,
    private readonly retryTerminal?: (id: string, sessionId: string, pid: number) => Promise<StopResult>,
  ) {}

  private entries(): Entry[] {
    const roots = processActivity();
    if (!roots.length) return [];
    const desk = this.context();
    const current = sessionsById(desk.current);
    const saved = sessionsById(desk.saved);
    const pending = new Set<string>();
    if (Array.isArray(desk.pending)) for (const ask of desk.pending) if (ask?.sessionId) pending.add(ask.sessionId);
    const slots = new Map<number, { host: Host; slot: Slot; vendor: string }>();
    for (const [vendor, host] of Object.entries(this.hosts)) {
      if (!host) continue;
      for (const slot of host.runtimeSlots()) {
        const pid = slot.agent.runtime.pid;
        if (pid) slots.set(pid, { host, slot, vendor });
      }
    }
    return roots.map(root => {
      const { owner, id, sessionId, startedAt } = root;
      const found = slots.get(root.pid);
      const live = found?.vendor === owner && found.slot.sessionId === sessionId && !root.exited ? found : undefined;
      const pinned = Boolean(live && this.pinned.has(owner + ":" + sessionId));
      const chat = current.get(sessionId);
      const reason = root.failure || (root.stopping ? "Stopping…" : live
        ? protectionReason(live.slot, owner, chat, saved.get(sessionId), desk.savedAt, pending.has(sessionId))
        : owner === "terminal" ? "Runs until stopped in Terminal"
        : owner === "browser" || owner === "tool" ? "Running" : "Starting");
      const row: RuntimeRow = {
        id, sessionId, owner, startedAt, pinned, status: reason || (pinned ? "Kept warm" : "Ready to resume"),
        idleSince: live?.slot.agent.runtime.idleSince,
        canPin: Boolean(live && !root.failure && !root.stopping && !chat?.hidden && !chat?.parentId &&
          (pinned || (chat && chat.provider === owner && live.slot.agent.runtime.resumable))),
        canRelease: Boolean(live && !pinned && !reason),
        canRetry: Boolean(root.failure && (owner !== "terminal" || this.retryTerminal)),
      };
      return { row, root, live };
    });
  }

  async snapshot(measure = false): Promise<RuntimeSnapshot> {
    let samples: ProcessSample[] = [];
    let measurementError: string | undefined;
    if (measure && processActivity().length) {
      try {
        this.measurement ??= sampleProcesses().finally(() => { this.measurement = undefined; });
        samples = await this.measurement;
      } catch {
        measurementError = "Could not measure process memory. Refresh to try again.";
      }
    }
    const rows = this.entries().map(({ row, root }) => this.withSample(row, root, samples));
    return { ...WARM_POLICY, rows, recent: this.recent.slice(), measurementError };
  }

  private withSample(row: RuntimeRow, root: Root, samples: ProcessSample[]): RuntimeRow {
    if (root.exited || !samples.length) return row;
    const family = processFamily(root.pid, samples);
    if (!family.length) return row;
    return { ...row, processCount: family.length, residentBytes: family.reduce((n, proc) => n + proc.residentBytes, 0) };
  }

  async act(id: string, action: RuntimeAction): Promise<StopResult> {
    const entry = this.entries().find(item => item.row.id === id);
    if (action === "retry" && entry?.row.canRetry) {
      if (entry.root.owner === "terminal" && this.retryTerminal) {
        return this.retryTerminal(id, entry.root.sessionId, entry.root.pid);
      }
      return retryProcessStop(id);
    }
    if (!entry?.live) return { ok: false, message: "The runtime changed. Refresh and try again." };
    const { row } = entry;
    if ((action === "pin" || action === "unpin") && row.canPin) {
      const key = row.owner + ":" + row.sessionId;
      if (action === "pin") this.pinned.add(key);
      else this.pinned.delete(key);
      return { ok: true };
    }
    if (action !== "release" || !row.canRelease) return { ok: false, message: "Release unavailable. " + row.status };
    return this.release(entry, "manual");
  }

  private async release({ row, live }: Entry, reason: ReleaseReason): Promise<StopResult> {
    // No await between the fresh eligibility check and removal from the host.
    const stop = live?.host.dispose(row.sessionId);
    if (!stop) return { ok: false, message: "This runtime has already changed." };
    const result = await stop;
    if (result.ok) {
      this.recent.unshift({ owner: row.owner, sessionId: row.sessionId, reason, at: this.now() });
      this.recent.length = Math.min(this.recent.length, 8);
    }
    return result;
  }

  async sweep(): Promise<StopResult[]> {
    // Compute eligibility once per sweep, even on desks with many saved chats.
    const entries = this.entries();
    const candidates = releaseCandidates(entries.map(entry => entry.row), this.now());
    const selected = new Map(candidates.map(item => [item.id, item.reason]));
    return Promise.all(entries.flatMap(entry => {
      const reason = selected.get(entry.row.id);
      return reason ? [this.release(entry, reason)] : [];
    }));
  }
}

import { useSyncExternalStore } from "react";
import type { EffortLevel, PermissionMode, ProviderId, SandboxProfile, Session } from "./types";

/** A whitelisted snapshot at the adapter boundary. Never pass a launch object,
 * prompts, credentials, server names, paths or permission payloads back. */
export type Dispatch = {
  type: "dispatch";
  assistantId: string;
  sessionId: string;
  provider: ProviderId;
  model: string;
  effort: EffortLevel | null;
  mode?: PermissionMode;
  sandbox?: SandboxProfile;
  servers: number;
  contextWindow?: number;
};
export type WindowAck = { status: "next" | "accepted" | "rejected"; effective?: number };
type WindowResult = WindowAck & { requested: number; model: string; request: number };
type LiveWindow = WindowResult | (Omit<WindowResult, "status"> & { status: "pending" });
type Phase = "preparing" | "stopping" | "unconfirmed" | "starting" | "working" | "approval" | "answering" | "finishing" | "failed" | "stopped" | "done";
type Receipt = { launch?: string; requestedAt?: number; dispatch?: Dispatch; phase?: Phase; window?: LiveWindow };
const empty: Receipt = {};

export class Receipts {
  private readonly rows = new Map<string, Receipt>();
  private readonly listeners = new Set<() => void>();
  private serial = 0;
  readonly ignored = { stale: 0, repeated: 0 };
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  read = (id: string) => this.rows.get(id) ?? empty;

  private save(id: string, next: Receipt) {
    this.rows.delete(id);
    this.rows.set(id, next);
    if (this.rows.size > 512) this.rows.delete(this.rows.keys().next().value!);
    for (const notify of this.listeners) notify();
  }

  resetWindow(id: string) {
    const row = this.read(id);
    if (row.window) this.save(id, { ...row, window: undefined });
  }

  async changeWindow(
    chat: Pick<Session, "id" | "model">, tokens: number, ask: () => Promise<WindowAck> | undefined,
  ): Promise<WindowResult | undefined> {
    const { id, model } = chat;
    const request = ++this.serial;
    const current = this.read(id);
    this.save(id, { ...current, window: { status: "pending", requested: tokens, model, request } });
    let response: WindowAck;
    try { response = await ask() ?? { status: "next" }; }
    catch { response = { status: "rejected" }; }
    const latest = this.read(id);
    if (latest.window?.request !== request) return;
    const result = { ...response, requested: tokens, model, request };
    this.save(id, { ...latest, window: result });
    return result;
  }

  // Reserve before the first checkpoint or rewind. The adapter receipt is
  // evidence of dispatch only and must never be fabricated at this stage.
  prepare(id: string, owner: string) {
    this.save(id, { window: this.read(id).window, launch: owner, phase: "preparing", requestedAt: Date.now() });
  }

  cancelPreparation(id: string) {
    const row = this.read(id);
    if (row.phase === "preparing") this.save(id, { ...row, phase: "stopped" });
  }

  preparing(id: string, owner: string) {
    const row = this.read(id);
    return row.launch === owner && row.phase === "preparing";
  }

  invoke(id: string, owner: string) {
    if (!this.preparing(id, owner)) return false;
    this.save(id, { ...this.read(id), phase: "starting" });
    return true;
  }

  requestStop(id: string, assistantId: string | undefined, delayMs = 10_000) {
    const current = this.read(id);
    if (!assistantId || (current.dispatch?.assistantId ?? current.launch) !== assistantId || current.phase === "preparing" ||
        current.phase === "done" || current.phase === "failed" || current.phase === "stopped") return false;
    this.save(id, { ...current, phase: "stopping" });
    setTimeout(() => {
      const row = this.read(id);
      if ((row.dispatch?.assistantId ?? row.launch) === assistantId && row.phase === "stopping") {
        this.save(id, { ...row, phase: "unconfirmed" });
      }
    }, delayMs);
    return true;
  }

  dispatch(event: Dispatch) {
    const row = this.read(event.sessionId);
    const stopping = row.launch === event.assistantId && (row.phase === "stopping" || row.phase === "unconfirmed");
    this.save(event.sessionId, { ...row, launch: event.assistantId, dispatch: event,
      phase: stopping ? row.phase : "starting", requestedAt: Date.now() });
  }

  applied(id: string, model: string, requested: number, effective?: number) {
    const row = this.read(id);
    if (row.window?.status === "pending") return;
    if (row.window && (row.window.requested !== requested || row.window.model !== model)) return;
    this.save(id, { ...row, window: {
      request: ++this.serial, model, requested, effective, status: effective === requested ? "accepted" : "rejected",
    } });
  }

  /** Terminal events close only the identified turn. Background tasks have
   * their own lifetime and can continue reporting independently. */
  observe(id: string, owner: string | undefined, type: string, stopped = false, draining = false): boolean {
    if (!owner) return true;
    const row = this.read(id);
    if ((row.dispatch?.assistantId ?? row.launch) !== owner) return true;
    const phase: Phase | undefined = type === "error" ? "failed" : type === "done" ? (stopped ? "stopped" : "done") :
      type === "permission" ? "approval" : type === "chunk" ? "answering" :
      type === "thought" || type === "tool" ? "working" : type === "finishing" ? "finishing" : undefined;
    if (!phase) return true;
    if ((row.phase === "stopping" || row.phase === "unconfirmed") && type !== "done" && type !== "error") return true;
    // A prompt response may precede the last pipe read. Keep the terminal
    // receipt intact while the store still owns a pending close for this turn.
    if (draining && row.phase === "done" && (type === "chunk" || type === "thought" || type === "tool")) return true;
    if (row.phase === "done" || row.phase === "stopped" || row.phase === "failed") {
      this.ignored.repeated++;
      return false;
    }
    if (row.phase !== phase) this.save(id, { ...row, phase });
    return true;
  }
}

export const receipts = new Receipts();

export function useReceipt(id: string) {
  const read = () => receipts.read(id);
  return useSyncExternalStore(receipts.subscribe, read, read);
}

export function turnHeadline(session: Pick<Session, "status">, row: Receipt) {
  if (session.status !== "idle" && row.phase === "stopping") return "Stopping";
  if (session.status !== "idle" && row.phase === "unconfirmed") return "Stop unconfirmed · retry Stop";
  if (session.status === "needs-input") return "Needs you";
  if (session.status !== "running") return "";
  switch (row.phase) {
    case "preparing": return "Starting";
    case "answering": return "Answering";
    case "finishing":
    case "done": return "Finishing";
    case "starting": return row.dispatch?.provider === "custom" ? "Waiting for response" : "Starting";
    case "stopped": return "Stopping";
    default: return "Working";
  }
}

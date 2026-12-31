import { useSyncExternalStore } from "react";
import type { PermissionRequest, Session } from "./types";
import type { PermissionAnswer } from "./permissions";

type Phase = "sending" | "failed" | "accepted" | "expired";
type Delivery = (request: PermissionRequest, answer: PermissionAnswer) => Promise<boolean> | undefined;

/** The card object identifies this particular ask, even if an adapter later
 * reuses a request number. A resolved card cannot grant a second time. */
export class PermissionDelivery {
  private readonly states = new WeakMap<PermissionRequest, Phase>();
  private readonly listeners = new Set<() => void>();
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  state = (request?: PermissionRequest | null) => request ? this.states.get(request) : undefined;

  private set(request: PermissionRequest, phase: Phase) {
    this.states.set(request, phase);
    for (const notify of this.listeners) notify();
    return phase;
  }

  async send(request: PermissionRequest, answer: PermissionAnswer, deliver: Delivery, timeout = 12_000) {
    const phase = this.state(request);
    if (phase && phase !== "failed") return "duplicate";
    this.set(request, "sending");
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const reply = deliver(request, request.kind === "elevate" && answer !== "deny" ? "once" : answer);
      if (!reply) return this.set(request, "failed");
      const received = await Promise.race([reply, new Promise<undefined>(resolve => {
        timer = setTimeout(() => resolve(undefined), timeout);
      })]);
      return this.set(request, received === true ? "accepted" : received === false ? "expired" : "failed");
    } catch {
      return this.set(request, "failed");
    } finally {
      clearTimeout(timer);
    }
  }
}

export const permissionDelivery = new PermissionDelivery();
export function useDelivery(request?: PermissionRequest | null) {
  const read = () => permissionDelivery.state(request);
  return useSyncExternalStore(permissionDelivery.subscribe, read, read);
}

export const deliverPermission: Delivery = ({ provider, id }, answer) => {
  const api = window.workhorse;
  switch (provider) {
    case "grok": return api?.grokAnswerPermission?.(id, answer);
    case "codex": return api?.codexAnswerPermission?.(id, answer);
    case "claude": return api?.claudeAnswerPermission?.(id, answer);
    case "cursor": return api?.cursorAnswerPermission?.(id, answer);
    case "gemini": return api?.geminiAnswerPermission?.(id, answer);
    case "custom": return api?.customAnswerPermission?.(id, answer);
    default: return undefined;
  }
};

/** Never apply a grant on a negative acknowledgement. A separate terminal
 * event owns completion. Other pending cards remain independently actionable. */
export function expirePermission<T extends { pending: PermissionRequest[]; sessions: Session[] }>(
  state: T, request: PermissionRequest, messageId: string,
): T {
  if (!state.pending.includes(request)) return state;
  const pending = state.pending.filter(item => item !== request);
  const waiting = pending.some(item => item.sessionId === request.sessionId);
  return {
    ...state,
    pending,
    sessions: state.sessions.map(session => {
      if (session.id !== request.sessionId || session.provider !== request.provider) return session;
      const status = session.status !== "needs-input" || waiting ? session.status :
        session.agentRun && session.agentRun.status !== "running" ? "idle" : "running";
      return { ...session, status, messages: [...session.messages, {
        id: messageId, role: "system" as const, kind: "tool" as const, toolStatus: "failed" as const,
        createdAt: Date.now(), text: "Permission request expired. No decision was applied.",
      }] };
    }),
  };
}

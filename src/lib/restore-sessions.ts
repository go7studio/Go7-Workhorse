import { normalizeSession } from "./session";
import { pauseStoppedGoal } from "./goal";
import type { PermissionRequest, Session } from "./types";

function nextTask() {
  // A covered window can clamp setTimeout to a second. Modern Chromium has
  // a cooperative yield that also gives queued input priority over this work.
  const scheduler = (globalThis as { scheduler?: { yield?(): Promise<void> } }).scheduler;
  if (scheduler?.yield) return scheduler.yield();
  return new Promise<void>(resolve => setTimeout(resolve, 0));
}

/** Restore in saved order. No partial array can be published or journaled.
 * Do not extend the gap between the live-run check and stream reconciliation
 * when the window reloads during a prompt. */
export async function restoreSessions(
  raw: readonly unknown[],
  live: ReadonlySet<string>,
  cancelled: () => boolean,
  pause = nextTask,
  now = () => performance.now(),
): Promise<Session[] | null> {
  const result: Session[] = [];
  let deadline = now() + 7;
  for (let i = 0; i < raw.length; i++) {
    const row = normalizeSession(raw[i], live);
    if (row) result.push(row);
    if (!live.size && i + 1 < raw.length && now() >= deadline) {
      await pause();
      if (cancelled()) return null;
      deadline = now() + 7;
    }
  }
  return cancelled() ? null : result;
}

/** A saved card is a description, never authorization. On cold start there
 * is no provider request to answer. Keep live cards on a renderer reload. */
export function restoreApprovals(
  sessions: Session[], requests: PermissionRequest[], live: ReadonlySet<string>,
) {
  const owners = new Map(sessions.map(session => [session.id, session]));
  const pending = requests.filter(request => request && typeof request.id === "string" &&
    live.has(request.sessionId) && owners.get(request.sessionId)?.provider === request.provider);
  const waiting = new Set(pending.map(request => request.sessionId));
  for (const [i, session] of sessions.entries()) {
    if (session.status !== "needs-input" || waiting.has(session.id) || live.has(session.id)) continue;
    sessions[i] = { ...session, status: "idle", goal: pauseStoppedGoal(session.goal) };
  }
  return pending;
}

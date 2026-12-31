import { normalizeSession } from "./session";
import type { Session } from "./types";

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

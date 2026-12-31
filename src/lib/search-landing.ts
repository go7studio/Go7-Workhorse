/** A result can be chosen while the session pane is unmounted or already showing this chat. */
type Landing = { sessionId: string; messageId: string };
let pending: Landing | undefined;
const listeners = new Set<() => void>();

export function requestSearchLanding(sessionId: string, messageId: string): void {
  pending = { sessionId, messageId };
  for (const listener of listeners) listener();
}

export function subscribeSearchLanding(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function searchLanding(sessionId: string): Landing | undefined {
  return pending?.sessionId === sessionId ? pending : undefined;
}

export function finishSearchLanding(landing: Landing): void {
  if (pending !== landing) return;
  pending = undefined;
  for (const listener of listeners) listener();
}

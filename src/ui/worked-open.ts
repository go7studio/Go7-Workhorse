/** Expansion is local to the window. A mounted row and a later remount see the same state. */
const openBlocks = new Set<string>();
const listeners = new Map<string, Set<() => void>>();

export function workedIsOpen(sessionId: string, blockId: string): boolean {
  return openBlocks.has(sessionId + "\0" + blockId);
}

export function observeWorkedOpen(sessionId: string, blockId: string, listener: () => void) {
  const key = sessionId + "\0" + blockId;
  let group = listeners.get(key);
  if (!group) listeners.set(key, group = new Set());
  group.add(listener);
  return () => {
    group.delete(listener);
    if (!group.size) listeners.delete(key);
  };
}

export function rememberWorkedOpen(sessionId: string, blockId: string, open: boolean) {
  const key = sessionId + "\0" + blockId;
  if (openBlocks.has(key) === open) return;
  if (open) openBlocks.add(key);
  else openBlocks.delete(key);
  listeners.get(key)?.forEach(listener => listener());
}

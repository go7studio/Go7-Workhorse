/** Worked open or closed, by session id then reply block id. Not written into the transcript. */
const workedOpen = new Map<string, Map<string, boolean>>();

export function workedIsOpen(sessionId: string, blockId: string): boolean {
  return workedOpen.get(sessionId)?.get(blockId) === true;
}

export function rememberWorkedOpen(sessionId: string, blockId: string, open: boolean) {
  let blocks = workedOpen.get(sessionId);
  if (!blocks) {
    blocks = new Map();
    workedOpen.set(sessionId, blocks);
  }
  blocks.set(blockId, open);
}

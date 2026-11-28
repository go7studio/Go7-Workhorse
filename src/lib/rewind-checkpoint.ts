export type RewindFileCheckpoint = {
  sessionId: string;
  userMessageId: string;
  path: string;
  existed: boolean;
  /** Content-addressed body file. Empty when the path did not exist yet. */
  body: string;
  at: number;
};

function pathKey(filePath: string): string {
  return filePath.replaceAll("\\", "/").replace(/\/{2,}/g, "/").toLowerCase();
}

/** The first look at a file during a user turn. A later write in that turn keeps this copy. */
export function rememberFileCheckpoint(
  entries: readonly RewindFileCheckpoint[],
  touch: RewindFileCheckpoint,
): RewindFileCheckpoint[] {
  const key = pathKey(touch.path);
  const seen = entries.some(
    (item) =>
      item.sessionId === touch.sessionId &&
      item.userMessageId === touch.userMessageId &&
      pathKey(item.path) === key,
  );
  if (seen) return entries as RewindFileCheckpoint[];
  return [...entries, touch];
}

/** This prompt and every user prompt after it. Rewind drops the files those turns wrote. */
export function userIdsFromMessage(
  messages: ReadonlyArray<{ id: string; role: string }>,
  userMessageId: string,
): string[] {
  const index = messages.findIndex((message) => message.id === userMessageId && message.role === "user");
  if (index < 0) return [];
  return messages.slice(index).filter((message) => message.role === "user").map((message) => message.id);
}

/**
 * One restore per file: the copy taken before the earliest write that rewind
 * is throwing away. A file touched again later still goes back to that first copy.
 */
export function checkpointsToRestore(
  entries: readonly RewindFileCheckpoint[],
  sessionId: string,
  dropUserMessageIds: readonly string[],
): RewindFileCheckpoint[] {
  const drop = new Set(dropUserMessageIds);
  const first = new Map<string, RewindFileCheckpoint>();
  for (const item of entries) {
    if (item.sessionId !== sessionId || !drop.has(item.userMessageId)) continue;
    const key = pathKey(item.path);
    const have = first.get(key);
    if (!have || item.at < have.at) first.set(key, item);
  }
  return [...first.values()];
}

export function dropRestoredCheckpoints(
  entries: readonly RewindFileCheckpoint[],
  sessionId: string,
  dropUserMessageIds: readonly string[],
): RewindFileCheckpoint[] {
  const drop = new Set(dropUserMessageIds);
  return entries.filter((item) => item.sessionId !== sessionId || !drop.has(item.userMessageId));
}

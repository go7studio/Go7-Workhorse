export type ChatSearchResult = {
  sessionId: string;
  messageId?: string;
  title: string;
  project: string;
  provider: string;
  snippet: string;
  at: number;
};

export type SearchRow = { id: string; text: string; createdAt: number; provider?: string; folded?: string };
export type SearchHeader = Pick<ChatSearchResult, "title" | "project" | "provider"> & { id: string; header: string };

const clip = (text: string, query: string, limit = 140) => {
  const clean = text.replace(/\s+/g, " ").trim();
  const at = clean.toLowerCase().indexOf(query.toLowerCase());
  const start = Math.max(0, at < 0 ? 0 : at - 45);
  const value = clean.slice(start, start + limit);
  return `${start > 0 ? "..." : ""}${value}${start + limit < clean.length ? "..." : ""}`;
};

/** Both the incremental index and fallback use this exact ranking and tie order.
 * Checkpoints let queued cancellation win before the next block. */
export function* matches(
  headers: Iterable<SearchHeader>,
  get: (id: string) => SearchRow[],
  needle: string,
  limit = 30,
): Generator<void, ChatSearchResult[]> {
  let work = 0;
  // Only format snippets that can be shown. Keep a bounded, stable shortlist:
  // an older row cannot displace an equal timestamp already in the list.
  const take = Math.max(1, Math.floor(limit) || 1);
  const rows: ChatSearchResult[] = [];
  const latest = (a: ChatSearchResult, b: ChatSearchResult) => b.at - a.at;
  let cutoff = -Infinity;
  const keep = (row: ChatSearchResult) => {
    rows.push(row);
    if (rows.length < 2 * take) return;
    rows.sort(latest);
    rows.length = take;
    cutoff = rows[take - 1].at;
  };
  for (const { id, project, title, header, provider } of headers) {
    const messages = get(id);
    if (++work % 512 === 0) yield;
    if (header.toLowerCase().includes(needle)) {
      let at = 0;
      for (const message of messages) at = Math.max(at, message.createdAt);
      if (at > cutoff) keep({
        sessionId: id,
        title,
        project,
        provider,
        snippet: header,
        at,
      });
    }
    for (const message of messages) {
      if (++work % 512 === 0) yield;
      if (message.createdAt <= cutoff || !(message.folded ?? message.text.toLowerCase()).includes(needle)) continue;
      keep({
        sessionId: id,
        messageId: message.id,
        title,
        project,
        provider: message.provider ?? provider,
        snippet: message.text,
        at: message.createdAt,
      });
    }
  }
  return rows.sort(latest).slice(0, take).map(row => ({ ...row, snippet: clip(row.snippet, needle) }));
}

// Backgrounded windows can clamp zero-duration timers to a second. Use a
// posted task so painting, cancellation and input can run between slices.
export function scheduleSlice(resume: () => void) {
  const channel = new MessageChannel();
  const cancel = () => { channel.port1.close(); channel.port2.close(); };
  channel.port1.onmessage = () => { cancel(); resume(); };
  channel.port2.postMessage(null);
  return cancel;
}

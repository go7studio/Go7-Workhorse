import { matches, type ChatSearchResult, type SearchHeader } from "./search-core";
import type { TranscriptSidecar } from "./transcript-sidecar";

export type OlderResults = { hits: ChatSearchResult[]; unavailable: number };

// Disk worker only. Keep at most one file plus the shortlist in memory.
export function olderResults(
  ids: string[], text: string, read: (id: string) => TranscriptSidecar | null, stopped: () => boolean,
): OlderResults | null {
  const needle = text.trim().toLowerCase();
  const headers: SearchHeader[] = ids.map(id => ({ id, header: "", title: "", project: "", provider: "" }));
  let unavailable = 0;
  if (!needle) return { hits: [], unavailable };
  const results = matches(headers, id => {
    if (stopped()) return [];
    const file = read(id);
    if (file?.sessionId !== id || file.rows.some(({ message }) =>
      typeof message.text !== "string" || typeof message.id !== "string" || !Number.isFinite(message.createdAt))) {
      unavailable++;
      return [];
    }
    return file.rows.map(row => row.message);
  }, needle);
  while (!stopped()) {
    const step = results.next();
    if (step.done) return stopped() ? null : { hits: step.value, unavailable };
  }
  return null;
}

// Derive labels and eligibility again on the renderer. A deleted, hidden or
// replaced chat must never reappear because a disk job finished late.
export function combineOlder(
  recent: ChatSearchResult[], older: ChatSearchResult[], visible: ReadonlyMap<string, SearchHeader>,
) {
  const seen = new Set(recent.map(row => JSON.stringify([row.sessionId, row.messageId])));
  const merged = recent.slice();
  for (const row of older) {
    const key = JSON.stringify([row.sessionId, row.messageId]);
    const meta = visible.get(row.sessionId);
    if (!meta || seen.has(key)) continue;
    seen.add(key);
    merged.push({ ...row, title: meta.title, project: meta.project, provider: row.provider || meta.provider });
  }
  return merged.sort((a, b) => b.at - a.at).slice(0, 30);
}

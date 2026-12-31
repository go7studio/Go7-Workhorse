import { scheduleSlice } from "./search-core";
import { matches, type SearchHeader, type SearchRow, type ChatSearchResult } from "./search-core";

export type IndexRequest =
  | { kind: "begin"; revision: number }
  | { kind: "patch"; id: string; from: number; rows: SearchRow[] }
  | { kind: "find"; revision: number; needle: string; headers: SearchHeader[] };
export type IndexReply = { revision: number; hits: ChatSearchResult[] };

/** One in-memory index per open search. No files, tools, secrets or full session
 * objects travel with a patch. Truncation covers both edits and deleted rows. */
export class HistoryIndex {
  private revision = 0;
  private readonly chats = new Map<string, SearchRow[]>();

  count() { return this.chats.size; }

  accept(input: IndexRequest, reply: (value: IndexReply) => void) {
    if (input.kind === "begin") {
      this.revision = input.revision;
      return;
    }
    if (input.kind === "patch") {
      const rows = this.chats.get(input.id) ?? [];
      if (rows.length < input.from) throw new Error("Missing search prefix");
      rows.length = input.from;
      for (const row of input.rows) {
        // Already lowercase text can share the same backing string.
        rows.push({ id: row.id, text: row.text, folded: row.text.toLowerCase(), provider: row.provider, createdAt: row.createdAt });
      }
      this.chats.set(input.id, rows);
      return;
    }
    const { headers, needle, revision } = input;
    const visible = new Set(headers.map(row => row.id));
    for (const id of this.chats.keys()) if (!visible.has(id)) this.chats.delete(id);
    const results = matches(headers, id => {
      const rows = this.chats.get(id);
      if (!rows) throw new Error("Incomplete search index");
      return rows;
    }, needle);
    const resume = () => {
      if (this.revision !== revision) return;
      const start = performance.now();
      do {
        const step = results.next();
        if (step.done) {
          reply({ revision, hits: step.value });
          return;
        }
      } while (performance.now() - start < 8);
      scheduleSlice(resume);
    };
    resume();
  }
}

import { visibleHeaders } from "./search";
import { matches, type ChatSearchResult, type SearchHeader, type SearchRow } from "./search-core";
import type { IndexRequest, IndexReply } from "./history-index";
import type { AppState, Session } from "./types";

type Desk = Pick<AppState, "projects" | "sessions">;
type Publish = (hits: ChatSearchResult[], mode: "worker" | "fallback") => void;

/** Keep only the previous immutable arrays in the renderer. A partially sent
 * suffix invalidates that chat until a full replacement has been queued. */
export function* syncHistory(
  desk: Desk,
  previous: Map<string, Session["messages"]>,
  send: (request: IndexRequest) => void,
): Generator<void, SearchHeader[]> {
  const headers: SearchHeader[] = [];
  const keep = new Set<string>();
  for (const { meta, messages } of visibleHeaders(desk.sessions, desk.projects)) {
    const id = meta.id;
    keep.add(id);
    headers.push(meta);
    if (headers.length % 64 === 0) yield;
    const prior = previous.get(id);
    if (prior === messages) continue;
    let at = 0;
    while (prior && at < messages.length && prior[at] === messages[at]) {
      if (++at % 2048 === 0) yield;
    }
    previous.delete(id);
    do {
      const rows: SearchRow[] = [];
      const from = at;
      let size = 0;
      while (at < messages.length && rows.length < 256 && size < 128 * 1024) {
        const { id, createdAt, text, provider } = messages[at++];
        rows.push({ id, createdAt, text, provider });
        size += text.length;
      }
      send({ kind: "patch", id, from, rows });
      if (at < messages.length) yield;
    } while (at < messages.length);
    previous.set(id, messages);
    yield;
  }
  for (const id of previous.keys()) if (!keep.has(id)) previous.delete(id);
  return headers;
}

export class HistorySearch {
  private worker?: Worker;
  private revision = 0;
  private previous = new Map<string, Session["messages"]>();
  private timeout?: ReturnType<typeof setTimeout>;
  private step?: ReturnType<typeof setTimeout>;
  constructor(private readonly create = () => new Worker(new URL("./history.worker.ts", import.meta.url), {
    type: "module", name: "Chat history",
  })) {}

  private stopWorker() {
    this.worker?.terminate();
    this.worker = undefined;
    this.previous.clear();
    clearTimeout(this.timeout);
  }

  cancel() {
    ++this.revision;
    clearTimeout(this.step);
    clearTimeout(this.timeout);
    this.worker?.postMessage({ kind: "begin", revision: this.revision });
  }

  close() {
    this.cancel();
    this.stopWorker();
  }

  find(desk: Desk, query: string, publish: Publish) {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      this.close();
      publish([], "fallback");
      return;
    }
    this.cancel();
    const revision = this.revision;
    let settled = false;
    const finish = (hits: ChatSearchResult[], mode: "worker" | "fallback") => {
      if (settled || revision !== this.revision) return;
      settled = true;
      clearTimeout(this.timeout);
      publish(hits, mode);
    };
    const fallback = () => {
      if (settled || revision !== this.revision) return;
      this.stopWorker();
      clearTimeout(this.step);
      const entries = Array.from(visibleHeaders(desk.sessions, desk.projects));
      const rows = new Map(entries.map(({ meta, messages }) => [meta.id, messages]));
      const result = matches(entries.map(row => row.meta), id => rows.get(id)!, needle);
      const resume = () => {
        if (revision !== this.revision) return;
        const start = performance.now();
        do {
          const step = result.next();
          if (step.done) return finish(step.value, "fallback");
        } while (performance.now() - start < 5);
        this.step = setTimeout(resume, 0);
      };
      this.step = setTimeout(resume, 0);
    };
    try {
      const worker = this.worker ??= this.create();
      const send = (input: IndexRequest) => worker.postMessage(input);
      worker.onmessage = (event: MessageEvent<IndexReply>) => {
        if (event.data.revision === revision && this.worker === worker) finish(event.data.hits, "worker");
      };
      worker.onerror = worker.onmessageerror = () => {
        if (this.worker === worker) fallback();
      };
      this.timeout = setTimeout(fallback, 12_000);
      send({ kind: "begin", revision });
      const sync = syncHistory(desk, this.previous, send);
      const resume = () => {
        if (revision !== this.revision || this.worker !== worker) return;
        try {
          const start = performance.now();
          do {
            const step = sync.next();
            if (step.done) return send({ kind: "find", revision, needle, headers: step.value });
          } while (performance.now() - start < 4);
          this.step = setTimeout(resume, 0);
        } catch { fallback(); }
      };
      this.step = setTimeout(resume, 0);
    } catch { fallback(); }
  }
}

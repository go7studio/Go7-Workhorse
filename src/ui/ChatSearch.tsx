import { LOOKUP, useDeskCheck } from "../lib/desk-check";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { HistorySearch } from "../lib/history-search";
import { requestSearchLanding } from "../lib/search-landing";
import type { ChatSearchResult } from "../lib/search";
import { useStoreReader, useStoreSelector } from "../lib/store";

type Results = { query: string; rows: ChatSearchResult[]; mode: "worker" | "fallback" };

/** Subscribe to message changes only while search is open. A stream can
 * schedule another refresh but cannot starve the current query. */
function Lookup({ query, update }: { query: string; update: (value: Results) => void }) {
  const [index] = useState(() => new HistorySearch());
  const read = useStoreReader();
  const desk = useStoreSelector(
    s => ({ sessions: s.sessions, projects: s.projects }),
    (a, b) => a.sessions === b.sessions && a.projects === b.projects,
  );
  const refresh = useRef<() => void>(() => {});
  useEffect(() => () => index.close(), [index]);
  useEffect(() => {
    let running = false;
    let changed = false;
    let scheduled = true;
    let timer: ReturnType<typeof setTimeout>;
    const run = () => {
      scheduled = false;
      changed = false;
      running = true;
      const { sessions, projects } = read();
      index.find({ sessions, projects }, query, (rows, mode) => {
        running = false;
        update({ query, rows, mode });
        if (changed) { scheduled = true; timer = setTimeout(run, 180); }
      });
    };
    timer = setTimeout(run, 55);
    refresh.current = () => {
      if (running) changed = true;
      else if (!scheduled) {
        scheduled = true;
        timer = setTimeout(run, 90);
      }
    };
    return () => { clearTimeout(timer); index.cancel(); };
  }, [index, query, read, update]);
  const last = useRef(desk);
  useEffect(() => {
    if (last.current !== desk) refresh.current();
    last.current = desk;
  }, [desk]);
  return null;
}

export const ChatSearch = memo(function ChatSearch() {
  const read = useStoreReader();
  const [value, setValue] = useState("");
  const [result, setResult] = useState<Results>();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const query = value.trim();
  const current = result?.query === query ? result : undefined;
  const clear = useCallback(() => { setValue(""); setResult(undefined); }, []);
  const choose = useCallback((row: ChatSearchResult) => {
    const store = read();
    const chat = store.sessions.find(s => s.id === row.sessionId && !s.hidden && !s.linkBridge);
    if (!chat) return;
    if (row.messageId) {
      if (!chat.messages.some(m => m.id === row.messageId)) return;
      requestSearchLanding(chat.id, row.messageId);
    }
    store.selectSession(chat.id);
    clear();
  }, [read, clear]);

  useDeskCheck(command => {
    if (command === "history-search" && !value) { setValue(LOOKUP); return true; }
    if (command === "history-open" && current?.query === LOOKUP) {
      const store = read();
      const hit = current.rows.find(row => row.sessionId === store.activeSessionId && row.messageId === "step-26");
      if (hit) { choose(hit); return true; }
    }
    return false;
  });

  return (
    <>
      <div className="global-find">
        <input
          ref={input}
          value={value}
          aria-label="Search all chats"
          placeholder="Search all chats"
          onChange={(event) => { setValue(event.target.value); if (event.target.value.trim() !== query) setResult(undefined); }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            if (event.key === "Escape" && value) clear();
            else if (event.key === "ArrowDown" && current?.rows.length) list.current?.querySelector("button")?.focus();
            else if (event.key === "Enter" && current?.rows[0]) choose(current.rows[0]);
            else return;
            event.preventDefault();
            event.stopPropagation();
          }}
        />
      </div>
      {query && (
        <div className="global-results" data-keep-keys ref={list} aria-label="Chat search results" aria-busy={!current}
          data-search={current?.mode ?? "pending"} onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            const button = event.target as HTMLElement;
            if (event.key === "Escape") { clear(); input.current?.focus(); }
            else if (event.key === "ArrowUp") ((button.previousElementSibling as HTMLElement) ?? input.current)?.focus();
            else if (event.key === "ArrowDown") (button.nextElementSibling as HTMLElement)?.focus();
            else if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key !== " " &&
                (event.key === "Backspace" || event.key.length === 1)) {
              // Refining a search from its results must never edit the chat draft.
              const next = event.key === "Backspace" ? Array.from(value).slice(0, -1).join("") : value + event.key;
              setValue(next);
              setResult(undefined);
              input.current?.focus();
            } else return;
            event.preventDefault();
            event.stopPropagation();
          }}>
          <Lookup query={query} update={setResult} />
          {current?.rows.length ? current.rows.map(row => (
            <button key={JSON.stringify([row.sessionId, row.messageId])}
              type="button" onClick={() => choose(row)}>
              <strong>{row.title}</strong>
              <span>{row.project} / {row.provider}</span>
              <em>{row.snippet}</em>
            </button>
          )) : <p className="row-meta" role="status">{current ? "No chat or message matches." : "Searching…"}</p>}
        </div>
      )}
    </>
  );
});

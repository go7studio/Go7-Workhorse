import { LOOKUP, useDeskCheck } from "../lib/desk-check";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { HistorySearch } from "../lib/history-search";
import { requestSearchLanding } from "../lib/search-landing";
import { visibleHeaders, type ChatSearchResult } from "../lib/search";
import { combineOlder, type OlderResults } from "../lib/older-search";
import { useStoreReader, useStoreSelector } from "../lib/store";

type Results = { query: string; rows: ChatSearchResult[]; mode: "worker" | "fallback"; older: number };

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
        const older = sessions.filter(s => !s.hidden && !s.linkBridge && s.transcriptOffloaded).length;
        update({ query, rows, mode, older });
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
  const [archive, setArchive] = useState<{ query: string; result?: OlderResults | null }>();
  const sequence = useRef(0);
  const pending = useRef(false);
  const previous = archive?.query === query ? archive : undefined;
  useEffect(() => {
    setArchive(undefined);
    return () => {
      sequence.current++;
      if (pending.current) void window.workhorse?.searchOlder?.("", []).catch(() => {});
      pending.current = false;
    };
  }, [query]);
  const searchOlder = () => {
    if (pending.current || !window.workhorse?.searchOlder) return;
    const ids = read().sessions.filter(s => !s.hidden && !s.linkBridge && s.transcriptOffloaded).map(s => s.id);
    const request = ++sequence.current;
    // The button becomes disabled, then disappears. Keep refinements in search.
    input.current?.focus();
    pending.current = true;
    setArchive({ query });
    void window.workhorse.searchOlder(query, ids).catch(() => null).then(response => {
      if (request !== sequence.current) return;
      pending.current = false;
      setArchive({ query, result: response });
    });
  };
  let current = result?.query === query ? result : undefined;
  if (current && previous?.result) {
    const { sessions, projects } = read();
    const chats = sessions.filter(session => session.transcriptOffloaded);
    const visible = new Map(Array.from(visibleHeaders(chats, projects), ({ meta }) => [meta.id, meta] as const));
    current = { ...current, rows: combineOlder(current.rows, previous.result.hits, visible) };
  }
  const clear = useCallback(() => { setValue(""); setResult(undefined); }, []);
  const choose = useCallback((row: ChatSearchResult) => {
    const store = read();
    const chat = store.sessions.find(s => s.id === row.sessionId && !s.hidden && !s.linkBridge);
    if (!chat) return;
    if (row.messageId) {
      if (!chat.transcriptOffloaded && !chat.messages.some(m => m.id === row.messageId)) return;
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
            else if (event.key === "ArrowDown" && current && (current.rows.length || current.older)) {
              (list.current?.querySelector<HTMLButtonElement>("button[data-result]") ??
                list.current?.querySelector<HTMLButtonElement>("button:not(:disabled)"))?.focus();
            }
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
            else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              const buttons = [...event.currentTarget.querySelectorAll<HTMLElement>("button:enabled")];
              const index = buttons.indexOf(button);
              if (event.key === "ArrowUp") (buttons[index - 1] ?? input.current)?.focus();
              else buttons[index + 1]?.focus();
            } else if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key !== " " &&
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
          {!!current?.older && (
            previous?.result ? (
              <p className="row-meta" role="status">{previous.result.unavailable
                ? "Older history unavailable in " + previous.result.unavailable + " chats."
                : "Older history included."}</p>
            ) : (
              <button type="button" disabled={!!previous && previous.result === undefined} onClick={searchOlder}>
                {previous ? previous.result === null ? "Retry older history" : "Searching older history…"
                  : "Include older history (" + current.older + ")"}
              </button>
            )
          )}
          {current?.rows.length ? current.rows.map(row => (
            <button data-result key={JSON.stringify([row.sessionId, row.messageId])}
              type="button" onClick={() => choose(row)}>
              <strong>{row.title}</strong>
              <span>{row.project} / {row.provider}</span>
              <em>{row.snippet}</em>
            </button>
          )) : <p className="row-meta" role="status">{!current || (previous && previous.result === undefined) ? "Searching…"
              : current.older && (!previous?.result || previous.result.unavailable)
                ? "No matches in the history searched." : "No chat or message matches."}</p>}
        </div>
      )}
    </>
  );
});

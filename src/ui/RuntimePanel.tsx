import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RuntimeAction, RuntimeRow, RuntimeSnapshot } from "../../electron/runtime-leases";
import type { Session } from "../lib/types";
import "../styles/runtime.css";

const names = {
  grok: "Grok", claude: "Claude", codex: "Codex", cursor: "Cursor",
  browser: "Browser", terminal: "Terminal", tool: "Tool",
};
const reasons = { manual: "Released", limit: "Released to free a slot", idle: "Released after inactivity" };

function summary(row: RuntimeRow) {
  const parts = [names[row.owner], row.status, "Started " + new Date(row.startedAt).toLocaleTimeString()];
  if (row.residentBytes !== undefined && row.processCount) {
    parts.push(`${row.processCount} ${row.processCount === 1 ? "process" : "processes"}`, `${(row.residentBytes / 1048576).toFixed(1)} MiB`);
  }
  return parts.join(" · ");
}

export function RuntimePanel({ sessions }: { sessions: readonly Pick<Session, "id" | "title">[] }) {
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot>();
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const revision = useRef(0);
  const titles = useMemo(() => new Map(sessions.map(chat => [chat.id, chat.title])), [sessions]);
  const read = useCallback(async (measure = false, row?: RuntimeRow, action?: RuntimeAction) => {
    const turn = ++revision.current;
    setPending(true);
    setMessage("");
    try {
      let notice = "";
      if (row && action) {
        const result = await window.workhorse?.runtimeAction?.(row.id, action);
        if (!result?.ok) notice = result?.message || "Could not apply this change.";
        else notice = action === "pin" ? "This runtime will stay warm until quit." :
          action === "unpin" ? "Automatic release enabled." : "Process exit confirmed.";
      }
      const next = await window.workhorse?.runtimeSnapshot?.(measure);
      if (turn !== revision.current) return;
      if (!next) throw new Error();
      setSnapshot(next);
      setMessage(next.measurementError || notice);
    } catch {
      if (turn === revision.current) setMessage("Could not refresh runtime activity. Try again.");
    } finally {
      if (turn === revision.current) setPending(false);
    }
  }, []);

  useEffect(() => {
    void read();
    return () => { revision.current++; };
  }, [read]);

  if (typeof window === "undefined" || !window.workhorse?.runtimeSnapshot) return null;
  const latest = snapshot?.recent[0];
  return (
    <section data-runtime-panel className="settings-group runtime-panel" aria-label="Runtime activity" aria-busy={pending}>
      <div className="settings-row">
        <div className="settings-row-copy">
          <strong>Runtime activity{snapshot ? " · " + snapshot.rows.length : ""}</strong>
          {snapshot && <span>
            Keep up to {snapshot.limit} idle chats warm after {snapshot.graceMs / 1000} seconds.
            Release them after {snapshot.idleMs / 60000} minutes. Keep warm overrides both limits until quit.
          </span>}
          <span>Memory includes each process and its children. Shared pages can count more than once.</span>
        </div>
        <div className="settings-control">
          <button type="button" className="tiny" disabled={pending} onClick={() => void read(true)}>
            {pending ? "Checking…" : "Refresh & measure"}
          </button>
        </div>
      </div>
      {snapshot?.rows.map(row => (
        <div className="settings-row" key={row.id} data-runtime-id={row.id}>
          <div className="settings-row-copy">
            <strong>{titles.get(row.sessionId) || names[row.owner]}</strong>
            <span>{summary(row)}</span>
          </div>
          <div className="settings-control">
            {row.canPin && (
              <button
                type="button" className={row.pinned ? "tiny active-kind" : "tiny"}
                aria-pressed={row.pinned} disabled={pending} data-runtime-action={row.pinned ? "unpin" : "pin"}
                onClick={() => void read(false, row, row.pinned ? "unpin" : "pin")}
              >Keep warm</button>
            )}
            {(row.canRelease || row.canRetry) && (
              <button
                type="button" className="tiny" disabled={pending} data-runtime-action={row.canRetry ? "retry" : "release"}
                title={row.canRetry ? "Check for remaining child processes" : "Stop this saved runtime. Your chat stays available."}
                onClick={() => void read(false, row, row.canRetry ? "retry" : "release")}
              >{row.canRetry ? "Retry stop" : "Release"}</button>
            )}
          </div>
        </div>
      ))}
      {snapshot && !snapshot.rows.length && <p className="row-meta">No tracked runtimes are running.</p>}
      {latest && <p className="row-meta">{reasons[latest.reason]} · {names[latest.owner]} · {titles.get(latest.sessionId) || "Chat"} · {new Date(latest.at).toLocaleTimeString()}</p>}
      {message && <p className="row-meta" role="status">{message}</p>}
    </section>
  );
}

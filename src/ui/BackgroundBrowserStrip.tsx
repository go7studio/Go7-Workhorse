import { useElapsedClock } from "./useElapsedClock";
import { useState } from "react";
import {
  backgroundBrowserElapsedMs,
  backgroundBrowserStatusLabel,
  visibleBackgroundBrowsers,
  type BackgroundBrowserSession,
} from "../lib/background-browser";
import { formatWorked } from "../lib/turns";

export function BrowserStopButton({ session, onStop }: {
  session: BackgroundBrowserSession;
  onStop: (id: string) => Promise<boolean> | undefined;
}) {
  const [state, setState] = useState<"ready" | "pending" | "failed">("ready");
  const stop = async () => {
    setState("pending");
    try {
      setState(await onStop(session.id) ? "ready" : "failed");
    } catch {
      setState("failed");
    }
  };
  return <>
    <button className="tiny" type="button" aria-label={`Stop ${session.name || "background browser"}`}
      disabled={state === "pending"} onClick={() => void stop()}>
      {state === "pending" ? "Stopping…" : "Stop"}
    </button>
    {state === "failed" && <span role="status">Could not confirm Stop. Try again.</span>}
  </>;
}

function BrowserRow({
  session,
  now,
  onStop,
}: {
  session: BackgroundBrowserSession;
  now: number;
  onStop?: (id: string) => Promise<boolean> | undefined;
}) {
  const elapsed = formatWorked(backgroundBrowserElapsedMs(session, now));
  const status = backgroundBrowserStatusLabel(session.status);
  const live = session.status === "running";
  const mode =
    session.mode === "chrome"
      ? "Chrome"
      : session.mode === "background-headed"
        ? "Background"
        : "Headless";
  return (
    <div
      className={`vendor-task${live ? " live" : ""} ${session.status}`}
      title={session.detail || session.name}
    >
      <span className="vendor-task-kind">{mode}</span>
      <span className="vendor-task-name">{session.name}</span>
      <span className="vendor-task-meta">
        {elapsed}
        {status ? ` · ${status}` : ""}
      </span>
      {live && onStop ? (
        <BrowserStopButton session={session} onStop={onStop} />
      ) : null}
    </div>
  );
}

/** Small chat strip: name, elapsed, running/killed — Stop kills the process tree. */
export function BackgroundBrowserStrip({
  sessions,
  onStop,
}: {
  sessions?: BackgroundBrowserSession[];
  onStop?: (id: string) => Promise<boolean> | undefined;
}) {
  const visible = visibleBackgroundBrowsers(sessions);
  const live = visible.some((item) => item.status === "running");
  const now = useElapsedClock(live);
  if (visible.length === 0) return null;
  return (
    <div className="vendor-tasks" role="region" aria-label="Background browser">
      <div className="vendor-tasks-group">
        <span className="vendor-tasks-label">Browser {visible.length}</span>
        {visible.map((session) => (
          <BrowserRow key={session.id} session={session} now={now} onStop={onStop} />
        ))}
      </div>
    </div>
  );
}

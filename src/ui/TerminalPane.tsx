import { useEffect, useRef, useState } from "react";

const MAX_OUTPUT = 120_000;

// Keep unsent text through Hide or chat changes. This cache never feeds
// initialCommand and never leaves this renderer.
const commands = new Map<string, { cwd: string; value: string }>();
export function terminalDraft(id: string, cwd: string) {
  const row = commands.get(id);
  return row?.cwd === cwd ? row.value : "";
}
const restored = new Set<(id: string, cwd: string, value: string) => void>();
export function rememberCommand(id: string, cwd: string, value: string) {
  const row = { cwd, value };
  commands.delete(id);
  commands.set(id, row);
  if (commands.size > 32) commands.delete(commands.keys().next().value!);
  return row;
}

/** The cleared entry is a ticket for this write only. Even typing and
 * erasing a new command invalidates it. A failure never runs anything. */
export function pendingCommand(id: string, cwd: string, value: string) {
  const ticket = rememberCommand(id, cwd, "");
  return () => {
    if (commands.get(id) !== ticket) return;
    rememberCommand(id, cwd, value);
    for (const notify of restored) notify(id, cwd, value);
  };
}

export function TerminalPane({
  sessionId,
  cwd,
  onClose,
  initialCommand,
}: {
  sessionId: string;
  cwd: string;
  onClose: () => void;
  /** Run this as soon as the shell is up, so a login needs no typing. */
  initialCommand?: string;
}) {
  const [output, setOutput] = useState("");
  const [command, setCommand] = useState(() => initialCommand ? "" : terminalDraft(sessionId, cwd));
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<"starting" | "ready" | "stopping" | "failed" | "ended">("starting");
  const generation = useRef(0);
  const scroller = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (initialCommand) return;
    const notify = (id: string, folder: string, value: string) => {
      if (sessionId === id && cwd === folder) setCommand(value);
    };
    restored.add(notify);
    setCommand(terminalDraft(sessionId, cwd));
    return () => { restored.delete(notify); };
  }, [sessionId, cwd, initialCommand]);

  useEffect(() => {
    let active = true;
    generation.current++;
    setStatus("starting");
    setOutput("");
    setMessage("");
    const off = window.workhorse?.onTerminalEvent?.((event) => {
      if (event.sessionId !== sessionId) return;
      if (event.type === "output") {
        setOutput((current) => `${current}${event.data}`.slice(-MAX_OUTPUT));
      } else {
        setStatus("ended");
        setMessage(`Shell exited${event.code === null ? "" : ` (${event.code})`}.`);
      }
    });
    void window.workhorse?.terminalStart?.(sessionId, cwd).then((result) => {
      if (!active) return;
      if (!result.ok) {
        setStatus(result.retryStop ? "failed" : "ended");
        setMessage(result.message || "Could not start terminal.");
        return;
      }
      setStatus("ready");
      if (initialCommand) {
        setOutput((current) => `${current}> ${initialCommand}\n`.slice(-MAX_OUTPUT));
        void window.workhorse?.terminalWrite?.(sessionId, initialCommand);
      }
    }).catch(() => {
      if (!active) return;
      setMessage("Could not connect to the terminal.");
      setStatus("ended");
    });
    return () => { active = false; generation.current++; off?.(); };
  }, [sessionId, cwd, initialCommand]);

  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [output]);

  const stop = async () => {
    const current = generation.current;
    setStatus("stopping");
    setMessage("Stopping shell and child processes…");
    const result = await window.workhorse?.terminalStop?.(sessionId).catch(() => undefined);
    if (generation.current !== current) return;
    setStatus(result?.ok || result?.unverifiedExit ? "ended" : "failed");
    setMessage(result?.ok ? "Shell stopped." : result?.message || "Could not confirm exit. Retry stop.");
  };

  const run = () => {
    if (status !== "ready") return;
    const text = command.trim();
    if (!text) return;
    setOutput((current) => `${current}> ${text}\n`.slice(-MAX_OUTPUT));
    const current = generation.current;
    setCommand("");
    const restore = initialCommand ? undefined : pendingCommand(sessionId, cwd, command);
    const failed = () => {
      restore?.();
      if (generation.current !== current) return;
      setMessage("Could not write to terminal. Check the shell before retrying.");
    };
    const result = window.workhorse?.terminalWrite?.(sessionId, text);
    if (!result) failed();
    else void result.then(reply => { if (!reply.ok) failed(); }, failed);
  };

  return (
    <section className="terminal-pane" aria-label="Chat terminal">
      <header>
        <div>
          <strong>Terminal</strong>
          <span title={cwd}>{cwd}</span>
        </div>
        <div className="actions">
          <button
            className="tiny"
            type="button"
            disabled={status !== "ready" && status !== "failed"}
            onClick={() => void stop()}
          >
            {status === "stopping" ? "Stopping…" : status === "failed" ? "Retry stop" : "Stop"}
          </button>
          <button className="tiny" type="button" onClick={onClose} title="The shell keeps running when hidden">Hide terminal</button>
        </div>
      </header>
      <pre ref={scroller}>{output || (status === "ready" ? "Shell ready.\n" : "")}</pre>
      {message ? <p role="status">{message}</p> : null}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          run();
        }}
      >
        <span aria-hidden="true">›</span>
        <input
          autoFocus
          readOnly={status !== "ready"}
          value={command}
          onChange={event => {
            setCommand(event.target.value);
            if (!initialCommand) rememberCommand(sessionId, cwd, event.target.value);
          }}
          placeholder="Run a command"
          aria-label="Terminal command"
        />
      </form>
    </section>
  );
}

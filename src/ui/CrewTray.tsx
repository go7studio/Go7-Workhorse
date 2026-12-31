import { useEffect, useId, useRef, useState } from "react";
import { crewActivity, crewIsLive, crewWorkers, missionProgress } from "../lib/crew-tray";
import { toolIsFinished } from "../lib/grok-events";
import { effortLabel, modelName } from "../lib/models";
import { crewTraySummaryText, crewTrayCounts, workerCanReassign, workerCanRetry, workerFailureReason } from "../lib/orchestration-ui";
import { deskInk } from "../lib/settings";
import { useStoreSelector, type Store } from "../lib/store";
import type { Session } from "../lib/types";
import { formatVerificationBadge } from "../lib/worker-verify";
import { crewDotKind } from "./ChatRow";
import { HorseStatus } from "./HorseStatus";
import { MessageBody } from "./MessageBody";
import { ReassignMenu } from "./ReassignMenu";

function selectCrew(store: Store) {
  const parentId = store.activeSessionId;
  return { parentId, lineup: store.sessions.find(item => item.id === parentId)?.lineup, workers: parentId ? crewWorkers(store.sessions, parentId) : [],
    settings: store.settings, send: store.send, cancelRun: store.cancelRun,
    resumeAgentRun: store.resumeAgentRun, retryAgentRun: store.retryAgentRun,
    reassignAgentRun: store.reassignAgentRun, selectSession: store.selectSession };
}
function sameCrew(a: ReturnType<typeof selectCrew>, b: ReturnType<typeof selectCrew>) {
  return a.parentId === b.parentId && a.lineup === b.lineup && a.settings === b.settings && a.send === b.send &&
    a.cancelRun === b.cancelRun && a.resumeAgentRun === b.resumeAgentRun &&
    a.retryAgentRun === b.retryAgentRun && a.reassignAgentRun === b.reassignAgentRun &&
    a.selectSession === b.selectSession &&
    a.workers.length === b.workers.length && a.workers.every((worker, i) => worker === b.workers[i]);
}

function workerRoleTag(session: Session): string {
  const role = session.agentRun?.role;
  if (role === "auditor") return "Auditor";
  if (role === "helper") return "Helper";
  return "";
}

export function CrewTray() {
  const desk = useStoreSelector(selectCrew, sameCrew);
  const [open, setOpen] = useState(false);
  const listId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const dialog = useRef<HTMLDialogElement>(null);
  const worker = desk.workers.find((item) => item.id === selected);
  const live = desk.workers.filter(crewIsLive);
  const counts = crewTrayCounts(desk.workers);
  const summary = crewTraySummaryText(counts);
  const progress = missionProgress(desk.lineup, desk.workers);
  useEffect(() => { setSelected(null); setOpen(false); }, [desk.parentId]);
  useEffect(() => {
    const element = dialog.current;
    if (worker && element && !element.open) {
      element.showModal();
      // The conversation first mounts inside a closed dialog with no layout.
      const scroll = element.querySelector<HTMLElement>(".crew-conversation-scroll");
      if (scroll) scroll.scrollTop = scroll.scrollHeight;
    }
    return () => { if (element?.open) element.close(); };
  }, [worker?.id]);
  if (!desk.workers.length) return null;
  const draft = worker ? drafts[worker.id] || "" : "";
  const brain = (item: Session) => [workerRoleTag(item), modelName(item.provider, item.model), effortLabel(item.effort)].filter(Boolean).join(" · ");
  const horse = (item: Session) => <HorseStatus kind={crewDotKind(item)} ink={deskInk(item, desk.settings) || `var(--${item.provider})`} />;
  const summaryKind = counts.needsYou > 0 ? "needs-you" : counts.working > 0 ? "working" : counts.failed > 0 ? "failed" : "idle";
  const workerRun = worker?.agentRun;
  const submitFollowup = () => {
    if (!worker || !draft.trim() || draft.trimStart().startsWith("/")) return;
    const result = desk.send(draft, { sessionId: worker.id });
    if (result !== false) setDrafts((current) => ({ ...current, [worker.id]: "" }));
  };
  return <section className={`crew-tray${open ? " open" : ""}`} aria-label="Orchestrator crew"
    onKeyDown={(event) => { if (event.key === "Escape" && open && !worker) { event.stopPropagation(); setOpen(false); toggle.current?.focus(); } }}>
    <div className="crew-tray-head">
      <button ref={toggle} type="button" className="crew-tray-toggle" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
        <HorseStatus kind={summaryKind} />
        {progress ? (
          <span className="crew-mission" role="status">
            <strong>{progress.title}</strong>
            <span>{progress.detail}</span>
          </span>
        ) : <><strong>{summary.title}</strong><span>{summary.detail}</span></>}
        {counts.needsYou > 0 ? <span className="crew-tray-badge needs-you">{counts.needsYou} needs you</span> : null}
        {counts.failed > 0 ? <span className="crew-tray-badge failed">{counts.failed} failed</span> : null}
        <span className="crew-tray-caret" aria-hidden="true">{open ? "⌄" : "›"}</span>
      </button>
    </div>
    <div id={listId} className="crew-tray-list" inert={!open} aria-hidden={!open}>
      {live.length > 0 ? <button type="button" className="tiny" onClick={() => live.forEach((item) => desk.cancelRun(item.id))}>Stop all workers</button> : null}
      {desk.workers.map((item) => {
        const badge = formatVerificationBadge(item.agentRun?.verification);
        return (
          <div className="crew-tray-row" key={item.id}>
            <button type="button" className="crew-tray-worker" onClick={() => setSelected(item.id)}>
              {horse(item)}
              <span className="crew-tray-copy">
                <span className="crew-tray-title">
                  <strong>{item.title}</strong>
                  {badge ? <span className={`verify-badge ${badge.tone}`} title={badge.title}>{badge.label}</span> : null}
                </span>
                <span>{brain(item)}</span>
                <span className={`crew-tray-activity${item.agentRun?.status === "failed" ? " failed" : ""}`}>{crewActivity(item)}</span>
              </span>
            </button>
            {item.status === "needs-input" ? <button type="button" className="tiny crew-tray-answer" aria-label={`Answer ${item.title}`} onClick={() => { setOpen(false); desk.selectSession(item.id); }}>Answer</button> : null}
            {item.agentRun?.status === "interrupted" ? <button type="button" className="tiny" aria-label={`Resume ${item.title}`} onClick={() => desk.resumeAgentRun(item.id)}>Resume</button> : null}
            {workerCanRetry(item) ? <button type="button" className="tiny" aria-label={`Retry ${item.title}`} onClick={() => desk.retryAgentRun(item.id)}>Retry</button> : null}
            {workerCanReassign(item) ? (
              <ReassignMenu
                worker={item}
                onReassign={(candidate) =>
                  desk.reassignAgentRun(item.id, {
                    provider: candidate.provider,
                    model: candidate.model,
                    customBotId: candidate.customBotId,
                  })
                }
              />
            ) : null}
            {crewIsLive(item) ? <button type="button" className="tiny" aria-label={`Stop ${item.title}`} onClick={() => desk.cancelRun(item.id)}>Stop</button> : null}
          </div>
        );
      })}
    </div>
    {worker ? <dialog ref={dialog} className="crew-conversation" aria-label={worker.title} onCancel={() => setSelected(null)} onClick={(event) => { if (event.target === event.currentTarget) setSelected(null); }}>
      <div className="crew-conversation-inner">
        <header><button className="tiny" type="button" onClick={() => setSelected(null)} aria-label="Back to crew">←</button>{horse(worker)}
          <div className="crew-tray-copy"><strong>{worker.title}</strong><span>{brain(worker)}</span></div>
          {worker.status === "needs-input" ? <button type="button" className="tiny crew-tray-answer" onClick={() => { setSelected(null); desk.selectSession(worker.id); }}>Answer</button> : null}
          {crewIsLive(worker) ? <button type="button" className="tiny" onClick={() => desk.cancelRun(worker.id)}>Stop</button> : null}
          {workerRun?.status === "interrupted" ? <button type="button" className="tiny" onClick={() => desk.resumeAgentRun(worker.id)}>Resume</button> : null}
          {workerCanRetry(worker) ? <button type="button" className="tiny" onClick={() => desk.retryAgentRun(worker.id)}>Retry</button> : null}
          {workerCanReassign(worker) ? (
            <ReassignMenu
              worker={worker}
              onReassign={(candidate) =>
                desk.reassignAgentRun(worker.id, {
                  provider: candidate.provider,
                  model: candidate.model,
                  customBotId: candidate.customBotId,
                })
              }
            />
          ) : null}
          <button type="button" className="tiny" onClick={() => { setSelected(null); desk.selectSession(worker.id); }}>Open chat ↗</button>
          <button type="button" className="tiny" aria-label="Close worker preview" onClick={() => setSelected(null)}>×</button>
        </header>
        {workerRun && (workerRoleTag(worker) || workerRun.paths?.length || workerRun.constraints?.length || workerRun.verification || workerRun.status === "failed") ? (
          <div className="crew-modal-meta">
            {workerRoleTag(worker) ? <span className="crew-modal-pill">{workerRoleTag(worker)}</span> : null}
            {(() => {
              const badge = formatVerificationBadge(workerRun.verification);
              return badge ? <span className={`verify-badge ${badge.tone}`} title={badge.title}>{badge.label}</span> : null;
            })()}
            {workerRun.paths?.length ? <span className="crew-modal-field">Paths: {workerRun.paths.join(" · ")}</span> : null}
            {workerRun.constraints?.length ? <span className="crew-modal-field">{workerRun.constraints.join(" · ")}</span> : null}
            {workerRun.status === "failed" ? <span className="crew-modal-error">{workerFailureReason(worker)}</span> : null}
          </div>
        ) : null}
        <CrewConversation key={worker.id} worker={worker} />
        <form onSubmit={(event) => { event.preventDefault(); submitFollowup(); }}>
          <label htmlFor="crew-followup">Follow up with {worker.workerName || worker.title}</label>
          <div className="crew-followup"><textarea id="crew-followup" rows={2} value={draft} placeholder="Give this worker a follow-up…"
            onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); submitFollowup(); } }}
            onChange={(event) => setDrafts((current) => ({ ...current, [worker.id]: event.target.value }))} />
            <button type="submit" disabled={!draft.trim() || draft.trimStart().startsWith("/")}>{crewIsLive(worker) ? "Queue" : "Send"}</button></div>
          {draft.trimStart().startsWith("/") ? <small>Open this worker’s chat to use slash commands.</small> : null}
        </form>
      </div>
    </dialog> : null}
  </section>;
}

function CrewConversation({ worker }: { worker: Session }) {
  const [limit, setLimit] = useState(80);
  const scroll = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => { if (follow.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight; }, [worker.messages]);
  return <div className="crew-conversation-scroll" ref={scroll} onScroll={() => { const el = scroll.current; if (el) follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
    {worker.messages.length > limit ? <button className="tiny" type="button" onClick={() => { follow.current = false; setLimit(limit + 80); }}>Load earlier messages</button> : null}
    {worker.messages.slice(-limit).map((message) => {
      const current = crewIsLive(worker) && worker.messages.at(-1) === message;
      if (message.kind === "tool") {
        const state = message.toolStatus === "failed" ? "failed" : toolIsFinished(message.toolStatus) ? "done" : "running";
        return <article key={message.id} className={`crew-message activity crew-tool-card ${state}`}>
          <span className="crew-message-label">Tool · {state}</span>
          <span className="crew-tool-text">{message.text || (state === "running" && current ? "Working…" : "Tool")}</span>
        </article>;
      }
      if (!current && !message.text && !message.thought) return null;
      return <article key={message.id} className={`crew-message ${message.role}${message.kind ? " activity" : ""}`}>
        <span className="crew-message-label">{message.kind === "thought" ? (current ? "Thinking" : "Thought") : message.role === "user" ? "Brief / follow-up" : message.role === "assistant" ? worker.workerName || "Worker" : "Status"}</span>
        <MessageBody text={message.text || message.thought || "Working…"} vendorSessionId={worker.vendorSessionId} />
      </article>;
    })}
    {!worker.messages.length ? <p className="crew-empty">Waiting for this worker’s first activity.</p> : null}
    {worker.status === "needs-input" ? <p className="crew-empty">This worker needs you. Click Answer or Open chat to respond.</p> : null}
  </div>;
}

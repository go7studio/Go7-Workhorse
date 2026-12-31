import { useEffect, useState } from "react";
import { crewActivity, crewIsLive } from "../lib/crew-tray";
import { effortLabel, modelName } from "../lib/models";
import { permissionCardSubject, workerCanReassign, workerCanRetry } from "../lib/orchestration-ui";
import { statForPath, type ProjectEdit } from "../lib/project-edits";
import { providerById } from "../lib/providers";
import { deskInk, vendorLabel } from "../lib/settings";
import { useStoreSelector, type Store } from "../lib/store";
import { sameActivityPanelDesk, selectActivityPanelDesk } from "../lib/store-select";
import { formatPermissionDetail, permissionActionLabel } from "../lib/tool-labels";
import { formatWorked } from "../lib/turns";
import type { PlanStepStatus, Session } from "../lib/types";
import { groupVendorTasks, vendorTaskElapsedMs, vendorTaskStatusLabel } from "../lib/vendor-tasks";
import { formatVerificationBadge } from "../lib/worker-verify";
import { crewDotKind } from "./ChatRow";
import { HorseStatus } from "./HorseStatus";
import { ReassignMenu } from "./ReassignMenu";

function stepGlyph(status: PlanStepStatus): string {
  if (status === "completed") return "✓";
  if (status === "running") return "●";
  if (status === "failed" || status === "blocked") return "✕";
  if (status === "cancelled") return "–";
  return "○";
}

function workerRoleTag(session: Session): string {
  const role = session.agentRun?.role;
  if (role === "auditor") return "Auditor";
  if (role === "helper") return "Helper";
  return "";
}

function selectChildNeeds(store: Store) {
  const parentId = store.activeSessionId;
  if (!parentId) return 0;
  const children = store.sessions.filter((item) => item.parentId === parentId && !item.archivedAt);
  const childIds = new Set(children.map((item) => item.id));
  const blockedIds = new Set(children.filter((item) => item.status === "needs-input").map((item) => item.id));
  for (const req of store.pending) {
    if (req.kind !== "vendor" && childIds.has(req.sessionId)) blockedIds.add(req.sessionId);
  }
  return blockedIds.size;
}

/** Parent header pill whenever one or more child workers are waiting for input/approval. */
export function ChildNeedsPill({ onOpenActivity }: { onOpenActivity: () => void }) {
  const count = useStoreSelector(selectChildNeeds);
  if (count <= 0) return null;
  return (
    <button
      type="button"
      className="live-pill wait activity-needs-pill"
      title="Review subagents waiting for approval or input"
      onClick={onOpenActivity}
    >
      {count === 1 ? "1 worker needs you" : `${count} workers need you`}
    </button>
  );
}

function selectActivityBadge(store: Store): { count: number; urgent: boolean } {
  const session = store.sessions.find((item) => item.id === store.activeSessionId);
  if (!session) return { count: 0, urgent: false };
  const workers = store.sessions.filter((item) => item.parentId === session.id && !item.archivedAt);
  const workerIds = new Set(workers.map((item) => item.id));
  const pendingCount = store.pending.filter(
    (item) => item.kind !== "vendor" && (item.sessionId === session.id || workerIds.has(item.sessionId)),
  ).length;
  const activeWorkers = workers.filter(crewIsLive).length;
  const blockedWorkers = workers.filter((item) => item.status === "needs-input").length;
  const failedWorkers = workers.filter((item) => !crewIsLive(item) && item.agentRun?.status === "failed").length;
  const activeTasks = (session.vendorTasks ?? []).filter((task) => task.status === "running").length;
  const activeBrowsers = (session.backgroundBrowsers ?? []).filter((item) => item.status === "running").length;
  const activeSchedules = (session.scheduledRuns ?? []).filter(
    (run) => run.status === "pending" || run.status === "queued" || run.status === "running",
  ).length;
  return {
    count: pendingCount + activeWorkers + activeTasks + activeBrowsers + activeSchedules,
    urgent: pendingCount > 0 || blockedWorkers > 0 || failedWorkers > 0,
  };
}

export type ActivityHeaderState = { open: boolean; closing: boolean };

/** The header control is lit only while the drawer is open and not leaving. */
export function activityHeaderLit(state: ActivityHeaderState): boolean {
  return state.open && !state.closing;
}

/**
 * One press of the Activity header.
 * Closed opens and lights. Open puts the light out. Reduced motion removes the drawer on that press.
 * A press during the close animation finishes the close so the drawer cannot stick.
 */
export function pressActivityHeader(state: ActivityHeaderState, reducedMotion: boolean): ActivityHeaderState {
  if (state.closing) return { open: false, closing: false };
  if (state.open) return reducedMotion ? { open: false, closing: false } : { open: true, closing: true };
  return { open: true, closing: false };
}

/** The leave animation ended. The drawer is gone and the light stays out. */
export function finishActivityHeaderClose(state: ActivityHeaderState): ActivityHeaderState {
  if (!state.closing) return state;
  return { open: false, closing: false };
}

function ActivityHeaderFace({
  open,
  count,
  urgent,
  onToggle,
}: {
  open: boolean;
  count: number;
  urgent: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      className={`tiny${open ? " active-kind" : ""}`}
      type="button"
      aria-pressed={open}
      title={open ? "Close activity" : "Open activity"}
      onClick={onToggle}
    >
      Activity
      {count > 0 ? (
        <span className={`activity-btn-badge${urgent ? " urgent" : ""}`}>{count}</span>
      ) : null}
    </button>
  );
}

/** Test helper so `ActivityHeaderButton` remains the single exported React component. */
export function renderActivityHeaderFace(props: {
  open: boolean;
  count: number;
  urgent: boolean;
  onToggle: () => void;
}) {
  return <ActivityHeaderFace {...props} />;
}

export function ActivityHeaderButton({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle: () => void;
}) {
  const { count, urgent } = useStoreSelector(
    selectActivityBadge,
    (a, b) => a.count === b.count && a.urgent === b.urgent,
  );
  return <ActivityHeaderFace open={open} count={count} urgent={urgent} onToggle={onToggle} />;
}

export function ActivityPanel({
  edits,
  stats,
  onOpenFile,
  onClose,
}: {
  edits: ProjectEdit[];
  stats: Record<string, { added: number; deleted: number }>;
  onOpenFile: (edit: ProjectEdit) => void;
  onClose: () => void;
}) {
  const desk = useStoreSelector(selectActivityPanelDesk, sameActivityPanelDesk);
  const [now, setNow] = useState(Date.now());
  const runningTasks = (desk.vendorTasks ?? []).some((task) => task.status === "running");

  useEffect(() => {
    if (!runningTasks) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [runningTasks]);

  if (!desk.sessionId) return null;

  const sessionId = desk.sessionId;
  const workers = desk.workers;
  const approvals = desk.approvals;
  const plan = desk.planRun;
  const groupedTasks = groupVendorTasks(desk.vendorTasks);
  const allVendorTasks = [...groupedTasks.tasks, ...groupedTasks.watchers];
  const browsers = (desk.backgroundBrowsers ?? []).filter((item) => item.status === "running");
  const schedules = (desk.scheduledRuns ?? []).filter(
    (run) => run.status === "pending" || run.status === "queued" || run.status === "running",
  );
  const hasBackground = allVendorTasks.length > 0 || browsers.length > 0 || schedules.length > 0;
  const isEmpty = !approvals.length && !plan?.steps.length && !workers.length && !hasBackground && !edits.length;

  return (
    <div className="activity-panel">
      <header className="activity-head">
        <strong>Activity</strong>
        <button type="button" className="tiny" aria-label="Close activity" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="activity-body">
        {isEmpty ? (
          <p className="activity-empty">No active plan, subagents, background tasks, or file changes.</p>
        ) : null}

        {approvals.length > 0 ? (
          <section className="activity-section" aria-label="Needs approval">
            <div className="activity-section-head">
              <span>Needs approval</span>
              <strong>{approvals.length}</strong>
            </div>
            {approvals.map((req, index) => {
              const target = desk.approvalTargets[index];
              const stock = req.provider !== "custom" ? desk.settings.llms[req.provider] : undefined;
              const label =
                req.provider !== "custom"
                  ? vendorLabel(req.provider, stock)
                  : desk.settings.customBots.find((bot) => bot.id === target?.customBotId)?.name ??
                    providerById(req.provider).name;
              const subject = permissionCardSubject(target, { title: desk.sessionTitle }, label);
              const detail = [formatPermissionDetail(req.detail, req.path), req.preview ?? ""]
                .filter(Boolean)
                .join(" — ");
              return (
                <div key={req.id} className="activity-card urgent">
                  <div className="activity-row">
                    <strong>{subject.who}</strong>
                    {subject.role ? <span className="subagent-role">{subject.role}</span> : null}
                  </div>
                  <p className="activity-meta">Wants to {permissionActionLabel(req.tool)}</p>
                  {detail ? <p className="activity-detail">{detail}</p> : null}
                  <div className="activity-actions">
                    <button type="button" className="tiny deny" onClick={() => desk.answerPermission(req.id, "deny")}>
                      Deny
                    </button>
                    <button type="button" className="tiny" onClick={() => desk.answerPermission(req.id, "once")}>
                      Allow once
                    </button>
                    <button type="button" className="tiny primary" onClick={() => desk.answerPermission(req.id, "session")}>
                      Allow session
                    </button>
                    {req.sessionId !== sessionId ? (
                      <button type="button" className="tiny" onClick={() => desk.selectSession(req.sessionId)}>
                        Open
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </section>
        ) : null}

        {plan && plan.steps.length > 0 ? (
          <section className="activity-section" aria-label="Plan">
            <div className="activity-section-head">
              <span>Plan</span>
              <strong>
                {plan.steps.filter((item) => item.status === "completed").length}/{plan.steps.length} · {plan.status}
              </strong>
            </div>
            <div className="activity-card">
              <p className="activity-detail">{plan.objective}</p>
              <ol className="goal-plan-steps activity-plan-list">
                {plan.steps.map((step) => {
                  const assigned = workers.find(
                    (item) => item.agentRun?.planStepId === step.id || step.assignedSessionId === item.id,
                  );
                  return (
                    <li key={step.id} className={`goal-plan-step ${step.status}`}>
                      <span className="goal-step-mark" aria-hidden="true">{stepGlyph(step.status)}</span>
                      <span className="goal-step-title">{step.title}</span>
                      {assigned ? (
                        <button
                          type="button"
                          className="goal-step-worker"
                          onClick={() => desk.selectSession(assigned.id)}
                        >
                          {assigned.workerName || assigned.title}
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            </div>
          </section>
        ) : null}

        {workers.length > 0 ? (
          <section className="activity-section" aria-label="Crew">
            <div className="activity-section-head">
              <span>Crew</span>
              <strong>{workers.length}</strong>
            </div>
            {workers.map((item) => {
              const live = crewIsLive(item);
              const failed = !live && item.agentRun?.status === "failed";
              const role = workerRoleTag(item);
              const badge = formatVerificationBadge(item.agentRun?.verification);
              const brain = [modelName(item.provider, item.model), effortLabel(item.effort)].filter(Boolean).join(" · ");
              const ink = deskInk(item, desk.settings) || `var(--${item.provider})`;
              return (
                <div key={item.id} className={`activity-card${failed ? " failed" : ""}`}>
                  <div className="activity-row">
                    <HorseStatus kind={crewDotKind(item)} ink={ink} />
                    <strong>{item.title}</strong>
                    {role ? <span className="subagent-role">{role}</span> : null}
                    {badge ? <span className={`verify-badge ${badge.tone}`} title={badge.title}>{badge.label}</span> : null}
                  </div>
                  <p className="activity-meta">{brain}</p>
                  <p className={`activity-detail${failed ? " failed" : ""}`}>{crewActivity(item)}</p>
                  {item.agentRun?.paths?.length ? (
                    <p className="activity-paths">Paths: {item.agentRun.paths.join(" · ")}</p>
                  ) : null}
                  <div className="activity-actions">
                    {item.status === "needs-input" ? (
                      <button
                        type="button"
                        className="tiny crew-tray-answer"
                        onClick={() => desk.selectSession(item.id)}
                      >
                        Answer
                      </button>
                    ) : null}
                    {item.agentRun?.status === "interrupted" ? (
                      <button type="button" className="tiny" onClick={() => desk.resumeAgentRun(item.id)}>
                        Resume
                      </button>
                    ) : null}
                    {workerCanRetry(item) ? (
                      <button type="button" className="tiny" onClick={() => desk.retryAgentRun(item.id)}>
                        Retry
                      </button>
                    ) : null}
                    {workerCanReassign(item) ? (
                      <ReassignMenu
                        worker={item}
                        align="left"
                        onReassign={(candidate) =>
                          desk.reassignAgentRun(item.id, {
                            provider: candidate.provider,
                            model: candidate.model,
                            customBotId: candidate.customBotId,
                          })
                        }
                      />
                    ) : null}
                    {live ? (
                      <button type="button" className="tiny" onClick={() => desk.cancelRun(item.id)}>
                        Stop
                      </button>
                    ) : null}
                    <button type="button" className="tiny" onClick={() => desk.selectSession(item.id)}>
                      Open ↗
                    </button>
                  </div>
                </div>
              );
            })}
          </section>
        ) : null}

        {hasBackground ? (
          <section className="activity-section" aria-label="Background">
            <div className="activity-section-head">
              <span>Background</span>
              <strong>{allVendorTasks.length + browsers.length + schedules.length}</strong>
            </div>
            {allVendorTasks.map((task) => {
              const elapsed = formatWorked(vendorTaskElapsedMs(task, now));
              const status = vendorTaskStatusLabel(task.status);
              return (
                <div key={task.id} className="activity-card">
                  <div className="activity-row">
                    <strong>{task.name}</strong>
                    <span className="activity-meta">
                      {elapsed}
                      {status ? ` · ${status}` : ""}
                    </span>
                  </div>
                  {task.command && task.command !== task.name ? (
                    <p className="activity-paths">{task.command}</p>
                  ) : null}
                  {task.outputTail ? (
                    <p className="activity-paths">{task.outputTail}</p>
                  ) : null}
                  <div className="activity-actions">
                    {task.status === "running" ? (
                      <button
                        type="button"
                        className="tiny"
                        disabled={!desk.taskOwnerActive}
                        title="Stop the current turn and its workers. Only the vendor can confirm a background task has ended."
                        onClick={() => desk.stopVendorTask(sessionId, task.id)}
                      >
                        Stop turn
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="tiny"
                        onClick={() => desk.dismissVendorTask(sessionId, task.id)}
                      >
                        Dismiss
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {browsers.map((browserSession) => (
              <div key={browserSession.id} className="activity-card">
                <div className="activity-row">
                  <strong>{browserSession.name || "Background browser"}</strong>
                </div>
                {browserSession.detail ? (
                  <p className="activity-detail">{browserSession.detail}</p>
                ) : null}
                <div className="activity-actions">
                  <button
                    type="button"
                    className="tiny"
                    onClick={() => void window.workhorse?.backgroundBrowserStop?.(browserSession.id)}
                  >
                    Stop
                  </button>
                </div>
              </div>
            ))}
            {schedules.map((run) => (
              <div key={run.id} className="activity-card">
                <div className="activity-row">
                  <strong>{run.status === "pending" ? new Date(run.dueAt).toLocaleString() : run.status}</strong>
                </div>
                <p className="activity-detail">{run.prompt}</p>
              </div>
            ))}
          </section>
        ) : null}

        {edits.length > 0 ? (
          <section className="activity-section" aria-label="Changes">
            <div className="activity-section-head">
              <span>Changes</span>
              <strong>{edits.length}</strong>
            </div>
            {edits.map((edit) => {
              const diff = statForPath(stats, edit.path);
              return (
                <button
                  key={edit.path}
                  type="button"
                  className="activity-card activity-file-row"
                  onClick={() => onOpenFile(edit)}
                >
                  <div className="activity-row">
                    <strong>{edit.name}</strong>
                    {diff ? (
                      <span className="activity-meta">
                        +{diff.added} / -{diff.deleted}
                      </span>
                    ) : null}
                  </div>
                  {edit.folder ? <span className="activity-paths">{edit.folder}</span> : null}
                </button>
              );
            })}
          </section>
        ) : null}
      </div>
    </div>
  );
}

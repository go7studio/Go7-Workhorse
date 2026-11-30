import { useEffect, useState } from "react";
import { goalCommandForAction, goalDisplayForSession } from "../lib/goal";
import { useStoreSelector } from "../lib/store";
import { sameGoalBarDesk, selectGoalBarDesk } from "../lib/store-select";
import type { PlanStepStatus } from "../lib/types";

function stepMark(status: PlanStepStatus): string {
  if (status === "completed") return "✓";
  if (status === "running") return "●";
  if (status === "failed" || status === "blocked") return "✕";
  if (status === "cancelled") return "–";
  return "○";
}

export function GoalBar() {
  const store = useStoreSelector(selectGoalBarDesk, sameGoalBarDesk);
  const session = store.session;
  const [stepsOpen, setStepsOpen] = useState(false);
  useEffect(() => {
    setStepsOpen(false);
  }, [session?.id]);
  const view = goalDisplayForSession(session);
  const plan = session?.planRun;
  if (!view && !plan) return null;
  const completed = plan?.steps.filter((step) => step.status === "completed").length ?? 0;
  const planLabel = plan ? `Plan ${completed}/${plan.steps.length} · ${plan.status}` : "";
  const title = view?.title ?? plan?.objective ?? "Plan";
  const workers = store.workers;
  const hasSteps = Boolean(plan && plan.steps.length > 0);
  const copy = (
    <div className="goal-bar-copy">
      <strong>
        {view ? `${view.status === "paused" ? "Paused" : "Active"} ${view.mode}${plan ? ` · ${planLabel}` : ""}` : planLabel}
        {hasSteps ? <span className="goal-bar-caret" aria-hidden="true">{stepsOpen ? " ⌄" : " ›"}</span> : null}
      </strong>
      <span title={view?.objective ?? plan?.objective}>{view?.objective ?? plan?.objective}</span>
    </div>
  );
  return (
    <div className={`goal-bar ${view?.status ?? plan?.status ?? "active"}${stepsOpen ? " open" : ""}`} role="region" aria-label={title}>
      <span className="goal-bar-mark" aria-hidden="true" />
      {hasSteps ? (
        <button
          type="button"
          className="goal-bar-toggle"
          aria-expanded={stepsOpen}
          onClick={() => setStepsOpen((value) => !value)}
        >
          {copy}
        </button>
      ) : copy}
      <div className="goal-bar-actions">
        {plan ? (
          <label className="row-meta">
            <input
              type="checkbox"
              checked={Boolean(plan.externalGrant && !plan.externalGrant.consumedAt)}
              onChange={(event) => {
                if (session) store.grantPlanExternalAgents(session.id, event.target.checked);
              }}
            />
            Allow selected harnesses
          </label>
        ) : null}
        {plan && session ? (
          <button className="goal-action quiet" type="button" aria-label="Drop plan" onClick={() => store.dropPlan(session.id)}>
            Drop
          </button>
        ) : null}
        {(view?.actions ?? []).map((action) => (
          <button
            key={action}
            className={action === "clear" ? "goal-action quiet" : "goal-action primary-action"}
            type="button"
            aria-label={action === "clear" ? "Clear goal" : undefined}
            onClick={() => store.send(goalCommandForAction(action, view?.mode))}
          >
            {action === "pause" ? "Pause" : action === "resume" ? "Resume" : "End"}
          </button>
        ))}
      </div>
      {hasSteps && stepsOpen && plan ? (
        <ol className="goal-plan-steps">
          {plan.steps.map((step) => {
            const assigned =
              workers.find((item) => item.planStepId === step.id || step.assignedSessionId === item.id);
            return (
              <li key={step.id} className={`goal-plan-step ${step.status}`}>
                <span className="goal-step-mark" aria-hidden="true">{stepMark(step.status)}</span>
                <span className="goal-step-title">{step.title}</span>
                {assigned ? (
                  <button
                    type="button"
                    className="goal-step-worker"
                    onClick={() => store.selectSession(assigned.id)}
                  >
                    {assigned.workerName || assigned.title}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}
    </div>
  );
}

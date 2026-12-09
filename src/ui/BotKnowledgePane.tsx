import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ORCHESTRATION_TASK_DOMAINS,
  botKnowledgeSnapshot,
} from "../lib/domain-benchmark";
import { activeRouteLoad, savedBotKnowledgeDepth } from "../lib/routing";
import { useStore } from "../lib/store";
import type { ProviderId, RoutingTaskTier, TaskDomain } from "../lib/types";
import { measureRunDraws } from "../lib/usage";
import { botKnowledgeCallableTone, watchVendorStatuses } from "../lib/watch";
import { BotKnowledgeRubricButton, BotKnowledgeRubricSheet, type RubricTarget } from "./BotKnowledgeRubric";
import { FuelRing } from "./FuelRing";
import { InfoTip } from "./InfoTip";

const TIERS: { id: RoutingTaskTier; label: string }[] = [
  { id: "quick", label: "Cheap" },
  { id: "balanced", label: "Balanced" },
  { id: "deep", label: "Expensive" },
];

const DOMAIN_LABEL: Record<TaskDomain, string> = {
  coding: "Coding",
  "computer-use": "Computer use",
  research: "Research",
  "image-generation": "Image generation",
  writing: "Writing",
  visual: "Visual",
  data: "Data",
  general: "General",
};

function rowMotionKey(row: { provider: string; model: string; customBotId?: string }) {
  return `${row.provider}:${row.model}:${row.customBotId ?? ""}`;
}

function plainPoints(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function signedPoints(value: number): string {
  if (value > 0) return `+${plainPoints(value)}`;
  if (value < 0) return `\u2212${plainPoints(Math.abs(value))}`;
  return "0";
}

/** Cost is stored as a positive deduction. Speed and plan keep the sign they add into considerate. */
function tierVariableText(
  points: { quality: number; cost: number; speed: number; plan: number },
  considerate?: number,
): string {
  const cost = points.cost > 0 ? `\u2212${plainPoints(points.cost)}` : points.cost < 0 ? `+${plainPoints(Math.abs(points.cost))}` : "0";
  const parts = [
    `Quality ${plainPoints(points.quality)}`,
    `Cost ${cost}`,
    `Speed ${signedPoints(points.speed)}`,
    `Plan ${signedPoints(points.plan)}`,
  ];
  if (considerate !== undefined) {
    const total = considerate < 0 ? `\u2212${plainPoints(Math.abs(considerate))}` : plainPoints(considerate);
    parts.push(`Considerate ${total}`);
  }
  return parts.join(" \u00b7 ");
}

function ScoreRing({ score, tone }: { score: number; tone: ProviderId }) {
  return (
    <span className="bk-score-ring">
      <FuelRing
        size={PLAN_RING}
        stroke={PLAN_RING_STROKE}
        tone={tone}
        color="#9b87f5"
        value={Math.max(0, Math.min(100, score)) / 100}
        label={String(score)}
        title={`${score} out of 100`}
      />
    </span>
  );
}

/** Usage rings are 104px, 8px stroke, 20px type. 80px keeps that ratio: stroke 6, type 15. */
const PLAN_RING = 80;
const PLAN_RING_STROKE = 6;

function PlanLeftover({
  line,
  visible,
  tone,
  pool,
  status,
  statusTitle,
  statusTone,
}: {
  line: string;
  visible: string;
  tone: ProviderId;
  pool: string;
  status: string;
  statusTitle: string;
  statusTone: "ready" | "warn" | "off";
}) {
  const short = /^(\d+)% left · (5h|week|month|plan)$/.exec(visible);
  const long = /^(\d+)% left of this \w+'s plan overall/.exec(line);
  const leftover = short ? Number(short[1]) : long ? Number(long[1]) : null;
  if (leftover === null) {
    return (
      <span className="bk-plan-ring is-unknown">
        <FuelRing size={PLAN_RING} stroke={PLAN_RING_STROKE} tone={tone} unknown label="?" title={line || "Plan not loaded"} />
        {pool ? <span className="bk-plan-pool">{pool}</span> : null}
        <CallMark label={status} title={statusTitle} tone={statusTone} />
      </span>
    );
  }
  return (
    <span className="bk-plan-ring">
      <FuelRing size={PLAN_RING} stroke={PLAN_RING_STROKE} tone={tone} value={leftover / 100} label={`${leftover}%`} title={line} />
      {pool ? <span className="bk-plan-pool">{pool}</span> : null}
      <CallMark label={status} title={statusTitle} tone={statusTone} />
    </span>
  );
}

function CallMark({ label, title, tone }: { label: string; title: string; tone: "ready" | "warn" | "off" }) {
  return (
    <span className={`bk-call-mark is-${tone}`} title={title}>
      <i aria-hidden="true" />
      {label}
    </span>
  );
}

export function BotKnowledgePane() {
  const store = useStore();
  const [domains, setDomains] = useState<TaskDomain[]>(["coding"]);
  const [rubricTarget, setRubricTarget] = useState<RubricTarget | null>(null);
  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const rowRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const { settings, grokPlan, codexPlan, claudePlan, cursorPlan, geminiPlan, customPlans, usage, watchPermits, watchDayMarks, sessions } =
    store;
  const tier: RoutingTaskTier = savedBotKnowledgeDepth(settings.botKnowledge) ?? "balanced";
  const plans = useMemo(
    () => ({ grok: grokPlan, codex: codexPlan, claude: claudePlan, cursor: cursorPlan, gemini: geminiPlan, custom: customPlans }),
    [grokPlan, codexPlan, claudePlan, cursorPlan, geminiPlan, customPlans],
  );
  const statuses = useMemo(
    () => watchVendorStatuses({ settings, usage, plans, permits: watchPermits, dayMarks: watchDayMarks }),
    [settings, usage, plans, watchPermits, watchDayMarks],
  );
  const loadKey = JSON.stringify(activeRouteLoad(sessions));
  const drawsKey = useMemo(() => JSON.stringify(measureRunDraws(usage, sessions)), [usage, sessions]);
  const snapshot = useMemo(
    () =>
      botKnowledgeSnapshot({
        settings,
        routing: settings.routing,
        statuses,
        plans,
        domain: domains[0] ?? "coding",
        domains,
        tier,
        usage,
        permits: watchPermits,
        activeLoad: JSON.parse(loadKey) as Record<string, number>,
        draws: JSON.parse(drawsKey) as ReturnType<typeof measureRunDraws>,
      }),
    [settings, statuses, plans, domains, tier, usage, watchPermits, loadKey, drawsKey],
  );
  useEffect(() => {
    const open = (event: Event) => {
      const label = String((event as CustomEvent<string>).detail ?? "").trim().toLowerCase();
      if (!label) return;
      const row = snapshot.models.find((item) => item.label.toLowerCase() === label);
      if (!row) return;
      setRubricTarget({
        provider: row.provider,
        model: row.model,
        customBotId: row.customBotId,
        label: row.label,
      });
    };
    window.addEventListener("workhorse-open-rubric", open);
    return () => window.removeEventListener("workhorse-open-rubric", open);
  }, [snapshot.models]);
  const motionKey = `${domains.join(",")}:${tier}:${snapshot.models.map((row) => rowMotionKey(row)).join("|")}`;

  useLayoutEffect(() => {
    const tbody = tbodyRef.current;
    if (!tbody) return;
    const ease = getComputedStyle(document.documentElement).getPropertyValue("--ease").trim() || "ease";
    const rows = tbody.querySelectorAll<HTMLTableRowElement>("tr[data-row-key]");
    for (const row of rows) {
      const key = row.dataset.rowKey;
      if (!key) continue;
      const next = row.getBoundingClientRect();
      const prev = rowRectsRef.current.get(key);
      if (prev) {
        const dy = prev.top - next.top;
        if (Math.abs(dy) > 0.5) {
          row.animate([{ transform: `translateY(${dy}px)` }, { transform: "translateY(0)" }], {
            duration: 200,
            easing: ease,
            fill: "both",
          });
        }
      }
      rowRectsRef.current.set(key, next);
    }
  }, [motionKey]);

  const toggleDomain = (id: TaskDomain) => {
    setDomains((current) => {
      if (current.includes(id)) {
        if (current.length === 1) return current;
        return current.filter((item) => item !== id);
      }
      const order = ORCHESTRATION_TASK_DOMAINS as readonly TaskDomain[];
      return [...current, id].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    });
  };

  return (
    <div className="settings-pane bot-knowledge-pane">
      <header className="settings-pane-head">
        <div className="bk-title-row">
          <h2>Bot knowledge</h2>
          <InfoTip
            label="What is Bot knowledge?"
            text="Orchestrate uses this screen to choose which bots it can elect. The pink ring on the left is the rating, out of 100. The ring on the right is how much of the plan is left. Scores are pulled from LMArena. Where LMArena has no score, the desk table or a family prior fills in."
          />
        </div>
      </header>
      <div className="settings-group bk-filters">
        <div className="bk-filter-bar">
          <div className="bk-filter-col">
            <span className="bk-filter-label-row">
              <span className="bk-filter-label">Categories</span>
              <InfoTip
                label="Categories"
                text="Which kinds of work this list is scored for. Pick one or more. A spawn still uses the one category read from the prompt."
              />
            </span>
            <span className="agent-chips bk-domain-chips" role="group" aria-label="Categories">
              {ORCHESTRATION_TASK_DOMAINS.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`agent-chip${domains.includes(id) ? " on" : ""}`}
                  aria-pressed={domains.includes(id)}
                  onClick={() => toggleDomain(id)}
                >
                  {DOMAIN_LABEL[id]}
                </button>
              ))}
            </span>
          </div>
          <div className="bk-filter-col bk-filter-depth">
            <span className="bk-filter-label-row">
              <span className="bk-filter-label">Depth</span>
              <InfoTip
                label="Depth"
                text="This is the depth Orchestrate uses. The numbers on each card are this setting's variables: quality, cost, speed, and plan. Cheap takes a fast, cheaper bot. Balanced weighs the score and the cost together. Expensive holds out for a high score."
              />
            </span>
            <label className="bk-tier-slider">
              <input
                type="range"
                min={0}
                max={2}
                step={1}
                value={TIERS.findIndex((item) => item.id === tier)}
                aria-label="Depth"
                aria-valuetext={TIERS.find((item) => item.id === tier)?.label}
                onChange={(event) => store.saveBotKnowledgeDepth(TIERS[Number(event.target.value)]?.id ?? "balanced")}
              />
              <span className="bk-tier-marks">
                {TIERS.map((item) => (
                  <span key={item.id} className={item.id === tier ? "on" : ""}>
                    {item.label}
                  </span>
                ))}
              </span>
            </label>
          </div>
        </div>
      </div>
      <div className="bk-board">
        <table className="bot-knowledge-table">
          <thead>
            <tr>
              <th>Model</th>
              <th>Score</th>
              <th>Callable</th>
              <th>Plan leftover</th>
            </tr>
          </thead>
          <tbody ref={tbodyRef}>
            {snapshot.models.map((row) => {
              const key = rowMotionKey(row);
              const pool = row.loginLabel ?? "";
              const callableLabel = row.callableLabel ?? (row.callable ? "Ready" : "Off");
              const callableDetail = row.callableDetail || callableLabel;
              const callableTone = botKnowledgeCallableTone(callableLabel);
              const underBar = (row.skip ?? "").startsWith("under the ");
              return (
                <tr key={key} data-row-key={key} className={underBar ? "below-bar" : "meets-bar"}>
                  <td className="bk-name">
                    <span className="bk-model-label">{row.label}</span>
                    {row.tierPoints ? <span className="bk-tier-vars">{tierVariableText(row.tierPoints, row.considerate)}</span> : null}
                    {underBar ? <span className="bk-under-bar">Under the bar</span> : null}
                    {domains.length > 1 ? (
                      <span className="bk-row-domains" aria-label={`Domains: ${domains.map((id) => DOMAIN_LABEL[id]).join(", ")}`}>
                        {domains.map((id) => (
                          <span key={id} className="bk-domain-tag">
                            {DOMAIN_LABEL[id]}
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </td>
                  <td className="bk-score-cell">
                    <ScoreRing score={row.score} tone={row.provider} />
                  </td>
                  <td className="bk-row-actions">
                    <BotKnowledgeRubricButton
                      label={row.label}
                      onOpen={() =>
                        setRubricTarget({
                          provider: row.provider,
                          model: row.model,
                          customBotId: row.customBotId,
                          label: row.label,
                        })
                      }
                    />
                  </td>
                  <td className="bk-plan" aria-label={row.planLine}>
                    <PlanLeftover
                      line={row.planLine}
                      visible={row.planVisibleLine ?? ""}
                      tone={row.provider}
                      pool={pool}
                      status={callableLabel}
                      statusTitle={callableDetail}
                      statusTone={callableTone}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {snapshot.models.length === 0 ? <p className="bk-empty">No models on this desk.</p> : null}
        {rubricTarget ? (
          <BotKnowledgeRubricSheet
            target={rubricTarget}
            settings={store.settings}
            onClose={() => setRubricTarget(null)}
            onSave={(key, rubric) => store.saveBotKnowledgeRubric(key, rubric)}
            onReset={(key) => store.saveBotKnowledgeRubric(key, null)}
          />
        ) : null}
      </div>
    </div>
  );
}

import { STRICT_SCALE_NOTE } from "./bot-scores";
import { priceLabel, runCostLabel } from "./model-prices";
import { botKnowledgePoolLabel, botKnowledgeSnapshot, orchestrationKnowledgeBrief, ORCHESTRATION_TASK_DOMAINS, planLineFor } from "./domain-benchmark";
import {
  activeRouteLoad,
  orchestrationTierNote,
  rankRoutingCandidates,
  savedBotKnowledgeDepth,
  routingCandidatesForDesk,
  routingPoolKey,
  withRunDraws,
  type RankedRoutingCandidate,
  type RoutingCandidate,
  type RoutingRequest,
} from "./routing";
import { inferTaskDomain } from "./task-domain";
import type { ModelInputCapabilities, ProviderId, RoutingTaskTier, Session, Settings, TaskDomain } from "./types";
import type { RunDraws } from "./usage";
import type { WatchPlans, WatchVendorStatus } from "./watch";

/**
 * workhorse_find_bots: the desk's own search for who should take a task.
 *
 * An orchestrator hands over the task (and, if it knows better, the domain,
 * tier, inputs and how many workers it wants). It gets back the rows the desk
 * would pick, in order, each with its score, where that score came from, and
 * its plan terms, plus a squad spread over pools the way real spawns spread.
 * Nothing here spawns, reserves, or records usage.
 */

export const FIND_BOTS_MAX_SQUAD = 8;
const FIND_BOTS_MAX_PICKS = 8;

/**
 * What a head must never name comes first, then an older model that gives
 * way, then a model under the bar. The list is capped, and a longer catalog
 * was pushing "Grok Bot never takes desk work" off the end.
 */
function notPickedRank(row: { callable: boolean; supersededBy?: string }): number {
  if (!row.callable) return 0;
  if (row.supersededBy) return 1;
  return 2;
}
const TASK_CHARS = 4000;

export type FindBotsInput = {
  task?: string;
  domain?: string;
  tier?: string;
  squad?: number;
  exclude?: string[];
  needs?: Partial<Pick<ModelInputCapabilities, "images" | "documents" | "audio" | "video">>;
};

export type FindBotsPick = {
  /** Pass these two on workhorse_spawn_agent to keep this pick. */
  provider: ProviderId;
  model: string;
  /** A custom bot's name on this desk. */
  bot?: string;
  /** Custom bot slot id when provider is "custom". */
  customBotId?: string;
  label: string;
  /** Which pool this row spends: "Claude", "Cursor · API", "Cursor · Composer". */
  pool: string;
  /** The thinking level this pick would run at. */
  effort: string | null;
  fit: string;
  /** The domain score, out of 100: its board mixed with the Agent Arena, or the owner's rubric. */
  score: number;
  source: string;
  /** Agent Arena, out of 100, when that arena rates this model. */
  agentic?: number;
  /** This pool's plan overall: leftover, reset, pace. Never one spawn. */
  plan: string;
  why: string[];
  /** What a typical run on this desk costs at the model's list price, and that price. */
  cost: string;
  /** The same run cost alone: "$1.84", "7¢". */
  runCost: string;
  /** How fast it runs here, or its family's rating until this desk has timed it. */
  speed: string;
  /** The number the desk orders picks by. */
  considerate: number;
};

export type FindBotsResult = {
  domain: TaskDomain;
  tier: RoutingTaskTier;
  /** What this tier weighs: the bar, the quality cap, cost, speed and plan terms. */
  weighs: string;
  bar: number;
  scores: string;
  picks: FindBotsPick[];
  squad: FindBotsPick[];
  notPicked: Array<{ label: string; pool: string; reason: string }>;
  howToUse: string;
};

export type FindBotsDesk = {
  settings: Settings;
  statuses: WatchVendorStatus[];
  plans: WatchPlans;
  sessions: ReadonlyArray<Pick<Session, "provider" | "model" | "customBotId" | "agentRun">>;
  /** Routes handed out in the last few seconds (see activeRouteLoad). */
  recent?: ReadonlyArray<{ key: string; at: number }>;
  now?: number;
  /** Narrow the desk first, e.g. to the calling chat's Orchestrate list. */
  narrow?: (candidates: RoutingCandidate[]) => RoutingCandidate[];
  /** What each model's finished runs took on this desk (see measureRunDraws). */
  draws?: RunDraws;
};

function isDomain(value: unknown): value is TaskDomain {
  return typeof value === "string" && (ORCHESTRATION_TASK_DOMAINS as readonly string[]).includes(value);
}

function isTier(value: unknown): value is RoutingTaskTier {
  return value === "quick" || value === "balanced" || value === "deep";
}

/** An explicit tier wins. Otherwise the saved depth, or Balanced, which is what the slider shows. */
function tierOrSaved(explicit: unknown, botKnowledge: { depth?: unknown } | null | undefined): RoutingTaskTier {
  if (isTier(explicit)) return explicit;
  return savedBotKnowledgeDepth(botKnowledge) ?? "balanced";
}

function requirementsOf(needs: FindBotsInput["needs"]): Partial<ModelInputCapabilities> | undefined {
  if (!needs || typeof needs !== "object") return undefined;
  const out: Partial<ModelInputCapabilities> = {};
  for (const key of ["images", "documents", "audio", "video"] as const) {
    if (needs[key] === true) out[key] = true;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function findBots(input: FindBotsInput, desk: FindBotsDesk): FindBotsResult {
  const task = typeof input.task === "string" ? input.task.trim().slice(0, TASK_CHARS) : "";
  const domain = isDomain(input.domain) ? input.domain : inferTaskDomain(task);
  const tier = tierOrSaved(input.tier, desk.settings.botKnowledge);
  const wanted = typeof input.squad === "number" && Number.isFinite(input.squad) ? Math.round(input.squad) : 1;
  const squadSize = Math.min(FIND_BOTS_MAX_SQUAD, Math.max(1, wanted));
  const exclude = Array.isArray(input.exclude)
    ? input.exclude.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).slice(0, 20)
    : [];
  const requirements = requirementsOf(input.needs);
  const now = desk.now ?? Date.now();
  const all = withRunDraws(routingCandidatesForDesk(desk.settings, desk.statuses, desk.plans), desk.draws);
  const candidates = desk.narrow ? desk.narrow(all) : all;
  const baseLoad = activeRouteLoad(desk.sessions, desk.recent ?? [], now);
  const request: RoutingRequest = {
    prompt: task,
    taskDomain: domain,
    tier,
    role: "worker",
    useOrchestrationBenchmark: true,
    now,
    ...(desk.draws?.typical ? { typicalRun: desk.draws.typical } : {}),
    ...(exclude.length ? { exclude } : {}),
    ...(requirements ? { requirements } : {}),
  };
  const pickOf = (row: RankedRoutingCandidate): FindBotsPick => {
    const terms = row.orchestration!;
    const bot = row.provider === "custom" ? desk.settings.customBots.find((item) => item.id === row.customBotId)?.name : undefined;
    return {
      provider: row.provider,
      model: row.model,
      ...(bot ? { bot } : {}),
      ...(row.customBotId ? { customBotId: row.customBotId } : {}),
      label: row.label,
      pool: botKnowledgePoolLabel(row.provider, row.model, bot),
      effort: terms.effort,
      fit: `${terms.domain} ${terms.fit.score}/100`,
      score: terms.fit.score,
      source: terms.fit.source,
      ...(terms.agentic ? { agentic: terms.agentic.score } : {}),
      plan: planLineFor(row, now, terms.plan),
      cost: `${runCostLabel(terms.cost.perRun)} a typical run (${terms.cost.published ? priceLabel(terms.cost) : terms.cost.source})`,
      runCost: runCostLabel(terms.cost.perRun),
      speed: terms.speed.label,
      why: terms.why,
      considerate: terms.considerate,
    };
  };
  const ranked = rankRoutingCandidates(candidates, { ...request, activeLoad: baseLoad }, desk.settings.routing, desk.settings.botKnowledge);
  // The squad is picked the way a wave of real spawns is routed: after each
  // pick its pool carries one more worker, so the next pick sees it as busier.
  const squad: FindBotsPick[] = [];
  const load = { ...baseLoad };
  for (let index = 0; index < squadSize; index += 1) {
    const next = index === 0
      ? ranked[0]
      : rankRoutingCandidates(candidates, { ...request, activeLoad: load }, desk.settings.routing, desk.settings.botKnowledge)[0];
    if (!next) break;
    squad.push(pickOf(next));
    const key = routingPoolKey(next);
    load[key] = (load[key] ?? 0) + 1;
  }
  const snapshot = botKnowledgeSnapshot({
    settings: desk.settings,
    routing: desk.settings.routing,
    statuses: desk.statuses,
    plans: desk.plans,
    domain,
    tier,
    prompt: task,
    role: "worker",
    now,
    activeLoad: baseLoad,
    exclude,
    ...(requirements ? { requirements } : {}),
    candidates,
    ...(desk.draws ? { draws: desk.draws } : {}),
  });
  const scores = snapshot.scores
    ? `${snapshot.scores.source} (${snapshot.scores.license})${snapshot.scores.newestPublished ? `, published ${snapshot.scores.newestPublished}` : ""}; rows without a public score use the desk table. ${STRICT_SCALE_NOTE}`
    : `the desk's own table (no public leaderboard loaded yet). ${STRICT_SCALE_NOTE}`;
  return {
    domain,
    tier,
    weighs: orchestrationTierNote(tier),
    bar: snapshot.bar,
    scores,
    picks: ranked.slice(0, FIND_BOTS_MAX_PICKS).map(pickOf),
    squad,
    notPicked: snapshot.models
      .filter((row) => !row.clearsBar)
      .sort((a, b) => notPickedRank(a) - notPickedRank(b))
      .slice(0, 12)
      .map((row) => ({ label: row.label, pool: row.loginLabel, reason: row.skip ?? `${row.score}/100` })),
    howToUse:
      squad.length > 0
        ? "Spawn one worker per squad row with workhorse_spawn_agent, passing that row's provider and model with the slice's prompt. A named row that clears the bar is kept. Leave provider and model unset to let the desk pick by the same terms. Plan terms describe each pool overall, never one spawn."
        : "No bot on this desk can take this right now. Say so rather than spawning.",
  };
}

/** The kinds of work the plain bot list ranks, in the order a head most often staffs them. */
const DIGEST_DOMAINS: readonly TaskDomain[] = ["coding", "writing", "data", "general", "visual"];
const DIGEST_PICKS = 3;

/**
 * Who the desk would pick for each kind of work, best first, with each pick's
 * score and what a typical run costs: the lines the plain bot list carries on
 * an Orchestrate or Mission chat. A MiniMax head read workhorse_list_bots on
 * every live run and never called workhorse_find_bots, so it staffed from
 * names and leftover alone. The list now carries the ranking a spawn uses.
 */
export function findBotsDigest(desk: FindBotsDesk, tier: RoutingTaskTier = "balanced"): string[] {
  const lines: string[] = [];
  for (const domain of DIGEST_DOMAINS) {
    const picks = findBots({ domain, tier, squad: 1 }, desk).picks.slice(0, DIGEST_PICKS);
    if (picks.length === 0) continue;
    lines.push(`- ${domain}: ${picks.map((pick) => `${pick.label} (${pick.pool}) ${pick.score}/100, ${pick.runCost} a run`).join("; ")}`);
  }
  if (lines.length === 0) return [];
  return [
    `Who the desk would pick at ${tier}, best first, with each one's score out of 100 and what a typical run costs. workhorse_find_bots ranks any slice at any tier:`,
    ...lines,
  ];
}

/** One row of Settings → Bot knowledge, with the usage weight orchestration takes off. */
export type BotKnowledgeAgentRow = {
  provider: ProviderId;
  model: string;
  customBotId?: string;
  label: string;
  /** Which pool this row spends: "Claude", "Cursor · API", "Cursor · Composer". */
  pool: string;
  score: number;
  source: string;
  callable: boolean;
  clearsBar: boolean;
  rank?: number;
  considerate?: number;
  /** This depth's quality, cost (a deduction), speed, and plan. */
  tierPoints?: { quality: number; cost: number; speed: number; plan: number };
  runCost?: string;
  speed?: string;
  planLine: string;
  planVisibleLine: string;
  planTerms?: string;
  /** Points this week or month already used takes off, before the tier's plan weight. */
  usagePoints: number;
  /** Points the 5h window already used takes off, before the tier's plan weight. */
  shortUsagePoints: number;
  skip?: string;
  why: string[];
};

/**
 * workhorse_bot_knowledge: the Bot knowledge screen, for any agent.
 * Same ranking an Orchestrate head is briefed with, plus the usage weight on
 * every metered plan. Nothing here spawns, reserves, or returns a key or URL.
 */
export type BotKnowledgeAgentView = {
  domain: TaskDomain;
  domains?: TaskDomain[];
  tier: RoutingTaskTier;
  bar: number;
  /** What this tier weighs, including a full week, month, and 5h window. */
  weighs: string;
  /** The same text an orchestrating head is given for this ask. */
  brief: string;
  models: BotKnowledgeAgentRow[];
};

export function botKnowledgeForAgents(
  input: { task?: string; domain?: string; domains?: string[]; tier?: string },
  desk: FindBotsDesk,
): BotKnowledgeAgentView {
  const task = typeof input.task === "string" ? input.task.trim().slice(0, TASK_CHARS) : "";
  const named = Array.isArray(input.domains) ? [...new Set(input.domains.filter(isDomain))] : [];
  const domain = isDomain(input.domain) ? input.domain : named[0] ?? (task ? inferTaskDomain(task) : "coding");
  const domains = named.length > 0 ? [...new Set([domain, ...named])] : undefined;
  const tier = tierOrSaved(input.tier, desk.settings.botKnowledge);
  const now = desk.now ?? Date.now();
  const all = withRunDraws(routingCandidatesForDesk(desk.settings, desk.statuses, desk.plans), desk.draws);
  const candidates = desk.narrow ? desk.narrow(all) : all;
  const snapshot = botKnowledgeSnapshot({
    settings: desk.settings,
    routing: desk.settings.routing,
    statuses: desk.statuses,
    plans: desk.plans,
    domain,
    ...(domains && domains.length > 1 ? { domains } : {}),
    tier,
    prompt: task,
    role: "worker",
    now,
    activeLoad: activeRouteLoad(desk.sessions, desk.recent ?? [], now),
    candidates,
    ...(desk.draws ? { draws: desk.draws } : {}),
  });
  return {
    domain: snapshot.domain,
    ...(snapshot.domains ? { domains: snapshot.domains } : {}),
    tier: snapshot.tier,
    bar: snapshot.bar,
    weighs: orchestrationTierNote(snapshot.tier),
    brief: orchestrationKnowledgeBrief(snapshot),
    models: snapshot.models.map((row) => ({
      provider: row.provider,
      model: row.model,
      ...(row.customBotId ? { customBotId: row.customBotId } : {}),
      label: row.label,
      pool: row.loginLabel,
      score: row.score,
      source: row.source,
      callable: row.callable,
      clearsBar: row.clearsBar,
      ...(row.rank !== undefined ? { rank: row.rank } : {}),
      ...(row.considerate !== undefined ? { considerate: row.considerate } : {}),
      ...(row.tierPoints ? { tierPoints: row.tierPoints } : {}),
      ...(row.runCost ? { runCost: row.runCost } : {}),
      ...(row.speed ? { speed: row.speed } : {}),
      planLine: row.planLine,
      planVisibleLine: row.planVisibleLine,
      ...(row.planTerms ? { planTerms: row.planTerms } : {}),
      usagePoints: row.usagePoints ?? 0,
      shortUsagePoints: row.shortUsagePoints ?? 0,
      ...(row.skip ? { skip: row.skip } : {}),
      why: row.why,
    })),
  };
}

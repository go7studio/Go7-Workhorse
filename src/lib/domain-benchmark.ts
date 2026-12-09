import {
  MANUAL_RUBRIC_SOURCE,
  resolveDomainBenchmarkScore,
  type BotKnowledgeSettings,
} from "./bot-knowledge-rubric";
import { botScoresSummary, STRICT_SCALE_NOTE, type BotScoresSummary } from "./bot-scores";
import { cursorWatchKeyLabel, cursorWatchLane } from "./cursor-lane";
import {
  domainIntelligenceBar,
  FAMILY_ROUTING_PRIOR_SOURCE,
} from "./domain-benchmark-catalog";
import { publishedAgenticScore, resolveDomainScore, type DomainScoreOrigin, type ResolvedDomainScore } from "./domain-score";
import { providerById } from "./providers";
import {
  effortForRoutingTier,
  orchestrationTierNote,
  planUsageDeduction,
  rankRoutingCandidates,
  routingCandidatesForDesk,
  routingPoolKey,
  routingProfileForModel,
  routingResetMs,
  routingSkipReason,
  savedBotKnowledgeDepth,
  shortUsageDeduction,
  tierVariablesForCandidate,
  weeklyDrawState,
  PLAN_USAGE_POINTS,
  SHORT_USAGE_POINTS,
  withRunDraws,
  type OrchestrationTerms,
  type RankedRoutingCandidate,
  type RoutingCandidate,
  type RoutingJobRole,
  type RoutingRequest,
  type RoutingSkipReason,
} from "./routing";
import { runCostLabel } from "./model-prices";
import { inferTaskDomain } from "./task-domain";
import type {
  ModelInputCapabilities,
  ProviderId,
  RoutingSettings,
  RoutingTaskTier,
  Settings,
  StoredRoutingProfile,
  TaskDomain,
  UsageEvent,
  WatchPermits,
} from "./types";
import { leftoverForCard, type RunDraws } from "./usage";
import {
  botKnowledgeCallableCaption,
  botKnowledgeCallableDetail,
  deskCallCatalog,
  deskCallRowForCatalogModel,
  deskRowForKey,
  formatPlanLine,
  formatPlanLineVisible,
  type WatchPlans,
  type WatchVendorStatus,
} from "./watch";
import { DEFAULT_SPENT_PERCENT } from "./watch-defaults";

export { domainIntelligenceBar, FAMILY_ROUTING_PRIOR_SOURCE };

/** Domains orchestration reads. Image generation is separate from visual understanding. */
export const ORCHESTRATION_TASK_DOMAINS = [
  "coding",
  "computer-use",
  "research",
  "image-generation",
  "writing",
  "visual",
  "data",
  "general",
] as const satisfies readonly TaskDomain[];

export type OrchestrationTaskDomain = (typeof ORCHESTRATION_TASK_DOMAINS)[number];

export type BotKnowledgeModelRow = {
  provider: ProviderId;
  model: string;
  customBotId?: string;
  label: string;
  /** Domain score, 1–10. */
  score: number;
  source: string;
  origin: DomainScoreOrigin;
  /** Agent Arena score, 1–10, when that arena rates this model. */
  agentic?: number;
  /** Routing would consider this row at all. */
  callable: boolean;
  /** In the pick order: clears the bar, and no newer generation on its plan stands in for it. */
  clearsBar: boolean;
  /** The newer model of this line, on the same plan, that takes this row's work. */
  supersededBy?: string;
  /** Place in the order an Orchestrate spawn would pick, from 1. */
  rank?: number;
  /** The number that order is sorted by. */
  considerate?: number;
  /**
   * This depth's variables. Cost is a positive deduction (the card shows it
   * as a minus). Speed and plan are the signed terms added into considerate.
   */
  tierPoints?: { quality: number; cost: number; speed: number; plan: number };
  /** What a typical run on this desk costs at the model's list price: "$0.42". */
  runCost?: string;
  /** The price is the model's own published one, not its family tier's. */
  priced?: boolean;
  /** "56 tok/s here" when this desk has timed its runs, else the family's rating. */
  speed?: string;
  /** This pool's plan, overall: leftover, reset, pace. Never one spawn. */
  planLine: string;
  why: string[];
  /** Why routing would not call this row. */
  skip?: string;
  /** Which vendor pool this row reads (Codex, Cursor · API, …). */
  loginLabel: string;
  callableLabel: string;
  /** Full sentence for the status mark. The label itself stays one or two words. */
  callableDetail: string;
  /** Selected task domains shown on this row (Bot knowledge multi-select). */
  rowDomains?: TaskDomain[];
  /** Short plan line for Settings (left · month/week/5h). */
  planVisibleLine: string;
  /** Time to reset, pace, usage weight, a tight 5h window and workers already on the pool, for a head's brief. */
  planTerms?: string;
  /** Points this week or month already used takes off, before the tier's plan weight. */
  usagePoints?: number;
  /** Points the 5h window already used takes off, before the tier's plan weight. */
  shortUsagePoints?: number;
};

export type BotKnowledgeSnapshot = {
  domain: TaskDomain;
  /** Domains in play when the Settings pane scores across more than one. */
  domains?: TaskDomain[];
  tier: RoutingTaskTier;
  /** The bar this domain and tier ask for, after it is capped at the best callable row. */
  bar: number;
  models: BotKnowledgeModelRow[];
  /** The public score table in use, or null when only the desk table answers. */
  scores: BotScoresSummary | null;
};

const DOMAIN_SHORT: Record<TaskDomain, string> = {
  coding: "Coding",
  "computer-use": "Computer",
  research: "Research",
  "image-generation": "Image",
  writing: "Writing",
  visual: "Visual",
  data: "Data",
  general: "General",
};

/** Plain source line for Settings → Bot knowledge. Orchestration keeps the detailed string. */
export function botKnowledgeDisplaySource(source: string): string {
  const trimmed = source.trim();
  if (!trimmed || trimmed === MANUAL_RUBRIC_SOURCE) return trimmed;
  const multiPart = /^(\S+(?: \S+)?) (\d+\/100) \((.+)\)$/;
  if (trimmed.includes(" · ") && multiPart.test(trimmed.split(" · ")[0] ?? "")) {
    return trimmed
      .split(" · ")
      .map((part) => {
        const match = multiPart.exec(part.trim());
        if (!match) return part;
        return `${match[1]} ${match[2]} (${botKnowledgeDisplaySource(match[3])})`;
      })
      .join(" · ");
  }
  if (/Desk table \(hand-kept\)/i.test(trimmed)) return "Pulled from desk table";
  if (/LMArena|lmarena/i.test(trimmed)) return "Pulled from LMArena";
  if (trimmed.includes(FAMILY_ROUTING_PRIOR_SOURCE) || /family prior/i.test(trimmed)) return "Pulled from family prior";
  return trimmed;
}

function normalizeBotKnowledgeDomains(domain: TaskDomain, domains?: TaskDomain[]): TaskDomain[] {
  const picked = domains?.filter((item) => ORCHESTRATION_TASK_DOMAINS.includes(item as OrchestrationTaskDomain)) ?? [];
  if (picked.length > 0) return [...new Set(picked)];
  return [domain];
}

function scoreBundleForDomains(
  provider: ProviderId,
  model: string,
  domains: TaskDomain[],
  routingOverride: StoredRoutingProfile | undefined,
  botKnowledge: BotKnowledgeSettings | undefined,
  customBotId: string | undefined,
  effort?: string | null,
): { score: number; source: string; origin: DomainScoreOrigin } {
  if (domains.length === 1) {
    const manual = resolveDomainBenchmarkScore({
      provider,
      model,
      domain: domains[0],
      routingOverride,
      botKnowledge,
      customBotId,
    });
    const family = routingProfileForModel(provider, model, routingOverride).intelligence;
    const published = resolveDomainScore(provider, model, domains[0], family, effort);
    if (manual.source === MANUAL_RUBRIC_SOURCE) {
      return { score: manual.score, source: manual.source, origin: "desk-table" };
    }
    return published;
  }
  const parts = domains.map((item) =>
    scoreBundleForDomains(provider, model, [item], routingOverride, botKnowledge, customBotId, effort),
  );
  const rawAverage = parts.reduce((sum, item) => sum + item.score, 0) / parts.length;
  const score = Math.min(100, Math.max(0, Math.round(rawAverage)));
  const source = parts.map((item, index) => `${DOMAIN_SHORT[domains[index]]} ${item.score}/100 (${item.source})`).join(" · ");
  const origin = parts.some((item) => item.origin === "public") ? "public" : parts[0].origin;
  return { score, source, origin };
}

export function botKnowledgePoolLabel(provider: ProviderId, model: string, customBotName?: string): string {
  if (provider === "custom") return customBotName?.trim() || "Custom";
  if (provider === "cursor") return cursorWatchKeyLabel(cursorWatchLane(model));
  return providerById(provider).name;
}

export function domainBenchmarkScore(
  provider: ProviderId,
  model: string,
  domain: TaskDomain,
  routingOverride?: StoredRoutingProfile,
  botKnowledge?: BotKnowledgeSettings,
  customBotId?: string,
  effort?: string | null,
): ResolvedDomainScore {
  const family = routingProfileForModel(provider, model, routingOverride).intelligence;
  const manual = resolveDomainBenchmarkScore({
    provider,
    model,
    domain,
    routingOverride,
    botKnowledge,
    customBotId,
  });
  if (manual.source === MANUAL_RUBRIC_SOURCE) {
    return { score: manual.score, source: manual.source, origin: "desk-table" };
  }
  return resolveDomainScore(provider, model, domain, family, effort);
}

function planFieldsForModel(
  input: {
    settings: Settings;
    plans: WatchPlans;
    usage: UsageEvent[];
    permits: WatchPermits;
    spentPercent: number;
    now: number;
  },
  row: Pick<RoutingCandidate, "provider" | "model" | "customBotId">,
  catalog: ReturnType<typeof deskCallCatalog>,
  customBotName?: string,
): Pick<BotKnowledgeModelRow, "loginLabel" | "callable" | "callableLabel" | "callableDetail" | "planLine" | "planVisibleLine"> {
  const call = deskCallRowForCatalogModel(catalog, {
    provider: row.provider,
    model: row.model,
    customBotId: row.customBotId,
  });
  const loginLabel = call?.name ?? botKnowledgePoolLabel(row.provider, row.model, customBotName);
  const vendorPlan = call ? leftoverForCard(deskRowForKey(call.id, input.settings), input.plans) : undefined;
  return {
    loginLabel,
    callable: Boolean(call?.canCall),
    callableLabel: call ? botKnowledgeCallableCaption(call) : "Off",
    callableDetail: call ? botKnowledgeCallableDetail(call) : "Orchestrate will not elect this model.",
    planLine: call ? formatPlanLine(call) : "plan leftover not loaded yet",
    planVisibleLine: call ? formatPlanLineVisible(call, vendorPlan, input.spentPercent, input.now ?? Date.now()) : "plan not loaded",
  };
}

export function orchestrationDomainForPrompt(
  prompt: string,
  attachments: Parameters<typeof inferTaskDomain>[1] = [],
): TaskDomain {
  return inferTaskDomain(prompt, attachments);
}

const SKIP_TEXT: Record<RoutingSkipReason, string> = {
  "not launchable": "cannot start on this desk",
  holding: "Watch is holding this pool",
  "local off": "local models are off",
  inputs: "cannot take these inputs",
  excluded: "excluded on this ask",
  "grok-bot": "Grok Bot never takes desk work",
  retired: "Opus 5 is retired from Auto; use Opus 5.5",
  "test-only": "training or test model",
  context: "window too small for this thread",
};

/** "3d 4h", "5h 20m", "45m". */
export function durationLabel(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "now";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** What a pool's plan says past its leftover: time to reset, pace, a tight 5h window, workers already on it. */
export function planTermsFor(
  candidate: Pick<RoutingCandidate, "capacity" | "shortWindow" | "paceUnmetered" | "profile">,
  now: number,
  plan?: OrchestrationTerms["plan"],
): string {
  if (candidate.profile.local || candidate.paceUnmetered) return "";
  const parts: string[] = [];
  const reset = routingResetMs(candidate.capacity, now);
  if (Number.isFinite(reset)) parts.push(`resets in ${durationLabel(reset)}`);
  if (plan?.expiring) parts.push("expiring — spend it");
  else if (plan?.reserve) parts.push("inside the reserve");
  else if (plan?.pace) parts.push(plan.pace);
  const short = candidate.shortWindow?.usedPercent;
  if (short !== undefined && short >= 50) parts.push(`5h window ${Math.max(0, 100 - Math.round(short))}% left`);
  if (plan?.busy) parts.push(`${plan.busy} running here`);
  const unmetered = Boolean(candidate.profile.local || candidate.paceUnmetered);
  const usagePoints = plan
    ? plan.usagePoints
    : unmetered
      ? 0
      : planUsageDeduction(weeklyDrawState(candidate.capacity, now).usedPercent);
  if (usagePoints > 0) parts.push(`usage −${usagePoints}`);
  const shortPoints = plan
    ? plan.shortUsagePoints
    : shortUsageDeduction(candidate.shortWindow?.usedPercent, routingResetMs(candidate.shortWindow, now));
  if (shortPoints > 0) parts.push(`5h weight −${shortPoints}`);
  return parts.join(" · ");
}

/** One pool's plan in words: leftover over its period, time to reset, pace, and a tight 5h window. */
export function planLineFor(
  candidate: Pick<RoutingCandidate, "capacity" | "shortWindow" | "paceUnmetered" | "profile">,
  now: number,
  plan?: OrchestrationTerms["plan"],
): string {
  if (candidate.profile.local) return "local — no meter";
  if (candidate.paceUnmetered) return "no weekly cap on this plan";
  const draw = weeklyDrawState(candidate.capacity, now);
  if (draw.usedPercent === undefined) return "leftover not read yet";
  const period =
    candidate.capacity?.period === "monthly" ? "this month" : candidate.capacity?.period === "weekly" ? "this week" : "this period";
  const terms = planTermsFor(candidate, now, plan);
  return [`${Math.max(0, Math.round(100 - draw.usedPercent))}% left ${period}`, ...(terms ? [terms] : [])].join(" · ");
}

function sameRow(a: Pick<RoutingCandidate, "provider" | "model" | "customBotId">, b: Pick<RoutingCandidate, "provider" | "model" | "customBotId">) {
  return a.provider === b.provider && a.model === b.model && (a.customBotId ?? "") === (b.customBotId ?? "");
}

function tierPointsOf(line: { quality: number; cost: number; speed: number; plan: number }): NonNullable<BotKnowledgeModelRow["tierPoints"]> {
  return { quality: line.quality, cost: line.cost, speed: line.speed, plan: line.plan };
}

/** Callable rows that clear the bar, in the order this tier would pick, then everyone else. */
function botKnowledgeBoardOrder(a: BotKnowledgeModelRow, b: BotKnowledgeModelRow): number {
  const group = (row: BotKnowledgeModelRow) => (row.callable && row.clearsBar ? 0 : 1);
  const grouped = group(a) - group(b);
  if (grouped !== 0) return grouped;
  if (group(a) === 0) return (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER);
  return (
    (b.considerate ?? Number.NEGATIVE_INFINITY) - (a.considerate ?? Number.NEGATIVE_INFINITY) ||
    a.label.localeCompare(b.label)
  );
}

/**
 * What orchestration reads for one domain and tier, from the same ranker an
 * Orchestrate or Mission spawn uses: every callable row in the order it would
 * be picked, then the rows under the bar or out of reach, each with its score,
 * where the score came from, and its plan terms.
 */
export function botKnowledgeSnapshot(input: {
  settings: Settings;
  routing: RoutingSettings;
  statuses: WatchVendorStatus[];
  plans: WatchPlans;
  domain: TaskDomain;
  tier?: RoutingTaskTier;
  prompt?: string;
  role?: RoutingJobRole;
  now?: number;
  activeLoad?: Record<string, number>;
  exclude?: string[];
  requirements?: Partial<ModelInputCapabilities>;
  /** The rows to read, when the caller already narrowed the desk (a chat's Orchestrate list). */
  candidates?: RoutingCandidate[];
  /** What each model's finished runs took on this desk (see measureRunDraws). */
  draws?: RunDraws;
  domains?: TaskDomain[];
  usage?: UsageEvent[];
  permits?: WatchPermits;
}): BotKnowledgeSnapshot {
  const tier = input.tier ?? savedBotKnowledgeDepth(input.settings.botKnowledge) ?? "balanced";
  const now = input.now ?? Date.now();
  const scoreDomains = normalizeBotKnowledgeDomains(input.domain, input.domains);
  const catalogWatch = input.settings.watch;
  const spentPercent = Number.isFinite(catalogWatch?.spentPercent)
    ? Math.min(50, Math.max(0, catalogWatch!.spentPercent as number))
    : DEFAULT_SPENT_PERCENT;
  const catalog = deskCallCatalog({
    settings: input.settings,
    usage: input.usage ?? [],
    plans: input.plans,
    permits: input.permits ?? {},
    now,
  });
  const planInput = {
    settings: input.settings,
    plans: input.plans,
    usage: input.usage ?? [],
    permits: input.permits ?? {},
    spentPercent,
    now,
  };
  const candidates = withRunDraws(input.candidates ?? routingCandidatesForDesk(input.settings, input.statuses, input.plans), input.draws);
  const request: RoutingRequest = {
    prompt: input.prompt ?? "",
    taskDomain: input.domain,
    tier,
    role: input.role ?? "worker",
    useOrchestrationBenchmark: true,
    now,
    ...(input.activeLoad ? { activeLoad: input.activeLoad } : {}),
    ...(input.draws?.typical ? { typicalRun: input.draws.typical } : {}),
    ...(input.exclude?.length ? { exclude: input.exclude } : {}),
    ...(input.requirements ? { requirements: input.requirements } : {}),
  };
  const ranked: RankedRoutingCandidate[] = rankRoutingCandidates(
    candidates,
    request,
    input.routing,
    input.settings.botKnowledge,
  );
  const bar = ranked[0]?.orchestration?.bar ?? domainIntelligenceBar(tier);
  const models: BotKnowledgeModelRow[] = ranked.map((row, index) => {
    const terms = row.orchestration!;
    const bot = input.settings.customBots.find((item) => item.id === row.customBotId);
    const planFields = planFieldsForModel(planInput, row, catalog, bot?.name);
    return {
      provider: row.provider,
      model: row.model,
      ...(row.customBotId ? { customBotId: row.customBotId } : {}),
      label: row.label,
      score: terms.fit.score,
      source: terms.fit.source,
      origin: terms.fit.origin,
      ...(terms.agentic ? { agentic: terms.agentic.score } : {}),
      ...planFields,
      ...((): { planTerms?: string } => {
        const planTerms = planTermsFor(row, now, terms.plan);
        return planTerms ? { planTerms } : {};
      })(),
      usagePoints: terms.plan.usagePoints,
      shortUsagePoints: terms.plan.shortUsagePoints,
      rowDomains: scoreDomains,
      clearsBar: true,
      rank: index + 1,
      considerate: terms.considerate,
      tierPoints: tierPointsOf(terms.points),
      runCost: runCostLabel(terms.cost.perRun),
      priced: terms.cost.published,
      speed: terms.speed.label,
      why: terms.why,
    };
  });
  if (scoreDomains.length > 1) {
    for (const row of models) {
      const bundle = scoreBundleForDomains(
        row.provider,
        row.model,
        scoreDomains,
        undefined,
        input.settings.botKnowledge,
        row.customBotId,
      );
      row.score = bundle.score;
      row.source = bundle.source;
      row.origin = bundle.origin;
    }
  }
  const rest: BotKnowledgeModelRow[] = [];
  for (const candidate of candidates) {
    if (ranked.some((row) => sameRow(row, candidate))) continue;
    const effort = effortForRoutingTier(candidate.provider, candidate.model, tier);
    const fit = scoreBundleForDomains(
      candidate.provider,
      candidate.model,
      scoreDomains,
      undefined,
      input.settings.botKnowledge,
      candidate.customBotId,
      effort,
    );
    const agentic = publishedAgenticScore(candidate.provider, candidate.model, effort);
    const skip = routingSkipReason(candidate, request, input.routing, input.requirements ?? {});
    const successor = ranked.find((row) => row.orchestration?.supersedes?.some((older) => sameRow(older, candidate)));
    const bot = input.settings.customBots.find((item) => item.id === candidate.customBotId);
    const planFields = planFieldsForModel(planInput, candidate, catalog, bot?.name);
    const unmetered = Boolean(candidate.paceUnmetered || candidate.profile.local);
    const usagePoints = unmetered || !input.routing.capacityAware ? 0 : planUsageDeduction(weeklyDrawState(candidate.capacity, now).usedPercent);
    const shortUsagePoints = shortUsageDeduction(candidate.shortWindow?.usedPercent, routingResetMs(candidate.shortWindow, now));
    const planTerms = planTermsFor(candidate, now, {
      expiring: false,
      reserve: false,
      unmetered,
      busy: 0,
      usagePoints,
      shortUsagePoints,
    });
    const variables = tierVariablesForCandidate(candidate, {
      tier,
      domain: input.domain,
      settings: input.routing,
      now,
      busy: input.activeLoad?.[routingPoolKey(candidate)] ?? 0,
      botKnowledge: input.settings.botKnowledge,
      role: input.role ?? "worker",
      ...(input.draws?.typical ? { typicalRun: input.draws.typical } : {}),
      ...(request.costBaselinePerRun ? { cheapestPerRun: request.costBaselinePerRun } : {}),
    });
    rest.push({
      provider: candidate.provider,
      model: candidate.model,
      ...(candidate.customBotId ? { customBotId: candidate.customBotId } : {}),
      label: candidate.label,
      score: fit.score,
      source: fit.source,
      origin: fit.origin,
      ...(agentic ? { agentic: agentic.score } : {}),
      ...planFields,
      ...(planTerms ? { planTerms } : {}),
      usagePoints,
      shortUsagePoints,
      callable: !skip && planFields.callable,
      rowDomains: scoreDomains,
      clearsBar: false,
      considerate: variables.considerate,
      tierPoints: tierPointsOf(variables),
      ...(!skip && successor ? { supersededBy: successor.label } : {}),
      why: [],
      skip: skip
        ? SKIP_TEXT[skip]
        : successor
          ? `gives way to ${successor.label}, newer on the same plan`
          : `under the ${bar}/100 bar for ${input.domain}`,
    });
  }
  const combined = [...models, ...rest];
  combined.sort(botKnowledgeBoardOrder);
  for (const row of combined) row.source = botKnowledgeDisplaySource(row.source);
  return {
    domain: scoreDomains[0] ?? input.domain,
    ...(scoreDomains.length > 1 ? { domains: scoreDomains } : {}),
    tier,
    bar,
    models: combined,
    scores: botScoresSummary(),
  };
}

/**
 * The orchestrator's brief for one ask: the domain, the bar, and the callable
 * rows in the order the desk would pick them, each with its score, its source
 * and its plan terms. Keys and URLs never appear.
 */
export function orchestrationKnowledgeBrief(snapshot: BotKnowledgeSnapshot): string {
  const ranked = snapshot.models.filter((row) => row.callable && row.clearsBar);
  const scores = snapshot.scores
    ? `Scores: ${snapshot.scores.source} (${snapshot.scores.license})${snapshot.scores.newestPublished ? `, published ${snapshot.scores.newestPublished}` : ""}; rows without a public score use the desk table.`
    : "Scores: the desk's own table (no public leaderboard loaded yet).";
  const lines = [
    "Bot knowledge (orchestration): scores, plan terms, and usage weights for this ask. Keys and URLs are not here.",
    `Task domain: ${snapshot.domain}. Tier: ${snapshot.tier}. Bar: ${snapshot.bar}/100.`,
    scores,
    STRICT_SCALE_NOTE,
    orchestrationTierNote(snapshot.tier),
    "Plan terms describe each vendor pool overall, never one spawn.",
    "Callable, in the order the desk would pick:",
  ];
  if (ranked.length === 0) {
    lines.push("- (none can take this right now)");
  } else {
    for (const row of ranked.slice(0, 10)) {
      lines.push(`${row.rank}. ${row.label} (${row.loginLabel}) — ${snapshot.domain} ${row.score}/100 (${row.source}) — ${row.runCost ? `${row.runCost} a typical run${row.priced ? "" : " (price tier)"}` : "cost unknown"} · ${row.speed ?? "speed unknown"} — ${row.planLine}${row.planTerms ? ` · ${row.planTerms}` : ""}`);
    }
    if (ranked.length > 10) lines.push(`…and ${ranked.length - 10} more`);
  }
  // What a head must never name comes first, then older models it should not
  // name over their successors, then the ones too weak for this domain.
  const order = (row: BotKnowledgeModelRow) => (!row.callable ? 0 : row.supersededBy ? 1 : 2);
  const below = snapshot.models
    .filter((row) => !row.clearsBar)
    .sort((a, b) => order(a) - order(b))
    .slice(0, 8);
  if (below.length > 0) {
    lines.push(`Not picked: ${below.map((row) => `${row.label} (${row.loginLabel}): ${row.skip ?? `${row.score}/100`}`).join("; ")}.`);
  }
  lines.push(
    `Usage weight: a full week or month takes ${PLAN_USAGE_POINTS} points off and a full 5h window takes ${SHORT_USAGE_POINTS}, then this tier multiplies plan terms. A 5h window past 90% can stall a worker on top of that. Call workhorse_bot_knowledge to read this screen for another domain or tier.`,
    "To staff several workers, call workhorse_find_bots with the task and a squad size: it returns picks with reasons and spreads them over pools.",
    "Name provider and model on a spawn to keep a pick that clears the bar. Leave them unset and the desk picks by these terms.",
    "Start every slice in this turn. When one needs another's result, such as a guide for new code, spawn it now with after set to that worker's name: the desk holds it and starts it when that worker is done. Once the reports are in, the desk starts no new work, so a slice left for later is never done.",
  );
  return lines.join("\n");
}

/** Every domain's score for a desk roster row, out of 100: "coding 97, image-generation 1, …". */
export function domainScoresForDeskRow(
  provider: ProviderId,
  model: string,
  routingOverride?: StoredRoutingProfile,
): string {
  const parts = ORCHESTRATION_TASK_DOMAINS.map((domain) => {
    const { score } = domainBenchmarkScore(provider, model, domain, routingOverride);
    return `${domain} ${score}`;
  });
  return parts.join(", ");
}

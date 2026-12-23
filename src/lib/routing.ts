import type {
  ChatImage,
  CustomBot,
  EffortLevel,
  GrokPlanProduct,
  GrokPlanUsage,
  ModelInputCapabilities,
  ModelRoutingProfile,
  ProviderId,
  RoutingDecision,
  RoutingSettings,
  RoutingTaskTier,
  Settings,
  StoredRoutingProfile,
  TaskDomain,
} from "./types";
import { burstWindowBlocksCall, isLocalEndpoint, runDrawKey, type RunDraws } from "./usage";
import {
  customBotAttached,
  customBotEnabled,
  customBotModels,
  customEndpoint,
  customModelRoutingOverride,
  withoutMachineWrittenScores,
} from "./custom-bots";
import { isGrokBotModel, isGrokBotName } from "./custom-http-identity";
import { cursorFamilyId, isCursorAutoModel } from "./cursor-catalog";
import { agyWatchKey } from "./agy-usage";
import { cursorWatchLane } from "./cursor-lane";
import { outcomeVerification } from "./learning-policy";
import { canonicalCustomModelQuery, modelsFor, modelName, normalizeModelId, withEffort, contextWindowFor } from "./models";
import type { WatchPlans, WatchVendorStatus } from "./watch";
import { compareVersions, deskModelKey, nameGeneration } from "./bot-scores";
import {
  botKnowledgeRubricForModel,
  MANUAL_RUBRIC_SOURCE,
  type BotKnowledgeSettings,
} from "./bot-knowledge-rubric";
import {
  DEFAULT_TYPICAL_RUN,
  priceLabel,
  resolveModelPrice,
  runCostLabel,
  typicalRunCost,
  type ResolvedModelPrice,
  type TypicalRun,
} from "./model-prices";
import { domainIntelligenceBar } from "./domain-benchmark-catalog";
import { publishedAgenticScore, resolveDomainScore, type ResolvedDomainScore } from "./domain-score";
import { detectsImageGenerationIntent, inferTaskDomain, looksCodey } from "./task-domain";

export { detectsImageGenerationIntent, inferTaskDomain, looksCodey } from "./task-domain";

export type RoutingCapacity = {
  usedPercent?: number;
  resetsAt?: string;
  period?: "weekly" | "monthly" | "unknown";
  /** When the meter behind these numbers was last read. A reading with no clock earns no expiry credit. */
  observedAt?: string;
};

/**
 * A vendor can be linked and still unable to start. Codex is the case that
 * proved it: the login artifact is on disk, so the link says connected, while
 * the CLI its launch shells out to is not on the desk's PATH — Auto assigned a
 * slice to a vendor that threw "Codex CLI not found" a second later. The
 * detectors (electron/*-login.ts) decide this; routing only reads it.
 */
export type VendorLaunchState = {
  /** Absent means unknown, which routing treats as launchable. Only `false` blocks. */
  launchable?: boolean;
  /** One line naming what is missing, for the routing miss text. */
  launchBlocker?: string;
};

export type RoutingCandidate = VendorLaunchState & {
  provider: ProviderId;
  model: string;
  label: string;
  customBotId?: string;
  connected: boolean;
  profile: ModelRoutingProfile;
  capacity?: RoutingCapacity;
  /** The plan's pace gauge never moves (unlimited weekly); no capacity term. */
  paceUnmetered?: boolean;
  /** Tokens this model can hold. A candidate that cannot hold the conversation is skipped. */
  contextWindow?: number;
  /**
   * The short rate window beside the weekly or monthly pool (a 5h session).
   * A pool with days of leftover still stalls a worker when this one is full.
   */
  shortWindow?: RoutingCapacity;
  /**
   * What this model's finished worker runs took on this desk, against the
   * desk's median run. Set only once the ledger holds enough runs to say.
   */
  draw?: CandidateRunDraw;
};

export type CandidateRunDraw = {
  /** Median tokens a finished worker run on this model took. */
  medianTokens: number;
  runs: number;
  /** That median over the desk's median run, whatever model ran it. */
  ratio: number;
  /** Median output tokens a second over this model's finished runs, and that over the desk's. */
  outputPerSecond?: number;
  speedRatio?: number;
};

/** Runs a model needs on the ledger before its draw counts, and runs the desk needs for a median worth comparing with. */
const DRAW_MIN_MODEL_RUNS = 3;
const DRAW_MIN_DESK_RUNS = 6;

/** Each row with the draw its model has shown on this desk's own finished runs, when there are enough of them. */
export function withRunDraws(candidates: RoutingCandidate[], draws: RunDraws | undefined): RoutingCandidate[] {
  if (!draws || draws.deskRuns < DRAW_MIN_DESK_RUNS || draws.deskMedianTokens <= 0) return candidates;
  return candidates.map((candidate) => {
    const measured = draws.byModel[runDrawKey(candidate.provider, candidate.model, candidate.customBotId)];
    if (!measured || measured.runs < DRAW_MIN_MODEL_RUNS) return candidate;
    const speedRatio =
      measured.outputPerSecond !== undefined && draws.deskOutputPerSecond
        ? measured.outputPerSecond / draws.deskOutputPerSecond
        : undefined;
    return {
      ...candidate,
      draw: { ...measured, ratio: measured.medianTokens / draws.deskMedianTokens, ...(speedRatio !== undefined ? { speedRatio } : {}) },
    };
  });
}

/** `newer` is a later version of the same model line as `older`: Opus 5.5 over Opus 4.7, Grok 4.7 over Grok 4.6. */
export function isNewerGeneration(
  newer: Pick<RoutingCandidate, "provider" | "model">,
  older: Pick<RoutingCandidate, "provider" | "model">,
): boolean {
  const a = nameGeneration(deskModelKey(newer.provider, newer.model).base);
  const b = nameGeneration(deskModelKey(older.provider, older.model).base);
  return Boolean(a && b && a.line === b.line && compareVersions(a.version, b.version) > 0);
}

/** Opus 5 is dominated by 5.5. Keep explicit human picks, never allocate it through Auto. */
export function isRetiredAutoModel(candidate: Pick<RoutingCandidate, "provider" | "model">): boolean {
  return /^(?:claude )?opus 5(?: 0)?(?: thinking)?$/.test(deskModelKey(candidate.provider, candidate.model).base);
}

/** Dispatch backstop for saved Auto chats and workers that bypass a new routing decision. */
export function retiredAutoModelError(
  session: (Pick<RoutingCandidate, "provider" | "model"> & { routingMode?: "auto" | "manual" }) | null | undefined,
): string | null {
  return session?.routingMode === "auto" && isRetiredAutoModel(session)
    ? "Opus 5 is retired from Auto. Choose Opus 5.5 or another model, or route again with Auto."
    : null;
}

export type RoutingJobRole = "orchestrator" | "worker" | "auditor" | "builder";

export type RoutingOutcomeTally = {
  provider: ProviderId;
  model: string;
  customBotId?: string;
  verifiedSuccesses: number;
  verifiedFailures: number;
};

export type RoutingRequest = {
  prompt: string;
  attachments?: ChatImage[];
  /** Structured input needs. Never inferred from prompt words. */
  requirements?: Partial<ModelInputCapabilities>;
  /** Explicit spawn route=. Wins over inference. */
  tier?: RoutingTaskTier;
  /** Running-plan continue: keep the parent-asked tier. */
  parentTier?: RoutingTaskTier;
  role?: RoutingJobRole;
  /** Verified worker success/fail already on the desk. Small rank weight. */
  outcomes?: RoutingOutcomeTally[];
  now?: number;
  current?: Pick<RoutingCandidate, "provider" | "model" | "customBotId">;
  exclude?: string[];
  /** Tokens the conversation already holds. Routing must not pick a model whose window cannot hold it. */
  contextNeed?: number;
  /** What the work is about. Omit to infer from the prompt. */
  taskDomain?: TaskDomain;
  /** Orchestrate or Mission: rank spawns by domain score and the plan terms of each pool. */
  useOrchestrationBenchmark?: boolean;
  /**
   * The rows a coordinator named on the spawn. Orchestration keeps its pick
   * when one of them clears the domain bar, and ranks as usual when none does.
   */
  preferred?: Array<Pick<RoutingCandidate, "provider" | "model" | "customBotId">>;
  /** Workers already running (or just assigned) per `routingPoolKey`. Each one costs that pool a little. */
  activeLoad?: Record<string, number>;
  /** Thinking level the caller asked for. Scores are read for the run at that level. */
  effortHint?: EffortLevel | null;
  /** What a typical finished run takes on this desk, part by part. Costs are priced on it. */
  typicalRun?: TypicalRun;
  /**
   * Filled by the orchestration ranker: typical-run dollars the cost term
   * measures doublings against. Rows under the bar reuse it so their cost
   * matches the rows that cleared.
   */
  costBaselinePerRun?: number;
};

export type RankedRoutingCandidate = RoutingCandidate & {
  score: number;
  expectedUsedPercent?: number;
  capacityDelta?: number;
  usedPercent?: number;
  /** Why an Orchestrate or Mission spawn ranked this row where it did. */
  orchestration?: OrchestrationTerms;
};

export const ROUTING_EVIDENCE_VERSION = 1;
export const ROUTING_POLICY_VERSION = "fit-capacity-outcomes-v1";

export type RoutingEvidenceMode = "live-auto" | "shadow";
export type RoutingEvidenceSource = "chat" | "spawn";

export type RoutingTaskSignatureV1 = {
  version: 1;
  tier: RoutingTaskTier;
  domain: TaskDomain;
  role?: RoutingJobRole;
  promptLength: "empty" | "short" | "medium" | "long";
  attachmentKinds: Partial<Record<NonNullable<ChatImage["kind"]>, number>>;
  requirements: Partial<ModelInputCapabilities>;
  contextNeed: "unknown" | "small" | "medium" | "large";
  explicitTier: boolean;
};

export type RoutingDecisionEvidenceV1 = {
  routingEvidenceVersion: 1;
  policyVersion: string;
  mode: RoutingEvidenceMode;
  source: RoutingEvidenceSource;
  task: RoutingTaskSignatureV1;
  selected: Pick<RoutingCandidate, "provider" | "model" | "customBotId">;
  recommendation: Pick<RoutingCandidate, "provider" | "model" | "customBotId"> & { score: number };
  runnerUp?: Pick<RoutingCandidate, "provider" | "model" | "customBotId"> & { score: number };
  margin?: number;
  eligibleCandidateCount: number;
  selectedMatchesRecommendation: boolean;
};

export function shouldRouteSessionTurn(input: {
  routingMode?: "auto" | "manual";
  text: string;
  hideUser?: boolean;
}): boolean {
  return input.routingMode === "auto" && !input.hideUser && !input.text.startsWith("/");
}

export function shouldShadowRouteSessionTurn(input: {
  learningEnabled: boolean;
  routingMode?: "auto" | "manual";
  text: string;
  hideUser?: boolean;
}): boolean {
  return input.learningEnabled && input.routingMode !== "auto" && !input.hideUser && !input.text.startsWith("/");
}

/** Custom grok-bot slot. Not ACP Grok (provider grok, grok-4.7 / 4.6 / 4.5 / grok-build). */
export function isGrokBotCandidate(
  candidate: Pick<RoutingCandidate, "provider" | "model"> & Partial<Pick<RoutingCandidate, "label">>,
): boolean {
  if (candidate.provider !== "custom") return false;
  return isGrokBotModel(candidate.model) || isGrokBotName(candidate.label ?? "");
}

/**
 * Auto may keep Grok Bot on a person's own chat for call / analyze / dispatch.
 * Desk spawn workers (orchestrator, builder, auditor, worker) must not use it.
 */
export function grokBotAllowedOnRoute(request: Pick<RoutingRequest, "role" | "current">): boolean {
  if (request.role === "orchestrator" || request.role === "builder" || request.role === "auditor" || request.role === "worker") {
    return false;
  }
  if (request.current?.provider === "grok") return false;
  if (request.current && isGrokBotCandidate({ provider: request.current.provider, model: request.current.model })) {
    return true;
  }
  return false;
}

export function routingIdentityExcluded(
  identity: Pick<RoutingCandidate, "provider" | "model"> & Partial<Pick<RoutingCandidate, "label" | "customBotId">>,
  exclude: string[] = [],
): boolean {
  const terms = exclude.map((item) => item.trim().toLowerCase()).filter(Boolean);
  if (terms.length === 0) return false;
  // Whole tokens, not substrings: "grok" still excludes Grok models and
  // cursor-grok rows (the family), but "rok" or "sol" no longer knock out
  // labels that merely contain those letters.
  const tokens = [identity.provider, identity.model, identity.label, identity.customBotId]
    .filter((item): item is string => Boolean(item))
    .join(" ")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return terms.some((term) => {
    const want = term.split(/[^a-z0-9]+/).filter(Boolean);
    if (want.length === 0) return false;
    return tokens.some((_, index) => want.every((part, offset) => tokens[index + offset] === part));
  });
}

export function routingCandidatesForDesk(
  settings: Settings,
  statuses: WatchVendorStatus[] = [],
  plans: WatchPlans = {},
): RoutingCandidate[] {
  const status = new Map(statuses.map((item) => [item.key, item]));
  const candidates: RoutingCandidate[] = [];
  for (const provider of ["grok", "codex", "claude", "cursor"] as const) {
    const link = settings.llms[provider];
    if (!link.connected || link.enabled === false) continue;
    // A blocked vendor still produces candidates: dropping it here would leave
    // describeRoutingMiss with nothing to name, and "no connected vendors" is
    // the wrong answer for a vendor that is connected and cannot start.
    // rankRoutingCandidates is what refuses to pick these.
    const gate = link as VendorLaunchState;
    const launchGate: VendorLaunchState =
      gate.launchable === false
        ? { launchable: false, launchBlocker: gate.launchBlocker?.trim() || `${provider} cannot start on this desk` }
        : {};
    const capacity = status.get(provider === "cursor" ? "cursor:cursor-models" : provider);
    const plan = plans[provider];
    for (const model of modelsFor(provider)) {
      if (provider === "cursor" && isCursorAutoModel(model.id)) continue;
      const slug = model.id.toLowerCase();
      const identityParts = slug
        .split("-")
        .filter((part) => part.length > 2 && !["gpt", "grok", "claude", "model"].includes(part));
      const namedProduct = plan?.products.find((item) => {
        const key = `${item.product} ${item.label}`.toLowerCase();
        return identityParts.some((part) => key.includes(part));
      });
      const sharedProduct = plan?.products.find(
        (item) => item.product === "weekly_all" || item.label === "All models",
      );
      const product = namedProduct ?? sharedProduct ?? plan?.products.find((item) => `${item.product} ${item.label}`.toLowerCase().includes(slug));
      const laneCapacity = provider === "cursor" ? status.get(cursorWatchLane(model.id)) : capacity;
      const shortWindow = shortWindowOf(plan);
      candidates.push({
        provider,
        model: model.id,
        label: model.name,
        ...launchGate,
        // Cursor is two rings. A hold on the API ring must take the API models
        // out and leave Composer's in, and the other way round. A ring with no
        // status is a ring with no hold; it must not borrow the other ring's.
        connected: !laneCapacity?.holding,
        contextWindow: contextWindowFor(provider, model.id),
        profile: routingProfileForModel(provider, model.id),
        capacity: {
          usedPercent: product?.usagePercent ?? laneCapacity?.usedPercent ?? capacity?.usedPercent,
          resetsAt: product?.resetsAt ?? laneCapacity?.resetsAt ?? capacity?.resetsAt,
          period: plan?.period ?? laneCapacity?.period ?? capacity?.period,
          ...(plan?.observedAt ? { observedAt: plan.observedAt } : {}),
        },
        ...(shortWindow ? { shortWindow } : {}),
      });
    }
  }
  // On, and holding a key the desk can actually present. A slot whose secret
  // the vault could not decrypt, or that was saved before its key was entered,
  // cannot complete a single call — offering it to Auto only buys a failed send
  // in place of a worse-but-working pick. Watch has always drawn the row this
  // way (`connected: customBotAttached(bot)`); the ranker was not asking.
  for (const bot of settings.customBots.filter((item) => customBotEnabled(item) && customBotAttached(item))) {
    const capacity = status.get(`bot:${bot.id}`) ?? status.get(bot.id);
    const plan = plans.custom?.[bot.id];
    for (const model of customBotModels(bot)) {
      const product = plan?.products.find((item) => `${item.product} ${item.label}`.toLowerCase().includes(model.toLowerCase()));
      // MiniMax's weekly gauge reads 0 forever while its 5h session pool
      // drains — an unlimited weekly. Pacing a gauge that never moves handed
      // that bot a permanent spare-capacity subsidy and it won every lane
      // below Deep. A dead gauge is no gauge: score the bot on fit alone.
      const paceUnmetered =
        plan !== undefined &&
        plan.usedPercent === 0 &&
        (plan.products ?? []).some((item) => item.usagePercent > 0);
      /*
       * Locality is a property of the endpoint, not the model's name.
       * routingProfileForModel can only read the slug, so it tagged
       * local-qwen and ollama/* while a Qwen on http://127.0.0.1:11434 named
       * "qwen3.8-spark" came through as an ordinary paid row. Leftover knew
       * better — isLocalEndpoint has decided this for Usage and Watch all
       * along — so the two halves of the desk disagreed about the same bot,
       * and "Allow local models" did not exclude the one box it was for.
       *
       * Only the flag is taken from the URL. Intelligence, speed and cost stay
       * where they were: a local box is not automatically cheap in wall-clock
       * or capable at 4, and free is a tie-break at rank time, never a merit.
       * An owner who ticks Local, or unticks it for a LAN host they do not
       * trust, still wins — the override is read after this.
       */
      const endpoint = customEndpoint(bot, model);
      const localByUrl = isLocalEndpoint(endpoint.baseUrl);
      const routed = routingProfileForModel("custom", model, customModelRoutingOverride(bot, model));
      const profile = localByUrl && !routed.local ? { ...routed, local: true } : routed;
      const shortWindow = profile.local ? undefined : shortWindowOf(plan);
      const displayModel = modelName("custom", model);
      const botName = bot.name.trim();
      const defaultDisplay = modelName("custom", bot.model).toLowerCase();
      const candidateLabel =
        model === bot.model
          ? botName || displayModel
          : botName.toLowerCase() === defaultDisplay
            ? displayModel
            : `${botName} · ${displayModel}`;
      candidates.push({
        provider: "custom",
        model,
        label: candidateLabel,
        customBotId: bot.id,
        connected: !capacity?.holding,
        // The slot is named, so a window its host published belongs to this
        // connection alone. Two bots can serve one model id — a Synthetic key
        // and a box on this machine both answer hf:zai-org/GLM-5.2 — and
        // without the id the wider of the two would be handed to both, sending
        // the smaller one threads it cannot hold.
        contextWindow: contextWindowFor("custom", model, endpoint.contextWindow ?? bot.contextWindow, bot.id),
        profile,
        ...(paceUnmetered ? { paceUnmetered: true } : {}),
        // A box with no meter has no usedPercent to be ahead of. Reporting 0%
        // would hand it the same spare-capacity subsidy a dead gauge used to
        // get, and a 0%-used local bot already outscored a metered model that
        // fit better. No gauge means no gauge.
        capacity: paceUnmetered || profile.local ? {} : customBotCapacity(product, plan, capacity),
        ...(shortWindow ? { shortWindow } : {}),
      });
    }
  }
  return candidates;
}

/**
 * The 5h session window a plan reports beside its main pool, if it reports
 * one. Claude and Codex name it `session` / `five_hour`; hosts that only
 * label products say "5h".
 */
function shortWindowOf(plan: GrokPlanUsage | undefined): RoutingCapacity | undefined {
  const product = plan?.products.find(
    (item) =>
      item.product === "session" ||
      item.product === "five_hour" ||
      /(^|[^a-z0-9])5\s?h([^a-z0-9]|$)|5-hour|five hour/i.test(`${item.product} ${item.label ?? ""}`),
  );
  if (!product || product.unlimited || !Number.isFinite(product.usagePercent)) return undefined;
  return {
    usedPercent: product.usagePercent,
    ...(product.resetsAt ? { resetsAt: product.resetsAt } : {}),
    ...(plan?.observedAt ? { observedAt: plan.observedAt } : {}),
  };
}

/**
 * A custom bot's meter, read from the closest thing to the model it serves.
 *
 * A stock vendor's product labels carry model slugs, so the product lookup
 * above finds the right window and the meter lands. Synthetic labels its two
 * products "5h" and "Weekly" — neither contains a model id — so the lookup
 * found nothing and the whole capacity fell through to a Watch row routing is
 * not always handed. Called with no statuses the Kimi K3 row came back as
 * `{ period: "weekly" }`: no usedPercent, so weeklyDrawState returned nothing
 * and a bot with over half its weekly allowance left scored with no capacity
 * term at all. The plan the desk already holds knew the number the whole time.
 *
 * A source is taken whole. Splicing a product's percentage onto the plan's
 * reset would pace a 5-hour pool against a weekly window.
 */
function customBotCapacity(
  product: GrokPlanProduct | undefined,
  plan: GrokPlanUsage | undefined,
  status: WatchVendorStatus | undefined,
): RoutingCapacity {
  const period = plan?.period ?? status?.period;
  const observed = plan?.observedAt ? { observedAt: plan.observedAt } : {};
  if (product) {
    return { usedPercent: product.usagePercent, resetsAt: product.resetsAt, period, ...observed };
  }
  if (plan && Number.isFinite(plan.usedPercent)) {
    return { usedPercent: plan.usedPercent, resetsAt: plan.resetsAt, period, ...observed };
  }
  // Still no gauge anywhere: unknown stays unknown, never a guessed 0.
  return { usedPercent: status?.usedPercent, resetsAt: status?.resetsAt, period };
}

const INPUTS: ModelInputCapabilities = {
  text: true,
  images: true,
  documents: true,
  audio: false,
  video: false,
};

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/**
 * Text DeepSeek checkpoints reject image parts. V4.1 and the vision-exp
 * build accept them, and so does a VL slug.
 */
export function deepseekTextOnly(slug: string): boolean {
  const name = slug.trim().toLowerCase();
  if (!name.includes("deepseek")) return false;
  // MiniMax's hosted `DeepSeek-Flash` is DeepSeek V4.1 Flash 1214 (multimodal).
  if (name === "deepseek-flash") return false;
  if (name.includes("vision") || name.includes("v4.1") || name.includes("4.1")) return false;
  if (/(?:^|[^a-z0-9])vl(?:\d|$|[^a-z0-9])/.test(name)) return false;
  return true;
}

function profile(
  intelligence: number,
  speed: number,
  cost: number,
  // A family names only the modalities it differs from, so a text-only model
  // says `{ inputs: { images: false } }` and inherits the rest from INPUTS.
  patch: Partial<Omit<ModelRoutingProfile, "inputs">> & { inputs?: Partial<ModelInputCapabilities> } = {},
): ModelRoutingProfile {
  return {
    intelligence,
    speed,
    cost,
    local: false,
    ...patch,
    inputs: { ...INPUTS, ...(patch.inputs ?? {}) },
  };
}

/**
 * Honest defaults. Family intelligence/speed/cost live only here.
 *
 * Intelligence is 1–10 inside routing: the old 1–5 scale collapsed the whole
 * mid-field (Sonnet 5, GPT-5.5, Terra, MiniMax M3, Kimi, Composer) into one
 * "4", so fit tied and cost plus pace decided every Balanced pick. Stored
 * overrides and Settings stay on the 1–5 the user authored (5 = frontier);
 * they are doubled at this one seam.
 *
 * Order is load-bearing: fable before opus, sonnet-4-6 before sonnet,
 * minimax-m3 before minimax, grok-4.7 before grok-4.6 before grok-4.5, mini/nano before
 * gpt-5.4, gpt-6 before the 5.6 rows, sol/terra/luna before any bare gpt-5.6, kimi-k3 before kimi,
 * glm-5.3-flash and glm-4.7-flash before glm-5.2 before glm, qwen3.8 before
 * any later qwen.
 *
 * The whole table is a standing judgement, not a measurement. It is meant to
 * be argued with and edited.
 */
export function routingProfileForModel(
  provider: ProviderId,
  model: string,
  override?: StoredRoutingProfile,
): ModelRoutingProfile {
  const slug = normalizeModelId(provider, model).toLowerCase();
  const lightMini = /(^|-)mini($|-)/.test(slug) || /(^|-)nano($|-)/.test(slug);
  let base: ModelRoutingProfile;
  const CODE = ["coding"] as const;
  const CODE_PROSE = ["coding", "writing"] as const;
  const TERRA_DOMAINS = ["computer-use", "research", "visual", "writing"] as const;
  const OPUS_55_DOMAINS = ["coding", "research", "computer-use"] as const;
  const FABLE = ["coding", "writing", "visual"] as const;
  if (lightMini) {
    base = profile(5, 5, 1);
  } else if (/(?:^|[^a-z0-9])gpt-6(?:$|[-.])/.test(slug)) {
    // GPT-6 Astra/Sol are Carbon coders; GPT-6.1 Terra trades coding peak for
    // speed & half cost on computer use, research, visuals, and writing; Luna
    // stays the light Hydrogen tier.
    base = slug.includes("luna")
      ? profile(5, 5, 1)
      : slug.includes("terra")
        ? profile(8, 4, 3, { strengths: TERRA_DOMAINS })
        : profile(10, 2, 5, { strengths: CODE });
  } else if (slug.includes("5.6-sol")) {
    base = profile(10, 2, 5, { strengths: CODE });
  } else if (slug.includes("5.6-terra")) {
    base = profile(8, 4, 3, { strengths: TERRA_DOMAINS });
  } else if (slug.includes("5.6-luna")) {
    base = profile(5, 5, 1);
  } else if (slug.includes("grok-4.7")) {
    base = profile(10, 2, 5, { strengths: CODE });
  } else if (slug.includes("grok-4.6")) {
    base = profile(10, 2, 5, { strengths: CODE });
  } else if (slug === "grok-bot") {
    // Calling / analyze / dispatch harness. Not a deep allocated LLM.
    base = profile(4, 5, 1);
  } else if (slug.includes("grok-4.5")) {
    base = profile(8, 4, 3, { strengths: CODE });
  } else if (slug.includes("fable") || slug.includes("mythos")) {
    // Same intelligence as Opus 5 at twice the price, and it draws a
    // separate extra pool. Keep it for visual, creative, or complex work
    // that named that specialist. Cost and leftover assign the rest.
    base = profile(10, 2, 5, { strengths: FABLE });
  } else if (slug.includes("opus-5-5") || slug.includes("opus-5.5")) {
    // Faster and cheaper per token than Opus 5 while leading every board;
    // keep cost tier 4 so routing-intelligence parity with Opus 4.8 holds.
    base = profile(10, 4, 4, { strengths: OPUS_55_DOMAINS });
  } else if (slug.includes("opus-5")) {
    // Earlier Opus generation, strictly behind Opus 5.5 on speed & fit.
    base = profile(10, 3, 4, { strengths: CODE });
  } else if (slug.includes("opus")) {
    // Opus 4.8: the previous generation at the same price. The understudy
    // when Opus 5 is drained, never the default — one row for both
    // generations made them score identically, and the alphabetical
    // tiebreak then handed every deep task to 4.8.
    base = profile(9, 3, 4, { strengths: CODE });
  } else if (slug.includes("sonnet-4-6") || slug.includes("sonnet-4.6")) {
    base = profile(8, 4, 3, { strengths: CODE_PROSE });
  } else if (slug.includes("sonnet")) {
    // Sonnet 5: above the balanced band, the understudy when the 10s drain.
    base = profile(9, 3, 4, { strengths: CODE_PROSE });
  } else if (slug.includes("haiku")) {
    base = profile(5, 5, 1);
  } else if (slug.includes("minimax-m4")) {
    // Newer than M3. No public board score yet, so this is the same family
    // prior as M3 and not the older generation's row below.
    base = profile(6, 4, 2);
  } else if (slug.includes("minimax-m3")) {
    // Mid-field, not the balanced band, and not a coding specialist. The public
    // boards put it around 40th in Code Arena, 80th in the text arena, and
    // 34th of 43 in Agent Arena: behind Luna on code and agent work. It was
    // lifted to 8 once so ordinary coding could reach a cheap plan; quick work
    // still can, and orchestration reads its board scores directly.
    base = profile(6, 4, 2);
  } else if (slug.includes("local") || slug.includes("ollama") || slug.includes("lmstudio")) {
    base = profile(4, 4, 1, { local: true });
  } else if (slug.includes("minimax")) {
    // Last generation, well behind M3 on every board.
    base = profile(5, 4, 2);
  } else if (slug.includes("composer")) {
    base = profile(8, 4, 2, { strengths: CODE });
  } else if (slug === "auto" || slug === "auto-smart" || slug.startsWith("auto-")) {
    base = profile(7, 5, 2);
  } else if (slug.includes("gemini")) {
    base = slug.includes("pro")
      ? profile(8, 4, 3, { inputs: { audio: true, video: true } })
      : profile(5, 5, 2, { inputs: { audio: true, video: true } });
  } else if (slug.includes("kimi-k3")) {
    // Balanced band, beside Terra and Sonnet 4.6, and cheaper than both. Kimi
    // and GLM shared one row at 7 and both missed the bar of 8, so Auto could
    // never put ordinary coding on either.
    base = profile(8, 3, 2, { strengths: CODE });
  } else if (slug.includes("kimi")) {
    // An older or unannounced Kimi is not automatically the flagship.
    base = profile(7, 3, 2, { strengths: CODE });
  } else if (slug.includes("glm-5.3-flash")) {
    // A 524k window and quick, but a Flash is not the flagship.
    base = profile(7, 4, 2, { strengths: CODE });
  } else if (slug.includes("glm-4.7-flash")) {
    // Text only, in the 30B class.
    base = profile(6, 4, 2, { inputs: { images: false } });
  } else if (slug.includes("glm-5.2")) {
    base = profile(8, 3, 2, { strengths: CODE, inputs: { images: false } });
  } else if (slug.includes("glm")) {
    // An unannounced GLM sits with the family, not above it and not at the
    // unrated mid-field.
    base = profile(7, 3, 2, { strengths: CODE });
  } else if (slug.includes("qwen4") || slug.includes("qwen-4")) {
    base = profile(8, 4, 2, { strengths: CODE });
  } else if (slug.includes("qwen3.8")) {
    // Synthetic's syn:small:vision. The vendor calls it a small but capable
    // coding and vision model that drains rate limits slowly.
    base = profile(7, 4, 2, { strengths: CODE });
  } else if (slug.includes("gpt-oss")) {
    base = profile(7, 3, 2, { strengths: CODE, inputs: { images: false } });
  } else if (slug.includes("nemotron")) {
    base = profile(6, 3, 2, { inputs: { images: false } });
  } else if (slug === "syn:large:vision") {
    // The aliases are rated as whatever Synthetic points them at today, so the
    // same model cannot score two different ways depending on which of its two
    // names a chat happens to hold. Re-check these against the published
    // catalog when the vendor moves an alias.
    base = profile(8, 3, 2, { strengths: CODE }); // -> moonshotai/Kimi-K3
  } else if (slug === "syn:large:text") {
    base = profile(7, 4, 2, { strengths: CODE }); // -> zai-org/GLM-5.3-Flash
  } else if (slug === "syn:small:vision") {
    base = profile(7, 4, 2, { strengths: CODE }); // -> Qwen/Qwen3.8-27B
  } else if (slug === "syn:small:text") {
    base = profile(6, 4, 2, { inputs: { images: false } }); // -> zai-org/GLM-4.7-Flash
  } else if (slug.includes("gpt-5.5") || slug.includes("gpt-5.4")) {
    base = profile(8, 4, 3, { strengths: CODE });
  } else if (/gpt-5\.[1-3]/.test(slug)) {
    base = profile(7, 4, 3);
  } else if (slug === "deepseek-flash" || slug === "deepseek-v4.1-flash") {
    // MiniMax's hosted DeepSeek V4.1 Flash 1214 (multimodal, fast, low cost).
    // Give it an explicit profile so it isn't buried below MiniMax-M3/M4 on
    // the generic unrated fallback (6, 3, 3).
    base = profile(6, 5, 1, { strengths: CODE });
  } else if (deepseekTextOnly(slug)) {
    // V4 Flash 0731, V4 Pro, and the undated V4 slugs are text in, text out.
    // V4.1 Flash and V4 Flash Vision Exp accept images and stay on the
    // default below. Sending image parts to a text checkpoint makes llama.cpp
    // answer HTTP 500 ("image input is not supported", missing mmproj).
    base = profile(6, 3, 3, { inputs: { images: false } });
  } else {
    // Unknown slug, custom or stock alike: mid-field. A model nobody rated
    // must not outrank the ones somebody did.
    base = profile(6, 3, 3);
  }
  // Stored overrides are 1–5 (5 = frontier); double them onto the internal
  // scale. A value above 5 is already internal and passes through.
  const asked = override?.intelligence;
  const intelligence = asked === undefined ? base.intelligence : asked <= 5 ? asked * 2 : asked;
  return {
    ...base,
    ...(override ?? {}),
    inputs: { ...base.inputs, ...(override?.inputs ?? {}) },
    intelligence: clamp(Math.round(intelligence), 1, 10),
    speed: clamp(Math.round(override?.speed ?? base.speed), 1, 5),
    cost: clamp(Math.round(override?.cost ?? base.cost), 1, 5),
  };
}

/**
 * Take back the ratings the old bot editor wrote by itself.
 *
 * The pane saved `{ ...resolved, ...one change }`, so one tick on any control
 * stored the family default as an override — clamped from the internal 1-10
 * scale down to 1-5, where 5 means frontier and doubles back to 10. Two live
 * bots show both directions of the same fault: Kimi K3 carried the legacy
 * 3/3/3 and scored 6 against a balanced bar of 8, so Auto could never send it
 * ordinary work; DGX Spark, a local Qwen 27B, carried 5/3/3 (its family's
 * 6/3/3 clamped) and scored 10, level with Opus 5 and eligible for deep work.
 *
 * This lives here because only this file knows the family table. It is
 * deliberately narrow: a triple is dropped only when it exactly matches what a
 * write-back for that model would have stored, and never when it matches a
 * role the person could have picked.
 */
export function migrateCustomBotRatings<
  T extends Pick<CustomBot, "model" | "routingProfile" | "routingProfiles" | "ratingsMigrated">,
>(bots: T[]): T[] {
  const familyFor = (model: string) => {
    const base = routingProfileForModel("custom", model);
    return { intelligence: base.intelligence, speed: base.speed, cost: base.cost };
  };
  return bots.map((bot) => {
    // Once per bot, then never again. The repair recognises a rating by its
    // shape, so leaving it armed would strip that shape a second time if the
    // person ever chose it on purpose. This is a one-time repair of what an old
    // pane wrote, not a standing rule about which triples are allowed.
    if (bot.ratingsMigrated) return bot;
    const routingProfile = withoutMachineWrittenScores(bot.routingProfile, familyFor(bot.model));
    const profiles = bot.routingProfiles;
    let routingProfiles = profiles;
    if (profiles) {
      const next: Record<string, StoredRoutingProfile> = {};
      for (const [model, profile] of Object.entries(profiles)) {
        const cleaned = withoutMachineWrittenScores(profile, familyFor(model));
        if (cleaned) next[model] = cleaned;
      }
      routingProfiles = Object.keys(next).length > 0 ? next : undefined;
    }
    const { routingProfile: _profile, routingProfiles: _profiles, ...rest } = bot;
    return {
      ...(rest as T),
      ...(routingProfile ? { routingProfile } : {}),
      ...(routingProfiles ? { routingProfiles } : {}),
      ratingsMigrated: true,
    };
  });
}

export function attachmentRequirements(attachments: ChatImage[] = []): Partial<ModelInputCapabilities> {
  const required: Partial<ModelInputCapabilities> = {};
  for (const attachment of attachments) {
    if (attachment.kind === "audio") required.audio = true;
    else if (attachment.kind === "video") {
      // Workhorse bridges attached video into timestamped keyframes for vision-capable models.
      required.images = true;
    }
    else if (attachment.kind === "document") required.documents = true;
    else if (attachment.kind === "image" || (!attachment.kind && attachment.mimeType.startsWith("image/"))) required.images = true;
  }
  return required;
}

const INPUT_KEYS: (keyof ModelInputCapabilities)[] = ["text", "images", "documents", "audio", "video"];

/**
 * Hard input needs come only from real attachments or structured requirements.
 * Prompt words such as UI, visual, or design are expertise hints, not modalities.
 * profile.inputs.images means the model can *accept* image attachments — never
 * that it can *generate* images (Grok /imagine is a separate preference below).
 */
export function mergeInputRequirements(
  attachments: ChatImage[] = [],
  requirements?: Partial<ModelInputCapabilities>,
): Partial<ModelInputCapabilities> {
  const required = attachmentRequirements(attachments);
  if (!requirements) return required;
  for (const key of INPUT_KEYS) {
    if (requirements[key]) required[key] = true;
  }
  return required;
}

/** Stock image generators only. Never infer from profile.inputs.images. */
function candidateCanGenerateImages(candidate: RoutingCandidate): boolean {
  return candidate.provider === "grok";
}

/** Why rankRoutingCandidates produced no winner. Empty when a route exists. */
export function describeRoutingMiss(
  candidates: RoutingCandidate[],
  request: RoutingRequest,
  settings: RoutingSettings,
): string {
  const required = mergeInputRequirements(request.attachments, request.requirements);
  if (candidates.length === 0) return "no connected vendors";
  const connected = candidates.filter((candidate) => candidate.connected);
  if (connected.length === 0) return "no connected vendors";
  // A vendor that is connected and cannot start is the one miss the old text
  // could not describe: it read "no capable route" while the reason — a CLI
  // missing from the desk's PATH — was known and one line long.
  const blockers = [
    ...new Set(
      connected
        .filter((candidate) => candidate.launchable === false)
        .map((candidate) => candidate.launchBlocker)
        .filter((reason): reason is string => Boolean(reason)),
    ),
  ];
  const launchable = connected.filter((candidate) => candidate.launchable !== false);
  if (launchable.length === 0) {
    return blockers.length ? `no vendor can start: ${blockers.join("; ")}` : "no vendor can start";
  }
  const skipped = blockers.length ? ` (skipped: ${blockers.join("; ")})` : "";
  const allowed = launchable.filter((candidate) => settings.allowLocal || !candidate.profile.local);
  if (allowed.length === 0) return `local models are off${skipped}`;
  const notExcluded = allowed.filter((candidate) => !routingIdentityExcluded(candidate, request.exclude));
  if (notExcluded.length === 0) return `all candidates are excluded${skipped}`;
  const roleOk = notExcluded.filter((candidate) => !isGrokBotCandidate(candidate) || grokBotAllowedOnRoute(request));
  if (roleOk.length === 0) return `all candidates are excluded${skipped}`;
  const currentModels = roleOk.filter((candidate) => !isRetiredAutoModel(candidate));
  if (currentModels.length === 0) return `Opus 5 is retired from Auto; enable Opus 5.5 or another model${skipped}`;
  const autoOk = currentModels.filter((candidate) => candidate.profile.autoRoute !== false);
  if (autoOk.length === 0) return `training models are not used for Auto${skipped}`;
  const capable = autoOk.filter((candidate) => supports(candidate.profile, required));
  if (capable.length === 0) {
    const need = INPUT_KEYS.filter((key) => required[key]);
    return `no vendor accepts ${need.join(", ") || "the required inputs"}${skipped}`;
  }
  if (request.contextNeed) {
    const roomy = capable.filter((candidate) => !candidate.contextWindow || candidate.contextWindow >= request.contextNeed!);
    if (roomy.length === 0) return `no vendor window holds this conversation${skipped}`;
  }
  return `no capable route${skipped}`;
}

/** How far into a worker's brief its slice is stated. The rest is the head's background. */
const WORKER_SLICE_HEAD = 600;

/** The slice prose a spawn tier should read, not the head's surrounding brief. */
export function routingTierSliceText(prompt: string, role?: RoutingJobRole): string {
  const trimmed = prompt.trim();
  const workerBrief = role === "builder" || role === "worker" || role === "auditor";
  if (!workerBrief) return trimmed;
  for (const line of trimmed.split(/\r?\n/)) {
    const tagged = line.match(/^\s*(?:SLICE|TASK)\s*:\s*(.+)/i);
    if (tagged?.[1]?.trim()) return tagged[1].trim().slice(0, WORKER_SLICE_HEAD);
  }
  const onlyTask = /(?:^|\n)\s*(?:your only task|task)\s*:\s*/i.exec(trimmed);
  if (onlyTask) {
    const start = onlyTask.index! + onlyTask[0].length;
    let rest = trimmed.slice(start);
    const stop = rest.search(/\.\s*(?:background:|no bugs)/i);
    if (stop >= 0) rest = rest.slice(0, stop + 1);
    return rest.trim().slice(0, WORKER_SLICE_HEAD);
  }
  return trimmed.slice(0, WORKER_SLICE_HEAD);
}

export function inferRoutingTier(
  prompt: string,
  attachments: ChatImage[] = [],
  extras?: { role?: RoutingJobRole; parentTier?: RoutingTaskTier },
): RoutingTaskTier {
  const jobRole = extras?.role === "auditor" || extras?.role === "worker" || extras?.role === "builder";
  if (
    !jobRole &&
    (extras?.parentTier === "quick" || extras?.parentTier === "balanced" || extras?.parentTier === "deep")
  ) {
    return extras.parentTier;
  }
  if (extras?.role === "auditor") return "deep";
  const text = prompt.trim();
  const lower = text.toLowerCase();
  const workerBrief = extras?.role === "builder" || extras?.role === "worker";
  // A worker's depth is the slice it was given, not the background a careful
  // head wrote around it. A MiniMax head's detailed brief for a 120-word
  // release note routed Deep on its length alone and put Fable 5.1 on it, and
  // a "no bugs" deep in the background reads as bug work.
  const sliceText = routingTierSliceText(text, extras?.role);
  const marked = workerBrief ? sliceText.toLowerCase() : lower;
  // Hard-work markers route deep even in a short prompt. All three reviews
  // agreed the safe error is expensive (frontier on trivia), not harmful (a
  // light model on "list every concurrency bug and prove linearizability").
  const deep = /\b(architect|migration|security|threat|root cause|debug|refactor|review|investigate|research|strategy|production|end[- ]to[- ]end|multi[- ]agent|bug|prove|concurrenc\w*|deadlock|race|lineariz\w*|crash|leak)\b/.test(marked);
  const creative = /\b(creative|story|narrative|poem|fiction|worldbuild|invent a|brainstorm)\b/.test(marked);
  // A short prompt with a quick keyword still is not quick when it reads like
  // code: "classify this function" deserves the balanced band, not Luna.
  const quickSource = workerBrief ? sliceText : text;
  const quick =
    quickSource.length < 180 &&
    !looksCodey(quickSource) &&
    /\b(reply|rename|format|translate|summari[sz]e|list|extract|classify|one[- ]line|quick)\b/.test(marked);
  const media = attachments.some((item) => item.kind === "audio" || item.kind === "video" || item.kind === "document");
  const long = text.length > 1200;
  if (workerBrief) {
    if (deep || creative || (media && sliceText.length > 240)) return "deep";
    if (quick && !media) return "quick";
    return "balanced";
  }
  if (deep || creative || long || (media && text.length > 240)) return "deep";
  if (quick && !media) return "quick";
  return "balanced";
}

export function effortForRoutingTier(
  provider: ProviderId,
  model: string,
  tier: RoutingTaskTier,
  override?: EffortLevel | null,
): EffortLevel | null {
  const preferred: EffortLevel = tier === "quick" ? "low" : tier === "deep" ? "high" : "medium";
  return withEffort(provider, model, override ?? preferred);
}

/**
 * Thinking level for a spawned worker.
 *
 * Explicit effort wins. A reused worker keeps the level it already has unless
 * the caller asked to change it — otherwise a second orchestrate of the same
 * bot would re-infer "review" as deep and bump medium to high. When Auto or
 * the coordinator inferred a routed effort for this slice, it overrides the
 * parent's default/assigned effort so lightweight slices do not inherit high
 * thinking unasked; a named bot with no routed effort falls back to parent.
 */
export function spawnEffortFor(input: {
  provider: ProviderId;
  model: string;
  tier: RoutingTaskTier;
  requested?: EffortLevel | null;
  routed?: EffortLevel | null;
  reused?: EffortLevel | null;
  inherited?: EffortLevel | null;
}): EffortLevel | null {
  const assigned = input.requested ?? input.reused ?? input.routed ?? input.inherited;
  return effortForRoutingTier(
    input.provider,
    input.model,
    input.tier,
    assigned,
  );
}

/**
 * Same advertised brain across vendors. Cursor Grok 4.7 and Grok Build
 * Grok 4.7 share leftover competition. Grok Bot is custom and is not this
 * family. A Cursor-prefixed id is still the same brain as ACP Grok.
 */
export function routingModelFamily(
  candidate: Pick<RoutingCandidate, "provider" | "model">,
): string {
  if (candidate.provider === "custom") return `custom:${candidate.model.toLowerCase()}`;
  const slug = normalizeModelId(candidate.provider, candidate.model).toLowerCase();
  const base = candidate.provider === "cursor" ? cursorFamilyId(slug) : slug;
  const name = base.replace(/^cursor-/, "");
  const grok = name.match(/^grok-(\d+(?:\.\d+)?)/);
  if (grok) return `grok-${grok[1]}`;
  return `${candidate.provider}:${base}`;
}

/**
 * A model name without a vendor that exists on more than one login.
 * `grok-4.7` and "Grok 4.7" qualify. `cursor-grok-4.6` is a Cursor lock.
 */
export function spawnModelFamilyKey(model: unknown): string | null {
  if (typeof model !== "string") return null;
  const raw = model.trim().toLowerCase();
  if (!raw || raw.startsWith("cursor-") || raw.startsWith("composer")) return null;
  const compact = raw.replace(/\s+/g, "-").replace(/^grok-build-/, "grok-");
  const grok = compact.match(/^grok-(\d+(?:\.\d+)?)$/);
  return grok ? `grok-${grok[1]}` : null;
}

/** Time horizon the vendor's allowance actually resets over, in ms. */
export function routingPeriodMs(capacity: RoutingCapacity | undefined, now = Date.now()): number {
  const MS_DAY = 24 * 60 * 60 * 1000;
  const MS_WEEK = 7 * MS_DAY;
  if (capacity?.period === "monthly") return 30 * MS_DAY;
  if (capacity?.period === "weekly") return MS_WEEK;
  const reset = capacity?.resetsAt ? Date.parse(capacity.resetsAt) : NaN;
  if (Number.isFinite(reset)) {
    const distance = reset - now;
    // > 14 days to reset looks monthly. <= 14 days looks weekly. Anything in
    // between leans weekly so the common Cursor 30-day case falls into the
    // monthly bucket.
    if (distance > 14 * MS_DAY) return 30 * MS_DAY;
    return MS_WEEK;
  }
  return MS_WEEK;
}

/** Time remaining until the vendor's allowance resets, in ms (Infinity when unknown). */
export function routingResetMs(capacity: RoutingCapacity | undefined, now = Date.now()): number {
  if (!capacity?.resetsAt) return Number.POSITIVE_INFINITY;
  const reset = Date.parse(capacity.resetsAt);
  if (!Number.isFinite(reset)) return Number.POSITIVE_INFINITY;
  return reset - now;
}

/**
 * Allowance draw at this instant, scaled to the vendor's real reset cadence.
 * A positive delta means spare capacity.
 */
export function weeklyDrawState(capacity: RoutingCapacity | undefined, now = Date.now()): {
  usedPercent?: number;
  expectedUsedPercent?: number;
  delta?: number;
  periodMs?: number;
  resetMs?: number;
} {
  if (capacity?.usedPercent === undefined || !Number.isFinite(capacity.usedPercent)) return {};
  const usedPercent = clamp(capacity.usedPercent, 0, 1000);
  const reset = capacity.resetsAt ? Date.parse(capacity.resetsAt) : NaN;
  const periodMs = routingPeriodMs(capacity, now);
  let elapsed = 0;
  if (Number.isFinite(reset)) {
    elapsed = clamp(1 - (reset - now) / periodMs, 0, 1);
  } else {
    const date = new Date(now);
    const day = (date.getDay() + 6) % 7;
    elapsed = clamp((day + (date.getHours() * 60 + date.getMinutes()) / 1440) / 7, 0, 1);
  }
  const expectedUsedPercent = elapsed * 100;
  const resetMs = Number.isFinite(reset) ? reset - now : undefined;
  return {
    usedPercent,
    expectedUsedPercent,
    delta: expectedUsedPercent - usedPercent,
    periodMs,
    resetMs,
  };
}

/**
 * Scale a flat reserve penalty so a vendor close to its reset window is
 * spent down rather than benched. Returns a value in [0, 1] used to weight
 * the penalty the caller wants to apply. At <=24h to reset the vendor is
 * treated as ending its period right now (1.0); at >=7 days the penalty
 * applies in full (1.0 too); it tapers off between 24h and 7d so a vendor
 * with 2 days to reset still keeps most of the original protection.
 *
 *   resetMs  <= 1 day   -> 0   (spend it down, no penalty)
 *   resetMs  >= 7 days  -> 1   (full protection)
 *   in between          -> linear interpolation from 0 to 1
 */
export function reservePenaltyWeight(resetMs: number | undefined): number {
  if (resetMs === undefined || !Number.isFinite(resetMs)) return 1;
  const MS_DAY = 24 * 60 * 60 * 1000;
  if (resetMs <= MS_DAY) return 0;
  if (resetMs >= 7 * MS_DAY) return 1;
  return (resetMs - MS_DAY) / (6 * MS_DAY);
}

/** The final day before a reset: leftover inside it evaporates, so it is spent first. */
export const EXPIRY_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Credit at the window's edge, a day out. Enough to beat a far pool's pace term on the same brain. */
export const EXPIRY_FLOOR = 24;
/** Credit at the reset itself. */
export const EXPIRY_PEAK = 48;
/** Same floor as DEFAULT_SPENT_PERCENT: at or under this much left, the pool is spent, not expiring. */
export const EXPIRY_SPENT_REMAINING = 0.5;
/** A meter older than this cannot say what is left, so it earns nothing. */
export const EXPIRY_METER_STALE_MS = 6 * 60 * 60 * 1000;
/** Leftover at which the credit is whole. */
export const EXPIRY_FINISHABLE_PERCENT = 5;
/**
 * Leftover at or under which a pool is not worth finishing: no credit, and
 * unless a known reset is more than a day away it sorts behind every live
 * row. A sliver of credit was still enough to beat an on-pace twin of the
 * same brain, whose equal profile left the capacity term as the whole
 * decision, and a pool with half a percent left cannot absorb a task however
 * close its reset. Days from a reset the same pool is not demoted: the
 * reserve penalty already prices it, and a third gate showed the blanket
 * sort burying a callable pool at 99.2% behind a model under the deep bar.
 * A fourth gate showed the other edge: with no reset known the row must
 * still sort last, or a spent prepaid balance goes first.
 */
export const EXPIRY_UNFINISHABLE_PERCENT = 1;

/**
 * How much a pool is worth for being about to reset.
 *
 * Unused leftover evaporates at the reset, so a pool inside its last day is
 * the cheapest capacity on the desk and the ranking must spend it first. The
 * product owner's rule, 2026-09-22: "the final 24h usage should prioritize
 * finishing an account nearing usage expiration and reset." That day the desk
 * had sent a review to Cursor Grok 4.7 to spare a Grok pool at 6% that reset
 * in hours, which spent Cursor's monthly ring and let the Grok leftover expire.
 *
 * Zero unless the reset is inside the window, the pool is not spent, and the
 * meter was read recently enough to be believed. Otherwise a base that rises
 * from the floor at the window's edge to the peak at the reset, plus a small
 * term for how much is left, so two pools in the same hour still split on
 * which has more to finish.
 */
export function expiryCredit(input: {
  resetMs?: number;
  usedPercent?: number;
  observedAtMs?: number;
  now: number;
  staleAfterMs?: number;
}): number {
  const { resetMs, usedPercent } = input;
  if (resetMs === undefined || !Number.isFinite(resetMs) || resetMs <= 0 || resetMs > EXPIRY_WINDOW_MS) return 0;
  if (usedPercent === undefined || !Number.isFinite(usedPercent)) return 0;
  const remaining = 100 - usedPercent;
  if (remaining <= EXPIRY_SPENT_REMAINING) return 0;
  const staleAfter = input.staleAfterMs ?? EXPIRY_METER_STALE_MS;
  const observed = input.observedAtMs;
  if (observed === undefined || !Number.isFinite(observed) || input.now - observed > staleAfter) return 0;
  const closeness = 1 - resetMs / EXPIRY_WINDOW_MS;
  const base = EXPIRY_FLOOR + (EXPIRY_PEAK - EXPIRY_FLOOR) * closeness;
  const pile = Math.min(remaining, 50) * 0.15 * (0.5 + 0.5 * closeness);
  // The credit is for finishing what is there. Nothing at or under the
  // unfinishable line, whole from the finishable line up, and in step between.
  const finishable = clamp(
    (remaining - EXPIRY_UNFINISHABLE_PERCENT) / (EXPIRY_FINISHABLE_PERCENT - EXPIRY_UNFINISHABLE_PERCENT),
    0,
    1,
  );
  return (base + pile) * finishable;
}

/** The credit a candidate earns now, read off its own capacity. */
export function candidateExpiryCredit(capacity: RoutingCapacity | undefined, now: number): number {
  if (!capacity) return 0;
  const observed = capacity.observedAt ? Date.parse(capacity.observedAt) : NaN;
  return expiryCredit({
    resetMs: routingResetMs(capacity, now),
    usedPercent: capacity.usedPercent,
    observedAtMs: Number.isFinite(observed) ? observed : undefined,
    now,
  });
}

/**
 * A nearly empty row ranks on its score only when a known reset is more than
 * a day away: the reserve penalty prices it and Watch may still call it.
 * Inside the window, past the reset, or with no reset known, it sorts behind
 * every live row: it cannot absorb the work, and nothing is lost by leaving
 * it. An unknown gauge is not an empty one.
 */
function routingRowLive(row: { usedPercent?: number; capacity?: RoutingCapacity }, now: number): boolean {
  if (row.usedPercent === undefined || row.usedPercent < 100 - EXPIRY_UNFINISHABLE_PERCENT) return true;
  const resetMs = routingResetMs(row.capacity, now);
  return Number.isFinite(resetMs) && resetMs > EXPIRY_WINDOW_MS;
}

function sameRoutingIdentity(
  current: Pick<RoutingCandidate, "provider" | "model" | "customBotId">,
  candidate: Pick<RoutingCandidate, "provider" | "model" | "customBotId">,
): boolean {
  if (current.provider !== candidate.provider || current.customBotId !== candidate.customBotId) return false;
  if (current.provider === "cursor") return cursorFamilyId(current.model) === cursorFamilyId(candidate.model);
  return current.model === candidate.model;
}

function supports(profile: ModelRoutingProfile, required: Partial<ModelInputCapabilities>): boolean {
  return Object.entries(required).every(([key, needed]) => !needed || profile.inputs[key as keyof ModelInputCapabilities]);
}

function extraPoolAssignment(
  profile: ModelRoutingProfile,
  domain: TaskDomain,
  tier: RoutingTaskTier,
): number {
  const extraPool =
    profile.cost >= 5 &&
    (profile.strengths?.includes("visual") === true || profile.strengths?.includes("writing") === true);
  if (!extraPool) return 0;
  if (domain === "visual" || domain === "writing" || domain === "image-generation") return 6;
  return tier === "deep" ? -2 : -6;
}

function requiredIntelligence(tier: RoutingTaskTier): number {
  if (tier === "deep") return 10;
  if (tier === "quick") return 4;
  return 8;
}

/** Tally Learning outcome events. A live completed run is not verified. */
export function outcomesFromLearningEvents(
  events: Array<{
    kind?: string;
    tombstone?: boolean;
    purged?: boolean;
    provider?: ProviderId;
    model?: string;
    customBotId?: string;
    payload?: Record<string, unknown>;
  }>,
): RoutingOutcomeTally[] {
  const map = new Map<string, RoutingOutcomeTally>();
  for (const event of events) {
    if (event.kind !== "outcome" || event.tombstone || event.purged) continue;
    if (!event.provider || !event.model?.trim()) continue;
    const evidenceClass = String(event.payload?.evidenceClass ?? "");
    const signals = event.payload?.signals;
    const verification = outcomeVerification(signals && typeof signals === "object" ? signals : {});
    const status = String(event.payload?.status ?? event.payload?.outcome ?? "").toLowerCase();
    const verifiedSuccess = evidenceClass
      ? evidenceClass === "verified-success" && status === "completed" && verification === "positive"
      : status === "completed" && verification === "positive";
    const verifiedFailure = evidenceClass
      ? evidenceClass === "verified-failure" && verification === "negative"
      : verification === "negative";
    if (!verifiedSuccess && !verifiedFailure) continue;
    const key = `${event.provider}\0${event.model}\0${event.customBotId ?? ""}`;
    const current = map.get(key) ?? {
      provider: event.provider,
      model: event.model,
      customBotId: event.customBotId,
      verifiedSuccesses: 0,
      verifiedFailures: 0,
    };
    if (verifiedFailure) current.verifiedFailures += 1;
    else current.verifiedSuccesses += 1;
    map.set(key, current);
  }
  return [...map.values()];
}

function promptLengthBucket(prompt: string): RoutingTaskSignatureV1["promptLength"] {
  const length = prompt.trim().length;
  if (length === 0) return "empty";
  if (length < 180) return "short";
  if (length <= 1_200) return "medium";
  return "long";
}

function contextNeedBucket(contextNeed?: number): RoutingTaskSignatureV1["contextNeed"] {
  if (!contextNeed) return "unknown";
  if (contextNeed < 32_000) return "small";
  if (contextNeed < 128_000) return "medium";
  return "large";
}

export function routingTaskSignature(request: RoutingRequest): RoutingTaskSignatureV1 {
  const attachmentKinds: RoutingTaskSignatureV1["attachmentKinds"] = {};
  for (const attachment of request.attachments ?? []) {
    const kind = attachment.kind ?? "image";
    attachmentKinds[kind] = (attachmentKinds[kind] ?? 0) + 1;
  }
  const requirements = Object.fromEntries(
    Object.entries(request.requirements ?? {}).filter(([, required]) => required === true),
  ) as Partial<ModelInputCapabilities>;
  return {
    version: ROUTING_EVIDENCE_VERSION,
    tier:
      request.tier ??
      inferRoutingTier(request.prompt, request.attachments, { role: request.role, parentTier: request.parentTier }),
    domain: request.taskDomain ?? inferTaskDomain(request.prompt, request.attachments),
    role: request.role,
    promptLength: promptLengthBucket(request.prompt),
    attachmentKinds,
    requirements,
    contextNeed: contextNeedBucket(request.contextNeed),
    explicitTier: request.tier !== undefined,
  };
}

/**
 * Privacy-safe evidence for both live Auto decisions and manual shadow
 * recommendations. The prompt never enters the payload; only bounded task
 * characteristics and model identities are retained.
 */
export function routingDecisionEvidence(input: {
  candidates: RoutingCandidate[];
  request: RoutingRequest;
  settings: RoutingSettings;
  botKnowledge?: BotKnowledgeSettings;
  selected: Pick<RoutingCandidate, "provider" | "model" | "customBotId">;
  mode: RoutingEvidenceMode;
  source: RoutingEvidenceSource;
}): RoutingDecisionEvidenceV1 | null {
  const ranked = rankRoutingCandidates(input.candidates, input.request, input.settings, input.botKnowledge);
  const recommendation = ranked[0];
  if (!recommendation) return null;
  const runnerUp = ranked[1];
  const selected = {
    provider: input.selected.provider,
    model: input.selected.model,
    ...(input.selected.customBotId ? { customBotId: input.selected.customBotId } : {}),
  };
  return {
    routingEvidenceVersion: ROUTING_EVIDENCE_VERSION,
    policyVersion: ROUTING_POLICY_VERSION,
    mode: input.mode,
    source: input.source,
    task: routingTaskSignature(input.request),
    selected,
    recommendation: {
      provider: recommendation.provider,
      model: recommendation.model,
      ...(recommendation.customBotId ? { customBotId: recommendation.customBotId } : {}),
      score: recommendation.score,
    },
    ...(runnerUp
      ? {
          runnerUp: {
            provider: runnerUp.provider,
            model: runnerUp.model,
            ...(runnerUp.customBotId ? { customBotId: runnerUp.customBotId } : {}),
            score: runnerUp.score,
          },
          margin: Math.round((recommendation.score - runnerUp.score) * 10) / 10,
        }
      : {}),
    eligibleCandidateCount: ranked.length,
    selectedMatchesRecommendation: sameRoutingIdentity(selected, recommendation),
  };
}

function outcomeFor(
  candidate: Pick<RoutingCandidate, "provider" | "model" | "customBotId">,
  outcomes: RoutingOutcomeTally[] = [],
): RoutingOutcomeTally | undefined {
  return outcomes.find(
    (row) =>
      row.provider === candidate.provider &&
      row.customBotId === candidate.customBotId &&
      (row.model === candidate.model ||
        (candidate.provider === "cursor" && cursorFamilyId(row.model) === cursorFamilyId(candidate.model))),
  );
}

/** Small desk-memory tilt. Leftover still splits two families that both fit. */
function outcomeTilt(tally: RoutingOutcomeTally | undefined): number {
  if (!tally) return 0;
  return clamp((tally.verifiedSuccesses - tally.verifiedFailures) * 1.5, -8, 8);
}

/** Why a candidate never reached scoring. Undefined means it did. */
export type RoutingSkipReason =
  | "not launchable"
  | "holding"
  | "local off"
  | "inputs"
  | "excluded"
  | "grok-bot"
  | "retired"
  | "test-only"
  | "context";

/**
 * The one place a candidate is refused, so the ranker and the decision log can
 * never drift about why. Order is the order the ranker applied.
 */
export function routingSkipReason(
  candidate: RoutingCandidate,
  request: RoutingRequest,
  settings: RoutingSettings,
  required: Partial<ModelInputCapabilities>,
): RoutingSkipReason | undefined {
  // Connected is not launchable. A vendor whose CLI is missing cannot be
  // assigned work, however well it scores.
  if (candidate.launchable === false) return "not launchable";
  if (!candidate.connected) return "holding";
  if (!settings.allowLocal && candidate.profile.local) return "local off";
  if (!supports(candidate.profile, required)) return "inputs";
  if (routingIdentityExcluded(candidate, request.exclude)) return "excluded";
  if (isGrokBotCandidate(candidate) && !grokBotAllowedOnRoute(request)) return "grok-bot";
  if (isRetiredAutoModel(candidate)) return "retired";
  if (candidate.profile.autoRoute === false) return "test-only";
  if (candidate.shortWindow?.usedPercent !== undefined) {
    const now = request.now ?? Date.now();
    if (
      burstWindowBlocksCall(
        {
          usedPercent: candidate.capacity?.usedPercent ?? 0,
          leftPercent: Math.max(0, 100 - (candidate.capacity?.usedPercent ?? 0)),
          period: candidate.capacity?.period ?? "weekly",
          prepaidBalance: 0,
          ...(candidate.shortWindow.observedAt ? { observedAt: candidate.shortWindow.observedAt } : {}),
          products: [
            {
              product: "five_hour",
              label: "5h",
              usagePercent: candidate.shortWindow.usedPercent,
              ...(candidate.shortWindow.resetsAt ? { resetsAt: candidate.shortWindow.resetsAt } : {}),
            },
          ],
        },
        0.5,
        now,
      ).blocked
    ) {
      return "holding";
    }
  }
  // A model that cannot hold the conversation is not a worse pick, it is a
  // failed send. Routing never knew the window before, so a 300k thread
  // could rank onto a 128k bot and die on arrival.
  if (request.contextNeed && candidate.contextWindow && candidate.contextWindow < request.contextNeed) return "context";
  return undefined;
}

const ORCHESTRATION_PEER_BAND = 3;

/**
 * The most quality counts for on each tier, out of 100. Quick work stops
 * paying for quality at 40, about a board's twelfth place: a quick reply does
 * not need a leader, so cost and speed decide it. Balanced and deep work count
 * every point, so the frontier is never ranked level with a model half as
 * good; GPT-6 Astra once sat below GPT-5.6 Sol on balanced coding because
 * quality stopped counting at 7 of 10.
 */
const ORCHESTRATION_QUALITY_CAP: Record<RoutingTaskTier, number> = { quick: 40, balanced: 100, deep: 100 };
/**
 * Domain points given up for each doubling of what a typical run costs over the
 * cheapest row that clears the bar and can take work now: list price per input
 * and output token times the desk's typical run, scaled by what the model's own
 * runs take. Uncapped, so two dear models keep their order.
 */
const ORCHESTRATION_COST_WEIGHT: Record<RoutingTaskTier, number> = { quick: 9, balanced: 3.5, deep: 1.5 };
/** A run priced below this reads as this, so a free row cannot make every other one infinitely dear. */
const MIN_RUN_COST_USD = 0.001;
/** How much a pool's plan terms count against quality on each tier. */
const ORCHESTRATION_PLAN_WEIGHT: Record<RoutingTaskTier, number> = { quick: 1.5, balanced: 1, deep: 0.5 };
/**
 * Domain points gained for each doubling of speed over the desk's median (or
 * lost for each halving): what a quick job is for, a tiebreaker on balanced
 * work, and nothing on deep work, where the best answer is worth the wait.
 */
const ORCHESTRATION_SPEED_WEIGHT: Record<RoutingTaskTier, number> = { quick: 6, balanced: 2.5, deep: 0 };
/** How far measured speed can move a row, in doublings either way. */
const MAX_SPEED_DOUBLINGS = 2;

/** What each tier weighs, for anyone reading a ranking: the bar, the quality cap, and what cost, speed and plan terms are worth. */
export type OrchestrationTierWeights = {
  tier: RoutingTaskTier;
  bar: number;
  qualityCap: number;
  costPerDoubling: number;
  speedPerDoubling: number;
  planWeight: number;
};

export function orchestrationTierWeights(tier: RoutingTaskTier): OrchestrationTierWeights {
  const bar = domainIntelligenceBar(tier);
  return {
    tier,
    bar,
    qualityCap: ORCHESTRATION_QUALITY_CAP[tier],
    costPerDoubling: ORCHESTRATION_COST_WEIGHT[tier],
    speedPerDoubling: ORCHESTRATION_SPEED_WEIGHT[tier],
    planWeight: ORCHESTRATION_PLAN_WEIGHT[tier],
  };
}

/** Depth saved on Bot knowledge. Missing or junk means the slider has not been set. */
export function savedBotKnowledgeDepth(botKnowledge: { depth?: unknown } | null | undefined): RoutingTaskTier | undefined {
  if (!botKnowledge || typeof botKnowledge !== "object") return undefined;
  const depth = (botKnowledge as { depth?: unknown }).depth;
  return depth === "quick" || depth === "balanced" || depth === "deep" ? depth : undefined;
}

/**
 * Put a depth that survived in the raw desk file back onto settings.
 * normalize drops unknown bot-knowledge fields, and drops the object entirely
 * when the only thing saved is this depth.
 */
export function withBotKnowledgeDepth<T extends { botKnowledge?: object | undefined }>(settings: T, rawSettings: unknown): T {
  const raw = rawSettings && typeof rawSettings === "object" ? (rawSettings as { botKnowledge?: unknown }).botKnowledge : undefined;
  const depth = savedBotKnowledgeDepth(raw && typeof raw === "object" ? (raw as { depth?: unknown }) : undefined);
  if (!depth) return settings;
  return {
    ...settings,
    botKnowledge: { ...(settings.botKnowledge ?? {}), depth },
  } as T;
}

/** One sentence per tier: "Quick: any bot; quality counts up to 40; …". */
export function orchestrationTierNote(tier: RoutingTaskTier): string {
  const weights = orchestrationTierWeights(tier);
  const name = tier === "quick" ? "Quick" : tier === "deep" ? "Deep" : "Balanced";
  const bar = weights.bar <= 1 ? "any bot" : `${weights.bar}/100 to qualify`;
  const quality = weights.qualityCap >= 100 ? "every point of quality counts" : `quality counts up to ${weights.qualityCap}`;
  const speed = weights.speedPerDoubling > 0 ? `each doubling of speed +${weights.speedPerDoubling}` : "speed does not count";
  return `${name}: ${bar}; ${quality}; each doubling of run cost −${weights.costPerDoubling}; ${speed}; a full week or month −${PLAN_USAGE_POINTS}, a full 5h window −${SHORT_USAGE_POINTS}, then plan terms ×${weights.planWeight}.`;
}

/**
 * How far a model's measured draw moves what its typical run costs: its median
 * run over the desk's, capped both ways so a few odd runs cannot swing a pick.
 */
const DRAW_RATIO_CEILING = 4;
const DRAW_RATIO_FLOOR = 0.5;
/** Points a pool gives up for each worker already running on it, so a squad spreads over the desk. */
const ORCHESTRATION_BUSY_POINTS = 6;
/**
 * Points a 5h window takes off as it fills past the tight mark, at 100%. A
 * worker that stalls mid-task for hours costs more than a wide gap in
 * quality, so a window about to stall one outweighs Opus 5's lead over
 * GPT-5.6 Sol on coding.
 */
const SHORT_WINDOW_POINTS = 60;
/**
 * Points a weekly or monthly plan gives up when it is fully used, before the
 * tier's plan weight. Eight stays under a seven-point quality gap on balanced
 * work when one pool is seventy points further through its plan, so a clearly
 * better model is not dropped only for being further along.
 */
export const PLAN_USAGE_POINTS = 8;
/**
 * Points a 5h window gives up when it is fully used, before the tier's plan
 * weight. The stall past 90% is still SHORT_WINDOW_POINTS. A window that
 * resets inside the grace costs nothing: it is about to clear.
 */
export const SHORT_USAGE_POINTS = 4;
/** What a pool's plan terms are worth, out of 100: leftover about to expire, pace, the reserve, no meter. */
const EXPIRING_POINTS_MAX = 15;
const EXCESS_PACE_POINTS = 7.5;
const BEHIND_PACE_POINTS = 5;
const RESERVE_POINTS = 20;
const UNMETERED_POINTS = 2.5;
/** A 5h window at or past this is close to stalling a worker mid-task... */
const SHORT_WINDOW_TIGHT_PERCENT = 90;
/** ...unless it resets this soon. */
const SHORT_WINDOW_GRACE_MS = 20 * 60 * 1000;

/** Points a week or month already used takes off, before the tier's plan weight. */
export function planUsageDeduction(usedPercent: number | undefined): number {
  if (usedPercent === undefined || !Number.isFinite(usedPercent)) return 0;
  return oneDecimal((clamp(usedPercent, 0, 100) / 100) * PLAN_USAGE_POINTS);
}

/** Points a 5h window already used takes off. Zero when the window resets inside the grace. */
export function shortUsageDeduction(usedPercent: number | undefined, resetMs: number): number {
  if (usedPercent === undefined || !Number.isFinite(usedPercent)) return 0;
  if (Number.isFinite(resetMs) && resetMs <= SHORT_WINDOW_GRACE_MS) return 0;
  return oneDecimal((clamp(usedPercent, 0, 100) / 100) * SHORT_USAGE_POINTS);
}

/** Which allowance a candidate draws on. Two workers on one pool share its leftover and its rate window. */
export function routingPoolKey(candidate: Pick<RoutingCandidate, "provider" | "model" | "customBotId">): string {
  if (candidate.provider === "custom") return `bot:${candidate.customBotId ?? candidate.model.toLowerCase()}`;
  if (candidate.provider === "cursor") return cursorWatchLane(candidate.model);
  if (candidate.provider === "gemini") return agyWatchKey(candidate.model);
  return candidate.provider;
}

/** How long a fresh route counts as load before its worker shows up as running. */
export const RECENT_ROUTE_MS = 45_000;

/**
 * Workers on each pool right now: running desk workers, plus routes handed out
 * in the last few seconds whose workers have not started yet. A wave of
 * parallel spawns then spreads over the desk instead of piling onto one pool.
 */
export function activeRouteLoad(
  sessions: ReadonlyArray<{
    provider: ProviderId;
    model: string;
    customBotId?: string;
    agentRun?: { status?: string } | null;
  }>,
  recent: ReadonlyArray<{ key: string; at: number }> = [],
  now = Date.now(),
): Record<string, number> {
  const load: Record<string, number> = {};
  for (const session of sessions) {
    if (session.agentRun?.status !== "running") continue;
    const key = routingPoolKey(session);
    load[key] = (load[key] ?? 0) + 1;
  }
  for (const item of recent) {
    if (now - item.at > RECENT_ROUTE_MS) continue;
    load[item.key] = (load[item.key] ?? 0) + 1;
  }
  return load;
}

/**
 * The rows a coordinator's model name refers to: the exact id, the desk's
 * display name, or a model family named without a vendor.
 */
export function candidatesNamedBy(
  candidates: RoutingCandidate[],
  input: { provider?: ProviderId; model?: string },
): RoutingCandidate[] {
  const raw = input.model?.trim().toLowerCase() ?? "";
  if (!raw) return [];
  const canonicalCustom = canonicalCustomModelQuery(raw).toLowerCase();
  const family = spawnModelFamilyKey(raw);
  return candidates.filter((row) => {
    if (input.provider && row.provider !== input.provider) return false;
    const id = normalizeModelId(row.provider, row.model).toLowerCase();
    const display = modelName(row.provider, row.model).toLowerCase();
    if (id === raw || row.model.toLowerCase() === raw || row.label.toLowerCase() === raw) return true;
    if (display === raw) return true;
    if (row.provider === "custom" && (row.model.toLowerCase() === canonicalCustom || display === canonicalCustom)) {
      return true;
    }
    if (normalizeModelId(row.provider, raw).toLowerCase() === id) return true;
    return family !== null && routingModelFamily(row) === family;
  });
}

export type OrchestrationPace = "spare" | "on pace" | "behind";

/** The terms one pool is judged on for one Orchestrate or Mission spawn. */
export type OrchestrationTerms = {
  domain: TaskDomain;
  tier: RoutingTaskTier;
  /** Thinking level this route would run at. Scores are read for that run. */
  effort: EffortLevel | null;
  /** Domain score (1–10) and where it came from. The bar is read against this. */
  fit: ResolvedDomainScore;
  /** Agent Arena score, when that arena rates this model. */
  agentic?: { score: number; source: string };
  /** Fit with the agentic share mixed in for a spawn. What ranking weighs. */
  quality: number;
  /** This model's measured draw per run, and the capped ratio that scales its run cost. */
  draw?: CandidateRunDraw & { applied: number };
  /** List price, and what a typical run on this desk costs at it. */
  cost: ResolvedModelPrice & { perRun: number };
  /**
   * Speed in doublings over the desk's median: measured from this model's own
   * finished runs when there are enough, otherwise its family's speed rating
   * (5 of 5 is one doubling up, 1 of 5 one down).
   */
  speed: { doublings: number; measured: boolean; outputPerSecond?: number; rating: number; label: string };
  /** Older rows of this model's line on the same plan that this row stands in for. */
  supersedes?: Array<Pick<RoutingCandidate, "provider" | "model" | "customBotId" | "label">>;
  /** The bar this spawn had to clear. */
  bar: number;
  plan: {
    usedPercent?: number;
    expectedUsedPercent?: number;
    resetsInMs?: number;
    period?: RoutingCapacity["period"];
    pace?: OrchestrationPace;
    /** Leftover that disappears at a reset inside the next day. */
    expiring: boolean;
    /** Inside the reserve the owner set aside, with days still to run. */
    reserve: boolean;
    /** No meter: a local box, or a plan whose gauge never moves. */
    unmetered: boolean;
    shortWindowUsedPercent?: number;
    shortWindowResetsInMs?: number;
    /** Workers already running on this pool. */
    busy: number;
    /** Points taken off because this much of the week or month is already used, before the tier weight. */
    usagePoints: number;
    /** Points taken off because this much of the 5h window is already used, before the tier weight. */
    shortUsagePoints: number;
  };
  /** Domain points: quality after the tier's headroom, the cost premium, and the plan terms after the tier's weight. */
  points: { quality: number; cost: number; speed: number; plan: number };
  /** The number rows are ordered by. */
  considerate: number;
  /** A coordinator named this row and it cleared the bar. */
  coordinatorPick: boolean;
  why: string[];
};

function paceOf(delta: number | undefined): OrchestrationPace | undefined {
  if (delta === undefined || !Number.isFinite(delta)) return undefined;
  if (delta >= 10) return "spare";
  if (delta <= -10) return "behind";
  return "on pace";
}

function oneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/** "84k", "1.2M". */
function tokenCount(tokens: number): string {
  if (tokens >= 1_000_000) return `${oneDecimal(tokens / 1_000_000)}M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}k`;
  return String(Math.round(tokens));
}

type OrchestrationFit = {
  terms: Omit<OrchestrationTerms, "bar" | "points" | "considerate" | "coordinatorPick">;
  /** Raw plan points. The ranker weights them by tier. */
  planPoints: number;
};

/** Fit and plan terms for one candidate, before the ranker knows the bar or the cheapest row. */
function orchestrationFit(
  candidate: RoutingCandidate,
  input: {
    tier: RoutingTaskTier;
    domain: TaskDomain;
    role?: RoutingJobRole;
    settings: RoutingSettings;
    now: number;
    busy: number;
    effortHint?: EffortLevel | null;
    typicalRun?: TypicalRun;
    botKnowledge?: BotKnowledgeSettings;
  },
): OrchestrationFit {
  const effort = effortForRoutingTier(candidate.provider, candidate.model, input.tier, input.effortHint ?? null);
  const manual = botKnowledgeRubricForModel(
    input.botKnowledge,
    candidate.provider,
    candidate.model,
    candidate.customBotId,
  )?.domainScores?.[input.domain];
  const fit: ResolvedDomainScore =
    manual !== undefined
      ? { score: manual, source: MANUAL_RUBRIC_SOURCE, origin: "desk-table" }
      : resolveDomainScore(candidate.provider, candidate.model, input.domain, candidate.profile.intelligence, effort);
  const agentic = publishedAgenticScore(candidate.provider, candidate.model, effort) ?? undefined;
  // The domain score already carries the Agent Arena (see resolveDomainScore),
  // and a score set on the rubric is the owner's word for the whole thing.
  const quality = fit.score;
  const why: string[] = [`${input.domain} ${fit.score}/100 (${fit.source})`];
  const runDraw = candidate.draw
    ? { ...candidate.draw, applied: clamp(candidate.draw.ratio, DRAW_RATIO_FLOOR, DRAW_RATIO_CEILING) }
    : undefined;
  const price = resolveModelPrice(candidate.provider, candidate.model, candidate.profile.cost);
  const perRun = typicalRunCost(price, input.typicalRun ?? DEFAULT_TYPICAL_RUN) * (runDraw?.applied ?? 1);
  why.push(
    `about ${runCostLabel(perRun)} a typical run (${price.published ? priceLabel(price) : price.source})`,
  );
  if (runDraw) {
    why.push(`about ${tokenCount(runDraw.medianTokens)} tokens a finished run over ${runDraw.runs} runs, ${oneDecimal(runDraw.ratio)}× the desk's median`);
  }
  const measuredSpeed = runDraw?.speedRatio !== undefined && runDraw.outputPerSecond !== undefined;
  const speed = measuredSpeed
    ? {
        doublings: oneDecimal(clamp(Math.log2(runDraw!.speedRatio!), -MAX_SPEED_DOUBLINGS, MAX_SPEED_DOUBLINGS)),
        measured: true,
        outputPerSecond: runDraw!.outputPerSecond!,
        rating: candidate.profile.speed,
        label: `${Math.round(runDraw!.outputPerSecond!)} tok/s here`,
      }
    : {
        doublings: (candidate.profile.speed - 3) / 2,
        measured: false,
        rating: candidate.profile.speed,
        label: `speed ${candidate.profile.speed}/5 (family)`,
      };
  why.push(
    speed.measured
      ? `${speed.label}, ${oneDecimal(runDraw!.speedRatio!)}× the desk's median`
      : `${speed.label}, until three runs here time it`,
  );
  const unmetered = Boolean(candidate.paceUnmetered || candidate.profile.local);
  const draw = weeklyDrawState(candidate.capacity, input.now);
  const resetMs = routingResetMs(candidate.capacity, input.now);
  let planPoints = 0;
  let expiring = false;
  let reserve = false;
  if (unmetered) {
    planPoints += UNMETERED_POINTS;
    why.push("no meter to spend down");
  } else if (input.settings.capacityAware && draw.usedPercent !== undefined) {
    const expiry = candidateExpiryCredit(candidate.capacity, input.now);
    if (expiry > 0) {
      expiring = true;
      planPoints += Math.min(EXPIRING_POINTS_MAX, (expiry / 32) * 10);
      why.push(`${Math.round(100 - draw.usedPercent)}% left expires in ${expiryHoursLabel(resetMs)}`);
    } else if (draw.delta !== undefined) {
      const delta = clamp(draw.delta, -50, 50);
      if (input.settings.preferExcess) planPoints += (delta / 50) * EXCESS_PACE_POINTS;
      else if (delta < 0) planPoints += (delta / 50) * BEHIND_PACE_POINTS;
    }
    if (draw.usedPercent >= 100 - input.settings.reservePercent) {
      const weight = reservePenaltyWeight(draw.resetMs);
      if (weight > 0) {
        reserve = true;
        planPoints -= RESERVE_POINTS * weight;
        why.push(`inside the ${input.settings.reservePercent}% reserve`);
      }
    }
  }
  const usagePoints = unmetered || !input.settings.capacityAware ? 0 : planUsageDeduction(draw.usedPercent);
  if (usagePoints > 0) {
    planPoints -= usagePoints;
    const period = candidate.capacity?.period === "monthly" ? "month" : candidate.capacity?.period === "weekly" ? "week" : "plan";
    why.push(`${Math.max(0, 100 - Math.round(clamp(draw.usedPercent ?? 0, 0, 100)))}% of this ${period} left, −${usagePoints}`);
  }
  const short = candidate.shortWindow;
  const shortResetMs = routingResetMs(short, input.now);
  const shortUsagePoints = shortUsageDeduction(short?.usedPercent, shortResetMs);
  if (shortUsagePoints > 0) planPoints -= shortUsagePoints;
  const shortTight =
    short?.usedPercent !== undefined &&
    short.usedPercent >= SHORT_WINDOW_TIGHT_PERCENT &&
    !(Number.isFinite(shortResetMs) && shortResetMs <= SHORT_WINDOW_GRACE_MS);
  if (shortTight && short?.usedPercent !== undefined) {
    planPoints -= SHORT_WINDOW_POINTS * clamp((short.usedPercent - SHORT_WINDOW_TIGHT_PERCENT) / (100 - SHORT_WINDOW_TIGHT_PERCENT), 0, 1);
    why.push(`5h window ${Math.max(0, 100 - Math.round(short.usedPercent))}% left`);
  } else if (shortUsagePoints > 0 && short?.usedPercent !== undefined) {
    why.push(`5h window ${Math.max(0, 100 - Math.round(short.usedPercent))}% left, −${shortUsagePoints}`);
  }
  if (input.busy > 0) {
    planPoints -= ORCHESTRATION_BUSY_POINTS * input.busy;
    why.push(`${input.busy} worker${input.busy === 1 ? "" : "s"} already on this pool`);
  }
  const pace = unmetered ? undefined : paceOf(draw.delta);
  if (pace && !expiring) {
    why.push(pace === "spare" ? "spare leftover for the time left" : pace === "behind" ? "spending faster than its pace" : "on pace");
  }
  return {
    terms: {
      domain: input.domain,
      tier: input.tier,
      effort,
      fit,
      ...(agentic ? { agentic } : {}),
      quality,
      ...(runDraw ? { draw: runDraw } : {}),
      cost: { ...price, perRun },
      speed,
      plan: {
        ...(draw.usedPercent !== undefined ? { usedPercent: draw.usedPercent } : {}),
        ...(draw.expectedUsedPercent !== undefined ? { expectedUsedPercent: oneDecimal(draw.expectedUsedPercent) } : {}),
        ...(Number.isFinite(resetMs) ? { resetsInMs: resetMs } : {}),
        ...(candidate.capacity?.period ? { period: candidate.capacity.period } : {}),
        ...(pace ? { pace } : {}),
        expiring,
        reserve,
        unmetered,
        ...(short?.usedPercent !== undefined ? { shortWindowUsedPercent: short.usedPercent } : {}),
        ...(Number.isFinite(shortResetMs) ? { shortWindowResetsInMs: shortResetMs } : {}),
        busy: input.busy,
        usagePoints,
        shortUsagePoints,
      },
      why,
    },
    planPoints,
  };
}

function sameCandidateIdentity(
  a: Pick<RoutingCandidate, "provider" | "model" | "customBotId">,
  b: Pick<RoutingCandidate, "provider" | "model" | "customBotId">,
): boolean {
  return a.provider === b.provider && a.model === b.model && (a.customBotId ?? "") === (b.customBotId ?? "");
}

/**
 * Orchestrate and Mission spawns. Every row that can take the work is scored
 * for this domain at the thinking level it would run at; rows under the tier's
 * bar drop out, and the bar never sits above the best row, so a domain nobody
 * on the desk is great at still routes to the best there is. The rest are
 * ordered by quality (capped on quick work, so a quick job does not
 * burn a frontier pool), less the cost premium, plus the plan terms weighted
 * by tier: leftover about to expire, pace against the days left, how much of
 * the week or month is already used, the reserve, a 5h window filling up and
 * one close to full, and workers already running on the pool.
 */
/** Quality, cost, speed, and plan for one tier. Cost is a positive deduction. Considerate is quality − cost + speed + plan. */
export type TierVariableLine = {
  quality: number;
  cost: number;
  speed: number;
  plan: number;
  considerate: number;
};

export function tierVariableLine(
  tier: RoutingTaskTier,
  input: { quality: number; costDoublings: number; speedDoublings: number; planPoints: number },
): TierVariableLine {
  const qualityPoints = Math.min(input.quality, ORCHESTRATION_QUALITY_CAP[tier]);
  const costPoints = ORCHESTRATION_COST_WEIGHT[tier] * Math.max(0, input.costDoublings);
  const speedWeight = ORCHESTRATION_SPEED_WEIGHT[tier];
  const speedPoints = speedWeight > 0 ? speedWeight * input.speedDoublings : 0;
  const planWeighted = ORCHESTRATION_PLAN_WEIGHT[tier] * input.planPoints;
  return {
    quality: oneDecimal(qualityPoints),
    cost: oneDecimal(costPoints),
    speed: oneDecimal(speedPoints),
    plan: oneDecimal(planWeighted),
    considerate: oneDecimal(qualityPoints - costPoints + speedPoints + planWeighted),
  };
}

function rankOrchestrationCandidates(
  scorable: RoutingCandidate[],
  request: RoutingRequest,
  settings: RoutingSettings,
  context: { tier: RoutingTaskTier; domain: TaskDomain; wantsImageGen: boolean; botKnowledge?: BotKnowledgeSettings },
): RankedRoutingCandidate[] {
  const now = request.now ?? Date.now();
  let pool = scorable;
  if (context.domain === "image-generation" || context.wantsImageGen) {
    const makers = pool.filter((candidate) => candidateCanGenerateImages(candidate));
    if (makers.length > 0) pool = makers;
  }
  if (pool.length === 0) return [];
  const fits = pool.map((candidate) => ({
    candidate,
    ...orchestrationFit(candidate, {
      tier: context.tier,
      domain: context.domain,
      role: request.role,
      settings,
      now,
      busy: request.activeLoad?.[routingPoolKey(candidate)] ?? 0,
      effortHint: request.effortHint,
      ...(request.typicalRun ? { typicalRun: request.typicalRun } : {}),
      botKnowledge: context.botKnowledge,
    }),
  }));
  const best = Math.max(...fits.map((row) => row.terms.fit.score));
  const bar = Math.min(domainIntelligenceBar(context.tier), best);
  const clearing = fits.filter((row) => row.terms.fit.score >= bar);
  // An older generation of a model on the same plan gives way to a newer one
  // that can take the work and scores at least as well here: the same
  // allowance buys the better, and usually leaner, model.
  type Fit = (typeof fits)[number];
  const successorOf = new Map<Fit, Fit>();
  for (const older of clearing) {
    const successors = clearing.filter(
      (newer) =>
        newer !== older &&
        routingPoolKey(newer.candidate) === routingPoolKey(older.candidate) &&
        isNewerGeneration(newer.candidate, older.candidate) &&
        newer.terms.quality >= older.terms.quality &&
        routingRowLive({ usedPercent: newer.terms.plan.usedPercent, capacity: newer.candidate.capacity }, now),
    );
    if (successors.length > 0) {
      successorOf.set(older, successors.reduce((a, b) => (isNewerGeneration(b.candidate, a.candidate) ? b : a)));
    }
  }
  const passing = clearing.filter((row) => !successorOf.has(row));
  // What a typical run costs at each row's list price, in doublings over the cheapest.
  // A spent pool's price does not set the baseline for pools that can take the work.
  const takingWork = passing.filter((row) =>
    routingRowLive({ usedPercent: row.terms.plan.usedPercent, capacity: row.candidate.capacity }, now),
  );
  const bestLiveFit = takingWork.length > 0 ? Math.max(...takingWork.map((row) => row.terms.fit.score)) : best;
  const quickFloor = context.tier === "quick" && context.domain !== "general" ? Math.min(20, bestLiveFit) : 1;
  const runCost = (row: Fit) => Math.max(MIN_RUN_COST_USD, row.terms.cost.perRun);
  const baselinePool =
    quickFloor > 1
      ? (() => {
          const capableLive = takingWork.filter((row) => row.terms.fit.score >= quickFloor);
          if (capableLive.length) return capableLive;
          const capableAny = passing.filter((row) => row.terms.fit.score >= quickFloor);
          return capableAny.length ? capableAny : takingWork.length ? takingWork : passing;
        })()
      : takingWork.length
        ? takingWork
        : passing;
  const cheapest = Math.min(...baselinePool.map(runCost));
  if (Number.isFinite(cheapest) && cheapest > 0) request.costBaselinePerRun = cheapest;
  const doublings = (row: Fit) => Math.max(0, Math.log2(runCost(row) / cheapest));
  const preferred = request.preferred ?? [];
  const ranked: RankedRoutingCandidate[] = passing.map((row) => {
    const { candidate, terms, planPoints } = row;
    const displaced = [...successorOf].filter(([, successor]) => successor === row).map(([older]) => older.candidate);
    const line = tierVariableLine(context.tier, {
      quality: terms.quality,
      costDoublings: doublings(row),
      speedDoublings: terms.speed.doublings,
      planPoints,
    });
    const considerate = line.considerate;
    const coordinatorPick = preferred.some((item) => sameCandidateIdentity(item, candidate));
    const draw = weeklyDrawState(candidate.capacity, now);
    return {
      ...candidate,
      score: considerate,
      expectedUsedPercent: draw.expectedUsedPercent,
      capacityDelta: draw.delta,
      usedPercent: draw.usedPercent,
      orchestration: {
        ...terms,
        ...(displaced.length
          ? {
              supersedes: displaced.map((older) => ({
                provider: older.provider,
                model: older.model,
                ...(older.customBotId ? { customBotId: older.customBotId } : {}),
                label: older.label,
              })),
            }
          : {}),
        bar,
        points: {
          quality: line.quality,
          cost: line.cost,
          speed: line.speed,
          plan: line.plan,
        },
        considerate,
        coordinatorPick,
        why: [
          ...(coordinatorPick ? ["the coordinator's pick, and it clears the bar"] : []),
          ...terms.why,
          ...(displaced.length ? [`stands in for ${displaced.map((older) => older.label).join(", ")}: older, same plan`] : []),
        ],
      },
    };
  });
  // A coordinator that read the desk and named a row keeps it, as long as the
  // row clears the bar and its pool can still take work.
  const picked = (row: RankedRoutingCandidate) => row.orchestration?.coordinatorPick === true && routingRowLive(row, now);
  const incumbent = (row: RankedRoutingCandidate) =>
    Boolean(request.current && sameRoutingIdentity(request.current, row) && routingRowLive(row, now));
  const matchScore = (row: RankedRoutingCandidate) => row.orchestration?.fit?.score ?? 0;
  const isTightBurst = (row: RankedRoutingCandidate) => {
    const used = row.orchestration?.plan.shortWindowUsedPercent;
    const resetMs = row.orchestration?.plan.shortWindowResetsInMs;
    return (
      used !== undefined &&
      used >= SHORT_WINDOW_TIGHT_PERCENT &&
      !(typeof resetMs === "number" && Number.isFinite(resetMs) && resetMs <= SHORT_WINDOW_GRACE_MS)
    );
  };
  const healthyLive = ranked.filter((row) => routingRowLive(row, now) && !isTightBurst(row));
  const allLiveTight = healthyLive.length === 0;
  const peerPool = allLiveTight ? ranked.filter((row) => routingRowLive(row, now)) : healthyLive;
  const topLiveQuality = peerPool.length > 0 ? Math.max(...peerPool.map(matchScore)) : 0;
  return ranked.sort((a, b) => {
    const aPick = picked(a);
    const bPick = picked(b);
    if (aPick !== bPick) return aPick ? -1 : 1;
    const aInc = incumbent(a);
    const bInc = incumbent(b);
    if (aInc !== bInc) return aInc ? -1 : 1;
    const aLive = routingRowLive(a, now);
    const bLive = routingRowLive(b, now);
    if (aLive !== bLive) return aLive ? -1 : 1;
    const aTight = aLive && isTightBurst(a);
    const bTight = bLive && isTightBurst(b);
    if (!allLiveTight && aTight !== bTight) return aTight ? 1 : -1;
    if (context.tier === "quick") {
      // Quick sets a capability floor on specific domains first, then optimizes
      // cost/speed/plan via `score` (where quality stops paying past 40).
      if (quickFloor > 1) {
        const aCapable = matchScore(a) >= quickFloor;
        const bCapable = matchScore(b) >= quickFloor;
        if (aCapable !== bCapable) return aCapable ? -1 : 1;
      }
      if (a.score !== b.score) return b.score - a.score;
      const aQuality = a.orchestration?.points.quality ?? 0;
      const bQuality = b.orchestration?.points.quality ?? 0;
      if (aQuality !== bQuality) return bQuality - aQuality;
    } else {
      const aMatch = matchScore(a);
      const bMatch = matchScore(b);
      const aTop = aLive && (allLiveTight || !aTight) && topLiveQuality - aMatch <= ORCHESTRATION_PEER_BAND;
      const bTop = bLive && (allLiveTight || !bTight) && topLiveQuality - bMatch <= ORCHESTRATION_PEER_BAND;
      if (aTop !== bTop) return aTop ? -1 : 1;
      if (a.score !== b.score) return b.score - a.score;
      if (aMatch !== bMatch) return bMatch - aMatch;
    }
    return (
      (a.orchestration?.cost.perRun ?? 0) - (b.orchestration?.cost.perRun ?? 0) ||
      a.label.localeCompare(b.label)
    );
  });
}

/** The same tier variables the ranker stores, for a row that never cleared the bar. */
export function tierVariablesForCandidate(
  candidate: RoutingCandidate,
  input: {
    tier: RoutingTaskTier;
    domain: TaskDomain;
    settings: RoutingSettings;
    now?: number;
    busy?: number;
    botKnowledge?: BotKnowledgeSettings;
    role?: RoutingJobRole;
    effortHint?: EffortLevel | null;
    typicalRun?: TypicalRun;
    cheapestPerRun?: number;
  },
): TierVariableLine {
  const fit = orchestrationFit(candidate, {
    tier: input.tier,
    domain: input.domain,
    role: input.role,
    settings: input.settings,
    now: input.now ?? Date.now(),
    busy: input.busy ?? 0,
    effortHint: input.effortHint,
    ...(input.typicalRun ? { typicalRun: input.typicalRun } : {}),
    botKnowledge: input.botKnowledge,
  });
  const perRun = Math.max(MIN_RUN_COST_USD, fit.terms.cost.perRun);
  const cheapest = input.cheapestPerRun && input.cheapestPerRun > 0 ? Math.max(MIN_RUN_COST_USD, input.cheapestPerRun) : perRun;
  return tierVariableLine(input.tier, {
    quality: fit.terms.quality,
    costDoublings: Math.max(0, Math.log2(perRun / cheapest)),
    speedDoublings: fit.terms.speed.doublings,
    planPoints: fit.planPoints,
  });
}

export function rankRoutingCandidates(
  candidates: RoutingCandidate[],
  request: RoutingRequest,
  settings: RoutingSettings,
  botKnowledge?: BotKnowledgeSettings,
): RankedRoutingCandidate[] {
  const tier =
    request.tier ??
    inferRoutingTier(request.prompt, request.attachments, { role: request.role, parentTier: request.parentTier });
  const required = mergeInputRequirements(request.attachments, request.requirements);
  const wantsImageGen = detectsImageGenerationIntent(request.prompt);
  const hasImageGenerator = wantsImageGen && candidates.some((item) => item.connected && candidateCanGenerateImages(item));
  const minimum = requiredIntelligence(tier);
  const domain = request.taskDomain ?? inferTaskDomain(request.prompt, request.attachments);
  // The cheapest candidate that clears the bar sets the going rate for doing
  // this work. Anything above that is a premium the desk actually pays; at or
  // below it, extra capability is free and must not be penalised.
  const eligible = candidates.filter(
    (candidate) =>
      candidate.connected &&
      candidate.launchable !== false &&
      !isRetiredAutoModel(candidate) &&
      candidate.profile.autoRoute !== false &&
      (settings.allowLocal || !candidate.profile.local) &&
      candidate.profile.intelligence >= minimum,
  );
  const barCost = eligible.length
    ? Math.min(...eligible.map((candidate) => candidate.profile.cost))
    : 0;
  const scorable = candidates.filter((candidate) => !routingSkipReason(candidate, request, settings, required));
  if (request.useOrchestrationBenchmark) {
    return rankOrchestrationCandidates(scorable, request, settings, { tier, domain, wantsImageGen, botKnowledge });
  }
  const ranked: RankedRoutingCandidate[] = [];
  for (const candidate of candidates) {
    if (routingSkipReason(candidate, request, settings, required)) continue;
    const family = routingModelFamily(candidate);
    const familyRivals = scorable.filter(
      (row) => row !== candidate && row.provider !== candidate.provider && routingModelFamily(row) === family,
    );
    const familySplit = familyRivals.length > 0;
    const familyRivalMetered = familyRivals.some(
      (row) => row.capacity?.usedPercent !== undefined && Number.isFinite(row.capacity.usedPercent),
    );
    const gap = candidate.profile.intelligence - minimum;
    // Falling below the bar is a quality failure and is charged by how far.
    const underfitPenalty = tier === "deep" ? 20 : tier === "balanced" ? 15 : 12;
    // Being smarter than the task needs is NOT waste — paying more for it is.
    // This used to be charged against the intelligence gap, so a better model
    // was docked for being better even when it cost exactly the same. Two
    // Opus generations at one price then tied, and the alphabetical tiebreak
    // handed every deep task to the older one. Charge the price premium over
    // the cheapest model that clears the bar; at equal cost there is nothing
    // to charge, so the smarter model wins on the intelligence term below.
    const premiumPenalty = tier === "deep" ? 1 : tier === "balanced" ? 2 : 5;
    const costPremium = Math.max(0, candidate.profile.cost - barCost);
    const codingFit =
      domain === "coding" && candidate.profile.strengths?.includes("coding") === true && gap > 0;
    let score = 100 + (gap < 0 ? gap * underfitPenalty : codingFit ? 0 : -costPremium * premiumPenalty);
    // All else equal, more capable is better. Deliberately a fraction of a
    // point per unit: it must never lift a drained frontier model over an
    // on-pace one, only settle a tie that nothing else can — which is exactly
    // the two-Opus case the alphabet used to decide.
    score += candidate.profile.intelligence * 0.5;
    score += candidate.profile.speed * (tier === "quick" ? 6 : tier === "balanced" ? 3 : 1);
    score -= candidate.profile.cost * (tier === "quick" ? 5 : tier === "balanced" ? 3 : 1);
    // Free capacity — a local model, or an unlimited plan whose gauge never
    // moves — is a filler, not a merit. The old flat +8 meant "free, so use
    // it", which put a local model ahead of a better-fitting metered one on
    // every quick ask. Fit decides who is right for the task; free breaks
    // ties and rises naturally when the metered field drains, because free
    // candidates never take pace or reserve penalties.
    if (candidate.profile.local || candidate.paceUnmetered) {
      score += tier === "deep" ? 1 : tier === "balanced" ? 2 : 3;
    }
    // Prefer Grok (/imagine) when the prompt asks to generate an image.
    // Soft boost only when a generator is among candidates — not a hard filter.
    if (hasImageGenerator && candidateCanGenerateImages(candidate)) score += 60;
    // Domain is a tie-break inside a band, never a fit substitute: +6 sits
    // below one intelligence unit (12-20) and beside the speed/cost spreads.
    if (domain !== "general" && candidate.profile.strengths?.includes(domain)) score += 6;
    // Extra-pool specialists (high cost + visual/creative): spend them on
    // that work. Equal-intelligence cheaper slots take ordinary coding.
    score += extraPoolAssignment(candidate.profile, domain, tier);
    const tilt = outcomeTilt(outcomeFor(candidate, request.outcomes));
    // Stickiness is for continuity, not loyalty: an incumbent whose verified
    // record has gone negative does not keep its +4, or one dead bot gets
    // re-picked every send while a healthy rival sits one point behind.
    // Same advertised brain on two vendors (Grok 4.6 vs Cursor Grok 4.6)
    // must split on leftover, not on whichever chat ran last.
    if (!familySplit && request.current && sameRoutingIdentity(request.current, candidate) && tilt >= 0) {
      score += 4;
    }
    score += tilt;
    const draw = weeklyDrawState(candidate.capacity, request.now);
    if (settings.capacityAware && draw.usedPercent !== undefined && draw.delta !== undefined) {
      // Cap the capacity term so it does not outvote fit on deep work where
      // intelligence is what matters. Quick work still benefits from spare
      // capacity being worth more, balanced sits in between. Two vendors
      // offering the same brain are a leftover choice, so leftover must be
      // able to flip the winner even on deep work.
      const capacityWeight = familySplit ? 1 : tier === "deep" ? 0.25 : tier === "quick" ? 0.9 : 0.7;
      // A pool inside its last day is spent first: its leftover evaporates at
      // the reset. The credit replaces a negative pace term for that row only,
      // because "behind pace" is exactly the state of a pool worth finishing.
      const expiry = candidateExpiryCredit(candidate.capacity, request.now ?? Date.now());
      // The credit stands in for the pace term, not beside it. Inside the last
      // day, expected use is near 100%, so a positive delta mostly says "more
      // left", which the credit's own leftover term already counts.
      if (expiry > 0) score += expiry * capacityWeight;
      else if (settings.preferExcess) score += clamp(draw.delta, -50, 50) * 0.8 * capacityWeight;
      else if (draw.delta < 0) score += clamp(draw.delta, -50, 0) * 0.45 * capacityWeight;
      // Hoarding a quota that resets within hours is waste. The flat -70
      // assumes a weekly window and a vendor with days of runway left; here
      // we taper the penalty as the reset approaches so a vendor that's
      // about to refresh is spent down instead of benched.
      if (draw.usedPercent >= 100 - settings.reservePercent) {
        const weight = reservePenaltyWeight(draw.resetMs);
        if (weight > 0) score -= 70 * weight;
      }
    } else if (familySplit && settings.capacityAware && familyRivalMetered) {
      // Unknown leftover must not beat a known spare pool of the same brain.
      score -= 12;
    }
    ranked.push({
      ...candidate,
      score: Math.round(score * 10) / 10,
      expectedUsedPercent: draw.expectedUsedPercent,
      capacityDelta: draw.delta,
      usedPercent: draw.usedPercent,
    });
  }
  // A spent pool with no reset more than a day away never goes first,
  // however its score came out: the reserve taper hands a pool inside its
  // last day no penalty at all, so a pool at 100% resetting in an hour could
  // otherwise outscore a live one, and a spent balance with no reset at all
  // keeps a score above a model under the bar.
  const sortNow = request.now ?? Date.now();
  return ranked.sort((a, b) => {
    const aLive = routingRowLive(a, sortNow);
    const bLive = routingRowLive(b, sortNow);
    if (aLive !== bLive) return aLive ? -1 : 1;
    return b.score - a.score || a.label.localeCompare(b.label);
  });
}

/** "2h", "45m", "1.5d": how long until the reset, for a reason a person reads. */
export function expiryHoursLabel(resetMs: number | undefined): string {
  if (resetMs === undefined || !Number.isFinite(resetMs) || resetMs <= 0) return "0m";
  const hours = resetMs / 3_600_000;
  if (hours < 1) return `${Math.max(1, Math.round(resetMs / 60_000))}m`;
  if (hours < 24) return `${Math.round(hours * 10) / 10}h`.replace(/\.0h$/, "h");
  return `${Math.round((hours / 24) * 10) / 10}d`;
}

/** provider/model, plus the bot id when a custom bot serves it. Identities only. */
function routingIdentityLabel(
  candidate: Pick<RoutingCandidate, "provider" | "model" | "customBotId">,
): string {
  return candidate.customBotId
    ? `${candidate.provider}/${candidate.model}#${candidate.customBotId}`
    : `${candidate.provider}/${candidate.model}`;
}

/** A log line has to end. Past this many names the rest are counted, not listed. */
const ROUTING_LOG_MAX_NAMES = 12;

function routingLogList(key: string, names: string[]): string[] {
  if (names.length === 0) return [];
  const shown = names.slice(0, ROUTING_LOG_MAX_NAMES);
  const rest = names.length - shown.length;
  return [`${key}=${shown.join(",")}${rest > 0 ? `+${rest}` : ""}`];
}

/**
 * One `routing:decision` line per spawn or Auto turn.
 *
 * Finding out why Auto had never once sent balanced work to the Synthetic bot
 * took a replay script against a copy of the desk state, because the desk wrote
 * down what it picked and nothing about what it refused. This is the missing
 * half: the tier and domain the request was read as, the winner and the runner
 * up with the margin between them, how many candidates were eligible, and every
 * candidate that was dropped with the reason it was dropped.
 *
 * Identities, tiers and numbers only. No prompt, no folder, no key — a brief in
 * a log is a brief on disk forever.
 */
export function routingDecisionLogDetail(input: {
  source: RoutingEvidenceSource;
  candidates: RoutingCandidate[];
  request: RoutingRequest;
  settings: RoutingSettings;
  botKnowledge?: BotKnowledgeSettings;
  selected?: Pick<RoutingCandidate, "provider" | "model" | "customBotId">;
}): string {
  const { candidates, request, settings } = input;
  const tier =
    request.tier ??
    inferRoutingTier(request.prompt, request.attachments, { role: request.role, parentTier: request.parentTier });
  const domain = request.taskDomain ?? inferTaskDomain(request.prompt, request.attachments);
  const required = mergeInputRequirements(request.attachments, request.requirements);
  const minimum = requiredIntelligence(tier);
  const ranked = rankRoutingCandidates(candidates, { ...request, tier, taskDomain: domain }, settings, input.botKnowledge);
  const skipped: string[] = [];
  for (const candidate of candidates) {
    const reason = routingSkipReason(candidate, request, settings, required);
    if (reason) skipped.push(`${routingIdentityLabel(candidate)}:${reason.replace(/ /g, "-")}`);
  }
  // Under the bar is not a refusal — the candidate is still scored, and charged
  // for the gap. It is named here because it is the reason a bot that looks
  // present never wins, which is exactly the question this line exists for.
  const belowBar = ranked
    .filter((row) => row.profile.intelligence < minimum)
    .map((row) => routingIdentityLabel(row));
  const reserved = ranked
    .filter((row) => {
      if (!settings.capacityAware) return false;
      const draw = weeklyDrawState(row.capacity, request.now);
      if (draw.usedPercent === undefined || draw.delta === undefined) return false;
      return draw.usedPercent >= 100 - settings.reservePercent && reservePenaltyWeight(draw.resetMs) > 0;
    })
    .map((row) => routingIdentityLabel(row));
  const winner = ranked[0];
  const runnerUp = ranked[1];
  const selected = input.selected ?? winner;
  const now = request.now ?? Date.now();
  const finishing = ranked
    .filter((row) => candidateExpiryCredit(row.capacity, now) > 0)
    .map((row) => `${routingIdentityLabel(row)}@${expiryHoursLabel(routingResetMs(row.capacity, now))}`);
  return [
    `source=${input.source}`,
    `tier=${tier}`,
    `domain=${domain}`,
    `bar=${minimum}`,
    `selected=${selected ? routingIdentityLabel(selected) : "none"}`,
    `runner_up=${runnerUp ? routingIdentityLabel(runnerUp) : "none"}`,
    `margin=${winner && runnerUp ? Math.round((winner.score - runnerUp.score) * 10) / 10 : "none"}`,
    `eligible=${ranked.length}`,
    `considered=${candidates.length}`,
    ...routingLogList("skipped", skipped),
    ...routingLogList("below_bar", belowBar),
    ...routingLogList("reserve", reserved),
    ...routingLogList("finishing", finishing),
  ].join(" ");
}

function routingDecisionDomainFit(
  winner: RankedRoutingCandidate,
  request: RoutingRequest,
  taskTier: RoutingTaskTier,
  botKnowledge?: BotKnowledgeSettings,
): { domain: TaskDomain; score: number } {
  const domain = request.taskDomain ?? winner.orchestration?.domain ?? inferTaskDomain(request.prompt, request.attachments ?? []);
  if (winner.orchestration?.domain === domain) {
    return { domain, score: winner.orchestration.fit.score };
  }
  const effort = effortForRoutingTier(winner.provider, winner.model, taskTier, request.effortHint ?? null);
  const manual = botKnowledgeRubricForModel(botKnowledge, winner.provider, winner.model, winner.customBotId)?.domainScores?.[
    domain
  ];
  const fit =
    manual !== undefined
      ? { score: manual, source: MANUAL_RUBRIC_SOURCE, origin: "desk-table" as const }
      : resolveDomainScore(winner.provider, winner.model, domain, winner.profile.intelligence, effort);
  return { domain, score: fit.score };
}

export function chooseRoutingDecision(
  candidates: RoutingCandidate[],
  request: RoutingRequest,
  settings: RoutingSettings,
  botKnowledge?: BotKnowledgeSettings,
): RoutingDecision | null {
  const taskTier =
    request.tier ??
    inferRoutingTier(request.prompt, request.attachments, { role: request.role, parentTier: request.parentTier });
  const taskDomain = request.taskDomain ?? inferTaskDomain(request.prompt, request.attachments ?? []);
  const winner = rankRoutingCandidates(
    candidates,
    { ...request, tier: taskTier, taskDomain },
    settings,
    botKnowledge,
  )[0];
  if (!winner) return null;
  const draw = weeklyDrawState(winner.capacity, request.now);
  const expiry = candidateExpiryCredit(winner.capacity, request.now ?? Date.now());
  const capacityReason =
    expiry > 0
      ? ` · finishing leftover (${expiryHoursLabel(draw.resetMs)} to reset)`
      : draw.delta === undefined
        ? ""
        : draw.delta >= 10
          ? " · spare capacity"
          : draw.delta <= -10
            ? " · limited capacity"
            : " · on pace";
  const imageGenReason =
    detectsImageGenerationIntent(request.prompt) && candidateCanGenerateImages(winner) ? " · image generation" : "";
  const domainFit = winner.orchestration ? routingDecisionDomainFit(winner, { ...request, taskDomain }, taskTier, botKnowledge) : null;
  const fitReason = domainFit
    ? ` · ${domainFit.domain} ${domainFit.score}/100${winner.orchestration?.coordinatorPick ? " · coordinator's pick" : ""}`
    : "";
  return {
    at: request.now ?? Date.now(),
    taskTier,
    provider: winner.provider,
    model: winner.model,
    effort: effortForRoutingTier(winner.provider, winner.model, taskTier),
    customBotId: winner.customBotId,
    score: winner.score,
    reason: `${taskTier === "deep" ? "Deep" : taskTier === "quick" ? "Quick" : "Balanced"} · ${effortForRoutingTier(winner.provider, winner.model, taskTier) ?? "fixed"} effort${capacityReason}${imageGenReason}${fitReason}`,
    ...(domainFit ? { taskDomain: domainFit.domain, domainScore: domainFit.score } : {}),
    usedPercent: draw.usedPercent,
    expectedUsedPercent: draw.expectedUsedPercent,
  };
}

export function normalizeRoutingDecision(raw: unknown): RoutingDecision | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Partial<RoutingDecision>;
  if (
    (record.provider !== "grok" &&
      record.provider !== "codex" &&
      record.provider !== "claude" &&
      record.provider !== "cursor" &&
      record.provider !== "custom") ||
    typeof record.model !== "string" ||
    !record.model.trim()
  ) {
    return undefined;
  }
  const taskTier = record.taskTier === "quick" || record.taskTier === "deep" ? record.taskTier : "balanced";
  return {
    at: typeof record.at === "number" && Number.isFinite(record.at) ? record.at : Date.now(),
    taskTier,
    provider: record.provider,
    model: record.model.trim(),
    ...(["off", "adaptive", "low", "medium", "high", "xhigh"] as EffortLevel[]).includes(record.effort as EffortLevel)
      ? { effort: record.effort as EffortLevel }
      : record.effort === null
        ? { effort: null }
        : {},
    ...(typeof record.customBotId === "string" && record.customBotId.trim() ? { customBotId: record.customBotId.trim() } : {}),
    score: typeof record.score === "number" && Number.isFinite(record.score) ? record.score : 0,
    reason: typeof record.reason === "string" ? record.reason : taskTier,
    ...(typeof record.usedPercent === "number" && Number.isFinite(record.usedPercent) ? { usedPercent: record.usedPercent } : {}),
    ...(typeof record.expectedUsedPercent === "number" && Number.isFinite(record.expectedUsedPercent)
      ? { expectedUsedPercent: record.expectedUsedPercent }
      : {}),
    ...(record.taskDomain === "coding" ||
    record.taskDomain === "computer-use" ||
    record.taskDomain === "research" ||
    record.taskDomain === "image-generation" ||
    record.taskDomain === "writing" ||
    record.taskDomain === "visual" ||
    record.taskDomain === "data" ||
    record.taskDomain === "general"
      ? { taskDomain: record.taskDomain }
      : {}),
    ...(typeof record.domainScore === "number" && Number.isFinite(record.domainScore) ? { domainScore: record.domainScore } : {}),
  };
}

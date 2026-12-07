import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { applyBotScoresFeed, type BotScoresFeed } from "../src/lib/bot-scores";
import { applyModelPrices, pricesFromModelList } from "../src/lib/model-prices";
import {
  activeRouteLoad,
  candidatesNamedBy,
  chooseRoutingDecision,
  inferTaskDomain,
  rankRoutingCandidates,
  RECENT_ROUTE_MS,
  routingPoolKey,
  orchestrationTierNote,
  routingProfileForModel,
  withRunDraws,
  type RoutingCandidate,
  type RoutingRequest,
} from "../src/lib/routing";
import type { ProviderId, RoutingSettings, Session, UsageEvent } from "../src/lib/types";
import { measureRunDraws, runDrawKey, type RunDraws } from "../src/lib/usage";

afterEach(() => {
  applyBotScoresFeed(null);
  applyModelPrices(null);
});

/** OpenRouter's list prices for the desk's models, USD per token as it quotes them. */
function listPrices(rows: Array<[id: string, inPerM: number, outPerM: number]>) {
  applyModelPrices(
    pricesFromModelList(
      { data: rows.map(([id, inPerM, outPerM]) => ({ id, pricing: { prompt: String(inPerM / 1e6), completion: String(outPerM / 1e6) } })) },
      "2026-09-23T00:00:00.000Z",
    ),
  );
}

// Thursday; the weekly pools below reset Monday, so 3/7 of the week is gone
// and a pool at 20% used has spare leftover for the days left.
const now = Date.parse("2026-08-13T00:00:00Z");
const observedAt = new Date(now - 60_000).toISOString();
const weeklyReset = "2026-08-17T00:00:00.000Z";

const settings: RoutingSettings = {
  enabled: true,
  capacityAware: true,
  preferExcess: true,
  allowLocal: true,
  reservePercent: 15,
};

function candidate(provider: ProviderId, model: string, used = 20, patch: Partial<RoutingCandidate> = {}): RoutingCandidate {
  return {
    provider,
    model,
    label: model,
    connected: true,
    profile: routingProfileForModel(provider, model),
    capacity: { usedPercent: used, resetsAt: weeklyReset, period: "weekly", observedAt },
    ...patch,
  };
}

function minimax(used = 20): RoutingCandidate {
  return candidate("custom", "MiniMax-M3", used, { customBotId: "mm", label: "MiniMax" });
}

function ask(prompt: string, extra: Partial<RoutingRequest> = {}): RoutingRequest {
  return { prompt, now, role: "worker", useOrchestrationBenchmark: true, ...extra };
}

test("a deep ask routes even in a domain where nothing on the desk scores near the top", () => {
  const rows = [candidate("codex", "gpt-5.6-sol"), candidate("claude", "claude-opus-5-5"), minimax()];
  for (const [domain, prompt] of [
    ["data", "analyze the csv of weekly signups"],
    ["writing", "write the launch announcement for the referral program"],
    ["general", "what should we do next"],
  ] as const) {
    const decision = chooseRoutingDecision(rows, ask(prompt, { tier: "deep", taskDomain: domain }), settings);
    assert.ok(decision, `deep ${domain} must route: the bar never sits above the best row`);
    assert.notEqual(decision.model, "MiniMax-M3", `${domain}: MiniMax is under the bar the best row sets`);
  }
});

test("a pool inside its reserve with days to run gives way to an equal model with room", () => {
  // Opus 5.5 on two plans: the same model, two allowances.
  const ranked = rankRoutingCandidates(
    [candidate("claude", "claude-opus-5-5", 90), candidate("cursor", "claude-opus-5-5", 20, { label: "Cursor Opus 5.5" })],
    ask("implement the parser", { tier: "balanced", taskDomain: "coding" }),
    settings,
  );
  assert.equal(ranked[0]?.provider, "cursor");
  const opus = ranked.find((row) => row.provider === "claude")!;
  assert.equal(opus.orchestration?.plan.reserve, true);
  assert.equal(opus.orchestration?.plan.pace, "behind");
  assert.ok(opus.orchestration!.why.some((line) => /reserve/.test(line)));
});

test("a higher coding domain score beats a rival with better plan pace", () => {
  const botKnowledge = {
    byModel: {
      "grok:grok-4.7": { domainScores: { coding: 97 } },
      "codex:gpt-5.6-sol": { domainScores: { coding: 90 } },
    },
  };
  const grok = candidate("grok", "grok-4.7", 75, {
    capacity: { usedPercent: 75, resetsAt: weeklyReset, period: "weekly", observedAt },
  });
  const sol = candidate("codex", "gpt-5.6-sol", 5, {
    capacity: { usedPercent: 5, resetsAt: weeklyReset, period: "weekly", observedAt },
  });
  const ranked = rankRoutingCandidates(
    [grok, sol],
    ask("fix the bug in src/routing.ts", { tier: "balanced", taskDomain: "coding", role: "worker" }),
    settings,
    botKnowledge,
  );
  assert.equal(ranked[0]?.model, "grok-4.7");
  assert.ok((ranked[0]?.orchestration?.fit.score ?? 0) > (ranked[1]?.orchestration?.fit.score ?? 0));
  assert.ok((ranked[1]?.orchestration?.plan.pace ?? "") === "spare" || ranked[1]?.orchestration?.plan.pace === "on pace");
});

test("quality still wins when the gap is real, however cheap and idle the weaker bot is", () => {
  // Sol lists at $2/$10 and is 60% spent; Grok 4.7 is cheaper and idle.
  listPrices([["openai/gpt-5.6-sol", 2, 10], ["x-ai/grok-4.7", 2, 6], ["minimax/minimax-m3", 0.3, 1.2]]);
  const ranked = rankRoutingCandidates(
    [candidate("codex", "gpt-5.6-sol", 60), candidate("grok", "grok-4.7", 0), candidate("cursor", "composer-2.5", 0), minimax(0)],
    ask("implement the parser", { tier: "balanced", taskDomain: "coding" }),
    settings,
  );
  assert.deepEqual(
    ranked.map((row) => row.model),
    ["gpt-5.6-sol", "grok-4.7"],
    "Composer 2.5 and MiniMax M3 are under the balanced coding bar, however cheap and idle",
  );
});

test("quick work does not burn a frontier pool, and leftover about to expire is spent first", () => {
  const expiring = candidate("grok", "grok-4.6", 60, {
    capacity: { usedPercent: 60, resetsAt: new Date(now + 6 * 3_600_000).toISOString(), period: "weekly", observedAt },
  });
  listPrices([["anthropic/claude-fable-5.1", 10, 50], ["x-ai/grok-4.6", 2, 6]]);
  const botKnowledge = {
    byModel: {
      "grok:grok-4.6": { domainScores: { general: 90 } },
      "claude:claude-fable-5-1": { domainScores: { general: 90 } },
    },
  };
  const ranked = rankRoutingCandidates(
    [candidate("claude", "claude-fable-5-1", 20), expiring],
    ask("reply to this", { tier: "quick", taskDomain: "general" }),
    settings,
    botKnowledge,
  );
  assert.equal(ranked[0]?.model, "grok-4.6");
  assert.equal(ranked[0]?.orchestration?.plan.expiring, true);
  // Quick work takes any bot and stops paying for quality at 40.
  const fable = ranked.find((row) => row.provider === "claude")!.orchestration!;
  assert.equal(fable.fit.score, 90);
  assert.equal(fable.points.quality, 40);
});

/** One board: thirty fillers ten points apart under the named rows. */
function board(named: Array<[name: string, value: number]>) {
  const rows = [...named, ...Array.from({ length: 30 }, (_, index) => [`m${index + 1}`, 1690 - 10 * index] as [string, number])]
    .sort((a, b) => b[1] - a[1])
    .map(([name, value], index) => ({ name, org: "lab", value, rank: index + 1 }));
  return rows;
}

test("quick work takes a far better model a few cents dearer over the floor", () => {
  applyBotScoresFeed({
    version: 1,
    source: "lmarena",
    fetchedAt: "2026-09-23T00:00:00.000Z",
    published: {},
    tables: { "text:overall": board([["gemini-3.8-flash", 1700], ["gpt-5.6-luna", 1200]]) },
  });
  listPrices([["openai/gpt-5.6-luna", 0.2, 1.2], ["google/gemini-3.8-flash", 0.75, 3.75]]);
  const ranked = rankRoutingCandidates(
    [candidate("codex", "gpt-5.6-luna"), candidate("cursor", "gemini-3.8-flash")],
    ask("reply to this", { tier: "quick", taskDomain: "general" }),
    settings,
  );
  assert.equal(ranked[0]?.model, "gemini-3.8-flash", "40 against the floor is worth more than two doublings");
});

test("dear models keep their order however cheap the cheapest row is", () => {
  // GPT-6 Luna leads the writing board at about 2¢ a run but the Agent Arena
  // has not rated it; Opus 5.5 and Fable 5.1 read the desk table (84 and 90).
  applyBotScoresFeed({
    version: 1,
    source: "lmarena",
    fetchedAt: "2026-09-23T00:00:00.000Z",
    published: {},
    tables: { "text:creative_writing": board([["gpt-6-luna", 1700]]) },
  });
  listPrices([["openai/gpt-6-luna", 0.1, 0.5], ["anthropic/claude-opus-5-5", 5, 25], ["anthropic/claude-fable-5.1", 10, 50]]);
  const ranked = rankRoutingCandidates(
    [candidate("codex", "gpt-6-luna"), candidate("claude", "claude-opus-5-5"), candidate("claude", "claude-fable-5-1")],
    ask("write the launch announcement", { tier: "balanced", taskDomain: "writing" }),
    settings,
  );
  // Every point counts on balanced work. Fable's six-point lead outweighs its
  // twice-dearer run, and both frontier rows stay far ahead of the cheap one.
  assert.deepEqual(
    ranked.map((row) => row.model),
    ["claude-fable-5-1", "claude-opus-5-5", "gpt-6-luna"],
  );
  const [fable, opus] = ranked.map((row) => row.orchestration!);
  assert.ok(fable!.points.cost > opus!.points.cost, "the dearer run still costs more points: doublings are not capped");
});

test("workers already running on a pool send the next spawn to another pool", () => {
  // Sol on Codex and on Cursor: the same model and price, two pools.
  const rows = [candidate("codex", "gpt-5.6-sol"), candidate("cursor", "gpt-5.6-sol", 20, { label: "Cursor Sol" })];
  const request = ask("implement the parser", { tier: "balanced", taskDomain: "coding" });
  const idle = rankRoutingCandidates(rows, request, settings);
  assert.equal(idle[0]?.orchestration?.considerate, idle[1]?.orchestration?.considerate, "alike when both are idle");
  const busy = rankRoutingCandidates(rows, { ...request, activeLoad: { codex: 1 } }, settings);
  assert.equal(busy[0]?.provider, "cursor");
  assert.equal(busy.find((row) => row.provider === "codex")?.orchestration?.plan.busy, 1);
  // A higher match score keeps the row on top even when its pool is busier.
  const gap = [candidate("codex", "gpt-5.6-sol"), candidate("claude", "claude-opus-5-5")];
  assert.equal(rankRoutingCandidates(gap, { ...request, activeLoad: { claude: 2 } }, settings)[0]?.model, "claude-opus-5-5");
  assert.equal(rankRoutingCandidates(gap, { ...request, activeLoad: { claude: 5 } }, settings)[0]?.model, "claude-opus-5-5");
});

test("the stored routing note names the slice domain score, not general, when taskDomain is set", () => {
  const rows = [candidate("cursor", "claude-fable-5-1", 20), candidate("codex", "gpt-5.6-sol", 20)];
  const botKnowledge = {
    byModel: {
      "cursor:claude-fable-5-1": { domainScores: { coding: 100, general: 100 } },
      "codex:gpt-5.6-sol": { domainScores: { coding: 88, general: 88 } },
    },
  };
  const decision = chooseRoutingDecision(
    rows,
    {
      ...ask("PAPER coding slice", { tier: "quick", taskDomain: "coding", role: "worker" }),
      preferred: [{ provider: "cursor", model: "claude-fable-5-1" }],
    },
    settings,
    botKnowledge,
  );
  assert.match(decision!.reason, /coding 100\/100/);
  assert.doesNotMatch(decision!.reason, /general \d+\/100/);
  assert.equal(decision!.taskDomain, "coding");
  assert.equal(decision!.domainScore, 100);
});

test("a coordinator's named row is kept when it clears the bar, and ranked away when it does not", () => {
  const rows = [candidate("codex", "gpt-5.6-sol"), candidate("claude", "claude-opus-5-5"), minimax()];
  const kept = chooseRoutingDecision(
    rows,
    ask("implement the parser", { tier: "balanced", taskDomain: "coding", preferred: [{ provider: "codex", model: "gpt-5.6-sol" }] }),
    settings,
  );
  assert.equal(kept?.model, "gpt-5.6-sol");
  assert.match(kept!.reason, /coordinator's pick/);
  const under = chooseRoutingDecision(
    rows,
    ask("analyze the csv", {
      tier: "deep",
      taskDomain: "data",
      preferred: [{ provider: "custom", model: "MiniMax-M3", customBotId: "mm" }],
    }),
    settings,
  );
  assert.notEqual(under?.model, "MiniMax-M3");
  assert.doesNotMatch(under!.reason, /coordinator's pick/);
});

test("usage of a week, a month, and a 5h window each takes points off in step", () => {
  const tied = {
    byModel: {
      "codex:gpt-5.6-sol": { domainScores: { coding: 90 } },
      "cursor:gpt-5.6-sol": { domainScores: { coding: 90 } },
    },
  };
  const quiet = { ...settings, preferExcess: false };
  const request = ask("implement the parser", { tier: "balanced", taskDomain: "coding" });
  const inThreeDays = new Date(now + 3 * 24 * 3_600_000).toISOString();
  const roomy = candidate("cursor", "gpt-5.6-sol", 10, {
    label: "Cursor Sol",
    capacity: { usedPercent: 10, resetsAt: inThreeDays, period: "weekly", observedAt },
  });
  const fuller = candidate("codex", "gpt-5.6-sol", 40, {
    label: "Codex Sol",
    capacity: { usedPercent: 40, resetsAt: inThreeDays, period: "weekly", observedAt },
  });
  const weekly = rankRoutingCandidates([fuller, roomy], request, quiet, tied);
  assert.equal(weekly[0]?.provider, "cursor", "the less-used week sorts first when pace is not paying extra");
  assert.equal(weekly.find((row) => row.provider === "codex")?.orchestration?.plan.usagePoints, 3.2);
  assert.equal(weekly.find((row) => row.provider === "cursor")?.orchestration?.plan.usagePoints, 0.8);
  const monthReset = new Date(now + 20 * 24 * 3_600_000).toISOString();
  const month = rankRoutingCandidates(
    [
      candidate("codex", "gpt-5.6-sol", 80, {
        label: "Codex Sol",
        capacity: { usedPercent: 80, resetsAt: monthReset, period: "monthly", observedAt },
      }),
      candidate("cursor", "gpt-5.6-sol", 10, {
        label: "Cursor Sol",
        capacity: { usedPercent: 10, resetsAt: monthReset, period: "monthly", observedAt },
      }),
    ],
    request,
    quiet,
    tied,
  );
  assert.equal(month[0]?.provider, "cursor");
  assert.equal(month.find((row) => row.provider === "codex")?.orchestration?.plan.usagePoints, 6.4);
  const fresh = candidate("cursor", "gpt-5.6-sol", 20, { label: "Cursor Sol" });
  const filling = candidate("codex", "gpt-5.6-sol", 20, {
    label: "Codex Sol",
    shortWindow: { usedPercent: 40, resetsAt: new Date(now + 3 * 3_600_000).toISOString(), observedAt },
  });
  const windowed = rankRoutingCandidates([filling, fresh], request, settings, tied);
  assert.equal(windowed[0]?.provider, "cursor", "a 5h window at 40% costs points before the 90% stall");
  assert.equal(windowed.find((row) => row.provider === "codex")?.orchestration?.plan.shortUsagePoints, 1.6);
  const resetting = candidate("codex", "gpt-5.6-sol", 20, {
    label: "Codex Sol",
    shortWindow: { usedPercent: 40, resetsAt: new Date(now + 10 * 60_000).toISOString(), observedAt },
  });
  const grace = rankRoutingCandidates([resetting, fresh], request, settings, tied);
  assert.equal(grace.find((row) => row.provider === "codex")?.orchestration?.plan.shortUsagePoints, 0);
});

test("a 5h window close to full stalls a worker, unless it resets in minutes", () => {
  const request = ask("implement the parser", { tier: "balanced", taskDomain: "coding" });
  const tied = {
    byModel: {
      "codex:gpt-5.6-sol": { domainScores: { coding: 88 } },
      "claude:claude-opus-5-5": { domainScores: { coding: 88 } },
    },
  };
  const tight = (resetInMs: number) =>
    candidate("claude", "claude-opus-5-5", 20, {
      shortWindow: { usedPercent: 98, resetsAt: new Date(now + resetInMs).toISOString(), observedAt },
    });
  const stalled = rankRoutingCandidates([tight(3 * 3_600_000), candidate("codex", "gpt-5.6-sol")], request, settings, tied);
  assert.equal(stalled[0]?.model, "gpt-5.6-sol");
  assert.equal(stalled.find((row) => row.provider === "claude")?.orchestration?.plan.shortWindowUsedPercent, 98);
  const resetting = rankRoutingCandidates([tight(10 * 60_000), candidate("codex", "gpt-5.6-sol")], request, settings, tied);
  assert.equal(resetting[0]?.model, "claude-opus-5-5");
});

test("orchestration worker routes never elect grok-bot", () => {
  const grokBot = candidate("custom", "grok-bot", 5, { customBotId: "gb", label: "Grok Bot" });
  const sol = candidate("codex", "gpt-5.6-sol", 20);
  const decision = chooseRoutingDecision(
    [grokBot, sol],
    ask("implement the parser", { tier: "balanced", taskDomain: "coding", role: "worker" }),
    settings,
  );
  assert.equal(decision?.model, "gpt-5.6-sol");
  const ranked = rankRoutingCandidates(
    [grokBot, sol],
    ask("implement the parser", { tier: "balanced", taskDomain: "coding", role: "worker" }),
    settings,
  );
  assert.equal(ranked.some((row) => row.model === "grok-bot"), false);
});

test("a spent weekly pool loses to the same model on a monthly pool with leftover", () => {
  const monthlyReset = new Date(now + 20 * 24 * 3_600_000).toISOString();
  const spentWeekly = candidate("codex", "gpt-5.6-sol", 100, {
    label: "Codex Sol",
    capacity: {
      usedPercent: 100,
      resetsAt: new Date(now + 2 * 3_600_000).toISOString(),
      period: "weekly",
      observedAt,
    },
  });
  const spareMonthly = candidate("cursor", "gpt-5.6-sol", 25, {
    label: "Cursor Sol",
    capacity: { usedPercent: 25, resetsAt: monthlyReset, period: "monthly", observedAt },
  });
  const tied = {
    byModel: {
      "codex:gpt-5.6-sol": { domainScores: { coding: 90 } },
      "cursor:gpt-5.6-sol": { domainScores: { coding: 90 } },
    },
  };
  const ranked = rankRoutingCandidates(
    [spentWeekly, spareMonthly],
    ask("implement the parser", { tier: "balanced", taskDomain: "coding" }),
    settings,
    tied,
  );
  assert.equal(ranked[0]?.provider, "cursor");
  assert.equal(ranked.at(-1)?.provider, "codex", "the empty weekly Codex pool sorts behind Cursor's monthly leftover");
});

test("a spent pool that resets within the day sorts behind a live one", () => {
  const spent = candidate("codex", "gpt-5.6-luna", 100, {
    capacity: { usedPercent: 100, resetsAt: new Date(now + 2 * 3_600_000).toISOString(), period: "weekly", observedAt },
  });
  const ranked = rankRoutingCandidates(
    [spent, candidate("claude", "claude-haiku-4-5", 60)],
    ask("reply to this", { tier: "quick", taskDomain: "general" }),
    settings,
  );
  assert.equal(ranked[0]?.model, "claude-haiku-4-5");
  assert.equal(ranked[0]?.usedPercent, 60, "orchestration rows carry the used percent the live check reads");
});

test("public scores decide the fit, and the decision says which score it read", () => {
  // Thirty other models ten points apart put the 25th-best at 1470.
  const field = Array.from({ length: 30 }, (_, index) => ({ name: `m${index + 1}`, org: "lab", value: 1690 - 10 * index }));
  const board = [
    { name: "gpt-5.6-sol-xhigh", org: "openai", value: 1700 },
    { name: "claude-opus-5-5-high", org: "anthropic", value: 1620 },
    ...field,
  ]
    .sort((a, b) => b.value - a.value)
    .map((row, index) => ({ ...row, rank: index + 1 }));
  const agents = [
    { name: "GPT 5.6 Sol (xHigh)", org: "openai", value: 0.2 },
    { name: "Claude Opus 5.5 (High)", org: "anthropic", value: 0.15 },
    ...Array.from({ length: 30 }, (_, index) => ({ name: `Agent ${index + 1}`, org: "lab", value: 0.14 - 0.01 * index })),
  ].map((row, index) => ({ ...row, rank: index + 1 }));
  const feed: BotScoresFeed = {
    version: 1,
    source: "lmarena",
    fetchedAt: "2026-08-12T00:00:00.000Z",
    published: {},
    tables: { "webdev:overall": board, "agent:overall": agents },
  };
  applyBotScoresFeed(feed);
  const rows = [candidate("codex", "gpt-5.6-sol"), candidate("claude", "claude-opus-5-5")];
  const request = ask("implement the parser", { tier: "deep", taskDomain: "coding" });
  const decision = chooseRoutingDecision(rows, request, settings);
  assert.equal(decision?.model, "gpt-5.6-sol");
  assert.match(decision!.reason, /coding 100\/100/, "first on Code Arena and on the Agent Arena");
  const opus = rankRoutingCandidates(rows, request, settings).find((row) => row.provider === "claude")!.orchestration!;
  assert.equal(opus.fit.origin, "public");
  assert.equal(opus.fit.score, 85, "eighty points behind on Code Arena, second on the Agent Arena: half each");
  assert.match(opus.fit.source, /^LMArena Code Arena #\d+ \(high run\) · LMArena Agent Arena #2 \(high run\)$/);
  assert.equal(opus.quality, opus.fit.score, "the Agent Arena is in the score, not added on top");
});

test("an older model on the same plan gives way to a newer one that scores at least as well", () => {
  const onCursor = (model: string, label: string) => candidate("cursor", model, 20, { label });
  const rows = [onCursor("claude-opus-4-7", "Opus 4.7"), onCursor("claude-opus-5-5", "Opus 5.5"), onCursor("claude-4.6-opus", "Opus 4.6")];
  // Quick work takes any bot, so the older rows clear the bar and are there to give way.
  const request = ask("rename the helper", { tier: "quick", taskDomain: "coding" });
  const ranked = rankRoutingCandidates(rows, request, settings);
  assert.deepEqual(ranked.map((row) => row.model), ["claude-opus-5-5"]);
  assert.deepEqual(ranked[0]!.orchestration!.supersedes!.map((row) => row.label).sort(), ["Opus 4.6", "Opus 4.7"]);
  assert.ok(ranked[0]!.orchestration!.why.some((line) => /stands in for .*: older, same plan/.test(line)));
  // A coordinator that names the older model still gets the newer one on that plan.
  const named = chooseRoutingDecision(rows, { ...request, preferred: [{ provider: "cursor", model: "claude-opus-4-7" }] }, settings);
  assert.equal(named?.model, "claude-opus-5-5");
});

test("a newer model does not displace one on another plan, or one that is better at the task", () => {
  const request = ask("rename the helper", { tier: "quick", taskDomain: "coding" });
  const plans = rankRoutingCandidates(
    [candidate("claude", "claude-opus-5-5"), candidate("cursor", "claude-opus-4-8", 20, { label: "Cursor Opus 4.8" })],
    request,
    settings,
  );
  assert.equal(plans.length, 2, "two plans, two allowances: both stay");
  // In chat answers Grok 4.5 still reads better than Grok 4.6 on the desk table.
  const general = rankRoutingCandidates(
    [candidate("grok", "grok-4.6"), candidate("grok", "grok-4.5")],
    ask("reply to this", { tier: "quick", taskDomain: "general" }),
    settings,
  );
  assert.equal(general.length, 2);
});

test("a model whose runs take more of the plan pays for it, once the desk has measured enough runs", () => {
  // Sol on Codex and on Cursor: the same model and price on two pools.
  const rows = [candidate("codex", "gpt-5.6-sol"), candidate("cursor", "gpt-5.6-sol", 20, { label: "Cursor Sol" })];
  const request = ask("implement the parser", { tier: "balanced", taskDomain: "coding" });
  const draws: RunDraws = {
    byModel: {
      [runDrawKey("codex", "gpt-5.6-sol")]: { medianTokens: 200_000, runs: 5 },
      [runDrawKey("cursor", "gpt-5.6-sol")]: { medianTokens: 50_000, runs: 5 },
    },
    deskMedianTokens: 100_000,
    deskRuns: 12,
  };
  const measured = rankRoutingCandidates(withRunDraws(rows, draws), request, settings);
  assert.equal(measured[0]?.provider, "cursor", "the leaner runs take it");
  const codex = measured.find((row) => row.provider === "codex")!.orchestration!;
  assert.equal(codex.draw?.applied, 2, "twice the desk's median run doubles what its typical run costs");
  const cursor = measured.find((row) => row.provider === "cursor")!.orchestration!;
  assert.ok(Math.abs(codex.cost.perRun - 4 * cursor.cost.perRun) < 1e-9, "same price, four times the draw: four times the run cost");
  assert.ok(codex.why.includes("about 200k tokens a finished run over 5 runs, 2× the desk's median"));
  // Two runs are not enough to judge a model by.
  const few = withRunDraws(rows, { ...draws, byModel: { ...draws.byModel, [runDrawKey("cursor", "gpt-5.6-sol")]: { medianTokens: 50_000, runs: 2 } } });
  assert.equal(few.find((row) => row.provider === "cursor")?.draw, undefined);
});

test("at alike quality the cheaper list price takes the work, and a dearer model needs a real quality lead", () => {
  const request = ask("implement the parser", { tier: "balanced", taskDomain: "coding" });
  // GPT-6 Sol reads GPT-5.6 Sol's row; on another pool, and GPT-5.6 Sol's output costs less.
  listPrices([["openai/gpt-6-sol", 2, 10], ["openai/gpt-5.6-sol", 2, 6], ["anthropic/claude-opus-5-5", 5, 25]]);
  const alike = rankRoutingCandidates([candidate("codex", "gpt-6-sol"), candidate("cursor", "gpt-5.6-sol", 20, { label: "Cursor Sol" })], request, settings);
  assert.equal(alike[0]?.model, "gpt-5.6-sol");
  const dearer = alike.find((row) => row.provider === "codex")!.orchestration!;
  assert.ok(dearer.why.includes("about $0.42 a typical run ($2/M in, $10/M out)"));
  // Opus leads Sol by 23 points at two and a half times the run cost: well worth it.
  listPrices([["openai/gpt-5.6-sol", 2, 10], ["anthropic/claude-opus-5-5", 5, 25]]);
  const lead = rankRoutingCandidates([candidate("codex", "gpt-5.6-sol"), candidate("claude", "claude-opus-5-5")], request, settings);
  assert.equal(lead[0]?.model, "claude-opus-5-5");
  // At a hundred and fifty times the run cost it is not, when the match score is tied.
  listPrices([["openai/gpt-5.6-sol", 2, 10], ["anthropic/claude-opus-5-5", 300, 1500]]);
  const tied = {
    byModel: {
      "codex:gpt-5.6-sol": { domainScores: { coding: 90 } },
      "claude:claude-opus-5-5": { domainScores: { coding: 90 } },
    },
  };
  const dear = rankRoutingCandidates([candidate("codex", "gpt-5.6-sol"), candidate("claude", "claude-opus-5-5")], request, settings, tied);
  assert.equal(dear[0]?.model, "gpt-5.6-sol");
});

test("run costs are priced on this desk's own typical run once it has one", () => {
  listPrices([["openai/gpt-5.6-sol", 2, 10]]);
  const ranked = rankRoutingCandidates(
    [candidate("codex", "gpt-5.6-sol")],
    ask("implement the parser", { tier: "balanced", taskDomain: "coding", typicalRun: { input: 10_000, output: 1_000, cacheRead: 0, cacheWrite: 0 } }),
    settings,
  );
  assert.ok(Math.abs(ranked[0]!.orchestration!.cost.perRun - 0.03) < 1e-9);
  assert.ok(ranked[0]!.orchestration!.why.includes("about 3¢ a typical run ($2/M in, $10/M out)"));
});

test("a finished worker run's draw is what the ledger recorded for it while it ran", () => {
  const worker = (id: string, model: string, run: Partial<Session["agentRun"]> | undefined, parentId = "head") =>
    ({ id, parentId, provider: "codex", model, agentRun: run ? { status: "completed", startedAt: 1_000, finishedAt: 2_000, ...run } : undefined }) as Session;
  const event = (sessionId: string, at: number, tokens: number): UsageEvent => ({
    id: `${sessionId}-${at}`,
    at,
    provider: "codex",
    model: "gpt-5.6-sol",
    sessionId,
    inputTokens: tokens,
    outputTokens: 0,
    cacheReadTokens: 50_000,
    cacheWriteTokens: 0,
  });
  const draws = measureRunDraws(
    [
      event("a", 1_500, 10_000),
      event("a", 61_999, 5_000),
      event("a", 90_000, 99_000),
      event("b", 1_500, 30_000),
      event("c", 1_500, 20_000),
      event("head", 1_500, 70_000),
      event("failed", 1_500, 80_000),
    ],
    [
      worker("a", "gpt-5.6-sol", {}),
      worker("b", "gpt-5.6-sol", {}),
      worker("c", "gpt-5.6-sol", {}),
      worker("empty", "gpt-5.6-sol", {}),
      worker("failed", "gpt-5.6-sol", { status: "failed" }),
      { id: "head", provider: "codex", model: "gpt-5.6-sol" } as Session,
    ],
  );
  // a: 15k inside its run and the minute after (cache reads do not count); b: 30k; c: 20k.
  assert.deepEqual(draws.byModel[runDrawKey("codex", "gpt-5.6-sol")], { medianTokens: 20_000, runs: 3 });
  assert.equal(draws.deskRuns, 3, "the head, a failed run and a run with nothing recorded are not measured");
  assert.equal(draws.deskMedianTokens, 20_000);
});

test("a run's speed is its output over its wall time, and estimated rows are not measured", () => {
  const run = (id: string, seconds: number) =>
    ({ id, parentId: "head", provider: "grok", model: "grok-4.6", agentRun: { status: "completed", startedAt: 0, finishedAt: seconds * 1000 } }) as Session;
  const out = (sessionId: string, outputTokens: number, source?: UsageEvent["source"]): UsageEvent => ({
    id: `${sessionId}-${outputTokens}-${source ?? ""}`,
    at: 1_000,
    provider: "grok",
    model: "grok-4.6",
    sessionId,
    inputTokens: 1_000,
    outputTokens,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    ...(source ? { source } : {}),
  });
  const draws = measureRunDraws(
    [out("fast", 6_000, "turn"), out("slow", 3_000, "turn"), out("slow", 90_000, "estimate"), out("short", 900, "turn"), out("guessed", 5_000, "estimate")],
    [run("fast", 60), run("slow", 100), run("short", 5), run("guessed", 60)],
  );
  const grok = draws.byModel[runDrawKey("grok", "grok-4.6")]!;
  // fast: 6,000 in 60s = 100/s; slow: 3,000 in 100s = 30/s; a 5-second run is too short to time.
  assert.equal(grok.runs, 3, "a run the desk only estimated is not measured at all");
  assert.equal(grok.outputPerSecond, 65);
  assert.equal(draws.deskOutputPerSecond, 65);
});

test("each tier says what it weighs", () => {
  assert.equal(
    orchestrationTierNote("quick"),
    "Quick: any bot; quality counts up to 40; each doubling of run cost −9; each doubling of speed +6; a full week or month −8, a full 5h window −4, then plan terms ×1.5.",
  );
  assert.equal(
    orchestrationTierNote("balanced"),
    "Balanced: 30/100 to qualify; every point of quality counts; each doubling of run cost −3.5; each doubling of speed +2.5; a full week or month −8, a full 5h window −4, then plan terms ×1.",
  );
  assert.equal(
    orchestrationTierNote("deep"),
    "Deep: 70/100 to qualify; every point of quality counts; each doubling of run cost −1.5; speed does not count; a full week or month −8, a full 5h window −4, then plan terms ×0.5.",
  );
});

test("on balanced work the frontier is never ranked level with a model half as good", () => {
  // GPT-6 Astra once sat below GPT-5.6 Sol on balanced coding: quality stopped counting at 7 of 10.
  listPrices([["openai/gpt-6-astra", 10, 50], ["openai/gpt-5.6-sol", 2, 10]]);
  const ranked = rankRoutingCandidates(
    [candidate("codex", "gpt-6-astra"), candidate("cursor", "gpt-5.6-sol", 20, { label: "Cursor Sol" })],
    ask("implement the parser", { tier: "balanced", taskDomain: "coding" }),
    settings,
  );
  assert.deepEqual(ranked.map((row) => row.model), ["gpt-6-astra", "gpt-5.6-sol"]);
  const [astra, sol] = ranked.map((row) => row.orchestration!);
  assert.equal(astra!.points.quality, 90);
  assert.equal(sol!.points.quality, 48);
});

test("quick work takes the faster bot, and deep work takes the better one however slow", () => {
  // Same list price, so only quality and speed differ: Opus 5.5 codes better, Sol runs four times faster here.
  listPrices([["openai/gpt-5.6-sol", 2, 10], ["anthropic/claude-opus-5-5", 2, 10]]);
  const draws: RunDraws = {
    byModel: {
      [runDrawKey("codex", "gpt-5.6-sol")]: { medianTokens: 100_000, runs: 5, outputPerSecond: 80 },
      [runDrawKey("claude", "claude-opus-5-5")]: { medianTokens: 100_000, runs: 5, outputPerSecond: 20 },
    },
    deskMedianTokens: 100_000,
    deskRuns: 12,
    deskOutputPerSecond: 40,
  };
  const rows = withRunDraws([candidate("codex", "gpt-5.6-sol"), candidate("claude", "claude-opus-5-5")], draws);
  const tied = {
    byModel: {
      "codex:gpt-5.6-sol": { domainScores: { coding: 85 } },
      "claude:claude-opus-5-5": { domainScores: { coding: 85 } },
    },
  };
  const quick = rankRoutingCandidates(rows, ask("rename the helper", { tier: "quick", taskDomain: "coding" }), settings, tied);
  assert.equal(quick[0]?.model, "gpt-5.6-sol");
  const sol = quick[0]!.orchestration!;
  assert.equal(sol.speed.doublings, 1);
  assert.equal(sol.points.speed, 6);
  assert.ok(sol.why.includes("80 tok/s here, 2× the desk's median"));
  const deep = rankRoutingCandidates(rows, ask("design the storage layer", { tier: "deep", taskDomain: "coding" }), settings);
  assert.equal(deep[0]?.model, "claude-opus-5-5");
  assert.equal(deep[0]?.orchestration?.points.speed, 0);
  // Without timed runs a row reads its family's speed rating.
  const unmeasured = rankRoutingCandidates([candidate("codex", "gpt-5.6-luna")], ask("rename the helper", { tier: "quick", taskDomain: "coding" }), settings);
  assert.equal(unmeasured[0]?.orchestration?.speed.label, "speed 5/5 (family)");
  assert.equal(unmeasured[0]?.orchestration?.speed.doublings, 1);
});

test("pool load counts running workers and routes handed out a moment ago", () => {
  const load = activeRouteLoad(
    [
      { provider: "claude", model: "claude-opus-5-5", agentRun: { status: "running" } },
      { provider: "claude", model: "claude-sonnet-5", agentRun: { status: "running" } },
      { provider: "codex", model: "gpt-5.6-sol", agentRun: { status: "completed" } },
      { provider: "custom", model: "MiniMax-M3", customBotId: "mm", agentRun: { status: "running" } },
      { provider: "grok", model: "grok-4.7" },
    ],
    [
      { key: "codex", at: now - 1_000 },
      { key: "grok", at: now - RECENT_ROUTE_MS - 1 },
    ],
    now,
  );
  assert.deepEqual(load, { claude: 2, "bot:mm": 1, codex: 1 });
  assert.equal(routingPoolKey({ provider: "custom", model: "MiniMax-M3", customBotId: "mm" }), "bot:mm");
});

test("naming a language or framework makes an ask coding work", () => {
  assert.equal(inferTaskDomain("Build the settings screen for bot scores and wire it into the store (React + TypeScript)"), "coding");
  assert.equal(inferTaskDomain("port the enemy spawner to GDScript"), "coding");
  assert.equal(inferTaskDomain("write the launch blog post for the new referral system"), "writing");
});

test("a coordinator names a row by id, by the desk's name for it, or by a family", () => {
  const rows = [
    candidate("grok", "grok-4.7"),
    candidate("cursor", "grok-4.7-high", 20, { label: "Cursor Grok 4.7" }),
    candidate("codex", "gpt-5.6-sol", 20, { label: "GPT-5.6-Sol" }),
    minimax(),
  ];
  assert.deepEqual(candidatesNamedBy(rows, { model: "gpt-5.6-sol" }).map((row) => row.provider), ["codex"]);
  assert.deepEqual(candidatesNamedBy(rows, { model: "GPT-5.6-Sol" }).map((row) => row.provider), ["codex"]);
  assert.deepEqual(candidatesNamedBy(rows, { model: "grok-4.7" }).map((row) => row.provider), ["grok", "cursor"]);
  assert.deepEqual(candidatesNamedBy(rows, { provider: "cursor", model: "grok-4.7" }).map((row) => row.provider), ["cursor"]);
  assert.deepEqual(candidatesNamedBy(rows, { provider: "custom", model: "MiniMax-M3" }).map((row) => row.customBotId), ["mm"]);
  assert.deepEqual(candidatesNamedBy(rows, { model: "" }), []);
});

test("quick tier breaks quality-cap ties with considerate cost and speed instead of raw fit score", () => {
  listPrices([
    ["openai/gpt-5.6-luna", 0.25, 1.0],
    ["anthropic/claude-opus-5-5", 15, 75],
  ]);
  const knowledge = {
    byModel: {
      "codex:gpt-5.6-luna": { domainScores: { coding: 65 } },
      "claude:claude-opus-5-5": { domainScores: { coding: 92 } },
    },
  };

  const ranked = rankRoutingCandidates(
    [candidate("claude", "claude-opus-5-5", 10), candidate("codex", "gpt-5.6-luna", 10)],
    ask("rename helper across module", { tier: "quick", taskDomain: "coding" }),
    settings,
    knowledge,
  );
  assert.equal(ranked[0]?.orchestration?.points.quality, 40);
  assert.equal(ranked[1]?.orchestration?.points.quality, 40);
  assert.equal(ranked[0]?.model, "gpt-5.6-luna");
});

test("balanced tier uses a 3-point peer band to spread busy load while keeping >3pt quality leads strict", () => {
  const withinBandKnowledge = {
    byModel: {
      "claude:claude-opus-5-5": { domainScores: { coding: 88 } },
      "codex:gpt-5.6-sol": { domainScores: { coding: 86 } },
    },
  };
  const baseRows = [candidate("claude", "claude-opus-5-5", 20), candidate("codex", "gpt-5.6-sol", 20)];
  const idleWithinBand = rankRoutingCandidates(
    baseRows,
    ask("implement parser", { tier: "balanced", taskDomain: "coding" }),
    settings,
    withinBandKnowledge,
  );
  assert.equal(idleWithinBand[0]?.model, "claude-opus-5-5");

  const busyWithinBand = rankRoutingCandidates(
    baseRows,
    ask("implement parser", { tier: "balanced", taskDomain: "coding", activeLoad: { claude: 2 } }),
    settings,
    withinBandKnowledge,
  );
  assert.equal(busyWithinBand[0]?.model, "gpt-5.6-sol");

  const burstWithinBand = rankRoutingCandidates(
    [
      candidate("claude", "claude-opus-5-5", 20, {
        shortWindow: { usedPercent: 98, resetsAt: new Date(now + 3 * 3_600_000).toISOString(), observedAt },
      }),
      candidate("codex", "gpt-5.6-sol", 20),
    ],
    ask("implement parser", { tier: "balanced", taskDomain: "coding" }),
    settings,
    withinBandKnowledge,
  );
  assert.equal(burstWithinBand[0]?.model, "gpt-5.6-sol");

  const strictGapKnowledge = {
    byModel: {
      "claude:claude-opus-5-5": { domainScores: { coding: 88 } },
      "codex:gpt-5.6-sol": { domainScores: { coding: 84 } },
    },
  };
  const busyStrictGap = rankRoutingCandidates(
    baseRows,
    ask("implement parser", { tier: "balanced", taskDomain: "coding", activeLoad: { claude: 2 } }),
    settings,
    strictGapKnowledge,
  );
  assert.equal(busyStrictGap[0]?.model, "claude-opus-5-5");
});

test("quick work domains keep tiny floor models behind capable rows and let Terra/Sonnet beat pricey heavyweights", () => {
  listPrices([
    ["openai/gpt-6-luna", 0.1, 0.5],
    ["openai/gpt-6.1-terra", 1, 5],
    ["anthropic/claude-opus-5-5", 4, 20],
    ["openai/gpt-6.2-astra", 8, 40],
  ]);
  const rows = [
    candidate("codex", "gpt-6-luna", 20),
    candidate("codex", "gpt-6.1-terra", 20),
    candidate("claude", "claude-opus-5-5", 20),
    candidate("codex", "gpt-6.2-astra", 20),
  ];
  const quickCoding = rankRoutingCandidates(rows, ask("add unit test for parser", { tier: "quick", taskDomain: "coding" }), settings);
  assert.equal(quickCoding[0]?.model, "gpt-6.1-terra");
  assert.equal(quickCoding[quickCoding.length - 1]?.model, "gpt-6-luna");

  const quickComputerUse = rankRoutingCandidates(rows, ask("click through login form in browser", { tier: "quick", taskDomain: "computer-use" }), settings);
  assert.equal(quickComputerUse[0]?.model, "gpt-6.1-terra");
  assert.equal(quickComputerUse[quickComputerUse.length - 1]?.model, "gpt-6-luna");

  const quickResearch = rankRoutingCandidates(rows, ask("research competitor pricing", { tier: "quick", taskDomain: "research" }), settings);
  assert.equal(quickResearch[0]?.model, "gpt-6.1-terra");
  assert.equal(quickResearch[quickResearch.length - 1]?.model, "gpt-6-luna");
});

test("balanced and deep exclude a 5h tight-burst candidate from healthy top peers even with a 20-pt fit lead", () => {
  const knowledge = {
    byModel: {
      "claude:claude-opus-5-5": { domainScores: { coding: 100 } },
      "codex:gpt-5.6-sol": { domainScores: { coding: 80 } },
    },
  };
  const rows = [
    candidate("claude", "claude-opus-5-5", 20, {
      shortWindow: { usedPercent: 95, resetsAt: new Date(now + 3 * 3_600_000).toISOString(), observedAt },
    }),
    candidate("codex", "gpt-5.6-sol", 20),
  ];
  const balanced = rankRoutingCandidates(rows, ask("refactor router", { tier: "balanced", taskDomain: "coding" }), settings, knowledge);
  assert.equal(balanced[0]?.model, "gpt-5.6-sol");

  const deep = rankRoutingCandidates(rows, ask("architect distributed lock", { tier: "deep", taskDomain: "coding" }), settings, knowledge);
  assert.equal(deep[0]?.model, "gpt-5.6-sol");
});

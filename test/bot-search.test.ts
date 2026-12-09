import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { customHttpTools } from "../electron/custom-tools";
import { botKnowledgeForAgents, findBots, findBotsDigest, FIND_BOTS_MAX_SQUAD, type FindBotsDesk } from "../src/lib/bot-search";
import { orchestrationKnowledgeBrief, botKnowledgeSnapshot } from "../src/lib/domain-benchmark";
import { routingProfileForModel, savedBotKnowledgeDepth, withBotKnowledgeDepth, type RoutingCandidate } from "../src/lib/routing";
import { normalizeSettings } from "../src/lib/settings";
import type { GrokPlanUsage, ProviderId, Settings } from "../src/lib/types";
import { deskCallCatalog, formatDeskRoster } from "../src/lib/watch";

const ROOT = path.resolve(import.meta.dirname, "..");
const now = Date.parse("2026-08-13T00:00:00Z");
const observedAt = new Date(now - 60_000).toISOString();

function weekly(used: number): GrokPlanUsage {
  return {
    usedPercent: used,
    leftPercent: 100 - used,
    period: "weekly",
    resetsAt: "2026-08-17T00:00:00.000Z",
    observedAt,
    prepaidBalance: 0,
    products: [
      { product: "session", label: "5h", usagePercent: 10, resetsAt: "2026-08-13T03:00:00.000Z" },
      { product: "weekly_all", label: "All models", usagePercent: used, resetsAt: "2026-08-17T00:00:00.000Z" },
    ],
  };
}

const bot = (over: Record<string, unknown>) => ({
  color: "#ff9f0a",
  api: "openai-completions",
  apiKey: "sk-test",
  contextWindow: 1_000_000,
  createdAt: 1,
  ...over,
});

const settings = normalizeSettings({
  llms: { codex: { connected: true }, claude: { connected: true } },
  customBots: [
    bot({ id: "mm", name: "MiniMax", baseUrl: "https://api.minimax.io/v1", model: "MiniMax-M3" }),
    bot({ id: "gb", name: "Grok Bot", baseUrl: "http://127.0.0.1:8787/v1", model: "grok-bot" }),
  ],
  routing: { enabled: true, auto: true, allowLocal: true },
}) as Settings;

const desk = (over: Partial<FindBotsDesk> = {}): FindBotsDesk => ({
  settings,
  statuses: [],
  plans: { codex: weekly(20), claude: weekly(20), custom: { mm: weekly(20) } },
  sessions: [],
  now,
  ...over,
});

test("find_bots ranks the desk for a task and spreads a squad over pools", () => {
  const result = findBots({ task: "implement the parser in src/parse.ts", tier: "balanced", squad: 3 }, desk());
  assert.equal(result.domain, "coding");
  assert.equal(result.tier, "balanced");
  assert.ok(result.picks.length > 0);
  for (let index = 1; index < result.picks.length; index += 1) {
    assert.ok(result.picks[index - 1]!.considerate >= result.picks[index]!.considerate, "picks come in the order the desk would pick");
  }
  assert.equal(result.squad.length, 3);
  const pools = new Set(result.squad.map((row) => (row.provider === "custom" ? `bot:${row.bot}` : row.provider)));
  assert.ok(pools.size >= 2, `a squad of three spreads over pools, got ${[...pools].join(", ")}`);
  for (const row of result.squad) {
    assert.ok(row.provider && row.model, "each squad row carries what a spawn needs");
    assert.match(row.plan, /% left this week · resets in 4d 0h/);
  }
  assert.match(result.howToUse, /workhorse_spawn_agent/);
  assert.match(result.scores, /desk's own table/);
});

test("find_bots says why a bot was not picked, clamps the squad, and honours the chat's list", () => {
  const result = findBots({ task: "implement the parser", domain: "coding", tier: "balanced", squad: 40 }, desk());
  assert.ok(result.squad.length <= FIND_BOTS_MAX_SQUAD);
  assert.ok(result.notPicked.some((row) => row.label === "Grok Bot" && /never takes desk work/.test(row.reason)));
  assert.ok(
    result.notPicked.some((row) => row.label === "MiniMax" && /under the 30\/100 bar for coding/.test(row.reason)),
    "a weak coder is named with its bar",
  );
  // Quick work takes any bot, so the older Opus clears the bar and is there to give way.
  const quick = findBots({ task: "rename the helper", domain: "coding", tier: "quick" }, desk());
  assert.ok(
    quick.notPicked.some((row) => row.label === "Opus 4.8" && /gives way to Opus 5\.5, newer on the same plan/.test(row.reason)),
    "an older generation on the same plan names the one it gives way to",
  );
  assert.equal(findBots({ task: "implement the parser", squad: 0 }, desk()).squad.length, 1);
  const narrowed = findBots(
    { task: "implement the parser", squad: 2 },
    desk({ narrow: (rows) => rows.filter((row) => row.provider === "codex") }),
  );
  assert.ok(narrowed.picks.every((row) => row.provider === "codex"));
  assert.ok(narrowed.squad.every((row) => row.provider === "codex"));
});

test("the orchestrator's brief lists picks with their plan terms and points at find_bots", () => {
  const brief = orchestrationKnowledgeBrief(
    botKnowledgeSnapshot({
      settings,
      routing: settings.routing,
      statuses: [],
      plans: { codex: weekly(20), claude: weekly(20), custom: { mm: weekly(20) } },
      domain: "coding",
      tier: "balanced",
      now,
    }),
  );
  assert.match(brief, /Task domain: coding\. Tier: balanced\. Bar: 30\/100\./);
  assert.match(brief, /Scores are out of 100 and steep: only a board's leader scores 100/);
  // The pool's leftover in the desk's words, then its reset and pace: a head plans around both.
  assert.match(
    brief,
    /^1\. .+ — coding \d+\/100 \(.+\) — .+ — \d+% left of this week's plan overall \(the whole week pool, not this prompt\) · resets in 4d 0h/m,
  );
  assert.match(brief, /workhorse_find_bots/);
  assert.match(brief, /workhorse_bot_knowledge/);
  assert.match(brief, /usage −1\.6/);
  // A MiniMax head meant to "chain the docs slice after the fixes", waited for the reports, and never started it.
  assert.match(brief, /Start every slice in this turn\. When one needs another's result, .+ spawn it now with after set to that worker's name/);
  assert.match(brief, /Once the reports are in, the desk starts no new work, so a slice left for later is never done\./);
  assert.match(brief, /Grok Bot \(Grok Bot\): Grok Bot never takes desk work/);
  assert.doesNotMatch(brief, /sk-test|api\.minimax\.io|127\.0\.0\.1/, "no keys or URLs in a brief");
});

test("find_bots reads the owner's rubric, as a spawn does", () => {
  const rubric = { ...settings, botKnowledge: { byModel: { "custom:mm:MiniMax-M3": { domainScores: { coding: 95 } } }, scale: 100 as const } };
  const result = findBots({ task: "implement the parser", domain: "coding", tier: "balanced" }, desk({ settings: rubric }));
  const minimax = result.picks.find((row) => row.bot === "MiniMax");
  assert.ok(minimax, "a 3/100 coder the owner scores 95 is picked");
  assert.equal(minimax!.score, 95);
  assert.equal(minimax!.source, "Your rubric on this desk");
});

test("a chat that staffs workers gets who the desk would pick in the plain bot list", () => {
  const lines = findBotsDigest(desk());
  assert.match(lines[0]!, /^Who the desk would pick at balanced, best first, with each one's score out of 100 and what a typical run costs\. workhorse_find_bots ranks any slice at any tier:$/);
  assert.match(lines.find((line) => line.startsWith("- coding: "))!, /^- coding: .+ \d+\/100, (\$\d+\.\d\d|\d+¢|<1¢) a run(; .+ \d+\/100, (\$\d+\.\d\d|\d+¢|<1¢) a run)*$/);
  assert.ok(lines.some((line) => line.startsWith("- writing: ")));
  const roster = JSON.parse(
    formatDeskRoster(
      deskCallCatalog({ settings, usage: [], plans: { codex: weekly(20), claude: weekly(20), custom: { mm: weekly(20) } }, permits: {}, now }),
      { ranked: lines },
    ),
  ) as { summary: string; ranked?: string[] };
  assert.deepEqual(roster.ranked, lines);
  assert.ok(roster.summary.includes(lines[1]!), "the summary a head reads carries the picks");
  assert.equal(JSON.parse(formatDeskRoster([])).ranked, undefined, "no callable bots, no picks");
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /const ranked = listing && orchestrationEnabled\(listing\.crewModes\)\r?\n\s+\? findBotsDigest\(/, "only a chat that staffs workers pays for them");
});

test("a custom head gets find_bots and the mission tool; a custom worker does not", () => {
  const head = customHttpTools().map((tool) => tool.name);
  assert.ok(head.includes("workhorse_find_bots"));
  assert.ok(head.includes("workhorse_bot_knowledge"));
  assert.ok(head.includes("workhorse_continue_mission"));
  const worker = customHttpTools([], { role: "worker" }).map((tool) => tool.name);
  assert.ok(worker.includes("workhorse_bot_knowledge"), "a worker can read Bot knowledge");
  assert.ok(!worker.includes("workhorse_find_bots"));
  assert.ok(!worker.includes("workhorse_continue_mission"));
  const auditor = customHttpTools([], { role: "auditor" }).map((tool) => tool.name);
  assert.ok(auditor.includes("workhorse_bot_knowledge"));
  assert.ok(!auditor.includes("workhorse_find_bots"));
  const bridge = readFileSync(path.join(ROOT, "electron", "workhorse-bridge.ts"), "utf8");
  assert.match(bridge, /raw\.action === "find-bots"/, "the bridge carries the find-bots action to the desk");
  assert.match(bridge, /raw\.action === "bot-knowledge"/);
  const mcp = readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8");
  assert.match(mcp, /name: "workhorse_find_bots"/);
  assert.match(mcp, /name: "workhorse_bot_knowledge"/);
  assert.match(mcp, /A squad row from workhorse_find_bots may be passed as provider and model/);
});

test("bot_knowledge is the screen, with a usage weight on every metered plan and no secrets", () => {
  const view = botKnowledgeForAgents({}, desk());
  assert.equal(view.domain, "coding");
  assert.equal(view.tier, "balanced");
  assert.match(view.brief, /workhorse_bot_knowledge/);
  assert.match(view.weighs, /full week or month −8/);
  const metered = view.models.find((row) => row.callable && row.usagePoints > 0);
  assert.ok(metered, "a callable pool shows how much of its plan is already used");
  assert.equal(metered!.usagePoints, 1.6, "20% of a week is 1.6 of the 8-point usage weight");
  assert.match(metered!.planTerms ?? "", /usage −1\.6/);
  const text = JSON.stringify(view);
  assert.doesNotMatch(text, /sk-test|api\.minimax\.io|127\.0\.0\.1/);
  const writing = botKnowledgeForAgents({ domain: "writing", tier: "deep" }, desk());
  assert.equal(writing.domain, "writing");
  assert.equal(writing.tier, "deep");
  const claudeRow = view.models.find((row) => row.provider === "claude");
  assert.equal(claudeRow?.pool, "Claude");
  assert.match(view.brief, new RegExp(`${claudeRow!.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\(Claude\\)`));
});

test("a Cursor Fable and a Claude Fable are named as different pools", () => {
  const seated = (provider: ProviderId, model: string, label: string): RoutingCandidate => ({
    provider,
    model,
    label,
    connected: true,
    profile: routingProfileForModel(provider, model),
    capacity: { usedPercent: 20, resetsAt: "2026-08-17T00:00:00.000Z", period: "weekly", observedAt },
  });
  const snapshot = botKnowledgeSnapshot({
    settings,
    routing: settings.routing,
    statuses: [],
    plans: { claude: weekly(20), cursor: weekly(40) },
    domain: "coding",
    tier: "balanced",
    now,
    candidates: [
      seated("cursor", "claude-fable-5-2", "Claude Fable 5.2"),
      seated("claude", "claude-fable-5", "Fable 5"),
      seated("cursor", "grok-4.7-high", "Cursor Grok 4.7"),
    ],
  });
  const brief = orchestrationKnowledgeBrief(snapshot);
  const cursorFable = snapshot.models.find((row) => row.model === "claude-fable-5-2");
  const claudeFable = snapshot.models.find((row) => row.model === "claude-fable-5");
  const cursorGrok = snapshot.models.find((row) => row.model === "grok-4.7-high");
  assert.equal(cursorFable?.loginLabel, "Cursor · API");
  assert.equal(claudeFable?.loginLabel, "Claude");
  assert.equal(cursorGrok?.loginLabel, "Cursor · Composer");
  assert.notEqual(cursorFable?.loginLabel, claudeFable?.loginLabel);
  // The brief prints that same pool tag on every row it names.
  assert.match(brief, /Fable 5 \(Claude\)/);
  assert.equal(`${cursorFable!.label} (${cursorFable!.loginLabel})`, "Claude Fable 5.2 (Cursor · API)");
  assert.equal(`${cursorGrok!.label} (${cursorGrok!.loginLabel})`, "Cursor Grok 4.7 (Cursor · Composer)");
});

test("tier variables change with depth, and an omitted tier uses the saved depth", () => {
  const plans = { codex: weekly(20), claude: weekly(20), custom: { mm: weekly(20) } };
  const read = (tier?: "quick" | "balanced" | "deep", saved?: Settings) =>
    botKnowledgeSnapshot({
      settings: saved ?? settings,
      routing: (saved ?? settings).routing,
      statuses: [],
      plans,
      domain: "coding",
      ...(tier ? { tier } : {}),
      now,
    });
  const quick = read("quick");
  const deep = read("deep");
  assert.ok(quick.models.length > 0 && quick.models.every((row) => row.tierPoints), "every quick row has tier variables");
  assert.ok(deep.models.every((row) => row.tierPoints), "every deep row has tier variables");
  const differed = quick.models.find((row) => {
    const other = deep.models.find((item) => item.provider === row.provider && item.model === row.model && item.customBotId === row.customBotId);
    const a = row.tierPoints;
    const b = other?.tierPoints;
    if (!a || !b) return false;
    return a.quality !== b.quality && a.cost !== b.cost && a.speed !== b.speed && a.plan !== b.plan;
  });
  assert.ok(differed, "the same model shows different quality, cost, speed, and plan on quick vs deep");
  const under = deep.models.find((row) => !row.clearsBar);
  assert.ok(under?.tierPoints, "a row under the bar still has the tier's variables");
  const picks = deep.models.filter((row) => row.callable && row.clearsBar);
  const firstRest = deep.models.findIndex((row) => !(row.callable && row.clearsBar));
  if (firstRest >= 0) assert.ok(picks.length <= firstRest, "callable rows that clear the bar come first");
  for (let index = 1; index < picks.length; index += 1) {
    assert.ok((picks[index - 1]!.rank ?? 0) <= (picks[index]!.rank ?? 0), "pick order follows the ranker");
  }

  const saved = { ...settings, botKnowledge: { ...(settings.botKnowledge ?? {}), depth: "deep" } } as Settings;
  const omitted = read(undefined, saved);
  assert.equal(omitted.tier, "deep");
  assert.match(orchestrationKnowledgeBrief(omitted), /Tier: deep\./);
  const deepTask = "investigate the root cause of this production security bug and prove linearizability";
  assert.equal(botKnowledgeForAgents({ task: deepTask }, desk({ settings: saved })).tier, "deep");
  assert.equal(botKnowledgeForAgents({ domain: "coding", tier: "quick" }, desk({ settings: saved })).tier, "quick");
  assert.equal(findBots({ task: "rename the helper", domain: "coding" }, desk({ settings: saved })).tier, "deep");
  assert.equal(botKnowledgeForAgents({ task: deepTask }, desk()).tier, "balanced", "no saved depth stays on Balanced");
  assert.match(orchestrationKnowledgeBrief(read()), /Tier: balanced\./);

  const raw = { botKnowledge: { depth: "quick", byModel: { "codex:gpt-5.6-sol": { domainScores: { coding: 90 } } }, scale: 100 } };
  const restored = withBotKnowledgeDepth(normalizeSettings(raw), raw);
  assert.equal(savedBotKnowledgeDepth(restored.botKnowledge), "quick");
  assert.equal(restored.botKnowledge?.byModel?.["codex:gpt-5.6-sol"]?.domainScores?.coding, 90);
  const depthOnly = withBotKnowledgeDepth(normalizeSettings({ botKnowledge: { depth: "quick" } }), { botKnowledge: { depth: "quick" } });
  assert.equal(savedBotKnowledgeDepth(depthOnly.botKnowledge), "quick");
});

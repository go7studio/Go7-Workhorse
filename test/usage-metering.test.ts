import { deskCss } from "./desk-css";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { acpUpdateUsageSource, classifyAcpUpdate } from "../electron/grok-agent";
import { parseCustomUsage } from "../electron/custom-http";
import { largestKnownContextWindow } from "../src/lib/models";
import { normalizeSettings } from "../src/lib/settings";
import {
  applyCompactOutcome,
  backfillCursorUsage,
  billedCompactUsage,
  byModel,
  cellDotBackground,
  chatSpend,
  crewSpendRows,
  crewSpendTotal,
  cursorLaneEvents,
  deskUsageCards,
  heatCellBots,
  eventTotal,
  estimateFromSessionTurn,
  finalizeTurnUsage,
  formatIoLine,
  formatTokens,
  heatmapPeak,
  heatmapTotal,
  leftoverForCard,
  modelsForProvider,
  deskPulseLines,
  inRange,
  normalizeUsage,
  occupancyFromUsage,
  repairSummedPromptTurn,
  settleTurnUsage,
  stretchHeatmap,
  sumRequestBills,
  tokenUsageReport,
  usageTimestamp,
  visibleUsageEvents,
  usageFocusFacts,
  vendorTidePercent,
} from "../src/lib/usage";
import type { UsageDraft } from "../src/lib/types";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Every fixture below is a shape a vendor really sends, taken from the
// adapters in node_modules or from the ledger on disk on 2026-08-17. The point
// of each test is the stored event, not the parser: what would the desk book?

const KIMI = { provider: "custom" as const, model: "hf:moonshotai/Kimi-K3", sessionId: "sess_muu6q" };

test("ACP usage_update is a context gauge and books no tokens", () => {
  // @agentclientprotocol/claude-agent-acp sends { used, size, cost } after every
  // API result: how full the window is, and the session's cost so far.
  const classified = classifyAcpUpdate({
    sessionUpdate: "usage_update",
    used: 84_312,
    size: 1_000_000,
    cost: { amount: 0.42, currency: "USD" },
  });
  assert.equal(classified.kind, "usage");
  if (classified.kind !== "usage") throw new Error("expected usage");
  assert.equal(classified.usage.source, "gauge");
  assert.equal(classified.usage.contextUsed, 84_312);
  assert.equal(classified.usage.costUsd, 0.42);
  assert.equal(classified.usage.inputTokens, 0);
  assert.equal(classified.usage.outputTokens, 0);

  // A turn made only of gauges stores zero tokens but keeps context and cost.
  const folded = finalizeTurnUsage([
    { ...KIMI, provider: "claude", model: "claude-fable-5", inputTokens: 0, outputTokens: 0, contextUsed: 80_000, source: "gauge" },
    { ...KIMI, provider: "claude", model: "claude-fable-5", inputTokens: 0, outputTokens: 0, contextUsed: 84_312, costUsd: 0.42, source: "gauge" },
  ]);
  assert.equal(folded.inputTokens, 0);
  assert.equal(folded.outputTokens, 0);
  assert.equal(folded.contextUsed, 84_312);
  assert.equal(folded.costUsd, 0.42);
});

test("Grok turn_completed is the turn total and replaces every earlier snapshot", () => {
  // Observed Grok shape: inclusive inputTokens plus cachedReadTokens. Snapshots
  // seen mid-turn are the same tokens early; the total wins, once.
  const snapshots: UsageDraft[] = [
    { provider: "grok", model: "grok-4.6", inputTokens: 5000, outputTokens: 400, cacheReadTokens: 50_000, source: "request" },
    { provider: "grok", model: "grok-4.6", inputTokens: 9000, outputTokens: 900, cacheReadTokens: 61_000, source: "request" },
  ];
  const turn = classifyAcpUpdate({
    sessionUpdate: "turn_completed",
    usage: { inputTokens: 527_934, outputTokens: 5202, cachedReadTokens: 461_440 },
  });
  if (turn.kind !== "usage") throw new Error("expected usage");
  assert.equal(turn.usage.source, "turn");
  const folded = finalizeTurnUsage([...snapshots, turn.usage as UsageDraft & { provider: "grok"; model: string }].map((d) => ({ ...KIMI, ...d })));
  assert.equal(folded.inputTokens, 66_494, "fresh = inclusive prompt minus cache");
  assert.equal(folded.outputTokens, 5202);
  assert.equal(folded.cacheReadTokens, 461_440);
  // The old fold summed or guessed; neither snapshot leaks into the total.
  assert.notEqual(folded.inputTokens, 66_494 + 5000 + 9000);
});

test("acpUpdateUsageSource names each ACP update for what it is", () => {
  const none = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  assert.equal(acpUpdateUsageSource("usage_update", none), "gauge");
  assert.equal(acpUpdateUsageSource("usage_update", { ...none, inputTokens: 12 }), "request");
  assert.equal(acpUpdateUsageSource("turn_completed", { ...none, inputTokens: 12 }), "turn");
  assert.equal(acpUpdateUsageSource("response_completed", { ...none, outputTokens: 3 }), "turn");
  assert.equal(acpUpdateUsageSource("token_count", { ...none, inputTokens: 12 }), "request");
});

test("OpenAI-shaped prompt_tokens has cache inside it; Anthropic-shaped input_tokens does not", () => {
  // OpenAI: prompt_tokens = fresh + cached; the cached share is in details.
  const openai = parseCustomUsage({
    usage: {
      prompt_tokens: 31_646,
      completion_tokens: 2511,
      prompt_tokens_details: { cached_tokens: 28_000 },
      completion_tokens_details: { reasoning_tokens: 900 },
    },
  });
  assert.equal(openai?.inputTokens, 3646, "fresh = prompt minus cached");
  assert.equal(openai?.cacheReadTokens, 28_000);
  assert.equal(openai?.outputTokens, 2511, "reasoning is already inside completion");

  // Anthropic: input_tokens is fresh only; cache is beside it. Untouched.
  const anthropic = parseCustomUsage({
    usage: { input_tokens: 74, output_tokens: 31_182, cache_read_input_tokens: 3_901_504, cache_creation_input_tokens: 0 },
  });
  assert.equal(anthropic?.inputTokens, 74);
  assert.equal(anthropic?.cacheReadTokens, 3_901_504);
  assert.equal(anthropic?.outputTokens, 31_182);

  // No cache field at all: the whole prompt is the best we know.
  const bare = parseCustomUsage({ usage: { prompt_tokens: 4625, completion_tokens: 157 } });
  assert.equal(bare?.inputTokens, 4625);
  assert.equal(bare?.cacheReadTokens, 0);
});

test("a tool loop bills each request once, including uncached context replay", () => {
  // Vendor splits cache: every request's fresh input is new work — add them.
  const split = sumRequestBills([
    { ...KIMI, inputTokens: 3000, outputTokens: 120, cacheReadTokens: 0, cacheWriteTokens: 0, source: "request" },
    { ...KIMI, inputTokens: 210, outputTokens: 445, cacheReadTokens: 2816, cacheWriteTokens: 0, source: "request" },
    { ...KIMI, inputTokens: 95, outputTokens: 1300, cacheReadTokens: 3120, cacheWriteTokens: 0, source: "request" },
  ]);
  assert.equal(split.inputTokens, 3305);
  assert.equal(split.outputTokens, 1865);
  assert.equal(split.cacheReadTokens, 5936);

  // Without cache reads every request bills its whole prompt, even when an
  // earlier request contained the same text. This is spend, not occupancy.
  const inclusive = sumRequestBills([
    { ...KIMI, inputTokens: 500_000, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0, source: "request" },
    { ...KIMI, inputTokens: 510_000, outputTokens: 30, cacheReadTokens: 0, cacheWriteTokens: 0, source: "request" },
    { ...KIMI, inputTokens: 520_000, outputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, source: "request" },
  ]);
  assert.equal(inclusive.inputTokens, 1_530_000);
  assert.equal(inclusive.outputTokens, 90);
  assert.equal(inclusive.cacheReadTokens, 0);

  // finalizeTurnUsage routes tagged requests through the same rule, and a
  // trailing gauge lands its contextUsed on the stored event.
  const folded = finalizeTurnUsage([
    { ...KIMI, inputTokens: 500_000, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0, source: "request" },
    { ...KIMI, inputTokens: 520_000, outputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, source: "request" },
    { ...KIMI, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, contextUsed: 520_000, source: "gauge" },
  ]);
  assert.equal(folded.inputTokens, 1_020_000);
  assert.equal(folded.outputTokens, 60);
  assert.equal(folded.contextUsed, 520_000);
});

test("separate identical uncached HTTP bills add without becoming snapshots", () => {
  const bill: UsageDraft = {
    provider: "custom", model: "synthetic-model", inputTokens: 1000,
    outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0, source: "request",
  };
  const summed = finalizeTurnUsage([bill, { ...bill }]);
  assert.equal(summed.inputTokens, 2000);
  assert.equal(summed.outputTokens, 40);

  const authoritative = { ...bill, inputTokens: 1750, outputTokens: 38, source: "turn" as const };
  const settled = finalizeTurnUsage([bill, { ...bill }, authoritative, { ...authoritative }]);
  assert.equal(settled.inputTokens, 1750, "one authoritative turn replaces both requests and its duplicate");
  assert.equal(settled.outputTokens, 38);
});

test("a synthetic OpenAI HTTP tool loop separates billed replay, cache and occupancy", () => {
  const responseUsage = (prompt: number, out: number, cached = 0): UsageDraft => ({
    provider: "custom", model: "synthetic-model", source: "request",
    ...parseCustomUsage({ usage: {
      prompt_tokens: prompt, completion_tokens: out,
      prompt_tokens_details: { cached_tokens: cached },
    } })!,
  });
  const fresh = responseUsage(1000, 10);
  const replay = responseUsage(1200, 20);
  const cacheHit = responseUsage(1400, 30, 1000);
  const gauge: UsageDraft = {
    provider: "custom", model: "synthetic-model", source: "gauge",
    inputTokens: 0, outputTokens: 0, contextUsed: 1400,
  };
  const folded = finalizeTurnUsage([fresh, replay, cacheHit, gauge]);
  assert.equal(folded.inputTokens, 2600);
  assert.equal(folded.cacheReadTokens, 1000);
  assert.equal(folded.outputTokens, 60);
  assert.equal(folded.contextUsed, 1400, "latest prompt occupancy never becomes lifetime spend");

  const uncached = finalizeTurnUsage([fresh, replay, responseUsage(1400, 30), gauge]);
  assert.equal(uncached.inputTokens, 3600);
  assert.equal(uncached.cacheReadTokens, 0);
  assert.equal(uncached.contextUsed, folded.contextUsed);
});

test("persisted Cursor estimates are kept; other guessed rows stay unknown", () => {
  const normalized = normalizeUsage([
    { id: "guessed", at: 1, provider: "cursor", model: "composer-2.5", inputTokens: 349, outputTokens: 7168, cacheReadTokens: 0, cacheWriteTokens: 0, source: "estimate" },
    { id: "measured", at: 2, provider: "cursor", model: "composer-2.5", inputTokens: 1200, outputTokens: 640, cacheReadTokens: 9000, cacheWriteTokens: 0, source: "request" },
    { id: "grok-guess", at: 3, provider: "grok", model: "grok-4.6", inputTokens: 12, outputTokens: 4, cacheReadTokens: 0, cacheWriteTokens: 0, source: "estimate" },
  ]);
  assert.deepEqual(normalized.map((event) => event.id), ["guessed", "measured"]);
});

test("untagged drafts keep the old size-based fold, so events already on disk do not move", () => {
  // Written before source existed. Same input, same answer as before.
  const legacy = finalizeTurnUsage([
    { provider: "grok", model: "grok-4.6", inputTokens: 17_050, outputTokens: 2040, cacheReadTokens: 96_768 },
    { provider: "grok", model: "grok-4.6", inputTokens: 4573, outputTokens: 1590, cacheReadTokens: 92_288 },
    { provider: "grok", model: "grok-4.6", inputTokens: 21_623, outputTokens: 3630, cacheReadTokens: 189_056 },
  ]);
  assert.equal(legacy.inputTokens, 21_623);
  assert.equal(legacy.cacheReadTokens, 189_056);
});

test("the ledger on disk: a summed-prompt event is capped at one prompt, tagged events are left alone", () => {
  // The real event: 21 turns of "OpenClaw SEO sprint" stored as one row.
  const stored = normalizeUsage([
    { id: "u1", at: 1, ...KIMI, inputTokens: 3_587_844, outputTokens: 45_727, cacheReadTokens: 0, cacheWriteTokens: 0 },
    // A healthy Kimi event from the same disk: in == contextUsed, one prompt.
    { id: "u2", at: 2, ...KIMI, sessionId: "sess_im9jo", inputTokens: 23_488, outputTokens: 3081, cacheReadTokens: 0, cacheWriteTokens: 0, contextUsed: 23_488 },
    // Tagged and huge but legitimate: a 1M-window Claude turn reporting a
    // 3.9M cache read is fine — cache is not fresh input.
    { id: "u3", at: 3, provider: "claude", model: "claude-fable-5", inputTokens: 74, outputTokens: 31_182, cacheReadTokens: 3_901_504, cacheWriteTokens: 0, source: "turn" },
  ]);
  const ceiling = largestKnownContextWindow();
  assert.ok(ceiling >= 1_000_000);
  const summed = stored.find((event) => event.id === "u1")!;
  assert.equal(summed.inputTokens, ceiling, "capped at the widest prompt the desk can hold");
  assert.equal(summed.outputTokens, 45_727, "output was real work and stays");
  assert.equal(stored.find((event) => event.id === "u2")!.inputTokens, 23_488);
  assert.equal(stored.find((event) => event.id === "u3")!.inputTokens, 74);
  assert.equal(stored.find((event) => event.id === "u3")!.source, "turn", "source survives the round trip");

  // The repair keeps what the model held when that is known.
  const held = repairSummedPromptTurn({ inputTokens: 3_000_000, contextUsed: 210_000 }, 1_050_000);
  assert.equal(held.inputTokens, 210_000);
  const untouched = repairSummedPromptTurn({ inputTokens: 900_000 }, 1_050_000);
  assert.equal(untouched.inputTokens, 900_000);
  const tagged = repairSummedPromptTurn({ inputTokens: 3_000_000, source: "request" }, 1_050_000);
  assert.equal(tagged.inputTokens, 3_000_000, "a tagged bill is trusted as written");
});

test("a custom bot's turns survive a relaunch as separate rows", () => {
  // Three real turns, ten minutes apart. The prompt grows with the history, as
  // it does in every chat, and the stacked-request collapse read that growth as
  // one turn's requests: it kept the 9k row and dropped the other two on every
  // launch, then the desk saved the loss.
  const minute = 60_000;
  const turns = [
    { id: "t3", at: 1_790_000_000_000 + 20 * minute, inputTokens: 9_000, outputTokens: 800 },
    { id: "t2", at: 1_790_000_000_000 + 10 * minute, inputTokens: 6_000, outputTokens: 900 },
    { id: "t1", at: 1_790_000_000_000, inputTokens: 3_000, outputTokens: 700 },
  ].map((turn) => ({ ...KIMI, ...turn, customBotId: "bot_kimi", cacheReadTokens: 0, cacheWriteTokens: 0, source: "request" }));
  const stored = normalizeUsage(turns);
  assert.deepEqual(stored.map((event) => event.id), ["t3", "t2", "t1"]);
  assert.equal(chatSpend(stored, KIMI.sessionId).totalTokens, 20_400);

  // Rows written before usage carried a source are the stacked requests the
  // collapse was written for, and it still keeps only the last of them.
  const legacy = normalizeUsage(turns.map(({ source: _source, ...rest }) => rest));
  assert.deepEqual(legacy.map((event) => event.id), ["t3"]);
});

test("what a row shows adds up to what a row totals", () => {
  const rows = byModel([
    { id: "a", at: 1, provider: "grok", model: "grok-4.6", inputTokens: 823_689, outputTokens: 128_907, cacheReadTokens: 23_680_384, cacheWriteTokens: 0 },
    { id: "b", at: 2, provider: "claude", model: "claude-fable-5", inputTokens: 74, outputTokens: 31_182, cacheReadTokens: 3_901_504, cacheWriteTokens: 0 },
  ]);
  const grok = rows.find((row) => row.label === "grok-4.6")!;
  // The screenshot said "24.5M in" beside a total of 953k. Now the label names
  // fresh input and cache apart, and the total is fresh + out (+ cache writes).
  assert.equal(formatIoLine(grok), "824k in · 23.7M cached · 129k out");
  assert.equal(grok.totalTokens, 823_689 + 128_907);
  assert.equal(eventTotal({ id: "a", at: 1, provider: "grok", model: "grok-4.6", inputTokens: 823_689, outputTokens: 128_907, cacheReadTokens: 23_680_384, cacheWriteTokens: 0 }), grok.totalTokens);
  const fable = rows.find((row) => row.label === "claude-fable-5")!;
  assert.equal(formatIoLine(fable), "74 in · 3.9M cached · 31k out");
  assert.equal(fable.totalTokens, 31_256);
  assert.equal(formatIoLine({ inputTokens: 0, outputTokens: 0, events: 0 }), "No token data");
});

test("retired Cursor model aliases share one truthful model row", () => {
  const rows = byModel([
    { id: "old", at: 1, provider: "cursor", model: "grok-4.6", inputTokens: 100, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 },
    { id: "new", at: 2, provider: "cursor", model: "cursor-grok-4.6-high", inputTokens: 200, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 },
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.label, "cursor-grok-4.6-high");
  assert.equal(rows[0]?.totalTokens, 330);
});

test("a worker's usage files under its bot, not the orchestrator's vendor", async () => {
  const { rehomeCustomUsage, usageHomeForReport, deskUsageCards } = await import("../src/lib/usage");
  const bots = [
    { id: "bot_wfd6ghzwhfa7", name: "Kimi K3", model: "hf:moonshotai/Kimi-K3" },
    { id: "bot_wm5kduiosuu8", name: "MiniMax M3", model: "MiniMax-M3" },
  ];
  // The report the custom host sent, arriving under a Cursor orchestrator's
  // session ("summon 8 bots on different models"). The session says cursor;
  // the report says custom and names Kimi. Kimi wins.
  const cursorOwner = { provider: "cursor" as const, customBotId: undefined };
  assert.deepEqual(usageHomeForReport({ provider: "custom", model: "hf:moonshotai/Kimi-K3" }, cursorOwner, bots), {
    provider: "custom",
    customBotId: "bot_wfd6ghzwhfa7",
  });
  // The old case still holds: a MiniMax report that arrived stamped grok under a
  // custom session still lands on the bot.
  assert.deepEqual(usageHomeForReport({ provider: "grok", model: "MiniMax-M3" }, { provider: "custom", customBotId: "bot_wm5kduiosuu8" }, bots), {
    provider: "custom",
    customBotId: "bot_wm5kduiosuu8",
  });
  // A Cursor report on a Cursor model under a Cursor session stays Cursor.
  assert.deepEqual(usageHomeForReport({ provider: "cursor", model: "composer-2.5" }, cursorOwner, bots), { provider: "cursor" });
  // A Grok report with no owner is Grok.
  assert.deepEqual(usageHomeForReport({ provider: "grok", model: "grok-4.6" }, undefined, bots), { provider: "grok" });
  // The host now stamps the bot. That wins even if the model string is odd.
  assert.deepEqual(
    usageHomeForReport({ provider: "custom", model: "kimi-k3", customBotId: "bot_wfd6ghzwhfa7" }, cursorOwner, bots),
    { provider: "custom", customBotId: "bot_wfd6ghzwhfa7" },
  );
  const collisionBots = [
    ...bots,
    { id: "bot_openrouter_a", name: "OpenRouter A", model: "claude-sonnet-4.6" },
    { id: "bot_openrouter_b", name: "OpenRouter B", model: "claude-sonnet-4.6" },
  ];
  assert.deepEqual(
    usageHomeForReport({ provider: "claude", model: "claude-sonnet-4.6" }, { provider: "claude" }, collisionBots),
    { provider: "claude" },
    "a stock Claude event cannot move to a custom meter by model name",
  );
  assert.deepEqual(
    usageHomeForReport({ provider: "custom", model: "claude-sonnet-4.6" }, cursorOwner, collisionBots),
    { provider: "custom" },
    "an ambiguous untagged custom event cannot pick an arbitrary connection",
  );
  assert.deepEqual(
    usageHomeForReport({ provider: "custom", model: "claude-sonnet-4.6", customBotId: "bot_openrouter_b" }, cursorOwner, collisionBots),
    { provider: "custom", customBotId: "bot_openrouter_b" },
  );

  // The event as it sits on disk today, verbatim, and its owning session.
  const stray = {
    id: "use_4zca5oedho1j",
    at: 1786982917879,
    provider: "cursor" as const,
    model: "hf:moonshotai/Kimi-K3",
    sessionId: "sess_ra5rpko7gm11",
    lane: "other-models" as const,
    inputTokens: 4767,
    outputTokens: 167,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    contextUsed: 4767,
  };
  const genuineCursor = {
    id: "use_cursor_real",
    at: 1786982917880,
    provider: "cursor" as const,
    model: "composer-2.5",
    sessionId: "sess_ra5rpko7gm11",
    lane: "cursor-models" as const,
    inputTokens: 174,
    outputTokens: 3162,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
  const rehomed = rehomeCustomUsage([stray, genuineCursor], bots, [
    { id: "sess_ra5rpko7gm11", provider: "cursor", model: "composer-2.5", customBotId: undefined },
  ]);
  assert.equal(rehomed[0].provider, "custom");
  assert.equal(rehomed[0].customBotId, "bot_wfd6ghzwhfa7");
  assert.equal("lane" in rehomed[0], false, "a Cursor lane has no meaning on a Kimi event");
  assert.equal(rehomed[0].inputTokens, 4767, "tokens untouched");
  assert.equal(rehomed[1].provider, "cursor", "the real Cursor event stays");
  assert.equal(rehomed[1].lane, "cursor-models");

  // What the pane shows: one Kimi row, and Cursor · API back to zero.
  const cards = deskUsageCards(rehomed, {
    llms: { grok: { connected: false }, claude: { connected: false }, codex: { connected: false }, cursor: { connected: true } },
    customBots: bots.map((bot) => ({ ...bot, baseUrl: "https://api.synthetic.new/openai/v1", color: "#000" })),
  } as never);
  const kimi = cards.find((card) => card.focus === "bot:bot_wfd6ghzwhfa7");
  assert.equal(kimi?.inputTokens, 4767);
  const cursorApi = cards.find((card) => card.focus === "cursor:other-models");
  assert.equal(cursorApi?.inputTokens ?? 0, 0, "Cursor · API no longer claims the Kimi turn");
});

test("excerpt compact shrinks occupancy and leaves leftover and usage alone", () => {
  const leftoverPercent = 67;
  const outcome = applyCompactOutcome({
    leftoverPercent,
    contextUsed: 90_000,
    windowSize: 128_000,
    omittedMessages: 20,
    keptMessages: 8,
    summaryChars: 800,
    usage: [],
  });
  assert.equal(outcome.leftoverPercent, leftoverPercent);
  assert.ok(outcome.contextUsed < 90_000);
  assert.equal(outcome.usage.length, 0);
});

test("a billed compact lands on the same bot ring, not another vendor", () => {
  const leftoverPercent = 67;
  const outcome = applyCompactOutcome({
    leftoverPercent,
    contextUsed: 90_000,
    windowSize: 128_000,
    omittedMessages: 20,
    keptMessages: 8,
    summaryChars: 800,
    billed: {
      provider: "custom",
      model: "MiniMax-M3",
      sessionId: "sess_compact",
      customBotId: "bot_minimax",
      inputTokens: 1200,
      outputTokens: 400,
      at: 50,
      id: "use_compact_sess_compact_50",
    },
    usage: [],
  });
  assert.equal(outcome.leftoverPercent, leftoverPercent, "official leftover is not invented from tokens");
  assert.equal(outcome.usage.length, 1);
  const event = outcome.usage[0]!;
  assert.equal(event.source, "compact");
  assert.equal(event.provider, "custom");
  assert.equal(event.customBotId, "bot_minimax");
  assert.equal(event.sessionId, "sess_compact");
  assert.equal(event.inputTokens, 1200);
  assert.notEqual(event.provider, "grok");
  const billed = billedCompactUsage({
    provider: "custom",
    model: "MiniMax-M3",
    sessionId: "sess_compact",
    customBotId: "bot_minimax",
    inputTokens: 1200,
    outputTokens: 400,
    at: 50,
    id: "use_compact_sess_compact_50",
  });
  assert.deepEqual(event, billed);
  const normalized = normalizeUsage([event]);
  assert.equal(normalized[0]?.source, "compact");
  const grokPlan = leftoverForCard(
    { focus: "grok", provider: "grok", key: "grok" },
    { grok: { usedPercent: 10, leftPercent: 90, period: "weekly", prepaidBalance: 0, products: [] } },
  );
  assert.equal(grokPlan?.leftPercent, 90);
});

test("occupancyFromUsage treats used=0 as missing when occupying tokens exist", () => {
  assert.equal(occupancyFromUsage({ contextUsed: 0 }, 200_000), undefined);
  assert.equal(occupancyFromUsage({ contextUsed: 0 }, 200_000, 9_700), 9_700);
  assert.notEqual(occupancyFromUsage({ contextUsed: 0 }, 200_000, 9_700), 0);
  assert.equal(occupancyFromUsage({ contextUsed: 80_000 }, 200_000, 9_700), 80_000);
});

test("Cursor still books an estimate when ACP only sent a context gauge", () => {
  const settled = settleTurnUsage({
    pending: [
      {
        provider: "cursor",
        model: "composer-2.5",
        inputTokens: 0,
        outputTokens: 0,
        contextUsed: 80_000,
        source: "gauge",
      },
    ],
    provider: "cursor",
    model: "composer-2.5",
    sessionId: "sess_composer",
    estimate: { inputTokens: 12, outputTokens: 40 },
  });
  assert.equal(settled?.provider, "cursor");
  assert.equal(settled?.inputTokens, 12);
  assert.equal(settled?.outputTokens, 40);
  assert.equal(settled?.source, "estimate");
  assert.equal(settled?.lane, "cursor-models");
  assert.equal(settled?.contextUsed, 80_000);
});

test("a billed Cursor API request is kept and the estimate is ignored", () => {
  const settled = settleTurnUsage({
    pending: [
      {
        provider: "cursor",
        model: "gpt-5.4",
        inputTokens: 1200,
        outputTokens: 640,
        cacheReadTokens: 9000,
        source: "request",
      },
    ],
    provider: "cursor",
    model: "gpt-5.4",
    estimate: { inputTokens: 12, outputTokens: 40 },
  });
  assert.equal(settled?.inputTokens, 1200);
  assert.equal(settled?.outputTokens, 640);
  assert.equal(settled?.source, "request");
  assert.equal(settled?.lane, "other-models");
});

test("Grok does not invent an estimate when the vendor sent only a gauge", () => {
  const settled = settleTurnUsage({
    pending: [
      { provider: "grok", model: "grok-4.6", inputTokens: 0, outputTokens: 0, contextUsed: 100, source: "gauge" },
    ],
    provider: "grok",
    model: "grok-4.6",
    estimate: { inputTokens: 12, outputTokens: 40 },
  });
  assert.equal(settled, undefined);
});

test("estimateFromSessionTurn uses this turn and falls back to Composer thoughts", () => {
  const estimated = estimateFromSessionTurn({
    messages: [
      { id: "u1", role: "user", text: "hello there friend" },
      { id: "a1", role: "assistant", text: "" },
      { id: "t1", role: "system", kind: "thought", text: "I will look at the file and then answer in detail" },
    ],
    assistantId: "a1",
  });
  assert.ok(estimated.inputTokens > 0);
  assert.ok(estimated.outputTokens > 0);
});

test("Composer and API usage cards go up after a gauge-only Cursor turn", () => {
  const settings = {
    llms: {
      grok: { connected: false },
      claude: { connected: false },
      codex: { connected: false },
      cursor: { connected: true },
    },
    customBots: [],
  };
  const composerTurn = settleTurnUsage({
    pending: [
      { provider: "cursor", model: "composer-2.5", inputTokens: 0, outputTokens: 0, contextUsed: 12_000, source: "gauge" },
    ],
    provider: "cursor",
    model: "composer-2.5",
    sessionId: "sess_composer_live",
    estimate: estimateFromSessionTurn({
      messages: [
        { id: "u1", role: "user", text: "Please list the files in this folder and say hello." },
        { id: "a1", role: "assistant", text: "" },
        { id: "t1", role: "system", kind: "thought", text: "I will list the directory then greet the user in a short reply." },
      ],
      assistantId: "a1",
    }),
  });
  const apiTurn = settleTurnUsage({
    pending: [],
    provider: "cursor",
    model: "gpt-5.4",
    sessionId: "sess_api_live",
    estimate: estimateFromSessionTurn({
      messages: [
        { id: "u2", role: "user", text: "Summarize this TypeScript module in two sentences." },
        { id: "a2", role: "assistant", text: "It exports settleTurnUsage so Cursor tokens still book when ACP omits a bill." },
      ],
      assistantId: "a2",
    }),
  });
  assert.ok(composerTurn && composerTurn.inputTokens > 0 && composerTurn.outputTokens > 0);
  assert.ok(apiTurn && apiTurn.inputTokens > 0 && apiTurn.outputTokens > 0);
  assert.equal(composerTurn?.lane, "cursor-models");
  assert.equal(apiTurn?.lane, "other-models");

  const after = deskUsageCards(
    [
      { id: "use_1", at: 1, cacheReadTokens: 0, cacheWriteTokens: 0, ...composerTurn },
      { id: "use_2", at: 2, cacheReadTokens: 0, cacheWriteTokens: 0, ...apiTurn },
    ],
    settings,
  );
  const composerAfter = after.find((card) => card.focus === "cursor:cursor-models")!;
  const apiAfter = after.find((card) => card.focus === "cursor:other-models")!;
  assert.ok(composerAfter.inputTokens > 0);
  assert.ok(composerAfter.outputTokens > 0);
  assert.ok(apiAfter.inputTokens > 0);
  assert.ok(apiAfter.outputTokens > 0);
});

test("backfillCursorUsage fills missing turns and ignores gauge/zero events as turn count", () => {
  const session = {
    id: "sess_cursor_gap",
    provider: "cursor" as const,
    model: "composer-2.5",
    projectId: "proj_1",
    messages: [
      { role: "user" as const, text: "hello there", createdAt: 1 },
      { role: "assistant" as const, text: "pong from composer", createdAt: 2 },
      { role: "user" as const, text: "again please", createdAt: 3 },
      { role: "assistant" as const, text: "pong two", createdAt: 4 },
    ],
  };
  const gauges = [
    {
      id: "use_gauge",
      at: 1,
      provider: "cursor" as const,
      model: "composer-2.5",
      sessionId: session.id,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      contextUsed: 0,
      source: "gauge" as const,
    },
  ];
  const first = backfillCursorUsage([session], gauges);
  assert.equal(first.length, 2);
  assert.ok(first.every((event) => event.provider === "cursor" && event.lane === "cursor-models"));
  assert.ok(first.every((event) => event.source === "estimate"));
  assert.ok(first[0]!.inputTokens > 0 && first[0]!.outputTokens > 0);
  assert.ok((first[0]!.contextUsed ?? 0) > 0);

  const billed = [
    {
      id: "use_billed_1",
      at: 2,
      provider: "cursor" as const,
      model: "composer-2.5",
      sessionId: session.id,
      lane: "cursor-models" as const,
      inputTokens: 12,
      outputTokens: 8,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      source: "request" as const,
    },
    {
      id: "use_billed_2",
      at: 3,
      provider: "cursor" as const,
      model: "composer-2.5",
      sessionId: session.id,
      lane: "cursor-models" as const,
      inputTokens: 20,
      outputTokens: 9,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      source: "request" as const,
    },
  ];
  assert.equal(backfillCursorUsage([session], billed).length, 0);
  assert.equal(backfillCursorUsage([session], first).length, 0);

  const oneBilled = [
    {
      id: "use_live_first",
      at: 2,
      provider: "cursor" as const,
      model: "composer-2.5",
      sessionId: session.id,
      lane: "cursor-models" as const,
      inputTokens: 12,
      outputTokens: 8,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      source: "request" as const,
    },
  ];
  const partial = backfillCursorUsage([session], oneBilled);
  assert.equal(partial.length, 1);
  assert.equal(partial[0]!.id, `use_cursor_${session.id}_1`);
  assert.equal(partial[0]!.at, 4);
  assert.notEqual(partial[0]!.id, `use_cursor_${session.id}_0`);
  assert.ok(partial[0]!.inputTokens > 0 && partial[0]!.outputTokens > 0);
  assert.equal(partial[0]!.source, "estimate");
});

test("normalizeUsage keeps Cursor estimates and drops other guessed rows", () => {
  const hydrated = normalizeUsage([
    {
      id: "use_estimate",
      at: 1,
      provider: "cursor",
      model: "composer-2.5",
      inputTokens: 12,
      outputTokens: 4,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      source: "estimate",
    },
    {
      id: "use_cursor_old_backfill_0",
      at: 2,
      provider: "cursor",
      model: "composer-2.5",
      inputTokens: 12,
      outputTokens: 4,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
    {
      id: "use_grok_guess",
      at: 3,
      provider: "grok",
      model: "grok-4.6",
      inputTokens: 12,
      outputTokens: 4,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      source: "estimate",
    },
    {
      id: "use_measured",
      at: 4,
      provider: "codex",
      model: "gpt-5.6-sol",
      inputTokens: -12,
      outputTokens: 4.6,
      cacheReadTokens: Number.POSITIVE_INFINITY,
      cacheWriteTokens: "9",
      costUsd: Number.NaN,
      source: "turn",
    },
  ]);
  assert.equal(hydrated.filter((event) => event.provider === "cursor").length, 2);
  assert.equal(hydrated.find((event) => event.provider === "grok"), undefined);
  const measured = hydrated.find((event) => event.id === "use_measured");
  assert.deepEqual(
    {
      input: measured?.inputTokens,
      output: measured?.outputTokens,
      cacheRead: measured?.cacheReadTokens,
      cacheWrite: measured?.cacheWriteTokens,
    },
    { input: 0, output: 5, cacheRead: 0, cacheWrite: 9 },
  );
});

test("a Cursor Grok 4.6 PONG turn books Composer in/out so Usage facts are not zero", () => {
  const settings = {
    llms: {
      grok: { connected: false },
      claude: { connected: false },
      codex: { connected: false },
      cursor: { connected: true },
    },
    customBots: [],
  };
  const settled = settleTurnUsage({
    pending: [],
    provider: "cursor",
    model: "cursor-grok-4.6-high",
    sessionId: "sess_pong",
    estimate: estimateFromSessionTurn({
      messages: [
        { id: "u1", role: "user", text: "What are you and where are you?" },
        { id: "a1", role: "assistant", text: "PONG" },
      ],
      assistantId: "a1",
    }),
  });
  assert.ok(settled);
  assert.equal(settled?.lane, "cursor-models");
  assert.equal(settled?.source, "estimate");
  assert.ok((settled?.inputTokens ?? 0) > 0);
  assert.ok((settled?.outputTokens ?? 0) > 0);

  const occupying = occupancyFromUsage(
    { contextUsed: settled?.contextUsed },
    200_000,
    123,
  );
  assert.equal(occupying, 123);

  const booked = [
    {
      id: "use_pong",
      at: Date.now(),
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      ...settled!,
      contextUsed: occupying,
    },
  ];
  const cards = deskUsageCards(booked, settings);
  const composer = cards.find((card) => card.focus === "cursor:cursor-models");
  const api = cards.find((card) => card.focus === "cursor:other-models");
  assert.ok((composer?.events ?? 0) > 0);
  assert.ok((composer?.inputTokens ?? 0) > 0);
  assert.ok((composer?.outputTokens ?? 0) > 0);
  assert.equal(api?.events, 0);
  const facts = usageFocusFacts(composer!, booked);
  assert.notEqual(facts.apiTraffic, "-");
  assert.ok(facts.requests >= 1);
  assert.ok(facts.chats >= 1);
  assert.notEqual(facts.latestContext, "-");
  const emptyFacts = usageFocusFacts(api!, []);
  assert.equal(emptyFacts.apiTraffic, "-");
  assert.equal(emptyFacts.requests, 0);
  assert.equal(emptyFacts.chats, 0);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "UsagePane.tsx"), "utf8"), /usageFocusFacts\(focused, focusedEvents\)/);
});

test("Cursor Composer billed bars and stretch cells use cursor grey, not Grok white", () => {
  const css = deskCss();
  assert.match(css, /\.usage-split-track i\.cursor\s*\{[^}]*background:\s*var\(--cursor\)/);
  const pane = readFileSync(path.join(ROOT, "src", "ui", "UsagePane.tsx"), "utf8");
  assert.match(pane, /tone=\{focused\.provider\}[\s\S]*color=\{focused\.color\}/);
  const event = {
    id: "u_cursor_grey",
    at: 1,
    provider: "cursor" as const,
    model: "cursor-grok-4.6",
    inputTokens: 100,
    outputTokens: 40,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
  const composer = heatCellBots([event]);
  assert.equal(composer[0]?.provider, "cursor");
  assert.equal(
    cellDotBackground({ tokens: 140, bots: composer, pad: false }, 140),
    "var(--cursor)",
  );
  const api = heatCellBots([{ ...event, model: "gpt-5.4" }]);
  assert.equal(api[0]?.provider, "codex");
});

test("a Cursor pool's drill-in lists only that pool's models", () => {
  // Cursor bills two pools. The Composer card's total was lane-filtered, but
  // its model list was built from every Cursor event, so it listed a 50k
  // Sonnet row from the API pool beside 1k of Composer and split its bars
  // across both.
  const event = (id: string, model: string, lane: "cursor-models" | "other-models", inputTokens: number) => ({
    id,
    at: 1,
    provider: "cursor" as const,
    model,
    lane,
    inputTokens,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  });
  const events = [event("a", "composer-2.5", "cursor-models", 1_000), event("b", "claude-sonnet-4.6", "other-models", 50_000)];
  const listed = (key: "cursor:cursor-models" | "cursor:other-models") =>
    modelsForProvider(cursorLaneEvents(events, key), "cursor")
      .filter((row) => row.totalTokens > 0)
      .map((row) => row.totalTokens);
  assert.deepEqual(listed("cursor:cursor-models"), [1_000]);
  assert.deepEqual(listed("cursor:other-models"), [50_000]);
  const pane = readFileSync(path.join(ROOT, "src", "ui", "UsagePane.tsx"), "utf8");
  assert.match(pane, /modelsForProvider\(focusedEvents, focused\.provider\)/);
  assert.doesNotMatch(pane, /modelsForProvider\(events, focused\.provider\)/);
});

test("a Cursor chat's setup tide reads its own pool's plan and spend", () => {
  // The setup sheet passed no Cursor plan and named the row plain "cursor".
  // A Composer chat with 10% of its pool used showed 100% left with no
  // budget, or a budget share of both pools with one. Handed the plan, the
  // row "cursor" mapped to the API pool instead.
  const event = (id: string, model: string, lane: "cursor-models" | "other-models", inputTokens: number) => ({
    id,
    at: 1,
    provider: "cursor" as const,
    model,
    lane,
    inputTokens,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  });
  const events = [event("a", "composer-2.5", "cursor-models", 1_000), event("b", "claude-sonnet-4.6", "other-models", 50_000)];
  const cursor = {
    usedPercent: 10,
    leftPercent: 90,
    period: "monthly" as const,
    prepaidBalance: 0,
    products: [
      { product: "cursor-models", label: "Composer", usagePercent: 10 },
      { product: "other-models", label: "API", usagePercent: 95 },
    ],
  };
  const composer = { focus: "cursor:cursor-models" as const, provider: "cursor" as const, key: "cursor:cursor-models" };
  const api = { focus: "cursor:other-models" as const, provider: "cursor" as const, key: "cursor:other-models" };
  assert.equal(vendorTidePercent(composer, { cursor }, events, 60_000), 90);
  assert.equal(vendorTidePercent(api, { cursor }, events, 60_000), 5);
  // With no plan yet, the budget share counts this pool's spend only.
  assert.equal(Math.round(vendorTidePercent(composer, {}, events, 10_000)), 90);

  const setup = readFileSync(path.join(ROOT, "src", "ui", "SessionSetup.tsx"), "utf8");
  assert.match(setup, /cursorWatchLane\(session\.model\)/);
  assert.match(setup, /cursor: cursorPlan/);
});

test("disabled LLMs stay out of the usage view until they are turned back on", () => {
  const claudeEvent = {
    id: "u-claude",
    at: 1,
    provider: "claude" as const,
    model: "claude-fable-5",
    inputTokens: 80_000,
    outputTokens: 2_000,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
  const grokEvent = {
    id: "u-grok",
    at: 1,
    provider: "grok" as const,
    model: "grok-4.6",
    inputTokens: 40,
    outputTokens: 10,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
  const botEvent = {
    id: "u-bot",
    at: 1,
    provider: "custom" as const,
    model: "MiniMax-M3",
    customBotId: "bot_mini",
    inputTokens: 200,
    outputTokens: 20,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
  const offBot = {
    id: "bot_mini",
    name: "MiniMax",
    color: "#30d158",
    baseUrl: "https://api.minimax.io/anthropic",
    model: "MiniMax-M3",
    apiKey: "sk",
    api: "anthropic-messages" as const,
    contextWindow: 1_000_000,
    createdAt: 1,
    enabled: false,
  };
  const settings = {
    llms: {
      grok: { connected: true },
      claude: { connected: true, enabled: false },
      codex: { connected: true },
      cursor: { connected: true, enabled: false },
    },
    customBots: [offBot],
  };
  const events = [claudeEvent, grokEvent, botEvent];
  const cards = deskUsageCards(events, settings);
  assert.deepEqual(
    cards.map((card) => card.label),
    ["Grok", "Codex"],
    "connected-but-disabled stock vendors and off custom bots must not get a card",
  );
  assert.equal(
    cards.some((card) => card.provider === "claude" || card.label === "Claude"),
    false,
  );
  assert.equal(
    cards.some((card) => card.provider === "cursor" || String(card.focus).startsWith("cursor:")),
    false,
  );

  const shown = visibleUsageEvents(events, settings);
  assert.deepEqual(
    shown.map((event) => event.provider),
    ["grok"],
  );
  assert.equal(
    byModel(shown).some((row) => row.provider === "claude" || /claude/i.test(row.label)),
    false,
  );
  assert.equal(
    heatCellBots(shown).some((row) => row.provider === "claude" || /claude/i.test(row.label)),
    false,
  );

  const pulse = deskPulseLines({ usage: shown, sessions: [] });
  assert.ok(pulse.some((line) => line.id === "tokens"));
  assert.equal(
    pulse.some((line) => /82k|80k|82,000/.test(line.text)),
    false,
    "sidebar pulse must not count disabled Claude tokens",
  );

  const onAgain = {
    ...settings,
    llms: { ...settings.llms, claude: { connected: true, enabled: true } },
    customBots: [{ ...offBot, enabled: true }],
  };
  const restored = deskUsageCards(events, onAgain);
  assert.ok(restored.some((card) => card.provider === "claude"));
  assert.equal(restored.find((card) => card.provider === "claude")?.inputTokens, 80_000);
  assert.ok(restored.some((card) => card.label === "MiniMax"));
  assert.deepEqual(
    visibleUsageEvents(events, onAgain).map((event) => event.provider).sort(),
    ["claude", "custom", "grok"],
  );
});

test("Spend docs keep leftover, billed tokens, and retained context distinct", () => {
  const features = readFileSync(path.join(ROOT, "docs", "FEATURES.md"), "utf8");
  assert.match(features, /joined to this desk's ACP session id/);
  assert.match(features, /four-characters-per-token estimate is used only until/);
  assert.match(features, /Composer and API stay[\s\S]*two separate pools/);
  assert.match(features, /Grok, Claude, and Codex stay unknown/);
  assert.match(features, /Leftover rings, billed tokens, and retained context stay distinct/);
  assert.match(features, /Retained context is this chat's window occupancy, never the[\s\S]*leftover ring/);
  assert.match(features, /billed total sits in white on the left of the transcript/);
  assert.match(features, /Orchestrated bots combine into one grey Crew total/);
  assert.match(features, /This stretch shows billed in/);
});

test("chat spend is this session's billed in plus out", () => {
  const events = [
    {
      id: "a",
      at: 1,
      provider: "grok" as const,
      model: "grok-4.6",
      sessionId: "chat-1",
      inputTokens: 100,
      outputTokens: 40,
      cacheReadTokens: 800,
      cacheWriteTokens: 0,
    },
    {
      id: "b",
      at: 2,
      provider: "grok" as const,
      model: "grok-4.6",
      sessionId: "chat-1",
      inputTokens: 20,
      outputTokens: 10,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
    {
      id: "c",
      at: 3,
      provider: "grok" as const,
      model: "grok-4.6",
      sessionId: "other",
      inputTokens: 9_999,
      outputTokens: 9_999,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
  ];
  const spend = chatSpend(events, "chat-1");
  assert.equal(spend.inputTokens, 120);
  assert.equal(spend.outputTokens, 50);
  assert.equal(spend.cacheReadTokens, 800);
  assert.equal(spend.totalTokens, 170);
  assert.equal(spend.events, 2);
  assert.equal(chatSpend(events, "missing").events, 0);
  assert.equal(chatSpend(events, undefined).events, 0);
});

test("crew spend keeps this chat apart from each orchestrated bot", () => {
  const events = [
    {
      id: "parent",
      at: 1,
      provider: "grok" as const,
      model: "grok-4.6",
      sessionId: "chat-1",
      inputTokens: 100,
      outputTokens: 70,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
    {
      id: "dexter",
      at: 2,
      provider: "cursor" as const,
      model: "composer-2",
      sessionId: "worker-dexter",
      inputTokens: 40,
      outputTokens: 40,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
    {
      id: "marlow",
      at: 3,
      provider: "custom" as const,
      model: "hf:moonshotai/Kimi-K3",
      sessionId: "worker-marlow",
      inputTokens: 20,
      outputTokens: 10,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
  ];
  const rows = crewSpendRows(events, "chat-1", [
    { id: "worker-dexter", label: "Dexter" },
    { id: "worker-marlow", label: "Marlow" },
  ]);
  assert.equal(rows[0]?.label, "This chat");
  assert.equal(rows[0]?.totals.totalTokens, 170);
  assert.equal(rows[1]?.label, "Dexter");
  assert.equal(rows[1]?.totals.totalTokens, 80);
  assert.equal(rows[2]?.label, "Marlow");
  assert.equal(rows[2]?.totals.totalTokens, 30);
  assert.equal(crewSpendTotal(rows).totalTokens, 280);
  assert.equal(crewSpendRows(events, undefined, [{ id: "worker-dexter", label: "Dexter" }]).length, 0);
});

test("This stretch bills the range total, including events with no clock", () => {
  // Local 8pm, not a fixed UTC instant — CI is UTC, where 20:00 EDT is midnight
  // and a 3-hour-old event falls into yesterday.
  const now = new Date(2026, 8, 5, 20, 0, 0).getTime();
  const undated = {
    id: "zero",
    at: 0,
    provider: "cursor" as const,
    model: "grok-4.6",
    sessionId: "chat-1",
    inputTokens: 3_100_000,
    outputTokens: 146_000,
    cacheReadTokens: 25_700_000,
    cacheWriteTokens: 0,
  };
  const earlier = {
    ...undated,
    id: "hour",
    at: now - 3 * 60 * 60 * 1000,
    inputTokens: 27_000,
    outputTokens: 25_000,
    cacheReadTokens: 0,
  };
  assert.equal(inRange(undated, "today", now), true);
  assert.equal(inRange(undated, "month", now), true);
  assert.equal(eventTotal(undated), 3_246_000);
  assert.equal(usageTimestamp(Math.floor(now / 1000), now), now);

  const today = stretchHeatmap([undated, earlier], "today", now);
  const total = heatmapTotal(today);
  const peak = heatmapPeak(today);
  assert.equal(total, 3_246_000 + 52_000);
  assert.equal(chatSpend([undated, earlier], "chat-1").totalTokens, total);
  assert.ok(peak);
  assert.equal(peak.tokens, 3_246_000);
  assert.ok(total > peak.tokens);

  const repaired = normalizeUsage([undated]);
  assert.equal(repaired.length, 1);
  assert.ok(repaired[0]!.at > 1e12);
});

test("token usage report is the Usage ledger total, and agents can call it", async () => {
  const now = new Date(2026, 11, 8, 17, 0, 0).getTime();
  const day = 24 * 60 * 60 * 1000;
  const settings = normalizeSettings({
    llms: {
      grok: { connected: true },
      codex: { connected: true },
      claude: { connected: true },
      cursor: { connected: true, enabled: false },
    },
  });
  const events = [
    {
      id: "today",
      at: now,
      provider: "grok" as const,
      model: "grok-4.7",
      inputTokens: 1_000_000,
      outputTokens: 250_000,
      cacheReadTokens: 9_000_000,
      cacheWriteTokens: 0,
    },
    {
      id: "month",
      at: now - 10 * day,
      provider: "codex" as const,
      model: "gpt-6.1-sol",
      inputTokens: 20_000,
      outputTokens: 5_000,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
    {
      id: "older",
      at: now - 100 * day,
      provider: "grok" as const,
      model: "grok-4.6",
      inputTokens: 400_000,
      outputTokens: 100_000,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
    {
      id: "hidden",
      at: now,
      provider: "cursor" as const,
      model: "composer-2.5",
      inputTokens: 9_000_000,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
  ];
  const all = tokenUsageReport({ events, settings, range: "all", now, screen: "all" });
  assert.equal(all.totalTokens, 1_775_000);
  assert.equal(all.cacheReadTokens, 9_000_000);
  assert.equal(all.billed, formatTokens(1_775_000));
  assert.equal(all.byRange.today.totalTokens, 1_250_000);
  assert.equal(all.byRange.month.totalTokens, 1_275_000);
  assert.equal(all.byRange.all.totalTokens, 1_775_000);
  assert.equal(all.models.some((row) => row.provider === "cursor"), false);
  assert.equal(all.models[0]?.totalTokens, 1_250_000);
  assert.equal(all.peak?.tokens, 1_250_000);
  assert.match(all.summary, /billed/);
  assert.match(all.note, /not part of totalTokens/);
  const month = tokenUsageReport({ events, settings, range: "month", now });
  assert.equal(month.totalTokens, 1_275_000);
  assert.equal(month.models.some((row) => row.model.includes("grok-4.6")), false);

  const { customHttpTools, normalizeCustomToolName } = await import("../electron/custom-tools");
  const { isQuietDeskTool } = await import("../src/lib/permissions");
  assert.equal(normalizeCustomToolName("workhorse_tokenusage"), "workhorse_token_usage");
  assert.equal(isQuietDeskTool("workhorse_token_usage"), true);
  for (const role of ["orchestrator", "worker", "auditor"] as const) {
    assert.ok(
      customHttpTools([], { role }).some((tool) => tool.name === "workhorse_token_usage"),
      `${role} can call workhorse_token_usage`,
    );
  }
  const mcp = readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8");
  const bridge = readFileSync(path.join(ROOT, "electron", "workhorse-bridge.ts"), "utf8");
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(mcp, /name: "workhorse_token_usage"/);
  assert.match(mcp, /function tokenUsageOnDesk/);
  assert.match(bridge, /raw\.action === "token-usage"/);
  assert.match(store, /action === "token-usage"/);
});

test("sidebar pulse keeps local day, legacy seconds, and fresh token semantics", () => {
  const now = new Date(2026, 6, 2, 12).getTime();
  const midnight = new Date(2026, 6, 2).getTime();
  const usage = [
    { at: midnight - 1, inputTokens: 4, outputTokens: 1 },
    { at: midnight / 1000, inputTokens: 7, outputTokens: 3, cacheWriteTokens: 2, cacheReadTokens: 1000 },
    { at: 0, inputTokens: 1, outputTokens: 1 },
  ];
  const lines = deskPulseLines({ usage, now, sessions: [{}, { hidden: true }, { archivedAt: 1 }] });
  assert.deepEqual(lines, deskPulseLines({ usage, now, sessions: 1 }));
  assert.deepEqual(lines.map(line => line.text), ["14 today", "19 tokens", "12 in · 5 out", "1 chat", "3 turns"]);
  assert.equal(deskPulseLines({ usage, now: new Date(2026, 6, 3).getTime(), sessions: 1 })[0]?.text, "2 today");
});

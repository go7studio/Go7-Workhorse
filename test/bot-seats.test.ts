import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  EMPTY_BOT_SEATS,
  forgetCustomBotSeats,
  noteBotSeat,
  normalizeBotSeats,
  rememberedVendorModel,
  replyForBot,
  withBotContext,
  type BotSeatInput,
} from "../src/lib/bot-seats";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function read(name: string): string {
  return readFileSync(path.join(ROOT, name), "utf8");
}

const grok: BotSeatInput = {
  provider: "grok",
  model: "grok-4.7",
  effort: "high",
  contextWindow: 256_000,
  fastMode: true,
};

test("Grok 4.7 High and 256k survive a trip to Codex and back", () => {
  const leftGrok = noteBotSeat(EMPTY_BOT_SEATS, grok);
  const codex = replyForBot(leftGrok, grok, {
    provider: "codex",
    model: "gpt-5.6-sol",
    effort: null,
  });
  assert.equal(codex.effort, "medium", "a Codex this desk has never sat starts at its own default");
  assert.equal(codex.contextWindow, undefined);
  assert.equal(codex.fastMode, undefined);

  const onCodex = noteBotSeat(leftGrok, {
    provider: "codex",
    model: "gpt-5.6-sol",
    effort: codex.effort,
    contextWindow: codex.contextWindow,
    fastMode: codex.fastMode,
  });
  const back = replyForBot(onCodex, { provider: "codex", model: "gpt-5.6-sol", effort: "medium" }, grok);
  assert.equal(back.effort, "high");
  assert.equal(back.contextWindow, 256_000);
  assert.equal(back.fastMode, true);
  assert.equal(rememberedVendorModel(onCodex, "grok"), "grok-4.7");
  assert.equal(withBotContext({ contextWindow: 500_000, effort: "medium" }, back.contextWindow).contextWindow, 256_000);
});

test("each bot keeps the effort it last used", () => {
  let book = noteBotSeat(EMPTY_BOT_SEATS, grok);
  book = noteBotSeat(book, { provider: "codex", model: "gpt-5.6-sol", effort: "xhigh" });
  assert.equal(
    replyForBot(book, grok, { provider: "codex", model: "gpt-5.6-sol", effort: null }).effort,
    "xhigh",
  );
  assert.equal(
    replyForBot(book, { provider: "codex", model: "gpt-5.6-sol", effort: "xhigh" }, grok).effort,
    "high",
  );
});

test("the first other model on the same bot keeps the current reply, and a later return restores each model", () => {
  const on47 = noteBotSeat(EMPTY_BOT_SEATS, grok);
  const first46 = replyForBot(on47, grok, { provider: "grok", model: "grok-4.6", effort: null });
  assert.equal(first46.effort, "high");
  assert.equal(first46.contextWindow, 256_000);
  assert.equal(first46.fastMode, true);

  const on46 = noteBotSeat(on47, { provider: "grok", model: "grok-4.6", effort: "low", contextWindow: 500_000 });
  assert.equal(replyForBot(on46, { provider: "grok", model: "grok-4.6", effort: "low" }, grok).effort, "high");
  assert.equal(
    replyForBot(on46, grok, { provider: "grok", model: "grok-4.6", effort: null }).effort,
    "low",
  );
  assert.equal(rememberedVendorModel(on46, "grok"), "grok-4.6");
});

test("Cursor Grok does not keep Grok's High, and coming back still does", () => {
  const left = noteBotSeat(EMPTY_BOT_SEATS, grok);
  const cursor = replyForBot(left, grok, { provider: "cursor", model: "grok-4.7-high", effort: null });
  assert.equal(cursor.effort, null);
  const back = replyForBot(
    noteBotSeat(left, { provider: "cursor", model: "grok-4.7-high", effort: cursor.effort }),
    { provider: "cursor", model: "grok-4.7-high", effort: null },
    grok,
  );
  assert.equal(back.effort, "high");
  assert.equal(back.contextWindow, 256_000);
});

test("a window the next model does not offer is not carried onto it", () => {
  const seated = withBotContext({ id: "chat", contextWindow: 256_000 }, undefined);
  assert.equal("contextWindow" in seated, false);
  assert.equal(seated.id, "chat");
});

test("saved seats reload, and a deleted custom bot loses its seat", () => {
  const saved = normalizeBotSeats({
    vendorModel: { grok: "grok-4.7", "custom:bot_a": "MiniMax-M3", junk: "" },
    models: {
      "grok:grok-4.7": { effort: "high", contextWindow: 256000, fastMode: true },
      "custom:bot_a:MiniMax-M3": { effort: "low" },
      "grok:bad": { effort: "nope" },
    },
  });
  assert.equal(saved.models["grok:grok-4.7"]?.effort, "high");
  assert.equal(saved.models["grok:grok-4.7"]?.fastMode, true);
  assert.equal(saved.models["grok:bad"], undefined);
  assert.equal(saved.vendorModel.junk, undefined);
  const forgotten = forgetCustomBotSeats(saved, "bot_a");
  assert.equal(forgotten.vendorModel["custom:bot_a"], undefined);
  assert.equal(forgotten.models["custom:bot_a:MiniMax-M3"], undefined);
  assert.equal(forgotten.models["grok:grok-4.7"]?.effort, "high");
  assert.equal(normalizeBotSeats(null), EMPTY_BOT_SEATS);
});

test("chat settings restore a bot from its own seat, and a hidden worker does not write one", () => {
  const setup = read("src/ui/SessionSetup.tsx");
  const store = read("src/lib/store.tsx");
  assert.match(setup, /setSessionVendor\(id\)/);
  assert.match(setup, /setSessionVendor\("custom", bot\.id\)/);
  assert.doesNotMatch(setup, /defaultModel\(id\)\.id/);
  assert.match(store, /replyForBot\(/);
  assert.match(store, /rememberLive \? noteBotSeat\(bookedLive, seated\) : latest\.botSeats/);
  assert.match(store, /rememberLive\s*\?\s*replyForBot\(bookedLive, live/);
  const workerCarry = store.slice(store.indexOf("const rememberLive"), store.indexOf("const next = applySessionModelChange"));
  assert.match(workerCarry, /withEffort\(provider, model, live\.effort\)/);
  const seats = read("src/lib/bot-seats.ts");
  assert.doesNotMatch(seats, /sandbox/);
  assert.doesNotMatch(seats, /permission/);
});

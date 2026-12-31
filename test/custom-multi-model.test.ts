import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  botFromDraft,
  customBotModels,
  customBotServes,
  customBotForSession,
  findCustomBotByModel,
  applyUpdateCustomBot,
  customEndpoint,
  normalizeCustomBot,
  normalizeCustomModelList,
} from "../src/lib/custom-bots";
import { customModelsUrl, parseCustomModels } from "../electron/custom-models";
import { byModel, customBotUsageEvents } from "../src/lib/usage";
import { deepseekTextOnly, routingCandidatesForDesk } from "../src/lib/routing";
import { knownContextWindow } from "../src/lib/provider-catalog";
import { effortsFor } from "../src/lib/models";
import { lookupPublishedDomainRating } from "../src/lib/domain-benchmark-catalog";
import { DEFAULT_SETTINGS, firstAttachedChoice } from "../src/lib/settings";
import type { CustomBot, UsageEvent } from "../src/lib/types";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const SYNTHETIC: CustomBot = {
  id: "bot_syn",
  name: "Synthetic",
  color: "#bf5af2",
  baseUrl: "https://api.synthetic.new/openai/v1",
  model: "hf:moonshotai/Kimi-K3",
  models: ["hf:moonshotai/Kimi-K3", "hf:zai-org/GLM-5.2"],
  apiKey: "syn_key",
  api: "openai-completions",
  contextWindow: 256_000,
  createdAt: 1,
};

test("a MiniMax slot that serves M3 also offers M4 and DeepSeek V4.1 Flash and keeps M3 first", () => {
  const slot: CustomBot = {
    ...SYNTHETIC,
    id: "bot_ytqdek3rufjx",
    name: "MiniMax",
    baseUrl: "https://api.minimax.io/v1",
    model: "MiniMax-M3",
    models: ["MiniMax-M3"],
  };
  assert.deepEqual(customBotModels(slot), ["MiniMax-M3", "MiniMax-M4", "DeepSeek-Flash"]);
  const m4Slot: CustomBot = { ...slot, model: "MiniMax-M4", models: ["MiniMax-M4"] };
  assert.deepEqual(customBotModels(m4Slot), ["MiniMax-M4", "DeepSeek-Flash"]);
  const usSlot: CustomBot = { ...slot, baseUrl: "https://api-us.minimax.io/v1" };
  assert.deepEqual(customBotModels(usSlot), ["MiniMax-M3", "MiniMax-M4", "DeepSeek-Flash"]);
  assert.equal(knownContextWindow("MiniMax-M4"), 1_000_000);
  assert.equal(knownContextWindow("DeepSeek-Flash"), 1_000_000);
  assert.equal(effortsFor("custom", "MiniMax-M4").some((item) => item.id === "off"), false);
  const flashEfforts = effortsFor("custom", "DeepSeek-Flash").map((item) => item.id);
  assert.equal(flashEfforts.includes("off"), true);
  assert.equal(flashEfforts.includes("high"), true);
  assert.equal(deepseekTextOnly("DeepSeek-Flash"), false);
  assert.equal(lookupPublishedDomainRating("minimax-m4", "coding"), null);
  const older: CustomBot = { ...slot, model: "MiniMax-M2.5", models: undefined };
  assert.deepEqual(customBotModels(older), ["MiniMax-M2.5"]);
  const otherHost: CustomBot = { ...slot, baseUrl: "https://api.synthetic.new/openai/v1" };
  assert.deepEqual(customBotModels(otherHost), ["MiniMax-M3"]);
});

test("one connection serves the models approved on it", () => {
  assert.deepEqual(customBotModels(SYNTHETIC), ["hf:moonshotai/Kimi-K3", "hf:zai-org/GLM-5.2"]);
  assert.equal(customBotServes(SYNTHETIC, "hf:zai-org/GLM-5.2"), true);
  assert.equal(customBotServes(SYNTHETIC, "hf:Qwen/Qwen3.6-27B"), false, "offered is not approved");

  // A bot saved before any of this still offers exactly what it always did.
  const legacy = { ...SYNTHETIC, models: undefined };
  assert.deepEqual(customBotModels(legacy), ["hf:moonshotai/Kimi-K3"]);
  assert.deepEqual(customBotModels(undefined), []);
});

test("the default model is always approved, however the list arrives", () => {
  // Approving only a second model must not strand the default.
  const bot = normalizeCustomBot({ ...SYNTHETIC, models: ["hf:zai-org/GLM-5.2"] })!;
  assert.deepEqual(bot.models, ["hf:moonshotai/Kimi-K3", "hf:zai-org/GLM-5.2"]);
  const drafted = botFromDraft({
    connected: true,
    baseUrl: SYNTHETIC.baseUrl,
    model: SYNTHETIC.model,
    apiKey: "k",
    contextWindow: 256_000,
    models: ["hf:zai-org/GLM-5.2"],
  });
  assert.equal(drafted.models?.[0], "hf:moonshotai/Kimi-K3");
});

test("one connection is one leftover ring, and rows still split by model", () => {
  // The reason for all of this: Synthetic bills one pool for every model on
  // the key. Two bots would have drawn two rings from it and shown it twice.
  const events: UsageEvent[] = [
    { id: "a", at: 1, provider: "custom", model: "hf:moonshotai/Kimi-K3", customBotId: "bot_syn", inputTokens: 100, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 },
    { id: "b", at: 2, provider: "custom", model: "hf:zai-org/GLM-5.2", customBotId: "bot_syn", inputTokens: 200, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 },
    { id: "c", at: 3, provider: "custom", model: "MiniMax-M3", customBotId: "bot_mini", inputTokens: 5, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
  ];

  // Both models bill to the one connection — that is the ring.
  const mine = customBotUsageEvents(events, SYNTHETIC);
  assert.deepEqual(mine.map((event) => event.id), ["a", "b"]);
  assert.equal(mine.reduce((sum, event) => sum + event.inputTokens, 0), 300);

  // And the Usage list still breaks that ring out per model.
  const rows = byModel(events, [SYNTHETIC]);
  const syn = rows.filter((row) => row.key.startsWith("bot:bot_syn"));
  assert.equal(syn.length, 2, "one row per model, under one bot");
  assert.deepEqual(syn.map((row) => row.label).sort(), ["hf:moonshotai/Kimi-K3", "hf:zai-org/GLM-5.2"]);
  assert.equal(syn.every((row) => row.color === SYNTHETIC.color), true, "one colour: it is one connection");
});

test("a chat on a secondary model still finds its connection", () => {
  // An old chat, or one restored from a transcript, carries no customBotId.
  const bots = [SYNTHETIC];
  assert.equal(findCustomBotByModel(bots, "hf:moonshotai/Kimi-K3")?.id, "bot_syn");
  assert.equal(findCustomBotByModel(bots, "hf:zai-org/GLM-5.2")?.id, "bot_syn");
  assert.equal(findCustomBotByModel(bots, "nothing-we-serve"), undefined);
  assert.equal(customBotForSession(bots, { customBotId: "bot_syn", model: "nothing-we-serve" }), undefined);
});

test("Auto routes every approved model through one connection capacity", () => {
  const settings = {
    ...structuredClone(DEFAULT_SETTINGS),
    customBots: [SYNTHETIC],
  };
  const candidates = routingCandidatesForDesk(settings, [
    {
      key: "bot:bot_syn",
      label: "Synthetic",
      provider: "custom",
      leftover: 75,
      usedPercent: 25,
      todayTokens: 0,
      allowedPercent: 100,
      overPercent: 0,
      dailyLimit: 100,
      dailyOver: false,
      holding: false,
      notices: [],
    },
  ]);
  assert.deepEqual(candidates.map((item) => item.model), ["hf:moonshotai/Kimi-K3", "hf:zai-org/GLM-5.2"]);
  assert.equal(candidates.every((item) => item.customBotId === "bot_syn"), true);
  assert.equal(candidates.every((item) => item.capacity?.usedPercent === 25), true);
});

test("new chats remember an approved secondary model", () => {
  const settings = {
    ...structuredClone(DEFAULT_SETTINGS),
    customBots: [SYNTHETIC],
  };
  const remembered = firstAttachedChoice(settings, {
    provider: "custom",
    model: "hf:zai-org/GLM-5.2",
    customBotId: "bot_syn",
    effort: null,
    mode: "ask",
    sandbox: "off",
  });
  assert.equal(remembered?.model, "hf:zai-org/GLM-5.2");
});

test("untagged usage on a secondary model still bills the Synthetic connection", () => {
  const events: UsageEvent[] = [
    { id: "glm", at: 1, provider: "custom", model: "hf:zai-org/GLM-5.2", inputTokens: 40, outputTokens: 4, cacheReadTokens: 0, cacheWriteTokens: 0 },
  ];
  assert.equal(customBotUsageEvents(events, SYNTHETIC).length, 1);
  assert.equal(customBotUsageEvents(events, { ...SYNTHETIC, id: "bot_other", model: "other", models: undefined }).length, 0);
});

test("the provider's list is read, and a bad one cannot poison the bot", () => {
  assert.equal(customModelsUrl("https://api.synthetic.new/openai/v1"), "https://api.synthetic.new/openai/v1/models");
  assert.equal(customModelsUrl("https://api.synthetic.new/openai/v1/"), "https://api.synthetic.new/openai/v1/models");
  assert.equal(customModelsUrl("not a url"), undefined);
  assert.equal(customModelsUrl(""), undefined);

  // OpenAI shape, Anthropic shape, and a bare array all answer the same way.
  assert.deepEqual(
    parseCustomModels({ data: [{ id: "hf:zai-org/GLM-5.2" }, { id: "hf:moonshotai/Kimi-K3" }] }),
    ["hf:moonshotai/Kimi-K3", "hf:zai-org/GLM-5.2"],
  );
  assert.deepEqual(parseCustomModels({ models: ["b", "a"] }), ["a", "b"]);
  assert.deepEqual(parseCustomModels(["a", "a", " "]), ["a"]);
  assert.deepEqual(parseCustomModels(null), []);
  assert.deepEqual(parseCustomModels({ data: [{}, 3, "ok"] }), ["ok"]);

  // Junk never becomes an approved model.
  assert.equal(normalizeCustomModelList([]), undefined);
  assert.equal(normalizeCustomModelList("nope"), undefined);
  assert.deepEqual(normalizeCustomModelList(["a", 7, "", "a"]), ["a"]);
  assert.equal(normalizeCustomModelList(["x".repeat(201)]), undefined, "an absurd id is not an id");
});

test("discovery offers; only the owner approves", () => {
  const store = read("src/lib/store.tsx");
  // The probe writes what the provider listed to `discovered`, never to `models`.
  assert.match(store, /await checkCustomConnection/);
  const probe = read("src/lib/custom-bots.ts");
  assert.match(probe, /const discovered = normalizeCustomModelList\(listed\)/);
  assert.doesNotMatch(store, /const models = normalizeCustomModelList\(listed\)/);
  assert.doesNotMatch(probe, /const models = normalizeCustomModelList\(listed\)/);
  assert.match(probe, /tick the ones you want/);

  const form = read("src/ui/BotForm.tsx");
  assert.match(form, /value\.discovered/);
  assert.match(form, /onChange\(\{ models: \[\.\.\.next\]/);
  assert.match(form, /groupModelIds\(offered\)/, "grouped by maker, newest first");
  assert.match(form, /visibleModelGroups\(groups/, "large catalogs are bounded before rendering");
  assert.match(form, /placeholder="Search models"/, "the full catalog remains searchable");
  assert.match(form, /Show all \{view\.totalCount\}/, "the owner can deliberately expand the catalog");
  assert.match(form, /placeholder="model-id"/, "a model can be approved when discovery is incomplete");
  assert.match(form, /models\.add\(previous\)/, "changing the default keeps the old default approved");
  assert.match(form, /models\.delete\(model\)/, "the new default is not duplicated in secondary approvals");
  assert.match(form, /preset\?\.name \?\? id/, "approved discovered models can become the default");

  // A chat picks from the bot's approved list, not a stock catalogue.
  const setup = read("src/ui/SessionSetup.tsx");
  assert.match(setup, /customBotModels\(bot\)/);
  assert.match(setup, /customModels\.map/);
  const storeSource = read("src/lib/store.tsx");
  assert.match(storeSource, /model: session\.model \|\| custom\.model/);
  assert.doesNotMatch(storeSource, /model: custom\.model \|\| session\.model/);
});

/**
 * Only an explicit openai dialect survived a load; anything else was inferred
 * again from the URL. An Anthropic-compatible host whose URL does not contain
 * "anthropic" came back from disk as openai, and every request then failed.
 */
test("a saved anthropic-messages dialect survives a reload", () => {
  const saved = { id: "bot_kimi", baseUrl: "https://api.kimi.com/coding", model: "kimi-for-coding", apiKey: "sk-test" };
  assert.equal(normalizeCustomBot({ ...saved, api: "anthropic-messages" })?.api, "anthropic-messages");
  assert.equal(normalizeCustomBot({ ...saved, api: "openai-completions" })?.api, "openai-completions");
  // Nothing saved still means infer from the URL, in both directions.
  assert.equal(normalizeCustomBot(saved)?.api, "openai-completions");
  assert.equal(normalizeCustomBot({ ...saved, baseUrl: "https://api.minimax.io/anthropic" })?.api, "anthropic-messages");
  assert.equal(normalizeCustomBot({ ...saved, api: "something-else" })?.api, "openai-completions");
});

test("a model address wins over the bot url and an unapproved one is dropped", () => {
  const saved = normalizeCustomBot({
    ...SYNTHETIC,
    models: ["hf:zai-org/GLM-5.2", "deepseek-v4-flash-0731"],
    endpoints: {
      "deepseek-v4-flash-0731": {
        baseUrl: "  https://spark.example/deepseek/v1  ",
        contextWindow: 524288,
        credentialId: " custom-bot-deep ",
        apiKey: "do-not-keep",
      },
      "hf:zai-org/GLM-5.2": { baseUrl: "   " },
      "not-approved": { baseUrl: "https://evil.example/v1" },
    },
  });
  assert.ok(saved);
  assert.equal(saved.endpoints?.["deepseek-v4-flash-0731"]?.baseUrl, "https://spark.example/deepseek/v1");
  assert.equal(saved.endpoints?.["deepseek-v4-flash-0731"]?.contextWindow, 524288);
  assert.equal(saved.endpoints?.["deepseek-v4-flash-0731"]?.credentialId, "custom-bot-deep");
  assert.equal(saved.endpoints?.["deepseek-v4-flash-0731"]?.apiKey, "do-not-keep");
  assert.equal(saved.endpoints?.["hf:zai-org/GLM-5.2"], undefined);
  assert.equal(saved.endpoints?.["not-approved"], undefined);
  assert.equal(customEndpoint(saved, "deepseek-v4-flash-0731").baseUrl, "https://spark.example/deepseek/v1");
  assert.equal(customEndpoint(saved, "deepseek-v4-flash-0731").contextWindow, 524288);
  assert.equal(customEndpoint(saved, "deepseek-v4-flash-0731").credentialId, "custom-bot-deep");
  assert.equal(customEndpoint(saved, "hf:zai-org/GLM-5.2").baseUrl, SYNTHETIC.baseUrl);
  assert.equal(customEndpoint(saved, "hf:moonshotai/Kimi-K3").contextWindow, 256000);

  const pruned = applyUpdateCustomBot([saved], saved.id, { models: ["hf:zai-org/GLM-5.2"] });
  assert.equal(pruned[0]?.endpoints, undefined);
});

test("routing follows each model's address and context ceiling", () => {
  const spark = {
    ...SYNTHETIC,
    id: "bot_spark",
    name: "DGX Spark",
    baseUrl: "https://spark.example/v1",
    model: "qwen3.8-27b",
    models: ["qwen3.8-27b", "deepseek-v4-flash-0731"],
    contextWindow: 262144,
    endpoints: {
      "deepseek-v4-flash-0731": {
        baseUrl: "http://127.0.0.1:8796/v1",
        contextWindow: 524288,
      },
    },
  };
  const settings = {
    ...structuredClone(DEFAULT_SETTINGS),
    customBots: [spark],
  };
  const candidates = routingCandidatesForDesk(settings, []);
  const qwen = candidates.find((item) => item.model === "qwen3.8-27b");
  const deep = candidates.find((item) => item.model === "deepseek-v4-flash-0731");
  assert.ok(qwen && deep);
  assert.equal(qwen.profile.local, false);
  assert.equal(deep.profile.local, true);
  assert.equal(qwen.contextWindow, 262144);
  assert.equal(deep.contextWindow, 524288);
  assert.match(read("src/lib/store.tsx"), /customEndpoint\(custom, session\.model \|\| custom\.model\)/);
  assert.equal(read("src/lib/store.tsx").split("customEndpoint(custom, session.model || custom.model)").length - 1, 2);
  assert.match(read("electron/main.ts"), /customConfigForPrompt\(raw\)/);
  assert.match(read("electron/main.ts"), /customEndpoint\(found\.bot, model\)/);
  assert.match(read("src/ui/BotForm.tsx"), /aria-label="Model address"/);
  assert.match(read("src/ui/Settings.tsx"), /endpoints: bot\.endpoints/);
  assert.match(read("electron/main.ts"), /endpointApiKey\(row, bot, endpoint\.baseUrl, config\.apiKey\)/);
  assert.match(read("electron/credential-store.ts"), /sealEndpointSecrets\(row, vault\)/);
  assert.match(read("electron/credential-store.ts"), /delete endpoint\.apiKey/);
});

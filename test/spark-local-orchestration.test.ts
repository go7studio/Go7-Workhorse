import assert from "node:assert/strict";
import test from "node:test";
import { routingCandidatesForDesk, routingProfileForModel } from "../src/lib/routing";
import { normalizeSettings } from "../src/lib/settings";
import {
  intersectSpawnAllowlists,
  resolveRequestedSpawnAllowlist,
  spawnAllowlistForCaller,
} from "../src/lib/spawn-allowlist";
import {
  activeLocalBotModel,
  filterLocalHostModelConflicts,
  isLocalCustomBot,
  localBotModelConflictError,
  resolveSpawnSpec,
} from "../src/lib/subagents";
import type { CustomBot, Settings } from "../src/lib/types";
import { isPrivateOrTailnetHost } from "../src/lib/usage";
import { DESK_SPAWN_LAW } from "../src/lib/workhorse-rules";

function sparkBot(over: Partial<CustomBot> = {}): CustomBot {
  return {
    id: "bot_spark",
    name: "DGX Spark",
    color: "#0071e3",
    baseUrl: "https://go7-dgx-spark.taila81b51.ts.net/v1",
    model: "qwen4-35b-a3b",
    models: ["qwen4-35b-a3b", "qwen3.8-27b", "bloom-v40-continue", "deepseek-v4-flash-0731"],
    apiKey: "sk_test",
    api: "openai-completions",
    contextWindow: 262_144,
    createdAt: 1,
    routingProfile: {
      intelligence: 1,
      speed: 2,
      cost: 1,
      local: true,
    },
    ...over,
  };
}

function remoteMultiModelBot(): CustomBot {
  return {
    id: "bot_remote",
    name: "Hosted Pool",
    color: "#30d158",
    baseUrl: "https://api.example.com/v1",
    model: "kimi-k3",
    models: ["kimi-k3", "minimax-m3"],
    apiKey: "sk_remote",
    api: "openai-completions",
    contextWindow: 128_000,
    createdAt: 1,
  };
}

test("isPrivateOrTailnetHost and isLocalCustomBot detect Spark/LAN/loopback hosts while excluding Grok Bot", () => {
  assert.equal(isPrivateOrTailnetHost("https://go7-dgx-spark.taila81b51.ts.net/v1"), true);
  assert.equal(isPrivateOrTailnetHost("http://100.68.2.120:8795/v1"), true);
  assert.equal(isPrivateOrTailnetHost("http://192.168.1.50:8000/v1"), true);
  assert.equal(isPrivateOrTailnetHost("http://127.0.0.1:8787/v1"), false);
  assert.equal(isPrivateOrTailnetHost("https://api.example.com/v1"), false);

  assert.equal(isLocalCustomBot(sparkBot()), true);
  assert.equal(isLocalCustomBot(sparkBot({ routingProfile: undefined, baseUrl: "http://100.68.2.120:8795/v1" })), true);
  assert.equal(
    isLocalCustomBot({
      baseUrl: "http://127.0.0.1:8787/v1",
      routingProfile: { local: true },
    }),
    false,
  );
  assert.equal(isLocalCustomBot(remoteMultiModelBot()), false);
});

test("activeLocalBotModel and localBotModelConflictError allow parallel workers on the active model and block weight-swapping models", () => {
  const spark = sparkBot();
  const remote = remoteMultiModelBot();
  const bots = [spark, remote];
  const parentQwen4 = {
    id: "sess_parent",
    provider: "custom" as const,
    model: "qwen4-35b-a3b",
    customBotId: spark.id,
    status: "running" as const,
  };

  assert.equal(activeLocalBotModel(spark, [parentQwen4], parentQwen4), "qwen4-35b-a3b");

  // Same active resident model -> allowed for parallel lanes.
  assert.equal(
    localBotModelConflictError({
      spec: { provider: "custom", model: "qwen4-35b-a3b", customBotId: spark.id },
      customBots: bots,
      sessions: [parentQwen4],
      parent: parentQwen4,
    }),
    null,
  );

  // Different model on the same local multi-model host -> blocked with clear guidance.
  const conflict = localBotModelConflictError({
    spec: { provider: "custom", model: "qwen3.8-27b", customBotId: spark.id },
    customBots: bots,
    sessions: [parentQwen4],
    parent: parentQwen4,
  });
  assert.ok(conflict);
  assert.match(conflict, /currently serving qwen4-35b-a3b/);
  assert.match(conflict, /cannot spawn a different model \(qwen3\.8-27b\)/);

  // Cross-parent check: another vendor parent (e.g. Auto/Grok) also sees the running Spark worker's resident model.
  const grokParent = { id: "sess_grok", provider: "grok" as const, model: "grok-4.7" };
  const runningSparkWorker = {
    id: "sess_worker_deepseek",
    provider: "custom" as const,
    model: "deepseek-v4-flash-0731",
    customBotId: spark.id,
    status: "running" as const,
  };
  assert.equal(activeLocalBotModel(spark, [runningSparkWorker], grokParent), "deepseek-v4-flash-0731");
  assert.ok(
    localBotModelConflictError({
      spec: { provider: "custom", model: "qwen4-35b-a3b", customBotId: spark.id },
      customBots: bots,
      sessions: [runningSparkWorker],
      parent: grokParent,
    }),
  );

  // Remote multi-model APIs are not restricted.
  assert.equal(
    localBotModelConflictError({
      spec: { provider: "custom", model: "minimax-m3", customBotId: remote.id },
      customBots: bots,
      sessions: [{ provider: "custom", model: "kimi-k3", customBotId: remote.id, status: "running" }],
    }),
    null,
  );
});

test("filterLocalHostModelConflicts keeps active Spark model eligible for Auto lanes and strips alternate models", () => {
  const spark = sparkBot();
  const settings = normalizeSettings({
    customBots: [spark],
    routing: { auto: true, allowLocal: true },
  }) as Settings;
  const allCandidates = routingCandidatesForDesk(settings);
  const parentQwen4 = { provider: "custom" as const, model: "qwen4-35b-a3b", customBotId: spark.id };

  const filtered = filterLocalHostModelConflicts(allCandidates, settings.customBots, [], parentQwen4);
  const sparkModels = filtered.filter((c) => c.customBotId === spark.id).map((c) => c.model);
  assert.deepEqual(sparkModels, ["qwen4-35b-a3b"]);
});

test("resolveSpawnSpec inherits parent active local model instead of static bot default", () => {
  const spark = sparkBot({ model: "qwen4-35b-a3b" });
  const deepseekParent = {
    provider: "custom" as const,
    model: "deepseek-v4-flash-0731",
    effort: "high" as const,
    customBotId: spark.id,
  };

  const viaChatName = resolveSpawnSpec(
    { fromSessionId: "sess_p", prompt: "Audit CSS", chat: "DGX Spark" },
    [],
    deepseekParent,
    [spark],
  );
  assert.equal(viaChatName.provider, "custom");
  assert.equal(viaChatName.customBotId, spark.id);
  assert.equal(viaChatName.model, "deepseek-v4-flash-0731");

  const viaCustomProviderOnly = resolveSpawnSpec(
    { fromSessionId: "sess_p", prompt: "Audit JS", provider: "custom" },
    [],
    deepseekParent,
    [spark],
  );
  assert.equal(viaCustomProviderOnly.provider, "custom");
  assert.equal(viaCustomProviderOnly.customBotId, spark.id);
  assert.equal(viaCustomProviderOnly.model, "deepseek-v4-flash-0731");
});

test("qwen4 routing profile meets balanced coding bar and DESK_SPAWN_LAW states the local model lock", () => {
  const profile = routingProfileForModel("custom", "qwen4-35b-a3b");
  assert.equal(profile.intelligence, 8);
  assert.equal(profile.strengths?.includes("coding"), true);
  assert.match(DESK_SPAWN_LAW, /Local custom bots can run parallel workers on their active model, not another model\./i);
});

test("resolveRequestedSpawnAllowlist and spawnAllowlistForCaller enforce localOnly and Spark-only allowlists down the tree", () => {
  const spark = sparkBot();
  const remote = remoteMultiModelBot();
  const grokBot = {
    id: "bot_gb",
    name: "Grok Bot",
    baseUrl: "http://127.0.0.1:8787/v1",
    model: "grok-bot",
    apiKey: "sk-gb",
    api: "openai-completions" as const,
    color: "#333333",
    contextWindow: 128_000,
    createdAt: 1,
  };
  const settings = normalizeSettings({
    llms: { claude: { connected: true, enabled: true }, codex: { connected: true, enabled: true } },
    customBots: [spark, remote, grokBot],
  }) as Settings;

  assert.deepEqual(resolveRequestedSpawnAllowlist({ allowedBots: ["DGX Spark"] }, settings), {
    allowlist: [`bot:${spark.id}`],
  });
  assert.deepEqual(resolveRequestedSpawnAllowlist({ allowedBots: ["qwen4-35b-a3b"] }, settings), {
    allowlist: [`bot:${spark.id}:qwen4-35b-a3b`],
  });
  assert.deepEqual(resolveRequestedSpawnAllowlist({ allowedBots: ["qwen4-35b-a3b"], localOnly: true }, settings), {
    allowlist: [`bot:${spark.id}:qwen4-35b-a3b`],
  });
  assert.deepEqual(resolveRequestedSpawnAllowlist({ localOnly: true }, settings), {
    allowlist: [`bot:${spark.id}`],
  });
  assert.match(
    resolveRequestedSpawnAllowlist({ allowedBots: ["Claude"], localOnly: true }, settings).error ?? "",
    /leave no eligible local bots/,
  );
  assert.match(
    resolveRequestedSpawnAllowlist({ allowedBots: ["Nonexistent Bot"] }, settings).error ?? "",
    /does not match any enabled bot/,
  );

  // Child allowlists inherit onto grandchildren even when root chat has no spawnAllowlist.
  const tree = [
    { id: "root", parentId: undefined },
    { id: "worker_1", parentId: "root", spawnAllowlist: [`bot:${spark.id}`] },
    { id: "grandchild_1", parentId: "worker_1" },
  ];
  assert.equal(spawnAllowlistForCaller(tree, "root"), undefined);
  assert.deepEqual(spawnAllowlistForCaller(tree, "worker_1"), [`bot:${spark.id}`]);
  assert.deepEqual(spawnAllowlistForCaller(tree, "grandchild_1"), [`bot:${spark.id}`]);

  // Narrowing works across levels and never widens a locked parent.
  assert.deepEqual(intersectSpawnAllowlists(["claude", `bot:${spark.id}`], [`bot:${spark.id}`]), {
    allowlist: [`bot:${spark.id}`],
  });
  assert.deepEqual(intersectSpawnAllowlists(["claude"], [`bot:${spark.id}`]), {
    allowlist: [],
    empty: true,
  });
});

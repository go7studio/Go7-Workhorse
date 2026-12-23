import { deskCss } from "./desk-css";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { normalizeSession } from "../src/lib/session";
import {
  filterCandidatesBySpawnAllowlist,
  filterCatalogBySpawnAllowlist,
  intersectSpawnAllowlists,
  isGrokBotCustom,
  normalizeSpawnAllowlist,
  orchestrateChipLabel,
  resolveRequestedSpawnAllowlist,
  rootSessionOf,
  selectOnlySpawnAllowlistTarget,
  spawnAllowlistBlockedError,
  spawnAllowlistForCaller,
  spawnAllowlistIdForCatalogRow,
  spawnAllowlistIdForSpec,
  spawnAllowlistNames,
  spawnIdentityAllowed,
  spawnPickerRows,
  spawnSpecAllowed,
  spawnSpecDisplayName,
  toggleSpawnAllowlistId,
  toggleSpawnAllowlistTarget,
} from "../src/lib/spawn-allowlist";
import { DEFAULT_SETTINGS } from "../src/lib/settings";
import { withCrewModeHint } from "../src/lib/workhorse-rules";
import type { CustomBot, Session } from "../src/lib/types";
import type { DeskCallRow } from "../src/lib/watch";
import type { RoutingCandidate } from "../src/lib/routing";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const bot = (id: string, name: string, extra: Partial<CustomBot> = {}): CustomBot => ({
  id,
  name,
  color: "#0071e3",
  baseUrl: "https://api.example.com/v1",
  model: `${id}-model`,
  apiKey: "sk-test",
  api: "openai-completions",
  contextWindow: 128_000,
  createdAt: 1,
  enabled: true,
  ...extra,
});

const settings = {
  ...DEFAULT_SETTINGS,
  llms: {
    ...DEFAULT_SETTINGS.llms,
    grok: { connected: true },
    claude: { connected: true },
    codex: { connected: true, enabled: false },
    cursor: { connected: true },
  },
  customBots: [
    bot("mini", "MiniMax"),
    bot("grokbot", "Grok Bot", { baseUrl: "http://127.0.0.1:8787", model: "grok-bot" }),
  ],
};

test("spawn allowlist normalizes empty and junk to all bots", () => {
  assert.equal(normalizeSpawnAllowlist(undefined), undefined);
  assert.equal(normalizeSpawnAllowlist([]), undefined);
  assert.equal(normalizeSpawnAllowlist(["nope", ""]), undefined);
  assert.deepEqual(normalizeSpawnAllowlist(["claude", "claude", "cursor:other-models", "bot:mini"]), [
    "claude",
    "cursor",
    "bot:mini",
  ]);
});

test("a new chat has no spawn allowlist after normalizeSession", () => {
  const saved = {
    id: "sess_new",
    projectId: null,
    provider: "grok",
    model: "grok-4.6",
    title: "New chat",
    mode: "ask",
    sandbox: "off",
    status: "idle",
    messages: [],
    contextUsed: 0,
  };
  assert.equal(normalizeSession(saved)?.spawnAllowlist, undefined);
  const kept = normalizeSession({ ...saved, spawnAllowlist: ["claude", "bot:mini"] });
  assert.deepEqual(kept?.spawnAllowlist, ["claude", "bot:mini"]);
  assert.deepEqual(
    normalizeSession(JSON.parse(JSON.stringify(kept)))?.spawnAllowlist,
    ["claude", "bot:mini"],
  );
});

test("the picker lists connected stock vendors and custom bots, not Grok Bot", () => {
  const rows = spawnPickerRows(settings);
  assert.deepEqual(
    rows.map((row) => row.id),
    ["grok", "claude", "cursor", "bot:mini"],
  );
  assert.equal(rows.some((row) => row.id === "codex"), false);
  assert.equal(isGrokBotCustom(settings.customBots[1]!), true);
});

test("unchecking the last bot snaps back to all", () => {
  const available = ["grok", "claude", "cursor"];
  assert.deepEqual(toggleSpawnAllowlistId(undefined, "claude", available), ["grok", "cursor"]);
  assert.equal(toggleSpawnAllowlistId(["grok", "cursor"], "grok", available)?.join(), "cursor");
  assert.equal(toggleSpawnAllowlistId(["cursor"], "cursor", available), undefined);
  assert.equal(toggleSpawnAllowlistId(["grok", "claude"], "cursor", available), undefined);
});

test("Cursor catalog lanes and custom bots map to stable spawn ids", () => {
  const composer: Pick<DeskCallRow, "id" | "provider" | "kind"> = {
    id: "cursor:cursor-models",
    provider: "cursor",
    kind: "vendor",
  };
  const api: Pick<DeskCallRow, "id" | "provider" | "kind"> = {
    id: "cursor:other-models",
    provider: "cursor",
    kind: "vendor",
  };
  const custom: Pick<DeskCallRow, "id" | "provider" | "kind"> = {
    id: "bot:mini",
    provider: "custom",
    kind: "custom",
  };
  assert.equal(spawnAllowlistIdForCatalogRow(composer), "cursor");
  assert.equal(spawnAllowlistIdForCatalogRow(api), "cursor");
  assert.equal(spawnAllowlistIdForCatalogRow(custom), "bot:mini");
  assert.equal(spawnAllowlistIdForSpec({ provider: "cursor" }), "cursor");
  assert.equal(spawnAllowlistIdForSpec({ provider: "custom", customBotId: "mini" }), "bot:mini");
});

test("list_bots and Auto candidates stay inside this chat’s allowlist", () => {
  const rows: Array<Pick<DeskCallRow, "id" | "provider" | "kind" | "name">> = [
    { id: "grok", provider: "grok", kind: "vendor", name: "Grok" },
    { id: "claude", provider: "claude", kind: "vendor", name: "Claude" },
    { id: "cursor:cursor-models", provider: "cursor", kind: "vendor", name: "Cursor · Composer" },
    { id: "cursor:other-models", provider: "cursor", kind: "vendor", name: "Cursor · API" },
    { id: "bot:mini", provider: "custom", kind: "custom", name: "MiniMax" },
  ];
  const filtered = filterCatalogBySpawnAllowlist(rows, ["claude", "cursor"]);
  assert.deepEqual(
    filtered.map((row) => row.id),
    ["claude", "cursor:cursor-models", "cursor:other-models"],
  );
  const candidates: Array<Pick<RoutingCandidate, "provider" | "model" | "customBotId">> = [
    { provider: "grok", model: "grok-4.6" },
    { provider: "claude", model: "opus" },
    { provider: "cursor", model: "composer-2.5" },
    { provider: "custom", model: "mini-model", customBotId: "mini" },
  ];
  assert.deepEqual(
    filterCandidatesBySpawnAllowlist(candidates, ["claude"]).map((item) => item.provider),
    ["claude"],
  );
  assert.equal(spawnIdentityAllowed(["claude"], "grok"), false);
  assert.equal(spawnIdentityAllowed(undefined, "grok"), true);
  assert.match(spawnAllowlistBlockedError("Grok"), /does not include Grok/);
  assert.equal(spawnSpecDisplayName({ provider: "claude" }), "Claude");
});

test("nested workers read the root chat’s allowlist", () => {
  const sessions = [
    { id: "orch", parentId: undefined, spawnAllowlist: ["claude"] },
    { id: "w1", parentId: "orch", spawnAllowlist: undefined },
    { id: "h1", parentId: "w1", spawnAllowlist: undefined },
  ];
  assert.equal(rootSessionOf(sessions, "h1")?.id, "orch");
  assert.deepEqual(spawnAllowlistForCaller(sessions, "h1"), ["claude"]);
  assert.equal(spawnAllowlistForCaller(sessions, "missing"), undefined);
});

test("Orchestrate hint names the forced bots; the chip shows the count", () => {
  assert.equal(orchestrateChipLabel(undefined), "Orchestrate");
  assert.equal(orchestrateChipLabel(["claude", "cursor"]), "Orchestrate · 2");
  assert.deepEqual(spawnAllowlistNames(["claude"], settings), ["Claude"]);
  const hinted = withCrewModeHint("Do the work.", "orchestrate", undefined, ["Claude", "Cursor"]);
  assert.match(hinted, /Spawn only from: Claude, Cursor/);
  assert.doesNotMatch(withCrewModeHint("Do the work.", "orchestrate"), /Spawn only from:/);
});

test("the composer gear and spawn gate are wired, and new chats do not copy the list", () => {
  const composer = readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8");
  assert.match(composer, /onContextMenu/);
  assert.match(composer, /composer-crew-gear/);
  assert.match(composer, /Choose bots for this chat/);
  assert.match(composer, /All bots/);
  assert.match(composer, /setSpawnAllowlist/);
  assert.match(composer, /setCrewMode\(toggleCrewMode/);
  const css = deskCss();
  assert.match(css, /\.composer-crew-gear/);
  assert.match(css, /\.composer-spawn-menu/);
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /filterCatalogBySpawnAllowlist/);
  assert.match(store, /spawnAllowlistBlockedError/);
  assert.match(store, /setSpawnAllowlist/);
  const start = store.slice(store.indexOf("const startSession"), store.indexOf("const setSessionModel"));
  assert.doesNotMatch(start, /spawnAllowlist/);
  assert.match(readFileSync(path.join(ROOT, "docs", "FEATURES.md"), "utf8"), /gear on that chip/);
});

test("Session persists spawnAllowlist on the type", () => {
  const sample: Pick<Session, "spawnAllowlist"> = { spawnAllowlist: ["grok"] };
  assert.deepEqual(sample.spawnAllowlist, ["grok"]);
});

test("model-scoped custom bot allowlist targets DeepSeek-Flash without leaking MiniMax siblings", () => {
  const miniMaxSettings = {
    ...DEFAULT_SETTINGS,
    llms: {
      ...DEFAULT_SETTINGS.llms,
      grok: { connected: true },
      claude: { connected: true },
    },
    customBots: [
      bot("mm", "MiniMax M3", {
        baseUrl: "https://api.minimax.io/v1",
        model: "MiniMax-M3",
      }),
    ],
  };

  assert.deepEqual(normalizeSpawnAllowlist(["bot:mm:DeepSeek-Flash"]), ["bot:mm:DeepSeek-Flash"]);
  const persisted = normalizeSession({
    id: "sess_ds",
    projectId: null,
    provider: "custom",
    model: "DeepSeek-Flash",
    customBotId: "mm",
    title: "Rim Patrol",
    mode: "ask",
    sandbox: "off",
    status: "idle",
    messages: [],
    contextUsed: 0,
    spawnAllowlist: ["bot:mm:DeepSeek-Flash"],
  });
  assert.deepEqual(persisted?.spawnAllowlist, ["bot:mm:DeepSeek-Flash"]);

  const candidates: Array<Pick<RoutingCandidate, "provider" | "model" | "customBotId">> = [
    { provider: "claude", model: "opus" },
    { provider: "custom", model: "MiniMax-M3", customBotId: "mm" },
    { provider: "custom", model: "MiniMax-M4", customBotId: "mm" },
    { provider: "custom", model: "DeepSeek-Flash", customBotId: "mm" },
  ];
  assert.deepEqual(
    filterCandidatesBySpawnAllowlist(candidates, ["bot:mm:DeepSeek-Flash"]).map((c) => c.model),
    ["DeepSeek-Flash"],
  );
  assert.equal(spawnSpecAllowed(["bot:mm:DeepSeek-Flash"], { provider: "custom", customBotId: "mm", model: "DeepSeek-Flash" }), true);
  assert.equal(spawnSpecAllowed(["bot:mm:DeepSeek-Flash"], { provider: "custom", customBotId: "mm", model: "MiniMax-M3" }), false);
  assert.equal(spawnSpecAllowed(["bot:mm:DeepSeek-Flash"], { provider: "custom", customBotId: "mm", model: "MiniMax-M4" }), false);

  const catalog: Array<Pick<DeskCallRow, "id" | "provider" | "kind" | "name"> & { model?: string; models?: Array<{ id: string; name: string }> }> = [
    { id: "claude", provider: "claude", kind: "vendor", name: "Claude" },
    {
      id: "bot:mm",
      provider: "custom",
      kind: "custom",
      name: "MiniMax M3",
      model: "MiniMax-M3",
      models: [
        { id: "MiniMax-M3", name: "MiniMax M3" },
        { id: "MiniMax-M4", name: "MiniMax M4" },
        { id: "DeepSeek-Flash", name: "DeepSeek V4.1 Flash" },
      ],
    },
  ];
  const narrowedCatalog = filterCatalogBySpawnAllowlist(catalog, ["bot:mm:DeepSeek-Flash"]);
  assert.deepEqual(narrowedCatalog.map((r) => r.id), ["bot:mm"]);
  assert.equal(narrowedCatalog[0]?.model, "DeepSeek-Flash");
  assert.deepEqual(narrowedCatalog[0]?.models?.map((m) => m.id), ["DeepSeek-Flash"]);

  assert.deepEqual(
    resolveRequestedSpawnAllowlist({ allowedBots: ["DeepSeek Flash v4.1"] }, miniMaxSettings),
    { allowlist: ["bot:mm:DeepSeek-Flash"] },
  );
  assert.deepEqual(
    resolveRequestedSpawnAllowlist({ allowedBots: ["deepseek-v4.1-flash"] }, miniMaxSettings),
    { allowlist: ["bot:mm:DeepSeek-Flash"] },
  );

  assert.deepEqual(
    intersectSpawnAllowlists(["bot:mm"], ["bot:mm:DeepSeek-Flash"]),
    { allowlist: ["bot:mm:DeepSeek-Flash"] },
  );
  assert.deepEqual(
    intersectSpawnAllowlists(["bot:mm:MiniMax-M3"], ["bot:mm:DeepSeek-Flash"]),
    { allowlist: [], empty: true },
  );
  assert.deepEqual(
    spawnAllowlistForCaller(
      [
        { id: "root", parentId: undefined, spawnAllowlist: ["bot:mm"] },
        { id: "child", parentId: "root", spawnAllowlist: ["bot:mm:DeepSeek-Flash"] },
      ],
      "child",
    ),
    ["bot:mm:DeepSeek-Flash"],
  );

  assert.deepEqual(
    resolveRequestedSpawnAllowlist({ allowedBots: ["DeepSeek V4.1 Flash"] }, miniMaxSettings),
    { allowlist: ["bot:mm:DeepSeek-Flash"] },
  );
  assert.deepEqual(
    resolveRequestedSpawnAllowlist({ allowedBots: ["DeepSeek-Flash"] }, miniMaxSettings),
    { allowlist: ["bot:mm:DeepSeek-Flash"] },
  );
  assert.deepEqual(
    spawnAllowlistNames(["bot:mm:DeepSeek-Flash"], miniMaxSettings),
    ["DeepSeek V4.1 Flash"],
  );
  assert.equal(
    spawnSpecDisplayName({ provider: "custom", customBotId: "mm", model: "DeepSeek-Flash" }, miniMaxSettings),
    "DeepSeek V4.1 Flash",
  );

  const rows = spawnPickerRows(miniMaxSettings);
  assert.deepEqual(rows.map((r) => r.id), ["grok", "claude", "bot:mm"]);
  assert.deepEqual(
    rows.find((r) => r.id === "bot:mm")?.models?.map((m) => m.id),
    ["bot:mm:MiniMax-M3", "bot:mm:MiniMax-M4", "bot:mm:DeepSeek-Flash"],
  );
  assert.deepEqual(
    selectOnlySpawnAllowlistTarget("bot:mm:DeepSeek-Flash", rows),
    ["bot:mm:DeepSeek-Flash"],
  );
  assert.deepEqual(
    toggleSpawnAllowlistTarget(undefined, "bot:mm:MiniMax-M3", rows),
    ["grok", "claude", "bot:mm:MiniMax-M4", "bot:mm:DeepSeek-Flash"],
  );
  assert.equal(
    toggleSpawnAllowlistTarget(["grok", "claude", "bot:mm:MiniMax-M4", "bot:mm:DeepSeek-Flash"], "bot:mm:MiniMax-M3", rows),
    undefined,
  );
});

test("sub-model allowlist targeting works uniformly across Claude, Codex, Grok, Cursor, MiniMax, and DGX Spark", () => {
  const fullSettings = {
    ...DEFAULT_SETTINGS,
    llms: {
      ...DEFAULT_SETTINGS.llms,
      grok: { connected: true },
      claude: { connected: true },
      codex: { connected: true },
      cursor: { connected: true },
    },
    customBots: [
      bot("mm", "MiniMax M3", { baseUrl: "https://api.minimax.io/v1", model: "MiniMax-M3" }),
      bot("spark", "DGX Spark", {
        baseUrl: "https://go7-dgx-spark.taila81b51.ts.net/v1",
        model: "qwen4-35b-a3b",
        models: ["qwen4-35b-a3b", "qwen3.8-27b", "deepseek-v4-flash-0731"],
      }),
    ],
  };

  // Legacy Watch lane keys still collapse to whole Cursor vendor.
  assert.deepEqual(normalizeSpawnAllowlist(["cursor:cursor-models", "cursor:other-models"]), ["cursor"]);
  // Stock sub-model ids stay scoped.
  assert.deepEqual(
    normalizeSpawnAllowlist(["claude:claude-opus-5-5", "codex:gpt-5.6-sol", "grok:grok-4.7", "cursor:composer-2.5"]),
    ["claude:claude-opus-5-5", "codex:gpt-5.6-sol", "grok:grok-4.7", "cursor:composer-2.5"],
  );

  // spawnSpecAllowed checks exact sub-models across every stock and custom provider.
  assert.equal(spawnSpecAllowed(["claude:claude-opus-5-5"], { provider: "claude", model: "claude-opus-5-5" }), true);
  assert.equal(spawnSpecAllowed(["claude:claude-opus-5-5"], { provider: "claude", model: "claude-haiku-5-5" }), false);
  assert.equal(spawnSpecAllowed(["codex:gpt-5.6-sol"], { provider: "codex", model: "gpt-5.6-sol" }), true);
  assert.equal(spawnSpecAllowed(["codex:gpt-5.6-sol"], { provider: "codex", model: "gpt-5.6-luna" }), false);
  assert.equal(spawnSpecAllowed(["grok:grok-4.7"], { provider: "grok", model: "grok-4.7" }), true);
  assert.equal(spawnSpecAllowed(["grok:grok-4.7"], { provider: "grok", model: "grok-4.6" }), false);
  assert.equal(spawnSpecAllowed(["cursor:composer-2.5"], { provider: "cursor", model: "composer-2.5" }), true);
  assert.equal(spawnSpecAllowed(["cursor:composer-2.5"], { provider: "cursor", model: "cursor-grok-4.6-high" }), false);
  assert.equal(spawnSpecAllowed(["bot:spark:qwen4-35b-a3b"], { provider: "custom", customBotId: "spark", model: "qwen4-35b-a3b" }), true);
  assert.equal(spawnSpecAllowed(["bot:spark:qwen4-35b-a3b"], { provider: "custom", customBotId: "spark", model: "qwen3.8-27b" }), false);

  // filterCatalogBySpawnAllowlist prunes stock provider model lists (and drops non-matching Cursor lanes).
  const stockCatalog: Array<Pick<DeskCallRow, "id" | "provider" | "kind" | "name"> & { model?: string; models?: Array<{ id: string; name: string }> }> = [
    {
      id: "claude",
      provider: "claude",
      kind: "vendor",
      name: "Claude",
      model: "claude-opus-5-5",
      models: [
        { id: "claude-opus-5-5", name: "Opus 5.5" },
        { id: "claude-haiku-5-5", name: "Haiku 5.5" },
      ],
    },
    {
      id: "cursor:cursor-models",
      provider: "cursor",
      kind: "vendor",
      name: "Cursor · Composer",
      model: "composer-2.5",
      models: [{ id: "composer-2.5", name: "Composer 2.5" }],
    },
    {
      id: "cursor:other-models",
      provider: "cursor",
      kind: "vendor",
      name: "Cursor · API",
      model: "grok-4.7-high",
      models: [{ id: "grok-4.7-high", name: "Cursor Grok 4.7" }],
    },
  ];
  const claudeOnly = filterCatalogBySpawnAllowlist(stockCatalog, ["claude:claude-haiku-5-5"]);
  assert.deepEqual(claudeOnly.map((r) => r.id), ["claude"]);
  assert.equal(claudeOnly[0]?.model, "claude-haiku-5-5");
  assert.deepEqual(claudeOnly[0]?.models?.map((m) => m.id), ["claude-haiku-5-5"]);

  const composerOnly = filterCatalogBySpawnAllowlist(stockCatalog, ["cursor:composer-2.5"]);
  assert.deepEqual(composerOnly.map((r) => r.id), ["cursor:cursor-models"]);

  // Intersection handles narrowing whole vendor to a single sub-model.
  assert.deepEqual(intersectSpawnAllowlists(["claude"], ["claude:claude-opus-5-5"]), {
    allowlist: ["claude:claude-opus-5-5"],
  });
  assert.deepEqual(intersectSpawnAllowlists(["claude:claude-opus-5-5"], ["claude:claude-haiku-5-5"]), {
    allowlist: [],
    empty: true,
  });

  // resolveRequestedSpawnAllowlist resolves natural names & explicit <provider>:<model>.
  assert.deepEqual(resolveRequestedSpawnAllowlist({ allowedBots: ["Claude Opus 5.5"] }, fullSettings), {
    allowlist: ["claude:claude-opus-5-5"],
  });
  assert.deepEqual(resolveRequestedSpawnAllowlist({ allowedBots: ["codex:gpt-5.6-luna"] }, fullSettings), {
    allowlist: ["codex:gpt-5.6-luna"],
  });
  assert.deepEqual(resolveRequestedSpawnAllowlist({ allowedBots: ["Sol"] }, fullSettings), {
    allowlist: ["codex:gpt-5.6-sol"],
  });
  assert.deepEqual(resolveRequestedSpawnAllowlist({ allowedBots: ["grok-4.7"] }, fullSettings), {
    allowlist: ["grok:grok-4.7"],
  });
  assert.deepEqual(resolveRequestedSpawnAllowlist({ allowedBots: ["Composer 2.5"] }, fullSettings), {
    allowlist: ["cursor:composer-2.5"],
  });
  assert.deepEqual(resolveRequestedSpawnAllowlist({ allowedBots: ["DeepSeek Flash v4.1"] }, fullSettings), {
    allowlist: ["bot:mm:DeepSeek-Flash"],
  });
  assert.deepEqual(resolveRequestedSpawnAllowlist({ allowedBots: ["qwen4-35b-a3b"], localOnly: true }, fullSettings), {
    allowlist: ["bot:spark:qwen4-35b-a3b"],
  });

  // Picker exposes sub-models on every multi-model vendor while keeping row ids stable.
  const rows = spawnPickerRows(fullSettings);
  assert.deepEqual(rows.map((r) => r.id), ["grok", "claude", "codex", "cursor", "bot:mm", "bot:spark"]);
  assert.ok((rows.find((r) => r.id === "claude")?.models?.length ?? 0) > 1);
  assert.ok((rows.find((r) => r.id === "codex")?.models?.length ?? 0) > 1);
  assert.ok((rows.find((r) => r.id === "grok")?.models?.length ?? 0) > 1);
  assert.ok((rows.find((r) => r.id === "cursor")?.models?.some((m) => m.id === "cursor:composer-2.5")));
  assert.equal(rows.find((r) => r.id === "cursor")?.models?.some((m) => m.model === "auto"), false);

  assert.deepEqual(selectOnlySpawnAllowlistTarget("claude:claude-opus-5-5", rows), ["claude:claude-opus-5-5"]);
  assert.deepEqual(spawnAllowlistNames(["claude:claude-opus-5-5", "codex:gpt-5.6-sol"], fullSettings), [
    "Opus 5.5",
    "GPT-5.6-Sol",
  ]);
  assert.equal(
    toggleSpawnAllowlistTarget(["claude:claude-opus-5-5"], "claude", rows)?.includes("claude"),
    true,
  );
});

test("store custom spawn and prompt guards accept vaulted custom bots via customBotAttached", () => {
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /if \(!customBotAttached\(custom\)\)/);
  assert.match(store, /if \(!customBotAttached\(config\) \|\| !spec\.model\?\.trim\(\)\)/);
  assert.doesNotMatch(store, /!config\.baseUrl\?\.trim\(\) \|\| !config\.apiKey\?\.trim\(\) \|\| !spec\.model\?\.trim\(\)/);
  const main = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  assert.match(main, /if \(!row\?\.baseUrl\?\.trim\(\)\) \{\s*if \(!config\.apiKey\?\.trim\(\)\) config\.apiKey = botApiKey\(bot\);\s*return config;/);
});

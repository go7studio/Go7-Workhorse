import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  collapseCursorCatalog,
  cursorFamilyId,
  cursorOffersFast,
  cursorSlugForEffort,
  familyDisplayName,
  isCursorAutoModel,
  parseCursorModelsOutput,
  parseCursorVariant,
  reconcileCursorModels,
  resetCursorBases,
  CURSOR_DEFAULT_WINDOW,
} from "../src/lib/cursor-catalog";
import { cursorWatchLane } from "../src/lib/cursor-lane";
import { resolveCursorModel } from "../electron/cursor-launch";
import { applyVendorCatalog, contextWindowFor, contextWindowsFor, modelsFor, modelsForPicker, MODEL_CATALOG, resetVendorCatalog } from "../src/lib/models";
import {
  chooseRoutingDecision,
  rankRoutingCandidates,
  routingCandidatesForDesk,
  routingProfileForModel,
  type RoutingCandidate,
} from "../src/lib/routing";
import { normalizeSettings } from "../src/lib/settings";
import type { RoutingSettings } from "../src/lib/types";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURE = readFileSync(path.join(ROOT, "test", "fixtures", "cursor-agent-models.txt"), "utf8");

afterEach(() => {
  resetCursorBases();
  resetVendorCatalog();
});

const routingSettings: RoutingSettings = {
  enabled: true,
  capacityAware: true,
  preferExcess: true,
  allowLocal: true,
  reservePercent: 15,
};

function fixtureRows() {
  return parseCursorModelsOutput(FIXTURE);
}

function fixtureBases() {
  return collapseCursorCatalog(fixtureRows());
}

function cursorCandidate(
  model: string,
  laneUsed: { composer: number; api: number },
): RoutingCandidate {
  const lane = cursorWatchLane(model);
  const used = lane === "cursor:cursor-models" ? laneUsed.composer : laneUsed.api;
  return {
    provider: "cursor",
    model,
    label: model,
    connected: true,
    profile: routingProfileForModel("cursor", model),
    capacity: {
      usedPercent: used,
      period: "monthly",
      resetsAt: "2026-09-18T00:00:00.000Z",
    },
  };
}

function candidatesFromBases(
  bases: ReturnType<typeof fixtureBases>,
  laneUsed: { composer: number; api: number },
): RoutingCandidate[] {
  return bases.map((row) => cursorCandidate(row.id, laneUsed));
}

test("the checked-in cursor-agent models fixture parses as identity, 212 ids, 200k unless a row reports a window", () => {
  const parsed = fixtureRows();
  assert.equal(parsed.length, 212);
  const millionName = parsed.find((row) => /1M/i.test(row.name));
  assert.ok(millionName, "fixture still has a display name that says 1M");
  assert.equal(millionName?.contextWindow, CURSOR_DEFAULT_WINDOW);
  assert.ok(parsed.every((row) => row.contextWindow === CURSOR_DEFAULT_WINDOW));
  const opus = parseCursorVariant("claude-opus-5-thinking-high-fast", "Claude Opus 5 1M Thinking Fast");
  assert.equal(opus.family, "claude-opus-5");
  assert.equal(opus.effort, "high");
  assert.equal(opus.fast, true);
  assert.equal(opus.thinking, true);
  assert.equal(opus.contextWindow, CURSOR_DEFAULT_WINDOW);
  assert.match(opus.name, /Claude Opus 5/);
  assert.doesNotMatch(opus.name, /1M/);
});

test("a reasoning variant of none is an effort, not part of the model's name", () => {
  // Cursor lists the no-reasoning variant first for several families, so the
  // family base took its name and the desk read "GPT-5.5 None".
  assert.equal(familyDisplayName("GPT-5.5 None", "gpt-5.5"), "GPT-5.5");
  assert.equal(familyDisplayName("GPT-5.6 Terra None", "gpt-5.6-terra"), "GPT-5.6 Terra");
  assert.equal(familyDisplayName("GPT-5.4 Mini None", "gpt-5.4-mini"), "GPT-5.4 Mini");
  assert.equal(parseCursorVariant("gpt-5.5-none", "GPT-5.5 1M None").name, "GPT-5.5");
  assert.equal(parseCursorVariant("gpt-5.5-none", "GPT-5.5 1M None").effort, "none");

  const listed = fixtureRows();
  assert.ok(
    listed.some((row) => /\bNone\b/i.test(row.name)),
    "fixture still lists a name that carries the word None",
  );
  assert.ok(
    listed.some((row) => /\bMinimal\b/i.test(row.name)),
    "fixture still lists a name that carries the word Minimal",
  );
  const bases = fixtureBases();
  const stray = bases.filter((row) => /\b(?:None|Minimal)\b/i.test(row.name));
  assert.deepEqual(stray, [], `family names must not carry a reasoning variant: ${stray.map((row) => row.name).join(", ")}`);
  assert.equal(bases.find((row) => row.id === "gpt-5.5")?.name, "GPT-5.5");
  assert.equal(bases.find((row) => row.id === "gpt-5.4-mini")?.name, "GPT-5.4 Mini");
  assert.equal(bases.find((row) => row.id === "gemini-3.6-flash")?.name, "Gemini 3.6 Flash");
});

test("collapse yields family bases with effort and fast as fields, not extra rows", () => {
  const parsed = fixtureRows();
  const bases = collapseCursorCatalog(parsed);
  assert.ok(bases.length < parsed.length, `bases ${bases.length} should be under 204`);
  assert.ok(bases.length !== 204);
  assert.equal(bases.length, 34, `bases ${bases.length} should be the fixture's family count`);
  const composer = bases.find((row) => row.id === "composer-2.5");
  assert.ok(composer);
  assert.ok(composer?.aliases?.includes("composer-2.5-fast"));
  const grok = bases.find((row) => row.id === "cursor-grok-4.6");
  assert.ok(grok);
  assert.ok(grok?.aliases?.includes("cursor-grok-4.6-high"));
  assert.equal(cursorFamilyId("cursor-grok-4.6-high-fast"), "cursor-grok-4.6");
  assert.equal(cursorFamilyId("gpt-5.3-codex-low-fast"), "gpt-5.3-codex");
  const grok47 = bases.find((row) => row.id === "grok-4.7");
  assert.equal(grok47?.contextWindow, 500_000);
  assert.deepEqual(grok47?.contextWindows, [256_000, 500_000]);
  for (const row of bases) {
    if (row.id === "grok-4.7") continue;
    assert.equal(row.contextWindow, CURSOR_DEFAULT_WINDOW);
    assert.equal(row.contextWindows, undefined);
  }
});

test("Cursor Grok 4.7 starts at 500k and can drop to 256k, and fast is a field on the families that list it", () => {
  assert.deepEqual(contextWindowsFor("cursor", "grok-4.7"), [256_000, 500_000]);
  assert.equal(contextWindowFor("cursor", "grok-4.7"), 500_000);
  assert.equal(contextWindowFor("cursor", "grok-4.7", undefined, undefined, 256_000), 256_000);
  assert.equal(contextWindowFor("cursor", "grok-4.7", undefined, undefined, 200_000), 500_000);
  assert.deepEqual(contextWindowsFor("cursor", "composer-2.5"), []);
  assert.equal(cursorOffersFast("grok-4.7"), true);
  assert.equal(cursorOffersFast("composer-2.5"), true);
  assert.equal(cursorOffersFast("auto"), false);
  const bases = fixtureBases();
  assert.equal(cursorOffersFast("cursor-grok-4.6", bases), true);
  assert.equal(
    cursorOffersFast("gpt-5.5", bases),
    bases.some((row) => row.id === "gpt-5.5" && row.aliases?.some((id) => id.endsWith("-fast"))),
  );
});

test("live overlay keeps families beyond the stock four; empty live still falls back to stock", () => {
  const live = reconcileCursorModels(fixtureRows(), MODEL_CATALOG.cursor);
  const ids = live.map((row) => row.id);
  assert.ok(ids.includes("composer-2.5"));
  assert.ok(ids.includes("auto"));
  assert.ok(ids.includes("grok-4.7"));
  assert.ok(ids.includes("cursor-grok-4.6"));
  assert.ok(ids.includes("cursor-grok-4.5"));
  assert.ok(ids.includes("claude-opus-5"));
  assert.ok(ids.includes("gpt-5.6-sol"));
  assert.ok(ids.includes("gemini-3.7-flash"));
  assert.ok(ids.includes("kimi-k3"));
  assert.ok(ids.includes("glm-5.2"));
  assert.ok(live.length > 4, "stock four is not a delete-filter");
  const empty = reconcileCursorModels([], MODEL_CATALOG.cursor);
  assert.deepEqual(
    empty.map((row) => row.id).sort(),
    ["auto", "composer-2.5", "cursor-grok-4.5", "cursor-grok-4.6", "grok-4.7"].sort(),
  );
});

test("family profiles fill Composer, Auto, Gemini, Kimi, GLM, GPT-5.x on the 1-10 scale", () => {
  const triple = (model: string) => {
    const profile = routingProfileForModel("cursor", model);
    return [profile.intelligence, profile.speed, profile.cost] as const;
  };
  assert.deepEqual(triple("claude-opus-5"), [10, 3, 4]);
  assert.deepEqual(triple("claude-fable-5"), [10, 2, 5]);
  assert.deepEqual(triple("gpt-5.6-sol"), [10, 2, 5]);
  assert.deepEqual(triple("grok-4.7"), [10, 2, 5]);
  assert.deepEqual(triple("cursor-grok-4.6"), [10, 2, 5]);
  assert.deepEqual(triple("claude-sonnet-5"), [9, 3, 4]);
  assert.deepEqual(triple("gpt-5.6-terra"), [8, 4, 3]);
  assert.deepEqual(triple("cursor-grok-4.5"), [8, 4, 3]);
  assert.deepEqual(triple("claude-haiku-4-5"), [5, 5, 1]);
  assert.deepEqual(triple("gpt-5.6-luna"), [5, 5, 1]);
  assert.deepEqual(triple("gpt-5.4-mini"), [5, 5, 1]);
  assert.deepEqual(triple("gpt-5-mini"), [5, 5, 1]);
  assert.deepEqual(triple("gemini-3.7-flash"), [5, 5, 2]);
  assert.deepEqual(triple("gemini-3.1-pro"), [8, 4, 3], "a pro Gemini is not a flash");
  assert.deepEqual(triple("composer-2.5"), [8, 4, 2]);
  // One family table serves every vendor, so a Kimi on a Cursor seat is rated
  // the same 8 as a Kimi on a custom bot.
  assert.deepEqual(triple("kimi-k3"), [8, 3, 2]);
  assert.deepEqual(triple("glm-5.2"), [8, 3, 2]);
  assert.deepEqual(triple("gpt-5.5"), [8, 4, 3]);
  assert.deepEqual(triple("gpt-5.4"), [8, 4, 3]);
  assert.deepEqual(triple("gpt-5.3-codex"), [7, 4, 3]);
  assert.deepEqual(triple("gpt-5.4-mini"), [5, 5, 1], "mini stays light and is not smashed into GPT-5.4");
});

test("Composer-family and API-family Cursor rows still map to two leftover rings", () => {
  assert.equal(cursorWatchLane("composer-2.5"), "cursor:cursor-models");
  assert.equal(cursorWatchLane("grok-4.7"), "cursor:cursor-models");
  assert.equal(cursorWatchLane("cursor-grok-4.6"), "cursor:cursor-models");
  assert.equal(cursorWatchLane("claude-opus-5"), "cursor:other-models");
  assert.equal(cursorWatchLane("gpt-5.6-sol"), "cursor:other-models");
  assert.equal(cursorWatchLane("auto"), "cursor:other-models");
  assert.equal(cursorWatchLane("gemini-3.7-flash"), "cursor:other-models");
});

test("Auto ranks collapsed bases, not 204 spellings; Quick/Balanced/Deep are stable; leftover moves Balanced", () => {
  const bases = fixtureBases();
  assert.ok(bases.length < 204);
  const even = { composer: 20, api: 20 };
  const rows = candidatesFromBases(bases, even);
  assert.equal(rows.length, bases.length);
  const pick = (tier: "quick" | "balanced" | "deep") =>
    chooseRoutingDecision(rows, { prompt: "task", tier, now: Date.parse("2026-08-19T00:00:00Z") }, routingSettings);
  const first = { quick: pick("quick")?.model, balanced: pick("balanced")?.model, deep: pick("deep")?.model };
  const second = { quick: pick("quick")?.model, balanced: pick("balanced")?.model, deep: pick("deep")?.model };
  assert.deepEqual(second, first);
  assert.ok(first.quick && first.balanced && first.deep);
  const deepProfile = routingProfileForModel("cursor", first.deep!);
  assert.equal(deepProfile.intelligence, 10);

  const winnerLane = cursorWatchLane(first.balanced!);
  const loaded =
    winnerLane === "cursor:cursor-models" ? { composer: 92, api: 12 } : { composer: 12, api: 92 };
  const moved = chooseRoutingDecision(
    candidatesFromBases(bases, loaded),
    { prompt: "task", tier: "balanced", now: Date.parse("2026-08-19T00:00:00Z") },
    routingSettings,
  );
  assert.ok(moved?.model);
  assert.notEqual(moved?.model, first.balanced);

  const off = chooseRoutingDecision(
    candidatesFromBases(bases, loaded),
    { prompt: "task", tier: "balanced", now: Date.parse("2026-08-19T00:00:00Z") },
    { ...routingSettings, capacityAware: false },
  );
  const on = chooseRoutingDecision(
    candidatesFromBases(bases, loaded),
    { prompt: "task", tier: "balanced", now: Date.parse("2026-08-19T00:00:00Z") },
    routingSettings,
  );
  assert.notEqual(on?.model, off?.model, "leftover on must be able to move Balanced vs leftover off");

  const ranked = rankRoutingCandidates(rows, { prompt: "task", tier: "deep", now: Date.parse("2026-08-19T00:00:00Z") }, routingSettings);
  assert.equal(ranked.length, bases.length - 1, "the retired Opus 5 family stays out of Auto");
  assert.ok(!ranked.some((row) => /-fast$/.test(row.model) || /-(low|high|xhigh|max)$/.test(row.model)));

  const slug = cursorSlugForEffort(first.deep!, pick("deep")?.effort ?? "high", { rows: bases });
  assert.equal(cursorFamilyId(slug), first.deep);
});

test("chat picker is a short subset of the same catalog Auto ranks", () => {
  const live = reconcileCursorModels(fixtureRows(), MODEL_CATALOG.cursor);
  applyVendorCatalog({ cursor: live });
  const ranked = modelsFor("cursor");
  const chips = modelsForPicker("cursor");
  assert.ok(ranked.length > 4);
  assert.ok(chips.length <= 5);
  assert.ok(chips.length > 0);
  for (const chip of chips) {
    assert.ok(
      ranked.some((row) => row.id === chip.id),
      `picker chip ${chip.id} must be a catalog row`,
    );
  }
  assert.ok(chips.some((row) => row.id === "composer-2.5"));
  assert.ok(chips.some((row) => row.id === "auto"));
});

test("collapsing the 204-id fixture cuts the ranking job to one row per family", () => {
  const rawRows = fixtureRows();
  assert.equal(rawRows.length, 212);
  const bases = collapseCursorCatalog(rawRows);
  assert.ok(bases.length < 212);
  assert.equal(bases.length, 34);

  const desk = normalizeSettings({ llms: { cursor: { connected: true } } });
  applyVendorCatalog({ cursor: rawRows });
  const rawPool = routingCandidatesForDesk(desk);
  assert.equal(rawPool.some((row) => isCursorAutoModel(row.model)), false);
  assert.ok(rawPool.length > 100, `uncollapsed desk pool ${rawPool.length}`);

  applyVendorCatalog({ cursor: bases });
  const collapsedPool = routingCandidatesForDesk(desk);
  assert.equal(collapsedPool.some((row) => isCursorAutoModel(row.model)), false);
  assert.ok(collapsedPool.length < 204);
  assert.ok(collapsedPool.length < rawPool.length);
  assert.equal(collapsedPool.length, bases.filter((row) => !isCursorAutoModel(row.id)).length);

  const request = { prompt: "Implement this form", tier: "balanced" as const, now: Date.parse("2026-08-19T00:00:00Z") };
  const collapsedPick = chooseRoutingDecision(collapsedPool, request, routingSettings);
  assert.ok(collapsedPick);
  assert.equal(isCursorAutoModel(collapsedPick.model), false);
  const rawPick = chooseRoutingDecision(rawPool, request, routingSettings);
  assert.ok(rawPick);
  assert.equal(isCursorAutoModel(rawPick.model), false);

  // The size of the ranking job is what this guards, so count it rather than
  // time it. rankRoutingCandidates pushes exactly one row per candidate it
  // scores, so the length of its result is its loop's trip count — the work
  // itself, not a proxy for it, and nothing a stolen scheduler slice can move.
  // docs/PERFORMANCE.md asks for a tripwire on a complexity class; the class
  // here is "the desk ranks one row per family, not one per effort variant".
  // The old assertion compared a ~0.8 ms measurement to a ~7 ms one with no
  // slack and failed at 25.6 ms on a loaded runner, blocking PRs that had
  // changed nothing about this path.
  const rankOnce = (candidates: typeof rawPool) => rankRoutingCandidates(candidates, request, routingSettings);
  const rawRanked = rankOnce(rawPool);
  const collapsedRanked = rankOnce(collapsedPool);
  assert.equal(rawRanked.length, rawPool.length - 8, "the fixture's eight retired Opus 5 variants are not scored");
  assert.equal(collapsedRanked.length, collapsedPool.length - 1, "the retired Opus 5 family is not scored");
  assert.ok(
    collapsedRanked.length * 3 <= rawRanked.length,
    `collapsing must cut the ranking job by at least two thirds: ${collapsedRanked.length} scored rows against ${rawRanked.length}`,
  );
  // And the job is linear in the pool: the same pool listed twice costs twice,
  // not four times. A cross product would fail here and pass every duration
  // budget on a fast enough machine.
  assert.equal(rankOnce([...collapsedPool, ...collapsedPool]).length, collapsedRanked.length * 2);
});

test("desk Auto and spawn score modelsFor; compiler pick is documented as a separate ephemeral scorer", () => {
  const routing = readFileSync(path.join(ROOT, "src", "lib", "routing.ts"), "utf8");
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  const setup = readFileSync(path.join(ROOT, "src", "ui", "SessionSetup.tsx"), "utf8");
  const compiler = readFileSync(path.join(ROOT, "src", "lib", "learning-policy.ts"), "utf8");
  const settings = readFileSync(path.join(ROOT, "src", "ui", "Settings.tsx"), "utf8");
  const welcome = readFileSync(path.join(ROOT, "src", "ui", "Welcome.tsx"), "utf8");
  assert.match(routing, /for \(const model of modelsFor\(provider\)\)/);
  assert.match(store, /routingCandidatesForDesk/);
  assert.match(store, /chooseRoutingDecision/);
  assert.match(setup, /modelsForPicker\(session\.provider\)/);
  assert.match(compiler, /Ephemeral compiler pick for Learning, not desk Auto/);
  assert.match(compiler, /rankRoutingCandidates/);
  assert.doesNotMatch(settings, /id: "models"/);
  assert.doesNotMatch(welcome, /brain picker|pick a model before/i);
});

// A Cursor launch may only ever name a slug the CLI actually listed. The family
// id (`cursor-grok-4.6`) is ours, not Cursor's: the CLI offers
// `cursor-grok-4.6-high` and exits 1 on the bare family with
// "Cannot use this model". Regression for the desk that launched
// `--model cursor-grok-4.6` straight into that error.
const LAUNCH_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

test("collapse never offers a family id Cursor did not list as a launch slug", () => {
  const bases = fixtureBases();
  const listed = new Set(fixtureRows().map((row) => row.id));
  const grok = bases.find((row) => row.id === "cursor-grok-4.6");
  assert.ok(grok, "fixture still collapses a cursor-grok-4.6 family");
  assert.equal(listed.has("cursor-grok-4.6"), false, "fixture still has no bare family slug");
  assert.equal(grok.launchIds?.includes("cursor-grok-4.6"), false);
  assert.ok(grok.launchIds?.includes("cursor-grok-4.6-medium"));
  for (const row of bases) {
    for (const id of row.launchIds ?? []) {
      assert.ok(listed.has(id), `${row.id} offers ${id}, which the CLI never listed`);
    }
  }
});

test("fast mode launches the fast slug the CLI listed", () => {
  const rows = fixtureRows();
  const listed = new Set(rows.map((row) => row.id));
  reconcileCursorModels(rows, MODEL_CATALOG.cursor);
  assert.equal(resolveCursorModel("grok-4.7", "high", { fast: true }), "grok-4.7-high-fast");
  assert.equal(resolveCursorModel("composer-2.5", "medium", { fast: true }), "composer-2.5-fast");
  assert.equal(resolveCursorModel("cursor-grok-4.6", "high", { fast: true }), "cursor-grok-4.6-high-fast");
  assert.ok(listed.has(resolveCursorModel("grok-4.7", "high", { fast: true })));
  assert.equal(resolveCursorModel("grok-4.7", "high", { fast: false }), "grok-4.7-high");
});

test("every family at every effort launches a slug the live CLI listed", () => {
  const rows = fixtureRows();
  const listed = new Set(rows.map((row) => row.id));
  reconcileCursorModels(rows, MODEL_CATALOG.cursor);
  const families = [...new Set(rows.map((row) => cursorFamilyId(row.id)))];
  assert.ok(families.length >= 30, "fixture still covers the full family spread");
  for (const family of families) {
    for (const effort of LAUNCH_EFFORTS) {
      const slug = resolveCursorModel(family, effort);
      assert.ok(listed.has(slug), `${family} at ${effort} resolved to ${slug}, which Cursor rejects`);
    }
  }
});

test("a cold desk on the stock fallback still launches a slug Cursor accepts", () => {
  const listed = new Set(fixtureRows().map((row) => row.id));
  // `cursor-agent models` unread or timed out: reconcile falls back to stock.
  reconcileCursorModels([], MODEL_CATALOG.cursor);
  for (const family of ["composer-2.5", "auto", "grok-4.7", "cursor-grok-4.6", "cursor-grok-4.5"]) {
    for (const effort of LAUNCH_EFFORTS) {
      const slug = resolveCursorModel(family, effort);
      assert.ok(listed.has(slug), `${family} at ${effort} resolved to ${slug}, which Cursor rejects`);
    }
  }
  assert.equal(resolveCursorModel("grok-4.7", "high"), "grok-4.7-high");
  assert.equal(resolveCursorModel("cursor-grok-4.6", "medium"), "cursor-grok-4.6-high");
});

test("an unread catalog still resolves the picker families to real slugs", () => {
  const listed = new Set(fixtureRows().map((row) => row.id));
  resetCursorBases();
  for (const family of ["composer-2.5", "auto", "grok-4.7", "cursor-grok-4.6", "cursor-grok-4.5"]) {
    const slug = resolveCursorModel(family, "medium");
    assert.ok(listed.has(slug), `${family} resolved to ${slug}, which Cursor rejects`);
  }
});

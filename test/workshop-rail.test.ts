import { deskCss } from "./desk-css";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  WORKSHOP_UNKNOWN,
  parseWorkshopPack,
  paintValue,
  pickCase,
  resolveBinding,
  type Card,
  type PackDocuments,
  type PackView,
  type Value,
  type Widget,
} from "../src/lib/workshop-pack";
import { PaintCard, PaintWidget } from "../src/ui/workshop-paint";
import { BROWSER_PANE, evenPaneWidth } from "../src/lib/pane";
import { activityHeaderLit, finishActivityHeaderClose, pressActivityHeader, renderActivityHeaderFace } from "../src/ui/ActivityPanel";
import { browserDebugSnap, browserHeaderClass, browserHeaderPressed, closeBrowser, closeBrowserPage, closeBrowserPages, middleButtonClosesTab, openBrowserPage, openNewBrowserTab, pressHeaderBrowser, selectBrowserPage } from "../src/ui/pane-browser";
import { WorkshopRail } from "../src/ui/WorkshopRail";
import { clipLog, feedAge, feedTone, flagWords, joinParts, primaryStatus, probeRows } from "../src/ui/workshop-live";

const ROOT = path.resolve(import.meta.dirname, "..");
const FIXTURE = path.join(ROOT, "test", "fixtures", "workshop", "sample-box", "pack.json");
/** The DGX pack lives in its own repo beside this one; the walk skips when that checkout is absent. */
const DGX = path.resolve(ROOT, "..", "workshop-pack-dgx-spark", "packs");

const NOW = Date.parse("2026-09-04T14:00:00.000Z");
const AS_OF = new Date(NOW - 19_000).toISOString();

function loadPack(file: string) {
  const parsed = parseWorkshopPack(JSON.parse(readFileSync(file, "utf8")));
  assert.ok(parsed.ok, parsed.ok ? "" : parsed.reason);
  return parsed.pack;
}

/** Documents shaped like the collector's feed plus the host's probe, status, and desk rows. */
function soakDocuments(): PackDocuments {
  return {
    feed: {
      schema: "go7-workshop-feed/v0",
      asOf: AS_OF,
      gpuUtilPercent: 96,
      powerWatts: 65.73,
      oneWriter: true,
      latestJson: "/home/go7-dgx-spark/workloads/llm/checkpoints/base/shared_v3/latest.json",
      exclusiveSidecar: { probeUnit: "active", qwenParked: true },
      job: {
        lease: { kind: "pretrain", pid: 280131, yaml: "configs/mb64_probe_v1.yaml", startedUtc: "2026-09-02 17:47Z" },
        live: { step: 84960, tokensSeen: 2_087_976_960, trainLoss: 2.555, last8TokS: 13653.3, logAsOf: AS_OF },
        durable: {
          step: 80000, tokPerParam: 3.93, targetTokens: 2_500_000_000, targetTokPerParam: 5, tokensPerStep: 24576, paramCount: 500_000_000,
          jobComplete: false, undertrainedFlag: true, runName: "shared_v40_v9_500m_bf16_mb64_probe_v1", savedAt: "2026-09-04T10:56:00.000Z",
        },
        derived: { tokPerParam: 4.176, targetTokPerParam: 5, pct: 83.5, remainTokens: 412_023_040, hoursToFloor: 8.383, secPerIt: 1.8, stepsAhead: 4960 },
        flags: ["gpu-idle"],
        gpuName: "NVIDIA GB10",
      },
      jobLogTail: "step 1\nstep 2\nstep 3",
      // sample-box fields
      loadPercent: 41,
      watts: 220.4,
      unitName: "ACME Box",
      flags: ["idle"],
      logTail: "a\nb",
    },
    infer: {
      healthz: { status: "ok" },
      readyz: { status: "down", detail: "http-502" },
      models: { status: "down", detail: "http-502" },
    },
    status: { feed: { present: true, asOf: AS_OF, fetchedAt: AS_OF }, infer: { present: true } },
    desk: { host: { label: "Spark", emptyCapabilities: false }, pack: { name: "Box monitor" } },
  };
}

const EMPTY: PackDocuments = { status: { feed: { present: false } } };

function render(node: Parameters<typeof renderToStaticMarkup>[0]): string {
  return renderToStaticMarkup(node);
}

function paint(widget: Widget, documents: PackDocuments, variant: "strip" | "card" = "card"): string {
  return render(createElement(PaintWidget, { widget, documents, now: NOW, variant }));
}

function paintCard(card: Card, documents: PackDocuments): string {
  return render(createElement(PaintCard, { card, documents, now: NOW }));
}

/** Resolve every binding a widget names; a pure walk that mirrors what the renderer touches. */
function walk(widget: Widget, documents: PackDocuments): void {
  const value = (spec: Value | Partial<Value> | undefined) => {
    if (!spec) return;
    if ("value" in spec) return;
    if (typeof (spec as { of?: unknown }).of === "string") paintValue(spec as Value, documents, NOW);
  };
  switch (widget.w) {
    case "ring": resolveBinding(widget.of, documents); break;
    case "bar": resolveBinding(widget.num, documents); resolveBinding(widget.den, documents); break;
    case "text": value(widget); value(widget.title); break;
    case "kv": widget.parts?.forEach(value); value(widget); value(widget.title); break;
    case "pair": value(widget.a); value(widget.a.sub); value(widget.b); value(widget.b.sub); break;
    case "meta": widget.parts.forEach(value); value(widget.title); break;
    case "note": break;
    case "chips": resolveBinding(widget.of, documents); break;
    case "probes": probeRows((documents as Record<string, unknown>)[widget.of]); break;
    case "flags": flagWords(resolveBinding(widget.of, documents), widget.words); break;
    case "log": clipLog(resolveBinding(widget.of, documents), widget.lines); break;
    case "hbox": widget.children.forEach((child) => walk(child, documents)); break;
    case "switch": {
      const chosen = pickCase(widget, documents);
      if (chosen) walk(chosen, documents);
      break;
    }
  }
}

function packFiles(): string[] {
  const files = [FIXTURE];
  for (const id of ["box-monitor", "job-log"]) {
    const file = path.join(DGX, id, "pack.json");
    if (existsSync(file)) files.push(file);
  }
  return files;
}

test("every widget in the fixture and DGX packs resolves and paints against soak and empty documents", () => {
  for (const file of packFiles()) {
    const pack = loadPack(file);
    for (const documents of [soakDocuments(), EMPTY]) {
      for (const widget of pack.strip) {
        assert.doesNotThrow(() => walk(widget, documents), `${pack.id} strip`);
        assert.doesNotThrow(() => paint(widget, documents, "strip"), `${pack.id} strip paint`);
      }
      for (const card of pack.cards) {
        if (card.aside) assert.doesNotThrow(() => walk(card.aside!, documents), `${pack.id} ${card.title} aside`);
        for (const row of card.rows) assert.doesNotThrow(() => walk(row, documents), `${pack.id} ${card.title}`);
        const html = paintCard(card, documents);
        assert.match(html, /class="workshop-card"/);
        assert.match(html, new RegExp(`section-label">${card.title}`), `${pack.id} ${card.title} heading`);
      }
    }
  }
});

test("the DGX box-monitor cards paint the soak values the rail shows today", (t) => {
  const file = path.join(DGX, "box-monitor", "pack.json");
  if (!existsSync(file)) return t.skip("workshop-pack-dgx-spark checkout not beside this repo");
  const pack = loadPack(file);
  const documents = soakDocuments();
  const byTitle = (title: string) => paintCard(pack.cards.find((card) => card.title === title)!, documents);

  const box = byTitle("Box");
  assert.match(box, /class="workshop-box"/);
  assert.match(box, /aria-label="96%"/);
  assert.match(box, /66 W/);
  assert.match(box, /workshop-dot-ok/);
  assert.match(box, />GB10</);

  const models = byTitle("Models");
  assert.match(models, /section-label">Models</);
  assert.doesNotMatch(models, /Models · /);
  assert.match(models, /workshop-chip-mute[^>]*>train exclusive</);
  assert.match(models, /infer down \/ train exclusive · http-502/);
  // Collapsed strip keeps the short exclusive line; detail stays on the Models card.
  const exclusive = pack.strip.find((w) => w.w === "switch")!;
  const stripExclusive = paint(exclusive, documents, "strip");
  assert.match(stripExclusive, /workshop-rail-models[^>]*>infer down \/ train exclusive</);
  assert.doesNotMatch(stripExclusive, /http-502/);

  const infer = byTitle("Infer");
  assert.match(infer, /healthz · up.*readyz · down.*v1\/models · down/s);
  assert.match(infer, /row-meta">readyz · http-502/);

  const router = byTitle("Router");
  assert.match(router, /nvidia-spark-train-infer/);
  assert.match(router, />active</);
  assert.match(router, />parked</);
  assert.match(router, /workshop-law">labels only, never route\/lease\/start\/stop/);

  const job = byTitle("Job");
  assert.match(job, /Job · <span class="workshop-label-name">Bloom soak<\/span>/);
  assert.match(job, /mb64_probe_v1\.yaml · pretrain · pid 280131 · 44 h/);
  assert.match(job, /width:83\.5\d*%/);
  assert.match(job, />83\.5%</);
  assert.match(job, />4\.18<.*\/ 5\.0 tok\/param/s);
  assert.match(job, />2\.09B<.*\/ 2\.50B tokens/s);
  assert.match(job, />84,960 · loss 2\.56</);
  assert.match(job, />80,000 · 3\.93 tpp · \d\d:\d\d</);
  assert.match(job, />13,653 tok\/s · 1\.8 s\/it</);
  assert.match(job, />8\.4 h</);
  assert.match(job, />running \(one writer\)</);
  assert.match(job, />undertrained</);
  assert.match(job, />latest\.json</);
  assert.match(job, /workshop-chip-warn[^>]*>gpu idle</);

  const feed = byTitle("Feed");
  assert.match(feed, /present · 19s ago/);
});

test("a pack whose sources are absent paints every slot as a dash and keeps the card", (t) => {
  const file = path.join(DGX, "box-monitor", "pack.json");
  if (!existsSync(file)) return t.skip("workshop-pack-dgx-spark checkout not beside this repo");
  const pack = loadPack(file);
  const job = paintCard(pack.cards.find((card) => card.title === "Job")!, EMPTY);
  assert.match(job, /section-label">Job</);
  assert.doesNotMatch(job, /Bloom soak/);
  assert.match(job, /workshop-bar is-unknown/);
  const dashes = job.split(WORKSHOP_UNKNOWN).length - 1;
  assert.ok(dashes >= 10, `expected a dash per slot, saw ${dashes}`);
  const feed = paintCard(pack.cards.find((card) => card.title === "Feed")!, EMPTY);
  assert.match(feed, /Feed not present\. Every meter is —\. This desk does not remote-install\./);
  const infer = paintCard(pack.cards.find((card) => card.title === "Infer")!, EMPTY);
  assert.match(infer, /healthz · —.*readyz · —.*v1\/models · —/s);
});

test("kv parts join the known parts with a dot and collapse to one dash when all are unknown", () => {
  const documents: PackDocuments = { feed: { a: 1, b: "two" } };
  assert.equal(joinParts([{ of: "feed:/a", fmt: "int" }, { of: "feed:/b" }], documents, NOW), "1 · two");
  assert.equal(joinParts([{ of: "feed:/a", fmt: "int" }, { of: "feed:/missing" }], documents, NOW), "1");
  assert.equal(joinParts([{ of: "feed:/missing" }, { of: "feed:/gone", fmt: "clock" }], documents, NOW), WORKSHOP_UNKNOWN);
  const html = paint({ w: "kv", label: "Live", parts: [{ of: "feed:/a", fmt: "int" }, { of: "feed:/missing", prefix: "loss " }] }, documents);
  assert.match(html, /<span>Live<\/span><strong>1<\/strong>/);
});

test("probes paint healthz, readyz, v1/models in that order with the first detail under them", () => {
  const rows = probeRows({ models: { status: "down", detail: "http-502" }, healthz: { status: "ok" }, readyz: { status: "unauthorized", detail: "http-401" } });
  assert.deepEqual(rows.map((row) => row.label), ["healthz", "readyz", "v1/models"]);
  assert.deepEqual(rows.map((row) => row.status), ["up", "unauthorized", "down"]);
  assert.deepEqual(rows.map((row) => row.tone), ["ok", "warn", "mute"]);
  assert.deepEqual(probeRows(undefined).map((row) => `${row.label} · ${row.status}`), ["healthz · —", "readyz · —", "v1/models · —"]);
  const html = paint({ w: "probes", of: "infer" }, { infer: { healthz: { status: "ok" }, readyz: { status: "down", detail: "http-502" }, models: { status: "down", detail: "http-503" } } });
  assert.match(html, /row-meta">readyz · http-502</);
  assert.doesNotMatch(html, /http-503</);
});

test("log clips to the last N lines and paints a dash when the tail is missing", () => {
  assert.equal(clipLog("a\nb\nc\nd\n", 2), "c\nd");
  assert.equal(clipLog("a\r\nb\r\nc", 5), "a\nb\nc");
  assert.equal(clipLog(undefined, 3), WORKSHOP_UNKNOWN);
  assert.equal(clipLog("   ", 3), WORKSHOP_UNKNOWN);
  const html = paint({ w: "log", of: "feed:/tail", lines: 2 }, { feed: { tail: "one\ntwo\nthree" } });
  assert.match(html, /<pre class="workshop-log">two\nthree<\/pre>/);
  assert.doesNotMatch(html, />one\n/);
});

test("flags map through the pack's words; the strip says one flag or a count", () => {
  const words = { "gpu-idle": "gpu idle", "two-trainers": "two trainers" };
  assert.deepEqual(flagWords(["gpu-idle", "mystery"], words), ["gpu idle", "mystery"]);
  assert.deepEqual(flagWords("gpu-idle", words), []);
  const documents: PackDocuments = { feed: { flags: ["gpu-idle", "two-trainers"] } };
  const card = paint({ w: "flags", of: "feed:/flags", words }, documents);
  assert.match(card, /workshop-chip-warn[^>]*>gpu idle<.*workshop-chip-warn[^>]*>two trainers</s);
  const strip = paint({ w: "flags", of: "feed:/flags", words }, documents, "strip");
  assert.match(strip, /workshop-tone-warn.*2 flags/s);
  assert.equal(paint({ w: "flags", of: "feed:/flags", words }, { feed: { flags: [] } }), "");
});

test("switch paints the chosen branch or nothing; a card title grows a name only when it resolves", () => {
  const widget: Widget = {
    w: "switch",
    cases: [{ when: "feed:/done", is: true, paint: { w: "text", value: "complete" } }],
    else: { w: "text", value: "open" },
  };
  assert.match(paint(widget, { feed: { done: true } }), />complete</);
  assert.match(paint(widget, { feed: { done: false } }), />open</);
  assert.equal(paint({ w: "switch", cases: [{ when: "feed:/x", has: true, paint: { w: "note", value: "x" } }] }, {}), "");
  const card: Card = { title: "Models", name: { of: "infer:/models/count", fmt: "int" }, rows: [{ w: "note", value: "n" }] };
  assert.match(paintCard(card, { infer: { models: { count: 2 } } }), /Models · <span class="workshop-label-name">2</);
  assert.match(paintCard(card, {}), /section-label">Models<\/div>/);
});

test("primaryStatus reads the first json source's status row; the feed chip tones from it", () => {
  const view: PackView = {
    id: "p", name: "P", version: "1.0.0", contract: 1, description: "", on: true, strip: [], cards: [],
    primarySource: "feed",
    documents: { status: { feed: { present: true, asOf: AS_OF }, infer: { present: false } } },
  };
  assert.deepEqual(primaryStatus(view), { present: true, asOf: AS_OF });
  assert.equal(primaryStatus({ ...view, primarySource: undefined }), undefined);
  assert.equal(primaryStatus({ ...view, documents: {} }), undefined);
  assert.equal(feedTone(primaryStatus(view)), "ok");
  assert.equal(feedAge(primaryStatus(view), NOW), "19s ago");
  assert.equal(feedTone({ present: false, reason: "stale", asOf: AS_OF }), "warn");
  assert.equal(feedTone({ present: false, reason: "unreachable" }), "warn");
  assert.equal(feedTone({ present: false, reason: "off" }), "mute");
  assert.equal(feedTone(undefined), "mute");
  assert.equal(feedAge(undefined, NOW), "off");
  assert.equal(feedAge({ present: false, reason: "unreachable" }, NOW), "unreachable");
});

test("the rail formats document values and never computes from them; it paints no control that changes the box", () => {
  for (const rel of ["src/ui/WorkshopRail.tsx", "src/ui/workshop-paint.tsx", "src/ui/WorkshopBreakout.tsx", "src/ui/workshop-live.ts"]) {
    const src = readFileSync(path.join(ROOT, rel), "utf8");
    assert.doesNotMatch(src, /resolveBinding\([^)]*\)\s*[-+*/]/, `${rel}: arithmetic on a document value`);
    assert.doesNotMatch(src, /\b(Start|Stop|Turn off)\b/, `${rel}: a control word`);
    assert.doesNotMatch(src, /workshopRead|workshopFeedStatus|deriveJob|from "\.\.\/lib\/workshop"/, `${rel}: legacy read path`);
    assert.doesNotMatch(src, /sparkline|history|series/i, rel);
  }
  const rail = readFileSync(path.join(ROOT, "src", "ui", "WorkshopRail.tsx"), "utf8");
  assert.match(rail, /workshopView|useWorkshopLive/);
  assert.match(rail, /workshopOpenBreakout/);
  const paint = readFileSync(path.join(ROOT, "src", "ui", "workshop-paint.tsx"), "utf8");
  assert.match(paint, /ratioPercent\(/);
  const css = deskCss();
  const start = css.indexOf("/* Workshop — a read-only add-on rail");
  const end = css.indexOf(".workshop-settings {", start);
  assert.ok(start >= 0 && end > start, "workshop css block present");
  const block = css.slice(start, end);
  assert.doesNotMatch(block, /--hairline/);
  assert.doesNotMatch(block, /#[0-9a-f]{3,8}\b/i);
  assert.match(block, /\.workshop-pack-strip \+ \.workshop-pack-strip|\* \+ \.workshop-pack-strip/);
});

test("create refuse switch paints refuseReason when create.allowed is false", () => {
  const widget: Widget = {
    w: "switch",
    cases: [
      { when: "feed:/create/allowed", is: false, paint: { w: "kv", label: "Create", of: "feed:/create/refuseReason" } },
      { when: "feed:/create/allowed", is: true, paint: { w: "chips", of: "feed:/create/templateLabels", tone: "mute" } },
    ],
    else: { w: "text", value: "—" },
  };
  const refused = paint(widget, {
    feed: {
      create: {
        allowed: false,
        refuseReason: "infer down / train exclusive — create paused",
        templateLabels: ["Flux still"],
      },
    },
  });
  assert.match(refused, /infer down \/ train exclusive — create paused/);
  assert.doesNotMatch(refused, /Flux still/);
  const allowed = paint(widget, {
    feed: {
      create: {
        allowed: true,
        refuseReason: "",
        templateLabels: ["Flux still"],
      },
    },
  });
  assert.match(allowed, /Flux still/);
});

test("gallery paints kind chip, label, and path actions", () => {
  const html = paint(
    { w: "gallery", of: "feed:/outputs", limit: 8 },
    {
      feed: {
        outputs: [
          { kind: "image", label: "still.png", path: "/tmp/still.png" },
          { kind: "video", label: "clip.mp4" },
        ],
      },
    },
  );
  assert.match(html, /workshop-gallery/);
  assert.match(html, />image</);
  assert.match(html, /still\.png/);
  assert.match(html, />Open</);
  assert.match(html, />Reveal</);
  assert.match(html, /No local path/);
});

test("Settings and other non-session surfaces do not mount the desk rail", () => {
  const app = readFileSync(path.join(ROOT, "src", "App.tsx"), "utf8");
  assert.match(app, /\{surface === "session" && <WorkshopRail \/>/);
  assert.doesNotMatch(app, />\s*<WorkshopRail \/>/);
});

test("empty / all-Off rail is hidden until a pack is On", () => {
  const html = render(createElement(WorkshopRail));
  assert.equal(html, "");
  assert.doesNotMatch(html, /Workshop rail/);
  assert.doesNotMatch(html, /Turn on/);
  assert.doesNotMatch(html, /Add packs/);
  assert.doesNotMatch(html, /workshop-manage-sheet/);
});

test("Activity and Browser header controls open and light on the first action and close on the second", () => {
  const pane = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  const browserSrc = readFileSync(path.join(ROOT, "src", "ui", "pane-browser.ts"), "utf8");
  const openFn = pane.slice(pane.indexOf("const openBrowser"), pane.indexOf("const toggleBrowser"));
  assert.ok(openFn.includes("const openBrowser"));
  assert.doesNotMatch(openFn, /if \(!browser\.host\) return/);
  assert.match(openFn, /pressHeaderBrowser\(\)/);
  const pressFn = browserSrc.slice(
    browserSrc.indexOf("export function pressHeaderBrowser"),
    browserSrc.indexOf("export function selectBrowserPage"),
  );
  assert.match(pressFn, /openBrowserPage\(\{ id: "start", title: "New tab" \}\)/);
  assert.match(pressFn, /closeBrowser\(\)/);
  assert.match(pane, /const browserOpen = browser\.pages\.length > 0 \|\| browser\.workshop;/);
  assert.match(pane, /const toggleBrowser = \(\) => \{\s*if \(browserOpen\) closeBrowser\(\);\s*else openBrowser\(\);\s*\};/);
  assert.match(pane, /className=\{browserHeaderClass\(browserOpen\)\}/);
  assert.match(pane, /aria-pressed=\{browserOpen\}/);
  assert.match(pane, /onClick=\{toggleBrowser\}/);
  assert.doesNotMatch(pane, /aria-pressed=\{browser\.host\}/);
  assert.match(pane, /pressActivityHeader\(\{ open: activityOpen, closing: activityOut \}/);
  assert.match(pane, /finishActivityHeaderClose\(\{ open: activityOpen, closing: activityOut \}\)/);
  assert.match(pane, /<ActivityHeaderButton open=\{activityOpen && !activityOut\} onToggle=\{toggleActivity\} \/>/);

  const activityFace = (open: boolean) => render(renderActivityHeaderFace({
    open,
    count: 0,
    urgent: false,
    onToggle: () => {},
  }));
  let activity = { open: false, closing: false };
  assert.equal(activityHeaderLit(activity), false);
  assert.match(activityFace(false), /aria-pressed="false"/);
  assert.match(activityFace(false), /title="Open activity"/);
  assert.doesNotMatch(activityFace(false), /active-kind/);
  activity = pressActivityHeader(activity, true);
  assert.equal(activity.open, true);
  assert.equal(activityHeaderLit(activity), true);
  assert.match(activityFace(true), /aria-pressed="true"/);
  assert.match(activityFace(true), /active-kind/);
  assert.match(activityFace(true), /title="Close activity"/);
  activity = pressActivityHeader(activity, true);
  assert.deepEqual(activity, { open: false, closing: false });
  assert.equal(activityHeaderLit(activity), false);
  assert.match(activityFace(false), /aria-pressed="false"/);
  assert.doesNotMatch(activityFace(false), /active-kind/);

  let animated = pressActivityHeader({ open: false, closing: false }, false);
  assert.equal(activityHeaderLit(animated), true);
  animated = pressActivityHeader(animated, false);
  assert.equal(activityHeaderLit(animated), false);
  assert.equal(animated.closing, true);
  animated = finishActivityHeaderClose(animated);
  assert.deepEqual(animated, { open: false, closing: false });

  const browserFace = (pressed: boolean) => render(createElement("button", {
    className: browserHeaderClass(pressed),
    type: "button",
    "aria-pressed": pressed,
  }, "Browser"));

  closeBrowser();
  try {
    assert.equal(browserHeaderPressed(), false);
    assert.equal(render(createElement(WorkshopRail)), "");
    assert.match(browserFace(false), /aria-pressed="false"/);
    assert.doesNotMatch(browserFace(false), /active-kind/);

    assert.equal(pressHeaderBrowser(), true);
    assert.equal(browserHeaderPressed(), true);
    assert.match(browserFace(true), /aria-pressed="true"/);
    assert.match(browserFace(true), /active-kind/);
    const html = render(createElement(WorkshopRail));
    assert.match(html, /aria-label="Browser"/);
    assert.match(html, /Resize browser/);
    assert.match(html, /New tab/);
    assert.match(html, /browser-start/);
    assert.match(html, /Review/);
    assert.match(html, /Terminal/);
    assert.match(html, /3D/);
    assert.match(html, /Blender/);
    assert.match(html, />Workshop</);
    assert.doesNotMatch(html, /Turn on/);
    assert.doesNotMatch(html, /Workshop rail/);

    assert.equal(pressHeaderBrowser(), false);
    assert.equal(browserHeaderPressed(), false);
    assert.equal(browserDebugSnap().workshop, false);
    assert.deepEqual(browserDebugSnap().pages, []);
    assert.equal(render(createElement(WorkshopRail)), "");
    assert.match(browserFace(false), /aria-pressed="false"/);
    assert.doesNotMatch(browserFace(false), /active-kind/);

    assert.equal(pressHeaderBrowser(), true);
    selectBrowserPage("workshop");
    assert.equal(browserDebugSnap().workshop, true);
    assert.equal(pressHeaderBrowser(), false);
    assert.equal(browserDebugSnap().workshop, false);
    assert.deepEqual(browserDebugSnap().pages, []);
    assert.equal(render(createElement(WorkshopRail)), "");
  } finally {
    closeBrowser();
  }
});

test("a second New tab is its own page, and Workshop shows with no pack On", () => {
  openNewBrowserTab();
  openNewBrowserTab();
  selectBrowserPage("workshop");
  try {
    const html = render(createElement(WorkshopRail));
    assert.equal(html.split(">New tab<").length - 1, 2);
    assert.match(html, /No packs are on/);
    assert.match(html, />Manage</);
  } finally {
    closeBrowserPages("start");
    closeBrowserPage("workshop");
  }
});

test("middle-click closes an open browser tab", () => {
  assert.equal(middleButtonClosesTab(1), true);
  assert.equal(middleButtonClosesTab(0), false);
  assert.equal(middleButtonClosesTab(2), false);
  const rail = readFileSync(path.join(ROOT, "src", "ui", "WorkshopRail.tsx"), "utf8");
  const tabs = rail.match(/<PaneTab /g) ?? [];
  assert.equal(tabs.length, 2, "the browser-only bar and the workshop bar both close on middle-click");
  assert.match(rail, /middleButtonClosesTab\(event\.button\)/);
  assert.match(rail, /closeBrowserPage\(tab\.id\)/);
  openBrowserPage({ id: "start", title: "New tab" });
  openNewBrowserTab();
  try {
    assert.equal(browserDebugSnap().pages.length, 2);
    closeBrowserPage("start");
    assert.equal(browserDebugSnap().pages.includes("start"), false);
    assert.equal(browserDebugSnap().pages.length, 1);
  } finally {
    closeBrowserPages("start");
  }
});

test("tab close and add use a tight hover target", () => {
  const css = deskCss();
  assert.match(css, /\.pane-tab \.pane-tab-close,\s*\.pane-tabbar \.pane-tab-add \{[^}]*width:\s*18px/s);
  assert.match(css, /\.pane-tab \.pane-tab-close,\s*\.pane-tabbar \.pane-tab-add \{[^}]*border-radius:\s*999px/s);
  assert.match(css, /\.pane-tab-add:focus-visible,\s*\.pane-tab-close:focus-visible \{[^}]*outline-offset:\s*0/s);
  assert.match(css, /\.pane-tab-mark-ring \{[^}]*fill:\s*transparent/s);
  openBrowserPage({ id: "start", title: "New tab" });
  try {
    const html = render(createElement(WorkshopRail));
    assert.match(html, /class="pane-tab-close"[\s\S]*?class="pane-tab-mark"[\s\S]*?cx="9" cy="9"/);
    assert.match(html, /class="pane-tab-add"[\s\S]*?class="pane-tab-mark"[\s\S]*?M9 5\.7 V12\.3/);
    assert.doesNotMatch(html, /pane-tab-close"[^>]*>\s*×/);
    assert.doesNotMatch(html, /pane-tab-add"[^>]*>\s*\+/);
  } finally {
    closeBrowserPage("start");
  }
});

test("the browser opens onto an even share of the room beside the sidebar", () => {
  assert.equal(evenPaneWidth(1400), 700);
  assert.equal(evenPaneWidth(500), BROWSER_PANE.min);
  assert.equal(evenPaneWidth(4000), BROWSER_PANE.max);
  assert.equal(evenPaneWidth(0), BROWSER_PANE.fallback);
  assert.equal(evenPaneWidth(Number.NaN), BROWSER_PANE.fallback);
  const css = deskCss();
  const sidebar = readFileSync(path.join(ROOT, "src", "styles", "sidebar.css"), "utf8");
  assert.match(sidebar, /@property --browser-track/);
  assert.match(sidebar, /\.workspace\.is-browser-open \{[^}]*--browser-track var\(--pane-open\) var\(--ease\)/s);
  const chat = readFileSync(path.join(ROOT, "src", "styles", "chat.2.css"), "utf8");
  const tokens = readFileSync(path.join(ROOT, "src", "styles", "tokens.css"), "utf8");
  assert.match(tokens, /--pane-open:\s*200ms/);
  assert.match(chat, /animation: activity-pane-in var\(--pane-open\) var\(--ease\) both/);
  assert.match(chat, /animation: activity-pane-out var\(--pane-open\) var\(--ease\) both/);
  assert.match(css, /@keyframes browser-pane-in \{[^}]*translateX\(20px\)/s);
  assert.match(css, /@keyframes browser-pane-out \{[\s\S]*translateX\(20px\)/);
  assert.match(css, /animation: browser-pane-out var\(--pane-open\) var\(--ease\) both/);
  assert.match(css, /\.workshop-rail\.is-browser \{[^}]*width:\s*100%/s);
  const rail = readFileSync(path.join(ROOT, "src", "ui", "WorkshopRail.tsx"), "utf8");
  assert.match(rail, /evenPaneWidth/);
  assert.match(rail, /--browser-track/);
  assert.match(rail, /setProperty\("--browser-track", "0px"\)/);
  assert.match(rail, /animationName !== "browser-pane-out"/);
});

test("rail source exposes Manage on collapsed/expanded; empty hides the rail; sheet is Manage packs", () => {
  const rail = readFileSync(path.join(ROOT, "src", "ui", "WorkshopRail.tsx"), "utf8");
  assert.match(rail, /if \(on\.length === 0 && browser\.pages\.length === 0 && !browser\.workshop\) return null/);
  assert.doesNotMatch(rail, /workshop-rail-add-packs/);
  assert.doesNotMatch(rail, /workshop-rail-turn-on/);
  assert.doesNotMatch(rail, /Add packs/);
  assert.match(rail, /workshop-rail-manage/);
  assert.match(rail, /ManageSheet/);
  assert.match(rail, /surface="sheet"/);
  assert.match(rail, /focusAvailable=\{availableFirst\}/);
  assert.match(rail, /aria-label="Manage packs"/);
  assert.match(rail, />Manage packs</);
  assert.match(rail, /workshop-manage-sheet/);
  assert.match(rail, /workshop-manage-drawer/);
  assert.match(rail, /aria-modal="false"/);
  assert.doesNotMatch(rail, /aria-modal="true"/);
  assert.doesNotMatch(rail, /sheet-backdrop workshop-manage-backdrop/);
  assert.match(rail, /Escape/);
  assert.match(rail, /FOCUSABLE|focusables/);
  assert.match(rail, /restore\.focus|openerRef/);
  assert.match(rail, /do not trap Tab away from chat/);
  assert.doesNotMatch(rail, /Install a pack/);
  // ManageButton on collapsed + expanded (+ def); empty path returns null.
  const manageHits = rail.split("ManageButton").length - 1;
  assert.ok(manageHits >= 3, `expected ManageButton on collapsed + expanded (+ def), saw ${manageHits}`);
  assert.doesNotMatch(rail, /UsagePane|WatchPane|setSettingsSection\("workshop"\)/);
  const css = deskCss();
  assert.match(css, /\.workshop-rail\.is-empty\s*\{[^}]*width:\s*60px/s);
  assert.match(css, /min-height:\s*56px/);
  assert.match(css, /max-height:\s*64px/);
  assert.doesNotMatch(css, /\.workshop-rail\.is-empty\s*\{[^}]*width:\s*96px/s);
  assert.match(css, /\.workshop-manage-drawer\s*\{[^}]*pointer-events:\s*none/s);
  assert.match(css, /backdrop-filter:\s*none/);
  assert.match(css, /\.workshop-manage-sheet\s*\{[^}]*pointer-events:\s*auto/s);
  assert.match(css, /workshop-blurb/);
  assert.match(css, /workshop-row-one-liner/);
  assert.match(css, /workshop-pack-mark/);
  assert.match(css, /workshop-row-hit/);
  assert.match(css, /\.pack-list/);
  assert.match(css, /\.pack-row/);
  assert.match(css, /workshop-sources-label/);
});

test("WorkshopBlock sheet hides link-head; Installed/Available accordion; Retry only on failure; Advanced peer Add", () => {
  const block = readFileSync(path.join(ROOT, "src", "ui", "WorkshopBlock.tsx"), "utf8");
  // surface=sheet skips link-head / Workshop title (Manage packs is the one title).
  assert.match(block, /inSheet \? \(/);
  assert.match(block, /link-head/);
  assert.match(block, /Install a pack from Available\./);
  assert.match(block, /id="workshop-installed"/);
  assert.match(block, /id="workshop-available"/);
  assert.match(block, />\s*Installed\s*</);
  assert.match(block, />\s*Available\s*</);
  assert.match(block, /expandedId/);
  assert.match(block, /toggleExpanded/);
  assert.match(block, /workshop-row-hit/);
  assert.match(block, /workshop-facts/);
  assert.doesNotMatch(block, /workshop-pack-mark/);
  assert.match(block, /activeRef|pendingRef/);
  assert.match(block, /className="tiny primary"/);
  assert.match(block, /needsUpdate \? "Update" : "Install"/);
  assert.match(block, /Add local/);
  assert.match(block, /Add from URL/);
  assert.match(block, /workshop-peer-add/);
  assert.match(block, /Local \(Advanced\)/);
  // Exactly one Retry button label — only in the real catalog failure branch.
  const retryLabels = block.match(/>\s*Retry\s*</g) ?? [];
  assert.equal(retryLabels.length, 1, `expected one Retry label, saw ${retryLabels.length}`);
  assert.match(block, /Catalog unreachable[\s\S]*Retry/);
  assert.doesNotMatch(block, /No packs in catalog[\s\S]{0,160}Retry/);
  assert.match(block, /workshop-row-one-liner/);
  assert.match(block, /clampRowOneLiner|ROW_ONE_LINER_MAX/);
});

test("ADV A–F: all-Off honesty, Remove confirm, Available name, sheet Detach hide, Refresh when healthy", () => {
  const rail = readFileSync(path.join(ROOT, "src", "ui", "WorkshopRail.tsx"), "utf8");
  const block = readFileSync(path.join(ROOT, "src", "ui", "WorkshopBlock.tsx"), "utf8");
  // A: nothing On → rail hidden; Install / Turn on live in Settings → Workshop.
  assert.match(rail, /if \(on\.length === 0 && browser\.pages\.length === 0 && !browser\.workshop\) return null/);
  assert.doesNotMatch(rail, /workshop-rail-turn-on/);
  assert.doesNotMatch(rail, /workshopList/);
  assert.doesNotMatch(rail, /zeroInstalled/);
  assert.doesNotMatch(rail, /Install a pack/);
  // B: Remove requires confirm step.
  assert.match(block, /removeConfirmId/);
  assert.match(block, /Confirm remove/);
  assert.match(block, /setRemoveConfirmId\(pack\.id\)/);
  // C: Available catalog shows catalogDisplayName, not the raw id as the title.
  assert.match(block, /catalogDisplayName\(entry\.id\)/);
  assert.match(block, /workshop-fact-k">Author</);
  // D: Detach only in settings link-head (hidden when surface=sheet).
  assert.match(block, /surface="sheet"|inSheet/);
  assert.match(block, /Detach is Settings \/ live-rail only/);
  const detachHits = block.match(/>\s*Detach\s*</g) ?? [];
  assert.equal(detachHits.length, 1, `expected one Detach label in settings path, saw ${detachHits.length}`);
  // F: Refresh on healthy catalog (settings toolbar / empty CTA); Retry only on failure.
  // Sheet head Refresh is in WorkshopRail — never between Available rows.
  const refreshLabels = block.match(/>\s*Refresh\s*</g) ?? [];
  assert.ok(refreshLabels.length >= 1, "expected Refresh when catalog healthy");
  assert.match(block, /No packs in catalog[\s\S]{0,200}Refresh/);
  assert.match(block, /workshop-manage-toolbar[\s\S]*Refresh/);
  assert.doesNotMatch(block, /workshop-catalog-toolbar/);
  assert.match(rail, /workshop-manage-sheet-head-actions[\s\S]*Refresh/);
  assert.match(rail, /catalogRefreshNonce/);
});

test("simple rows: Installed/Available accordion, no default essays, hide same-version, URL title, Detach while Manage, rail clamp", () => {
  const block = readFileSync(path.join(ROOT, "src", "ui", "WorkshopBlock.tsx"), "utf8");
  const railSrc = readFileSync(path.join(ROOT, "src", "ui", "WorkshopRail.tsx"), "utf8");
  const css = deskCss();
  const paint = readFileSync(path.join(ROOT, "src", "ui", "workshop-paint.tsx"), "utf8");
  // 1: Collapsed Installed/Available = mark + title + one-liner (catalog summary / pack.description, clamped).
  assert.match(block, /workshop-facts/);
  assert.doesNotMatch(block, /workshop-pack-mark/);
  assert.match(block, /workshop-row-title/);
  assert.match(block, /workshop-row-one-liner/);
  assert.match(block, /workshop-row-copy/);
  assert.match(block, /packCollapsedOneLiner/);
  assert.match(block, /clampRowOneLiner/);
  assert.match(block, /ROW_ONE_LINER_MAX/);
  assert.match(block, /expandedId/);
  assert.doesNotMatch(block, /workshop-pack-desc/);
  assert.doesNotMatch(block, />\s*Active\s*</);
  assert.doesNotMatch(block, />\s*Pending\s*</);
  assert.match(block, />\s*Installed\s*</);
  assert.match(block, />\s*Available\s*</);
  assert.match(block, /Installed packs/);
  // Expand stays host · sources + actions — no essay dump of summary/description.
  assert.doesNotMatch(block, /workshop-pack-summary workshop-pack-blurb/);
  // 2: Collector · Reveal only under quiet More (not default expand essay).
  assert.match(block, /Collector · Reveal/);
  assert.doesNotMatch(block, /Collector: installed by the operator on the remote box/);
  assert.match(block, /workshop-row-more[\s\S]*Collector · Reveal/);
  assert.match(block, />More</);
  // 3: Available hides same-version Installed (Update/yanked still shown).
  assert.match(block, /Hide same-version Installed/);
  assert.match(block, /installed\.version !== entry\.version/);
  assert.doesNotMatch(block, /Already on this desk/);
  // 4: Turn-on URL truncated; full URL in title.
  assert.match(block, /shortSourceUrl\(line\)/);
  assert.match(block, /title=\{line\}/);
  // 5: Rail Detach hidden while Manage sheet open.
  assert.match(railSrc, /!manageOpen/);
  assert.match(railSrc, /Hide Detach while Manage is open/);
  // 6: Expanded null-feed note softens to one line (full text in title) — rail soak unchanged.
  assert.match(css, /\.workshop-rail \.workshop-law[^{]*\{[^}]*line-clamp:\s*1/s);
  assert.match(paint, /className="row-meta workshop-law" title=\{widget\.value\}/);
});

test("feel pass: quiet marks/headers, Refresh not between rows, Available action align, Advanced whisper", () => {
  const block = readFileSync(path.join(ROOT, "src", "ui", "WorkshopBlock.tsx"), "utf8");
  const railSrc = readFileSync(path.join(ROOT, "src", "ui", "WorkshopRail.tsx"), "utf8");
  const css = deskCss();
  // Installed expand: host · sources + actions; no default summary / provenance essay.
  assert.doesNotMatch(block, /from folder/);
  assert.doesNotMatch(block, /from catalog · this desk/);
  // Collapsed one-liner clamp (JS ~90 + CSS line-clamp 1).
  assert.match(css, /\.workshop-row-one-liner[^{]*\{[^}]*line-clamp:\s*1/s);
  assert.match(block, /ROW_ONE_LINER_MAX = 90/);
  // Refresh: sheet head + settings toolbar; never catalog-toolbar between Available rows.
  assert.match(railSrc, /workshop-manage-sheet-head-actions/);
  assert.match(railSrc, /catalogRefreshNonce/);
  assert.match(block, /workshop-manage-toolbar/);
  assert.doesNotMatch(block, /workshop-catalog-toolbar/);
  assert.doesNotMatch(css, /workshop-catalog-toolbar/);
  // Quieter letter marks (small muted circle).
  assert.match(css, /\.workshop-pack-mark\s*\{[^}]*border-radius:\s*50%/s);
  assert.match(css, /\.workshop-pack-mark\s*\{[^}]*width:\s*20px/s);
  // Section-label Installed / Available headers.
  assert.match(block, /workshop-section-title section-label/);
  assert.match(css, /workshop-section-title\.section-label/);
  // Available action column alignment; Install primary; Turn on quiet.
  assert.match(css, /workshop-row-action-slot/);
  assert.match(css, /pack-card-grid/);
  assert.match(block, /workshop-turn-on-quiet/);
  assert.match(block, /className="tiny primary"/);
  assert.match(block, /aria-label="Search catalog"/);
  // Advanced whisper.
  assert.match(css, /workshop-advanced-toggle/);
  assert.match(block, /workshop-advanced-toggle/);
  assert.doesNotMatch(block, /workshop-section-title workshop-advanced-title/);
});


test("closing all New tabs keeps the remaining page selected without a phantom Workshop", () => {
  closeBrowser();
  try {
    openBrowserPage({ id: "review", title: "Review" });
    for (let i = 0; i < 32; i++) openNewBrowserTab();
    closeBrowserPages("start");
    assert.deepEqual(browserDebugSnap().pages, ["review"]);
    assert.equal(browserDebugSnap().activeId, "review");
    closeBrowserPage("review");
    assert.equal(browserHeaderPressed(), false);
  } finally {
    closeBrowser();
  }
});

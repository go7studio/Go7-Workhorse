import { deskCss } from "./desk-css";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { pinNoticesDock } from "../src/lib/session-dock";
import {
  captureScrollAnchor,
  captureViewportLock,
  countTurnsAboveViewport,
  composerResizeShouldHold,
  followLatestTurn,
  shouldPinLatest,
  keepScrollThroughPrepend,
  keepViewportOnAnchor,
  pinnedToLatest,
  pinnedToTop,
  pinToLatest,
  restoreViewportLock,
  LANDING_PIN_MS,
  landingSettled,
  shouldHoldPinForFold,
  transcriptLandingGap,
  shouldLoadEarlierWindow,
  sizeTranscriptView,
  transcriptPaddingY,
  transcriptViewPx,
} from "../src/lib/transcript-scroll";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("a composer resize does not walk the open message, a new turn still pins", () => {
  assert.equal(
    composerResizeShouldHold({ composerDelta: 22, contentDelta: 0, viewportDelta: 22 }),
    true,
    "one more wrapped line only shrinks the viewport",
  );
  assert.equal(
    composerResizeShouldHold({ composerDelta: -22, contentDelta: 0, viewportDelta: -18 }),
    true,
    "deleting a line gives the viewport back and must not jump to the end",
  );
  assert.equal(
    composerResizeShouldHold({ composerDelta: 0, contentDelta: 40, viewportDelta: 0 }),
    false,
    "transcript growth still follows the latest turn",
  );
  assert.equal(
    composerResizeShouldHold({ composerDelta: 22, contentDelta: 80, viewportDelta: 22 }),
    false,
    "a turn that arrives while the draft grows still pins",
  );
  assert.equal(composerResizeShouldHold({ composerDelta: 1, contentDelta: 0, viewportDelta: 1 }), false);
  const pane = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  assert.match(pane, /composerResizeShouldHold/);
});

test("shouldPinLatest waits for onScroll after wheel or touch", () => {
  assert.equal(shouldPinLatest(true, false), true);
  assert.equal(shouldPinLatest(true, true), false);
  assert.equal(shouldPinLatest(false, false), false);
});

test("layout growth does not unpin the latest turn; a user scroll away does", () => {
  assert.equal(followLatestTurn({ following: true, atBottom: true, userInitiated: false }), true);
  assert.equal(followLatestTurn({ following: true, atBottom: false, userInitiated: false }), true);
  assert.equal(followLatestTurn({ following: true, atBottom: false, userInitiated: true }), false);
  assert.equal(followLatestTurn({ following: false, atBottom: true, userInitiated: true }), true);
  assert.equal(followLatestTurn({ following: false, atBottom: false, userInitiated: false }), false);
});

test("pinnedToLatest uses slack so a near-bottom view still counts", () => {
  const el = { scrollHeight: 1000, scrollTop: 400, clientHeight: 80 };
  assert.equal(pinnedToLatest(el, 96), false);
  el.scrollTop = 830;
  assert.equal(pinnedToLatest(el, 96), true);
});

test("a fold that opens on landing does not swallow the pin", () => {
  assert.equal(LANDING_PIN_MS, 500);
  assert.equal(shouldHoldPinForFold(0), false);
  assert.equal(shouldHoldPinForFold(180), false);
  assert.equal(shouldHoldPinForFold(420), false);
  assert.equal(shouldHoldPinForFold(500), true);
  assert.equal(shouldHoldPinForFold(900), true);
});

test("a landing gap above the follow slack is a jolt off the latest turn", () => {
  assert.equal(transcriptLandingGap({ scrollHeight: 4000, scrollTop: 3400, clientHeight: 600 }), 0);
  assert.equal(transcriptLandingGap({ scrollHeight: 4000, scrollTop: 3304, clientHeight: 600 }), 96);
  assert.equal(transcriptLandingGap({ scrollHeight: 4000, scrollTop: 2000, clientHeight: 600 }), 1400);
  assert.equal(landingSettled(0), true);
  assert.equal(landingSettled(96), true);
  assert.equal(landingSettled(97), false);
  assert.equal(landingSettled(-12), true);
});

test("pinToLatest writes scrollTop to the end of the thread", () => {
  const el = { scrollHeight: 2400, scrollTop: 12 };
  pinToLatest(el);
  assert.equal(el.scrollTop, 2400);
});

test("sizeTranscriptView writes the content-box height so the stack can fill the pane", () => {
  assert.equal(transcriptViewPx(500, 48), 452);
  assert.equal(transcriptViewPx(20, 48), 0);
  assert.equal(transcriptPaddingY({ paddingTop: "28px", paddingBottom: "20px" }), 48);
  assert.equal(transcriptPaddingY({ paddingTop: "28px", paddingBottom: "68px" }), 96);
  const el = {
    clientHeight: 500,
    style: { value: "", setProperty(name: string, value: string) { this.value = `${name}:${value}`; } },
  };
  assert.equal(sizeTranscriptView(el, 48), 452);
  assert.equal(el.style.value, "--transcript-view:452px");
});

test("earlier turns page in when fewer than five loaded turns remain above the fold", () => {
  assert.equal(pinnedToTop({ scrollTop: 0 }, 96), true);
  assert.equal(
    countTurnsAboveViewport(
      [{ bottom: 10 }, { bottom: 40 }, { bottom: 80 }, { bottom: 200 }],
      100,
    ),
    3,
  );
  const window = {
    hasEarlier: true,
    loading: false,
    atBottom: false,
    turnsAboveViewport: 4,
    lookahead: 5,
  };
  assert.equal(shouldLoadEarlierWindow(window), true);
  assert.equal(shouldLoadEarlierWindow({ ...window, turnsAboveViewport: 5 }), false);
  assert.equal(shouldLoadEarlierWindow({ ...window, atBottom: true, turnsAboveViewport: 0 }), false);
  assert.equal(shouldLoadEarlierWindow({ ...window, loading: true }), false);
  assert.equal(shouldLoadEarlierWindow({ ...window, hasEarlier: false }), false);
  assert.equal(shouldLoadEarlierWindow({ ...window, turnsAboveViewport: 12, scrollTop: 120, leadPx: 800 }), true);
  assert.equal(shouldLoadEarlierWindow({ ...window, turnsAboveViewport: 12, scrollTop: 900, leadPx: 800 }), false);
  const el = { scrollHeight: 4000, scrollTop: 80 };
  keepScrollThroughPrepend(el, 2800);
  assert.equal(el.scrollTop, 1280);
  keepScrollThroughPrepend(el, 0);
  assert.equal(el.scrollTop, 1280);
});

test("keepViewportOnAnchor holds the same turn still after older turns prepend", () => {
  const turns = [
    { id: "old-a", top: 10, bottom: 80 },
    { id: "old-b", top: 90, bottom: 160 },
    { id: "seen", top: 170, bottom: 260 },
  ];
  const anchor = captureScrollAnchor(turns, 165);
  assert.deepEqual(anchor, { id: "seen", top: 170 });
  const el = { scrollTop: 400 };
  const prepended = [
    { id: "old-a", top: 10 },
    { id: "old-b", top: 90 },
    { id: "seen", top: 890 },
  ];
  assert.equal(keepViewportOnAnchor(el, prepended, anchor), true);
  assert.equal(el.scrollTop, 1120);
  assert.equal(keepViewportOnAnchor(el, [{ id: "seen", top: 170 }], anchor), true);
  assert.equal(el.scrollTop, 1120);
  assert.equal(keepViewportOnAnchor(el, [{ id: "other", top: 10 }], anchor), false);
  assert.equal(keepViewportOnAnchor(el, prepended, null), false);
});

test("viewport lock saves the seen turn and puts those same pixels back", () => {
  const lock = captureViewportLock(400, [
    { id: "old", offsetTop: 0, height: 300 },
    { id: "seen", offsetTop: 320, height: 240 },
    { id: "later", offsetTop: 580, height: 200 },
  ]);
  assert.deepEqual(lock, { id: "seen", shift: -80 });
  const el = { scrollTop: 400 };
  assert.equal(restoreViewportLock(el, { offsetTop: 1520 }, lock), true);
  assert.equal(el.scrollTop, 1600);
  assert.equal(restoreViewportLock(el, undefined, lock), false);
  assert.equal(restoreViewportLock(el, { offsetTop: 10 }, null), false);
});

test("pinNoticesDock lifts Changes by the temp notice height", () => {
  const col = {
    style: { value: "", setProperty(name: string, value: string) { this.value = `${name}:${value}`; } },
  };
  assert.equal(pinNoticesDock(col, null), 0);
  assert.equal(col.style.value, "--notices-dock:0px");
  assert.equal(pinNoticesDock(col, { getBoundingClientRect: () => ({ height: 72 }) }), 72);
  assert.equal(col.style.value, "--notices-dock:72px");
  assert.equal(pinNoticesDock(col, { getBoundingClientRect: () => ({ height: 0 }) }), 0);
});

test("SessionPane follows latest on start and ignores layout scroll unpinning", () => {
  const pane = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  assert.match(pane, /followLatestTurn/);
  assert.match(pane, /userMoved/);
  assert.match(pane, /onWheel/);
  assert.match(pane, /observer\.observe\(content\)/);
  assert.match(pane, /pinToLatest/);
  assert.match(pane, /sizeThread/);
  assert.match(pane, /sizeTranscriptView/);
  assert.match(pane, /transcript-fill/);
  assert.match(pane, /stack\.style\.minHeight/);
  assert.match(pane, /observer\.observe\(thread\)/);
  assert.match(pane, /followBottom\.current = true/);
  assert.match(pane, /followLatestClass/);
  assert.match(pane, /follow-latest/);
  assert.match(pane, /TRANSCRIPT_LEAD_PX/);
  assert.doesNotMatch(pane, /viewLock/);
  assert.doesNotMatch(pane, /frozen/);
  assert.doesNotMatch(pane, /holdViewport/);
  assert.doesNotMatch(pane, /restoreViewportLock/);
  assert.match(pane, /data-turn-id/);
  const userTurn = readFileSync(path.join(ROOT, "src", "ui", "UserTurn.tsx"), "utf8");
  assert.match(userTurn, /data-turn-id=\{message\.id\}/);
  assert.match(pane, /shouldLoadEarlierWindow/);
  assert.match(pane, /countTurnsAboveViewport/);
  assert.match(pane, /nextTranscriptPaintStart/);
  assert.match(pane, /TRANSCRIPT_LOOKAHEAD/);
  assert.match(pane, /TRANSCRIPT_PAINT_CHUNK/);
  assert.doesNotMatch(pane, /wantEarlier/);
  assert.doesNotMatch(pane, /startTranscriptFill/);
  assert.doesNotMatch(pane, /TRANSCRIPT_FILL_MS/);
  assert.doesNotMatch(pane, /Load earlier turns/);
  assert.doesNotMatch(pane, /transcript-earlier/);
  const css = deskCss();
  assert.match(css, /\.transcript \{[^}]*overflow-anchor:\s*auto/);
  assert.match(css, /\.transcript \{[^}]*display:\s*flex/);
  assert.match(css, /\.transcript \{[^}]*flex-direction:\s*column/);
  assert.match(css, /\.transcript-stack \{[^}]*flex:\s*0 0 auto/);
  assert.match(css, /\.transcript-stack \{[^}]*margin-top:\s*auto/);
  assert.match(css, /\.transcript-stack \{[^}]*min-height:\s*var\(--transcript-view, 100%\)/);
  assert.match(pane, /shouldPinLatest/);
  assert.match(css, /\.transcript-fill \{[^}]*flex:\s*1 0 0/);
  assert.match(css, /\.transcript\.follow-latest \{[^}]*overflow-anchor:\s*none/);
  assert.match(pane, /addEventListener\("toggle", onToggle, true\)/);
  assert.match(pane, /shouldHoldPinForFold/);
  assert.match(pane, /if \(!shouldHoldPinForFold\(performance\.now\(\) - landedAt\.current\)\) return/);
  assert.match(pane, /\[0, 180, 420\]/);
  assert.match(pane, /if \(skipPin\) return/);
  assert.match(pane, /session-notices/);
  assert.match(pane, /pinNoticesDock/);
});

test("an open Changes dock sits above watch and goal notices", () => {
  const css = deskCss();
  assert.match(css, /--notices-dock/);
  assert.match(
    css,
    /\.session-edits-slot\.open[\s\S]*bottom:\s*calc\(var\(--composer-input, 80px\) \+ var\(--notices-dock, 0px\) \+ 16px\)/,
  );
  assert.doesNotMatch(css, /margin-bottom:\s*var\(--changes-dock/);
});

test("a user prompt wraps a long URL instead of running off the window", () => {
  const css = deskCss();
  const stack = css.match(/(?:^|\n)\.turn\.user \.say-stack\s*\{[^}]*\}/);
  const say = css.match(/(?:^|\n)\.turn\.user \.say\s*\{[^}]*\}/);
  const para = css.match(/(?:^|\n)\.md p\s*\{[^}]*\}/);
  assert.ok(stack && say && para, "user bubble and markdown paragraph rules");
  assert.match(stack[0], /min-width:\s*0/);
  assert.match(stack[0], /overflow-wrap:\s*anywhere/);
  assert.match(say[0], /min-width:\s*0/);
  assert.match(say[0], /overflow-wrap:\s*anywhere/);
  assert.match(para[0], /overflow-wrap:\s*anywhere/);
});

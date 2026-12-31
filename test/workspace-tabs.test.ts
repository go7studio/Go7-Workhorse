import { cssRules, deskSheets, ruleKey } from "./desk-css";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, test } from "node:test";
import { readPanePage } from "../src/lib/browser-access";
import * as width from "../src/lib/pane";
import * as pane from "../src/ui/pane-browser";
import { openPaneWebPage } from "../src/ui/PaneWebPage";
import { pendingCommand, rememberCommand, terminalDraft } from "../src/ui/TerminalPane";
import { WorkshopRail } from "../src/ui/WorkshopRail";

const rail = () => renderToStaticMarkup(createElement(WorkshopRail));
afterEach(() => pane.closeBrowser());

test("hide and show preserve pages, active selection and live owners without sending close", () => {
  const closed: string[] = [];
  const unsubscribe = pane.subscribeBrowserClose(id => closed.push(id));
  try {
    pane.openNewBrowserTab();
    pane.openBrowserPage({ id: "terminal", title: "Terminal" });
    pane.selectBrowserPage("workshop");
    const { pages, activeId } = pane.browserDebugSnap();
    assert.equal(pane.pressHeaderBrowser(), false);
    assert.equal(pane.browserHeaderPressed(), false);
    assert.deepEqual(pane.browserDebugSnap().pages, pages);
    assert.deepEqual(closed, []);
    assert.equal(pane.pressHeaderBrowser(), true);
    assert.equal(pane.browserDebugSnap().activeId, activeId);
    pane.pressHeaderBrowser();
    pane.openBrowserPage({ id: "terminal", title: "Shell" }, false);
    assert.equal(pane.browserHeaderPressed(), false);
    pane.selectBrowserPage("missing");
    assert.equal(pane.browserDebugSnap().activeId, activeId);
    pane.selectBrowserPage("terminal");
    assert.equal(pane.browserHeaderPressed(), true);
    pane.closeBrowser();
    assert.deepEqual(closed, pages);
    assert.equal(pane.undoBrowserClose(), false);
  } finally {
    unsubscribe();
  }
});

test("32 tabs have distinct names and roving tab focus, with the same labels in overflow", () => {
  for (let i = 0; i < 32; i++) pane.openNewBrowserTab();
  const html = rail();
  const names = [...html.matchAll(/role="tab"[^>]*>([^<]+)<\/button>/g)].map(hit => hit[1]);
  assert.equal(new Set(names).size, 32);
  assert.equal(names[0], "New tab");
  assert.equal(names.at(-1), "New tab 32");
  assert.equal((html.match(/role="tab"[^>]*tabindex="0"/g) ?? []).length, 1);
  assert.equal((html.match(/role="tab"[^>]*tabindex="-1"/g) ?? []).length, 31);
  pane.setBrowserMenu(true);
  const expanded = rail();
  assert.equal((expanded.match(/aria-current="page"/g) ?? []).length, 1);
  assert.match(expanded, /Close all tabs/);
  assert.match(expanded, /Hide pane/);
  for (const name of names) assert.equal(expanded.split(">" + name + "<").length - 1, 2);
  pane.selectBrowserPage("start");
  assert.equal(pane.browserDebugSnap().menu, false);
});

test("address edits belong to one tab, survive one undo, and never enter diagnostics", () => {
  pane.openNewBrowserTab();
  pane.writeStartAddress("start", "draft-only.example");
  pane.openNewBrowserTab();
  const second = pane.browserDebugSnap().activeId;
  assert.doesNotMatch(rail(), /draft-only/);
  pane.selectBrowserPage("start");
  assert.match(rail(), /value="draft-only.example"/);
  pane.closeBrowserPage("start");
  assert.equal(pane.browserDebugSnap().activeId, second);
  assert.equal(pane.readStartAddress("start"), "");
  assert.equal(pane.undoBrowserClose(), true);
  assert.deepEqual(pane.browserDebugSnap().pages, ["start", second]);
  assert.equal(pane.browserDebugSnap().activeId, "start");
  assert.match(rail(), /value="draft-only.example"/);
  assert.doesNotMatch(JSON.stringify(pane.browserDebugSnap()), /draft-only/);
  assert.equal(pane.undoBrowserClose(), false);
  pane.closeBrowserPage("start");
  pane.closeBrowserPages("start");
  assert.equal(pane.undoBrowserClose(), false);
  pane.openNewBrowserTab();
  assert.doesNotMatch(rail(), /draft-only/);
});

test("closing the last tab has one undo, explicit close-all clears it, heavy tabs cannot restart", () => {
  pane.openNewBrowserTab();
  pane.closeBrowserPage("start");
  assert.equal(pane.undoBrowserClose(), true);
  pane.closeBrowserPage("start");
  pane.openNewBrowserTab();
  assert.equal(pane.undoBrowserClose(), true);
  assert.equal(new Set(pane.browserDebugSnap().pages).size, 2);
  pane.closeBrowser();
  for (const id of ["terminal", "preview", "media", "web", "blender"]) {
    pane.openBrowserPage({ id, title: id });
    pane.closeBrowserPage(id);
    assert.equal(pane.undoBrowserClose(), false);
  }
  pane.openNewBrowserTab();
  pane.closeBrowserPage("start");
  pane.closeBrowser();
  assert.equal(pane.undoBrowserClose(), false);
});

test("web pages release their frame while hidden and dispose the snapshot on close", () => {
  openPaneWebPage("https://example.org/");
  assert.match(rail(), /<iframe/);
  pane.pressHeaderBrowser();
  assert.doesNotMatch(rail(), /<iframe/);
  assert.ok(readPanePage());
  pane.pressHeaderBrowser();
  assert.match(rail(), /<iframe/);
  pane.closeBrowser();
  assert.equal(readPanePage(), null);
});

test("2,000 tab actions change the transcript snapshot only when the pane opens or closes", () => {
  let last = pane.getSessionBrowserSnap();
  let changes = 0;
  const step = (action: () => void) => {
    action();
    const next = pane.getSessionBrowserSnap();
    if (last !== next) changes++;
    last = next;
  };
  for (let cycle = 0; cycle < 40; cycle++) {
    for (let i = 0; i < 24; i++) step(pane.openNewBrowserTab);
    const ids = pane.browserDebugSnap().pages;
    step(() => pane.selectBrowserPage(ids[0]));
    step(() => pane.closeBrowserPage(ids.splice(1, 1)[0]));
    step(() => pane.closeBrowserPage(ids.shift()!));
    step(() => pane.selectBrowserPage(ids.at(-1)!));
    while (ids.length) step(() => pane.closeBrowserPage(ids.pop()!));
  }
  assert.equal(changes, 80);
});

test("Review merges a batch without changing the active page on background refresh", () => {
  const files = Array.from({ length: 250 }, (_, i) => ({ id: "file:" + i, title: "readme-" + i }));
  pane.openBrowserPages(files, true);
  assert.equal(pane.browserDebugSnap().activeId, files[0].id);
  pane.selectBrowserPage(files[42].id);
  const before = pane.getSessionBrowserSnap();
  pane.openBrowserPages(files, false);
  assert.equal(before, pane.getSessionBrowserSnap());
  assert.equal(pane.browserDebugSnap().pages.length, 250);
  assert.equal(pane.browserDebugSnap().activeId, files[42].id);
});

test("keyboard focus wraps inside the strip or list without stealing unrelated keys", () => {
  const next = pane.browserNavigationIndex;
  assert.equal(next("ArrowLeft", 0, 32), 31);
  assert.equal(next("ArrowRight", 31, 32), 0);
  assert.equal(next("Home", 31, 32), 0);
  assert.equal(next("End", 1, 32), 31);
  assert.equal(next("ArrowDown", 3, 32, true), 4);
  assert.equal(next("ArrowUp", 0, 32, true), 31);
  assert.equal(next("ArrowRight", 0, 32, true), -1);
  assert.equal(next("ArrowUp", 1, 32), -1);
  assert.equal(next("Home", 0, 0), -1);
  assert.equal(next("Tab", 0, 1), -1);
});

test("resizing reveals the selected tab without inserting another one", () => {
  pane.openBrowserPage({ id: "terminal", title: "Terminal" });
  pane.pressHeaderBrowser();
  pane.requestBrowserWidth(432);
  const widths: (number | null)[] = [];
  const off = pane.subscribeBrowserWidth(size => widths.push(size));
  try {
    pane.requestBrowserWidth(null);
    assert.deepEqual(widths, [432, null]);
    assert.equal(pane.browserHeaderPressed(), true);
    assert.deepEqual(pane.browserDebugSnap().pages, ["terminal"]);
    assert.equal(pane.browserDebugSnap().activeId, "terminal");
  } finally { off(); }
});

test("workspace sizing starts even and keeps the preferred width as room shrinks and grows", () => {
  assert.equal(width.fitBrowserWidth(1400, null), 700);
  assert.equal(width.fitBrowserWidth(1400, 810), 810);
  assert.equal(width.fitBrowserWidth(1000, 810), 640);
  assert.equal(width.fitBrowserWidth(1400, 810), 810);
  assert.equal(width.fitBrowserWidth(500, 1100), 360);
  assert.equal(width.fitBrowserWidth(3200, 1400), 1100);
});

test("chat changes preserve separate tab drafts and undo without restarting any shell or network page", () => {
  pane.switchBrowserOwner("A");
  pane.openNewBrowserTab();
  pane.writeStartAddress("start", "address A");
  pane.openNewBrowserTab();
  pane.writeStartAddress("start:1", "undo A");
  pane.closeBrowserPage("start:1");
  pane.openBrowserPage({ id: "terminal", title: "Terminal" });
  openPaneWebPage("https://example.org/");
  pane.switchBrowserOwner("B");
  assert.equal(pane.readStartAddress("start"), "");
  assert.equal(pane.undoBrowserClose(), false);
  pane.openNewBrowserTab();
  pane.writeStartAddress("start", "address B");
  pane.switchBrowserOwner("A");
  assert.deepEqual(pane.browserDebugSnap().pages, ["start"]);
  assert.equal(pane.browserHeaderPressed(), false);
  assert.equal(pane.readStartAddress("start"), "address A");
  assert.equal(pane.undoBrowserClose(), true);
  assert.equal(pane.readStartAddress("start:1"), "undo A");
  assert.equal(readPanePage(), null);
  pane.closeBrowser();
  pane.switchBrowserOwner("B");
  assert.equal(pane.readStartAddress("start"), "address B");
  pane.closeBrowser();
  pane.switchBrowserOwner("A");
  assert.deepEqual(pane.browserDebugSnap().pages, []);
  pane.switchBrowserOwner(undefined);
});

test("terminal commands only return to the same folder and chat and are bounded", () => {
  rememberCommand("first", "one", "draft");
  assert.equal(terminalDraft("first", "two"), "");
  assert.equal(terminalDraft("second", "one"), "");
  assert.equal(terminalDraft("first", "one"), "draft");
  for (let i = 0; i < 32; i++) rememberCommand(String(i), "one", "text");
  assert.equal(terminalDraft("first", "one"), "");
  rememberCommand("31", "one", "");
  assert.equal(terminalDraft("31", "one"), "");
});

test("a rejected write can recover across a hidden shell, unless the draft changed", () => {
  const fail = pendingCommand("shell", "cwd", "  command");
  assert.equal(terminalDraft("shell", "cwd"), "");
  rememberCommand("other", "cwd", "second");
  fail();
  assert.equal(terminalDraft("shell", "cwd"), "  command");
  assert.equal(terminalDraft("shell", "elsewhere"), "");
  const stale = pendingCommand("shell", "cwd", "outdated");
  rememberCommand("shell", "cwd", "typed");
  rememberCommand("shell", "cwd", "");
  stale();
  assert.equal(terminalDraft("shell", "cwd"), "");
  assert.equal(terminalDraft("other", "cwd"), "second");
});

test("opening and closing the browser never animates the transcript column", () => {
  const rules = deskSheets().flatMap(sheet => cssRules(sheet.css));
  const track = rules.find(rule => ruleKey(rule) === ".workspace.is-browser-open");
  assert.ok(track);
  assert.doesNotMatch(track.declarations, /transition|animation/);
  for (const extra of ["", ".is-closing"]) {
    const key = "@media (prefers-reduced-motion: reduce) { .workshop-rail.is-browser" + extra;
    const reduced = rules.find(rule => ruleKey(rule) === key);
    assert.match(reduced?.declarations ?? "", /animation:\s*none/);
  }
});

test("an empty desk shows the Workshop rail only when explicitly opened", () => {
  assert.equal(rail(), "");
  pane.selectBrowserPage("workshop");
  assert.match(rail(), /No packs are on\./);
  pane.openNewBrowserTab();
  pane.closeBrowserPage("workshop");
  assert.match(rail(), /New tab/);
  assert.doesNotMatch(rail(), /No packs are on\./);
  pane.closeBrowser();
  assert.equal(rail(), "");
});

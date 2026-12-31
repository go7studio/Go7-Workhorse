import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { looksLikePaneMedia, paneMediaKind, paneMediaTitle } from "../src/lib/pane-media";
import { openPaneMedia, readPaneMedia, clearPaneMedia } from "../src/ui/pane-media";
import * as browser from "../src/ui/pane-browser";
import { FileOpenProvider } from "../src/ui/FileOpen";
import { MessageBody } from "../src/ui/MessageBody";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLIP = "docs/captures/disaster_asteroid.mp4";
const STILL = "docs/captures/disaster_asteroid.gif";

function render(text: string): string {
  return renderToStaticMarkup(createElement(FileOpenProvider, {
    roots: ["D:/Godlike"],
    provider: "grok",
    onOpen: () => {},
    children: createElement(MessageBody, { text, cwd: "D:/Godlike" }),
  }));
}

test("a capture path is a browser clip, and a web address is not", () => {
  assert.equal(paneMediaKind(CLIP), "video");
  assert.equal(paneMediaKind(STILL), "image");
  assert.equal(paneMediaKind("shots/open.png"), "image");
  assert.equal(paneMediaTitle(CLIP), "disaster_asteroid.mp4");
  assert.equal(looksLikePaneMedia("`docs/captures/disaster_asteroid.mp4`"), true);
  assert.equal(paneMediaKind("https://example.com/a.mp4"), null);
  assert.equal(paneMediaKind("src/ui/App.tsx"), null);
  assert.equal(paneMediaKind("see the blast"), null);
});

test("a gif or mp4 chip opens in the browser", () => {
  const video = render(`The clip is \`${CLIP}\`.`);
  assert.match(video, /<button\b[^>]*class="md-file"/);
  assert.match(video, /Open docs\/captures\/disaster_asteroid\.mp4 in the browser/);
  assert.match(video, />docs\/captures\/disaster_asteroid\.mp4</);
  const gif = render(`The still is \`${STILL}\`.`);
  assert.match(gif, /Open docs\/captures\/disaster_asteroid\.gif in the browser/);
  const source = render("`src/ui/App.tsx`");
  assert.match(source, /<button\b[^>]*class="md-file"/);
  assert.doesNotMatch(source, /in the browser/);
});

test("the browser pane plays the same path the chip opens", () => {
  const body = readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8");
  const pane = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  const bridge = readFileSync(path.join(ROOT, "electron", "workhorse-bridge.ts"), "utf8");
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(body, /openPaneMedia\(part\.text, \{ cwd, vendorSessionId \}\)/);
  assert.match(pane, /browser\.activeId === "media"/);
  assert.match(pane, /<PaneMedia \/>/);
  assert.match(pane, /onClick=\{pressHeaderBrowser\}/);
  assert.match(pane, /subscribeBrowserClose\(/);
  assert.match(pane, /if \(id === "media"\) clearPaneMedia\(\)/);
  assert.match(bridge, /raw\.action === "open-clip"/);
  assert.match(bridge, /raw\.action === "select-chat"/);
  assert.match(store, /action === "open-clip"/);
  assert.match(store, /openPaneMedia\(file, \{ cwd, vendorSessionId: session\?\.vendorSessionId \}\)/);
  const player = readFileSync(path.join(ROOT, "src", "ui", "PaneMedia.tsx"), "utf8");
  assert.match(player, /pane-media-kind/);
  assert.match(player, /\scontrols\b/);
});

test("hide keeps the current clip and only closing its tab releases it", () => {
  const closed: string[] = [];
  const detach = browser.subscribeBrowserClose(id => {
    closed.push(id);
    if (id === "media") clearPaneMedia();
  });
  try {
    browser.openNewBrowserTab();
    const other = browser.browserDebugSnap().activeId;
    const clip = openPaneMedia(CLIP);
    assert.equal(clip?.kind, "video");
    assert.equal(browser.browserDebugSnap().activeId, "media");
    assert.equal(browser.pressHeaderBrowser(), false);
    assert.equal(readPaneMedia(), clip);
    assert.deepEqual(closed, []);
    assert.equal(browser.pressHeaderBrowser(), true);
    assert.equal(browser.browserDebugSnap().activeId, "media");
    browser.closeBrowserPage("media");
    assert.deepEqual(closed, ["media"]);
    assert.equal(readPaneMedia(), null);
    assert.equal(browser.browserDebugSnap().activeId, other);
  } finally {
    detach();
    clearPaneMedia();
    browser.closeBrowser();
  }
});

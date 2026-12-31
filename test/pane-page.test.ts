import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import path from "node:path";
import test from "node:test";
import type { ChildProcess } from "node:child_process";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BackgroundBrowserHost, type BackgroundBrowserLaunchRequest } from "../electron/background-browser-host";
import { clearPanePage, readPanePage } from "../src/lib/browser-access";
import { closeBrowser, closeBrowserPage, openBrowserPage, openNewBrowserTab, selectBrowserPage } from "../src/ui/pane-browser";
import { openPaneWebPage } from "../src/ui/PaneWebPage";
import { WorkshopRail } from "../src/ui/WorkshopRail";

// A made-up PID can belong to an unrelated process on a live machine.
function fakeChild(): EventEmitter & { pid: undefined; killed: boolean } {
  return Object.assign(new EventEmitter(), { pid: undefined, killed: false });
}

function rail(): string {
  return renderToStaticMarkup(createElement(WorkshopRail));
}

test("a pane page can be shown and a caller can read that same view", async () => {
  clearPanePage();
  closeBrowser();
  let launched = 0;
  const host = new BackgroundBrowserHost({
    userData: path.join("/tmp", "workhorse-pane-page"),
    launcher: async () => {
      launched += 1;
      return { child: fakeChild() as unknown as ChildProcess };
    },
    mkdir: () => undefined,
  });
  try {
    const shown = host.showPane({
      url: "https://example.com/desk",
      title: "Example",
      snapshot: "Desk page says hello",
      screenshot: "shot-1",
    });
    assert.ok(shown);
    assert.equal(shown?.url, "https://example.com/desk");
    assert.equal(shown?.title, "Example");
    assert.equal(readPanePage(), shown);
    assert.equal(host.showPane({ url: "file:///etc/passwd", snapshot: "no" }), null);
    assert.equal(readPanePage()?.snapshot, "Desk page says hello");

    const snap = await host.runChromeTool({
      sessionId: "chat",
      tool: "browser_snapshot",
      args: {},
      permissionMode: "ask",
      sandbox: "off",
    });
    assert.equal(snap.ok, true);
    if (snap.ok) assert.equal(snap.content, shown?.snapshot);

    const shot = await host.runChromeTool({
      sessionId: "chat",
      tool: "browser_screenshot",
      args: {},
      permissionMode: "ask",
      sandbox: "off",
    });
    assert.equal(shot.ok, true);
    if (shot.ok) assert.equal(shot.content, "shot-1");
    assert.equal(launched, 0);

    host.setDeskChromeAlways(true);
    const always = await host.runChromeTool({
      sessionId: "chat",
      tool: "chrome_snapshot",
      args: {},
      permissionMode: "always-approve",
      sandbox: "off",
    });
    assert.equal(always.ok, true);
    if (always.ok) assert.equal(always.content, "Desk page says hello");
    assert.equal(launched, 0);

    openBrowserPage({ id: "start", title: "New tab" });
    selectBrowserPage("start");
    const start = rail();
    assert.match(start, /aria-label="Address"/);
    assert.match(start, />Review</);
    assert.match(start, />Terminal</);
    assert.match(start, />3D</);
    assert.match(start, />Blender</);
    assert.match(start, />Workshop</);

    openBrowserPage({ id: "web", title: "Example" });
    const page = rail();
    assert.match(page, /class="pane-web-frame"/);
    assert.match(page, /src="https:\/\/example.com\/desk"/);
    assert.match(page, /data-pane-snapshot="Desk page says hello"/);
    assert.match(page, /title="Example"/);
  } finally {
    closeBrowser();
    clearPanePage();
  }
});

test("navigating the pane updates the view the caller reads, and does not launch Chrome", async () => {
  clearPanePage();
  let launched = 0;
  const host = new BackgroundBrowserHost({
    userData: path.join("/tmp", "workhorse-pane-nav"),
    launcher: async () => {
      launched += 1;
      return { child: fakeChild() as unknown as ChildProcess };
    },
    mkdir: () => undefined,
  });
  try {
    assert.ok(host.showPane({ url: "https://example.com/desk", title: "Example", snapshot: "Desk page says hello" }));
    const moved = await host.runChromeTool({
      sessionId: "chat",
      tool: "browser_navigate",
      args: { url: "https://example.com/next" },
      permissionMode: "ask",
      sandbox: "off",
    });
    assert.equal(moved.ok, true);
    if (moved.ok) assert.equal(moved.content, "https://example.com/next");
    const snap = await host.runChromeTool({
      sessionId: "chat",
      tool: "browser_snapshot",
      args: {},
      permissionMode: "ask",
      sandbox: "off",
    });
    assert.equal(snap.ok, true);
    if (snap.ok) assert.equal(snap.content, "example.com\nhttps://example.com/next");
    assert.equal(readPanePage()?.url, "https://example.com/next");
    assert.equal(launched, 0);
  } finally {
    clearPanePage();
  }
});

test("an explicit real Chrome profile is not the desk pane", async () => {
  clearPanePage();
  const seen: BackgroundBrowserLaunchRequest[] = [];
  const host = new BackgroundBrowserHost({
    userData: path.join("/tmp", "workhorse-pane-real"),
    launcher: async (request) => {
      seen.push(request);
      return { child: fakeChild() as unknown as ChildProcess, profile: "desk" };
    },
    mkdir: () => undefined,
  });
  try {
    assert.ok(host.showPane({ url: "https://example.com/desk", snapshot: "Desk page says hello", screenshot: "shot-1" }));
    host.setDeskChromeAlways(true);
    const real = await host.runChromeTool({
      sessionId: "chat",
      tool: "chrome_snapshot",
      args: {},
      permissionMode: "always-approve",
      sandbox: "off",
      attachRealProfile: true,
      realProfileDir: "/tmp/explicit-chrome-profile",
    });
    assert.equal(real.ok, false);
    if (!real.ok) {
      assert.equal(real.message, "Chrome launched without a tool client.");
      assert.equal(real.message.includes("Desk page says hello"), false);
    }
    assert.equal(seen.length, 1);
    assert.equal(seen[0]?.attachRealProfile, true);
    assert.equal(seen[0]?.mode, "chrome");
    assert.equal(seen[0]?.realProfileDir, "/tmp/explicit-chrome-profile");
    assert.equal(readPanePage()?.snapshot, "Desk page says hello");
  } finally {
    clearPanePage();
  }
});

test("closing an inactive web tab drops the snapshot before the next tool read", () => {
  closeBrowser();
  try {
    assert.ok(openPaneWebPage("https://example.org/test"));
    openNewBrowserTab();
    assert.ok(readPanePage());
    closeBrowserPage("web");
    assert.equal(readPanePage(), null);
    assert.match(rail(), /aria-label="Address"/);
  } finally {
    closeBrowser();
    clearPanePage();
  }
});

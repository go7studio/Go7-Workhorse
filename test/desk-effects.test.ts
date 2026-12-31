import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import test from "node:test";
import { BackgroundBrowserHost } from "../electron/background-browser-host";
import { enqueueSession } from "../electron/session-queue";
import { driveComposer, subscribeComposerDrive, takeComposerDrive } from "../src/lib/composer-drive";
import { boundLinkRead } from "../src/lib/link-read";
import { readBridgeRecord, writeBridgeRecord } from "../electron/peer-inbox";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

test("the Dev bridge record identifies the install without changing a legacy record", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "desk-bridge-"));
  try {
    const file = path.join(dir, "state.json");
    const info = { url: "http://127.0.0.1:1", token: "fixture" };
    writeBridgeRecord(file, { ...info, install: "development", name: "Dev" });
    assert.equal(readBridgeRecord(file)?.install, "development");
    assert.equal(readBridgeRecord(file)?.name, "Dev");
    writeBridgeRecord(file, info);
    assert.equal(readBridgeRecord(file)?.install, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a sandboxed renderer can enforce the Link byte limit without Node globals", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "Buffer")!;
  try {
    Object.defineProperty(globalThis, "Buffer", { value: undefined, configurable: true });
    assert.deepEqual(boundLinkRead("🐴", 4), { text: "🐴" });
    assert.ok("error" in boundLinkRead("🐴", 3));
  } finally {
    Object.defineProperty(globalThis, "Buffer", descriptor);
  }
});

for (const stop of ["chat", "quit"] as const) {
  test(`a pending browser cannot appear after ${stop} cleanup`, { timeout: 3000 }, async () => {
    let ready!: () => void;
    const gate = new Promise<void>((resolve) => { ready = resolve; });
    let closed = 0;
    const host = new BackgroundBrowserHost({
      userData: "fixture", mkdir: () => {},
      launcher: async () => {
        await gate;
        return { child: new EventEmitter() as ChildProcess, close: () => { closed++; } };
      },
    });
    host.setChromeAccess("chat", "declined");
    const request = host.start({ sessionId: "chat" }, () => {});
    try {
      if (stop === "chat") host.stopSession("chat");
      else host.disposeAll();
      ready();
      assert.equal((await request).ok, false);
      assert.equal(closed, 1);
      assert.deepEqual(host.list(), []);
    } finally {
      host.disposeAll();
    }
  });
}


test("a failed turn cannot drop its successor or retain a settled queue", async () => {
  const tails = new Map<string, Promise<void>>();
  const calls: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const first = enqueueSession(tails, "A", async () => { throw new Error("failed"); });
  const second = enqueueSession(tails, "A", async () => { await gate; calls.push("second"); });
  await assert.rejects(first, /failed/);
  assert.ok(tails.has("A"));
  const third = enqueueSession(tails, "A", async () => { calls.push("third"); });
  await enqueueSession(tails, "B", async () => { calls.push("other"); });
  assert.deepEqual(calls, ["other"]);
  release();
  await Promise.all([second, third]);
  assert.deepEqual(calls, ["other", "second", "third"]);
  assert.equal(tails.size, 0);
  await assert.rejects(enqueueSession(tails, "C", async () => { throw new Error("last"); }));
  assert.equal(tails.size, 0);
});

test("composer remount cannot replay a delivered Enter or replace a newer draft", () => {
  const sent: string[] = [];
  const mount = (sessionId: string) => subscribeComposerDrive(drive => {
    if (drive.sessionId === sessionId && takeComposerDrive(drive.id) && drive.enter) sent.push(drive.text);
  });
  const first = driveComposer({ sessionId: "A", text: "once", caret: 4, enter: true });
  mount("B")();
  mount("A")();
  mount("A")();
  const unmount = mount("B");
  try {
    driveComposer({ sessionId: "B", text: "twice", caret: 5, enter: true });
    assert.equal(takeComposerDrive(first.id), false);
  } finally {
    unmount();
  }
  mount("B")();
  assert.deepEqual(sent, ["once", "twice"]);
});

test("ended browsers retain history without a live tool client", async () => {
  const empty = async () => "";
  const host = new BackgroundBrowserHost({
    userData: "fixture", mkdir: () => {},
    launcher: async () => ({
      child: new EventEmitter() as ChildProcess,
      tools: { navigate: empty, click: empty, fill: empty, snapshot: empty, readConsole: empty, screenshot: empty },
      close: async () => { throw new Error("already exited"); },
    }),
  });
  host.setChromeAccess("one", "declined");
  const opened = await host.start({ sessionId: "one" }, () => {});
  assert.ok(opened.ok);
  assert.equal(host.stopSession("two"), 0);
  assert.equal(host.stopSession("one"), 1);
  assert.equal(host.stopSession("one"), 0);
  const [ended] = host.list();
  assert.equal(ended.status, "killed");
  assert.deepEqual(host["slots"].get(ended.id), { session: ended });
});

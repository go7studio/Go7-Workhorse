import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test, { type TestContext } from "node:test";
import type { NativeImage } from "electron";
import { devRecording } from "../electron/dev-recording.ts";

async function fixture(t: TestContext, leaseMs?: number) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "frame-test-"));
  const request = path.join(directory, "frame.request");
  const output = path.join(directory, "frame.png");
  const state = { throttled: true, focused: false, reads: 0, stop: () => {} };
  const win = {
    isMinimized: () => true, isFocused: () => state.focused,
    getTitle: () => "Workhorse DEV", getNativeWindowHandle: () => Buffer.of(7,0,0,0,0,0,0,0),
    webContents: {
      isDestroyed: () => false, getBackgroundThrottling: () => state.throttled,
      setBackgroundThrottling: (value: boolean) => { state.throttled = value; },
      invalidate() {},
      async capturePage(...args: unknown[]) {
        assert.deepEqual(args, [undefined, { stayHidden: true, stayAwake: false }]);
        state.reads++;
        state.stop();
        return { isEmpty: () => false, getSize: () => ({ width: 960, height: 640 }),
          toPNG: () => Buffer.from("frame") } as NativeImage;
      },
    },
  };
  const recorder = devRecording(win, directory, leaseMs);
  t.after(async () => {
    recorder.end();
    await rm(directory, { recursive: true, force: true });
  });
  return { state, win, recorder, output, request };
}

test("one local request gives one hidden Dev frame and never overwrites a file", async t => {
  const { state, win, recorder, output, request } = await fixture(t);
  await writeFile(request, "");
  await assert.rejects(devRecording(win).frame());
  await assert.rejects(recorder.frame());
  recorder.begin();
  const first = recorder.frame();
  await assert.rejects(recorder.frame());
  assert.deepEqual(await first, { pid: process.pid, hwnd: "7", title: "Workhorse DEV",
    minimized: true, activated: false, width: 960, height: 640 });
  await assert.rejects(recorder.frame());
  assert.equal(state.reads, 1);
  assert.equal(await readFile(output, "utf8"), "frame");
  await writeFile(output, "keep");
  await writeFile(request, "");
  await assert.rejects(recorder.frame(), { code: "EEXIST" });
  assert.equal(await readFile(output, "utf8"), "keep");
});

test("stale requests, focus and a stopped session cannot produce screenshots", async t => {
  const { state, recorder, request, output } = await fixture(t);
  recorder.begin();
  await writeFile(request, "");
  await utimes(request, 100, 100);
  await assert.rejects(recorder.frame());
  await writeFile(request, "");
  state.focused = true;
  await assert.rejects(recorder.frame());
  assert.equal(state.reads, 0);
  state.focused = false;
  state.stop = recorder.end;
  await assert.rejects(recorder.frame());
  await assert.rejects(readFile(output), { code: "ENOENT" });
  assert.equal(state.throttled, true);
});

test("wakeups expire and restore only a throttling setting this session changed", async t => {
  const { state, recorder } = await fixture(t, 20);
  recorder.begin();
  recorder.begin();
  assert.equal(state.throttled, false);
  await delay(50);
  assert.equal(state.throttled, true);
  state.throttled = false;
  recorder.begin();
  recorder.end();
  assert.equal(state.throttled, false);
});

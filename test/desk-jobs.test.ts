import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { coalesceReads, runDeskJob, SweepGuard } from "../electron/desk-jobs-host";
import { pruneOrphanWorktrees } from "../electron/worktree-host";
import { repoWithWorktree } from "./worktree-fixtures";

test("a later open cancels a sweep and waits for its worker before reusing a directory", async () => {
  const guard = new SweepGuard();
  const calls: string[] = [];
  let release!: () => void;
  const scanning = guard.start(async stop => {
    calls.push("inspect");
    await new Promise<void>(resolve => { release = resolve; });
    if (Atomics.load(stop, 0)) calls.push("cancelled");
    else calls.push("remove");
  });
  await Promise.resolve();
  const opened = guard.open(async () => {
    calls.push("ensure");
    assert.equal(await guard.start(async () => "cleanup"), undefined);
    return 42;
  });
  assert.deepEqual(calls, ["inspect"]);
  release();
  assert.equal(await opened, 42);
  await scanning;
  assert.deepEqual(calls, ["inspect", "cancelled", "ensure"]);
  assert.equal(await guard.start(async () => "next"), "next");
});

test("the background sweep retains dirty and interrupted trees and checks cancellation at release", t => {
  const { root, wt, managed } = repoWithWorktree("automatic");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(wt, "tracked.txt");
  fs.writeFileSync(file, "new work");
  const sweep = () => pruneOrphanWorktrees(managed, [], { cleanOnly: true });
  assert.deepEqual(sweep().removed, []);
  assert.equal(fs.readFileSync(file, "utf8"), "new work");
  fs.writeFileSync(file, "original\n");
  const held = pruneOrphanWorktrees(managed, [], { cleanOnly: true, resumable: new Set(["sess_gone"]) });
  assert.deepEqual(held.removed, []);
  let checks = 0;
  const later = pruneOrphanWorktrees(managed, [], { cleanOnly: true, cancelled: () => ++checks > 1 });
  assert.deepEqual(later.removed, []);
  assert.ok(fs.existsSync(file));
  assert.deepEqual(sweep().removed, ["sess_gone"]);
});

test("a stopped or missing disk worker rejects without retrying on the main loop", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "desk-worker-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "fixture.mjs");
  const pick = { type: "selection", paths: [] } as const;
  const run = () => runDeskJob(file, { type: pick.type, paths: [] }, 500);
  await assert.rejects(run());
  fs.writeFileSync(file, 'setInterval(() => {}, 4000);');
  await assert.rejects(run(), /Timed out/);
  fs.writeFileSync(file, 'import { parentPort } from "node:worker_threads"; parentPort.postMessage({files: [], notice:"ok"})');
  assert.equal((await runDeskJob(file, { type: "selection", paths: [] }, 5000)).notice, "ok");
});

test("concurrent discovery shares work, invalidation detaches old reads and a failure can retry", async () => {
  let count = 0;
  const reads = coalesceReads(async (paths) => {
    count++;
    if (paths[0] === "fail") throw Error("offline");
    return count;
  });
  const one = reads.read(["a"]);
  assert.equal(reads.read(["a"]), one);
  reads.invalidate();
  const two = reads.read(["a"]);
  assert.equal(await one, 1);
  assert.equal(await two, 2);
  await assert.rejects(reads.read(["fail"]));
  assert.equal(await reads.read(["a"]), 4);
});

test("an unresponsive maintenance job refuses the open and still owns the directory", async () => {
  const guard = new SweepGuard(15);
  let finish!: () => void;
  const run = guard.start(() => new Promise<void>(resolve => { finish = resolve; }));
  await assert.rejects(guard.open(async () => assert.fail("overlap")), /maintenance is still running/);
  assert.equal(await guard.start(async () => "next"), undefined);
  finish();
  await run;
  assert.equal(await guard.open(async () => "available"), "available");
});

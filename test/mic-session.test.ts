import { test } from "node:test";
import assert from "node:assert/strict";
import { collectAudio, discardAudio, finishAudio, releaseTracks, restartDictation, stopRecognition } from "../src/lib/mic-session";

function recording(stop: (rec: MediaRecorder) => void) {
  return {
    state: "recording",
    stop(this: MediaRecorder) { stop(this); },
  } as MediaRecorder;
}

test("the last data event goes to the stopped recording, never to its successor", async () => {
  const first = recording(rec => queueMicrotask(() => {
    rec.ondataavailable?.({ data: new Blob(["final"]) } as BlobEvent);
    rec.onstop?.(new Event("stop"));
  }));
  const chunks = collectAudio(first);
  const end = finishAudio(first);
  const next = collectAudio(recording(() => {}));
  assert.equal(await end, true);
  assert.equal(await chunks[0]?.text(), "final");
  assert.deepEqual(next, []);
  assert.equal(first.ondataavailable, null);
  assert.equal(first.onstop, null);
});

test("unmount detaches restart callbacks, discards audio and releases every track despite errors", () => {
  let restarts = 0;
  const engine = {
    onresult: () => {}, onerror: () => {}, onend: () => { restarts++; },
    stop() { this.onend?.(); throw Error("closed"); },
  };
  stopRecognition(engine);
  assert.equal(restarts, 0);
  assert.equal(engine.onresult, null);
  assert.equal(engine.onerror, null);
  const old = recording(rec => {
    rec.ondataavailable?.({ data: new Blob(["discard"]) } as BlobEvent);
    throw Error("gone");
  });
  const chunks = collectAudio(old);
  discardAudio(old);
  assert.deepEqual(chunks, []);
  let stopped = false;
  releaseTracks({ getTracks: () => [
    { stop() { throw Error("closed"); } },
    { stop() { stopped = true; } },
  ] } as unknown as MediaStream);
  assert.ok(stopped);
});

test("recorders that never send stop, fail or throw settle and detach", async () => {
  for (const rec of [
    recording(() => {}),
    recording(r => r.onerror?.(new Event("error") as ErrorEvent)),
    recording(() => { throw Error("closed"); }),
  ]) {
    collectAudio(rec);
    assert.equal(await finishAudio(rec, 20), false);
    assert.equal(rec.onstop, null);
    assert.equal(rec.onerror, null);
    assert.equal(rec.ondataavailable, null);
  }
});

test("Stop or chat navigation during a device switch prevents an orphan restart", async () => {
  let live = true;
  const started: string[] = [];
  const bridge = {
    micDictateStop: async () => true,
    micDictateStart: async (id: string) => { started.push(id); return { ok: true as const }; },
  };
  const pending = restartDictation(bridge, "old", () => live);
  live = false;
  await pending;
  assert.deepEqual(started, []);
  await restartDictation(bridge, "current", () => true);
  assert.deepEqual(started, ["current"]);
  assert.match((await restartDictation({ ...bridge, micDictateStop: async () => false }, "bad", () => true))!, /stop/);
  assert.deepEqual(started, ["current"]);
});

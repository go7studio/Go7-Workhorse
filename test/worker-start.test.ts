import assert from "node:assert/strict";
import { test } from "node:test";
import { applySessionModelChange } from "../src/lib/session";
import { prepareWorkerStart, refuseWorkerStart } from "../src/lib/worker-start";
import type { AppState, Session } from "../src/lib/types";

function setup() {
  const child: Session = {
    id: "worker", parentId: "parent", provider: "grok", model: "grok-4.7", projectId: "one",
    mode: "ask", sandbox: "off", effort: null, title: "Worker", status: "idle", messages: [],
    contextUsed: 0, agentRun: { status: "running", runId: "run1", startedAt: 1, isolation: "shared" },
  };
  const parent = { ...child, id: "parent", agentRun: undefined, parentId: undefined,
    lineup: { rows: [{ childId: child.id, status: "running" }] } } as unknown as Session;
  let state = { sessions: [child, parent] } as AppState;
  let cancelled = false;
  const attempt = () => prepareWorkerStart("run1", () => state.sessions[0], () => cancelled, error => {
    state = refuseWorkerStart(state, child.id, "run1", "failed", error, 2);
  });
  return { state: () => state, stop: () => { cancelled = true; }, attempt };
}

test("a reassigned local worker launches with the new provider and no old vendor session", () => {
  const s = setup();
  const prior = { ...s.state().sessions[0]!, vendorSessionId: "old", vendorProvider: "grok" as const };
  s.state().sessions[0] = applySessionModelChange(prior, { provider: "codex", model: "new", effort: null });
  const calls: unknown[] = [];
  const attempt = s.attempt();
  assert.equal(attempt.start(() => {
    const row = s.state().sessions[0]!;
    calls.push([row.provider, row.model, row.vendorSessionId]);
  }), true);
  assert.equal(attempt.start(() => assert.fail()), false);
  attempt.reject("late");
  assert.equal(s.state().sessions[0]?.agentRun?.status, "running");
  assert.deepEqual(calls, [["codex", "new", undefined]]);
});

test("delayed folder replies cannot start or fail a stopped, replaced or removed worker", async () => {
  for (const change of ["stop", "replace", "remove", "cancel"]) {
    const s = setup();
    const attempt = s.attempt();
    let sent = false;
    const pending = Promise.resolve().then(() => attempt.start(() => { sent = true; }));
    const rows = s.state().sessions;
    if (change === "stop") s.stop(); // before React has applied the cancellation
    if (change === "replace") rows[0]!.agentRun!.runId = "run2";
    if (change === "cancel") rows[0]!.agentRun!.status = "cancelled";
    if (change === "remove") rows.shift();
    const snapshot = structuredClone(s.state());
    assert.equal(await pending, false);
    assert.equal(sent, false);
    attempt.reject("late failure");
    assert.deepEqual(s.state(), snapshot);
  }
});

test("a changed folder, refusal or thrown send settles both the run and the parent's row", () => {
  for (const change of ["folder", "refusal", "throw"]) {
    const s = setup();
    const attempt = s.attempt();
    let sent = false;
    if (change === "folder") s.state().sessions[0]!.projectId = "different";
    assert.equal(attempt.start(() => {
      sent = true;
      if (change === "throw") throw Error("private");
      return false;
    }), false);
    assert.equal(sent, change !== "folder");
    const [worker, parent] = s.state().sessions;
    assert.equal(worker?.agentRun?.status, "failed");
    assert.equal(parent?.lineup?.rows[0]?.status, "failed");
    assert.doesNotMatch(worker!.agentRun!.error!, /private/);
    assert.equal(attempt.start(() => assert.fail()), false);
  }
});

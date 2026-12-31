import { test } from "node:test";
import assert from "node:assert/strict";
import { restoreApprovals, restoreSessions } from "../src/lib/restore-sessions";
import { normalizeSession } from "../src/lib/session";

const raw = [
  { id: "first", title: "A", status: "running", createdAt: 10, messages: [] },
  null,
  { id: 17 },
  { id: "second", title: "B", createdAt: 30, messages: [] },
];

test("opening a desk yields without exposing incomplete rows or reordering valid chats", async () => {
  let pauses = 0, time = 0;
  const live = new Set<string>();
  const result = await restoreSessions(raw, live, () => false, async () => { pauses++; }, () => time += 10);
  assert.equal(pauses, 3);
  assert.deepEqual(result?.map(row => [row.id, row.title, row.status, row.messages]),
    raw.map(row => normalizeSession(row, live)).filter(row => !!row).map(row => [row.id, row.title, row.status, row.messages]));
});

test("a navigation during restoration cannot publish a partially populated desk", async () => {
  let abandoned = false, time = 0;
  const result = await restoreSessions(raw, new Set(), () => abandoned, async () => { abandoned = true; }, () => time += 10);
  assert.equal(result, null);
});

test("a live run keeps the existing synchronous normalization window", async () => {
  let time = 0;
  const result = await restoreSessions(raw, new Set(["first"]), () => false,
    async () => assert.fail("do not pause a running reload"), () => time += 10);
  assert.equal(result?.length, 2);
  assert.equal(result?.[0].status, normalizeSession(raw[0], new Set(["first"]))?.status);
});

test("restart drops unanswerable permission cards and pauses the interrupted goal", () => {
  const sessions = ["cold", "live", "orphan"].map(id =>
    normalizeSession({ id, provider: "grok", messages: [], status: "needs-input" })!);
  sessions[0].goal = { mode: "loop", objective: "Review", status: "active", rounds: 1, roundCap: 5 };
  const requests = ["cold", "live", "gone"].map(sessionId =>
    ({ id: sessionId, sessionId, provider: "grok" as const, tool: "read", detail: "" }));
  const remaining = restoreApprovals(sessions, [...requests, { ...requests[1], provider: "custom" }], new Set(["live"]));
  assert.deepEqual(remaining, [requests[1]]);
  assert.deepEqual(sessions.map(row => row.status), ["idle", "needs-input", "idle"]);
  assert.equal(sessions[0].goal?.status, "paused");
  assert.equal(sessions[0].messages.length, 0);
});

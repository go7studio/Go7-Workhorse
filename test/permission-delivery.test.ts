import { test } from "node:test";
import assert from "node:assert/strict";
import { PermissionDelivery, expirePermission } from "../src/lib/permission-delivery";
import type { PermissionRequest, Session } from "../src/lib/types";

const card = (): PermissionRequest => ({
  id: "ask", provider: "cursor", sessionId: "first", tool: "write", detail: "sample",
});

test("two permission surfaces share one answer, including while delivery is pending", async () => {
  const desk = new PermissionDelivery();
  const request = card();
  let resolve!: (b: boolean) => void;
  const sent: string[] = [];
  const first = desk.send(request, "deny", (req, action) => {
    sent.push(req.provider + "/" + req.sessionId + "/" + action);
    return new Promise(r => { resolve = r; });
  });
  assert.equal(desk.state(request), "sending");
  assert.equal(await desk.send(request, "once", () => assert.fail()), "duplicate");
  resolve(true);
  assert.equal(await first, "accepted");
  assert.equal(await desk.send(request, "session", () => assert.fail()), "duplicate");
  assert.deepEqual(sent, ["cursor/first/deny"]);
  assert.equal(await desk.send(card(), "once", async () => true), "accepted");
});

test("no transport, disconnect and timeout preserve a retry, elevation grants only one call", async () => {
  const desk = new PermissionDelivery();
  const request: PermissionRequest = { ...card(), kind: "elevate", elevate: {} };
  assert.equal(await desk.send(request, "session", () => undefined), "failed");
  assert.equal(await desk.send(request, "session", async () => { throw Error("offline"); }), "failed");
  assert.equal(await desk.send(request, "session", () => new Promise(() => {}), 10), "failed");
  assert.equal(await desk.send(request, "session", async (_, answer) => answer === "once"), "accepted");
});

test("expired permissions never grant access or consume a replacement card", async () => {
  const request = card();
  const other = { ...card(), id: "second" };
  const first = { id: "first", provider: "cursor", status: "needs-input", messages: [] } as unknown as Session;
  const state = { sessions: [first], pending: [request, other] };
  assert.equal(await new PermissionDelivery().send(request, "session", async () => false), "expired");
  const expired = expirePermission(state, request, "receipt");
  assert.equal(expired.sessions[0].status, "needs-input");
  assert.deepEqual(expired.pending, [other]);
  assert.equal(expired.sessions[0].permissionGrants, undefined);
  assert.equal(expired.sessions[0].messages[0].toolStatus, "failed");
  assert.equal(expirePermission(state, card(), "ignored"), state);
  const changed = { ...first, provider: "grok" as const };
  assert.equal(expirePermission({ ...state, sessions: [changed] }, request, "receipt").sessions[0], changed);
});

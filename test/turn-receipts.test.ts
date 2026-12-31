import assert from "node:assert/strict";
import { test } from "node:test";
import { Receipts, turnHeadline, type Dispatch, type WindowAck } from "../src/lib/turn-receipts";
import { stalePromptEvent } from "../src/lib/vendor-send";

const chat = { id: "one", model: "grok-4.7" };
const request: Dispatch = {
  type: "dispatch", sessionId: chat.id, assistantId: "a", provider: "grok",
  model: chat.model, effort: "medium", mode: "ask", sandbox: "workspace", servers: 1,
};

test("two rapid context changes, rejection, next turn and provider replacement", async () => {
  const desk = new Receipts();
  let done!: (ack: WindowAck) => void;
  const old = desk.changeWindow(chat, 500000, () => new Promise<WindowAck>(r => { done = r; }));
  assert.equal(desk.read("one").window?.status, "pending");
  const current = await desk.changeWindow(chat, 256000, async () => ({ status: "accepted", effective: 256000 }));
  done({ status: "accepted", effective: 500000 });
  assert.equal(await old, undefined);
  assert.equal(desk.read("one").window, current);
  const refused = await desk.changeWindow(chat, 500000, async () => ({ status: "rejected", effective: 256000 }));
  assert.equal(refused?.effective, 256000);
  assert.equal(refused?.requested, 500000);
  assert.equal((await desk.changeWindow(chat, 500000, () => undefined))?.status, "next");
  desk.applied("one", chat.model, 500000, 500000);
  assert.equal(desk.read("one").window?.status, "accepted");
  const stale = desk.changeWindow(chat, 256000, () => new Promise<WindowAck>(r => { done = r; }));
  desk.resetWindow(chat.id);
  done({ status: "accepted", effective: 256000 });
  assert.equal(await stale, undefined);
  assert.equal(desk.read("one").window, undefined);
  assert.equal((await desk.changeWindow(chat, 256000, async () => { throw Error("offline"); }))?.status, "rejected");
});

test("one identified terminal closes a turn, leaving owned background activity independent", () => {
  const desk = new Receipts();
  desk.dispatch(request);
  const label = () => turnHeadline({ status: "running" }, desk.read("one"));
  assert.equal(label(), "Starting");
  assert.equal(desk.observe("one", "a", "thought"), true);
  assert.equal(label(), "Working");
  assert.equal(desk.observe("one", "a", "permission"), true);
  assert.equal(turnHeadline({ status: "needs-input" }, desk.read("one")), "Needs you");
  assert.equal(desk.observe("one", "a", "chunk"), true);
  assert.equal(label(), "Answering");
  assert.equal(desk.observe("one", "a", "done"), true);
  assert.equal(label(), "Finishing");
  assert.equal(turnHeadline({ status: "idle" }, desk.read("one")), "");
  for (const kind of ["done", "thought", "error", "tool", "permission"]) {
    assert.equal(desk.observe("one", "a", kind), false);
    assert.equal(stalePromptEvent(kind, "a", "b"), true);
  }
  assert.equal(desk.ignored.repeated, 5);
  assert.equal(desk.observe("one", "a", "background-task"), true);
  assert.equal(desk.observe("one", "a", "usage"), true);
  desk.dispatch({ ...request, assistantId: "b" });
  assert.equal(label(), "Starting");
  assert.equal(desk.observe("one", "b", "done", true), true);
  assert.equal(label(), "Stopping");
});

test("receipt history is bounded independently of stored chat history", () => {
  const desk = new Receipts();
  for (let i = 0; i < 1000; i++) desk.dispatch({ ...request, sessionId: String(i) });
  assert.equal(desk.read("0").dispatch, undefined);
  assert.equal(desk.read("999").dispatch?.sessionId, "999");
});

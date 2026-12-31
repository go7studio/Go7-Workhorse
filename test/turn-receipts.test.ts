import assert from "node:assert/strict";
import { test } from "node:test";
import { applyStreamQueues, createStreamCommitScheduler } from "../src/lib/stream-commit";
import type { Session } from "../src/lib/types";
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

test("a completed promise accepts its final pipe reads only while the close is pending", () => {
  const desk = new Receipts();
  desk.dispatch(request);
  assert.equal(desk.observe("one", "a", "done"), true);
  for (const kind of ["thought", "tool", "chunk"]) {
    assert.equal(desk.observe("one", "a", kind, false, true), true);
    assert.equal(turnHeadline({ status: "running" }, desk.read("one")), "Finishing");
    assert.equal(stalePromptEvent(kind, "a", "b"), true, "a replacement turn still rejects the prior owner");
  }
  for (const kind of ["done", "error", "permission"]) {
    assert.equal(desk.observe("one", "a", kind, false, true), false);
  }
  for (const kind of ["thought", "tool", "chunk"]) {
    assert.equal(desk.observe("one", "a", kind, false, false), false);
  }
  for (const ending of ["done", "error"]) {
    desk.dispatch(request);
    desk.observe("one", "a", ending, ending === "done");
    assert.equal(desk.observe("one", "a", "chunk", false, true), false, "no drain after cancellation or failure");
  }
});

test("a covered chat settles the last pending delta without waiting for an animation frame", () => {
  for (const prefix of ["", "Part one. "]) {
    const desk = new Receipts();
    desk.dispatch(request);
    let session = { id: "one", messages: [
      { id: "a", role: "assistant", text: prefix, createdAt: 1 },
    ] } as Session;
    const chunkQueue: Record<string, string> = {};
    const commits = createStreamCommitScheduler(() => {
      session = applyStreamQueues({
        sessions: [session], chunkQueue, chunkTextModes: { one: "delta" }, thoughtQueue: {}, assistantIdFor: () => "a",
      }).sessions[0];
    }, { frame: () => 1, cancelFrame: () => {} });
    desk.observe("one", "a", "done");
    if (desk.observe("one", "a", "chunk", false, true)) {
      chunkQueue.one = "Last words.";
      commits.request();
    }
    commits.flushNow();
    assert.equal(session.messages[0].text, prefix + "Last words.");
  }
});

test("receipt history is bounded independently of stored chat history", () => {
  const desk = new Receipts();
  for (let i = 0; i < 1000; i++) desk.dispatch({ ...request, sessionId: String(i) });
  assert.equal(desk.read("0").dispatch, undefined);
  assert.equal(desk.read("999").dispatch?.sessionId, "999");
});

test("pending stop ignores late progress, offers retry and ends with the owned acknowledgement", async () => {
  const desk = new Receipts();
  desk.dispatch(request);
  assert.equal(desk.requestStop(chat.id, "older"), false);
  assert.equal(desk.requestStop(chat.id, "a", 5), true);
  desk.observe(chat.id, "a", "thought");
  assert.equal(turnHeadline({ status: "running" }, desk.read(chat.id)), "Stopping");
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.match(turnHeadline({ status: "running" }, desk.read(chat.id)), /retry Stop/);
  assert.ok(desk.observe(chat.id, "a", "done", true));
  assert.equal(desk.read(chat.id).phase, "stopped");
  assert.equal(desk.requestStop(chat.id, "a"), false);
});

test("custom requests wait for an output event before claiming work", () => {
  const desk = new Receipts();
  desk.dispatch({ ...request, provider: "custom" });
  const label = () => turnHeadline({ status: "running" }, desk.read(chat.id));
  assert.equal(label(), "Waiting for response");
  desk.observe(chat.id, "a", "usage");
  assert.equal(label(), "Waiting for response");
  desk.observe(chat.id, "a", "chunk");
  assert.equal(label(), "Answering");
});

test("Stop or replacement during a checkpoint or rewind prevents the actual provider call", async () => {
  for (const interrupt of ["stop", "replace", "access"]) {
    const desk = new Receipts();
    desk.prepare("one", "a");
    assert.equal(desk.read("one").dispatch, undefined);
    assert.equal(turnHeadline({ status: "running" }, desk.read("one")), "Starting");
    let launches = 0;
    const resume = Promise.resolve().then(() => {
      if (desk.invoke("one", "a")) launches++;
    });
    if (interrupt === "stop") assert.equal(desk.requestStop("one", "a"), false);
    if (interrupt === "replace") desk.prepare("one", "b");
    else desk.cancelPreparation("one");
    await resume;
    assert.equal(launches, 0);
    assert.equal(desk.preparing("one", "b"), interrupt === "replace");
  }
});

test("a delayed adapter receipt cannot undo Stop after invocation", () => {
  const desk = new Receipts();
  desk.prepare("one", "a");
  assert.ok(desk.invoke("one", "a"));
  assert.equal(desk.invoke("one", "a"), false);
  assert.ok(desk.requestStop("one", "a", 5));
  desk.dispatch(request);
  assert.equal(desk.read("one").phase, "stopping");
  assert.ok(desk.observe("one", "a", "done", true));
  assert.equal(desk.read("one").phase, "stopped");
});

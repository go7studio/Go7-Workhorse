import assert from "node:assert/strict";
import test from "node:test";
import { observeWorkedOpen, rememberWorkedOpen, workedIsOpen } from "../src/ui/worked-open";
import { stalePromptEvent } from "../src/lib/vendor-send";
import { peelPlanningPreamble } from "../src/lib/markdown";
import { displayWorkSteps, groupTranscript, groupWorkRows, isActiveWorkRow, playWorkEvents, type WorkStreamEvent } from "../src/lib/turns";

const body = "The installed package contains all expected files.";
const tool = { toolCallId: "read", title: "Read File", detail: "fixture", status: "completed" };

function work(events: WorkStreamEvent[]) {
  const block = groupTranscript(playWorkEvents(events)).find(item => item.type === "reply");
  assert.ok(block && block.type === "reply");
  return groupWorkRows(displayWorkSteps(block, { live: true }));
}

test("a partial or complete thinking tag with no answer never renders as final text", () => {
  for (const text of ["<think>Check the count.", "<think>Check the count.</think>"]) {
    for (const live of [true, false]) {
      const peeled = peelPlanningPreamble(text, live);
      assert.equal(peeled.body, "");
      assert.equal(peeled.thought, "Check the count.");
    }
  }
  assert.equal(peelPlanningPreamble("<think>Check the count.</think>" + body, true).body, body);
  assert.equal(peelPlanningPreamble(body, true).body, body);
});

test("a tool followed by a copy of the answer does not restore the copy as thinking", () => {
  const rows = work([{ kind: "tool", tool }, { kind: "thought", text: body }, { kind: "message", text: body }]);
  assert.deepEqual(rows.map(row => row.type), ["tools"]);
});

test("the first reply text retires automatic thought and completed tool expansion, not a running tool", () => {
  const thought = work([{ kind: "thought", text: "I need to check the file list before answering." }]);
  assert.equal(thought[0]?.type, "thought");
  assert.equal(isActiveWorkRow(thought, 0, true), true);
  assert.equal(isActiveWorkRow(thought, 0, true, true), false);
  for (const status of ["running", "completed"]) {
    const tools = work([{ kind: "tool", tool: { ...tool, status } }]);
    assert.equal(isActiveWorkRow(tools, 0, true, true), status === "running");
  }
});


test("old Grok callbacks after Steer cannot finish the replacement or write into its stream", () => {
  for (const type of ["chunk", "thought", "usage", "tool", "done", "error", "compact"]) {
    assert.equal(stalePromptEvent(type, "first", "replacement"), true);
    assert.equal(stalePromptEvent(type, "replacement", "replacement"), false);
    assert.equal(stalePromptEvent(type, undefined, "replacement"), false);
  }
  assert.equal(stalePromptEvent("background-task", "first", "replacement"), false);
});

test("expanded work updates the mounted reply once, stays local and releases observers", () => {
  const observed: boolean[] = [];
  const off = observeWorkedOpen("one", "a", () => observed.push(workedIsOpen("one", "a")));
  rememberWorkedOpen("one", "a", true);
  rememberWorkedOpen("one", "a", true);
  assert.equal(workedIsOpen("two", "a"), false);
  assert.equal(workedIsOpen("one", "b"), false);
  rememberWorkedOpen("one", "a", false);
  off();
  rememberWorkedOpen("one", "a", true);
  rememberWorkedOpen("one", "a", false);
  assert.deepEqual(observed, [true, false]);
});

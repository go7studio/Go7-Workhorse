import assert from "node:assert/strict";
import test from "node:test";
import {
  TOOL_REFUSAL_CONTINUATIONS,
  shouldContinueAfterToolRefusal,
  toolRefusalContinuation,
} from "../electron/grok-agent";

const refusal = "Start-Process does not run. Computer is off for this chat.";

test("a refusal with nothing said after it reopens the turn", () => {
  assert.equal(
    shouldContinueAfterToolRefusal({
      refusal,
      spokeAfterRefusal: false,
      operatorStopped: false,
      continuations: 0,
    }),
    true,
  );
});

test("speech after the refusal means the model already moved on", () => {
  assert.equal(
    shouldContinueAfterToolRefusal({
      refusal,
      spokeAfterRefusal: true,
      operatorStopped: false,
      continuations: 0,
    }),
    false,
  );
});

test("Stop is not undone by a refused command", () => {
  assert.equal(
    shouldContinueAfterToolRefusal({
      refusal,
      spokeAfterRefusal: false,
      operatorStopped: true,
      continuations: 0,
    }),
    false,
  );
});

test("a prompt that never refused a command is left alone", () => {
  assert.equal(
    shouldContinueAfterToolRefusal({
      refusal: null,
      spokeAfterRefusal: false,
      operatorStopped: false,
      continuations: 0,
    }),
    false,
  );
  assert.equal(
    shouldContinueAfterToolRefusal({
      refusal: "   ",
      spokeAfterRefusal: false,
      operatorStopped: false,
      continuations: 0,
    }),
    false,
  );
});

test("a launch that keeps getting refused does not reopen forever", () => {
  assert.equal(
    shouldContinueAfterToolRefusal({
      refusal,
      spokeAfterRefusal: false,
      operatorStopped: false,
      continuations: TOOL_REFUSAL_CONTINUATIONS - 1,
    }),
    true,
  );
  assert.equal(
    shouldContinueAfterToolRefusal({
      refusal,
      spokeAfterRefusal: false,
      operatorStopped: false,
      continuations: TOOL_REFUSAL_CONTINUATIONS,
    }),
    false,
  );
});

test("the continuation names the refusal and tells the model to keep going", () => {
  const text = toolRefusalContinuation(refusal);
  assert.match(text, /Start-Process does not run/);
  assert.match(text, /turn is still open/);
  assert.match(text, /Do not retry a refused launch/);
  assert.match(text, /Continue the task/);
});

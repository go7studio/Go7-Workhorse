import assert from "node:assert/strict";
import test from "node:test";
import { chatPreview, collapsePreviewLabel } from "../src/lib/session-bridge";
import { buildDeskContext, buildSessionPreface, buildTurnContext } from "../src/lib/context-preface";

test("collapsePreviewLabel strips a leading run of Preview:", () => {
  assert.equal(collapsePreviewLabel("Preview: Preview: hello"), "hello");
  assert.equal(collapsePreviewLabel("  preview:  task done  "), "task done");
  assert.equal(
    collapsePreviewLabel(
      'The preview is: "The preview is: "The preview is: "The preview is: ship the kill bar',
    ),
    "ship the kill bar",
  );
});

test("a second preview computation does not lengthen a snippet that already starts with Preview: Preview:", () => {
  const messages = [{ role: "assistant", text: "Preview: Preview: ship the fix" }];
  const first = chatPreview(messages);
  const second = chatPreview([{ role: "assistant", text: first }]);
  assert.equal(first, second);
  assert.equal(first, "ship the fix");
  assert.equal(first.length, "ship the fix".length);
});

test("buildDeskContext does not double-label an echoed preview prefix", () => {
  const desk = buildDeskContext({
    title: "Preview check",
    sidebar: "Grok · Ask",
    preview: "Preview: Preview: last turn",
  });
  assert.match(desk, /Preview \(last message snippet\): last turn/);
  assert.doesNotMatch(desk, /Preview: Preview:/);
});

test("buildDeskContext includes active model ID when set and omits auto or blank", () => {
  const withModel = buildDeskContext({
    title: "Test Chat",
    sidebar: "DGX Spark · High",
    preview: "",
    model: "qwen4-35b-a3b",
  });
  assert.match(
    withModel,
    /^- Active model \(this turn\): qwen4-35b-a3b \(authoritative — overrides any earlier message in this chat about which model is serving\)\.$/m,
  );

  for (const model of [undefined, "", "   ", "auto", "Auto"]) {
    const omitted = buildDeskContext({
      title: "Test Chat",
      sidebar: "Auto · High",
      preview: "",
      ...(model === undefined ? {} : { model }),
    });
    assert.doesNotMatch(omitted, /Active model \(this turn\):/);
  }
});

test("buildSessionPreface stays prompt-cache stable per model and updates on mid-chat switch", () => {
  const deepseekTurn = buildSessionPreface({
    sessionId: "sess_switch",
    cwd: "",
    folders: [],
    references: [],
    surface: "http",
    desk: {
      title: "Test Chat",
      sidebar: "DGX Spark · High",
      model: "deepseek-v4-flash-0731",
      preview: "First snippet",
    },
  });
  const qwenTurn1 = buildSessionPreface({
    sessionId: "sess_switch",
    cwd: "",
    folders: [],
    references: [],
    surface: "http",
    desk: {
      title: "Test Chat",
      sidebar: "DGX Spark · High",
      model: "qwen4-35b-a3b",
      preview: "Earlier deepseek snippet",
    },
  });
  const qwenTurn2 = buildSessionPreface({
    sessionId: "sess_switch",
    cwd: "",
    folders: [],
    references: [],
    surface: "http",
    desk: {
      title: "Test Chat",
      sidebar: "DGX Spark · High",
      model: "qwen4-35b-a3b",
      preview: "Completely different snippet",
    },
  });
  assert.equal(qwenTurn1, qwenTurn2);
  assert.notEqual(deepseekTurn, qwenTurn1);
  assert.match(deepseekTurn, /Active model \(this turn\): deepseek-v4-flash-0731/);
  assert.match(qwenTurn1, /Active model \(this turn\): qwen4-35b-a3b/);

  const noDeskTurn = buildTurnContext({
    cwd: "",
    folders: [],
    references: [],
    surface: "http",
    activeModel: "qwen4-35b-a3b",
  });
  assert.match(noDeskTurn, /Active model \(this turn\): qwen4-35b-a3b/);
});

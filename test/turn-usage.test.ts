import { test } from "node:test";
import assert from "node:assert/strict";
import { ClosedTurns } from "../src/lib/turn-usage";
import type { UsageDraft } from "../src/lib/types";

const owner = { id: "chat", projectId: "one-project", model: "one", provider: "custom" as const, customBotId: "bot-1" };
const bill: UsageDraft = {
  sessionId: "chat", model: "one", provider: "custom", inputTokens: 17, outputTokens: 5,
  cacheReadTokens: 0, cacheWriteTokens: 0, source: "turn",
};

test("terminal usage cannot spill into a new model or double book a closed turn", () => {
  const turns = new ClosedTurns();
  const closed = turns.close(owner, "a", bill)!;
  assert.equal(turns.lateBill(closed, bill), undefined);
  assert.equal(turns.read("chat", "b"), undefined);
  assert.equal(turns.read("other", "a"), undefined);
  const next = turns.close({ ...owner, model: "two", customBotId: "bot-2" }, "b", undefined)!;
  assert.notEqual(next.id, closed.id);
  assert.equal(turns.read("chat", "a"), undefined);
  assert.equal(turns.lateBill(next, { ...bill, source: "gauge" }), undefined);
  const late = turns.lateBill(next, { ...bill, model: "two", contextUsed: 23 });
  assert.equal(late?.customBotId, "bot-2");
  assert.equal(late?.contextUsed, undefined);
  assert.equal(turns.lateBill(next, bill), undefined);
});

test("a late real bill replaces a Cursor estimate under the original event ID", () => {
  const turns = new ClosedTurns();
  const closed = turns.close({ id: "chat", projectId: null, provider: "cursor", model: "composer" }, "a", { ...bill, source: "estimate" })!;
  assert.equal(turns.lateBill(closed, { ...bill, source: "estimate" }), undefined);
  const late = turns.lateBill(closed, { ...bill, provider: "cursor", model: "composer" });
  assert.equal(late?.inputTokens, 17);
  assert.equal(turns.read("chat", "a")?.id, closed.id);
  assert.equal(turns.lateBill(closed, bill), undefined);
});

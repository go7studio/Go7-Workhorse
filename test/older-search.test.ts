import { test } from "node:test";
import assert from "node:assert/strict";
import { combineOlder, olderResults } from "../src/lib/older-search";
import type { TranscriptSidecar } from "../src/lib/transcript-sidecar";

function sample(id: string): TranscriptSidecar {
  return {
    sessionId: id, total: 1, version: 1, rows: [{ index: 0, message: {
      id: "message", text: "remember this phrase", role: "assistant", createdAt: 10,
      kind: id === "thought" ? "thought" : undefined,
    } }],
  };
}

test("finds fully retired conversations and spilled thought rows, with no double count or removed chats", () => {
  const results = olderResults(["retired", "thought", "removed"], "PHRASE", sample, () => false)!;
  assert.equal(results.unavailable, 0);
  assert.equal(results.hits.length, 3);
  const headers = new Map(["retired", "thought"].map(id => [id, {
    id, header: "", title: id, project: "test", provider: "grok",
  }]));
  const list = combineOlder([{ ...results.hits[0], title: "recent" }], results.hits, headers);
  assert.deepEqual(list.map(hit => hit.title), ["recent", "thought"]);
  assert.equal(list[1].messageId, "message");
  assert.equal(list[1].snippet, "remember this phrase");
});

test("absent and mismatched files are reported, a cancelled query stops before another read", () => {
  const missing = olderResults(["x", "y"], "phrase", id => id === "x" ? null : sample("z"), () => false)!;
  assert.deepEqual(missing, { hits: [], unavailable: 2 });
  let calls = 0;
  const result = olderResults(["a", "b"], "phrase", id => { calls++; return sample(id); }, () => calls > 0);
  assert.equal(result, null);
  assert.equal(calls, 1);
});

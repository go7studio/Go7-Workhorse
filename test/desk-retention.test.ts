import assert from "node:assert/strict";
import test from "node:test";
import { createImageTextCache } from "../electron/image-text";
import { applyComposerDrafts, pruneComposerDrafts, type ComposerDraftSnap } from "../src/lib/chats";

test("image reads are bounded by recency, item count and total characters", () => {
  const cache = createImageTextCache(2, 6);
  cache.set("a", "one");
  cache.set("b", "bb");
  assert.equal(cache.get("a"), "one");
  cache.set("c", "x");
  assert.equal(cache.get("b"), undefined);
  cache.set("c", "1234");
  assert.equal(cache.get("a"), undefined);
  cache.set("d", "too large");
  cache.set("e", "");
  assert.equal(cache.get("d"), undefined);
  assert.equal(cache.get("e"), undefined, "retry an unsuccessful read next time");
  assert.equal(cache.get("c"), "1234");
  cache.set("c", "z");
  cache.set("e", "retry");
  assert.equal(cache.get("c"), "z");
  assert.equal(cache.get("e"), "retry");
});

test("closing a project releases its draft images and preserves live drafts including send tombstones", () => {
  const drafts: Record<string, ComposerDraftSnap> = {
    gone: { images: [{ id: "1", name: "x", mimeType: "image/png", data: "YWJj" }] },
    keep: { text: "keep this" },
    sent: {},
  };
  const sessions = [{ id: "keep", composerDraft: "" }, { id: "sent", composerDraft: "never resend" }];
  assert.equal(pruneComposerDrafts(drafts, sessions), true);
  assert.deepEqual(Object.keys(drafts), ["keep", "sent"]);
  assert.deepEqual(applyComposerDrafts(sessions, drafts).map(row => row.composerDraft), ["keep this", undefined]);
  assert.equal(pruneComposerDrafts(drafts, sessions), false);
  assert.equal(pruneComposerDrafts(drafts, []), true);
  assert.deepEqual(drafts, {});
});

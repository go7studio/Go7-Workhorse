import { checkpointSessions, worktreeKeepSet, worktreeResumableSet } from "../electron/state-persistence";
import { isTerminalWorker } from "../electron/transcript-store";
import assert from "node:assert/strict";
import test from "node:test";
import { createImageTextCache } from "../electron/image-text";
import { applyComposerDrafts, pruneComposerDrafts, type ComposerDraftSnap } from "../src/lib/chats";
import { viewTranscript, releaseTranscripts, matchesTranscript } from "../src/lib/transcript-sidecar";
import type { ChatMessage, Session } from "../src/lib/types";
import { normalizeSession } from "../src/lib/session";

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


function worker(id: string) {
  return { ...normalizeSession({ id, provider: "grok", model: "grok-4.7", messages: [] })!,
    id, transcriptSidecar: id + ".json", transcriptOffloaded: 1 };
}
const steps: ChatMessage[] = [{ id: "a", role: "assistant", kind: "thought", text: "step", createdAt: 1 }];

test("walking 624 retired workers only retains the open steps and never sends those to storage", () => {
  const cold: Session[] = Array.from({ length: 624 }, (_, i) => worker("worker" + i));
  let sessions = cold.slice();
  for (const [index, original] of cold.entries()) {
    sessions = releaseTranscripts(sessions, original.id);
    sessions[index] = viewTranscript(original, steps.slice());
    assert.equal(sessions.filter(s => s.messages.length).length, 1);
    assert.ok(releaseTranscripts(sessions)[index] === original);
  }
  assert.deepEqual(releaseTranscripts(sessions), cold);
  assert.equal(releaseTranscripts(cold), cold);
});

test("releasing a transcript preserves edits, new owners and replacement pointers", () => {
  const cold = worker("old");
  const open = viewTranscript(cold, steps.slice());
  const renamed = { ...open, title: "new" };
  assert.deepEqual(releaseTranscripts([renamed])[0], { ...cold, title: "new" });
  const edited = { ...open, messages: [...open.messages, { ...steps[0]!, id: "2" }] };
  const fork = { ...open, id: "new" };
  const pointer = { ...open, transcriptSidecar: "new.json", transcriptOffloaded: 3 };
  const live = [edited, fork, pointer];
  assert.equal(releaseTranscripts(live), live);
  assert.equal(releaseTranscripts([open], open.id)[0], open);
  assert.equal(open.transcriptSidecar, undefined);
});

test("a late, incomplete or foreign transcript cannot replace an open chat", () => {
  const original = worker("first");
  const file = { total: 1, sessionId: "first", version: 1, rows: [{ index: 0, message: steps[0]! }] };
  assert.equal(matchesTranscript(original, file), true);
  assert.equal(matchesTranscript(worker("second"), file), false);
  assert.equal(matchesTranscript(original, null), false);
  assert.equal(matchesTranscript(original, { ...file, rows: [] }), false);
});

test("confirmed checkpoints preserve folder and resume guards without retaining payloads", () => {
  const privateText = "not checkpoint metadata";
  const worker = {
    id: "hidden", hidden: true, transcriptSidecar: "side.json",
    agentRun: { status: "completed", finishedAt: 1000, prompt: privateText },
    composerDraft: privateText, composerImages: [{ data: privateText }],
  };
  const chat = { id: "chat", provider: "grok", vendorProvider: "grok", vendorSessionId: "resume", status: "idle" };
  const rows = [
    { ...chat, messages: [{ text: privateText }] },
    { ...worker, id: "retired", messages: [] },
    { ...worker, id: "partial", messages: [{ text: privateText }] },
    { ...worker, id: "stopped", agentRun: { status: "interrupted", startedAt: 99 } },
    { ...worker, id: "unknown" }, null, 42,
  ];
  const saved = checkpointSessions(rows);
  assert.equal(JSON.stringify(saved).includes(privateText), false);
  for (const now of [1200, 100_000]) {
    const opts = { now, keepMs: 500 };
    assert.deepEqual(worktreeKeepSet(saved, opts), worktreeKeepSet(rows, opts));
  }
  assert.deepEqual(worktreeResumableSet(saved), ["stopped"]);
  assert.deepEqual(saved.map(isTerminalWorker), rows.map(isTerminalWorker));
  for (const [key, value] of Object.entries(chat)) assert.equal((saved[0] as Record<string, unknown>)[key], value);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkpointsToRestore,
  dropRestoredCheckpoints,
  rememberFileCheckpoint,
  userIdsFromMessage,
  type RewindFileCheckpoint,
} from "../src/lib/rewind-checkpoint";

const messages = [
  { id: "u1", role: "user" },
  { id: "a1", role: "assistant" },
  { id: "u2", role: "user" },
  { id: "a2", role: "assistant" },
];

function touch(partial: Partial<RewindFileCheckpoint> & Pick<RewindFileCheckpoint, "userMessageId" | "path" | "body" | "at">): RewindFileCheckpoint {
  return {
    sessionId: "s",
    existed: true,
    ...partial,
  };
}

test("rewind restores the copy taken before the earliest dropped write", () => {
  let entries: RewindFileCheckpoint[] = [];
  entries = rememberFileCheckpoint(entries, touch({ userMessageId: "u1", path: "src\\App.ts", body: "one", at: 1 }));
  entries = rememberFileCheckpoint(entries, touch({ userMessageId: "u1", path: "src/App.ts", body: "one-changed", at: 2 }));
  entries = rememberFileCheckpoint(entries, touch({ userMessageId: "u2", path: "src/App.ts", body: "after-one", at: 3 }));
  entries = rememberFileCheckpoint(entries, touch({ userMessageId: "u2", path: "src/New.ts", body: "", existed: false, at: 4 }));
  assert.equal(entries.length, 3);
  const drop = userIdsFromMessage(messages, "u2");
  assert.deepEqual(drop, ["u2"]);
  const plan = checkpointsToRestore(entries, "s", drop);
  assert.equal(plan.length, 2);
  assert.equal(plan.find((item) => item.path.endsWith("App.ts"))?.body, "after-one");
  assert.equal(plan.find((item) => item.path.endsWith("New.ts"))?.existed, false);
  const kept = dropRestoredCheckpoints(entries, "s", drop);
  assert.equal(kept.length, 1);
  assert.equal(kept[0]?.userMessageId, "u1");
});

test("rewinding the first prompt drops every checkpoint for that chat", () => {
  const entries = [
    touch({ userMessageId: "u1", path: "a.ts", body: "", existed: false, at: 1 }),
    touch({ userMessageId: "u2", path: "a.ts", body: "from-u1", at: 2 }),
  ];
  const plan = checkpointsToRestore(entries, "s", userIdsFromMessage(messages, "u1"));
  assert.equal(plan.length, 1);
  assert.equal(plan[0]?.existed, false);
});

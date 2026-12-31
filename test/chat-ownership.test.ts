import assert from "node:assert/strict";
import { test } from "node:test";
import { canFlushQueuedHead, forkChat, moveChat } from "../src/lib/chats";
import { callerExecutionFolder } from "../src/lib/subagents";
import type { Session } from "../src/lib/types";

const source: Session = {
  id: "a", projectId: "old", title: "Example", status: "idle",
  provider: "grok", model: "grok-4.7", mode: "ask", sandbox: "off",
  effort: "high", contextUsed: 100, vendorSessionId: "continue-a", vendorProvider: "grok",
  messages: [{ id: "u", role: "user", text: "First", createdAt: 1 }],
  environment: { kind: "worktree", path: "old/tree", gitRoot: "old" },
  permissionGrants: [],
};

test("a fork copies the conversation, never the original chat's queued work or live handles", () => {
  const privateFields = [
    "queue", "goal", "backgroundBrowsers", "vendorTasks", "scheduledRuns", "ledger",
    "transcriptSidecar", "transcriptOffloaded", "permissionGrants", "chromeAccess",
    "team", "planRun", "contextCheckpoint", "lineup", "agentRun", "linkBridge",
  ];
  const running = {
    ...source, status: "running",
    ...Object.fromEntries(privateFields.map(key => [key, [{ id: "only-a" }]])),
  } as Session;
  const forked = forkChat([running], "a", "u", "b")!;
  assert.equal(canFlushQueuedHead(forked.session), false);
  for (const name of privateFields) {
    const field = name as keyof Session;
    assert.equal(forked.session[field], undefined, name);
    assert.deepEqual(forked.sessions.find(item => item.id === "a")?.[field], [{ id: "only-a" }]);
  }
  assert.equal(forked.session.messages[0]?.text, "First");
  assert.equal(forked.session.model, source.model);
  assert.notEqual(forked.session.messages[0]?.id, "u");
});

test("moving to another project resets the previous workspace, runtime and remembered grants", () => {
  const moved = moveChat([source], "a", "new")![0]!;
  assert.equal(callerExecutionFolder(moved, "new"), "new");
  assert.equal(moved.vendorSessionId, undefined);
  assert.equal(moved.vendorProvider, undefined);
  assert.equal(moved.permissionGrants, undefined);
  assert.equal(source.environment?.kind, "worktree");
  assert.equal(source.vendorSessionId, "continue-a");
});

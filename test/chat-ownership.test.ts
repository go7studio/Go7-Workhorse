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

test("moving a chat or its parent never changes the workspace under active work", () => {
  const pending: Partial<Session>[] = [
    { status: "running" },
    { status: "needs-input" },
    { agentRun: { status: "running", startedAt: 1, isolation: "shared" } },
    { queue: [{ id: "next", text: "Later", createdAt: 1 }] },
    { scheduledRuns: [{ id: "job", status: "pending", createdAt: 1, dueAt: 2, prompt: "Later" }] },
    { goal: { status: "active", objective: "Continue" } },
  ];
  for (const state of pending) {
    const child = { ...source, ...state, parentId: source.id, id: "worker" };
    const chats = [source, child];
    assert.equal(moveChat(chats, child.id, "new"), null);
    assert.equal(moveChat(chats, source.id, "new"), null);
    assert.equal(child.vendorSessionId, "continue-a");
    assert.equal(child.environment?.kind, "worktree");
    assert.equal(child.projectId, "old");
  }
});

test("a pending launch blocks only the chats that would move", () => {
  const child = { ...source, parentId: source.id, id: "worker" };
  const busy = new Set([child.id]);
  assert.equal(moveChat([source, child], source.id, "new", busy), null);
  const other = { ...child, projectId: "elsewhere", status: "running" as const };
  const moved = moveChat([source, other], source.id, "new", busy)!;
  assert.equal(moved[0]?.projectId, "new");
  assert.equal(moved[1], other);
  assert.ok(moveChat([source, child], source.id, "new", new Set()));
});

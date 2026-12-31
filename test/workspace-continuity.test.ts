import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSession } from "../src/lib/session";
import { applyEnvironmentChange } from "../src/lib/session-environment";
import type { AppState, SessionEnvironment } from "../src/lib/types";

const session = {
  ...normalizeSession({ id: "chat", projectId: "p", provider: "grok", model: "grok-4.7", messages: [] })!,
  vendorProvider: "grok" as const, vendorSessionId: "continue",
};
const state = {
  sessions: [session], activeSessionId: session.id,
  projects: [{ id: "p", folders: [{ path: "project" }] }],
} as unknown as AppState;
const worktree: SessionEnvironment = { kind: "worktree", path: "isolated", gitRoot: "project" };
const change = (current: AppState, next = worktree as SessionEnvironment) =>
  applyEnvironmentChange(current, session, "project", next, () => true);

test("selecting the current folder preserves vendor continuity and changing it resets only the intended chat", () => {
  assert.equal(change(state, { kind: "local" }), state);
  const changed = change(state);
  assert.equal(changed.sessions[0]?.environment, worktree);
  assert.equal(changed.sessions[0]?.vendorSessionId, undefined);
  assert.equal(changed.sessions[0]?.vendorProvider, undefined);
  assert.equal(session.vendorSessionId, "continue");
});

test("an old worktree result cannot overwrite a turn, a relink or another selection", () => {
  const stale: AppState[] = [
    { ...state, activeSessionId: "different" }, { ...state, sessions: [] }, { ...state, projects: [] },
    { ...state, projects: [{ ...state.projects[0]!, folders: [] }] },
    ...([{ status: "needs-input" }, { status: "running" }, { projectId: "moved" },
      { vendorSessionId: "resumed" }, { environment: { kind: "local" } }, { messages: [] }] as const)
      .map(patch => ({ ...state, sessions: [{ ...session, ...patch } as typeof session] })),
  ];
  for (const current of stale) assert.equal(change(current), current);
});

import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import test from "node:test";
import { createHotDeskMemory, prepareDeskSaveText } from "../electron/hot-desk-save";
import { normalizeSession } from "../src/lib/session";
import { normalizeSettings } from "../src/lib/settings";
import type { Store } from "../src/lib/store";
import {
  sameActivityPanelDesk,
  sameChromeAccessDesk,
  sameGoalBarDesk,
  samePermissionBarDesk,
  sameProfileHorseDesk,
  sameSheetDesk,
  sameSubagentRowDesk,
  selectActivityPanelDesk,
  selectChromeAccessDesk,
  selectGoalBarDesk,
  selectPermissionBarDesk,
  selectProfileHorseDesk,
  selectSheetDesk,
  selectSubagentRowDesk,
} from "../src/lib/store-select";
import type { Session } from "../src/lib/types";
import {
  CUSTOM_HTTP_SESSION_RULES,
  DESK_SPAWN_LAW,
  WORKHORSE_SESSION_RULES,
} from "../src/lib/workhorse-rules";

test("50x200 multi-worker stress hydration and hot streaming save stay bounded", () => {
  const baseTime = 1_795_000_000_000;
  const rawSessions = Array.from({ length: 50 }, (_, s) => {
    const messages = Array.from({ length: 200 }, (_, m) =>
      m % 3 === 0
        ? { id: `m_${s}_${m}`, role: "user", text: `Task ${m}`, createdAt: baseTime + m }
        : { id: `m_${s}_${m}`, role: "assistant", text: `Reply ${m} `.repeat(8), createdAt: baseTime + m },
    );
    const isWorker = s >= 38;
    return {
      id: `sess_${s}`,
      projectId: "proj_stress",
      ...(isWorker ? { parentId: "sess_0", hidden: true, workerName: `W${s - 37}` } : {}),
      title: isWorker ? `W${s - 37} · Slice ${s}` : `Chat ${s}`,
      provider: s % 2 === 0 ? "grok" : "codex",
      model: s % 2 === 0 ? "grok-4.7" : "gpt-5.3-codex",
      effort: "medium",
      mode: "always-approve",
      sandbox: "workspace",
      status: s === 0 ? "running" : "idle",
      createdAt: baseTime + s,
      messages,
      ...(isWorker ? { agentRun: { status: "completed", startedAt: baseTime, finishedAt: baseTime + 200, isolation: "shared" } } : {}),
    };
  });

  const liveRunIds = new Set(["sess_0"]);
  const t0 = performance.now();
  const normalized = rawSessions
    .map((raw) => normalizeSession(raw, liveRunIds))
    .filter((item): item is Session => item !== null);
  const hydrateMs = performance.now() - t0;
  assert.equal(normalized.length, 50);
  assert.ok(hydrateMs < 2000, `Expected 50x200 hydration < 2000ms, got ${hydrateMs.toFixed(1)}ms`);

  const state = {
    version: 1,
    activeSessionId: "sess_0",
    sessions: normalized,
    usage: [],
    settings: normalizeSettings({}),
  };
  const memory = createHotDeskMemory();
  const hooks = {
    protectSecrets: (s: Record<string, unknown>) => s,
    offloadFull: (s: Record<string, unknown>) => s,
    offloadOne: (s: unknown) => s,
  };

  const cold = prepareDeskSaveText(state, memory, hooks);
  assert.equal(cold.fullDeskReads, 1);
  assert.equal(cold.chatsRead, 50);

  const mutated = [...normalized];
  const head = mutated[0]!;
  mutated[0] = {
    ...head,
    status: "running",
    messages: [
      ...head.messages.slice(0, -1),
      { ...head.messages[head.messages.length - 1]!, text: `${head.messages[head.messages.length - 1]!.text} streaming` },
    ],
  };
  const hot = prepareDeskSaveText({ ...state, sessions: mutated }, memory, hooks);
  assert.equal(hot.fullDeskReads, 0);
  assert.equal(hot.chatsRead, 1);
});

test("narrow desk selectors ignore unrelated streaming token churn", () => {
  const settings = normalizeSettings({});
  const parent: Session = {
    id: "parent_1",
    projectId: "proj_1",
    title: "Parent",
    provider: "grok",
    model: "grok-4.7",
    effort: "medium",
    mode: "ask",
    sandbox: "workspace",
    status: "running",
    contextUsed: 0,
    archivedAt: null,
    messages: [{ id: "a1", role: "assistant", text: "Hello", createdAt: 2 }],
  };
  const worker: Session = {
    id: "worker_1",
    projectId: "proj_1",
    parentId: "parent_1",
    hidden: true,
    workerName: "Wren",
    title: "Wren · Slice",
    provider: "codex",
    model: "gpt-5.3-codex",
    effort: null,
    mode: "ask",
    sandbox: "workspace",
    status: "idle",
    contextUsed: 0,
    archivedAt: null,
    agentRun: { status: "completed", startedAt: 3, finishedAt: 4, isolation: "shared" },
    messages: [{ id: "wa1", role: "assistant", text: "Done", createdAt: 4 }],
  };
  const noop = () => undefined;
  const okNoop = () => ({ ok: true, message: "ok" });
  const baseStore = {
    activeSessionId: "parent_1",
    sessions: [parent, worker],
    pending: [],
    chromeAccessPrompt: null,
    sheet: null,
    usage: [],
    settings,
    answerPermission: noop,
    selectSession: noop,
    answerChromeAccess: noop,
    createProject: noop,
    addReference: noop,
    closeSheet: noop,
    grantPlanExternalAgents: noop,
    dropPlan: noop,
    send: noop,
    resumeAgentRun: okNoop,
    retryAgentRun: okNoop,
    reassignAgentRun: okNoop,
    cancelRun: noop,
    stopVendorTask: noop,
    dismissVendorTask: noop,
  } as unknown as Store;

  const streamedStore = {
    ...baseStore,
    sessions: [
      {
        ...parent,
        messages: [{ id: "a1", role: "assistant", text: "Hello world more tokens!", createdAt: 2 }],
      },
      worker,
    ],
  } as unknown as Store;

  assert.equal(
    samePermissionBarDesk(selectPermissionBarDesk(baseStore), selectPermissionBarDesk(streamedStore)),
    true,
  );
  assert.equal(
    sameChromeAccessDesk(selectChromeAccessDesk(baseStore), selectChromeAccessDesk(streamedStore)),
    true,
  );
  assert.equal(sameSheetDesk(selectSheetDesk(baseStore), selectSheetDesk(streamedStore)), true);
  assert.equal(
    sameProfileHorseDesk(selectProfileHorseDesk(baseStore), selectProfileHorseDesk(streamedStore)),
    true,
  );
  assert.equal(sameGoalBarDesk(selectGoalBarDesk(baseStore), selectGoalBarDesk(streamedStore)), true);
  assert.equal(
    sameSubagentRowDesk(
      selectSubagentRowDesk(baseStore, "worker_1"),
      selectSubagentRowDesk(streamedStore, "worker_1"),
    ),
    true,
  );
  assert.equal(
    sameActivityPanelDesk(selectActivityPanelDesk(baseStore), selectActivityPanelDesk(streamedStore)),
    true,
  );
});

test("harness prompt constants stay within documented bloat ceilings", () => {
  assert.ok(WORKHORSE_SESSION_RULES.length <= 7000, `WORKHORSE_SESSION_RULES too large: ${WORKHORSE_SESSION_RULES.length}`);
  assert.ok(CUSTOM_HTTP_SESSION_RULES.length <= 7000, `CUSTOM_HTTP_SESSION_RULES too large: ${CUSTOM_HTTP_SESSION_RULES.length}`);
  assert.ok(DESK_SPAWN_LAW.length <= 5000, `DESK_SPAWN_LAW too large: ${DESK_SPAWN_LAW.length}`);
});

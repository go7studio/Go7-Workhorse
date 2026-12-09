import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isLocalCustomUrl } from "../src/lib/custom-http-identity";
import {
  buildLineupJoinPrompt,
  finishedAssignmentSpawnError,
  isLocalCustomSession,
  LINEUP_FINISHED_NOTICE,
  lineupFinishedNotice,
  lineupJoinPrompt,
  MAX_FAILED_RECOVERY_WAVES,
  MAX_LOCAL_FOLLOWUP_WAVES,
  queueOpenPlanResume,
} from "../src/lib/lineup";
import { readyAfterCancel } from "../src/lib/plan";
import type { CustomBot, PlanRun, Session } from "../src/lib/types";

const parent = (patch: Partial<Session> = {}) => ({
  id: "parent", status: "idle", crewModes: ["orchestrate"],
  messages: [{ id: "request", role: "user", text: "Fix the panel", createdAt: 1 }],
  lineup: { id: "wave", folder: "project", startedAt: 2, notifiedAt: 5,
    rows: [{ childId: "worker", title: "Check panel", status: "completed", startedAt: 2, finishedAt: 4 }] },
  ...patch,
}) as Session;

test("ordinary completed and cancelled metered joins cannot mint another wave", () => {
  for (const status of ["completed", "cancelled"] as const) {
    const session = parent();
    session.lineup!.rows[0]!.status = status;
    assert.match(finishedAssignmentSpawnError(session)!, /new user request/);
    session.status = "running";
    session.messages.push({ id: "join-reply", role: "assistant", text: "Checking FAIL again", createdAt: 6 });
    assert.match(finishedAssignmentSpawnError(session)!, /new user request/);
  }
});

test("failed, timed-out, and interrupted waves allow bounded recovery spawns until the ceiling resets", () => {
  for (const status of ["failed", "timed-out", "interrupted"] as const) {
    const session = parent();
    session.lineup!.rows[0]!.status = status;
    assert.equal(finishedAssignmentSpawnError(session), undefined);
    session.status = "running";
    assert.equal(finishedAssignmentSpawnError(session), undefined);
  }

  const capped = parent();
  capped.lineup!.rows[0]!.status = "failed";
  const notice = lineupFinishedNotice(capped.lineup);
  for (let i = 0; i < MAX_FAILED_RECOVERY_WAVES; i++) {
    capped.messages.push({ id: `n_${i}`, role: "system", text: notice, createdAt: 10 + i });
    assert.equal(finishedAssignmentSpawnError(capped), undefined);
  }
  capped.messages.push({ id: "n_over", role: "system", text: notice, createdAt: 20 });
  assert.match(finishedAssignmentSpawnError(capped)!, /new user request/);

  capped.messages.push({ id: "ask2", role: "user", text: "Retry with narrower scope", createdAt: 30 });
  assert.equal(finishedAssignmentSpawnError(capped), undefined);
});

test("local custom models allow bounded follow-up spawns on completed or failed joins, but not cancelled or paused", () => {
  const completed = parent();
  assert.equal(finishedAssignmentSpawnError(completed, { localModel: true }), undefined);
  for (let i = 0; i < MAX_LOCAL_FOLLOWUP_WAVES; i++) {
    completed.messages.push({ id: `lw_${i}`, role: "system", text: LINEUP_FINISHED_NOTICE, createdAt: 10 + i });
    assert.equal(finishedAssignmentSpawnError(completed, { localModel: true }), undefined);
  }
  completed.messages.push({ id: "lw_over", role: "system", text: LINEUP_FINISHED_NOTICE, createdAt: 30 });
  assert.match(finishedAssignmentSpawnError(completed, { localModel: true })!, /new user request/);

  const cancelled = parent();
  cancelled.lineup!.rows[0]!.status = "cancelled";
  assert.match(finishedAssignmentSpawnError(cancelled, { localModel: true })!, /cancelled/);

  const paused = parent({ planRun: { status: "paused" } as Session["planRun"] });
  assert.match(finishedAssignmentSpawnError(paused, { localModel: true })!, /while the plan is running/);
});

test("new user work and initial parallel dispatch remain allowed", () => {
  const session = parent();
  session.messages.push({ id: "new", role: "user", text: "Fix the remaining issue", createdAt: 7 });
  assert.equal(finishedAssignmentSpawnError(session), undefined);
  assert.equal(finishedAssignmentSpawnError(parent({ lineup: undefined })), undefined);
  const running = parent();
  running.lineup!.rows[0]!.status = "running";
  assert.equal(finishedAssignmentSpawnError(running), undefined);
});

test("explicit mission continuation survives completion but not cancellation", () => {
  const mission = parent({ crewModes: ["mission"] });
  assert.equal(finishedAssignmentSpawnError(mission), undefined);
  mission.lineup!.rows[0]!.status = "cancelled";
  assert.match(finishedAssignmentSpawnError(mission)!, /cancelled/);
  const cancelled = parent({ lineup: undefined, agentRun: {
    status: "cancelled", startedAt: 2, finishedAt: 4, isolation: "shared",
  } });
  assert.match(finishedAssignmentSpawnError(cancelled)!, /cancelled/);
});

test("ordinary join instructions stop remote checker recursion but allow failed retries and local follow-up", () => {
  const doneLineup = parent().lineup!;
  assert.match(lineupJoinPrompt(doneLineup), /Do not spawn another worker or checker/);
  assert.match(
    lineupJoinPrompt(doneLineup, { localModel: true }),
    /may spawn a focused follow-up worker on this local model/,
  );

  const failedSession = parent();
  failedSession.lineup!.rows[0]!.status = "timed-out";
  assert.match(
    buildLineupJoinPrompt([failedSession], failedSession.id) ?? "",
    /may re-spawn or retry unfinished slices/,
  );

  const cancelledSession = parent();
  cancelledSession.lineup!.rows = [
    { childId: "w1", title: "Done slice", slice: "done", folder: "project", vendor: "Custom", status: "completed", startedAt: 2, finishedAt: 4 },
    { childId: "w2", title: "Stopped slice", slice: "stopped", folder: "project", vendor: "Custom", status: "cancelled", startedAt: 2, finishedAt: 4 },
  ];
  assert.match(
    buildLineupJoinPrompt([cancelledSession], cancelledSession.id, undefined, { localModel: true }) ?? "",
    /Do not spawn another worker or checker/,
  );

  for (let i = 0; i <= MAX_FAILED_RECOVERY_WAVES; i++) {
    failedSession.messages.push({ id: `cap_${i}`, role: "system", text: LINEUP_FINISHED_NOTICE, createdAt: 10 + i });
  }
  assert.match(
    buildLineupJoinPrompt([failedSession], failedSession.id) ?? "",
    /Do not spawn another worker or checker/,
  );
});

test("isLocalCustomUrl and isLocalCustomSession detect loopback, LAN, and Tailscale bots but exclude Grok Bot and cloud APIs", () => {
  assert.equal(isLocalCustomUrl("http://100.83.249.65:11434/v1"), true);
  assert.equal(isLocalCustomUrl("http://127.0.0.1:11434/v1"), true);
  assert.equal(isLocalCustomUrl("http://127.0.0.1:8787"), false);
  assert.equal(isLocalCustomUrl("https://api.deepseek.com/v1"), false);

  const bots: CustomBot[] = [
    { id: "spark", name: "DGX Spark", color: "#3b82f6", createdAt: 1, baseUrl: "http://100.83.249.65:11434/v1", model: "qwen4-35b-a3b", apiKey: "k", api: "openai-completions", contextWindow: 262144, enabled: true },
    { id: "cloud", name: "DeepSeek Cloud", color: "#10b981", createdAt: 1, baseUrl: "https://api.deepseek.com/v1", model: "deepseek-v4", apiKey: "k", api: "openai-completions", contextWindow: 128000, enabled: true },
    { id: "grokbot", name: "Grok Bot", color: "#f59e0b", createdAt: 1, baseUrl: "http://127.0.0.1:8787/v1", model: "grok-bot", apiKey: "k", api: "openai-completions", contextWindow: 128000, enabled: true },
  ];
  assert.equal(isLocalCustomSession({ provider: "custom", customBotId: "spark", model: "qwen4-35b-a3b" }, bots), true);
  assert.equal(isLocalCustomSession({ provider: "custom", model: "qwen4-35b-a3b" }, bots), true);
  assert.equal(isLocalCustomSession({ provider: "custom", customBotId: "cloud", model: "deepseek-v4" }, bots), false);
  assert.equal(isLocalCustomSession({ provider: "custom", customBotId: "grokbot", model: "grok-bot" }, bots), false);
  assert.equal(isLocalCustomSession({ provider: "grok", model: "grok-4.7" }, bots), false);
});

test("a live orchestrator can cancel Astra workers and spawn replacements in one turn", () => {
  const session = parent({
    provider: "codex",
    model: "gpt-6-astra",
    status: "running",
    messages: [
      {
        id: "steer",
        role: "user",
        text: "Cancel the Astra workers. Continue with Grok 4.7 and Claude Opus 5.5.",
        createdAt: 1,
      },
    ],
    lineup: {
      id: "wave",
      folder: "project",
      startedAt: 2,
      rows: [
        {
          childId: "w1",
          title: "Wren · slice",
          slice: "slice",
          folder: "project",
          status: "cancelled",
          startedAt: 2,
          finishedAt: 10,
          vendor: "Codex",
          model: "GPT-6-Astra",
        },
        {
          childId: "w2",
          title: "Dexter · slice",
          slice: "slice",
          folder: "project",
          status: "cancelled",
          startedAt: 2,
          finishedAt: 10,
          vendor: "Codex",
          model: "GPT-6-Astra",
        },
      ],
    },
  });
  assert.equal(finishedAssignmentSpawnError(session), undefined);
  session.lineup!.notifiedAt = 12;
  assert.match(finishedAssignmentSpawnError(session)!, /new user request/);
});

test("a running plan stays open after a cancelled lane, and a paused plan refuses the next hire", () => {
  const running = parent({
    planRun: { status: "running" } as Session["planRun"],
  });
  running.lineup!.rows[0]!.status = "cancelled";
  assert.equal(finishedAssignmentSpawnError(running), undefined);
  const paused = parent({
    planRun: { status: "paused" } as Session["planRun"],
  });
  paused.lineup!.rows[0]!.status = "cancelled";
  assert.match(finishedAssignmentSpawnError(paused)!, /while the plan is running/);
});

test("an idle chat with a running plan and a cancelled lane is resumed once", () => {
  const session = parent({
    status: "idle",
    planRun: { status: "running" } as Session["planRun"],
  });
  session.lineup!.rows[0]!.status = "cancelled";
  const once = queueOpenPlanResume([session], 20);
  assert.equal(once[0]?.queue?.length, 1);
  assert.match(once[0]!.queue![0]!.text, /cancelled lane/);
  assert.equal(once[0]?.queue?.[0]?.hideUser, true);
  assert.equal(once[0]?.lineup?.openResumeAt, 20);
  const twice = queueOpenPlanResume(once, 30);
  assert.equal(twice[0]?.queue?.length, 1);
});

test("a cancelled running step is ready for the next assign", () => {
  const plan = {
    id: "p",
    status: "running",
    title: "Ship",
    markdown: "",
    steps: [{
      id: "s1",
      title: "Build",
      details: "",
      status: "running",
      dependsOn: [],
      evidence: [],
      evidenceRequired: false,
      assignedSessionId: "worker",
    }],
    events: [],
    createdAt: 1,
    updatedAt: 1,
  } as unknown as PlanRun;
  const next = readyAfterCancel(plan, "s1", 50);
  assert.ok(next);
  assert.equal(next?.steps[0]?.status, "ready");
  assert.equal(next?.steps[0]?.assignedSessionId, undefined);
  const store = readFileSync(new URL("../src/lib/store.tsx", import.meta.url), "utf8");
  const body = store.slice(store.indexOf("const cancelRun"), store.indexOf("const quit"));
  assert.match(body, /readyAfterCancel/);
  assert.match(body, /queueOpenPlanResume/);
});

test("external Link runtimes can spawn follow-up waves on idle anchor chats even after All workers finished", () => {
  const anchor = parent({
    provider: "grok",
    model: "grok-4.7",
  });
  for (let i = 0; i <= MAX_LOCAL_FOLLOWUP_WAVES; i++) {
    anchor.messages.push({ id: `fin_${i}`, role: "system", text: LINEUP_FINISHED_NOTICE, createdAt: 10 + i });
  }
  assert.match(finishedAssignmentSpawnError(anchor)!, /new user request/);
  assert.equal(finishedAssignmentSpawnError(anchor, { externalRuntime: true }), undefined);

  // Even when a prior wave contained a cancelled worker row, an un-paused anchor chat stays reusable for external Link.
  anchor.lineup!.rows[0]!.status = "cancelled";
  assert.match(finishedAssignmentSpawnError(anchor)!, /cancelled/);
  assert.equal(finishedAssignmentSpawnError(anchor, { externalRuntime: true }), undefined);

  // Paused plan and cancelled parent run still block external runtime spawns.
  const paused = parent({ planRun: { status: "paused" } as Session["planRun"] });
  assert.match(finishedAssignmentSpawnError(paused, { externalRuntime: true })!, /while the plan is running/);
  const stopped = parent({
    lineup: undefined,
    agentRun: { status: "cancelled", startedAt: 2, finishedAt: 4, isolation: "shared" },
  });
  assert.match(finishedAssignmentSpawnError(stopped, { externalRuntime: true })!, /cancelled/);

  const store = readFileSync(new URL("../src/lib/store.tsx", import.meta.url), "utf8");
  assert.match(store, /externalRuntime:\s*exposure\s*===\s*"external-runtime"/);
});

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { handleWorkhorseRpc, missionPassAlreadyCarried, setWorkhorseDeskAsk } from "../electron/workhorse-mcp";
import { cohereOpenWaveMission, livePassForSpawn } from "../src/lib/store";
import type { MissionIteration, Session } from "../src/lib/types";

// Taken from the live desk on 2026-09-02, where five delegates in a row from
// one chat were answered with an old worker's status and spawned nothing.
const STALE: MissionIteration = {
  id: "mission_hkwuklxxlif3",
  mode: "adaptive",
  objective: "BRAIN CARRY GROK · pass 1 of 3.",
  acceptanceCriteria: ["pass1.json exists and check.py accepts it"],
  iteration: 1,
  maxIterations: 3,
  previousWorkerIds: [],
  phase: "scout",
};

/** A chat that finished a mission: the lineup keeps it, and the pass's worker is terminal. */
function deskWhereAMissionFinished(dir: string, workerStatus = "budget-exceeded"): string {
  const statePath = path.join(dir, "state.json");
  const linked = path.join(dir, "linked");
  mkdirSync(linked, { recursive: true });
  writeFileSync(statePath, JSON.stringify({
    settings: {},
    projects: [{ id: "project", folders: [{ path: linked }] }],
    sessions: [
      {
        id: "parent",
        title: "A chat that once ran a mission",
        provider: "grok",
        projectId: "project",
        // The turn this chat is delegating on. Since S11 every door that can
        // reach a spawn reads it, so a chat with no turn at all spawns nobody
        // — which is the law, not this test's subject.
        messages: [{ id: "u1", role: "user", text: "Put workers on this and report back." }],
        lineup: {
          id: "lineup_old",
          folder: linked,
          startedAt: 1,
          userText: "run the mission",
          mission: STALE,
          rows: [{ childId: "old_worker", title: "Nadia 7", status: workerStatus, folder: linked }],
        },
      },
      {
        id: "old_worker",
        title: "Nadia 7 · pass 1",
        provider: "grok",
        projectId: "project",
        parentId: "parent",
        hidden: true,
        messages: [],
        agentRun: { status: workerStatus, startedAt: 1, mission: STALE },
      },
    ],
  }));
  return statePath;
}

async function delegateAndCapture(statePath: string, args: Record<string, unknown>) {
  const previous = { profile: process.env.WORKHORSE_MCP_PROFILE, state: process.env.WORKHORSE_STATE_PATH };
  delete process.env.WORKHORSE_MCP_PROFILE;
  process.env.WORKHORSE_STATE_PATH = statePath;
  let seen: Record<string, unknown> | undefined;
  setWorkhorseDeskAsk(async (payload) => {
    seen = payload as unknown as Record<string, unknown>;
    return { text: JSON.stringify({ childSessionId: "fresh_worker" }) };
  });
  try {
    const result = (await handleWorkhorseRpc({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "workhorse_delegate", arguments: { fromSessionId: "parent", folder: path.dirname(statePath), ...args } },
    })) as { error?: { message?: string } };
    return { seen, error: result.error?.message };
  } finally {
    setWorkhorseDeskAsk(null);
    if (previous.profile === undefined) delete process.env.WORKHORSE_MCP_PROFILE;
    else process.env.WORKHORSE_MCP_PROFILE = previous.profile;
    if (previous.state === undefined) delete process.env.WORKHORSE_STATE_PATH;
    else process.env.WORKHORSE_STATE_PATH = previous.state;
  }
}

test("a plain delegate from a chat that finished a mission carries no mission of its own", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "wh-stale-mission-"));
  try {
    const { seen, error } = await delegateAndCapture(deskWhereAMissionFinished(dir), {
      task: "Review the diff on this branch and report what is wrong with it.",
    });
    assert.equal(error, undefined, error);
    assert.ok(seen, "the delegate must reach the desk at all");
    // Before the fix this was STALE, at iteration 1, so the desk found the
    // worker that had already run that pass and answered with its status.
    assert.equal(
      seen?.missionIteration,
      undefined,
      `a delegate that asked for no mission was handed ${JSON.stringify(seen?.missionIteration)}`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("asking for a loop still makes a mission, from the caller's own words", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "wh-stale-mission-loop-"));
  try {
    const { seen, error } = await delegateAndCapture(deskWhereAMissionFinished(dir), {
      task: "Build the thing in three passes.",
      loop: { acceptanceCriteria: ["the thing is built"], maxIterations: 3 },
    });
    assert.equal(error, undefined, error);
    const mission = seen?.missionIteration as MissionIteration | undefined;
    assert.ok(mission, "a loop still opens a mission");
    assert.notEqual(mission?.id, STALE.id, "and it is this caller's mission, not the chat's old one");
    assert.deepEqual(mission?.acceptanceCriteria, ["the thing is built"]);
    assert.equal(mission?.iteration, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a real continuation still joins its own mission, and does not mint a new one", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "wh-stale-mission-cont-"));
  const previous = { profile: process.env.WORKHORSE_MCP_PROFILE, state: process.env.WORKHORSE_STATE_PATH };
  try {
    const statePath = deskWhereAMissionFinished(dir, "completed");
    delete process.env.WORKHORSE_MCP_PROFILE;
    process.env.WORKHORSE_STATE_PATH = statePath;
    let spawn: Record<string, unknown> | undefined;
    setWorkhorseDeskAsk(async (payload) => {
      const ask = payload as unknown as Record<string, unknown>;
      // The continuation reads the finished wave before it asks for the next pass.
      if (ask.action === "await-agents") {
        return {
          text: JSON.stringify({
            running: [],
            reports: [{ childSessionId: "old_worker", status: "completed", mission: STALE, report: "pass 1 done" }],
          }),
        };
      }
      spawn = ask;
      return { text: JSON.stringify({ childSessionId: "pass_two" }) };
    });
    const result = (await handleWorkhorseRpc({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "workhorse_continue_mission",
        arguments: {
          fromSessionId: "parent",
          previousWorkerIds: ["old_worker"],
          previousPass: 1,
          remainingWork: "write pass2.json",
        },
      },
    })) as { error?: { message?: string } };
    assert.equal(result.error, undefined, result.error?.message);
    const mission = spawn?.missionIteration as MissionIteration | undefined;
    assert.ok(mission, "the continuation must still carry a mission");
    assert.equal(mission?.id, STALE.id, "and it is the SAME mission, not a fresh one");
    assert.equal(mission?.iteration, 2, "advanced by exactly one pass");
  } finally {
    setWorkhorseDeskAsk(null);
    if (previous.profile === undefined) delete process.env.WORKHORSE_MCP_PROFILE;
    else process.env.WORKHORSE_MCP_PROFILE = previous.profile;
    if (previous.state === undefined) delete process.env.WORKHORSE_STATE_PATH;
    else process.env.WORKHORSE_STATE_PATH = previous.state;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("continuation never inherits an automatically selected retired Opus", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "wh-retired-opus-cont-"));
  const previous = { profile: process.env.WORKHORSE_MCP_PROFILE, state: process.env.WORKHORSE_STATE_PATH };
  const cases: Array<{
    label: string;
    routingMode: "auto" | "manual";
    args: Record<string, unknown>;
    blocked?: boolean;
    provider?: string;
    model?: string;
  }> = [
    { label: "saved Auto", routingMode: "auto", args: {}, blocked: true },
    { label: "explicit reroute", routingMode: "auto", args: { route: "auto" } },
    { label: "replacement model", routingMode: "auto", args: { initialBrain: { provider: "claude", model: "claude-opus-5-5" } }, provider: "claude", model: "claude-opus-5-5" },
    { label: "manual choice", routingMode: "manual", args: {}, provider: "claude", model: "claude-opus-5" },
  ];
  try {
    delete process.env.WORKHORSE_MCP_PROFILE;
    for (const [index, entry] of cases.entries()) {
      const statePath = deskWhereAMissionFinished(path.join(dir, String(index)), "completed");
      const state = JSON.parse(readFileSync(statePath, "utf8")) as { sessions: Record<string, unknown>[] };
      Object.assign(state.sessions[1]!, {
        provider: "claude", model: "claude-opus-5", effort: "high", routingMode: entry.routingMode,
      });
      writeFileSync(statePath, JSON.stringify(state));
      process.env.WORKHORSE_STATE_PATH = statePath;
      const spawns: Record<string, unknown>[] = [];
      setWorkhorseDeskAsk(async (payload) => {
        const ask = payload as unknown as Record<string, unknown>;
        if (ask.action === "await-agents") {
          return { text: JSON.stringify({
            running: [],
            reports: [{ childSessionId: "old_worker", status: "completed", mission: STALE, report: "pass 1 done" }],
          }) };
        }
        spawns.push(ask);
        return { text: JSON.stringify({ childSessionId: "pass_two" }) };
      });
      const result = (await handleWorkhorseRpc({
        jsonrpc: "2.0", id: 100 + index, method: "tools/call",
        params: { name: "workhorse_continue_mission", arguments: {
          fromSessionId: "parent", previousWorkerIds: ["old_worker"], previousPass: 1,
          remainingWork: "Finish and verify the next pass.", ...entry.args,
        } },
      })) as { error?: { message?: string } };
      if (entry.blocked) {
        assert.match(result.error?.message ?? "", /Opus 5 is retired from Auto/, entry.label);
        assert.equal(spawns.length, 0, "retirement must be enforced before dispatch");
      } else {
        assert.equal(result.error, undefined, `${entry.label}: ${result.error?.message}`);
        assert.equal(spawns.length, 1, entry.label);
        assert.equal(spawns[0]?.provider, entry.provider, entry.label);
        assert.equal(spawns[0]?.model, entry.model, entry.label);
      }
    }
  } finally {
    setWorkhorseDeskAsk(null);
    if (previous.profile === undefined) delete process.env.WORKHORSE_MCP_PROFILE;
    else process.env.WORKHORSE_MCP_PROFILE = previous.profile;
    if (previous.state === undefined) delete process.env.WORKHORSE_STATE_PATH;
    else process.env.WORKHORSE_STATE_PATH = previous.state;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("only a pass running the same slice holds a spawn back; distinct slices fan out in parallel", () => {
  const pass = (status: string, title = "Casper · Complete street-brawl baseline verification") =>
    ([{ id: "w", parentId: "parent", workerName: "Casper", title, agentRun: { status, startedAt: 1, mission: STALE } }] as unknown as Session[]);
  assert.equal(livePassForSpawn(pass("running"), "parent", STALE)?.id, "w");
  assert.equal(livePassForSpawn(pass("running"), "parent", STALE, "complete street-brawl baseline verification")?.id, "w");
  assert.equal(livePassForSpawn(pass("running"), "parent", STALE, "Fold in prism-breaker game"), undefined);
  for (const done of ["completed", "failed", "interrupted", "timed-out", "cancelled", "budget-exceeded"]) {
    assert.equal(livePassForSpawn(pass(done), "parent", STALE), undefined, `${done} is last wave's work`);
  }
  const mixedWave = [
    { id: "w_done", parentId: "parent", workerName: "Otis", title: "Otis · Audit", agentRun: { status: "completed", startedAt: 1, mission: STALE } },
    { id: "w_live", parentId: "parent", workerName: "Casper", title: "Casper · Complete street-brawl baseline verification", agentRun: { status: "running", startedAt: 2, mission: STALE } },
  ] as unknown as Session[];
  assert.equal(livePassForSpawn(mixedWave, "parent", STALE, "Complete street-brawl baseline verification")?.id, "w_live");
  assert.equal(livePassForSpawn(mixedWave, "parent", STALE, "Fold in prism-breaker game"), undefined);
  assert.equal(livePassForSpawn(pass("running"), "someone-else", STALE), undefined, "another chat's pass is not this one");
  assert.equal(livePassForSpawn(pass("running"), "parent", { ...STALE, iteration: 2 }), undefined, "a different pass is not a duplicate");
});

// --- from the Lane 11 gate (Cursor Grok 4.6) ---

test("a pass a worker already carried to an end is spent", () => {
  const rows = (status: string) => [
    { id: "w", parentId: "parent", agentRun: { status, startedAt: 1, mission: { id: STALE.id, iteration: 1 } } },
  ];
  assert.equal(missionPassAlreadyCarried(rows("completed"), "parent", STALE), true);
  assert.equal(missionPassAlreadyCarried(rows("budget-exceeded"), "parent", STALE), true, "any end counts, not just a clean one");
  assert.equal(missionPassAlreadyCarried(rows("running"), "parent", STALE), false, "a pass still going has not been carried");
  assert.equal(
    missionPassAlreadyCarried(
      [
        { id: "w1", parentId: "parent", agentRun: { status: "completed", startedAt: 1, mission: { id: STALE.id, iteration: 1 } } },
        { id: "w2", parentId: "parent", agentRun: { status: "running", startedAt: 2, mission: { id: STALE.id, iteration: 1 } } },
      ],
      "parent",
      STALE,
    ),
    false,
    "a multi-worker pass stays open while a sibling is still running",
  );
  assert.equal(missionPassAlreadyCarried(rows("completed"), "someone-else", STALE), false, "another chat's worker is not this chat's pass");
  assert.equal(missionPassAlreadyCarried(rows("completed"), "parent", { ...STALE, iteration: 2 }), false, "a later pass is still to run");
  assert.equal(missionPassAlreadyCarried(undefined, "parent", STALE), false);
});

test("a Mission-mode chat does not re-enter the pass it already finished", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "wh-mission-mode-"));
  try {
    const statePath = deskWhereAMissionFinished(dir, "completed");
    const state = JSON.parse(readFileSync(statePath, "utf8")) as { sessions: Record<string, unknown>[] };
    // The chat is set to Mission mode, which is the one case that legitimately
    // reads the lineup — but its last pass is done.
    state.sessions[0].crewModes = ["mission"];
    writeFileSync(statePath, JSON.stringify(state));
    const { seen, error } = await delegateAndCapture(statePath, { task: "Something else entirely." });
    assert.equal(error, undefined, error);
    const mission = seen?.missionIteration as MissionIteration | undefined;
    assert.notEqual(
      mission?.id === STALE.id && mission?.iteration === 1,
      true,
      "re-entering a finished pass mints a twin of a worker that already did the work",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("parallel Orchestrate+Mission spawns share one open wave mission id and parent objective", () => {
  const parentObjective = "Run two adversarial deepseek checks on metrics and summarize.";
  const firstRequested: MissionIteration = {
    id: "mission_worker_1",
    mode: "adaptive",
    objective: "Check correctness and edge cases",
    acceptanceCriteria: ["The assigned task is complete and verified."],
    iteration: 1,
    maxIterations: 4,
    previousWorkerIds: [],
    phase: "scout",
  };
  const first = cohereOpenWaveMission({
    requested: firstRequested,
    parentUserText: parentObjective,
    isVisibleMissionParent: true,
  });
  assert.equal(first?.id, "mission_worker_1");
  assert.equal(first?.objective, parentObjective);

  const openLineup = { mission: first, notifiedAt: undefined };
  const second = cohereOpenWaveMission({
    requested: { ...firstRequested, id: "mission_worker_2", objective: "Adversarial failure hunt" },
    lineup: openLineup,
    parentUserText: parentObjective,
    isVisibleMissionParent: true,
  });
  const third = cohereOpenWaveMission({
    requested: { ...firstRequested, id: "mission_worker_3", objective: "Synthesize findings" },
    lineup: openLineup,
    parentUserText: parentObjective,
    isVisibleMissionParent: true,
  });
  assert.deepEqual(second, first);
  assert.deepEqual(third, first);

  const continued = cohereOpenWaveMission({
    requested: { ...first!, iteration: 2, previousWorkerIds: ["w1", "w2", "w3"] },
    lineup: { mission: first, notifiedAt: 12345 },
    parentUserText: parentObjective,
    isContinuation: true,
    isVisibleMissionParent: true,
  });
  assert.equal(continued?.iteration, 2);
  assert.deepEqual(continued?.previousWorkerIds, ["w1", "w2", "w3"]);
});

test("adversarial workers with colliding descriptions but distinct prompts or fresh seed are not collapsed", () => {
  const running = [
    {
      id: "w1",
      parentId: "parent",
      workerName: "Rufus",
      title: "Rufus · Adversarial check",
      messages: [{ id: "m1", role: "user", text: "Check package.json dependencies and scripts.", createdAt: 1 }],
      agentRun: { status: "running", startedAt: 1, mission: STALE },
    },
  ] as unknown as Session[];
  assert.equal(
    livePassForSpawn(running, "parent", STALE, "Adversarial check", {
      prompt: "Check AGENTS.md rules and safety constraints.",
    }),
    undefined,
  );
  assert.equal(
    livePassForSpawn(running, "parent", STALE, "Adversarial check", {
      prompt: "Check package.json dependencies and scripts.",
      seed: "fresh",
    }),
    undefined,
  );
  assert.equal(
    livePassForSpawn(running, "parent", STALE, "Adversarial check", {
      prompt: "Check package.json dependencies and scripts.",
    })?.id,
    "w1",
  );
});

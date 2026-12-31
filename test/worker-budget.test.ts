import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  applyWorkerBudgetUsage,
  beginAssignmentBudget,
  bookWorkerUsage,
  billedFreshInput,
  budgetThresholds,
  missionUsedTokens,
  needsBudgetHandoffTurn,
  nestedHelperBudget,
  NESTED_HELPER_TOKEN_BUDGET,
  nextBudgetRunState,
  parentBudgetRemaining,
  splitPassBudget,
  VERIFY_RESERVE_RATIO,
  CACHE_BILLED_RATIO,
  DEFAULT_WORKER_TOKEN_BUDGET,
} from "../src/lib/worker-budget";
import { finalizeTurnUsage } from "../src/lib/usage";
import { lineupJoinPrompt } from "../src/lib/lineup";
import { isParentTakeoverTool } from "../src/lib/project-edits";
import {
  crewHasParentTakeover,
  normalizeAgentRun,
  recordParentTakeover,
  expiredWorkerIds,
} from "../src/lib/subagents";
import type { Session } from "../src/lib/types";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("reading a 70k repo on the first meter does not spend a 70k ceiling", () => {
  const first = applyWorkerBudgetUsage(
    { tokenBudget: 70_000 },
    { inputTokens: 70_000, outputTokens: 500, cacheReadTokens: 0 },
  );
  assert.equal(first.exceeded, false);
  assert.equal(first.budgetBaseline, 70_000);
  assert.equal(first.usedTokens, 500);
});

test("input growth is cumulative; output is summed across turns", () => {
  // Output is what one turn produced, so it adds up. The old accounting kept
  // only the latest turn's output beside the growth and took the max of the
  // two, which is why fifty turns could report the size of one.
  const first = applyWorkerBudgetUsage(
    { tokenBudget: 70_000 },
    { inputTokens: 70_000, outputTokens: 500 },
  );
  assert.equal(first.usedTokens, 500);
  const second = applyWorkerBudgetUsage(
    { tokenBudget: 70_000, ...first },
    { inputTokens: 80_000, outputTokens: 2_000 },
  );
  assert.equal(second.exceeded, false);
  // 10,000 of growth + 2,500 of output across both turns.
  assert.equal(second.usedTokens, 12_500);
  const runaway = applyWorkerBudgetUsage(
    { tokenBudget: 70_000, ...second },
    { inputTokens: 80_000, outputTokens: 71_000 },
  );
  assert.equal(runaway.exceeded, true);
  assert.equal(runaway.usedTokens, 83_500);
});

test("many small turns still reach the ceiling", () => {
  // The defect in one test: a worker looping forever on modest turns. Under
  // max-of-one-turn its number sat at a few thousand no matter how long it
  // ran, so the brake could never engage.
  let run: Record<string, unknown> = { tokenBudget: 100_000 };
  let spend = applyWorkerBudgetUsage(run, { inputTokens: 50_000, outputTokens: 2_000 });
  for (let turn = 0; turn < 60; turn += 1) {
    run = { tokenBudget: 100_000, ...spend };
    spend = applyWorkerBudgetUsage(run, { inputTokens: 50_000, outputTokens: 2_000 });
  }
  assert.ok(spend.usedTokens > 100_000, `sixty turns must accumulate, got ${spend.usedTokens}`);
  assert.equal(spend.exceeded, true);
});

test("occupancy is not a spend, but a cached read is", () => {
  // billedFreshInput still names the uncached part — that has not changed.
  assert.equal(billedFreshInput({ inputTokens: 70_000, cacheReadTokens: 60_000 }), 10_000);
  const first = applyWorkerBudgetUsage(
    { tokenBudget: 5_000 },
    { inputTokens: 70_000, outputTokens: 200, cacheReadTokens: 60_000 },
  );
  // The prompt the worker arrived holding is still not charged: baseline.
  assert.equal(first.budgetBaseline, 10_000);
  // But re-reading 60k of context is billed, at the discounted rate. Counting
  // it at zero is what made a real worker's number a median 27x too low.
  assert.equal(first.cacheTokensTotal, 60_000);
  assert.equal(first.usedTokens, 200 + Math.round(60_000 * CACHE_BILLED_RATIO));
  assert.equal(first.exceeded, true, "18k of billed cache is past a 5k ceiling");
});

test("no ceiling never exceeds, warns, or reserves", () => {
  const next = applyWorkerBudgetUsage({}, { inputTokens: 200_000, outputTokens: 50_000 });
  assert.equal(next.exceeded, false);
  assert.equal(next.warn, false);
  assert.equal(next.reserveCrossed, false);
  assert.equal(next.phase, "produce");
  const decided = nextBudgetRunState({}, next, 1);
  assert.equal(decided.action, "none");
  assert.equal(decided.status, undefined);
  assert.equal(decided.notice, undefined);
});

test("the live usage path uses slice spend, not input plus output", () => {
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  // bookWorkerUsage is applyWorkerBudgetUsage, read from the committed run.
  assert.match(store, /bookWorkerUsage\(/);
  assert.match(store, /beginAssignmentBudget\(/);
  assert.doesNotMatch(store, /nextBudgetRunState\(/);
  assert.doesNotMatch(store, /BUDGET_HANDOFF_PROMPT/);
  assert.doesNotMatch(
    store,
    /usedTokens = Math\.max\(\s*liveSession\.agentRun\.usedTokens \?\? 0,\s*Math\.max\(0, event\.inputTokens\) \+ Math\.max\(0, event\.outputTokens\)/,
  );
  assert.doesNotMatch(
    store,
    /error: `Subagent exceeded its \$\{session\.agentRun\.tokenBudget\} token ceiling/,
  );
});

test("reserve is 15-20% and warn comes first", () => {
  assert.ok(VERIFY_RESERVE_RATIO >= 0.15 && VERIFY_RESERVE_RATIO <= 0.2);
  const { warnAt, reserveAt } = budgetThresholds(10_000);
  assert.equal(reserveAt, 8_200);
  assert.ok((warnAt ?? 0) < (reserveAt ?? 0));
  const mid = applyWorkerBudgetUsage({ tokenBudget: 10_000 }, { outputTokens: 7_200 });
  assert.equal(mid.warn, true);
  assert.equal(mid.reserveCrossed, false);
  assert.equal(mid.exceeded, false);
  const reserve = applyWorkerBudgetUsage({ tokenBudget: 10_000 }, { outputTokens: 8_200 });
  assert.equal(reserve.reserveCrossed, true);
  assert.equal(reserve.exceeded, false);
  const over = applyWorkerBudgetUsage({ tokenBudget: 10_000 }, { outputTokens: 10_001 });
  assert.equal(over.exceeded, true);
});

test("a ceiling on disk does not stop the run", () => {
  const spend = applyWorkerBudgetUsage({ tokenBudget: 10_000 }, { outputTokens: 8_500 });
  const next = nextBudgetRunState({ tokenBudget: 10_000 }, spend, 50);
  assert.equal(next.action, "none");
  assert.equal(next.status, undefined);
  assert.equal(next.notice, undefined);
  assert.equal(needsBudgetHandoffTurn({ tokenBudget: 10_000, budgetPhase: "verify" }), false);
  const over = applyWorkerBudgetUsage(
    { tokenBudget: 10_000, usedTokens: 10_500, budgetPhase: "verify", changedFiles: ["src/lib/store.tsx"] },
    { outputTokens: 10_500 },
  );
  const terminated = nextBudgetRunState(
    { tokenBudget: 10_000, usedTokens: 8_500, budgetPhase: "verify", changedFiles: ["src/lib/store.tsx"] },
    over,
    90,
  );
  assert.equal(terminated.action, "none");
  assert.equal(terminated.status, undefined);
});

test("one mission pass is not split by a token ceiling", () => {
  const first = splitPassBudget({
    tokenBudget: 100_000,
    mission: { iteration: 1, maxIterations: 3 },
  });
  assert.equal(first.tokenBudget, undefined);
  assert.equal(first.missionTokenBudget, undefined);
  const second = splitPassBudget({
    mission: { tokenBudget: 100_000, usedTokens: 33_333, iteration: 2, maxIterations: 3 },
  });
  assert.equal(second.tokenBudget, undefined);
});

test("a reused worker does not inherit the previous slice spend as a ceiling", () => {
  const prior = { tokenBudget: 100_000, usedTokens: 110_883, budgetBaseline: 70_000 };
  const unbound = beginAssignmentBudget(prior, {});
  assert.equal(unbound.tokenBudget, undefined);
  assert.equal(unbound.missionTokenBudget, undefined);
  assert.equal(unbound.lifetimeUsedTokens, 110_883);
  const spend = applyWorkerBudgetUsage(unbound, { inputTokens: 200_000, outputTokens: 50_000 });
  assert.equal(spend.exceeded, false);
  assert.equal(spend.reserveCrossed, false);
  const named = beginAssignmentBudget(prior, { tokenBudget: 20_000 });
  assert.equal(named.tokenBudget, undefined, "a requested ceiling is not written");
  assert.equal(named.lifetimeUsedTokens, 110_883);
  const firstMeter = applyWorkerBudgetUsage(named, { inputTokens: 200_000, outputTokens: 100 });
  assert.equal(firstMeter.usedTokens, 100);
  assert.equal(firstMeter.budgetBaseline, 200_000, "the inherited prompt is still not a spend");
  assert.equal(firstMeter.exceeded, false);
});

test("mission usedTokens is the sum of this mission’s assignment windows", () => {
  assert.equal(
    missionUsedTokens(
      [
        { agentRun: { mission: { id: "m1" }, usedTokens: 10 } },
        { agentRun: { mission: { id: "m1" }, usedTokens: 20 } },
        { agentRun: { mission: { id: "m2" }, usedTokens: 99 } },
      ],
      "m1",
    ),
    30,
  );
});

test("the live path does not send a token-budget handoff", () => {
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.doesNotMatch(store, /needsBudgetHandoffTurn/);
  assert.doesNotMatch(store, /BUDGET_HANDOFF_PROMPT/);
});

test("parent takeover is a recorded fact the UI and join can show", () => {
  const parent: Session = {
    id: "boss",
    projectId: "p1",
    provider: "grok",
    model: "grok-4.6",
    effort: "medium",
    title: "Orchestrator",
    titleLocked: true,
    mode: "ask",
    sandbox: "off",
    securityPolicy: { network: "allowed", root: "allowed" },
    environment: { kind: "local" },
    status: "idle",
    contextUsed: 0,
    messages: [],
  };
  const child: Session = {
    ...parent,
    id: "w1",
    parentId: "boss",
    hidden: true,
    title: "Wren · Slice",
    agentRun: {
      status: "completed",
      startedAt: 1,
      finishedAt: 2,
      isolation: "shared",
      executionOwner: "workhorse",
    },
  };
  const next = recordParentTakeover([parent, child], "boss", "Parent applied patch after handing the work to Workhorse.", 9);
  assert.equal(next[1]?.agentRun?.executionOwner, "parent");
  assert.equal(next[1]?.agentRun?.takeoverReason, "Parent applied patch after handing the work to Workhorse.");
  assert.equal(next[1]?.agentRun?.events?.[0]?.type, "takeover");
  assert.match(next[0]?.messages.at(-1)?.text ?? "", /Parent took over/);
  const plain = recordParentTakeover([{ ...parent, messages: [] }, child], "boss", "", 11);
  assert.equal(plain[0]?.messages.at(-1)?.text, "This chat took the work back.");
  assert.equal(crewHasParentTakeover(next, "boss"), true);
  const persisted = normalizeAgentRun(next[1]?.agentRun);
  assert.equal(persisted?.executionOwner, "parent");
  assert.match(
    lineupJoinPrompt(undefined, { parentTookOver: true }),
    /Do not claim a fully Workhorse-owned completion/,
  );
});

test("shell and patch tools on the parent are takeover tools; reads are not", () => {
  assert.equal(isParentTakeoverTool("Write"), true);
  assert.equal(isParentTakeoverTool("apply_patch"), true);
  assert.equal(isParentTakeoverTool("bash"), true);
  assert.equal(isParentTakeoverTool("run_terminal_command"), true);
  assert.equal(isParentTakeoverTool("Read"), false);
  assert.equal(isParentTakeoverTool("list_dir"), false);
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /recordParentTakeover/);
  assert.match(store, /isParentTakeoverTool/);
});

/**
 * A runtime limit used to stop the worker. Callers still may send timeoutSeconds,
 * and a persisted timeoutMs is still readable, but the desk does not kill on it.
 */
test("a worker past its runtime limit is expired, and one inside it is not", () => {
  const now = 1_000_000;
  const sessions = [
    { id: "over", agentRun: { status: "running", startedAt: now - 60_000, timeoutMs: 30_000 } },
    { id: "under", agentRun: { status: "running", startedAt: now - 10_000, timeoutMs: 30_000 } },
    { id: "exactly-at", agentRun: { status: "running", startedAt: now - 30_000, timeoutMs: 30_000 } },
    { id: "done", agentRun: { status: "completed", startedAt: now - 60_000, timeoutMs: 30_000 } },
    { id: "unbounded", agentRun: { status: "running", startedAt: now - 999_000 } },
    { id: "zero-limit", agentRun: { status: "running", startedAt: now - 999_000, timeoutMs: 0 } },
    { id: "no-start", agentRun: { status: "running", timeoutMs: 30_000 } },
    { id: "no-run" },
  ];
  assert.deepEqual(expiredWorkerIds(sessions, now), ["over"]);
  assert.deepEqual(expiredWorkerIds([], now), [], "an empty desk expires nothing");
});

test("the desk does not stop a worker on a runtime limit", () => {
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.doesNotMatch(
    store,
    /stopWorker\(id, "timed-out"\)/,
    "the desk sweep no longer kills workers whose clock has passed",
  );
  assert.doesNotMatch(store, /WORKER_DEADLINE_SWEEP_MS/, "the deadline sweep is gone");
  assert.match(store, /onPeerCancel\(\(\{ childSessionId, reason \}\) => stopWorker\(childSessionId, reason\)\)/,
    "caller-cancel still shares one terminal path");

  const main = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  assert.doesNotMatch(
    main,
    /reason: "timed-out"/,
    "a spawn wait bound answers the caller; it does not cancel the worker",
  );

  const mcp = readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8");
  const custom = readFileSync(path.join(ROOT, "electron", "custom-tools.ts"), "utf8");
  for (const [name, source] of [["electron/workhorse-mcp.ts", mcp], ["electron/custom-tools.ts", custom]] as const) {
    assert.doesNotMatch(
      source,
      /The desk stops the worker when it passes this/,
      `${name} no longer advertises a runtime kill`,
    );
    assert.match(
      source,
      /does not stop a worker on a runtime limit/,
      `${name} says timeoutSeconds is ignored, like tokenBudget`,
    );
  }
});

test("a nested helper gets a ceiling it can survive its first meter with", () => {
  // 5,000 was set when the meter counted a fraction of the work. After the
  // rewrite the same pass measures a median 27x larger, so the old cap killed
  // a helper before it read a file.
  assert.equal(nestedHelperBudget({}), NESTED_HELPER_TOKEN_BUDGET);
  assert.equal(NESTED_HELPER_TOKEN_BUDGET, 60_000);
  assert.ok(NESTED_HELPER_TOKEN_BUDGET > 5_000, "the old 5,000 cap is not the answer any more");

  // A request below the floor is raised to it: a caller asking for 5,000 is
  // asking with the old number in mind.
  assert.equal(nestedHelperBudget({ requested: 5_000 }), NESTED_HELPER_TOKEN_BUDGET);
  assert.equal(nestedHelperBudget({ requested: 1 }), NESTED_HELPER_TOKEN_BUDGET);
  // A larger request is honoured.
  assert.equal(nestedHelperBudget({ requested: 250_000 }), 250_000);
  // Junk falls back to the floor rather than to zero.
  assert.equal(nestedHelperBudget({ requested: 0 }), NESTED_HELPER_TOKEN_BUDGET);
  assert.equal(nestedHelperBudget({ requested: Number.NaN }), NESTED_HELPER_TOKEN_BUDGET);
  assert.equal(nestedHelperBudget({ requested: -10 }), NESTED_HELPER_TOKEN_BUDGET);
});

test("a helper can never be handed more than its parent has left", () => {
  // The helper spends the parent's pass, so the parent's remainder is the cap.
  assert.equal(nestedHelperBudget({ requested: 250_000, parentRemaining: 90_000 }), 90_000);
  assert.equal(nestedHelperBudget({ parentRemaining: 12_000 }), 12_000);
  // Never zero: a spent parent still yields a positive ceiling, because an
  // undefined or zero budget makes every stop a no-op.
  assert.equal(nestedHelperBudget({ parentRemaining: 0 }), NESTED_HELPER_TOKEN_BUDGET);
  assert.ok(nestedHelperBudget({ parentRemaining: 1 }) >= 1);

  // parentRemaining is the parent's ceiling minus what it has spent.
  assert.equal(parentBudgetRemaining({ tokenBudget: 100_000, usedTokens: 40_000 }), 60_000);
  assert.equal(parentBudgetRemaining({ tokenBudget: 100_000, usedTokens: 400_000 }), 0);
  // A parent with no ceiling of its own is read as carrying the default one,
  // so an unbounded parent cannot hand out an unbounded helper.
  assert.equal(parentBudgetRemaining(undefined), DEFAULT_WORKER_TOKEN_BUDGET);
  assert.equal(parentBudgetRemaining({}), DEFAULT_WORKER_TOKEN_BUDGET);
  assert.equal(parentBudgetRemaining({ usedTokens: 1_000 }), DEFAULT_WORKER_TOKEN_BUDGET - 1_000);
});

test("neither spawn door writes a nested token ceiling", () => {
  const mcp = readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8");
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  for (const [name, source] of [["electron/workhorse-mcp.ts", mcp], ["src/lib/store.tsx", store]] as const) {
    assert.doesNotMatch(source, /nestedHelperBudget\(\{/, `${name} does not assign a helper ceiling`);
    assert.doesNotMatch(source, /parentBudgetRemaining\(/, `${name} does not cap a helper on parent remainder`);
  }
});

test("FEATURES.md says the desk does not stop on a token ceiling or a runtime limit", () => {
  const features = readFileSync(path.join(ROOT, "docs", "FEATURES.md"), "utf8");
  assert.match(
    features,
    /does not stop a worker on a token ceiling or a runtime\s+limit/,
    "FEATURES.md says spend and runtime are visible, not a stop",
  );
  assert.match(features, /Billed spend for that chat and each orchestrated bot is on the left/);
  assert.doesNotMatch(features, /Runtime timeout still ends a run as timed-out/);
});

test("two usage reports that land before a render both reach the meter", () => {
  // The store read the run off its last rendered snapshot and wrote absolute
  // totals, so the second of two quick reports started from the same count
  // as the first and erased its output and cached tokens.
  const sessions = [
    { id: "worker", agentRun: { status: "running", outputTokensTotal: 100, cacheTokensTotal: 0 } },
    { id: "other", agentRun: { status: "running", outputTokensTotal: 7 } },
  ];
  const first = { inputTokens: 1_000, outputTokens: 50, cacheReadTokens: 0 };
  const second = { inputTokens: 1_000, outputTokens: 30, cacheReadTokens: 200 };
  const booked = bookWorkerUsage(bookWorkerUsage(sessions, "worker", first), "worker", second);
  assert.equal(booked[0]?.agentRun?.outputTokensTotal, 180, "both reports' output is on the meter");
  assert.equal(booked[0]?.agentRun?.cacheTokensTotal, 200);
  assert.equal(booked[1], sessions[1], "another worker is untouched");

  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(
    store,
    /bookWorkerUsage\(current\.sessions, draft\.sessionId,/,
    "the store books the report against the committed run, inside the updater",
  );
  assert.doesNotMatch(store, /bookWorkerUsage\(current\.sessions, event\.sessionId/);
  assert.equal(store.match(/\?\.\[0\]\?\.workerRunId/g)?.length, 3, "success, failure and interrupted turn settle the owner's meter");
  assert.doesNotMatch(store, /applyWorkerBudgetUsage\(liveSession\.agentRun, event\)/);
});

test("a worker books a settled bill once, without subtracting cached tokens twice", () => {
  const worker = { id: "worker", agentRun: { runId: "current", outputTokensTotal: 0, cacheTokensTotal: 0, budgetBaseline: undefined as number | undefined } };
  const request = { provider: "grok", model: "grok-4.7", inputTokens: 14000, outputTokens: 807, cacheReadTokens: 8192, source: "request" } as const;
  const turn = { ...request, source: "turn" } as const;
  const bill = finalizeTurnUsage([request, turn, { ...turn }]);
  const meter = { ...bill, freshInputTokens: bill.inputTokens };
  assert.equal(bookWorkerUsage([worker], "worker", meter, "previous")[0], worker);
  const once = bookWorkerUsage([worker], "worker", meter, "current");
  assert.equal(once[0]?.agentRun.outputTokensTotal, 807);
  assert.equal(once[0]?.agentRun.cacheTokensTotal, 8192);
  assert.equal(once[0]?.agentRun.budgetBaseline, 14000);
  const twoCalls = finalizeTurnUsage([request, { ...request }]);
  const next = bookWorkerUsage(once, "worker", { ...twoCalls, freshInputTokens: twoCalls.inputTokens }, "current");
  assert.equal(next[0]?.agentRun.outputTokensTotal, 2421);
  assert.equal(next[0]?.agentRun.cacheTokensTotal, 24576);
});

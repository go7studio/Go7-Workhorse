import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { buildVendorPreface } from "../src/lib/context-preface";
import { addLineupRow, buildLineupJoinPrompt, emptyLineup, formatAwaitAgentsSnapshot, lineupJoinFallback, lineupJoinPrompt, maybeEnqueueLineupJoin } from "../src/lib/lineup";
import { formatWorkerPrompt, subagentTurns } from "../src/lib/subagents";
import { buildTurnReceipt, displayRelativePath, hasUnresolvedToolFailure, isCheckCommand, isExecuteToolTitle } from "../src/lib/turn-receipt";
import { assessWorkerVerification } from "../src/lib/worker-verify";
import type { TranscriptBlock } from "../src/lib/turns";
import type { ChatMessage, Session } from "../src/lib/types";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeMsg(partial: Partial<ChatMessage> & { id: string }): ChatMessage {
  return {
    role: "assistant",
    text: "",
    createdAt: 1_700_000_000_000,
    ...partial,
  };
}

function makeReplyBlock(steps: TranscriptBlock extends infer U ? U extends { type: "reply"; steps: infer S } ? S : never : never): Extract<TranscriptBlock, { type: "reply" }> {
  const tools = steps.filter((s) => s.type === "tool").map((s) => s.message);
  const subagents = steps.filter((s) => s.type === "subagent").map((s) => s.message);
  return {
    type: "reply",
    assistant: makeMsg({ id: "msg_final", text: "Done." }),
    tools,
    compacts: [],
    thoughts: [],
    subagents,
    steps,
  };
}

test("orchestration join and worker prompts request root cause, changes, verification, and gaps", () => {
  const wave = addLineupRow(
    emptyLineup(path.join(ROOT, "app"), 1_700_000_000_000, "Audit UI"),
    {
      childId: "kid_1",
      title: "Wren · Layout",
      slice: "Layout",
      folder: path.join(ROOT, "app"),
      vendor: "grok",
      model: "grok-4.7",
      status: "completed",
      startedAt: 1_700_000_000_000,
    },
  );
  const join = lineupJoinPrompt(wave);
  assert.match(join, /Outcome & blockers/);
  assert.match(join, /How we got here/);
  assert.match(join, /Worker \| Model \| Slice \| Files \| Verified/);
  assert.match(join, /never hide skipped checks/);
  assert.match(join, /Start with blockers, then the rest/);

  const planJoin = lineupJoinPrompt(wave, { continuePlan: true });
  assert.doesNotMatch(planJoin, /How we got here/);

  const snapshot = formatAwaitAgentsSnapshot({ lineup: wave, wait: true });
  assert.match(snapshot, /Cover root cause\/decisions, changed files, exact checks run/);

  const workerBrief = formatWorkerPrompt({
    fromTitle: "Lead",
    project: "Workhorse",
    folder: ROOT,
    text: "Fix CSS",
  });
  assert.match(workerBrief, /CAUSE_OR_FINDING, DECISIONS/);
  assert.match(workerBrief, /CHANGED_FILES, CHECKS_RUN/);
  assert.match(workerBrief, /never omit skipped checks/);

  const strictBrief = formatWorkerPrompt({
    fromTitle: "Lead",
    project: "Workhorse",
    folder: ROOT,
    text: "Return only valid JSON.",
  });
  assert.doesNotMatch(strictBrief, /CAUSE_OR_FINDING/);

  const rootPreface = buildVendorPreface({ cwd: ROOT, folders: [ROOT], references: [], role: "orchestrator" });
  assert.match(rootPreface, /Reply contract on code or investigation turns/);
  const workerPreface = buildVendorPreface({ cwd: ROOT, folders: [ROOT], references: [], role: "worker" });
  assert.doesNotMatch(workerPreface, /Reply contract on code or investigation turns/);
  const unboundPreface = buildVendorPreface({ cwd: "", folders: [], references: [], role: "orchestrator" });
  assert.doesNotMatch(unboundPreface, /Reply contract on code or investigation turns/);
});

test("turn receipt detects unverified edits, passing/failing checks, and cross-platform relative paths", () => {
  assert.equal(isExecuteToolTitle("Execute"), true);
  assert.equal(isExecuteToolTitle("run_command"), true);
  assert.equal(isExecuteToolTitle("Edit"), false);
  assert.equal(isExecuteToolTitle("Read"), false);
  assert.equal(isExecuteToolTitle("workhorse_spawn_agent"), false);

  assert.equal(isCheckCommand("npm run verify"), true);
  assert.equal(isCheckCommand("npx tsc -p tsconfig.json --noEmit"), true);
  assert.equal(isCheckCommand("git status --short"), false);

  assert.equal(
    displayRelativePath("C:\\repo\\src\\ui\\SessionSetup.tsx", "C:\\repo"),
    "src/ui/SessionSetup.tsx",
  );
  assert.equal(
    displayRelativePath("/Users/dev/repo/src/styles/chat.3.css", "/Users/dev/repo"),
    "src/styles/chat.3.css",
  );

  // Plain Q&A turn produces no receipt.
  assert.equal(buildTurnReceipt(makeReplyBlock([])), null);

  // Edits without check commands honestly flag "No checks run".
  const unverified = buildTurnReceipt(
    makeReplyBlock([
      {
        type: "tool",
        message: makeMsg({
          id: "t1",
          kind: "tool",
          toolStatus: "completed",
          text: `Edit · ${path.join(ROOT, "src", "ui", "SessionSetup.tsx")}`,
        }),
      },
      {
        type: "tool",
        message: makeMsg({
          id: "t2",
          kind: "tool",
          toolStatus: "completed",
          text: `Edit · completed — ${path.join(ROOT, "src", "ui", "SessionSetup.tsx")}`,
        }),
      },
      {
        type: "tool",
        message: makeMsg({
          id: "t3",
          kind: "tool",
          toolStatus: "completed",
          text: `Write · completed — ${path.join(ROOT, "src", "lib", "turn-receipt.ts")}`,
        }),
      },
    ]),
    { cwd: ROOT },
  );
  assert.ok(unverified);
  assert.equal(unverified.files.length, 2);
  assert.equal(unverified.files[0]?.edits, 2);
  assert.equal(unverified.files[1]?.kind, "created");
  assert.equal(unverified.verifyState, "unverified");
  assert.equal(unverified.verifyLabel, "No checks run");

  // Passing checks after edits report passed count.
  const verified = buildTurnReceipt(
    makeReplyBlock([
      {
        type: "tool",
        message: makeMsg({
          id: "t1",
          kind: "tool",
          toolStatus: "completed",
          text: `Edit · ${path.join(ROOT, "src", "styles", "chat.3.css")}`,
        }),
      },
      {
        type: "tool",
        message: makeMsg({
          id: "t2",
          kind: "tool",
          toolStatus: "completed",
          text: "Execute · npm run verify",
          toolDetail: "npm run verify",
        }),
      },
    ]),
    { cwd: ROOT },
  );
  assert.ok(verified);
  assert.equal(verified.verifyState, "passed");
  assert.equal(verified.verifyLabel, "1 check passed");

  // Failed check or worker flags failed state.
  const failed = buildTurnReceipt(
    makeReplyBlock([
      {
        type: "tool",
        message: makeMsg({
          id: "t1",
          kind: "tool",
          toolStatus: "failed",
          text: "Execute · npx tsc --noEmit",
          toolDetail: "npx tsc --noEmit",
        }),
      },
    ]),
    { cwd: ROOT },
  );
  assert.ok(failed);
  assert.equal(failed.verifyState, "failed");
  assert.equal(failed.verifyLabel, "1 check failed");
});

test("TurnReceipt is wired into SessionPane and SessionSetup preserves InfoTip alongside fixed model well", () => {
  const pane = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  assert.match(pane, /from "\.\/TurnReceipt"/);
  assert.match(pane, /<TurnReceipt\b/);

  const setup = readFileSync(path.join(ROOT, "src", "ui", "SessionSetup.tsx"), "utf8");
  assert.match(setup, /from "\.\/InfoTip"/);
  assert.match(setup, /setup-model-well/);
  assert.match(setup, /setup-model-filter/);
  assert.match(setup, /setup-model-count/);
});

test("TurnReceipt rolls up worker changedFiles, overlaps, uncommitted worktrees, and non-red interruption states", () => {
  const editedFile = path.join(ROOT, "src", "lib", "routing.ts");
  const receipt = buildTurnReceipt(
    makeReplyBlock([]),
    {
      cwd: ROOT,
      workers: [
        {
          childId: "kid_1",
          name: "Wren",
          status: "timed-out",
          changedFiles: [editedFile],
          conflictFiles: ["src/lib/store.tsx"],
          leftInFolder: 2,
        },
        {
          childId: "kid_2",
          name: "Finch",
          status: "cancelled",
          leftInFolder: 1,
        },
        {
          childId: "kid_3",
          name: "Lark",
          status: "budget-exceeded",
        },
      ],
    },
  );
  assert.ok(receipt);
  assert.deepEqual(receipt.files.map((file) => file.displayPath), ["src/lib/routing.ts"]);
  assert.equal(receipt.verifyState, "unverified");
  assert.equal(receipt.verifyLabel, "No checks run");
  assert.deepEqual(receipt.conflicts, ["src/lib/store.tsx"]);
  assert.equal(receipt.uncommittedCount, 3);
});

test("Phase 1 UI/wiring keeps empty-body TurnReceipt, live WorkPopout states, vendor-neutral join fallback, and correlated settlement", () => {
  const pane = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  assert.match(pane, /:\s*!live\s*\?\s*\(\s*<TurnReceipt\b/);

  const popout = readFileSync(path.join(ROOT, "src", "ui", "WorkPopout.tsx"), "utf8");
  assert.match(popout, /namedWorkSummary/);
  assert.match(popout, /toolStatusFailed/);
  assert.match(popout, /"cancelled"/);
  assert.match(popout, /"timed out"/);
  assert.match(popout, /"stopped"/);

  const fallbackLineup = addLineupRow(
    emptyLineup(ROOT, 1_700_000_000_000, "Audit UI"),
    {
      childId: "c1",
      title: "Worker 1",
      slice: "Slice 1",
      folder: ROOT,
      vendor: "codex:gpt-5.6-sol",
      status: "failed",
      report: "429 Too Many Requests: rate limit exceeded",
      startedAt: 1_700_000_000_000,
    },
  );
  const fallbackText = lineupJoinFallback(fallbackLineup);
  assert.doesNotMatch(fallbackText, /MiniMax/);
  assert.match(fallbackText, /Rate limits hit some workers/);

  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /\bchildSettlingRef\b/);
  assert.match(store, /\bdoneCorrelationId\b/);
});

test("turn receipt enforces check-after-edit order, latest write status, echo rejection, and per-worker worktree paths", () => {
  const cwd = path.join(ROOT, "repo");
  const editMsg = (id: string, file: string, status: "completed" | "failed" = "completed"): ChatMessage => ({
    id,
    role: "assistant",
    kind: "tool",
    text: `Edit · ${status} — ${file}`,
    toolStatus: status,
    toolDetail: JSON.stringify({ file_path: file }),
    createdAt: 1_700_000_000_000,
  });
  const cmdMsg = (id: string, command: string, status: "completed" | "failed" = "completed"): ChatMessage => ({
    id,
    role: "assistant",
    kind: "tool",
    text: status === "failed" ? `Execute \`${command}\` · failed` : `Execute \`${command}\` · completed`,
    toolStatus: status,
    toolDetail: command,
    createdAt: 1_700_000_000_000,
  });

  // 1. TDD: fail -> edit -> pass settles as passed.
  const tdd = buildTurnReceipt(
    makeReplyBlock([
      { type: "tool", message: cmdMsg("c1", "npm test", "failed") },
      { type: "tool", message: editMsg("e1", path.join(cwd, "src", "a.ts")) },
      { type: "tool", message: cmdMsg("c2", "npm test", "completed") },
    ]),
    { cwd },
  )!;
  assert.equal(tdd.verifyState, "passed");
  assert.equal(tdd.verifyLabel, "1 check passed");

  // 2. Stale check: pass -> later edit settles as unverified.
  const staleCheck = buildTurnReceipt(
    makeReplyBlock([
      { type: "tool", message: cmdMsg("c1", "npm test", "completed") },
      { type: "tool", message: editMsg("e1", path.join(cwd, "src", "a.ts")) },
    ]),
    { cwd },
  )!;
  assert.equal(staleCheck.verifyState, "unverified");
  assert.equal(staleCheck.verifyLabel, "No checks run");

  // 3. Regression: pass -> later fail settles as failed.
  const regression = buildTurnReceipt(
    makeReplyBlock([
      { type: "tool", message: cmdMsg("c1", "npm test", "completed") },
      { type: "tool", message: cmdMsg("c2", "npm test", "failed") },
    ]),
    { cwd },
  )!;
  assert.equal(regression.verifyState, "failed");
  assert.equal(regression.verifyLabel, "1 check failed");

  // 4. Unrecovered failed write masks neither failure; later successful write clears it.
  const unrecoveredWrite = buildTurnReceipt(
    makeReplyBlock([
      { type: "tool", message: editMsg("e1", path.join(cwd, "src", "a.ts"), "failed") },
      { type: "tool", message: cmdMsg("c1", "npm test", "completed") },
    ]),
    { cwd },
  )!;
  assert.equal(unrecoveredWrite.verifyState, "failed");
  assert.equal(unrecoveredWrite.verifyLabel, "1 edit failed");
  assert.equal(unrecoveredWrite.files[0]?.failed, true);

  const recoveredWrite = buildTurnReceipt(
    makeReplyBlock([
      { type: "tool", message: editMsg("e1", path.join(cwd, "src", "a.ts"), "failed") },
      { type: "tool", message: editMsg("e2", path.join(cwd, "src", "a.ts"), "completed") },
      { type: "tool", message: cmdMsg("c1", "npm test", "completed") },
    ]),
    { cwd },
  )!;
  assert.equal(recoveredWrite.verifyState, "passed");
  assert.equal(recoveredWrite.files[0]?.failed, false);

  // 5. Echo-only command and non-execute Read tool never qualify as verification evidence.
  const echoOnly = buildTurnReceipt(
    makeReplyBlock([
      { type: "tool", message: editMsg("e1", path.join(cwd, "src", "a.ts"), "completed") },
      { type: "tool", message: cmdMsg("c1", 'echo "npm test"', "completed") },
    ]),
    { cwd },
  )!;
  assert.equal(echoOnly.checks.length, 0);
  assert.equal(echoOnly.verifyState, "unverified");

  const readTool: ChatMessage = {
    id: "r1",
    role: "assistant",
    kind: "tool",
    text: "Read package.json · completed",
    toolStatus: "completed",
    toolDetail: "npm test",
    createdAt: 1_700_000_000_000,
  };
  assert.equal(assessWorkerVerification([readTool], "npm test"), null);
  assert.equal(assessWorkerVerification([cmdMsg("c1", 'echo "npm test"', "completed")], "npm test"), null);

  // 6. Per-worker folder separation & uncommitted worktree counts.
  const multiWt = buildTurnReceipt(makeReplyBlock([]), {
    cwd,
    workers: [
      { childId: "w1", name: "Wren", status: "completed", folder: path.join(ROOT, "wt1"), changedFiles: ["src/index.ts"], leftInFolder: 2 },
      { childId: "w2", name: "Lark", status: "completed", folder: path.join(ROOT, "wt2"), changedFiles: ["src/index.ts"], leftInFolder: 3 },
    ],
  })!;
  assert.equal(multiWt.files.length, 2);
  assert.equal(multiWt.uncommittedCount, 5);
  assert.equal(multiWt.uncommittedWorktrees, 2);

  // 7. hasUnresolvedToolFailure ignores earlier failed write once recovered.
  assert.equal(
    hasUnresolvedToolFailure([
      editMsg("e1", path.join(cwd, "src", "a.ts"), "failed"),
      editMsg("e2", path.join(cwd, "src", "a.ts"), "completed"),
    ]),
    false,
  );
  assert.equal(hasUnresolvedToolFailure([editMsg("e1", path.join(cwd, "src", "a.ts"), "failed")]), true);
});

test("correlationId gating isolates reused children in joins, stamps joinLineupId, and bounds historical subagentTurns", () => {
  const folder = path.join(ROOT, "repo");
  let wave = emptyLineup(folder, 1_700_000_000_000, "Verify correlation");
  wave = addLineupRow(wave, {
    childId: "kid_1",
    correlationId: "corr_wave_1",
    title: "Wren · Slice 1",
    slice: "Slice 1",
    folder,
    vendor: "codex:gpt-5.6-sol",
    status: "completed",
    report: "Completed slice 1.",
    startedAt: 1_700_000_000_000,
    finishedAt: 1_700_000_005_000,
  });

  const baseSession = (partial: Partial<Session> & { id: string }): Session => ({
    title: partial.id,
    projectId: "p1",
    provider: "codex",
    model: "gpt-5.6-sol",
    effort: null,
    mode: "ask",
    sandbox: "workspace",
    status: "idle",
    contextUsed: 0,
    messages: [],
    ...partial,
  });

  const parent = baseSession({ id: "parent_1", lineup: wave, status: "idle" });
  const reusedChild = baseSession({
    id: "kid_1",
    parentId: "parent_1",
    agentRun: {
      role: "helper",
      isolation: "shared",
      status: "running",
      correlationId: "corr_wave_2",
      startedAt: 1_700_000_010_000,
      changedFiles: ["src/other-wave-secret.ts"],
      conflictFiles: ["src/other-conflict.ts"],
    },
    messages: [
      makeMsg({ id: "m1", role: "user", text: "Slice 1 task", createdAt: 1_700_000_000_000 }),
      makeMsg({ id: "m2", role: "assistant", text: "Wave 1 answer", createdAt: 1_700_000_002_000 }),
      makeMsg({ id: "m3", role: "user", text: "Slice 2 task", createdAt: 1_700_000_010_000 }),
      makeMsg({ id: "m4", role: "assistant", text: "Wave 2 live answer", createdAt: 1_700_000_012_000 }),
    ],
  });

  const prompt = buildLineupJoinPrompt([parent, reusedChild], "parent_1")!;
  assert.doesNotMatch(prompt, /other-wave-secret\.ts/);
  assert.doesNotMatch(prompt, /other-conflict\.ts/);

  const afterJoin = maybeEnqueueLineupJoin([parent, reusedChild], "parent_1", 1_700_000_015_000);
  const queuedParent = afterJoin.find((s) => s.id === "parent_1")!;
  assert.equal(queuedParent.queue?.[0]?.joinLineupId, wave.id);

  const bounded = subagentTurns(reusedChild, 1_700_000_000_000, 1_700_000_010_000);
  assert.deepEqual(
    bounded.map((t) => t.id),
    ["m1", "m2"],
  );
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { lineupJoinPrompt } from "../src/lib/lineup";
import { reassignCandidates, workerCanReassign, workerCanRetry } from "../src/lib/orchestration-ui";
import { normalizeSession } from "../src/lib/session";
import { normalizeSettings } from "../src/lib/settings";
import { normalizeAgentRun } from "../src/lib/subagents";
import type { ChatMessage, DeskLineup, Session } from "../src/lib/types";
import {
  dismissVendorTaskInList,
  normalizeVendorTasks,
  parseVendorBackgroundTask,
  stopVendorTaskInList,
} from "../src/lib/vendor-tasks";
import {
  assessWorkerVerification,
  formatVerificationBadge,
  formatVerificationJoinLine,
  unverifiedResult,
  verificationFromExec,
} from "../src/lib/worker-verify";
import { deskCss } from "./desk-css";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

test("assessWorkerVerification inspects only current turn tools for matching verifyCommand", () => {
  const prevAndCurrent: ChatMessage[] = [
    {
      id: "u1",
      role: "user",
      text: "First pass",
      createdAt: 1,
    },
    {
      id: "t1",
      role: "assistant",
      kind: "tool",
      text: "Bash — npm test",
      toolDetail: "npm test",
      toolStatus: "completed",
      createdAt: 2,
    },
    {
      id: "u2",
      role: "user",
      text: "Second pass",
      createdAt: 3,
    },
    {
      id: "t2",
      role: "assistant",
      kind: "tool",
      text: "Bash — npm run build",
      toolDetail: "npm run build",
      toolStatus: "completed",
      createdAt: 4,
    },
  ];
  assert.equal(assessWorkerVerification(prevAndCurrent, "npm test", 100), null);

  const passed = assessWorkerVerification(prevAndCurrent, "npm   run   build", 100);
  assert.deepEqual(passed, {
    command: "npm   run   build",
    status: "passed",
    exitCode: 0,
    source: "worker-tool",
    checkedAt: 100,
  });

  const failedMessages: ChatMessage[] = [
    ...prevAndCurrent,
    {
      id: "t3",
      role: "assistant",
      kind: "tool",
      text: "Bash",
      toolDetail: "npm run build\nError: broken",
      toolStatus: "failed",
      createdAt: 5,
    },
  ];
  const failed = assessWorkerVerification(failedMessages, "npm run build", 200);
  assert.equal(failed?.status, "failed");
  assert.equal(failed?.source, "worker-tool");
  assert.ok(failed?.output?.includes("Error: broken"));
});

test("verificationFromExec, unverifiedResult, badges, join output, and persistence", () => {
  const ok = verificationFromExec("npx tsc --noEmit", { ok: true, exitCode: 0, output: "done", timedOut: false }, 50);
  assert.equal(ok.status, "passed");
  assert.equal(ok.exitCode, 0);
  assert.equal(ok.source, "harness");
  assert.equal(formatVerificationBadge(ok)?.tone, "pass");
  assert.equal(formatVerificationBadge(ok)?.label, "Verified");
  assert.match(formatVerificationJoinLine(ok), /^verify: PASSED/);

  const timedOut = verificationFromExec("npm test", { ok: false, exitCode: null, output: "hanging...", timedOut: true }, 60);
  assert.equal(timedOut.status, "failed");
  assert.equal(timedOut.exitCode, 124);
  assert.equal(formatVerificationBadge(timedOut)?.label, "Verify failed (124)");
  assert.match(formatVerificationJoinLine(timedOut), /^verify: FAILED exit=124/);

  const missing = unverifiedResult("npm test", 70);
  assert.equal(missing.status, "unverified");
  assert.equal(formatVerificationBadge(missing)?.tone, "warn");
  assert.match(formatVerificationJoinLine(missing), /^verify: UNVERIFIED/);

  const persisted = normalizeAgentRun({
    status: "completed",
    startedAt: 1,
    finishedAt: 2,
    isolation: "shared",
    verifyCommand: "npm test",
    verification: ok,
  });
  assert.deepEqual(persisted?.verification, ok);

  const lineup: DeskLineup = {
    id: "line_1",
    startedAt: 10,
    userText: "Fix and verify",
    folder: "/repo",
    rows: [
      {
        childId: "w1",
        title: "Wren · Fix bug",
        slice: "Fix bug",
        folder: "/repo",
        status: "failed",
        vendor: "grok",
        model: "grok-4-7",
        startedAt: 10,
        finishedAt: 20,
        error: "Verification failed",
        report: "Edited file.",
      },
    ],
  };
  const prompt = lineupJoinPrompt(lineup, { verifications: { w1: timedOut } });
  assert.match(prompt, /verify: FAILED exit=124 \(`npm test`\)/);
});

test("workerCanRetry, workerCanReassign, and reassignCandidates respect vendor/bot rules", () => {
  const mk = (patch: Partial<Session>): Session =>
    ({
      id: "w1",
      projectId: null,
      title: "Wren",
      provider: "grok",
      model: "grok-4-7",
      effort: null,
      mode: "ask",
      sandbox: "workspace",
      status: "idle",
      messages: [],
      createdAt: 1,
      contextUsed: 0,
      archivedAt: null,
      ...patch,
    }) as Session;

  assert.equal(workerCanRetry(mk({ agentRun: { status: "failed", startedAt: 1, isolation: "shared" } })), true);
  assert.equal(workerCanRetry(mk({ agentRun: { status: "timed-out", startedAt: 1, isolation: "shared" } })), true);
  assert.equal(workerCanRetry(mk({ agentRun: { status: "cancelled", startedAt: 1, isolation: "shared" } })), true);
  assert.equal(workerCanRetry(mk({ agentRun: { status: "interrupted", startedAt: 1, isolation: "shared" } })), false);
  assert.equal(workerCanReassign(mk({ agentRun: { status: "interrupted", startedAt: 1, isolation: "shared" } })), true);
  assert.equal(
    workerCanRetry(
      mk({
        status: "running",
        agentRun: { status: "running", startedAt: 1, isolation: "shared" },
      }),
    ),
    false,
  );
  assert.equal(
    workerCanRetry(
      mk({
        agentRun: {
          status: "completed",
          startedAt: 1,
          isolation: "shared",
          verification: { command: "npm test", status: "failed", source: "harness", checkedAt: 2 },
        },
      }),
    ),
    true,
  );

  const settings = normalizeSettings({
    llms: {
      grok: { connected: true, enabled: true },
      codex: { connected: true, enabled: true },
      claude: { connected: true, enabled: false },
      cursor: { connected: true, enabled: true },
    },
    customBots: [
      { id: "bot-gb", name: "Grok Bot", model: "grok-bot", baseUrl: "http://127.0.0.1:8787/v1", apiKey: "sk-local", enabled: true },
      { id: "bot-km", name: "Kimi K3", model: "kimi-k3", baseUrl: "https://api.kimi.com/v1", apiKey: "sk-kimi", enabled: true },
    ],
  });
  const candidates = reassignCandidates(
    { provider: "grok", model: "grok-4.7" },
    settings,
    {
      grok: { usedPercent: 20, leftPercent: 80, prepaidBalance: 0, period: "weekly", products: [] },
      codex: { usedPercent: 40, leftPercent: 60, prepaidBalance: 0, period: "weekly", products: [] },
    },
  );
  assert.equal(candidates.some((item) => item.provider === "grok"), false);
  assert.equal(candidates.some((item) => item.provider === "claude"), false);
  assert.equal(candidates.some((item) => (item.provider as string) === "gemini"), false);
  assert.equal(candidates.some((item) => item.customBotId === "bot-gb"), false);
  assert.ok(candidates.some((item) => item.provider === "codex" && item.badge === "60%"));
  assert.ok(candidates.some((item) => item.provider === "cursor" && item.badge === ""));
  assert.ok(candidates.some((item) => item.customBotId === "bot-km"));
});

test("vendorTasks normalize across reload, keep outputTail, and support stop/dismiss", () => {
  const parsed = parseVendorBackgroundTask(
    {
      sessionUpdate: "task_completed",
      task_id: "t1",
      title: "Run tests",
      command: "npm test",
      snapshot: { status: "completed", start_time: 10, end_time: 15, output: "2755 passed" },
    },
    20_000,
  );
  assert.equal(parsed?.outputTail, "2755 passed");

  const reloadedStopped = normalizeVendorTasks(
    [
      { id: "t-live", kind: "task", name: "Dev server", status: "running", startedAt: 1000, outputTail: "listening :3000" },
      { id: "t-done", kind: "watcher", name: "Build watch", status: "completed", startedAt: 500, endedAt: 900, outputTail: "built in 1.2s" },
      { id: "t-killed", kind: "task", name: "Old tail", status: "killed", startedAt: 600, endedAt: 800, outputTail: "stopped by user" },
    ],
    false,
    5000,
  );
  assert.equal(reloadedStopped?.length, 2);
  assert.equal(reloadedStopped?.[0]?.id, "t-done");
  assert.equal(reloadedStopped?.[0]?.outputTail, "built in 1.2s");
  assert.equal(reloadedStopped?.[1]?.id, "t-killed");
  assert.equal(reloadedStopped?.[1]?.outputTail, "stopped by user");

  const reloadedLive = normalizeVendorTasks(
    [{ id: "t-live", kind: "task", name: "Dev server", status: "running", startedAt: 1000 }],
    true,
    5000,
  );
  assert.equal(reloadedLive?.[0]?.status, "running");

  const stopped = stopVendorTaskInList(reloadedLive, "t-live", 6000);
  assert.equal(stopped?.[0]?.status, "killed");
  assert.equal(stopped?.[0]?.endedAt, 6000);
  assert.equal(dismissVendorTaskInList(stopped, "t-live"), undefined);

  const hydrated = normalizeSession({
    id: "sess_1",
    projectId: null,
    title: "Chat",
    provider: "grok",
    model: "grok-4.7",
    effort: null,
    mode: "ask",
    sandbox: "workspace",
    status: "idle",
    messages: [],
    createdAt: 1,
    vendorTasks: [
      { id: "t-1", kind: "task", name: "Watch", status: "running", startedAt: 10 },
      { id: "t-2", kind: "task", name: "Stopped task", status: "killed", startedAt: 20, endedAt: 30, outputTail: "stopped" },
    ],
  });
  assert.equal(hydrated?.vendorTasks?.length, 1);
  assert.equal(hydrated?.vendorTasks?.[0]?.status, "killed");
  assert.equal(hydrated?.vendorTasks?.[0]?.outputTail, "stopped");
});

test("Pass 3 UI components and CSS expose verify badges, ReassignMenu, and VendorTasksStrip controls", () => {
  const css = deskCss();
  assert.match(css, /\.verify-badge\b/);
  assert.match(css, /\.reassign-menu\b/);
  assert.match(css, /\.vendor-task-btn\b/);

  const crewTray = read("src/ui/CrewTray.tsx");
  assert.match(crewTray, /workerCanRetry/);
  assert.match(crewTray, /ReassignMenu/);
  assert.match(crewTray, /formatVerificationBadge/);

  const activity = read("src/ui/ActivityPanel.tsx");
  assert.match(activity, /stopVendorTask/);
  assert.match(activity, /dismissVendorTask/);
  assert.match(activity, /retryAgentRun/);

  const popout = read("src/ui/WorkPopout.tsx");
  assert.match(popout, /retryAgentRun/);
  assert.match(popout, /ReassignMenu/);
  assert.match(popout, /formatVerificationBadge/);
});

test("assessWorkerVerification matches split compound verify commands and lineupJoinPrompt includes Mission pass and paths", () => {
  const compoundVerify =
    'node -e "const s=require(\'fs\').readFileSync(\'games/block-breaker/index.html\',\'utf8\');console.log(s.length)" && cd /repo && node tools/verify.js 2>&1 | tail -12';

  const splitMessages: ChatMessage[] = [
    { id: "u1", role: "user", text: "Fold prism into block-breaker", createdAt: 1 },
    {
      id: "t1",
      role: "assistant",
      kind: "tool",
      text: "run_command · completed",
      toolDetail: 'node -e "const s=require(\'fs\').readFileSync(\'games/block-breaker/index.html\',\'utf8\');console.log(s.length)"',
      toolStatus: "completed",
      createdAt: 2,
    },
    {
      id: "t2",
      role: "assistant",
      kind: "tool",
      text: "run_command · completed",
      toolDetail: "cd /repo && node tools/verify.js 2>&1 | tail -45",
      toolStatus: "completed",
      createdAt: 3,
    },
  ];
  assert.equal(assessWorkerVerification(splitMessages, compoundVerify, 500)?.status, "passed");

  // Missing the second meaningful clause must still return null.
  assert.equal(assessWorkerVerification(splitMessages.slice(0, 2), compoundVerify, 500), null);

  // Echoing a clause never counts as verification.
  const echoedOnly: ChatMessage[] = [
    splitMessages[0]!,
    splitMessages[1]!,
    {
      id: "t3",
      role: "assistant",
      kind: "tool",
      text: 'Bash — echo "node tools/verify.js"',
      toolDetail: 'echo "node tools/verify.js"',
      toolStatus: "completed",
      createdAt: 4,
    },
  ];
  assert.equal(assessWorkerVerification(echoedOnly, compoundVerify, 500), null);

  const missionLineup: DeskLineup = {
    id: "line_m1",
    startedAt: 10,
    userText: "Continue fold",
    folder: "/repo",
    mission: {
      id: "mission_abc",
      mode: "adaptive",
      phase: "review",
      objective: "Fold prism",
      acceptanceCriteria: ["Tests pass"],
      iteration: 2,
      maxIterations: 4,
      previousWorkerIds: ["w_old"],
    },
    rows: [
      {
        childId: "sess_w2",
        title: "Wren 2 · Fold prism",
        slice: "Fold prism",
        folder: "/repo",
        status: "completed",
        vendor: "custom",
        model: "qwen4-35b-a3b",
        startedAt: 10,
        finishedAt: 20,
        report: "Done.",
      },
    ],
  };
  const join = lineupJoinPrompt(missionLineup, {
    ownedPaths: { sess_w2: ["games/block-breaker/index.html"] },
  });
  assert.match(
    join,
    /- Mission: mission_abc, pass 2 of 4 \(for workhorse_continue_mission use previousWorkerIds: \["sess_w2"\], previousPass: 2\)/,
  );
  assert.match(join, /^paths: games\/block-breaker\/index\.html$/m);
});

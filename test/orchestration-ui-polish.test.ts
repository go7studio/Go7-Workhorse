import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  crewTrayCounts,
  crewTraySummaryText,
  formatWorkerSummary,
  vendorLeftoverBadge,
  workerFailureReason,
} from "../src/lib/orchestration-ui";
import type { CustomBot, Session } from "../src/lib/types";
import type { WatchPlans } from "../src/lib/watch";
import { deskCss } from "./desk-css";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

test("formatWorkerSummary compacts structured worker reports while keeping plain prose", () => {
  const structured = [
    "STATUS: complete",
    "CHANGED_FILES: electron/windows-dictation.cs, electron/mic-host.ts",
    "CHECKS_RUN: test/mic-windows-hardening.test.ts — 29/29 pass",
    "REMAINING: none",
  ].join("\n");
  assert.equal(
    formatWorkerSummary(structured),
    "Complete · 2 files changed · test/mic-windows-hardening.test.ts — 29/29 pass",
  );
  assert.equal(formatWorkerSummary("Reading\n source files"), "Reading source files");
});

test("workerFailureReason extracts explicit error or last assistant failure line", () => {
  assert.equal(
    workerFailureReason({
      agentRun: { status: "failed", startedAt: 1, isolation: "shared", error: "Exit code 1 in test" },
      messages: [],
    }),
    "Exit code 1 in test",
  );
  assert.equal(
    workerFailureReason({
      agentRun: { status: "failed", startedAt: 1, isolation: "shared" },
      messages: [
        { id: "u", role: "user", text: "Fix it", createdAt: 1 },
        { id: "a", role: "assistant", text: "Failed: mock helper timed out\nTrace line", createdAt: 2 },
      ],
    }),
    "Failed: mock helper timed out",
  );
  assert.equal(
    workerFailureReason({ agentRun: { status: "failed", startedAt: 1, isolation: "shared" }, messages: [] }),
    "Failed",
  );
});

test("crewTrayCounts and crewTraySummaryText separate working, needs-you, failed, and done", () => {
  const mk = (patch: Partial<Session>) => ({ status: "idle", messages: [], ...patch }) as Session;
  const counts = crewTrayCounts([
    mk({ status: "running", agentRun: { status: "running", startedAt: 1, isolation: "shared" } }),
    mk({ status: "needs-input", agentRun: { status: "running", startedAt: 1, isolation: "shared" } }),
    mk({ status: "idle", agentRun: { status: "failed", startedAt: 1, finishedAt: 2, isolation: "shared" } }),
    mk({ status: "idle", agentRun: { status: "completed", startedAt: 1, finishedAt: 2, isolation: "shared" } }),
  ]);
  assert.deepEqual(counts, { total: 4, active: 2, working: 1, needsYou: 1, failed: 1, done: 1 });
  assert.deepEqual(crewTraySummaryText(counts), { title: "Working 1", detail: "4 total" });
  assert.deepEqual(crewTraySummaryText({ total: 2, active: 0, working: 0, needsYou: 0, failed: 0, done: 2 }), {
    title: "Crew history",
    detail: "2 finished · 0 active",
  });
});

test("vendorLeftoverBadge returns weekly % for known meters, separates Cursor pools, and blanks unknown meters", () => {
  const emptySettings = { customBots: [] as CustomBot[] };
  assert.equal(vendorLeftoverBadge("grok", {}, emptySettings), "");

  const plans: WatchPlans = {
    grok: {
      usedPercent: 16,
      leftPercent: 84,
      prepaidBalance: 0,
      period: "weekly",
      products: [{ product: "weekly", label: "Weekly", usagePercent: 16 }],
    },
    cursor: {
      usedPercent: 25,
      leftPercent: 75,
      prepaidBalance: 0,
      period: "monthly",
      products: [
        { product: "cursor-models", label: "Cursor Models", usagePercent: 25 },
        { product: "other-models", label: "Other Models", usagePercent: 40 },
      ],
    },
  };
  assert.equal(vendorLeftoverBadge("grok", plans, emptySettings), "84%");
  assert.equal(vendorLeftoverBadge("cursor", plans, emptySettings), "75% · 60%");
});

test("Pass 1 orchestration UI contracts are wired into stylesheets and components", () => {
  const css = deskCss();
  assert.match(css, /\.subagent-open\s*\{[^}]*text-align:\s*left/);
  assert.match(read("src/ui/WorkPopout.tsx"), /subagent-meta/);
  assert.match(read("src/ui/WorkPopout.tsx"), /subagent-live-activity/);
  assert.match(read("src/ui/CrewTray.tsx"), /crew-tray-badge/);
  assert.match(read("src/ui/CrewTray.tsx"), /Answer/);
  assert.match(read("src/ui/Composer.tsx"), /spawn-check/);
  assert.match(read("src/ui/Composer.tsx"), /spawn-leftover/);
  assert.match(read("src/ui/SessionSetup.tsx"), /setup-auto-card/);
  assert.match(read("src/ui/GoalBar.tsx"), /goal-plan-steps/);
});

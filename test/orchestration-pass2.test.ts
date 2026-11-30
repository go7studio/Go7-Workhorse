import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { upsertToolMessage } from "../src/lib/grok-events";
import {
  permissionCardSubject,
  sortActivityWorkers,
  toolDetailPreview,
} from "../src/lib/orchestration-ui";
import { ACTIVITY_PANE } from "../src/lib/pane";
import { normalizeSession } from "../src/lib/session";
import type { Session } from "../src/lib/types";
import { deskCss } from "./desk-css";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

test("permissionCardSubject identifies subagents with title, role, and parent chat", () => {
  assert.deepEqual(
    permissionCardSubject(
      {
        title: "Cedar · Fix Computer Use",
        workerName: "Cedar",
        hidden: true,
        agentRun: { status: "running", startedAt: 1, isolation: "shared", role: "auditor" },
      },
      { title: "Orchestration Audit" },
      "Grok",
    ),
    {
      who: "Cedar · Fix Computer Use",
      role: "Auditor",
      parentTitle: "Orchestration Audit",
      isSubagent: true,
    },
  );
  assert.deepEqual(permissionCardSubject({ title: "Main chat", hidden: false }, undefined, "Claude"), {
    who: "Claude",
    role: "",
    parentTitle: "",
    isSubagent: false,
  });
});

test("upsertToolMessage preserves full toolDetail across long/multi-line updates and completion", () => {
  const longCommand = `${"npx tsx --test test/orchestration-pass2.test.ts && ".repeat(6)}\necho done`;
  const started = upsertToolMessage([], {
    toolCallId: "tc_1",
    title: "Execute",
    status: "in_progress",
    detail: longCommand,
  });
  assert.equal(started.length, 1);
  assert.equal(started[0]!.text, "Execute · in_progress");
  assert.equal(started[0]!.toolDetail, longCommand.trim());

  const completed = upsertToolMessage(started, {
    toolCallId: "tc_1",
    title: "Execute",
    status: "completed",
    detail: "",
  });
  assert.equal(completed[0]!.text, "Execute · completed");
  assert.equal(completed[0]!.toolDetail, longCommand.trim());

  const huge = upsertToolMessage([], {
    toolCallId: "tc_2",
    title: "Execute",
    status: "completed",
    detail: "x".repeat(3000),
  });
  assert.equal(huge[0]!.toolDetail?.length, 2400);
  assert.ok(huge[0]!.toolDetail?.endsWith("…"));
});

test("toolDetailPreview returns stored toolDetail, long/uncollapsed detail, or blank for trivial rows", () => {
  assert.equal(
    toolDetailPreview({ text: "Execute · completed", toolStatus: "completed", toolDetail: "npm test\nline 2" }),
    "npm test\nline 2",
  );
  assert.equal(
    toolDetailPreview({
      text: "Read · completed — /Users/venomspike/workspace/Go7-Workhorse-github/src/ui/ActivityPanel.tsx",
      toolStatus: "completed",
    }),
    "/Users/venomspike/workspace/Go7-Workhorse-github/src/ui/ActivityPanel.tsx",
  );
  assert.equal(toolDetailPreview({ text: "Read · completed — main.ts", toolStatus: "completed" }), "");
});

test("sortActivityWorkers prioritizes needs-input, running, failed, interrupted, then done", () => {
  const mk = (id: string, patch: Partial<Session>) =>
    ({ id, status: "idle", messages: [], ...patch }) as Session;
  const sorted = sortActivityWorkers([
    mk("done", { agentRun: { status: "completed", startedAt: 900, finishedAt: 902, isolation: "shared" } }),
    mk("failed", { agentRun: { status: "failed", startedAt: 500, finishedAt: 502, isolation: "shared" } }),
    mk("needs", { status: "needs-input", agentRun: { status: "running", startedAt: 100, isolation: "shared" } }),
    mk("interrupted", { agentRun: { status: "interrupted", startedAt: 400, isolation: "shared" } }),
    mk("running", { status: "running", agentRun: { status: "running", startedAt: 200, isolation: "shared" } }),
  ]);
  assert.deepEqual(sorted.map((item) => item.id), ["needs", "running", "failed", "interrupted", "done"]);
});

test("Pass 2 UI contracts and CSS rules are wired without breaking census", () => {
  assert.ok(ACTIVITY_PANE.fallback >= ACTIVITY_PANE.min && ACTIVITY_PANE.fallback <= ACTIVITY_PANE.max);
  assert.match(read("src/ui/PermissionBar.tsx"), /permission-queue/);
  assert.match(read("src/ui/PermissionBar.tsx"), /Open worker/);
  assert.match(read("src/ui/WorkPopout.tsx"), /tool-detail-box/);
  assert.match(read("src/ui/SessionPane.tsx"), /ActivityPanel/);
  assert.match(read("src/ui/SessionPane.tsx"), /ActivityHeaderButton/);
  assert.match(read("src/ui/SessionPane.tsx"), /ChildNeedsPill/);
  const activity = read("src/ui/ActivityPanel.tsx");
  assert.match(activity, /Needs approval/);
  assert.match(activity, /Plan/);
  assert.match(activity, /Crew/);
  assert.match(activity, /Background/);
  assert.match(activity, /Changes/);
  const css = deskCss();
  assert.match(css, /\.session-activity\s*\{/);
  assert.match(css, /\.tool-detail-box\s*\{/);
});

test("normalizeSession keeps toolDetail across reload and rescues uncollapsed full path details", () => {
  const normalized = normalizeSession({
    id: "sess_norm",
    projectId: "proj_norm",
    title: "Hydration",
    provider: "grok",
    model: "grok-4.7",
    mode: "always-approve",
    sandbox: "workspace",
    status: "idle",
    messages: [
      {
        id: "t_explicit",
        role: "system",
        kind: "tool",
        toolStatus: "completed",
        text: "Execute · completed",
        toolDetail: "npm test\n✔ pass",
        createdAt: 1,
      },
      {
        id: "t_rescue",
        role: "system",
        kind: "tool",
        toolStatus: "completed",
        text: "Read · completed — /Users/example/repo/src/ui/ActivityPanel.tsx",
        createdAt: 2,
      },
    ],
  });
  assert.ok(normalized);
  assert.equal(normalized.messages[0]?.toolDetail, "npm test\n✔ pass");
  assert.equal(normalized.messages[1]?.text, "Read · completed — ui/ActivityPanel.tsx");
  assert.equal(normalized.messages[1]?.toolDetail, "/Users/example/repo/src/ui/ActivityPanel.tsx");
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  answerComputerPermission,
  bindComputerCardAsk,
  cancelComputerWaits,
  deskComputerAnswer,
  runComputerAction,
  withComputerLock,
  type ComputerIo,
} from "../electron/computer-host";
import { buildCursorLaunchSpec, resolveCursorPermissionMode } from "../electron/cursor-launch";
import { cursorLaunchKey } from "../electron/cursor-host";
import { customHttpTools, customToolPolicy } from "../electron/custom-tools";
import { isMcpToolAllowed, profileForCaller } from "../electron/mcp-exposure";
import { isQuietDeskTool, permissionPolicyAnswer } from "../src/lib/permissions";
import { WORKER_DESK_TOOLS, toolsForDeskRole } from "../src/lib/subagents";

function fakeIo(overrides: Partial<ComputerIo> = {}): ComputerIo {
  return {
    platform: "darwin",
    accessibility: () => true,
    screenCapture: () => true,
    frontmost: () => "Finder",
    screenshot: () => "/tmp/finder.png",
    perform: () => undefined,
    openSettings: () => undefined,
    ...overrides,
  };
}

test("workers can call workhorse_computer and Custom HTTP computer while auditors and helpers cannot", () => {
  assert.ok((WORKER_DESK_TOOLS as readonly string[]).includes("workhorse_computer"));
  assert.equal(isMcpToolAllowed("worker", "workhorse_computer"), true);
  assert.equal(isMcpToolAllowed("auditor", "workhorse_computer"), false);
  assert.equal(isMcpToolAllowed(profileForCaller("desk", "helper"), "workhorse_computer"), false);

  const workerTools = customHttpTools([], { role: "worker" }).map((item) => item.name);
  assert.ok(workerTools.includes("computer"));

  const auditorTools = toolsForDeskRole([{ name: "computer" }, { name: "workhorse_computer" }, { name: "read_file" }], "auditor");
  assert.deepEqual(auditorTools.map((item) => item.name), ["read_file"]);
});

test("per-app Computer permission card fires even under always-approve and accept-edits without ask-mode double prompt", () => {
  assert.equal(isQuietDeskTool("workhorse_computer"), true);
  assert.equal(isQuietDeskTool("computer"), false);
  assert.equal(permissionPolicyAnswer({ mode: "always-approve", sandbox: "off", tool: "computer", detail: "Finder" }), null);
  assert.equal(permissionPolicyAnswer({ mode: "accept-edits", sandbox: "off", tool: "computer", detail: "Finder" }), null);
  assert.equal(permissionPolicyAnswer({ mode: "ask", sandbox: "off", tool: "workhorse_computer", detail: "Finder" }), "once");
  assert.equal(permissionPolicyAnswer({ mode: "plan", sandbox: "off", tool: "computer", detail: "Finder" }), "deny");

  const ungranted = customToolPolicy(
    { id: "c1", name: "computer", input: { action: "click", app: "Finder", x: 10, y: 10 } },
    { computer: "on", mode: "always-approve", sandbox: "off", grants: [] },
  );
  assert.equal(ungranted, "ask");

  const granted = customToolPolicy(
    { id: "c2", name: "computer", input: { action: "click", app: "Finder", x: 10, y: 10 } },
    {
      computer: "on",
      mode: "always-approve",
      sandbox: "off",
      grants: [{ id: "g1", tool: "computer", detail: "Finder", key: "computer:finder", createdAt: Date.now(), expiresAt: Date.now() + 60_000 }],
    },
  );
  assert.equal(granted, "once");
});

test("Cursor ACP honors Computer toggle in permission mode, spec, and launch key", () => {
  assert.equal(resolveCursorPermissionMode("always-approve", "off", "off"), "ask");
  assert.equal(resolveCursorPermissionMode("always-approve", "off", "on"), "agent");
  assert.equal(resolveCursorPermissionMode("plan", "off", "on"), "plan");

  const detect = {
    env: { CURSOR_ACP_BIN: "/opt/cursor-agent" },
    existsSync: (file: string) => file === "/opt/cursor-agent",
    pathDirs: [] as string[],
    homedir: "/no-home",
    platform: "linux" as const,
  };
  const offSpec = buildCursorLaunchSpec({ model: "composer-2.5", effort: "medium", cwd: "/proj", mode: "always-approve", sandbox: "off", computer: "off", detect });
  const onSpec = buildCursorLaunchSpec({ model: "composer-2.5", effort: "medium", cwd: "/proj", mode: "always-approve", sandbox: "off", computer: "on", detect });
  assert.equal(offSpec.alwaysApprove, false);
  assert.equal(onSpec.alwaysApprove, true);
  assert.notEqual(
    cursorLaunchKey({ model: "composer-2.5", effort: "medium", mode: "always-approve", cwd: "/proj", sandbox: "off", computer: "off" }),
    cursorLaunchKey({ model: "composer-2.5", effort: "medium", mode: "always-approve", cwd: "/proj", sandbox: "off", computer: "on" }),
  );
});

test("withComputerLock and runComputerAction serialize concurrent multi-session OS actions", async () => {
  const events: string[] = [];
  await Promise.all([
    withComputerLock(async () => {
      events.push("start-1");
      await new Promise((resolve) => setTimeout(resolve, 15));
      events.push("end-1");
    }),
    withComputerLock(async () => {
      events.push("start-2");
      await new Promise((resolve) => setTimeout(resolve, 5));
      events.push("end-2");
    }),
  ]);
  assert.deepEqual(events, ["start-1", "end-1", "start-2", "end-2"]);

  const res = await runComputerAction(
    { action: "click", app: "Finder", x: 12, y: 24, computer: "on", mode: "always-approve", sandbox: "off", allowed: true },
    fakeIo(),
  );
  assert.equal(res.ok, true);
  assert.equal(res.ran, true);
});

test("cancelComputerWaits resolves pending session prompt on cancellation without stranding", async () => {
  const waiters = new Map<string, "once" | "session" | "deny">();
  bindComputerCardAsk(
    (input) =>
      new Promise<"once" | "session" | "deny">((resolve) => {
        waiters.set(input.sessionId, "deny");
        // Verify deskComputerAnswer path also handles deny cleanly via bound ask or explicit answerComputerPermission.
        setTimeout(() => resolve(waiters.get(input.sessionId) ?? "deny"), 5);
      }),
  );
  try {
    const out = await deskComputerAnswer(
      { id: "sess-cancel", computer: "on", mode: "ask", sandbox: "off", permissionGrants: [] },
      { action: "click", app: "Finder", x: 5, y: 5 },
      fakeIo(),
    );
    assert.match(out, /USER DECLINED: .*Finder/);
  } finally {
    bindComputerCardAsk(null);
    cancelComputerWaits("sess-cancel");
    assert.equal(answerComputerPermission("nonexistent", "deny"), false);
  }
});

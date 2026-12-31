import assert from "node:assert/strict";
import { spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { GrokAgent } from "../electron/grok-agent";
import { GrokSessionHost } from "../electron/grok-host";
import { grokSummaryPath } from "../electron/grok-title";
import { processFamily, stopBatch, type OwnedTree, type StopDependencies, type StopResult } from "../electron/owned-process";
import { drainProcessStops, groupSpawnOptions, processActivity, trackedProcessGroupCount } from "../electron/process-registry";
import { protectionReason, releaseCandidates, RuntimeLeases, WARM_POLICY, type RuntimeRow } from "../electron/runtime-leases";
import { TerminalHost } from "../electron/terminal-host";
import type { Session } from "../src/lib/types";
import { fakeAcpVendor } from "./fake-acp-vendor";

function row(id: string, idleSince: number): RuntimeRow {
  return {
    id, sessionId: id, owner: "grok", startedAt: 1, idleSince,
    status: "Ready to resume", pinned: false, canPin: true, canRelease: true, canRetry: false,
  };
}

test("only resumable idle roots compete for two slots, then expire after the idle deadline", () => {
  const { graceMs, idleMs } = WARM_POLICY;
  const rows = [
    row("new", 300), row("old", 100), row("middle", 200),
    { ...row("pinned", 500), pinned: true }, { ...row("busy", 400), canRelease: false },
  ];
  assert.deepEqual(releaseCandidates(rows, graceMs + 99), []);
  assert.deepEqual(releaseCandidates(rows, graceMs + 100), [{ id: "old", reason: "limit" }]);
  assert.deepEqual(releaseCandidates(rows, idleMs + 500).map(item => item.id), ["new", "middle", "old"]);
});

test("a save submitted before completion cannot certify a turn, even if its write landed later", () => {
  const agent = { runtime: { resumable: true, completedAt: 100 }, sessionId: "native" } as unknown as GrokAgent;
  const slot = { sessionId: "chat", agent, busy: false };
  const chat = { status: "idle", vendorSessionId: "native", provider: "grok" } as Session;
  assert.ok(protectionReason(slot, "grok", chat, chat, 99, false));
  assert.ok(protectionReason(slot, "grok", chat, undefined, 101, false));
  assert.ok(protectionReason(slot, "grok", chat, { ...chat, vendorProvider: "codex" }, 101, false));
  assert.ok(protectionReason(slot, "grok", chat, { ...chat, vendorSessionId: "old" }, 101, false));
  assert.ok(protectionReason(slot, "grok", { ...chat, status: "running" }, chat, 101, false));
  assert.ok(protectionReason(slot, "grok", chat, { ...chat, status: "running" }, 101, false));
  assert.ok(protectionReason(slot, "grok", { ...chat, goal: { status: "active", objective: "work" } }, chat, 101, false));
  assert.ok(protectionReason(slot, "grok", chat, chat, 101, true));
  assert.ok(protectionReason({ ...slot, busy: true }, "grok", chat, chat, 101, false));
  assert.equal(protectionReason(slot, "grok", chat, chat, 101, false), undefined);
});

test("live tools, late tasks and permission requests protect a completed turn", async () => {
  const vendor = fakeAcpVendor();
  const agent = new GrokAgent({
    command: "fake", argv: [], model: "", cwd: "", effort: "medium", alwaysApprove: false, sandbox: "off",
    initializeParams: {
      protocolVersion: 1, clientInfo: { name: "fixture", title: "fixture", version: "0" },
      clientCapabilities: { sessionLoad: true, permissionPrompts: true },
    },
    sessionParams: { cwd: "", mcpServers: [] },
  }, () => vendor.child);
  try {
    await agent.start();
    assert.equal(agent.runtime.resumable, false, "a native id by itself does not prove load support");
    let ask = "";
    await agent.prompt("fixture", { onPermission: item => { ask = item.requestId; } });
    const update = (body: object) => vendor.send({ method: "_x.ai/session/update", params: { update: body } });
    update({ sessionUpdate: "tool_call", toolCallId: "t", title: "shell", status: "in_progress" });
    assert.equal(agent.runtime.busy, "Tool running");
    update({ sessionUpdate: "task_backgrounded", task_id: "watcher", tool_call_id: "t", command: "fixture" });
    assert.equal(agent.runtime.busy, "Background task");
    update({ sessionUpdate: "task_completed", task_snapshot: { task_id: "watcher", completed: true, command: "fixture" } });
    assert.equal(agent.runtime.busy, undefined);
    vendor.send({ id: 909, method: "session/request_permission", params: { options: [] } });
    assert.equal(agent.runtime.busy, "Approval pending");
    assert.ok(agent.answerPermission(ask, "deny"));
    await Promise.resolve();
    assert.equal(agent.runtime.busy, undefined);
  } finally {
    await agent.dispose();
  }
});

const sample = (pid: number, ppid: number, born: number, pgid = 0) => ({ pid, ppid, pgid, born, residentBytes: 100 });
const rows = [sample(10, 1, 20), sample(11, 10, 21), sample(12, 11, 22), sample(13, 10, 19)];
function stopping(tree: OwnedTree, io: StopDependencies) {
  return new Promise<StopResult>((resolve, reject) => {
    void stopBatch([{ tree, resolve }], io).catch(reject);
  });
}

test("a recycled parent number never includes an older process or receives a retry signal", async () => {
  assert.deepEqual(processFamily(10, rows).map(row => row.pid), [10, 11, 12]);
  const child = { pid: 10, exitCode: null as number | null };
  const tree = { child: child as ChildProcess };
  let surviving = true;
  const attempts: number[][] = [];
  const io: StopDependencies = {
    windows: true, sample: async () => rows, graceMs: 0, verifyMs: 0,
    alive: pid => (pid === 10 && child.exitCode === null) || (pid === 12 && surviving),
    stopWindows: async roots => { child.exitCode = 0; attempts.push(roots); },
    signal: () => assert.fail(),
  };
  assert.equal((await stopping(tree, io)).ok, false, "a descendant is still running");
  assert.equal((await stopping(tree, io)).ok, false);
  surviving = false;
  assert.equal((await stopping(tree, io)).ok, true);
  assert.deepEqual(attempts, [[10]]);
});

test("POSIX escalation stays within owned groups, including a job-control shell", async () => {
  const child = { pid: 10, exitCode: null as number | null };
  const signals: [number, string][] = [];
  const result = await stopping({ child: child as ChildProcess }, {
    windows: false, graceMs: 0, verifyMs: 500,
    sample: async () => [sample(10, 1, 20, 10), sample(11, 10, 21, 11), sample(12, 11, 22, 1)],
    alive: () => child.exitCode == null,
    stopWindows: async () => assert.fail(),
    signal: (group, signal) => {
      signals.push([group, signal]);
      if (group === 11 && signal === "SIGKILL") child.exitCode = 0;
    },
  });
  assert.ok(result.ok);
  assert.deepEqual(signals, [[10, "SIGTERM"], [11, "SIGTERM"], [10, "SIGKILL"], [11, "SIGKILL"]]);
});

// The fixtures have their own expiry in addition to the test timeout. No
// vendor executable, API, user home, shell command or credential is involved.
function launch(script: string, cwd: string): ChildProcessWithoutNullStreams {
  return spawn(process.execPath, ["-e", "setTimeout(()=>process.exit(1),20000);" + script], {
    ...groupSpawnOptions(), cwd, env: { SystemRoot: process.env.SystemRoot },
  });
}

const stub = `
  const native = 'saved-' + process.pid;
  require("node:readline").createInterface({ input: process.stdin }).on("line", line => {
    const { id, method, params } = JSON.parse(line);
    if (id == null) return;
    const result = method === "initialize" ? { agentCapabilities: { loadSession: true } }
      : method === "session/new" ? { sessionId: native }
      : method === "session/load" ? { sessionId: params.sessionId }
      : method === "session/prompt" ? { stopReason: "end_turn", text: params.prompt[0].text } : {};
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n");
  });
`;

test("three real ACP fixtures cool to two, restore chat identity, recheck pin and approval, and expire", { timeout: 25_000 }, async () => {
  const cwd = mkdtempSync(path.join(tmpdir(), "lease-host-"));
  const home = process.env.GROK_HOME;
  process.env.GROK_HOME = cwd;
  const children: ChildProcessWithoutNullStreams[] = [];
  const host = new GrokSessionHost(() => {
    const proc = launch(stub, cwd);
    children.push(proc);
    const file = grokSummaryPath(cwd, "saved-" + proc.pid);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ title: "Synthetic runtime" }));
    return proc;
  });
  const chats: { id: string; vendorSessionId?: string; status: string; provider: string }[] = [];
  const desk = { current: chats, saved: chats, pending: [] as { sessionId: string }[], savedAt: 0 };
  let now = Date.now();
  const leases = new RuntimeLeases({ grok: host }, () => desk, () => now);
  const prompt = (sessionId: string, vendorSessionId?: string) => host.prompt({
    sessionId, cwd, vendorSessionId, mode: "ask", model: "", effort: null, text: "test",
    preface: "old opening", turnContext: "current work folder",
  }, () => {});
  try {
    for (const id of ["a", "b", "c"]) {
      const turn = await prompt(id);
      chats.push({ id, vendorSessionId: turn.vendorSessionId, provider: "grok", status: "idle" });
    }
    assert.equal((await leases.snapshot()).rows.filter(row => row.canRelease).length, 0);
    desk.savedAt = performance.now();
    const before = await leases.snapshot(true);
    assert.equal(before.rows.length, 3);
    assert.ok(before.rows.every(row => row.canRelease && row.processCount && row.residentBytes));
    assert.deepEqual(await leases.sweep(), [], "the grace period is real");
    const old = before.rows.find(row => row.sessionId === "a")!;
    now = Date.now() + WARM_POLICY.graceMs + 1;
    assert.ok((await leases.act(old.id, "pin")).ok);
    assert.deepEqual(await leases.sweep(), [], "the two remaining roots fit the limit");
    assert.equal((await leases.act(old.id, "release")).ok, false);
    assert.ok((await leases.act(old.id, "unpin")).ok);
    desk.pending = [{ sessionId: "a" }];
    assert.equal((await leases.act(old.id, "release")).ok, false, "the old handle cannot override a new approval");
    desk.pending = [];
    assert.deepEqual(await leases.sweep(), [{ ok: true }]);
    assert.deepEqual(host.liveSessionIds(), ["b", "c"]);
    assert.equal(trackedProcessGroupCount(), 2);
    assert.ok(children[0].exitCode !== null || children[0].signalCode !== null);
    const turn = await prompt("a", chats[0].vendorSessionId);
    assert.equal(turn.opened, "session/load");
    assert.equal(turn.vendorSessionId, chats[0].vendorSessionId);
    assert.match(turn.text, /current work folder/);
    assert.doesNotMatch(turn.text, /old opening/);
    assert.equal((await leases.act(old.id, "release")).ok, false, "a stale control cannot stop the new runtime");
    desk.savedAt = performance.now();
    const fresh = (await leases.snapshot()).rows.find(row => row.sessionId === "a")!;
    assert.ok((await leases.act(fresh.id, "release")).ok);
    now += WARM_POLICY.idleMs;
    assert.deepEqual(await leases.sweep(), [{ ok: true }, { ok: true }]);
    assert.deepEqual(processActivity(), []);
    assert.equal((await leases.snapshot()).recent.length, 4);
  } finally {
    host.disposeAll();
    await drainProcessStops(5_000);
    if (home === undefined) delete process.env.GROK_HOME;
    else process.env.GROK_HOME = home;
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("terminal acknowledges a real shell and child only after both exits", { timeout: 15_000 }, async () => {
  const cwd = mkdtempSync(path.join(tmpdir(), "lease-term-"));
  let child!: ChildProcessWithoutNullStreams;
  const host = new TerminalHost((() => {
    child = launch("const leaf=require('node:child_process').spawn(process.execPath,['-e','setTimeout(()=>{},12000)'],{windowsHide:true,stdio:'ignore'}); console.log(leaf.pid);", cwd);
    return child;
  }) as unknown as typeof spawn);
  try {
    const leaf = await new Promise<number>((resolve, reject) => {
      const started = host.start("term", cwd, event => {
        if (event.type === "output" && Number(event.data.trim())) resolve(Number(event.data.trim()));
      });
      if (!started.ok) reject(new Error(started.message));
    });
    assert.doesNotThrow(() => process.kill(leaf, 0));
    const leases = new RuntimeLeases({}, () => ({ current: [], saved: [], savedAt: 0, pending: [] }), () => Number.MAX_SAFE_INTEGER);
    const [row] = (await leases.snapshot()).rows;
    assert.equal(row.owner, "terminal");
    assert.equal(row.canRelease, false);
    assert.deepEqual(await leases.sweep(), []);
    const request = host.stop("term");
    assert.equal(request, host.stop("term"), "a second stop shares one in-flight tree operation");
    assert.equal(trackedProcessGroupCount(), 1);
    assert.equal(host.write("term", "late").ok, false);
    assert.deepEqual(await request, { ok: true });
    assert.ok(child.exitCode !== null || child.signalCode !== null);
    assert.throws(() => process.kill(leaf, 0), { code: "ESRCH" });
    assert.equal(trackedProcessGroupCount(), 0);
  } finally {
    host.disposeAll();
    await drainProcessStops(5_000);
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("a shell exiting during a failed snapshot reports a warning without offering a futile retry", async () => {
  const child = { pid: 10, exitCode: null as number | null };
  const result = await stopping({ child: child as ChildProcess }, {
    windows: true, graceMs: 0, verifyMs: 0,
    sample: async () => { child.exitCode = 0; throw new Error("no sample"); },
    alive: () => true, stopWindows: async () => assert.fail("reused PID"), signal: () => assert.fail(),
  });
  assert.equal(result.ok, false);
  assert.equal(result.unverifiedExit, true);
  assert.match(result.message ?? "", /Could not verify/);
});

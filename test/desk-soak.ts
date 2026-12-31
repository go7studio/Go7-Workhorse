// Offline benchmark. Run with node --import tsx test/desk-soak.ts.
// No keys, vendor binaries, installed app, or real chats. One bounded workload at a time.
import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { GrokSessionHost } from "../electron/grok-host";
import { grokSummaryPath } from "../electron/grok-title";
import { groupSpawnOptions, trackedProcessGroupCount } from "../electron/process-registry";
import { createHotDeskMemory, prepareDeskSaveText, type DeskSaveHooks } from "../electron/hot-desk-save";
import { buildSidebarChatIndex } from "../src/lib/sidebar-index";
import { normalizeSession } from "../src/lib/session";
import { searchChats } from "../src/lib/search";
import { projectLinkChats } from "../src/lib/link-read";
import { fakeAcpVendor } from "./fake-acp-vendor";

const hooks: DeskSaveHooks = {
  protectSecrets: state => state, offloadFull: state => state, offloadOne: chat => chat,
};
function desk(count: number, turns: number) {
  const raw = Array.from({ length: count }, (_, i) => ({
    id: "chat_" + i, provider: "grok", model: "grok-4.7", title: "Chat " + i,
    projectId: "project_" + (i % 10), status: i ? "idle" : "running",
    messages: Array.from({ length: turns }, (_, j) => ({
      id: i + "_" + j, role: j % 2 ? "assistant" : "user", createdAt: 1_790_000_000_000 + j,
      text: "Example " + i + " " + j + " " + "sample text ".repeat(8),
    })),
  }));
  const start = performance.now();
  const live = new Set(["chat_0"]);
  const sessions = raw.map(item => normalizeSession(item, live)!);
  const hydrated = performance.now();
  assert.equal(buildSidebarChatIndex(sessions).parentsById.size, count);
  const indexed = performance.now();
  assert.equal(searchChats(sessions, [], "absent").length, 0);
  const missed = performance.now();
  assert.equal(searchChats(sessions, [], "sample").length, 30);
  const searched = performance.now();
  const projectedBytes = Buffer.byteLength(JSON.stringify(projectLinkChats({ sessions })));
  const projected = performance.now();
  const memory = createHotDeskMemory();
  const cold = prepareDeskSaveText({ sessions }, memory, hooks);
  assert.equal(cold.chatsRead, count);
  const saved = performance.now();
  const hotMs: number[] = [];
  for (let k = 0; k < 20; k++) {
    const changed = [{ ...sessions[0], status: "running", title: "Streaming " + k }, ...sessions.slice(1)];
    const t = performance.now();
    const hot = prepareDeskSaveText({ sessions: changed }, memory, hooks);
    hotMs.push(performance.now() - t);
    assert.equal(hot.chatsRead, 1);
    assert.equal(hot.fullDeskReads, 0);
    if (k === 19) assert.equal(JSON.parse(hot.parts.join("")).sessions[0].title, "Streaming 19");
  }
  return {
    count, messages: count * turns, hydrateMs: hydrated - start, indexMs: indexed - hydrated,
    noMatchMs: missed - indexed, commonMatchMs: searched - missed,
    projectMs: projected - searched, projectedBytes, coldMs: saved - projected, hotMs,
  };
}

// A real OS process with a deterministic ACP peer. Never leave a hung peer behind.
const stub = `
  setTimeout(() => process.exit(1), 20000);
  require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
    const { id, method } = JSON.parse(line);
    if (id == null) return;
    const result = method === "session/new" ? { sessionId: "saved" }
      : method === "session/prompt" ? { stopReason: "end_turn" } : {};
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n");
  });
`;

async function runtimes(cwd: string, real: boolean) {
  const children: ChildProcessWithoutNullStreams[] = [];
  const host = new GrokSessionHost(() => {
    const child = real ? spawn(process.execPath, ["-e", stub], {
      ...groupSpawnOptions(), cwd, env: { SystemRoot: process.env.SystemRoot },
    }) : fakeAcpVendor(undefined, "saved").child;
    children.push(child);
    return child;
  });
  const turn = (sessionId: string, hidden = false, vendorSessionId?: string) =>
    host.prompt({ model: "grok-4.7", mode: "ask", effort: null, text: "test", sessionId, hidden, cwd, vendorSessionId }, () => {});
  // Count process exits separately from slots and registry records.
  const live = () => children.filter(child => child.pid && child.exitCode === null && child.signalCode === null).length;
  const count = real ? 4 : 100;
  try {
    for (let i = 0; i < count; i++) await turn("root_0");
    assert.equal(children.length, 1);
    for (let i = 1; i < count; i++) await turn("root_" + i);
    const roots = host.liveSessionIds().length;
    const pids = live();
    if (real) assert.equal(pids, count);
    for (let i = 0; i < count; i++) await turn("worker_" + i, true);
    if (real) {
      for (let i = 0; i < 40 && live() > pids; i++) await delay(50);
    }
    const afterWorkers = host.liveSessionIds().length;
    const liveAfterWorkers = live();
    assert.equal(afterWorkers, roots);
    if (real) assert.equal(liveAfterWorkers, pids);
    const queuedKeys = host["tails"].size;
    assert.equal(queuedKeys, 0);
    const start = performance.now();
    host.disposeAll();
    const disposeMs = performance.now() - start;
    for (let i = 0; i < 40 && live(); i++) await delay(50);
    assert.equal(live(), 0);
    assert.equal(trackedProcessGroupCount(), 0);
    const exitMs = performance.now() - start;
    assert.equal((await turn("root_0", false, "saved")).opened, "session/load");
    return { real, count, roots, pids, afterWorkers, liveAfterWorkers, queuedKeys, disposeMs, exitMs };
  } finally {
    host.disposeAll();
    for (let i = 0; i < 40 && live(); i++) await delay(50);
    assert.equal(live(), 0);
  }
}

const cwd = mkdtempSync(path.join(tmpdir(), "desk-soak-"));
const old = process.env.GROK_HOME;
process.env.GROK_HOME = cwd;
try {
  const file = grokSummaryPath(cwd, "saved");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ title: "Synthetic run" }));
  const runs = [];
  for (let i = 0; i < 5; i++) {
    const desks = [desk(50, 200), desk(250, 200)];
    runs.push({ desks, memoryPeer: await runtimes(cwd, false), processPeer: await runtimes(cwd, true) });
    await delay(300);
  }
  console.log(JSON.stringify({ platform: process.platform, node: process.version, runs }, null, 2));
} finally {
  if (old === undefined) delete process.env.GROK_HOME;
  else process.env.GROK_HOME = old;
  rmSync(cwd, { force: true, recursive: true });
}

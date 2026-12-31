import { execFile, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { deskHelperEnv } from "./desk-path";

export type StopResult = { ok: boolean; message?: string; unverifiedExit?: boolean };
export type ProcessSample = {
  pid: number;
  ppid: number;
  pgid: number;
  residentBytes: number;
  born?: number;
};
export type OwnedTree = {
  child: ChildProcess;
  owner?: string;
  // Keep the observed identities across retries. A retry must not silently
  // pass just because the root exited before one of its children.
  members?: Set<number>;
};

const WINDOWS = process.platform === "win32";
const system = (file: string) => path.join(process.env.SystemRoot || "C:\\Windows", "System32", file);

function capture(file: string, args: string[], timeout: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, {
      encoding: "utf8", windowsHide: true, timeout, killSignal: "SIGKILL",
      maxBuffer: 4 * 1024 * 1024, env: deskHelperEnv(),
    }, (error, stdout) => error ? reject(error) : resolve(stdout));
  });
}

async function windowsSnapshot(): Promise<string> {
  // Never resolve executables from the project or the environment's PATH.
  const packaged = process.resourcesPath && !process.defaultApp;
  const root = packaged ? process.resourcesPath : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "build");
  try {
    return await capture(path.join(root, "windows-process-sample.exe"), [], 2_500);
  } catch (error) {
    // Direct source runs can happen before the first build. Do not add a
    // second timeout or accept an incomplete sample after a failed run.
    if (packaged || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return capture(system("WindowsPowerShell\\v1.0\\powershell.exe"), [
    "-NoProfile", "-NonInteractive", "-Command",
    "$ErrorActionPreference='Stop'; " +
    "Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,WorkingSetSize,CreationDate | " +
    "ForEach-Object { '{0} {1} 0 {2} {3}' -f $_.ProcessId,$_.ParentProcessId,$_.WorkingSetSize,$_.CreationDate.Ticks }",
  ], 2_500);
}

/** Numeric columns only. Never import process names, arguments, or environments. */
export async function sampleProcesses(): Promise<ProcessSample[]> {
  const text = WINDOWS
    ? await windowsSnapshot()
    : await capture("ps", ["-axo", "pid=,ppid=,pgid=,rss="], 1_000);
  const rows: ProcessSample[] = [];
  for (const line of text.trim().split("\n")) {
    const [pid, ppid, pgid, rss, born] = line.trim().split(/\s+/).map(Number);
    if (!Number.isInteger(pid) || pid <= 0 || !Number.isInteger(ppid) || !Number.isInteger(pgid) || !Number.isFinite(rss)) continue;
    rows.push({ pid, ppid, pgid, residentBytes: WINDOWS ? rss : rss * 1024, born });
  }
  if (!rows.length) throw new Error("Could not list running processes.");
  return rows;
}

export function processFamily(root: number, rows: ProcessSample[]): ProcessSample[] {
  const leader = rows.find(row => row.pid === root);
  if (!leader) return [];
  const children = new Map<number, ProcessSample[]>();
  for (const row of rows) {
    const siblings = children.get(row.ppid);
    if (siblings) siblings.push(row);
    else children.set(row.ppid, [row]);
  }
  const result = [leader];
  const visited = new Set([root]);
  for (const parent of result) {
    for (const child of children.get(parent.pid) ?? []) {
      // Windows leaves a dead parent's number on its orphans after reuse.
      if (visited.has(child.pid) || (child.born && parent.born && child.born < parent.born)) continue;
      visited.add(child.pid);
      result.push(child);
    }
  }
  return result;
}

function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

function exited(child: ChildProcess): boolean {
  return child.exitCode != null || child.signalCode != null;
}

function signalGroup(group: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-group, signal);
  } catch {
    // A shell or one of its jobs may have exited during the snapshot.
  }
}

export type StopRequest = { tree: OwnedTree; resolve: (result: StopResult) => void };

export type StopDependencies = {
  windows: boolean;
  sample: () => Promise<ProcessSample[]>;
  alive: (pid: number) => boolean;
  stopWindows: (roots: number[]) => Promise<unknown>;
  signal: (group: number, signal: NodeJS.Signals) => void;
  graceMs: number;
  verifyMs: number;
};

/**
 * A single snapshot and one taskkill invocation cover a whole quit, even
 * when many chats are warm. Never send a command to a pid supplied by the
 * renderer or to a child whose exit we already observed. Captured descendants
 * are only probed by number on Windows, never signalled individually.
 */
export async function stopBatch(requests: StopRequest[], io: StopDependencies): Promise<void> {
  const rows = await io.sample().catch(() => []);
  const roots: ChildProcess[] = [];
  const groups = new Map<OwnedTree, Set<number>>();
  let closingInput = false;
  for (const { tree } of requests) {
    const { child } = tree;
    const pid = child.pid;
    if (!pid || exited(child) || !io.alive(pid)) continue;
    const family = processFamily(pid, rows);
    if (family.length) {
      tree.members ??= new Set<number>();
      for (const row of family) tree.members.add(row.pid);
    }
    if (io.windows) {
      // EOF lets a lone ACP peer flush before escalation. A parent with
      // descendants must remain alive for taskkill /T to identify its tree.
      if (family.length === 1 && ["grok", "codex", "claude", "cursor"].includes(tree.owner ?? "") && child.stdin?.writable) {
        try { child.stdin.end(); closingInput = true; } catch { /* still stop the tree */ }
      }
      roots.push(child);
    } else {
      // Only the process groups led by this launch or its own descendants.
      // Interactive shells put background jobs in separate groups.
      const owned = new Set([pid]);
      const leaders = new Set(family.map(row => row.pid));
      for (const row of family) if (row.pgid > 1 && leaders.has(row.pgid)) owned.add(row.pgid);
      groups.set(tree, owned);
    }
  }
  if (closingInput) await delay(150);
  const live = roots.flatMap(child => child.pid && !exited(child) && io.alive(child.pid) ? [child.pid] : []);
  if (live.length) await io.stopWindows(live).catch(() => undefined);
  for (const owned of groups.values()) for (const group of owned) io.signal(group, "SIGTERM");
  const start = performance.now();
  const pending = new Set(requests);
  let escalated = !groups.size;
  for (;;) {
    for (const item of pending) {
      const { child, members } = item.tree;
      if (!exited(child)) continue;
      if (members && [...members].some(io.alive)) continue;
      pending.delete(item);
      item.resolve(members
        ? { ok: true }
        : { ok: false, unverifiedExit: true, message: "Shell or runtime exited. Could not verify its child processes." });
    }
    if (!pending.size) return;
    const elapsed = performance.now() - start;
    if (!escalated && elapsed >= io.graceMs) {
      escalated = true;
      for (const { tree } of pending) {
        for (const group of groups.get(tree) ?? []) if (io.alive(-group)) io.signal(group, "SIGKILL");
      }
    }
    if (elapsed >= io.verifyMs + (groups.size ? io.graceMs : 0)) break;
    await delay(50);
  }
  for (const { resolve } of pending) resolve({ ok: false, message: "Exit not confirmed for all processes. Retry stop." });
}

const queue: StopRequest[] = [];
let scheduled = false;
let active = 0;

function scheduleBatch(): void {
  if (scheduled || active >= 2 || !queue.length) return;
  scheduled = true;
  setImmediate(() => {
    scheduled = false;
    const batch = queue.splice(0);
    active++;
    void stopBatch(batch, {
      windows: WINDOWS,
      sample: sampleProcesses,
      alive: running,
      stopWindows: roots => capture(system("taskkill.exe"), ["/T", "/F", ...roots.flatMap(pid => ["/PID", String(pid)])], 1_500),
      signal: signalGroup,
      graceMs: 1_500,
      verifyMs: 750,
    }).catch(() => {
      for (const item of batch) item.resolve({ ok: false, message: "Could not confirm process exit. Retry stop." });
    }).finally(() => {
      active--;
      scheduleBatch();
    });
  });
}

export function stopOwnedTree(tree: OwnedTree): Promise<StopResult> {
  return new Promise(resolve => {
    queue.push({ tree, resolve });
    scheduleBatch();
  });
}

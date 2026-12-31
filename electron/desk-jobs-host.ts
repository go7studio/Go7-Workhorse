import { Worker } from "node:worker_threads";
import type { listDropBatch } from "./drop-files";
import type { listDeskSkills, readDeskSkill } from "./desk-export-host";
import type { measureWorktreeStore, sweepAgedStateBackups } from "./user-data-hygiene";
import type { pruneOrphanWorktrees } from "./worktree-host";

export type MeterJob =
  | { type: "claudePlan" }
  | { type: "cursorPlan" }
  | { type: "cursorLedger"; startDate?: number; endDate?: number };

export type DeskJob =
  | { type: "older"; userData: string; ids: string[]; query: string; stop: Int32Array }
  | { type: "selection"; paths: string[] }
  | { type: "readSkill"; query: string; folders: string[]; home: string; shipped?: string }
  | { type: "skills"; folders: string[]; home: string; shipped?: string }
  | { type: "maintenance"; userData: string; keep: string[]; resumable: string[]; stop: Int32Array };

type Results = {
  older: import("../src/lib/older-search").OlderResults | null;
  claudePlan: Awaited<ReturnType<typeof import("./claude-plan").fetchClaudePlanUsage>> | null;
  cursorPlan: Awaited<ReturnType<typeof import("./cursor-plan").fetchCursorPlanUsage>> | null;
  cursorLedger: Awaited<ReturnType<typeof import("./cursor-plan").fetchCursorLedgerEvents>> | null;
  selection: ReturnType<typeof listDropBatch>;
  readSkill: ReturnType<typeof readDeskSkill>;
  skills: ReturnType<typeof listDeskSkills>;
  maintenance: {
    before: ReturnType<typeof measureWorktreeStore>;
    after: ReturnType<typeof measureWorktreeStore>;
    pruned: ReturnType<typeof pruneOrphanWorktrees>;
    backups: ReturnType<typeof sweepAgedStateBackups>;
    cancelled: boolean;
  };
};

/** One short-lived worker per operation. Never do a synchronous retry on the UI thread. */
export function runDeskJob<T extends DeskJob | MeterJob>(entry: string, job: T, timeoutMs = 30_000) {
  return new Promise<Results[T["type"]]>((resolve, reject) => {
    const worker = new Worker(entry, { workerData: job, name: "desk-" + job.type });
    const timer = setTimeout(() => {
      if (job.type === "maintenance") {
        // Let an admitted Git move finish. Killing it halfway can strand the registration.
        Atomics.store(job.stop, 0, 1);
      } else {
        void worker.terminate();
        reject(new Error("Timed out while reading " + job.type));
      }
    }, timeoutMs);
    timer.unref();
    worker.once("message", result => { clearTimeout(timer); resolve(result); });
    worker.once("error", error => { clearTimeout(timer); reject(error); });
    worker.once("exit", code => {
      clearTimeout(timer);
      reject(new Error("No result from " + job.type + " worker (" + code + ")"));
    });
  });
}

/** Only one background sweep. A newly requested workspace wins over cleanup. */
export class SweepGuard {
  private running?: { stop: Int32Array; done: Promise<unknown> };
  private opening = 0;
  constructor(private readonly openWaitMs = 5000) {}

  async start<T>(job: (stop: Int32Array) => Promise<T>): Promise<T | undefined> {
    if (this.opening || this.running) return;
    const stop = new Int32Array(new SharedArrayBuffer(4));
    const done = Promise.resolve().then(() => job(stop));
    this.running = { stop, done };
    try { return await done; }
    finally { this.running = undefined; }
  }

  cancel() {
    if (this.running) Atomics.store(this.running.stop, 0, 1);
  }

  async open<T>(ensure: () => Promise<T>): Promise<T> {
    this.opening++;
    try {
      this.cancel();
      // A move might have already begun. Acknowledge its result before reusing the path.
      if (this.running) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            this.running.done.catch(() => undefined),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error("Workspace maintenance is still running. Try opening again shortly.")), this.openWaitMs);
            }),
          ]);
        } finally { clearTimeout(timer); }
      }
      return await ensure();
    } finally { this.opening--; }
  }
}

/** Concurrent refreshes of the same catalog share a single directory walk.
 * The cache only holds in-flight queries, never deleted skills. */
export function coalesceReads<T>(load: (folders: string[]) => Promise<T>) {
  const jobs = new Map<string, Promise<T>>();
  return {
    read(folders: string[]) {
      const key = JSON.stringify(folders);
      const current = jobs.get(key);
      if (current) return current;
      const result = load(folders).finally(() => {
        if (jobs.get(key) === result) jobs.delete(key);
      });
      jobs.set(key, result);
      return result;
    },
    invalidate() { jobs.clear(); },
  };
}

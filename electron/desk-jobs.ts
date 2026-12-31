import { parentPort, workerData } from "node:worker_threads";
import fs from "node:fs";
import path from "node:path";
import { olderResults } from "../src/lib/older-search";
import { readTranscriptSidecar, transcriptSidecarPath } from "./transcript-store";
import { listDropBatch } from "./drop-files";
import { listDeskSkills, readDeskSkill } from "./desk-export-host";
import { measureWorktreeStore, sweepAgedStateBackups } from "./user-data-hygiene";
import { pruneOrphanWorktrees } from "./worktree-host";
import type { DeskJob } from "./desk-jobs-host";

/** This entry point has no Electron imports or renderer-supplied executable code. */
function run(job: DeskJob) {
  if (job.type === "older") return olderResults(job.ids, job.query,
    id => readTranscriptSidecar(transcriptSidecarPath(job.userData, id)), () => Atomics.load(job.stop, 0) !== 0);
  if (job.type === "selection") return listDropBatch(job.paths);
  if (job.type === "readSkill") return readDeskSkill(job.query, job.folders, job.home, job.shipped);
  if (job.type === "skills") return listDeskSkills(job.folders, job.home, job.shipped);
  const { userData, keep, resumable, stop } = job;
  const root = path.join(userData, "worktrees");
  const cancelled = () => Atomics.load(stop, 0) !== 0;
  // Never traverse a redirected managed root during automatic cleanup.
  if (fs.existsSync(root) && !fs.lstatSync(root).isDirectory()) throw new Error("Unexpected worktree root");
  const before = measureWorktreeStore(root);
  const pruned = pruneOrphanWorktrees(root, keep, {
    resumable: new Set(resumable),
    cancelled,
    cleanOnly: true,
  });
  const after = measureWorktreeStore(root);
  const backups = cancelled() ? { removed: [], bytes: 0 } : sweepAgedStateBackups(userData);
  return { before, after, pruned, backups, cancelled: cancelled() };
}

if (parentPort) parentPort.postMessage(run(workerData as DeskJob));

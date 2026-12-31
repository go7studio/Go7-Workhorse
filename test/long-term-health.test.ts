import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  MAIN_LOG_MAX_BYTES,
  MAIN_LOG_MEMORY_INTERVAL_MS,
  faultDetail,
  memoryDetail,
  openMainLog,
  startMemoryLog,
} from "../electron/main-log";
import {
  DEFAULT_STALL_THRESHOLD_MS,
  TRACING_STALL_THRESHOLD_MS,
  appendHeartbeatEntry,
  stallThresholdMs,
} from "../electron/perf-heartbeat";
import {
  STATE_BACKUP_INTERVAL_MS,
  STATE_FSYNC_INTERVAL_MS,
  WORKTREE_KEEP_AFTER_FINISH_MS,
  dueByInterval,
  isRetiredWorkerRow,
  sameJsonValue,
  worktreeKeepSet,
  worktreeResumableSet,
} from "../electron/state-persistence";
import {
  STATE_NAMED_BACKUP_MAX_AGE_MS,
  WORKTREE_MAX_TREES,
  measureWorktreeStore,
  sweepAgedStateBackups,
  sweepStaleUserData,
} from "../electron/user-data-hygiene";
import {
  RETAINED_REPORT_CHAR_LIMIT,
  TRANSCRIPT_OFFLOAD_PER_SAVE,
  isTerminalWorker,
  offloadSessionTranscript,
  offloadStateTranscripts,
  readTranscriptSidecar,
  repairRetiredSidecars,
  retentionDaysFromSettings,
  retireSessionTranscript,
  transcriptSidecarPath,
  type TranscriptIo,
} from "../electron/transcript-store";
import {
  RETENTION_DAYS_DEFAULT,
  mergeTranscriptRows,
  normalizeRetentionDays,
  normalizeTranscriptSidecar,
  sessionMessagesWithSidecar,
  transcriptFetchPlan,
  transcriptStillOnDisk,
  type TranscriptSidecar,
} from "../src/lib/transcript-sidecar";
import { catalogSessions, sessionTranscript } from "../src/lib/session-bridge";
import { workerStartMessages, workerStatusSnapshot } from "../src/lib/subagents";
import { exportChatToFolder } from "../electron/desk-export-host";
import { normalizeSettings } from "../src/lib/settings";
import { normalizeSession } from "../src/lib/session";
import type { ChatMessage, Session } from "../src/lib/types";

/*
 * Lane 2b: the desk's long-term health. Every test here stands for a number
 * measured on a live desk that had been running for a year — 137 worktrees and
 * 59 GB of userData a sweep never touched, a 46 MB state file 61% of which was
 * finished workers' step-by-step reasoning, and a stall recorder whose output
 * folder had never existed.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Windows CI checks out with autocrlf, so a source pin that reads raw bytes fails there. */
function source(...parts: string[]): string {
  return fs.readFileSync(path.join(ROOT, ...parts), "utf8").replace(/\r\n/g, "\n");
}

function scratch(label: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `workhorse-${label}-`));
}

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;

function worker(id: string, status: string, finishedAt?: number): Record<string, unknown> {
  return { id, hidden: true, agentRun: finishedAt === undefined ? { status } : { status, finishedAt } };
}

/* ------------------------------------------------------- item 1: the reaper */

test("a finished worker's tree becomes a candidate; a running one's never does", () => {
  const sessions = [
    { id: "sess_visible" },
    worker("sess_done", "completed", NOW - 30 * DAY),
    worker("sess_running", "running"),
  ];
  const keep = worktreeKeepSet(sessions, { now: NOW });

  // This is the whole defect. The old call site passed every session id, so
  // `sess_done` was in the live set and its tree was skipped forever.
  assert.ok(!keep.includes("sess_done"), "a worker that finished a month ago must be sweepable");
  assert.ok(keep.includes("sess_running"), "a running worker's tree is being written to");
  assert.ok(keep.includes("sess_visible"), "a visible chat is somebody's open window on that folder");
});

test("the age floor keeps a tree for a week after its worker finished", () => {
  const yesterday = [worker("sess_fresh", "completed", NOW - DAY)];
  assert.deepEqual(worktreeKeepSet(yesterday, { now: NOW }), ["sess_fresh"]);

  const lastWeek = [worker("sess_old", "completed", NOW - 8 * DAY)];
  assert.deepEqual(worktreeKeepSet(lastWeek, { now: NOW }), []);

  // The boundary itself keeps, because the floor is "at least this long".
  const exactly = [worker("sess_edge", "completed", NOW - WORKTREE_KEEP_AFTER_FINISH_MS + 1)];
  assert.deepEqual(worktreeKeepSet(exactly, { now: NOW }), ["sess_edge"]);
});

test("every terminal status is a candidate after the grace, interrupted included, and interrupted is marked resumable", () => {
  const long = NOW - 90 * DAY;
  for (const status of ["completed", "failed", "cancelled", "timed-out", "budget-exceeded", "interrupted"]) {
    assert.deepEqual(
      worktreeKeepSet([worker(`sess_${status}`, status, long)], { now: NOW }),
      [],
      `${status}: the folder may go once the grace has passed`,
    );
  }
  // `interrupted` can still be picked up again. The sweep keeps its folder's
  // exact state as a rescue ref before it goes, and resuming rebuilds the
  // folder from that ref, so the promise in src/lib/types.ts still holds.
  const sessions = [worker("sess_int", "interrupted", long), worker("sess_done", "completed", long)];
  assert.deepEqual(worktreeResumableSet(sessions), ["sess_int"]);
  // Inside the grace it is kept like any other.
  assert.deepEqual(worktreeKeepSet([worker("sess_new", "interrupted", NOW - DAY)], { now: NOW }), ["sess_new"]);
});

test("anything the live set cannot read for certain keeps its tree", () => {
  const long = NOW - 90 * DAY;
  const unreadable = [
    { id: "sess_no_run", hidden: true },
    { id: "sess_no_status", hidden: true, agentRun: {} },
    { id: "sess_odd_status", hidden: true, agentRun: { status: "something-new", finishedAt: long } },
    { id: "sess_no_clock", hidden: true, agentRun: { status: "completed" } },
    { id: "sess_zero_clock", hidden: true, agentRun: { status: "completed", finishedAt: 0 } },
  ];
  assert.deepEqual(worktreeKeepSet(unreadable, { now: NOW }).sort(), [
    "sess_no_clock",
    "sess_no_run",
    "sess_no_status",
    "sess_odd_status",
    "sess_zero_clock",
  ]);

  // Junk rows contribute nothing rather than throwing.
  assert.deepEqual(worktreeKeepSet([null, 7, "x", [], { hidden: true }], { now: NOW }), []);
});

test("a finished worker falls back to startedAt when nothing recorded the finish", () => {
  const recent = [{ id: "sess_a", hidden: true, agentRun: { status: "completed", startedAt: NOW - DAY } }];
  assert.deepEqual(worktreeKeepSet(recent, { now: NOW }), ["sess_a"]);
  const ancient = [{ id: "sess_b", hidden: true, agentRun: { status: "completed", startedAt: NOW - 90 * DAY } }];
  assert.deepEqual(worktreeKeepSet(ancient, { now: NOW }), []);
});

test("the sweep is handed the keep set, off the boot path, and every Lane 0 refusal still runs", () => {
  const main = source("electron", "main.ts");
  // The bug was `pruneOrphanWorktrees(root, liveSessionIds)` inside state:load.
  assert.doesNotMatch(main, /pruneOrphanWorktrees\([^)]*liveSessionIds/);
  assert.match(main, /worktreeKeepSet\(sessions\).*worktreeKeepSet\(current\)/);
  assert.match(main, /type: "maintenance", userData, keep, resumable, stop/);
  const job = source("electron", "desk-jobs.ts");
  assert.match(job, /pruneOrphanWorktrees\(root, keep, \{\s*resumable: new Set\(resumable\),\s*cancelled,\s*cleanOnly: true/);
  // state:load must hand the prune to the timer, not run it between read and reply.
  assert.match(main, /scheduleHousekeeping\(checkpointSessions\(sessions\)\)/);
  assert.match(main, /const timer = setTimeout\(\(\) => \{\s*void runHousekeeping\(latestSavedSessions \?\? sessions\)/);
  assert.match(main, /\}, HOUSEKEEPING_DELAY_MS\);/);

  const host = source("electron", "worktree-host.ts");
  for (const refusal of ["headIsReachable", "ignoredWorkAtRisk", "holdsNoFiles"]) {
    assert.match(host, new RegExp(`${refusal}\\(`), `${refusal} is Lane 0's and must still be called`);
  }
});

test("the worktree folder has a stated ceiling and the count costs one readdir", () => {
  const dir = scratch("worktree-ceiling");
  try {
    assert.deepEqual(measureWorktreeStore(path.join(dir, "missing")), {
      trees: 0,
      bytes: -1,
      overTrees: false,
      overBytes: false,
    });

    for (let index = 0; index < WORKTREE_MAX_TREES + 1; index += 1) {
      fs.mkdirSync(path.join(dir, `sess_${index}`));
      fs.writeFileSync(path.join(dir, `sess_${index}`, "a.txt"), "x".repeat(10));
    }
    const counted = measureWorktreeStore(dir);
    assert.equal(counted.trees, WORKTREE_MAX_TREES + 1);
    assert.equal(counted.overTrees, true);
    // -1 is "not measured", not "empty". A deep walk of dependency trees is not
    // something the boot path may be made to pay for by accident.
    assert.equal(counted.bytes, -1);

    const sized = measureWorktreeStore(dir, { measureBytes: true });
    assert.equal(sized.bytes, (WORKTREE_MAX_TREES + 1) * 10);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* ------------------------------------------- item 2: transcripts have a plan */

function finishedWorker(id: string) {
  return {
    id,
    hidden: true,
    agentRun: { status: "completed", finishedAt: NOW },
    messages: [
      { id: "m1", role: "user", text: "the brief" },
      { id: "m2", role: "assistant", kind: "thought", text: "x".repeat(400) },
      { id: "m3", role: "assistant", kind: "tool", text: "y".repeat(400) },
      { id: "m4", role: "assistant", text: "the final report" },
    ],
  };
}

test("a finished worker's steps go to a sidecar and come back exactly", () => {
  const dir = scratch("transcript-round-trip");
  try {
    const original = finishedWorker("sess_w1");
    const offloaded = offloadSessionTranscript(original, dir) as Record<string, unknown>;

    // Prose stays where a person reads it; the steps do not.
    const inline = offloaded.messages as Array<{ id: string }>;
    assert.deepEqual(inline.map((row) => row.id), ["m1", "m4"]);
    assert.equal(offloaded.transcriptOffloaded, 2);
    assert.equal(offloaded.transcriptSidecar, transcriptSidecarPath(dir, "sess_w1"));
    assert.ok(fs.existsSync(offloaded.transcriptSidecar as string));

    // The read path both callers use: one small file, then the shared merge.
    const sidecar = readTranscriptSidecar(offloaded.transcriptSidecar as string)!;
    assert.equal(sidecar.sessionId, "sess_w1");
    assert.deepEqual(mergeTranscriptRows(inline as ChatMessage[], sidecar), original.messages);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an unwritable sidecar leaves every row inline", () => {
  const dir = scratch("transcript-unwritable");
  try {
    // A file where the transcripts directory needs to be: the write cannot land,
    // so the only honest answer is to keep holding the rows.
    fs.writeFileSync(path.join(dir, "transcripts"), "not a directory");
    const original = finishedWorker("sess_w2");
    const result = offloadSessionTranscript(original, dir) as Record<string, unknown>;
    assert.equal(result, original, "fail closed: the same object back, untouched");
    assert.equal((result.messages as unknown[]).length, 4);
    assert.equal("transcriptSidecar" in result, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a write that lands short never lets the inline copy go", () => {
  const dir = scratch("transcript-verify");
  try {
    // A write that throws no error and still does not put the rows on disk.
    // This is the case the verify exists for: `atomicWriteJson` returning
    // cleanly is not the same as the bytes being there to read.
    const store = new Map<string, string>();
    const short: TranscriptIo = {
      write: (file, sidecar) => store.set(file, JSON.stringify({ ...sidecar, rows: sidecar.rows.slice(1) })),
      read: (file) => {
        const text = store.get(file);
        if (text === undefined) throw new Error("ENOENT");
        return text;
      },
      exists: (file) => store.has(file),
    };
    const original = finishedWorker("sess_w3");
    const result = offloadSessionTranscript(original, dir, short) as Record<string, unknown>;

    assert.equal(result, original, "the verify refused, so the session comes back untouched");
    assert.equal((result.messages as unknown[]).length, 4);
    assert.equal("transcriptSidecar" in result, false);

    // The same write through the whole-state path is refused the same way.
    const state = offloadStateTranscripts({ sessions: [finishedWorker("sess_w3b")] }, dir, short) as {
      sessions: Array<Record<string, unknown>>;
    };
    assert.equal((state.sessions[0].messages as unknown[]).length, 4);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a sidecar written to a different chat's name is refused", () => {
  const dir = scratch("transcript-wrong-owner");
  try {
    const store = new Map<string, string>();
    const swapped: TranscriptIo = {
      write: (file, sidecar) => store.set(file, JSON.stringify({ ...sidecar, sessionId: "somebody-else" })),
      read: (file) => store.get(file) ?? "",
      exists: (file) => store.has(file),
    };
    const original = finishedWorker("sess_w5");
    const result = offloadSessionTranscript(original, dir, swapped) as Record<string, unknown>;
    assert.equal((result.messages as unknown[]).length, 4);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("one save writes a bounded number of sidecars, and a settled desk writes none", () => {
  const dir = scratch("transcript-budget");
  try {
    let writes = 0;
    const store = new Map<string, string>();
    const counting: TranscriptIo = {
      write: (file, sidecar) => {
        writes += 1;
        store.set(file, JSON.stringify(sidecar));
      },
      read: (file) => store.get(file) ?? "",
      exists: (file) => store.has(file),
    };

    // The shape of the live desk on the launch after this ships. Every write
    // flushes, and the offload runs on the main loop before the save's first
    // await, so an unbounded first pass is seconds of held loop.
    const backlog = () => ({
      sessions: Array.from({ length: 200 }, (_, index) => finishedWorker(`sess_backlog_${index}`)),
    });

    const first = offloadStateTranscripts(backlog(), dir, counting) as { sessions: Array<Record<string, unknown>> };
    assert.equal(writes, TRANSCRIPT_OFFLOAD_PER_SAVE, "one save may not flush the whole backlog");
    assert.equal(
      first.sessions.filter((row) => "transcriptSidecar" in row).length,
      TRANSCRIPT_OFFLOAD_PER_SAVE,
      "the ones it could not write keep every row",
    );
    assert.equal((first.sessions[TRANSCRIPT_OFFLOAD_PER_SAVE].messages as unknown[]).length, 4);

    // Saves keep chipping at it, and each one is the same bounded size.
    offloadStateTranscripts(backlog(), dir, counting);
    assert.equal(writes, TRANSCRIPT_OFFLOAD_PER_SAVE * 2);

    // Once everything is written, a save writes nothing and still offloads
    // everything — the budget only ever charges for a write.
    for (let save = 0; save < 20; save += 1) offloadStateTranscripts(backlog(), dir, counting);
    assert.equal(writes, 200, "the backlog clears exactly once, then stops");
    const settled = offloadStateTranscripts(backlog(), dir, counting) as { sessions: Array<Record<string, unknown>> };
    assert.equal(writes, 200, "a settled desk pays nothing");
    assert.equal(settled.sessions.filter((row) => "transcriptSidecar" in row).length, 200);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the desk does not rewrite a sidecar it has already verified", () => {
  const dir = scratch("transcript-memo");
  try {
    let writes = 0;
    const store = new Map<string, string>();
    const counting: TranscriptIo = {
      write: (file, sidecar) => {
        writes += 1;
        store.set(file, JSON.stringify(sidecar));
      },
      read: (file) => store.get(file) ?? "",
      exists: (file) => store.has(file),
    };

    // The renderer holds the whole desk and hands it back on every save, rows
    // and all. Without the memo this is 624 sidecar rewrites a save.
    for (let save = 0; save < 5; save += 1) {
      const result = offloadSessionTranscript(finishedWorker("sess_memo"), dir, counting) as Record<string, unknown>;
      assert.equal((result.messages as unknown[]).length, 2, `save ${save} still offloads`);
    }
    assert.equal(writes, 1, "one verified write per chat per launch");

    // The memo alone is not trusted. A sidecar that has gone from disk is
    // written and verified again before the inline rows are cleared.
    store.clear();
    const after = offloadSessionTranscript(finishedWorker("sess_memo"), dir, counting) as Record<string, unknown>;
    assert.equal(writes, 2, "a vanished sidecar is rewritten, not assumed");
    assert.equal((after.messages as unknown[]).length, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/*
 * 2026-09-13, the live desk after 0.6.74: `state:save` returns nothing, so the
 * renderer never learns that a save retired a worker and hands the same copy
 * back on the next save — prose inline, pointer set, still due. The same
 * twenty-five workers were retired on every save, 300 MB of sidecars rewritten
 * every three seconds, the main loop held 95% of the time, and every pass
 * appended the stale inline rows to a file that already held them: 108,135
 * duplicate rows across twenty-five files after one afternoon.
 */

function countingIo() {
  let writes = 0;
  const store = new Map<string, string>();
  const io: TranscriptIo = {
    write: (file, sidecar) => {
      writes += 1;
      store.set(file, JSON.stringify(sidecar));
    },
    read: (file) => store.get(file) ?? "",
    exists: (file) => store.has(file),
  };
  return { io, store, writes: () => writes };
}

/** A finished worker a week past retention, in the shape the renderer holds it after its steps were offloaded. */
function agedOffloadedWorker(id: string, dir: string, io: TranscriptIo) {
  const week = 7 * 24 * 60 * 60 * 1000;
  const aged = { ...finishedWorker(id), agentRun: { status: "completed", finishedAt: NOW - week - 1 } };
  return offloadSessionTranscript(aged, dir, io) as Record<string, unknown>;
}

test("a save that hands back the renderer's stale copy of a retired worker writes nothing", () => {
  const dir = scratch("transcript-retire-once");
  try {
    const { io, store, writes } = countingIo();
    const held = Array.from({ length: TRANSCRIPT_OFFLOAD_PER_SAVE + 5 }, (_, index) => agedOffloadedWorker(`sess_due_${index}`, dir, io));
    assert.equal(writes(), held.length, "the steps went out once each");
    for (const row of held) assert.equal((row.messages as unknown[]).length, 2, "the prose stayed inline beside the pointer");
    const wrote = writes();
    // What the renderer sends on every save: the same objects, every time.
    const desk = () => ({ settings: { retentionDays: 7 }, sessions: held });

    const first = offloadStateTranscripts(desk(), dir, io, { now: NOW }) as { sessions: Array<Record<string, unknown>> };
    assert.equal(writes() - wrote, TRANSCRIPT_OFFLOAD_PER_SAVE, "one save retires a bounded number");
    const retired = (rows: Array<Record<string, unknown>>) => rows.filter((row) => (row.messages as unknown[]).length === 0);
    assert.equal(retired(first.sessions).length, TRANSCRIPT_OFFLOAD_PER_SAVE);

    // The next save carries the same stale copies. They cost nothing, and the
    // budget goes to the five still waiting.
    const second = offloadStateTranscripts(desk(), dir, io, { now: NOW }) as { sessions: Array<Record<string, unknown>> };
    assert.equal(writes() - wrote, held.length, "the retired ones are not rewritten; the waiting five are");
    assert.equal(retired(second.sessions).length, held.length);
    for (const row of second.sessions) {
      const sidecar = JSON.parse(store.get(row.transcriptSidecar as string) ?? "null");
      assert.equal(sidecar.total, 4, "a sidecar holds the transcript once");
      assert.equal(sidecar.rows.length, 4);
      assert.equal(row.transcriptOffloaded, 4);
      assert.equal(row.retainedReport, "the final report");
    }

    // Twenty more saves of the same copies: not a byte.
    for (let save = 0; save < 20; save += 1) offloadStateTranscripts(desk(), dir, io, { now: NOW });
    assert.equal(writes() - wrote, held.length, "a settled desk pays nothing");

    // The retired row is built from the live copy, so a rename is kept.
    const renamed = offloadStateTranscripts(
      { settings: { retentionDays: 7 }, sessions: [{ ...held[0], title: "renamed since" }] },
      dir,
      io,
      { now: NOW },
    ) as { sessions: Array<Record<string, unknown>> };
    assert.equal(renamed.sessions[0].title, "renamed since");
    assert.equal(writes() - wrote, held.length);

    // A copy carrying a row the sidecar lacks is not stale. It pays once, and
    // the new row is in the file.
    const late = { ...held[0], messages: [...(held[0].messages as unknown[]), { id: "m5", role: "assistant", text: "a late answer" }] };
    const third = offloadStateTranscripts({ settings: { retentionDays: 7 }, sessions: [late] }, dir, io, { now: NOW }) as {
      sessions: Array<Record<string, unknown>>;
    };
    assert.equal(writes() - wrote, held.length + 1, "a real change pays for one retirement");
    const grown = JSON.parse(store.get(third.sessions[0].transcriptSidecar as string) ?? "null");
    assert.deepEqual(grown.rows.map((row: { message: { id: string } }) => row.message.id), ["m1", "m2", "m3", "m4", "m5"]);
    assert.equal(third.sessions[0].transcriptOffloaded, 5);

    // The memo alone is not trusted. A sidecar gone from disk is written again
    // when the copy still holds every row; a copy whose steps were in that file
    // is refused instead, exactly as a retirement with a lost sidecar always was.
    const file = held[1].transcriptSidecar as string;
    store.delete(file);
    const refused = offloadStateTranscripts({ settings: { retentionDays: 7 }, sessions: [held[1]] }, dir, io, { now: NOW }) as {
      sessions: Array<Record<string, unknown>>;
    };
    assert.equal(writes() - wrote, held.length + 1, "a lost sidecar with the steps in it stops the retirement");
    assert.equal((refused.sessions[0].messages as unknown[]).length, 2, "and the copy keeps what it holds");
    const whole = { ...finishedWorker("sess_due_1"), agentRun: { status: "completed", finishedAt: NOW - 7 * 24 * 60 * 60 * 1000 - 1 } };
    const rewritten = offloadStateTranscripts({ settings: { retentionDays: 7 }, sessions: [whole] }, dir, io, { now: NOW }) as {
      sessions: Array<Record<string, unknown>>;
    };
    assert.equal(writes() - wrote, held.length + 2, "a vanished sidecar is rewritten from a whole copy, not assumed");
    assert.equal(JSON.parse(store.get(file) ?? "null").total, 4);
    assert.equal(rewritten.sessions[0].transcriptOffloaded, 4);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("retiring a stale copy again never grows the sidecar", () => {
  // The memo is one process's memory. This is the write itself: handed a copy
  // whose pointer names a sidecar already holding every row, the merge appends
  // the inline prose after the restored array, and before this fix each
  // retirement wrote that longer array back — 2,380 rows to 2,386 in nine
  // seconds on the live desk, 118 unique rows in a 12,268-row file by evening.
  const dir = scratch("transcript-no-growth");
  try {
    const { io, store } = countingIo();
    const stale = agedOffloadedWorker("sess_stale", dir, io);
    const once = retireSessionTranscript(stale, dir, io) as Record<string, unknown>;
    assert.equal(once.transcriptOffloaded, 4);
    // Same stale copy, retired again as a fresh process would.
    const again = retireSessionTranscript(stale, dir, io) as Record<string, unknown>;
    assert.equal(again.transcriptOffloaded, 4, "the second retirement holds the same four rows");
    const sidecar = JSON.parse(store.get(again.transcriptSidecar as string) ?? "null");
    assert.equal(sidecar.total, 4);
    assert.deepEqual(sidecar.rows.map((row: { message: { id: string } }) => row.message.id), ["m1", "m2", "m3", "m4"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the merge never appends a row the restored array already holds", () => {
  const row = (id: string): ChatMessage => ({ id, role: "assistant", text: id, createdAt: 0 });
  const full: TranscriptSidecar = {
    version: 1,
    sessionId: "s",
    total: 3,
    rows: [{ index: 0, message: row("a") }, { index: 1, message: row("b") }, { index: 2, message: row("c") }],
  };
  // A retired chat's stale copy: its prose inline, every row in the file.
  assert.deepEqual(mergeTranscriptRows([row("a"), row("c")], full)?.map((m) => m.id), ["a", "b", "c"]);
  // A row appended since is still a later row.
  assert.deepEqual(mergeTranscriptRows([row("a"), row("d")], full)?.map((m) => m.id), ["a", "b", "c", "d"]);
  assert.deepEqual(mergeTranscriptRows([], full)?.map((m) => m.id), ["a", "b", "c"]);
  // The note the desk appends when a sidecar would not load (missingTranscriptId
  // in store.tsx) is a later row too, and a later open must still carry it.
  const note = row("msg_transcript_missing_s");
  assert.deepEqual(mergeTranscriptRows([row("a"), note], full)?.map((m) => m.id), ["a", "b", "c", "msg_transcript_missing_s"]);
});

test("a sidecar bloated by re-retirement reads back once per row, and housekeeping rewrites it once", async () => {
  const dir = scratch("transcript-repair");
  try {
    const { io, store, writes } = countingIo();
    const row = (id: string): ChatMessage => ({ id, role: "assistant", text: id, createdAt: 0 });
    // The live desk's shape, small: three rows, then the prose appended on
    // every one of three more saves. The later copies carry different text so
    // the assertion can tell first-wins from last-wins.
    const stale = (id: string, pass: number): ChatMessage => ({ ...row(id), text: `${id} as re-appended on pass ${pass}` });
    const rows = [row("a"), row("b"), row("c"), stale("b", 1), stale("c", 1), stale("b", 2), stale("c", 2), stale("b", 3), stale("c", 3)];
    const bloated: TranscriptSidecar = { version: 1, sessionId: "sess_bloat", total: rows.length, rows: rows.map((message, index) => ({ index, message })) };
    const file = transcriptSidecarPath(dir, "sess_bloat");
    store.set(file, JSON.stringify(bloated));

    const read = readTranscriptSidecar(file, io);
    assert.deepEqual(read?.rows.map((r) => r.message.id), ["a", "b", "c"], "a read never shows a row twice");
    assert.deepEqual(read?.rows.map((r) => r.message.text), ["a", "b", "c"], "the first copy is the one kept");
    assert.equal(read?.total, 3);

    // A partial sidecar keeps its seats even with a repeated id: the inline
    // half is counted against them.
    const partialFile = transcriptSidecarPath(dir, "sess_partial");
    const partial: TranscriptSidecar = { version: 1, sessionId: "sess_partial", total: 4, rows: [{ index: 1, message: row("b") }, { index: 2, message: row("b") }] };
    store.set(partialFile, JSON.stringify(partial));
    assert.deepEqual(readTranscriptSidecar(partialFile, io), partial);

    const sessions = [
      { id: "sess_bloat", hidden: true, agentRun: { status: "completed" }, messages: [], transcriptSidecar: file },
      { id: "sess_partial", hidden: true, agentRun: { status: "completed" }, messages: [row("a"), row("d")], transcriptSidecar: partialFile },
      { id: "sess_live", hidden: false, status: "idle", messages: [row("x")] },
    ];
    const first = await repairRetiredSidecars(sessions, dir, io, { yieldLoop: async () => undefined });
    assert.deepEqual({ files: first.files, rowsDropped: first.rowsDropped }, { files: 1, rowsDropped: 6 });
    assert.ok(first.bytesAfter < first.bytesBefore);
    assert.equal(writes(), 1, "only the bloated file is rewritten");
    const repaired = JSON.parse(store.get(file) ?? "null");
    assert.equal(repaired.total, 3);
    assert.deepEqual(repaired.rows.map((r: { message: { text: string } }) => r.message.text), ["a", "b", "c"], "the file keeps the first copies");
    assert.equal(store.get(partialFile), JSON.stringify(partial), "a partial sidecar is not touched");

    const second = await repairRetiredSidecars(sessions, dir, io, { yieldLoop: async () => undefined });
    assert.equal(second.files, 0, "a repaired desk pays nothing");
    assert.equal(writes(), 1);

    // Bounded per launch, like a save.
    const many = Array.from({ length: 3 }, (_, index) => {
      const id = `sess_many_${index}`;
      const f = transcriptSidecarPath(dir, id);
      store.set(f, JSON.stringify({ ...bloated, sessionId: id }));
      return { id, hidden: true, agentRun: { status: "completed" }, messages: [], transcriptSidecar: f };
    });
    const bounded = await repairRetiredSidecars(many, dir, io, { limit: 2, yieldLoop: async () => undefined });
    assert.equal(bounded.files, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("only terminal workers are offloaded, and nothing is ever deleted", () => {
  const dir = scratch("transcript-scope");
  try {
    assert.equal(isTerminalWorker({ hidden: true, agentRun: { status: "completed" } }), true);
    assert.equal(isTerminalWorker({ hidden: true, agentRun: { status: "running" } }), false);
    assert.equal(isTerminalWorker({ hidden: true, agentRun: { status: "interrupted" } }), false);
    assert.equal(isTerminalWorker({ agentRun: { status: "completed" } }), false, "a visible chat is not a worker");

    const running = { ...finishedWorker("sess_live"), agentRun: { status: "running" } };
    assert.equal(offloadSessionTranscript(running, dir), running);

    const state = { sessions: [finishedWorker("sess_a"), running] };
    const next = offloadStateTranscripts(state, dir) as { sessions: Array<Record<string, unknown>> };
    assert.equal(next.sessions[0].transcriptOffloaded, 2);
    assert.equal(next.sessions[1], running);

    // The sidecar survives the chat vanishing from state. Deleting a file on a
    // reference nobody counted is how the last copy of something goes.
    const orphaned = offloadStateTranscripts({ sessions: [] }, dir);
    assert.deepEqual(orphaned, { sessions: [] });
    assert.ok(fs.existsSync(transcriptSidecarPath(dir, "sess_a")));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a missing or damaged sidecar costs the steps, never the chat", () => {
  const dir = scratch("transcript-damaged");
  try {
    const offloaded = offloadSessionTranscript(finishedWorker("sess_w4"), dir) as Record<string, unknown>;
    const file = offloaded.transcriptSidecar as string;
    const inline = offloaded.messages as ChatMessage[];

    fs.rmSync(file);
    assert.equal(readTranscriptSidecar(file), null, "a sidecar that is gone reads as nothing, not as empty");

    fs.writeFileSync(file, "{ not json");
    assert.equal(readTranscriptSidecar(file), null);

    // A sidecar whose arithmetic does not add up is not spliced back in.
    fs.writeFileSync(file, JSON.stringify({ version: 1, sessionId: "sess_w4", total: 99, rows: [] }));
    const wrong = readTranscriptSidecar(file)!;
    assert.equal(mergeTranscriptRows(inline, wrong), null);

    // Every refusal above leaves the chat holding exactly what it had.
    assert.deepEqual(inline.map((row) => row.id), ["m1", "m4"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the save path offloads transcripts and the desk can read one back", () => {
  const main = source("electron", "main.ts");
  assert.match(main, /offloadStateTranscripts\(/);
  assert.match(main, /ipcMain\.handle\("transcript:load"/);
  assert.match(main, /readTranscriptSidecar\(/);
});

/* --------------------------- item 2b: the chat-open path that reads it back */

/**
 * The desk's open path, driven without React.
 *
 * `transcriptFetchPlan` is the rule the store's effect actually runs on, so
 * this drives the shipped decision rather than a copy of it. The bridge is
 * counted, because "does not refetch" and "never fetches" are claims about how
 * many times the disk was touched and nothing else can check them.
 */
function openDesk(sessions: Array<Record<string, unknown>>, sidecars: Record<string, TranscriptSidecar | null>) {
  const asked = new Set<string>();
  let calls = 0;
  let live = sessions;
  return {
    get sessions() {
      return live;
    },
    get calls() {
      return calls;
    },
    open(sessionId: string | null) {
      const plan = transcriptFetchPlan({ activeSessionId: sessionId, sessions: live as never, asked });
      if (!plan) return;
      asked.add(plan.sessionId);
      calls += 1;
      const sidecar = sidecars[plan.sessionId] ?? null;
      const session = live.find((row) => row.id === plan.sessionId)!;
      const merged = sidecar ? mergeTranscriptRows(session.messages as ChatMessage[], sidecar) : null;
      const noteId = `msg_transcript_missing_${plan.sessionId}`;
      live = live.map((row) =>
        row.id === plan.sessionId
          ? merged
            ? {
                ...row,
                // The store drops its own note once the real rows are back.
                messages: merged.filter((message) => message.id !== noteId),
                transcriptSidecar: undefined,
                transcriptOffloaded: undefined,
              }
            : {
                ...row,
                messages: [
                  ...(row.messages as ChatMessage[]),
                  { id: noteId, role: "system", text: `${plan.offloaded} steps are on disk and could not be loaded.`, createdAt: 0 },
                ],
              }
          : row,
      );
    },
  };
}

test("opening a stripped chat asks once and gets every row back in order", () => {
  const dir = scratch("open-round-trip");
  try {
    const original = finishedWorker("sess_open");
    const offloaded = offloadSessionTranscript(original, dir) as Record<string, unknown>;
    const sidecar = readTranscriptSidecar(offloaded.transcriptSidecar as string)!;
    assert.equal(sidecar.total, 4);
    assert.equal(sidecar.rows.length, 2);

    const desk = openDesk([offloaded, finishedWorker("sess_other")], { sess_open: sidecar });
    desk.open("sess_open");

    assert.equal(desk.calls, 1, "one open, one ask");
    const opened = desk.sessions.find((row) => row.id === "sess_open")!;
    const rows = opened.messages as ChatMessage[];
    assert.equal(rows.length, sidecar.total, "the row count equals the sidecar's total");
    assert.deepEqual(rows.map((row) => row.id), ["m1", "m2", "m3", "m4"], "and each row is back in its own seat");
    assert.deepEqual(rows, original.messages);

    // The pointer goes only once the rows are back, and both halves go together.
    assert.equal(opened.transcriptSidecar, undefined);
    assert.equal(opened.transcriptOffloaded, undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a second open does not ask again, and a chat nobody opened never asks", () => {
  const dir = scratch("open-once");
  try {
    const a = offloadSessionTranscript(finishedWorker("sess_a"), dir) as Record<string, unknown>;
    const b = offloadSessionTranscript(finishedWorker("sess_b"), dir) as Record<string, unknown>;
    const sidecars = {
      sess_a: readTranscriptSidecar(a.transcriptSidecar as string),
      sess_b: readTranscriptSidecar(b.transcriptSidecar as string),
    };

    const desk = openDesk([a, b], sidecars);
    desk.open("sess_a");
    desk.open("sess_a");
    desk.open("sess_a");
    assert.equal(desk.calls, 1, "the rows are already here; asking again is a wasted read");

    // The worker board lists both. Only the one somebody opened was ever read.
    const untouched = desk.sessions.find((row) => row.id === "sess_b")!;
    assert.equal((untouched.messages as unknown[]).length, 2, "sess_b is still stripped");
    assert.equal(untouched.transcriptSidecar, b.transcriptSidecar, "and still knows where its rows are");

    desk.open(null);
    assert.equal(desk.calls, 1, "no active chat, no read");

    desk.open("sess_b");
    assert.equal(desk.calls, 2);
    assert.equal((desk.sessions.find((row) => row.id === "sess_b")!.messages as unknown[]).length, 4);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the plan names the open chat and no other, however many are stripped", () => {
  const stripped = (id: string) => ({ id, transcriptSidecar: `/t/${id}.json`, transcriptOffloaded: 3 });
  // The shape of the live desk: 624 finished workers, all of them stripped,
  // all of them on the worker board.
  const sessions = Array.from({ length: 624 }, (_, index) => stripped(`sess_${index}`));

  const plan = transcriptFetchPlan({ activeSessionId: "sess_400", sessions, asked: new Set() });
  assert.deepEqual(plan, { sessionId: "sess_400", offloaded: 3 }, "the open chat, not the first one it can find");

  // Nothing open, nothing read — this is the boot case, and the reason the
  // rule is written against the active id rather than the list.
  assert.equal(transcriptFetchPlan({ activeSessionId: null, sessions, asked: new Set() }), null);
  assert.equal(transcriptFetchPlan({ activeSessionId: undefined, sessions, asked: new Set() }), null);
  // Already asked this launch: hit or miss, that is the one ask it gets.
  assert.equal(transcriptFetchPlan({ activeSessionId: "sess_400", sessions, asked: new Set(["sess_400"]) }), null);
  // A chat that is open but holds everything already.
  assert.equal(transcriptFetchPlan({ activeSessionId: "plain", sessions: [{ id: "plain" }], asked: new Set() }), null);
  // Half a link is a filename guess waiting to happen.
  assert.equal(
    transcriptFetchPlan({ activeSessionId: "half", sessions: [{ id: "half", transcriptSidecar: "/t/half.json" }], asked: new Set() }),
    null,
  );
  assert.equal(
    transcriptFetchPlan({ activeSessionId: "half", sessions: [{ id: "half", transcriptOffloaded: 3 }], asked: new Set() }),
    null,
  );
  // An id the desk does not have.
  assert.equal(transcriptFetchPlan({ activeSessionId: "sess_gone", sessions, asked: new Set() }), null);
});

test("a sidecar that will not load costs the steps and one line, never the chat", () => {
  const dir = scratch("open-miss");
  try {
    const stripped = offloadSessionTranscript(finishedWorker("sess_miss"), dir) as Record<string, unknown>;
    const desk = openDesk([stripped], { sess_miss: null });
    // Every render of the open chat re-enters the effect. The pointer is still
    // there after a miss, so without the one-ask rule this spins on the disk
    // for as long as the chat is open.
    for (let render = 0; render < 6; render += 1) desk.open("sess_miss");

    const opened = desk.sessions.find((row) => row.id === "sess_miss")!;
    const rows = opened.messages as ChatMessage[];
    assert.deepEqual(rows.slice(0, 2).map((row) => row.id), ["m1", "m4"], "the prose is untouched");
    assert.match(rows[2].text, /2 steps are on disk and could not be loaded\./);
    assert.equal(rows.length, 3, "and the note is written once, not once a render");
    // The pointer stays, so a later launch can try again rather than orphaning
    // the file for good.
    assert.equal(opened.transcriptSidecar, stripped.transcriptSidecar);
    assert.equal(opened.transcriptOffloaded, 2);
    assert.equal(desk.calls, 1, "a miss is not retried on the next render");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a later open still restores order once the note has been appended", () => {
  const dir = scratch("open-after-note");
  try {
    const original = finishedWorker("sess_late");
    const stripped = offloadSessionTranscript(original, dir) as Record<string, unknown>;
    const sidecar = readTranscriptSidecar(stripped.transcriptSidecar as string)!;

    // First launch missed and left a note. The note is appended, so a stricter
    // merge would refuse from here on and the chat would never recover.
    const missed = openDesk([stripped], { sess_late: null });
    missed.open("sess_late");
    const withNote = missed.sessions[0];
    assert.equal((withNote.messages as unknown[]).length, 3);

    const retry = openDesk([withNote], { sess_late: sidecar });
    retry.open("sess_late");
    const rows = retry.sessions[0].messages as ChatMessage[];
    assert.deepEqual(rows.map((row) => row.id), ["m1", "m2", "m3", "m4"], "order restored, note dropped by the store");
    assert.equal(retry.sessions[0].transcriptSidecar, undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the pointer survives a load, or the chat orphans its own steps", () => {
  // normalizeSession builds an allowlist. Before this pair was added to it the
  // desk read a stripped chat, dropped the pointer, saved the prose back, and
  // nothing on disk pointed at the thinking and tool rows again.
  const saved = {
    id: "sess_norm",
    provider: "codex",
    model: "gpt-5.6-sol",
    title: "worker",
    mode: "ask",
    messages: [{ id: "m1", role: "user", text: "brief", createdAt: 1 }],
    transcriptSidecar: "/tmp/x/transcripts/sess_norm.json",
    transcriptOffloaded: 12,
  };
  const loaded = normalizeSession(saved)!;
  assert.equal(loaded.transcriptSidecar, "/tmp/x/transcripts/sess_norm.json");
  assert.equal(loaded.transcriptOffloaded, 12);

  // Both halves or neither: half a link is a filename guess waiting to happen.
  assert.equal(normalizeSession({ ...saved, transcriptOffloaded: 0 })!.transcriptSidecar, undefined);
  assert.equal(normalizeSession({ ...saved, transcriptSidecar: "  " })!.transcriptOffloaded, undefined);
  assert.equal(normalizeSession({ ...saved, transcriptSidecar: undefined })!.transcriptOffloaded, undefined);
});

test("the merge refuses anything that is not one array in two halves", () => {
  const row = (id: string): ChatMessage => ({ id, role: "assistant", text: id, createdAt: 0 });
  const sidecar: TranscriptSidecar = {
    version: 1,
    sessionId: "s",
    total: 4,
    rows: [{ index: 1, message: row("b") }, { index: 2, message: row("c") }],
  };
  assert.deepEqual(mergeTranscriptRows([row("a"), row("d")], sidecar)?.map((m) => m.id), ["a", "b", "c", "d"]);
  // Fewer inline rows than the sidecar was taken from: something is missing, so
  // nothing plausible is assembled out of it.
  assert.equal(mergeTranscriptRows([row("a")], sidecar), null);
  // Two rows claiming one seat.
  assert.equal(
    mergeTranscriptRows([row("a"), row("d")], { ...sidecar, rows: [{ index: 1, message: row("b") }, { index: 1, message: row("c") }] }),
    null,
  );
  // A seat that does not exist.
  assert.equal(normalizeTranscriptSidecar({ ...sidecar, rows: [{ index: 9, message: row("b") }] }), null);
  assert.equal(normalizeTranscriptSidecar({ sessionId: "", total: 1, rows: [] }), null);
  assert.equal(normalizeTranscriptSidecar(null), null);
  assert.equal(normalizeTranscriptSidecar({ sessionId: "s", total: -1, rows: [] }), null);
});

test("the bridge reads one small file and never the desk state", () => {
  const preload = source("electron", "preload.ts");
  assert.match(preload, /loadTranscript: \(sessionId: string\) =>\s*\n\s*ipcRenderer\.invoke\("transcript:load", sessionId\)/);
  assert.match(source("src", "vite-env.d.ts"), /loadTranscript\?: \(sessionId: string\) => Promise</);

  const main = source("electron", "main.ts");
  const handler = main.slice(main.indexOf('ipcMain.handle("transcript:load"'), main.indexOf('ipcMain.handle("state:load"'));
  assert.match(handler, /readTranscriptSidecar\(transcriptSidecarPath\(app\.getPath\("userData"\), sessionId\)\)/);
  assert.doesNotMatch(handler, /readVersionedState|readStateWithSource/, "opening a chat must not parse 46 MB");

  const store = source("src", "lib", "store.tsx");
  assert.match(store, /transcriptFetchPlan\(\{/, "the effect runs the rule the tests drive");
  assert.match(store, /mergeTranscriptRows\(live\.messages, sidecar\)/);
  assert.match(store, /\}, \[ready, state\.activeSessionId, state\.sessions\]\)/, "the ACTIVE chat only");
});

/* ------------------------------------ item 3: boot stops serialising twice */

test("nothing to protect or offload means nothing is rewritten", () => {
  const state = { stateVersion: 2, sessions: [{ id: "sess_a", messages: [{ id: "m1", text: "hello" }] }] };
  assert.equal(sameJsonValue(structuredClone(state), state), true, "an untouched desk must not be rewritten");

  const credentialed = structuredClone(state) as Record<string, unknown>;
  credentialed.settings = { llms: { custom: { credentialId: "custom-default" } } };
  assert.equal(sameJsonValue(credentialed, state), false, "a credential moved into the vault must be written");
});

test("the JSON walk answers exactly what the two stringify calls answered", () => {
  const cases: Array<[unknown, unknown]> = [
    [1, 1],
    [1, 2],
    [null, null],
    [null, 0],
    ["a", "a"],
    ["a", "b"],
    [true, false],
    [[1, 2, 3], [1, 2, 3]],
    [[1, 2], [1, 2, 3]],
    [{ a: 1 }, { a: 1 }],
    [{ a: 1 }, { a: 2 }],
    [{ a: 1 }, { a: 1, b: 2 }],
    [{ a: { b: [1, { c: null }] } }, { a: { b: [1, { c: null }] } }],
    [{ a: { b: [1, { c: null }] } }, { a: { b: [1, { c: 0 }] } }],
    [{ a: undefined }, {}],
    [{ a: undefined, b: 1 }, { b: 1 }],
    [[], {}],
    [{ a: NaN }, { a: null }],
    [{ a: Infinity }, { a: NaN }],
  ];
  for (const [left, right] of cases) {
    assert.equal(
      sameJsonValue(left, right),
      JSON.stringify(left) === JSON.stringify(right),
      `disagreed on ${JSON.stringify(left)} vs ${JSON.stringify(right)}`,
    );
  }
});

test("readStateInner no longer serialises the desk to decide whether to write it", () => {
  const main = source("electron", "main.ts");
  assert.doesNotMatch(
    main,
    /JSON\.stringify\(protectedState\)\s*!==\s*JSON\.stringify\(state\)/,
    "155ms of stringify on the live file, before first paint",
  );
  assert.match(main, /!sameJsonValue\(protectedState, state\)/);
});

test("the walk stops at the first difference instead of building two strings", () => {
  // A difference in the first row must not cost a traversal of the rest.
  const big = { sessions: Array.from({ length: 4_000 }, (_, index) => ({ id: `sess_${index}`, text: "x".repeat(200) })) };
  const changed = structuredClone(big);
  changed.sessions[0].text = "y";

  const walk = process.hrtime.bigint();
  assert.equal(sameJsonValue(changed, big), false);
  const walkNs = Number(process.hrtime.bigint() - walk);

  const stringify = process.hrtime.bigint();
  assert.equal(JSON.stringify(changed) === JSON.stringify(big), false);
  const stringifyNs = Number(process.hrtime.bigint() - stringify);

  // Deliberately loose, per docs/PERFORMANCE.md: this is a tripwire for a
  // complexity class, not a benchmark. It fails if the short circuit is lost.
  assert.ok(
    walkNs * 4 < stringifyNs,
    `short circuit gone: walk ${walkNs}ns vs stringify ${stringifyNs}ns`,
  );
});

/* ------------------------------------------- item 4: the recorder is always on */

test("the recorder runs by default at 250ms and drops to 80ms when hunting", () => {
  assert.equal(stallThresholdMs({}, []), DEFAULT_STALL_THRESHOLD_MS);
  assert.equal(stallThresholdMs({}, []), 250);
  assert.equal(stallThresholdMs({ WORKHORSE_PERF_TRACE: "1" }, []), TRACING_STALL_THRESHOLD_MS);
  assert.equal(stallThresholdMs({}, ["--workhorse-perf-trace"]), 80);
});

test("a Finder launch starts the recorder; only the helper process stays out", () => {
  const main = source("electron", "main.ts");
  // The defect: `if (perfTraceEnabled()) startPerfHeartbeat(...)`. userData/perf
  // had never existed, because a Finder launch sets neither gate.
  assert.doesNotMatch(main, /if \(perfTraceEnabled\(\)\) startPerfHeartbeat/);
  assert.match(main, /if \(!isMcpHelper\) startPerfHeartbeat\(/);
  assert.match(main, /startPerfHeartbeat\(app\.getPath\("userData"\), \{ thresholdMs: stallThresholdMs\(\) \}\)/);
});

test("a state:save row carries the payload size beside the gap and the cause", () => {
  const dir = scratch("heartbeat-bytes");
  try {
    const file = path.join(dir, "heartbeat.jsonl");
    appendHeartbeatEntry(file, { t: 1, gapMs: 300, cause: "state:save", bytes: 47_000_000 });
    appendHeartbeatEntry(file, { t: 2, gapMs: 300, cause: "state:read" });
    const rows = fs.readFileSync(file, "utf8").trim().split("\n").map((row) => JSON.parse(row));
    assert.deepEqual(rows[0], { t: 1, gapMs: 300, cause: "state:save", bytes: 47_000_000 });
    assert.equal("bytes" in rows[1], false, "a cause with no size must not invent one");

    const main = source("electron", "main.ts");
    assert.match(main, /setPerfCause\("state:save", sizeBefore\)/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the save tag clears before the chunked desk write", () => {
  const save = source("electron", "main.ts");
  const body = save.slice(save.indexOf("async function writeState"), save.indexOf("const HOUSEKEEPING_DELAY_MS"));
  const prepared = body.indexOf("prepareDeskSaveText(");
  const clear = body.indexOf("clearPerfCause()");
  const write = body.indexOf("writeVersionedStateAsync(");
  assert.ok(prepared > 0 && clear > prepared && write > clear, "stringify stays tagged; the chunked write must not");
  assert.match(body, /parts: prepared\.parts/);
  assert.match(body, /queueMicrotask\(clearPerfCause\)/);
});

/* ------------------------------------------- item 5: backups on a slower clock */

test("two saves inside the cadence rotate once", () => {
  let lastBackupAt = 0;
  const rotations: number[] = [];
  // One save a second for twelve minutes, which is what a busy desk does.
  for (let at = NOW; at < NOW + 12 * 60_000; at += 1_000) {
    if (dueByInterval(lastBackupAt, at, STATE_BACKUP_INTERVAL_MS)) {
      rotations.push(at);
      lastBackupAt = at;
    }
  }
  // Twelve minutes: the first save, and one at the ten-minute mark. The old
  // one-minute cadence made this twelve, each copying the whole 46 MB file.
  assert.deepEqual(rotations, [NOW, NOW + 10 * 60_000]);

  // The pair the audit named: two saves a minute apart rotate once between them.
  assert.equal(dueByInterval(NOW, NOW + 60_000, STATE_BACKUP_INTERVAL_MS), false);
  assert.equal(dueByInterval(NOW, NOW + STATE_BACKUP_INTERVAL_MS, STATE_BACKUP_INTERVAL_MS), true);
});

test("slowing the rotation did not slow the flush, and three generations are kept", () => {
  assert.equal(STATE_FSYNC_INTERVAL_MS, 60_000, "durability keeps Lane 0's minute cadence");
  assert.ok(STATE_BACKUP_INTERVAL_MS > STATE_FSYNC_INTERVAL_MS);

  const main = source("electron", "main.ts");
  assert.match(main, /const dueForFlush = dueByInterval\(lastStateFsyncAt, now, STATE_FSYNC_INTERVAL_MS\)/);
  assert.match(main, /const fsync = rotateBackups \|\| dueForFlush \|\| grew/);
  // Lane 0's growth trigger and its flush-before-copy both stay.
  assert.match(main, /STATE_FSYNC_GROWTH_BYTES/);
  assert.match(source("electron", "state-persistence.ts"), /await syncFileInPlace\(file\);\n\s*try \{ await fs\.promises\.copyFile/);

  const persistence = source("electron", "state-persistence.ts");
  for (const generation of ["\\.bak`", "\\.bak\\.1`", "\\.bak\\.2`"]) {
    assert.match(persistence, new RegExp(generation), "three generations of backup");
  }
});

/* --------------------------------------------- item 6: the stranded backup */

test("a hand-named state backup is swept after thirty days, and only then", () => {
  const dir = scratch("named-backup");
  try {
    const stranded = path.join(dir, "workhorse-state.json.bak-grok-bot-auth");
    fs.writeFileSync(stranded, "x".repeat(64));
    fs.utimesSync(stranded, new Date(NOW - 400 * DAY), new Date(NOW - 400 * DAY));

    const fresh = path.join(dir, "workhorse-state.json.bak-today");
    fs.writeFileSync(fresh, "x");
    fs.utimesSync(fresh, new Date(NOW - DAY), new Date(NOW - DAY));

    // The rotated generations and the live file are not hand-named backups.
    for (const name of ["workhorse-state.json", "workhorse-state.json.bak", "workhorse-state.json.bak.1"]) {
      const file = path.join(dir, name);
      fs.writeFileSync(file, "keep me");
      fs.utimesSync(file, new Date(NOW - 400 * DAY), new Date(NOW - 400 * DAY));
    }

    const swept = sweepAgedStateBackups(dir, { now: NOW });
    assert.deepEqual(swept.removed, ["workhorse-state.json.bak-grok-bot-auth"]);
    assert.equal(swept.bytes, 64);
    assert.equal(fs.existsSync(stranded), false);
    assert.equal(fs.existsSync(fresh), true);
    assert.equal(fs.existsSync(path.join(dir, "workhorse-state.json")), true);
    assert.equal(fs.existsSync(path.join(dir, "workhorse-state.json.bak")), true);
    assert.equal(fs.existsSync(path.join(dir, "workhorse-state.json.bak.1")), true);

    assert.equal(STATE_NAMED_BACKUP_MAX_AGE_MS, 30 * DAY);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the boot sweep does not take the named backup, and Lane 0's gates stay", () => {
  const dir = scratch("boot-sweep");
  try {
    const stranded = path.join(dir, "workhorse-state.json.bak-grok-bot-auth");
    fs.writeFileSync(stranded, "x");
    fs.utimesSync(stranded, new Date(NOW - 400 * DAY), new Date(NOW - 400 * DAY));

    // The 30-day rule runs on the deferred timer, never on the way to first paint.
    const swept = sweepStaleUserData(dir, { now: NOW });
    assert.deepEqual(swept.removed, []);
    assert.equal(fs.existsSync(stranded), true);

    const hygiene = source("electron", "user-data-hygiene.ts");
    assert.match(hygiene, /STATE_TEMP_MIN_AGE_MS/, "Lane 0's one-hour temp gate");
    const main = source("electron", "main.ts");
    assert.match(main, /if \(isPrimaryInstance && !isMcpHelper\) \{/, "Lane 0 put the boot sweep below the lock");
    assert.match(source("electron", "desk-jobs.ts"), /sweepAgedStateBackups\(userData\)/);
    assert.match(main, /function runHousekeeping/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* ---------------------------------------------- item 7: the main-process log */

test("each event kind the audit asked for writes one line", () => {
  const dir = scratch("main-log-events");
  try {
    const log = openMainLog(dir);
    const events = [
      "startup",
      "ready",
      "window",
      "before-quit",
      "will-quit",
      "exit",
      "uncaughtException",
      "unhandledRejection",
      "render-process-gone",
      "child-process-gone",
      "state:save",
      "vendor:spawn",
      "memory",
      "prune:run",
    ];
    for (const event of events) log.record(event, "detail=1");
    const lines = fs.readFileSync(log.file, "utf8").trim().split("\n");
    assert.equal(lines.length, events.length, "one line per event, no more");
    for (const [index, event] of events.entries()) {
      assert.match(lines[index], new RegExp(`^\\S+ ${event.replace(/[:.]/g, "\\$&")} detail=1$`));
    }

    // The desk must actually emit them, not merely be able to.
    const main = source("electron", "main.ts");
    for (const event of [
      "ready",
      "window",
      "before-quit",
      "will-quit",
      "exit",
      "uncaughtException",
      "unhandledRejection",
      "render-process-gone",
      "child-process-gone",
      "vendor:spawn",
    ]) {
      assert.match(
        main,
        new RegExp(`mainLog\\.record\\(\\s*"${event}"`),
        `main.ts must emit a ${event} line`,
      );
    }
    assert.match(main, /mainLog\.record\("window", "destroyed"\)/);
    assert.match(main, /mainLog\.record\("state:save", `refused empty overwrite/);
    assert.match(main, /startMemoryLog\(mainLog\)/);
    assert.match(main, /crashReporter\.start\(\{ uploadToServer: false \}\)/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the boot line carries what a dead launch needs, and no content", () => {
  const main = source("electron", "main.ts");
  const boot = main.slice(main.indexOf("function bootDetail"), main.indexOf("mainLog.record(\"startup\""));
  for (const field of ["version=", "pid=", "userData=", "state_bytes=", "worktrees=", "path="]) {
    assert.ok(boot.includes(field), `the boot line must carry ${field}`);
  }
  assert.ok(boot.includes("memoryDetail()"), "rss at boot");
  assert.doesNotMatch(boot, /readFileSync|JSON\.parse/, "bootDetail must not parse the desk file before state:load");
  // Timings, counts, sizes and identifiers. Never a title, never a prompt.
  for (const forbidden of ["prompt", "title", "composer", "\\.text"]) {
    assert.doesNotMatch(boot, new RegExp(forbidden), `the boot line must not touch ${forbidden}`);
  }
  const stateLoad = main.slice(main.indexOf('ipcMain.handle("state:load"'), main.indexOf('ipcMain.handle("state:save"'));
  assert.match(stateLoad, /mainLog\.record\(\s*"state:load",\s*`sessions=\$\{sessions\.length\}/);
});

test("a fault line carries the stack, folded, and never the thrown value", () => {
  const error = new Error("save failed");
  const detail = faultDetail(error);
  assert.match(detail, /^Error: save failed \| at /);
  assert.equal(detail.includes("\n"), false, "one line, so grep returns whole events");
  assert.ok(detail.split(" | ").length <= 7, "the tail is cut so one throw cannot fill the ceiling");

  assert.equal(faultDetail("a string reason"), "a string reason");
  // A rejection value may be a whole desk state or a prompt. Its shape is all
  // this log is allowed to say about it.
  assert.equal(faultDetail({ sessions: [{ text: "somebody's private chat" }] }), "non-error object");
  assert.equal(faultDetail(undefined), "non-error undefined");
});

test("memory lines are sizes only, on a slow cadence", async () => {
  const detail = memoryDetail({ rss: 512 * 1024 * 1024, heapUsed: 256 * 1024 * 1024, external: 8 * 1024 * 1024 } as NodeJS.MemoryUsage);
  assert.equal(detail, "rss_mb=512 heap_mb=256 external_mb=8");

  const dir = scratch("memory-log");
  try {
    const log = openMainLog(dir);
    const stop = startMemoryLog(log, { intervalMs: 5 });
    await new Promise((resolve) => setTimeout(resolve, 40));
    stop();
    const lines = fs.readFileSync(log.file, "utf8").trim().split("\n");
    assert.ok(lines.length >= 1);
    assert.match(lines[0], / memory rss_mb=\d+ heap_mb=\d+ external_mb=\d+$/);
    assert.equal(MAIN_LOG_MEMORY_INTERVAL_MS, 10 * 60_000, "slow on purpose: a shape over hours, not a sample a minute");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("rotation still holds once the log carries more event kinds", () => {
  const dir = scratch("main-log-rotation");
  try {
    const log = openMainLog(dir, { maxBytes: 2_048 });
    for (let index = 0; index < 400; index += 1) log.record("state:save", `bytes=${index} ${"x".repeat(80)}`);
    assert.ok(fs.statSync(log.file).size < 2_048 + 200, "the live file stays under its ceiling");
    assert.ok(fs.existsSync(`${log.file}.1`), "exactly one rotation is kept");
    assert.equal(fs.existsSync(`${log.file}.2`), false);
    assert.ok(MAIN_LOG_MAX_BYTES === 512 * 1024, "Lane 0's ceiling is unchanged");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* ------------------------------- item 5: finished work leaves on a clock */

/*
 * The desk this stands for: 29 MB of `workhorse-state.json`, 897 chats, over
 * 800 of them workers whose runs had ended, most older than two days, and not
 * one of them archived. The step offload above took the thinking and tool rows
 * out. Retention takes the rest, on a clock, and every reader that used to
 * reach for `session.messages` has to keep working while it does.
 */

function agedWorker(id: string, finishedAt: number, bulk = 400, report = "the final report"): Record<string, unknown> {
  return {
    id,
    hidden: true,
    parentId: "sess_parent",
    projectId: "proj_1",
    routingMode: "auto",
    provider: "claude",
    model: "claude-opus-5",
    effort: "high",
    status: "idle",
    title: "S7 retention",
    workerName: "Wren",
    mode: "always-approve",
    sandbox: "off",
    environment: { kind: "local" },
    contextUsed: 40_000,
    archivedAt: null,
    // Small, and worth having a week later: what the run was allowed to do, and
    // the vendor's own id for it, which is how the worker is picked up again.
    permissionGrants: [{ id: "g1", tool: "Bash", detail: "read the tree" }],
    vendorSessionId: "vendor_sess_9f2c",
    // The carriers that make a settled worker heavy. None of them describes
    // anything anyone can act on a week after the run ended.
    ledger: { turns: Array.from({ length: 5 }, (_, index) => ({ id: `t${index}`, text: "z".repeat(bulk) })) },
    contextCheckpoint: { summary: "z".repeat(bulk), omittedMessages: 4 },
    routingDecision: { mode: "auto", reason: "z".repeat(bulk) },
    agentRun: {
      status: "completed",
      startedAt: finishedAt - 60_000,
      finishedAt,
      changedFiles: ["src/lib/store.tsx"],
      mission: "S7 retention",
      usedTokens: 1234,
      grantedAccess: { paths: ["/tmp"], source: "desk" },
      constraints: ["z".repeat(bulk)],
      findings: [{ severity: "high", title: "z".repeat(bulk), file: "src/lib/store.tsx:1" }],
      events: [{ at: finishedAt, type: "budget-warn", detail: "z".repeat(bulk) }],
    },
    messages: [
      { id: `${id}_m1`, role: "user", text: "the brief", createdAt: finishedAt - 60_000 },
      { id: `${id}_m2`, role: "assistant", kind: "thought", text: "x".repeat(bulk), createdAt: finishedAt - 40_000 },
      { id: `${id}_m3`, role: "assistant", kind: "tool", text: "y".repeat(bulk), createdAt: finishedAt - 20_000 },
      { id: `${id}_m4`, role: "assistant", text: report, createdAt: finishedAt },
    ],
  };
}

function sessionsOf(state: unknown): Record<string, unknown>[] {
  return (state as { sessions: Record<string, unknown>[] }).sessions;
}

function memoryIo(): { io: TranscriptIo; files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    io: {
      write: (file, sidecar) => files.set(file, JSON.stringify(sidecar)),
      read: (file) => {
        const text = files.get(file);
        if (text === undefined) throw new Error(`no sidecar at ${file}`);
        return text;
      },
      exists: (file) => files.has(file),
    },
  };
}

test("a worker past the window keeps who it was and gives back every row", () => {
  const dir = scratch("retention-round-trip");
  try {
    const original = agedWorker("sess_old", NOW - 8 * DAY);
    const after = offloadStateTranscripts({ sessions: [original], settings: {} }, dir, undefined, { now: NOW });
    const row = sessionsOf(after)[0];

    assert.deepEqual(row.messages, [], "the whole transcript went, not just the steps");
    assert.equal(row.transcriptOffloaded, 4);
    assert.equal(row.transcriptSidecar, transcriptSidecarPath(dir, "sess_old"));

    // Who this worker was, and how the run ended.
    assert.equal(row.id, "sess_old");
    assert.equal(row.title, "S7 retention");
    assert.equal(row.workerName, "Wren");
    assert.equal(row.parentId, "sess_parent");
    assert.equal(row.projectId, "proj_1");
    assert.equal(row.provider, "claude");
    assert.equal(row.model, "claude-opus-5");
    assert.equal(row.effort, "high");
    assert.equal(row.hidden, true, "drop this and eight hundred workers walk back into the sidebar");
    assert.equal(row.routingMode, "auto", "a retired Auto worker must not answer manual; the status snapshot fills a missing value with manual");
    assert.deepEqual(Object.keys(row.agentRun as object).sort(), [
      "changedFiles",
      "finishedAt",
      "mission",
      "startedAt",
      "status",
      "usedTokens",
    ]);
    assert.equal(row.retainedReport, "the final report");

    // Small, and worth having a week later. A person auditing the run wants to
    // see what it was allowed to do; a person reusing the worker needs the
    // vendor's own id for it.
    assert.deepEqual(row.permissionGrants, [{ id: "g1", tool: "Bash", detail: "read the tree" }]);
    assert.equal(row.vendorSessionId, "vendor_sess_9f2c");

    // The heavy carriers go. They describe a run that ended a week ago, and
    // nothing the desk shows reads them off the row: spend rolls up
    // `state.usage`, which retention never touches, and a mission's cap sums
    // `agentRun.usedTokens`, which is still here.
    for (const gone of ["ledger", "contextCheckpoint", "routingDecision"]) {
      assert.equal(gone in row, false, `${gone} has no business surviving retirement`);
    }
    assert.equal("findings" in (row.agentRun as object), false, "findings come back off the retained report");

    // And the transcript itself is intact, row for row, in the order it was in.
    const sidecar = readTranscriptSidecar(row.transcriptSidecar as string)!;
    assert.deepEqual(mergeTranscriptRows([], sidecar), original.messages);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a failed run keeps its reason, and the report is cut to a size a list can afford", () => {
  const dir = scratch("retention-bounded");
  try {
    const failed = agedWorker("sess_failed", NOW - 9 * DAY, 400, "R".repeat(9_000));
    (failed.agentRun as Record<string, unknown>).status = "failed";
    (failed.agentRun as Record<string, unknown>).error = "the gate refused it";
    const row = sessionsOf(offloadStateTranscripts({ sessions: [failed] }, dir, undefined, { now: NOW }))[0];

    assert.equal((row.agentRun as Record<string, unknown>).error, "the gate refused it");
    const kept = String(row.retainedReport);
    assert.ok(kept.length < 9_000, "an unbounded report is how a cap becomes a suggestion");
    assert.ok(kept.startsWith("R".repeat(RETAINED_REPORT_CHAR_LIMIT)));
    assert.match(kept, /workhorse_read_chat/, "the note says where the rest of it is");

    // The full text is on disk, untouched.
    const sidecar = readTranscriptSidecar(row.transcriptSidecar as string)!;
    assert.equal(mergeTranscriptRows([], sidecar)!.at(-1)!.text.length, 9_000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the clock decides, and nought turns retention off", () => {
  const dir = scratch("retention-clock");
  try {
    // Inside the window the older rule still applies: steps go, prose stays.
    const inside = sessionsOf(
      offloadStateTranscripts({ sessions: [agedWorker("sess_new", NOW - 2 * DAY)] }, dir, undefined, { now: NOW }),
    )[0];
    assert.deepEqual((inside.messages as Array<{ id: string }>).map((row) => row.id), ["sess_new_m1", "sess_new_m4"]);
    assert.equal("retainedReport" in inside, false);
    assert.ok(inside.ledger, "a worker that finished on Tuesday is still a whole chat");

    // Nought is the person saying they want every row kept where it is.
    const off = sessionsOf(
      offloadStateTranscripts(
        { sessions: [agedWorker("sess_off", NOW - 30 * DAY)], settings: { retentionDays: 0 } },
        dir,
        undefined,
        { now: NOW },
      ),
    )[0];
    assert.ok(off.ledger, "retention off leaves the row whole");
    assert.equal("retainedReport" in off, false);

    // A setting the person moved is the setting that runs.
    const shortened = sessionsOf(
      offloadStateTranscripts(
        { sessions: [agedWorker("sess_short", NOW - 2 * DAY)], settings: { retentionDays: 1 } },
        dir,
        undefined,
        { now: NOW },
      ),
    )[0];
    assert.deepEqual(shortened.messages, []);

    assert.equal(retentionDaysFromSettings({ retentionDays: 30 }), 30);
    assert.equal(retentionDaysFromSettings({}), RETENTION_DAYS_DEFAULT);
    assert.equal(retentionDaysFromSettings({ retentionDays: -4 }), RETENTION_DAYS_DEFAULT);
    assert.equal(normalizeSettings({}).retentionDays, RETENTION_DAYS_DEFAULT);
    assert.equal(normalizeRetentionDays("soon"), RETENTION_DAYS_DEFAULT);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a worker whose steps already went is put back together, not written over", () => {
  const dir = scratch("retention-restack");
  try {
    const original = agedWorker("sess_two", NOW - 8 * DAY);
    // Two days after it finished: only the thinking and tool rows move.
    const stepped = sessionsOf(
      offloadStateTranscripts({ sessions: [original] }, dir, undefined, { now: NOW - 6 * DAY }),
    )[0];
    assert.equal(stepped.transcriptOffloaded, 2);

    // A week later the rest follows. The sidecar has to end up holding all four
    // rows: writing one from the prose alone would destroy the only copy of the
    // steps, which is the whole failure this guards.
    const retired = sessionsOf(offloadStateTranscripts({ sessions: [stepped] }, dir, undefined, { now: NOW }))[0];
    assert.equal(retired.transcriptOffloaded, 4);
    const sidecar = readTranscriptSidecar(retired.transcriptSidecar as string)!;
    assert.deepEqual(mergeTranscriptRows([], sidecar), original.messages);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a sidecar that will not come back stops the retirement rather than guessing", () => {
  const { io } = memoryIo();
  const stepped = sessionsOf(offloadStateTranscripts({ sessions: [agedWorker("sess_bad", NOW - 8 * DAY)] }, "/desk", io, { now: NOW - 6 * DAY }))[0];
  // The steps are on disk and then the file goes. Retiring on the prose alone
  // would write a two-row sidecar over a two-row sidecar and lose both halves.
  const broken: TranscriptIo = { ...io, read: () => "{}", exists: () => true };
  const after = sessionsOf(offloadStateTranscripts({ sessions: [stepped] }, "/desk", broken, { now: NOW }))[0];
  assert.equal(after, stepped, "fail closed: the same row back, still holding its prose");
  assert.equal(after.transcriptOffloaded, 2);
});

test("eight hundred finished workers older than a week fit in five megabytes", () => {
  const { io } = memoryIo();
  let state: Record<string, unknown> = {
    settings: { retentionDays: RETENTION_DAYS_DEFAULT },
    sessions: Array.from({ length: 800 }, (_, index) =>
      agedWorker(`sess_${index}`, NOW - (8 + (index % 20)) * DAY, 2_000, "R".repeat(8_000)),
    ),
  };
  const before = JSON.stringify(state).length;
  assert.ok(before > 5 * 1024 * 1024, `the desk being fixed is over the line to start with: ${before} bytes`);

  // One save moves TRANSCRIPT_OFFLOAD_PER_SAVE workers, on purpose: the offload
  // runs before the save's first await, so a desk this size clears over a few
  // minutes of ordinary use rather than holding the loop once for all of it.
  const saves = Math.ceil(800 / TRANSCRIPT_OFFLOAD_PER_SAVE);
  for (let pass = 0; pass < saves; pass += 1) state = offloadStateTranscripts(state, "/desk", io, { now: NOW });

  const after = JSON.stringify(state).length;
  assert.ok(after < 5 * 1024 * 1024, `saved state after retention: ${after} bytes`);
  for (const row of sessionsOf(state)) {
    assert.deepEqual(row.messages, []);
    assert.equal(row.transcriptOffloaded, 4);
  }
});

test("a parent's join notice is untouched when its worker retires", () => {
  const dir = scratch("retention-parent");
  try {
    const parent = {
      id: "sess_parent",
      messages: [
        { id: "p1", role: "user", text: "run S7", createdAt: NOW - 9 * DAY },
        { id: "p2", role: "assistant", kind: "subagent", text: "Wren joined: the final report", createdAt: NOW - 8 * DAY },
      ],
    };
    const after = offloadStateTranscripts(
      { sessions: [parent, agedWorker("sess_kid", NOW - 8 * DAY)] },
      dir,
      undefined,
      { now: NOW },
    );
    assert.equal(sessionsOf(after)[0], parent, "a chat that is not a worker is the same object back");
    assert.deepEqual(sessionsOf(after)[0].messages, parent.messages);
    assert.deepEqual(sessionsOf(after)[1].messages, [], "and its worker did retire");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* ---------------------------------- item 5b: one reader at a time, retired */

/** A retired worker and the file its rows are in, on a temp folder. */
function retiredDesk(dir: string, report = "the final report") {
  const original = agedWorker("sess_kid", NOW - 8 * DAY, 400, report);
  const parent = { id: "sess_parent", title: "S7 wave", messages: [{ id: "p1", role: "user", text: "run S7" }] };
  const state = offloadStateTranscripts({ sessions: [parent, original] }, dir, undefined, { now: NOW });
  return { original, parent, state, row: sessionsOf(state)[1] };
}

test("reader: Link read_chat on a retired worker returns the transcript", () => {
  const dir = scratch("retention-read-chat");
  try {
    const { original, state, row } = retiredDesk(dir);
    assert.deepEqual(row.messages, []);

    const transcript = sessionTranscript(state as { sessions: unknown[] }, "sess_kid", 40, undefined, (file) =>
      readTranscriptSidecar(file),
    )!;
    assert.deepEqual(
      transcript.messages.map((message) => message.text),
      (original.messages as Array<{ text: string }>).map((message) => message.text),
    );

    // Without a reader it answers with what the chat holds and does not throw.
    assert.deepEqual(sessionTranscript(state as { sessions: unknown[] }, "sess_kid", 40)!.messages, []);
    // A sidecar naming another chat is a crossed pointer, not a transcript.
    const crossed = sessionTranscript(state as { sessions: unknown[] }, "sess_kid", 40, undefined, () => ({
      version: 1,
      sessionId: "sess_someone_else",
      total: 1,
      rows: [{ index: 0, message: { id: "x", role: "assistant", text: "another worker's reasoning", createdAt: 1 } }],
    }))!;
    assert.deepEqual(crossed.messages, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("reader: the catalog still shows a retired worker, with a preview and a count", () => {
  const dir = scratch("retention-catalog");
  try {
    const { state } = retiredDesk(dir, "held at the gate: the suite is green");
    const listed = catalogSessions(state as { sessions: unknown[] }, { includeWorkers: true });
    const kid = listed.find((session) => session.id === "sess_kid")!;
    assert.ok(kid, "a row with no messages left is still a chat with a week's work in it");
    assert.equal(kid.preview, "held at the gate: the suite is green");
    assert.equal(kid.messageCount, 4, "the count is what the chat holds plus what moved");
    assert.equal(kid.worker, "Wren");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("reader: a status snapshot answers from the retained report, with no file read", () => {
  const dir = scratch("retention-status");
  try {
    const { row } = retiredDesk(dir, "held at the gate: the suite is green");
    const snapshot = workerStatusSnapshot(row as unknown as Session);
    assert.equal(snapshot.status, "completed");
    assert.equal(snapshot.next, "done");
    assert.equal(snapshot.report, "held at the gate: the suite is green");
    assert.equal(snapshot.usedTokens, 1234);
    assert.deepEqual(snapshot.changedFiles, ["src/lib/store.tsx"]);

    // The same row with the copy gone is the failure this exists to stop: a
    // finished worker reported as having produced nothing.
    const stripped = workerStatusSnapshot({ ...row, retainedReport: undefined } as unknown as Session);
    assert.equal(stripped.next, "failed");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("reader: exporting a retired chat writes the whole conversation", () => {
  const dir = scratch("retention-export");
  try {
    const { row } = retiredDesk(dir, "held at the gate");
    const dest = path.join(dir, "out");
    const result = exportChatToFolder({ dest, session: row as unknown as Session });
    assert.equal(result.ok, true);
    const body = fs.readFileSync(result.dest!, "utf8");
    assert.match(body, /the brief/, "the person asked for the conversation, not the half of it left in the file");
    assert.match(body, /held at the gate/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("reader: a reused worker is seeded from its stored rows, not from the empty array", () => {
  const dir = scratch("retention-reuse");
  try {
    const { original, row } = retiredDesk(dir);
    const sidecar = readTranscriptSidecar(row.transcriptSidecar as string)!;
    const prior = mergeTranscriptRows(row.messages as ChatMessage[], sidecar)!;
    const seeded = workerStartMessages({
      priorMessages: prior,
      userId: "msg_u",
      assistantId: "msg_a",
      fromTitle: "S7 wave",
      text: "second slice",
      createdAt: NOW,
    });
    assert.deepEqual(seeded.slice(0, 4), original.messages, "the worker's past comes with it");
    assert.match(seeded.at(-2)!.text, /second slice/);

    // The wiring: the spawn path merges before it seeds, and does not hand the
    // new run the old chat's pointer.
    const store = source("src", "lib", "store.tsx");
    assert.match(store, /priorMessages,\n/, "the seed reads the merged rows, not priorWorker.messages");
    assert.match(store, /mergeTranscriptRows\(priorWorker\.messages, sidecar\)/);
    assert.match(store, /transcriptSidecar: undefined,\n\s+transcriptOffloaded: undefined,/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("reader: compaction waits for a chat whose rows are still on disk", () => {
  const dir = scratch("retention-compact");
  try {
    const { row, parent } = retiredDesk(dir);
    assert.equal(transcriptStillOnDisk(row), true);
    assert.equal(transcriptStillOnDisk(parent as { transcriptSidecar?: unknown }), false);
    assert.equal(transcriptStillOnDisk({ transcriptSidecar: "   " }), false);

    // Compaction summarises what it can see and drops it. On a chat holding half
    // of itself that cuts the only pointer to the other half.
    const store = source("src", "lib", "store.tsx");
    const guard = store.indexOf("transcriptStillOnDisk(session)");
    const compact = store.indexOf("createPortableCheckpoint(session.messages");
    assert.ok(guard > 0 && guard < compact, "the guard runs before the checkpoint is built");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("reader: opening a retired chat asks once and merges what comes back", () => {
  const dir = scratch("retention-open");
  try {
    const { original, row } = retiredDesk(dir);
    const sessions = [{ id: "sess_kid", transcriptSidecar: row.transcriptSidecar as string, transcriptOffloaded: 4 }];
    const plan = transcriptFetchPlan({ activeSessionId: "sess_kid", sessions, asked: new Set() });
    assert.deepEqual(plan, { sessionId: "sess_kid", offloaded: 4 });
    // One ask per chat per launch, whether it worked or not.
    assert.equal(transcriptFetchPlan({ activeSessionId: "sess_kid", sessions, asked: new Set(["sess_kid"]) }), null);
    // A board of finished workers is never a board of file reads.
    assert.equal(transcriptFetchPlan({ activeSessionId: null, sessions, asked: new Set() }), null);

    const sidecar = readTranscriptSidecar(row.transcriptSidecar as string)!;
    assert.deepEqual(mergeTranscriptRows(row.messages as ChatMessage[], sidecar), original.messages);
    assert.deepEqual(sessionMessagesWithSidecar(row, readTranscriptSidecar), original.messages);
    // An unreadable file leaves the chat exactly as it is.
    assert.deepEqual(sessionMessagesWithSidecar(row, () => null), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* --------------------- item 6: a worker's tree goes when nothing is unsaved */

test("a retired worker's tree is a candidate whatever its clock says", () => {
  // Retired ten minutes ago. The transcript has already been moved out, which is
  // the desk saying this run is finished with; holding the folder on an age
  // floor after that would be two answers to one question.
  const retired = { ...worker("sess_retired", "completed", NOW - 10 * 60_000), messages: [], transcriptSidecar: "/t/sess_retired.json" };
  assert.deepEqual(worktreeKeepSet([retired], { now: NOW }), []);

  // Steps offloaded is not retired. That worker still holds its prose, may have
  // finished ten minutes ago, and its folder is what a person opens to check
  // the report against.
  const stepped = {
    ...worker("sess_stepped", "completed", NOW - 10 * 60_000),
    messages: [{ id: "m1", role: "assistant", text: "the final report" }],
    transcriptSidecar: "/t/sess_stepped.json",
  };
  assert.deepEqual(worktreeKeepSet([stepped], { now: NOW }), ["sess_stepped"]);

  // Both halves, or it is not retired.
  assert.equal(isRetiredWorkerRow({ messages: [], transcriptSidecar: "/t/a.json" }), true);
  assert.equal(isRetiredWorkerRow({ messages: [], transcriptSidecar: "  " }), false);
  assert.equal(isRetiredWorkerRow({ transcriptSidecar: "/t/a.json" }), false);
  assert.equal(isRetiredWorkerRow({ messages: [] }), false);

  // A candidate is not permission. A running worker with no rows in it is still
  // running, and being retired never overrides the status gate.
  const running = { ...worker("sess_live", "running"), messages: [], transcriptSidecar: "/t/sess_live.json" };
  assert.deepEqual(worktreeKeepSet([running], { now: NOW }), ["sess_live"]);
});

test("every worktree the sweep takes writes its own line", () => {
  const main = source("electron", "main.ts");
  // A removal is the only thing this sweep does that a person cannot undo, so
  // it is the one thing the log may not fold into a count.
  assert.match(main, /for \(const name of pruned\.removed\)/);
  assert.match(main, /mainLog\.record\("prune:removed"/);
  assert.match(main, /mainLog\.record\("prune:kept"/, "and the refusals still say why");

  const host = source("electron", "worktree-host.ts");
  for (const refusal of ["headIsReachable", "ignoredWorkAtRisk", "holdsNoFiles", "worktreeIsDirty", "headIsOnARemote"]) {
    assert.match(host, new RegExp(`${refusal}\\(`), `${refusal} must be called before a folder goes`);
  }
  // The one check that clears a refusal rather than making one. Without it a
  // squash merged worker's tree is held for ever, which is most of them.
  assert.match(host, /headContentIsOnDefaultBranch\(/, "a merged tree has a way to be let go of");
  assert.equal(/fs\.rmSync\([^)]*force: true/.test(host), false, "the sweep never forces a directory away");
});

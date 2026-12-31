import fs from "node:fs";
import path from "node:path";
import { sameJsonValue } from "../src/lib/same-json";

// Re-exported: this module was its home, and main.ts and the tests still ask
// here. The walk itself lives in src/lib now because the renderer needs it too.
export { sameJsonValue };

export type PersistableState = Record<string, unknown>;
export const CURRENT_STATE_VERSION = 2;

export type StateReadResult = {
  state: PersistableState;
  source: string | null;
  recovered: boolean;
  /** Files read before `source` that a newer Workhorse wrote. Never loaded, and never to be written over. */
  newer?: Array<{ file: string; version: number }>;
};

export function migrateState(raw: PersistableState): PersistableState {
  const version = typeof raw.stateVersion === "number" ? raw.stateVersion : 1;
  if (version > CURRENT_STATE_VERSION) throw new Error(`State version ${version} is newer than this app supports.`);
  let next = { ...raw };
  if (version < 2) {
    // v2 introduces credential references, durable jobs, recurrence, portable checkpoints,
    // and attention dismissal. Feature normalizers supply defaults for older saves.
    next = { ...next, stateVersion: 2 };
  }
  return { ...next, stateVersion: CURRENT_STATE_VERSION };
}

export function atomicWriteTextSync(file: string, text: string, mode?: number, options?: { fsync?: boolean }) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const handle = fs.openSync(temp, "wx", mode);
  try {
    try {
      fs.writeFileSync(handle, text, "utf8");
      if (options?.fsync !== false) fs.fsyncSync(handle);
    } finally {
      fs.closeSync(handle);
    }
  } catch (error) {
    try { fs.unlinkSync(temp); } catch { /* best effort */ }
    throw error;
  }
  try {
    fs.renameSync(temp, file);
  } catch (error) {
    // Windows can refuse replacement renames. Keep the old file recoverable until
    // the new one is in place, then remove the temporary replacement.
    const displaced = `${file}.replace-${process.pid}`;
    try {
      if (fs.existsSync(file)) fs.renameSync(file, displaced);
      fs.renameSync(temp, file);
      try { fs.unlinkSync(displaced); } catch { /* best effort */ }
    } catch {
      try { if (fs.existsSync(displaced) && !fs.existsSync(file)) fs.renameSync(displaced, file); } catch { /* best effort */ }
      try { fs.unlinkSync(temp); } catch { /* best effort */ }
      throw error;
    }
  }
}

export function atomicWriteJson(file: string, value: unknown, mode?: number, options?: { fsync?: boolean }) {
  atomicWriteTextSync(file, JSON.stringify(value), mode, options);
}

/**
 * How much UTF-8 one desk save encodes before it lets the event loop run.
 *
 * A 30MB stringify used to become one buffer on the main thread. Pieces stay
 * separate, and each piece is encoded as it is written, a slice at a time.
 */
export const STATE_WRITE_YIELD_BYTES = 256 * 1024;

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

/** End of the next slice. Never splits a surrogate pair, or the file would not match JSON.stringify. */
function sliceEnd(text: string, offset: number, maxChars: number): number {
  const cap = Math.max(1, maxChars);
  let end = Math.min(offset + cap, text.length);
  if (end < text.length) {
    const code = text.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  }
  if (end <= offset) end = Math.min(offset + 2, text.length);
  return end;
}

async function writeAll(handle: fs.promises.FileHandle, bytes: Buffer): Promise<void> {
  let written = 0;
  while (written < bytes.length) {
    const result = await handle.write(bytes, written, bytes.length - written);
    if (result.bytesWritten <= 0) throw new Error("state write made no progress");
    written += result.bytesWritten;
  }
}

/**
 * Write the pieces in order. Small ones share a buffer until the yield mark;
 * a large chat is sliced so its encode cannot hold the loop.
 */
async function writeUtf8Chunks(handle: fs.promises.FileHandle, parts: readonly string[]): Promise<void> {
  let batch: Buffer[] = [];
  let batchBytes = 0;
  const flushBatch = async (yieldAfter: boolean): Promise<void> => {
    if (batchBytes === 0) return;
    const bytes = batch.length === 1 ? batch[0]! : Buffer.concat(batch, batchBytes);
    batch = [];
    batchBytes = 0;
    await writeAll(handle, bytes);
    if (yieldAfter) await yieldToEventLoop();
  };
  for (const part of parts) {
    let offset = 0;
    while (offset < part.length) {
      const end = sliceEnd(part, offset, STATE_WRITE_YIELD_BYTES);
      const encoded = Buffer.from(part.slice(offset, end), "utf8");
      if (batchBytes > 0 && batchBytes + encoded.length > STATE_WRITE_YIELD_BYTES) await flushBatch(true);
      batch.push(encoded);
      batchBytes += encoded.length;
      offset = end;
      if (batchBytes >= STATE_WRITE_YIELD_BYTES) await flushBatch(true);
    }
  }
  await flushBatch(false);
}

/**
 * The disk half, and only the disk half. Serialization is the caller's —
 * review found the stringify (52ms on a 28MB desk state) hiding inside the
 * function sold as off-thread, which made the disk-half numbers read as the
 * whole call's, and left the block outside the stall recorder's tagged window
 * on rotate saves. Text in, bytes out. A string or a list of pieces is encoded
 * in slices so the UTF-8 of a large desk is not one buffer on the main thread.
 * The live file is renamed only after the temp is complete and closed.
 */
export async function atomicWriteTextAsync(
  file: string,
  text: string | readonly string[],
  mode?: number,
  options?: { fsync?: boolean },
): Promise<void> {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const parts = typeof text === "string" ? [text] : text;
  const handle = await fs.promises.open(temp, "wx", mode);
  try {
    try {
      await writeUtf8Chunks(handle, parts);
      if (options?.fsync !== false) await handle.sync();
    } finally {
      await handle.close();
    }
  } catch (error) {
    try { await fs.promises.unlink(temp); } catch { /* best effort */ }
    throw error;
  }
  try {
    await fs.promises.rename(temp, file);
  } catch (error) {
    // Windows can refuse replacement renames. Same recovery dance as the sync
    // path: keep the old file reachable until the new one is in place.
    const displaced = `${file}.replace-${process.pid}`;
    try {
      if (fs.existsSync(file)) await fs.promises.rename(file, displaced);
      await fs.promises.rename(temp, file);
      try { await fs.promises.unlink(displaced); } catch { /* best effort */ }
    } catch {
      try { if (fs.existsSync(displaced) && !fs.existsSync(file)) await fs.promises.rename(displaced, file); } catch { /* best effort */ }
      try { await fs.promises.unlink(temp); } catch { /* best effort */ }
      throw error;
    }
  }
}

/**
 * Push the live file's bytes to the platter before anything copies them.
 *
 * A hot save renames a temp over the live file without an fsync, so for up to
 * half a minute the file's *name* is durable while its *contents* are not. The
 * rotation that follows copied exactly those bytes onto `.bak` — one power cut
 * and both the live file and its only backup were the same torn write. Syncing
 * first costs one flush per rotation and means a backup is never made from
 * bytes the platter has not seen.
 *
 * Open read-write, not read-only: macOS refuses fsync on an O_RDONLY handle.
 */
export async function syncFileInPlace(file: string): Promise<void> {
  let handle: fs.promises.FileHandle | null = null;
  try {
    handle = await fs.promises.open(file, "r+");
    await handle.sync();
  } catch {
    /* missing, locked, or read-only — the copy below is no worse than before */
  } finally {
    try { await handle?.close(); } catch { /* best effort */ }
  }
}

async function rotateFileBackupsAsync(file: string): Promise<void> {
  const bak = `${file}.bak`;
  const bak1 = `${file}.bak.1`;
  const bak2 = `${file}.bak.2`;
  try { await fs.promises.rm(bak2, { force: true }); } catch { /* missing */ }
  try { await fs.promises.rename(bak1, bak2); } catch { /* missing */ }
  try { await fs.promises.rename(bak, bak1); } catch { /* missing */ }
  if (fs.existsSync(file)) {
    await syncFileInPlace(file);
    try { await fs.promises.copyFile(file, bak); } catch { /* live file may be locked */ }
  }
}

/**
 * `fsync` is its own decision, not a passenger on `rotateBackups`.
 *
 * Tying the two meant a hot save could never be made durable, which is fine
 * sixty times a minute and wrong exactly once: the last save before quit. The
 * default still follows rotation, so hot saves skip the flush and an 11MB desk
 * does not stall the UI; callers that know this write must survive the power
 * going out ask for it.
 */
export type WriteStateOptions = {
  rotateBackups?: boolean;
  /** Defaults to whatever `rotateBackups` decides. */
  // Measured 2026-09-01 on a 46 MB desk state (APFS, internal disk, 7 rounds, median):
  // a hot save writes in ~48 ms with no fsync; a durable save is ~26 ms write + ~10.5 ms
  // fsync; the flush before the backup copy costs ~7 ms against a ~34 ms copy. The growth
  // trigger (>= 4 MB since the last flush) lives in main.ts beside the save cadence.
  fsync?: boolean;
  /**
   * Bytes already prepared by the caller. When this is set, the write does not
   * clone or stringify the desk again — that second pass was the multi-chat hang.
   */
  text?: string;
  /**
   * Those bytes in order, not joined. Takes precedence over `text`.
   * The writer encodes each piece as it is written.
   */
  parts?: readonly string[];
};

export async function writeVersionedStateAsync(
  file: string,
  state: PersistableState,
  protect: (state: PersistableState) => PersistableState,
  options: WriteStateOptions = {},
): Promise<PersistableState> {
  // A caller that already built the bytes — the hot save, which serialises
  // only the chats that moved — must not have this function walk the desk
  // again. `parts` is that save: the pieces stay separate. `protect` stays
  // the path for every other caller.
  let protectedState: PersistableState;
  let payload: string | readonly string[];
  if (Array.isArray(options.parts)) {
    protectedState = state;
    payload = options.parts;
  } else if (typeof options.text === "string") {
    protectedState = state;
    payload = options.text;
  } else {
    const migrated = migrateState(state);
    protectedState = migrateState(protect(migrated));
    // Serialize before the first await: everything that can hold the loop —
    // clones above, stringify here — happens on the caller's tagged stretch,
    // and what follows is genuinely off-thread.
    payload = JSON.stringify(protectedState);
  }
  if (options.rotateBackups !== false) await rotateFileBackupsAsync(file);
  await atomicWriteTextAsync(file, payload, undefined, { fsync: options.fsync ?? options.rotateBackups !== false });
  return protectedState;
}

function parseObject(file: string): PersistableState | null {
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? value as PersistableState : null;
  } catch {
    return null;
  }
}

/**
 * Whether a state read is solid enough to delete folders on the strength of.
 *
 * The prune takes the loaded chat list as the complete list of live chats and
 * removes every managed worktree not named in it. That is only true when the
 * live state file itself parsed. A backup answering instead means every chat
 * started since that snapshot is missing from the list; nothing parsing at all
 * means the list is empty while `recovered` still reads false, because an empty
 * desk is what `readVersionedState` returns when it gives up. Either way the
 * sweep would read a person's work as litter.
 *
 * The save path has refused to overwrite a richer file with an empty snapshot
 * for a while. This is the same refusal for the operation that destroys more.
 */
export function worktreePruneDecision(
  read: Pick<StateReadResult, "source">,
  stateFile: string,
  liveSessionIds: readonly string[],
): { prune: true } | { prune: false; reason: string } {
  if (!read.source) return { prune: false, reason: "no state file could be read" };
  if (read.source !== stateFile) {
    return { prune: false, reason: `state came from ${path.basename(read.source)}, not the live file` };
  }
  if (liveSessionIds.length === 0) return { prune: false, reason: "the loaded state names no chats" };
  return { prune: true };
}

/**
 * Statuses that mean a worker's run is over and nothing will pick it up again.
 *
 * `interrupted` is not here. It is the desk stopping, not the worker failing:
 * the brief, the transcript and the folder all survive so the run can be
 * resumed (see `AgentRun` in src/lib/types.ts).
 */
const FINISHED_WORKER_STATUS = new Set(["completed", "failed", "cancelled", "timed-out", "budget-exceeded"]);

/**
 * Statuses whose folder the sweep may release once the grace has passed.
 *
 * `interrupted` is here because its folder is no longer the only copy: before
 * a released folder goes, the sweep keeps its exact state at
 * `refs/workhorse/rescue/<id>`, a clean one included, and resuming rebuilds the
 * folder from that ref (`ensureManagedWorktree`). Held for ever, eleven such
 * folders reached 5 GB with nobody resuming any of them.
 */
const RELEASABLE_WORKER_STATUS = new Set([...FINISHED_WORKER_STATUS, "interrupted"]);

/**
 * How long a finished worker keeps its worktree.
 *
 * The tree is where the work happened. A person reads a worker's report, then
 * goes to look at what it actually did — sometimes days later. Deleting the
 * folder the moment the run ends makes the report unauditable, so the sweep
 * waits. A week is long enough to cover a weekend and a Monday.
 */
export const WORKTREE_KEEP_AFTER_FINISH_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The session ids whose managed worktrees must survive the sweep.
 *
 * This is the whole reason the reaper collected nothing. `state:load` handed
 * `pruneOrphanWorktrees` every session id in the desk, and the sweep skips any
 * id in that set — so on a desk where every worktree belongs to a chat that
 * still exists, and hidden workers are chats, nothing was ever a candidate.
 * Measured on the live desk: 626 hidden worker rows, 624 of them finished, 137
 * trees and 59 GB of userData, and a prune that had removed nothing.
 *
 * The rule is narrow and fails closed at every step. A visible chat is somebody's
 * open window on that folder and is always kept. A hidden worker is a candidate
 * only when its run reached a terminal status AND finished longer ago than the
 * age floor. No `agentRun`, no status, an unknown status, no timestamp — all keep
 * the tree, because none of them is evidence that the work is done with.
 *
 * A retired worker is a candidate whatever its clock says. Its transcript has
 * already been moved to the transcript store, which is the desk stating that
 * this run is finished with; holding its folder on an age floor after that would
 * be two answers to one question. A worker whose steps alone were offloaded is
 * not retired — it still holds its prose — and is aged as before.
 *
 * Being a candidate is not permission to delete. Every refusal in
 * `worktree-host.ts` still runs on the tree itself: uncommitted changes, work
 * that is on no remote branch and not in the default branch either, unreachable
 * commits, ignored work git would silently take, and a `.git`-less folder that
 * still holds files.
 */
export function worktreeKeepSet(
  sessions: readonly unknown[],
  options: { now?: number; keepMs?: number } = {},
): string[] {
  const now = options.now ?? Date.now();
  const keepMs = options.keepMs ?? WORKTREE_KEEP_AFTER_FINISH_MS;
  const keep: string[] = [];
  for (const item of sessions) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as { id?: unknown; hidden?: unknown; agentRun?: unknown; messages?: unknown; transcriptSidecar?: unknown };
    const id = typeof row.id === "string" ? row.id.trim() : "";
    if (!id) continue;
    if (row.hidden !== true) {
      keep.push(id);
      continue;
    }
    const run =
      row.agentRun && typeof row.agentRun === "object" && !Array.isArray(row.agentRun)
        ? (row.agentRun as { status?: unknown; finishedAt?: unknown; startedAt?: unknown })
        : null;
    const status = typeof run?.status === "string" ? run.status : "";
    if (!RELEASABLE_WORKER_STATUS.has(status)) {
      keep.push(id);
      continue;
    }
    // A retired transcript means the run is long over. The transcript store
    // never retires an interrupted worker, and one that looks retired still
    // waits out the grace.
    if (status !== "interrupted" && isRetiredWorkerRow(row)) continue;
    const finishedAt = firstFiniteNumber(run?.finishedAt, run?.startedAt);
    // A finished run with no clock on it cannot be aged, so it is kept.
    if (finishedAt === null || now - finishedAt < keepMs) keep.push(id);
  }
  return keep;
}

/**
 * Workers that may be picked up again: interrupted runs. The sweep keeps the
 * exact state of such a folder as a ref before it goes, even a clean one, so
 * resuming rebuilds it where the worker stopped.
 */
export function worktreeResumableSet(sessions: readonly unknown[]): string[] {
  const ids: string[] = [];
  for (const item of sessions) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as { id?: unknown; agentRun?: unknown };
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const run = row.agentRun && typeof row.agentRun === "object" ? (row.agentRun as { status?: unknown }) : null;
    if (id && run?.status === "interrupted") ids.push(id);
  }
  return ids;
}

/**
 * A worker whose whole transcript has been moved to the transcript store.
 *
 * Both halves, or it is not retired. A pointer with rows still beside it is the
 * older offload, where only the thinking and tool rows moved and the chat kept
 * its prose — that worker may have finished ten minutes ago, and its folder is
 * still what a person would open to check the report against.
 */
export function isRetiredWorkerRow(row: { messages?: unknown; transcriptSidecar?: unknown }): boolean {
  const pointer = typeof row.transcriptSidecar === "string" && row.transcriptSidecar.trim().length > 0;
  // An actual empty array, not a missing one. A row whose messages cannot be
  // read is a row nothing can vouch for, and the honest answer there is to fall
  // back to the age floor rather than call it finished with.
  return pointer && Array.isArray(row.messages) && row.messages.length === 0;
}

function firstFiniteNumber(...values: unknown[]): number | null {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  }
  return null;
}

/**
 * How often a save also rotates the backups.
 *
 * Rotation copies the whole live file onto `.bak`. At the old one-minute
 * cadence that was sixty 46 MB copies an hour — 2.7 GB of writes an hour to
 * keep three snapshots that differ by minutes. Ten minutes keeps the same three
 * generations and the same worst-case loss window a person would notice, for a
 * tenth of the disk traffic.
 *
 * The flush is a separate decision and stays on its own minute cadence in
 * main.ts. Rotation used to be what forced the periodic fsync, so slowing it
 * without splitting the two would have quietly stretched the durability window
 * from one minute to ten — a backup change paying for itself with somebody
 * else's money.
 */
export const STATE_BACKUP_INTERVAL_MS = 10 * 60_000;

/** The periodic flush, kept at the cadence Lane 0 set it to. */
export const STATE_FSYNC_INTERVAL_MS = 60_000;

export function dueByInterval(lastAt: number, now: number, intervalMs: number): boolean {
  if (lastAt === 0) return true;
  return now - lastAt >= intervalMs;
}

export function readVersionedState(file: string): StateReadResult {
  const candidates = [file, `${file}.bak`, `${file}.bak.1`, `${file}.bak.2`];
  const newer: NonNullable<StateReadResult["newer"]> = [];
  const found = () => (newer.length > 0 ? { newer } : {});
  for (const candidate of candidates) {
    const parsed = parseObject(candidate);
    if (!parsed) continue;
    if (typeof parsed.stateVersion === "number" && parsed.stateVersion > CURRENT_STATE_VERSION) {
      newer.push({ file: candidate, version: parsed.stateVersion });
      continue;
    }
    try {
      const state = migrateState(parsed);
      return { state, source: candidate, recovered: candidate !== file, ...found() };
    } catch {
      continue;
    }
  }
  return { state: { stateVersion: CURRENT_STATE_VERSION }, source: null, recovered: false, ...found() };
}

/**
 * Keep state a newer Workhorse wrote out of this one's way, before it writes.
 *
 * A version this build does not know was read like a torn file: an older
 * backup loaded in its place, and the recovery wrote that backup over the
 * live file. Going back one version destroyed everything done since the
 * upgrade and kept no copy. The newer file now moves aside under its own
 * name, where the newer app's state can be put back from, and this build
 * carries on from what it can read. A file that will not move is copied.
 */
export function setAsideNewerState(read: StateReadResult, now = Date.now()): string[] {
  const kept: string[] = [];
  for (const { file, version } of read.newer ?? []) {
    const aside = `${file}.newer-v${version}-${now}`;
    try {
      fs.renameSync(file, aside);
      kept.push(aside);
    } catch {
      try {
        fs.copyFileSync(file, aside, fs.constants.COPYFILE_EXCL);
        kept.push(aside);
      } catch {
        /* nothing more to try; the read stays as it was */
      }
    }
  }
  return kept;
}

function rotateFileBackups(file: string) {
  const bak = `${file}.bak`;
  const bak1 = `${file}.bak.1`;
  const bak2 = `${file}.bak.2`;
  try {
    fs.rmSync(bak2, { force: true });
  } catch {
    /* missing */
  }
  try {
    fs.renameSync(bak1, bak2);
  } catch {
    /* missing */
  }
  try {
    fs.renameSync(bak, bak1);
  } catch {
    /* missing */
  }
  if (fs.existsSync(file)) {
    // Same reason as the async path: never make a backup out of bytes the
    // platter has not seen.
    let handle: number | null = null;
    try {
      handle = fs.openSync(file, "r+");
      fs.fsyncSync(handle);
    } catch {
      /* missing, locked, or read-only */
    } finally {
      try { if (handle !== null) fs.closeSync(handle); } catch { /* best effort */ }
    }
    try {
      fs.copyFileSync(file, bak);
    } catch {
      /* live file may be locked */
    }
  }
}

export function composerDraftsFile(stateFile: string): string {
  return path.join(path.dirname(stateFile), "composer-drafts.json");
}

export function readComposerDraftFile(stateFile: string): Record<string, unknown> {
  const parsed = parseObject(composerDraftsFile(stateFile));
  return parsed ?? {};
}

export function writeComposerDraftFile(stateFile: string, drafts: unknown) {
  const file = composerDraftsFile(stateFile);
  if (!drafts || typeof drafts !== "object" || Array.isArray(drafts) || Object.keys(drafts).length === 0) {
    try {
      fs.unlinkSync(file);
    } catch {
      /* nothing to clear */
    }
    return;
  }
  atomicWriteJson(file, drafts);
}

export function readStringMapFile(file: string): Map<string, string> {
  const parsed = parseObject(file);
  if (!parsed) return new Map();
  return new Map(
    Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

export function writeStringMapFile(file: string, values: ReadonlyMap<string, string>) {
  atomicWriteJson(file, Object.fromEntries(values));
}

export type DebouncedWrite = { schedule: () => void; flush: () => void };

/**
 * One write for a burst of changes, and one at quit for whatever is waiting.
 *
 * The review's baselines were written whole, with a flush, on every file an
 * agent wrote: a turn that touched forty files rewrote the store forty times
 * on the main loop. A write that fails is left for the next change to retry.
 */
export function createDebouncedWrite(
  write: () => void,
  delayMs: number,
  timers: { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout } = { setTimeout, clearTimeout },
): DebouncedWrite {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    if (timer === null) return;
    timers.clearTimeout(timer);
    timer = null;
    try {
      write();
    } catch {
      /* the next change schedules it again */
    }
  };
  return {
    schedule: () => {
      if (timer !== null) return;
      timer = timers.setTimeout(flush, delayMs);
      (timer as { unref?: () => void }).unref?.();
    },
    flush,
  };
}

export function writeVersionedState(
  file: string,
  state: PersistableState,
  protect: (state: PersistableState) => PersistableState,
  options: WriteStateOptions = {},
): PersistableState {
  const migrated = migrateState(state);
  const protectedState = migrateState(protect(migrated));
  if (options.rotateBackups !== false) rotateFileBackups(file);
  atomicWriteJson(file, protectedState, undefined, { fsync: options.fsync ?? options.rotateBackups !== false });
  return protectedState;
}

/**
 * One state write in flight, the newest snapshot next.
 *
 * `state:save` used to chain every request. The renderer asks for a save on
 * every change and never waits for the last one, so when a save cost more than
 * the two seconds between requests the chain grew without bound. Measured on
 * the live desk on 2026-09-13: a chat that streamed for five minutes left a
 * backlog that held the main loop 95% of the time for fifteen minutes after the
 * chat ended, with the main process at 3.4 GB, every queued request holding a
 * whole desk. Between two writes only the newest snapshot can matter, because
 * each one is the whole desk; the ones between are never missed on disk.
 *
 * Every caller learns whether its own snapshot was the one written and the
 * write landed. That is not a courtesy: the renderer acknowledges a Grok Bot
 * late answer on the strength of "the save I made from this state landed",
 * and a snapshot that was replaced in the queue never reached the disk, nor
 * did one the writer refused or failed on. A caller told `written: false`
 * waits for a save that does land; nothing it was made from is lost, because
 * the renderer still holds it. The writer says whether it wrote; a writer
 * that throws did not.
 *
 * `supersedes` decides whether a newer request may take a waiting one's place.
 * The desk uses it to keep an empty snapshot from displacing a richer one, the
 * same refusal `writeState` makes at the disk. A request that may not
 * supersede is dropped instead, and its callers are told so.
 *
 * Last-writer-wins ordering holds because there is never more than one writer.
 */
export type SaveOutcome = { written: boolean };

export type SaveQueue<T> = {
  enqueue: (state: T) => Promise<SaveOutcome>;
  /** Resolves once nothing is in flight or waiting. */
  idle: () => Promise<void>;
};

type SaveWaiter = { resolve: (outcome: SaveOutcome) => void; carried: boolean };

export function createSaveQueue<T>(
  write: (state: T) => Promise<boolean>,
  options: { supersedes?: (next: T, waiting: T) => boolean } = {},
): SaveQueue<T> {
  const supersedes = options.supersedes ?? (() => true);
  let inFlight: Promise<void> | null = null;
  let waiting: { state: T; waiters: SaveWaiter[] } | null = null;
  const run = async (state: T, waiters: SaveWaiter[]): Promise<void> => {
    let landed = false;
    try {
      landed = (await write(state)) === true;
    } catch {
      // The write guards its own body. A throw here must not end every save after it.
    }
    for (const waiter of waiters) waiter.resolve({ written: waiter.carried && landed });
    if (waiting) {
      const next = waiting;
      waiting = null;
      inFlight = run(next.state, next.waiters);
    } else {
      inFlight = null;
    }
  };
  return {
    enqueue: (state) =>
      new Promise<SaveOutcome>((resolve) => {
        if (!inFlight) {
          inFlight = run(state, [{ resolve, carried: true }]);
        } else if (!waiting) {
          waiting = { state, waiters: [{ resolve, carried: true }] };
        } else if (supersedes(state, waiting.state)) {
          for (const waiter of waiting.waiters) waiter.carried = false;
          waiting.state = state;
          waiting.waiters.push({ resolve, carried: true });
        } else {
          waiting.waiters.push({ resolve, carried: false });
        }
      }),
    idle: async () => {
      while (inFlight) await inFlight;
    },
  };
}

/**
 * Housekeeping and lease checks outlive the save. Retain only their fields.
 * Only a genuinely empty message array qualifies for retirement. An omitted
 * or nonempty array must never be treated as an empty one.
 */
export function checkpointSessions(sessions: readonly unknown[]): unknown[] {
  return sessions.map(value => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const row = value as Record<string, unknown>;
    const { id, parentId, hidden, provider, vendorProvider, vendorSessionId, status, transcriptSidecar } = row;
    const raw = row.agentRun;
    const run = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
    return {
      id, parentId, hidden, provider, vendorProvider, vendorSessionId, status, transcriptSidecar,
      messages: Array.isArray(row.messages) && row.messages.length === 0 ? [] : undefined,
      agentRun: run ? { status: run.status, startedAt: run.startedAt, finishedAt: run.finishedAt } : undefined,
    };
  });
}

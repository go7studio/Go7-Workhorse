import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  checkpointsToRestore,
  dropRestoredCheckpoints,
  rememberFileCheckpoint,
  type RewindFileCheckpoint,
} from "../src/lib/rewind-checkpoint";

const BODY_NAME = /^[a-f0-9]{64}$/;

const armed = new Map<string, string>();
let entries: RewindFileCheckpoint[] = [];
let persistPath = "";

export function rewindCheckpointPath(userData: string): string {
  return path.join(userData, "rewind-checkpoints.json");
}

function bodiesDir(): string {
  return persistPath ? path.join(path.dirname(persistPath), "rewind-bodies") : "";
}

export function loadRewindCheckpoints(userData: string): void {
  persistPath = rewindCheckpointPath(userData);
  entries = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(persistPath, "utf8")) as unknown;
    if (!Array.isArray(parsed)) return;
    let migrated = false;
    for (const value of parsed) {
      const item = normalize(value);
      if (!item) continue;
      if (value && typeof value === "object" && "previous" in (value as object)) migrated = true;
      entries.push(item);
    }
    if (migrated) save();
  } catch {
    entries = [];
  }
}

export function armRewindCheckpoint(sessionId: string, userMessageId: string): void {
  const session = sessionId.trim();
  const message = userMessageId.trim();
  if (!session || !message) return;
  armed.set(session, message);
}

/** Copy the file before this turn's write. The first copy for that turn is the one rewind puts back. */
export function captureRewindFile(sessionId: string | undefined, filePath: string): void {
  const session = sessionId?.trim() ?? "";
  const userMessageId = session ? armed.get(session) : undefined;
  const target = filePath.trim();
  if (!session || !userMessageId || !target || !bodiesDir()) return;
  let existed = false;
  let body = "";
  try {
    existed = fs.existsSync(target);
    if (existed) {
      const stat = fs.statSync(target);
      if (!stat.isFile()) return;
      body = storeFile(target);
    }
  } catch {
    return;
  }
  const next = rememberFileCheckpoint(entries, {
    sessionId: session,
    userMessageId,
    path: target,
    existed,
    body,
    at: Date.now(),
  });
  if (next === entries) return;
  entries = next;
  save();
}

export function restoreRewindFiles(sessionId: string, userMessageIds: readonly string[]): string[] {
  const plan = checkpointsToRestore(entries, sessionId, userMessageIds);
  const restored: string[] = [];
  const dir = bodiesDir();
  for (const item of plan) {
    try {
      if (!item.existed) {
        if (fs.existsSync(item.path) && fs.statSync(item.path).isFile()) fs.rmSync(item.path);
      } else {
        if (!dir || !BODY_NAME.test(item.body)) continue;
        const from = path.join(dir, item.body);
        if (!fs.existsSync(from)) continue;
        fs.mkdirSync(path.dirname(item.path), { recursive: true });
        fs.copyFileSync(from, item.path);
      }
      restored.push(item.path);
    } catch {
      /* The chat still rewinds when a file cannot be put back. */
    }
  }
  const next = dropRestoredCheckpoints(entries, sessionId, userMessageIds);
  releaseBodies(entries, next);
  entries = next;
  save();
  return restored;
}

function normalize(value: unknown): RewindFileCheckpoint | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  if (
    typeof item.sessionId !== "string" ||
    typeof item.userMessageId !== "string" ||
    typeof item.path !== "string" ||
    typeof item.existed !== "boolean" ||
    typeof item.at !== "number"
  ) {
    return null;
  }
  const base = {
    sessionId: item.sessionId,
    userMessageId: item.userMessageId,
    path: item.path,
    existed: item.existed,
    at: item.at,
  };
  if (typeof item.body === "string" && (item.body === "" || BODY_NAME.test(item.body))) {
    return { ...base, body: item.existed ? item.body : "" };
  }
  if (typeof item.previous === "string") {
    return { ...base, body: item.existed ? storeBytes(Buffer.from(item.previous, "utf8")) : "" };
  }
  return null;
}

function releaseBodies(before: readonly RewindFileCheckpoint[], after: readonly RewindFileCheckpoint[]): void {
  const dir = bodiesDir();
  if (!dir) return;
  const still = new Set(after.map((item) => item.body).filter(Boolean));
  const dropped = new Set<string>();
  for (const item of before) {
    if (!item.body || still.has(item.body) || dropped.has(item.body) || !BODY_NAME.test(item.body)) continue;
    dropped.add(item.body);
    try {
      fs.rmSync(path.join(dir, item.body));
    } catch {
      /* Already gone. */
    }
  }
}

/** One file per distinct byte string. A later identical copy reuses it. */
function storeFile(filePath: string): string {
  const dir = bodiesDir();
  fs.mkdirSync(dir, { recursive: true });
  const hash = crypto.createHash("sha256");
  const tmp = path.join(dir, `.tmp-${process.pid}-${Date.now().toString(36)}-${Math.random().toString(16).slice(2)}`);
  const input = fs.openSync(filePath, "r");
  const output = fs.openSync(tmp, "w");
  try {
    const buf = Buffer.alloc(256 * 1024);
    let read = 0;
    while ((read = fs.readSync(input, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, read));
      fs.writeSync(output, buf, 0, read);
    }
  } finally {
    fs.closeSync(input);
    fs.closeSync(output);
  }
  const id = hash.digest("hex");
  const dest = path.join(dir, id);
  if (fs.existsSync(dest)) fs.rmSync(tmp);
  else fs.renameSync(tmp, dest);
  return id;
}

function storeBytes(bytes: Buffer): string {
  const dir = bodiesDir();
  if (!dir) return "";
  fs.mkdirSync(dir, { recursive: true });
  const id = crypto.createHash("sha256").update(bytes).digest("hex");
  const dest = path.join(dir, id);
  if (!fs.existsSync(dest)) fs.writeFileSync(dest, bytes);
  return id;
}

function save(): void {
  if (!persistPath) return;
  try {
    fs.mkdirSync(path.dirname(persistPath), { recursive: true });
    fs.writeFileSync(persistPath, JSON.stringify(entries));
  } catch {
    /* A missed save leaves the in-memory copy for this run. */
  }
}

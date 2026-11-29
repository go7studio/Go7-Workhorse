import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  armRewindCheckpoint,
  captureRewindFile,
  loadRewindCheckpoints,
  restoreRewindFiles,
  rewindCheckpointPath,
} from "../electron/rewind-files";

function desk(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "rewind-stress-"));
}

function source(name: string, body: string): string {
  return `export function ${name}() {\n  return ${JSON.stringify(body)};\n}\n`;
}

function writeTree(root: string, count: number, label: string, bytes = 0): string[] {
  const files: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const file = path.join(root, "src", `file-${i}.ts`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const text = source(`file${i}`, label) + (bytes > 0 ? "x".repeat(bytes) : "");
    fs.writeFileSync(file, text);
    files.push(file);
  }
  return files;
}

/** A real module shape: one exported line per row, long enough to pass the old 512 KB cutoff. */
function longScript(name: string, lines: number, mark: string): string {
  const rows = [`export const script = ${JSON.stringify(name)};`, `export const mark = ${JSON.stringify(mark)};`];
  for (let i = 0; i < lines; i += 1) {
    rows.push(`export function ${name}_${i}(value: string) { return value + ${JSON.stringify(mark)}; }`);
  }
  return `${rows.join("\n")}\n`;
}

function captureTurn(session: string, message: string, files: string[]): void {
  armRewindCheckpoint(session, message);
  for (const file of files) captureRewindFile(session, file);
}

test("rewind puts every edited source file back to the checkpoint", () => {
  const root = desk();
  loadRewindCheckpoints(root);
  const folder = path.join(root, "proj");
  const files = writeTree(folder, 40, "original");
  const original = new Map(files.map((file) => [file, fs.readFileSync(file, "utf8")]));

  captureTurn("chat", "u1", files);
  for (const file of files) fs.writeFileSync(file, source(path.basename(file), "turn-one"));
  const afterOne = new Map(files.map((file) => [file, fs.readFileSync(file, "utf8")]));

  captureTurn("chat", "u2", files);
  for (const file of files) fs.writeFileSync(file, source(path.basename(file), "turn-two"));
  const created = path.join(folder, "src", "added.ts");
  captureRewindFile("chat", created);
  fs.writeFileSync(created, source("added", "new"));

  const restored = restoreRewindFiles("chat", ["u2"]);
  assert.equal(restored.length, 41);
  for (const file of files) assert.equal(fs.readFileSync(file, "utf8"), afterOne.get(file));
  assert.equal(fs.existsSync(created), false);

  restoreRewindFiles("chat", ["u1", "u2"]);
  for (const file of files) assert.equal(fs.readFileSync(file, "utf8"), original.get(file));
});

test("a second write in the same turn does not replace the checkpoint", () => {
  const root = desk();
  loadRewindCheckpoints(root);
  const file = path.join(root, "once.ts");
  fs.writeFileSync(file, source("once", "first"));
  armRewindCheckpoint("chat", "u1");
  captureRewindFile("chat", file);
  fs.writeFileSync(file, source("once", "edited"));
  captureRewindFile("chat", file);
  fs.writeFileSync(file, source("once", "edited-again"));
  restoreRewindFiles("chat", ["u1"]);
  assert.equal(fs.readFileSync(file, "utf8"), source("once", "first"));
});

test("a long script and a file with a null byte both come back", () => {
  const root = desk();
  loadRewindCheckpoints(root);
  const file = path.join(root, "long.ts");
  const original = longScript("long", 12000, "checkpoint");
  assert.ok(Buffer.byteLength(original) > 512 * 1024);
  fs.writeFileSync(file, original);
  const binary = path.join(root, "blob.bin");
  const bytes = Buffer.concat([Buffer.from("script"), Buffer.from([0]), Buffer.from("tail")]);
  fs.writeFileSync(binary, bytes);
  armRewindCheckpoint("chat", "u1");
  captureRewindFile("chat", file);
  captureRewindFile("chat", binary);
  fs.writeFileSync(file, longScript("long", 12000, "rewritten"));
  fs.writeFileSync(binary, Buffer.from("gone"));
  const restored = restoreRewindFiles("chat", ["u1"]);
  assert.equal(restored.length, 2);
  assert.equal(fs.readFileSync(file, "utf8"), original);
  assert.deepEqual(fs.readFileSync(binary), bytes);
});

test("more checkpoints than the old 500 still restore the earliest copy", () => {
  const root = desk();
  loadRewindCheckpoints(root);
  const folder = path.join(root, "proj");
  const files = writeTree(folder, 80, "base");
  captureTurn("chat", "u0", files);
  for (const file of files) fs.writeFileSync(file, source(path.basename(file), "turn-0"));
  const afterFirst = new Map(files.map((file) => [file, fs.readFileSync(file, "utf8")]));
  for (let turn = 1; turn < 8; turn += 1) {
    captureTurn("chat", `u${turn}`, files);
    for (const file of files) fs.writeFileSync(file, source(path.basename(file), `turn-${turn}`));
  }
  assert.ok(80 * 8 > 500);
  const restored = restoreRewindFiles("chat", Array.from({ length: 7 }, (_, i) => `u${i + 1}`));
  assert.equal(restored.length, files.length);
  for (const file of files) assert.equal(fs.readFileSync(file, "utf8"), afterFirst.get(file));
});

test("stress: long scripts and repeated rewinds", () => {
  const root = desk();
  loadRewindCheckpoints(root);
  const folder = path.join(root, "proj");
  const files: string[] = [];
  for (let i = 0; i < 8; i += 1) {
    const file = path.join(folder, "src", `module-${i}.ts`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const text = longScript(`module${i}`, 8000, "base");
    fs.writeFileSync(file, text);
    files.push(file);
  }
  const sample = fs.statSync(files[0]).size;
  const session = "stress";
  const before = process.memoryUsage();
  const started = process.hrtime.bigint();

  for (let turn = 0; turn < 4; turn += 1) {
    captureTurn(session, `u${turn}`, files);
    for (const file of files) fs.writeFileSync(file, longScript(path.basename(file, ".ts"), 8000, `turn-${turn}`));
  }
  const capturedNs = process.hrtime.bigint() - started;
  const journal = fs.statSync(rewindCheckpointPath(root)).size;

  const rewindStarted = process.hrtime.bigint();
  const restored = restoreRewindFiles(session, ["u2", "u3"]);
  const rewindNs = process.hrtime.bigint() - rewindStarted;
  assert.equal(restored.length, files.length);
  for (const file of files) {
    assert.match(fs.readFileSync(file, "utf8"), /turn-1/);
  }

  const again = process.hrtime.bigint();
  for (let cycle = 0; cycle < 20; cycle += 1) {
    captureTurn(session, `c${cycle}`, files);
    for (const file of files) fs.writeFileSync(file, longScript("c", 200, String(cycle)));
    restoreRewindFiles(session, [`c${cycle}`]);
  }
  const cycleNs = process.hrtime.bigint() - again;
  const after = process.memoryUsage();
  const journalAfter = fs.statSync(rewindCheckpointPath(root)).size;

  const ms = (value: bigint) => Number(value) / 1e6;
  const report = {
    files: files.length,
    bytesEach: sample,
    turns: 4,
    captureMs: Math.round(ms(capturedNs)),
    rewindMs: Math.round(ms(rewindNs)),
    cycles: 20,
    cycleMs: Math.round(ms(cycleNs)),
    journalBytes: journal,
    journalAfterBytes: journalAfter,
    heapBeforeMb: Math.round(before.heapUsed / 1024 / 1024),
    heapAfterMb: Math.round(after.heapUsed / 1024 / 1024),
    rssBeforeMb: Math.round(before.rss / 1024 / 1024),
    rssAfterMb: Math.round(after.rss / 1024 / 1024),
  };
  fs.writeFileSync(path.join(root, "report.json"), JSON.stringify(report, null, 2));
  process.stdout.write(`STRESS ${JSON.stringify(report)}\n`);
  assert.ok(report.heapAfterMb - report.heapBeforeMb < 256, "heap grew without a bound");
  for (const file of files) assert.match(fs.readFileSync(file, "utf8"), /turn-1/);
});

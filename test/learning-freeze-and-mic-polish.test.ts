import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { PAIR_CANDIDATE_SQL, SqliteMemoryStore } from "../electron/learning-sqlite";
import { listWindowsMics, pauseMacDictation, startMacDictation, stopMacDictation } from "../electron/mac-dictation";
import {
  AGENT_INTELLIGENCE_LANE,
  HUMAN_INTELLIGENCE_LANE,
  MISMATCH_INTELLIGENCE_LANE,
} from "../src/lib/learning-policy";
import {
  browserDebugSnap,
  closeBrowser,
  openBrowserPage,
  selectBrowserPage,
  subscribeBrowserClose,
} from "../src/ui/pane-browser";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function tempUserData(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "workhorse-freeze-mic-"));
}

function fakeChildProcess() {
  const proc = new EventEmitter() as EventEmitter & {
    stdin: PassThrough;
    stdout: PassThrough;
    stderr: PassThrough;
    pid: number;
    exitCode: number | null;
    killed: boolean;
    kill: () => boolean;
  };
  proc.stdin = new PassThrough();
  proc.stdout = new PassThrough();
  proc.stderr = new PassThrough();
  proc.pid = 515151;
  proc.exitCode = null;
  proc.killed = false;
  proc.kill = () => {
    proc.killed = true;
    proc.exitCode = 0;
    proc.emit("close", 0, null);
    return true;
  };
  return proc;
}

test("unreconciledPair completes in O(H + A) on 10k+ rows without TEMP B-TREE", () => {
  const userData = tempUserData();
  const store = new SqliteMemoryStore(userData);
  const dbPath = store.path;
  store.close();

  const db = new DatabaseSync(dbPath);
  const insertMemory = db.prepare(
    `INSERT INTO memory_items (
      id, intelligence_lane, memory_class, scope, project_id, statement,
      source_event_ids, correlation_ids, verification, created_at, status
    ) VALUES (?, ?, 'preferences', 'project', ?, 'rule', '["ev_1"]', ?, 'unverified', ?, ?)`,
  );

  db.exec("BEGIN IMMEDIATE");
  try {
    // Empty project_id and empty correlation_ids should be ignored cleanly.
    insertMemory.run("h_skip_empty_proj", HUMAN_INTELLIGENCE_LANE, "", JSON.stringify(["corr_none"]), 1, "active");
    insertMemory.run("h_skip_empty_corr", HUMAN_INTELLIGENCE_LANE, "proj_main", "[]", 2, "active");
    insertMemory.run("h_skip_null_corr", HUMAN_INTELLIGENCE_LANE, "proj_main", "null", 3, "active");

    // 200 active human rows: first 150 match nothing or reconciled pairs; row 150 should win over later proposed row.
    for (let i = 0; i < 200; i += 1) {
      const status = i < 180 ? "active" : "proposed";
      insertMemory.run(
        `h_${i}`,
        HUMAN_INTELLIGENCE_LANE,
        "proj_main",
        JSON.stringify([`corr_${i}`]),
        10 + i,
        status,
      );
    }

    // 10,000 agent rows across unrelated projects + main project; only corr_150 and corr_190 overlap.
    for (let i = 0; i < 10_000; i += 1) {
      const isMain = i === 8_500 || i === 9_200 || i === 9_500;
      const projectId = isMain ? "proj_main" : `proj_other_${i % 20}`;
      const corr = i === 8_500 ? "corr_190" : i === 9_200 ? "corr_150" : i === 9_500 ? "corr_10" : `corr_noise_${i}`;
      const status = i < 5_000 ? "active" : "proposed";
      insertMemory.run(
        `a_${i}`,
        AGENT_INTELLIGENCE_LANE,
        projectId,
        JSON.stringify([corr]),
        1_000 + i,
        status,
      );
    }

    // Reconcile both sides of corr_10 so h_10 + a_9500 is skipped even though h_10 has lower rowid than h_150.
    db.prepare(
      `INSERT INTO compiler_runs (
        id, intelligence_lane, input_memory_ids, status, attempt, started_at, input_hash
      ) VALUES (?, ?, ?, 'completed', 1, 50, ?)`,
    ).run("run_settled_10", MISMATCH_INTELLIGENCE_LANE, JSON.stringify(["h_10", "a_9500"]), "hash_10");

    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  const planRows = db.prepare(`EXPLAIN QUERY PLAN ${PAIR_CANDIDATE_SQL}`).all(AGENT_INTELLIGENCE_LANE, "proposed") as Array<{
    detail?: string;
  }>;
  const plan = planRows.map((row) => row.detail ?? "").join("\n");
  assert.match(plan, /idx_memory_lane_status/);
  assert.doesNotMatch(plan, /TEMP B-TREE/);
  db.close();

  const warm = new SqliteMemoryStore(userData);
  const start = performance.now();
  const pair = warm.unreconciledPair();
  const elapsedMs = performance.now() - start;
  warm.close();

  assert.deepEqual(pair.map((item) => item.id), ["h_150", "a_9200"]);
  assert.ok(elapsedMs < 500, `expected O(H + A) pair lookup < 500ms, got ${elapsedMs.toFixed(1)}ms`);
  fs.rmSync(userData, { recursive: true, force: true });
});

test("mac-dictation suppresses late speech lines when paused and tolerates destroyed stdin", async () => {
  const child = fakeChildProcess();
  let written = "";
  child.stdin.on("data", (chunk) => {
    written += chunk.toString("utf8");
    if (written.includes("devices\n")) {
      queueMicrotask(() => {
        child.stdout.write(
          `${JSON.stringify({
            type: "devices",
            selected: "mic-1",
            devices: [{ id: "mic-1", name: "Built-in Mic", default: true }],
          })}\n`,
        );
      });
    }
  });
  const received: string[] = [];

  const started = startMacDictation({
    platform: "win32",
    resourcesPath: "/nonexistent",
    appPath: ROOT,
    existsSync: (file) => file.endsWith("windows-dictation.exe"),
    spawnImpl: (() => child) as never,
    onLine: (line) => {
      received.push(`${line.type}:${"text" in line ? line.text : "message" in line ? line.message : ""}`);
    },
  });
  assert.equal(started.ok, true);

  pauseMacDictation();
  // Late buffered lines after pause must be dropped instead of leaking stale text.
  child.stdout.write(`${JSON.stringify({ type: "partial", text: "stale text" })}\n`);
  child.stdout.write(`${JSON.stringify({ type: "final", text: "stale final" })}\n`);
  child.stdout.write(`${JSON.stringify({ type: "error", message: "stale error" })}\n`);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(received, []);

  // Even when paused, explicit device enumeration waiters still resolve.
  const listed = await listWindowsMics({ platform: "win32", resourcesPath: "/nonexistent", appPath: ROOT });
  assert.equal(listed.ok, true);
  if (listed.ok) assert.equal(listed.selected, "mic-1");

  // Destroyed stdin must not throw on pause/stop.
  child.stdin.destroy();
  pauseMacDictation();
  stopMacDictation();
});

test("mac-dictation.swift and Composer harden inbound mic vs native dictation", () => {
  const swift = fs.readFileSync(path.join(ROOT, "electron", "mac-dictation.swift"), "utf8");
  assert.match(swift, /sessionGeneration/);
  assert.match(swift, /committed = ""/);
  assert.match(swift, /engine\.reset\(\)/);
  assert.match(swift, /hasPrefix\("start "\)/);
  assert.match(swift, /AVAudioEngineConfigurationChange/);
  assert.match(swift, /taskHint = \.dictation/);

  const main = fs.readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  assert.match(main, /\bMenu\b/);
  assert.match(main, /ipcMain\.handle\("mic:dictate-native"/);
  assert.match(main, /ipcMain\.handle\("mic:dictate-native-stop"/);
  assert.match(main, /process\.platform !== "darwin"/);
  assert.match(main, /Menu\.sendActionToFirstResponder\("startDictation:"\)/);
  assert.match(main, /Menu\.sendActionToFirstResponder\("cancelOperation:"\)/);
  assert.match(main, /win\.blurWebView\(\)/);
  assert.match(main, /win\.focusOnWebView\(\)/);

  const preload = fs.readFileSync(path.join(ROOT, "electron", "preload.ts"), "utf8");
  assert.match(preload, /micDictateNative/);
  assert.match(preload, /micDictateNativeStop/);

  const envTypes = fs.readFileSync(path.join(ROOT, "src", "vite-env.d.ts"), "utf8");
  assert.match(envTypes, /micDictateNative\?:/);
  assert.match(envTypes, /micDictateNativeStop\?:/);

  const composer = fs.readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8");
  assert.match(composer, /onCompositionStart=\{/);
  assert.match(composer, /onCompositionUpdate=\{/);
  assert.match(composer, /onCompositionEnd=\{/);
  assert.match(composer, /onBlur=\{/);
  assert.match(composer, /nativeDictationRef/);
  assert.match(composer, /usedNativeCompositionRef/);
  assert.match(composer, /composingRef/);
  assert.match(composer, /const isMacPlatform = \(\) => \/Mac\/i\.test\(navigator\.platform\);/);
  assert.match(composer, /nativeDictationRef\.current = true;[\s\S]{0,120}recordingRef\.current = true;[\s\S]{0,120}setRecording\(true\)/);
  assert.match(composer, /micDictateNativeStop/);
  assert.match(composer, /field\.current\?\.blur\(\)/);
  assert.match(composer, /const hadNative = isMacPlatform\(\) && \(nativeDictationRef\.current \|\| composingRef\.current \|\| usedNativeCompositionRef\.current\);/);
  assert.match(composer, /onMouseDown=\{\(event\) => event\.preventDefault\(\)\}/);
  assert.match(composer, /!event\.nativeEvent\.isComposing/);
  assert.match(composer, /const stopMic = async \(forceNativeStop = false\) => \{[\s\S]{0,420}micEpoch\.current \+= 1;/);
});

test("closeBrowser closes all browser tabs and workshop, and SessionPane header toggles it", () => {
  closeBrowser();
  const closed: string[] = [];
  const unsubscribe = subscribeBrowserClose((id) => closed.push(id));

  openBrowserPage({ id: "start", title: "New tab" });
  openBrowserPage({ id: "review", title: "Changes" });
  selectBrowserPage("workshop");
  assert.equal(browserDebugSnap().workshop, true);
  assert.deepEqual(browserDebugSnap().pages, ["start", "review"]);

  closeBrowser();
  unsubscribe();
  assert.equal(browserDebugSnap().workshop, false);
  assert.deepEqual(browserDebugSnap().pages, []);
  assert.deepEqual(closed, ["start", "review"]);

  const sessionPane = fs.readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  assert.match(sessionPane, /const browserOpen = browser\.pages\.length > 0 \|\| browser\.workshop;/);
  assert.match(sessionPane, /const toggleBrowser = \(\) => \{\s*if \(browserOpen\) closeBrowser\(\);\s*else openBrowser\(\);\s*\};/);
  assert.match(sessionPane, /title=\{browserOpen \? "Close the browser" : "Open the browser"\}/);
  assert.match(sessionPane, /onClick=\{toggleBrowser\}/);
});

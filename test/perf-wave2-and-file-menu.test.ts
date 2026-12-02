import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { mergeDeskSave } from "../electron/hot-desk-save";
import { openableLocalFilePath } from "../electron/media-src";
import {
  clearPerfCause,
  perfTracePath,
  recordHeartbeatTick,
  setPerfBackgrounded,
  withPerfCause,
} from "../electron/perf-heartbeat";
import { hotSavePayload } from "../src/lib/desk-persist";
import { buildFileMenuItems, looksLikeInlineFilePath, revealInOsLabel } from "../src/lib/edit-menu";
import { normalizeSettings } from "../src/lib/settings";
import type { Store } from "../src/lib/store";
import {
  samePlaceInProjectDesk,
  sameProjectHomeDesk,
  sameSessionSetupDesk,
  sameWorkshopPanelDesk,
  selectPlaceInProjectDesk,
  selectProjectHomeDesk,
  selectSessionSetupDesk,
  selectWorkshopPanelDesk,
} from "../src/lib/store-select";
import type { AppState, Project, Session, UsageEvent } from "../src/lib/types";
import { rollupAgedUsage } from "../src/lib/usage";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const T0 = 1_700_000_000_000;

function readSource(...parts: string[]): string {
  return fs.readFileSync(path.join(ROOT, ...parts), "utf8");
}

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    id: "sess_1",
    projectId: "proj_1",
    provider: "grok",
    model: "grok-4.7",
    effort: "high",
    title: "Chat",
    mode: "ask",
    sandbox: "workspace",
    status: "running",
    messages: [{ id: "m1", role: "user", text: "go", createdAt: T0 }],
    contextUsed: 0,
    ...overrides,
  };
}

test("inline file menu: looksLikeInlineFilePath detects files and folders and rejects non-paths", () => {
  assert.equal(looksLikeInlineFilePath("/Users/venomspike/.openclaw/workspace/reports/GEMINI-START.md"), true);
  assert.equal(looksLikeInlineFilePath("C:\\work\\out.xlsx"), true);
  assert.equal(looksLikeInlineFilePath("evidence/revenue-batches/"), true);
  assert.equal(looksLikeInlineFilePath("opportunities.db"), true);
  assert.equal(looksLikeInlineFilePath("opportunities.xlsx"), true);
  assert.equal(looksLikeInlineFilePath("src/ui/SessionPane.tsx"), true);
  assert.equal(looksLikeInlineFilePath("file:///Users/venomspike/report.pdf"), true);

  assert.equal(looksLikeInlineFilePath("https://example.com/a.md"), false);
  assert.equal(looksLikeInlineFilePath("console.log"), false);
  assert.equal(looksLikeInlineFilePath("v0.8.8"), false);
  assert.equal(looksLikeInlineFilePath("foo | bar"), false);
  assert.equal(looksLikeInlineFilePath("12/02/2026"), false);
  assert.equal(looksLikeInlineFilePath(""), false);
});

test("inline file menu: revealInOsLabel and buildFileMenuItems match OS and context", () => {
  assert.equal(revealInOsLabel("MacIntel"), "Show in Finder");
  assert.equal(revealInOsLabel("Win32"), "Show in Explorer");
  assert.equal(revealInOsLabel("Linux x86_64"), "Show in Files");

  const full = buildFileMenuItems({
    canAttach: true,
    canOpenInWorkhorse: true,
    isHtml: false,
    hasSelection: true,
    platform: "MacIntel",
  });
  assert.deepEqual(
    full.map((item) => item.id),
    ["attach", "openWorkhorse", "openDefault", "reveal", "copyPath", "copySelection"],
  );
  assert.equal(full[0]?.label, "Attach as context");
  assert.equal(full[3]?.label, "Show in Finder");
  assert.equal(full[5]?.separatorBefore, true);
  assert.equal(full[5]?.shortcut, "⌘C");

  const nonSourceHtml = buildFileMenuItems({
    canAttach: true,
    canOpenInWorkhorse: false,
    isHtml: true,
    hasSelection: false,
    platform: "Win32",
  });
  assert.deepEqual(
    nonSourceHtml.map((item) => item.id),
    ["attach", "openDefault", "reveal", "copyPath"],
  );
  assert.equal(nonSourceHtml[1]?.label, "Open in browser");
  assert.equal(nonSourceHtml[2]?.label, "Show in Explorer");
});

test("inline file menu: openableLocalFilePath allows normal files/dirs and blocks shares, symlinks, and executables", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "workhorse-open-file-"));
  try {
    const md = path.join(dir, "GEMINI-START.md");
    const xlsx = path.join(dir, "opportunities.xlsx");
    const script = path.join(dir, "run.sh");
    const exe = path.join(dir, "installer.exe");
    const link = path.join(dir, "link.md");
    fs.writeFileSync(md, "# start", "utf8");
    fs.writeFileSync(xlsx, "xlsx", "utf8");
    fs.writeFileSync(script, "#!/bin/sh", "utf8");
    fs.writeFileSync(exe, "mz", "utf8");
    let symlinkCreated = false;
    try {
      fs.symlinkSync(md, link);
      symlinkCreated = true;
    } catch {
      /* Windows without developer symlink privileges */
    }

    assert.equal(openableLocalFilePath(md), path.resolve(md));
    assert.equal(openableLocalFilePath(xlsx), path.resolve(xlsx));
    assert.equal(openableLocalFilePath(dir), path.resolve(dir));
    assert.equal(openableLocalFilePath(`file://${md}`), path.resolve(md));
    assert.equal(openableLocalFilePath("\\\\host\\share\\a.md"), null);
    assert.equal(openableLocalFilePath("//host/share/a.md"), null);
    assert.equal(openableLocalFilePath(script), null);
    assert.equal(openableLocalFilePath(exe), null);
    assert.equal(openableLocalFilePath(path.join(dir, "missing.md")), null);
    if (symlinkCreated) assert.equal(openableLocalFilePath(link), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("inline file menu: MessageBody, EditContextMenu, FileOpen, and SessionPane are wired", () => {
  const messageBody = readSource("src", "ui", "MessageBody.tsx");
  assert.match(messageBody, /FILE_CONTEXT_MENU_EVENT/);
  assert.match(messageBody, /looksLikeInlineFilePath/);
  assert.match(messageBody, /onContextMenu=\{\(event\) => openFileMenu\(event, part\.text, true\)\}/);

  const editMenu = readSource("src", "ui", "EditContextMenu.tsx");
  assert.match(editMenu, /FILE_CONTEXT_MENU_EVENT/);
  assert.match(editMenu, /deskRevealLocalPath/);
  assert.match(editMenu, /deskOpenLocalFile/);
  assert.match(editMenu, /runFileAction/);

  const fileOpen = readSource("src", "ui", "FileOpen.tsx");
  assert.match(fileOpen, /onAttach\?:/);
  assert.match(fileOpen, /\battach\b/);

  const sessionPane = readSource("src", "ui", "SessionPane.tsx");
  assert.match(sessionPane, /attachFileToChat/);
  assert.match(sessionPane, /onAttach=\{attachFileToChat\}/);
});

test("P6: stall recorder distinguishes foreground unknown, background, and background tagged stalls", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "workhorse-p6-"));
  const file = perfTracePath(dir);
  try {
    setPerfBackgrounded(false);
    clearPerfCause();
    recordHeartbeatTick(file, T0, T0 + 350, 50, 250);

    setPerfBackgrounded(true);
    recordHeartbeatTick(file, T0 + 350, T0 + 1200, 50, 250);

    withPerfCause("state:save", () => {
      recordHeartbeatTick(file, T0 + 1200, T0 + 1600, 50, 250);
    });

    const rows = fs
      .readFileSync(file, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    assert.equal(rows.length, 3);
    assert.deepEqual(Object.keys(rows[0]!).sort(), ["cause", "gapMs", "t"]);
    assert.equal(rows[0]!.cause, "unknown");
    assert.equal(rows[1]!.cause, "background");
    assert.equal(rows[1]!.bg, undefined);
    assert.equal(rows[2]!.cause, "state:save");
    assert.equal(rows[2]!.bg, true);

    const main = readSource("electron", "main.ts");
    assert.match(main, /setPerfBackgrounded\(/);
    assert.match(main, /powerMonitor\.on\("suspend"/);
    assert.match(main, /win\.on\("blur", syncPerfBackgrounded\)/);
  } finally {
    setPerfBackgrounded(false);
    clearPerfCause();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("P4: narrow selectors ignore streamed assistant tokens and no target component calls useStore()", () => {
  const settings = normalizeSettings({});
  const project: Project = { id: "proj_1", name: "Proj", folders: [], references: [], createdAt: T0, openedAt: T0 };
  const defaultProjects = [project];
  const emptyUsage: UsageEvent[] = [];
  const emptyCustomPlans = {};
  const noop = () => undefined;
  const asyncNoop = async () => undefined;
  const setSessionEnvironment = async () => ({ ok: true });
  const folderExists = () => true;
  const missingFolderPaths = new Set<string>();
  const baseSession = makeSession();
  const streamedSession: Session = {
    ...baseSession,
    messages: [...baseSession.messages, { id: "m2", role: "assistant", text: "streaming delta...", createdAt: T0 + 10 }],
  };

  const makeStore = (sessions: Session[], projects: Project[] = defaultProjects): Store =>
    ({
      projects,
      sessions,
      activeProjectId: project.id,
      activeSessionId: sessions[0]?.id ?? null,
      settings,
      usage: emptyUsage,
      grokPlan: undefined,
      codexPlan: undefined,
      claudePlan: undefined,
      cursorPlan: undefined,
      geminiPlan: undefined,
      customPlans: emptyCustomPlans,
      missingFolderPaths,
      folderExists,
      openSheet: noop,
      moveSession: noop,
      setSessionWorkshopPacks: noop,
      updateWorkshop: asyncNoop,
      setMode: noop,
      setSandbox: noop,
      setComputer: noop,
      setSessionEffort: noop,
      setSessionFastMode: noop,
      setSessionContextWindow: noop,
      setSessionEnvironment,
      setSessionModel: noop,
      setSessionRoutingMode: noop,
      openSettings: noop,
      refreshGrokPlan: asyncNoop,
      refreshCodexPlan: asyncNoop,
      refreshClaudePlan: asyncNoop,
      refreshCursorPlan: asyncNoop,
      refreshGeminiPlan: asyncNoop,
      refreshCustomPlans: asyncNoop,
      setChatPreset: noop,
      linkFolder: asyncNoop,
      unlinkFolder: noop,
      removeReference: noop,
      deleteProject: noop,
      archiveProject: noop,
    }) as unknown as Store;

  const storeA = makeStore([baseSession]);
  const storeB = makeStore([streamedSession]);

  assert.equal(samePlaceInProjectDesk(selectPlaceInProjectDesk(storeA), selectPlaceInProjectDesk(storeB)), true);
  assert.equal(sameWorkshopPanelDesk(selectWorkshopPanelDesk(storeA), selectWorkshopPanelDesk(storeB)), true);
  assert.equal(sameSessionSetupDesk(selectSessionSetupDesk(storeA), selectSessionSetupDesk(storeB)), true);
  assert.equal(sameProjectHomeDesk(selectProjectHomeDesk(storeA), selectProjectHomeDesk(storeB)), true);

  // Relevant state changes still trigger updates.
  const storeEffortChanged = makeStore([{ ...streamedSession, effort: "medium" }]);
  assert.equal(sameSessionSetupDesk(selectSessionSetupDesk(storeA), selectSessionSetupDesk(storeEffortChanged)), false);

  const storePackChanged = makeStore([{ ...streamedSession, workshopPacks: ["pack-a"] }]);
  assert.equal(sameWorkshopPanelDesk(selectWorkshopPanelDesk(storeA), selectWorkshopPanelDesk(storePackChanged)), false);

  const storeProjectsChanged = makeStore(
    [streamedSession],
    [project, { id: "proj_2", name: "Two", folders: [], references: [], createdAt: T0, openedAt: T0 }],
  );
  assert.equal(samePlaceInProjectDesk(selectPlaceInProjectDesk(storeA), selectPlaceInProjectDesk(storeProjectsChanged)), false);

  const storeWriteChanged = makeStore([
    {
      ...streamedSession,
      messages: [...streamedSession.messages, { id: "m3", role: "assistant", kind: "tool", text: "Write · completed — src/a.ts", createdAt: T0 + 20 }],
    },
  ]);
  assert.equal(sameProjectHomeDesk(selectProjectHomeDesk(storeA), selectProjectHomeDesk(storeWriteChanged)), false);

  for (const rel of [
    ["src", "ui", "PlaceInProject.tsx"],
    ["src", "ui", "WorkshopPanel.tsx"],
    ["src", "ui", "TeamBlock.tsx"],
    ["src", "ui", "SessionSetup.tsx"],
    ["src", "ui", "ProjectHome.tsx"],
  ]) {
    assert.doesNotMatch(readSource(...rel), /\buseStore\s*\(/, `${rel.join("/")} must use useStoreSelector`);
  }
});

test("P5: rollupAgedUsage collapses old buckets deterministically and hotSavePayload skips unchanged usage", () => {
  const dayMs = 24 * 60 * 60 * 1000;
  const now = Date.UTC(2026, 11, 2, 12, 0, 0);
  const oldDay = Date.UTC(2026, 10, 1, 10, 0, 0);
  const recentTs = now - 2 * dayMs;

  const mkEvent = (id: string, at: number, inputTokens: number, costUsd?: number): UsageEvent => ({
    id,
    at,
    provider: "grok",
    model: "grok-4.7",
    projectId: "proj_1",
    sessionId: "sess_1",
    inputTokens,
    outputTokens: 50,
    cacheReadTokens: 10,
    cacheWriteTokens: 5,
    ...(costUsd !== undefined ? { costUsd } : {}),
  });

  const events: UsageEvent[] = [
    mkEvent("recent", recentTs, 100, 0.25),
    mkEvent("old-1", oldDay, 200, 0.1),
    mkEvent("old-2", oldDay + 1000, 300, 0.2),
  ];

  // retentionDays === 0 leaves events untouched
  assert.equal(rollupAgedUsage(events, 0, now), events);

  const rolled = rollupAgedUsage(events, 7, now);
  assert.equal(rolled.length, 2);
  assert.equal(rolled[0], events[0]);
  assert.equal(rolled[1]!.inputTokens, 500);
  assert.equal(rolled[1]!.outputTokens, 100);
  assert.equal(rolled[1]!.cacheReadTokens, 20);
  assert.equal(rolled[1]!.cacheWriteTokens, 10);
  assert.ok(Math.abs((rolled[1]!.costUsd ?? 0) - 0.3) < 1e-9);
  assert.equal(rolled[1]!.sessionId, "sess_1");

  // Idempotent on second pass
  assert.equal(rollupAgedUsage(rolled, 7, now), rolled);

  // hotSavePayload omits usage when unchanged, and re-sends when usage array changes
  const sess = makeSession();
  const state1 = {
    projects: [],
    sessions: [sess],
    activeProjectId: null,
    activeSessionId: sess.id,
    usage: rolled,
    settings: normalizeSettings({}),
  } as unknown as AppState;

  const first = hotSavePayload({
    state: state1,
    sessions: [sess],
    activeSessionId: sess.id,
    sent: new Map(),
    busy: true,
  });
  assert.equal("usage" in first.body, true);

  const movedSess = makeSession({
    messages: [...sess.messages, { id: "m2", role: "assistant", text: "delta", createdAt: T0 + 1 }],
  });
  const second = hotSavePayload({
    state: { ...state1, sessions: [movedSess] },
    sessions: [movedSess],
    activeSessionId: sess.id,
    sent: first.sent,
    sentUsage: first.sentUsage,
    busy: true,
  });
  assert.equal("usage" in second.body, false, "unchanged usage must not be re-cloned over IPC");

  const merged = mergeDeskSave(first.body, second.body);
  assert.equal(merged.state.usage, rolled, "mergeDeskSave preserves resident usage");
  assert.equal(mergeDeskSave(null, second.body).refuse, true, "hot save without usage refuses when no resident desk exists");

  const nextUsage = [mkEvent("new", now, 10), ...rolled];
  const third = hotSavePayload({
    state: { ...state1, sessions: [movedSess], usage: nextUsage },
    sessions: [movedSess],
    activeSessionId: sess.id,
    sent: second.sent,
    sentUsage: second.sentUsage,
    busy: true,
  });
  assert.equal(third.body.usage, nextUsage, "changed usage array is shipped over IPC");
});

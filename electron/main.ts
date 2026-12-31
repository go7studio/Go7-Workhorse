import { app, BrowserWindow, crashReporter, dialog, ipcMain, nativeImage, nativeTheme, powerMonitor, protocol, safeStorage, session, shell, systemPreferences } from "electron";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { GrokSessionHost, resolveOrBaseSessionCwd, resolveSessionCwd, type GrokCompactInput, type GrokPromptInput } from "./grok-host";
import { CodexSessionHost, type CodexPromptInput } from "./codex-host";
import { ClaudeSessionHost, type ClaudePromptInput } from "./claude-host";
import { resolveClaudeModel } from "./claude-launch";
import { CursorSessionHost, type CursorPromptInput } from "./cursor-host";
import { CustomSessionHost, type CustomPromptInput } from "./custom-host";
import { bindDefaultComputerIo, cancelComputerWaits, deskComputerAnswer, disposeComputerHost } from "./computer-host";
import { devRecording } from "./dev-recording";
import { observedMcpServer, probeMcpServer } from "./mcp-tool-bridge";
import { mcpInventorySnapshot } from "./mcp-inventory";
import { applyCursorMcpHandoff, loadCursorMcpHandoff, type HandoffVendor } from "./mcp-foreign-load";
import { workerRunRows } from "./link-watch";
import { boundLinkRead, linkReadMaxBytes } from "../src/lib/link-read";
import { BROWSER_PANE, clampPaneWidth } from "../src/lib/pane";
import { guardIpcSender, guardNavigation, isDeskPage } from "./ipc-sender";
import { detectGrokLogin } from "./grok-login";
import { detectCodexLogin } from "./codex-login";
import { archiveWorkhorseWorkerThreads, detectCodexRuntime, listCodexNativeThreads } from "./codex-app-server";
import { codexCapabilitySummary } from "./codex-capabilities";
import { detectClaudeLoginAsync, resolveClaudeCliBinary } from "./claude-login";
import { forgetClaudeRefusalWithoutToken, resetClaudeTokenRejection, setClaudeRefusalStore, setStoredClaudeTokenReader } from "./claude-stored-token";
import { claudeTokenComplaint, looksLikeClaudeToken } from "../src/lib/claude-token";
import { detectCursorLoginAsync } from "./cursor-login";
import { runClaudeSetupToken } from "./claude-auth";
import { detectCustomLogin, fillEmptyCustomBotKeys, hydrateDetectedCustomCredentials, openClawKeyForBaseUrl } from "./custom-login";
import { probeCustomHttp, testCustomModel } from "./custom-http";
import { cachedCustomCatalog, forgetCustomCatalogsExcept, readCustomCatalog } from "./custom-catalog";
import { GEMINI_LOGIN_REMOVED } from "../src/lib/providers";
import { listVendorModels, listVendorModelsAsync, rememberDeskCatalog, rememberVendorModels, type CustomBotCatalog } from "./vendor-models";
import { fetchGrokPlanUsage } from "./grok-plan";
import { fetchCodexPlanUsage } from "./codex-plan";
import { fetchCustomPlanUsage, grokBotLeftoverPath } from "./custom-plan";
import { fetchCustomModels } from "./custom-models";
import type { PermissionAnswer } from "../src/lib/permissions";
import type { ApiToolConfig, McpRuntimeId, McpServerConfig, PermissionMode, SandboxProfile } from "../src/lib/types";
import { normalizeApiTool, publicApiToolCatalog } from "../src/lib/api-tools";
import { mcpRuntimeIdForSession } from "../src/lib/mcp-servers";
import { executeApiToolCall, testApiToolConfig } from "./api-tools-host";
import { safeExternalUrl } from "../src/lib/open-external";
import { startWorkhorseBridge, type PeerAskResult } from "./workhorse-bridge";
import { readLinkInspectFile, watchLinkHistory } from "./link-history-file";
import { setInboundLearningSink, setWorkhorseDeskAsk } from "./workhorse-mcp";
import { drainInboundJsonl } from "../src/lib/learning-inbound";
import { learningInboundPath } from "../src/lib/learning-paths";
import { peerAskTimeoutMs, watchPeerInbox, writeBridgeRecord, type PeerAsk } from "./peer-inbox";
import { existingPeerReply } from "../src/lib/session-bridge";
import { coalesceReads, runDeskJob, SweepGuard } from "./desk-jobs-host";
import { attachDialogProperties, attachDialogTitle, windowsNeedsAttachChoice } from "./attach-pick";
import {
  getMicrophoneAccessStatus,
  installDeskMediaPermissions,
  pickLocalSpeechHost,
  requestMicrophoneAccess,
  transcribeLocalSpeech,
} from "./mic-host";
import { listWindowsMics, pauseMacDictation, startMacDictation, stopMacDictation } from "./mac-dictation";
import { LocalCapabilityHostClient } from "./local-capability-host";

import { displaySrcForHref, mediaByteRange, mediaContentType, openableHtmlPath, openableLocalFilePath, openableMediaPath, resolveMediaProtocolFile, safeLocalPath } from "./media-src";
import { extractAudioWaveforms, probeMediaFile } from "./media-bridge";
import { watchViewerFolder } from "./viewer-watch";
import { createViewerHost, viewerSession, resolveViewerWatchFolder } from "./viewer-host";
import { pathToMediaUrl } from "../src/lib/media-display";
import { findSourceFile, listGitChanges, readEditStatsAsync, readFileDiff, readGitHead, readSourceText, recordFileInstance } from "./project-diff";
import { armRewindCheckpoint, captureRewindFile, loadRewindCheckpoints, restoreRewindFiles } from "./rewind-files";
import { TerminalHost, type TerminalEvent } from "./terminal-host";
import { BackgroundBrowserHost, type BackgroundBrowserEvent, type BackgroundBrowserStartInput } from "./background-browser-host";
import { attachChromeTools, createGrantedChromeLauncher } from "./chrome-host";
import { defaultRealChromeProfile } from "../src/lib/browser-access";
import {
  deleteDeskSkill,
  exportChatToFolder,
  exportVendorBundle,
  importSkillFromPath,
  resolveShippedWorkhorseSkills,
  pushSkillToVendor,
} from "./desk-export-host";
import { showDesktopNotice } from "./notify";
import { applyAppUpdate, checkAppUpdate } from "./app-update";
import { deskToolEnv, ensureDeskRipgrep, warmWindowsPersistedPath } from "./desk-path";
import { ensureManagedWorktree, folderLeftBehind, type EnsureWorktreeInput, type WorktreeSweepReport } from "./worktree-host";
import { offloadStateAttachments } from "./attachment-store";
import {
  CredentialStore,
  hydrateStateCredentials,
  protectStateCredentials,
  protectStateCredentialsForSave,
} from "./credential-store";
import { DurableJobEngine } from "./job-engine";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { detectRuntimesOnHostAsync, startRuntimeTask } from "./agent-runtime-host";
import { installLinkCommand, installReportMessage, installWorkhorseLink, workhorseExternalMcpLaunch, workhorseLinkGenericConfig, workhorseLinkGrokBotOneshot } from "./mcp-install";
import { ensureGrokBotShim } from "./grok-bot-shim-host";
import { clearGrokBotLateAnswer, listGrokBotLateAnswers, watchGrokBotLateAnswers } from "./grok-bot-late";
import { grokBotInboxDir } from "../src/lib/grok-bot-shim";
import { grokBotWakePath, inspectGrokBotWake, saveGrokBotWake } from "./grok-bot-wake";
import { LINK_HOSTS, type LinkHost } from "../src/lib/workhorse-link";
import { buildSupportReport } from "./diagnostics";
import { APP_VERSION } from "../src/lib/app-info";
import { measureWorktreeStore, sweepStaleUserData, WORKTREE_MAX_TREES } from "./user-data-hygiene";
import { faultDetail, memoryDetail, nullMainLog, openMainLog, startMemoryLog } from "./main-log";
import {
  beginProcessShutdown,
  configureProcRegistry,
  drainProcessStops,
  procReapDetail,
  reapOrphanProcessGroups,
  runInProcessGroup,
  stopProcessGroup,
  stopTrackedProcessGroups,
} from "./process-registry";
import { RuntimeLeases, type RuntimeAction } from "./runtime-leases";
import { sampleStartup } from "./startup-samples";
import { clearPerfCause, setPerfBackgrounded, setPerfCause, perfTraceEnabled, stallThresholdMs, startPerfHeartbeat, withPerfCause } from "./perf-heartbeat";
import { offloadStateTranscripts, readTranscriptSidecar, repairRetiredSidecars, transcriptSidecarPath } from "./transcript-store";
import { createHotDeskMemory, mergeDeskSave, prepareDeskSaveText, type HotDeskMemory } from "./hot-desk-save";
import { appendTeamEvents, readTeamJournal, readTeamPresence, teamDeviceId, writeTeamPresence } from "./team-journal";
import { uid } from "../src/lib/id";
import { applyComposerDrafts, type ComposerDraftSnap } from "../src/lib/chats";
import { checkpointSessions, createSaveQueue, dueByInterval, migrateState, readComposerDraftFile, readStringMapFile, readVersionedState, sameJsonValue, STATE_BACKUP_INTERVAL_MS, STATE_FSYNC_INTERVAL_MS, syncFileInPlace, worktreeKeepSet,
  worktreeResumableSet, worktreePruneDecision, writeComposerDraftFile, writeStringMapFile, writeVersionedState, writeVersionedStateAsync } from "./state-persistence";
import { createDebouncedWrite, setAsideNewerState } from "./state-persistence";
import { boundInstances } from "../src/lib/file-instances";
import {
  isWorkhorseKeychainBlocked,
  setWorkhorseKeychainBlocked,
  workhorseUserDataOverride,
  workhorseVolatileCredentials,
} from "../src/lib/user-data";
import {
  bookmarksFromProjects,
  claimFolderBookmarks,
  loadFolderBookmarks,
  mergeFolderBookmarks,
  rememberFolderBookmark,
} from "./folder-access";
import { normalizeSettings } from "../src/lib/settings";
import { judgeReadiness, judgeReport } from "./judge-desk";
import { customBotEnabled, customBotModels, customEndpoint } from "../src/lib/custom-bots";
import { routingProfileForModel } from "../src/lib/routing";
import type { AdaptiveCandidate } from "../src/lib/learning-policy";
import { LearningService } from "./learning-service";
import { openSqliteMemoryStore } from "./learning-sqlite";
import { attachLearningIpc } from "./learning-ipc";
import { runLearningSmoke } from "./learning-smoke";
import { probeLocalComputeHosts } from "./local-compute-registry";
import { createWorkshopHost, listInstalledPacks } from "./workshop-host";
import { invokeMediaCreate } from "./local-media-create";
import { checkPackUpdate, installCatalogEntry, installFromFolder, installFromRepo, removePack, updatePack } from "./workshop-install";
import { createCatalogService } from "./workshop-catalog";
import { createBotScoresHost } from "./bot-scores-host";
import { catalogYankMatches } from "../src/lib/workshop-catalog";
import { createWorkshopBreakoutWindow } from "./workshop-window";
import { disablePacksForReconfirm, normalizeWorkshopSettings } from "../src/lib/workshop-pack";
import { ephemeralCustomAuxiliary, providerAllowsEphemeralAuxiliary, resolveCompilerBotConfig } from "./learning-aux";
import type { CustomBot, Settings } from "../src/lib/types";
import {
  WORKHORSE_APP_ID,
  WORKHORSE_BUILD_MARKER,
  WORKHORSE_DEV_APP_ID,
  WORKHORSE_DEV_USER_DATA_DIR,
  WORKHORSE_USER_DATA_DIR,
  installedWorkhorseBuildChannel,
  ownsShimKeepalive,
  parseWorkhorseBuildChannel,
  workhorseRuntimeIdentity,
} from "../src/lib/app-identity";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const debugStartup = (stage: string) => {
  if (process.env.WORKHORSE_DEBUG_STARTUP) console.error(`[workhorse startup] ${stage}`);
};
debugStartup("main loaded");

/** Workhorse's own Claude token, so signing in here never touches the shared login. */
export const CLAUDE_TOKEN_ID = "claude-oauth-token";
const CLAUDE_AUTH_SESSION = "auth:claude";

export { WORKHORSE_DEV_USER_DATA_DIR, WORKHORSE_USER_DATA_DIR };

/** Union of written file versions for the review. Survives later deletes of created lines. */
let fileInstances = new Map<string, string>();
const externalRuntimeProcesses = new Map<string, ChildProcess>();

function runExternalRuntimeProcess(taskId: string, file: string, args: string[]) {
  /*
   * The resolved command, and only the resolved command. "Workhorse cannot run
   * Codex" and "Workhorse ran a Codex that is not the one on your PATH" look
   * identical from the surface and are fixed differently, so the log carries
   * what was actually launched — never the arguments, which are the prompt.
   */
  mainLog.record("vendor:spawn", `command=${file} argc=${args.length}`);
  /*
   * A harness CLI runs the same kind of work a vendor does, and Stop has to
   * reach what it started. `execFile` could never do that: it forwards a fixed
   * list of options to spawn and drops `detached`, so the child was never a
   * group leader, and its `timeout` then killed the one pid that was not the
   * problem. Windows already took the tree here; POSIX took the pid alone.
   */
  const { child, done } = runInProcessGroup(file, args, {
    timeoutMs: 120_000,
    maxOutputBytes: 16 * 1024 * 1024,
    sessionId: taskId,
    // A harness CLI is a vendor process. It gets the desk's PATH and none of
    // the desk's private names, the same as every other vendor child.
    env: deskToolEnv(),
  });
  externalRuntimeProcesses.set(taskId, child);
  return done.then((result) => {
    if (externalRuntimeProcesses.get(taskId) === child) externalRuntimeProcesses.delete(taskId);
    if (result.error) mainLog.record("vendor:spawn", `failed command=${file} ${faultDetail(result.error, 1)}`);
    else if (result.timedOut) mainLog.record("vendor:spawn", `timed out command=${file}`);
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  });
}

function cancelExternalRuntimeProcess(taskId: string): boolean {
  const child = externalRuntimeProcesses.get(taskId);
  if (!child) return false;
  externalRuntimeProcesses.delete(taskId);
  // One stop for both platforms: the group on POSIX, taskkill /T /F on Windows.
  stopProcessGroup(child);
  return true;
}

function requireSessionCwd(value?: string | null): string {
  const cwd = resolveOrBaseSessionCwd(value, app.getPath("userData"));
  if (!cwd) throw new Error("This chat has no execution folder. Link a folder before running it.");
  return cwd;
}

function packagedBuildChannel() {
  if (!app.isPackaged) return "development";
  const files = [
    path.join(process.resourcesPath, WORKHORSE_BUILD_MARKER),
    path.join(path.dirname(process.execPath), "resources", WORKHORSE_BUILD_MARKER),
  ];
  for (const file of files) {
    try {
      return parseWorkhorseBuildChannel(fs.readFileSync(file, "utf8"));
    } catch {
      /* try the next packaged marker location */
    }
  }
  // Releases before the marker shipped are production builds. Defaulting to
  // release preserves their existing user data and Safe Storage item.
  return "release";
}

// Development shells and ad-hoc packages must never request Keychain access.
// The name keeps their other app data separate, while memory-only credentials
// make agent-driven tests independent of each local build's code requirement.
const runtimeIdentity = workhorseRuntimeIdentity(
  app.isPackaged,
  installedWorkhorseBuildChannel(packagedBuildChannel(), process.execPath),
);
app.setName(runtimeIdentity.name);
const devCaptureDir = process.platform === "win32" && isInstalledDevExe() &&
  runtimeIdentity.install === "development" && process.env.WORKHORSE_QUIET === "1"
  ? process.env.WORKHORSE_DEV_CAPTURE_DIR : undefined;
delete process.env.WORKHORSE_DEV_CAPTURE_DIR;
let recording: ReturnType<typeof devRecording> | undefined;
const windowsAppUserModelId =
  runtimeIdentity.userDataDirectory === WORKHORSE_DEV_USER_DATA_DIR ? WORKHORSE_DEV_APP_ID : WORKHORSE_APP_ID;
if (process.platform === "win32") app.setAppUserModelId(windowsAppUserModelId);

function useVolatileCredentials() {
  return runtimeIdentity.volatileCredentials || workhorseVolatileCredentials();
}

setWorkhorseKeychainBlocked(useVolatileCredentials());

function pinUserData() {
  const isolated = workhorseUserDataOverride();
  const dest = isolated ? path.resolve(isolated) : path.join(app.getPath("appData"), runtimeIdentity.userDataDirectory);
  try {
    fs.mkdirSync(dest, { recursive: true });
    app.setPath("userData", dest);
  } catch {
    /* keep Electron default */
  }
}
pinUserData();

const isMcpHelper = Boolean(process.env.ELECTRON_RUN_AS_NODE);

/*
 * The stall recorder runs on every launch now, not only when someone remembers
 * a flag. `userData/perf` had never once existed on the live desk: the gate was
 * an environment variable and a command-line switch, and a person opening the
 * app from Finder sets neither, so the instrument built to explain felt jank had
 * measured nothing at all. The flag now moves the threshold (250ms by default,
 * 80ms when hunting) rather than deciding whether to look. The helper process
 * stays out — one writer per file.
 */
if (!isMcpHelper) startPerfHeartbeat(app.getPath("userData"), { thresholdMs: stallThresholdMs() });

/**
 * The desk died during an audit and left nothing to read: no crash report, no
 * main-process log, no way to tell a wedged save from a killed process. This is
 * that log. The helper process writes nothing — one writer keeps rotation from
 * racing itself.
 */
const mainLog = isMcpHelper ? nullMainLog() : openMainLog(app.getPath("userData"));

// The heartbeat measures delayed ticks. With tracing enabled, record the
// synchronous work between ticks separately. Only static labels belong here.
const traceSync = !isMcpHelper && perfTraceEnabled()
  ? (name: string, ms: number) => {
      if (ms < 5 && !name.startsWith("boot:")) return;
      mainLog.record("perf:sync", `step=${name} ms=${ms.toFixed(1)} uptime=${Math.round(process.uptime() * 1000)}`);
    }
  : undefined;

if (traceSync && runtimeIdentity.install === "development" && isInstalledDevExe() &&
    process.env.WORKHORSE_SAMPLE_STARTUP === "1") {
  void sampleStartup(import.meta.url, message => mainLog.record("perf:startup", message));
}
delete process.env.WORKHORSE_SAMPLE_STARTUP;

// Chromium otherwise rounds the renderer's heap to coarse buckets. Limit
// precision to the opt-in background test window on the installed Dev app.
if (traceSync && devCaptureDir) app.commandLine.appendSwitch("enable-precise-memory-info");

function bootStep<T>(name: string, run: () => T): T {
  if (!traceSync) return run();
  const start = performance.now();
  try { return run(); }
  finally { traceSync("boot:" + name, performance.now() - start); }
}

/*
 * Keep the operating system's own crash record.
 *
 * `uploadToServer: false` is the whole point: nothing leaves the machine, and
 * macOS writes a DiagnosticReports entry for a native crash the way it does for
 * every other app. A JavaScript throw reaches the handlers below; a segfault in
 * the renderer or in a native module reaches neither, and that was the shape of
 * the death this log was built after.
 */
if (!isMcpHelper) {
  try {
    crashReporter.start({ uploadToServer: false });
  } catch {
    /* a desk that cannot register a crash handler still has to run */
  }
}

/**
 * The one line worth having when a launch goes wrong.
 *
 * Everything here is a timing, a count, a size or an identifier. The resolved
 * PATH is in because "the vendor binary is not there" and "the vendor binary is
 * not on the PATH this process inherited" look identical from the outside and
 * are fixed differently — a Finder launch and a terminal launch do not get the
 * same PATH, and that has cost real hours. Never content, never titles, never a
 * person's project paths.
 */
function bootDetail(): string {
  const stateFile = path.join(app.getPath("userData"), "workhorse-state.json");
  let stateBytes = 0;
  try {
    stateBytes = fs.statSync(stateFile).size;
  } catch {
    /* first launch */
  }
  const worktrees = measureWorktreeStore(path.join(app.getPath("userData"), "worktrees"));
  return [
    `version=${APP_VERSION}`,
    `platform=${process.platform}`,
    `pid=${process.pid}`,
    `electron=${process.versions.electron ?? "none"}`,
    `userData=${app.getPath("userData")}`,
    `state_bytes=${stateBytes}`,
    `worktrees=${worktrees.trees}`,
    memoryDetail(),
    `path=${process.env.PATH ?? ""}`,
  ].join(" ");
}

mainLog.record("startup", isMcpHelper ? `version=${APP_VERSION} pid=${process.pid} role=mcp-helper` : bootDetail());

try {
  app.commandLine.appendSwitch("disk-cache-size", String(64 * 1024 * 1024));
  if (process.platform === "darwin" && isWorkhorseKeychainBlocked()) {
    app.commandLine.appendSwitch("use-mock-keychain");
  }
  // Unpackaged only. A dev run sets WORKHORSE_DEBUG_PORT to drive this desk
  // over CDP. A packaged build and the MCP helper never open the port.
  const debugPort = !isMcpHelper && !app.isPackaged ? process.env.WORKHORSE_DEBUG_PORT?.trim() ?? "" : "";
  if (/^\d{2,5}$/.test(debugPort)) {
    app.commandLine.appendSwitch("remote-debugging-port", debugPort);
    app.commandLine.appendSwitch("remote-allow-origins", "*");
  }
} catch {
  /* Chromium may already have taken its switches */
}

// Custom schemes must be registered before the ready event.
protocol.registerSchemesAsPrivileged([
  {
    scheme: "workhorse-media",
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

const isPrimaryInstance = isMcpHelper || app.requestSingleInstanceLock();
if (!isPrimaryInstance) {
  mainLog.record("shutdown", "reason=second-instance");
  app.quit();
} else if (!isMcpHelper) {
  void warmWindowsPersistedPath();
  app.on("second-instance", () => {
    const win = liveDeskWindow() ?? BrowserWindow.getAllWindows()[0];
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
}

/*
 * A desk that dies without stopping its vendors leaves their process groups
 * running, and nothing has ever gone looking for them: 28 shell spinners once
 * outlived their worker by 71 minutes, through the worker's end, through the
 * interrupt marking at the next launch, through a quit. Every launch writes
 * its group down; this is where the next boot collects the ones nobody closed.
 *
 * After the lock, for the same reason hygiene is: a second launch must not
 * reach in and kill the running desk's vendors.
 */
if (isPrimaryInstance && !isMcpHelper) {
  try {
    const procs = configureProcRegistry(app.getPath("userData"));
    for (const decision of reapOrphanProcessGroups(procs)) {
      mainLog.record(decision.action === "reaped" ? "proc:reaped" : "proc:kept", procReapDetail(decision));
    }
  } catch (error) {
    mainLog.record("proc:kept", `reap failed ${faultDetail(error, 1)}`);
  }
}

/*
 * Hygiene deletes files out of the same folder a running desk saves into, so it
 * may only run once this process owns the lock. Sweeping first meant a second
 * launch could reach in and delete the first desk's in-flight replacement file
 * — the one standing in for the live state while a save was mid-rename.
 */
if (isPrimaryInstance && !isMcpHelper) {
  try {
    const swept = bootStep("cache", () => sweepStaleUserData(app.getPath("userData"), {
      appVersion: APP_VERSION,
      tmpDir: os.tmpdir(),
    }));
    if (swept.removed.length) {
      console.info(`Cleared leftover desk cache (${swept.removed.join(", ")}).`);
      mainLog.record("hygiene", `removed=${swept.removed.length} bytes=${swept.bytes}`);
    }
  } catch {
    /* Chromium cache may already be open */
  }
}

function appIconPath() {
  const root = app.isPackaged ? process.resourcesPath : app.getAppPath();
  const name =
    process.platform === "darwin"
      ? "go7-workhorse.icns"
      : process.platform === "linux"
        ? "go7-workhorse-clean.png"
        : "go7-workhorse.ico";
  return path.join(root, "assets", "app-icons", name);
}

function setDockIcon() {
  if (process.platform !== "darwin" || !app.dock) return;
  const icon = appIconPath();
  if (!fs.existsSync(icon)) return;
  try {
    const image = nativeImage.createFromPath(icon);
    if (image.isEmpty()) return;
    app.dock.setIcon(image);
  } catch (error) {
    console.warn("Workhorse could not set its Dock icon", error);
  }
}

type Persistable = Record<string, unknown>;

function statePath() {
  return path.join(app.getPath("userData"), "workhorse-state.json");
}

function fileInstancesPath() {
  return path.join(app.getPath("userData"), "file-instances.json");
}

/** The review's baselines, written once for a burst of agent writes and once more at quit. */
const fileInstanceWrites = createDebouncedWrite(() => writeStringMapFile(fileInstancesPath(), fileInstances), 2_000);

let credentials: CredentialStore | null = null;
let jobEngine: DurableJobEngine | null = null;
let learningCloser: { pause: () => void; close: () => void } | null = null;
function credentialStore(): CredentialStore {
  credentials ??= new CredentialStore(
    path.join(app.getPath("userData"), "credentials.json"),
    safeStorage,
    useVolatileCredentials(),
  );
  return credentials;
}

/**
 * Teach the Claude modules where Workhorse's own token lives. It stays in the
 * vault: detection reads it there and the Claude launch spec puts it on its own
 * env. It never goes on `process.env`, which every vendor child inherits — that
 * is how a Codex, Cursor or Grok chat came to be able to print the user's
 * Claude login, along with every MCP server and shell those agents started.
 */
function useStoredClaudeToken(): void {
  setStoredClaudeTokenReader(() => credentialStore().get(CLAUDE_TOKEN_ID) ?? null);
  // The Link helper loads this file too, and has no card to show. The note is
  // the desk's, so only the desk keeps it.
  if (isMcpHelper) return;
  // A refused login is worth remembering across restarts: without this the
  // card reads On again on every start, and the person is told nothing until a
  // chat fails. The file holds a hash of the refused token, never the token.
  const file = path.join(app.getPath("userData"), "claude-login-refusal.json");
  setClaudeRefusalStore({
    read: () => {
      try {
        return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
      } catch {
        return null;
      }
    },
    write: (text) => {
      try {
        if (!text) {
          fs.rmSync(file, { force: true });
          return;
        }
        // Written whole, then moved into place: a reader must never meet half
        // a note, and the desk is not the only process under this userData.
        const scratch = `${file}.${process.pid}.tmp`;
        fs.writeFileSync(scratch, text);
        fs.renameSync(scratch, file);
      } catch {
        /* the desk still knows within this run */
      }
    },
  });
}

function folderAccessIo() {
  return {
    userData: app.getPath("userData"),
    startAccessing: (bookmark: string) => {
      try {
        return Boolean(app.startAccessingSecurityScopedResource(bookmark));
      } catch {
        return false;
      }
    },
  };
}

function claimLinkedFolders(state?: Persistable): void {
  if (process.platform !== "darwin") return;
  const io = folderAccessIo();
  const remembered = loadFolderBookmarks(io);
  const fromState = bookmarksFromProjects(state);
  claimFolderBookmarks(mergeFolderBookmarks(remembered, fromState), io.startAccessing);
}

function pickLinkedFolder(title: string, buttonLabel: string, extra: Array<"createDirectory"> = []) {
  return dialog
    .showOpenDialog({
      title,
      buttonLabel,
      properties: ["openDirectory", ...extra],
      securityScopedBookmarks: process.platform === "darwin",
    })
    .then((result) => {
      if (result.canceled || !result.filePaths[0]) return null;
      const folderPath = result.filePaths[0];
      const bookmark = result.bookmarks?.[0];
      rememberFolderBookmark(folderPath, bookmark, folderAccessIo());
      if (bookmark) {
        try {
          app.startAccessingSecurityScopedResource(bookmark);
        } catch {
          /* picker grant is still valid for this session */
        }
      }
      return bookmark ? { path: folderPath, bookmark } : { path: folderPath };
    });
}

/**
 * What the read found, not just what it returned.
 *
 * `readVersionedState` already knows whether the live file answered, whether a
 * backup stood in for it, or whether nothing parsed at all — and the last case
 * is the dangerous one, because it reports `recovered: false` while handing
 * back an empty desk. Dropping that on the way out left the load handler unable
 * to tell an empty desk from a desk it failed to read, and it pruned worktrees
 * on the strength of the difference.
 */
type StateLoad = {
  state: Persistable;
  /** The file that actually parsed, or null when every candidate failed. */
  source: string | null;
  /** True when a backup stood in for the live file. */
  recovered: boolean;
  /** True only when the live state file itself parsed. */
  primary: boolean;
};

function readState(): Persistable {
  return readStateWithSource().state;
}

let liveSettings: Settings = normalizeSettings({});
let liveSettingsLoaded = false;

/** The desk the last save folded onto. Idle chats stay these objects, so a later hot tick does not clone them. */
let residentDesk: Persistable | null = null;
const hotDeskMemory: HotDeskMemory = createHotDeskMemory();

function currentDeskState(): Persistable {
  if (!residentDesk) {
    residentDesk = readState();
    if (!liveSettingsLoaded) {
      liveSettings = normalizeSettings(residentDesk.settings);
      liveSettingsLoaded = true;
    }
  }
  return residentDesk;
}

function currentSettings(): Settings {
  if (!liveSettingsLoaded) {
    liveSettings = normalizeSettings(currentDeskState().settings);
    liveSettingsLoaded = true;
  }
  return liveSettings;
}

/** Cursor mcp.json rows, with placeholders turned into real paths, for agents that do not expand them. */
function withCursorMcpHandoff<T extends { cwd: string; mcpServers?: McpServerConfig[] }>(
  vendor: HandoffVendor,
  input: T,
): T & { suppressCursorMcpImport: boolean } {
  const claimed = currentSettings().mcpServers.map((server) => server.name);
  return applyCursorMcpHandoff(vendor, input, claimed);
}

function readStateWithSource(): StateLoad {
  setPerfCause("state:read");
  try {
    return readStateInner();
  } finally {
    clearPerfCause();
  }
}

function readStateInner(): StateLoad {
  const result = readVersionedState(statePath());
  // Before anything below writes: a newer Workhorse's state is never written over.
  for (const kept of setAsideNewerState(result)) mainLog.record("state:read", `kept newer state aside as ${path.basename(kept)}`);
  const { state } = result;
  const origin = { source: result.source, recovered: result.recovered, primary: result.source === statePath() };
  if (!origin.primary) {
    mainLog.record(
      "state:read",
      origin.source ? `recovered from ${path.basename(origin.source)}` : "no candidate parsed; empty desk in memory",
    );
  }
  let migrated: Persistable = state;
  try {
    const protectedState = offloadStateAttachments(
      protectStateCredentials(state, credentialStore()),
      app.getPath("userData"),
    );
    /*
     * `sameJsonValue`, not two `JSON.stringify` calls. The old compare
     * serialised the whole desk twice to decide whether anything needed
     * writing — 155 ms on the live 46 MB file, on the main process, before
     * first paint, and the answer is almost always "nothing did". The walk
     * stops at the first difference and allocates nothing, so the launch that
     * has no work to do pays a traversal instead of two 46 MB strings, and the
     * launch that does have work pays a few nodes.
     */
    if (result.recovered || !sameJsonValue(protectedState, state)) {
      /*
       * A recovery write must not rotate. Rotation copies the live file onto
       * `.bak` — and on a recovery the live file is the torn one we just
       * refused to read, so the good snapshot is demoted a rung. Two bad
       * launches in a row walked it off the end of `.bak.2` and the desk was
       * gone. Keep the backups exactly as they are and flush the repair,
       * because a repair that does not survive the next power cut is not one.
       */
      writeVersionedState(
        statePath(),
        protectedState,
        (snapshot) =>
          offloadStateAttachments(protectStateCredentials(snapshot, credentialStore()), app.getPath("userData")),
        result.recovered ? { rotateBackups: false, fsync: true } : {},
      );
    }
    // Hand back the offloaded copy, not the one we read. Returning the original
    // left the window holding every picture it had just written to disk, so the
    // relief only arrived on the next launch — which is the launch after the
    // one where someone ran out of memory.
    migrated = protectedState;
  } catch (error) {
    // The credential vault may be unavailable while the OS is locked. Keep the
    // recovered state in memory, but never persist a plaintext replacement.
    console.warn("state protect/offload skipped", error);
  }
  const hydrated = hydrateStateCredentials(migrated, credentialStore());
  const detected = useVolatileCredentials()
    ? hydrateDetectedCustomCredentials(hydrated, detectCustomLogin())
    : hydrated;
  const ready = fillEmptyCustomBotKeys(detected);
  claimLinkedFolders(ready);
  const drafts = readComposerDraftFile(statePath()) as Record<string, ComposerDraftSnap>;
  if (Array.isArray(ready.sessions) && Object.keys(drafts).length > 0) {
    return { ...origin, state: { ...ready, sessions: applyComposerDrafts(ready.sessions, drafts) } };
  }
  return { ...origin, state: ready };
}

function readMediaSrc(href: string, cwd?: string, vendorSessionId?: string): string | null {
  const src = displaySrcForHref(href, { cwd, vendorSessionId });
  return src || null;
}

function handleMediaProtocol(request: Request): Promise<Response> | Response {
  const file = resolveMediaProtocolFile(request.url);
  if (!file) return new Response(null, { status: 404 });
  let size = 0;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return new Response(null, { status: 404 });
    size = stat.size;
  } catch {
    return new Response(null, { status: 404 });
  }
  const headers = {
    "Accept-Ranges": "bytes",
    "Content-Type": mediaContentType(file),
  };
  if (request.method === "HEAD") {
    return new Response(null, {
      status: 200,
      headers: {
        ...headers,
        "Content-Length": String(size),
      },
    });
  }
  const range = request.headers.get("range");
  if (range) {
    const parsed = mediaByteRange(range, size);
    if (parsed === "bad") {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    if (parsed) {
      const stream = fs.createReadStream(file, { start: parsed.start, end: parsed.end });
      return new Response(Readable.toWeb(stream) as ReadableStream, {
        status: 206,
        headers: {
          ...headers,
          "Content-Length": String(parsed.end - parsed.start + 1),
          "Content-Range": `bytes ${parsed.start}-${parsed.end}/${size}`,
        },
      });
    }
  }
  try {
    const stream = fs.createReadStream(file);
    return new Response(Readable.toWeb(stream) as ReadableStream, {
      status: 200,
      headers: {
        ...headers,
        "Content-Length": String(size),
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

let lastStateBackupAt = 0;
/*
 * The flush keeps its own clock now that rotation runs on a slower one.
 *
 * Rotation used to be what forced the periodic fsync, so stretching the backup
 * cadence from one minute to ten would have quietly stretched the durability
 * window with it — a disk-traffic saving paid for out of somebody else's
 * unflushed work. The two decisions are separate: backups every ten minutes,
 * bytes on the platter every minute, exactly as before.
 */
let lastStateFsyncAt = 0;

/*
 * Saves are serialized and coalesced: one write in flight, and while it runs
 * only the newest snapshot waits. An older snapshot's rename can never land
 * after a newer one, and a burst of saves cannot pile whole desks up in memory
 * (see `createSaveQueue`). The handler returns without holding the IPC.
 */
const stateSaves = createSaveQueue<Persistable>((state) => writeState(state), {
  // An empty snapshot never takes a richer one's place in the queue, for the
  // reason writeState refuses to put one on disk over a richer file.
  supersedes: (next, waiting) => !(emptySnapshot(next) && !emptySnapshot(waiting)),
});

/** No chats and no usage: the shape of a renderer that has not loaded yet. */
function emptySnapshot(state: Persistable): boolean {
  const sessions = Array.isArray(state.sessions) ? state.sessions.length : 0;
  const usage = Array.isArray(state.usage) ? state.usage.length : 0;
  return sessions === 0 && usage === 0;
}

/*
 * Hot saves skip fsync on purpose — flushing a 46MB file sixty times a minute
 * would stall the window, and the whole reason the save moved off the main
 * thread was to stop doing that. The cost of skipping is a window, up to the
 * OS flush interval, where the rename is durable and the bytes are not.
 *
 * Three things close that window without paying for it every save:
 *
 *  - the rotate save, at most once a minute, still flushes;
 *  - growth flushes. A desk that has put on `STATE_FSYNC_GROWTH_BYTES` since
 *    the last flush is holding that much new work in the window, so it pays
 *    once. A desk that is merely being rewritten at the same size pays nothing;
 *  - quit flushes, because there is no next save to catch it.
 *
 * The rotation itself now flushes the live file before copying it to `.bak`,
 * so an unflushed write can never become the backup either.
 */
const STATE_FSYNC_GROWTH_BYTES = 4 * 1024 * 1024;
let stateBytesAtLastFsync = 0;

function stateFileSize(file: string): number {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

/** True when the file now holds this snapshot; false when the save was refused or failed. */
async function writeState(state: Persistable): Promise<boolean> {
  try {
    /*
     * The tag covers the dirty-chat stringify — the stretch that holds the
     * loop. It clears before the chunked write. A tag left set across that
     * write's awaits blamed the save for every unrelated stall in the window.
     * The microtask clear stays so the tag is gone at the first await.
     */
    setPerfCause("state:save");
    fs.mkdirSync(path.dirname(statePath()), { recursive: true });
    const file = statePath();
    // Never clobber a richer file with an empty snapshot.
    if (emptySnapshot(state) && fs.existsSync(file)) {
      try {
        const previous = JSON.parse(fs.readFileSync(file, "utf8")) as Persistable;
        const prevSessions = Array.isArray(previous.sessions) ? previous.sessions.length : 0;
        const prevUsage = Array.isArray(previous.usage) ? previous.usage.length : 0;
        if (prevSessions > 0 || prevUsage > 0) {
          console.error("workhorse refused to overwrite saved chats with an empty state");
          mainLog.record("state:save", `refused empty overwrite prev_sessions=${prevSessions} prev_usage=${prevUsage}`);
          return false;
        }
      } catch {
        // existing file unreadable — write through
      }
    }
    const now = Date.now();
    const sizeBefore = stateFileSize(file);
    // The size the trace carries. It is the file going in, not the payload
    // going out — free to read, and within a save's own growth of the truth. A
    // gap and a cause say the save held the loop; the size is what tells you
    // whether it held it because the desk is big or because something else went
    // wrong, which is the difference between a fix and a guess.
    setPerfCause("state:save", sizeBefore);
    /*
     * Rotation on its own, slower clock. Copying the whole live file every
     * minute was 60 copies an hour of a 46 MB file — 2.7 GB of writes an hour
     * to hold three snapshots minutes apart. Ten minutes keeps the same three
     * generations for a tenth of the traffic; the flush below still runs every
     * minute, so nothing about durability moves.
     */
    const rotateBackups = dueByInterval(lastStateBackupAt, now, STATE_BACKUP_INTERVAL_MS);
    const dueForFlush = dueByInterval(lastStateFsyncAt, now, STATE_FSYNC_INTERVAL_MS);
    const grew = sizeBefore - stateBytesAtLastFsync >= STATE_FSYNC_GROWTH_BYTES;
    const fsync = rotateBackups || dueForFlush || grew;
    const userData = app.getPath("userData");
    const prepared = prepareDeskSaveText(migrateState(state), hotDeskMemory, {
      protectSecrets: (snapshot) => protectStateCredentialsForSave(snapshot, credentialStore()),
      offloadFull: (snapshot) => offloadStateTranscripts(offloadStateAttachments(snapshot, userData), userData),
      offloadOne: (session, snapshot) => {
        const wrapped = offloadStateTranscripts(
          offloadStateAttachments({ sessions: [session], settings: snapshot.settings }, userData),
          userData,
        );
        return Array.isArray(wrapped.sessions) ? wrapped.sessions[0] ?? session : session;
      },
    });
    // The idle chats in this object are the ones the next hot tick will skip.
    // A newer save can only arrive after the await below, so this assignment
    // cannot clobber a fold that already happened.
    if (residentDesk === state) residentDesk = prepared.state;
    clearPerfCause();
    queueMicrotask(clearPerfCause);
    const pending = writeVersionedStateAsync(file, prepared.state, (snapshot) => snapshot, {
      rotateBackups,
      fsync,
      parts: prepared.parts,
    });
    await pending;
    // The tail is save work too — the bookmark walk and jobEngine.sync run on
    // the loop over every session. Untagged, a stall here reads "unknown" and
    // the instrument grows a blind spot exactly where it used to over-blame.
    setPerfCause("state:save", sizeBefore);
    if (rotateBackups) lastStateBackupAt = now;
    if (fsync) {
      lastStateFsyncAt = now;
      stateBytesAtLastFsync = stateFileSize(file);
      if (grew) mainLog.record("state:save", `flushed on growth bytes=${stateBytesAtLastFsync}`);
    }
    const io = folderAccessIo();
    for (const [folder, bookmark] of Object.entries(bookmarksFromProjects(state))) {
      rememberFolderBookmark(folder, bookmark, io);
    }
    jobEngine?.sync(state.sessions);
    return true;
  } catch (error) {
    console.error("workhorse state save failed", error);
    mainLog.record("state:save", `failed ${faultDetail(error)}`);
    return false;
  } finally {
    clearPerfCause();
  }
}

/**
 * How long the sweeps wait after the desk has loaded.
 *
 * The prune used to run inside `state:load`, between the read and the reply, so
 * every `git` call it made was a call the window waited on before it could
 * paint. Nothing about it needs to happen then. Half a minute puts it well clear
 * of the first frames and still well inside a session anybody would call short.
 */
const HOUSEKEEPING_DELAY_MS = 30_000;
const deskJobEntry = app.isPackaged
  ? path.join(process.resourcesPath, "app.asar.unpacked", "dist-electron", "desk-jobs.mjs")
  : path.join(__dirname, "desk-jobs.mjs");
const meterEntry = path.join(path.dirname(deskJobEntry), "meter-job.mjs");
const cursorMeter = coalesceReads(() => runDeskJob(meterEntry, { type: "cursorPlan" }));
const claudeMeter = coalesceReads(() => runDeskJob(meterEntry, { type: "claudePlan" }));
const sweepGuard = new SweepGuard();
const skillReads = coalesceReads(folders => runDeskJob(deskJobEntry, {
  type: "skills", folders, home: os.homedir(), shipped: resolveShippedWorkhorseSkills(),
}));
let selectionQueue: Promise<unknown> = Promise.resolve();
let housekeepingScheduled = false;

/**
 * The chats the desk last saved, for the sweep.
 *
 * The sweep runs half a minute after load. A worker a mission picks up in that
 * half minute is running in the saved chats and still finished in the
 * load-time list, so the sweep judges each folder by the newer of the two.
 * Only a save that was written counts.
 */
let latestSavedSessions: readonly unknown[] | null = null;

/** What the last sweep found. Settings reads this; it never walks the folders itself. */
let lastSweep: WorktreeSweepReport | null = null;

/**
 * The slow, destructive half of launch, off the path a person is watching.
 *
 * Two sweeps run here. The worktree prune, which the `state:load` guard has
 * already agreed is safe to run at all, and the aged hand-named state backups —
 * files that can be hundreds of megabytes and are being judged on a month of
 * age, which is not a question that needs answering before somebody sees their
 * chats.
 */
function scheduleHousekeeping(sessions: readonly unknown[]) {
  if (housekeepingScheduled) return;
  housekeepingScheduled = true;
  const timer = setTimeout(() => {
    void runHousekeeping(latestSavedSessions ?? sessions)
      .catch(error => mainLog.record("housekeeping", `deferred ${faultDetail(error)}`));
    // Sidecars an earlier build bloated by retiring the same worker on every
    // save. Bounded, yielded between files, and logged only when it did work.
    void repairRetiredSidecars(sessions, app.getPath("userData"))
      .then((repair) => {
        if (repair.files === 0) return;
        mainLog.record(
          "transcripts:repair",
          `files=${repair.files} rows_dropped=${repair.rowsDropped} mb_before=${(repair.bytesBefore / 1048576).toFixed(1)} mb_after=${(repair.bytesAfter / 1048576).toFixed(1)}`,
        );
      })
      .catch((error) => mainLog.record("transcripts:repair", `failed ${faultDetail(error)}`));
  }, HOUSEKEEPING_DELAY_MS);
  timer.unref?.();
}

async function runHousekeeping(sessions: readonly unknown[]) {
  const userData = app.getPath("userData");
  if (quitDrained || process.env.WORKHORSE_DEFER_SWEEP === "1") return;
  // Never send credentials or transcripts to the maintenance worker. A more
  // recent in-memory desk can only add guards, not authorize a removal.
  const current = Array.isArray(residentDesk?.sessions) ? residentDesk.sessions : [];
  const keep = [...new Set([...worktreeKeepSet(sessions), ...worktreeKeepSet(current)])];
  const resumable = [...new Set([...worktreeResumableSet(sessions), ...worktreeResumableSet(current)])];
  if (!keep.length) return;
  const result = await sweepGuard.start(stop => runDeskJob(deskJobEntry, {
    type: "maintenance", userData, keep, resumable, stop,
  }));
  if (!result) return;
  const { before, after, pruned, backups } = result;
  if (result.cancelled) mainLog.record("housekeeping", "cancelled during desk activity");
  mainLog.record(
    "prune:run",
    `sessions=${sessions.length} keep=${keep.length} trees_before=${before.trees} removed=${pruned.removed.length} kept=${pruned.kept.length} trees_after=${after.trees} over_ceiling=${after.overTrees}`,
  );
  // One line per folder that went, beside the line per folder that stayed. A
  // removal is the only thing this sweep does that a person cannot undo, so it
  // is the one thing the log may not summarise.
  const rescuedRefs = new Map(pruned.rescued.map((row) => [row.name, row.ref]));
  for (const name of pruned.removed) {
    const ref = rescuedRefs.get(name);
    if (ref) mainLog.record("prune:rescued", `${name}: its work is kept at ${ref}`);
    else mainLog.record("prune:removed", `${name}: clean and holding nothing unsaved`);
  }
  for (const held of pruned.kept) {
    console.info(`Kept the worktree for ${held.name}: ${held.reason}.`);
    mainLog.record("prune:kept", `${held.name}: ${held.reason}`);
  }
  lastSweep = {
    at: Date.now(),
    trees: after.trees,
    maxTrees: WORKTREE_MAX_TREES,
    overTrees: after.overTrees,
    removed: pruned.removed.length,
    rescued: pruned.rescued.length,
    held: pruned.kept.map(({ name, reason }) => ({ name, reason })),
  };

  if (backups.removed.length) {
    mainLog.record("hygiene", `aged state backups removed=${backups.removed.length} bytes=${backups.bytes}`);
  }
}

/** The desk's own page on disk. The only file: URL a desk window may show or be trusted from. */
const DESK_INDEX_FILE = path.join(__dirname, "../dist/index.html");

function isDeskAppUrl(url: string): boolean {
  return isDeskPage(url, process.env.VITE_DEV_SERVER_URL, DESK_INDEX_FILE);
}

// Every window, the Workshop breakout included, and any added later.
app.on("web-contents-created", (_event, contents) => {
  guardNavigation(contents, isDeskAppUrl, (url) => void shell.openExternal(url));
});

/*
 * The one window that holds the desk's state. The Workshop breakout loads the
 * same page, and "the first window" or "every window" used to include it: it
 * ran a second store of its own, saved a stale copy of the whole desk over the
 * live one, and queued and sent the same scheduled job the desk did. Desk
 * traffic goes to this window, and desk-state writes are taken only from it.
 */
let deskWindow: BrowserWindow | null = null;

function liveDeskWindow(): BrowserWindow | null {
  return deskWindow && !deskWindow.isDestroyed() && !deskWindow.webContents.isDestroyed() ? deskWindow : null;
}

/** True when a desk-state write came from the desk window, not the breakout or anything else. */
function fromDesk(event: Electron.IpcMainInvokeEvent): boolean {
  const desk = liveDeskWindow();
  return Boolean(desk && event.sender === desk.webContents);
}

function isInstalledDevExe(): boolean {
  return path.win32.basename(path.win32.dirname(process.execPath)) === "Go7 Workhorse Dev";
}

let systemSuspended = false;

function syncPerfBackgrounded(): void {
  setPerfBackgrounded(
    systemSuspended ||
      !deskWindow ||
      deskWindow.isDestroyed() ||
      !deskWindow.isVisible() ||
      deskWindow.isMinimized() ||
      !deskWindow.isFocused(),
  );
}

let archiveScheduled = false;
function scheduleWorkerArchive() {
  if (archiveScheduled) return;
  archiveScheduled = true;
  const timer = setTimeout(() => {
    void bootStep("archive", () => archiveWorkhorseWorkerThreads())
      .then((result) => {
        if (result.archived > 0) console.info(`Archived ${result.archived} Workhorse Codex worker logs.`);
      })
      .catch((error) => console.warn("Workhorse Codex worker cleanup failed", error));
  }, 10_000);
  timer.unref();
  disposeAtQuit("worker-archive", () => clearTimeout(timer));
}

function createWindow() {
  const dark = nativeTheme.shouldUseDarkColors;
  const development = isInstalledDevExe();

  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: dark ? "#1d1d1f" : "#f5f5f7",
    icon: appIconPath(),
    title: development ? "Workhorse DEV" : "Workhorse",
    show: false,
    frame: false,
    autoHideMenuBar: true,
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: dark ? "#1d1d1f" : "#f5f5f7",
      symbolColor: dark ? "#f5f5f7" : "#1d1d1f",
      height: 48,
    },
    webPreferences: {
      preload: path.join(__dirname, "preload.mjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  installDeskMediaPermissions(win.webContents.session, isDeskAppUrl);
  win.setMenu(null);
  win.on("page-title-updated", (event) => {
    event.preventDefault();
  });
  win.once("ready-to-show", () => {
    if (devCaptureDir) win.minimize();
    else if (development && process.env.WORKHORSE_QUIET === "1") win.showInactive();
    else win.show();
    syncPerfBackgrounded();
    traceSync?.("boot:ready-to-show", 0);
    // Listing old worker threads starts a vendor CLI. Keep it off the path
    // to the first usable chat, and skip it entirely for short launches.
    scheduleWorkerArchive();
  });
  if (development && runtimeIdentity.install === "development") {
    const session = devRecording(win, devCaptureDir);
    recording = session;
    win.on("focus", session.end);
    win.on("restore", session.end);
    win.once("closed", session.end);
  }
  win.on("focus", syncPerfBackgrounded);
  win.on("blur", syncPerfBackgrounded);
  win.on("show", syncPerfBackgrounded);
  win.on("hide", syncPerfBackgrounded);
  // Keep native visibility independent of focus and any temporary capture.
  const tellRendererVisibility = () => {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return;
    win.webContents.send("desk:hidden", win.isMinimized() || !win.isVisible());
  };
  win.webContents.on("did-finish-load", tellRendererVisibility);
  win.on("minimize", tellRendererVisibility);
  win.on("restore", tellRendererVisibility);
  win.on("show", tellRendererVisibility);
  win.on("hide", tellRendererVisibility);
  win.on("minimize", syncPerfBackgrounded);
  win.on("restore", syncPerfBackgrounded);

  /*
   * A renderer or a helper dying takes the desk's surface with it and leaves
   * nothing behind — no throw reaches this process, so neither handler below
   * fires. These two lines are the only record that it happened, and the reason
   * plus the exit code is what separates "killed for memory" from "crashed".
   */
  win.webContents.on("render-process-gone", (_event, details) => {
    mainLog.record("render-process-gone", `reason=${details.reason} exit_code=${details.exitCode ?? "none"}`);
  });
  win.on("closed", () => {
    if (deskWindow === win) deskWindow = null;
    syncPerfBackgrounded();
    mainLog.record("window", "destroyed");
  });
  deskWindow = win;
  mainLog.record("window", `created id=${win.id}`);

  const openInspect = process.env.WORKHORSE_OPEN_INSPECT === "1";
  if (process.env.VITE_DEV_SERVER_URL) {
    const devUrl = new URL(process.env.VITE_DEV_SERVER_URL);
    if (openInspect) devUrl.hash = "inspect";
    win.loadURL(devUrl.toString());
  } else {
    if (openInspect) win.loadFile(DESK_INDEX_FILE, { hash: "inspect" });
    else win.loadFile(DESK_INDEX_FILE);
  }
  return win;
}

const grokHost = new GrokSessionHost();
const codexHost = new CodexSessionHost();
const terminalHost = new TerminalHost();
let lastRuntimeSaveAt = 0;
/*
 * Chat-owned background browser (Playwright/Chromium under userData).
 * Piper Chrome grant: setChromeAccess("granted") for this chat.
 * setChromeAlways(true) allows every chat and survives a restart. Decline → headless.
 * Wren mic + Dexter Computer seat hook into the same quit list / preload
 * surface nearby — do not invent a Settings tab for any of these.
 */
const backgroundBrowserHost = new BackgroundBrowserHost({
  userData: app.getPath("userData"),
  grantedChromeLauncher: createGrantedChromeLauncher({
    resolveRealProfile: () => defaultRealChromeProfile(process.platform, app.getPath("home")),
  }),
});

/*
 * Quit used to name three hosts and miss three. Claude, Cursor and the custom
 * bots are built inside the IPC scope below, so `before-quit` could not see
 * them: their CLIs got no orderly shutdown, only whatever the registry sweep
 * caught afterwards. A host that wants to be closed at quit says so here, and
 * the hook closes whatever is on the list.
 */
const quitDisposers: { name: string; close: () => void }[] = [];

function disposeAtQuit(name: string, close: () => void): void {
  quitDisposers.push({ name, close });
}

disposeAtQuit("grok", () => grokHost.disposeAll());
disposeAtQuit("codex", () => codexHost.disposeAll());
disposeAtQuit("terminal", () => terminalHost.disposeAll());
disposeAtQuit("background-browser", () => backgroundBrowserHost.disposeAll());
disposeAtQuit("computer", () => disposeComputerHost());
disposeAtQuit("file-instances", () => fileInstanceWrites.flush());
const peerWaiters = new Map<string, (result: PeerAskResult) => void>();

process.on("uncaughtException", (error) => {
  console.error("workhorse uncaughtException", error);
  mainLog.record("uncaughtException", faultDetail(error));
});
process.on("unhandledRejection", (error) => {
  console.error("workhorse unhandledRejection", error);
  mainLog.record("unhandledRejection", faultDetail(error));
});
process.on("exit", (code) => {
  mainLog.record("exit", `code=${code}`);
});

app.whenReady().then(async () => {
  debugStartup(`ready primary=${isPrimaryInstance}`);
  mainLog.record("ready", `primary=${isPrimaryInstance} uptime_ms=${Math.round(process.uptime() * 1000)}`);
  if (!isPrimaryInstance) return;
  // Before any channel is registered, so every one of them is covered — and so
  // is a channel written next month. It sat below attachLearningIpc once, and
  // the eleven learning channels, registered from their own module, answered
  // any frame at all while the test that guards the order read only main.ts.
  guardIpcSender(ipcMain, process.env.VITE_DEV_SERVER_URL, DESK_INDEX_FILE, process.platform, traceSync);
  installDeskMediaPermissions(session.defaultSession, isDeskAppUrl);
  app.on("child-process-gone", (_event, details) => {
    mainLog.record(
      "child-process-gone",
      `type=${details.type} reason=${details.reason} exit_code=${details.exitCode ?? "none"}`,
    );
  });
  startMemoryLog(mainLog);
  powerMonitor.on("suspend", () => {
    systemSuspended = true;
    syncPerfBackgrounded();
  });
  powerMonitor.on("resume", () => {
    systemSuspended = false;
    syncPerfBackgrounded();
  });
  powerMonitor.on("lock-screen", () => {
    systemSuspended = true;
    syncPerfBackgrounded();
  });
  powerMonitor.on("unlock-screen", () => {
    systemSuspended = false;
    syncPerfBackgrounded();
  });
  protocol.handle("workhorse-media", handleMediaProtocol);
  claimLinkedFolders();
  fileInstances = boundInstances(readStringMapFile(fileInstancesPath()));
  bootStep("rewind", () => loadRewindCheckpoints(app.getPath("userData")));
  ipcMain.on("workhorse:development", (event) => {
    event.returnValue = isInstalledDevExe();
  });
  if (process.platform === "win32") {
    app.setAppUserModelId(windowsAppUserModelId);
  }
  bootStep("credentials", useStoredClaudeToken);
  debugStartup("credentials ready");
  try {
    bootStep("search-tool", ensureDeskRipgrep);
  } catch {
    /* rg copy is best-effort */
  }
  debugStartup("ripgrep ready");
  void bindDefaultComputerIo();

  process.env.WORKHORSE_STATE_PATH = statePath();
  jobEngine = new DurableJobEngine(path.join(app.getPath("userData"), "workhorse-jobs.json"), (events) => {
    // The desk alone: every window that heard this queued the job and sent it.
    liveDeskWindow()?.webContents.send("jobs:due", events);
  });
  jobEngine.start();
  debugStartup("job engine ready");

  const learningSmoke = process.argv.includes("--workhorse-learning-smoke");
  if (learningSmoke) {
    const result = await runLearningSmoke(app.getPath("userData"));
    process.stdout.write(`${JSON.stringify(result)}\n`);
    app.quit();
    return;
  }

  let liveTheme: import("../src/lib/types").Theme = "system";
  const inboundFile = learningInboundPath(app.getPath("userData"));
  const inboundIo = {
    mkdirSync: (dir: string, opts: { recursive: true }) => {
      fs.mkdirSync(dir, opts);
    },
    appendFileSync: (dest: string, data: string, encoding: "utf8") => {
      fs.appendFileSync(dest, data, encoding);
    },
    renameSync: (from: string, to: string) => {
      fs.renameSync(from, to);
    },
    readFileSync: (dest: string, encoding: "utf8") => fs.readFileSync(dest, encoding),
    unlinkSync: (dest: string) => {
      fs.unlinkSync(dest);
    },
  };
  const learningStore = openSqliteMemoryStore(app.getPath("userData"), (error) =>
    mainLog.record("learn:open", `failed ${faultDetail(error, 1)}; learning is in memory this session`),
  );
  const learningService = new LearningService({
    store: learningStore,
    settings: () => liveSettings.learning,
    drainInbound: () => drainInboundJsonl(inboundFile, inboundIo),
    allowStub: false,
    // One line per failure, and only from the scheduled path. Before this the
    // rejection escaped to unhandledRejection and a stuck compile could fill
    // the log with its own stack.
    onCompileError: (error) => mainLog.record("learn:compile", `failed ${faultDetail(error, 1)}`),
    candidates: () => {
      const rows: AdaptiveCandidate[] = [];
      for (const provider of ["grok", "codex", "claude", "cursor"] as const) {
        if (!liveSettings.llms[provider].connected) continue;
        rows.push({
          provider,
          model: liveSettings.learning.compilerModel ?? provider,
          connected: true,
          ephemeral: providerAllowsEphemeralAuxiliary(provider),
          ...routingProfileForModel(provider, liveSettings.learning.compilerModel ?? provider),
        });
      }
      for (const bot of liveSettings.customBots) {
        if (bot.enabled === false) continue;
        for (const model of customBotModels(bot)) {
          rows.push({
            provider: "custom" as const,
            model,
            customBotId: bot.id,
            connected: Boolean(bot.apiKey?.trim() || bot.credentialId),
            ephemeral: providerAllowsEphemeralAuxiliary("custom"),
            ...routingProfileForModel("custom", model, bot.routingProfile),
          });
        }
      }
      return rows;
    },
    caller: async (request) => {
      if (request.provider !== "custom" || !providerAllowsEphemeralAuxiliary("custom")) {
        throw new Error("no-ephemeral-provider");
      }
      const config = resolveCompilerBotConfig(liveSettings.customBots, request, (credentialId) =>
        credentialStore().get(credentialId),
      );
      if (!config) throw new Error("no-ephemeral-provider");
      return ephemeralCustomAuxiliary(config, request);
    },
    idle: { setTimeout, clearTimeout: (id) => clearTimeout(id as NodeJS.Timeout) },
  });
  attachLearningIpc(ipcMain, learningService, (settings) => {
    liveSettings = settings;
    liveSettingsLoaded = true;
  });
  const broadcastWorkshopChanged = () => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.webContents.isDestroyed()) window.webContents.send("workshop:changed");
    }
  };

  // Packs live in userData, never in the installer. Created lazily; nothing else writes here.
  const workshopPacksRoot = (): string => {
    const dir = path.join(app.getPath("userData"), "workshop", "packs");
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  };
  const workshopCatalogSeedPath = (): string => {
    const packaged = path.join(process.resourcesPath, "workshop", "catalog-seed.json");
    if (app.isPackaged && fs.existsSync(packaged)) return packaged;
    return path.join(app.getAppPath(), "workshop", "catalog-seed.json");
  };
  const workshopCatalog = createCatalogService({
    seedPath: workshopCatalogSeedPath,
    cacheDir: () => {
      const dir = path.join(app.getPath("userData"), "workshop");
      fs.mkdirSync(dir, { recursive: true });
      return dir;
    },
  });
  void workshopCatalog.refresh();
  // Public leaderboard scores for orchestration (LMArena, CC BY 4.0, no key).
  // A daily commit check; a download only when the leaderboard moved.
  const botScores = createBotScoresHost({
    dir: () => path.join(app.getPath("userData"), "bot-scores"),
    onUpdate: (view) => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.webContents.isDestroyed()) window.webContents.send("scores:updated", view);
      }
    },
  });
  botScores.start();
  const workshopHost = createWorkshopHost({
    packsRoot: workshopPacksRoot,
    getSettings: () => normalizeWorkshopSettings(liveSettings.workshop),
    getHosts: () => liveSettings.localCompute?.hosts ?? [],
    onUpdate: () => broadcastWorkshopChanged(),
    readToken: (file) => {
      try {
        const stat = fs.statSync(file);
        if (!stat.isFile()) return null;
        if (process.platform !== "win32" && (stat.mode & 0o077) !== 0) return null;
        const token = fs.readFileSync(file, "utf8").trim();
        if (!token || token.length > 16_384 || /[\r\n]/.test(token)) return null;
        return token;
      } catch {
        return null;
      }
    },
    createBreakout: () => {
      const dark =
        liveTheme === "light"
          ? false
          : liveTheme === "dark" || liveTheme === "workhorse"
            ? true
            : nativeTheme.shouldUseDarkColors;
      return createWorkshopBreakoutWindow({
        preload: path.join(__dirname, "preload.mjs"),
        deskUrl: process.env.VITE_DEV_SERVER_URL ?? null,
        deskFile: DESK_INDEX_FILE,
        icon: appIconPath(),
        dark,
        theme: liveTheme,
      });
    },
  });
  setInboundLearningSink((draft) => {
    learningService.record(draft);
  });
  learningCloser = learningService;
  try {
    fs.mkdirSync(path.dirname(inboundFile), { recursive: true });
    fs.watch(path.dirname(inboundFile), (_event, filename) => {
      if (filename && filename !== "inbound.jsonl") return;
      if (learningService.ingestInbound() > 0) learningService.schedule();
    });
  } catch (error) {
    console.warn("Learning inbound watch failed", error);
  }
  void learningService.recover().catch((error) => console.warn("Learning recover failed", error));
  debugStartup("learning ready");
  const peerBusy = new Set<string>();
  const readViewerState = () => currentDeskState();
  const viewerHost = createViewerHost({
    userData: app.getPath("userData"),
    readState: readViewerState,
    send: (request) => {
      const win = liveDeskWindow();
      if (!win || win.isDestroyed() || win.webContents.isDestroyed()) throw new Error("Workhorse window is closed");
      win.webContents.send("viewer:request", request);
    },
    capture: async (rect) => {
      const win = liveDeskWindow();
      if (!win || !win.isVisible() || win.isMinimized() || win.webContents.isDestroyed()) throw new Error("Preview window is not visible");
      const [width, height] = win.getContentSize();
      if (rect.x + rect.width > width || rect.y + rect.height > height) throw new Error("Preview capture bounds are outside the window");
      const image = await win.webContents.capturePage(rect);
      if (image.isEmpty()) throw new Error("Preview capture is empty");
      return image.toPNG();
    },
  });
  disposeAtQuit("viewer", () => viewerHost.dispose());
  const handlePeerAsk = async (ask: PeerAsk) => {
    const win = liveDeskWindow();
    if (!win || win.webContents.isDestroyed()) return { error: "Workhorse window is closed" };
    // An occluded Chromium window can keep presenting the last frame throughout
    // a successful tab check. Allow a short capture on the installed Dev desk.
    // Ordinary measurements must keep the normal background policy.
    if (ask.mode === "bots" && ask.action === "browser-add" && ask.name === "probe" &&
        recording && isInstalledDevExe() && runtimeIdentity.install === "development") {
      if (traceSync && devCaptureDir && ask.message === "collect-sample") {
        try {
          return { text: JSON.stringify({ ok: true, ...await recording.collect() }) };
        } catch {
          return { error: "No verified background memory sample available." };
        }
      }
      if (ask.message === "record-frame") {
        try {
          const frame = await recording.frame();
          return { text: JSON.stringify({ ok: true, ...frame }) };
        } catch {
          return { error: "No verified background frame available." };
        }
      }
      if (ask.message === "record" || ask.message === "record-end") {
        if (ask.message === "record") recording.begin();
        else recording.end();
        return { text: JSON.stringify({ ok: true, throttled: win.webContents.getBackgroundThrottling() }) };
      }
    }
    if (ask.action === "viewer") return viewerHost.handle(ask);
    if (ask.action === "open-media") {
      const file = ask.message.trim();
      if (!file) return { error: "No photo was supplied." };
      win.webContents.send("media:open", file);
      return { text: "opened" };
    }
    if (ask.action === "resize-browser") {
      const width = clampPaneWidth(Number(ask.message), BROWSER_PANE);
      win.webContents.send("browser:resize", width);
      return { text: String(width) };
    }
    if (ask.action === "computer") {
      let raw: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(ask.message) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) raw = parsed as Record<string, unknown>;
      } catch {
        raw = {};
      }
      const sessions = readViewerState().sessions;
      const list = Array.isArray(sessions) ? sessions : [];
      const session =
        list.find((item): item is { id?: string; computer?: "off" | "on"; mode?: "ask" | "accept-edits" | "always-approve" | "plan"; sandbox?: "off" | "workspace" | "read-only" | "strict"; permissionGrants?: Array<{ key: string; expiresAt?: number }> } => {
          return Boolean(item) && typeof item === "object" && (item as { id?: unknown }).id === ask.fromSessionId;
        }) ?? null;
      return { text: await deskComputerAnswer(session, raw) };
    }
    // Every helper checks after a save. Answer from main without waking the
    // renderer or serializing chat previews and changed files for each helper.
    if (ask.mode === "bots" && ask.action === "link-read" && ask.name === "runs") {
      const sessions = workerRunRows(readViewerState().sessions);
      return boundLinkRead(JSON.stringify({ sessions }), linkReadMaxBytes("runs"));
    }
    if (ask.mode === "bots" && ask.action === "link-read" && ask.name === "mcp") {
      const state = readViewerState();
      return boundLinkRead(JSON.stringify(mcpInventorySnapshot(state, ask.message.trim(), ask.fromSessionId ?? "", true, observedMcpServer, loadCursorMcpHandoff("").servers)));
    }
    const resolveApiToolContext = (fromId?: string): { runtimeId?: McpRuntimeId; cwd: string } => {
      const raw = readViewerState();
      const sessions = Array.isArray(raw.sessions) ? raw.sessions : [];
      const session = sessions.find(
        (item): item is { id?: string; projectId?: string; provider?: import("../src/lib/types").ProviderId; customBotId?: string; worktree?: { path?: string } } =>
          Boolean(item) && typeof item === "object" && (item as { id?: unknown }).id === fromId,
      );
      const projects = Array.isArray(raw.projects) ? raw.projects : [];
      const project = session?.projectId
        ? projects.find(
            (item): item is { id?: string; folders?: { path?: string }[] } =>
              Boolean(item) && typeof item === "object" && (item as { id?: unknown }).id === session.projectId,
          )
        : undefined;
      const folderPath = session?.worktree?.path || project?.folders?.[0]?.path || "";
      const cwd = resolveOrBaseSessionCwd(folderPath, process.cwd());
      const runtimeId = session?.provider
        ? mcpRuntimeIdForSession({ provider: session.provider, customBotId: session.customBotId })
        : undefined;
      return { runtimeId, cwd };
    };
    if (ask.mode === "bots" && ask.action === "list-api-tools") {
      const tools = normalizeSettings(readViewerState().settings).apiTools ?? [];
      const { runtimeId } = resolveApiToolContext(ask.fromSessionId);
      return { text: JSON.stringify(publicApiToolCatalog(tools, runtimeId), null, 2) };
    }
    if (ask.mode === "bots" && ask.action === "call-api-tool") {
      let parsed: Record<string, unknown> = {};
      try {
        const rawMsg = JSON.parse(ask.message) as unknown;
        if (rawMsg && typeof rawMsg === "object" && !Array.isArray(rawMsg)) parsed = rawMsg as Record<string, unknown>;
      } catch {
        return { error: "Invalid API tool payload." };
      }
      const toolQuery = typeof parsed.tool === "string" ? parsed.tool : "";
      const actionName = typeof parsed.action === "string" ? parsed.action : "";
      const body = parsed.body && typeof parsed.body === "object" && !Array.isArray(parsed.body)
        ? (parsed.body as Record<string, unknown>)
        : undefined;
      const query = parsed.query && typeof parsed.query === "object" && !Array.isArray(parsed.query)
        ? (parsed.query as Record<string, string | number | boolean>)
        : undefined;
      const pathParams = parsed.pathParams && typeof parsed.pathParams === "object" && !Array.isArray(parsed.pathParams)
        ? (parsed.pathParams as Record<string, string>)
        : undefined;
      const saveTo = typeof parsed.saveTo === "string" ? parsed.saveTo : undefined;
      const tools = normalizeSettings(readViewerState().settings).apiTools ?? [];
      const { runtimeId, cwd } = resolveApiToolContext(ask.fromSessionId);
      const outcome = await executeApiToolCall({
        tools,
        vault: credentialStore(),
        toolQuery,
        actionName,
        body,
        query,
        pathParams,
        cwd,
        saveTo,
        runtimeId,
      });
      if (!outcome.ok && outcome.status == null && outcome.error) {
        return { error: outcome.error };
      }
      return { text: JSON.stringify(outcome, null, 2) };
    }
    const bots = ask.mode === "bots";
    const spawn = !bots && ask.mode === "spawn";
    if (!bots && !spawn && ask.fromSessionId && ask.fromSessionId === ask.toSessionId) {
      return { error: "a chat cannot ask itself" };
    }
    if (!bots && !spawn) {
      const already = existingPeerReply(readViewerState().sessions, ask.toSessionId, ask.message, ask.fromSessionId);
      if (already) return { text: already };
      if (peerBusy.has(ask.toSessionId) || (ask.fromSessionId && peerBusy.has(ask.fromSessionId))) {
        return { error: "that chat is already answering another Workhorse chat" };
      }
      peerBusy.add(ask.toSessionId);
      if (ask.fromSessionId) peerBusy.add(ask.fromSessionId);
    }
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const childSessionId = spawn ? `sess_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` : "";
    try {
      return await new Promise<PeerAskResult>((resolve) => {
        const timer = setTimeout(() => {
          peerWaiters.delete(id);
          // A wait bound answers the caller. It does not stop the worker.
          resolve({
            error: peerAskTimeoutMs(ask).timeoutError,
          });
        }, peerAskTimeoutMs(ask).timeoutMs);
        peerWaiters.set(id, (value) => {
          clearTimeout(timer);
          resolve(value);
        });
        win.webContents.send("grok:peer-ask", {
          id,
          ...ask,
          mode: bots ? "bots" : spawn ? "spawn" : ask.mode ?? "ask",
          childSessionId: childSessionId || undefined,
        });
      });
    } finally {
      if (!bots && !spawn) {
        peerBusy.delete(ask.toSessionId);
        if (ask.fromSessionId) peerBusy.delete(ask.fromSessionId);
      }
    }
  };
  let linkBridgeListening = false;
  const publishLinkHistory = () => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.webContents.isDestroyed()) window.webContents.send("link:history");
    }
  };
  ipcMain.handle("link:history", () => readLinkInspectFile(statePath()));
  ipcMain.handle("link:bridge", () => ({ listening: linkBridgeListening }));
  disposeAtQuit("link-history", watchLinkHistory(statePath(), publishLinkHistory));
  void startWorkhorseBridge(handlePeerAsk)
    .then((bridge) => {
      linkBridgeListening = true;
      const record = writeBridgeRecord(statePath(), {
        url: bridge.url, token: bridge.token, install: runtimeIdentity.install, name: runtimeIdentity.name,
      });
      watchPeerInbox(record.inbox, handlePeerAsk);
      process.env.WORKHORSE_BRIDGE_URL = bridge.url;
      process.env.WORKHORSE_BRIDGE_TOKEN = bridge.token;
      debugStartup("desk bridge ready");
    })
    .catch((error) => {
      console.error("workhorse desk bridge failed", error);
    });
  setWorkhorseDeskAsk(handlePeerAsk);
  debugStartup("desk hooks ready");
  process.env.WORKHORSE_MCP_COMMAND = process.execPath;
  process.env.WORKHORSE_MCP_SCRIPT = path.join(__dirname, "workhorse-mcp.js");
  void ensureGrokBotShim({
    userData: app.getPath("userData"),
    home: app.getPath("home"),
    platform: process.platform,
    command: process.execPath,
    script: path.join(__dirname, "grok-bot-shim-host.js"),
    // A test or development desk can use whatever shim is already up, but it
    // must not rewrite the launch agent the installed desk depends on.
    manageKeepalive: ownsShimKeepalive(runtimeIdentity, workhorseUserDataOverride()),
  }).then((result) => {
    if (!result.ok) console.warn("Grok Bot shim failed to start. Desk POSTs to 127.0.0.1:8787 still fail closed.");
    else debugStartup(`Grok Bot shim ${result.mode}`);
  }).catch((error) => console.warn("Grok Bot shim", error));

  // Grok Bot answers that outlive the shim's wait land here later. Deliver each
  // one into the chat that asked; the renderer confirms, then the files go.
  const grokBotInbox = grokBotInboxDir(app.getPath("userData"), path.sep);
  try {
    fs.mkdirSync(grokBotInbox, { recursive: true, mode: 0o700 });
  } catch {
    /* the shim creates it too */
  }
  watchGrokBotLateAnswers(grokBotInbox, (answers) => {
    // One window holds the state of record; a broadcast would append twice.
    liveDeskWindow()?.webContents.send("grok-bot:late-answer", answers);
  });
  ipcMain.handle("grokBot:lateAnswers", () => listGrokBotLateAnswers(grokBotInbox));
  ipcMain.handle("grokBot:ackLateAnswer", (_event, reqId: unknown) => {
    if (typeof reqId === "string") clearGrokBotLateAnswer(grokBotInbox, reqId);
  });

  const detectAgentRuntimes = async () => {
    const home = app.getPath("home");
    const platform = process.platform === "win32" ? "win32" : process.platform === "linux" ? "linux" : "darwin";
    return detectRuntimesOnHostAsync(
      { home, pathEnv: process.env.PATH, platform },
      { existsSync: (file) => fs.existsSync(file) },
    );
  };
  ipcMain.handle("agentRuntime:detect", detectAgentRuntimes);

  const linkLaunch = () => ({
    command: process.env.WORKHORSE_MCP_COMMAND || process.execPath,
    script: process.env.WORKHORSE_MCP_SCRIPT || path.join(__dirname, "workhorse-mcp.js"),
    statePath: statePath(),
  });

  // The generic MCP configuration — for a client Link has no writer for.
  ipcMain.handle("agentRuntime:linkConfig", () => workhorseLinkGenericConfig(linkLaunch()));
  ipcMain.handle("agentRuntime:linkGrokBotOneshot", () => {
    const platform = process.platform === "win32" ? "win32" : process.platform === "linux" ? "linux" : "darwin";
    return workhorseLinkGrokBotOneshot({
      ...linkLaunch(),
      cliPath: platform === "win32" ? "workhorse.cmd" : "workhorse",
      platform,
      userData: app.getPath("userData"),
    });
  });
  ipcMain.handle("grokBotWake:status", () => inspectGrokBotWake(grokBotWakePath(app.getPath("userData"))));
  ipcMain.handle("grokBotWake:save", (_event, input: import("../src/lib/grok-bot-wake").GrokBotWakeInput) =>
    saveGrokBotWake(grokBotWakePath(app.getPath("userData")), input));

  // The `workhorse` command: a launcher with this install's exact paths, and
  // a symlink onto PATH where one can be made without a privilege prompt.
  ipcMain.handle("agentRuntime:installLinkCommand", () => {
    const platform = process.platform === "win32" ? "win32" : process.platform === "linux" ? "linux" : "darwin";
    const launch = workhorseExternalMcpLaunch(linkLaunch());
    const report = installLinkCommand({
      platform,
      dataDir: app.getPath("userData"),
      launch,
      io: {
        existsSync: (file) => fs.existsSync(file),
        readFile: (file) => fs.readFileSync(file, "utf8"),
        writeFile: (file, text) => {
          fs.writeFileSync(file, text, { mode: 0o755 });
        },
        mkdirp: (dir) => {
          fs.mkdirSync(dir, { recursive: true });
        },
        writable: (dir) => {
          try {
            fs.accessSync(dir, fs.constants.W_OK);
            return true;
          } catch {
            return false;
          }
        },
        unlink: (file) => fs.unlinkSync(file),
        symlink: (target, linkPath) => fs.symlinkSync(target, linkPath),
      },
    });
    return { ok: report.ok, message: report.message };
  });

  ipcMain.handle("agentRuntime:installMcp", (_event, hosts?: unknown) => {
    const home = app.getPath("home");
    const platform = process.platform === "win32" ? "win32" : process.platform === "linux" ? "linux" : "darwin";
    const wanted = Array.isArray(hosts)
      ? hosts.filter((host): host is LinkHost => (LINK_HOSTS as string[]).includes(String(host)))
      : undefined;
    const report = installWorkhorseLink({
      home,
      platform,
      ...linkLaunch(),
      ...(wanted?.length ? { hosts: wanted } : {}),
      io: {
        existsSync: (file) => fs.existsSync(file),
        readFile: (file) => fs.readFileSync(file, "utf8"),
        writeFile: (file, text) => {
          fs.writeFileSync(file, text);
        },
        mkdirp: (dir) => {
          fs.mkdirSync(dir, { recursive: true });
        },
        exec: (file, args) => {
          const result = spawnSync(file, args, {
            encoding: "utf8",
            timeout: 15_000,
            windowsHide: true,
            env: deskToolEnv(),
          });
          // A missing binary is status null + ENOENT, not a failed run. Say
          // which, so "not installed" is not reported as "exit 1".
          const missing = result.error && (result.error as NodeJS.ErrnoException).code === "ENOENT";
          return { status: missing ? 127 : result.status ?? 1, stdout: result.stdout ?? "", stderr: missing ? "ENOENT" : result.stderr ?? "" };
        },
      },
    });
    return { ok: report.ok, message: installReportMessage(report) };
  });

  ipcMain.handle(
    "agentRuntime:start",
    async (
      _event,
      request: import("../src/lib/external-task").RuntimeStartRequest,
    ) => {
      const io = {
        exec: (file: string, args: string[]) => runExternalRuntimeProcess(request.taskId, file, args),
      };
      return startRuntimeTask(io, request);
    },
  );
  ipcMain.handle("agentRuntime:cancel", (_event, taskId: unknown) =>
    typeof taskId === "string" ? cancelExternalRuntimeProcess(taskId) : false,
  );

  ipcMain.handle("grok:peer-result", (_event, payload: { id: string } & PeerAskResult) => {
    const waiter = peerWaiters.get(payload.id);
    if (!waiter) return false;
    peerWaiters.delete(payload.id);
    waiter("error" in payload && payload.error ? { error: payload.error } : { text: "text" in payload ? payload.text : "" });
    return true;
  });

  ipcMain.handle("folder:pick", () => pickLinkedFolder("Link a folder", "Link"));

  ipcMain.handle("folder:pick-export", () => pickLinkedFolder("Send here", "Send", ["createDirectory"]));

  ipcMain.handle("team:pick-folder", () => pickLinkedFolder("Shared team folder", "Use", ["createDirectory"]));
  ipcMain.handle("team:device", () => teamDeviceId(app.getPath("userData"), () => uid("dev")));
  ipcMain.handle("team:staff-default", () => process.env.WORKHORSE_CREW === "1");
  ipcMain.handle("team:read", (_event, folder: unknown, journalId: unknown) => {
    if (typeof folder !== "string" || typeof journalId !== "string") return { events: [], presence: [] };
    try {
      return { events: readTeamJournal(folder, journalId), presence: readTeamPresence(folder, journalId) };
    } catch (error) {
      return { events: [], presence: [], error: error instanceof Error ? error.message : String(error) };
    }
  });
  ipcMain.handle("team:append", (_event, folder: unknown, journalId: unknown, device: unknown, events: unknown) => {
    if (typeof folder !== "string" || typeof journalId !== "string" || typeof device !== "string" || !Array.isArray(events)) {
      return { written: 0, refused: 0 };
    }
    return appendTeamEvents(folder, journalId, device, events);
  });
  ipcMain.handle("team:presence", (_event, folder: unknown, journalId: unknown, beat: unknown) => {
    if (typeof folder !== "string" || typeof journalId !== "string") return false;
    try {
      return writeTeamPresence(folder, journalId, beat as import("../src/lib/team").PresenceBeat);
    } catch {
      return false;
    }
  });

  ipcMain.handle("desk:list-skills", (_event, projectFolders: unknown) => {
    const folders = Array.isArray(projectFolders)
      ? projectFolders.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : [];
    return skillReads.read(folders);
  });

  ipcMain.handle("desk:export-vendor", (_event, payload: unknown) => {
    const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
    const kind = record.kind === "chats" ? "chats" : record.kind === "skills" ? "skills" : null;
    if (!kind || typeof record.provider !== "string") {
      return { ok: false, message: "Mass send needs a vendor and a kind." };
    }
    return exportVendorBundle({
      provider: record.provider,
      dest: typeof record.dest === "string" ? record.dest : undefined,
      kind,
      sessions: Array.isArray(record.sessions) ? (record.sessions as never) : [],
      projects: Array.isArray(record.projects) ? (record.projects as never) : [],
      projectFolders: Array.isArray(record.projectFolders)
        ? record.projectFolders.filter((item): item is string => typeof item === "string")
        : [],
      customBotId: typeof record.customBotId === "string" ? record.customBotId : undefined,
      botName: typeof record.botName === "string" ? record.botName : undefined,
    });
  });

  ipcMain.handle("desk:export-chat", (_event, payload: unknown) => {
    const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
    if (!record.session || typeof record.session !== "object") {
      return { ok: false, message: "Export needs a chat." };
    }
    return exportChatToFolder({
      dest: typeof record.dest === "string" ? record.dest : undefined,
      session: record.session as never,
      projectName: typeof record.projectName === "string" ? record.projectName : undefined,
    });
  });

  ipcMain.handle("desk:import-skill", (_event, from: unknown) => {
    if (typeof from !== "string" || !from.trim()) return { ok: false, message: "Pick a skill folder." };
    skillReads.invalidate();
    return importSkillFromPath(from);
  });

  ipcMain.handle("desk:read-skill", async (_event, query: unknown, projectFolders: unknown) => {
    if (typeof query !== "string" || !query.trim()) return { ok: false, message: "Skill name is required." };
    const folders = Array.isArray(projectFolders)
      ? projectFolders.filter((item): item is string => typeof item === "string")
      : [];
    try {
      return { ok: true, skill: await runDeskJob(deskJobEntry, { type: "readSkill", query, folders, home: os.homedir(), shipped: resolveShippedWorkhorseSkills(), }) };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle("desk:delete-skill", (_event, dir: unknown) => {
    if (typeof dir !== "string" || !dir.trim()) return { ok: false, message: "Skill folder is required." };
    skillReads.invalidate();
    return deleteDeskSkill(dir);
  });

  ipcMain.handle("desk:push-skill", (_event, payload: unknown) => {
    const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
    if (
      typeof record.dir !== "string" ||
      (record.target !== "grok" && record.target !== "codex" && record.target !== "claude" && record.target !== "cursor")
    ) {
      return { ok: false, message: "Push needs a skill folder and Grok, Codex, Claude, or Cursor." };
    }
    skillReads.invalidate();
    return pushSkillToVendor({
      dir: record.dir,
      name: typeof record.name === "string" ? record.name : undefined,
      target: record.target,
    });
  });

  ipcMain.handle("drop:list", (_event, paths: unknown) => {
    const selected = Array.isArray(paths) ? paths.filter((p): p is string => typeof p === "string") : [];
    const run = selectionQueue.then(() => runDeskJob(deskJobEntry, { type: "selection", paths: selected }));
    selectionQueue = run.then(() => undefined, () => undefined);
    return run;
  });

  ipcMain.handle("file:pick", async () => {
    const result = await dialog.showOpenDialog({
      title: "Link a file",
      buttonLabel: "Link",
      properties: ["openFile"],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return result.filePaths[0];
  });

  const readMicrophoneId = (): string => {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "microphone.json"), "utf8")) as {
        deviceId?: unknown;
      };
      return typeof raw.deviceId === "string" ? raw.deviceId.trim() : "";
    } catch {
      return "";
    }
  };
  const writeMicrophoneId = (deviceId: string): void => {
    const file = path.join(app.getPath("userData"), "microphone.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ deviceId }));
  };
  let microphoneGrantedThisRun = false;
  ipcMain.handle("mic:request-access", async () => {
    const result = await requestMicrophoneAccess({
      platform: process.platform,
      existsSync: (file) => fs.existsSync(file),
      getMediaAccessStatus: (mediaType) =>
        process.platform === "darwin" || process.platform === "win32"
          ? systemPreferences.getMediaAccessStatus(mediaType)
          : "granted",
      askForMediaAccess: async (mediaType) => {
        if (process.platform !== "darwin") return true;
        return systemPreferences.askForMediaAccess(mediaType);
      },
      openExternal: (url) => shell.openExternal(url),
      sessionGranted: microphoneGrantedThisRun,
    });
    if (result.granted) microphoneGrantedThisRun = true;
    return result;
  });
  ipcMain.handle("mic:get-status", () =>
    getMicrophoneAccessStatus({
      platform: process.platform,
      getMediaAccessStatus: (mediaType) =>
        process.platform === "darwin" || process.platform === "win32"
          ? systemPreferences.getMediaAccessStatus(mediaType)
          : "granted",
    }),
  );
  ipcMain.handle("mic:dictate-start", (event, raw: unknown) => {
    const requested = typeof raw === "string" ? raw.trim() : "";
    const deviceId = requested || readMicrophoneId();
    return startMacDictation({
      deviceId,
      resourcesPath: process.resourcesPath,
      appPath: app.getAppPath(),
      onLine: (line) => {
        if (event.sender.isDestroyed()) return;
        event.sender.send("mic:dictation", line);
      },
    });
  });
  ipcMain.handle("mic:list-devices", (event) =>
    listWindowsMics({
      resourcesPath: process.resourcesPath,
      appPath: app.getAppPath(),
      onLine: (line) => {
        if (line.type === "devices" || event.sender.isDestroyed()) return;
        event.sender.send("mic:dictation", line);
      },
    }),
  );
  ipcMain.handle("mic:choose-device", (_event, raw: unknown) => {
    const deviceId = typeof raw === "string" ? raw.trim() : "";
    if (!deviceId || deviceId.length > 512 || /[\u0000-\u001f]/.test(deviceId)) return false;
    writeMicrophoneId(deviceId);
    return true;
  });
  ipcMain.handle("mic:dictate-stop", () => {
    pauseMacDictation();
    return true;
  });
  ipcMain.handle("mic:transcribe", async (_event, raw: unknown) => {
    const hosts = liveSettings.localCompute?.hosts ?? [];
    const audioBase64 =
      raw && typeof raw === "object" && typeof (raw as { audioBase64?: unknown }).audioBase64 === "string"
        ? (raw as { audioBase64: string }).audioBase64
        : "";
    const mimeType =
      raw && typeof raw === "object" && typeof (raw as { mimeType?: unknown }).mimeType === "string"
        ? (raw as { mimeType: string }).mimeType
        : "audio/webm";
    const probes = await probeLocalComputeHosts(hosts);
    const hostId = pickLocalSpeechHost(hosts, probes);
    const host = hostId ? hosts.find((row) => row.id === hostId) : undefined;
    if (!hostId || !host) return { ok: false as const, reason: "No granted local speech host." };
    try {
      const client = new LocalCapabilityHostClient({
        hosts: [{ id: host.id, baseUrl: host.baseUrl, tokenFile: host.tokenFile }],
        stateDir: app.getPath("userData"),
      });
      return await transcribeLocalSpeech({ hosts, probes, audioBase64, mimeType, client });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Local speech failed.";
      return { ok: false as const, reason: message };
    }
  });
  ipcMain.handle("attach:pick", async () => {
    let kind: "files" | "folder" | "mixed" = "mixed";
    if (windowsNeedsAttachChoice(process.platform)) {
      const choice = await dialog.showMessageBox({
        type: "question",
        buttons: ["Files", "Folder", "Cancel"],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
        title: "Attach files or folders",
        message: "Attach files or a folder?",
      });
      if (choice.response === 2) return [];
      kind = choice.response === 1 ? "folder" : "files";
    }
    const result = await dialog.showOpenDialog({
      title: attachDialogTitle(kind),
      buttonLabel: "Attach",
      properties: attachDialogProperties(process.platform, kind),
    });
    if (result.canceled) return [];
    return result.filePaths.filter((item) => typeof item === "string" && item.trim());
  });

  ipcMain.handle("localCompute:pickTokenFile", async () => {
    const result = await dialog.showOpenDialog({
      title: "Choose local host token file",
      buttonLabel: "Choose",
      properties: ["openFile"],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return result.filePaths[0];
  });

  ipcMain.handle("media:tracks", async (_event, filePath: unknown) => {
    if (typeof filePath !== "string" || !filePath.trim()) return [];
    const probe = await probeMediaFile(filePath);
    return probe.ok ? probe.audioTracks : [];
  });

  ipcMain.handle("media:wave", async (_event, filePath: unknown) => {
    if (typeof filePath !== "string" || !filePath.trim()) return [];
    return extractAudioWaveforms(filePath);
  });

  ipcMain.handle("media:src", async (_event, href: string, cwd?: string, vendorSessionId?: string) =>
    readMediaSrc(href, cwd, vendorSessionId),
  );

  ipcMain.handle("project:reveal", async (_event, folder: string) => {
    if (typeof folder === "string" && fs.existsSync(folder)) {
      shell.openPath(folder);
    }
  });

  // Which linked folders are gone. The renderer picks the folder a chat runs in
  // and cannot stat, so without this it keeps choosing a path that has moved.
  ipcMain.handle("project:missing-folders", async (_event, folders: unknown) => {
    if (!Array.isArray(folders)) return [];
    return folders.filter(
      (folder): folder is string => typeof folder === "string" && folder.trim().length > 0 && !fs.existsSync(folder),
    );
  });

  ipcMain.handle("shell:open", async (_event, href: unknown) => {
    const url = typeof href === "string" ? safeExternalUrl(href) : null;
    if (!url) return false;
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle("rewind:arm", (_event, raw: { sessionId?: string; userMessageId?: string }) => {
    armRewindCheckpoint(
      typeof raw?.sessionId === "string" ? raw.sessionId : "",
      typeof raw?.userMessageId === "string" ? raw.userMessageId : "",
    );
  });
  ipcMain.handle("rewind:capture", (_event, raw: { sessionId?: string; filePath?: string }) => {
    captureRewindFile(
      typeof raw?.sessionId === "string" ? raw.sessionId : "",
      typeof raw?.filePath === "string" ? raw.filePath : "",
    );
  });
  ipcMain.handle("rewind:restore", (_event, raw: { sessionId?: string; userMessageIds?: unknown }) => {
    const ids = Array.isArray(raw?.userMessageIds)
      ? raw.userMessageIds.filter((item): item is string => typeof item === "string")
      : [];
    return restoreRewindFiles(typeof raw?.sessionId === "string" ? raw.sessionId : "", ids);
  });

  ipcMain.handle("project:file-diff", (_event, filePath: string, roots: string[] = [], created = false) => {
    if (typeof filePath !== "string" || !filePath.trim()) return null;
    return withPerfCause("project:diff", () =>
      readFileDiff(filePath, Array.isArray(roots) ? roots.filter((item) => typeof item === "string") : [], {
        created: created === true,
        instances: fileInstances,
        recordInstance: false,
      }),
    );
  });

  ipcMain.handle("project:record-write", (_event, filePath: string, roots: string[] = []) => {
    if (typeof filePath !== "string" || !filePath.trim()) return "";
    const recorded = recordFileInstance(
      filePath,
      Array.isArray(roots) ? roots.filter((item) => typeof item === "string") : [],
      { instances: fileInstances },
    );
    if (recorded) fileInstanceWrites.schedule();
    return recorded;
  });

  ipcMain.handle("project:read-file", (_event, filePath: string, roots: string[] = []) => {
    if (typeof filePath !== "string" || !filePath.trim()) return null;
    return withPerfCause("project:read", () =>
      readSourceText(filePath, Array.isArray(roots) ? roots.filter((item) => typeof item === "string") : []),
    );
  });

  ipcMain.handle("project:git-head", (_event, cwd: unknown) =>
    readGitHead(typeof cwd === "string" ? resolveSessionCwd(cwd) : ""),
  );

  ipcMain.handle("project:git-changes", (_event, cwd: unknown, baseRef: unknown) =>
    withPerfCause("project:diff", () =>
      listGitChanges(
        typeof cwd === "string" ? resolveSessionCwd(cwd) : "",
        typeof baseRef === "string" ? baseRef : undefined,
      ),
    ),
  );

  ipcMain.handle("terminal:start", (event, raw: { sessionId?: string; cwd?: string }) =>
    terminalHost.start(
      typeof raw?.sessionId === "string" ? raw.sessionId : "",
      resolveSessionCwd(typeof raw?.cwd === "string" ? raw.cwd : ""),
      (payload: TerminalEvent) => {
        sendToDesk(event.sender, "terminal:event", payload);
      },
    ),
  );
  ipcMain.handle("terminal:write", (_event, raw: { sessionId?: string; text?: string }) =>
    terminalHost.write(
      typeof raw?.sessionId === "string" ? raw.sessionId : "",
      typeof raw?.text === "string" ? raw.text : "",
    ),
  );
  ipcMain.handle("terminal:stop", (event, sessionId: unknown) => {
    if (!fromDesk(event) || typeof sessionId !== "string") return { ok: false, message: "Invalid terminal." };
    return terminalHost.stop(sessionId);
  });

  /* ---- browser seat (Piper Chrome grant + background fallback) ----
   * Mic recording (Wren) and Computer seat (Dexter) register beside this block.
   */
  const emitBackgroundBrowser = (event: Electron.IpcMainInvokeEvent, payload: BackgroundBrowserEvent) => {
    sendToDesk(event.sender, "background-browser:event", payload);
  };
  const browserLaunchInput = (raw: unknown): BackgroundBrowserStartInput => {
    const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const permissionMode = input.permissionMode;
    const sandbox = input.sandbox;
    const mode: PermissionMode | undefined =
      permissionMode === "ask" || permissionMode === "accept-edits" || permissionMode === "always-approve" || permissionMode === "plan"
        ? permissionMode
        : undefined;
    const sandboxProfile: SandboxProfile | undefined =
      sandbox === "off" || sandbox === "workspace" || sandbox === "read-only" || sandbox === "strict" ? sandbox : undefined;
    return {
      sessionId: typeof input.sessionId === "string" ? input.sessionId : "",
      name: typeof input.name === "string" ? input.name : undefined,
      url: typeof input.url === "string" ? input.url : undefined,
      preferHeadless: typeof input.preferHeadless === "boolean" ? input.preferHeadless : undefined,
      helperCommand: typeof input.helperCommand === "string" ? input.helperCommand : undefined,
      permissionMode: mode,
      sandbox: sandboxProfile,
      // Explicit only. Permission Always is not a request for the person's Chrome profile.
      attachRealProfile: input.attachRealProfile === true,
      realProfileDir: typeof input.realProfileDir === "string" ? input.realProfileDir : undefined,
    };
  };
  attachChromeTools((input) =>
    backgroundBrowserHost.runChromeTool(input, (payload) => {
      const desk = liveDeskWindow();
      if (desk) sendToDesk(desk.webContents, "background-browser:event", payload);
    }),
  );
  ipcMain.handle("backgroundBrowser:setChromeAccess", (event, sessionId: unknown, access: unknown) => {
    if (typeof sessionId !== "string" || (access !== "granted" && access !== "declined" && access !== "unset")) {
      return "unset";
    }
    return backgroundBrowserHost.setChromeAccess(sessionId, access, (payload) => emitBackgroundBrowser(event, payload));
  });
  ipcMain.handle("backgroundBrowser:setChromeAlways", (_event, on: unknown) => {
    return backgroundBrowserHost.setDeskChromeAlways(on === true);
  });
  ipcMain.handle("backgroundBrowser:ensure", async (event, raw: unknown) => {
    return backgroundBrowserHost.ensureBrowser(browserLaunchInput(raw), (payload) => emitBackgroundBrowser(event, payload));
  });
  ipcMain.handle("backgroundBrowser:start", async (event, raw: unknown) => {
    return backgroundBrowserHost.start(browserLaunchInput(raw), (payload) => emitBackgroundBrowser(event, payload));
  });
  ipcMain.handle("backgroundBrowser:stop", (_event, browserId: unknown) => {
    if (typeof browserId !== "string") return false;
    return backgroundBrowserHost.stop(browserId, (payload) => {
      const desk = liveDeskWindow();
      if (desk) sendToDesk(desk.webContents, "background-browser:event", payload);
    });
  });
  ipcMain.handle("backgroundBrowser:stopSession", (_event, sessionId: unknown) => {
    if (typeof sessionId !== "string") return 0;
    return backgroundBrowserHost.stopSession(sessionId, (payload) => {
      const desk = liveDeskWindow();
      if (desk) sendToDesk(desk.webContents, "background-browser:event", payload);
    });
  });
  ipcMain.handle("backgroundBrowser:list", (_event, sessionId: unknown) =>
    backgroundBrowserHost.list(typeof sessionId === "string" ? sessionId : undefined),
  );

  ipcMain.handle("project:resolve-file", (_event, filePath: unknown, roots: unknown) => {
    if (typeof filePath !== "string" || !filePath.trim()) return null;
    const folders = Array.isArray(roots) ? roots.filter((item): item is string => typeof item === "string") : [];
    return findSourceFile(filePath, folders);
  });

  ipcMain.handle("project:edit-stats", (_event, paths: string[] = [], roots: string[] = [], createdPaths: string[] = []) => {
    const files = Array.isArray(paths) ? paths.filter((item) => typeof item === "string") : [];
    const folders = Array.isArray(roots) ? roots.filter((item) => typeof item === "string") : [];
    const created = Array.isArray(createdPaths) ? createdPaths.filter((item) => typeof item === "string") : [];
    return withPerfCause("project:diff", () => readEditStatsAsync(files, folders, { instances: fileInstances }, created));
  });

  // What a finished worker left in its folder. Read-only, and only the desk's
  // own managed folders: the id names the folder, the renderer never a path.
  ipcMain.handle("project:folder-left", (_event, sessionId: unknown) =>
    typeof sessionId === "string"
      ? folderLeftBehind(sessionId, path.join(app.getPath("userData"), "worktrees"))
      : { ok: false },
  );
  ipcMain.handle("worktrees:report", () => lastSweep);
  ipcMain.handle("worktrees:reveal", () => {
    const root = path.join(app.getPath("userData"), "worktrees");
    if (fs.existsSync(root)) void shell.openPath(root);
  });

  ipcMain.handle("project:ensure-worktree", (_event, raw: unknown) => {
    if (!raw || typeof raw !== "object") {
      return { ok: false, message: "Invalid worktree request." };
    }
    const record = raw as Partial<EnsureWorktreeInput>;
    return sweepGuard.open(() => ensureManagedWorktree(
      {
        sessionId: typeof record.sessionId === "string" ? record.sessionId : "",
        root: typeof record.root === "string" ? record.root : "",
      },
      path.join(app.getPath("userData"), "worktrees"),
    )).catch(error => ({ ok: false, message: error instanceof Error ? error.message : "Could not prepare the workspace." }));
  });

  /*
   * One finished worker's steps, read back when somebody opens its chat.
   *
   * The sidecar's name is the chat's id, so this reads one small file and never
   * touches the desk state — parsing 46 MB because a person clicked a chat is
   * the cost this whole change exists to remove. Only the offloaded rows go
   * back; the chat already holds its prose, and the renderer merges the two
   * halves with the same function this process does.
   */
  let searchStop: Int32Array | undefined;
  let searchQueue = Promise.resolve();
  ipcMain.handle("transcript:lookup", (event, query: unknown, ids: unknown) => {
    if (!fromDesk(event)) return null;
    if (searchStop) Atomics.store(searchStop, 0, 1);
    if (typeof query !== "string" || !query.trim() || !Array.isArray(ids) ||
        !ids.length || !ids.every(id => typeof id === "string" && id.length > 0)) return null;
    const stop = searchStop = new Int32Array(new SharedArrayBuffer(4));
    const task = searchQueue.then(async () => {
      if (Atomics.load(stop, 0)) return null;
      return runDeskJob(deskJobEntry, { type: "older", userData: app.getPath("userData"), ids, query, stop });
    });
    searchQueue = task.then(() => {}, () => {});
    return task;
  });

  ipcMain.handle("transcript:load", (_event, sessionId: unknown) => {
    if (typeof sessionId !== "string" || !sessionId.trim()) return null;
    return withPerfCause("transcript:load", () =>
      readTranscriptSidecar(transcriptSidecarPath(app.getPath("userData"), sessionId)),
    );
  });

  ipcMain.handle("state:load", () => {
    const load = readStateWithSource();
    const loaded = load.state;
    sweepGuard.cancel();
    residentDesk = loaded;
    liveSettings = normalizeSettings(loaded.settings);
    liveSettingsLoaded = true;
    const sessions = Array.isArray(loaded.sessions) ? loaded.sessions : [];
    mainLog.record(
      "state:load",
      `sessions=${sessions.length} source=${load.source ? path.basename(load.source) : "none"} recovered=${load.recovered}`,
    );
    const liveSessionIds = sessions
      .map((session) =>
        session && typeof session === "object" && typeof (session as { id?: unknown }).id === "string"
          ? (session as { id: string }).id
          : "",
      )
      .filter(Boolean);

    /*
     * The prune deletes folders on the strength of this list, so the list has to
     * be the truth and not a guess. Two ways it was not:
     *
     * A backup answered instead of the live file, so every chat started since
     * that snapshot is missing from the list and its worktree reads as an
     * orphan. And when nothing parsed at all, `readVersionedState` hands back an
     * empty desk while reporting `recovered: false` — every worktree on disk is
     * then an orphan, and a sweep that trusted it would take all of them.
     *
     * The save path has refused an empty overwrite for a while. The prune,
     * which destroys more than a save ever could, had no such guard. It runs
     * only when the live file itself parsed and named at least one chat.
     */
    const decision = worktreePruneDecision(load, statePath(), liveSessionIds);
    if (!decision.prune) {
      console.info(`Workhorse skipped the worktree sweep: ${decision.reason}.`);
      mainLog.record("prune:skip", decision.reason);
    } else {
      scheduleHousekeeping(checkpointSessions(sessions));
    }

    /*
     * A silent recovery is how someone loses a day without knowing it: the desk
     * opens on last week's snapshot, they carry on, and the newer chats are
     * simply not there. Say it out loud on the surface the desk already has.
     */
    if (!load.primary) {
      showDesktopNotice({
        title: load.source ? "Workhorse opened an earlier save" : "Workhorse could not read your saved desk",
        body: load.source
          ? "The main save file could not be read, so a backup was used. Anything added after that backup is not here — check before you carry on."
          : "No save file could be read, so this desk started empty. Your chats may still be on disk — quit without saving over them and ask for help.",
      });
    }
    return loaded;
  });
  /**
   * Send a vendor event to the desk that is on screen now.
   *
   * These used to go to `event.sender`, the webContents that asked for the
   * turn. Reload the window and that sender is destroyed, so every chunk,
   * tool call and terminal report for work already in flight went nowhere and
   * the run could never finish. The origin is still preferred, so nothing
   * changes while the window it started in is alive.
   */
  const sendToDesk = (origin: Electron.WebContents, channel: string, payload: unknown): void => {
    if (!origin.isDestroyed()) {
      origin.send(channel, payload);
      return;
    }
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.webContents.isDestroyed()) window.webContents.send(channel, payload);
    }
  };

  ipcMain.handle("state:save", (event, state: Persistable) => {
    if (!fromDesk(event)) {
      mainLog.record("state:save", "refused a save from a window that is not the desk");
      return { written: false };
    }
    if (!state || typeof state !== "object") return { written: false };
    const merged = mergeDeskSave(residentDesk, state);
    // A partial list with no desk under it would replace the file with the
    // chats that happened to be streaming. The renderer clears its memory of
    // what it sent and ships the whole desk next.
    if (merged.refuse) return { written: false, reset: true };
    state = merged.state;
    sweepGuard.cancel();
    residentDesk = state;
    const pending = (state as { sessions?: unknown }).sessions;
    const saved = Array.isArray(pending) ? checkpointSessions(pending) : undefined;
    // A slow write submitted mid-turn must never certify a later completion.
    const submittedAt = performance.now();
    if ("settings" in state) {
      const nextSettings = normalizeSettings((state as { settings?: unknown }).settings);
      const workshopChanged = JSON.stringify(liveSettings.workshop) !== JSON.stringify(nextSettings.workshop);
      liveSettings = nextSettings;
      liveSettingsLoaded = true;
      // A deleted connection leaves nothing behind in this process either.
      forgetCustomCatalogsExcept(nextSettings.customBots.map((bot) => bot.id));
      if (workshopChanged) {
        workshopHost.refresh();
        broadcastWorkshopChanged();
      }
    }
    if ("theme" in state && typeof (state as { theme?: unknown }).theme === "string") {
      const theme = (state as { theme: string }).theme;
      if (theme === "system" || theme === "light" || theme === "dark" || theme === "workhorse") liveTheme = theme;
    }
    // The queue guards the write: writeState guards its own body, but a future
    // edit that throws before its try must not silently end every save after it.
    // The sweep trusts only chats the desk actually wrote. A save refused for
    // being empty, or superseded before it landed, never becomes its keep list.
    return stateSaves.enqueue(state).then((result) => {
      if (result?.written && Array.isArray(saved)) latestSavedSessions = saved;
      if (result?.written && saved && saved === latestSavedSessions) lastRuntimeSaveAt = submittedAt;
      return result;
    });
  });
  ipcMain.handle("state:save-drafts", (event, drafts: unknown) => {
    if (!fromDesk(event)) return;
    if (!drafts || typeof drafts !== "object" || Array.isArray(drafts)) return;
    withPerfCause("drafts:save", () => writeComposerDraftFile(statePath(), drafts));
  });
  // The event name is fixed here, not passed in: the renderer supplies the
  // detail and nothing else, so no caller can invent a log event. The detail is
  // capped for the same reason the log has a byte ceiling.
  ipcMain.handle("routing:record-decision", (_event, detail: unknown) => {
    if (typeof detail !== "string" || !detail.trim()) return;
    mainLog.record("routing:decision", detail.slice(0, 2000));
  });
  ipcMain.handle("localCompute:probe", (_event, hosts: unknown) =>
    probeLocalComputeHosts(
      Array.isArray(hosts) ? hosts as import("../src/lib/types").LocalComputeHostSettings[] : [],
    ),
  );

  // Pack on/off is renderer updateWorkshop → state:save only. Install, update, and remove change
  // the folder on disk; the timers re-plan and every window is told to re-read.
  const workshopInstalledChanged = () => {
    workshopHost.refresh();
    broadcastWorkshopChanged();
  };
  /**
   * Turn affected On packs off in liveSettings before refresh so the poller cannot
   * fetch new pack.json URLs under old grants. Renderer also clears when it sees reconfirmIds.
   */
  const workshopDisableForReconfirm = (candidateIds: string[]): string[] => {
    if (!candidateIds.length) return [];
    const { settings, reconfirmIds } = disablePacksForReconfirm(
      normalizeWorkshopSettings(liveSettings.workshop),
      candidateIds,
    );
    if (!reconfirmIds.length) return [];
    liveSettings = { ...liveSettings, workshop: settings };
    liveSettingsLoaded = true;
    return reconfirmIds;
  };
  const workshopId = (input: unknown): string =>
    input && typeof input === "object" && typeof (input as { id?: unknown }).id === "string" ? (input as { id: string }).id : "";
  ipcMain.handle("scores:read", () => botScores.view());
  ipcMain.handle("scores:refresh", () => botScores.refresh({ force: true }));
  ipcMain.handle("workshop:list", () => workshopHost.list());
  ipcMain.handle("workshop:view", () => workshopHost.view());
  ipcMain.handle("workshop:catalog", async () => {
    const view = await workshopCatalog.refresh();
    const doc = workshopCatalog.document();
    const forced: string[] = [];
    if (doc) {
      for (const item of listInstalledPacks(workshopPacksRoot())) {
        if (!item.ok) continue;
        if (catalogYankMatches(doc, item.pack.id, item.pack.version)) forced.push(item.pack.id);
      }
    }
    if (forced.length) {
      // Tombstone bites at refresh: force Off so yanked packs stop painting under old grants.
      workshopDisableForReconfirm(forced);
      return workshopCatalog.withYankForceOff(forced);
    }
    return view;
  });
  ipcMain.handle("workshop:install-catalog", async (_event, input: unknown) => {
    const id =
      input && typeof input === "object" && typeof (input as { id?: unknown }).id === "string"
        ? (input as { id: string }).id
        : "";
    // Bind from pin-verified catalog only — renderer cannot supply source/digest/summary.
    const entry = workshopCatalog.entryForInstall(id);
    if (!entry.ok) {
      const fixed =
        entry.reason === "Yanked from catalog" ||
        entry.reason === "Catalog expired" ||
        entry.reason === "Catalog unreachable" ||
        entry.reason === "catalog pin mismatch" ||
        entry.reason === "Pack not in catalog"
          ? entry.reason
          : "Pack refused";
      return { ok: false, reason: fixed };
    }
    let reconfirmIds: string[] = [];
    const result = await installCatalogEntry(
      { id: entry.ref.id, version: entry.ref.version, source: entry.ref.source, digest: entry.ref.digest },
      workshopPacksRoot(),
      fetch,
      {
        beforeReplace: ({ replacedIds }) => {
          reconfirmIds = workshopDisableForReconfirm(replacedIds);
        },
      },
    );
    if (!result.ok) return result;
    workshopInstalledChanged();
    return {
      ok: true,
      ids: result.ids,
      ...(result.sourcesChangedIds?.length ? { sourcesChangedIds: result.sourcesChangedIds } : {}),
      ...(result.versionChangedIds?.length ? { versionChangedIds: result.versionChangedIds } : {}),
      ...(reconfirmIds.length ? { reconfirm: true, reconfirmIds } : {}),
    };
  });
  ipcMain.handle("workshop:install-repo", async (_event, input: unknown) => {
    const url = input && typeof input === "object" && typeof (input as { url?: unknown }).url === "string" ? (input as { url: string }).url : "";
    let reconfirmIds: string[] = [];
    const result = await installFromRepo(url, workshopPacksRoot(), fetch, {
      // Add/replace: any On pack being overwritten must reconfirm (old grants must not survive the swap).
      beforeReplace: ({ replacedIds }) => {
        reconfirmIds = workshopDisableForReconfirm(replacedIds);
      },
    });
    if (!result.ok) return result;
    workshopInstalledChanged();
    return {
      ok: true,
      ids: result.ids,
      ...(result.sourcesChangedIds?.length ? { sourcesChangedIds: result.sourcesChangedIds } : {}),
      ...(reconfirmIds.length ? { reconfirm: true, reconfirmIds } : {}),
    };
  });
  ipcMain.handle("workshop:install-folder", async () => {
    const picked = await dialog.showOpenDialog({
      title: "Add a Workshop pack folder",
      buttonLabel: "Add pack",
      properties: ["openDirectory"],
    });
    if (picked.canceled || !picked.filePaths[0]) return { ok: false, reason: "canceled" };
    let reconfirmIds: string[] = [];
    const result = await installFromFolder(picked.filePaths[0], workshopPacksRoot(), {
      beforeReplace: ({ replacedIds }) => {
        reconfirmIds = workshopDisableForReconfirm(replacedIds);
      },
    });
    if (!result.ok) return result;
    workshopInstalledChanged();
    return {
      ok: true,
      ids: result.ids,
      ...(result.sourcesChangedIds?.length ? { sourcesChangedIds: result.sourcesChangedIds } : {}),
      ...(reconfirmIds.length ? { reconfirm: true, reconfirmIds } : {}),
    };
  });
  ipcMain.handle("workshop:remove", (_event, input: unknown) => {
    const result = removePack(workshopId(input), workshopPacksRoot());
    if (result.ok) workshopInstalledChanged();
    return result;
  });
  ipcMain.handle("workshop:check-update", (_event, input: unknown) => checkPackUpdate(workshopId(input), workshopPacksRoot()));
  ipcMain.handle("workshop:update", async (_event, input: unknown) => {
    let reconfirmIds: string[] = [];
    const result = await updatePack(workshopId(input), workshopPacksRoot(), fetch, {
      // Version change or sources change ⇒ Off + fresh Turn-on (no grant carry). Includes siblings.
      beforeReplace: ({ sourcesChangedIds, versionChangedIds }) => {
        const ids = Array.from(new Set([...sourcesChangedIds, ...versionChangedIds]));
        reconfirmIds = workshopDisableForReconfirm(ids);
      },
    });
    if (!result.ok) return result;
    workshopInstalledChanged();
    return {
      ok: true,
      ids: result.ids,
      ...(result.sourcesChangedIds?.length ? { sourcesChangedIds: result.sourcesChangedIds } : {}),
      ...(result.versionChangedIds?.length ? { versionChangedIds: result.versionChangedIds } : {}),
      ...(reconfirmIds.length ? { reconfirm: true, reconfirmIds } : {}),
    };
  });
  ipcMain.handle("workshop:reveal-collector", (_event, input: unknown) => {
    const target = workshopHost.collectorPath(workshopId(input));
    if (!target) return false;
    shell.showItemInFolder(target);
    return true;
  });
  const windowDrag = new Map<number, { offsetX: number; offsetY: number }>();
  const dragPoint = (raw: unknown): { screenX: number; screenY: number } | null => {
    if (!raw || typeof raw !== "object") return null;
    const screenX = (raw as { screenX?: unknown }).screenX;
    const screenY = (raw as { screenY?: unknown }).screenY;
    if (typeof screenX !== "number" || typeof screenY !== "number") return null;
    if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) return null;
    return { screenX, screenY };
  };
  ipcMain.on("window:drag-start", (event, raw: unknown) => {
    const point = dragPoint(raw);
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!point || !win || win.isDestroyed()) return;
    const [x, y] = win.getPosition();
    windowDrag.set(win.id, { offsetX: point.screenX - x, offsetY: point.screenY - y });
  });
  ipcMain.on("window:drag-move", (event, raw: unknown) => {
    const point = dragPoint(raw);
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!point || !win || win.isDestroyed()) return;
    const drag = windowDrag.get(win.id);
    if (!drag) return;
    win.setPosition(Math.round(point.screenX - drag.offsetX), Math.round(point.screenY - drag.offsetY));
  });
  ipcMain.on("window:drag-end", (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) windowDrag.delete(win.id);
  });
  ipcMain.handle("workshop:open-breakout", () => {
    const ok = workshopHost.openBreakout();
    broadcastWorkshopChanged();
    return ok;
  });
  ipcMain.handle("workshop:close-breakout", () => {
    workshopHost.closeBreakout();
    return true;
  });

  // Viewer file watchers per session
  const viewerWatchers = new Map<string, import("./viewer-watch").ViewerWatchHandle>();

  ipcMain.handle("viewer:watch-start", (_event, sessionId: unknown, folder: unknown) => {
    if (typeof sessionId !== "string" || typeof folder !== "string" || !folder.trim()) return false;
    viewerSession(readViewerState(), sessionId);
    const watchFolder = resolveViewerWatchFolder(readViewerState(), sessionId, folder);
    const previous = viewerWatchers.get(sessionId);
    if (previous) {
      previous.stop();
      viewerWatchers.delete(sessionId);
    }
    const handle = watchViewerFolder({
      folder: watchFolder,
      onFile: (fileEvent) => {
        liveDeskWindow()?.webContents.send("viewer:file-changed", {
          sessionId,
          path: fileEvent.path,
          format: fileEvent.format,
          type: fileEvent.type,
          initial: fileEvent.initial,
          scopeRoot: path.resolve(watchFolder, "..", ".."),
        });
      },
    });
    viewerWatchers.set(sessionId, handle);
    return true;
  });

  ipcMain.handle("viewer:watch-stop", (_event, sessionId: unknown) => {
    if (typeof sessionId !== "string") return;
    const handle = viewerWatchers.get(sessionId);
    if (handle) {
      handle.stop();
      viewerWatchers.delete(sessionId);
    }
  });

  ipcMain.handle("viewer:resolve-asset", (_event, href: unknown, cwd: unknown) => {
    if (typeof href !== "string") return null;
    const cwdStr = typeof cwd === "string" ? cwd : undefined;
    const resolved = resolveMediaProtocolFile(pathToMediaUrl(href, { cwd: cwdStr }));
    return resolved ? fs.realpathSync(resolved) : null;
  });

  ipcMain.handle("viewer:save-annotations", (_event, sessionId: unknown, annotations: unknown) => {
    viewerSession(readViewerState(), sessionId);
    return viewerHost.annotations.save(sessionId as string, annotations);
  });

  ipcMain.handle("viewer:load-annotations", (_event, sessionId: unknown) => {
    viewerSession(readViewerState(), sessionId);
    return viewerHost.annotations.load(sessionId as string);
  });

  ipcMain.handle("viewer:reply-request", (_event, reply: unknown) => viewerHost.reply(reply));
  ipcMain.handle("viewer:snapshot", async (_event, sessionId: unknown) => {
    viewerSession(readViewerState(), sessionId);
    const result = await viewerHost.handle({ action: "viewer", viewerOperation: "snapshot", fromSessionId: sessionId as string,
      toSessionId: sessionId as string, message: "snapshot", mode: "bots" });
    if ("error" in result) return { ok: false, error: result.error };
    return JSON.parse(result.text);
  });

  // safeLocalPath (media-src) refuses a path on another machine before any stat.
  // Open hands a file to whatever the OS runs for it, and the path came from a
  // pack's feed: only a picture or video of the row's kind is opened. Anything
  // else local is shown in its folder instead.
  ipcMain.handle("desk:open-local-path", async (_event, input: unknown, kind: unknown) => {
    const target = openableMediaPath(input, kind);
    if (!target) {
      const local = safeLocalPath(input);
      if (local) shell.showItemInFolder(local);
      return false;
    }
    const err = await shell.openPath(target);
    return !err;
  });
  ipcMain.handle("desk:reveal-local-path", (_event, input: unknown) => {
    const target = safeLocalPath(input);
    if (!target) return false;
    shell.showItemInFolder(target);
    return true;
  });
  ipcMain.handle("desk:open-local-file", async (event, input: unknown) => {
    if (!fromDesk(event)) return false;
    const target = openableLocalFilePath(input);
    if (!target) {
      const local = safeLocalPath(input);
      if (local) shell.showItemInFolder(local);
      return false;
    }
    const err = await shell.openPath(target);
    return !err;
  });
  // A chat link to a local .html/.htm page opens in the OS handler. Pictures
  // and videos stay on desk:open-local-path. A share is refused before any stat.
  ipcMain.handle("desk:open-local-html", async (_event, input: unknown) => {
    const target = openableHtmlPath(input);
    if (!target) return false;
    const err = await shell.openPath(target);
    return !err;
  });
  ipcMain.handle(
    "desk:run-verify",
    async (
      event,
      input: unknown,
    ): Promise<{ ok: boolean; exitCode: number | null; output: string; timedOut: boolean }> => {
      if (!fromDesk(event)) {
        return { ok: false, exitCode: 1, output: "Unauthorized verify call.", timedOut: false };
      }
      const row = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
      const command = typeof row.command === "string" ? row.command.trim() : "";
      const cwd = typeof row.cwd === "string" ? row.cwd.trim() : "";
      if (!command) return { ok: false, exitCode: 1, output: "Missing verify command.", timedOut: false };
      let validDir = false;
      try {
        validDir = Boolean(cwd && fs.existsSync(cwd) && fs.statSync(cwd).isDirectory());
      } catch {
        validDir = false;
      }
      if (!validDir) {
        return { ok: false, exitCode: 1, output: "Invalid working directory for verify.", timedOut: false };
      }
      const rawTimeout = typeof row.timeoutMs === "number" && Number.isFinite(row.timeoutMs) ? row.timeoutMs : 120_000;
      const timeoutMs = Math.max(2_000, Math.min(180_000, Math.round(rawTimeout)));
      const shellBin = process.platform === "win32" ? "cmd.exe" : "/bin/sh";
      const shellArgs = process.platform === "win32" ? ["/d", "/s", "/c", command] : ["-lc", command];
      return await new Promise((resolve) => {
        let settled = false;
        let timedOut = false;
        let tail = "";
        let killEscalation: NodeJS.Timeout | null = null;
        const appendTail = (chunk: Buffer | string) => {
          tail = (tail + chunk.toString()).slice(-4000);
        };
        let child: ChildProcess;
        try {
          child = spawn(shellBin, shellArgs, {
            cwd,
            env: deskToolEnv(),
            stdio: ["ignore", "pipe", "pipe"],
            detached: process.platform !== "win32",
          });
        } catch (err) {
          resolve({
            ok: false,
            exitCode: 1,
            output: err instanceof Error ? err.message : String(err),
            timedOut: false,
          });
          return;
        }
        const finish = (exitCode: number | null) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (killEscalation) clearTimeout(killEscalation);
          resolve({
            ok: !timedOut && exitCode === 0,
            exitCode,
            output: tail.trim().slice(-600),
            timedOut,
          });
        };
        const timer = setTimeout(() => {
          timedOut = true;
          try {
            if (process.platform !== "win32" && typeof child.pid === "number") {
              process.kill(-child.pid, "SIGTERM");
            } else {
              child.kill();
            }
          } catch {
            // ignore kill failure if already exited
          }
          killEscalation = setTimeout(() => {
            try {
              if (process.platform !== "win32" && typeof child.pid === "number") {
                process.kill(-child.pid, "SIGKILL");
              } else {
                child.kill("SIGKILL");
              }
            } catch {
              // ignore
            }
            finish(124);
          }, 1000);
        }, timeoutMs);
        child.stdout?.on("data", appendTail);
        child.stderr?.on("data", appendTail);
        child.once("error", (err) => {
          appendTail(err instanceof Error ? err.message : String(err));
          finish(1);
        });
        child.once("close", (code) => {
          finish(code);
        });
      });
    },
  );
  ipcMain.handle("localMedia:create", async (_event, input: unknown) => {
    const stateDir = path.join(app.getPath("userData"), "local-media-create");
    fs.mkdirSync(stateDir, { recursive: true });
    return invokeMediaCreate(
      {
        hosts: liveSettings.localCompute?.hosts ?? [],
        stateDir,
      },
      input,
    );
  });
  ipcMain.handle("jobs:sync", (event, sessions: unknown) => (fromDesk(event) ? jobEngine?.sync(sessions) ?? [] : []));

  ipcMain.handle("app:quit", () => app.quit());
  ipcMain.handle("app:check-update", () => checkAppUpdate());
  // A Dev desk may hear of a release; it never installs one over itself.
  ipcMain.handle("app:apply-update", (_event, version: unknown) =>
    applyAppUpdate(typeof version === "string" ? version : "", runtimeIdentity.userDataDirectory === WORKHORSE_DEV_USER_DATA_DIR),
  );
  ipcMain.handle("notify:desktop", (_event, payload: { title?: string; body?: string }) =>
    showDesktopNotice({
      title: typeof payload?.title === "string" ? payload.title : "",
      body: typeof payload?.body === "string" ? payload.body : "",
    }),
  );
  const collectDiagnostics = async () => {
    const runtimes = (await detectAgentRuntimes()).statuses;
    const detections = {
      grok: await detectGrokLogin(),
      codex: await detectCodexLogin(),
      claude: await detectClaudeLoginAsync(),
      cursor: await detectCursorLoginAsync(),
      gemini: { connected: false, binary: null },
      openclaw: { connected: runtimes.some((item) => item.runtimeId === "openclaw" && item.reachable), binary: runtimes.find((item) => item.runtimeId === "openclaw")?.binaryPath },
      hermes: { connected: runtimes.some((item) => item.runtimeId === "hermes" && item.reachable), binary: runtimes.find((item) => item.runtimeId === "hermes")?.binaryPath },
    };
    return withPerfCause("diagnostics", () =>
      buildSupportReport({
        state: currentDeskState(),
        version: APP_VERSION,
        userData: app.getPath("userData"),
        encryptionAvailable: !useVolatileCredentials() && safeStorage.isEncryptionAvailable(),
        detections,
      }),
    );
  };
  ipcMain.handle("diagnostics:collect", () => collectDiagnostics());
  ipcMain.handle("diagnostics:export", async () => {
    const result = await dialog.showSaveDialog({
      title: "Export Workhorse support information",
      defaultPath: `workhorse-support-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(result.filePath, JSON.stringify(await collectDiagnostics(), null, 2), "utf8");
    return { ok: true, path: result.filePath };
  });
  ipcMain.handle("grok:detect-login", () => detectGrokLogin());
  ipcMain.handle("codex:detect-login", () => detectCodexLogin());
  ipcMain.handle("codex:detect-runtime", () => detectCodexRuntime());
  ipcMain.handle("codex:list-native-threads", (_event, limit: unknown) =>
    listCodexNativeThreads(typeof limit === "number" ? limit : 12),
  );
  ipcMain.handle("codex:capabilities", (_event, projectRoot: unknown) =>
    codexCapabilitySummary(typeof projectRoot === "string" ? projectRoot : undefined),
  );
  ipcMain.handle("claude:detect-login", (_event, input?: { recheck?: unknown }) => {
    // Only the person's Recheck clears a refusal of the CLI login; the desk's
    // own re-detect after a refused call must not.
    if (input && typeof input === "object" && input.recheck === true) forgetClaudeRefusalWithoutToken();
    return detectClaudeLoginAsync();
  });
  /** Store a Claude token and let the next detect see it. Never logs the value. */
  const keepClaudeToken = (token: string): { ok: boolean; message?: string } => {
    try {
      credentialStore().put(token, CLAUDE_TOKEN_ID);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not store the token.";
      mainLog.record("claude-auth", `store failed ${message}`);
      return { ok: false, message };
    }
    // A stored token is a different token, so whatever refusal the desk was
    // holding no longer describes the login it has.
    resetClaudeTokenRejection();
    mainLog.record("claude-auth", "token stored");
    return { ok: true };
  };
  ipcMain.handle("claude:store-token", (_event, raw: unknown) => {
    const token = typeof raw === "string" ? raw.trim() : "";
    if (!looksLikeClaudeToken(token)) {
      return { ok: false, message: claudeTokenComplaint(token) ?? "That is not a Claude token." };
    }
    return keepClaudeToken(token);
  });
  ipcMain.handle("claude:setup-token", async (event) => {
    const cli = resolveClaudeCliBinary();
    if (!cli) return { ok: false, reason: "failed" as const, message: "Claude Code CLI not found." };
    mainLog.record("claude-auth", "setup-token started");
    const result = await runClaudeSetupToken({
      cli,
      onOutput: (data) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send("terminal:event", { type: "output", sessionId: CLAUDE_AUTH_SESSION, data });
        }
      },
    });
    if (!result.ok || !result.token) {
      mainLog.record("claude-auth", `setup-token ${result.reason ?? "failed"}: ${result.message ?? ""}`.trim());
      return { ok: false, reason: result.reason ?? "failed", message: result.message ?? "Sign-in failed." };
    }
    const kept = keepClaudeToken(result.token);
    if (!kept.ok) return { ok: false, reason: "failed" as const, message: kept.message };
    // Nothing to apply: the reader registered at startup reads the vault live,
    // so the next detect and the next Claude launch both see this token.
    return { ok: true };
  });
  ipcMain.handle("custom:detect", () => detectCustomLogin());
  ipcMain.handle("custom:models", async (_event, config: { baseUrl: string; apiKey: string }) => {
    return fetchCustomModels(config);
  });
  // The judge: score one finished mission report against its criteria. The
  // key stays here; the renderer sends text and gets a verdict or a reason.
  ipcMain.handle("custom:probe", async (_event, config: { baseUrl: string; apiKey: string; model: string; api?: "anthropic-messages" | "openai-completions" }) => {
    return probeCustomHttp(config);
  });

  /**
   * A bot's live URL and key, resolved here and never handed back.
   *
   * The renderer asks by bot id alone, so the two handlers below take nothing
   * secret in and return nothing secret out. Vault first, then the shell key an
   * OpenClaw install already holds for that host.
   */
  const botApiKey = (bot: Pick<CustomBot, "apiKey" | "credentialId" | "baseUrl">): string => {
    let apiKey = bot.apiKey?.trim() ?? "";
    if (!apiKey && bot.credentialId) {
      try {
        apiKey = credentialStore().get(bot.credentialId);
      } catch {
        apiKey = "";
      }
    }
    if (!apiKey && bot.baseUrl) {
      try {
        apiKey = openClawKeyForBaseUrl(bot.baseUrl);
      } catch {
        apiKey = "";
      }
    }
    return apiKey;
  };
  const endpointApiKey = (
    row: { apiKey?: string; credentialId?: string } | undefined,
    bot: Pick<CustomBot, "credentialId">,
    baseUrl: string,
    fallback: string,
  ): string => {
    const direct = row?.apiKey?.trim() ?? "";
    if (direct) return direct;
    const own = row?.credentialId?.trim();
    if (own && own !== (bot.credentialId ?? "").trim()) {
      const alt = botApiKey({ apiKey: "", credentialId: own, baseUrl });
      if (alt) return alt;
    }
    return fallback;
  };
  const customConfigForPrompt = (raw: CustomPromptInput): CustomPromptInput["config"] => {
    const config = { ...raw.config };
    const model = (typeof raw.model === "string" ? raw.model.trim() : "") || config.model;
    const botId = typeof raw.customBotId === "string" ? raw.customBotId.trim() : "";
    const bot = botId ? liveSettings.customBots.find((item) => item.id === botId) : undefined;
    if (!bot) return config;
    const row = model ? bot.endpoints?.[model] : undefined;
    if (!row?.baseUrl?.trim()) {
      if (!config.apiKey?.trim()) config.apiKey = botApiKey(bot);
      return config;
    }
    const endpoint = customEndpoint(bot, model);
    config.baseUrl = endpoint.baseUrl;
    config.apiKey = endpointApiKey(row, bot, endpoint.baseUrl, config.apiKey);
    return config;
  };
  const customBotCredential = (raw: unknown): { bot: CustomBot; apiKey: string } | undefined => {
    const botId = typeof raw === "string" ? raw.trim() : "";
    const bot = botId ? liveSettings.customBots.find((item) => item.id === botId) : undefined;
    if (!bot) return undefined;
    return { bot, apiKey: botApiKey(bot) };
  };

  /*
   * The judge borrows the Vercel bot's key the way a chat on it does: the
   * same resolution, here, and nothing secret goes back. Readiness answers
   * the Settings switch; report scores one finished mission report.
   */
  const judgeReadyNow = (enabled: boolean, bots: CustomBot[] = liveSettings.customBots) =>
    judgeReadiness({ enabled, bots, readKey: botApiKey });
  // The pane sends the bots it shows: this process learns of a saved bot only
  // after the persistence debounce, and a switch must not lag a save.
  ipcMain.handle("judge:readiness", async (_event, raw: { bots?: unknown }) => {
    const sent = Array.isArray(raw?.bots)
      ? raw.bots.filter(
          (item): item is CustomBot =>
            Boolean(item) && typeof item === "object" && typeof (item as CustomBot).id === "string" && typeof (item as CustomBot).baseUrl === "string" && typeof (item as CustomBot).model === "string",
        )
      : undefined;
    const ready = judgeReadyNow(true, sent ?? liveSettings.customBots);
    return ready.ready ? { ready: true, botId: ready.botId } : { ready: false, why: ready.why };
  });
  ipcMain.handle("judge:report", async (_event, raw: { criteria?: unknown; report?: unknown; truncated?: unknown; workerStatus?: unknown }) => {
    const criteria = Array.isArray(raw?.criteria)
      ? raw.criteria.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : [];
    const report = typeof raw?.report === "string" ? raw.report : "";
    const workerStatus = typeof raw?.workerStatus === "string" ? raw.workerStatus : undefined;
    const ready = judgeReadyNow(liveSettings.judge?.enabled === true);
    if (!ready.ready) return { why: ready.why, called: false };
    const outcome = await judgeReport({
      criteria,
      report,
      truncated: raw?.truncated === true,
      workerStatus,
      endpoint: ready.endpoint,
      log: (line) => mainLog.record("judge", line),
    });
    // The bot rides back either way: a call that gave no score may still have been billed.
    return { ...outcome, botId: ready.botId };
  });

  /*
   * Both handlers below reach a third-party host with a real credential, so
   * both refuse a disabled slot. Turning a bot off is how a person stops it
   * costing them anything, and opening Settings is not consent to spend on it
   * again.
   */
  ipcMain.handle("customBot:catalog", async (_event, payload: { botId?: unknown; refresh?: unknown }) => {
    const found = customBotCredential(payload?.botId);
    if (!found?.apiKey.trim()) return null;
    return (
      (await readCustomCatalog({
        botId: found.bot.id,
        baseUrl: found.bot.baseUrl,
        apiKey: found.apiKey,
        enabled: customBotEnabled(found.bot),
        refresh: payload?.refresh === true,
      })) ?? null
    );
  });

  ipcMain.handle("customBot:test-model", async (_event, payload: { botId?: unknown; model?: unknown }) => {
    const model = typeof payload?.model === "string" ? payload.model.trim() : "";
    const found = customBotCredential(payload?.botId);
    if (!found) return { ok: false, model, message: "That bot is gone.", latencyMs: 0 };
    if (!customBotEnabled(found.bot)) {
      return { ok: false, model, message: "This bot is off. Turn it on to test its models.", latencyMs: 0 };
    }
    if (!model) return { ok: false, model, message: "Name a model to test.", latencyMs: 0 };
    const endpoint = customEndpoint(found.bot, model);
    const row = found.bot.endpoints?.[model];
    const apiKey = endpointApiKey(row, found.bot, endpoint.baseUrl, found.apiKey);
    return testCustomModel({
      baseUrl: endpoint.baseUrl || found.bot.baseUrl,
      apiKey,
      model,
      api: found.bot.api,
    });
  });
  ipcMain.handle("mcp:probe", async (_event, serverName: unknown) => {
    const name = typeof serverName === "string" ? serverName.trim() : "";
    if (!name) return { ok: false, message: "Choose a saved MCP server.", tools: [] };
    const saved = currentSettings().mcpServers.find((server) => server.name === name);
    if (!saved) return { ok: false, message: "Save this MCP server before testing it.", tools: [] };
    return probeMcpServer(saved);
  });
  ipcMain.handle("apiTools:test", async (_event, rawTool: unknown) => {
    const normalized = normalizeApiTool(rawTool);
    if (!normalized) return { ok: false, message: "Enter a valid API tool name, HTTPS/local URL, and action." };
    const savedFromDesk = residentDesk
      ? (normalizeSettings(residentDesk.settings).apiTools ?? []).find((item) => item.id === normalized.id)
      : undefined;
    const saved = savedFromDesk?.credentialId
      ? savedFromDesk
      : (currentSettings().apiTools ?? []).find((item) => item.id === normalized.id);
    const tool: ApiToolConfig =
      normalized.apiKey?.trim() || !saved?.credentialId
        ? normalized
        : { ...normalized, credentialId: saved.credentialId };
    return testApiToolConfig({ tool, vault: credentialStore() });
  });
  /**
   * The custom half of the desk catalog, from what each enabled bot's host has
   * already published. This reads the cache and never waits on a host: a model
   * list must not be able to stall a boot.
   *
   * It does ask, in the background, for any bot whose answer has gone stale.
   * The fifteen-minute cache is the bound — at most one GET per host per
   * quarter hour, and only for a bot that is on and has a key — so the first
   * read after a launch shows the window saved on the bot and the host's own
   * number is there by the next refresh.
   */
  const customBotCatalogs = (): CustomBotCatalog[] => {
    const rows: CustomBotCatalog[] = [];
    for (const bot of liveSettings.customBots) {
      if (bot.enabled === false) continue;
      rows.push({ bot, catalog: cachedCustomCatalog(bot.id, bot.baseUrl) });
      const found = customBotCredential(bot.id);
      if (!found?.apiKey.trim()) continue;
      void readCustomCatalog({ botId: bot.id, baseUrl: bot.baseUrl, apiKey: found.apiKey }).catch(() => undefined);
    }
    return rows;
  };
  ipcMain.handle("models:list", async () => {
    const lists = await listVendorModelsAsync({ userData: app.getPath("userData"), customBots: customBotCatalogs() });
    // What the picker is served, Link lists too: the helper reads this file
    // instead of the vendor homes, so a model Codex or Claude added shows up
    // for a harness the same day it shows up here.
    rememberDeskCatalog(app.getPath("userData"), lists);
    return lists;
  });
  /** Seed rows plus what Claude last advertised. Anything else was typed. */
  const claudeModelListed = (model: string): boolean => {
    const raw = model.trim().toLowerCase();
    if (!raw) return true;
    // Compare what the launch will actually send. A seed family the person can
    // pick, such as an alias carrying a window suffix, resolves to a catalog id
    // before it reaches the vendor; checking the raw string called those
    // unlisted and refused a model the desk ships.
    const resolved = resolveClaudeModel(model).toLowerCase();
    // `cursorModelsOutput: null` keeps this off the Cursor CLI. Without it every
    // Claude prompt spawned `cursor-agent models` and waited up to four seconds
    // for a list this question does not use.
    return listVendorModels({ userData: app.getPath("userData"), cursorModelsOutput: null }).claude.some((row) => {
      const id = row.id.toLowerCase();
      const aliases = row.aliases?.map((alias) => alias.toLowerCase()) ?? [];
      return id === raw || id === resolved || aliases.includes(raw) || aliases.includes(resolved);
    });
  };
  ipcMain.removeHandler("grok:plan-usage");
  ipcMain.handle("grok:plan-usage", async () => {
    try {
      return await fetchGrokPlanUsage();
    } catch {
      return undefined;
    }
  });
  ipcMain.removeHandler("codex:plan-usage");
  ipcMain.handle("codex:plan-usage", async () => {
    try {
      return (await fetchCodexPlanUsage()) ?? null;
    } catch {
      return null;
    }
  });
  ipcMain.removeHandler("claude:plan-usage");
  ipcMain.handle("claude:plan-usage", async () => {
    try {
      return (await claudeMeter.read([])) ?? null;
    } catch {
      return null;
    }
  });
  ipcMain.removeHandler("cursor:plan-usage");
  ipcMain.handle("cursor:plan-usage", async () => {
    try {
      return (await cursorMeter.read([])) ?? null;
    } catch {
      return null;
    }
  });
  ipcMain.removeHandler("gemini:plan-usage");
  ipcMain.handle("gemini:plan-usage", async () => null);
  ipcMain.removeHandler("cursor:ledger-events");
  ipcMain.handle("cursor:ledger-events", async (_event, raw?: { startDate?: number; endDate?: number }) => {
    try {
      return (
        (await runDeskJob(meterEntry, {
          type: "cursorLedger",
          startDate: typeof raw?.startDate === "number" ? raw.startDate : undefined,
          endDate: typeof raw?.endDate === "number" ? raw.endDate : undefined,
        })) ?? null
      );
    } catch {
      return null;
    }
  });
  ipcMain.removeHandler("custom:plan-usage");
  ipcMain.handle("custom:plan-usage", async (_event, raw: { baseUrl?: string; apiKey?: string; model?: string; credentialId?: string }) => {
    try {
      let apiKey = typeof raw?.apiKey === "string" ? raw.apiKey : "";
      const credentialId = typeof raw?.credentialId === "string" ? raw.credentialId.trim() : "";
      if (!apiKey.trim() && credentialId) {
        try {
          apiKey = credentialStore().get(credentialId);
        } catch {
          apiKey = "";
        }
      }
      const baseUrl = typeof raw?.baseUrl === "string" ? raw.baseUrl : "";
      if (!apiKey.trim() && baseUrl) {
        try {
          apiKey = openClawKeyForBaseUrl(baseUrl);
        } catch {
          apiKey = "";
        }
      }
      return (
        (await fetchCustomPlanUsage({
          baseUrl,
          apiKey,
          model: typeof raw?.model === "string" ? raw.model : undefined,
          grokBotLeftoverPath: grokBotLeftoverPath(app.getPath("userData")),
        })) ?? null
      );
    } catch {
      return null;
    }
  });

  const dispatched = (
    origin: Electron.WebContents, provider: import("../src/lib/types").ProviderId,
    input: GrokPromptInput | CustomPromptInput,
  ) => {
    if (!input.assistantId) return;
    const receipt: import("../src/lib/turn-receipts").Dispatch = {
      type: "dispatch", provider, sessionId: input.sessionId, assistantId: input.assistantId,
      model: input.model, effort: input.effort, mode: input.mode, sandbox: input.sandbox,
      servers: input.mcpServers?.length ?? 0, contextWindow: "contextWindow" in input ? input.contextWindow : undefined,
    };
    sendToDesk(origin, provider + ":event", receipt);
  };

  ipcMain.handle("codex:prompt", async (event, raw: CodexPromptInput) => {
    const input: CodexPromptInput = withCursorMcpHandoff("codex", {
      ...raw,
      cwd: requireSessionCwd(raw.cwd),
    });
    dispatched(event.sender, "codex", input);
    const result = await codexHost.prompt(input, (payload) => {
      try {
        sendToDesk(event.sender, "codex:event", input.assistantId ? { ...payload, assistantId: input.assistantId } : payload);
      } catch (error) {
        console.error("workhorse codex event send failed", error);
      }
    });
    return result;
  });

  ipcMain.handle("codex:answer-permission", (_event, payload: { requestId: string; answer: PermissionAnswer }) => {
    return codexHost.answerPermission(payload.requestId, payload.answer);
  });

  ipcMain.handle("codex:cancel", (_event, sessionId: string) => {
    cancelComputerWaits(sessionId);
    codexHost.cancel(sessionId);
  });

  const claudeHost = new ClaudeSessionHost();
  disposeAtQuit("claude", () => claudeHost.disposeAll());
  ipcMain.handle("claude:prompt", async (event, raw: ClaudePromptInput) => {
    const input: ClaudePromptInput = withCursorMcpHandoff("claude", {
      ...raw,
      cwd: requireSessionCwd(raw.cwd),
      unlistedModel: !claudeModelListed(raw.model),
    });
    dispatched(event.sender, "claude", input);
    return await claudeHost.prompt(input, (payload) => {
      if (payload.type === "vendor-models") rememberVendorModels(app.getPath("userData"), payload.provider, payload.models);
      try {
        sendToDesk(event.sender, "claude:event", input.assistantId ? { ...payload, assistantId: input.assistantId } : payload);
      } catch (error) {
        console.error("workhorse claude event send failed", error);
      }
    });
  });
  ipcMain.handle("claude:answer-permission", (_event, payload: { requestId: string; answer: PermissionAnswer }) => {
    return claudeHost.answerPermission(payload.requestId, payload.answer);
  });
  ipcMain.handle("claude:cancel", (_event, sessionId: string) => {
    cancelComputerWaits(sessionId);
    claudeHost.cancel(sessionId);
  });

  ipcMain.handle("cursor:detect-login", () => detectCursorLoginAsync());
  const cursorHost = new CursorSessionHost();
  disposeAtQuit("cursor", () => cursorHost.disposeAll());

  const runtimes = new RuntimeLeases({
    grok: grokHost, codex: codexHost, claude: claudeHost, cursor: cursorHost,
  }, () => ({
    current: residentDesk?.sessions, saved: latestSavedSessions,
    savedAt: lastRuntimeSaveAt, pending: residentDesk?.pending,
  }), Date.now, (id, sessionId, pid) => terminalHost.retryStop(id, sessionId, pid));
  const sweep = setInterval(() => {
    void runtimes.sweep().then(results => {
      if (results.length) mainLog.record("runtime:idle", `released=${results.filter(r => r.ok).length} attempted=${results.length}`);
    }).catch(() => mainLog.record("runtime:idle", "idle check failed"));
  }, 15_000);
  sweep.unref();
  disposeAtQuit("runtime-sweep", () => clearInterval(sweep));
  ipcMain.handle("runtime:snapshot", (event, measure: unknown) => {
    if (!fromDesk(event)) throw new Error("Runtime activity is available only in the desk.");
    return runtimes.snapshot(measure === true);
  });
  ipcMain.handle("runtime:action", (event, id: unknown, action: RuntimeAction) => {
    if (!fromDesk(event) || typeof id !== "string" || !["pin", "unpin", "release", "retry"].includes(action)) {
      return { ok: false, message: "Invalid runtime request." };
    }
    return runtimes.act(id, action);
  });
  ipcMain.handle("cursor:prompt", async (event, raw: CursorPromptInput) => {
    const input: CursorPromptInput = {
      ...raw,
      cwd: requireSessionCwd(raw.cwd),
    };
    dispatched(event.sender, "cursor", input);
    const result = await cursorHost.prompt(input, (payload) => {
      try {
        sendToDesk(event.sender, "cursor:event", input.assistantId ? { ...payload, assistantId: input.assistantId } : payload);
      } catch (error) {
        console.error("workhorse cursor event send failed", error);
      }
    });
    return result;
  });
  ipcMain.handle("cursor:answer-permission", (_event, payload: { requestId: string; answer: PermissionAnswer }) => {
    return cursorHost.answerPermission(payload.requestId, payload.answer);
  });
  ipcMain.handle("cursor:cancel", (_event, sessionId: string) => {
    cancelComputerWaits(sessionId);
    cursorHost.cancel(sessionId);
  });

  ipcMain.handle("gemini:detect-login", () => ({
    connected: false,
    launchable: false,
    needsAuth: false,
    binary: null,
    launchBlocker: GEMINI_LOGIN_REMOVED,
  }));
  ipcMain.handle("gemini:prompt", async () => {
    throw new Error(GEMINI_LOGIN_REMOVED);
  });
  ipcMain.handle("gemini:answer-permission", () => false);
  ipcMain.handle("gemini:cancel", () => undefined);

  const customHost = new CustomSessionHost();

  /**
   * The runs this process is still carrying, asked by a reopened window before
   * it decides anything died. Registered here, below every host, so the
   * handler can never be reached before one of them exists.
   */
  ipcMain.handle("runs:live", () => [
    ...new Set([
      ...claudeHost.liveSessionIds(),
      ...codexHost.liveSessionIds(),
      ...cursorHost.liveSessionIds(),
      ...grokHost.liveSessionIds(),
      ...customHost.liveSessionIds(),
    ]),
  ]);

  ipcMain.handle("custom:prompt", async (event, raw: CustomPromptInput) => {
    const input = withCursorMcpHandoff("custom", { ...raw, cwd: requireSessionCwd(raw.cwd), config: customConfigForPrompt(raw) });
    dispatched(event.sender, "custom", input);
    const result = await customHost.prompt(input, (payload) => {
      try {
        sendToDesk(event.sender, "custom:event", input.assistantId ? { ...payload, assistantId: input.assistantId } : payload);
      } catch (error) {
        console.error("workhorse custom event send failed", error);
      }
    });
    return result;
  });
  ipcMain.handle("custom:cancel", (_event, sessionId: string) => {
    cancelComputerWaits(sessionId);
    customHost.cancel(sessionId);
  });
  ipcMain.handle("custom:answer-permission", (_event, payload: { requestId: string; answer: PermissionAnswer }) => {
    return customHost.answerPermission(payload.requestId, payload.answer);
  });

  ipcMain.handle("grok:prompt", async (event, raw: GrokPromptInput) => {
    const input: GrokPromptInput = withCursorMcpHandoff("grok", {
      ...raw,
      cwd: requireSessionCwd(raw.cwd),
    });
    dispatched(event.sender, "grok", input);
    const result = await grokHost.prompt(input, (payload) => {
      try {
        // The session survives Steer. Bind each callback to the prompt that owns it.
        sendToDesk(event.sender, "grok:event", input.assistantId ? { ...payload, assistantId: input.assistantId } : payload);
      } catch (error) {
        console.error("workhorse grok event send failed", error);
      }
    });
    return result;
  });

  ipcMain.handle("grok:answer-permission", (_event, payload: { requestId: string; answer: PermissionAnswer }) => {
    return grokHost.answerPermission(payload.requestId, payload.answer);
  });

  ipcMain.handle("grok:cancel", (_event, sessionId: string) => {
    cancelComputerWaits(sessionId);
    grokHost.cancel(sessionId);
  });

  ipcMain.handle("grok:compact", async (event, raw: GrokCompactInput) => {
    const input: GrokCompactInput = withCursorMcpHandoff("grok", {
      ...raw,
      cwd: requireSessionCwd(raw.cwd),
    });
    return grokHost.compact(input, (payload) => {
      try {
        sendToDesk(event.sender, "grok:event", payload);
      } catch (error) {
        console.error("workhorse grok event send failed", error);
      }
    });
  });

  ipcMain.handle("grok:session-info", async (_event, sessionId: string) => {
    if (typeof sessionId !== "string" || !sessionId.trim()) return null;
    try {
      return await grokHost.sessionInfo(sessionId);
    } catch {
      return null;
    }
  });

  ipcMain.handle("grok:context-window", (_event, sessionId: string, tokens: number, model?: string) => {
    if (typeof sessionId !== "string" || !sessionId.trim() || !Number.isFinite(tokens)) return { status: "rejected" };
    return grokHost.preferContextWindow(sessionId, tokens, model);
  });

  ipcMain.handle("grok:fork", async (event, raw: GrokPromptInput) => {
    const input = withCursorMcpHandoff("grok", { ...raw, cwd: requireSessionCwd(raw.cwd) });
    try {
      return await grokHost.fork(input, (payload) => {
        try {
          sendToDesk(event.sender, "grok:event", payload);
        } catch (error) {
          console.error("workhorse grok event send failed", error);
        }
      });
    } catch {
      return {};
    }
  });

  ipcMain.handle("grok:rewind", async (event, raw: GrokPromptInput & { keepUserIndex: number }) => {
    const input = withCursorMcpHandoff("grok", {
      ...raw,
      cwd: requireSessionCwd(raw.cwd),
    });
    try {
      return await grokHost.rewind(input, (payload) => {
        try {
          sendToDesk(event.sender, "grok:event", payload);
        } catch (error) {
          console.error("workhorse grok event send failed", error);
        }
      });
    } catch {
      return { reset: false, rewound: false };
    }
  });

  debugStartup("creating window");
  bootStep("window", createWindow);
  setDockIcon();

  app.on("activate", () => {
    // The breakout can outlive the desk on macOS; it is not a desk to come back to.
    if (!liveDeskWindow()) createWindow();
    setDockIcon();
  });
}).catch((error) => {
  /*
   * A throw above used to end here as an unhandled rejection, with no window
   * made and the single-instance lock still held: the app sat running and
   * every relaunch focused a window that did not exist. Say what failed and let
   * go of the lock, so the next launch can try again.
   */
  mainLog.record("ready", `failed ${faultDetail(error)}`);
  console.error("workhorse could not start", error);
  if (liveDeskWindow()) return;
  process.exitCode = 1;
  // The packaged learning smoke has nobody to dismiss a dialog.
  if (!process.argv.includes("--workhorse-learning-smoke")) {
    dialog.showErrorBox(
      "Workhorse could not start",
      `${error instanceof Error ? error.message : String(error)}\n\nThe details are in the desk's main log.`,
    );
  }
  app.quit();
});

/**
 * How long quit will wait for the save chain. Long enough for a 46MB write on a
 * slow disk, short enough that a wedged one cannot hold the app open.
 */
const QUIT_DRAIN_MS = 5_000;
let quitDrained = false;
let draining = false;

/**
 * `state:save` returns as soon as the write is *queued*, not written. Quitting
 * without waiting threw away every save still on the chain — accepted by the
 * desk, acknowledged to the person, never on disk. Wait for it, then flush the
 * file, because the last save before a quit is a hot save and hot saves skip
 * the flush by design: nothing comes after it to catch the bytes.
 *
 * Bounded on purpose. A save that will not finish must not become a desk that
 * will not close.
 */
async function drainStateForQuit(): Promise<void> {
  const started = Date.now();
  // Drain alongside the save. One budget for all trees, including tools
  // outside a vendor host and releases already underway.
  const processDrain = drainProcessStops(QUIT_DRAIN_MS);
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      stateSaves.idle(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, QUIT_DRAIN_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
  const drained = Date.now() - started;
  try {
    await syncFileInPlace(statePath());
  } catch {
    /* nothing left to do about it at quit */
  }
  const unconfirmed = await processDrain;
  mainLog.record("shutdown", `reason=quit drained_ms=${drained} timed_out=${drained >= QUIT_DRAIN_MS} unconfirmed_groups=${unconfirmed}`);
}

app.on("before-quit", (event) => {
  // A second quit request during the drain must not bypass the budget.
  if (draining) {
    event.preventDefault();
    return;
  }
  if (quitDrained) return;
  quitDrained = true;
  sweepGuard.cancel();
  stopMacDictation();
  learningCloser?.pause();
  beginProcessShutdown();
  learningCloser?.close();
  // Every host that registered itself, in the order it was built. One that
  // throws must not keep the rest of them open.
  for (const disposer of quitDisposers) {
    try {
      disposer.close();
    } catch (error) {
      mainLog.record("before-quit", `dispose failed host=${disposer.name} ${faultDetail(error, 1)}`);
    }
  }
  jobEngine?.dispose();
  /*
   * Then the backstop, and it is not decoration: the custom bots have no
   * disposeAll to register — their children are shells, held by no host at all —
   * and neither does any vendor's shell. Every launch is on the registry, so
   * whatever the disposals left running is taken here by its group.
   */
  const stopped = stopTrackedProcessGroups();
  if (stopped) mainLog.record("proc:stopping", `quit groups=${stopped}`);
  // After the disposals, so Lane 0's guard keeps every one of them behind the
  // second-pass return, and once per quit rather than once per handler run.
  mainLog.record("before-quit", memoryDetail());
  event.preventDefault();
  draining = true;
  void drainStateForQuit().finally(() => {
    draining = false;
    app.quit();
  });
});

app.on("will-quit", () => {
  mainLog.record("will-quit", `uptime_ms=${Math.round(process.uptime() * 1000)}`);
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

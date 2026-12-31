import { deskCss } from "./desk-css";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { execFileSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import {
  applyCompactUsage,
  classifyAcpUpdate,
  consumeAcpMessages,
  extractAvailableCommands,
  extractCompactEvent,
  extractSessionTitle,
  extractToolEvent,
  extractUpdateText,
  isAcpRpcReply,
  isAcpSessionUpdateMethod,
  isVendorRefusalEnvelope,
  isVendorRefusalResult,
  parseVendorErrorEnvelope,
  partitionAcpBatch,
  redactVendorRefusal,
  truncateForReason,
  parseGrokUsage,
  parseRewindPoints,
  pickPermissionOptionId,
  textFromContent,
  updateKind,
} from "../electron/grok-agent";
import { GrokSessionHost, isWorkerRuntime, shouldLoadVendorSession } from "../electron/grok-host";
import { parseGrokPlanUsage } from "../electron/grok-plan";
import { parseCodexPlanUsage } from "../electron/codex-plan";
import { detectGrokLogin } from "../electron/grok-login";
import { titleFromRecord } from "../electron/grok-title";
import { listDropFiles } from "../electron/drop-files";
import {
  deskPath,
  discoverRipgrepDirs,
  ensureDeskRipgrep,
  extraDeskDirs,
  parseRegPathValue,
  readWindowsPersistedPath,
  resolveDeskBinary,
  resolveRipgrep,
  withDeskToolEnv,
  withoutWorkhorsePrivateEnv,
  workhorseToolBin,
} from "../electron/desk-path";
import {
  GROK_EFFORT_GATES,
  GROK_EFFORT_INPUTS,
  GROK_MODELS,
  WORKHORSE_CLIENT_CAPABILITIES,
  WORKHORSE_SESSION_RULES,
  buildGrokLaunchSpec,
  grokSpawnArgs,
  mergeMcpServers,
  resolveGrokEffort,
  resolveGrokPermissionMode,
  toAcpMcpEnv,
  workhorseMcpScript,
  workhorseMcpServer,
  isElectronAppCommand,
} from "../electron/grok-launch";
import { spawnDispatchStarted } from "../electron/custom-host";
import {
  handleWorkhorseRpc,
  nestedTimeoutNote,
  parseCreateProjectLive,
  parseRenameProjectLive,
  setWorkhorseDeskAsk,
  withSpawnNote,
} from "../electron/workhorse-mcp";
import { startWorkhorseBridge } from "../electron/workhorse-bridge";
import { mediaFileCandidates } from "../electron/media-src";
import { estimateChatContext, parseSessionContext } from "../src/lib/context-stats";
import { buildSessionPreface, buildVendorPreface, composeVendorPrompt, withVendorPreface } from "../src/lib/context-preface";
import { CREW_STATUS_HINT, CURSOR_SESSION_RULES, DEBUG_MODE_HINT, DESK_SPAWN_LAW, CUSTOM_HTTP_SESSION_RULES, DESK_BOT_TURN_HINT, HANDOFF_TURN_HINT, LOOSE_DELETE_HINT, MISSION_MODE_HINT, ORCHESTRATE_MODE_HINT, SPAWN_TURN_HINT, WORKER_SESSION_RULES, crewModeLabel, looksLikeCrewImpatience, looksLikeDeskBotRequest, looksLikeGoalCommand, looksLikeHandoffRequest, looksLikeLooseDeleteRequest, looksLikePermissionQuestion, looksLikePreviewQuestion, looksLikeSpawnRequest, looksLikeWorkerBrief, orchestrationEnabled, orderedCrewModes, PERMISSION_TURN_HINT, PREVIEW_TURN_HINT, toggleCrewMode, withCrewModeHint, withCrewStatusHint, withDeskBotHint, withHandoffHint, withLooseDeleteHint, withPermissionHint, withSpawnHint, withCustomPeerHint, CUSTOM_HTTP_PEER_HINT, CUSTOM_HTTP_WORKER_RULES } from "../src/lib/workhorse-rules";
import { applySessionElevation, applySessionModelChange, applySessionPolicyChange, brainCaption, brainStamp, formatChatSidebar, isSessionIntro, messageBrain, normalizeMessage, normalizeSession, stampUnstampedMessages, vendorSessionForSend } from "../src/lib/session";
import { workerSidebarLabel } from "../src/ui/ChatRow";
import { buildAcpPrompt, droppedFromPickerFile, groupAttachments, imageMime, normalizeImages, shouldSkipDropDir } from "../src/lib/images";
import { catalogSessions, existingPeerReply, findSession, findSessionForLink, formatPeerPrompt, matchListedChat, peerPromptParts, sameSessionCrew, sessionTranscript } from "../src/lib/session-bridge";
import {
  admitSpawn,
  collectChildAgentReports,
  deskRoleOf,
  formatSubagentPrompt,
  formatWorkerPrompt,
  descendantSessionIds,
  isHiddenSession,
  isSpawnOnlyPrompt,
  nestedSpawnError,
  nextMissionIteration,
  normalizeAgentRun,
  normalizeMissionIteration,
  overlappingAgentFiles,
  parentHasRunningChildren,
  maxRootWorkers,
  MIN_ROOT_WORKERS,
  rootSpawnError,
  scopedChildAgentIds,
  resolveModelHint,
  resolveSpawnSpec,
  shouldSpawnInsteadOfAsk,
  SPAWN_ONLY_PROMPT_ERROR,
  spawnExclusions,
  spawnWaitsForReply,
  shouldAutoRouteSpawn,
  subagentTurns,
  toolsForDeskRole,
  UNBOUND_SPAWN_ERROR,
  vendorTextForSpawn,
  assertAgentPathWrite,
  withSubagentStatus,
  workerReportedBlocked,
  workerStatusSnapshot,
  workerFollowThrough,
  WORKER_SPAWN_ERROR,
} from "../src/lib/subagents";
import { addLineupRow, applyChildIdleSync, applyJoinRateLimitRetry, applyLineupChildFinish, applyLineupTurnBreak, awaitAgentsWaits, emptyLineup, formatAwaitAgentsSnapshot, handOverLineup, JOIN_MAX_ATTEMPTS, joinDelayMs, LINEUP_FINISHED_NOTICE, lineupIsTerminal, lineupJoinFallback, lineupJoinPrompt, lineupSnapshot, lineupSynthesizePrompt, maybeEnqueueLineupJoin, nestProjectChats, queueWakeDelayMs, normalizeLineup, reconcileIdleChildren, reconcilePersistedLineups, setLineupRowStatus, stampLineupUserText } from "../src/lib/lineup";
import { looksLikeDispatchCheckBack, looksLikeUnfinishedDeskTurn as looksLikeUnfinishedCustomTurn, shouldEndDispatchTurn } from "../electron/custom-host";
import { askViaInbox, interpretPeerAskHttp, isRetryablePeerAskTransport, peerAskTimeoutMs, readBridgeRecord, watchPeerInbox, writeBridgeRecord } from "../electron/peer-inbox";
import {
  COMMANDS,
  GROK_SHELL_COMMANDS,
  commandContinuesToVendor,
  commandNeedsInput,
  commandsForSession,
  commandsFromSkills,
  filterCommands,
  invokeSkillPrompt,
  matchCommand,
  mergeCommands,
  splitGoalCommand,
} from "../src/lib/commands";
import { applyGoalCommand, goalCommandForAction, goalDisplay, goalDisplayForSession, goalHaltsVendor, goalVendorPrompt, grokGoalAfterTurnIdle, parseGoalInput, parseGrokGoalLine } from "../src/lib/goal";
import { nextGoalForSend, planHaltForward, prepareVendorSend, vendorTerminalAction } from "../src/lib/vendor-send";
import { advertisedClaudeWindow, advertisedCodexWindow, applyVendorCatalog, contextWindowFor, defaultModel, effortStopAt, effortStopPos, effortsFor, MODEL_CATALOG, modelName, normalizeModelId, parseEffort, resetVendorCatalog, shortModelName, usageToneForModel } from "../src/lib/models";
import { safeExternalUrl } from "../src/lib/open-external";
import { workhorseUserDataOverride, workhorseVolatileCredentials } from "../src/lib/user-data";
import {
  WORKHORSE_APP_ID,
  WORKHORSE_BUILD_MARKER,
  WORKHORSE_DEV_APP_ID,
  WORKHORSE_DEV_USER_DATA_DIR,
  WORKHORSE_USER_DATA_DIR,
  installedWorkhorseBuildChannel,
  parseWorkhorseBuildChannel,
  tryInstallWouldReplaceProduction,
  workhorseInstallTarget,
  workhorseRuntimeIdentity,
} from "../src/lib/app-identity";
import { applyWorkhorseToggle, isTheme, nextTheme, resolvedTheme, SETTINGS_THEME_CHOICES } from "../src/lib/theme";
import { listVendorModels, parseCodexModelsCache, parseCursorModelsOutput, parseGrokModelsCache, reconcileCursorModels } from "../electron/vendor-models";
import { applyFailedPeerAsk, collapseThoughtDisplay, collapseToolText, failPeerAskMessages, finishOpenToolMessages, formatToolLine, mergeThoughtText, shortDisplayPath, stripRepeatedThought, thoughtGrows, toolIsFinished, upsertCompactMessage, upsertThoughtMessage, upsertToolMessage } from "../src/lib/grok-events";
import {
  joinChatText,
  parseChatMarkdown,
  parseFactLine,
  parseInline,
  mergeStreamedText,
  unsquashSentences,
  parseMarkdownTable,
  isTableChromeLine,
  peelAskMarkup,
  peelPlanningPreamble,
  peelThinkTags,
  splitThoughtFromOutput,
  stripOutputFromThought,
  wrapMarkdown,
} from "../src/lib/markdown";
import { applyPermissionAnswer, autoAllowPermission, classifyPermissionTool, classifyElevation, deskClampNote, describeElevation, elevationForBlock, enqueuePermission, grantedPolicyAnswer, inboundAccess, isQuietDeskTool, lineageGrant, looksLikeDelegationTool, looksLikeSearchOnly, looksLikeShellTool, looksLikeWriteTool, parseElevationInput, pathOwnerMode, permissionGrantKey, permissionPolicyAnswer, permissionResumeStatus, promptOwner, vendorLaunchMode, workerAccess, workerGrant, workerTightening } from "../src/lib/permissions";
import { detectClaudeAccessDefaults, detectCursorAccessDefaults, detectGrokAccessDefaults } from "../electron/vendor-access";
import { normalizePermissionGrants } from "../src/lib/permission-grants";
import { appendUserMessage, applyComposerDrafts, applyDeleteDeskChat, applyDeleteLooseDeskChats, applyDeleteWave, applyRenameDeskChat, archiveChat, autoRenameChat, canPlaceInProject, deleteChat, deleteChatGuard, deleteWorkerChats, dropDrafts, dropQueuedPrompt, enqueuePrompt, findListedChat, forkChat, omitQueuedUserMessages, forkTitle, formatLastTalked, hasComposerDraft, hiddenProjectChatCount, isDraftChat, isLooseDeleteScope, lastProjectChat, lastTalkedAt, lastUserMessage, listedChats, clearSidebarClocks, noteSidebarLive, sidebarTalkedAt, defaultInboundParentId, messagesThrough, moveChat, openDraft, activeProjectChat, pinnedCollapsedChat, PROJECT_CHAT_LIMIT, renameChat, resolveListedChat, rewindToUserMessage, shiftQueuedPrompt, visibleProjectChats, workersFoldOpen } from "../src/lib/chats";
import { applyArchiveProject, applyCreateWorkhorseProject, applyDeleteProject, applyProjectChatFate, applyRenameDeskProject, applyReorderProjects, emptyProject, findProjectByQuery, projectForSpawn, renameTookOnDesk, visibleProjectNames } from "../src/lib/project";
import { agentSystemsFromInboundSelect, applyUpdateStockBot, DEFAULT_SETTINGS, deskInk, deskLabel, firstAttachedChoice, hasAttachedLlm, inboundParentSelectValue, keepVendorAccessDefaults, normalizeDeskAccess, normalizeSettings, vendorAttachedForSession, vendorEnabled, vendorLabel, vendorTint } from "../src/lib/settings";
import { customBotEnabled } from "../src/lib/custom-bots";
import { COUNT_MS, COUNT_SNAP, countAt, countMotion, countToward, shouldSnapCount } from "../src/lib/count";
import { buildFileDiff, countLineChanges, formatDiffStat, lineDiff } from "../src/lib/file-diff";
import { findSourceFile, isAbsolutePath, readFileDiff } from "../electron/project-diff";
import { citedAbsolutePaths, editSearchRoots, fileFolderFromPath, formatEditWhen, harvestFilePath, holdEditStats, isDirectoryEditPath, isWriteToolTitle, looksLikeSourceFile, markStatsFetched, mergeEdits, pathFromNearbyWrite, pathFromWriteTool, pathsNeedingStats, planEditStatsHarvest, projectEdits, projectFileChanges, projectWritesKey, sameEditPath, startEditStatsHarvest, statForPath, stripPathSizeSuffix, takeEditStatsChunk, writeChangeKind } from "../src/lib/project-edits";
import { autoTitleForSend, isWorkhorseInstructionTitle, looksLikeIntentTitle, looksLikePing, looksLikePromptSlice, suggestedTitleForSession, titleAcceptsVendor, titleFromIntent, titleFromPrompt, titleNeedsUpgrade } from "../src/lib/titles";
import { isVendorRateLimitError, vendorFailedMessage } from "../src/lib/vendor-bridge";
import { BROWSER_PANE, clampPaneWidth, FILE_PANE, SIDEBAR_PANE, THREAD_PANE, WORKSHOP_PANE } from "../src/lib/pane";
import { composerMaxHeightPx, fitComposerField, isComposerTypeToFocus, keepsComposerKey, pinComposerInput } from "../src/ui/Composer";
import { selectSurface, titlebarLabel } from "../src/lib/surface";
import {
  applyCut,
  applyPaste,
  applySelectAll,
  canCopy,
  canCut,
  canPaste,
  canSelectAll,
  clampMenuPosition,
  clipboardInsert,
  EDIT_MENU_ITEMS,
  editMenuShortcut,
  readClipboardText,
  selectedText,
} from "../src/lib/edit-menu";
import {
  canonicalToolKey,
  chatLinksFromSessions,
  describePeerTool,
  formatPermissionDetail,
  permissionActionLabel,
  prettyToolStatus,
  prettyToolTitle,
  talkingToSummary,
} from "../src/lib/tool-labels";
import {
  createMediaPaintQueue,
  enqueueMediaPaint,
  resetMediaPaint,
} from "../src/lib/media-paint";
import {
  closedWorkSummary,
  crewNamesFromTitles,
  displayWorkSteps,
  earlierWorkLabel,
  formatWorked,
  namedCrewSummary,
  namedWorkSummary,
  groupTranscript,
  groupWorkRows,
  isActiveWorkRow,
  lastReplyIndex,
  nextTranscriptPaintStart,
  TRANSCRIPT_FIRST_PAINT,
  TRANSCRIPT_LEAD_PX,
  TRANSCRIPT_LOOKAHEAD,
  TRANSCRIPT_PAINT_CHUNK,
  packWorkRows,
  playWorkEvents,
  transcriptPaintStart,
  resolveWorkedMs,
  thoughtForReply,
  workPopState,
  workStepKinds,
  type WorkStreamEvent,
} from "../src/lib/turns";
import type { ChatMessage, DeskAccess, PermissionMode, PermissionRequest, Session } from "../src/lib/types";
import {
  addUsageDraft,
  applyUsageContext,
  collapseInflatedUsage,
  finalizeTurnUsage,
  mergeUsageDraft,
  repairInflatedTurn,
  contextFromEvent,
  occupancyFromUsage,
  eventTotal,
  modelsForProvider,
  customBotUsageEvents,
  deskUsageCards,
  leftoverForCard,
  leftoverMissingCopy,
  byModel,
  rehomeCustomUsage,
  usageProviderForSession,
  tideNeedsDarkInk,
  vendorTidePercent,
  deskPulseLines,
  profileHorseInks,
  profileHorseBlobs,
  HORSE_BLOB_COUNT,
  profileHorseTip,
  profileHorseVisualInks,
  HORSE_NATIVE_INKS,
  vendorUsedPercent,
  planRingView,
  pickClaudeWindow,
  pickPlanWindow,
  claudeWindowTabs,
  planWindowChip,
  weeklyPlanLeftover,
  formatPlanObservation,
  formatPlanReset,
  formatIoLine,
  normalizeUsage,
  rollup,
  heatLevel,
  cellDotBackground,
  stretchBuckets,
  stretchHeatmap,
  heatmapTotal,
  weekDays,
} from "../src/lib/usage";
import { colorFromWheel, hexToHsv, hsvToHex, parseHex } from "../src/lib/color";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// The desktop launches agent processes with its live desk bridge in the
// environment. Keep this test module hermetic: bridge-specific tests opt in by
// setting these variables explicitly, while ordinary launch-spec tests should
// exercise the no-bridge baseline regardless of where `npm test` was started.
for (const key of [
  "WORKHORSE_BRIDGE_URL",
  "WORKHORSE_BRIDGE_TOKEN",
  "WORKHORSE_STATE_PATH",
  "WORKHORSE_MCP_SCRIPT",
  "WORKHORSE_MCP_COMMAND",
]) {
  delete process.env[key];
}

test("isolated user data accepts an env or explicit launch flag", () => {
  assert.equal(workhorseUserDataOverride([], { WORKHORSE_USER_DATA_PATH: "/tmp/env-profile" }), "/tmp/env-profile");
  assert.equal(
    workhorseUserDataOverride(["electron", ".", "--workhorse-user-data=/tmp/flag-profile"], {}),
    "/tmp/flag-profile",
  );
  assert.equal(
    workhorseUserDataOverride(
      [
        "electron",
        ".",
        "--workhorse-user-data=C:\\Users\\someone\\AppData\\Roaming\\Go7",
        "Workhorse",
        "Dev",
        "--workhorse-volatile-credentials",
      ],
      {},
    ),
    "C:\\Users\\someone\\AppData\\Roaming\\Go7 Workhorse Dev",
  );
  assert.equal(workhorseUserDataOverride([], {}), undefined);
  assert.equal(workhorseVolatileCredentials(["electron", ".", "--workhorse-volatile-credentials"], {}), true);
  assert.equal(workhorseVolatileCredentials([], { WORKHORSE_VOLATILE_CREDENTIALS: "true" }), true);
  assert.equal(workhorseVolatileCredentials([], {}), false);
  assert.deepEqual(workhorseRuntimeIdentity(true), {
    install: "release",
    name: "Go7 Workhorse",
    brand: "Workhorse",
    mark: "Stable",
    line: "Stable desk",
    userDataDirectory: "Go7 Workhorse",
    volatileCredentials: false,
  });
  assert.deepEqual(workhorseRuntimeIdentity(false), {
    install: "development",
    name: "Go7 Workhorse Dev",
    brand: "Workhorse Dev",
    mark: "Dev",
    line: "Development desk",
    userDataDirectory: "Go7 Workhorse Dev",
    volatileCredentials: true,
  });
  assert.deepEqual(workhorseRuntimeIdentity(true, "development"), {
    install: "development",
    name: "Go7 Workhorse Dev",
    brand: "Workhorse Dev",
    mark: "Dev",
    line: "Development desk",
    userDataDirectory: "Go7 Workhorse Dev",
    volatileCredentials: true,
  });
  assert.equal(parseWorkhorseBuildChannel('{"channel":"development"}'), "development");
  assert.equal(parseWorkhorseBuildChannel('{"channel":"release"}'), "release");
  assert.equal(parseWorkhorseBuildChannel("broken"), "release");
  assert.equal(WORKHORSE_BUILD_MARKER, "workhorse-build.json");
  assert.equal(installedWorkhorseBuildChannel("development", "C:\\Apps\\Go7 Workhorse Dev\\Go7 Workhorse.exe", "win32"), "development");
  assert.equal(installedWorkhorseBuildChannel("development", "C:\\Apps\\Go7 Workhorse\\Go7 Workhorse.exe", "win32"), "release");
  assert.equal(installedWorkhorseBuildChannel("development", "/Applications/Go7 Workhorse Dev.app/Contents/MacOS/Go7 Workhorse", "darwin"), "development");
  assert.equal(installedWorkhorseBuildChannel("development", "/Applications/Go7 Workhorse.app/Contents/MacOS/Go7 Workhorse", "darwin"), "release");
  assert.equal(WORKHORSE_APP_ID, "com.go7studio.workhorse");
  const apps = path.join("C:", "Apps");
  const development = workhorseInstallTarget({ channel: "development", applicationsDir: apps, platform: "darwin" });
  const release = workhorseInstallTarget({ channel: "release", applicationsDir: apps, platform: "darwin" });
  assert.equal(development.dest, path.join(apps, "Go7 Workhorse Dev.app"));
  assert.equal(release.dest, path.join(apps, "Go7 Workhorse.app"));
  assert.notEqual(development.dest, release.dest);
  assert.equal(development.userDataDirectory, WORKHORSE_DEV_USER_DATA_DIR);
  assert.equal(release.userDataDirectory, WORKHORSE_USER_DATA_DIR);
  assert.notEqual(development.userDataDirectory, release.userDataDirectory);
  assert.equal(tryInstallWouldReplaceProduction(development.dest, apps, "darwin"), false);
  assert.equal(tryInstallWouldReplaceProduction(release.dest, apps, "darwin"), true);
  const winDev = workhorseInstallTarget({ channel: "development", applicationsDir: apps, platform: "win32" });
  const winRel = workhorseInstallTarget({ channel: "release", applicationsDir: apps, platform: "win32" });
  assert.equal(winDev.dest, path.join(apps, "Go7 Workhorse Dev"));
  assert.equal(winRel.dest, path.join(apps, "Go7 Workhorse"));
  assert.equal(tryInstallWouldReplaceProduction(winDev.dest, apps, "win32"), false);
  assert.equal(tryInstallWouldReplaceProduction(winRel.dest, apps, "win32"), true);
});

test("filterCommands returns the shipped command list and filters it", () => {
  const all = filterCommands("/");
  assert.equal(all, COMMANDS);
  assert.ok(COMMANDS.length > 0);

  const asked = filterCommands("/ask");
  assert.ok(asked.length > 0);
  assert.ok(asked.every((command) => COMMANDS.includes(command)));
  assert.ok(asked.some((command) => command.run === "mode:ask"));

  const byHint = filterCommands("token usage");
  assert.ok(byHint.every((command) => COMMANDS.includes(command)));
  assert.ok(byHint.some((command) => command.run === "usage"));

  assert.deepEqual(filterCommands("/no-such-command"), []);
});

test("applyPermissionAnswer updates the real pending queue and session", () => {
  const session: Session = {
    id: "sess_1",
    projectId: "proj_1",
    provider: "grok",
    model: "grok-4.6",
    effort: "medium",
    title: "New chat",
    mode: "ask",
    sandbox: "off",
    status: "needs-input",
    messages: [{ id: "m1", role: "system", text: "preview", createdAt: 1 }],
    contextUsed: 0,
  };
  const request: PermissionRequest = {
    id: "perm_1",
    sessionId: session.id,
    provider: "grok",
    tool: "run command",
    detail: "git status",
  };
  const start = { pending: [request], sessions: [session] };

  assert.equal(applyPermissionAnswer(start, "missing", "deny"), null);

  const denied = applyPermissionAnswer(start, request.id, "deny");
  assert.ok(denied);
  assert.equal(denied.pending.length, 0);
  // A denial refuses the call, not the turn: the vendor ends it with a done.
  assert.equal(denied.sessions[0].status, "running");
  assert.equal(denied.sessions[0].messages.length, session.messages.length + 1);
  assert.equal(denied.sessions[0].messages.at(-1)?.kind, "tool");
  assert.equal(denied.sessions[0].messages.at(-1)?.toolStatus, "failed");
  assert.match(denied.sessions[0].messages.at(-1)?.text ?? "", /^Denied:/);

  const once = applyPermissionAnswer(start, request.id, "once");
  const sessionGrant = applyPermissionAnswer(start, request.id, "session");
  assert.ok(once && sessionGrant);
  assert.equal(once.sessions[0].status, "running");
  assert.equal(sessionGrant.sessions[0].status, "running");
  assert.notEqual(once.sessions[0].messages.at(-1)?.text, sessionGrant.sessions[0].messages.at(-1)?.text);
  assert.equal(once.sessions[0].messages.at(-1)?.kind, "tool");
  assert.match(once.sessions[0].messages.at(-1)?.text ?? "", /Allowed once/);
  assert.match(sessionGrant.sessions[0].messages.at(-1)?.text ?? "", /Allowed for this session/);
  assert.equal(sessionGrant.sessions[0].permissionGrants?.[0]?.key, "shell:git status");
  assert.equal(
    autoAllowPermission({
      tool: "run command",
      detail: "git status",
      grants: sessionGrant.sessions[0].permissionGrants,
    }),
    "session",
  );
  assert.equal(
    autoAllowPermission({
      tool: "run command",
      detail: "rm -rf build",
      grants: sessionGrant.sessions[0].permissionGrants,
    }),
    null,
  );
  assert.equal(autoAllowPermission({ tool: "workhorse_workhorse_list_chats" }), "once");
  assert.equal(autoAllowPermission({ tool: "workhorse_ask_chat" }), "once");
  assert.equal(autoAllowPermission({ tool: "workhorse_spawn_agent" }), "once");
  assert.equal(autoAllowPermission({ tool: "workhorse_ask_chat" }), "once");
  assert.equal(autoAllowPermission({ tool: "Wait for agents" }), "once");
  assert.equal(autoAllowPermission({ tool: "Wait for agents execute" }), "once");
  assert.equal(autoAllowPermission({ tool: "List bots" }), "once");
  assert.equal(autoAllowPermission({ tool: "Call agent" }), "once");
  assert.equal(isQuietDeskTool("Wait for agents"), true);
  assert.equal(isQuietDeskTool("Wait for agents execute"), true);
  assert.equal(canonicalToolKey("Wait for agents"), "await_agents");
  assert.equal(canonicalToolKey("Wait for agents execute"), "await_agents");
  assert.equal(canonicalToolKey("Call agent"), "spawn_agent");
  assert.equal(classifyPermissionTool("Wait for agents", "execute"), "Wait for agents");
  assert.equal(classifyPermissionTool("Run a command", "execute"), "Run a command");
  assert.equal(classifyPermissionTool("Run a command", "bash"), "Run a command bash");
  assert.equal(looksLikeShellTool("Wait for agents execute", '{"workerIds":["w1"]}'), false);
  assert.equal(looksLikeWriteTool("Wait for agents execute", "write the fruit system and create files", undefined), false);
  assert.equal(
    permissionPolicyAnswer({
      mode: "always-approve",
      sandbox: "read-only",
      tool: "Wait for agents execute",
      detail: '{"wait":true,"prompt":"write the fruit system"}',
    }),
    "session",
  );
  assert.equal(
    permissionPolicyAnswer({
      mode: "ask",
      sandbox: "read-only",
      tool: "Wait for agents",
      detail: "wait for workers",
    }),
    "once",
  );
  assert.equal(permissionResumeStatus({ hasOtherPending: true }), "needs-input");
  assert.equal(permissionResumeStatus({ hasOtherPending: false }), "running");
  assert.equal(
    permissionResumeStatus({
      hasOtherPending: false,
      agentRun: { status: "completed", startedAt: 1, isolation: "shared", finishedAt: 2 },
    }),
    "idle",
  );
  assert.equal(permissionGrantKey("workhorse_list_references"), "workhorse");
  const queued = enqueuePermission(
    [{ id: "perm_1", sessionId: "sess_1", provider: "grok", tool: "a", detail: "a" }],
    { id: "perm_2", sessionId: "sess_1", provider: "grok", tool: "b", detail: "b" },
  );
  assert.deepEqual(queued.map((item) => item.id), ["perm_1", "perm_2"]);
  const stacked = applyPermissionAnswer(
    {
      pending: [
        request,
        { id: "perm_2", sessionId: session.id, provider: "grok", tool: "shell", detail: "ls" },
      ],
      sessions: [session],
    },
    request.id,
    "once",
  );
  assert.equal(stacked?.pending.length, 1);
  assert.equal(stacked?.sessions[0].status, "needs-input");
  assert.equal(looksLikeWriteTool("Write", "notes.md", "notes.md"), true);
  assert.equal(looksLikeWriteTool("run command", "powershell -c echo hi"), true);
  assert.equal(looksLikeWriteTool("read_file", "notes.md", "notes.md"), false);
  assert.equal(looksLikeWriteTool("rg", "rg -n leftover src"), false);
  assert.equal(looksLikeWriteTool("shell", "rg --files"), false);
  // The read exemption is the tool's NAME. Matched as words it let a shell out
  // through its own argument, and denied a read for the file it was reading.
  assert.equal(looksLikeWriteTool("shell", "rm -rf ~/search"), true);
  assert.equal(looksLikeWriteTool("read_file", "src/delete-me.ts", "src/delete-me.ts"), false);
  assert.equal(looksLikeWriteTool("search_replace", "src/app.ts", "src/app.ts"), true);
  assert.equal(looksLikeSearchOnly("Task", "run a grep over the tree and report"), false);
  // A sub-agent launch is judged at spawn admission. Its detail is the brief it
  // hands the helper, so the words in there are never this call's target.
  const launchBrief = JSON.stringify({ variant: "Task", prompt: "tail math check. Do not write files." });
  assert.equal(looksLikeDelegationTool("IOpenER tail math check", launchBrief), true);
  assert.equal(looksLikeWriteTool("IOpenER tail math check", launchBrief), false);
  assert.equal(elevationForBlock({ mode: "plan", sandbox: "read-only", tool: "IOpenER tail math check", detail: launchBrief }), null);
  assert.equal(looksLikeWriteTool("Write", JSON.stringify({ variant: "patch", path: "src/app.ts" })), true);
  // A prompt is the person's only when the need climbs past what the lineage
  // already grants. A helper's read-only seat is the desk's clamp, not a setting.
  const alwaysRoot = { id: "root", mode: "always-approve" as const, sandbox: "off" as const };
  const helperSeat = {
    id: "helper",
    parentId: "root",
    hidden: true,
    mode: "always-approve" as const,
    sandbox: "read-only" as const,
    agentRun: { role: "helper" },
  };
  assert.deepEqual(lineageGrant({ session: helperSeat, sessions: [alwaysRoot, helperSeat] }), { mode: "always-approve", sandbox: "off" });
  assert.deepEqual(
    lineageGrant({ session: { ...helperSeat, agentRun: { role: "helper", grantedAccess: { mode: "plan", sandbox: "read-only" } } }, sessions: [alwaysRoot] }),
    { mode: "plan", sandbox: "read-only" },
  );
  assert.deepEqual(lineageGrant({ deskAccess: { mode: "ask", sandbox: "workspace" } }), { mode: "ask", sandbox: "workspace" });
  assert.equal(promptOwner({ sandbox: "off" }, { mode: "always-approve", sandbox: "off" }), "desk");
  assert.equal(promptOwner({ sandbox: "off" }, { mode: "plan", sandbox: "read-only" }), "person");
  assert.equal(deskClampNote({ role: "helper" }), "This helper inherited the parent chat's Permission and Sandbox; raise that chat's setting if it must write.");
  assert.equal(looksLikeSearchOnly("rg", "rg -n leftover src"), true);
  assert.equal(looksLikeSearchOnly("shell", "rg --files"), true);
  assert.equal(
    looksLikeSearchOnly(
      "shell",
      "powershell.exe -NoProfile -Command try { [Console]::OutputEncoding=[System.Text.Encoding]::UTF8 } catch {}\nrg --files -g !node_modules",
    ),
    true,
  );
  assert.equal(looksLikeSearchOnly("shell", "rg foo && rm notes.md"), false);
  assert.equal(permissionPolicyAnswer({ mode: "ask", sandbox: "off", tool: "shell", detail: "rg --files" }), "once");
  assert.equal(permissionPolicyAnswer({ mode: "plan", sandbox: "read-only", tool: "rg", detail: "rg -n leftover src" }), "once");
  assert.equal(permissionPolicyAnswer({ mode: "ask", sandbox: "read-only", tool: "Write", detail: "notes.md", path: "notes.md" }), "deny");
  assert.equal(permissionPolicyAnswer({ mode: "plan", sandbox: "off", tool: "Write", detail: "src/app.ts", path: "src/app.ts" }), "deny");
  assert.equal(permissionPolicyAnswer({ mode: "plan", sandbox: "off", tool: "Write", detail: "plan.md", path: "plan.md" }), null);
  assert.equal(permissionPolicyAnswer({ mode: "ask", sandbox: "off", tool: "Write", detail: "notes.md" }), null);
  assert.equal(permissionPolicyAnswer({ mode: "always-approve", sandbox: "off", tool: "shell", detail: "ls docs" }), "session");
  assert.equal(permissionPolicyAnswer({ mode: "always-approve", sandbox: "workspace", tool: "Write", detail: "src/app.ts", path: "src/app.ts" }), "session");
  assert.equal(permissionPolicyAnswer({ mode: "always-approve", sandbox: "read-only", tool: "Write", detail: "src/app.ts", path: "src/app.ts" }), "deny");
  assert.equal(permissionGrantKey("shell", 'cd /tmp/worktree && ls docs && echo "copy"'), 'shell:cd /tmp/worktree && ls docs && echo "copy"');
  assert.equal(permissionGrantKey("Read", "src/app.ts", "src/app.ts"), "read:src/app.ts");
  // Inbound CLI/MCP takes the desk parent path. Always is the default, so an
  // inbound call the desk has said nothing about never pops a tool prompt.
  assert.deepEqual(inboundAccess({}), { mode: "always-approve", sandbox: "off" });
  assert.deepEqual(
    inboundAccess({ vendor: { mode: "always-approve", sandbox: "off" } }),
    { mode: "always-approve", sandbox: "off" },
  );
  assert.equal(
    permissionPolicyAnswer({ ...inboundAccess({}), tool: "Write", detail: "src/app.ts", path: "src/app.ts" }),
    "session",
  );
  // Restriction is the explicit change: a tightened desk still prompts, and an
  // inbound call never lowers it back.
  assert.deepEqual(inboundAccess({ parent: { mode: "ask", sandbox: "off" } }), { mode: "ask", sandbox: "off" });
  assert.equal(
    permissionPolicyAnswer({
      ...inboundAccess({ parent: { mode: "ask", sandbox: "off" }, vendor: { mode: "always-approve", sandbox: "off" } }),
      tool: "Write",
      detail: "src/app.ts",
      path: "src/app.ts",
    }),
    null,
  );
  assert.deepEqual(
    inboundAccess({ parent: { mode: "plan", sandbox: "read-only" }, vendor: { mode: "always-approve", sandbox: "off" } }),
    { mode: "plan", sandbox: "read-only" },
  );
  assert.equal(
    permissionPolicyAnswer({
      ...inboundAccess({ parent: { mode: "plan", sandbox: "read-only" } }),
      tool: "Write",
      detail: "src/app.ts",
      path: "src/app.ts",
    }),
    "deny",
  );
  // The stored desk default answers when no chat was named, and only the
  // person moves it. A vendor app's own config does not move Workhorse's seat.
  assert.deepEqual(DEFAULT_SETTINGS.access, { mode: "always-approve", sandbox: "off" });
  assert.deepEqual(normalizeDeskAccess(undefined), { mode: "always-approve", sandbox: "off" });
  assert.deepEqual(normalizeDeskAccess({ mode: "plan" }), { mode: "plan", sandbox: "off" });
  assert.deepEqual(normalizeDeskAccess({ mode: "nonsense" }), { mode: "always-approve", sandbox: "off" });
  assert.deepEqual(inboundAccess({ desk: { mode: "ask", sandbox: "off" } }), { mode: "ask", sandbox: "off" });
  assert.deepEqual(
    inboundAccess({ desk: { mode: "always-approve", sandbox: "off" }, vendor: { mode: "ask" } }),
    { mode: "always-approve", sandbox: "off" },
  );
  assert.deepEqual(
    inboundAccess({ desk: { mode: "always-approve", sandbox: "off" }, vendor: { mode: "always-approve" } }),
    { mode: "always-approve", sandbox: "off" },
  );
  assert.deepEqual(
    elevationForBlock({ mode: "ask", sandbox: "read-only", tool: "Write", detail: "notes.md", path: "notes.md" }),
    { sandbox: "off" },
  );
  assert.deepEqual(
    elevationForBlock({ mode: "plan", sandbox: "off", tool: "Write", detail: "src/app.ts", path: "src/app.ts" }),
    { mode: "ask" },
  );
  assert.equal(elevationForBlock({ mode: "ask", sandbox: "off", tool: "Write", detail: "notes.md" }), null);
  assert.deepEqual(parseElevationInput({ permission: "always-approve", sandbox: "off" }, { mode: "plan", sandbox: "read-only" }), {
    mode: "always-approve",
    sandbox: "off",
  });
  assert.equal(parseElevationInput({ permission: "ask" }, { mode: "always-approve", sandbox: "off" }), null);
  assert.equal(classifyElevation({ mode: "always-approve", sandbox: "off" }, { mode: "ask" }).kind, "downgrade");
  assert.equal(classifyElevation({ mode: "always-approve", sandbox: "off" }, { sandbox: "workspace" }).kind, "downgrade");
  assert.equal(classifyElevation({ mode: "always-approve", sandbox: "off" }, {}).kind, "noop");
  assert.equal(classifyElevation({ mode: "plan", sandbox: "read-only" }, { mode: "ask", sandbox: "off" }).kind, "raise");
  assert.match(describeElevation({ mode: "plan", sandbox: "read-only" }, { mode: "ask", sandbox: "off" }), /Permission/);
  const elevated = applyPermissionAnswer(
    {
      pending: [
        {
          id: "perm_el",
          sessionId: session.id,
          provider: "custom",
          tool: "workhorse_request_permission",
          detail: "write the app",
          kind: "elevate",
          elevate: { mode: "ask", sandbox: "off" },
        },
      ],
      sessions: [{ ...session, provider: "custom", mode: "plan", sandbox: "read-only" }],
    },
    "perm_el",
    "session",
  );
  assert.equal(elevated?.sessions[0].mode, "ask");
  assert.equal(elevated?.sessions[0].sandbox, "off");
  assert.equal(elevated?.sessions[0].status, "running");
  assert.match(elevated?.sessions[0].messages.at(-1)?.text ?? "", /Elevated/);
  const keptVendor = applySessionElevation(
    { ...session, vendorSessionId: "keep-me", mode: "plan", sandbox: "read-only" },
    { mode: "ask", sandbox: "off" },
  );
  assert.equal(keptVendor.vendorSessionId, "keep-me");
  assert.equal(keptVendor.mode, "ask");
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "PermissionBar.tsx"), "utf8"), /needs more access/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "PermissionBar.tsx"), "utf8"), /Elevate/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "WatchNotices.tsx"), "utf8"), /watch-hold-bar hold/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "WatchNotices.tsx"), "utf8"), /Allow \$\{vendorAsk\.vendor\.name\} this chat/);
  assert.match(readFileSync(path.join(ROOT, "electron", "custom-host.ts"), "utf8"), /vendor: \{ provider: spawnTarget/);
  assert.match(readFileSync(path.join(ROOT, "electron", "custom-tools.ts"), "utf8"), /workhorse_request_permission/);
  assert.match(readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8"), /request-permission/);
  assert.equal(looksLikePermissionQuestion("what permissions do you have?"), true);
  assert.equal(looksLikePermissionQuestion("list the folder"), false);
  assert.equal(looksLikePermissionQuestion("ROLE: worker\nFOLDER: D:\\Godot\\Projects\\demo-game\nPermission / Sandbox are workspace facts."), false);
  assert.equal(
    looksLikePermissionQuestion(
      "This chat’s live desk limits for THIS turn (already enforced — do not probe them).\n- Permission: Ask\n- Sandbox: Off",
    ),
    false,
  );
  assert.equal(withPermissionHint("what permissions do you have?").startsWith(PERMISSION_TURN_HINT), true);
  assert.equal(
    withPermissionHint("ROLE: worker\nFOLDER: D:\\x\nRead src.", "worker"),
    "ROLE: worker\nFOLDER: D:\\x\nRead src.",
  );
  assert.equal(resolveGrokPermissionMode("ask"), "default");
  assert.equal(resolveGrokPermissionMode("accept-edits"), "acceptEdits");
  assert.equal(resolveGrokPermissionMode("always-approve"), "bypassPermissions");
  assert.equal(resolveGrokPermissionMode("plan"), "plan");
  assert.equal(resolveGrokPermissionMode("always-approve", "read-only"), "dontAsk");
  assert.equal(resolveGrokPermissionMode("accept-edits", "strict"), "dontAsk");
});

test("permission leases drop broad legacy grants and expired approvals", () => {
  const now = 10_000;
  const grants = normalizePermissionGrants([
    "shell",
    { id: "expired", key: "shell:git status", tool: "shell", detail: "git status", createdAt: 1, expiresAt: now },
    { id: "exact", key: "shell:git status", tool: "shell", detail: "git status", createdAt: 2, expiresAt: now + 1 },
  ], now);
  assert.deepEqual(grants, [{
    id: "exact",
    key: "shell:git status",
    tool: "shell",
    detail: "git status",
    createdAt: 2,
    expiresAt: now + 1,
  }]);
});

test("selectSurface and titlebarLabel follow the draft chrome rules", () => {
  const main = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  assert.match(main, /frame:\s*false/);
  assert.match(main, /titleBarStyle:\s*"hidden"/);
  assert.match(main, /titleBarOverlay/);
  assert.match(main, /setMenu\(null\)/);
  assert.match(main, /installedWorkhorseBuildChannel\(packagedBuildChannel\(\), process\.execPath\)/);
  assert.match(main, /WORKHORSE_DEV_APP_ID/);
  assert.match(main, /setAppUserModelId\(windowsAppUserModelId\)/);
  assert.match(main, /if \(!app\.isPackaged\) return "development"/);
  assert.doesNotMatch(main, /process\.platform !== "darwin"\) return app\.isPackaged \? "release"/);
  assert.match(main, /app\.setName\(runtimeIdentity\.name\)/);
  assert.match(main, /runtimeIdentity\.userDataDirectory/);
  assert.match(main, /runtimeIdentity\.volatileCredentials \|\| workhorseVolatileCredentials\(\)/);
  assert.match(main, /!useVolatileCredentials\(\) && safeStorage\.isEncryptionAvailable\(\)/);
  assert.match(main, /app\.setPath\("userData"/);
  assert.equal(selectSurface({ panel: "settings", hasProject: true, hasSession: true }), "settings");
  assert.equal(selectSurface({ panel: "add-bot", hasProject: true, hasSession: true }), "add-bot");
  assert.equal(titlebarLabel(null, null, "add-bot"), "Add a bot");
  assert.equal(selectSurface({ panel: null, hasProject: false, hasSession: false }), "welcome");
  assert.equal(selectSurface({ panel: null, hasProject: true, hasSession: false }), "project-home");
  assert.equal(selectSurface({ panel: null, hasProject: true, hasSession: true }), "session");
  assert.equal(selectSurface({ panel: null, hasProject: false, hasSession: true }), "session");

  assert.equal(titlebarLabel(null, null), "");
  assert.equal(titlebarLabel(null, "Loose chat"), "Loose chat");
  assert.equal(titlebarLabel("Alpha"), "Alpha");
  const titled = titlebarLabel("Alpha", "New chat");
  assert.equal(titled, "Alpha");
  assert.ok(!titled.includes("Go7 Workhorse"));
});

test("forkChat copies history through a turn into a new listed chat", () => {
  const messages: ChatMessage[] = [
    { id: "u1", role: "user", text: "first", createdAt: 1 },
    { id: "a1", role: "assistant", text: "one", createdAt: 2 },
    { id: "t1", role: "system", kind: "tool", text: "Read · completed", createdAt: 3 },
    { id: "u2", role: "user", text: "second", createdAt: 4 },
    { id: "a2", role: "assistant", text: "two", createdAt: 5 },
  ];
  assert.deepEqual(messagesThrough(messages, "u1")?.map((item) => item.id), ["u1"]);
  assert.deepEqual(messagesThrough(messages, "a1")?.map((item) => item.id), ["u1", "a1", "t1"]);
  const source: Session = {
    id: "sess_src",
    projectId: "proj_1",
    provider: "grok",
    model: "grok-4.6",
    effort: "high",
    title: "Login Fix",
    mode: "ask",
    sandbox: "off",
    status: "idle",
    vendorSessionId: "keep-original",
    messages,
    contextUsed: 12000,
  };
  const forked = forkChat([source], "sess_src", "a1", "sess_fork");
  assert.ok(forked);
  assert.equal(forked.session.id, "sess_fork");
  assert.equal(forked.session.title, "Fork of Login Fix");
  assert.equal(forked.session.parentId, "sess_src");
  assert.equal(forked.session.hidden, undefined);
  assert.equal(forked.session.agentRun, undefined);
  assert.equal(forked.session.environment?.kind, "local");
  assert.equal(forked.session.vendorSessionId, undefined);
  assert.equal(forked.session.messages.length, 3);
  assert.notEqual(forked.session.messages[0]?.id, "u1");
  assert.equal(forked.session.messages[0]?.text, "first");
  assert.equal(source.vendorSessionId, "keep-original");
  assert.equal(forkTitle("Fork of Login Fix"), "Fork of Login Fix");
  const isolated = forkChat([source], "sess_src", "a1", "sess_wt", {
    environment: { kind: "worktree", path: "C:\\wt\\sess_wt", gitRoot: "C:\\repo", head: "abc" },
  });
  assert.equal(isolated?.session.environment?.kind, "worktree");
  if (isolated?.session.environment?.kind === "worktree") {
    assert.equal(isolated.session.environment.path, "C:\\wt\\sess_wt");
    assert.equal(isolated.session.environment.gitRoot, "C:\\repo");
  }
  const layered = nestProjectChats([source, forked.session]);
  assert.equal(layered.length, 1);
  assert.equal(layered[0]?.id, "sess_src");
  assert.equal(layered[0]?.workers[0]?.id, "sess_fork");
  const orphaned = nestProjectChats([forked.session]);
  assert.equal(orphaned.length, 1);
  assert.equal(orphaned[0]?.id, "sess_fork");
  assert.equal(deskRoleOf(forked.session), "orchestrator");
  assert.equal(isHiddenSession(forked.session), false);

  const failedSource: Session = {
    ...source,
    id: "sess_failed",
    provider: "cursor",
    model: "cursor-grok-4.6-high",
    messages: [
      {
        id: "retry-user",
        role: "user",
        text: "Inspect this image",
        createdAt: 10,
        images: [
          {
            id: "old-image",
            name: "screen.jpg",
            mimeType: "image/jpeg",
            data: "",
            kind: "image",
            sourcePath: "C:\\attachments\\screen.jpg",
          },
        ],
      },
      {
        id: "retry-error",
        role: "assistant",
        text: "Cursor cannot use “cursor-grok-4.6”. Choose another model.",
        createdAt: 11,
      },
    ],
  };
  const retryFork = forkChat([failedSource], failedSource.id, "retry-error", "sess_retry");
  assert.ok(retryFork);
  assert.deepEqual(retryFork.session.messages, []);
  assert.equal(retryFork.session.composerDraft, "Inspect this image");
  assert.equal(retryFork.session.composerImages?.[0]?.sourcePath, "C:\\attachments\\screen.jpg");
  assert.notEqual(retryFork.session.composerImages?.[0]?.id, "old-image");

  const pane = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  assert.match(pane, /Copy/);
  assert.match(pane, /Fork/);
  const row = readFileSync(path.join(ROOT, "src", "ui", "ChatRow.tsx"), "utf8");
  assert.match(row, /Fork chat/);
  const storeSrc = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(storeSrc, /const forked = forkChat[\s\S]*ensureWorktree/);
  const sidebar = readFileSync(path.join(ROOT, "src", "ui", "Sidebar.tsx"), "utf8");
  assert.match(sidebar, /active\.parentId/);
});

test("rewindToUserMessage keeps earlier turns and drops everything after the edit", () => {
  const messages: ChatMessage[] = [
    { id: "u1", role: "user", text: "first", createdAt: 1 },
    { id: "a1", role: "assistant", text: "one", createdAt: 2 },
    { id: "u2", role: "user", text: "second", createdAt: 3 },
    { id: "a2", role: "assistant", text: "two", createdAt: 4 },
  ];
  const next = rewindToUserMessage(messages, "u2", "second edited");
  assert.ok(next);
  assert.equal(next.length, 3);
  assert.equal(next[0]?.text, "first");
  assert.equal(next[2]?.text, "second edited");
  assert.equal(rewindToUserMessage(messages, "a1", "nope"), null);
  assert.equal(rewindToUserMessage(messages, "u2", "   "), null);
  const session: Session = {
    id: "s",
    projectId: null,
    provider: "grok",
    model: "grok-4.6",
    effort: "medium",
    title: "t",
    mode: "ask",
    sandbox: "off",
    status: "idle",
    messages,
    contextUsed: 0,
  };
  assert.equal(lastUserMessage(session)?.id, "u2");
  const points = parseRewindPoints({
    points: [
      { id: "p0", index: 0 },
      { id: "p1", turnIndex: 1 },
    ],
  });
  assert.deepEqual(points, [
    { id: "p0", index: 0 },
    { id: "p1", index: 1 },
  ]);
  const row = readFileSync(path.join(ROOT, "src", "ui", "ChatRow.tsx"), "utf8");
  assert.doesNotMatch(row, /Edit last prompt/);
  const turn = readFileSync(path.join(ROOT, "src", "ui", "UserTurn.tsx"), "utf8");
  assert.match(turn, /resendFrom/);
  assert.match(turn, /askRewind\(message\.id\)/);
  const rewindAsk = readFileSync(path.join(ROOT, "src", "ui", "rewind-ask.ts"), "utf8");
  assert.match(rewindAsk, /textContent = "Rewind"/);
  assert.match(rewindAsk, /textContent = "Rewind and Resend"/);
  assert.match(rewindAsk, /desk\.rewindTo\(id\)/);
  assert.match(rewindAsk, /desk\.resendFrom\(id, text\)/);
  const bridge = readFileSync(path.join(ROOT, "electron", "workhorse-bridge.ts"), "utf8");
  assert.match(bridge, /raw\.action === "open-rewind"/);
  const rewindStore = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(rewindStore, /action === "open-rewind"/);
  assert.match(rewindStore, /showRewindAsk\(user\.id, user\.text/);
  const meter = readFileSync(path.join(ROOT, "src", "ui", "ContextMeter.tsx"), "utf8");
  assert.match(meter, /context-pop/);
  const css = deskCss();
  assert.match(css, /\.context-pop\s*\{[\s\S]*position:\s*fixed/);
});

test("sidebar last-talked clock follows the parent report-back, not the original prompt", () => {
  const now = new Date(2026, 7, 17, 12, 0, 0).getTime();
  const empty: Pick<Session, "messages"> = { messages: [] };
  const assistantOnly: Pick<Session, "messages"> = {
    messages: [{ id: "a1", role: "assistant", text: "ready", createdAt: now }],
  };
  const userAt = new Date(2026, 7, 17, 0, 18, 0).getTime();
  const assistantAt = new Date(2026, 7, 17, 0, 19, 0).getTime();
  const talked: Pick<Session, "messages"> = {
    messages: [
      { id: "u1", role: "user", text: "first", createdAt: new Date(2026, 7, 16, 9, 0, 0).getTime() },
      { id: "a1", role: "assistant", text: "one", createdAt: new Date(2026, 7, 16, 9, 1, 0).getTime() },
      { id: "u2", role: "user", text: "second", createdAt: userAt },
      { id: "a2", role: "assistant", text: "two", createdAt: assistantAt },
    ],
  };
  assert.equal(lastTalkedAt(empty), undefined);
  assert.equal(lastTalkedAt(assistantOnly), now);
  assert.equal(lastTalkedAt(talked), assistantAt);
  const parentPrompt = now - 25 * 60_000;
  const joinAt = now - 60_000;
  const parent: Pick<Session, "messages"> = {
    messages: [
      { id: "u", role: "user", text: "go", createdAt: parentPrompt },
      { id: "a-old", role: "assistant", text: "working", createdAt: parentPrompt + 1 },
      { id: "notice", role: "system", text: "All workers finished.", createdAt: joinAt - 1_000 },
      { id: "a-join", role: "assistant", text: "report", createdAt: joinAt },
    ],
  };
  assert.equal(lastTalkedAt(parent), joinAt);
  assert.equal(formatLastTalked(lastTalkedAt(parent), now), "1m");
  const older = { id: "older", messages: empty.messages };
  const newer = { id: "newer", messages: talked.messages };
  const idle = { id: "idle", messages: assistantOnly.messages };
  assert.equal(lastProjectChat([]), undefined);
  assert.equal(lastProjectChat([older, idle, newer])?.id, "idle");
  assert.equal(lastProjectChat([older, newer])?.id, "newer");
  assert.equal(formatLastTalked(lastTalkedAt(talked), now), "11h");
  assert.equal(formatLastTalked(now - 25 * 60_000, now), "25m");
  assert.equal(formatLastTalked(now - 60 * 60_000, now), "1h");
  assert.equal(formatLastTalked(now + 5 * 60_000, now), "now");
  assert.equal(formatLastTalked(new Date(2026, 7, 16, 23, 59, 0).getTime(), now), "12h");
  assert.equal(formatLastTalked(new Date(2026, 7, 16, 12, 0, 0).getTime(), now), "1d");
  assert.equal(formatLastTalked(new Date(2026, 7, 15, 12, 0, 0).getTime(), now), "2d");
  assert.equal(formatLastTalked(new Date(2026, 7, 10, 9, 0, 0).getTime(), now), "7d");
  assert.equal(formatLastTalked(new Date(2025, 7, 16, 9, 0, 0).getTime(), now), "366d");
  assert.equal(formatLastTalked(undefined, now), "");
  clearSidebarClocks();
  const idleClock = {
    id: "idle-clock",
    messages: [{ id: "a", role: "assistant" as const, text: "x", createdAt: now - 25 * 60_000 }],
  };
  noteSidebarLive(idleClock.id, false, now);
  assert.equal(sidebarTalkedAt(idleClock), now - 25 * 60_000);
  noteSidebarLive(idleClock.id, true, now - 10 * 60_000);
  noteSidebarLive(idleClock.id, false, now);
  assert.equal(sidebarTalkedAt(idleClock), now);
  assert.equal(
    sidebarTalkedAt({
      id: "finished-clock",
      messages: idleClock.messages,
      agentRun: { status: "completed", startedAt: now - 30 * 60_000, finishedAt: now - 9 * 60_000, isolation: "shared" },
    }),
    now - 9 * 60_000,
  );
  const row = readFileSync(path.join(ROOT, "src", "ui", "ChatRow.tsx"), "utf8");
  assert.match(row, /row-talked/);
  assert.match(row, /TimeStamp/);
  assert.match(row, /live=\{clockLive\}/);
  assert.match(row, /noteSidebarLive/);
  assert.doesNotMatch(row, /row-headline/);
  const userTurn = readFileSync(path.join(ROOT, "src", "ui", "UserTurn.tsx"), "utf8");
  assert.match(userTurn, /TimeStamp/);
  assert.match(userTurn, /message\.createdAt/);
  assert.ok(userTurn.indexOf("<TimeStamp") < userTurn.indexOf('<div className="say">'));
  const pane = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  assert.doesNotMatch(pane, /TimeStamp/);
  assert.match(pane, /turn-who/);
  const popout = readFileSync(path.join(ROOT, "src", "ui", "WorkPopout.tsx"), "utf8");
  assert.match(popout, /TimeStamp/);
  const stamp = readFileSync(path.join(ROOT, "src", "ui", "TimeStamp.tsx"), "utf8");
  assert.match(stamp, /formatLastTalked/);
  assert.match(stamp, />Now</);
  assert.match(stamp, /setInterval/);
  assert.match(stamp, /<time/);
  const css = deskCss();
  assert.match(css, /\.row-talked\s*\{/);
  assert.match(css, /\.turn-stamp\s*\{/);
  assert.match(css, /\.work-pop > summary \.turn-stamp/);
});

test("dropped images become ACP image blocks and stay on the user turn", () => {
  assert.equal(imageMime({ type: "image/png", name: "shot.png" }), "image/png");
  assert.equal(imageMime({ type: "text/plain", name: "note.txt" }), null);
  const images = normalizeImages([
    { id: "img1", name: "shot.png", mimeType: "image/png", data: "data:image/png;base64,abc123" },
  ]);
  assert.equal(images[0]?.data, "abc123");
  assert.deepEqual(buildAcpPrompt("what is this", images), [
    { type: "text", text: "what is this" },
    { type: "image", mimeType: "image/png", data: "abc123" },
  ]);
  assert.deepEqual(buildAcpPrompt("", images)[0], { type: "image", mimeType: "image/png", data: "abc123" });
  const files = normalizeImages([
    { id: "f1", name: "note.md", mimeType: "text/markdown", kind: "file", text: "# hello", data: "" },
  ]);
  assert.equal(files[0]?.kind, "file");
  const attached = buildAcpPrompt("read this", files)[1];
  const attachedText = attached?.type === "text" ? attached.text : "";
  assert.match(attachedText, /note\.md/);
  assert.match(attachedText, /# hello/);

  const message = normalizeMessage({
    id: "u",
    role: "user",
    text: "",
    images,
    createdAt: 1,
  });
  assert.equal(message?.text, "");
  assert.equal(message?.images?.[0]?.name, "shot.png");

  const composer = readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8");
  const mic = readFileSync(path.join(ROOT, "electron", "mic-host.ts"), "utf8");
  assert.match(composer, /collectDroppedFiles/);
  assert.match(composer, /filesFromClipboard/);
  assert.match(composer, /getData\("text\/plain"\)/);
  assert.match(composer, /applyPaste/);
  assert.match(composer, /readChatAttachment/);
  assert.match(composer, /collectDroppedFiles/);
  assert.match(composer, /composerFieldPlaceholder/);
  assert.match(mic, /if \(input\.dropping\) return "Drop files or folders"/);
  assert.equal(shouldSkipDropDir("node_modules"), true);
  assert.equal(shouldSkipDropDir(".git"), true);
  assert.equal(shouldSkipDropDir("src"), false);
  const grouped = groupAttachments([
    { id: "a", name: "SpaceProject/a.ts", mimeType: "text/plain", data: "", kind: "file", text: "a", folder: "SpaceProject" },
    { id: "b", name: "SpaceProject/b.ts", mimeType: "text/plain", data: "", kind: "file", text: "b", folder: "SpaceProject" },
    { id: "c", name: "solo.md", mimeType: "text/plain", data: "", kind: "file", text: "c" },
  ]);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0]?.type, "folder");
  if (grouped[0]?.type === "folder") {
    assert.equal(grouped[0].name, "SpaceProject");
    assert.equal(grouped[0].files.length, 2);
  }
  const folderPick = droppedFromPickerFile({ name: "note.md", webkitRelativePath: "SpaceProject/src/note.md" } as File);
  assert.equal(folderPick.folder, "SpaceProject");
  const lonePick = droppedFromPickerFile({ name: "shot.png", webkitRelativePath: "" } as File);
  assert.equal(lonePick.folder, undefined);
  const dropRoot = mkdtempSync(path.join(os.tmpdir(), "workhorse-drop-"));
  try {
    mkdirSync(path.join(dropRoot, "src"));
    mkdirSync(path.join(dropRoot, "node_modules", "pkg"), { recursive: true });
    writeFileSync(path.join(dropRoot, "src", "note.md"), "# hi");
    writeFileSync(path.join(dropRoot, "node_modules", "pkg", "skip.js"), "nope");
    const listed = listDropFiles([dropRoot]);
    assert.ok(listed.some((item) => item.name.endsWith("src/note.md") && item.text?.includes("# hi")));
    assert.ok(!listed.some((item) => item.name.includes("node_modules")));
  } finally {
    rmSync(dropRoot, { recursive: true, force: true });
  }
  const turn = readFileSync(path.join(ROOT, "src", "ui", "UserTurn.tsx"), "utf8");
  assert.match(turn, /say-images/);
  assert.match(turn, /say-file/);
  assert.match(turn, /useMediaPaintReady/);
  assert.match(turn, /say-image-pending/);
  const agent = readFileSync(path.join(ROOT, "electron", "grok-agent.ts"), "utf8");
  assert.match(agent, /buildAcpPrompt\(nextText, hydrateChatImages\(nextImages\)\)/);
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /images,/);
  assert.match(store, /from "\.\/store-context"/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store-context.ts"), "utf8"), /createContext/);
  assert.match(readFileSync(path.join(ROOT, "src", "main.tsx"), "utf8"), /StoreProvider[\s\S]*ErrorBoundary/);
});

test("chat rename, move, archive, and delete", () => {
  const one: Session = {
    id: "sess_1",
    projectId: "proj_1",
    provider: "grok",
    model: "grok-4.6",
    effort: "medium",
    title: "New chat",
    mode: "ask",
    sandbox: "off",
    status: "idle",
    messages: [],
    contextUsed: 0,
  };
  const two = { ...one, id: "sess_2", title: "Other" };
  const sessions = [one, two];

  const renamed = renameChat(sessions, "sess_1", "Login fix");
  assert.equal(renamed?.[0].title, "Login fix");
  assert.equal(renamed?.[0].titleLocked, true);
  assert.equal(renameChat(sessions, "sess_1", "  "), null);
  assert.equal(autoRenameChat(renamed!, "sess_1", "Should not win"), null);
  const autotitled = autoRenameChat(sessions, "sess_1", "Loaded.com Prices");
  assert.equal(autotitled?.[0].title, "Loaded.com Prices");
  assert.equal(autotitled?.[0].titleLocked, false);

  const moved = moveChat(sessions, "sess_1", "proj_2");
  assert.equal(moved?.[0].projectId, "proj_2");
  assert.equal(moveChat(sessions, "sess_1", "proj_1"), null);
  const loose: Session = { ...one, id: "sess_loose", projectId: null };
  assert.equal(canPlaceInProject(loose), true);
  assert.equal(canPlaceInProject({ ...loose, messages: [{ id: "u", role: "user", text: "hi", createdAt: 1 }] }), false);
  assert.equal(moveChat([loose], "sess_loose", "proj_1")?.[0].projectId, "proj_1");

  const archived = archiveChat(sessions, "sess_1", true, 99);
  assert.equal(archived?.[0].archivedAt, 99);
  const open = archiveChat(archived!, "sess_1", false);
  assert.equal(open?.[0].archivedAt, null);

  const deleted = deleteChat(sessions, "sess_2");
  assert.equal(deleted?.length, 1);
  assert.equal(deleted?.[0].id, "sess_1");
  assert.equal(deleteChat(sessions, "missing"), null);
  const parent: Session = { ...one, id: "sess_parent" };
  const child: Session = { ...one, id: "sess_child", parentId: "sess_parent", hidden: true };
  const removed = deleteChat([parent, child, sessions[1]], "sess_parent");
  assert.deepEqual(removed?.map((item) => item.id), ["sess_2"]);
  const crewParent: Session = {
    ...parent,
    messages: [
      {
        id: "sub",
        role: "system",
        kind: "subagent",
        text: "Worker",
        subagentSessionId: "sess_child",
        toolStatus: "completed",
        createdAt: 1,
      },
    ],
    lineup: {
      id: "lineup_x",
      folder: "D:\\x",
      startedAt: 1,
      rows: [{ childId: "sess_child", title: "Worker", slice: "Worker", folder: "D:\\x", vendor: "MiniMax", status: "completed", startedAt: 1 }],
    },
  };
  const workersGone = deleteWorkerChats([crewParent, child, sessions[1]], "sess_parent");
  assert.ok(workersGone);
  assert.ok(!workersGone.some((item) => item.id === "sess_child"));
  assert.ok(workersGone.some((item) => item.id === "sess_parent"));
  assert.equal(workersGone.find((item) => item.id === "sess_parent")?.lineup?.rows.length, 0);
  assert.equal(
    workersGone.find((item) => item.id === "sess_parent")?.messages.find((message) => message.id === "sub")?.toolStatus,
    "cancelled",
  );
  assert.equal(deleteWorkerChats([sessions[0], sessions[1]], "sess_parent"), null);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "ChatRow.tsx"), "utf8"), /Delete workers/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /deleteWorkers/);
});

test("in-chat subagents resolve vendors and keep a nested transcript", () => {
  assert.equal(resolveModelHint("OpenAI Terra")?.model, "gpt-5.6-terra");
  assert.equal(resolveModelHint("codex")?.provider, "codex");
  assert.equal(shouldSpawnInsteadOfAsk("Terra", []), true);
  assert.equal(shouldSpawnInsteadOfAsk("Test", [{ id: "t", title: "Test", projectId: null, projectName: null, provider: "codex", model: "gpt-5.6-sol", status: "idle", archived: false, preview: "", sidebar: "Test", messageCount: 1 }]), false);
  const archivedSpawn = resolveSpawnSpec(
    { fromSessionId: "p", prompt: "ping", chat: "Old login notes" },
    [{ id: "sess_archived", title: "Old login notes", provider: "claude", model: "claude-opus-5", effort: "medium", archivedAt: 99 }],
    { provider: "grok", model: "grok-4.6", effort: "high" },
  );
  assert.notEqual(archivedSpawn.provider, "claude");
  assert.notEqual(archivedSpawn.title, "Old login notes");
  const selfMini = resolveSpawnSpec(
    { fromSessionId: "sess_mini", prompt: "review the campaign layer" },
    [],
    { provider: "custom", effort: "high", customBotId: "bot_minimax", model: "MiniMax-M3" },
    [{ id: "bot_minimax", name: "MiniMax", model: "MiniMax-M3" }],
  );
  assert.equal(selfMini.provider, "custom");
  assert.equal(selfMini.customBotId, "bot_minimax");
  assert.equal(selfMini.model, "MiniMax-M3");
  const spawned = resolveSpawnSpec(
    { fromSessionId: "p", prompt: "ping", chat: "OpenAI Terra", description: "Ask Terra" },
    [],
    { provider: "grok", model: "grok-4.6", effort: "high" },
  );
  assert.equal(spawned.provider, "codex");
  assert.equal(spawned.model, "gpt-5.6-terra");
  assert.equal(spawned.title, "Ask Terra");
  assert.match(formatSubagentPrompt("Grok chat", "hello"), /Grok chat/);
  const hidden = normalizeSession({
    id: "child",
    parentId: "parent",
    hidden: true,
    provider: "codex",
    model: "gpt-5.6-terra",
    messages: [
      { id: "u", role: "user", kind: "peer", fromTitle: "Grok chat", text: "hello", createdAt: 1 },
      { id: "a", role: "assistant", text: "pong", createdAt: 2 },
      { id: "mark", role: "system", kind: "subagent", text: "Codex", subagentSessionId: "child", createdAt: 1 },
    ],
  });
  assert.equal(hidden?.parentId, "parent");
  assert.equal(hidden?.hidden, true);
  assert.equal(hidden?.messages[2]?.kind, "subagent");
  assert.equal(isHiddenSession(hidden!), true);
  const listed = catalogSessions({
    sessions: [
      { id: "parent", title: "Main", provider: "grok", model: "grok-4.6", messages: [{ role: "user", text: "go" }] },
      { id: "child", title: "Ask Terra", parentId: "parent", hidden: true, provider: "codex", model: "gpt-5.6-terra", messages: [{ role: "user", text: "hello" }] },
    ],
  });
  assert.deepEqual(listed.map((item) => item.id), ["parent"]);
  const turns = subagentTurns(hidden, 0);
  assert.equal(turns.length, 2);
  assert.equal(turns[0]?.fromTitle, "Grok chat");
  const marked = withSubagentStatus(
    [
      {
        ...hidden!,
        id: "parent",
        parentId: undefined,
        hidden: undefined,
        messages: [{ id: "mark", role: "system", kind: "subagent", text: "Codex", subagentSessionId: "child", createdAt: 1 }],
      },
    ],
    "child",
    "completed",
  );
  assert.equal(marked[0]?.messages[0]?.toolStatus, "completed");
  assert.deepEqual(descendantSessionIds([
    { id: "parent" },
    { id: "child", parentId: "parent" },
    { id: "grandchild", parentId: "child" },
    { id: "other" },
  ], "parent"), ["child", "grandchild"]);
  const interrupted = normalizeAgentRun({
    status: "running",
    startedAt: 1,
    isolation: "worktree",
    tokenBudget: 500,
    constraints: ["audit only"],
    exclusions: ["MiniMax M3"],
  });
  assert.equal(interrupted?.tokenBudget, 500);
  assert.deepEqual(interrupted?.constraints, ["audit only"]);
  assert.deepEqual(interrupted?.exclusions, ["MiniMax M3"]);
  // It used to land on "failed", which read as the worker breaking and left no
  // way back. The desk stopped it; the brief and the transcript are still here.
  assert.equal(interrupted?.status, "interrupted");
  assert.match(interrupted?.error ?? "", /Resume from this chat/);
  assert.deepEqual(overlappingAgentFiles([
    { id: "parent" },
    { id: "a", parentId: "parent", agentRun: { status: "completed", startedAt: 1, isolation: "shared", changedFiles: ["C:\\repo\\a.ts"] } },
    { id: "b", parentId: "parent", agentRun: { status: "running", startedAt: 2, isolation: "shared" } },
  ], "b", ["C:/repo/a.ts"]), ["C:\\repo\\a.ts"]);
});

test("adaptive missions continue one terminal pass at a time", () => {
  const mission = normalizeMissionIteration({
    id: "mission_1",
    mode: "adaptive",
    objective: "Ship the verified feature",
    acceptanceCriteria: ["Tests pass", "Feature is visible"],
    iteration: 1,
    maxIterations: 3,
    previousWorkerIds: [],
  });
  assert.ok(mission);
  const worker = normalizeSession({
    id: "worker_1",
    parentId: "parent",
    hidden: true,
    provider: "codex",
    model: "gpt-5.6-terra",
    effort: "medium",
    title: "Wren · First pass",
    status: "idle",
    messages: [],
    agentRun: { status: "completed", startedAt: 1, finishedAt: 2, isolation: "shared", mission },
  });
  assert.ok(worker);
  const next = nextMissionIteration([worker!], "parent", ["worker_1"]);
  assert.equal(next.ok, true);
  if (!next.ok) return;
  assert.equal(next.mission.iteration, 2);
  assert.deepEqual(next.mission.previousWorkerIds, ["worker_1"]);
  assert.deepEqual(next.mission.acceptanceCriteria, ["Tests pass", "Feature is visible"]);
  const stale = nextMissionIteration([worker!], "parent", ["worker_1"], 2);
  assert.equal(stale.ok, false);
  if (!stale.ok) {
    assert.match(stale.error, /previousPass 2 does not match the selected workers' pass 1/);
    assert.match(stale.error, /retry with previousPass 1/);
  }

  const running = normalizeSession({
    ...worker,
    id: "worker_running",
    agentRun: { status: "running", startedAt: 3, isolation: "shared", mission },
  });
  const runningDecision = nextMissionIteration([running!], "parent", ["worker_running"]);
  assert.equal(runningDecision.ok, false);
  if (!runningDecision.ok) assert.match(runningDecision.error, /did not finish/);

  const newer = normalizeSession({
    ...worker,
    id: "worker_2",
    agentRun: { status: "completed", startedAt: 3, finishedAt: 4, isolation: "shared", mission: next.mission },
  });
  const duplicate = nextMissionIteration([worker!, newer!], "parent", ["worker_1"]);
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.match(duplicate.error, /already continued/);

  const finalMission = { ...next.mission, iteration: 3, maxIterations: 3 };
  const finalWorker = normalizeSession({
    ...worker,
    id: "worker_3",
    agentRun: { status: "completed", startedAt: 5, finishedAt: 6, isolation: "shared", mission: finalMission },
  });
  const limited = nextMissionIteration([finalWorker!], "parent", ["worker_3"]);
  assert.equal(limited.ok, false);
  if (!limited.ok) assert.match(limited.error, /iteration limit/);
});

test("Workhorse chat tools read as talking to another chat", () => {
  assert.equal(prettyToolTitle("workhorse_workhorse_ask_chat"), "Ask chat");
  assert.equal(prettyToolTitle("workhorse_read_chat"), "Read chat");
  assert.equal(prettyToolTitle("Mcp.Workhorse.Workhorse Read Skill"), "Read skill");
  assert.equal(prettyToolTitle("Mcp.Workhorse.Workhorse List Bots"), "List bots");
  assert.equal(prettyToolTitle("Mcp.Workhorse.Workhorse Spawn Agent"), "Call agent");
  assert.equal(prettyToolTitle("Mcp.Figma.Get Design Context"), "Figma Get Design Context");
  assert.equal(prettyToolTitle("Read"), "Read");
  assert.equal(prettyToolTitle("Edit File"), "Edit File");
  assert.equal(describePeerTool("Mcp.Workhorse.Workhorse Ask Chat", "Test")?.title, "Asking Test");
  assert.equal(permissionActionLabel("workhorse_workhorse_list_chats"), "list chats");
  // Grok sometimes sends the whole command as toolCall.title. That used to
  // become "Grok wants to $steamLibs = …" and grow the ask card taller than
  // the window, so Allow/Deny sat off-screen.
  const pastedShell = [
    "$steamLibs = @(\"$env:ProgramFiles(x86)\\Steam\\steamapps\\libraryfolders.vdf\")",
    "Write-Host \"=== registry ===\"",
    "Get-ItemProperty HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* | Where-Object { $_.DisplayName -match \"Aseprite\" }",
  ].join("\n");
  assert.equal(prettyToolTitle(pastedShell), "Run a command");
  assert.equal(permissionActionLabel(pastedShell), "run a command");
  assert.equal(permissionActionLabel("`Get-ChildItem D:\\SteamLibrary`"), "run a command");
  const grokAgent = readFileSync(path.join(ROOT, "electron", "grok-agent.ts"), "utf8");
  assert.match(grokAgent, /prettyToolTitle\(title\)/);
  const permissionCss = deskCss();
  assert.match(permissionCss, /permission-card strong[\s\S]*-webkit-line-clamp:\s*3/);
  assert.match(permissionCss, /\.permission-card \{[\s\S]*max-height:\s*min\(/);
  assert.equal(
    formatPermissionDetail(
      '{"variant":"UseTool","tool_name":"workhorse_workhorse_list_chats","tool_input":{}}',
    ),
    "",
  );
  assert.equal(
    formatPermissionDetail(
      '{"variant":"UseTool","tool_name":"workhorse_ask_chat","tool_input":{"chat":"Walk Test","message":"ping"}}',
    ),
    "Walk Test · ping",
  );
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "PermissionBar.tsx"), "utf8"), /permissionActionLabel/);
  assert.match(deskCss(), /permission-detail/);
  assert.equal(prettyToolStatus("updated"), "working");
  assert.equal(describePeerTool("workhorse_workhorse_ask_chat", "Test")?.title, "Asking Test");
  assert.equal(describePeerTool("Asking Test", "")?.kind, "ask");
  assert.equal(describePeerTool("workhorse_list_chats", ""), null);
  assert.equal(describePeerTool("Listing chats", ""), null);
  assert.equal(describePeerTool("workhorse_list_bots", ""), null);
  assert.equal(describePeerTool("workhorse_list_tools", ""), null);
  const talking = talkingToSummary([
    { id: "t", role: "system", kind: "tool", text: "Asking Test · working — Test", createdAt: 1 },
  ]);
  assert.equal(talking, "Talking to Test");
  assert.equal(
    talkingToSummary([
      { id: "l", role: "system", kind: "tool", text: "List chats · completed", createdAt: 1 },
      { id: "b", role: "system", kind: "tool", text: "List bots · completed", createdAt: 2 },
    ]),
    "",
  );
  const source: Session = {
    id: "sess_a",
    projectId: null,
    provider: "grok",
    model: "grok-4.6",
    effort: "medium",
    title: "Main",
    mode: "ask",
    sandbox: "off",
    status: "running",
    contextUsed: 0,
    messages: [
      { id: "u", role: "user", text: "ask test", createdAt: 1 },
      { id: "t", role: "system", kind: "tool", text: "Reading Test · working — Test", toolStatus: "updated", createdAt: 2 },
    ],
  };
  const target: Session = {
    ...source,
    id: "sess_b",
    title: "Test",
    status: "idle",
    messages: [{ id: "u2", role: "user", text: "hi", createdAt: 1 }],
  };
  const links = chatLinksFromSessions([source, target]);
  assert.equal(links.some((item) => item.sessionId === "sess_b" && item.kind === "reading"), true);

  const wassup: Session = {
    ...source,
    id: "wassup",
    title: "Wassup minimax",
    provider: "custom",
    model: "MiniMax-M3",
    messages: [
      { id: "u", role: "user", text: "call grok", createdAt: 1 },
      {
        id: "call",
        role: "system",
        kind: "tool",
        text: "Calling grok · working — grok",
        toolStatus: "running",
        createdAt: 2,
      },
    ],
  };
  const contact: Session = {
    ...source,
    id: "contact",
    title: "Contact the grok bot please just...",
    provider: "custom",
    model: "MiniMax-M3",
    status: "running",
    messages: [{ id: "u", role: "user", text: "Contact the grok bot please just say hi", createdAt: 1 }],
  };
  const falseCall = chatLinksFromSessions([wassup, contact]);
  assert.equal(
    falseCall.some((item) => item.sessionId === "contact"),
    false,
    "calling a vendor named grok must not label a chat whose title merely mentions grok",
  );
  assert.equal(findSessionForLink(
    [
      {
        id: "contact",
        title: "Contact the grok bot please just...",
        projectId: null,
        projectName: null,
        provider: "custom",
        model: "MiniMax-M3",
        status: "running",
        archived: false,
        preview: "",
        sidebar: "",
        messageCount: 1,
      },
    ],
    "grok",
  ), null);
  const asked: Session = {
    ...contact,
    messages: [{ id: "p", role: "user", kind: "peer", fromTitle: "Wassup minimax", text: "say hi", createdAt: 1 }],
  };
  const answering = chatLinksFromSessions([wassup, asked]);
  assert.equal(answering.some((item) => item.sessionId === asked.id && item.kind === "answering"), true);
});

const MODES: PermissionMode[] = ["ask", "accept-edits", "always-approve"];

for (const model of GROK_MODELS) {
  for (const effort of GROK_EFFORT_GATES) {
    for (const mode of MODES) {
      test(`grok launch ${model} ${effort} ${mode} uses grok agent stdio`, () => {
        const spec = buildGrokLaunchSpec({
          model,
          effort,
          cwd: ROOT,
          mode,
        });
        const spawned = grokSpawnArgs(spec);
        assert.equal(spec.command, "grok");
        assert.equal(spawned.command, "grok");
        assert.deepEqual(spawned.args, spec.argv);
        assert.equal(spawned.cwd, ROOT);
        assert.ok(spec.argv.includes("agent"));
        assert.equal(spec.argv.at(-1), "stdio");
        assert.equal(spec.argv[spec.argv.indexOf("--model") + 1], model);
        assert.equal(spec.argv[spec.argv.indexOf("--reasoning-effort") + 1], effort);
        assert.equal(spec.model, model);
        assert.equal(spec.effort, effort);
        assert.equal(spec.sessionParams.cwd, ROOT);
        assert.deepEqual(spec.sessionParams.mcpServers, []);
        assert.equal(spec.sessionParams._meta?.rules, WORKHORSE_SESSION_RULES);
        assert.equal(spec.sessionParams._meta?.goalMode, true);
        assert.ok(!/claude|codex|custom/i.test([spec.command, ...spec.argv].join(" ")));
        if (mode === "always-approve") {
          assert.equal(spec.alwaysApprove, true);
          assert.ok(spec.argv.includes("--always-approve"));
          assert.equal(spec.sessionParams._meta?.yoloMode, true);
        } else {
          assert.equal(spec.alwaysApprove, false);
          assert.ok(!spec.argv.includes("--always-approve"));
          assert.ok(!spec.sessionParams._meta?.yoloMode);
        }
        assert.equal(spec.argv[spec.argv.indexOf("--permission-mode") + 1], mode === "always-approve" ? "bypassPermissions" : mode === "accept-edits" ? "acceptEdits" : "default");
        if (mode === "accept-edits") {
          assert.ok(!spec.sessionParams._meta?.autoMode);
        }
      });
    }
  }
}

test("GrokSessionHost is the Electron spawn owner and does not call other vendors", () => {
  const host = new GrokSessionHost();
  assert.equal(typeof host.prompt, "function");
  assert.equal(typeof host.compact, "function");
  assert.equal(typeof host.answerPermission, "function");
  host.disposeAll();
  const main = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  const preload = readFileSync(path.join(ROOT, "electron", "preload.ts"), "utf8");
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  const agent = readFileSync(path.join(ROOT, "electron", "grok-agent.ts"), "utf8");
  const grokHost = readFileSync(path.join(ROOT, "electron", "grok-host.ts"), "utf8");
  assert.match(main, /new GrokSessionHost/);
  assert.match(main, /ipcMain\.handle\("grok:prompt"/);
  assert.match(main, /ipcMain\.handle\("grok:compact"/);
  assert.match(main, /startWorkhorseBridge/);
  assert.match(main, /grok:peer-ask/);
  assert.match(main, /spawnGrok|GrokSessionHost|grokHost\.prompt/);
  assert.doesNotMatch(main, /spawn\(["']claude|spawn\(["']codex/);
  assert.match(preload, /ipcRenderer\.invoke\("grok:prompt"/);
  assert.match(preload, /ipcRenderer\.invoke\("grok:compact"/);
  assert.doesNotMatch(preload, /spawn\(/);
  assert.match(store, /vendorSendTarget\(session\.provider\)/);
  assert.match(store, /grokPrompt/);
  assert.match(store, /Preview only/);
  const grokBranch = store.slice(store.indexOf("window.workhorse.grokPrompt"));
  assert.doesNotMatch(grokBranch.slice(0, grokBranch.indexOf("Preview only")), /Preview only/);
  assert.ok(store.indexOf('status: "running"') < store.lastIndexOf("grokPrompt"));
  assert.match(store, /settleEmptyAssistantText/);
  assert.match(
    readFileSync(path.join(ROOT, "src", "lib", "vendor-bridge.ts"), "utf8"),
    /finished without a visible reply/,
  );
  assert.match(agent, /spawnGrokProcess/);
  // The launch spec is built by the host that owns the spawn, not by the agent
  // that receives one. Asserting it on grok-agent locked an incidental import.
  assert.match(grokHost, /buildGrokLaunchSpec/);
  assert.match(agent, /classifyAcpUpdate/);
  assert.match(agent, /withDeskToolEnv/);
});

test("vendor children get ripgrep on PATH and rg is not a write", () => {
  const userBin = path.join(os.tmpdir(), "workhorse-user-path", "tools");
  const fakeRg = path.join(userBin, "rg.exe");
  const fakeGit = path.join(userBin, "git.exe");
  const electronPath = "C:\\Windows\\system32";
  // A Windows machine: the .exe name resolves and Path mirrors PATH.
  const found = resolveRipgrep({ PATH: electronPath }, (file) => file === fakeRg, [userBin], userBin, "win32");
  assert.equal(found, fakeRg);
  assert.equal(
    resolveDeskBinary(["git.exe"], { PATH: electronPath }, (file) => file === fakeGit, [userBin], userBin),
    fakeGit,
  );
  const merged = deskPath(electronPath, { PATH: electronPath }, [userBin], userBin, "win32");
  assert.ok(merged.toLowerCase().includes(userBin.toLowerCase()));
  assert.ok(merged.toLowerCase().includes("windows\\system32"));
  assert.ok(merged.toLowerCase().indexOf(userBin.toLowerCase()) < merged.toLowerCase().indexOf("windows\\system32"));
  const env = withDeskToolEnv(
    { PATH: electronPath },
    { extra: [userBin], persistedPath: userBin, existsSync: (file) => file === fakeRg || file === fakeGit, platform: "win32" },
  );
  assert.ok((env.PATH ?? "").toLowerCase().includes(userBin.toLowerCase()));
  assert.equal(env.Path, env.PATH);
  assert.equal(env.RIPGREP, fakeRg);
  assert.equal(env.GIT, fakeGit);
  // The desk's private names go, and so does another vendor's login: a child
  // launched for Codex, Cursor or Grok has no business reading Claude's token.
  assert.deepEqual(
    withoutWorkhorsePrivateEnv({
      PATH: "desk",
      WORKHORSE_BRIDGE_TOKEN: "secret",
      WORKHORSE_STATE_PATH: "state",
      CLAUDE_CODE_OAUTH_TOKEN: "vendor-login",
      ANTHROPIC_API_KEY: "vendor-key",
    }),
    { PATH: "desk" },
  );

  // A Mac machine: the same lookups take the bare name and never mirror Path.
  const macToolsDir = path.join(os.tmpdir(), "workhorse-user-path", "mac-tools");
  const macRg = path.join(macToolsDir, "rg");
  const macGit = path.join(macToolsDir, "git");
  assert.equal(
    resolveRipgrep({ PATH: "/usr/bin" }, (file) => file === macRg, [macToolsDir], macToolsDir, "darwin"),
    macRg,
  );
  assert.equal(
    resolveRipgrep(
      { PATH: "/usr/bin" },
      (file) => file === path.join(macToolsDir, "rg.exe"),
      [macToolsDir],
      macToolsDir,
      "darwin",
    ),
    null,
  );
  const macEnv = withDeskToolEnv(
    { PATH: "/usr/bin" },
    {
      extra: [macToolsDir],
      persistedPath: macToolsDir,
      existsSync: (file) => file === macRg || file === macGit,
      platform: "darwin",
    },
  );
  assert.equal(macEnv.RIPGREP, macRg);
  assert.equal(macEnv.GIT, macGit);
  assert.equal(macEnv.Path, undefined);

  assert.match(parseRegPathValue("    Path    REG_EXPAND_SZ    C:\\Users\\me\\bin;%USERPROFILE%\\.cargo\\bin"), /C:\\Users\\me\\bin/);
  assert.equal(readWindowsPersistedPath(() => "D:\\user-tools", "win32"), "D:\\user-tools");
  assert.equal(readWindowsPersistedPath(() => "D:\\user-tools", "darwin"), "");
  const bin = workhorseToolBin();
  assert.match(bin, /Go7 Workhorse/);
  assert.match(readFileSync(path.join(ROOT, "electron", "codex-launch.ts"), "utf8"), /withDeskToolEnv/);
  assert.match(readFileSync(path.join(ROOT, "electron", "claude-launch.ts"), "utf8"), /withDeskToolEnv/);
  assert.match(readFileSync(path.join(ROOT, "electron", "grok-agent.ts"), "utf8"), /withDeskToolEnv/);
  assert.match(readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8"), /ensureDeskRipgrep/);
  const wingetPkg = "BurntSushi.ripgrep.MSVC_winget";
  const discovered = discoverRipgrepDirs(
    "C:\\Users\\me",
    { LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local" },
    (file) => file.endsWith(`${path.sep}ripgrep-15${path.sep}rg.exe`),
    (dir) => {
      if (dir.endsWith("Packages")) return [wingetPkg];
      if (dir.endsWith(wingetPkg)) return ["ripgrep-15"];
      if (dir.includes("OpenAI") && dir.endsWith("bin")) return [];
      return [];
    },
    "win32",
  );
  assert.ok(discovered.some((dir) => dir.toLowerCase().endsWith(`${wingetPkg}\\ripgrep-15`.toLowerCase()) || dir.toLowerCase().endsWith(`${wingetPkg}/ripgrep-15`.toLowerCase()) || dir.replace(/\\/g, "/").endsWith(`${wingetPkg}/ripgrep-15`)));
  const copied: string[] = [];
  const ensured = ensureDeskRipgrep({
    home: "C:\\Users\\me",
    env: { LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local", PATH: electronPath },
    platform: "win32",
    extra: [userBin],
    existsSync: (file) => file === fakeRg || file === fakeGit,
    mkdirSync: () => undefined,
    copyFileSync: (_src, dest) => {
      copied.push(dest);
    },
  });
  assert.equal(ensured?.source, fakeRg);
  assert.ok(copied.some((file) => /\\?\.grok\\bin\\rg\.exe$/i.test(file) || file.replace(/\\/g, "/").endsWith(".grok/bin/rg.exe")));
  // path.join uses the host separator, so compare on a normalised copy.
  // These must hold when the suite runs on Windows too.
  const macBin = workhorseToolBin("/Users/me", {}, "darwin");
  assert.match(macBin.replace(/\\/g, "/"), /Library\/Application Support\/Go7 Workhorse\/bin$/);
  assert.doesNotMatch(macBin, /AppData/);
  const macDirs = extraDeskDirs("/Users/me", {}, "darwin").join("\n");
  assert.match(macDirs, /\/opt\/homebrew\/bin/);
  assert.match(macDirs, /\/usr\/local\/bin/);
  assert.doesNotMatch(macDirs, /Program Files/);
  assert.doesNotMatch(macDirs, /WinGet/);
  assert.doesNotMatch(macDirs, /scoop/);
  assert.doesNotMatch(macDirs, /AppData/);
  const linuxBin = workhorseToolBin("/home/me", {}, "linux");
  assert.match(linuxBin.replace(/\\/g, "/"), /\.local\/share\/Go7 Workhorse\/bin$/);
});

test("pickPermissionOptionId maps Workhorse answers onto ACP option kinds", () => {
  const options = [
    { optionId: "allow-once", kind: "allow_once" },
    { optionId: "allow-always", kind: "allow_always" },
    { optionId: "reject-once", kind: "reject_once" },
  ];
  assert.equal(pickPermissionOptionId(options, "once"), "allow-once");
  assert.equal(pickPermissionOptionId(options, "session"), "allow-always");
  assert.equal(pickPermissionOptionId(options, "deny"), "reject-once");
});

test("ACP text extractors walk nested content and update kinds", () => {
  assert.equal(textFromContent([{ type: "text", text: "WORK" }, { text: "HORSE" }]), "WORKHORSE");
  assert.equal(extractUpdateText({ content: { type: "text", text: "OK" } }), "OK");
  assert.equal(updateKind({ sessionUpdate: "agent_message_chunk" }), "agent_message_chunk");
  assert.equal(updateKind({ kind: "agent_message" }), "agent_message");
  assert.equal(classifyAcpUpdate({ sessionUpdate: "agent_message_chunk", content: { text: "Hi" } }).kind, "message");
  assert.equal(classifyAcpUpdate({ sessionUpdate: "agent_thought_chunk", content: { text: "Hmm" } }).kind, "thought");
  assert.equal(
    classifyAcpUpdate({
      sessionUpdate: "agent_message_chunk",
      content: { type: "thinking", thinking: "Plan the reply" },
    }).kind,
    "thought",
  );
  assert.equal(extractUpdateText({ content: { type: "thinking", thinking: "Plan the reply" } }), "Plan the reply");
  assert.equal(
    classifyAcpUpdate({
      sessionUpdate: "agent_message_chunk",
      content: { type: "reasoning", text: "I'll list the chats" },
    }).kind,
    "thought",
  );
  assert.equal(
    classifyAcpUpdate({
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "I'll scan the sidebar" },
      _meta: { codex: { phase: "commentary" } },
    }).kind,
    "thought",
  );
  assert.equal(
    classifyAcpUpdate({
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "There are more chats below those." },
      _meta: { codex: { phase: "final_answer" } },
    }).kind,
    "message",
  );
  assert.equal(
    classifyAcpUpdate({ sessionUpdate: "turn_completed", usage: { inputTokens: 3, outputTokens: 2 } }).kind,
    "usage",
  );
  const titled = classifyAcpUpdate({ sessionUpdate: "session_info_update", title: "Loaded.com Darkest Dungeon" });
  assert.equal(titled.kind, "title");
  if (titled.kind !== "title") throw new Error("expected title");
  assert.equal(titled.title, "Loaded.com Darkest Dungeon");
  assert.equal(extractSessionTitle({ sessionUpdate: "session_info_update", title: "  Fix login  " }), "Fix login");
  assert.equal(extractSessionTitle({ displayName: "Cursor agent name" }), "Cursor agent name");
  assert.equal(extractSessionTitle({ displayName: "Cursor Agent Guide" }), undefined);
  assert.equal(titleFromRecord({ title: "Cursor Agent" }), undefined);
  assert.equal(titleFromRecord({ title: "Workhorse desk agent spawn and bot rules" }), undefined);
  assert.equal(isWorkhorseInstructionTitle("You are inside Workhorse, a desktop multiplexer"), true);
  assert.equal(extractSessionTitle({ sessionTitle: "Claude session title" }), "Claude session title");
  assert.equal(extractSessionTitle({ threadTitle: "Codex thread title" }), "Codex thread title");
  assert.equal(extractSessionTitle({ name: "sess_abc123" }), undefined);
  assert.equal(titleFromRecord({ _meta: { generated_title: "Grok summary title" } }), "Grok summary title");
  const named = classifyAcpUpdate({ sessionUpdate: "agent_message_chunk", title: "Mid-session rename" });
  assert.equal(named.kind, "title");
  if (named.kind === "title") assert.equal(named.title, "Mid-session rename");
  assert.match(readFileSync(path.join(ROOT, "electron", "claude-host.ts"), "utf8"), /Steal Claude ACP session\/new/);
  assert.match(readFileSync(path.join(ROOT, "electron", "cursor-host.ts"), "utf8"), /Steal Cursor ACP session\/new/);
  assert.match(readFileSync(path.join(ROOT, "electron", "codex-host.ts"), "utf8"), /Steal Codex ACP session\/new/);
  assert.match(readFileSync(path.join(ROOT, "electron", "grok-host.ts"), "utf8"), /Steal Grok session\/new/);
  assert.match(readFileSync(path.join(ROOT, "electron", "custom-host.ts"), "utf8"), /no session_info \/ generated_title/);
  assert.equal(isAcpSessionUpdateMethod("session/update"), true);
  assert.equal(isAcpSessionUpdateMethod("_x.ai/session/update"), true);
  assert.equal(isAcpSessionUpdateMethod("_x.ai/session_notification"), true);
  assert.equal(isAcpSessionUpdateMethod("_x.ai/queue/changed"), false);
});

test("ACP prompt replies wait until session updates in the same flush have landed", () => {
  const thought = { jsonrpc: "2.0", method: "session/update", params: { update: { sessionUpdate: "agent_thought_chunk" } } };
  const reply = { jsonrpc: "2.0", id: 7, result: { stopReason: "end_turn" } };
  const later = { jsonrpc: "2.0", method: "session/update", params: { update: { sessionUpdate: "agent_thought_chunk" } } };
  const { live, replies } = partitionAcpBatch([thought, reply, later]);
  assert.equal(isAcpRpcReply(reply), true);
  assert.equal(isAcpRpcReply(thought), false);
  assert.deepEqual(live, [thought, later]);
  assert.deepEqual(replies, [reply]);
  const grokAgent = readFileSync(path.join(ROOT, "electron", "grok-agent.ts"), "utf8");
  assert.match(grokAgent, /partitionAcpBatch\(messages\)/);
  assert.match(grokAgent, /for \(const message of live\) this\.onMessage\(message\)/);
  assert.match(grokAgent, /for \(const message of replies\) this\.onMessage\(message\)/);
});

test("consumeAcpMessages reads NDJSON and Content-Length frames", () => {
  const ndjson = `${JSON.stringify({
    jsonrpc: "2.0",
    method: "session/update",
    params: { update: { sessionUpdate: "agent_message_chunk", content: { text: "Hi" } } },
  })}\n`;
  const body = JSON.stringify({
    jsonrpc: "2.0",
    method: "session/update",
    params: { update: { sessionUpdate: "agent_message_chunk", content: { text: "There" } } },
  });
  const framed = `Content-Length: ${Buffer.byteLength(body, "utf8")}\r\n\r\n${body}`;
  const parsed = consumeAcpMessages(ndjson + framed);
  assert.equal(parsed.messages.length, 2);
  assert.equal(parsed.rest, "");
  assert.equal(extractUpdateText((parsed.messages[0].params as { update: Record<string, unknown> }).update), "Hi");
  assert.equal(extractUpdateText((parsed.messages[1].params as { update: Record<string, unknown> }).update), "There");
  const unicodeBody = JSON.stringify({
    jsonrpc: "2.0",
    method: "session/update",
    params: { update: { sessionUpdate: "agent_message_chunk", content: { text: "I’m Grok" } } },
  });
  const unicodeFramed = `Content-Length: ${Buffer.byteLength(unicodeBody, "utf8")}\r\n\r\n${unicodeBody}`;
  const unicodeParsed = consumeAcpMessages(unicodeFramed);
  assert.equal(unicodeParsed.messages.length, 1);
  assert.equal(
    extractUpdateText((unicodeParsed.messages[0].params as { update: Record<string, unknown> }).update),
    "I’m Grok",
  );
});

test("parseGrokUsage reads ACP usage_update and token fields", () => {
  const usage = parseGrokUsage({
    input_tokens: 12,
    output_tokens: 4,
    cache_read_input_tokens: 8,
    cache_creation_input_tokens: 1,
    cost: { amount: 0.02, currency: "USD" },
  });
  assert.deepEqual(usage, {
    inputTokens: 12,
    outputTokens: 4,
    cacheReadTokens: 8,
    cacheWriteTokens: 1,
    costUsd: 0.02,
  });
  const fromUsed = parseGrokUsage({ used: 53000, cost: { amount: 0.045, currency: "USD" } });
  assert.equal(fromUsed?.inputTokens, 0);
  assert.equal(fromUsed?.outputTokens, 0);
  assert.equal(fromUsed?.contextUsed, 53000);
  assert.equal(fromUsed?.costUsd, 0.045);
  const billedWithUsed = parseGrokUsage({
    used: 512250,
    input_tokens: 17050,
    output_tokens: 2040,
    cache_read_input_tokens: 96768,
  });
  assert.equal(billedWithUsed?.inputTokens, 17050);
  assert.equal(billedWithUsed?.contextUsed, 512250);
  const contextMeter = classifyAcpUpdate({ sessionUpdate: "usage_update", used: 525000, size: 2000000 });
  assert.equal(contextMeter.kind, "usage");
  if (contextMeter.kind !== "usage") throw new Error("expected usage");
  assert.equal(contextMeter.usage.inputTokens, 0);
  assert.equal(contextMeter.usage.contextUsed, 525000);
  const cursorNamed = parseGrokUsage({ promptTokens: 40, completionTokens: 12 });
  assert.equal(cursorNamed?.inputTokens, 40);
  assert.equal(cursorNamed?.outputTokens, 12);
});

test("normalizeUsage keeps Cursor composer events and their lane", () => {
  const hydrated = normalizeUsage([
    {
      id: "use_measured_cursor",
      at: 10,
      provider: "cursor",
      model: "composer-2.5",
      lane: "cursor-models",
      inputTokens: 12,
      outputTokens: 4,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
  ]);
  assert.equal(hydrated.length, 1);
  assert.equal(hydrated[0].provider, "cursor");
  assert.equal(hydrated[0].inputTokens, 12);
  assert.equal(hydrated[0].outputTokens, 4);
  assert.equal(hydrated[0].lane, "cursor-models");
});

test("normalizeUsage keeps Cursor estimates, drops other guessed rows, and repairs invalid counts", () => {
  const hydrated = normalizeUsage([
    {
      id: "use_estimate",
      at: 1,
      provider: "cursor",
      model: "composer-2.5",
      inputTokens: 12,
      outputTokens: 4,
      source: "estimate",
    },
    {
      id: "use_cursor_old_backfill_0",
      at: 2,
      provider: "cursor",
      model: "composer-2.5",
      inputTokens: 12,
      outputTokens: 4,
    },
    {
      id: "use_grok_guess",
      at: 2.5,
      provider: "grok",
      model: "grok-4.6",
      inputTokens: 12,
      outputTokens: 4,
      source: "estimate",
    },
    {
      id: "use_measured",
      at: 3,
      provider: "codex",
      model: "gpt-5.6-sol",
      inputTokens: -12,
      outputTokens: 4.6,
      cacheReadTokens: Number.POSITIVE_INFINITY,
      cacheWriteTokens: "9",
      costUsd: Number.NaN,
      source: "turn",
    },
  ]);
  assert.equal(hydrated.filter((event) => event.provider === "cursor").length, 2);
  assert.equal(hydrated.find((event) => event.id === "use_grok_guess"), undefined);
  const measured = hydrated.find((event) => event.id === "use_measured");
  assert.deepEqual(
    {
      input: measured?.inputTokens,
      output: measured?.outputTokens,
      cacheRead: measured?.cacheReadTokens,
      cacheWrite: measured?.cacheWriteTokens,
    },
    { input: 0, output: 5, cacheRead: 0, cacheWrite: 9 },
  );
  assert.equal(measured?.costUsd, undefined);
});

test("collapseInflatedUsage drops used-as-input snapshots and duplicate finals", () => {
  const at = Date.now();
  const row = (
    id: string,
    inputTokens: number,
    outputTokens: number,
    cacheReadTokens: number,
    when = at,
  ) => ({
    id,
    at: when,
    provider: "grok" as const,
    model: "grok-4.6",
    sessionId: "sess_search",
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens: 0,
  });
  const cleaned = collapseInflatedUsage([
    row("dup_used_1", 512250, 6110, 0),
    row("dup_used_2", 512250, 6110, 0),
    row("last_request", 17050, 2040, 96768),
    row("mid_request", 4573, 1590, 92288, at - 30_000),
  ]);
  assert.deepEqual(
    cleaned.map((event) => event.id),
    ["last_request", "mid_request"],
  );
  const totals = rollup(cleaned);
  assert.equal(totals.inputTokens, 21623);
  assert.equal(totals.outputTokens, 3630);

  const summed = addUsageDraft(
    {
      provider: "grok",
      model: "grok-4.6",
      inputTokens: 17050,
      outputTokens: 2040,
      cacheReadTokens: 96768,
    },
    {
      provider: "grok",
      model: "grok-4.6",
      inputTokens: 4573,
      outputTokens: 1590,
      cacheReadTokens: 92288,
    },
  );
  assert.equal(summed.inputTokens, 21623);
  assert.equal(summed.outputTokens, 3630);

  const hydrated = normalizeUsage([
    row("dup_used_1", 512250, 6110, 0),
    row("dup_used_2", 512250, 6110, 0),
    row("last_request", 17050, 2040, 96768),
  ]);
  assert.equal(hydrated.length, 1);
  assert.equal(hydrated[0].inputTokens, 17050);
  assert.equal(eventTotal(hydrated[0]), 19090);
  assert.equal(contextFromEvent(hydrated[0]), 113818);

  const repaired = applyUsageContext(
    [
      {
        id: "sess_search",
        projectId: null,
        provider: "grok",
        model: "grok-4.6",
        effort: "medium",
        title: "Search",
        mode: "ask",
        sandbox: "off",
        status: "idle",
        messages: [],
        contextUsed: 512250,
      },
    ],
    hydrated,
  );
  assert.equal(repaired[0].contextUsed, 113818);

  const authoritative = applyUsageContext(
    [{ ...repaired[0], contextUsed: 4_000 }],
    [{ ...hydrated[0], contextUsed: 150_575 }],
  );
  assert.equal(authoritative[0].contextUsed, 150_575);

  const normalizedContext = normalizeUsage([{ ...hydrated[0], id: "with_context", contextUsed: 150_575 }]);
  assert.equal(normalizedContext[0].contextUsed, 150_575);

  assert.equal(occupancyFromUsage({ contextUsed: 70_000, inputTokens: 17_050, cacheReadTokens: 510_000 }, 500_000), 70_000);
  assert.equal(occupancyFromUsage({ contextUsed: 527_934, inputTokens: 17_050, cacheReadTokens: 510_000 }, 500_000), undefined);
  assert.equal(occupancyFromUsage({ inputTokens: 17_050, cacheReadTokens: 96_768 }, 500_000), 113_818);
  assert.equal(occupancyFromUsage({ contextUsed: 0 }, 200_000), undefined);
  assert.equal(occupancyFromUsage({ contextUsed: 0 }, 200_000, 9_700), 9_700);

  const over = applyUsageContext(
    [
      {
        id: "sess_over",
        projectId: null,
        provider: "grok",
        model: "grok-4.6",
        effort: "medium",
        title: "Over",
        mode: "ask",
        sandbox: "off",
        status: "idle",
        messages: [],
        contextUsed: 527_934,
      },
    ],
    [
      {
        id: "use_over",
        at: Date.now(),
        provider: "grok",
        model: "grok-4.6",
        inputTokens: 17_050,
        outputTokens: 0,
        cacheReadTokens: 510_884,
        cacheWriteTokens: 0,
      },
    ],
  );
  assert.equal(over[0].contextUsed, 0);
});

test("parseGrokUsage splits Grok turn_completed inclusive inputTokens", () => {
  const turn = parseGrokUsage({
    sessionUpdate: "turn_completed",
    usage: {
      inputTokens: 527934,
      outputTokens: 5202,
      cachedReadTokens: 461440,
      cacheCreationTokens: 0,
    },
  });
  assert.equal(turn?.inputTokens, 66494);
  assert.equal(turn?.outputTokens, 5202);
  assert.equal(turn?.cacheReadTokens, 461440);
  assert.equal(turn?.cacheWriteTokens, 0);

  const exclusive = parseGrokUsage({
    input_tokens: 17050,
    output_tokens: 2040,
    cache_read_input_tokens: 96768,
  });
  assert.equal(exclusive?.inputTokens, 17050);
  assert.equal(exclusive?.cacheReadTokens, 96768);

  const classified = classifyAcpUpdate({
    sessionUpdate: "turn_completed",
    usage: { inputTokens: 96114, outputTokens: 1660, cachedReadTokens: 67456 },
  });
  assert.equal(classified.kind, "usage");
  if (classified.kind !== "usage") throw new Error("expected usage");
  assert.equal(classified.usage.inputTokens, 28658);
  assert.equal(classified.usage.cacheReadTokens, 67456);
});

test("MiniMax usage row bills the turn total while the context ring keeps last occupancy", () => {
  const stored = {
    id: "use_minimax_harness",
    at: 1,
    provider: "custom" as const,
    model: "MiniMax-M3",
    inputTokens: 81_929,
    outputTokens: 8_196,
    cacheReadTokens: 1_089_280,
    cacheWriteTokens: 0,
    contextUsed: 24_141,
  };
  assert.equal(eventTotal(stored), stored.inputTokens + stored.outputTokens + stored.cacheWriteTokens);
  assert.equal(occupancyFromUsage(stored, 1_000_000), 24_141);
  const ring = estimateChatContext({
    contextUsed: 24_141,
    windowSize: 1_000_000,
    messages: [
      { text: "a".repeat(8_000) },
      { text: "b".repeat(8_564) },
    ],
  });
  assert.equal(ring.used, 24_141);
  assert.ok(ring.used !== eventTotal(stored));

  const firstHttp = { provider: "custom" as const, model: "MiniMax-M3", inputTokens: 2766, outputTokens: 43, cacheReadTokens: 128, cacheWriteTokens: 0 };
  const secondHttp = { provider: "custom" as const, model: "MiniMax-M3", inputTokens: 211, outputTokens: 445, cacheReadTokens: 2816, cacheWriteTokens: 0 };
  const folded = finalizeTurnUsage([firstHttp, secondHttp]);
  assert.equal(folded.inputTokens, firstHttp.inputTokens + secondHttp.inputTokens);
  assert.equal(folded.outputTokens, firstHttp.outputTokens + secondHttp.outputTokens);
  const lastOccupancy = occupancyFromUsage(secondHttp, 1_000_000);
  const billed = eventTotal({
    ...folded,
    id: "fold",
    at: 1,
    cacheReadTokens: folded.cacheReadTokens ?? 0,
    cacheWriteTokens: folded.cacheWriteTokens ?? 0,
  });
  assert.ok(lastOccupancy !== undefined);
  assert.ok(billed !== lastOccupancy);

  const kimiFolded = finalizeTurnUsage([
    { provider: "custom", model: "hf:moonshotai/Kimi-K3", inputTokens: 500_000, outputTokens: 1_200, cacheReadTokens: 0, cacheWriteTokens: 0 },
    { provider: "custom", model: "hf:moonshotai/Kimi-K3", inputTokens: 510_000, outputTokens: 2_400, cacheReadTokens: 0, cacheWriteTokens: 0 },
    { provider: "custom", model: "hf:moonshotai/Kimi-K3", inputTokens: 520_000, outputTokens: 3_100, cacheReadTokens: 0, cacheWriteTokens: 0 },
  ]);
  assert.equal(kimiFolded.inputTokens, 520_000);
  assert.equal(kimiFolded.outputTokens, 3_100);
});

test("mergeUsageDraft prefers a running turn total over summing it", () => {
  const lastRequest = {
    provider: "grok" as const,
    model: "grok-4.6",
    inputTokens: 66494,
    outputTokens: 5202,
    cacheReadTokens: 461440,
  };
  const sameAgain = mergeUsageDraft(lastRequest, { ...lastRequest });
  assert.equal(sameAgain.inputTokens, 66494);
  assert.equal(sameAgain.outputTokens, 5202);
  assert.equal(sameAgain.cacheReadTokens, 461440);

  const turnTotal = mergeUsageDraft(
    { provider: "grok", model: "grok-4.6", inputTokens: 5000, outputTokens: 400, cacheReadTokens: 50_000 },
    { provider: "grok", model: "grok-4.6", inputTokens: 66494, outputTokens: 5202, cacheReadTokens: 461440 },
  );
  assert.equal(turnTotal.inputTokens, 66494);
  assert.equal(turnTotal.outputTokens, 5202);
  assert.equal(turnTotal.cacheReadTokens, 461440);

  const summed = mergeUsageDraft(
    { provider: "grok", model: "grok-4.6", inputTokens: 17050, outputTokens: 2040, cacheReadTokens: 96768 },
    { provider: "grok", model: "grok-4.6", inputTokens: 4573, outputTokens: 1590, cacheReadTokens: 92288 },
  );
  assert.equal(summed.inputTokens, 21623);
  assert.equal(summed.outputTokens, 3630);
  assert.equal(summed.cacheReadTokens, 189056);

  const folded = finalizeTurnUsage([
    { provider: "grok", model: "grok-4.6", inputTokens: 17050, outputTokens: 2040, cacheReadTokens: 96768 },
    { provider: "grok", model: "grok-4.6", inputTokens: 4573, outputTokens: 1590, cacheReadTokens: 92288 },
    { provider: "grok", model: "grok-4.6", inputTokens: 21623, outputTokens: 3630, cacheReadTokens: 189056 },
  ]);
  assert.equal(folded.inputTokens, 21623);
  assert.equal(folded.outputTokens, 3630);
  assert.equal(folded.cacheReadTokens, 189056);
});

test("repairInflatedTurn undoes inclusive+exclusive double counts", () => {
  const repaired = repairInflatedTurn({
    inputTokens: 594428,
    outputTokens: 10404,
    cacheReadTokens: 461440,
  });
  assert.equal(repaired.inputTokens, 66494);
  assert.equal(repaired.outputTokens, 5202);
  assert.equal(repaired.cacheReadTokens, 461440);

  const uncachedFirst = repairInflatedTurn({
    inputTokens: 16082,
    outputTokens: 57,
    cacheReadTokens: 1408,
  });
  assert.equal(uncachedFirst.inputTokens, 16082);
  assert.equal(uncachedFirst.outputTokens, 57);

  const alreadyExclusive = repairInflatedTurn({
    inputTokens: 17050,
    outputTokens: 2040,
    cacheReadTokens: 96768,
  });
  assert.equal(alreadyExclusive.inputTokens, 17050);

  const hydrated = normalizeUsage([
    {
      id: "use_inflated",
      at: Date.now(),
      provider: "grok",
      model: "grok-4.6",
      inputTokens: 917770,
      outputTokens: 13356,
      cacheReadTokens: 693248,
      cacheWriteTokens: 0,
    },
  ]);
  assert.equal(hydrated[0].inputTokens, 112261);
  assert.equal(hydrated[0].outputTokens, 6678);
});

const EFFORT_WIRE: Record<(typeof GROK_EFFORT_INPUTS)[number], string> = {
  low: "low",
  medium: "medium",
  high: "high",
  extra: "xhigh",
  xhigh: "xhigh",
};

for (const input of GROK_EFFORT_INPUTS) {
  test(`shipped effort resolver maps ${input} to --reasoning-effort ${EFFORT_WIRE[input]}`, () => {
    const mapped = resolveGrokEffort(input);
    assert.equal(mapped, EFFORT_WIRE[input]);
    const spec = buildGrokLaunchSpec({
      model: "grok-4.6",
      effort: input,
      cwd: ROOT,
      mode: "ask",
    });
    assert.ok(spec.argv.includes("--reasoning-effort"));
    assert.equal(spec.argv[spec.argv.indexOf("--reasoning-effort") + 1], mapped);
    assert.equal(spec.effort, mapped);
  });
}

test("parseEffort and COMMANDS ship extra as xhigh and include /compact", () => {
  assert.equal(parseEffort("extra"), "xhigh");
  assert.equal(parseEffort("xhigh"), "xhigh");
  assert.equal(parseEffort("low"), "low");
  assert.equal(parseEffort("max"), "max");
  assert.equal(parseEffort("ultra"), "ultra");
  assert.equal(effortsFor("grok", "grok-4.6").map((item) => item.id).join(","), "low,medium,high,xhigh");
  assert.deepEqual(
    effortsFor("custom", "MiniMax-M3").map((item) => item.id),
    ["off", "minimal", "low", "medium", "high"],
  );
  assert.deepEqual(
    effortsFor("custom", "MiniMax-M2.7").map((item) => item.id),
    ["off", "minimal", "low", "medium", "high"],
  );
  assert.deepEqual(
    effortsFor("custom", "qwen3.8-27b").map((item) => item.id),
    ["off", "low", "medium", "xhigh"],
  );
  assert.notDeepEqual(
    effortsFor("custom", "Qwen3-8B").map((item) => item.id),
    ["off", "low", "medium", "xhigh"],
  );
  assert.notDeepEqual(
    effortsFor("custom", "Qwen3-80B").map((item) => item.id),
    ["off", "low", "medium", "xhigh"],
  );
  assert.ok(effortsFor("codex", "gpt-5.6-sol").some((item) => item.id === "ultra"));
  assert.ok(COMMANDS.some((command) => command.name === "/compact" && command.run === "compact"));
  assert.ok(COMMANDS.some((command) => command.name === "/effort" && command.run === "effort"));
  assert.ok(filterCommands("/compact").some((command) => command.run === "compact"));
});

test("classifyAcpUpdate extracts tool_call and tool_call_update title status detail", () => {
  const started = classifyAcpUpdate({
    sessionUpdate: "tool_call",
    toolCallId: "call_1",
    title: "Read",
    status: "in_progress",
    rawInput: { path: "src/main.rs" },
  });
  assert.equal(started.kind, "tool");
  if (started.kind !== "tool") throw new Error("expected tool");
  assert.equal(started.tool.toolCallId, "call_1");
  assert.equal(started.tool.title, "Read");
  assert.equal(started.tool.status, "in_progress");
  assert.match(started.tool.detail, /src\/main\.rs/);
  const absWrite = extractToolEvent({
    sessionUpdate: "tool_call",
    toolCallId: "call_abs",
    title: "Edit",
    status: "completed",
    rawInput: { path: "/Users/someone/workspace/Go7-Workhorse-github/electron/main.ts" },
  });
  assert.equal(absWrite?.detail, "/Users/someone/workspace/Go7-Workhorse-github/electron/main.ts");
  assert.equal(shortDisplayPath(absWrite?.detail ?? ""), "electron/main.ts");
  assert.match(
    collapseToolText(`Edit · completed — ${absWrite?.detail ?? ""}`, "completed"),
    /Edit · completed — electron\/main\.ts/,
  );

  const dumped = extractToolEvent({
    sessionUpdate: "tool_call_update",
    toolCallId: "call_1",
    status: "completed",
    rawOutput: { type: "ReadFile", content: "Read c:\\\\docs\\\\guide.md — completed — {\"type\":\"FileContent\"" },
  });
  assert.ok(dumped);
  assert.equal(dumped?.toolCallId, "call_1");
  assert.equal(dumped?.status, "completed");
  assert.equal(dumped?.detail, "");

  const cursorWrite = extractToolEvent({
    sessionUpdate: "tool_call",
    toolCallId: "edit_file_1",
    title: "Edit File",
    status: "completed",
    rawInput: { file_path: "nothing.md" },
  });
  assert.equal(cursorWrite?.title, "Edit File");
  assert.equal(cursorWrite?.detail, "nothing.md");
  assert.equal(
    extractToolEvent({
      sessionUpdate: "tool_call",
      toolCallId: "edit_file_2",
      title: "Edit File",
      status: "completed",
      locations: [{ path: path.join("C:", "proj", "another-one.md") }],
    })?.detail,
    path.join("C:", "proj", "another-one.md"),
  );

  const rows = upsertToolMessage(
    upsertToolMessage([], started.tool, 1),
    { toolCallId: "call_1", title: "", status: dumped!.status, detail: dumped!.detail },
    2,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, "tool");
  assert.equal(rows[0].text, "Read · completed — src/main.rs");
  assert.match(formatToolLine("Read", "in_progress", "src/main.rs"), /Read · in_progress — src\/main\.rs/);
  assert.match(
    formatToolLine("Edit", "completed", "C:\\Users\\someone\\Projects\\two-talking-llms\\nothing.md"),
    /nothing\.md/,
  );
  const keptPath = upsertToolMessage(
    [],
    {
      toolCallId: "edit:C:\\Users\\someone\\Projects\\two-talking-llms\\nothing.md",
      title: "Edit",
      status: "completed",
      detail: "C:\\Users\\someone\\Projects\\two-talking-llms\\nothing.md",
    },
    3,
  );
  assert.match(keptPath[0]?.text ?? "", /nothing\.md/);
  assert.equal(formatToolLine("Read", "completed", "a".repeat(400)), "Read · completed");
  assert.match(collapseToolText(`Read · completed — ${"x".repeat(500)}`, "completed"), /^Read · completed$/);
  assert.match(
    collapseToolText("Write `C:\\\\Users\\\\someone\\\\Projects\\\\Go7-Workhorse\\\\WALK-TEST-EDIT.md` · completed", "completed"),
    /WALK-TEST-EDIT\.md/,
  );
});

test("compact and auto-compact notifications update reported contextUsed", () => {
  const auto = extractCompactEvent({
    sessionUpdate: "auto_compact_completed",
    tokens_before: 40000,
    tokens_after: 12000,
  });
  assert.ok(auto);
  assert.equal(auto?.trigger, "auto");
  assert.equal(auto?.tokensBefore, 40000);
  assert.equal(auto?.tokensAfter, 12000);
  assert.equal(auto?.contextUsed, 12000);
  assert.equal(applyCompactUsage(40000, auto!), 12000);

  const classified = classifyAcpUpdate({
    sessionUpdate: "compact_boundary",
    usage: { input_tokens: 8000, cache_read_input_tokens: 100 },
  });
  assert.equal(classified.kind, "compact");
  if (classified.kind !== "compact") throw new Error("expected compact");
  assert.equal(applyCompactUsage(50000, classified.compact), 8100);

  const rows = upsertCompactMessage([], { trigger: "manual", tokensBefore: 20000, tokensAfter: 5000, contextUsed: 5000 }, 3);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, "compact");
  assert.match(rows[0].text, /20/);
  assert.match(rows[0].text, /5/);
});

test("chat markdown turns status dumps into facts and renders inline marks", () => {
  const inline = parseInline("I’m **Grok 4.6** on `C:\\\\Workhorse`");
  assert.deepEqual(inline.map((part) => part.type), ["text", "strong", "text", "code"]);
  assert.equal(parseFactLine("- **Model:** Grok 4.6 (Grok Build CLI)")?.label, "Model");
  assert.equal(parseFactLine("- **Workspace:** `C:\\\\Users\\\\someone\\\\Projects\\\\Go7-Workhorse`")?.value, "C:\\\\Users\\\\someone\\\\Projects\\\\Go7-Workhorse");

  const blocks = parseChatMarkdown(
    [
      "Nothing is running in the background from this session.",
      "",
      "- **Model:** Grok 4.6 (Grok Build CLI)",
      "- **Workspace:** `C:\\\\Users\\\\someone\\\\Projects\\\\Go7-Workhorse`",
      "- **Background commands / monitors / subagents:** none",
      "",
      "I’m idle and waiting on your next task.",
    ].join("\n"),
  );
  assert.equal(blocks[0].type, "p");
  assert.equal(blocks[1].type, "facts");
  if (blocks[1].type !== "facts") throw new Error("expected facts");
  assert.equal(blocks[1].rows.length, 3);
  assert.equal(blocks[1].rows[0].label, "Model");
  assert.equal(blocks[2].type, "p");

  const pane = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  assert.match(pane, /MessageBody/);
  assert.doesNotMatch(pane, /Grok · /);
  assert.match(deskCss(), /\.turn\.user \.say/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8"), /part\.type === "em"/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8"), /parseInline\(row\.value\)/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8"), /followBottom/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8"), /CodeBlock/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8"), /md-pre-copy/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8"), /wrapMarkdown/);

  const asked = peelAskMarkup(
    [
      "Want me to spawn a custom agent?",
      "<Ask> <question>How do you want to proceed with Grok?</question> <options> <item><label>Use native Grok</label> <description>Flip Grok on in Settings.</description> </item>",
      "<item><label>Wait</label><description>Enable Grok yourself.</description></item> </options> </Ask>",
    ].join(" "),
  );
  assert.doesNotMatch(asked, /<Ask>|<question>|<options>|<item>|<label>/i);
  assert.match(asked, /How do you want to proceed with Grok\?/);
  assert.match(asked, /Use native Grok/);
  assert.match(asked, /Flip Grok on in Settings/);
  const askedBlocks = parseChatMarkdown(asked);
  assert.ok(askedBlocks.some((block) => block.type === "ol" || block.type === "p"));
  const leftover = peelAskMarkup(
    "1. label>Use native Grok (recommend) Flip Grok on. — Flip Grok on.\n1. label>Wait — I'll enable Grok manually You'll enable Grok.",
  );
  assert.doesNotMatch(leftover, /label>/i);
  assert.match(leftover, /Use native Grok/);
  assert.match(leftover, /Wait/);

  const italic = parseInline("say *hello* now");
  assert.deepEqual(italic.map((part) => part.type), ["text", "em", "text"]);
  const exactIdentifier = parseInline("MINIMAX_M3_LIVE_OK");
  assert.deepEqual(exactIdentifier, [{ type: "text", text: "MINIMAX_M3_LIVE_OK" }]);
  assert.equal(mergeStreamedText("MiniMax is ready.", "MiniMax is ready."), "MiniMax is ready.");
  assert.equal(mergeStreamedText("MiniMax is", "MiniMax is ready."), "MiniMax is ready.");
  assert.equal(mergeStreamedText("agent-to-", "to-agent"), "agent-to-agent");
  const link = parseInline("see [Workhorse](https://example.com)");
  assert.equal(link[1]?.type, "link");
  if (link[1].type !== "link") throw new Error("expected link");
  assert.equal(link[1].href, "https://example.com");
  assert.equal(safeExternalUrl("https://platform.openai.com/docs"), "https://platform.openai.com/docs");
  assert.equal(safeExternalUrl("javascript:alert(1)"), null);
  assert.equal(safeExternalUrl("file:///etc/passwd"), null);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8"), /openWebUrl/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8"), /md-file/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8"), /harvestFilePath/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8"), /FileOpenProvider/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8"), /nearby=\{nearby\}/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "turns.ts"), "utf8"), /recentTranscriptText/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "FileOpen.tsx"), "utf8"), /harvestFilePath/);
  assert.match(readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8"), /guardNavigation\(contents/);
  assert.match(readFileSync(path.join(ROOT, "electron", "ipc-sender.ts"), "utf8"), /setWindowOpenHandler/);
  assert.match(readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8"), /shell\.openExternal/);
  assert.match(readFileSync(path.join(ROOT, "electron", "preload.ts"), "utf8"), /shell:open/);
  const picture = parseInline("![A moonlit workhorse](https://imagine.x.ai/out.png)");
  assert.equal(picture[0]?.type, "image");
  const embed = parseChatMarkdown("[A moonlit workhorse in a foggy field](C:\\\\tmp\\\\out.png)");
  assert.equal(embed[0]?.type, "image");
  if (embed[0].type !== "image") throw new Error("expected image");
  assert.equal(embed[0].alt, "A moonlit workhorse in a foggy field");
  const relative = parseChatMarkdown("Here you go.\n\n![A wild neon jellyfish-city scene](images/1.jpg)\n");
  assert.equal(relative.some((block) => block.type === "image"), true);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8"), /md-image/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8"), /ImageZoom/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8"), /mdImageInitialSrc/);
  assert.doesNotMatch(readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8"), /useMediaPaintReady/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8"), /MediaPaintProvider/);
  const scheduled: Array<() => void> = [];
  const queue = createMediaPaintQueue();
  const seen: string[] = [];
  enqueueMediaPaint(queue, () => seen.push("a"), (fn) => scheduled.push(fn) && scheduled.length, () => {});
  enqueueMediaPaint(queue, () => seen.push("b"), (fn) => scheduled.push(fn) && scheduled.length, () => {});
  assert.deepEqual(seen, []);
  scheduled.shift()?.();
  assert.deepEqual(seen, ["a"]);
  scheduled.shift()?.();
  assert.deepEqual(seen, ["a", "b"]);
  resetMediaPaint(queue, () => {});
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "ImageZoom.tsx"), "utf8"), /image-zoom/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "ImageZoom.tsx"), "utf8"), /anchorFromClick/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "ImageZoom.tsx"), "utf8"), /zoomOriginPercent/);
  assert.match(deskCss(), /\.image-zoom/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8"), /vendorSessionId/);
  const mainSrc = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  assert.match(mainSrc, /displaySrcForHref/);
  assert.match(mainSrc, /resolveMediaProtocolFile/);
  assert.match(mainSrc, /workhorse-media/);
  assert.match(mainSrc, /protocol\.registerSchemesAsPrivileged/);
  assert.match(mainSrc, /protocol\.handle\("workhorse-media"/);
  assert.doesNotMatch(mainSrc, /fileToDataUrl/);
  assert.doesNotMatch(mainSrc, /toString\("base64"\)/);
  assert.doesNotMatch(mainSrc, /newestImageIn/);
  const guessed = mediaFileCandidates("images/1.jpg", {
    cwd: "C:\\Users\\someone\\Projects\\Go7-Workhorse",
    vendorSessionId: "019ff9cd-bab5-7b22-94ee-aa6a8fbd4b3b",
    home: "C:\\Users\\someone",
  });
  assert.ok(
    guessed.some(
      (item) =>
        item.includes("019ff9cd-bab5-7b22-94ee-aa6a8fbd4b3b") &&
        (item.endsWith("images\\1.jpg") || item.endsWith("images/1.jpg")),
    ),
  );
  assert.match(textFromContent({ type: "image", mimeType: "image/png", data: "abc", name: "shot" }), /!\[shot\]\(data:image\/png;base64,abc\)/);

  assert.equal(
    unsquashSentences("Yes. I'll load the image skill and generate a sample so you can see the result.Yes. Here's a sample:"),
    "Yes. I'll load the image skill and generate a sample so you can see the result. Yes. Here's a sample:",
  );
  assert.equal(joinChatText("so you can see the result.", "Yes. Here's a sample:"), "so you can see the result. Yes. Here's a sample:");
  assert.equal(joinChatText("Hello ", "world"), "Hello world");

  const wrapped = wrapMarkdown("hello", 0, 5, "**");
  assert.equal(wrapped.text, "**hello**");
  assert.equal(wrapMarkdown(wrapped.text, 0, wrapped.text.length, "**").text, "hello");

  const table = parseChatMarkdown(
    [
      "### Apply these",
      "| SKU | Price |",
      "|---|---:|",
      "| Darkest Dungeon PC | $2.39 |",
      "",
      "1. Hold GG.deals #1.",
    ].join("\n"),
  );
  assert.equal(table[0].type, "h");
  assert.equal(table[1].type, "table");
  if (table[1].type !== "table") throw new Error("expected table");
  assert.equal(table[1].rows.length, 1);
  assert.equal(table[1].aligns[1], "right");
  assert.equal(table[2].type, "ol");
  const mashed = parseMarkdownTable([
    "| SKU | Action | |---|---| | Darkest Dungeon PC | Keep |",
  ]);
  assert.ok(mashed);
  assert.ok((mashed?.headers.length ?? 0) >= 2);
  assert.ok((mashed?.rows.length ?? 0) >= 1);
  const mashedText = JSON.stringify(mashed);
  assert.match(mashedText, /SKU/);
  assert.match(mashedText, /Darkest Dungeon PC/);
  const peeled = peelPlanningPreamble(
    "I'll look up Loaded.com and inspect the discount tools.\n\n### Apply these\nKeep the #1 slot.",
  );
  assert.match(peeled.thought, /I'll look up/);
  assert.match(peeled.body, /Apply these/);
  const codex = peelPlanningPreamble(
    [
      "I'll list the other sidebar chats and read their preview text. The sidebar preview is the last-message snippet on each other chat. Here are the ones at the top of the list:",
      "Create WALK-TEST-EDIT.md Walk Test File (Walk Test, Grok 4.6)   > I'll create that walk-test file",
      "This chat’s own preview is currently: I'll list the other sidebar chats and read their preview text.",
      "There are more chats below those (peer tests, startup-error threads, WORKHORSE-LIVE-OK, pong, etc.). If you meant one specific title, say which and I’ll quote only that preview.",
    ].join("\n\n"),
  );
  assert.match(codex.thought, /I'll list the other sidebar chats/);
  assert.match(codex.body, /There are more chats below those/);
  assert.doesNotMatch(codex.body, /Create WALK-TEST-EDIT/);
  const liveThink = peelPlanningPreamble("I'll inspect the workspace and then edit the file.", true);
  assert.match(liveThink.thought, /I'll inspect the workspace/);
  assert.equal(liveThink.body, "");
  const finishedThink = peelPlanningPreamble("I'll inspect the workspace and then edit the file.", false);
  assert.equal(finishedThink.thought, "");
  assert.match(finishedThink.body, /I'll inspect the workspace/);
  const leaked = peelPlanningPreamble(
    [
      "I want to be upfront with you: I'm a bot inside a Workhorse chat, so I can't drive the GUI.",
      "Let me first see what's actually here, and what you mean by a project for Workhorse.",
      "Excellent — I now know exactly what a project is. A Project is a typed object with id and name.",
    ].join("\n\n"),
  );
  assert.match(leaked.body, /I want to be upfront/);
  assert.doesNotMatch(leaked.body, /Let me first see/);
  assert.doesNotMatch(leaked.body, /Excellent —/);
  assert.match(leaked.thought, /Let me first see/);
  const tagged = peelPlanningPreamble("<think>scan the folders first</think>\n\nHere is the project shape.");
  assert.match(tagged.thought, /scan the folders first/);
  assert.match(tagged.body, /Here is the project shape/);
  assert.doesNotMatch(tagged.body, /<think/);
  const mmLeak = [
    "Sweeping the D drive for Space Battle folders now.</mm:think>Searching D:\\ for space* folders. Let me also list the root to see what's on D. Got it — found two candidate folders on D:\\. Let me peek inside both to see which is the real one.</mm:think>Both folders exist. Let me check what's inside each so I know which to allocate. Got it — D:\\Godot\\Projects\\demo-game\\ is the canonical Space Battle project (full code, scenes, project.godot with the SpaceBattle autoload). The space folder is just an empty scratch directory.",
    "",
    "Allocating now.</mm:think>Done. Allocated “Space Battle” as a Workhorse project linked to D:\\Godot\\Projects\\demo-game\\. This chat has been moved into it.",
  ].join("\n");
  const mm = peelThinkTags(mmLeak);
  assert.match(mm.thought, /Sweeping the D drive/);
  assert.match(mm.thought, /Searching D:\\ for space/);
  assert.doesNotMatch(mm.body, /<\/?mm:think>/i);
  assert.doesNotMatch(mm.body, /Sweeping the D drive/);
  assert.match(mm.body, /Done\. Allocated/);
  assert.match(mm.body, /D:\\Godot\\Projects\\demo-game/);
  const mmShown = peelPlanningPreamble(mmLeak);
  assert.doesNotMatch(mmShown.body, /<\/?mm:think>/i);
  assert.doesNotMatch(mmShown.body, /Sweeping the D drive/);
  assert.match(mmShown.body, /Done\. Allocated/);
  const otisLeak = [
    "The shell seems to be rejecting findstr. Let me try a different approach using the read_file tool.",
    "",
    "- `chaff_pod.gd` has PAYLOAD_CHAFF / PAYLOAD_FLARE.",
    "- `craft_definition.gd` has ZONE_* identifiers.",
    "",
    "Now I have full ground truth. Let me look at one more thing — write_file truncated mid-sentence.",
    "",
    "The Set-Content still has UTF-8 encoding issues. Plan: append via Add-Content.",
    "",
    "Wait — that file is 34,000 chars. The write_file tool may have a char limit.",
    "",
    "# REPORT",
    "",
    "## (4) Files written",
    "",
    "- **`scripts/audio/AUDIO_EVENTS.md`** -- new canonical catalog.",
  ].join("\n");
  const otis = peelPlanningPreamble(otisLeak);
  assert.match(otis.body, /chaff_pod\.gd/);
  assert.match(otis.body, /AUDIO_EVENTS\.md/);
  assert.match(otis.body, /# REPORT/);
  assert.doesNotMatch(otis.body, /findstr/);
  assert.doesNotMatch(otis.body, /write_file/);
  assert.doesNotMatch(otis.body, /Set-Content/);
  assert.doesNotMatch(otis.body, /truncated mid-sentence/);
  assert.match(otis.thought, /findstr/);
  assert.match(otis.thought, /write_file/);
  const drafted = [
    "The user is asking if I can see the chats. I should call workhorse_list_chats to show the chats in the sidebar. Let me count: 29 entries total. Let me list them in a clean way, grouped by provider/model since that's what shows what bots are on the desk. Provider breakdown:",
    "- custom (MiniMax-M3): many chats",
    "- grok (grok-4.6): several chats",
    "By vendor:",
    "- Mini Max (M3, custom) — 14 chats",
    "- Grok 4.6 — 8 chats",
    "Status: 28 idle, 1 running",
    "Want me to read the full transcript of any specific chat?",
  ].join("\n");
  const reply = [
    "Yes — I can see all 29 sidebar chats in this Workhorse window. Here's the breakdown:",
    "",
    "By vendor:",
    "- Mini Max (M3, custom) — 14 chats",
    "- Grok 4.6 — 8 chats",
    "",
    "Status: 28 idle, 1 running (this chat).",
  ].join("\n");
  const split = splitThoughtFromOutput(drafted);
  assert.match(split.thought, /I should call workhorse_list_chats/);
  assert.doesNotMatch(split.thought, /Mini Max \(M3, custom\)/);
  assert.doesNotMatch(split.thought, /By vendor/);
  assert.doesNotMatch(split.thought, /Provider breakdown/);
  assert.match(split.leaked, /custom \(MiniMax-M3\)|Provider breakdown|By vendor/);
  const cleaned = stripOutputFromThought(drafted, reply);
  assert.match(cleaned, /The user is asking/);
  assert.doesNotMatch(cleaned, /14 chats/);
  assert.doesNotMatch(cleaned, /Yes — I can see/);
  assert.doesNotMatch(cleaned, /By vendor/);
  const shown = thoughtForReply({
    thoughtMessages: [{ text: drafted }],
    assistantText: reply,
  });
  assert.match(shown, /I should call workhorse_list_chats/);
  assert.doesNotMatch(shown, /14 chats/);
  assert.doesNotMatch(shown, /Yes — I can see/);
  assert.doesNotMatch(shown, /By vendor/);
  const include = parseChatMarkdown("#include <stdio.h>\n##### Deep\n#\nHello");
  assert.ok(include.length >= 3);
  assert.ok(include.some((block) => block.type === "p"));
  assert.ok(include.some((block) => block.type === "h"));
});

test("chat markdown keeps loose numbered lists as one incrementing sequence", () => {
  const inlineText = (parts: { type: string; text?: string }[]) =>
    parts.map((part) => ("text" in part ? String(part.text ?? "") : "")).join("");
  const olBlocks = (source: string) => parseChatMarkdown(source).filter((block) => block.type === "ol");

  const restarted = olBlocks(
    [
      "The closest matches:",
      "",
      "1. Bar fills, action is not done.",
      "",
      "1. Bar ends, nothing happens, animation loops.",
    ].join("\n"),
  );
  assert.equal(restarted.length, 1);
  if (restarted[0]?.type !== "ol") throw new Error("expected one ordered list");
  assert.equal(restarted[0].items.length, 2);
  assert.equal(inlineText(restarted[0].items[0] ?? []), "Bar fills, action is not done.");
  assert.equal(inlineText(restarted[0].items[1] ?? []), "Bar ends, nothing happens, animation loops.");
  for (const item of restarted[0].items) {
    assert.doesNotMatch(inlineText(item), /^\s*\d+\.\s/);
  }

  const sequential = olBlocks(
    [
      "1. Stop Host.",
      "",
      "2. After Duck logs in, take the prosthesis off.",
      "",
      "3. Reset Amputations.",
    ].join("\n"),
  );
  assert.equal(sequential.length, 1);
  if (sequential[0]?.type !== "ol") throw new Error("expected one sequential list");
  assert.equal(sequential[0].items.length, 3);
  assert.deepEqual(
    sequential[0].items.map((item) => inlineText(item)),
    ["Stop Host.", "After Duck logs in, take the prosthesis off.", "Reset Amputations."],
  );

  const tight = olBlocks("1. First\n2. Second\n3. Third");
  assert.equal(tight.length, 1);
  if (tight[0]?.type !== "ol") throw new Error("expected one tight list");
  assert.equal(tight[0].items.length, 3);

  const interrupted = parseChatMarkdown("1. Keep this.\n\nA paragraph in between.\n\n1. New list.");
  assert.deepEqual(
    interrupted.map((block) => block.type),
    ["ol", "p", "ol"],
  );

  const body = readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8");
  assert.match(body, /block\.type === "ol"/);
  assert.doesNotMatch(body, /\$\{itemIndex \+ 1\}\./);
  const css = deskCss();
  assert.doesNotMatch(css, /\.md ol\s*\{[^}]*list-style:\s*none/);
});

test("chat markdown drops Grok terminal table chrome before a real table", () => {
  const cellText = (cell: { type: string; text?: string }[]) =>
    cell.map((part) => ("text" in part ? String(part.text ?? "") : "")).join("");

  assert.equal(isTableChromeLine("| |"), true);
  assert.equal(isTableChromeLine("|---|"), true);
  assert.equal(isTableChromeLine("| | |---|"), true);
  assert.equal(isTableChromeLine("| Name | URL | Model | API | Context |"), false);

  const leaked = parseChatMarkdown(
    [
      "Here are the connected endpoints.",
      "",
      "| |",
      "|---|",
      "| Name | URL | Model | API | Context |",
      "| --- | --- | --- | --- | --- |",
      "| Synthetic | https://api.synthetic.dev | llama | OpenAI | 128k |",
    ].join("\n"),
  );
  assert.equal(leaked[0]?.type, "p");
  const leakedTable = leaked.find((block) => block.type === "table");
  if (!leakedTable || leakedTable.type !== "table") throw new Error("expected table");
  assert.deepEqual(leakedTable.headers.map(cellText), ["Name", "URL", "Model", "API", "Context"]);
  assert.equal(leakedTable.rows.length, 1);
  assert.deepEqual(leakedTable.rows[0].map(cellText), ["Synthetic", "https://api.synthetic.dev", "llama", "OpenAI", "128k"]);
  assert.equal(leaked.filter((block) => block.type === "p").length, 1);
  assert.doesNotMatch(JSON.stringify(leaked), /\| \||\|---\|/);

  const mashedChrome = parseChatMarkdown(
    [
      "| | |---|",
      "| Name | URL | Model | API | Context |",
      "|---|---|---|---|---|",
      "| Synthetic | https://api.synthetic.dev | llama | OpenAI | 128k |",
    ].join("\n"),
  );
  const mashedTable = mashedChrome.find((block) => block.type === "table");
  if (!mashedTable || mashedTable.type !== "table") throw new Error("expected mashed table");
  assert.deepEqual(mashedTable.headers.map(cellText), ["Name", "URL", "Model", "API", "Context"]);
  assert.equal(mashedTable.rows.length, 1);
  assert.equal(mashedChrome.some((block) => block.type === "p"), false);

  const chromeOnly = parseChatMarkdown("| |\n|---|");
  assert.equal(chromeOnly.length, 0);
  const fenced = parseChatMarkdown("```\n| |\n|---|\n```");
  assert.equal(fenced[0]?.type, "pre");
  if (fenced[0]?.type !== "pre") throw new Error("expected pre");
  assert.match(fenced[0].text, /\|---\|/);

  const realEmptyCell = parseChatMarkdown(
    ["| Name | URL |", "|---|---|", "| Synthetic | |"].join("\n"),
  );
  const kept = realEmptyCell.find((block) => block.type === "table");
  if (!kept || kept.type !== "table") throw new Error("expected kept table");
  assert.equal(kept.rows.length, 1);
  assert.equal(cellText(kept.rows[0][0]), "Synthetic");
  assert.equal(cellText(kept.rows[0][1]), "");
});

test("session bridge lists, finds, and reads chats for peer tools", async () => {
  const state = {
    projects: [{ id: "proj_1", name: "Alpha" }],
    sessions: [
      {
        id: "sess_aa",
        projectId: "proj_1",
        title: "Login fix",
        model: "grok-4.6",
        status: "idle",
        messages: [
          { role: "user", text: "Look at auth" },
          { role: "assistant", text: "Here is the login path" },
        ],
      },
      {
        id: "sess_bb",
        projectId: null,
        title: "Loose notes",
        model: "grok-4.6",
        messages: [{ role: "user", text: "hello" }],
      },
    ],
  };
  const listed = catalogSessions(state);
  assert.equal(listed.length, 2);
  assert.equal(listed[0].projectName, "Alpha");
  assert.equal(listed[0].preview, "Here is the login path");
  assert.equal(findSession(listed, "sess_aa")?.title, "Login fix");
  assert.equal(findSession(listed, "login")?.id, "sess_aa");
  const withGone = catalogSessions({
    projects: state.projects,
    sessions: [
      ...state.sessions,
      {
        id: "sess_archived",
        title: "Old login notes",
        archivedAt: 99,
        messages: [
          { role: "user", text: "archive me" },
          { role: "assistant", text: "this archived preview must stay hidden" },
        ],
      },
      {
        id: "sess_hidden",
        title: "Child of deleted",
        parentId: "sess_gone",
        hidden: true,
        messages: [{ role: "user", text: "orphan" }],
      },
    ],
  });
  assert.deepEqual(withGone.map((item) => item.id), ["sess_aa", "sess_bb"]);
  assert.equal(findSession(withGone, "Old login notes"), null);
  assert.equal(findSession([{ id: "sess_archived", title: "Old login notes", projectId: null, projectName: null, provider: "grok", model: "grok-4.6", status: "idle", archived: true, preview: "hidden", sidebar: "", messageCount: 1 }], "Old login notes"), null);
  assert.equal(sessionTranscript({ sessions: [{ id: "sess_archived", title: "Old login notes", archivedAt: 99, messages: [{ role: "user", text: "archive me" }] }] }, "Old login notes"), null);
  const transcript = sessionTranscript(state, "Login fix", 10);
  assert.equal(transcript?.messages.at(-1)?.text, "Here is the login path");
  assert.match(formatPeerPrompt("Login fix", "Need the route"), /Login fix/);
  assert.deepEqual(peerPromptParts({ kind: "peer", fromTitle: "Can You See Other Chats", text: "Hello from the other chat" }), {
    fromTitle: "Can You See Other Chats",
    text: "Hello from the other chat",
  });
  assert.deepEqual(peerPromptParts({ text: formatPeerPrompt("Alpha", "Need the route") }), {
    fromTitle: "Alpha",
    text: "Need the route",
  });
  const peerSaved = normalizeSession({
    id: "sess_peer",
    provider: "grok",
    model: "grok-4.6",
    messages: [{ id: "p", role: "user", kind: "peer", fromTitle: "Other", text: "ping", createdAt: 1 }],
  });
  assert.equal(peerSaved?.messages[0].kind, "peer");
  assert.equal(peerSaved?.messages[0].fromTitle, "Other");
  assert.equal(
    existingPeerReply(
      [
        {
          id: "sess_b",
          messages: [
            { role: "user", kind: "peer", text: "ping" },
            { role: "assistant", text: "pong from B" },
          ],
        },
      ],
      "sess_b",
      "ping",
    ),
    "pong from B",
  );
  assert.equal(existingPeerReply([{ id: "sess_b", messages: [] }], "sess_b", "ping"), null);
  assert.equal(
    existingPeerReply(
      [{ id: "sess_b", messages: [{ role: "user", kind: "peer", text: "ping", peerFromSessionId: "sess_a" }, { role: "assistant", text: "pong" }] }],
      "sess_b",
      "ping",
      "sess_c",
    ),
    null,
  );
  const userTurn = readFileSync(path.join(ROOT, "src", "ui", "UserTurn.tsx"), "utf8");
  assert.match(userTurn, /peer \? " peer"/);
  assert.match(userTurn, /from \"\.\/TurnActions\"/);
  assert.match(userTurn, /<\/div>\s*<TurnActions/);
  assert.doesNotMatch(readFileSync(path.join(ROOT, "src", "ui", "TurnActions.tsx"), "utf8"), /export function copyText/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "copy-text.ts"), "utf8"), /export function copyText/);
  assert.match(deskCss(), /\.turn\.user\.peer \.say/);

  const inboxRoot = path.join(ROOT, "dist-electron", ".peer-test");
  try {
    mkdirSync(inboxRoot, { recursive: true });
    const stateFile = path.join(inboxRoot, "workhorse-state.json");
    writeFileSync(stateFile, "{}");
    const record = writeBridgeRecord(stateFile, { url: "http://127.0.0.1:9", token: "abc" });
    assert.equal(readBridgeRecord(stateFile)?.token, "abc");
    const stop = watchPeerInbox(record.inbox, async (ask) => ({ text: `got:${ask.message}` }));
    let replied: string;
    try {
      replied = await askViaInbox(record.inbox, { fromSessionId: "a", toSessionId: "b", message: "hi" }, 4000);
    } finally {
      stop();
    }
    assert.equal(replied, "got:hi");
  } finally {
    rmSync(inboxRoot, { recursive: true, force: true });
  }
  assert.match(WORKHORSE_SESSION_RULES, /workhorse_read_chat/);
  assert.equal(workhorseMcpServer(), null);
  assert.equal(workhorseMcpScript(path.join("C:", "app", "dist-electron", "main.js")), path.join("C:", "app", "dist-electron", "workhorse-mcp.js"));
  assert.match(readFileSync(path.join(ROOT, "vite.config.ts"), "utf8"), /workhorse-mcp/);
  assert.match(readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8"), /workhorse-mcp\.js/);
  assert.match(readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8"), /requestSingleInstanceLock/);
  assert.equal(isElectronAppCommand("/Applications/Workhorse.app/Contents/MacOS/Workhorse"), true);
  assert.equal(isElectronAppCommand("C:/Program Files/Workhorse/Workhorse.exe"), true);
  assert.equal(isElectronAppCommand("/path/to/Electron"), true);
  assert.equal(isElectronAppCommand(process.execPath), false);

  const previous = {
    script: process.env.WORKHORSE_MCP_SCRIPT,
    url: process.env.WORKHORSE_BRIDGE_URL,
    token: process.env.WORKHORSE_BRIDGE_TOKEN,
    state: process.env.WORKHORSE_STATE_PATH,
  };
  const tempDir = path.join(ROOT, "dist-electron", ".mcp-test");
  const helper = path.join(tempDir, "workhorse-mcp.js");
  try {
    mkdirSync(tempDir, { recursive: true });
    process.env.WORKHORSE_MCP_SCRIPT = path.join(tempDir, "main.js");
    process.env.WORKHORSE_BRIDGE_URL = "http://127.0.0.1:9";
    process.env.WORKHORSE_BRIDGE_TOKEN = "token";
    process.env.WORKHORSE_STATE_PATH = path.join(ROOT, "package.json");
    assert.equal(workhorseMcpServer(), null);
    writeFileSync(helper, "export {}\n");
    const advertised = workhorseMcpServer();
    assert.equal(advertised?.name, "workhorse");
    assert.equal(advertised?.args[0], helper);
    process.env.WORKHORSE_MCP_COMMAND = "/Applications/Workhorse.app/Contents/MacOS/Workhorse";
    const packaged = workhorseMcpServer();
    assert.equal(packaged?.command, "/Applications/Workhorse.app/Contents/MacOS/Workhorse");
    assert.ok(packaged?.env?.some((row) => row.name === "ELECTRON_RUN_AS_NODE" && row.value === "1"));
    process.env.WORKHORSE_MCP_COMMAND = process.execPath;
    const asNode = workhorseMcpServer();
    assert.equal(asNode?.command, process.execPath);
    assert.ok(!asNode?.env?.some((row) => row.name === "ELECTRON_RUN_AS_NODE"));
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
    if (previous.script === undefined) delete process.env.WORKHORSE_MCP_SCRIPT;
    else process.env.WORKHORSE_MCP_SCRIPT = previous.script;
    if (previous.url === undefined) delete process.env.WORKHORSE_BRIDGE_URL;
    else process.env.WORKHORSE_BRIDGE_URL = previous.url;
    if (previous.token === undefined) delete process.env.WORKHORSE_BRIDGE_TOKEN;
    else process.env.WORKHORSE_BRIDGE_TOKEN = previous.token;
    if (previous.state === undefined) delete process.env.WORKHORSE_STATE_PATH;
    else process.env.WORKHORSE_STATE_PATH = previous.state;
  }

  const ready = await handleWorkhorseRpc({ jsonrpc: "2.0", id: 1, method: "initialize" });
  assert.equal((ready as { result?: { serverInfo?: { name?: string } } })?.result?.serverInfo?.name, "go7-workhorse");
  const listedTools = await handleWorkhorseRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const names = ((listedTools as { result?: { tools?: { name: string }[] } })?.result?.tools ?? []).map((tool) => tool.name);
  assert.deepEqual(names, [
    // First, so a harness reads the contract before anything else.
    "workhorse_capabilities",
    "workhorse_viewer_load",
    "workhorse_viewer_annotations",
    "workhorse_viewer_snapshot",
    "workhorse_delegate",
    "workhorse_continue_mission",
    "workhorse_list_chats",
    "workhorse_read_chat",
    "workhorse_ask_chat",
    "workhorse_spawn_agent",
    "workhorse_await_agents",
    "workhorse_list_agents",
    "workhorse_list_external_agents",
    "workhorse_agent_status",
    "workhorse_cancel_agent",
    "workhorse_list_bots",
    "workhorse_query_capacity",
    "workhorse_token_usage",
    "workhorse_mcp_inventory",
    "workhorse_find_bots",
    "workhorse_bot_knowledge",
    "workhorse_probe_runtime",
    "workhorse_plan",
    "workhorse_detect_custom",
    "workhorse_setup_custom_bot",
    "workhorse_list_projects",
    "workhorse_request_vendor",
    "workhorse_request_permission",
    "workhorse_create_project",
    "workhorse_move_chat",
    "workhorse_rename_chat",
    "workhorse_rename_project",
    "workhorse_delete_chat",
    "workhorse_delete_project",
    "workhorse_list_references",
    "workhorse_add_reference",
    "workhorse_delete_reference",
    "workhorse_list_skills",
    "workhorse_read_skill",
    "workhorse_list_api_tools",
    "workhorse_call_api_tool",
    "workhorse_chrome",
    "workhorse_computer",
    "workhorse_delete_bot",
  ]);
  const rpcPlan = ((listedTools as { result?: { tools?: { name: string; inputSchema?: unknown }[] } })?.result?.tools ?? [])
    .find((tool) => tool.name === "workhorse_plan");
  assert.match(JSON.stringify(rpcPlan?.inputSchema), /revise/);
  assert.match(JSON.stringify(rpcPlan?.inputSchema), /dependsOn/);
  assert.match(WORKHORSE_SESSION_RULES, /workhorse_spawn_agent/);
  assert.match(WORKHORSE_SESSION_RULES, /workhorse_setup_custom_bot/);
  assert.doesNotMatch(WORKHORSE_SESSION_RULES, /importFrom=auto/);
  assert.match(DESK_SPAWN_LAW, /OpenClaw and Hermes are harnesses; do not spawn them from that list/);
  assert.match(WORKHORSE_SESSION_RULES, /workhorse_add_reference/);
  assert.match(WORKHORSE_SESSION_RULES, /workhorse_create_project/);
  assert.match(WORKHORSE_SESSION_RULES, /workhorse_move_chat/);
  assert.match(WORKHORSE_SESSION_RULES, /workhorse_rename_chat/);
  assert.match(WORKHORSE_SESSION_RULES, /workhorse_rename_project/);
  assert.match(WORKHORSE_SESSION_RULES, /Do not delete and recreate/);
  assert.match(WORKHORSE_SESSION_RULES, /Visible sidebar names/);
  assert.match(WORKHORSE_SESSION_RULES, /the rename did not take/);
  assert.match(WORKHORSE_SESSION_RULES, /workhorse_delete_chat/);
  assert.match(WORKHORSE_SESSION_RULES, /workhorse_delete_project/);
  assert.match(WORKHORSE_SESSION_RULES, /puts THIS chat/);
  assert.match(WORKHORSE_SESSION_RULES, /After you ask the user to pick, stop/);
  assert.match(WORKHORSE_SESSION_RULES, /search likely folders first/i);
  assert.match(WORKHORSE_SESSION_RULES, /Documents, Desktop, and Projects/);
  assert.match(WORKHORSE_SESSION_RULES, /Search a named drive or folder now/);
  assert.match(WORKHORSE_SESSION_RULES, /never ask the user for a path when a matching folder exists/);
  assert.match(WORKHORSE_SESSION_RULES, /Never delete this chat on a bulk list/);
  assert.match(WORKHORSE_SESSION_RULES, /onlyThis=true only when the user asked to delete this chat alone/);
  assert.match(WORKHORSE_SESSION_RULES, /not a file on disk/);
  assert.match(WORKHORSE_SESSION_RULES, /only tell the user it exists if that list shows/);
  assert.doesNotMatch(WORKHORSE_SESSION_RULES, /sidebar project/);
  assert.match(WORKHORSE_SESSION_RULES, /never a sidebar anything/);
  const publicLaw = [
    WORKHORSE_SESSION_RULES,
    CUSTOM_HTTP_SESSION_RULES,
    CURSOR_SESSION_RULES,
    readFileSync(path.join(ROOT, "skills", "setup", "SKILL.md"), "utf8"),
  ].join("\n");
  assert.doesNotMatch(publicLaw, /Godot\\Projects/);
  assert.doesNotMatch(publicLaw, /D:\\ and C:\\/);
  assert.doesNotMatch(publicLaw, /project\.godot/);
  assert.doesNotMatch(publicLaw, /\/Users\//);
  assert.doesNotMatch(publicLaw, /Look at the D drive/);
  assert.doesNotMatch(readFileSync(path.join(ROOT, "electron", "custom-tools.ts"), "utf8"), /sidebar project/);
  assert.doesNotMatch(readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8"), /sidebar project/);
  assert.match(readFileSync(path.join(ROOT, "electron", "custom-tools.ts"), "utf8"), /workhorse_create_project/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "permissions.ts"), "utf8"), /create_project/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "permissions.ts"), "utf8"), /move_chat/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "permissions.ts"), "utf8"), /delete_project/);
  assert.match(WORKHORSE_SESSION_RULES, /desk slots/);
  assert.match(WORKHORSE_SESSION_RULES, /Do not read AGENTS\.md/);
  assert.match(WORKHORSE_SESSION_RULES, /do not fall back to reading source/);
  assert.match(WORKHORSE_SESSION_RULES, /sidebar subtitle/);
  assert.match(WORKHORSE_SESSION_RULES, /last user\/assistant snippet/);
  assert.match(WORKHORSE_SESSION_RULES, /archived and deleted chats/);
  assert.match(WORKHORSE_SESSION_RULES, /do not try a write to see if it fails/);
  assert.match(WORKHORSE_SESSION_RULES, /USER DECLINED/);
  assert.match(WORKHORSE_SESSION_RULES, /user said no for this chat/);
  assert.match(DESK_SPAWN_LAW, /Do not ask which vendor/);
  assert.match(DESK_SPAWN_LAW, /that vendor is a no-go/);
  assert.match(DESK_SPAWN_LAW, /Do not call workhorse_request_vendor/);
  assert.match(DESK_SPAWN_LAW, /API key is already on the desk|this chat’s own slot/);
  assert.match(DESK_SPAWN_LAW, /zero canCall rows/);
  assert.match(WORKHORSE_SESSION_RULES, /never say no custom bot is attached/);
  assert.match(WORKHORSE_SESSION_RULES, /Turned-off vendors are omitted/);
  assert.match(WORKHORSE_SESSION_RULES, /Talking to an existing sidebar chat is always allowed/);
  assert.doesNotMatch(WORKHORSE_SESSION_RULES, /pops a card|guess about the card/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /!item\.archivedAt/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /target\.archivedAt/);
  assert.match(readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8"), /workhorse_spawn_agent/);
  const mcp = readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8");
  assert.match(mcp, /formatDeskRoster/);
  assert.doesNotMatch(
    mcp.slice(mcp.indexOf("async function askChat"), mcp.indexOf("async function spawnAgent")),
    /requestVendorAccess/,
  );
  assert.match(
    mcp.slice(mcp.indexOf("async function listBots"), mcp.indexOf("function setupInput")),
    /postBridge/,
  );
  assert.match(readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8"), /workhorse_setup_custom_bot/);
  assert.match(readFileSync(path.join(ROOT, "electron", "workhorse-bridge.ts"), "utf8"), /\/spawn/);
  assert.match(readFileSync(path.join(ROOT, "electron", "workhorse-bridge.ts"), "utf8"), /\/bots/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /mode === "spawn"/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /mode === "bots"/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /action === "create-project"/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /action === "move-chat"/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /action === "rename-chat"/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /action === "rename-project"/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /action === "delete-chat"/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /action === "delete-project"/);
  assert.match(mcp, /setWorkhorseDeskAsk/);
  assert.match(readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8"), /setWorkhorseDeskAsk\(handlePeerAsk\)/);
  assert.match(mcp, /createWorkhorseProjectLocal/);
  assert.match(mcp, /timeoutMs: 12_000/);
  assert.match(mcp, /inbox: false/);
  assert.match(mcp, /action: "list-projects"/);
  assert.match(mcp, /parsed\.source \?\? "live"/);
  assert.match(mcp, /Do not tell the user a project exists unless it appears here/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /source: "live"/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /saveState/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /deskPersistBodyEqual/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "chats.ts"), "utf8"), /next.every\(\(session, index\) => session === sessions\[index\]\)/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /action === "add-reference"/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /action === "list-references"/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /action === "delete-reference"/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /action === "select-project"/);
  assert.match(readFileSync(path.join(ROOT, "electron", "workhorse-bridge.ts"), "utf8"), /create-project/);
  assert.match(readFileSync(path.join(ROOT, "electron", "workhorse-bridge.ts"), "utf8"), /move-chat/);
  assert.match(readFileSync(path.join(ROOT, "electron", "workhorse-bridge.ts"), "utf8"), /delete-project/);
  assert.match(readFileSync(path.join(ROOT, "electron", "workhorse-bridge.ts"), "utf8"), /add-reference/);

  const envRows = toAcpMcpEnv({ FOO: "bar", BAZ: "1" });
  assert.deepEqual(envRows, [
    { name: "FOO", value: "bar" },
    { name: "BAZ", value: "1" },
  ]);
  const merged = mergeMcpServers([{ name: "custom", command: "node", args: [], env: { TOKEN: "x" } }], null);
  assert.equal(merged[0].type, "stdio");
  assert.deepEqual(merged[0].env, [{ name: "TOKEN", value: "x" }]);
});

test("create-project writes the exact name locally and fails fast without a renderer", async () => {
  const scratch = mkdtempSync(path.join(os.tmpdir(), "wh-create-"));
  const stateFile = path.join(scratch, "workhorse-state.json");
  const appFolder = path.join(ROOT);
  const previous = {
    state: process.env.WORKHORSE_STATE_PATH,
    url: process.env.WORKHORSE_BRIDGE_URL,
    token: process.env.WORKHORSE_BRIDGE_TOKEN,
  };
  writeFileSync(
    stateFile,
    JSON.stringify({
      projects: [emptyProject("Go7-Workhorse", [appFolder])],
      sessions: [{ id: "sess_mini", projectId: "proj_other" }],
    }),
    "utf8",
  );
  try {
    process.env.WORKHORSE_STATE_PATH = stateFile;
    delete process.env.WORKHORSE_BRIDGE_URL;
    delete process.env.WORKHORSE_BRIDGE_TOKEN;
    const started = Date.now();
    const created = await handleWorkhorseRpc(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "workhorse_create_project",
          arguments: { name: "Workhorse Dev", folder: appFolder },
        },
      },
      { fromSessionId: "sess_mini" },
    );
    const elapsed = Date.now() - started;
    const text =
      (created as { result?: { content?: Array<{ text?: string }> } })?.result?.content
        ?.map((item) => item.text ?? "")
        .join("\n") ?? "";
    const parsed = JSON.parse(text) as { ok?: boolean; name?: string; folder?: string };
    assert.equal(parsed.ok, true);
    assert.equal(parsed.name, "Workhorse Dev");
    assert.equal(parsed.folder, appFolder);
    assert.ok(elapsed < 5_000);
    const saved = JSON.parse(readFileSync(stateFile, "utf8")) as {
      projects: Array<{ id: string; name: string; folders: Array<{ path: string }> }>;
      sessions: Array<{ id: string; projectId?: string | null }>;
    };
    const named = saved.projects.find((item) => item.name === "Workhorse Dev");
    assert.ok(named);
    assert.ok(named?.folders.some((folder) => folder.path === appFolder));
    assert.ok(saved.projects.some((item) => item.name === "Go7-Workhorse"));
    assert.equal(saved.sessions.find((item) => item.id === "sess_mini")?.projectId, named?.id);

    delete process.env.WORKHORSE_STATE_PATH;
    process.env.WORKHORSE_BRIDGE_URL = "http://127.0.0.1:9";
    process.env.WORKHORSE_BRIDGE_TOKEN = "dead";
    const failStart = Date.now();
    // Port 9 can black-hole a SYN on some Mac runners. A release Test step once
    // sat for half an hour on a call like this, so the elapsed assertion below
    // is the gate: no deadline is passed in, and none is honoured here.
    const failed = await handleWorkhorseRpc({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "workhorse_create_project", arguments: { name: "Workhorse Dev" } },
    });
    const failElapsed = Date.now() - failStart;
    const message = (failed as { error?: { message?: string } })?.error?.message ?? "";
    assert.match(message, /failed|bridge is not running|Do not tell the user the project exists/i);
    assert.ok(failElapsed < 4_000);
  } finally {
    if (previous.state === undefined) delete process.env.WORKHORSE_STATE_PATH;
    else process.env.WORKHORSE_STATE_PATH = previous.state;
    if (previous.url === undefined) delete process.env.WORKHORSE_BRIDGE_URL;
    else process.env.WORKHORSE_BRIDGE_URL = previous.url;
    if (previous.token === undefined) delete process.env.WORKHORSE_BRIDGE_TOKEN;
    else process.env.WORKHORSE_BRIDGE_TOKEN = previous.token;
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("desk bridge binds a real local port instead of :0", async () => {
  const bridge = await startWorkhorseBridge(async () => ({ text: "ok" }));
  try {
    assert.match(bridge.url, /^http:\/\/127\.0\.0\.1:[1-9]\d*$/);
    assert.doesNotMatch(bridge.url, /:0$/);
  } finally {
    bridge.close();
  }
});

test("desk bridge preserves executable plan actions", async () => {
  let seen: import("../electron/peer-inbox").PeerAsk | undefined;
  const bridge = await startWorkhorseBridge(async (ask) => {
    seen = ask;
    return { text: "ok" };
  });
  try {
    const response = await fetch(`${bridge.url}/bots`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({
        fromSessionId: "root",
        toSessionId: "",
        message: "plan",
        mode: "bots",
        action: "plan",
        planOperation: "view",
      }),
    });
    assert.equal(response.status, 200);
    assert.equal(seen?.action, "plan");
    assert.equal(seen?.planOperation, "view");
  } finally {
    bridge.close();
  }
});

test("create-project uses the live desk hook instead of a silent disk write", async () => {
  const seen: string[] = [];
  let fromSeen = "";
  const folder = mkdtempSync(path.join(os.tmpdir(), "wh-space-"));
  setWorkhorseDeskAsk(async (ask) => {
    seen.push(ask.action ?? "");
    if (ask.action === "create-project") fromSeen = ask.fromSessionId;
    if (ask.action === "list-projects") {
      return {
        text: JSON.stringify({
          source: "live",
          projects: [{ id: "proj_live", name: "Spaceship Battle", folders: [folder], chats: 1 }],
        }),
      };
    }
    return {
      text: JSON.stringify({
        ok: true,
        source: "live",
        name: ask.name,
        folder: ask.folder,
        projectId: "proj_live",
        projects: [{ id: "proj_live", name: ask.name, folders: [ask.folder] }],
      }),
    };
  });
  try {
    const created = await handleWorkhorseRpc(
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "workhorse_create_project",
          arguments: { name: "Spaceship Battle", folder },
        },
      },
      { fromSessionId: "sess_mini" },
    );
    const text =
      (created as { result?: { content?: Array<{ text?: string }> } })?.result?.content
        ?.map((item) => item.text ?? "")
        .join("\n") ?? "";
    assert.match(text, /proj_live/);
    assert.match(text, /Spaceship Battle/);
    assert.match(text, /"ok": true/);
    const listed = await handleWorkhorseRpc({
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "workhorse_list_projects", arguments: {} },
    });
    const listText =
      (listed as { result?: { content?: Array<{ text?: string }> } })?.result?.content
        ?.map((item) => item.text ?? "")
        .join("\n") ?? "";
    assert.match(listText, /Spaceship Battle/);
    assert.ok(seen.includes("create-project"));
    assert.ok(seen.includes("list-projects"));
    assert.equal(fromSeen, "sess_mini");
  } finally {
    setWorkhorseDeskAsk(null);
    rmSync(folder, { recursive: true, force: true });
  }
});

test("auto titles come from the prompt and upgrade raw slices", () => {
  assert.equal(titleFromPrompt("What do you have access to?"), "What do you have access to?");
  assert.equal(titleFromPrompt("make a game for me"), "make a game for me");
  assert.equal(
    titleFromPrompt("fix the login redirect on settings extra please"),
    "fix the login redirect on settings...",
  );
  assert.equal(titleFromPrompt("one two three four five six seven"), "one two three four five six...");
  const prompt = "testing, are you there? Can you hear me please";
  assert.equal(looksLikePromptSlice("testing, are you there? Can you...", prompt), true);
  assert.equal(looksLikePromptSlice("testing, are you there? Can you", prompt), true);
  assert.equal(looksLikePromptSlice("Availability check", prompt), false);
  const session: Session = {
    id: "sess_url",
    projectId: null,
    provider: "grok",
    model: "grok-4.6",
    effort: "medium",
    title: "New chat",
    mode: "ask",
    sandbox: "off",
    status: "idle",
    messages: [
      { id: "u", role: "user", text: "https://www.loaded.com/#q=Darkest%20Dungeon extra words here", createdAt: 1 },
    ],
    contextUsed: 0,
  };
  assert.equal(suggestedTitleForSession(session), "Loaded.com Darkest Dungeon extra words here");
  assert.equal(suggestedTitleForSession({ ...session, titleLocked: true }), undefined);
  assert.equal(suggestedTitleForSession({ ...session, title: "Loaded.com Darkest Dungeon" }), undefined);
  const sliced = {
    ...session,
    title: titleFromPrompt("https://www.loaded.com/#q=Darkest%20Dungeon extra words here"),
  };
  assert.equal(titleNeedsUpgrade(sliced), true);
  assert.equal(titleNeedsUpgrade({ ...sliced, title: "Loaded.com Darkest Dungeon" }), false);
  assert.equal(titleNeedsUpgrade({ ...sliced, titleLocked: true }), false);
  const draft: Session = { ...session, title: "New chat", messages: [] };
  assert.equal(autoTitleForSend(draft, "What do you have access to?"), "Have access to");
  assert.equal(
    autoTitleForSend({ ...draft, title: "Cursor Agent Guide" }, "can you make middle mouse pan"),
    "Make middle mouse pan",
  );
  assert.equal(autoTitleForSend({ ...draft, titleLocked: true }, "What do you have access to?"), undefined);
  assert.equal(autoTitleForSend(sliced, "thanks"), undefined);
  const named: Session = {
    ...session,
    title: "Workspace access",
    titleLocked: false,
    messages: [{ id: "u", role: "user", text: "Workspace access please keep this", createdAt: 1 }],
  };
  assert.equal(autoTitleForSend(named, "thanks"), undefined);
  const vendor = autoRenameChat([sliced], sliced.id, "Loaded.com Darkest Dungeon");
  assert.equal(vendor?.[0].title, "Loaded.com Darkest Dungeon");
  assert.equal(vendor?.[0].titleLocked, false);
  assert.equal(autoRenameChat([{ ...sliced, titleLocked: true }], sliced.id, "Should not win"), null);
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /titleAcceptsVendor\(owner, event\.title\)/);
  assert.match(store, /Never bill a model/);
  assert.match(store, /later metadata cannot retitle/);
  assert.doesNotMatch(store, /refreshGeneratedTitle/);
  assert.doesNotMatch(store, /completeChatTitle/);
  assert.doesNotMatch(store, /title-generate/);
  assert.doesNotMatch(store, /if \(owner && !isDefaultTitle\(owner\.title\)\) return current/);
});

test("intent titles reduce pings and filler without calling a model", () => {
  const prompt = "testing, are you there? Can you hear me please";
  assert.equal(looksLikePing(prompt), true);
  assert.equal(looksLikePing("fix the login redirect on settings extra please"), false);
  assert.equal(titleFromIntent(prompt), "Availability check");
  assert.equal(titleFromIntent("hi"), "Availability check");
  assert.equal(titleFromIntent("make a game for me"), "Make a game");
  assert.equal(titleFromIntent("fix the login redirect on settings extra please"), "Fix login redirect on settings");
  assert.equal(titleFromIntent("please can you implement the billing webhook"), "Implement the billing webhook");
  assert.equal(titleFromIntent("I want you to refactor the sidebar"), "Refactor the sidebar");
  assert.equal(titleFromIntent("What do you have access to?"), "Have access to");
  assert.equal(
    titleFromIntent("https://www.loaded.com/#q=Darkest%20Dungeon extra words here"),
    "Loaded.com Darkest Dungeon extra words here",
  );
  assert.equal(titleFromIntent(""), "New chat");
  assert.equal(titleFromIntent(prompt), titleFromIntent(prompt));
  const slice = titleFromPrompt(prompt);
  const ping: Session = {
    id: "sess_title",
    projectId: null,
    provider: "custom",
    model: "MiniMax-M3",
    effort: "medium",
    title: slice,
    mode: "ask",
    sandbox: "off",
    status: "idle",
    messages: [{ id: "u", role: "user", text: prompt, createdAt: 1 }],
    contextUsed: 0,
  };
  assert.equal(suggestedTitleForSession(ping), "Availability check");
  assert.equal(suggestedTitleForSession({ ...ping, titleLocked: true }), undefined);
  assert.equal(suggestedTitleForSession({ ...ping, title: "Availability check" }), undefined);
  assert.equal(autoTitleForSend({ ...ping, title: "New chat", messages: [] }, prompt), "Availability check");
  assert.equal(autoTitleForSend({ ...ping, title: "New chat", titleLocked: true, messages: [] }, prompt), undefined);
  const intent = { ...ping, title: "Availability check", titleLocked: false };
  assert.equal(looksLikeIntentTitle(intent.title, prompt), true);
  assert.equal(titleNeedsUpgrade(intent), true);
  assert.equal(titleAcceptsVendor(intent), true);
  assert.equal(titleAcceptsVendor(intent, "Workhorse desk orchestration rules"), false);
  const stolen = autoRenameChat([intent], intent.id, "Connection check");
  assert.equal(stolen?.[0].title, "Connection check");
  assert.equal(stolen?.[0].titleLocked, false);
  const later = autoRenameChat(stolen!, intent.id, "Ready when you are");
  assert.equal(later?.[0].title, "Ready when you are");
  assert.equal(titleAcceptsVendor(stolen![0]), false, "a live task keeps its first vendor title");
  const locked = renameChat([intent], intent.id, "My name");
  assert.equal(locked?.[0].titleLocked, true);
  assert.equal(titleAcceptsVendor(locked![0]), false);
  assert.equal(autoRenameChat(locked!, intent.id, "Vendor should lose"), null);
  const polluted = {
    ...intent,
    title: "Workhorse desk agent spawn and bot rules",
  };
  assert.equal(titleNeedsUpgrade(polluted), true);
  assert.equal(suggestedTitleForSession(polluted), "Availability check");
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  const main = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  const http = readFileSync(path.join(ROOT, "electron", "custom-http.ts"), "utf8");
  const row = readFileSync(path.join(ROOT, "src", "ui", "ChatRow.tsx"), "utf8");
  assert.equal(existsSync(path.join(ROOT, "src", "lib", "title-generate.ts")), false);
  assert.doesNotMatch(store, /generateChatTitle|completeChatTitle|refreshGeneratedTitle/);
  assert.match(store, /titleAcceptsVendor\(owner, event\.title\)/);
  assert.doesNotMatch(main, /custom:complete-title|completeCustomTitle/);
  assert.doesNotMatch(http, /completeCustomTitle|textFromCustomCompletion/);
  assert.match(row, /onDoubleClick/);
  assert.match(row, /Rename/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "commands.ts"), "utf8"), /\/rename/);
  assert.match(readFileSync(path.join(ROOT, "electron", "custom-tools.ts"), "utf8"), /workhorse_rename_chat/);
});

test("typing outside an input focuses the composer", () => {
  const target = (selector: string) => ({
    closest: (list: string) => list.split(", ").includes(selector) ? {} : null,
  } as Pick<Element, "closest">);
  for (const key of [" ", "/", "h"]) {
    for (const selector of ["input", "textarea", "select", "[role='dialog']", "[role='menu']"]) {
      assert.equal(keepsComposerKey(target(selector), key), true);
    }
    assert.equal(keepsComposerKey(target("button"), key), key === " ");
    assert.equal(keepsComposerKey(target("div"), key), false);
  }
  assert.equal(isComposerTypeToFocus({ key: "h", ctrlKey: false, metaKey: false, altKey: false }), true);
  assert.equal(isComposerTypeToFocus({ key: "/", ctrlKey: false, metaKey: false, altKey: false }), true);
  assert.equal(isComposerTypeToFocus({ key: " ", ctrlKey: false, metaKey: false, altKey: false }), true);
  assert.equal(isComposerTypeToFocus({ key: "Enter", ctrlKey: false, metaKey: false, altKey: false }), false);
  assert.equal(isComposerTypeToFocus({ key: "h", ctrlKey: true, metaKey: false, altKey: false }), false);
  assert.equal(isComposerTypeToFocus({ key: "v", ctrlKey: false, metaKey: true, altKey: false }), false);
});

test("composer field grows to half the session pane then collapses", () => {
  assert.equal(composerMaxHeightPx(0), 24);
  assert.equal(composerMaxHeightPx(-4), 24);
  assert.equal(composerMaxHeightPx(Number.NaN), 24);
  assert.equal(composerMaxHeightPx(800), 400);
  const tall = { style: { height: "99px" }, scrollHeight: 900 } as HTMLTextAreaElement;
  fitComposerField(tall, "", 800);
  assert.equal(tall.style.height, "");
  fitComposerField(tall, "a long draft", 800);
  assert.equal(tall.style.height, "400px");
  const short = { style: { height: "" }, scrollHeight: 48 } as HTMLTextAreaElement;
  fitComposerField(short, "hi", 800);
  assert.equal(short.style.height, "48px");
  const composer = readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8");
  const css = deskCss();
  const pane = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  assert.match(composer, /data-composer-field/);
  assert.match(composer, /el\.focus\(\{ preventScroll: true \}\)/);
  assert.match(composer, /fitComposerField/);
  assert.doesNotMatch(composer, /Math\.min\(el\.scrollHeight, 220\)/);
  assert.match(css, /\.composer textarea[\s\S]*max-height:\s*50cqh/);
  assert.match(css, /\.composer-paint,\s*\.composer-field textarea[\s\S]*letter-spacing:\s*0/);
  assert.match(css, /\.composer textarea[\s\S]*padding:\s*0/);
  assert.match(css, /\.composer-tools/);
  assert.match(pane, /ResizeObserver/);
  assert.match(pane, /composer-wrap/);
  assert.match(composer, /pinComposerInput/);
  assert.match(composer, /querySelector\("\.composer-dock"\)/);
  assert.match(css, /--composer-input/);
  assert.match(css, /\.session-edits-slot\.open[\s\S]*bottom:\s*calc\(var\(--composer-input, 80px\) \+ var\(--notices-dock, 0px\) \+ 16px\)/);
  const col = {
    getBoundingClientRect: () => ({ bottom: 800 }),
    style: { value: "", setProperty(name: string, value: string) { this.value = `${name}:${value}`; } },
  };
  const dock = { getBoundingClientRect: () => ({ top: 720 }) };
  assert.equal(pinComposerInput(col, dock), 80);
  assert.equal(col.style.value, "--composer-input:80px");
  const withQueue = { getBoundingClientRect: () => ({ top: 660 }) };
  assert.equal(pinComposerInput(col, withQueue), 140);
  assert.equal(col.style.value, "--composer-input:140px");
});

test("session setup is a compact right-side model and access inspector", () => {
  const pane = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  const setup = readFileSync(path.join(ROOT, "src", "ui", "SessionSetup.tsx"), "utf8");
  const composer = readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8");
  assert.match(composer, /isComposerTypeToFocus/);
  assert.match(composer, /document.addEventListener\("keydown", onKey, true\)/);
  assert.match(composer, /data-composer-field/);
  assert.doesNotMatch(composer, /el\.focus\(\);\s*\}, \[sessionId\]/);
  assert.match(pane, /SessionSetup/);
  assert.match(pane, /session-header slim/);
  assert.doesNotMatch(pane, /data-composer-field/);
  assert.doesNotMatch(pane, /mode-seg/);
  assert.match(setup, /Chat settings/);
  assert.match(setup, /vendorTidePercent/);
  assert.doesNotMatch(setup, /tide-ink-dark/);
  assert.match(setup, /--setup-vendor/);
  assert.match(setup, /setup-tide/);
  assert.match(setup, /Ask each time/);
  assert.match(setup, /label: "Strict"/);
  assert.doesNotMatch(setup, /Security boundaries/);
  assert.doesNotMatch(setup, /Outside workspace/);
  assert.match(setup, /aria-label="Vendor"/);
  assert.match(setup, /setSessionVendor\(id\)/);
  assert.match(setup, /modelsForPicker\(session\.provider\)/);
  assert.doesNotMatch(
    readFileSync(path.join(ROOT, "src", "lib", "models.ts"), "utf8"),
    /id: "custom", name: "Custom"/,
  );
  assert.match(setup, /"codex"/);
  assert.match(setup, /Approval behavior/);
  assert.doesNotMatch(
    setup,
    /disabled=\{capabilities\.security\.network === "unavailable"\}/,
    "Gemini's network flag must not freeze the approval dial or the vendor list",
  );
  assert.match(setup, /File access/);
  assert.match(setup, /label: "Plan mode"/);
  assert.match(setup, /label: "Full access"/);
  assert.match(setup, /aria-label="Thinking"/);
  assert.match(setup, /setup-segment/);
  assert.doesNotMatch(setup, /type="range"/);
  assert.doesNotMatch(setup, /setup-slider/);
  assert.match(setup, /effortsFor\(session\.provider/);
  const storeSrc = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(storeSrc, /defaultModel\(provider\)\.id/);
  assert.match(storeSrc, /mode: choice\.mode/);
  assert.match(storeSrc, /applySessionPolicyChange/);
  assert.match(storeSrc, /sessionId: session\.id/);
  assert.match(
    readFileSync(path.join(ROOT, "src", "lib", "context-preface.ts"), "utf8"),
    /immutable Workhorse session ID/,
  );
  assert.match(setup, /Accept edits/);
  assert.doesNotMatch(setup, /Choose the brain|Approval behavior and file containment|When should Workhorse pause/);
  assert.match(deskCss(), /setup-segment/);
  assert.doesNotMatch(deskCss(), /setup-slider-thumb/);
  const setupCss = deskCss();
  assert.match(setupCss, /container-name:\s*session/);
  assert.match(setupCss, /width:\s*min\(720px/);
  assert.match(setupCss, /height:\s*min\(640px,\s*calc\(100% - 120px\)\)/);
  assert.match(setupCss, /grid-template-rows:\s*minmax\(0,\s*1fr\)\s+auto/);
  assert.match(setupCss, /\.setup-model-well \{[^}]*overflow-y:\s*scroll/);
  assert.match(setup, /setup-model-well/);
  assert.match(setupCss, /setup-top-grid/);
  assert.match(setupCss, /right:\s*clamp/);
  assert.doesNotMatch(setup, /setup-resize/);
  assert.doesNotMatch(setup, /setSessionSetupHeight/);
  assert.doesNotMatch(setupCss, /setup-resize/);
  assert.equal(effortStopPos(4, 5), 1);
  assert.equal(effortStopPos(0, 5), 0);
  assert.equal(effortStopAt(1, 5), 4);
  assert.match(composer, /setup-trigger/);
  assert.match(composer, /deskInk/);
  assert.match(composer, /formatChatSidebar/);
});

test("parseSessionContext reads Grok /context occupancy and extras", () => {
  const stats = parseSessionContext({
    sessionId: "sess",
    turns: 1,
    context: {
      used: 5496,
      total: 500000,
      systemPromptTokens: 1516,
      toolDefinitionsCount: 25,
      toolDefinitionsTokens: 8471,
      messageCount: 2,
      messageTokens: 3980,
      freeTokens: 494504,
      usagePct: 1,
      autoCompactThresholdPercent: 80,
      usageCategories: [
        { label: "Skills", tokens: 3971, detail: "36 skills" },
        { label: "MCP servers", tokens: 81, detail: "5 servers" },
      ],
    },
  });
  assert.ok(stats);
  assert.equal(stats.source, "live");
  assert.equal(stats.used, 5496);
  assert.equal(stats.total, 500000);
  assert.equal(stats.free, 494504);
  assert.equal(stats.usagePct, 1);
  assert.equal(stats.autoCompactAt, 80);
  assert.deepEqual(
    stats.occupying.map((row) => [row.id, row.tokens, row.detail]),
    [
      ["system", 1516, undefined],
      ["messages", 3980, "2 messages"],
    ],
  );
  assert.deepEqual(
    stats.extra.map((row) => [row.id, row.tokens, row.detail]),
    [
      ["tools", 8471, "25 tools"],
      ["skills", 3971, "36 skills"],
      ["mcp-servers", 81, "5 servers"],
    ],
  );
});

test("estimateChatContext attributes visible messages and leftover occupancy", () => {
  const stats = estimateChatContext({
    contextUsed: 12000,
    windowSize: 500000,
    messages: [
      { text: "a".repeat(400), kind: undefined },
      { text: "b".repeat(400), kind: undefined },
      { text: "ignored tool dump", kind: "tool" },
    ],
  });
  assert.equal(stats.source, "estimate");
  assert.equal(stats.used, 12000);
  assert.equal(stats.total, 500000);
  assert.equal(stats.free, 488000);
  const messages = stats.occupying.find((row) => row.id === "messages");
  assert.equal(messages?.tokens, 200);
  assert.equal(messages?.detail, "2 messages");
  assert.equal(stats.occupying.find((row) => row.id === "other")?.tokens, 11800);

  const overflow = estimateChatContext({
    contextUsed: 527_934,
    windowSize: 500_000,
    messages: [{ text: "a".repeat(400), kind: undefined }],
  });
  assert.equal(overflow.used, 100);
  assert.equal(overflow.total, 500_000);
  assert.ok(overflow.used <= overflow.total);

  const missing = estimateChatContext({
    contextUsed: 0,
    windowSize: 200_000,
    messages: [
      { text: "a".repeat(2000), kind: undefined },
      { text: "b".repeat(2000), kind: undefined },
    ],
  });
  const occupyingMessages = missing.occupying.find((row) => row.id === "messages");
  assert.equal(missing.used, occupyingMessages?.tokens);
  assert.ok(missing.used > 0);
  assert.ok(missing.usagePct > 0);
  assert.equal(missing.used, 1000);

  const empty = estimateChatContext({
    contextUsed: 0,
    windowSize: 200_000,
    messages: [],
  });
  assert.equal(empty.used, 0);
  assert.equal(empty.usagePct, 0);
});

test("context ring opens this-chat stats instead of the Usage page", () => {
  const meter = readFileSync(path.join(ROOT, "src", "ui", "ContextMeter.tsx"), "utf8");
  assert.doesNotMatch(meter, /openUsage\(/);
  assert.match(meter, /This chat/);
  assert.match(meter, /grokSessionInfo/);
  assert.match(meter, /estimateChatContext/);
  assert.match(meter, /retainedContextStats/);
  assert.match(meter, /shownUsed/);
  assert.match(meter, /useAnimatedNumber/);
  assert.match(meter, /strokeDashoffset/);
  assert.match(meter, /--desk-ink/);
  assert.match(meter, /referenceOnly/);
  assert.match(meter, /placeContextPop/);
  assert.match(meter, /left: anchor.left/);
  assert.doesNotMatch(meter, /right: anchor.right/);
  assert.doesNotMatch(meter, /Estimated from this chat/);
  assert.doesNotMatch(meter, /until a Grok turn is live/);
  assert.doesNotMatch(meter, /Live breakdown from this Grok session/);
  assert.doesNotMatch(meter, /Latest request only/);
  assert.doesNotMatch(meter, /Usage counts every API/);
  const main = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  assert.match(main, /grok:session-info/);
  assert.match(main, /grok:context-window/);
  const preload = readFileSync(path.join(ROOT, "electron", "preload.ts"), "utf8");
  assert.match(preload, /grokSessionInfo/);
  assert.match(preload, /grokContextWindow/);
});

test("parseGrokPlanUsage reads weekly SuperGrok pool remaining", () => {
  const plan = parseGrokPlanUsage({
    config: {
      currentPeriod: {
        type: "USAGE_PERIOD_TYPE_WEEKLY",
        start: "2026-08-11T13:53:32.726325+00:00",
        end: "2026-08-18T13:53:32.726325+00:00",
      },
      creditUsagePercent: 17,
      productUsage: [
        { product: "GrokBuild", usagePercent: 17 },
        { product: "GrokChat" },
      ],
      prepaidBalance: { val: 0 },
    },
  });
  assert.equal(plan?.usedPercent, 17);
  assert.equal(plan?.leftPercent, 83);
  assert.equal(plan?.period, "weekly");
  assert.equal(plan?.products[0]?.label, "Build");
  assert.equal(plan?.products.length, 1, "a missing product percentage stays unknown");
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "UsagePane.tsx"), "utf8"), /leftPercent/);

  const spent = parseGrokPlanUsage({
    config: {
      currentPeriod: {
        type: "USAGE_PERIOD_TYPE_WEEKLY",
        start: "2026-08-23T13:53:32.726325+00:00",
        end: "2026-08-30T13:53:32.726325+00:00",
      },
      creditUsagePercent: 100.0,
      productUsage: [
        { product: "GrokBuild", usagePercent: 100.0 },
        { product: "GrokChat" },
      ],
      prepaidBalance: { val: 0 },
    },
  });
  assert.equal(spent?.usedPercent, 100);
  assert.equal(spent?.leftPercent, 0);
  assert.equal(
    planRingView({ focus: "grok", provider: "grok", key: "grok" }, { grok: spent })?.label,
    "0%",
  );

  const spentBuildOnly = parseGrokPlanUsage({
    config: {
      currentPeriod: { type: "USAGE_PERIOD_TYPE_WEEKLY", start: "2026-08-23T00:00:00Z", end: "2026-08-30T00:00:00Z" },
      productUsage: [{ product: "GrokBuild", usagePercent: 100 }],
    },
  });
  assert.equal(spentBuildOnly?.usedPercent, 100);
  assert.equal(spentBuildOnly?.leftPercent, 0);

  // Live spent SuperGrok often reports leftover polarity (remaining 0) and
  // omits creditUsagePercent. That is known zero, not a missing meter.
  const spentRemaining = parseGrokPlanUsage({
    config: {
      remainingPercent: 0,
      productUsage: [{ product: "GrokBuild", remainingPercent: 0 }],
    },
  });
  assert.equal(spentRemaining?.usedPercent, 100);
  assert.equal(spentRemaining?.leftPercent, 0);
  assert.equal(
    planRingView({ focus: "grok", provider: "grok", key: "grok" }, { grok: spentRemaining })?.label,
    "0%",
  );
  const spentVal = parseGrokPlanUsage({ config: { creditRemainingPercent: { val: 0 } } });
  assert.equal(spentVal?.leftPercent, 0);
  const spentLegacyIncluded = parseGrokPlanUsage({
    config: { used: { val: 10 }, monthlyLimit: { val: 10 } },
  });
  assert.equal(spentLegacyIncluded?.usedPercent, 100);
  assert.equal(spentLegacyIncluded?.leftPercent, 0);
  assert.equal(
    parseGrokPlanUsage({ config: { onDemandUsed: { val: 10 }, onDemandCap: { val: 10 } } }),
    undefined,
    "the on-demand balance does not describe the included pool",
  );
  assert.equal(
    parseGrokPlanUsage({ config: { onDemandUsed: { val: 0 }, onDemandCap: { val: 0 } } }),
    undefined,
    "a 0 on-demand cap is not a spent week",
  );
  assert.equal(parseGrokPlanUsage({}), undefined, "missing leftover stays unknown");
  assert.equal(parseGrokPlanUsage({ config: {} }), undefined);
  const currentPeriod = { type: "USAGE_PERIOD_TYPE_WEEKLY", start: "2026-12-22T13:53:32Z", end: "2026-12-29T13:53:32Z" };
  assert.equal(parseGrokPlanUsage({ config: { currentPeriod, onDemandCap: { val: 0 }, onDemandUsed: { val: 0 }, prepaidBalance: { val: 0 } } }), undefined);
  assert.equal(parseGrokPlanUsage({ config: { currentPeriod, creditUsagePercent: 0 } })?.leftPercent, 100);
  assert.equal(parseGrokPlanUsage({ config: { currentPeriod, productUsage: [{ product: "PRODUCT_GROK_BUILD", usagePercent: 15 }] } })?.leftPercent, 85);
});

test("parseCodexPlanUsage reads weekly leftover the same way as SuperGrok", () => {
  const live = parseCodexPlanUsage({
    plan_type: "plus",
    rate_limit: {
      primary_window: {
        used_percent: 17,
        limit_window_seconds: 604800,
        reset_at: 1787202379,
      },
    },
    credits: { balance: "0" },
  });
  assert.equal(live?.usedPercent, 17);
  assert.equal(live?.leftPercent, 83);
  assert.equal(live?.period, "weekly");
  assert.ok(live?.resetsAt);

  const session = parseCodexPlanUsage({
    rate_limits: { primary: { used_percent: 75, window_minutes: 10080, resets_at: 1785611895 } },
  });
  assert.equal(session?.usedPercent, 75);
  assert.equal(session?.leftPercent, 25);
  assert.equal(session?.period, "weekly");

  const chatgptWeekly = parseCodexPlanUsage({
    plan_type: "plus",
    rate_limit: {
      primary_window: { used_percent: 1, limit_window_seconds: 18_000, reset_at: 1786680000 },
      secondary_window: { used_percent: 41, limit_window_seconds: 604_800, reset_at: 1787202379 },
    },
  });
  assert.equal(chatgptWeekly?.usedPercent, 41);
  assert.equal(chatgptWeekly?.leftPercent, 59);
  assert.equal(chatgptWeekly?.period, "weekly");
  assert.ok(chatgptWeekly?.resetsAt);
  assert.equal(chatgptWeekly?.products[0]?.product, "five_hour");
  assert.equal(chatgptWeekly?.products[1]?.product, "weekly");

  const activePlus = parseCodexPlanUsage({
    plan_type: "plus",
    rate_limit: {
      primary_window: { used_percent: 3, limit_window_seconds: 604_800, reset_at: 1787202379 },
    },
    credits: { balance: "0" },
  });
  assert.equal(activePlus?.usedPercent, 3);
  assert.equal(activePlus?.leftPercent, 97);
  assert.equal(activePlus?.period, "weekly");

  const pane = readFileSync(path.join(ROOT, "src", "ui", "UsagePane.tsx"), "utf8");
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  const preload = readFileSync(path.join(ROOT, "electron", "preload.ts"), "utf8");
  const main = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  assert.match(pane, /leftoverForCard/);
  // Every card reads leftover now, not Codex alone.
  assert.doesNotMatch(pane, /showCodexLeftover/);
  assert.match(pane, /\$\{planName\} ·/);
  assert.match(store, /codexPlanUsage/);
  assert.match(store, /refreshCodexPlan/);
  assert.match(store, /claudePlanUsage/);
  assert.match(store, /customPlanUsage/);
  assert.match(preload, /codex:plan-usage/);
  assert.match(preload, /claude:plan-usage/);
  assert.match(preload, /custom:plan-usage/);
  assert.match(main, /fetchCodexPlanUsage/);
  assert.match(main, /claudeMeter\.read\(\[\]\)/);
  assert.match(main, /runDeskJob\(meterEntry, \{ type: "claudePlan" \}\)/);
  const meter = readFileSync(path.join(ROOT, "electron", "meter-job.ts"), "utf8");
  assert.match(meter, /case "claudePlan": return fetchClaudePlanUsage\(\)/);
  assert.match(main, /fetchCustomPlanUsage/);
});

test("new project can ship with dropped or picked source folders", () => {
  const named = emptyProject("Alpha");
  assert.equal(named.name, "Alpha");
  assert.deepEqual(named.folders, []);

  const fromFolders = emptyProject("", ["C:\\\\Work\\\\Go7-Workhorse", "C:\\\\Work\\\\Go7-Workhorse", "D:\\\\Refs"]);
  assert.equal(fromFolders.folders.length, 2);
  assert.equal(fromFolders.name, "Go7-Workhorse");
  assert.equal(fromFolders.folders[0].label, "Go7-Workhorse");
  assert.equal(fromFolders.folders[1].path, "D:\\\\Refs");

  const sheet = readFileSync(path.join(ROOT, "src", "ui", "NewProjectSheet.tsx"), "utf8");
  assert.match(sheet, /Source folders/);
  assert.match(sheet, /source-drop/);
  assert.match(sheet, /pickFolder/);
  assert.match(sheet, /onDrop/);
  assert.match(sheet, /createProject\(name, folders\)/);
  const preload = readFileSync(path.join(ROOT, "electron", "preload.ts"), "utf8");
  assert.match(preload, /pathForFile/);
  assert.match(preload, /webUtils/);
});

test("an explicit worker folder recovers project context without becoming a filesystem boundary", () => {
  const mission = emptyProject("Mission Control", ["/workspace/mission-control"]);
  const dashboard = emptyProject("Mission Control Dashboard", ["/workspace/mission-control/dashboard"]);
  const windows = emptyProject("Windows Project", ["C:\\Work\\Product"]);

  assert.equal(
    projectForSpawn([mission, dashboard], null, "/workspace/mission-control/dashboard/assets")?.id,
    dashboard.id,
    "the most specific linked project owns a nested working folder",
  );
  assert.equal(
    projectForSpawn([windows], null, "c:\\work\\product\\src")?.id,
    windows.id,
    "Windows drive paths match without case drift",
  );
  assert.equal(
    projectForSpawn([mission, dashboard], mission.id, "/some/other/repository")?.id,
    mission.id,
    "an existing project stays authoritative while a task visits another folder",
  );
  assert.equal(
    projectForSpawn([mission], null, "/some/other/repository"),
    undefined,
    "an unmatched folder stays valid unfiled work instead of inventing a project",
  );
});

test("create-project binds the exact name and does not attach the folder to another project", () => {
  const appFolder = "C:\\Users\\someone\\Projects\\Go7-Workhorse";
  const other = emptyProject("Go7-Workhorse", [appFolder]);
  const bound = applyCreateWorkhorseProject(
    [other],
    [{ id: "sess_mini", projectId: other.id }],
    { name: "Workhorse Dev", folder: appFolder, fromSessionId: "sess_mini" },
    1,
  );
  assert.equal(bound.result.ok, true);
  assert.equal(bound.result.name, "Workhorse Dev");
  assert.equal(bound.result.folder, appFolder);
  assert.equal(bound.result.movedThisChat, true);
  assert.ok(
    bound.projects.some((item) => item.name === "Workhorse Dev" && item.folders.some((folder) => folder.path === appFolder)),
  );
  assert.equal(bound.projects.find((item) => item.name === "Go7-Workhorse")?.folders[0]?.path, appFolder);
  assert.equal(bound.sessions.find((item) => item.id === "sess_mini")?.projectId, bound.result.projectId);
  assert.notEqual(bound.result.projectId, other.id);
  const again = applyCreateWorkhorseProject(bound.projects, bound.sessions, {
    name: "Workhorse Dev",
    folder: appFolder,
  });
  assert.equal(parseCreateProjectLive(JSON.stringify({ ok: true, notified: true })), null);
  assert.equal(parseCreateProjectLive(JSON.stringify({ ok: true, name: "Spaceship Battle", folder: "D:\\\\godot" }))?.name, "Spaceship Battle");
  assert.doesNotMatch(readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8"), /notified: true/);
  assert.equal(again.result.alreadyExists, true);
  assert.equal(again.result.name, "Workhorse Dev");
  assert.equal(again.projects.filter((item) => item.name === "Workhorse Dev").length, 1);
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /applyCreateWorkhorseProject/);
  const named = emptyProject("Spaceship Battles", ["D:\\\\godot\\\\Projects\\\\demo-game"]);
  assert.equal(findProjectByQuery([named, other], "spaceship battles")?.id, named.id);
  const loose = {
    id: "sess_loose",
    projectId: null as string | null,
    provider: "custom" as const,
    model: "MiniMax-M3",
    effort: "medium" as const,
    title: "Can you create me a project…",
    mode: "ask" as const,
    sandbox: "off" as const,
    status: "idle" as const,
    messages: [],
    contextUsed: 0,
  };
  assert.equal(findListedChat([loose], "Can you create me a project…")?.id, "sess_loose");
  assert.equal(findListedChat([loose], "create me a project"), undefined);
  const moved = moveChat([loose], "sess_loose", named.id);
  assert.equal(moved?.find((item) => item.id === "sess_loose")?.projectId, named.id);
});

test("a project drag sits it before or after another, and never mixes live with archived", () => {
  const a = { ...emptyProject("A"), id: "a" };
  const archived = { ...emptyProject("X"), id: "x", archivedAt: 9 };
  const b = { ...emptyProject("B"), id: "b" };
  const c = { ...emptyProject("C"), id: "c" };
  const list = [a, archived, b, c];
  assert.deepEqual(applyReorderProjects(list, "c", "b", "before")?.map((item) => item.id), ["a", "x", "c", "b"]);
  assert.deepEqual(applyReorderProjects(list, "c", "a", "before")?.map((item) => item.id), ["c", "a", "x", "b"]);
  assert.deepEqual(applyReorderProjects(list, "a", "b", "after")?.map((item) => item.id), ["x", "b", "a", "c"]);
  assert.equal(applyReorderProjects(list, "a", "a", "before"), null);
  assert.equal(applyReorderProjects(list, "a", "x", "before"), null);
  assert.equal(applyReorderProjects(list, "c", "b", "after"), null);
  const sidebar = readFileSync(path.join(ROOT, "src", "ui", "Sidebar.tsx"), "utf8");
  assert.match(sidebar, /text\/workhorse-project/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /applyReorderProjects/);
});

test("delete-chat refuses the calling chat and fails closed on ambiguous titles", () => {
  const caller: Session = {
    id: "sess_this",
    projectId: null,
    provider: "custom",
    model: "MiniMax-M3",
    effort: "medium",
    title: "hwat chats can you see?",
    mode: "ask",
    sandbox: "off",
    status: "idle",
    messages: [{ id: "u", role: "user", text: "kill these", createdAt: 1 }],
    contextUsed: 0,
  };
  const other: Session = {
    ...caller,
    id: "sess_other",
    title: "Can you see the chats?",
    provider: "custom",
  };
  const miniTest: Session = { ...caller, id: "sess_mini_test", title: "Test", provider: "custom" };
  const codexTest: Session = { ...caller, id: "sess_codex_test", title: "test", provider: "codex", model: "gpt-5.6-sol" };
  const listed = [caller, other, miniTest, codexTest];

  const omitted = applyDeleteDeskChat(listed, { fromSessionId: caller.id });
  assert.equal(omitted.ok, false);
  if (!omitted.ok) assert.match(omitted.error, /onlyThis=true|chat title or id is required/i);
  assert.equal(omitted.sessions.some((item) => item.id === caller.id), true);

  const byOwnTitle = applyDeleteDeskChat(listed, { chat: caller.title, fromSessionId: caller.id });
  assert.equal(byOwnTitle.ok, false);
  if (!byOwnTitle.ok) assert.match(byOwnTitle.error, /Refused to delete this chat/);
  assert.equal(byOwnTitle.sessions.some((item) => item.id === caller.id), true);
  assert.equal(deleteChatGuard({ targetId: caller.id, fromSessionId: caller.id }).allow, false);

  const thisOnly = applyDeleteDeskChat(listed, { chat: caller.title, fromSessionId: caller.id, onlyThis: true });
  assert.equal(thisOnly.ok, true);
  if (thisOnly.ok) {
    assert.equal(thisOnly.deleted.id, caller.id);
    assert.equal(thisOnly.sessions.some((item) => item.id === caller.id), false);
    assert.equal(thisOnly.sessions.some((item) => item.id === other.id), true);
  }

  const otherGone = applyDeleteDeskChat(listed, { chat: other.title, fromSessionId: caller.id });
  assert.equal(otherGone.ok, true);
  if (otherGone.ok) {
    assert.equal(otherGone.deleted.id, other.id);
    assert.equal(otherGone.sessions.some((item) => item.id === caller.id), true);
  }

  const ambiguous = resolveListedChat(listed, "test");
  assert.equal(ambiguous.ok, false);
  if (!ambiguous.ok) {
    assert.match(ambiguous.error, /Ambiguous chat title/);
    assert.equal(ambiguous.candidates?.length, 2);
    assert.ok(ambiguous.candidates?.some((item) => item.id === "sess_mini_test"));
    assert.ok(ambiguous.candidates?.some((item) => item.id === "sess_codex_test"));
  }
  const ambDelete = applyDeleteDeskChat(listed, { chat: "test", fromSessionId: caller.id });
  assert.equal(ambDelete.ok, false);
  if (!ambDelete.ok) assert.match(ambDelete.error, /Ambiguous/);
  assert.equal(ambDelete.sessions.some((item) => item.id === "sess_mini_test"), true);
  assert.equal(ambDelete.sessions.some((item) => item.id === "sess_codex_test"), true);

  const byId = applyDeleteDeskChat(listed, { chat: "sess_codex_test", fromSessionId: caller.id });
  assert.equal(byId.ok, true);
  if (byId.ok) assert.equal(byId.deleted.id, "sess_codex_test");
  assert.equal(findListedChat(listed, "see the chats"), undefined);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /applyDeleteWave/);
  assert.match(readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8"), /onlyThis/);

  const looseCaller: Session = { ...caller, id: "sess_loose_main", title: "Can you remove allt he chats...", projectId: null };
  const looseA: Session = { ...caller, id: "sess_loose_a", title: "What do you have access to", projectId: null };
  const looseB: Session = { ...caller, id: "sess_loose_b", title: "Test", projectId: null };
  const inProject: Session = { ...caller, id: "sess_proj", title: "Please summon subagents", projectId: "proj_ships" };
  const hiddenKid: Session = {
    ...caller,
    id: "sess_kid",
    title: "src tree review",
    projectId: null,
    parentId: "sess_loose_a",
    hidden: true,
  };
  const looseListed = [looseCaller, looseA, looseB, inProject, hiddenKid];
  const missingFrom = applyDeleteLooseDeskChats(looseListed, {});
  assert.equal(missingFrom.ok, false);
  const swept = applyDeleteLooseDeskChats(looseListed, { fromSessionId: looseCaller.id });
  assert.equal(swept.ok, true);
  if (swept.ok) {
    assert.deepEqual(swept.deleted.map((item) => item.id).sort(), ["sess_loose_a", "sess_loose_b"]);
    assert.equal(swept.kept?.id, looseCaller.id);
    assert.equal(swept.sessions.some((item) => item.id === looseCaller.id), true);
    assert.equal(swept.sessions.some((item) => item.id === inProject.id), true);
    assert.equal(swept.sessions.some((item) => item.id === looseA.id), false);
    assert.equal(swept.sessions.some((item) => item.id === hiddenKid.id), false);
  }
  assert.equal(isLooseDeleteScope({ scope: "loose" }), true);
  assert.equal(isLooseDeleteScope({ chat: "not in a project" }), true);
  assert.equal(isLooseDeleteScope({ chat: "What do you have access to" }), false);
  assert.equal(looksLikeLooseDeleteRequest("Can you remove allt he chats not in a project please?"), true);
  assert.equal(looksLikeLooseDeleteRequest("delete all loose chats"), true);
  assert.equal(looksLikeLooseDeleteRequest("rename the project"), false);
  assert.equal(withLooseDeleteHint("remove all the chats not in a project").startsWith(LOOSE_DELETE_HINT), true);
  const looseAsk = composeVendorPrompt("Can you remove all the chats not in a project please?", WORKHORSE_SESSION_RULES, "session/load");
  assert.match(looseAsk, /scope=loose/);
  assert.match(looseAsk, /Do not offer A\/B\/C/);
  assert.match(WORKHORSE_SESSION_RULES, /scope=loose/);
  assert.match(CUSTOM_HTTP_SESSION_RULES, /scope=loose/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /createDeleteLane/);
  assert.match(readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8"), /scope=loose|scope: loose/);
  assert.match(readFileSync(path.join(ROOT, "electron", "custom-host.ts"), "utf8"), /withLooseDeleteHint/);

  const child: Session = { ...caller, id: "sess_child", title: "Wren · Confirm", parentId: other.id, hidden: true };
  const third: Session = { ...other, id: "sess_third", title: "Keep me" };
  const waveListed = [caller, other, child, third];
  const wave = applyDeleteWave(waveListed, [
    { ids: [other.id, caller.id, "missing"], fromSessionId: caller.id },
    { chat: third.id, fromSessionId: caller.id },
  ]);
  assert.equal(wave.sessions.some((item) => item.id === caller.id), true);
  assert.equal(wave.sessions.some((item) => item.id === other.id), false);
  assert.equal(wave.sessions.some((item) => item.id === child.id), false);
  assert.equal(wave.sessions.some((item) => item.id === third.id), false);
  assert.equal(wave.replies.length, 2);
  assert.equal(wave.replies[0]?.ok, true);
  if (wave.replies[0]?.ok) {
    const body = JSON.parse(wave.replies[0].text) as { count: number; refused: string[]; missed: string[] };
    assert.equal(body.count, 1);
    assert.equal(body.refused.length, 1);
    assert.equal(body.missed.length, 1);
  }
  assert.equal(wave.replies[1]?.ok, true);
  if (wave.replies[1]?.ok) {
    const body = JSON.parse(wave.replies[1].text) as { deleted: string };
    assert.equal(body.deleted, third.title);
  }
  const alone = applyDeleteWave(waveListed, [{ chat: caller.title, fromSessionId: caller.id }]);
  assert.equal(alone.replies[0]?.ok, false);
  const selfOnly = applyDeleteWave(waveListed, [{ chat: caller.id, fromSessionId: caller.id, onlyThis: true }]);
  assert.equal(selfOnly.replies[0]?.ok, true);
  assert.equal(selfOnly.sessions.some((item) => item.id === caller.id), false);
});

test("rename chat and project in place without delete", () => {
  const chat: Session = {
    id: "sess_space",
    projectId: "proj_godot",
    provider: "custom",
    model: "MiniMax-M3",
    effort: "medium",
    title: "PLease look at the D drive",
    mode: "ask",
    sandbox: "off",
    status: "idle",
    messages: [{ id: "u", role: "user", text: "Rename to Spaceship game please", createdAt: 1 }],
    contextUsed: 0,
  };
  const renamedChat = applyRenameDeskChat([chat], { name: "Spaceship game", fromSessionId: chat.id });
  assert.equal(renamedChat.ok, true);
  if (renamedChat.ok) {
    assert.equal(renamedChat.previous, "PLease look at the D drive");
    assert.equal(renamedChat.renamed.title, "Spaceship game");
    assert.equal(renamedChat.renamed.id, chat.id);
    assert.equal(renamedChat.sessions.some((item) => item.id === chat.id && item.title === "Spaceship game"), true);
  }
  const missingName = applyRenameDeskChat([chat], { fromSessionId: chat.id, name: "  " });
  assert.equal(missingName.ok, false);

  const project = emptyProject("Godot Spaceships", ["D:\\\\Godot\\\\Projects\\\\demo-game"]);
  const other = emptyProject("Workhorse Dev", ["C:\\\\Users\\\\someone\\\\Projects\\\\Go7-Workhorse"]);
  const renamedProject = applyRenameDeskProject([project, other], {
    name: "Spaceship game",
    fromProjectId: project.id,
  });
  assert.equal(renamedProject.ok, true);
  if (renamedProject.ok) {
    assert.equal(renamedProject.previous, "Godot Spaceships");
    assert.equal(renamedProject.renamed.name, "Spaceship game");
    assert.equal(renamedProject.renamed.id, project.id);
    assert.equal(renamedProject.projects.find((item) => item.id === other.id)?.name, "Workhorse Dev");
  }
  const byName = applyRenameDeskProject([project, other], { name: "Spaceship game", project: "Godot Spaceships" });
  assert.equal(byName.ok, true);
  if (byName.ok) assert.equal(byName.renamed.id, project.id);
  assert.equal(renameTookOnDesk([project, other], "Spaceship game"), false);
  assert.equal(renameTookOnDesk([{ name: "Spaceship game" }, other], "Spaceship game"), true);
  assert.deepEqual(visibleProjectNames([project, other]), ["Godot Spaceships", "Workhorse Dev"]);
  assert.equal(parseRenameProjectLive(JSON.stringify({ ok: true, name: "Spaceship game", notified: true })), null);
  assert.equal(
    parseRenameProjectLive(
      JSON.stringify({
        ok: true,
        name: "Spaceship game",
        requested: "Spaceship game",
        visibleOnDesk: true,
        projects: [{ name: "Godot Spaceships" }, { name: "Workhorse Dev" }],
      }),
    ),
    null,
  );
  const confirmed = parseRenameProjectLive(
    JSON.stringify({
      ok: true,
      name: "Spaceship game",
      requested: "Spaceship game",
      visibleOnDesk: true,
      projects: [{ name: "Spaceship game" }, { name: "Workhorse Dev" }],
    }),
  );
  assert.equal(confirmed?.name, "Spaceship game");
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /Visible sidebar names/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /applyRenameDeskChat/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /applyRenameDeskProject/);
  assert.match(readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8"), /workhorse_rename_chat/);
  assert.match(readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8"), /workhorse_rename_project/);
  assert.match(readFileSync(path.join(ROOT, "electron", "custom-tools.ts"), "utf8"), /workhorse_rename_project/);
});

test("move-chat and delete desk tools hit the live hook", async () => {
  const seen: string[] = [];
  setWorkhorseDeskAsk(async (ask) => {
    seen.push(`${ask.action}:${ask.fromSessionId}:${ask.name ?? ""}:${ask.chat ?? ""}:${ask.chats ?? ""}`);
    if (ask.action === "rename-project") {
      return {
        text: JSON.stringify({
          ok: true,
          name: ask.name,
          requested: ask.name,
          visibleOnDesk: true,
          projects: [{ name: "Godot Spaceships" }, { name: "Workhorse Dev" }],
        }),
      };
    }
    return { text: JSON.stringify({ ok: true, action: ask.action, fromSessionId: ask.fromSessionId }) };
  });
  try {
    const moved = await handleWorkhorseRpc(
      {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "workhorse_move_chat", arguments: { project: "Spaceship Battles" } },
      },
      { fromSessionId: "sess_mini" },
    );
    const deleted = await handleWorkhorseRpc(
      {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "workhorse_delete_project", arguments: { project: "Spaceship Battles", chats: "keep" } },
      },
      { fromSessionId: "sess_mini" },
    );
    const movedText =
      (moved as { result?: { content?: Array<{ text?: string }> } })?.result?.content
        ?.map((item) => item.text ?? "")
        .join("\n") ?? "";
    const deletedText =
      (deleted as { result?: { content?: Array<{ text?: string }> } })?.result?.content
        ?.map((item) => item.text ?? "")
        .join("\n") ?? "";
    assert.match(movedText, /sess_mini/);
    assert.match(deletedText, /sess_mini/);
    assert.ok(seen.some((row) => row.startsWith("move-chat:sess_mini:Spaceship Battles")));
    assert.ok(seen.some((row) => row.startsWith("delete-project:sess_mini:Spaceship Battles")));
    const self = await handleWorkhorseRpc(
      {
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: { name: "workhorse_delete_chat", arguments: {} },
      },
      { fromSessionId: "sess_mini" },
    );
    const selfMessage = (self as { error?: { message?: string } })?.error?.message ?? "";
    assert.match(selfMessage, /onlyThis=true|chat title or id is required/i);
    const lied = await handleWorkhorseRpc(
      {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name: "workhorse_rename_project", arguments: { name: "Spaceship game" } },
      },
      { fromSessionId: "sess_mini" },
    );
    const liedMessage = (lied as { error?: { message?: string } })?.error?.message ?? "";
    assert.match(liedMessage, /did not take/i);
    assert.match(liedMessage, /Do not tell the user it is named/);
    const listedBots = await handleWorkhorseRpc(
      { jsonrpc: "2.0", id: 11, method: "tools/call", params: { name: "workhorse_list_bots", arguments: {} } },
      { fromSessionId: "sess_mini" },
    );
    const listedText =
      (listedBots as { result?: { content?: Array<{ text?: string }> } })?.result?.content
        ?.map((item) => item.text ?? "")
        .join("\n") ?? "";
    assert.match(listedText, /ok|MiniMax|Callable|bots/i);
    assert.ok(seen.some((row) => row.startsWith("list:")));
  } finally {
    setWorkhorseDeskAsk(null);
  }
});

test("project home lists edited files from write tools, not Choose a brain", () => {
  assert.equal(isWriteToolTitle("Write"), true);
  assert.equal(isWriteToolTitle("Created hello.md"), true);
  assert.equal(writeChangeKind("Write"), "created");
  assert.equal(writeChangeKind("Created hello.md"), "created");
  assert.equal(writeChangeKind("Edit file"), "edited");
  assert.equal(writeChangeKind("Edit File"), "edited");
  assert.equal(writeChangeKind("Edit File", "Creating a simple placeholder markdown file."), "created");
  assert.equal(writeChangeKind("Edit", "Created `another-one.md` in the project folder."), "edited");
  assert.equal(isWriteToolTitle("Edit file"), true);
  assert.equal(isWriteToolTitle("Edit File"), true);
  assert.equal(pathFromNearbyWrite("Created a minimal markdown file named nothing.md."), "nothing.md");
  assert.equal(pathFromNearbyWrite("Created `another-one.md` in the project folder."), "another-one.md");
  assert.equal(
    harvestFilePath("openclaw.json", "Chat found OpenClaw at `C:\\Users\\someone\\openclaw`"),
    "C:\\Users\\someone\\openclaw\\openclaw.json",
  );
  assert.equal(
    harvestFilePath(
      "openclaw.json",
      "Project folder `C:\\Users\\someone\\Projects\\talk-in-talk-in`. OpenClaw is at `C:\\Users\\someone\\openclaw`.",
    ),
    "C:\\Users\\someone\\openclaw\\openclaw.json",
  );
  assert.equal(
    harvestFilePath(
      "openclaw.json",
      "Slice 1 found the live Open Claw config at `C:\\Users\\someone\\.openclaw\\openclaw.json`.",
    ),
    "C:\\Users\\someone\\.openclaw\\openclaw.json",
  );
  assert.equal(
    harvestFilePath("C:\\Users\\someone\\openclaw\\openclaw.json", "project folder C:\\Users\\someone\\Projects\\talk-in-talk-in"),
    "C:\\Users\\someone\\openclaw\\openclaw.json",
  );
  const openclawAbs = "C:\\Users\\someone\\openclaw\\openclaw.json";
  const openclawDir = "C:\\Users\\someone\\openclaw";
  assert.equal(
    harvestFilePath("openclaw.json", "Found OpenClaw at `C:\\Users\\someone\\openclaw`", (file) => file === openclawAbs || file === openclawDir),
    openclawAbs,
  );
  assert.equal(
    harvestFilePath("openclaw.json", "Found OpenClaw at `C:\\Users\\someone\\openclaw`", (file) => file === "C:\\Users\\someone\\.openclaw\\openclaw.json"),
    "C:\\Users\\someone\\.openclaw\\openclaw.json",
  );
  assert.equal(
    harvestFilePath("openclaw.json", "Found OpenClaw at `C:\\Users\\someone\\openclaw`", () => false),
    "openclaw.json",
  );
  assert.equal(harvestFilePath("nothing.md", "Wrote `C:\\proj\\nothing.md`"), "C:\\proj\\nothing.md");
  assert.equal(stripPathSizeSuffix("foo.md (34441 chars)"), "foo.md");
  assert.equal(harvestFilePath("foo.md (34441 chars)"), "foo.md");
  assert.equal(harvestFilePath("AUDIO_EVENTS.md (33808 chars)"), "AUDIO_EVENTS.md");
  assert.equal(pathFromWriteTool("Write · completed — AUDIO_EVENTS.md (34441 chars)"), "AUDIO_EVENTS.md");
  assert.equal(pathFromWriteTool("Write · completed — audio/AUDIO_EVENTS.md (33808 chars)"), "audio/AUDIO_EVENTS.md");
  assert.equal(sameEditPath("AUDIO_EVENTS.md (33808 chars)", "AUDIO_EVENTS.md (34441 chars)"), true);
  const gameRoot = path.join("C:", "game");
  const audioFile = path.join(gameRoot, "audio", "foo.md");
  assert.equal(
    harvestFilePath("foo.md (34441 chars)", "audio/", (item) => item === audioFile || item === path.join(gameRoot, "audio"), [gameRoot]),
    audioFile,
  );
  assert.equal(
    harvestFilePath(
      "foo.md (34441 chars)",
      "audio/",
      (item) => item === "C:/game/audio/foo.md" || item === "C:/game/audio",
      ["C:/game"],
    ),
    "C:/game/audio/foo.md",
  );
  assert.deepEqual(editSearchRoots([gameRoot], "audio"), [gameRoot, path.join(gameRoot, "audio")]);
  assert.equal(isDirectoryEditPath(path.join(gameRoot), [gameRoot]), true);
  assert.equal(isDirectoryEditPath("game", [gameRoot]), true);
  assert.equal(isDirectoryEditPath("foo.md", [gameRoot]), false);
  const sizedWrites = projectEdits(
    [
      {
        id: "s-chars",
        projectId: "p1",
        provider: "grok",
        model: "grok-4.6",
        effort: "high",
        title: "Audio",
        mode: "ask",
        sandbox: "off",
        status: "idle",
        contextUsed: 0,
        messages: [
          {
            id: "w1",
            role: "system",
            kind: "tool",
            text: "Write · completed — AUDIO_EVENTS.md (33808 chars)",
            createdAt: 100,
          },
          {
            id: "w2",
            role: "system",
            kind: "tool",
            text: "Write · completed — AUDIO_EVENTS.md (34441 chars)",
            createdAt: 200,
          },
          {
            id: "w3",
            role: "system",
            kind: "tool",
            text: `Write · completed — ${gameRoot}`,
            createdAt: 300,
          },
        ],
      },
    ],
    [gameRoot],
  );
  assert.equal(sizedWrites.length, 1);
  assert.equal(sizedWrites[0]?.name, "AUDIO_EVENTS.md");
  assert.equal(sizedWrites[0]?.path.includes("chars"), false);
  assert.deepEqual(citedAbsolutePaths("Applying patch · completed — test/workhorse.test.ts"), []);
  assert.equal(pathFromWriteTool("Applying patch · completed — test/workhorse.test.ts"), "test/workhorse.test.ts");
  assert.equal(
    pathFromWriteTool("Write · completed — openclaw.json", "OpenClaw lives at `C:\\Users\\someone\\openclaw`"),
    "C:\\Users\\someone\\openclaw\\openclaw.json",
  );
  assert.equal(
    pathFromWriteTool("Write `C:\\Users\\someone\\.openclaw\\openclaw.json` · completed — .openclaw\\openclaw.json"),
    "C:\\Users\\someone\\.openclaw\\openclaw.json",
  );
  assert.equal(
    pathFromNearbyWrite("Found OpenClaw at `C:\\Users\\someone\\openclaw`. Config is `openclaw.json`."),
    "C:\\Users\\someone\\openclaw\\openclaw.json",
  );
  assert.equal(isWriteToolTitle("Read"), false);
  assert.equal(isWriteToolTitle("Applying patch"), true);
  assert.equal(isWriteToolTitle("apply_patch · completed"), true);
  assert.equal(isWriteToolTitle("Updated workhorse.test.ts"), true);
  assert.equal(isWriteToolTitle("Reading workhorse.test.ts"), false);
  assert.equal(
    fileFolderFromPath("C:/Users/someone/Projects/Go7-Workhorse/src/ui/UsagePane.tsx", [
      "C:/Users/someone/Projects/Go7-Workhorse",
    ]),
    "src/ui",
  );

  const noon = new Date(2026, 7, 12, 16, 18, 0).getTime();
  const edits = projectEdits(
    [
      {
        id: "s1",
        projectId: "p1",
        provider: "grok",
        model: "grok-4.6",
        effort: "high",
        title: "Usage",
        mode: "ask",
        sandbox: "off",
        status: "idle",
        contextUsed: 0,
        messages: [
          { id: "t1", role: "system", kind: "tool", text: "Write · completed — src/ui/UsagePane.tsx", createdAt: noon },
          { id: "t2", role: "system", kind: "tool", text: "Write · completed — src/ui/UsagePane.tsx", createdAt: noon + 1000 },
          { id: "t3", role: "system", kind: "tool", text: "Read · completed — src/ui/UsagePane.tsx", createdAt: noon + 2000 },
          { id: "t4", role: "system", kind: "tool", text: "Edit · completed — src/lib/usage.ts", createdAt: noon - 60_000 },
          {
            id: "t6",
            role: "system",
            kind: "tool",
            text: "Write `C:\\\\Users\\\\someone\\\\Projects\\\\Go7-Workhorse\\\\WALK-TEST-EDIT.md` · completed",
            createdAt: noon + 3000,
          },
        ],
      },
      {
        id: "s2",
        projectId: "p1",
        provider: "claude",
        model: "claude-opus",
        effort: "medium",
        title: "Home",
        mode: "ask",
        sandbox: "off",
        status: "idle",
        contextUsed: 0,
        messages: [
          {
            id: "t5",
            role: "system",
            kind: "tool",
            text: "Write · completed — src/ui/ProjectHome.tsx",
            createdAt: noon - 86_400_000,
          },
        ],
      },
    ],
    ["C:\\\\proj"],
  );
  assert.equal(
    pathFromWriteTool("Write `C:\\\\Users\\\\someone\\\\Projects\\\\Go7-Workhorse\\\\WALK-TEST-EDIT.md` · completed"),
    "C:\\\\Users\\\\someone\\\\Projects\\\\Go7-Workhorse\\\\WALK-TEST-EDIT.md",
  );
  const openclawEdits = projectEdits(
    [
      {
        id: "s-openclaw",
        projectId: "p1",
        provider: "grok",
        model: "grok-4.6",
        effort: "high",
        title: "OpenClaw",
        mode: "ask",
        sandbox: "off",
        status: "idle",
        contextUsed: 0,
        messages: [
          {
            id: "a1",
            role: "assistant",
            text: "Found OpenClaw at `C:\\Users\\someone\\openclaw`. Config is `openclaw.json`.",
            createdAt: noon,
          },
          {
            id: "t-oc",
            role: "system",
            kind: "tool",
            text: "Write · completed — openclaw.json",
            createdAt: noon,
          },
        ],
      },
    ],
    ["C:\\Users\\someone\\Projects\\talk-in-talk-in"],
  );
  assert.equal(openclawEdits[0]?.path, "C:\\Users\\someone\\openclaw\\openclaw.json");
  assert.equal(edits.length, 4);
  assert.equal(edits[0].name, "WALK-TEST-EDIT.md");
  assert.equal(edits[1].name, "UsagePane.tsx");
  assert.equal(edits[1].edits, 2);
  assert.equal(edits[1].provider, "grok");
  const patched = projectEdits(
    [
      {
        id: "s3",
        projectId: "p1",
        provider: "codex",
        model: "gpt-5.6-terra",
        effort: "medium",
        title: "Patch",
        mode: "ask",
        sandbox: "off",
        status: "idle",
        contextUsed: 0,
        messages: [
          {
            id: "t7",
            role: "system",
            kind: "tool",
            text: "Applying patch · completed — test/workhorse.test.ts",
            createdAt: noon,
          },
        ],
      },
    ],
    ["C:/proj"],
  );
  assert.equal(patched[0]?.name, "workhorse.test.ts");
  const merged = mergeEdits(patched, [
    {
      path: "C:/proj/test/workhorse.test.ts",
      name: "workhorse.test.ts",
      folder: "test",
      edits: 1,
      at: noon + 10,
      provider: "codex",
    },
  ]);
  assert.equal(merged.length, 1);
  assert.match(merged[0].path, /workhorse\.test\.ts$/);
  assert.equal(
    sameEditPath(
      "electron/app-update.ts",
      "C:\\Users\\someone\\Projects\\Go7-Workhorse\\electron\\app-update.ts",
    ),
    true,
  );
  const prior = { "src/foo.ts": { added: 12, deleted: 3 } };
  assert.deepEqual(holdEditStats(prior, {}, ["src/foo.ts"]), prior);
  assert.deepEqual(holdEditStats(prior, null, ["src/foo.ts"]), prior);
  assert.deepEqual(
    holdEditStats(prior, { "C:/proj/src/foo.ts": { added: 18, deleted: 4 } }, ["C:/proj/src/foo.ts"]),
    { "C:/proj/src/foo.ts": { added: 18, deleted: 4 } },
  );
  assert.deepEqual(statForPath(prior, "C:/proj/src/foo.ts"), { added: 12, deleted: 3 });
  assert.deepEqual(
    holdEditStats(prior, { "src/foo.ts": { added: 0, deleted: 0 } }, ["src/foo.ts"]),
    { "src/foo.ts": { added: 0, deleted: 0 } },
  );
  assert.deepEqual(holdEditStats(prior, {}, []), prior);
  const batch = Array.from({ length: 14 }, (_, index) => ({
    path: path.join("C:", "game", `file-${index}.gd`),
    edits: 1,
    at: noon + index,
  }));
  const fetched = markStatsFetched({}, batch, "C:/game");
  assert.equal(pathsNeedingStats(batch, fetched, "C:/game").length, 0);
  assert.deepEqual(
    pathsNeedingStats(batch, {}, "C:/game").map((item) => item.path),
    batch.map((item) => item.path),
  );
  const bumped = { ...batch[0]!, at: noon + 90 };
  assert.deepEqual(
    pathsNeedingStats([bumped, ...batch.slice(1)], fetched, "C:/game").map((item) => item.path),
    [batch[0]!.path],
  );
  assert.equal(pathsNeedingStats(batch, fetched, "C:/other").length, 14);
  assert.equal(planEditStatsHarvest(batch, fetched, "C:/game"), null);
  assert.equal(planEditStatsHarvest(batch, {}, "C:/game")?.stale.length, 14);
  assert.equal(takeEditStatsChunk(batch, fetched, "C:/game"), null);
  assert.equal(takeEditStatsChunk(batch, {}, "C:/game")?.stale.length, 14);
  const createdBatch = batch.map((item) => ({ ...item, kind: "created" as const }));
  assert.equal(takeEditStatsChunk(createdBatch, {}, "C:/game")?.stale.length, 1);
  assert.equal(typeof startEditStatsHarvest, "function");
  assert.equal(projectWritesKey([], "p1"), "");
  const twins = projectEdits(
    [
      {
        id: "s4",
        projectId: "p1",
        provider: "codex",
        model: "gpt-5.6-sol",
        effort: "medium",
        title: "Twin",
        mode: "ask",
        sandbox: "off",
        status: "idle",
        contextUsed: 0,
        messages: [
          {
            id: "t8",
            role: "system",
            kind: "tool",
            text: "Write · completed — electron/app-update.ts",
            createdAt: noon,
          },
          {
            id: "t9",
            role: "system",
            kind: "tool",
            text: "Write · completed — C:\\Users\\someone\\Projects\\Go7-Workhorse\\electron\\app-update.ts",
            createdAt: noon + 1,
          },
        ],
      },
    ],
    ["C:\\Users\\someone\\Projects\\Go7-Workhorse"],
  );
  assert.equal(twins.length, 1);
  assert.equal(twins[0]?.name, "app-update.ts");
  assert.equal(edits[3].provider, "claude");
  const minimaxEdits = projectEdits(
    [
      {
        id: "s-mini",
        projectId: "p1",
        provider: "custom",
        customBotId: "bot_minimax",
        model: "MiniMax-M3",
        effort: "medium",
        title: "Audio event map",
        mode: "ask",
        sandbox: "off",
        status: "idle",
        contextUsed: 0,
        messages: [
          {
            id: "t-mini",
            role: "system",
            kind: "tool",
            text: "Write · completed — scripts/audio/AUDIO_EVENTS.md",
            createdAt: noon,
          },
        ],
      },
    ],
    ["C:/proj"],
  );
  assert.equal(minimaxEdits[0]?.provider, "custom");
  assert.equal(minimaxEdits[0]?.customBotId, "bot_minimax");
  const remixed = mergeEdits(minimaxEdits, [
    {
      path: "scripts/audio/AUDIO_EVENTS.md",
      name: "AUDIO_EVENTS.md",
      folder: "scripts/audio",
      edits: 1,
      at: noon + 20,
      provider: "grok",
    },
  ]);
  assert.equal(remixed[0]?.provider, "grok");
  assert.equal(remixed[0]?.customBotId, undefined);
  assert.equal(formatEditWhen(noon - 86_400_000, noon), "yesterday");
  const split = projectFileChanges(
    [
      {
        id: "s5",
        projectId: "p1",
        provider: "grok",
        model: "grok-4.6",
        effort: "high",
        title: "Split",
        mode: "ask",
        sandbox: "off",
        status: "idle",
        contextUsed: 0,
        messages: [
          { id: "c1", role: "system", kind: "tool", text: "Write · completed — notes.md", createdAt: noon },
          { id: "c2", role: "system", kind: "tool", text: "Created · completed — hello.md", createdAt: noon + 1 },
          { id: "e1", role: "system", kind: "tool", text: "Edit · completed — src/lib/usage.ts", createdAt: noon + 2 },
        ],
      },
    ],
    ["C:/proj"],
  );
  assert.deepEqual(split.created.map((item) => item.name).sort(), ["hello.md", "notes.md"]);
  assert.equal(split.edited[0]?.name, "usage.ts");

  const cursorCreatesSession = {
    id: "s-cursor",
    projectId: "p1",
    provider: "cursor" as const,
    model: "composer-2.5",
    effort: "medium" as const,
    title: "Create another file please",
    mode: "ask" as const,
    sandbox: "off" as const,
    status: "idle" as const,
    contextUsed: 0,
    messages: [
      { id: "u1", role: "user" as const, text: "create a file", createdAt: noon },
      {
        id: "a1",
        role: "assistant" as const,
        text: "Created `nothing.md` in the project folder.",
        createdAt: noon + 1,
      },
      {
        id: "th1",
        role: "system" as const,
        kind: "thought" as const,
        text: "Creating a simple placeholder markdown file.",
        createdAt: noon + 2,
      },
      { id: "t1", role: "system" as const, kind: "tool" as const, text: "Edit File · completed", createdAt: noon + 3 },
      {
        id: "th2",
        role: "system" as const,
        kind: "thought" as const,
        text: "Created a minimal markdown file named nothing.md.",
        createdAt: noon + 4,
      },
      { id: "u2", role: "user" as const, text: "Create another file please", createdAt: noon + 5 },
      {
        id: "a2",
        role: "assistant" as const,
        text: "Created `another-one.md` in the project folder.",
        createdAt: noon + 6,
      },
      { id: "t2", role: "system" as const, kind: "tool" as const, text: "Edit File · completed", createdAt: noon + 7 },
    ],
  };
  const cursorCreates = projectFileChanges([cursorCreatesSession], [path.join("C:", "proj")]);
  assert.deepEqual(cursorCreates.created.map((item) => item.name).sort(), ["another-one.md", "nothing.md"]);
  assert.equal(cursorCreates.edited.length, 0);

  const afterEdits = projectFileChanges(
    [
      {
        ...cursorCreatesSession,
        messages: [
          ...cursorCreatesSession.messages,
          {
            id: "e-n",
            role: "system",
            kind: "tool",
            text: `Edit · completed — ${path.join("C:", "proj", "nothing.md")}`,
            createdAt: noon + 20,
          },
          {
            id: "e-a",
            role: "system",
            kind: "tool",
            text: `Edit · completed — ${path.join("C:", "proj", "another-one.md")}`,
            createdAt: noon + 21,
          },
        ],
      },
    ],
    [path.join("C:", "proj")],
  );
  assert.equal(afterEdits.created.length, 0);
  assert.deepEqual(afterEdits.edited.map((item) => item.name).sort(), ["another-one.md", "nothing.md"]);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /action === "record-write"/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /\? "Edit" : "Write"/);

  const home = readFileSync(path.join(ROOT, "src", "ui", "ProjectHome.tsx"), "utf8");
  assert.match(home, /Project/);
  assert.match(home, /projectFileChanges/);
  assert.match(home, /editsIdle/);
  assert.match(home, /requestAnimationFrame/);
  assert.match(
    readFileSync(path.join(ROOT, "src", "lib", "project-edits.ts"), "utf8"),
    /if \(!isWriteToolTitle\(title\)\) continue/,
  );
  assert.match(home, /FileViewer/);
  assert.match(home, /EditedList/);
  assert.match(home, /editStats/);
  assert.match(home, /holdEditStats/);
  assert.match(home, /startEditStatsHarvest/);
  assert.match(home, /projectWritesKey/);
  assert.match(home, /markStatsFetched/);
  assert.match(home, /\[editKey, rootKey, project\?\.id\]/);
  assert.doesNotMatch(home, /listed, roots, changes\.created/);
  assert.match(home, /label="Changes"/);
  assert.match(home, /onDismiss=\{dismissFile\}/);
  assert.match(home, /sameEditPath/);
  assert.match(home, /session-file/);
  assert.match(home, /fileOut/);
  assert.match(home, /closeFilePane/);
  assert.match(home, /has-file/);
  assert.match(home, /FILE_PANE/);
  assert.match(home, /Resize file pane/);
  assert.match(home, /picker project-home project-overview/);
  assert.match(home, /project-home-shell/);
  assert.doesNotMatch(home, /showLineStats=\{false\}/);
  assert.doesNotMatch(home, /FileReview/);
  assert.doesNotMatch(home, /project-home-pane/);
  assert.doesNotMatch(home, /closeProjectHome/);
  assert.doesNotMatch(home, /PROJECT_PANE/);
  const app = readFileSync(path.join(ROOT, "src", "App.tsx"), "utf8");
  assert.match(app, /surface === "project-home"/);
  assert.doesNotMatch(app, /has-project-home/);
  assert.doesNotMatch(app, /projectHomeOpen/);
  const storeSrc = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(storeSrc, /const selectProject = useCallback/);
  assert.doesNotMatch(storeSrc, /projectHomeOpen/);
  assert.doesNotMatch(storeSrc, /closeProjectHome/);
  const pane = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  assert.match(pane, /EditedList/);
  assert.match(pane, /FileViewer/);
  assert.match(pane, /session-file/);
  assert.match(pane, /fileOut/);
  assert.match(pane, /closeFilePane/);
  assert.match(pane, /has-file/);
  assert.match(pane, /has-workshop/);
  assert.match(pane, /FILE_PANE/);
  assert.match(pane, /WORKSHOP_PANE/);
  assert.match(pane, /Resize file pane/);
  assert.match(pane, /Resize workshop pane/);
  assert.match(pane, /session-workshop/);
  assert.match(pane, /projectEdits\(\[session\]/);
  assert.match(pane, /customBotId: session.customBotId/);
  assert.match(pane, /sameEditPath/);
  assert.match(pane, /displayEdits\.length > 0 \? \(/);
  assert.match(pane, /terminalInBrowser && browser\.slot && cwd/);
  assert.match(pane, /const terminalInBrowser = ownsPane && browser\.host && browser\.terminal/);
  assert.match(pane, /if \(!started && !visible\) return null/);
  assert.equal(pane.match(/<TerminalPane /g)?.length, 1, "only the owned terminal tab starts a shell");
  assert.equal(pane.match(/desk\.setChatPreset\("blender"/g)?.length, 1, "only the explicit setting changes Blender");
  assert.doesNotMatch(pane, /FileReview/);
  assert.doesNotMatch(pane, /overlay/);
  assert.doesNotMatch(pane, /if \(open\) \{\s*return \(/);
  assert.match(pane, /compact/);
  assert.match(pane, /session-edits/);
  assert.match(pane, /session-edits-slot/);
  assert.match(pane, /setupOpen \? " away"/);
  assert.match(pane, /editsBarOpen/);
  assert.match(pane, /holdEditStats/);
  assert.match(pane, /startEditStatsHarvest/);
  assert.match(pane, /markStatsFetched/);
  assert.match(pane, /heldEditsRef/);
  assert.match(pane, /hiddenByChat/);
  assert.match(pane, /label="Changes"/);
  assert.match(pane, /onDismiss=\{dismissFile\}/);
  assert.doesNotMatch(pane, /setStats\(\{\}\);\s*return;/);
  assert.doesNotMatch(pane, /editsHidden/);
  assert.doesNotMatch(pane, /label="Created"/);
  assert.doesNotMatch(pane, /onClose=\{\(\) => setEditsHidden/);
  const editedList = readFileSync(path.join(ROOT, "src", "ui", "EditedList.tsx"), "utf8");
  assert.match(editedList, /edited-toggle/);
  assert.match(editedList, /closing/);
  assert.match(editedList, /FOLD_MS/);
  assert.match(editedList, /boxWidth/);
  assert.match(editedList, /pillWidth/);
  assert.match(editedList, /fill/);
  assert.match(editedList, /compact && !fill && boxWidth/);
  assert.match(editedList, /startOpen/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "ProjectHome.tsx"), "utf8"), /\bfill\b/);
  assert.match(editedList, /showLineStats/);
  assert.match(editedList, /label = "Edited"/);
  assert.match(editedList, /file-kind/);
  assert.match(editedList, /Created/);
  assert.match(editedList, /Edited/);
  assert.match(editedList, /onDismiss\?: \(file: ProjectEdit\) => void/);
  assert.match(editedList, /file-close-x/);
  assert.match(editedList, /edited-files-slot/);
  assert.match(editedList, /Dismiss \$\{item\.name\}/);
  assert.match(editedList, /holdEditStats/);
  assert.match(editedList, /statForPath/);
  assert.match(editedList, /editPathKey\(item\.path\)/);
  assert.match(editedList, /file-when/);
  assert.match(editedList, /deskInk/);
  assert.match(editedList, /deskLabel/);
  assert.match(editedList, /background: ink/);
  assert.doesNotMatch(editedList, /providerById\(item\.provider\)\.name/);
  assert.match(editedList, /totalAdded > 0 \|\| totalDeleted > 0/);
  assert.match(editedList, /added > 0 \|\| deleted > 0/);
  assert.doesNotMatch(editedList, /onClose\?: \(\) => void/);
  assert.match(editedList, /compact && edits\.length === 0/);
  assert.match(editedList, /DiffStat/);
  const viewer = readFileSync(path.join(ROOT, "src", "ui", "FileViewer.tsx"), "utf8");
  assert.match(viewer, /fileDiff/);
  assert.match(viewer, /diff-line/);
  assert.match(viewer, /DiffStat/);
  assert.match(viewer, /sameEditPath/);
  assert.match(viewer, /pathChanged/);
  assert.match(viewer, /File not found/);
  assert.match(viewer, /Folder\./);
  assert.match(viewer, /editSearchRoots/);
  assert.match(viewer, /Escape/);
  assert.match(viewer, /file-close-x/);
  assert.match(viewer, /aria-label="Close file"/);
  assert.match(viewer, /viewOnly/);
  assert.match(viewer, /showDiffStat/);
  assert.match(viewer, /diff\.added > 0 \|\| diff\.deleted > 0/);
  assert.doesNotMatch(viewer, />Close</);
  const homeCss = deskCss();
  assert.match(homeCss, /\.file-viewer/);
  assert.match(homeCss, /\.file-close-x/);
  assert.match(homeCss, /\.project-home-shell/);
  assert.match(homeCss, /\.project-overview::-webkit-scrollbar-track/);
  assert.doesNotMatch(homeCss, /\.project-home-pane/);
  assert.doesNotMatch(homeCss, /\.main\.has-project-home/);
  const diffStat = readFileSync(path.join(ROOT, "src", "ui", "DiffStat.tsx"), "utf8");
  assert.match(diffStat, /diff-add/);
  assert.match(diffStat, /diff-del/);
  assert.match(diffStat, /plus > 0/);
  assert.match(diffStat, /minus > 0/);
  assert.match(diffStat, /requestAnimationFrame/);
  assert.match(diffStat, /COUNT_MS/);
  assert.match(pane, /const fileRoots = roots/);
  assert.match(pane, /fileRootKey/);
  assert.match(deskCss(), /\.diff-line\.add/);
  assert.match(deskCss(), /\.session-file/);
  assert.match(deskCss(), /\.session-workshop/);
  assert.match(deskCss(), /\.session\.has-file/);
  assert.match(deskCss(), /\.session\.has-workshop/);
  const css = deskCss();
  const sessionEdits = css.match(/\.session-edits\s*\{[^}]+\}/)?.[0] ?? "";
  const composerWrap = css.match(/\.composer-wrap\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(sessionEdits, /padding:\s*0 22px;/);
  assert.match(sessionEdits, /align-items:\s*flex-end/);
  assert.match(sessionEdits, /pointer-events:\s*none/);
  assert.doesNotMatch(sessionEdits, /padding:\s*0 22px \d+px/);
  assert.match(css, /\.edited-toggle:hover/);
  assert.match(
    css,
    /\.session-edits \.edited-block\.compact\s*\{[^}]*position:\s*absolute/,
  );
  assert.match(css, /flex-direction:\s*column-reverse/);
  assert.match(css, /\.session-edits \.edited-toggle[\s\S]*?justify-content:\s*flex-start/);
  assert.match(css, /\.session-edits \.edited-block\.compact:not\(\.open\):not\(\.closing\)\s*\{[^}]*width:\s*fit-content/);
  assert.match(css, /\.session-edits \.edited-block\.compact\.open[\s\S]*?width:\s*min\(420px, calc\(100% - 44px\)\)/);
  assert.match(css, /\.session-edits \.edited-block\.compact\s*\{[^}]*width 200ms/);
  assert.match(editedList, /requestAnimationFrame\(\(\) => requestAnimationFrame\(shrink\)\)/);
  assert.match(css, /container-name:\s*changes/);
  assert.match(css, /@container changes \(max-width: 300px\)[\s\S]*\.file-when/);
  assert.match(css, /\.session-edits \.file-row strong[\s\S]*text-overflow:\s*ellipsis/);
  assert.match(composerWrap, /padding:\s*8px 22px 16px/);
  assert.match(composerWrap, /flex:\s*0 0 auto/);
  assert.match(css, /\.session-edits-slot/);
  assert.match(css, /\.session-edits-slot\.open\.away/);
  assert.match(css, /grid-template-rows:\s*0fr/);
  assert.match(css, /--notices-dock/);
  assert.match(pane, /session-notices/);
  const fileClose = css.match(/(?:^|\n)\.file-close-x\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(fileClose, /width:\s*22px/);
  assert.match(fileClose, /height:\s*22px/);
  assert.match(fileClose, /flex-shrink:\s*0/);
  assert.match(fileClose, /flex:\s*0 0 22px/);
  assert.match(fileClose, /aspect-ratio:\s*1/);
  assert.match(fileClose, /font-size:\s*0/);
  assert.match(fileClose, /overflow:\s*visible/);
  assert.doesNotMatch(fileClose, /overflow:\s*hidden/);
  assert.match(css, /\.file-close-x::before/);
  const fileMeta = css.match(/(?:^|\n)\.file-meta\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(fileMeta, /gap:\s*12px/);
  assert.match(fileMeta, /flex-shrink:\s*0/);
  assert.doesNotMatch(fileMeta, /white-space:\s*pre/);
  const fileDiffStat = css.match(/(?:^|\n)\.file-diff-stat\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(fileDiffStat, /gap:\s*10px/);
  assert.match(fileDiffStat, /font-variant-numeric:\s*tabular-nums/);
  assert.match(css, /\.file-row > span:first-child/);
  const fileNameCol = css.match(/\.file-row > span:first-child\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(fileNameCol, /min-width:\s*0/);
  assert.match(fileNameCol, /flex:\s*1/);
  assert.match(css, /\.file-when/);
  const compactList = css.match(/\.edited-block\.compact \.file-list\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(compactList, /min-width:\s*min\(420px, 100%\)/);
  assert.match(compactList, /max-height:\s*148px/);
  assert.match(compactList, /scrollbar-gutter:\s*stable/);
  const overviewList = css.match(/\.project-overview \.edited-block\.compact \.file-list[\s\S]*?\}/)?.[0] ?? "";
  assert.match(overviewList, /max-height:\s*none/);
  assert.match(overviewList, /overflow:\s*visible/);
  assert.match(css, /\.project-overview \.edited-block\.compact\.fill/);
  assert.match(css, /\.project-overview \.edited-block\.compact,\s*\.project-overview \.edited-block\.compact\.fill\s*\{[^}]*width:\s*100%/);
  assert.doesNotMatch(
    css.match(/\.project-overview \.edited-block\.compact \.edited-files-slot\s*\{[^}]*\}/)?.[0] ?? "none",
    /transition:\s*none/,
  );
  assert.match(css, /\.edited-block\.compact \.edited-files-slot\s*\{[^}]*grid-template-rows:\s*0fr/);
  assert.match(css, /\.edited-block\.compact\.open \.edited-files-slot\s*\{[^}]*grid-template-rows:\s*1fr/);
  const filePane = css.match(/\.session-file(?:,\s*\.session-workshop)?\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(filePane, /border-left/);
  assert.match(filePane, /file-pane-in/);
  assert.match(filePane, /transform-origin:\s*top right/);
  assert.doesNotMatch(filePane, /position:\s*absolute/);
  assert.doesNotMatch(filePane, /inset:\s*0/);
  assert.match(css, /@keyframes file-pane-in/);
  assert.match(css, /@keyframes file-pane-out/);
  assert.match(css, /translateX\(20px\)/);
  assert.match(css.match(/@keyframes file-pane-in\s*\{[\s\S]*?\n\}/)?.[0] ?? "", /max-width:\s*0/);
  assert.doesNotMatch(css.match(/@keyframes file-pane-in\s*\{[\s\S]*?\n\}/)?.[0] ?? "", /bounce|translateY/);
  assert.match(css.match(/@keyframes file-pane-out\s*\{[\s\S]*?\n\}/)?.[0] ?? "", /max-width:\s*0/);
  assert.doesNotMatch(css, /\.session-file \.file-review-modes/);
  assert.doesNotMatch(css, /\.session-file \.file-close-x/);
  assert.match(css, /\.file-review-meta strong/);
  assert.match(css, /\.file-review-meta \.path/);
  const fileMetaTitle = css.match(/(?:^|\n)\.file-review-meta strong\s*\{[^}]+\}/)?.[0] ?? "";
  const fileMetaPath = css.match(/(?:^|\n)\.file-review-meta \.path\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(fileMetaTitle, /min-width:\s*0/);
  assert.match(fileMetaTitle, /text-overflow:\s*ellipsis/);
  assert.match(fileMetaPath, /min-width:\s*0/);
  assert.match(fileMetaPath, /text-overflow:\s*ellipsis/);
  const fileTabs = css.match(/(?:^|\n)\.file-review-tabs\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(fileTabs, /min-width:\s*0/);
  assert.match(fileTabs, /padding:\s*8px 22px 0 16px/);
  assert.match(css, /\.session-file \.file-review-tabs/);
  const sessionTabs = css.match(/\.session-file \.file-review-tabs\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(sessionTabs, /22px/);
  assert.match(readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8"), /project:file-diff/);
  assert.match(readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8"), /project:read-file/);
  assert.match(readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8"), /project:resolve-file/);
  assert.match(readFileSync(path.join(ROOT, "electron", "preload.ts"), "utf8"), /fileDiff/);
  assert.match(readFileSync(path.join(ROOT, "electron", "preload.ts"), "utf8"), /readSourceFile/);
  assert.match(readFileSync(path.join(ROOT, "electron", "preload.ts"), "utf8"), /resolveFile/);
  assert.doesNotMatch(home, /No created or edited files/);
  assert.doesNotMatch(home, /No references/);
  assert.match(home, /archiveProject/);
  assert.match(home, /deleteProject/);
  assert.match(home, /Move chats to Chats/);
  assert.match(home, /Delete chats/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "Sidebar.tsx"), "utf8"), /Archived projects/);
  assert.doesNotMatch(home, /Choose a brain/);
  assert.doesNotMatch(home, /provider-grid/);
  assert.doesNotMatch(home, /PROVIDERS/);
});

test("delete project can keep chats in the loose list or remove them", () => {
  const project = emptyProject("Walk Test");
  const archived = applyArchiveProject([project], project.id, true, 10);
  assert.equal(archived?.[0]?.archivedAt, 10);
  assert.equal(applyArchiveProject([project], project.id, false)?.[0]?.archivedAt, null);
  assert.equal(applyDeleteProject([project], project.id)?.length, 0);
  const sessions = [
    { id: "in", projectId: project.id },
    { id: "kid", projectId: project.id, parentId: "in" },
    { id: "loose", projectId: undefined as string | undefined },
  ];
  const kept = applyProjectChatFate(sessions, project.id, "keep");
  assert.equal(kept.find((item) => item.id === "in")?.projectId, undefined);
  assert.equal(kept.length, 3);
  const gone = applyProjectChatFate(sessions, project.id, "remove");
  assert.deepEqual(gone.map((item) => item.id), ["loose"]);
});

test("diff counts ease from the last shown integer toward the new total", () => {
  assert.equal(COUNT_MS, 320);
  assert.equal(COUNT_SNAP, 80);
  assert.equal(shouldSnapCount(0, 80), false);
  assert.equal(shouldSnapCount(0, 81), true);
  assert.equal(countToward(0, 1678, 0), 1678);
  assert.equal(countToward(0, 40, 0), 0);
  assert.equal(countAt(0, 102, 0), 0);
  assert.equal(countAt(0, 102, 1), 102);
  assert.equal(countAt(5, 5, 0.4), 5);
  assert.equal(countAt(100, 0, 1), 0);
  assert.ok(countAt(0, 102, 0.5) > 51);
  assert.ok(countAt(0, 102, 0.5) < 102);
  const diffStat = readFileSync(path.join(ROOT, "src", "ui", "DiffStat.tsx"), "utf8");
  assert.match(diffStat, /diff-add/);
  assert.match(diffStat, /diff-del/);
  assert.match(diffStat, /plus > 0/);
  assert.match(diffStat, /minus > 0/);
  assert.match(diffStat, /requestAnimationFrame/);
  assert.match(diffStat, /COUNT_MS/);
  assert.match(diffStat, /countMotion/);
  assert.equal(countMotion(0, 1678), "snap");
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "EditedList.tsx"), "utf8"), /DiffStat/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "EditedList.tsx"), "utf8"), /holdEditStats/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "FileViewer.tsx"), "utf8"), /DiffStat/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "FileViewer.tsx"), "utf8"), /showDiffStat/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "FileViewer.tsx"), "utf8"), /pathChanged/);
});

test("file diffs count added and deleted lines from real before/after text", () => {
  const created = lineDiff("", "Walk Test edit landed.\n");
  assert.deepEqual(countLineChanges(created), { added: 1, deleted: 0 });
  const changed = lineDiff("keep\nold\n", "keep\nnew\n");
  assert.equal(changed.some((line) => line.kind === "same" && line.text === "keep"), true);
  assert.equal(changed.some((line) => line.kind === "del" && line.text === "old"), true);
  assert.equal(changed.some((line) => line.kind === "add" && line.text === "new"), true);
  assert.deepEqual(countLineChanges(changed), { added: 1, deleted: 1 });
  assert.equal(formatDiffStat(2, 1), "+2  −1");
  assert.equal(formatDiffStat(325, 0), "+325");
  assert.equal(formatDiffStat(0, 4), "−4");
  assert.equal(formatDiffStat(0, 0), "");

  const built = buildFileDiff(path.join("proj", "WALK-TEST-EDIT.md"), "", "Walk Test edit landed.\n");
  assert.equal(built.name, "WALK-TEST-EDIT.md");
  assert.equal(built.added, 1);
  assert.equal(built.deleted, 0);

  const repoRoot = path.resolve(os.tmpdir(), "wh-diff-repo");
  const abs = path.join(repoRoot, "WALK-TEST-EDIT.md");
  assert.equal(isAbsolutePath(abs), true);
  assert.equal(isAbsolutePath("C:\\repo\\WALK-TEST-EDIT.md"), true);
  const live = readFileDiff(abs, [repoRoot], {
    existsSync: (file) => file === abs || file.endsWith(`${path.sep}.git`),
    readFile: (file) => (file === abs ? "Walk Test edit landed.\n" : ""),
    gitShow: () => null,
  });
  assert.equal(live.added, 1);
  assert.equal(live.deleted, 0);
  assert.equal(live.lines.some((line) => line.kind === "add" && line.text === "Walk Test edit landed."), true);

  assert.equal(looksLikeSourceFile("preload.ts"), true);
  assert.equal(looksLikeSourceFile("electron/preload.ts"), true);
  assert.equal(looksLikeSourceFile("https://example.com/preload.ts"), false);
  assert.equal(looksLikeSourceFile("always-approve"), false);
  const repo = path.resolve(os.tmpdir(), "wh-src-repo");
  const electronDir = path.join(repo, "electron");
  const preload = path.join(electronDir, "preload.ts");
  const found = findSourceFile("preload.ts", [repo], {
    existsSync: (file) => path.normalize(file) === path.normalize(preload),
    isDir: (file) => path.normalize(file) !== path.normalize(preload),
    readdir: (dir) => {
      const norm = path.normalize(dir);
      if (norm === path.normalize(repo)) return ["electron"];
      if (norm === path.normalize(electronDir)) return ["preload.ts"];
      return [];
    },
  });
  assert.equal(path.normalize(found ?? ""), path.normalize(preload));
  const crowdedRepo = path.join(os.tmpdir(), "wh-crowded-source-repo");
  const crowdedProject = path.join(crowdedRepo, "src", "lib", "project.ts");
  const decoys = Array.from({ length: 900 }, (_, index) => `decoy-${String(index).padStart(4, "0")}.txt`);
  const crowded = findSourceFile("project.ts", [crowdedRepo], {
    existsSync: (file) => file === crowdedRepo || file === crowdedProject || file === path.dirname(crowdedProject) || file === path.join(crowdedRepo, "src"),
    isDir: (file) => file === crowdedRepo || file === path.dirname(crowdedProject) || file === path.join(crowdedRepo, "src"),
    readdir: (dir) => {
      if (dir === crowdedRepo) return [...decoys, "src"];
      if (dir === path.join(crowdedRepo, "src")) return ["lib"];
      if (dir === path.dirname(crowdedProject)) return ["project.ts"];
      return [];
    },
  });
  assert.equal(crowded, crowdedProject);
  const realProject = findSourceFile("project.ts", [ROOT]);
  assert.match(realProject ?? "", /src[\\/]+lib[\\/]+project\.ts$/i);
  const projectDiff = readFileDiff("project.ts", [ROOT]);
  assert.match(projectDiff.after, /export function/);
  assert.ok(projectDiff.lines.length > 10);

  let gitCalls = 0;
  const lockedAbs = path.join(repoRoot, "electron", "app-update.ts");
  const locked = readFileDiff(lockedAbs, [repoRoot], {
    existsSync: (file) =>
      file === lockedAbs || file.endsWith(`${path.sep}.git`) || file.endsWith(`${path.sep}index.lock`),
    readFile: (file) => (file === lockedAbs ? "export const n = 1;\n" : ""),
    gitShow: () => {
      gitCalls += 1;
      return "old\n";
    },
  });
  assert.equal(gitCalls, 0);
  assert.match(locked.after, /export const n/);
  assert.match(readFileSync(path.join(ROOT, "electron", "project-diff.ts"), "utf8"), /no-optional-locks/);
  assert.match(readFileSync(path.join(ROOT, "electron", "project-diff.ts"), "utf8"), /index\.lock/);
  assert.doesNotMatch(readFileSync(path.join(ROOT, "electron", "project-diff.ts"), "utf8"), /os\.homedir/);
  const looseStats = readFileDiff("electron/main.ts", [ROOT]);
  assert.ok(looseStats.after.length > 0);

  const homeDir = os.homedir();
  const wsRoot = path.join(homeDir, "workspace");
  const wsRepo = path.join(wsRoot, "demo-repo");
  const wsElectron = path.join(wsRepo, "electron");
  const wsMain = path.join(wsElectron, "main.ts");
  const known = new Set([wsRoot, wsRepo, wsElectron, wsMain].map((item) => path.normalize(item)));
  const previousCwd = process.cwd();
  try {
    process.chdir(path.parse(previousCwd).root);
    const fromHome = findSourceFile("electron/main.ts", [], {
      existsSync: (file) => known.has(path.normalize(file)),
      isDir: (file) => path.normalize(file) !== path.normalize(wsMain),
      readdir: (dir) => {
        const norm = path.normalize(dir);
        if (norm === path.normalize(wsRoot)) return ["demo-repo"];
        if (norm === path.normalize(wsRepo)) return ["electron"];
        if (norm === path.normalize(wsElectron)) return ["main.ts"];
        return [];
      },
    });
    assert.equal(fromHome, null);
    assert.equal(findSourceFile("electron/main.ts", [], { existsSync: () => false, isDir: () => true, readdir: () => [] }), null);
  } finally {
    process.chdir(previousCwd);
  }
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8"), /editStats\([\s\S]*fileRoots/);
});

test("empty chats stay drafts until the first send names them", () => {
  const draft: Session = {
    id: "draft_1",
    projectId: null,
    provider: "grok",
    model: "grok-4.6",
    effort: "medium",
    title: "New chat",
    mode: "ask",
    sandbox: "off",
    status: "idle",
    messages: [],
    contextUsed: 0,
  };
  const named: Session = {
    ...draft,
    id: "live_1",
    title: "Login Fix",
    messages: [{ id: "u", role: "user", text: "fix login", createdAt: 1 }],
  };
  assert.equal(isDraftChat(draft), true);
  assert.equal(isDraftChat(named), false);
  assert.deepEqual(listedChats([draft, named]).map((item) => item.id), ["live_1"]);
  assert.equal(
    defaultInboundParentId([
      { id: "proj_chat", projectId: "p1" },
      { id: "loose_chat", projectId: null },
      { id: "hidden", projectId: null, hidden: true },
    ]),
    "loose_chat",
  );
  assert.equal(defaultInboundParentId([{ id: "only_proj", projectId: "p1" }]), "only_proj");
  assert.equal(inboundParentSelectValue({}), "");
  assert.equal(inboundParentSelectValue({ inboundProjectId: "proj_chess" }), "project:proj_chess");
  assert.equal(inboundParentSelectValue({ inboundSessionId: "sess_1", inboundProjectId: "proj_chess" }), "sess_1");
  assert.deepEqual(agentSystemsFromInboundSelect(""), {});
  assert.deepEqual(agentSystemsFromInboundSelect("project:proj_chess"), { inboundProjectId: "proj_chess" });
  assert.deepEqual(agentSystemsFromInboundSelect("sess_1"), { inboundSessionId: "sess_1" });
  assert.equal(titleFromIntent("please allocate the Darkest Dungeon game"), "Allocate the Darkest Dungeon game");
  const reused = openDraft([draft, named], { ...draft, id: "draft_2", model: "grok-4.5", mode: "plan", sandbox: "strict" });
  assert.equal(reused.session.id, "draft_1");
  assert.equal(reused.session.model, "grok-4.5");
  assert.equal(reused.session.mode, "plan");
  assert.equal(reused.session.sandbox, "strict");
  const reseatedOff = openDraft(
    [{ ...draft, computer: "on" }, named],
    { ...draft, id: "draft_2" },
  );
  assert.equal(reseatedOff.session.id, "draft_1");
  assert.equal(reseatedOff.session.computer, undefined);
  const reseatedOn = openDraft([draft, named], { ...draft, id: "draft_2", computer: "on" });
  assert.equal(reseatedOn.session.computer, "on");
  assert.equal(reseatedOn.session.computerHold, undefined);
  const queued = enqueuePrompt([named], "live_1", { text: "then add the bot" });
  assert.equal(queued?.[0].queue?.length, 1);
  assert.equal(queued?.[0].queue?.[0]?.text, "then add the bot");
  assert.ok(!queued?.[0].messages.some((message) => message.role === "user" && message.text === "then add the bot"));
  assert.ok(!queued?.[0].queue?.[0]?.userMessageId);
  assert.equal(lastUserMessage(queued![0])?.text, "fix login");
  const hiddenJoin = enqueuePrompt([named], "live_1", { text: "ORCHESTRATION CALL\n- User: hi", hideUser: true });
  assert.ok(!hiddenJoin?.[0].messages.some((message) => message.text.includes("ORCHESTRATION CALL")));
  const shifted = shiftQueuedPrompt(queued!, "live_1");
  assert.equal(shifted?.item.text, "then add the bot");
  assert.equal(shifted?.sessions[0]?.queue?.length ?? 0, 0);
  assert.equal(dropQueuedPrompt(queued!, "live_1", queued![0].queue![0].id)?.[0].queue?.length ?? 0, 0);
  const leftover: Session = {
    ...named,
    status: "running",
    messages: [
      { id: "u", role: "user", text: "fix login", createdAt: 1 },
      { id: "a", role: "assistant", text: "Working on login.", createdAt: 2 },
      { id: "msg_q", role: "user", text: "then add the bot", createdAt: 3 },
      { id: "t", role: "system", kind: "tool", text: "Read · completed — src/login.ts", createdAt: 4 },
    ],
    queue: [{ id: "q_old", text: "then add the bot", createdAt: 3, userMessageId: "msg_q" }],
  };
  const split = groupTranscript(leftover.messages);
  assert.equal(split.filter((block) => block.type === "reply").length, 2);
  const held = omitQueuedUserMessages(leftover.messages, leftover.queue);
  assert.ok(!held.some((message) => message.id === "msg_q"));
  assert.equal(groupTranscript(held).filter((block) => block.type === "reply").length, 1);
  assert.equal(lastUserMessage(leftover)?.text, "fix login");
  const flushed = shiftQueuedPrompt([leftover], leftover.id);
  assert.ok(!flushed?.sessions[0]?.messages.some((message) => message.id === "msg_q"));
  assert.equal(flushed?.sessions[0]?.queue?.length ?? 0, 0);
  const composer = readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8");
  assert.match(composer, /Steer/);
  assert.match(composer, /editQueuedPrompt/);
  assert.match(composer, /prompt-queue-edit/);
  assert.match(composer, /Queue for next/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8"), /omitQueuedUserMessages/);
  assert.match(composer, /fitComposerField/);
  assert.match(composer, /composer-tools/);
  assert.match(
    deskCss(),
    /textarea:placeholder-shown \{[\s\S]*text-overflow: ellipsis/,
  );
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /steer: true/);
  assert.equal(reused.sessions.filter((item) => isDraftChat(item)).length, 1);
  assert.deepEqual(dropDrafts([draft, named]).map((item) => item.id), ["live_1"]);
  const typing: Session = { ...draft, id: "draft_typed", composerDraft: "leave this here" };
  assert.equal(hasComposerDraft(typing), true);
  assert.equal(isDraftChat(typing), false);
  assert.deepEqual(listedChats([typing, named]).map((item) => item.id), ["draft_typed", "live_1"]);
  assert.deepEqual(dropDrafts([typing, named]).map((item) => item.id), ["draft_typed", "live_1"]);
  const reusedEmpty = openDraft([typing, named], { ...draft, id: "draft_3" });
  assert.equal(reusedEmpty.session.id, "draft_3");
  const catalog = catalogSessions({
    sessions: [
      { id: "draft_1", title: "New chat", messages: [] },
      { id: "live_1", title: "Login Fix", messages: [{ role: "user", text: "fix login" }] },
    ],
  });
  assert.equal(catalog.length, 1);
  assert.equal(catalog[0]?.id, "live_1");
});

test("sidebar nests project chats in folders; top New chat stays loose", async () => {
  const sidebar = readFileSync(path.join(ROOT, "src", "ui", "Sidebar.tsx"), "utf8");
  assert.match(sidebar, /brand-mark/);
  assert.doesNotMatch(sidebar, /brand-mark-btn on/);
  assert.match(deskCss(), /\.brand-mark-btn:active/);
  assert.doesNotMatch(deskCss(), /\.brand-mark-btn\.on/);
  assert.match(sidebar, /go7-workhorse-transparent/);
  assert.match(sidebar, /APP_VERSION/);
  assert.match(sidebar, /SettingsPulse/);
  assert.match(sidebar, /deskPulseLines/);
  assert.match(sidebar, /visibleUsageEvents/);
  assert.doesNotMatch(sidebar, /profile, LLMs, watch/);
  assert.match(deskCss(), /settings-pulse/);
  const pulse = deskPulseLines({
    usage: [
      {
        at: Date.now(),
        inputTokens: 1200,
        outputTokens: 300,
      },
    ],
    sessions: [
      { hidden: false },
      { hidden: true, parentId: "p" },
      { archivedAt: 1 },
    ],
  });
  assert.ok(pulse.some((line) => /today/.test(line.text)));
  assert.ok(pulse.some((line) => /tokens/.test(line.text)));
  assert.ok(pulse.some((line) => /in ·/.test(line.text)));
  assert.ok(pulse.some((line) => line.text === "1 chat"));
  assert.ok(pulse.some((line) => line.text === "1 turn"));
  const welcome = readFileSync(path.join(ROOT, "src", "ui", "Welcome.tsx"), "utf8");
  assert.match(welcome, /go7-workhorse-transparent/);
  assert.match(welcome, /APP_VERSION/);
  assert.match(welcome, /Getting started/);
  assert.match(welcome, /Recognized harnesses/);
  assert.match(welcome, /Manage harnesses/);
  assert.doesNotMatch(welcome, />\s*7\s*</);
  assert.doesNotMatch(welcome, /Type \/ for commands/);
  assert.doesNotMatch(welcome, /—/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "app-info.ts"), "utf8"), /package\.json/);
  const css = deskCss();
  const pane = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  assert.match(sidebar, /function ProjectFolder/);
  assert.match(sidebar, /className=\{`project-folder/);
  assert.match(sidebar, /index\.liveByProject\.get\(project\.id\)/);
  assert.match(sidebar, /startSession\(project\.id\)/);
  assert.match(sidebar, /startSession\(null\)/);
  const settings = readFileSync(path.join(ROOT, "src", "ui", "Settings.tsx"), "utf8");
  const addBot = readFileSync(path.join(ROOT, "src", "ui", "AddBot.tsx"), "utf8");
  const storeSource = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(settings, /llm-brains/);
  assert.match(settings, /llm-mark plus/);
  assert.match(settings, /Add bot/);
  assert.match(settings, /openAddBot/);
  assert.match(storeSource, /panel: "add-bot"/);
  assert.match(storeSource, /custom: structuredClone\(EMPTY_CUSTOM_DRAFT\)/);
  assert.doesNotMatch(settings, /ADD_VENDORS/);
  assert.doesNotMatch(settings, /Prefill MiniMax/);
  assert.match(settings, /DESK_STOCK/);
  assert.match(settings, /setLlmEnabled/);
  assert.match(settings, /Disable \$\{name\}/);
  assert.match(settings, /setCustomBotEnabled\(bot\.id, !live\)/);
  assert.match(settings, /llm-brain-open/);
  assert.match(settings, /setCustomBotEnabled/);
  assert.match(settings, /updateCustomBot/);
  assert.match(settings, /updateLlmLink/);
  assert.match(settings, /BotForm/);
  assert.match(settings, /identityOnly/);
  assert.match(settings, /StockBotDetail/);
  assert.match(settings, /CustomBotDetail/);
  assert.match(settings, /Disable/);
  assert.match(settings, /Delete/);
  assert.match(settings, /Test API/);
  assert.match(settings, /This key isn't stored/);
  assert.match(settings, /setLlmConnected/);
  const botForm = readFileSync(path.join(ROOT, "src", "ui", "BotForm.tsx"), "utf8");
  assert.match(botForm, /Bot name/);
  assert.match(botForm, /Color/);
  assert.match(botForm, /bot-swatch/);
  assert.match(botForm, /Base URL/);
  assert.match(botForm, /API key/);
  assert.match(botForm, /Context window/);
  assert.match(botForm, /identityOnly/);
  assert.match(botForm, /Default color/);
  assert.match(botForm, /More colors/);
  assert.match(botForm, /ColorWheel/);
  assert.match(botForm, /wheelOpen/);
  const wheel = readFileSync(path.join(ROOT, "src", "ui", "ColorWheel.tsx"), "utf8");
  assert.match(wheel, /color-wheel-disk/);
  assert.match(wheel, /Brightness/);
  assert.match(wheel, /Hex color/);
  assert.match(css, /\.color-wheel-disk/);
  assert.match(css, /\.bot-swatch\.wheel-toggle/);
  assert.match(storeSource, /applyUpdateCustomBot/);
  assert.match(storeSource, /updateCustomBot,/);
  assert.match(storeSource, /probeCustomBot/);
  assert.match(addBot, /Add a bot/);
  assert.match(addBot, /Add to desk/);
  assert.match(addBot, /Remove from desk/);
  assert.match(addBot, /Your own/);
  assert.match(addBot, /Grok Bot/);
  assert.match(addBot, /GrokBotWakeSetup/);
  assert.match(addBot, /optional instant-reply connection later/);
  assert.match(addBot, /tested: true/);
  const wakeSetup = readFileSync(path.join(ROOT, "src", "ui", "GrokBotWakeSetup.tsx"), "utf8");
  assert.match(wakeSetup, /Instant replies \(optional\)/);
  assert.match(wakeSetup, /workhorse grok-pending/);
  assert.match(wakeSetup, /workhorse grok-reply/);
  assert.match(wakeSetup, /Set up/);
  assert.match(wakeSetup, /Hide/);
  assert.match(wakeSetup, />POST to</);
  assert.match(wakeSetup, />key</);
  assert.match(wakeSetup, /type="password"[\s\S]*type="password"/);
  assert.match(
    wakeSetup,
    /github\.com\/go7studio\/Go7-Workhorse\/blob\/main\/docs\/GROK-BOT\.md#instant-chat-walkthrough/,
  );
  assert.doesNotMatch(wakeSetup, /\.mp4|<video/);
  assert.match(wakeSetup, /If a saved pair stops working/);
  assert.match(settings, /Finish instant chat/);
  assert.doesNotMatch(wakeSetup, /type="url"/);
  assert.equal(existsSync(path.join(ROOT, "src", "assets", "grok-bot-webhook.mp4")), false);
  const grokBotGuide = readFileSync(path.join(ROOT, "docs", "GROK-BOT.md"), "utf8");
  assert.match(grokBotGuide, /media\/grok-bot-webhook\.gif/);
  assert.match(grokBotGuide, /If the pair ever stops working/);
  assert.match(grokBotGuide, /same key/);
  assert.equal(existsSync(path.join(ROOT, "docs", "media", "grok-bot-webhook.gif")), true);
  assert.doesNotMatch(addBot, /Prefill MiniMax/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "BotForm.tsx"), "utf8"), /Provider/);
  assert.match(addBot, /createCustomBot/);
  assert.match(addBot, /CATALOG/);
  assert.match(addBot, /addBotChoices/);
  assert.match(addBot, /choices.length === 1/);
  assert.match(addBot, /ALWAYS_OFFERED/);
  const { addBotChoices, vendorSetupHelpCopy, vendorStatusCopy } = await import("../src/ui/AddBot.tsx");
  assert.deepEqual(
    addBotChoices({
      grok: { connected: true },
      codex: { connected: true },
      claude: { connected: true },
      cursor: { connected: true },
      gemini: { connected: true },
    }).map((item) => item.id),
    ["grok-bot", "dgx-spark", "own"],
  );
  assert.deepEqual(
    addBotChoices({
      grok: { connected: true },
      codex: { connected: false },
      claude: { connected: true },
      cursor: { connected: true },
      gemini: { connected: true },
    }).map((item) => item.id),
    ["codex", "grok-bot", "dgx-spark", "own"],
  );
  assert.deepEqual(
    addBotChoices({
      grok: { connected: true },
      codex: { connected: true },
      claude: { connected: true },
      cursor: { connected: true },
      gemini: { connected: false },
    }).map((item) => item.id),
    ["grok-bot", "dgx-spark", "own"],
  );
  assert.equal(vendorStatusCopy("cursor", { connected: false, available: false }), "Needs Cursor Agent CLI");
  assert.equal(
    vendorSetupHelpCopy("cursor", { connected: false, available: false }),
    "Install Cursor Agent CLI so cursor-agent or agent is on PATH, then Recheck.",
  );
  assert.equal(
    vendorSetupHelpCopy("cursor", { connected: false, needsAuth: true }),
    "Run agent login in PowerShell or Terminal, then Recheck.",
  );
  assert.doesNotMatch(addBot, /on desk/);
  assert.doesNotMatch(settings, /chip-list/);
  assert.doesNotMatch(settings, /MCP servers/);
  assert.doesNotMatch(settings, /Workhorse does not host MCP/);
  assert.match(sidebar, /project-new/);
  assert.match(sidebar, /project-info/);
  assert.match(sidebar, /lastProjectChat/);
  assert.match(sidebar, /if \(open\) \{\s*toggleFolder\(\);\s*return;/);
  assert.match(sidebar, /if \(open\) setOpenCrew\(\{\}\);/);
  assert.match(sidebar, /if \(last\) store\.selectSession\(last\.id\)/);
  assert.match(sidebar, /store\.selectProject\(project\.id\)/);
  assert.match(css, /\.tool-name\s*\{[\s\S]*text-overflow:\s*ellipsis/);
  assert.match(sidebar, /function LooseChats/);
  assert.match(sidebar, /<span>Projects<\/span>[\s\S]*<LooseChats/);
  assert.match(sidebar, /aria-label="New project"/);
  assert.match(sidebar, /aria-label="New chat"/);
  assert.match(sidebar, /twist-folder-open/);
  assert.match(css, /\.project-head:hover \.twist::before/);
  assert.doesNotMatch(css, /\.project-head:focus-within \.twist::before/);
  assert.match(css, /\.project-folder\.open \.project-head \.twist-folder-open/);
  assert.match(css, /\.project-folder\.selected \.project-head/);
  assert.match(sidebar, /className="row-title">\{project\.name\}/);
  assert.doesNotMatch(sidebar, /chat\$\{count/);
  assert.doesNotMatch(sidebar, /folderSummary\(project\)/);
  assert.doesNotMatch(sidebar, /nest-new/);
  assert.match(pane, /canPlaceInProject/);
  assert.match(pane, /PlaceInProject/);
  assert.match(css, /\.project-chats/);
  assert.match(css, /\.project-chats-slot/);
  assert.match(sidebar, /project-chats-slot/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "ChatRow.tsx"), "utf8"), /createPortal/);
  assert.match(css, /\.chat-menu\.floating/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "ChatRow.tsx"), "utf8"), /chat-move-toggle/);
  assert.match(css, /\.chat-move\.open \.twist::before/);
  assert.match(css, /\.chat-move-panel/);
  assert.match(css, /\.place-project/);
  assert.match(sidebar, /Show more/);
  assert.match(sidebar, /chats\.length > PROJECT_CHAT_LIMIT && hidden > 0/);
  assert.match(sidebar, /settingsOpen/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "ChatRow.tsx"), "utf8"), /!desk\.settingsOpen/);
  assert.equal(PROJECT_CHAT_LIMIT, 5);
  assert.match(sidebar, /pinnedCollapsedChat/);
  assert.match(sidebar, /activeProjectChat/);
  assert.match(sidebar, /has-pin/);
  assert.match(sidebar, /pinned-open/);
  assert.match(sidebar, /project-chat-inner/);
  assert.doesNotMatch(sidebar, /project-chats pinned/);
  assert.match(css, /\.project-folder\.has-pin \.project-chats-slot/);
  assert.match(css, /\.project-folder \.project-chat-block/);
  assert.doesNotMatch(css, /^\.project-chat-block \{/m);
  assert.match(css, /\.project-chat-block\.pinned-open/);
  assert.match(css, /\.project-folder\.has-pin \.project-chat-block\.pinned-open/);
  assert.match(sidebar, /function LooseChats/);
  assert.match(sidebar, /className="loose-chats"/);
  const pinRows = [
    { id: "a", workers: [] as Array<{ id: string }> },
    { id: "b", workers: [{ id: "w" }] },
  ];
  assert.equal(activeProjectChat(pinRows, "a")?.id, "a");
  assert.equal(activeProjectChat(pinRows, "w")?.id, "b");
  assert.equal(pinnedCollapsedChat(pinRows, true, "a")?.id, undefined);
  assert.equal(pinnedCollapsedChat(pinRows, false, "a")?.id, "a");
  assert.equal(pinnedCollapsedChat(pinRows, false, "w")?.id, "b");
  assert.equal(pinnedCollapsedChat(pinRows, false, "z")?.id, undefined);
  assert.equal(workersFoldOpen(true, true), true);
  assert.equal(workersFoldOpen(true, false), false);
  assert.equal(workersFoldOpen(false, true), false);
  assert.match(sidebar, /workersFoldOpen\(open, Boolean\(openCrew/);
  assert.doesNotMatch(
    sidebar,
    /session\.workers\.some\(\(worker\) => worker\.id === store\.activeSessionId\)/,
  );
  const rows = [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id: String(id) }));
  assert.deepEqual(visibleProjectChats(rows, false).map((item) => item.id), ["1", "2", "3", "4", "5"]);
  assert.deepEqual(visibleProjectChats(rows, false, "7").map((item) => item.id), ["1", "2", "3", "4", "7"]);
  assert.deepEqual(
    visibleProjectChats(
      [
        ...[1, 2, 3, 4, 5, 6].map((id) => ({ id: String(id), workers: [] as Array<{ id: string }> })),
        { id: "7", workers: [{ id: "fork_7" }] },
      ],
      false,
      "fork_7",
    ).map((item) => item.id),
    ["1", "2", "3", "4", "7"],
  );
  assert.equal(visibleProjectChats(rows, true).length, 7);
  assert.equal(hiddenProjectChatCount(7, false), 2);
});

test("color wheel maps hue and hex precisely", () => {
  assert.deepEqual(parseHex("#0a84ff"), [10, 132, 255]);
  assert.equal(hsvToHex(0, 1, 1), "#ff0000");
  assert.equal(hsvToHex(120, 1, 1), "#00ff00");
  assert.equal(colorFromWheel(80, 0, 80, 1), "#ff0000");
  assert.equal(colorFromWheel(0, 0, 80, 1), "#ffffff");
  const back = hexToHsv("#30d158");
  assert.ok(back);
  assert.equal(hsvToHex(back!.h, back!.s, back!.v), "#30d158");
});

test("desk bots keep disable and leave the desk on delete", () => {
  const settings = normalizeSettings({
    llms: {
      grok: { connected: true, enabled: false, available: true },
      codex: { connected: false, available: true },
    },
    customBots: [
      {
        id: "bot_minimax",
        name: "MiniMax M3",
        color: "#0071e3",
        baseUrl: "https://api.minimax.io/anthropic",
        model: "MiniMax-M2.5",
        apiKey: "sk-test",
        api: "anthropic-messages",
        contextWindow: 200_000,
        createdAt: 1,
        enabled: false,
      },
    ],
  });
  assert.equal(settings.llms.grok.connected, true);
  assert.equal(settings.llms.grok.enabled, false);
  assert.equal(vendorEnabled(settings.llms.grok), false);
  assert.equal(vendorEnabled(settings.llms.codex), false);
  assert.equal(settings.llms.codex.available, true);
  assert.equal(customBotEnabled(settings.customBots[0]), false);
  assert.equal(vendorEnabled({ connected: true }), true);
  assert.equal(hasAttachedLlm(normalizeSettings({})), false);
  assert.equal(firstAttachedChoice(normalizeSettings({})), null);
  assert.equal(
    vendorAttachedForSession({ provider: "grok" }, normalizeSettings({})),
    false,
  );
  const painted = normalizeSettings({
    llms: { claude: { connected: true, name: "Clay", color: "#ff9f0a" } },
  });
  assert.equal(firstAttachedChoice(painted)?.provider, "claude");
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "SessionSetup.tsx"), "utf8"), /Attach LLM/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "ChatRow.tsx"), "utf8"), /Attach LLM/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /firstAttachedChoice/);
  assert.equal(vendorLabel("claude", painted.llms.claude), "Clay");
  assert.equal(vendorTint("claude", painted.llms.claude), "#ff9f0a");
  assert.equal(vendorLabel("grok", painted.llms.grok), "Grok");
  assert.equal(applyUpdateStockBot(painted.llms.claude, { name: "  ", color: "" }).name, undefined);
  assert.equal(applyUpdateStockBot(painted.llms.claude, { color: "#30d158" }).color, "#30d158");
  const nativeCodex = normalizeSettings({
    llms: {
      codex: {
        connected: true,
        accessDefaults: { mode: "always-approve", sandbox: "off" },
      },
    },
  });
  assert.deepEqual(firstAttachedChoice(nativeCodex), {
    provider: "codex",
    model: defaultModel("codex").id,
    effort: "medium",
    sandbox: "off",
    mode: "always-approve",
  });
  assert.equal(
    deskInk(
      { provider: "custom", customBotId: "bot_minimax" },
      { customBots: settings.customBots, llms: settings.llms },
    ),
    "#0071e3",
  );
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /available: Boolean\(grok.connected\)/);
  assert.match(store, /available: Boolean\(detected.connected\)/);
  assert.doesNotMatch(
    store.slice(store.indexOf("const refreshGrokLogin"), store.indexOf("const refreshCodexLogin")),
    /grok: \{ connected: Boolean/,
  );
});

test("weekDays is Monday-first and modelsForProvider keeps catalog rows at zero", () => {
  const monday = Date.UTC(2026, 7, 10, 12, 0, 0);
  const days = weekDays(
    [
      {
        id: "u1",
        at: monday,
        provider: "grok",
        model: "grok-4.6",
        inputTokens: 1000,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    ],
    monday,
  );
  assert.equal(days.length, 7);
  assert.deepEqual(days.map((day) => day.letter), [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ]);
  assert.equal(days[0].totalTokens, 1000);
  assert.equal(days[1].totalTokens, 0);

  const rows = modelsForProvider([], "claude");
  assert.ok(rows.some((row) => row.label === "Opus 5" && row.totalTokens === 0));
  assert.ok(rows.some((row) => row.label === "Sonnet 5"));
});

test("stretchBuckets follows today week month and all", () => {
  const noon = new Date(2026, 7, 12, 12, 0, 0).getTime();
  const sample = (at: number) => ({
    id: `u_${at}`,
    at,
    provider: "grok" as const,
    model: "grok-4.6",
    inputTokens: 100,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  });
  const today = stretchBuckets([sample(noon)], "today", noon);
  assert.equal(today.length, 4);
  assert.deepEqual(today.map((item) => item.letter), ["Night", "Morning", "Afternoon", "Evening"]);
  assert.equal(today[2].totalTokens, 100);

  const month = stretchBuckets([sample(noon)], "month", noon);
  assert.ok(month.length >= 4 && month.length <= 5);
  assert.equal(month[1].letter, "8–14");
  assert.equal(month[1].totalTokens, 100);

  const all = stretchBuckets([sample(noon)], "all", noon);
  assert.equal(all.length, 12);
  assert.equal(all[11].letter, "A");
  assert.equal(all[11].totalTokens, 100);

  const mixed = [
    sample(noon),
    {
      ...sample(noon + 1),
      id: "u_claude",
      provider: "claude" as const,
      model: "opus",
      inputTokens: 40,
      outputTokens: 20,
    },
  ];
  const todayDots = stretchHeatmap(mixed, "today", noon);
  assert.equal(todayDots.rows, 1);
  assert.equal(todayDots.columns.length, 24);
  assert.equal(todayDots.columns[12][0].label, "12 PM");
  assert.equal(todayDots.columns[0][0].label, "12 AM");
  assert.deepEqual(
    todayDots.labels.map((item) => item.text),
    ["12 AM", "6 AM", "12 PM", "6 PM"],
  );
  assert.equal(todayDots.columns[12][0].tokens, 160);
  assert.equal(heatmapTotal(todayDots), 160);
  assert.equal(todayDots.columns[12][0].inputTokens, 140);
  assert.equal(todayDots.columns[12][0].outputTokens, 20);
  assert.equal(todayDots.columns[12][0].bots.length, 2);
  assert.equal(todayDots.columns[12][0].bots[0].provider, "grok");
  assert.equal(todayDots.columns[12][0].bots[0].tokens, 100);
  assert.equal(todayDots.columns[12][0].bots[1].provider, "claude");
  assert.equal(todayDots.columns[12][0].bots[1].tokens, 60);
  assert.equal(heatLevel(100, 100), 4);
  const mixedFill = cellDotBackground(todayDots.columns[12][0], 160, "today");
  assert.match(mixedFill ?? "", /conic-gradient\(from -90deg/);
  assert.match(mixedFill ?? "", /var\(--grok\)/);
  assert.match(mixedFill ?? "", /var\(--claude\)/);
  assert.doesNotMatch(mixedFill ?? "", /62\.5%, \S+ 62\.5%/);
  assert.match(cellDotBackground(todayDots.columns[12][0], 160, "week") ?? "", /conic-gradient\(from -90deg/);
  assert.match(cellDotBackground(todayDots.columns[12][0], 160, "month") ?? "", /conic-gradient\(from -90deg/);
  assert.match(cellDotBackground(todayDots.columns[12][0], 160, "all") ?? "", /conic-gradient\(from -90deg/);
  const grokOnly = cellDotBackground(
    { tokens: 100, bots: [{ provider: "grok", label: "Grok", tokens: 100, inputTokens: 100, outputTokens: 0 }], pad: false },
    100,
  );
  assert.equal(grokOnly, "var(--grok)");
  assert.equal(cellDotBackground(todayDots.columns[0][0], 160), undefined);
  const mini = stretchHeatmap(
    [
      {
        id: "u_mini",
        at: noon,
        provider: "custom",
        model: "MiniMax-M3",
        inputTokens: 80,
        outputTokens: 20,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    ],
    "today",
    noon,
    [{ id: "bot_minimax", name: "MiniMax", model: "MiniMax-M3", color: "#ff375f" }],
  );
  assert.equal(mini.columns[12][0].bots[0]?.color, "#ff375f");
  assert.match(cellDotBackground(mini.columns[12][0], 100) ?? "", /#ff375f/);
  const remappedMini = stretchHeatmap(
    [
      {
        id: "u_mini_grok",
        at: noon,
        provider: "grok",
        model: "MiniMax-M3",
        inputTokens: 10,
        outputTokens: 2,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      {
        id: "u_mini_custom",
        at: noon + 3 * 60 * 60 * 1000,
        provider: "custom",
        model: "MiniMax-M3",
        inputTokens: 80,
        outputTokens: 20,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    ],
    "today",
    noon,
    [{ id: "bot_minimax", name: "MiniMax", model: "MiniMax-M3", color: "#ff375f" }],
  );
  assert.equal(remappedMini.columns[12][0].bots.length, 1);
  assert.equal(remappedMini.columns[12][0].bots[0]?.label, "MiniMax");
  assert.equal(remappedMini.columns[15][0].bots[0]?.label, "MiniMax");
  assert.equal(cellDotBackground(remappedMini.columns[12][0], 100), "#ff375f");
  assert.equal(cellDotBackground(remappedMini.columns[15][0], 100), "#ff375f");

  const weekDots = stretchHeatmap([sample(noon)], "week", noon);
  assert.deepEqual(
    weekDots.labels.map((item) => item.text),
    ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
  );

  const monthDots = stretchHeatmap([sample(noon)], "month", noon);
  assert.equal(monthDots.rows, 1);
  assert.equal(monthDots.columns.length, 30);
  assert.ok(monthDots.labels.length >= 1);
  assert.ok(monthDots.columns.some((column) => column[0]?.tokens === 100));

  const year = stretchHeatmap([sample(noon)], "all", noon);
  assert.equal(year.rows, 7);
  assert.ok(year.columns.length >= 48);
  assert.deepEqual(
    year.labels.map((item) => item.text),
    [
      "September",
      "October",
      "November",
      "December",
      "January",
      "February",
      "March",
      "April",
      "May",
      "June",
      "July",
      "August",
    ],
  );
  const busy = year.columns.flat().find((cell) => cell.tokens === 100);
  assert.equal(busy?.label, "Aug 12");
});

test("UsagePane ships the Figma fuel-ring overview, not the old token line", async () => {
  const pane = readFileSync(path.join(ROOT, "src", "ui", "UsagePane.tsx"), "utf8");
  const settings = readFileSync(path.join(ROOT, "src", "ui", "Settings.tsx"), "utf8");
  const css = deskCss();
  assert.match(settings, /UsagePane key=\{usageTick\}/);
  assert.match(settings, /id === "usage"/);
  assert.match(settings, /section !== "usage"\) setUsageTick/);
  assert.match(settings, /setUsageHome/);
  assert.match(settings, /homeSignal=\{usageHome\}/);
  assert.match(pane, /homeSignal/);
  assert.match(pane, /if \(homeSignal > 0\) setFocus\("overview"\)/);
  assert.match(pane, /usage-brains/);
  assert.match(pane, /usage-overview/);
  assert.match(pane, /FuelRing/);
  const ring = readFileSync(path.join(ROOT, "src", "ui", "FuelRing.tsx"), "utf8");
  assert.match(ring, /easeOutCubic/);
  assert.match(ring, /strokeDashoffset/);
  assert.match(ring, /sameFuelTarget/);
  assert.match(ring, /shownRef\.current = next/);
  assert.match(ring, /target === undefined/);
  assert.match(pane, /value=\{ring\?\.value\}/);
  assert.doesNotMatch(pane, /value=\{ring \? ring\.value : 0\}/);
  const { sameFuelTarget } = await import("../src/ui/FuelRing");
  assert.equal(sameFuelTarget(0.95, 0.951), true);
  assert.equal(sameFuelTarget(0.2, 0.95), false);
  assert.equal(sameFuelTarget(undefined, 0.95), false);
  assert.match(css, /@keyframes fuel-in/);
  assert.match(pane, /This stretch/);
  assert.match(pane, /heatmapTotal/);
  assert.match(pane, /billed/);
  assert.doesNotMatch(pane, /Peak \{peak\.label\} · \{formatTokens\(peak\.tokens\)\}/);
  assert.match(pane, /usage-dots/);
  assert.match(pane, /usage-tip/);
  assert.match(pane, /cellSummary/);
  assert.match(pane, /stretchHeatmap/);
  assert.match(pane, /cellDotBackground/);
  assert.match(pane, /className=\{`usage-dot/);
  assert.match(pane, /usage-dot-fill/);
  assert.match(css, /\.usage-dot-fill/);
  assert.match(css, /\.usage-dot\.ink\.pie \{[\s\S]*?background: transparent/);
  assert.doesNotMatch(pane, /label="Cache"/);
  assert.doesNotMatch(pane, /label="Context"/);
  assert.match(pane, /shortModelName/);
  assert.match(pane, /totalTokens > 0 \|\| row\.events > 0/);
  assert.doesNotMatch(pane, /Quiet this window/);
  assert.match(pane, /hideBots/);
  assert.match(pane, /usage-plan/);
  assert.match(pane, /Weekly allowance/);
  assert.match(pane, /leftoverForCard/);
  assert.match(pane, /leftoverMissingCopy/);
  assert.match(pane, /planRingView/);
  assert.match(pane, /planWindowChip/);
  assert.match(pane, /usage-limits/);
  assert.match(pane, /claudeWindowTabs/);
  assert.match(pane, /setClaudeWindow/);
  assert.match(pane, /leftPercent/);
  assert.match(pane, /Unlimited/);
  assert.match(pane, /ContextMeter/);
  assert.match(pane, /referenceOnly/);
  assert.match(pane, /modelsFor\(focused.provider\)/);
  assert.doesNotMatch(pane, /matchProvider=\{focused.provider\}/);
  assert.match(pane, /setInterval\(pull, 180_000\)/);
  assert.match(pane, /codexPlan/);
  assert.doesNotMatch(pane, /row\.totalTokens \/ peak/);
  assert.match(pane, /function modelShare/);
  assert.match(pane, /total=\{modelsTotal\}/);
  assert.match(pane, /formatIoLine/);
  assert.match(pane, /cursorLaneEvents/);
  assert.match(pane, /cursorPlanUsage/);
  assert.match(pane, /usageModelLabel/);
  assert.match(pane, /byModel\(events, settings.customBots\)/);
  assert.match(pane, /row.color \? \{ background: row.color \}/);
  assert.match(pane, /total=\{focusedTotal\}/);
  assert.doesNotMatch(pane, /Almost all of this window/);
  assert.doesNotMatch(pane, /tokens overall/);
  assert.equal(shortModelName("grok", "grok-4.6"), "4.6");
  assert.equal(usageToneForModel("claude-opus", "custom"), "claude");
  assert.equal(usageToneForModel("claude-opus-4-8", "grok"), "claude");
  assert.equal(usageToneForModel("Fable 5", "claude"), "claude");
  assert.equal(usageToneForModel("grok-4.6", "custom"), "grok");
  assert.equal(usageToneForModel("GPT-5.4-Mini", "custom"), "codex");
  assert.equal(usageToneForModel("MiniMax-M3", "custom"), "custom");
  const mixed = byModel([
    { id: "a", at: 1, provider: "custom", model: "claude-opus", inputTokens: 10, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0 },
    { id: "b", at: 2, provider: "grok", model: "claude-opus", inputTokens: 5, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
  ]);
  assert.equal(mixed.length, 2);
  assert.equal(mixed.find((row) => row.provider === "custom")?.totalTokens, 12);
  assert.equal(mixed.find((row) => row.provider === "grok")?.totalTokens, 6);
  const cursorGpt = byModel([
    { id: "c", at: 3, provider: "cursor", model: "gpt-5.6-sol", inputTokens: 8, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0, lane: "other-models" },
  ]);
  assert.equal(cursorGpt[0].provider, "cursor");
  const cursorHydrated = normalizeUsage([
    {
      id: "use_cur",
      at: 1,
      provider: "cursor",
      model: "composer-2.5",
      inputTokens: 40,
      outputTokens: 8,
      cacheReadTokens: 12,
      cacheWriteTokens: 0,
      lane: "cursor-models",
    },
  ]);
  assert.equal(cursorHydrated[0]?.provider, "cursor");
  assert.equal(cursorHydrated[0]?.lane, "cursor-models");
  const cursorCards = deskUsageCards(cursorHydrated, {
    llms: {
      grok: { connected: false },
      claude: { connected: false },
      codex: { connected: false },
      cursor: { connected: true },
    },
    customBots: [],
  });
  assert.equal(cursorCards.find((card) => card.focus === "cursor:cursor-models")?.inputTokens, 40);
  // "in" is fresh input; cache reads are named apart. This row once read
  // "120k in", which is the whole replayed prompt, beside a total that left
  // the cache out — the two could never be reconciled by eye.
  assert.equal(formatIoLine({ inputTokens: 6, outputTokens: 2500, cacheReadTokens: 120_000 }), "6 in · 120k cached · 2.5k out");
  assert.equal(formatIoLine({ inputTokens: 349, outputTokens: 7168 }), "349 in · 7.2k out");
  assert.equal(modelName("custom", "hf:moonshotai/Kimi-K3"), "Kimi K3");
  const mini = byModel(
    [
      {
        id: "c",
        at: 1,
        provider: "custom",
        customBotId: "bot_minimax",
        model: "MiniMax-M3",
        inputTokens: 20,
        outputTokens: 4,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    ],
    [
      {
        id: "bot_minimax",
        name: "MiniMax",
        color: "#30d158",
        baseUrl: "https://example.com",
        model: "MiniMax-M3",
        apiKey: "k",
        api: "anthropic-messages",
        contextWindow: 200_000,
        createdAt: 1,
      },
    ],
  );
  assert.equal(mini[0].provider, "custom");
  assert.equal(mini[0].color, "#30d158");
  assert.match(css, /\.fuel-ring/);
  assert.match(css, /\.usage-brains/);
  assert.match(css, /--stretch-cols: 7/);
  assert.match(css, /repeat\(var\(--stretch-cols\), minmax\(0, 1fr\)\)/);
  assert.match(css, /aspect-ratio: 1/);
  assert.match(
    css,
    /\.usage-dots\.week \.usage-dot \{[\s\S]*max-width: calc\(var\(--space-32\) \* 2\)[\s\S]*aspect-ratio: 1[\s\S]*border-radius: 50%/,
  );
  assert.match(pane, /--stretch-cols/);
  assert.match(pane, /startViewTransition/);
  assert.match(pane, /view\.startViewTransition\(apply\)/);
  assert.doesNotMatch(pane, /const startViewTransition =/);
  assert.match(pane, /setSwap\("in"\)/);
  assert.match(css, /view-transition-name: usage-stretch/);
  assert.match(css, /@keyframes stretch-cell-in/);
  assert.doesNotMatch(css, /--stretch-dot: 12px/);
  assert.doesNotMatch(css, /\.usage-dots \{[\s\S]*width: max-content/);
  assert.match(css, /\.usage-tip \{[\s\S]*position: fixed/);
  assert.match(pane, /window\.innerWidth/);
  assert.match(pane, /deskUsageCards/);
  assert.match(pane, /visibleUsageEvents/);
  assert.match(pane, /dense/);
});

test("Profile horse fills with colors of bots you have used", () => {
  const native = profileHorseInks([], normalizeSettings({}));
  assert.deepEqual(
    native.map((ink) => ink.color),
    [...HORSE_NATIVE_INKS],
  );
  assert.equal(profileHorseTip(native).title, "Your Workhorse");
  assert.match(profileHorseTip(native).blurb, /usage colors the mark/);
  assert.deepEqual(profileHorseTip(native).parts, []);
  assert.equal(profileHorseTip([]).title, "Your Workhorse");

  const painted = normalizeSettings({
    llms: {
      grok: { connected: true, color: "#ff9f0a" },
      claude: { connected: true, color: "#c96442" },
    },
    customBots: [
      {
        id: "bot_minimax",
        name: "MiniMax",
        color: "#30d158",
        baseUrl: "https://example.com",
        model: "MiniMax-M3",
        apiKey: "k",
        api: "anthropic-messages",
        contextWindow: 200_000,
        createdAt: 1,
      },
    ],
  });
  const inks = profileHorseInks(
    [
      {
        id: "u1",
        at: 1,
        provider: "grok",
        model: "grok-4.6",
        inputTokens: 80,
        outputTokens: 20,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      {
        id: "u2",
        at: 2,
        provider: "custom",
        customBotId: "bot_minimax",
        model: "MiniMax-M3",
        inputTokens: 10,
        outputTokens: 2,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      {
        id: "u3",
        at: 3,
        provider: "cursor",
        model: "composer-2.5",
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    ],
    painted,
  );
  assert.deepEqual(
    inks.map((ink) => ({ label: ink.label, color: ink.color })),
    [
      { label: "Grok", color: "#ff9f0a" },
      { label: "MiniMax", color: "#30d158" },
    ],
  );
  assert.equal(inks[0].share, 100 / 112);
  assert.equal(inks[1].share, 12 / 112);
  const grokMiniBlobs = profileHorseBlobs(inks);
  assert.equal(grokMiniBlobs.length, HORSE_BLOB_COUNT);
  const grokMiniColors = new Set(grokMiniBlobs.map((blob) => blob.color));
  assert.equal(grokMiniColors.has("#ff9f0a"), true);
  assert.equal(grokMiniColors.has("#30d158"), true);
  assert.ok(grokMiniBlobs.filter((blob) => blob.color === "#ff9f0a").length > grokMiniBlobs.filter((blob) => blob.color === "#30d158").length);
  assert.ok(new Set(grokMiniBlobs.slice(0, 8).map((blob) => blob.color)).size > 1);
  assert.ok(new Set(grokMiniBlobs.map((blob) => Math.round(blob.left))).size > 12);
  assert.ok(new Set(grokMiniBlobs.map((blob) => blob.size)).size > 6);
  assert.ok(grokMiniBlobs.every((blob) => Math.abs(blob.driftX) >= 5 && Math.abs(blob.driftX) <= 9));
  assert.ok(grokMiniBlobs.every((blob) => blob.size <= 22));
  assert.equal(profileHorseTip(inks).title, "Your Workhorse");
  assert.match(profileHorseTip(inks).blurb, /bots you have called/);
  assert.deepEqual(
    profileHorseTip(inks).parts.map((part) => part.label),
    ["Grok", "MiniMax"],
  );

  const unpainted = profileHorseInks(
    [
      {
        id: "u4",
        at: 4,
        provider: "claude",
        model: "claude-opus",
        inputTokens: 5,
        outputTokens: 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    ],
    painted,
  );
  assert.equal(unpainted[0].color, "#c96442");
  assert.equal(unpainted[0].share, 1);

  const pale = profileHorseInks(
    [
      {
        id: "u5",
        at: 5,
        provider: "grok",
        model: "grok-4.6",
        inputTokens: 3_300_000,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      {
        id: "u6",
        at: 6,
        provider: "custom",
        customBotId: "bot_minimax",
        model: "MiniMax-M3",
        inputTokens: 4_100_000,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      {
        id: "u7",
        at: 7,
        provider: "codex",
        model: "gpt-5",
        inputTokens: 95_000,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      {
        id: "u8",
        at: 8,
        provider: "cursor",
        model: "composer-2.5",
        inputTokens: 1_500,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    ],
    normalizeSettings({
      llms: { grok: { connected: true, color: "#f5f5f7" } },
      customBots: painted.customBots,
    }),
  );
  assert.equal(pale.find((ink) => ink.label === "Grok")?.color, "#f5f5f7");
  assert.equal(pale.find((ink) => ink.label === "MiniMax")?.color, "#30d158");
  const visual = profileHorseVisualInks(pale);
  assert.deepEqual(
    visual.map((ink) => ink.label),
    ["MiniMax", "Grok", "Codex"],
  );
  assert.ok(visual[0].share > 0.5);
  assert.equal(visual[0].color, "#30d158");
  const paleBlobs = profileHorseBlobs(visual);
  assert.equal(paleBlobs.length, HORSE_BLOB_COUNT);
  assert.ok(
    paleBlobs.filter((blob) => blob.color === "#30d158").length >
      paleBlobs.filter((blob) => blob.color === "#f5f5f7").length,
  );
  assert.ok(new Set(paleBlobs.slice(0, 8).map((blob) => blob.color)).size > 1);
  assert.equal(profileHorseTip(pale).parts.length, 4);

  const desk = profileHorseInks(
    [
      {
        id: "u9",
        at: 9,
        provider: "grok",
        model: "grok-4.6",
        inputTokens: 3_300_000,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    ],
    normalizeSettings({ llms: { grok: { connected: true } } }),
  );
  assert.equal(desk[0].color, "var(--grok)");

  const css = deskCss();
  const settings = readFileSync(path.join(ROOT, "src", "ui", "Settings.tsx"), "utf8");
  const horse = readFileSync(path.join(ROOT, "src", "ui", "ProfileHorse.tsx"), "utf8");
  assert.match(settings, /ProfileHorse/);
  assert.match(settings, /section === "profile"/);
  assert.match(horse, /go7-workhorse-transparent/);
  assert.match(horse, /profileHorseInks/);
  assert.match(horse, /profileHorseBlobs/);
  assert.match(horse, /profileHorseVisualInks/);
  assert.match(horse, /profile-horse-blob/);
  assert.match(horse, /--drift-x/);
  assert.match(horse, /Your Workhorse/);
  assert.match(horse, /profile-horse-tip/);
  assert.match(horse, /profile-horse-wrap/);
  assert.doesNotMatch(horse, /profile-horse-still/);
  assert.doesNotMatch(horse, /profileHorseWash/);
  assert.doesNotMatch(horse, /profileHorseMix/);
  assert.doesNotMatch(horse, /profileHorseBubbleSize/);
  assert.doesNotMatch(css, /plus-lighter/);
  assert.doesNotMatch(css, /soft-light/);
  assert.match(css, /@keyframes horse-drift/);
  assert.match(css, /--drift-x/);
  assert.match(css, /\.profile-horse/);
  assert.match(css, /\.profile-horse-wrap:hover/);
  assert.match(css, /mask-mode: alpha/);
});

test("Usage rings include every desk LLM even with no spend", () => {
  const cards = deskUsageCards(
    [
      {
        id: "u1",
        at: 1,
        provider: "grok",
        model: "grok-4.6",
        inputTokens: 10,
        outputTokens: 2,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    ],
    {
      llms: {
        grok: { connected: true },
        claude: { connected: true },
        codex: { connected: true },
      },
      customBots: [
        {
          id: "bot_mini",
          name: "MiniMax",
          color: "#30d158",
          baseUrl: "https://api.minimax.io/anthropic",
          model: "MiniMax-M3",
          apiKey: "sk",
          api: "anthropic-messages",
          contextWindow: 1_000_000,
          createdAt: 1,
        },
      ],
    },
  );
  assert.deepEqual(
    cards.map((card) => card.label),
    ["Grok", "Codex", "Claude", "MiniMax"],
  );
  assert.equal(cards.find((card) => card.label === "Claude")?.totalTokens, 0);
  assert.equal(cards.find((card) => card.label === "MiniMax")?.color, "#30d158");
  const claudeCard = {
    key: "claude",
    focus: "claude" as const,
    label: "Claude",
    provider: "claude" as const,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: 0,
    costUsd: 0,
    costKnown: false,
    events: 0,
  };
  const claude = leftoverForCard(claudeCard, {
    claude: { usedPercent: 7, leftPercent: 93, period: "weekly", prepaidBalance: 0, products: [{ product: "weekly_all", label: "All models", usagePercent: 7 }] },
  });
  assert.equal(planRingView(claudeCard, {
    claude: { usedPercent: 7, leftPercent: 93, period: "weekly", prepaidBalance: 0, products: [{ product: "weekly_all", label: "All models", usagePercent: 7 }] },
  })?.label, "93%");
  assert.equal(leftoverForCard({ focus: "cursor:cursor-models", provider: "cursor", key: "cursor:cursor-models" }, {}), undefined);
  const mini = leftoverForCard(cards.find((card) => card.label === "MiniMax")!, {
    custom: {
      bot_mini: { usedPercent: 0, leftPercent: 100, period: "weekly", prepaidBalance: 0, products: [] },
    },
  });
  assert.equal(claude?.leftPercent, 93);
  assert.equal(mini?.leftPercent, 100);
  assert.match(leftoverMissingCopy({ hasKey: false, fetchKnown: false, canLoad: true, planName: "Kimi K3" }), /isn't stored/);
  assert.match(leftoverMissingCopy({ hasKey: true, fetchKnown: true, canLoad: true, planName: "Kimi K3" }), /Couldn't read weekly leftover/);
  assert.equal(
    vendorUsedPercent(cards.find((card) => card.label === "Grok")!, {
      grok: { usedPercent: 60, leftPercent: 40, period: "weekly", prepaidBalance: 0, products: [] },
    }),
    60,
  );
  assert.equal(
    vendorTidePercent(cards.find((card) => card.label === "Codex")!, {
      codex: { usedPercent: 1, leftPercent: 99, period: "weekly", prepaidBalance: 0, products: [] },
    }),
    99,
  );
  assert.equal(tideNeedsDarkInk("var(--grok)", "grok", "dark"), true);
  assert.equal(tideNeedsDarkInk("var(--grok)", "grok", "light"), false);
  assert.equal(tideNeedsDarkInk("var(--grok)", "grok", "workhorse"), true);
  assert.equal(tideNeedsDarkInk("#f5f5f7", "custom", "dark"), true);
  assert.equal(tideNeedsDarkInk("#0f9d73", "codex", "dark"), false);
  const claudePlan = {
    usedPercent: 7,
    leftPercent: 93,
    period: "weekly" as const,
    prepaidBalance: 0,
    products: [
      { product: "session", label: "Current session", usagePercent: 23 },
      { product: "weekly_all", label: "All models", usagePercent: 7 },
      { product: "weekly_scoped", label: "Fable", usagePercent: 12 },
    ],
  };
  assert.deepEqual(
    claudeWindowTabs(claudePlan).map((item) => item.label),
    ["Session", "Weekly", "Fable"],
  );
  assert.equal(pickClaudeWindow(claudePlan, "session")?.usagePercent, 23);
  assert.equal(pickClaudeWindow(claudePlan, "weekly_scoped")?.label, "Fable");
  assert.equal(
    planRingView(claudeCard, { claude: claudePlan }, "session")?.label,
    "77%",
  );
  assert.equal(
    planRingView(claudeCard, { claude: claudePlan })?.label,
    "93%",
  );
  assert.equal(
    planRingView(cards.find((card) => card.label === "MiniMax")!, {
      custom: {
        bot_mini: { usedPercent: 0, leftPercent: 100, period: "weekly", prepaidBalance: 0, products: [] },
      },
    })?.label,
    "100%",
  );
  const miniWindows = {
    usedPercent: 0,
    leftPercent: 100,
    period: "weekly" as const,
    prepaidBalance: 0,
    products: [
      { product: "session", label: "5h", usagePercent: 17 },
      { product: "weekly", label: "Weekly", usagePercent: 0, unlimited: true },
    ],
  };
  // Leftover, like the ring: 17% of the burst spent is 83% of it left.
  assert.equal(planWindowChip(miniWindows), "5h: 83% · Weekly: ∞");
  assert.equal(weeklyPlanLeftover(miniWindows), undefined);
  assert.equal(pickPlanWindow(miniWindows, undefined, "custom")?.label, "5h");
  // The ring is the allowance, and this one has no cap. It used to show the
  // 5h burst instead — 83% — which is a rate limit wearing the allowance's
  // clothes. The burst is still on the card, in the chip above.
  assert.equal(
    planRingView(cards.find((card) => card.label === "MiniMax")!, { custom: { bot_mini: miniWindows } })?.label,
    "∞",
  );
  assert.equal(
    planRingView(cards.find((card) => card.label === "MiniMax")!, { custom: { bot_mini: miniWindows } }, "weekly")
      ?.label,
    "∞",
  );
  assert.match(formatPlanReset("2026-08-20T05:59:59Z", Date.parse("2026-08-13T16:00:00Z")), /Resets/);
  assert.equal(formatPlanObservation("2026-08-13T15:52:00Z", Date.parse("2026-08-13T16:00:00Z")), "Updated 8m ago");
  assert.equal(formatPlanObservation("2026-08-13T08:00:00Z", Date.parse("2026-08-13T16:00:00Z")), "Updated 8h ago");
  assert.deepEqual(
    deskUsageCards([], {
      llms: {
        grok: { connected: false },
        claude: { connected: false },
        codex: { connected: true },
      },
      customBots: [],
    }).map((card) => card.label),
    ["Codex"],
  );
});

test("custom MiniMax In/Out tracks on the bot card, not Grok", () => {
  assert.equal(usageProviderForSession({ provider: "custom" }), "custom");
  assert.equal(usageProviderForSession({ provider: "claude" }), "claude");
  assert.equal(usageProviderForSession({ provider: "codex" }), "codex");
  assert.equal(usageProviderForSession({ provider: "grok" }), "grok");
  assert.equal(usageProviderForSession({ provider: "cursor" }), "cursor");
  assert.equal(usageProviderForSession(undefined), "grok");
  assert.equal(usageProviderForSession(undefined, "cursor"), "cursor");

  const bot = {
    id: "bot_mini",
    name: "MiniMax",
    color: "#30d158",
    baseUrl: "https://api.minimax.io/anthropic",
    model: "MiniMax-M3",
    apiKey: "sk",
    api: "anthropic-messages" as const,
    contextWindow: 1_000_000,
    createdAt: 1,
  };
  const mistagged = {
    id: "u-mini-wrong",
    at: 2,
    provider: "grok" as const,
    model: "MiniMax-M3",
    sessionId: "sess_mini",
    inputTokens: 1252,
    outputTokens: 213,
    cacheReadTokens: 114,
    cacheWriteTokens: 0,
  };
  assert.equal(customBotUsageEvents([mistagged], bot).length, 0);

  const tagged = { ...mistagged, provider: "custom" as const, customBotId: "bot_mini" };
  const matched = customBotUsageEvents([tagged], bot);
  assert.equal(matched.length, 1);
  assert.equal(matched[0].inputTokens, 1252);
  assert.equal(matched[0].outputTokens, 213);
  assert.equal(customBotUsageEvents([tagged], { ...bot, id: "bot_other", name: "MiniMax 2" }).length, 0);

  const repaired = rehomeCustomUsage(
    [mistagged],
    [bot],
    [{ id: "sess_mini", provider: "custom", customBotId: "bot_mini", model: "MiniMax-M3" }],
  );
  assert.equal(repaired[0].provider, "custom");
  assert.equal(repaired[0].customBotId, "bot_mini");

  const cards = deskUsageCards(repaired, {
    llms: {
      grok: { connected: true },
      claude: { connected: false },
      codex: { connected: false },
    },
    customBots: [bot],
  });
  assert.equal(cards.find((card) => card.label === "MiniMax")?.inputTokens, 1252);
  assert.equal(cards.find((card) => card.label === "MiniMax")?.outputTokens, 213);
  assert.equal(cards.find((card) => card.label === "Grok")?.inputTokens, 0);

  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  // The ingest asks which bot the report belongs to before it asks which
  // session it arrived under; a worker's report lands under its
  // orchestrator's session, so the session alone filed Kimi as Cursor.
  assert.match(store, /usageHomeForReport\(event, owner/);
  assert.match(store, /customBotId: home\.customBotId/);
  assert.match(store, /rehomeCustomUsage/);
  assert.doesNotMatch(store, /provider: owner\?\.provider === "codex" \? "codex" : "grok"/);
});

test("transcript groups tools and thoughts above the final reply", () => {
  assert.equal(formatWorked(900), "1s");
  assert.equal(formatWorked(12_000), "12s");
  assert.equal(formatWorked(75_000), "1m 15s");
  assert.equal(resolveWorkedMs(1_000, 14_000, [2_000, 20_000]), 14_000);
  assert.equal(resolveWorkedMs(1_000, undefined, [2_000, 20_000]), 19_000);
  assert.equal(resolveWorkedMs(1_000, undefined, [1_000]), undefined);

  const readGoal: ChatMessage = {
    id: "t1",
    role: "system",
    kind: "tool",
    toolCallId: "1",
    text: "Read · running — GOAL.md",
    toolStatus: "running",
    createdAt: 3,
  };
  const grepDone: ChatMessage = {
    id: "t2",
    role: "system",
    kind: "tool",
    toolCallId: "2",
    text: "Grep · completed",
    toolStatus: "completed",
    createdAt: 4,
  };
  const readDone: ChatMessage = { ...readGoal, text: "Read · completed — GOAL.md", toolStatus: "completed" };
  assert.equal(namedWorkSummary([readGoal], { live: true }), "Read GOAL.md");
  assert.equal(namedWorkSummary([grepDone, readGoal], { live: true }), "Read GOAL.md");
  assert.equal(namedWorkSummary([readDone, grepDone]), "Read · Grep");
  assert.equal(namedWorkSummary([], { live: true }), "Thinking");
  assert.equal(namedWorkSummary([], { live: true, allowThinking: false }), "");
  assert.equal(
    namedWorkSummary(
      ["Read", "Grep", "Edit", "Write", "Glob"].map((title, index) => ({
        id: `t${index}`,
        role: "system" as const,
        kind: "tool" as const,
        toolCallId: String(index),
        text: `${title} · completed`,
        toolStatus: "completed",
        createdAt: index,
      })),
    ),
    "Read · Grep · Edit · 2 more",
  );
  const genericTool: ChatMessage = {
    id: "tg",
    role: "system",
    kind: "tool",
    toolCallId: "g",
    text: "tool · completed",
    toolStatus: "completed",
    createdAt: 5,
  };
  const genericLive: ChatMessage = { ...genericTool, text: "tool · running", toolStatus: "running" };
  assert.equal(namedWorkSummary([genericTool]), "");
  assert.equal(namedWorkSummary([genericTool], { live: true }), "Thinking");
  assert.equal(namedWorkSummary([genericLive], { live: true }), "Thinking");
  assert.equal(namedWorkSummary([readDone, genericTool]), "Read");
  assert.equal(namedCrewSummary([{ name: "Hazel" }]), "Hazel");
  assert.equal(
    namedCrewSummary([
      { name: "Hazel" },
      { name: "Piper" },
      { name: "Dexter" },
      { name: "Otis" },
      { name: "Marlow" },
    ]),
    "Hazel · Piper · Dexter · 2 more",
  );
  assert.equal(
    namedCrewSummary(
      [
        { name: "Hazel", live: false },
        { name: "Piper", live: true },
      ],
      { live: true },
    ),
    "Piper · Hazel",
  );
  assert.equal(namedCrewSummary([]), "");
  assert.equal(namedCrewSummary([{ name: " " }, { name: "tool" }]), "");
  assert.equal(
    closedWorkSummary({ label: "Worked 38s", tools: "Read · Grep", crew: "Hazel · Piper" }),
    "Worked 38s · Hazel · Piper",
  );
  assert.equal(
    closedWorkSummary({ label: "Worked 19s", talking: "Asking Test", tools: "Read" }),
    "Worked 19s · Asking Test · Read",
  );
  assert.equal(workPopState({ live: true, failed: true }), "working");
  assert.equal(workPopState({ live: false, failed: true }), "failed");
  assert.equal(workPopState({ live: false, failed: false }), "done");
  assert.equal(crewNamesFromTitles(["Hazel · Replace shop", "Piper · Pin labels"]), "Hazel · Piper");
  assert.equal(crewNamesFromTitles(["Language pass player copy"]), "");
  assert.equal(crewNamesFromTitles(["Milo · Language pass player copy"]), "Milo");
  assert.equal(crewNamesFromTitles(["Language pass player copy", "Hazel · Replace shop"]), "Hazel");

  const messages: ChatMessage[] = [
    { id: "u", role: "user", text: "hi", createdAt: 1 },
    { id: "a", role: "assistant", text: "Done.", thought: "Checking the process tree.", createdAt: 2, workedMs: 14000 },
    { id: "t1", role: "system", kind: "tool", toolCallId: "1", text: "Read · completed — guide.md", createdAt: 3 },
    { id: "t2", role: "system", kind: "tool", toolCallId: "2", text: "List · completed", createdAt: 4 },
  ];
  const blocks = groupTranscript(messages);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].type, "user");
  assert.equal(blocks[1].type, "reply");
  if (blocks[1].type !== "reply") throw new Error("expected reply");
  assert.equal(blocks[1].assistant.text, "Done.");
  assert.equal(blocks[1].tools.length, 2);
  assert.equal(lastReplyIndex(blocks), 1);
  assert.equal(
    lastReplyIndex(
      groupTranscript([
        ...messages,
        { id: "u2", role: "user", text: "again", createdAt: 5 },
        { id: "a2", role: "assistant", text: "", createdAt: 6 },
        { id: "t3", role: "system", kind: "tool", toolCallId: "3", text: "Read · completed", createdAt: 7 },
      ]),
    ),
    3,
  );

  const huge = extractToolEvent({
    sessionUpdate: "tool_call",
    toolCallId: "x",
    title: "Get-CimInstance Win32_Process -Filter \"Name = 'grok.exe'\" | Select-Object CommandLine",
    status: "completed",
  });
  assert.equal(huge?.title, "Get-CimInstance");

  const asked = extractToolEvent({
    sessionUpdate: "tool_call",
    toolCallId: "ask_1",
    title: "workhorse_workhorse_ask_chat",
    status: "updated",
    rawInput: { chat: "Test", message: "Can you ping Terra?" },
  });
  assert.equal(asked?.title, "Asking Test");
  assert.equal(asked?.detail, "Test");

  const pane = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  const popout = readFileSync(path.join(ROOT, "src", "ui", "WorkPopout.tsx"), "utf8");
  assert.match(pane, /WorkPopout/);
  assert.match(pane, /say final/);
  assert.match(pane, /streaming/);
  assert.doesNotMatch(pane, /stream-caret/);
  assert.doesNotMatch(pane, /draft=\{live \? body/);
  assert.match(popout, /thought-live/);
  assert.doesNotMatch(pane, /className="thinking"/);
  assert.doesNotMatch(pane, /live-pill" aria-live/);
  assert.match(popout, /working ·|Still working|subagent-preview/);
  assert.match(popout, /subagent-model/);
  assert.match(popout, /subagent-scope/);
  assert.match(popout, /planStep\.title/);
  assert.match(popout, /data-kind="thought"/);
  assert.match(popout, /data-kind="tool"/);
  assert.match(popout, /work-step/);
  assert.match(popout, /groupWorkRows/);
  assert.match(popout, /isActiveWorkRow/);
  assert.match(popout, /reveal=\{active\}/);
  assert.match(popout, /smooth=\{review\}/);
  assert.match(popout, /openDelay=\{review \|\| !active \? 0 : 200\}/);
  assert.match(popout, /ms=\{smooth \? 480 : 160\}/);
  assert.doesNotMatch(popout, /instant=\{review\}/);
  assert.doesNotMatch(popout, /animation: "none"/);
  assert.doesNotMatch(popout, /480 \+ rowIndex \* 560/);
  assert.doesNotMatch(popout, /rowIndex \* 140/);
  assert.match(popout, /useRevealOpen/);
  assert.match(popout, /fold\.current\.open = true/);
  assert.match(popout, /className="work-pop"/);
  assert.match(popout, /open=\{bodyOpen\}/);
  assert.doesNotMatch(popout, /<details className="work-pop" open=\{live\}>/);
  assert.match(popout, /bodyOpen && hasInner/);
  assert.match(popout, /useRevealOpen\(reveal, openDelay, choiceKey, search\)/);
  assert.match(popout, /namedCrewSummary\(crewWorkers/);
  assert.match(popout, /closedWorkSummary/);
  assert.doesNotMatch(popout, /1 \? "subagent" : "subagents"/);
  assert.doesNotMatch(popout, /1 \? "tool" : "tools"/);
  assert.match(
    readFileSync(path.join(ROOT, "docs", "FEATURES.md"), "utf8"),
    /Working · 19s/,
  );
  assert.match(
    readFileSync(path.join(ROOT, "docs", "FEATURES.md"), "utf8"),
    /Worked for 38s · Hazel · Piper/,
  );
  assert.match(popout, /packWorkRows/);
  assert.match(popout, /earlierWorkLabel/);
  assert.match(popout, /data-kind="earlier"/);
  assert.match(popout, /count === 1/);
  assert.match(popout, /toolGroupLabel/);
  assert.match(popout, /peer-work/);
  assert.match(popout, /talkingToSummary/);
  assert.match(popout, /spawn_agent/);
  assert.match(popout, /info\?\.kind === "ask" \|\| info\?\.kind === "call"/);
  assert.match(popout, /Other chats/);
  assert.doesNotMatch(popout, /Copy work/);
  assert.match(popout, /unsquashSentences\(text\)/);
  assert.doesNotMatch(pane, /displayWorkSteps\(block, \{ live \}\)/);
  assert.match(popout, /bodyOpen && hasInner \? displayWorkSteps\(block, \{ live, peeled \}\)/);
  assert.match(pane, /transcriptPaintStart/);
  assert.match(pane, /shownBlocks\.map/);
  assert.match(pane, /transcript-stack/);
  assert.match(pane, /useLayoutEffect/);
  assert.match(pane, /MediaPaintProvider/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8"), /observer\.observe\(content\)/);
  // A deferred openFor flag stayed false on Orchestrate chats: worker streams
  // kept cancelling the after-paint open, so the composer worked on an empty
  // thread. Group the live messages up front; first-paint windowing is enough.
  // Queued prompts stay off the transcript so they cannot split the live turn.
  assert.match(pane, /omitQueuedUserMessages\(session\.messages, session\.queue\)/);
  assert.match(pane, /transcriptGrouper\.current\.group\(transcriptMessages\)/);
  assert.doesNotMatch(pane, /transcriptOpen/);
  assert.doesNotMatch(pane, /setOpenFor/);
  assert.doesNotMatch(pane, /scheduleAfterPaint/);
  assert.doesNotMatch(pane, /startTransition/);
  assert.match(pane, /followLatestClass/);
  assert.doesNotMatch(pane, /CHAT_LOOKS/);
  assert.doesNotMatch(pane, /chat-look-/);
  const css = deskCss();
  assert.match(css, /\.turn-who \{[^}]*font-size:\s*var\(--text-15\)/);
  assert.match(css, /@keyframes work-open/);
  assert.match(css, /\.work-body \{[^}]*animation:\s*work-open/);
  assert.match(css, /\.work-fold\[open\] > \.work-fold-body/);
  assert.match(css, /\.thought \{[^}]*animation:\s*work-open/);
  assert.match(pane, /follow-latest/);
  assert.match(pane, /TRANSCRIPT_LEAD_PX/);
  assert.match(pane, /data-turn-id/);
  assert.match(pane, /shouldLoadEarlierWindow/);
  assert.match(pane, /TRANSCRIPT_LOOKAHEAD/);
  assert.match(pane, /TRANSCRIPT_PAINT_CHUNK/);
  assert.doesNotMatch(pane, /viewLock/);
  assert.doesNotMatch(pane, /holdViewport/);
  assert.doesNotMatch(pane, /wantEarlier/);
  assert.doesNotMatch(pane, /startTranscriptFill/);
  assert.doesNotMatch(pane, /startTransition\(\(\) => setPaint/);
  assert.doesNotMatch(pane, /Load earlier turns/);
  assert.doesNotMatch(pane, /block\.subagents\.length \? store\.sessions/);
  assert.doesNotMatch(pane, /requestIdleCallback/);
  assert.doesNotMatch(pane, /requestAnimationFrame\(tick\)/);
  assert.match(deskCss(), /\.transcript-stack/);
  assert.match(deskCss(), /justify-content: flex-end/);
  assert.equal(TRANSCRIPT_FIRST_PAINT, 10);
  assert.equal(TRANSCRIPT_PAINT_CHUNK, 10);
  assert.equal(TRANSCRIPT_LOOKAHEAD, 5);
  assert.equal(TRANSCRIPT_LEAD_PX, 800);
  assert.equal(transcriptPaintStart(10), 0);
  assert.equal(transcriptPaintStart(26), 16);
  assert.equal(nextTranscriptPaintStart(22), 12);
  assert.equal(nextTranscriptPaintStart(1), 0);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8"), /isDeskNotice/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8"), /LINEUP_FINISHED_NOTICE/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8"), /crew-done/);
  assert.match(deskCss(), /\.crew-done-card/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8"), /peelPlanningPreamble\(assistantText, live\)/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8"), /unsquashSentences\(peeled\.body\)/);
  assert.doesNotMatch(
    readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8"),
    /peeled\.body \|\| \(!live \? assistantText/,
  );
  assert.doesNotMatch(
    readFileSync(path.join(ROOT, "electron", "grok-agent.ts"), "utf8"),
    /fromResult \|\| thoughts/,
  );
  assert.match(pane, /peer-live/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "ChatRow.tsx"), "utf8"), /peer-link/);
  assert.match(deskCss(), /\.peer-work/);
  assert.equal(toolIsFinished("completed"), true);
  assert.equal(toolIsFinished("in_progress"), false);
  assert.match(pane, /lastReplyIndex/);
  assert.doesNotMatch(pane, /startedAt=\{Date\.now\(\)\}/);

  const intro = {
    id: "intro",
    role: "system" as const,
    text: "Grok · Grok 4.6 is live via the Grok Build CLI. This chat belongs to “Go7-Workhorse” and can see:\nC:\\\\proj",
    createdAt: 0,
  };
  assert.equal(isSessionIntro(intro), true);
  const withChild = groupTranscript([
    ...messages,
    {
      id: "sub",
      role: "system",
      kind: "subagent",
      text: "Codex · terra",
      subagentSessionId: "child_1",
      toolStatus: "running",
      createdAt: 8,
    },
  ]);
  assert.equal(withChild[1].type, "reply");
  if (withChild[1].type === "reply") {
    assert.equal(withChild[1].subagents.length, 1);
    assert.equal(withChild[1].subagents[0]?.subagentSessionId, "child_1");
  }
  const split = groupTranscript([
    { id: "u", role: "user", text: "call grok", createdAt: 1 },
    { id: "tool", role: "system", kind: "tool", text: "Call agent · working — Hi", createdAt: 2 },
    { id: "a1", role: "assistant", text: "Spawning now.", createdAt: 3, workedMs: 48000 },
    { id: "ok", role: "system", text: "Allowed Grok for this chat", createdAt: 4 },
    { id: "sub2", role: "system", kind: "subagent", text: "Grok", subagentSessionId: "g1", createdAt: 5 },
    { id: "a2", role: "assistant", text: "", createdAt: 6 },
  ]);
  assert.equal(split.filter((block) => block.type === "reply").length, 1);
  const synthesis = groupTranscript([
    { id: "u", role: "user", text: "call subagents", createdAt: 1 },
    { id: "a1", role: "assistant", text: "Started three slices.", createdAt: 2 },
    { id: "note", role: "system", text: "All workers finished.", createdAt: 3 },
    { id: "a2", role: "assistant", text: "HUD is in main_hud.gd.", createdAt: 4 },
  ]);
  assert.equal(synthesis.filter((block) => block.type === "reply").length, 2);
  assert.equal(
    synthesis.some((block) => block.type === "system" && block.message.text === "All workers finished."),
    true,
  );
  const replies = synthesis.filter((block) => block.type === "reply");
  if (replies[0]?.type === "reply") assert.equal(replies[0].assistant.text, "Started three slices.");
  if (replies[1]?.type === "reply") assert.equal(replies[1].assistant.text, "HUD is in main_hud.gd.");
  const twoAssistants = groupTranscript([
    { id: "u", role: "user", text: "go", createdAt: 1 },
    { id: "a1", role: "assistant", text: "Workers are running.", createdAt: 2 },
    { id: "a2", role: "assistant", text: "Here is the combined review.", createdAt: 3 },
  ]);
  assert.equal(twoAssistants.filter((block) => block.type === "reply").length, 2);
  const work = split.find((block) => block.type === "reply");
  if (work?.type === "reply") {
    assert.equal(work.assistant.text, "Spawning now.");
    assert.equal(work.tools.length, 2);
    assert.equal(work.subagents.length, 1);
    assert.equal(split.some((block) => block.type === "system"), false);
  }
  const deniedSplit = groupTranscript([
    { id: "u", role: "user", text: "call grok", createdAt: 1 },
    { id: "a1", role: "assistant", text: "I'll spawn Grok.", createdAt: 2 },
    { id: "d1", role: "system", text: "Denied: workhorsespawnagent — Grok will run inside this conversation.", createdAt: 3 },
    { id: "t2", role: "system", kind: "tool", text: "Request vendor · denied", toolStatus: "failed", createdAt: 4 },
  ]);
  assert.equal(deniedSplit.filter((block) => block.type === "reply").length, 1);
  assert.equal(deniedSplit.some((block) => block.type === "system"), false);
  if (deniedSplit[1]?.type === "reply") {
    assert.equal(deniedSplit[1].assistant.text, "I'll spawn Grok.");
    assert.ok(deniedSplit[1].tools.length >= 2);
  }
  assert.match(popout, /subagent-preview/);
  assert.match(popout, /subagent-open/);
  assert.match(popout, /subagents/);
  assert.match(popout, /onOpenThread/);
  assert.match(popout, /working · \$\{formatWorked/);
  assert.match(popout, /anyChildLive/);
  assert.match(popout, /deskInk/);
  assert.match(popout, /subagentTurns/);
  assert.match(popout, /subagent-thread-slot/);
  assert.match(popout, /aria-expanded=\{open\}/);
  const workCss = deskCss();
  assert.match(workCss, /\.subagent-open/);
  assert.match(workCss, /\.subagent-thread-slot\s*\{[^}]*grid-template-rows:\s*0fr/);
  assert.match(workCss, /\.subagent-preview\.open \.subagent-thread-slot\s*\{[^}]*grid-template-rows:\s*1fr/);
  assert.match(workCss, /prefers-reduced-motion: reduce[\s\S]*?\.subagent-thread-slot[\s\S]*?transition:\s*none/);
  const foldAt = workCss.indexOf(".work-fold > summary::before");
  const foldBlock = foldAt >= 0 ? workCss.slice(foldAt, foldAt + 280) : "";
  assert.match(foldBlock, /border-radius:\s*50%/);
  assert.doesNotMatch(foldBlock, /rotate\(-45deg\)/);
  assert.doesNotMatch(pane, /AgentThreadPane/);
  assert.doesNotMatch(pane, /has-thread/);
  assert.match(
    deskCss(),
    /\.crew-twist[\s\S]*z-index:\s*var\(--z-raised\)/,
  );
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "ContextMeter.tsx"), "utf8"), /session: sessionProp/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "UserTurn.tsx"), "utf8"), /readOnly/);

  const parent: Session = {
    id: "parent",
    projectId: null,
    provider: "custom",
    model: "MiniMax-M3",
    effort: "medium",
    title: "Can you contact Grok?",
    mode: "always-approve",
    sandbox: "off",
    status: "running",
    contextUsed: 0,
    messages: [
      {
        id: "mark",
        role: "system",
        kind: "subagent",
        text: "Grok",
        fromTitle: "Grok",
        subagentSessionId: "child",
        toolStatus: "running",
        createdAt: 2,
      },
    ],
  };
  const stuckTools = [
    {
      id: "ask",
      role: "system" as const,
      kind: "tool" as const,
      text: "Asking WORKHORSE Live Health Check Reply · working — WORKHORSE Live Health Check Reply",
      toolStatus: "running",
      createdAt: 3,
    },
    {
      id: "list",
      role: "system" as const,
      kind: "tool" as const,
      text: "Listing chats · completed",
      toolStatus: "completed",
      createdAt: 2,
    },
  ];
  const failedAsk = failPeerAskMessages(stuckTools, {
    targetTitle: "WORKHORSE Live Health Check Reply",
    error: "Grok is over its day bank. Watch safety is on.",
  });
  assert.equal(failedAsk[0]?.toolStatus, "failed");
  assert.equal(failedAsk[1]?.toolStatus, "completed");
  const parentAfterFail = applyFailedPeerAsk(
    [
      {
        ...parent,
        messages: [...parent.messages, stuckTools[0]!],
      },
    ],
    {
      parentId: "parent",
      childId: "child",
      targetTitle: "Grok",
      error: "Grok agent failed: account unauthorized",
    },
  );
  assert.equal(parentAfterFail[0]?.messages.find((item) => item.kind === "subagent")?.toolStatus, "failed");
  assert.equal(parentAfterFail[0]?.messages.find((item) => item.kind === "tool")?.toolStatus, "failed");
  const closed = finishOpenToolMessages(
    [
      { id: "open", role: "system", kind: "tool", text: "Asking Grok · working — Grok", toolStatus: "running", createdAt: 1 },
      { id: "done", role: "system", kind: "tool", text: "Listing chats · completed", toolStatus: "completed", createdAt: 2 },
    ],
    "failed",
    "account failed",
  );
  assert.equal(closed[0]?.toolStatus, "failed");
  assert.match(closed[0]?.text ?? "", /failed/);
  assert.equal(closed[1]?.toolStatus, "completed");
  const overBank = interpretPeerAskHttp(400, { error: "Grok is over its day bank" });
  assert.equal(overBank.ok, false);
  assert.equal(overBank.retryable, false);
  assert.equal(interpretPeerAskHttp(200, { text: "hi" }).ok, true);
  const bridgeDown = interpretPeerAskHttp(500, { error: "bridge down" });
  assert.equal(bridgeDown.ok, false);
  assert.equal(bridgeDown.retryable, true);
  assert.equal(isRetryablePeerAskTransport(new Error("Grok is over its day bank")), false);
  assert.equal(isRetryablePeerAskTransport(new Error("fetch failed")), true);
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /applyFailedPeerAsk/);
  assert.match(store, /finishOpenToolMessages/);
  assert.match(readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8"), /interpretPeerAskHttp/);
  assert.match(readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8"), /isRetryablePeerAskTransport/);
  assert.equal(groupTranscript([intro, ...messages]).length, 2);
  const stripped = normalizeSession({
    id: "sess",
    provider: "grok",
    model: "grok-4.6",
    messages: [intro, messages[0]],
  });
  assert.equal(stripped?.messages.length, 1);
  assert.equal(stripped?.messages[0].id, "u");
  assert.doesNotMatch(store, /chatIntro/);
  assert.doesNotMatch(store, /is live via Grok Build/);
});

test("subagent pane groups child thought tools and usage like the usual chat", () => {
  const childMessages = [
    { id: "u1", role: "user" as const, kind: "peer" as const, fromTitle: "Orchestrator", text: "Scrape the HUD.", createdAt: 1 },
    { id: "th1", role: "assistant" as const, kind: "thought" as const, text: "I will list the scene files first.", createdAt: 2 },
    { id: "tl1", role: "system" as const, kind: "tool" as const, text: "Read · completed — scenes/ui/damagecam.tscn", toolStatus: "completed", createdAt: 3 },
    { id: "c1", role: "system" as const, kind: "compact" as const, text: "Kept HUD notes.", createdAt: 4 },
    { id: "a1", role: "assistant" as const, text: "The HUD script wires damage numbers to the bar.", createdAt: 5 },
  ];
  const blocks = groupTranscript(childMessages);
  const reply = blocks.find((block) => block.type === "reply");
  assert.ok(reply && reply.type === "reply");
  if (reply?.type !== "reply") return;
  assert.equal(reply.thoughts.length, 1);
  assert.equal(reply.tools.length, 1);
  assert.equal(reply.compacts.length, 1);
  assert.match(reply.assistant.text, /HUD script/);
  assert.equal(reply.thoughts[0]?.text.includes("scene files"), true);
  assert.match(reply.tools[0]?.text ?? "", /damagecam/);

  const parentCtx = estimateChatContext({
    contextUsed: 80_000,
    windowSize: 1_000_000,
    messages: [{ text: "parent only", kind: undefined }],
  });
  const childCtx = estimateChatContext({
    contextUsed: 22_000,
    windowSize: 1_000_000,
    messages: childMessages,
  });
  assert.equal(parentCtx.used, 80_000);
  assert.equal(childCtx.used, 22_000);
  assert.notEqual(childCtx.used, parentCtx.used);
  assert.ok((childCtx.messageCount ?? 0) > (parentCtx.messageCount ?? 0));

  const bot = {
    id: "bot_minimax",
    name: "MiniMax",
    model: "MiniMax-M3",
    color: "#3dff7a",
    enabled: true,
    baseUrl: "https://api.example",
    apiKey: "k",
    api: "openai-completions" as const,
    contextWindow: 1_000_000,
    createdAt: 1,
  };
  const who = brainCaption(
    { provider: "custom", model: "MiniMax-M3", customBotId: "bot_minimax" },
    [bot],
  );
  assert.equal(who.color, "#3dff7a");
  const noVendors = normalizeSettings({}).llms;
  const ink = deskInk(
    { provider: "custom", customBotId: "bot_minimax" },
    { customBots: [bot], llms: noVendors },
  );
  assert.equal(ink, "#3dff7a");
  assert.equal(
    deskLabel({ provider: "custom", customBotId: "bot_minimax" }, { customBots: [bot], llms: noVendors }),
    "MiniMax",
  );
  assert.notEqual(who.color, undefined);
});

test("shipped launch spec maps sandbox and plan without yolo", () => {
  const base = { model: "grok-4.6", effort: "medium" as const, cwd: ROOT, mode: "ask" as const };
  const off = buildGrokLaunchSpec(base);
  assert.ok(off.argv.includes("--no-leader"));
  assert.equal(off.argv[off.argv.indexOf("--sandbox") + 1], "off");
  assert.equal(off.argv[off.argv.indexOf("--permission-mode") + 1], "default");
  assert.ok(off.argv.indexOf("--sandbox") < off.argv.indexOf("agent"));
  assert.ok(!off.argv.includes("--rules"));
  assert.equal(off.sessionParams._meta?.rules, WORKHORSE_SESSION_RULES);
  assert.equal(off.sandbox, "off");
  assert.equal(off.initializeParams.clientCapabilities.sessionLoad, true);
  assert.equal(off.initializeParams.clientCapabilities.permissionPrompts, true);
  assert.equal("fs" in off.initializeParams.clientCapabilities, false);
  assert.equal("terminal" in off.initializeParams.clientCapabilities, false);
  assert.equal("edit" in off.initializeParams.clientCapabilities, false);
  assert.deepEqual(off.initializeParams.clientCapabilities, WORKHORSE_CLIENT_CAPABILITIES);

  for (const profile of ["workspace", "read-only", "strict"] as const) {
    const spec = buildGrokLaunchSpec({ ...base, sandbox: profile });
    assert.ok(spec.argv.includes("--no-leader"));
    assert.equal(spec.argv[spec.argv.indexOf("--sandbox") + 1], profile);
    assert.ok(spec.argv.indexOf("--sandbox") < spec.argv.indexOf("agent"));
    assert.equal(spec.sandbox, profile);
    if (profile === "read-only" || profile === "strict") {
      assert.equal(spec.argv[spec.argv.indexOf("--permission-mode") + 1], "dontAsk");
    }
  }
  const boxedYolo = buildGrokLaunchSpec({ ...base, mode: "always-approve", sandbox: "read-only" });
  assert.ok(!boxedYolo.argv.includes("--always-approve"));
  assert.equal(boxedYolo.argv[boxedYolo.argv.indexOf("--permission-mode") + 1], "dontAsk");

  const yolo = buildGrokLaunchSpec({ ...base, mode: "always-approve" });
  assert.ok(yolo.argv.includes("--always-approve"));
  assert.equal(yolo.sessionParams._meta?.yoloMode, true);
  assert.ok(!yolo.sessionParams._meta?.planMode);

  const edits = buildGrokLaunchSpec({ ...base, mode: "accept-edits" });
  assert.equal(edits.argv[edits.argv.indexOf("--permission-mode") + 1], "acceptEdits");
  assert.ok(edits.argv.includes("Edit"));
  assert.ok(!edits.sessionParams._meta?.autoMode);
  assert.ok(!edits.argv.includes("--always-approve"));
  assert.equal(
    permissionPolicyAnswer({ mode: "accept-edits", sandbox: "off", tool: "Edit", detail: "EDITS.txt", path: "EDITS.txt" }),
    "once",
  );
  assert.equal(
    permissionPolicyAnswer({ mode: "accept-edits", sandbox: "off", tool: "run command", detail: "powershell -c echo hi" }),
    null,
  );

  const plan = buildGrokLaunchSpec({ ...base, mode: "plan" });
  assert.equal(plan.sessionParams._meta?.planMode, true);
  assert.ok(!plan.sessionParams._meta?.yoloMode);
  assert.equal(plan.argv[plan.argv.indexOf("--permission-mode") + 1], "plan");
  assert.ok(plan.argv.indexOf("--permission-mode") < plan.argv.indexOf("agent"));
  assert.ok(!plan.argv.includes("--always-approve"));

  const mcp = buildGrokLaunchSpec({
    ...base,
    mcpServers: [{ name: "github", command: "npx", args: ["-y", "mcp-github"] }],
  });
  assert.deepEqual(mcp.sessionParams.mcpServers, [
    { type: "stdio", name: "github", command: "npx", args: ["-y", "mcp-github"], env: [] },
  ]);
  assert.deepEqual(mergeMcpServers([{ name: "a", command: "x", args: [] }], null), [
    { type: "stdio", name: "a", command: "x", args: [], env: [] },
  ]);
});

test("Grok Build CLI slash commands merge into the palette and lose to Workhorse names", () => {
  assert.ok(GROK_SHELL_COMMANDS.some((command) => command.name === "/imagine" && command.inputHint));
  assert.ok(GROK_SHELL_COMMANDS.some((command) => command.name === "/context"));
  assert.ok(GROK_SHELL_COMMANDS.some((command) => command.name === "/skills"));
  const merged = commandsForSession({ provider: "grok", grokCommands: [] });
  assert.ok(merged.some((command) => command.name === "/imagine"));
  assert.ok(merged.some((command) => command.name === "/compact" && command.run === "compact"));
  assert.equal(merged.filter((command) => command.name === "/usage").length, 1);
  assert.equal(merged.find((command) => command.name === "/usage")?.run, "usage");
  assert.equal(matchCommand("/imagine a sunset", GROK_SHELL_COMMANDS)?.run, "grok");
  assert.equal(matchCommand("/m grok-4.6")?.run, "model");
  assert.equal(matchCommand("/clear")?.run, "new");
  assert.ok(commandNeedsInput(GROK_SHELL_COMMANDS.find((command) => command.name === "/imagine")!, "/imagine"));
  assert.ok(!commandNeedsInput(GROK_SHELL_COMMANDS.find((command) => command.name === "/imagine")!, "/imagine a cat"));
  const asked = filterCommands("/imag", GROK_SHELL_COMMANDS);
  assert.ok(asked.some((command) => command.name === "/imagine"));
  const skill = extractAvailableCommands({
    sessionUpdate: "available_commands_update",
    availableCommands: [{ name: "commit", description: "Commit staged files", input: { hint: "message" } }],
  });
  assert.equal(skill?.[0]?.name, "/commit");
  assert.equal(skill?.[0]?.run, "grok");
  const classified = classifyAcpUpdate({
    sessionUpdate: "available_commands_update",
    availableCommands: [{ name: "commit", description: "Commit staged files" }],
  });
  assert.equal(classified.kind, "commands");
  assert.equal(mergeCommands(COMMANDS, GROK_SHELL_COMMANDS).find((command) => command.name === "/theme")?.run, "theme");
  assert.match(
    mergeCommands(COMMANDS, GROK_SHELL_COMMANDS).find((command) => command.name === "/theme")?.hint ?? "",
    /Workhorse/,
  );
});

test("Workhorse theme cycles and horse click restores light or dark", () => {
  assert.equal(isTheme("workhorse"), true);
  assert.equal(isTheme("sepia"), false);
  assert.equal(nextTheme("system"), "light");
  assert.equal(nextTheme("light"), "dark");
  assert.equal(nextTheme("dark"), "workhorse");
  assert.equal(nextTheme("workhorse"), "system");
  assert.equal(resolvedTheme("system", true), "dark");
  assert.equal(resolvedTheme("system", false), "light");
  assert.equal(resolvedTheme("workhorse"), "workhorse");
  assert.deepEqual(applyWorkhorseToggle("light"), { theme: "workhorse", themeReturn: "light" });
  assert.deepEqual(applyWorkhorseToggle("dark"), { theme: "workhorse", themeReturn: "dark" });
  assert.deepEqual(applyWorkhorseToggle("workhorse", "dark"), { theme: "dark" });
  assert.deepEqual(applyWorkhorseToggle("workhorse"), { theme: "system" });
  assert.deepEqual(
    SETTINGS_THEME_CHOICES.map((item) => item.id),
    ["system", "light", "dark"],
  );
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "Settings.tsx"), "utf8"), /SETTINGS_THEME_CHOICES/);
});

test("Workhorse /goal and pulled skills join the Codex slash palette", () => {
  assert.ok(COMMANDS.some((command) => command.name === "/goal" && command.run === "goal"));
  const palette = commandsForSession({ provider: "codex" }, [
    {
      name: "unity-ui-to-figma",
      description: "Preserve Unity UI in Figma",
      origin: "codex",
      dir: "C:\\\\codex\\\\skills\\\\unity-ui-to-figma",
      skillFile: "C:\\\\codex\\\\skills\\\\unity-ui-to-figma\\\\SKILL.md",
    },
  ]);
  assert.ok(palette.some((command) => command.name === "/goal" && command.run === "goal" && !command.source));
  assert.ok(palette.some((command) => command.name === "/unity-ui-to-figma" && command.run === "skill"));
  assert.equal(palette.find((command) => command.name === "/plan")?.run, "mode:plan");
  assert.match(invokeSkillPrompt(commandsFromSkills([{
    name: "unity-ui-to-figma",
    description: "Preserve Unity UI in Figma",
    origin: "codex",
    dir: "x",
    skillFile: "x",
  }])[0], "/unity-ui-to-figma export HUD"), /Use the installed skill "unity-ui-to-figma"/);
  assert.doesNotMatch(readFileSync(path.join(ROOT, "src", "ui", "SkillsPane.tsx"), "utf8"), />\s*Pull\s*</);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "skills-catalog.ts"), "utf8"), /\.codex., .plugins./);
  const storeSend = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(storeSend, /commandContinuesToVendor\(match\.run\)/);
  assert.match(storeSend, /prepareVendorSend\(/);
  assert.match(storeSend, /if \(!originalText\.startsWith\("\/"\)\)/);
  assert.match(storeSend, /withSkillDiscoveryHint\(vendorText, originalText, catalog\)/);
  assert.match(storeSend, /skillsForAutoLoad\(deskSkillsRef\.current, policy\)/);
  assert.match(storeSend, /nextGoalForSend\(/);
  assert.doesNotMatch(storeSend, /vendorText = goalVendorPrompt/);
  assert.doesNotMatch(storeSend, /hideUser = true/);
  assert.match(storeSend, /goal\?\.status === "paused"/);
  const extras = (provider: "codex" | "grok") =>
    commandsForSession({ provider }).filter((command) => command.source && command.source !== "workhorse");
  for (const line of ["/goal", "/goal ship the backlog", "/goal pause", "/goal resume", "/goal clear"]) {
    const codex = matchCommand(line, commandsForSession({ provider: "codex" }));
    const grok = matchCommand(line, commandsForSession({ provider: "grok" }));
    assert.equal(codex?.run, "goal", line);
    assert.equal(grok?.run, "grok", line);
    assert.equal(commandContinuesToVendor(codex?.run), false, line);
    assert.equal(commandContinuesToVendor(grok?.run), true, line);
  }
  assert.deepEqual(splitGoalCommand("/goal"), { name: "/goal", rest: "" });
  assert.deepEqual(splitGoalCommand("/goal ship the backlog"), { name: "/goal", rest: " ship the backlog" });
  assert.deepEqual(splitGoalCommand("/loop verify the release"), { name: "/loop", rest: " verify the release" });
  assert.equal(splitGoalCommand("/plan"), null);
  assert.equal(splitGoalCommand("please /goal later"), null);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "UserTurn.tsx"), "utf8"), /SlashText/);
  assert.match(deskCss(), /\.chat-command/);
  assert.match(readFileSync(path.join(ROOT, "src", "styles", "tokens.css"), "utf8"), /--command:/);
  assert.equal(matchCommand("/skills", extras("codex"))?.run, "vendor");
  assert.equal(matchCommand("/review", extras("codex"))?.run, "vendor");
  assert.equal(matchCommand("/skills", extras("grok"))?.run, "grok");
  assert.equal(commandContinuesToVendor("new"), false);
  assert.equal(commandContinuesToVendor("compact"), false);
});

test("Goal state set pause resume clear maps to display actions", () => {
  assert.equal(parseGoalInput("/new"), null);
  assert.equal(parseGoalInput("/goal does that goal act as a grok goal or a workhorse goal?"), null);
  assert.equal(parseGoalInput("/goal is this a grok goal"), null);
  assert.deepEqual(parseGoalInput("/goal"), { action: "view", objective: "" });
  assert.deepEqual(parseGoalInput("/goal pause"), { action: "pause", objective: "" });
  assert.deepEqual(parseGoalInput("/pause"), { action: "pause", objective: "" });
  assert.deepEqual(parseGoalInput("/goal resume"), { action: "resume", objective: "" });
  assert.deepEqual(parseGoalInput("/goal clear"), { action: "clear", objective: "" });
  assert.deepEqual(parseGoalInput("/loop ship and verify"), { action: "set", objective: "ship and verify" });
  assert.deepEqual(parseGoalInput("set a goal to ship the backlog"), { action: "set", objective: "ship the backlog" });
  assert.deepEqual(parseGoalInput("set a loop for verify every gate"), { action: "set", objective: "verify every gate" });
  assert.equal(goalHaltsVendor("/goal pause"), true);
  assert.equal(goalHaltsVendor("/pause"), true);
  assert.equal(goalHaltsVendor("/goal clear"), true);
  assert.equal(goalHaltsVendor("/goal stop"), true);
  assert.equal(goalHaltsVendor("/goal resume"), false);
  assert.equal(goalHaltsVendor("/goal ship the backlog"), false);
  const goalChat: Session = {
    id: "goal_live",
    projectId: null,
    provider: "grok",
    model: "grok-4.6",
    effort: "medium",
    title: "Goal chat",
    mode: "ask",
    sandbox: "off",
    status: "running",
    messages: [{ id: "u", role: "user", text: "start", createdAt: 1 }],
    contextUsed: 0,
  };
  const withGoalLine = appendUserMessage([goalChat], "goal_live", "/goal");
  assert.ok(withGoalLine[0]?.messages.some((message) => message.role === "user" && message.text === "/goal"));
  const queuedGoal = enqueuePrompt([goalChat], "goal_live", {
    text: "/goal ship the backlog",
    vendorText: goalVendorPrompt({ status: "active", objective: "ship the backlog" }, "set"),
  });
  assert.ok(!queuedGoal?.[0].messages.some((message) => message.text === "/goal ship the backlog"));
  assert.ok(queuedGoal?.[0].queue?.some((item) => item.text === "/goal ship the backlog"));
  assert.match(queuedGoal?.[0].queue?.[0]?.vendorText ?? "", /ongoing Workhorse goal/);
  assert.notEqual(queuedGoal?.[0].queue?.[0]?.hideUser, true);
  const set = applyGoalCommand(undefined, "/goal ship the 18 features in BACKLOG.md", 1);
  assert.equal(set?.status, "active");
  assert.equal(set?.objective, "ship the 18 features in BACKLOG.md");
  assert.equal(set?.mode, "goal");
  assert.equal(set?.roundCap, 8);
  assert.equal(set?.rounds, 0);
  const loop = applyGoalCommand(undefined, "set a loop to ship and certify the app", 1);
  assert.equal(loop?.mode, "loop");
  assert.equal(goalDisplay(loop)?.title, "Loop");
  const viewed = applyGoalCommand(set, "/goal");
  assert.deepEqual(viewed, set);
  const paused = applyGoalCommand(set, "/goal pause");
  assert.equal(paused?.status, "paused");
  assert.equal(paused?.objective, set?.objective);
  const resumed = applyGoalCommand(paused, "/goal resume");
  assert.equal(resumed?.status, "active");
  assert.equal(applyGoalCommand(resumed, "/goal clear"), undefined);
  assert.equal(applyGoalCommand(set, "/goal clear"), undefined);
  const activeView = goalDisplay(set);
  assert.equal(activeView?.title, "Goal");
  assert.deepEqual(activeView?.actions, ["pause", "clear"]);
  const pausedView = goalDisplay(paused);
  assert.equal(pausedView?.title, "Goal paused");
  assert.deepEqual(pausedView?.actions, ["resume", "clear"]);
  assert.equal(goalDisplay(undefined), null);
  assert.equal(goalCommandForAction("pause"), "/goal pause");
  assert.equal(goalCommandForAction("resume", "loop"), "/loop resume");
  assert.match(goalVendorPrompt(set!, "set"), /concrete progress/);
  assert.match(goalVendorPrompt(resumed!, "resume"), /Do not only acknowledge/);
  const persisted = normalizeSession({
    id: "goal_sess",
    projectId: null,
    provider: "codex",
    model: "gpt-5.4",
    effort: "medium",
    title: "Goal chat",
    mode: "ask",
    sandbox: "off",
    status: "idle",
    messages: [],
    contextUsed: 0,
    goal: { status: "paused", objective: "keep going", mode: "goal" },
  });
  assert.deepEqual(persisted?.goal, { status: "paused", objective: "keep going", mode: "goal" });
  const finishedDesk = normalizeSession({
    id: "goal_done",
    projectId: null,
    provider: "custom",
    model: "MiniMax-M3",
    effort: "high",
    title: "allocated",
    mode: "always-approve",
    sandbox: "off",
    status: "idle",
    messages: [],
    contextUsed: 0,
    goal: { status: "active", objective: "please allocate the Darkest Dungeon game, its a steam game" },
  });
  assert.equal(finishedDesk?.goal, undefined);
  assert.equal(
    goalDisplayForSession(finishedDesk),
    null,
  );
  const bar = readFileSync(path.join(ROOT, "src", "ui", "GoalBar.tsx"), "utf8");
  assert.match(bar, /goalDisplayForSession/);
  const grokIdleActive = {
    provider: "grok" as const,
    status: "idle" as const,
    goal: { status: "active" as const, objective: "prove native /goal" },
  };
  assert.equal(goalDisplayForSession(grokIdleActive), null);
  assert.ok(goalDisplayForSession({ ...grokIdleActive, status: "running" }));
  assert.equal(goalDisplayForSession({ ...grokIdleActive, goal: { status: "paused", objective: "prove native /goal" } })?.status, "paused");
  assert.equal(goalDisplayForSession({ provider: "custom", status: "idle", goal: { status: "active", objective: "desk" } }), null);
  assert.ok(goalDisplayForSession({ provider: "custom", status: "running", goal: { status: "active", objective: "desk" } }));
  assert.equal(grokGoalAfterTurnIdle("grok", { status: "active", objective: "prove native /goal" }), undefined);
  assert.deepEqual(grokGoalAfterTurnIdle("grok", { status: "paused", objective: "prove native /goal" }), {
    status: "paused",
    objective: "prove native /goal",
  });
  assert.equal(grokGoalAfterTurnIdle("custom", { status: "active", objective: "desk" }), undefined);
  assert.deepEqual(grokGoalAfterTurnIdle("custom", { status: "paused", objective: "desk" }), {
    status: "paused",
    objective: "desk",
  });
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /applyVendorTurnIdle/);
  assert.match(bar, /Pause/);
  assert.match(bar, /Resume/);
  assert.match(bar, /Clear/);
  assert.match(bar, /goalCommandForAction/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8"), /GoalBar/);
  assert.match(deskCss(), /\.goal-bar/);
  const haltStore = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(haltStore, /planHaltForward\(/);
  assert.match(haltStore, /prepareVendorSend\(/);
  assert.match(haltStore, /appendUserMessage\(/);
  const haltAt = haltStore.indexOf("planHaltForward(");
  const queueAt = haltStore.indexOf("shouldEnqueueInsteadOfLiveSend(");
  assert.ok(haltAt >= 0 && queueAt >= 0 && haltAt < queueAt, "pause must halt before a live turn can queue it");
  assert.match(haltStore, /haltPlan === "defer-until-cancelled-done"/);
  assert.match(haltStore, /afterGoalHalt: true/);
  assert.match(haltStore, /afterGoalHalt: options\?\.afterGoalHalt/);
  assert.match(haltStore, /steer: options\?\.steer/);
  assert.match(haltStore, /vendorTerminalAction\(/);
  assert.match(haltStore, /consume-halt-then-forward/);
  const consumeAt = haltStore.indexOf('terminal === "consume-halt-then-forward"');
  const consumeReturn = haltStore.indexOf("return;", consumeAt);
  const finalizeAfter = haltStore.indexOf("EMPTY_GROK_REPLY", consumeAt);
  assert.ok(consumeAt >= 0 && consumeReturn >= 0, "cancelled done must return from apply");
  assert.ok(finalizeAfter < 0 || consumeReturn < finalizeAfter, "cancelled done must return before EMPTY_GROK_REPLY can stamp the live assistant");
});

test("Grok chats send native /goal and skill slashes; desk wrap stays off Grok", () => {
  const grokPalette = commandsForSession({ provider: "grok" });
  const customPalette = commandsForSession({ provider: "custom" });
  const codexPalette = commandsForSession({ provider: "codex" });
  const grokGoal = grokPalette.find((command) => command.name === "/goal");
  assert.equal(grokGoal?.run, "grok");
  assert.equal(commandContinuesToVendor(grokGoal?.run), true);
  assert.match(grokGoal?.inputHint ?? "", /budget/);
  assert.equal(customPalette.find((command) => command.name === "/goal")?.run, "goal");
  assert.equal(codexPalette.find((command) => command.name === "/goal")?.run, "goal");
  assert.equal(commandContinuesToVendor("goal"), false);

  const grokPdfSkill = {
    name: "pdf",
    description: "Make PDFs",
    origin: "grok" as const,
    dir: "x",
    skillFile: "x",
  };
  const grokWithPdf = commandsForSession({ provider: "grok" }, [grokPdfSkill]);
  const customWithPdf = commandsForSession({ provider: "custom" }, [{ ...grokPdfSkill, origin: "workhorse" }]);
  assert.equal(grokWithPdf.find((command) => command.name === "/pdf")?.run, "grok");
  assert.equal(customWithPdf.find((command) => command.name === "/pdf")?.run, "skill");

  for (const name of ["/usage", "/theme", "/settings", "/schedule", "/watch", "/new", "/compact"]) {
    const row = grokPalette.find((command) => command.name === name);
    assert.ok(row, name);
    assert.notEqual(row?.run, "grok", name);
    assert.equal(commandContinuesToVendor(row?.run), false, name);
  }
  const acceptEdits = grokPalette.find((command) => command.name === "/accept-edits" || command.aliases?.includes("/auto"));
  assert.equal(acceptEdits?.run, "mode:accept-edits");
  assert.ok(acceptEdits?.aliases?.includes("/auto"));
  assert.equal(grokPalette.find((command) => command.name === "/skills")?.run, "grok");
  assert.equal(grokPalette.find((command) => command.name === "/workflow")?.run, "grok");
  assert.equal(grokPalette.find((command) => command.name === "/workflows")?.run, "grok");
  assert.equal(grokPalette.find((command) => command.name === "/create-workflow")?.run, "grok");

  const qualified = commandsForSession(
    { provider: "grok", grokCommands: [{ id: "local-pdf", name: "/local:pdf", hint: "Local pdf", run: "grok", source: "grok" }] },
    [grokPdfSkill],
  );
  const localHit = matchCommand("/local:pdf foo", qualified);
  assert.equal(localHit?.name, "/local:pdf");
  assert.equal(localHit?.run, "grok");
  assert.notEqual(localHit?.name, "/pdf");

  const advertised = extractAvailableCommands({
    availableCommands: [
      { name: "goal", description: "Grok goal" },
      { name: "local:commit", source: "skill", description: "Commit" },
    ],
  });
  assert.equal(advertised?.find((command) => command.name === "/goal")?.run, "grok");
  assert.equal(advertised?.find((command) => command.name === "/local:commit")?.run, "grok");
  const withAcp = commandsForSession({ provider: "grok", grokCommands: advertised });
  assert.equal(withAcp.find((command) => command.name === "/goal")?.run, "grok");
  assert.equal(withAcp.find((command) => command.name === "/loop")?.run, "grok");
  assert.equal(commandsForSession({ provider: "codex" }).find((command) => command.name === "/loop")?.run, "goal");
  assert.ok(withAcp.some((command) => command.name === "/local:commit"));

  const grokSet = prepareVendorSend({ provider: "grok", text: "/goal ship the backlog" });
  assert.equal(grokSet.vendorText, "/goal ship the backlog");
  assert.equal(grokSet.skipVendor, false);
  assert.doesNotMatch(grokSet.vendorText, /ongoing Workhorse goal/);
  const grokWorkhorseLoop = prepareVendorSend({ provider: "grok", text: "set a loop to ship and certify" });
  assert.match(grokWorkhorseLoop.vendorText, /opt-in Workhorse loop/);
  assert.match(grokWorkhorseLoop.vendorText, /independent root slices in parallel/);
  const grokLoopResume = prepareVendorSend({
    provider: "grok",
    text: "/loop resume",
    goal: { status: "paused", objective: "ship and certify", mode: "loop" },
  });
  assert.match(grokLoopResume.vendorText, /Resume the active Workhorse loop/);
  assert.equal(grokLoopResume.skipVendor, false);
  const grokBudget = prepareVendorSend({ provider: "grok", text: "/goal --budget 80000 migrate auth" });
  assert.equal(grokBudget.vendorText, "/goal --budget 80000 migrate auth");
  assert.equal(parseGrokGoalLine("/goal --budget 80000 migrate auth")?.objective, "migrate auth");

  const deskSet = prepareVendorSend({ provider: "custom", text: "/goal ship the backlog" });
  assert.match(deskSet.vendorText, /ongoing Workhorse goal/);
  assert.equal(deskSet.skipVendor, false);
  const codexSet = prepareVendorSend({ provider: "codex", text: "/goal ship the backlog" });
  assert.match(codexSet.vendorText, /ongoing Workhorse goal/);

  const grokPause = prepareVendorSend({ provider: "grok", text: "/goal pause" });
  assert.equal(grokPause.haltVendor, true);
  assert.equal(grokPause.vendorText, "/goal pause");
  assert.equal(grokPause.skipVendor, false);
  assert.equal(
    planHaltForward({ haltVendor: grokPause.haltVendor, skipVendor: grokPause.skipVendor, sessionStatus: "running" }),
    "defer-until-cancelled-done",
  );
  assert.equal(
    planHaltForward({ haltVendor: grokPause.haltVendor, skipVendor: grokPause.skipVendor, sessionStatus: "idle" }),
    "send-now",
  );
  const grokClear = prepareVendorSend({ provider: "grok", text: "/goal clear" });
  assert.equal(grokClear.haltVendor, true);
  assert.equal(grokClear.vendorText, "/goal clear");
  assert.equal(grokClear.skipVendor, false);
  assert.equal(
    planHaltForward({ haltVendor: grokClear.haltVendor, skipVendor: grokClear.skipVendor, sessionStatus: "needs-input" }),
    "defer-until-cancelled-done",
  );

  const deskPause = prepareVendorSend({ provider: "custom", text: "/goal pause" });
  assert.equal(deskPause.haltVendor, true);
  assert.equal(deskPause.skipVendor, true);
  assert.equal(
    planHaltForward({ haltVendor: deskPause.haltVendor, skipVendor: deskPause.skipVendor, sessionStatus: "running" }),
    "desk-halt-only",
  );
  const codexPause = prepareVendorSend({ provider: "codex", text: "/goal pause" });
  assert.equal(codexPause.haltVendor, true);
  assert.equal(codexPause.skipVendor, true);

  const grokBare = prepareVendorSend({ provider: "grok", text: "/goal" });
  assert.equal(grokBare.vendorText, "/goal");
  assert.equal(grokBare.skipVendor, false);
  const grokStatus = prepareVendorSend({ provider: "grok", text: "/goal status" });
  assert.equal(grokStatus.vendorText, "/goal status");
  assert.equal(grokStatus.skipVendor, false);

  const grokBarePause = prepareVendorSend({ provider: "grok", text: "/pause" });
  assert.equal(grokBarePause.haltVendor, false);
  assert.equal(grokBarePause.vendorText, "/pause");
  assert.equal(parseGrokGoalLine("/pause"), null);

  assert.equal(goalCommandForAction("pause"), "/goal pause");
  const barPause = prepareVendorSend({ provider: "grok", text: goalCommandForAction("pause") });
  assert.equal(barPause.vendorText, "/goal pause");
  assert.equal(barPause.haltVendor, true);
  assert.equal(barPause.skipVendor, false);

  const grokPdfMatch = grokWithPdf.find((command) => command.name === "/pdf");
  const grokPdfSend = prepareVendorSend({
    provider: "grok",
    text: "/pdf make a one-pager",
    match: grokPdfMatch,
  });
  assert.equal(grokPdfSend.vendorText, "/pdf make a one-pager");
  assert.doesNotMatch(grokPdfSend.vendorText, /Use the installed skill/);
  assert.equal(grokPdfMatch?.run, "grok");

  const customPdfMatch = customWithPdf.find((command) => command.name === "/pdf");
  const customPdfSend = prepareVendorSend({
    provider: "custom",
    text: "/pdf make a one-pager",
    match: customPdfMatch,
  });
  assert.match(customPdfSend.vendorText, /Use the installed skill "pdf"/);

  const merged = mergeCommands(COMMANDS, GROK_SHELL_COMMANDS);
  assert.equal(merged.find((command) => command.name === "/theme")?.run, "theme");
  assert.equal(merged.find((command) => command.name === "/usage")?.run, "usage");
  assert.equal(merged.find((command) => command.aliases?.includes("/auto"))?.run, "mode:accept-edits");
  assert.equal(matchCommand("/skills", extrasFor("codex"))?.run, "vendor");
  assert.equal(matchCommand("/skills", extrasFor("grok"))?.run, "grok");

  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /prepareVendorSend\(/);
  assert.match(store, /vendorText = prep\.vendorText/);
  assert.doesNotMatch(store, /vendorText = goalVendorPrompt/);
  assert.match(store, /planHaltForward\(/);
  assert.match(store, /vendorTerminalAction\(/);
  assert.equal(vendorTerminalAction({ halted: true, eventType: "chunk" }), "ignore");
  assert.equal(vendorTerminalAction({ halted: true, eventType: "done" }), "consume-halt-then-forward");
  assert.equal(vendorTerminalAction({ halted: true, eventType: "error" }), "consume-halt-then-forward");
  assert.equal(
    vendorTerminalAction({ halted: false, eventType: "done", eventAssistantId: "asst_old", liveAssistantId: "asst_new" }),
    "ignore",
  );
  assert.equal(
    vendorTerminalAction({ halted: false, eventType: "done", eventAssistantId: "asst_new", liveAssistantId: "asst_new" }),
    "apply",
  );
  assert.notEqual(
    vendorTerminalAction({ halted: true, eventType: "done" }),
    vendorTerminalAction({ halted: false, eventType: "done", eventAssistantId: "asst_new", liveAssistantId: "asst_new" }),
  );
  const composer = readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8");
  assert.match(composer, /filterPalette\(paletteQuery, extras\)/);
  const bar = readFileSync(path.join(ROOT, "src", "ui", "GoalBar.tsx"), "utf8");
  assert.match(bar, /store\.send\(goalCommandForAction\(action, view\?\.mode\)\)/);

  const mirrored = nextGoalForSend("grok", undefined, "/goal migrate auth", true);
  assert.deepEqual(mirrored, { status: "active", objective: "migrate auth" });
  assert.equal(nextGoalForSend("grok", mirrored, "/goal pause", true)?.status, "paused");
  assert.equal(nextGoalForSend("grok", mirrored, "/goal clear", true), undefined);
  assert.equal(goalHaltsVendor("/goal pause"), true);

  function extrasFor(provider: "codex" | "grok") {
    return commandsForSession({ provider }).filter((command) => command.source && command.source !== "workhorse");
  }
});

test("Grok /goal is not a desk spawn and keeps the typed slash", () => {
  assert.equal(looksLikeSpawnRequest("please spawn subagents"), true);
  assert.equal(looksLikeSpawnRequest("Summon multiple subagents"), true);
  assert.equal(looksLikeSpawnRequest("/goal ship the backlog"), false);
  // A goal whose objective asks for helpers is the user asking for desk
  // workers. Blocking every /goal meant "assign bots ... create and drive the
  // bots" ran solo: 504 tool calls, 0 workers, on 2026-08-18.
  assert.equal(looksLikeSpawnRequest("/goal assign skeptic verifier subagents"), true);
  assert.equal(withSpawnHint("/goal assign skeptic and spawn subagents").startsWith(SPAWN_TURN_HINT), true);
  assert.equal(withSpawnHint("Summon multiple subagents").startsWith(SPAWN_TURN_HINT), true);

  const composed = composeVendorPrompt("/goal prove native /goal", WORKHORSE_SESSION_RULES, "session/load");
  assert.doesNotMatch(composed, new RegExp(SPAWN_TURN_HINT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(composed, /The user asked you to spawn or summon agents/);
  assert.doesNotMatch(composed, /workhorse_spawn_agent/);
  assert.match(composed, /^\/goal prove native \/goal/m);

  assert.equal(prepareVendorSend({ provider: "grok", text: "/goal assign skeptic verifier" }).vendorText, "/goal assign skeptic verifier");
  assert.equal(prepareVendorSend({ provider: "grok", text: "/goal migrate auth" }).vendorText, "/goal migrate auth");
  assert.doesNotMatch(prepareVendorSend({ provider: "grok", text: "/goal migrate auth" }).vendorText, /ongoing Workhorse goal/);
  assert.match(prepareVendorSend({ provider: "custom", text: "/goal migrate auth" }).vendorText, /ongoing Workhorse goal/);

  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /prepareVendorSend\(/);
  assert.doesNotMatch(store, /if \(looksLikeSpawnRequest\(originalText\)\)/);
  assert.match(store, /applyVendorTurnIdle/);
  assert.match(WORKHORSE_SESSION_RULES, /starts with \/goal runs the Grok Build CLI/);
  // The rule must still hold both halves: no fan-out for a bare goal, and
  // desk workers when the objective asks for them.
  assert.match(WORKHORSE_SESSION_RULES, /Do not spawn workers for a \/goal that only names work/);
  assert.match(DESK_SPAWN_LAW, /asks for bots, workers, agents, or subagents, spawn them with workhorse_spawn_agent/);
  assert.equal(buildGrokLaunchSpec({ model: "grok-4.6", effort: "medium", cwd: ROOT, mode: "ask" }).sessionParams._meta?.goalMode, true);

  assert.equal(
    goalDisplayForSession({ provider: "grok", status: "idle", goal: { status: "active", objective: "x" } }),
    null,
  );
  assert.ok(goalDisplayForSession({ provider: "grok", status: "running", goal: { status: "active", objective: "x" } }));
  assert.equal(
    goalDisplayForSession({ provider: "grok", status: "idle", goal: { status: "paused", objective: "x" } })?.status,
    "paused",
  );
  assert.equal(goalDisplayForSession({ provider: "custom", status: "idle", goal: { status: "active", objective: "desk" } }), null);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "GoalBar.tsx"), "utf8"), /goalDisplayForSession/);
});

test("COMMANDS include /plan and /sandbox; Claude is a live ACP adapter", () => {
  assert.ok(COMMANDS.some((command) => command.name === "/plan" && command.run === "mode:plan"));
  assert.ok(COMMANDS.some((command) => command.name === "/sandbox" && command.run === "sandbox"));
  assert.ok(filterCommands("/plan").some((command) => command.run === "mode:plan"));
  assert.ok(filterCommands("sandbox").some((command) => command.run === "sandbox"));
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /Preview only/);
  assert.match(store, /vendorSendTarget\(session\.provider\)/);
  assert.match(store, /session\.provider === "codex"/);
  assert.match(store, /live === "claude"/);
  const preview = store.slice(store.indexOf("Preview only"), store.indexOf("Preview only") + 400);
  assert.doesNotMatch(preview, /grokPrompt/);
  assert.doesNotMatch(preview, /codexPrompt/);
  assert.doesNotMatch(preview, /claudePrompt/);
  const docs = ["README.md", "GOAL.md", "AGENTS.md"].map((name) => readFileSync(path.join(ROOT, name), "utf8")).join("\n");
  assert.match(docs, /claude-agent-acp|Claude chats use|Claude are live ACP/i);
  assert.match(docs, /codex-acp|Codex ACP is wired|Codex chats use/i);
});

test("vendor session id and sandbox survive normalizeSession", () => {
  const saved = {
    id: "sess_9",
    projectId: "proj_1",
    provider: "grok",
    model: "grok-4.6",
    effort: "high",
    title: "Resume me",
    mode: "plan",
    sandbox: "workspace",
    vendorSessionId: "acp-abc",
    workerName: "Dexter",
    status: "idle",
    messages: [{ id: "m", role: "user", text: "hi", createdAt: 1 }],
    contextUsed: 12,
  };
  const session = normalizeSession(saved);
  assert.ok(session);
  assert.equal(session.vendorSessionId, "acp-abc");
  assert.equal(session.sandbox, "workspace");
  assert.equal(session.mode, "plan");
  assert.equal(session.workerName, "Dexter");
  const again = normalizeSession(JSON.parse(JSON.stringify(session)));
  assert.equal(again?.vendorSessionId, "acp-abc");
  assert.equal(again?.sandbox, "workspace");
  assert.equal(again?.workerName, "Dexter");
  const recovered = normalizeSession({ ...saved, status: "running" });
  assert.equal(recovered?.status, "idle");
  const legacyWorker = normalizeSession({
    ...saved,
    workerName: undefined,
    hidden: true,
    title: "Dexter · Add Software JSON-LD",
    agentRun: { status: "completed", startedAt: 1, finishedAt: 2, isolation: "shared" },
  });
  assert.equal(legacyWorker?.workerName, "Dexter");
});

test("composer draft overlays do not copy a session that did not change", () => {
  const session = { id: "sess_1", composerDraft: "hi" };
  const same = applyComposerDrafts([session], { sess_1: { text: "hi" } });
  assert.equal(same[0], session);
  const next = applyComposerDrafts([session], { sess_1: { text: "hello" } });
  assert.equal(next[0]?.composerDraft, "hello");
  assert.notEqual(next[0], session);
});

test("unsent composer text and images survive normalizeSession", () => {
  const saved = {
    id: "sess_draft",
    projectId: null,
    provider: "grok",
    model: "grok-4.6",
    title: "New chat",
    mode: "ask",
    sandbox: "off",
    status: "idle",
    messages: [],
    contextUsed: 0,
    composerDraft: "still typing this",
    composerImages: [{ id: "img_1", name: "shot.png", mimeType: "image/png", data: "abcd", kind: "image" }],
  };
  const session = normalizeSession(saved);
  assert.ok(session);
  assert.equal(session.composerDraft, "still typing this");
  assert.equal(session.composerImages?.[0]?.name, "shot.png");
  const again = normalizeSession(JSON.parse(JSON.stringify(session)));
  assert.equal(again?.composerDraft, "still typing this");
  assert.equal(again?.composerImages?.[0]?.data, "abcd");
  const crewed = normalizeSession({ ...saved, crewMode: "orchestrate" });
  assert.deepEqual(crewed?.crewModes, ["orchestrate"]);
  assert.deepEqual(normalizeSession({ ...saved, crewMode: "mission" })?.crewModes, ["mission"]);
  assert.deepEqual(normalizeSession({ ...saved, crewModes: ["orchestrate", "mission"] })?.crewModes, ["orchestrate", "mission"]);
  assert.equal(normalizeSession({ ...saved, crewMode: "nope" })?.crewModes, undefined);
  const composer = readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8");
  assert.match(composer, /setComposerDraft/);
  assert.match(composer, /composerDraft/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8"), /key=\{session\.id\}/);
  // Typing used to write the draft into the live store every 120ms, which
  // rebuilt the desk and serialized every chat (megabytes) through IPC.
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /saveComposerDrafts/);
  assert.match(store, /commit = false/);
  assert.match(store, /if \(!commit\) return;/);
  assert.match(store, /settleSessionGoals/);
  assert.match(store, /if \(!settled\.changed\) return current;/);
  assert.match(store, /persistDelayMs\(\{ settled: settledPending\.current, busy, dirtySince, now \}\)/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "desk-persist.ts"), "utf8"), /input\.busy \? 2_000 : 400/);
  assert.match(composer, /setComposerDraft\(sessionId, value, images\)/);
  assert.match(composer, /setComposerDraft\(sessionId, valueRef\.current, imagesRef\.current, true\)/);
});

test("turns keep the bot that ran them after a switch", () => {
  const grok = brainStamp({ provider: "grok", model: "grok-4.6" });
  const prior = stampUnstampedMessages(
    [{ id: "a", role: "assistant", text: "hi", createdAt: 1 }],
    grok,
  );
  assert.equal(prior[0]?.provider, "grok");
  assert.equal(prior[0]?.model, "grok-4.6");
  const kept = stampUnstampedMessages(prior, { provider: "codex", model: "gpt-5.6-sol" });
  assert.equal(kept[0]?.provider, "grok");
  const saved = normalizeMessage({
    id: "a",
    role: "assistant",
    text: "hi",
    createdAt: 1,
    provider: "custom",
    model: "MiniMax-M3",
    customBotId: "bot_1",
  });
  assert.equal(saved?.provider, "custom");
  assert.equal(saved?.customBotId, "bot_1");
  const mark = brainCaption(messageBrain(saved!, grok), [
    {
      id: "bot_1",
      name: "MiniMax",
      color: "#ff9f0a",
      baseUrl: "https://api.minimax.io/anthropic",
      model: "MiniMax-M3",
      apiKey: "k",
      api: "anthropic-messages",
      contextWindow: 200_000,
      createdAt: 1,
    },
  ]);
  assert.equal(mark.name, "MiniMax");
  assert.equal(mark.color, "#ff9f0a");
  const renamed = brainCaption(brainStamp({ provider: "claude", model: "opus" }), [], {
    grok: { connected: true },
    claude: { connected: true, name: "Clay", color: "#ff9f0a" },
    codex: { connected: false },
    cursor: { connected: false },
    gemini: { connected: false },
    custom: { connected: false, baseUrl: "", model: "", apiKey: "", contextWindow: 1 },
  });
  assert.equal(renamed.name, "Clay");
  assert.equal(renamed.color, "#ff9f0a");
  const pane = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  const row = readFileSync(path.join(ROOT, "src", "ui", "ChatRow.tsx"), "utf8");
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(pane, /turn-who/);
  assert.match(pane, /brainCaption/);
  assert.match(row, /ink=\{ink \|\| `var\(--\$\{session\.provider\}\)`\}/);
  assert.match(store, /applySessionModelChange/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "session.ts"), "utf8"), /stampUnstampedMessages\(session\.messages, brainStamp\(session\)\)/);
});

test("shouldLoadVendorSession chooses new vs load vs reuse", () => {
  assert.equal(isWorkerRuntime({ parentId: "sess_parent" }), true);
  assert.equal(isWorkerRuntime({ hidden: true }), true);
  assert.equal(isWorkerRuntime({ role: "worker" }), true);
  assert.equal(isWorkerRuntime({}), false);
  assert.equal(shouldLoadVendorSession({ nextKey: "a" }), "new");
  assert.equal(shouldLoadVendorSession({ vendorSessionId: "v1", nextKey: "a" }), "load");
  assert.equal(shouldLoadVendorSession({ vendorSessionId: "v1", existingSlotKey: "a", nextKey: "a" }), "reuse");
  assert.equal(shouldLoadVendorSession({ vendorSessionId: "v1", existingSlotKey: "old", nextKey: "new" }), "new");
  assert.equal(
    shouldLoadVendorSession({ vendorSessionId: "v1", existingSlotKey: "a", nextKey: "a", restartRuntime: true }),
    "load",
  );
});

function fakeAcp(script: {
  methods: string[];
  loadFail?: boolean;
  nextId?: string;
  promptResult?: Record<string, unknown>;
}) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const child = Object.assign(new EventEmitter(), {
    stdin,
    stdout,
    stderr,
    killed: false,
    kill(this: EventEmitter & { killed: boolean }) {
      this.killed = true;
      this.emit("exit", 0, null);
    },
  }) as unknown as ChildProcessWithoutNullStreams;
  let buffer = "";
  let created = 0;
  stdin.on("data", (chunk: Buffer | string) => {
    buffer += String(chunk);
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const message = JSON.parse(line) as { id?: number; method?: string; params?: { sessionId?: string } };
      if (message.id === undefined) continue;
      script.methods.push(message.method ?? "");
      if (message.method === "initialize") {
        stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: {} })}\n`);
        continue;
      }
      if (message.method === "session/load") {
        if (script.loadFail) {
          stdout.write(
            `${JSON.stringify({ jsonrpc: "2.0", id: message.id, error: { message: "unknown session" } })}\n`,
          );
          continue;
        }
        stdout.write(
          `${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { sessionId: message.params?.sessionId } })}\n`,
        );
        continue;
      }
      if (message.method === "session/new") {
        created += 1;
        const sessionId = script.nextId ?? `new-${created}`;
        stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { sessionId } })}\n`);
        continue;
      }
      if (message.method === "session/prompt") {
        const promptResult = script.promptResult ?? { stopReason: "end_turn" };
        stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: promptResult })}\n`);
        continue;
      }
      if (message.method === "_x.ai/rewind/points") {
        stdout.write(
          `${JSON.stringify({
            jsonrpc: "2.0",
            id: message.id,
            result: { points: [{ id: "p0", index: 0 }] },
          })}\n`,
        );
        continue;
      }
      if (message.method === "_x.ai/rewind/execute") {
        stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { ok: true } })}\n`);
        continue;
      }
      if (message.method === "_x.ai/session/info") {
        stdout.write(
          `${JSON.stringify({
            jsonrpc: "2.0",
            id: message.id,
            result: {
              sessionId: message.params?.sessionId,
              turns: 1,
              context: {
                used: 5496,
                total: 500000,
                systemPromptTokens: 1516,
                toolDefinitionsCount: 25,
                toolDefinitionsTokens: 8471,
                messageCount: 2,
                messageTokens: 3980,
                freeTokens: 494504,
                usagePct: 1,
                autoCompactThresholdPercent: 80,
                usageCategories: [
                  { label: "Skills", tokens: 3971, detail: "36 skills" },
                  { label: "MCP servers", tokens: 81, detail: "5 servers" },
                ],
              },
            },
          })}\n`,
        );
        continue;
      }
      stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: {} })}\n`);
    }
  });
  return child;
}

test("GrokSessionHost new chat uses session/new then session/prompt", async () => {
  const methods: string[] = [];
  const host = new GrokSessionHost(() => fakeAcp({ methods, nextId: "fresh-1" }));
  const opened: string[] = [];
  const result = await host.prompt(
    {
      sessionId: "work-1",
      text: "hello",
      model: "grok-4.6",
      effort: "medium",
      mode: "ask",
      cwd: ROOT,
    },
    (event) => {
      if (event.type === "vendor-session") opened.push(event.opened);
    },
  );
  host.disposeAll();
  assert.deepEqual(methods, ["initialize", "session/new", "session/prompt"]);
  assert.equal(result.vendorSessionId, "fresh-1");
  assert.equal(result.opened, "session/new");
  assert.deepEqual(opened, ["session/new"]);
});

test("GrokSessionHost sessionInfo reads live context from the existing agent", async () => {
  const methods: string[] = [];
  const host = new GrokSessionHost(() => fakeAcp({ methods, nextId: "fresh-1" }));
  assert.equal(await host.sessionInfo("work-1"), null);
  await host.prompt(
    {
      sessionId: "work-1",
      text: "hello",
      model: "grok-4.6",
      effort: "medium",
      mode: "ask",
      cwd: ROOT,
    },
    () => undefined,
  );
  const stats = await host.sessionInfo("work-1");
  host.disposeAll();
  assert.ok(stats);
  assert.equal(stats.used, 5496);
  assert.equal(stats.occupying[0]?.label, "System prompt");
  assert.ok(methods.includes("_x.ai/session/info"));
  assert.equal(methods.filter((method) => method === "session/new").length, 1);
});

test("GrokSessionHost rewind resets the first prompt and executes later points", async () => {
  const methods: string[] = [];
  const host = new GrokSessionHost(() => fakeAcp({ methods, nextId: "fresh-1" }));
  const fresh = await host.rewind(
    {
      sessionId: "work-1",
      model: "grok-4.6",
      effort: "medium",
      mode: "ask",
      cwd: ROOT,
      keepUserIndex: -1,
    },
    () => undefined,
  );
  assert.equal(fresh.reset, true);
  await host.prompt(
    {
      sessionId: "work-1",
      text: "hello",
      model: "grok-4.6",
      effort: "medium",
      mode: "ask",
      cwd: ROOT,
    },
    () => undefined,
  );
  methods.length = 0;
  const later = await host.rewind(
    {
      sessionId: "work-1",
      model: "grok-4.6",
      effort: "medium",
      mode: "ask",
      cwd: ROOT,
      keepUserIndex: 0,
    },
    () => undefined,
  );
  host.disposeAll();
  assert.equal(later.reset, false);
  assert.equal(later.rewound, true);
  assert.ok(methods.includes("_x.ai/rewind/points"));
  assert.ok(methods.includes("_x.ai/rewind/execute"));
});

test("GrokSessionHost releases a finished worker runtime and reloads the vendor session", async () => {
  const methods: string[] = [];
  const host = new GrokSessionHost(() => fakeAcp({ methods, nextId: "worker-session" }));
  await host.prompt(
    {
      sessionId: "kid_1",
      parentId: "sess_parent",
      hidden: true,
      text: "slice",
      model: "grok-4.6",
      effort: "medium",
      mode: "ask",
      cwd: ROOT,
    },
    () => undefined,
  );
  assert.equal(await host.sessionInfo("kid_1"), null, "the vendor child must not sit idle after the slice");
  methods.length = 0;
  await host.prompt(
    {
      sessionId: "kid_1",
      parentId: "sess_parent",
      hidden: true,
      text: "again",
      model: "grok-4.6",
      effort: "medium",
      mode: "ask",
      cwd: ROOT,
      vendorSessionId: "worker-session",
    },
    () => undefined,
  );
  host.disposeAll();
  assert.deepEqual(methods, ["initialize", "session/load", "session/prompt"]);
});

test("GrokSessionHost loads a stored vendor id after dispose", async () => {
  const methods: string[] = [];
  const host = new GrokSessionHost(() => fakeAcp({ methods }));
  await host.prompt(
    {
      sessionId: "work-2",
      text: "one",
      model: "grok-4.6",
      effort: "medium",
      mode: "ask",
      cwd: ROOT,
      vendorSessionId: "keep-me",
    },
    () => undefined,
  );
  host.dispose("work-2");
  methods.length = 0;
  const result = await host.prompt(
    {
      sessionId: "work-2",
      text: "two",
      model: "grok-4.6",
      effort: "medium",
      mode: "ask",
      cwd: ROOT,
      vendorSessionId: "keep-me",
    },
    () => undefined,
  );
  host.disposeAll();
  assert.deepEqual(methods, ["initialize", "session/load", "session/prompt"]);
  assert.equal(result.vendorSessionId, "keep-me");
  assert.equal(result.opened, "session/load");
});

test("GrokSessionHost restarts a reused runtime and reloads its native session", async () => {
  const launches: string[][] = [];
  const host = new GrokSessionHost(() => {
    const methods: string[] = [];
    launches.push(methods);
    return fakeAcp({ methods, nextId: "first-session" });
  });
  await host.prompt(
    {
      sessionId: "mission-worker",
      text: "pass one",
      model: "grok-4.6",
      effort: "medium",
      mode: "ask",
      cwd: ROOT,
    },
    () => undefined,
  );
  await host.prompt(
    {
      sessionId: "mission-worker",
      text: "pass two",
      model: "grok-4.6",
      effort: "medium",
      mode: "ask",
      cwd: ROOT,
      vendorSessionId: "first-session",
      restartRuntime: true,
    },
    () => undefined,
  );
  host.disposeAll();
  assert.equal(launches.length, 2);
  assert.deepEqual(launches[0], ["initialize", "session/new", "session/prompt"]);
  assert.deepEqual(launches[1], ["initialize", "session/load", "session/prompt"]);
});

test("GrokSessionHost failed load falls back to session/new", async () => {
  const methods: string[] = [];
  const host = new GrokSessionHost(() => fakeAcp({ methods, loadFail: true, nextId: "recovered" }));
  const result = await host.prompt(
    {
      sessionId: "work-3",
      text: "hi",
      model: "grok-4.6",
      effort: "medium",
      mode: "ask",
      cwd: ROOT,
      vendorSessionId: "missing",
    },
    () => undefined,
  );
  host.disposeAll();
  assert.ok(methods.includes("session/load"));
  assert.ok(methods.includes("session/new"));
  assert.equal(result.vendorSessionId, "recovered");
  assert.equal(result.opened, "session/new");
});

test("launch-key change starts a new vendor session", async () => {
  const methods: string[] = [];
  const host = new GrokSessionHost(() => fakeAcp({ methods, nextId: "second" }));
  await host.prompt(
    {
      sessionId: "work-4",
      text: "a",
      model: "grok-4.6",
      effort: "medium",
      mode: "ask",
      cwd: ROOT,
      vendorSessionId: "old-id",
    },
    () => undefined,
  );
  methods.length = 0;
  const result = await host.prompt(
    {
      sessionId: "work-4",
      text: "b",
      model: "grok-4.6",
      effort: "high",
      mode: "ask",
      cwd: ROOT,
      vendorSessionId: "old-id",
    },
    () => undefined,
  );
  host.disposeAll();
  assert.deepEqual(methods, ["initialize", "session/new", "session/prompt"]);
  assert.equal(result.opened, "session/new");
});

test("isVendorRefusalResult fires only on stopReason 'error' / 'refusal' or an error field, never on prose", () => {
  // The desk must not invent refusals out of text: a chat that legitimately
  // answers with prose mentioning "error" or "refused" stays a completed run.
  assert.equal(isVendorRefusalResult({ stopReason: "end_turn" }), false);
  assert.equal(isVendorRefusalResult({ stopReason: "tool_use" }), false);
  assert.equal(
    isVendorRefusalResult({
      stopReason: "end_turn",
      content: [{ type: "text", text: "There was an error in the upstream plan." }],
    }),
    false,
  );
  assert.equal(
    isVendorRefusalResult({
      stopReason: "end_turn",
      content: [{ type: "text", text: "I refused to help with that." }],
    }),
    false,
  );

  // Codex / ACP refusal: the vendor carries its own words in the response body
  // under stopReason "error".
  assert.equal(
    isVendorRefusalResult({
      stopReason: "error",
      content: [{ type: "text", text: "The 'gpt-6-astra' model requires a newer version of Codex" }],
    }),
    true,
  );
  assert.equal(
    isVendorRefusalResult({ stopReason: "ERROR", content: [{ type: "text", text: "nope" }] }),
    true,
  );

  // Anthropic content refusal.
  assert.equal(isVendorRefusalResult({ stopReason: "refusal" }), true);

  // A handful of vendors put the message in a top-level error field instead.
  assert.equal(
    isVendorRefusalResult({ error: "The model gpt-6-astra was not found." }),
    true,
  );
  assert.equal(
    isVendorRefusalResult({ error: { message: "model not available" } }),
    true,
  );
  assert.equal(
    isVendorRefusalResult({ error: { code: 404 } }),
    false,
  );

  // Non-objects and unknowns do not panic and do not match.
  assert.equal(isVendorRefusalResult(null), false);
  assert.equal(isVendorRefusalResult(undefined), false);
  assert.equal(isVendorRefusalResult("error"), false);
  assert.equal(isVendorRefusalResult(42), false);
  assert.equal(isVendorRefusalResult({}), false);
  assert.equal(isVendorRefusalResult({ error: "" }), false);
  assert.equal(isVendorRefusalResult({ error: {} }), false);
});

test("parseVendorErrorEnvelope recognises the real Codex / ACP diagnostic shape, not just a stopReason", () => {
  // The Codex / ACP adapter streams a JSON envelope to stderr when it
  // refuses a request, and then returns a normal end_turn. The reply the
  // chat saw was the envelope, not the stop reason. The exact shape from
  // today\'s desk capture when a worker was launched on a model Codex does
  // not serve (`gpt-6-astra`), reproduced verbatim:
  const realEnvelope =
    'Warning: Model metadata for `gpt-6-astra` not found. Defaulting to fallback metadata; this can degrade performance and cause issues.\n\n' +
    '{"type":"error","status":400,"error":{"type":"invalid_request_error","message":"The \'gpt-6-astra\' model requires a newer version of Codex. Please upgrade to the latest app or CLI and try again."}}';
  const parsed = parseVendorErrorEnvelope(realEnvelope);
  assert.ok(parsed, "the real envelope must parse");
  assert.equal(parsed?.status, 400);
  assert.equal(parsed?.error.type, "invalid_request_error");
  assert.match(parsed?.error.message ?? "", /newer version of Codex/);
  assert.equal(isVendorRefusalEnvelope(realEnvelope), true);
  // And the predicate with the visible reply alone, no error field, no
  // stop reason — the shape the desk actually saw on the run that was
  // wrongly recorded completed.
  assert.equal(isVendorRefusalResult({ stopReason: "end_turn" }, realEnvelope), true);
  // A reply that is just prose with the word "error" in it does NOT match.
  assert.equal(isVendorRefusalEnvelope("There was an error in my last plan."), false);
  assert.equal(
    isVendorRefusalResult({ stopReason: "end_turn" }, "There was an error in my last plan."),
    false,
  );
  // Garbage input does not panic.
  assert.equal(isVendorRefusalEnvelope(""), false);
  assert.equal(parseVendorErrorEnvelope("not json"), undefined);
  assert.equal(isVendorRefusalEnvelope("{\"type\":\"something\"}"), false);
});

test("isVendorRefusalResult lets a recognised stop reason beat a stray top-level error field", () => {
  // FINDING 2: a generic `error` field used to override `end_turn` and
  // `cancelled`, so a cancelled turn or a permission outcome was recorded
  // as a failure. The vendor\'s own words about why it stopped must win.
  assert.equal(isVendorRefusalResult({ stopReason: "end_turn", error: "stray" }), false);
  assert.equal(isVendorRefusalResult({ stopReason: "tool_use", error: "stray" }), false);
  assert.equal(isVendorRefusalResult({ stopReason: "cancelled", error: "stray" }), false);
  assert.equal(isVendorRefusalResult({ stopReason: "stop", error: "stray" }), false);
  assert.equal(isVendorRefusalResult({ stopReason: "max_tokens", error: "stray" }), false);
  // A bare `error` field with no recognised stop reason is still a refusal.
  assert.equal(isVendorRefusalResult({ error: "stray" }), true);
  // `error` and `refusal` stop reasons still fire when present.
  assert.equal(isVendorRefusalResult({ stopReason: "error" }), true);
  assert.equal(isVendorRefusalResult({ stopReason: "refusal" }), true);
});

test("redactVendorRefusal produces a short, bounded, structured reason from the real envelope", () => {
  // FINDING 3: the whole reply used to be thrown and stored in worker error
  // metadata with no bound and no redaction. The redacted reason keeps the
  // status and the vendor\'s own message but is bounded; the raw reply
  // stays in the transcript where the stream handler already placed it.
  const realEnvelope =
    '{"type":"error","status":400,"error":{"type":"invalid_request_error","message":"The \'gpt-6-astra\' model requires a newer version of Codex."}}';
  const redacted = redactVendorRefusal(realEnvelope, "gpt-6-astra");
  assert.match(redacted, /^vendor refusal gpt-6-astra: 400 invalid_request_error —/);
  assert.match(redacted, /newer version of Codex/);
  assert.ok(redacted.length < 200, `redacted must be bounded; got ${redacted.length}`);
  // No raw envelope JSON escapes into the redacted reason.
  assert.doesNotMatch(redacted, /"type":"error"/);
  // The model id is optional — a refused run without a model still redacts.
  const withoutModel = redactVendorRefusal(realEnvelope);
  assert.match(withoutModel, /^vendor refusal 400 invalid_request_error —/);
  // An empty reply still produces a structured reason (no `undefined`).
  const empty = redactVendorRefusal("", "gpt-6-astra");
  assert.match(empty, /^vendor refusal gpt-6-astra — empty reply$/);
  // A non-envelope reply is bounded too.
  const prose = "x".repeat(5_000);
  const bounded = redactVendorRefusal(prose, "grok");
  assert.ok(bounded.length < 280, `prose redaction must be bounded; got ${bounded.length}`);
});

test("isVendorRefusalEnvelope treats the envelope as the entire reply, not a quoted fragment", () => {
  // FINDING 1 (third round on #288): the envelope must be the turn's
  // entire visible output, not merely present in it. A worker pasting a log,
  // a review of this code, or a fixture printed into the transcript must
  // not be flagged as a refusal. Leading vendor diagnostic lines are
  // allowed because the adapter prints them above the JSON, but a sentence
  // of the model's own prose before or after the envelope is not.
  const realCapture =
    "Warning: Model metadata for `gpt-6-astra` not found. Defaulting to fallback metadata; this can degrade performance and cause issues.\n\n" +
    "{\"type\":\"error\",\"status\":400,\"error\":{\"type\":\"invalid_request_error\",\"message\":\"The 'gpt-6-astra' model requires a newer version of Codex. Please upgrade to the latest app or CLI and try again.\"}}";
  assert.equal(
    isVendorRefusalEnvelope(realCapture),
    true,
    "the real gpt-6-astra capture (warning line + envelope) must be a refusal",
  );

  // Just the envelope alone is a refusal.
  const onlyEnvelope =
    "{\"type\":\"error\",\"status\":400,\"error\":{\"type\":\"invalid_request_error\",\"message\":\"...\"}}";
  assert.equal(isVendorRefusalEnvelope(onlyEnvelope), true);

  // The envelope quoted inside the model's own prose is NOT a refusal.
  const explanation =
    "I can see the envelope in your error log: " +
    onlyEnvelope +
    " — that looks like the Codex refusal.";
  assert.equal(
    isVendorRefusalEnvelope(explanation),
    false,
    "an envelope quoted inside prose is not a refusal",
  );

  // Prose trailing the envelope is NOT a refusal.
  const trailing = onlyEnvelope + " and then I tried again";
  assert.equal(isVendorRefusalEnvelope(trailing), false);

  // The model's own sentence leading into the envelope is NOT a refusal.
  const leading = "Sure, here is the error envelope from earlier: " + onlyEnvelope;
  assert.equal(isVendorRefusalEnvelope(leading), false);

  // Multiple leading Warning lines are still part of the refusal: that is
  // what the adapter prints.
  const multiWarning =
    "Warning: model unknown\nWarning: falling back\n\n" + onlyEnvelope;
  assert.equal(
    isVendorRefusalEnvelope(multiWarning),
    true,
    "the adapter's own diagnostics above its envelope are vendor output",
  );

  // A fourth reviewer's finding: the allowlist used to accept any line
  // starting Note/Info/Hint/Notice/Failed/Error/Deprecated as a vendor's,
  // so a model that explained an error and then quoted it had its work
  // thrown away. Only the adapter's Warning line counts. When the two are
  // indistinguishable the turn stands: a refusal wrongly called a success
  // is one bad row, a good answer wrongly called a refusal loses work the
  // person watched happen.
  for (const marker of ["Note", "Info", "Hint", "Notice", "Failed", "Error", "Deprecated"]) {
    assert.equal(
      isVendorRefusalEnvelope(`${marker}: Codex returned this for a bad model id.\n${onlyEnvelope}`),
      false,
      `a model's own "${marker}:" line is prose, not a vendor diagnostic`,
    );
  }

  // A diagnostic line followed by a sentence of the model's prose is NOT
  // a refusal — the second line is the model speaking, not the adapter.
  const diagnosticThenProse =
    "Warning: model unknown\nHere is what I did next:\n" + onlyEnvelope;
  assert.equal(
    isVendorRefusalEnvelope(diagnosticThenProse),
    false,
    "a diagnostic line followed by model prose is not a refusal",
  );

  // A test fixture that mentions the word "error" or "refusal" but has no
  // envelope stays a non-refusal.
  assert.equal(isVendorRefusalEnvelope("There was an error in my last plan."), false);
  assert.equal(isVendorRefusalEnvelope(""), false);
  assert.equal(isVendorRefusalEnvelope("{\"type\":\"something\"}"), false);
});

test("isVendorRefusalResult treats a user-initiated cancellation as a stop, not a refusal", () => {
  // FINDING 2 (third round on #288): a cancelled turn whose body carries
  // an envelope is NOT a refusal — the operator told the vendor to stop,
  // and the envelope was incidental on the way down. The recognised
  // stop reason wins over the envelope check.
  const envelope =
    "{\"type\":\"error\",\"status\":400,\"error\":{\"type\":\"invalid_request_error\",\"message\":\"...\"}}";

  // cancelled + envelope = NOT a refusal.
  assert.equal(
    isVendorRefusalResult({ stopReason: "cancelled", content: [{ type: "text", text: envelope }] }),
    false,
    "a cancelled turn with an envelope in the body is a stop, not a refusal",
  );
  assert.equal(
    isVendorRefusalResult({ stopReason: "canceled", content: [{ type: "text", text: envelope }] }),
    false,
  );
  // Same with the reply passed explicitly.
  assert.equal(isVendorRefusalResult({ stopReason: "cancelled" }, envelope), false);
  assert.equal(isVendorRefusalResult({ stopReason: "canceled" }, envelope), false);

  // cancelled + nothing = NOT a refusal.
  assert.equal(isVendorRefusalResult({ stopReason: "cancelled" }), false);

  // The stop reason wins even when the reply is also passed through
  // record.text — the predicate must not flip back to "refusal".
  assert.equal(
    isVendorRefusalResult({ stopReason: "cancelled", text: envelope }),
    false,
    "a cancelled turn with text= envelope is a stop, not a refusal",
  );

  // end_turn + envelope IS still a refusal.
  assert.equal(isVendorRefusalResult({ stopReason: "end_turn" }, envelope), true);

  // end_turn + nothing = NOT a refusal.
  assert.equal(isVendorRefusalResult({ stopReason: "end_turn" }), false);
});

test("redactVendorRefusal redacts bearer tokens and API keys from the envelope message", () => {
  // FINDING 3 (third round on #288): vendor messages can echo Authorization
  // headers or API keys. The thrown reason must not include them — the
  // worker error metadata is persisted and should be safe to inspect.
  const bearerEnvelope =
    "{\"type\":\"error\",\"status\":401,\"error\":{\"type\":\"unauthorized\",\"message\":\"Request failed: Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789AABBCC\"}}";
  const redacted1 = redactVendorRefusal(bearerEnvelope, "gpt-6-astra");
  assert.doesNotMatch(
    redacted1,
    /abcdefghijklmnopqrstuvwxyz0123456789AABBCC/,
    "bearer token must be redacted from the thrown reason",
  );
  assert.doesNotMatch(redacted1, /Bearer abcdef/);
  assert.match(redacted1, /Authorization: \[redacted\]/);

  // A standalone Bearer token (not in an Authorization header) is redacted too.
  const standaloneBearer =
    "{\"type\":\"error\",\"status\":401,\"error\":{\"type\":\"unauthorized\",\"message\":\"Caller leaked Bearer abcdefghijklmnopqrstuvwxyz0123456789 to logs\"}}";
  const redacted2 = redactVendorRefusal(standaloneBearer, "gpt-6-astra");
  assert.doesNotMatch(redacted2, /abcdefghijklmnopqrstuvwxyz0123456789/);
  assert.match(redacted2, /Bearer \[redacted\]/);

  // An OpenAI / Anthropic style `sk-...` key is redacted.
  const skEnvelope =
    "{\"type\":\"error\",\"status\":401,\"error\":{\"type\":\"unauthorized\",\"message\":\"Caller leaked sk-proj-abcdefghijklmnopqrstuvwxyz0123 to logs\"}}";
  const redacted3 = redactVendorRefusal(skEnvelope, "gpt-6-astra");
  assert.doesNotMatch(redacted3, /abcdefghijklmnopqrstuvwxyz0123/, "sk- key must be redacted");
  assert.match(redacted3, /sk-\[redacted\]/);

  // A plain `sk-...` (no `proj-` prefix) is also redacted.
  const skPlain =
    "{\"type\":\"error\",\"status\":401,\"error\":{\"type\":\"unauthorized\",\"message\":\"Bad key sk-abcdefghijklmnopqrstuvwxyz0123 supplied\"}}";
  const redacted4 = redactVendorRefusal(skPlain, "gpt-6-astra");
  assert.doesNotMatch(redacted4, /abcdefghijklmnopqrstuvwxyz0123/);
  assert.match(redacted4, /sk-\[redacted\]/);

  // A GitHub personal access token is redacted.
  const ghEnvelope =
    "{\"type\":\"error\",\"status\":401,\"error\":{\"type\":\"unauthorized\",\"message\":\"Caller leaked ghp_abcdefghijklmnopqrstuvwxyz0123 to logs\"}}";
  const redacted5 = redactVendorRefusal(ghEnvelope, "gpt-6-astra");
  assert.doesNotMatch(redacted5, /abcdefghijklmnopqrstuvwxyz0123/);
  assert.match(redacted5, /\[redacted-github-token\]/);

  // A non-secret message is unchanged.
  const cleanEnvelope =
    "{\"type\":\"error\",\"status\":400,\"error\":{\"type\":\"invalid_request_error\",\"message\":\"The 'gpt-6-astra' model requires a newer version of Codex.\"}}";
  const redacted6 = redactVendorRefusal(cleanEnvelope, "gpt-6-astra");
  assert.match(redacted6, /newer version of Codex/);
  // No raw envelope JSON escapes into the reason.
  assert.doesNotMatch(redacted6, /"type":"error"/);
});

test("redactVendorRefusal bounds the whole reason and cuts on character boundaries", () => {
  // FINDING 4 (third round on #288): the 240-character bound must apply
  // to the whole reason, not just to the message, and the cut must respect
  // UTF-16 surrogate pairs so the trailing character is never broken.

  // A long message that would push the reason over 240 chars: the total
  // length of the reason (prefix + message) must be at most 240.
  const longMessage = "x".repeat(1_000);
  const envelope = `{\"type\":\"error\",\"status\":400,\"error\":{\"type\":\"invalid_request_error\",\"message\":\"${longMessage}\"}}`;
  const redacted = redactVendorRefusal(envelope, "gpt-6-astra");
  assert.ok(redacted.length <= 240, `reason must be bounded; got ${redacted.length}`);
  assert.match(redacted, /…$/, "truncation must be marked");

  // Surrogate pair safety: a 4-byte emoji (which encodes as a UTF-16
  // surrogate pair) must never be split in half by the cut.
  // `\uD83D\uDE00` is U+1F600 GRINNING FACE.
  const highSurrogate = "\uD83D";
  const lowSurrogate = "\uDE00";
  const emoji = highSurrogate + lowSurrogate;
  assert.equal(emoji.length, 2, "test setup: emoji is a UTF-16 surrogate pair");

  // Build a message whose last two code units form a surrogate pair at the
  // cut point. We pad with enough x's that the cut lands on the high
  // surrogate, forcing the function to back off by one code unit.
  const padding = "y".repeat(238);
  const textAtCut = padding + emoji; // length 240
  assert.equal(textAtCut.length, 240);

  const envelopeWithEmoji = `{\"type\":\"error\",\"status\":400,\"error\":{\"type\":\"invalid_request_error\",\"message\":\"${textAtCut}\"}}`;
  const redactedEmoji = redactVendorRefusal(envelopeWithEmoji, "gpt-6-astra");

  // The total reason is bounded.
  assert.ok(redactedEmoji.length <= 240, `emoji reason must be bounded; got ${redactedEmoji.length}`);

  // No orphaned high surrogate at the end of the reason. If the cut landed
  // on a high surrogate, the function backs off so the reason ends in `…`
  // (after trimEnd) or a non-surrogate character.
  for (let i = 0; i < redactedEmoji.length; i++) {
    if (i === redactedEmoji.length - 1) {
      const c = redactedEmoji.charCodeAt(i);
      assert.ok(
        !(c >= 0xd800 && c <= 0xdbff),
        `no orphaned high surrogate at position ${i} of: ${JSON.stringify(redactedEmoji)}`,
      );
    }
  }

  // Direct unit test of the truncation function: a cut that lands on a high
  // surrogate must back off so the pair is never split.
  assert.equal(truncateForReason(padding + emoji, 240), padding + emoji, "exact-fit text is preserved");
  // max=239 must drop the high surrogate by backing off to 238 (the last "y").
  const cutOne = truncateForReason(padding + emoji, 239);
  assert.ok(!cutOne.endsWith(emoji), "no broken emoji at the cut point");
  assert.equal(cutOne.length, 239);
  assert.equal(cutOne.charCodeAt(cutOne.length - 2), 0x0079, "last kept char is the last y");
  assert.equal(cutOne[cutOne.length - 1], "…");

  // A short string is returned unchanged.
  assert.equal(truncateForReason("hello", 10), "hello");
  // A cut that does not land on a surrogate keeps everything in the bound.
  assert.equal(truncateForReason("hello world", 5), "hell…");
});

test("a vendor refusal on the first turn fails the run with the vendor\'s own words, never records it completed", async () => {
  /*
   * The bug, repeated twice today: a Codex run was given a model id the
   * vendor did not serve, the vendor answered "The 'gpt-6-astra' model
   * requires a newer version of Codex" as its only output, and the desk
   * recorded the run `completed`. The host must surface this as a failure
   * so the lineup drops the slice and the chat shows the vendor\'s refusal
   * as an error, not as a finished answer.
   */
  const refusalText = "The 'gpt-6-astra' model requires a newer version of Codex";
  const methods: string[] = [];
  const host = new GrokSessionHost(() =>
    fakeAcp({
      methods,
      nextId: "fresh-1",
      promptResult: { stopReason: "error", content: [{ type: "text", text: refusalText }] },
    }),
  );
  const events: string[] = [];
  let caught: Error | undefined;
  try {
    await host.prompt(
      {
        sessionId: "work-1",
        text: "hello",
        model: "gpt-6-astra",
        effort: "medium",
        mode: "ask",
        cwd: ROOT,
      },
      (event) => events.push(event.type),
    );
  } catch (error) {
    caught = error as Error;
  }
  host.disposeAll();
  assert.ok(caught, "vendor refusal must reject the host promise");
  // The raw reply is preserved in the transcript where the stream handler
  // already placed it; what the host throws (and the store persists as
  // error metadata) is the short, redacted, structured reason.
  assert.match(caught?.message ?? "", /vendor refusal gpt-6-astra/);
  assert.match(caught?.message ?? "", /newer version of Codex/);
  assert.ok(
    (caught?.message ?? "").length < 200,
    `error metadata must be bounded; got ${caught?.message?.length ?? 0}`,
  );
  // The host must not have reported a clean `done` after a refusal: any `done`
  // would mean the downstream store has nothing to drive the run to `failed`.
  assert.ok(
    !events.includes("done") || events.indexOf("error") >= 0,
    `refusal must emit error before done; got ${events.join(",")}`,
  );
  assert.ok(events.includes("error"), `error event must be emitted; got ${events.join(",")}`);
  // The session lifecycle still completed session/new; the run itself failed.
  assert.ok(methods.includes("session/prompt"));
});

test("a vendor refusal whose only signal is a stderr envelope on a normal end_turn fails the run", async () => {
  /*
   * The bug repeated on the desk: codex-acp 1.2.0 streams its diagnostic to
   * stderr and then returns a normal `end_turn`. The diagnostic reaches the
   * chat as the assistant\'s only visible output, and the run was recorded
   * `completed`. The host must treat the envelope in the visible reply as a
   * refusal and surface it as a failure with a short, redacted, structured
   * reason — not the raw envelope — stored as the error metadata.
   */
  const realEnvelope =
    '{"type":"error","status":400,"error":{"type":"invalid_request_error","message":"The \'gpt-6-astra\' model requires a newer version of Codex."}}';
  const methods: string[] = [];
  const host = new GrokSessionHost(() =>
    fakeAcp({
      methods,
      nextId: "fresh-1",
      promptResult: { stopReason: "end_turn", content: [{ type: "text", text: realEnvelope }] },
    }),
  );
  const events: string[] = [];
  let caught: Error | undefined;
  try {
    await host.prompt(
      {
        sessionId: "work-1",
        text: "hello",
        model: "gpt-6-astra",
        effort: "medium",
        mode: "ask",
        cwd: ROOT,
      },
      (event) => events.push(event.type),
    );
  } catch (error) {
    caught = error as Error;
  }
  host.disposeAll();
  assert.ok(caught, "an envelope-only refusal must reject the host promise");
  // The raw envelope must NOT be the throw message — it would be persisted
  // into worker error metadata and would leak the vendor\'s diagnostic
  // unredacted.
  assert.doesNotMatch(caught?.message ?? "", /"type":"error"/);
  assert.match(caught?.message ?? "", /vendor refusal gpt-6-astra: 400 invalid_request_error/);
  assert.match(caught?.message ?? "", /newer version of Codex/);
  // The host must not have reported a clean `done` after a refusal: any
  // `done` would mean the downstream store has nothing to drive the run to
  // `failed`.
  assert.ok(
    !events.includes("done") || events.indexOf("error") >= 0,
    `refusal must emit error before done; got ${events.join(",")}`,
  );
  assert.ok(events.includes("error"), `error event must be emitted; got ${events.join(",")}`);
  assert.ok(methods.includes("session/prompt"));
});

test("a stopReason \'error\' with no body still fails the run, not silently completes", async () => {
  // Some vendors return stopReason "error" with no readable body at all.
  // The desk must still mark the run failed; recording it completed would
  // leave the lineup one short and the chat showing a phantom success.
  const methods: string[] = [];
  const host = new GrokSessionHost(() =>
    fakeAcp({
      methods,
      nextId: "fresh-1",
      promptResult: { stopReason: "error" },
    }),
  );
  let caught: Error | undefined;
  try {
    await host.prompt(
      {
        sessionId: "work-1",
        text: "hello",
        model: "grok-4.6",
        effort: "medium",
        mode: "ask",
        cwd: ROOT,
      },
      () => undefined,
    );
  } catch (error) {
    caught = error as Error;
  }
  host.disposeAll();
  assert.ok(caught, "bare error stopReason must reject the host promise");
  assert.match(caught?.message ?? "", /refus/i, `expected a refusal signal in the error message; got "${caught?.message}"`);
});

test("a legitimate answer that mentions the word 'error' still completes normally", async () => {
  // Belt-and-suspenders against the obvious false positive: the desk must not
  // mark a real answer as failed just because its prose contains the word
  // "error".
  const methods: string[] = [];
  const host = new GrokSessionHost(() =>
    fakeAcp({
      methods,
      nextId: "fresh-1",
      promptResult: {
        stopReason: "end_turn",
        content: [{ type: "text", text: "There was an error in my last plan; here is the fix." }],
      },
    }),
  );
  const result = await host.prompt(
    {
      sessionId: "work-1",
      text: "hello",
      model: "grok-4.6",
      effort: "medium",
      mode: "ask",
      cwd: ROOT,
    },
    () => undefined,
  );
  host.disposeAll();
  assert.equal(result.stopReason, "end_turn");
  assert.match(result.text, /There was an error in my last plan/);
});

test("Grok login detection runs in Electron main over IPC, not sandboxed preload", () => {
  const main = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  const preload = readFileSync(path.join(ROOT, "electron", "preload.ts"), "utf8");
  assert.match(main, /from "\.\/grok-login"/);
  assert.match(main, /ipcMain\.handle\("grok:detect-login"/);
  assert.match(main, /detectGrokLogin\(\)/);
  assert.match(preload, /ipcRenderer\.invoke\("grok:detect-login"/);
  // What the sandbox cannot afford is grok-login running here: it reads the
  // filesystem. A type-only `import("./grok-login")` inside a cast is erased
  // before the preload is bundled and costs it nothing, which is how codex and
  // claude are already typed. Forbidding the name outright instead of the value
  // import is what left Grok's bridge type a hand-copied literal, and the two
  // copies drifted.
  assert.doesNotMatch(preload, /^import[^(]*grok-login/m);
  assert.doesNotMatch(preload, /detectGrokLogin\(\)/);
  assert.doesNotMatch(preload, /node:fs|node:os|node:path/);
});

test("detectGrokLogin requires binary plus login artifact", () => {
  const files = new Set<string>();
  const missing = detectGrokLogin({
    env: { PATH: "" },
    homedir: "C:\\tmp\\no-home",
    platform: "win32",
    existsSync: (filePath) => files.has(filePath),
    pathDirs: [],
  });
  assert.equal(missing.connected, false);
  assert.equal(missing.binary, null);

  files.add("C:\\tmp\\home\\.grok\\bin\\grok.exe");
  files.add("C:\\tmp\\home\\.grok\\auth.json");
  const found = detectGrokLogin({
    env: { PATH: "" },
    homedir: "C:\\tmp\\home",
    platform: "win32",
    existsSync: (filePath) => files.has(filePath),
    pathDirs: [],
  });
  assert.equal(found.connected, true);
  assert.ok(found.binary?.endsWith("grok.exe"));
});

test("thought snapshots replace instead of stacking the same draft", () => {
  const first = "The user is asking what tools I have. This is a straightforward informational question.";
  const grown = `${first} Let me also check MCP tools.`;
  assert.equal(mergeThoughtText(first, grown), grown);
  assert.equal(mergeThoughtText(grown, first), grown);
  assert.equal(mergeThoughtText("Hello", " world"), "Hello world");
  const stacked = upsertThoughtMessage(
    upsertThoughtMessage([{ id: "a", role: "assistant", text: "", createdAt: 1 }], first),
    grown,
  );
  assert.equal(stacked.at(-1)?.text, grown);
  const doubled = `${first}\n\n${grown}\n\n${grown}`;
  assert.equal(collapseThoughtDisplay(doubled), grown);
  const shownTools = thoughtForReply({
    assistantThought: grown,
    thoughtMessages: [{ text: grown }],
    assistantText: `${first}\n\n### Tools\n- github`,
  });
  assert.equal(shownTools, grown);
  assert.doesNotMatch(shownTools, /asking what tools I have[\s\S]*asking what tools I have/);
});

test("later thinking does not shove an earlier hop down the live box", () => {
  const earlier =
    "I'll start by checking the Workhorse skills and chats, then look at how Review and Terminal are wired so we can add a clickable Workshop panel.";
  const later =
    "I have enough context. Let me implement: Got it — I've got the full plan locked in. I'll start by updating pane.ts to add the new WORKSHOP_PANE constant.";
  const grown =
    `${later} Once those are in place, I'll run the tests and update the docs as you outlined. Let me kick things off with the pane.ts change.`;
  assert.equal(stripRepeatedThought(`${later} ${earlier}`, earlier).includes("enough context"), true);
  assert.doesNotMatch(stripRepeatedThought(`${later} ${earlier}`, earlier), /checking the Workhorse skills/);
  assert.equal(thoughtGrows(later, grown), true);
  assert.equal(thoughtGrows(later, earlier), false);

  const replayed = playWorkEvents([
    { kind: "thought", text: earlier },
    { kind: "tool", tool: { toolCallId: "r1", title: "Read", status: "completed", detail: "pane.ts" } },
    { kind: "tool", tool: { toolCallId: "r2", title: "Read", status: "completed", detail: "SessionPane.tsx" } },
    { kind: "tool", tool: { toolCallId: "r3", title: "Read", status: "completed", detail: "WorkshopPanel.tsx" } },
    { kind: "tool", tool: { toolCallId: "r4", title: "Read", status: "completed", detail: "app.css" } },
    { kind: "thought", text: `${later} ${earlier}` },
    { kind: "thought", text: `${grown} ${earlier}` },
    {
      kind: "message",
      text: `${earlier}\n\nNext I'll list the workshop skill and live chats, then inspect how Review and Terminal open so Workshop can follow the same pattern.`,
    },
  ]);
  const live = replyWork(replayed, true);
  const thoughts = live.display.filter((step) => step.type === "thought");
  assert.equal(thoughts.length, 2);
  assert.match(thoughts[0]?.type === "thought" ? thoughts[0].text : "", /checking the Workhorse skills/);
  assert.match(thoughts[1]?.type === "thought" ? thoughts[1].text : "", /enough context/);
  assert.match(thoughts[1]?.type === "thought" ? thoughts[1].text : "", /Once those are in place/);
  assert.doesNotMatch(thoughts[1]?.type === "thought" ? thoughts[1].text : "", /checking the Workhorse skills/);

  const storeSrc = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(storeSrc, /grokThoughtQueue\.current\[event\.sessionId\] = mergeThoughtText\(/);
  assert.doesNotMatch(storeSrc, /grokThoughtQueue\.current\[event\.sessionId\]\s*=\s*\n?\s*\(grokThoughtQueue[\s\S]*\+ event\.text/);
});

test("thought rows stay distinct from assistant text", () => {
  const withBoth = upsertThoughtMessage(
    [{ id: "a", role: "assistant", text: "Hello", createdAt: 1 }],
    "reasoning…",
  );
  assert.equal(withBoth.length, 2);
  assert.equal(withBoth[0].text, "Hello");
  assert.equal(withBoth[1].kind, "thought");
  assert.equal(withBoth[1].text, "reasoning…");
  const grouped = groupTranscript([
    { id: "u", role: "user", text: "q", createdAt: 1 },
    { id: "a", role: "assistant", text: "Hello", createdAt: 2 },
    { id: "th", role: "system", kind: "thought", text: "hmm", createdAt: 3 },
  ]);
  assert.equal(grouped[1].type, "reply");
  if (grouped[1].type === "reply") {
    assert.equal(grouped[1].assistant.text, "Hello");
    assert.equal(grouped[1].thoughts[0]?.text, "hmm");
    assert.deepEqual(workStepKinds(grouped[1].steps), ["thought"]);
  }
});

function ingestClassifiedStream(updates: Record<string, unknown>[]): {
  trace: string[];
  events: WorkStreamEvent[];
  messages: ChatMessage[];
} {
  const trace: string[] = [];
  const events: WorkStreamEvent[] = [];
  for (const update of updates) {
    const classified = classifyAcpUpdate(update);
    trace.push(classified.kind);
    if (classified.kind === "thought" && classified.text) events.push({ kind: "thought", text: classified.text });
    else if (classified.kind === "tool") events.push({ kind: "tool", tool: classified.tool });
    else if (classified.kind === "message" && classified.text) events.push({ kind: "message", text: classified.text });
    else if (classified.kind === "compact") events.push({ kind: "compact", compact: classified.compact });
  }
  return { trace, events, messages: playWorkEvents(events) };
}

function replyWork(messages: ChatMessage[], live = false) {
  const blocks = groupTranscript([{ id: "u", role: "user" as const, text: "go", createdAt: 0 }, ...messages]);
  const reply = blocks.find((block) => block.type === "reply");
  if (reply?.type !== "reply") throw new Error("expected reply");
  const display = displayWorkSteps(reply, { live });
  return { reply, display, kinds: workStepKinds(reply.steps), shown: workStepKinds(display) };
}

test("work popout keeps think, tool, think in stream order across vendors", () => {
  const grok = ingestClassifiedStream([
    { sessionUpdate: "agent_thought_chunk", content: { text: "I'll list the chats first." } },
    { sessionUpdate: "agent_thought_chunk", content: { text: " Then I can name the live ones." } },
    { sessionUpdate: "tool_call", toolCallId: "t1", title: "List chats", status: "in_progress" },
    { sessionUpdate: "tool_call_update", toolCallId: "t1", title: "List chats", status: "completed" },
    { sessionUpdate: "agent_thought_chunk", content: { text: "Three are live. I'll answer now." } },
    { sessionUpdate: "agent_message_chunk", content: { text: "Here are the three live chats." } },
  ]);
  assert.deepEqual(grok.trace, ["thought", "thought", "tool", "tool", "thought", "message"]);
  const grokWork = replyWork(grok.messages);
  assert.deepEqual(grokWork.kinds, ["thought", "tool", "thought"]);
  assert.deepEqual(grokWork.shown, ["thought", "tool", "thought"]);
  assert.match(grokWork.display[0]?.type === "thought" ? grokWork.display[0].text : "", /list the chats/);
  assert.doesNotMatch(grokWork.display[0]?.type === "thought" ? grokWork.display[0].text : "", /Here are the three/);
  assert.equal(grokWork.reply.tools.length, 1);
  assert.match(grokWork.reply.assistant.text, /three live chats/);

  const claude = ingestClassifiedStream([
    {
      sessionUpdate: "agent_message_chunk",
      content: { type: "thinking", thinking: "I should read chats.ts before answering." },
    },
    { sessionUpdate: "tool_call", toolCallId: "c1", title: "Read", status: "completed", path: "src/lib/chats.ts" },
    {
      sessionUpdate: "agent_message_chunk",
      content: { type: "thinking", thinking: "The helper already groups by project." },
      _meta: { claudeCode: { kind: "thinking" } },
    },
    { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Chats already group by project." } },
  ]);
  assert.deepEqual(claude.trace, ["thought", "tool", "thought", "message"]);
  assert.deepEqual(replyWork(claude.messages).shown, ["thought", "tool", "thought"]);
  assert.match(replyWork(claude.messages).reply.assistant.text, /group by project/);

  const codex = ingestClassifiedStream([
    {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "I'll scan the sidebar chats." },
      _meta: { codex: { phase: "commentary" } },
    },
    { sessionUpdate: "tool_call", toolCallId: "x1", title: "List chats", status: "completed" },
    {
      sessionUpdate: "agent_message_chunk",
      content: { type: "reasoning", text: "Two archived rows can stay folded." },
    },
    {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "There are more chats below those." },
      _meta: { codex: { phase: "final_answer" } },
    },
  ]);
  assert.deepEqual(codex.trace, ["thought", "tool", "thought", "message"]);
  const codexWork = replyWork(codex.messages);
  assert.deepEqual(codexWork.shown, ["thought", "tool", "thought"]);
  assert.equal(codexWork.reply.assistant.text, "There are more chats below those.");
  assert.equal(
    classifyAcpUpdate({
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "I'll scan the sidebar chats." },
      _meta: { codex: { phase: "final_answer" } },
    }).kind,
    "message",
  );

  const tagged = peelThinkTags(
    "<think>I'll search the D drive first.</think>\n\nFound two folders.\n\n<mm:think>The Godot one is canonical.</mm:think>\nAllocated Space Battle.",
  );
  const mini = playWorkEvents([
    { kind: "thought", text: "I'll search the D drive first." },
    { kind: "tool", tool: { toolCallId: "m1", title: "Glob", status: "completed", detail: "D:\\Godot" } },
    { kind: "thought", text: "The Godot one is canonical." },
    { kind: "message", text: "Allocated Space Battle." },
  ]);
  assert.match(tagged.thought, /search the D drive/);
  assert.match(tagged.thought, /canonical/);
  assert.match(tagged.body, /Allocated Space Battle/);
  assert.doesNotMatch(tagged.body, /search the D drive/);
  const miniWork = replyWork(mini);
  assert.deepEqual(miniWork.shown, ["thought", "tool", "thought"]);
  assert.equal(miniWork.reply.assistant.text, "Allocated Space Battle.");

  const leaked = classifyAcpUpdate({
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text: "I'll inspect the workspace and then edit the file." },
  });
  assert.equal(leaked.kind, "message");
  const liveLeak = replyWork(
    playWorkEvents([{ kind: "message", text: "I'll inspect the workspace and then edit the file." }]),
    true,
  );
  assert.deepEqual(liveLeak.shown, ["thought"]);
  assert.equal(liveLeak.reply.assistant.text, "I'll inspect the workspace and then edit the file.");

  const toolWins = classifyAcpUpdate({
    sessionUpdate: "tool_call",
    toolCallId: "mix",
    title: "Read",
    content: { type: "thinking", thinking: "should not become a thought" },
  });
  assert.equal(toolWins.kind, "tool");

  const persisted = groupTranscript([
    { id: "u", role: "user", text: "hi", createdAt: 1 },
    { id: "a", role: "assistant", text: "Done.", thought: "Checking the process tree.", createdAt: 2 },
    { id: "t1", role: "system", kind: "tool", toolCallId: "1", text: "Read · completed — guide.md", createdAt: 3 },
  ]);
  assert.equal(persisted[1]?.type, "reply");
  if (persisted[1]?.type === "reply") {
    assert.deepEqual(workStepKinds(persisted[1].steps), ["tool"]);
    assert.deepEqual(workStepKinds(displayWorkSteps(persisted[1])), ["thought", "tool"]);
  }

  const liveTail = replyWork(
    playWorkEvents([
      { kind: "thought", text: "I'll read chats.ts." },
      { kind: "tool", tool: { toolCallId: "r1", title: "Read", status: "completed", detail: "chats.ts" } },
      { kind: "thought", text: "Now I can summarize." },
    ]),
    true,
  );
  assert.equal(liveTail.display.at(-1)?.type, "thought");
  assert.equal(liveTail.shown.at(-1), "thought");
  assert.equal(liveTail.shown[1], "tool");

  const seven = displayWorkSteps(
    groupTranscript(
      playWorkEvents([
        { kind: "thought", text: "I'll look around the desk first." },
        { kind: "tool", tool: { toolCallId: "a", title: "List tools", status: "completed", detail: "" } },
        { kind: "tool", tool: { toolCallId: "b", title: "List bots", status: "completed", detail: "" } },
        { kind: "tool", tool: { toolCallId: "c", title: "List projects", status: "completed", detail: "" } },
        { kind: "tool", tool: { toolCallId: "d", title: "List chats", status: "completed", detail: "" } },
        { kind: "tool", tool: { toolCallId: "e", title: "List skills", status: "completed", detail: "" } },
        { kind: "tool", tool: { toolCallId: "f", title: "Probe Runtime", status: "completed", detail: "" } },
        { kind: "tool", tool: { toolCallId: "g", title: "list_dir", status: "completed", detail: "" } },
        { kind: "thought", text: "Now I can summarize the interface." },
        { kind: "message", text: "Workhorse is a desktop agent shell." },
      ]),
    ).find((block) => block.type === "reply") as Extract<ReturnType<typeof groupTranscript>[number], { type: "reply" }>,
  );
  const folded = groupWorkRows(seven);
  assert.deepEqual(folded.map((row) => row.type), ["thought", "tools", "thought"]);
  assert.equal(folded.filter((row) => row.type === "tools").length, 1);
  assert.equal(folded[1]?.type === "tools" ? folded[1].items.length : 0, 7);
  assert.equal(isActiveWorkRow(folded, 0, true), false);
  assert.equal(isActiveWorkRow(folded, 1, true), false);
  assert.equal(isActiveWorkRow(folded, 2, true), true);
  assert.equal(isActiveWorkRow(folded, 2, false), false);

  const midTools = groupWorkRows(
    displayWorkSteps(
      groupTranscript(
        playWorkEvents([
          { kind: "thought", text: "I'll look around the desk first." },
          { kind: "tool", tool: { toolCallId: "a", title: "List tools", status: "completed", detail: "" } },
          { kind: "tool", tool: { toolCallId: "b", title: "List bots", status: "completed", detail: "" } },
        ]),
      ).find((block) => block.type === "reply") as Extract<ReturnType<typeof groupTranscript>[number], { type: "reply" }>,
    ),
  );
  assert.deepEqual(midTools.map((row) => row.type), ["thought", "tools"]);
  assert.equal(midTools[1]?.type === "tools" ? midTools[1].items.length : 0, 2);
  assert.equal(isActiveWorkRow(midTools, 0, true), false);
  assert.equal(isActiveWorkRow(midTools, 1, true), true);

  const hop = groupWorkRows([
    { type: "thought", id: "th1", text: "Hop to Alpha." },
    { type: "tool", message: { id: "t1", role: "system", kind: "tool", text: "List projects · completed", toolStatus: "completed", createdAt: 1 } },
    { type: "thought", id: "th2", text: "Now Beta." },
    { type: "tool", message: { id: "t2", role: "system", kind: "tool", text: "List chats · in_progress", toolStatus: "in_progress", createdAt: 2 } },
  ]);
  assert.deepEqual(hop.map((row) => row.type), ["thought", "tools", "thought", "tools"]);
  assert.equal(isActiveWorkRow(hop, 1, true), false);
  assert.equal(isActiveWorkRow(hop, 3, true), true);

  const parallel = groupWorkRows([
    {
      type: "tool",
      message: { id: "p1", role: "system", kind: "tool", text: "Read · in_progress", toolStatus: "in_progress", createdAt: 1 },
    },
    {
      type: "tool",
      message: { id: "p2", role: "system", kind: "tool", text: "Read · in_progress", toolStatus: "in_progress", createdAt: 2 },
    },
  ]);
  assert.equal(parallel.length, 1);
  assert.equal(parallel[0]?.type === "tools" ? parallel[0].items.length : 0, 2);

  const afterHop = groupWorkRows([
    {
      type: "tool",
      message: { id: "h1", role: "system", kind: "tool", text: "List projects · completed", toolStatus: "completed", createdAt: 1 },
    },
    {
      type: "tool",
      message: { id: "h2", role: "system", kind: "tool", text: "List chats · in_progress", toolStatus: "in_progress", createdAt: 2 },
    },
  ]);
  assert.equal(afterHop.length, 1);
  assert.equal(afterHop[0]?.type === "tools" ? afterHop[0].items.length : 0, 2);
  assert.equal(isActiveWorkRow(afterHop, 0, true), true);

  const blankBetween = groupWorkRows(
    displayWorkSteps(
      groupTranscript(
        playWorkEvents([
          { kind: "tool", tool: { toolCallId: "a", title: "List tools", status: "completed", detail: "" } },
          { kind: "thought", text: "   " },
          { kind: "tool", tool: { toolCallId: "b", title: "List bots", status: "completed", detail: "" } },
        ]),
      ).find((block) => block.type === "reply") as Extract<ReturnType<typeof groupTranscript>[number], { type: "reply" }>,
    ),
  );
  assert.equal(blankBetween.length, 1);
  assert.equal(blankBetween[0]?.type === "tools" ? blankBetween[0].items.length : 0, 2);

  const longHops: Parameters<typeof groupWorkRows>[0] = [];
  for (let i = 0; i < 8; i += 1) {
    longHops.push({ type: "thought", id: `th${i}`, text: `Hop ${i}.` });
    longHops.push({
      type: "tool",
      message: {
        id: `t${i}`,
        role: "system",
        kind: "tool",
        text: `Read · completed — f${i}.ts`,
        toolStatus: "completed",
        createdAt: i,
      },
    });
  }
  const packed = packWorkRows(groupWorkRows(longHops));
  assert.equal(packed.earlier.length, 11);
  assert.equal(packed.tail.length, 5);
  assert.match(earlierWorkLabel(packed.earlier), /Earlier · 6 thoughts · 5 tools/);
  assert.deepEqual(packWorkRows(groupWorkRows(longHops.slice(0, 4))).earlier, []);
  assert.deepEqual(packWorkRows(groupWorkRows(longHops.slice(0, 10))).earlier.length > 0, true);
});

test("vendor model caches drive the picker so Sol is first and new slugs need no hand edit", () => {
  assert.equal(defaultModel("codex").id, "gpt-5.6-sol");
  assert.equal(defaultModel("codex").name, "GPT-5.6-Sol");
  assert.equal(advertisedCodexWindow("gpt-5.6-sol", 272_000), 1_050_000);
  assert.equal(contextWindowFor("codex", "gpt-5.6-sol"), 1_050_000);
  assert.equal(defaultModel("claude").id, "claude-fable-5");
  assert.equal(contextWindowFor("claude", "claude-fable-5"), 1_000_000);
  assert.equal(contextWindowFor("claude", "claude-opus-5"), 1_000_000);
  assert.equal(contextWindowFor("claude", "claude-sonnet-5"), 1_000_000);
  assert.equal(contextWindowFor("claude", "claude-haiku-4-5"), 200_000);
  assert.equal(advertisedClaudeWindow("claude-opus-5", 200_000), 1_000_000);
  assert.equal(effortsFor("claude", "claude-sonnet-5").map((item) => item.id).includes("max"), true);
  const setup = readFileSync(path.join(ROOT, "src", "ui", "SessionSetup.tsx"), "utf8");
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  const main = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  const preloadSrc = readFileSync(path.join(ROOT, "electron", "preload.ts"), "utf8");
  const preloadBuiltPath = path.join(ROOT, "dist-electron", "preload.mjs");
  assert.match(setup, /modelsForPicker\(session\.provider\)/);
  assert.doesNotMatch(setup, /MODEL_CATALOG\[session\.provider\]/);
  assert.match(store, /listVendorModels/);
  assert.match(store, /applyVendorCatalog/);
  assert.match(main, /ipcMain\.handle\("models:list"/);
  assert.match(preloadSrc, /listVendorModels/);
  if (existsSync(preloadBuiltPath)) {
    assert.match(readFileSync(preloadBuiltPath, "utf8"), /models:list/);
  }

  const codex = parseCodexModelsCache(
    JSON.stringify({
      models: [
        {
          slug: "gpt-5.6-sol",
          display_name: "GPT-5.6-Sol",
          visibility: "list",
          context_window: 272000,
          supported_reasoning_levels: [{ effort: "low" }],
        },
        {
          slug: "gpt-5.6-sol-wm",
          display_name: "GPT-5.6-Sol-WM",
          visibility: "hide",
          context_window: 272000,
        },
        {
          slug: "gpt-5.6-terra",
          display_name: "GPT-5.6-Terra",
          visibility: "list",
          context_window: 272000,
          supported_reasoning_levels: [{ effort: "medium" }],
        },
        { slug: "codex-auto-review", display_name: "Codex Auto Review", visibility: "hide" },
      ],
    }),
  );
  assert.deepEqual(
    codex.map((model) => model.id),
    ["gpt-5.6-sol", "gpt-5.6-terra"],
  );
  assert.equal(codex[0]?.name, "GPT-5.6-Sol");
  assert.equal(codex[0]?.contextWindow, 1_050_000);
  assert.deepEqual(codex[0]?.reasoningLevels?.map((item) => item.id), ["low"]);

  const grok = parseGrokModelsCache(
    JSON.stringify({
      models: {
        "grok-4.6": { info: { id: "grok-4.6", name: "Grok 4.6", context_window: 500000, hidden: false, supports_reasoning_effort: true } },
        "grok-4.5": { info: { id: "grok-4.5", name: "Grok 4.5", context_window: 500000, hidden: false, supports_reasoning_effort: true } },
      },
    }),
  );
  assert.deepEqual(
    grok.map((model) => model.id),
    ["grok-4.6", "grok-4.5"],
  );

  const cursor = parseCursorModelsOutput(
    "Available models\n\nauto - Auto (default)\ncomposer-2.5 - Composer 2.5 (current)\ncursor-grok-4.6-high - Cursor Grok 4.6\n",
  );
  assert.deepEqual(cursor.map((model) => model.id), ["auto", "composer-2.5", "cursor-grok-4.6-high"]);
  assert.equal(cursor[0]?.name, "Auto");
  assert.deepEqual(
    reconcileCursorModels(cursor).map((model) => model.id),
    ["composer-2.5", "auto", "cursor-grok-4.6"],
  );
  assert.ok(reconcileCursorModels(cursor).find((model) => model.id === "cursor-grok-4.6")?.aliases?.includes("cursor-grok-4.6-high"));

  const missing = listVendorModels({
    env: {},
    homedir: path.join(ROOT, "does-not-exist"),
    existsSync: () => false,
    readFile: () => {
      throw new Error("should not read");
    },
  });
  assert.equal(missing.codex[0]?.id, "gpt-5.6-sol");
  assert.deepEqual(missing.grok.map((model) => model.id), ["grok-4.7", "grok-4.6", "grok-4.5"]);
  assert.equal(MODEL_CATALOG.grok.some((model) => model.id === "grok-build"), false);

  const cursorRenamed = listVendorModels({
    env: {},
    homedir: path.join(ROOT, "does-not-exist"),
    existsSync: () => false,
    readFile: () => "",
    cursorModelsOutput: "auto-next - Auto\ncomposer-2.6 - Composer 2.5\n",
  });
  assert.deepEqual(
    [...cursorRenamed.cursor.map((model) => model.id)].sort(),
    ["auto-next", "composer-2.6"],
  );

  const home = "C:\\home";
  const files: Record<string, string> = {
    [path.join(home, ".codex", "models_cache.json")]: JSON.stringify({
      models: [
        { slug: "gpt-5.6-sol", display_name: "GPT-5.6-Sol", visibility: "list", context_window: 272000 },
        { slug: "gpt-5.6-luna", display_name: "GPT-5.6-Luna", visibility: "list", context_window: 272000 },
      ],
    }),
    [path.join(home, ".grok", "models_cache.json")]: JSON.stringify({
      models: {
        "grok-4.6": { info: { id: "grok-4.6", name: "Grok 4.6", context_window: 500000 } },
      },
    }),
  };
  const live = listVendorModels({
    env: {},
    homedir: home,
    existsSync: (file) => Boolean(files[file]),
    readFile: (file) => files[file] ?? "",
  });
  assert.deepEqual(
    live.codex.map((model) => model.id),
    ["gpt-5.6-sol", "gpt-5.6-luna"],
  );
  assert.deepEqual(
    live.grok.map((model) => model.id),
    ["grok-4.6"],
  );

  const legacyGrokCache = listVendorModels({
    env: {},
    homedir: home,
    existsSync: (file) => file === path.join(home, ".grok", "models_cache.json"),
    readFile: () => JSON.stringify({
      models: { "grok-build": { info: { id: "grok-build", name: "Grok Build" } } },
    }),
  });
  assert.deepEqual(legacyGrokCache.grok.map((model) => [model.id, model.name]), [["grok-4.7", "Grok 4.7"]]);
  assert.equal(normalizeModelId("grok", "grok-build"), "grok-4.7");

  try {
    applyVendorCatalog(live);
    assert.equal(defaultModel("codex").id, "gpt-5.6-sol");
    assert.equal(defaultModel("codex").name, "GPT-5.6-Sol");
  } finally {
    resetVendorCatalog();
  }
});

test("vendor preface lists extra folders and references, not cwd", () => {
  const preface = buildVendorPreface({
    cwd: "C:\\proj\\app",
    folders: ["C:\\proj\\app", "C:\\proj\\docs"],
    references: [{ kind: "url", value: "https://example.com", label: "Spec" }],
  });
  assert.match(preface, /Working directory: C:\\proj\\app/);
  assert.match(preface, /C:\\proj\\docs/);
  assert.match(preface, /already on this project/);
  assert.doesNotMatch(preface, /^- C:\\proj\\app$/m);
  assert.match(preface, /url: https:\/\/example.com/);
  const onlyCwd = buildVendorPreface({ cwd: "C:\\proj\\app", folders: ["C:\\proj\\app"], references: [] });
  assert.match(onlyCwd, /Working directory: C:\\proj\\app/);
  assert.equal(withVendorPreface("Hi", preface).startsWith(preface), true);
  const session = buildSessionPreface({ cwd: "C:\\proj\\app", folders: ["C:\\proj\\app"], references: [] });
  assert.match(session, new RegExp(WORKHORSE_SESSION_RULES.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(session, /This chat’s live desk limits/);
  assert.match(session, /Working directory: C:\\proj\\app/);
  const machine = buildSessionPreface({
    cwd: "C:\\proj\\app",
    folders: ["C:\\proj\\app"],
    references: [],
    mode: "ask",
    sandbox: "off",
    surface: "http",
  });
  assert.match(machine, /Permission: Ask/);
  assert.match(machine, /full machine access, subject to Permission/);
  assert.match(machine, /workhorse_create_project/);
  assert.match(machine, /exact name/);
  const noFolder = buildVendorPreface({ cwd: "", folders: [], references: [] });
  assert.match(noFolder, /No project folder is linked/);
  assert.match(noFolder, /This turn still runs from the desk base/);
  assert.match(noFolder, /workhorse_create_project/);
  assert.match(noFolder, /Do not refuse because no folder is linked/);
  assert.match(noFolder, /Sandbox Off can take any absolute path/);
  assert.doesNotMatch(noFolder, /app working directory/);
  const boxed = buildSessionPreface({
    cwd: "C:\\proj\\app",
    folders: ["C:\\proj\\app"],
    references: [],
    mode: "ask",
    sandbox: "read-only",
  });
  assert.match(boxed, /Read-only/);
  assert.match(boxed, /You cannot write files this turn/);
  assert.match(boxed, /workhorse_request_permission/);
  assert.match(boxed, /override any earlier message/);
  const asked = composeVendorPrompt("Do a code write for me please", boxed, "session/load", {
    mode: "ask",
    sandbox: "read-only",
  });
  assert.match(asked, /workhorse_request_permission/);
  assert.match(asked, /Do a code write for me please/);
  assert.match(asked, /live desk limits/);
  const opened = composeVendorPrompt("Do a code write for me please", boxed, "session/load", {
    mode: "ask",
    sandbox: "off",
  });
  assert.match(opened, /Writes are allowed this turn/);
  assert.match(opened, /Do not offer to lower Permission or Sandbox/);
  assert.doesNotMatch(opened, /You cannot write files this turn/);
  const later = composeVendorPrompt("ok continue", boxed, "session/load", { mode: "ask", sandbox: "read-only" });
  assert.match(later, /You cannot write files this turn/);
  const withDesk = buildSessionPreface({
    cwd: "C:\\proj\\app",
    folders: ["C:\\proj\\app"],
    references: [],
    desk: {
      title: "Preview Query",
      projectName: "Walk Test",
      sidebar: "Grok 4.6 · Medium · Ask",
      preview: "Hey — I'm here and ready.",
      crew: "Crew on this chat: Wanda · skies (idle)",
    },
  });
  assert.match(withDesk, /Title: Preview Query/);
  assert.match(withDesk, /Project: Walk Test/);
  assert.match(withDesk, /Sidebar subtitle/);
  assert.match(withDesk, /Preview \(last message snippet\): Hey — I'm here and ready\./);
  assert.match(withDesk, /Crew on this chat: Wanda · skies \(idle\)/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /buildSessionPreface/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /visibleText: firstUserText\(\{ messages: working \}\) \|\| originalText \|\| images\[0\]\?\.name \|\| "Image"/);
  for (const host of ["grok-host.ts", "codex-host.ts", "claude-host.ts", "cursor-host.ts"]) {
    assert.match(readFileSync(path.join(ROOT, "electron", host), "utf8"), /input\.visibleText/);
  }
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /applySessionModelChange/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /vendorSessionForSend/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /session\.model !== model/);
});

test("switching This-chat vendor drops the previous vendor session", () => {
  const base = normalizeSession({
    id: "sess_1",
    provider: "codex",
    model: "gpt-5.6-sol",
    effort: "medium",
    mode: "ask",
    vendorSessionId: "codex-acp-1",
    vendorProvider: "codex",
    status: "running",
    messages: [{ id: "u", role: "user", text: "test", createdAt: 1 }],
  });
  assert.ok(base);
  const live = { ...base!, status: "running" as const, vendorSessionId: "codex-acp-1", vendorProvider: "codex" as const };
  const grok = applySessionModelChange(live, {
    provider: "grok",
    model: "grok-4.6",
    effort: "medium",
  });
  assert.equal(grok.provider, "grok");
  assert.equal(grok.model, "grok-4.6");
  assert.equal(grok.vendorSessionId, undefined);
  assert.equal(grok.vendorProvider, undefined);
  assert.equal(grok.status, "idle");
  assert.equal(vendorSessionForSend(grok), undefined);
  assert.equal(vendorSessionForSend(live), "codex-acp-1");
  assert.equal(vendorSessionForSend({ provider: "grok", vendorSessionId: "codex-acp-1", vendorProvider: "codex" }), undefined);
  const same = applySessionModelChange(live, {
    provider: "codex",
    model: "gpt-5.6-terra",
    effort: "high",
    customBotId: undefined,
  });
  assert.equal(same.vendorSessionId, undefined, "a new model must not keep talking to the previous vendor session");
  assert.equal(same.status, "idle");
  const effortOnly = applySessionModelChange(live, {
    provider: "codex",
    model: live.model,
    effort: "high",
    customBotId: undefined,
  });
  assert.equal(effortOnly.vendorSessionId, undefined, "High is a new turn; the old session would ignore it");
  assert.equal(effortOnly.status, "idle");
  const unchanged = applySessionModelChange(live, {
    provider: "codex",
    model: live.model,
    effort: live.effort,
    customBotId: live.customBotId,
  });
  assert.equal(unchanged.vendorSessionId, "codex-acp-1");
  assert.equal(unchanged.status, "running");
  const planned = applySessionPolicyChange(base!, { mode: "plan" });
  assert.equal(planned.mode, "plan");
  assert.equal(planned.vendorSessionId, undefined);
  const boxed = applySessionPolicyChange(base!, { sandbox: "read-only" });
  assert.equal(boxed.sandbox, "read-only");
  assert.equal(boxed.vendorSessionId, undefined);
  assert.equal(formatChatSidebar({ provider: "grok", model: "grok-4.6", effort: "medium", mode: "ask" }), "Grok 4.6 · Medium · Ask");
  assert.equal(formatChatSidebar({ provider: "grok", model: "grok-4.6", effort: "high", mode: "always-approve" }), "Grok 4.6 · High");
  assert.equal(
    workerSidebarLabel({
      id: "worker_terra",
      projectId: null,
      parentId: "orchestrator",
      provider: "codex",
      model: "gpt-5.6-terra",
      effort: "medium",
      title: "Certify Saga candidate",
      mode: "always-approve",
      sandbox: "off",
      status: "idle",
      contextUsed: 0,
      messages: [],
      agentRun: { status: "completed", startedAt: 1, isolation: "worktree" },
    }),
    "GPT-5.6-Terra · Medium · Always · Done",
  );
  assert.equal(
    workerSidebarLabel({
      id: "worker_takeover",
      projectId: null,
      parentId: "orchestrator",
      provider: "codex",
      model: "gpt-5.6-terra",
      effort: "medium",
      title: "Certify Saga candidate",
      mode: "always-approve",
      sandbox: "off",
      status: "idle",
      contextUsed: 0,
      messages: [],
      agentRun: {
        status: "completed",
        startedAt: 1,
        isolation: "worktree",
        executionOwner: "parent",
        takeoverReason: "Parent applied patch after handing the work to Workhorse.",
      },
    }),
    "GPT-5.6-Terra · Medium · Always",
  );
  assert.equal(
    workerSidebarLabel({
      id: "worker_pass_2",
      projectId: null,
      parentId: "orchestrator",
      provider: "claude",
      model: "claude-sonnet-4-6",
      effort: "medium",
      title: "Wren · Verify repairs",
      mode: "always-approve",
      sandbox: "off",
      status: "running",
      contextUsed: 0,
      messages: [],
      agentRun: {
        status: "running",
        startedAt: 2,
        isolation: "shared",
        mission: {
          id: "mission_1",
          mode: "adaptive",
          objective: "Finish repairs",
          acceptanceCriteria: ["Tests pass"],
          iteration: 2,
          maxIterations: 3,
          previousWorkerIds: ["worker_pass_1"],
          phase: "review",
        },
      },
    }),
    "Sonnet 4.6 · Medium · Always",
  );
  const listed = catalogSessions({
    sessions: [
      {
        id: "sess_1",
        title: "Preview Query",
        provider: "grok",
        model: "grok-4.6",
        effort: "medium",
        mode: "ask",
        messages: [
          { role: "user", text: "test" },
          { role: "assistant", text: "Hey — I'm here and ready. What would you like to work on?" },
        ],
      },
    ],
  });
  assert.equal(listed[0]?.sidebar, "Grok 4.6 · Medium · Ask");
  assert.match(listed[0]?.preview ?? "", /Hey — I'm here and ready/);
});

test("desk-bot requests get a turn hint instead of a source dive", () => {
  assert.equal(looksLikeDeskBotRequest("Set up MiniMax"), true);
  assert.equal(looksLikeDeskBotRequest("add another llm please"), true);
  assert.equal(looksLikeDeskBotRequest("implement the MiniMax adapter"), false);
  assert.equal(looksLikeDeskBotRequest("read workhorse-mcp and fix setup"), false);
  assert.equal(withDeskBotHint("Set up MiniMax").startsWith(DESK_BOT_TURN_HINT), true);
  assert.equal(looksLikeSpawnRequest("Summon multiple subagents to scrape all these systems"), true);
  assert.equal(looksLikeSpawnRequest("please spawn subagents"), true);
  assert.equal(looksLikeSpawnRequest("rename the project"), false);
  assert.equal(looksLikeGoalCommand("/goal ship the backlog"), true);
  assert.equal(looksLikeSpawnRequest("/goal ship the backlog"), false);
  // A goal whose objective asks for helpers is the user asking for desk
  // workers. Blocking every /goal meant "assign bots ... create and drive the
  // bots" ran solo: 504 tool calls, 0 workers, on 2026-08-18.
  assert.equal(looksLikeSpawnRequest("/goal assign skeptic verifier subagents"), true);
  assert.equal(withSpawnHint("/goal assign skeptic and spawn subagents").startsWith(SPAWN_TURN_HINT), true);
  assert.equal(withSpawnHint("Summon multiple subagents").startsWith(SPAWN_TURN_HINT), true);
  const spawnAsk = composeVendorPrompt("Summon multiple subagents", WORKHORSE_SESSION_RULES, "session/load");
  assert.match(spawnAsk, /canCall/);
  assert.match(spawnAsk, /do not name it/);
  assert.match(spawnAsk, /API key is already on the desk/);
  const loaded = composeVendorPrompt("Set up MiniMax", WORKHORSE_SESSION_RULES, "session/load");
  assert.match(loaded, /workhorse_list_bots/);
  assert.match(loaded, /Set up MiniMax/);
  const fresh = composeVendorPrompt("hi", WORKHORSE_SESSION_RULES, "session/new");
  assert.equal(fresh.startsWith("hi\n\nWorkhorse private operating context follows."), true);
  assert.match(fresh, new RegExp(WORKHORSE_SESSION_RULES.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(fresh, new RegExp(DESK_BOT_TURN_HINT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  const visible = "Fix the body bag placement behavior";
  const transformed = composeVendorPrompt(
    `Internal driver for this turn.\n\n${visible}`,
    WORKHORSE_SESSION_RULES,
    "session/new",
    undefined,
    visible,
  );
  assert.equal(transformed.startsWith(visible), true);
  assert.equal(transformed.split(visible).length - 1, 1);
  assert.ok(transformed.indexOf("Internal driver for this turn") > transformed.indexOf(visible));
  assert.equal(looksLikePreviewQuestion("What does the preview message say?"), true);
  assert.equal(looksLikePreviewQuestion("hi"), false);
  const previewAsk = composeVendorPrompt("What does the preview message say?", WORKHORSE_SESSION_RULES, "session/load");
  assert.match(previewAsk, new RegExp(PREVIEW_TURN_HINT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("a handoff request puts the handoff text in the reply", () => {
  const ask = "create a handoff for all of this so we can keep working on teh results";
  const followUp = "what does? where is the handoff? you didn't actually share it....";
  const complaint = "This shouldn't happen... the output has no handoff?";
  assert.equal(looksLikeHandoffRequest(ask), true);
  assert.equal(looksLikeHandoffRequest(followUp), true);
  assert.equal(looksLikeHandoffRequest(complaint), true);
  assert.equal(looksLikeHandoffRequest("hand this work off to agents"), false);
  assert.equal(looksLikeHandoffRequest("Read the config and tell me what it sets."), false);
  assert.equal(looksLikeHandoffRequest("ROLE: worker\nFOLDER: /proj\n\ncreate a handoff"), false);
  assert.equal(withHandoffHint(ask).startsWith(HANDOFF_TURN_HINT), true);
  assert.equal(withHandoffHint("Read the config."), "Read the config.");
  const loaded = composeVendorPrompt(ask, WORKHORSE_SESSION_RULES, "session/load");
  assert.match(loaded, /This reply is the handoff/);
  assert.match(loaded, /paste that same text in the reply/);
  const fresh = composeVendorPrompt(ask, WORKHORSE_SESSION_RULES, "session/new", undefined, ask);
  assert.equal(fresh.startsWith(ask), true);
  assert.match(fresh, /This reply is the handoff/);
});

test("composer + pins Orchestrate, Mission, and Debug and those modes inject their protocol", () => {
  assert.equal(crewModeLabel("orchestrate"), "Orchestrate");
  assert.equal(crewModeLabel("mission"), "Mission");
  assert.equal(crewModeLabel("debug"), "Debug");
  assert.deepEqual(toggleCrewMode(undefined, "orchestrate"), ["orchestrate"]);
  assert.equal(toggleCrewMode(["orchestrate"], "orchestrate"), undefined);
  assert.deepEqual(toggleCrewMode(["orchestrate"], "mission"), ["orchestrate", "mission"]);
  assert.deepEqual(toggleCrewMode(["orchestrate", "mission"], "mission"), ["orchestrate"]);
  assert.deepEqual(orderedCrewModes(["mission", "orchestrate"]), ["orchestrate", "mission"]);
  assert.deepEqual(orderedCrewModes(["debug", "mission", "orchestrate"]), ["orchestrate", "mission", "debug"]);

  const review = "Review this folder and ship the report";
  assert.equal(withCrewModeHint(review), review);
  const orchestrated = withCrewModeHint(review, "orchestrate");
  assert.ok(orchestrated.startsWith(ORCHESTRATE_MODE_HINT));
  assert.match(orchestrated, new RegExp(SPAWN_TURN_HINT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(orchestrated, /Review this folder and ship the report/);
  const missioned = withCrewModeHint(review, "mission");
  assert.ok(missioned.startsWith(MISSION_MODE_HINT));
  assert.match(MISSION_MODE_HINT, /not a request to spawn or summon agents/);
  assert.match(missioned, /workhorse_continue_mission/);
  // Mission spawns a wave and continues the rest, so it needs the spawn law.
  // It used to take that law for free, from the bible every desk chat opened
  // with; since S11 held the law out of the core, this pin asks for it by name.
  assert.match(missioned, new RegExp(SPAWN_TURN_HINT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.ok(missioned.indexOf(MISSION_MODE_HINT) < missioned.indexOf(SPAWN_TURN_HINT));
  const both = withCrewModeHint(review, ["orchestrate", "mission"]);
  assert.ok(both.startsWith(ORCHESTRATE_MODE_HINT));
  assert.match(both, new RegExp(MISSION_MODE_HINT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(both, new RegExp(SPAWN_TURN_HINT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

  const workerBrief = "ROLE: worker\nFOLDER: /repo\nDo not spawn.\nRead README.md";
  assert.equal(withCrewModeHint(workerBrief, "orchestrate"), workerBrief);
  assert.equal(withCrewModeHint(review, "orchestrate", "worker"), review);
  assert.equal(withCrewModeHint(review, "mission", "auditor"), review);

  const composed = composeVendorPrompt(review, WORKHORSE_SESSION_RULES, "session/load", { crewMode: "orchestrate" });
  assert.match(composed, /You are the orchestrator this turn/);
  assert.match(composed, /workhorse_spawn_agent/);
  assert.match(composed, /canCall/);
  const composedMission = composeVendorPrompt(review, WORKHORSE_SESSION_RULES, "session/load", { crewMode: "mission" });
  assert.match(composedMission, /workhorse_continue_mission/);
  assert.match(composedMission, /The user asked you to spawn or summon agents/);
  const craft = "Brother you just put some weird wings on it, please make this unique different using the other crafts as references to create your perfect craft";
  assert.equal(looksLikeSpawnRequest(craft), false);
  const composedCraft = composeVendorPrompt(craft, WORKHORSE_SESSION_RULES, "session/load", { crewMode: "mission" });
  assert.match(composedCraft, /The user selected Mission on this chat/);
  assert.match(composedCraft, /The user asked you to spawn or summon agents/);
  const composedSpawnMission = composeVendorPrompt(
    "please spawn subagents to review this",
    WORKHORSE_SESSION_RULES,
    "session/load",
    { crewMode: "mission" },
  );
  assert.match(composedSpawnMission, /The user asked you to spawn or summon agents/);
  const composedBoth = composeVendorPrompt(review, WORKHORSE_SESSION_RULES, "session/load", {
    crewMode: ["orchestrate", "mission"],
  });
  assert.match(composedBoth, /You are the orchestrator this turn/);
  assert.match(composedBoth, /workhorse_continue_mission/);
  const debugged = withCrewModeHint(review, "debug");
  assert.ok(debugged.startsWith(DEBUG_MODE_HINT));
  assert.match(debugged, /expected versus observed/);
  assert.doesNotMatch(debugged, /workhorse_spawn_agent/);
  assert.equal(orchestrationEnabled(["debug"]), false);
  assert.equal(orchestrationEnabled(["orchestrate"]), true);
  const debugWorker = formatWorkerPrompt({ fromTitle: "Parent", text: "Fix stale output", folder: "/repo", debug: true });
  assert.match(debugWorker, /DEBUG EXECUTION:/);
  assert.match(debugWorker, /BASELINE, REPRODUCTION, CAUSE, CHANGE, VERIFICATION, HEAD, and STATUS/);
  const debugAuditor = vendorTextForSpawn({ role: "auditor", fromTitle: "Parent", text: "npm test", folder: "/repo", debug: true });
  assert.match(debugAuditor, /Fail instead of grading the wrong source/);
  const plain = composeVendorPrompt(review, WORKHORSE_SESSION_RULES, "session/load");
  assert.doesNotMatch(plain, new RegExp(ORCHESTRATE_MODE_HINT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(plain, /workhorse_continue_mission/);

  const composer = readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8");
  assert.match(composer, /composer-plus-menu/);
  assert.match(composer, /Orchestrate/);
  assert.match(composer, /Mission/);
  assert.match(composer, /Debug/);
  assert.match(composer, /Attach/);
  assert.match(composer, /Files or folders/);
  assert.match(composer, /plus-icon orchestrate/);
  assert.match(composer, /plus-icon mission/);
  assert.match(composer, /plus-icon debug/);
  assert.match(composer, /plus-icon attach/);
  assert.match(composer, /plus-copy/);
  assert.match(composer, /plus-row orchestrate/);
  assert.doesNotMatch(composer, /plus-check/);
  assert.match(composer, /composer-crew-chip more/);
  assert.match(composer, /crew-more-count/);
  assert.match(composer, /composer-crew-inner/);
  assert.match(composer, /setCrewWidth/);
  assert.match(composer, /crewLeaving/);
  assert.match(composer, /onTransitionEnd/);
  assert.match(composer, /setCrewOpen\(true\)/);
  assert.match(composer, /CrewModeIcon/);
  assert.match(composer, /attachFromMenu/);
  assert.match(composer, /pickAttach/);
  assert.doesNotMatch(composer, /Attach files/);
  assert.doesNotMatch(composer, /Attach folder/);
  assert.doesNotMatch(composer, /webkitdirectory/);
  assert.match(
    composer,
    /pickCrewMode\("orchestrate"\)[\s\S]*pickCrewMode\("mission"\)[\s\S]*pickCrewMode\("debug"\)[\s\S]*attachFromMenu\(\)/,
  );
  assert.match(readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8"), /attach:pick/);
  assert.match(readFileSync(path.join(ROOT, "electron", "preload.ts"), "utf8"), /pickAttach/);
  assert.match(composer, /composer-crew-chip/);
  assert.match(composer, /setCrewMode\(toggleCrewMode/);
  const css = deskCss();
  assert.match(css, /\.composer-plus-menu/);
  assert.match(css, /\.plus-icon\.orchestrate/);
  assert.match(css, /\.plus-icon\.mission/);
  assert.match(css, /\.plus-icon\.debug/);
  assert.match(css, /\.plus-icon\.attach/);
  assert.match(css, /\.plus-copy/);
  assert.match(css, /\.plus-row\.orchestrate\[aria-checked="true"\]/);
  assert.match(css, /\.plus-row\.mission\[aria-checked="true"\]/);
  assert.match(css, /\.plus-row\.debug\[aria-checked="true"\]/);
  assert.match(css, /\.composer-crew-chip\.more/);
  assert.match(css, /\.crew-more-count/);
  assert.match(css, /\.composer-crew \{[\s\S]*transition:\s*width/);
  assert.match(css, /@keyframes crew-chip-in/);
  assert.match(css, /@keyframes crew-chip-out/);
  assert.match(css, /\.composer-crew\.leaving/);
  assert.match(css, /\.composer-attach \{[\s\S]*?height:\s*32px/);
  assert.match(css, /\.setup-trigger \{[\s\S]*?height:\s*32px/);
  assert.match(css, /\.composer-crew-chip/);
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /crewModes: session\.crewModes/);
  assert.match(store, /setCrewMode/);
  assert.match(store, /debug: parent\.crewModes\?\.includes\("debug"\) === true/);
  assert.match(readFileSync(path.join(ROOT, "electron", "grok-host.ts"), "utf8"), /crewMode: input\.crewModes/);
  assert.match(readFileSync(path.join(ROOT, "electron", "claude-host.ts"), "utf8"), /crewMode: input\.crewModes/);
  assert.match(readFileSync(path.join(ROOT, "electron", "codex-host.ts"), "utf8"), /crewMode: input\.crewModes/);
  assert.match(readFileSync(path.join(ROOT, "electron", "cursor-host.ts"), "utf8"), /crewMode: input\.crewModes/);
  assert.match(readFileSync(path.join(ROOT, "electron", "custom-host.ts"), "utf8"), /withCrewModeHint/);
  assert.match(readFileSync(path.join(ROOT, "docs", "FEATURES.md"), "utf8"), /Composer \+ menu/);
  assert.match(readFileSync(path.join(ROOT, "docs", "FEATURES.md"), "utf8"), /not a spawn request/);
});

test("desk-enforced orchestrator vs worker lineup", async () => {
  assert.equal(looksLikeSpawnRequest("Summon multiple subagents to scrape all these systems"), true);
  assert.equal(looksLikeSpawnRequest("PLease call subagents to strip threw the project"), true);

  const workerBrief = formatWorkerPrompt({
    fromTitle: "PLease call subagents to strip threw...",
    text: "You are a MiniMax sub-agent spawned by the Workhorse MiniMax chat.\n\nYour slice: PROJECT IDENTITY & BUILD CONFIG.\n\nRead README.md",
    folder: "D:\\Godot\\Projects\\demo-game",
    project: "Spaceship battles",
    slice: "Review project identity and docs",
    vendor: "MiniMax",
    skills: [{ name: "codex:play-release", file: "/skills/play-release/SKILL.md" }],
    capabilities: ["Godot Android billing"],
  });
  assert.equal(looksLikeWorkerBrief(workerBrief), true);
  assert.match(workerBrief, /ROLE: worker/);
  assert.match(workerBrief, /D:\\Godot\\Projects\\demo-game/);
  assert.match(workerBrief, /one quick-route helper/);
  assert.match(workerBrief, /SKILLS: codex:play-release @ \/skills\/play-release\/SKILL\.md/);
  assert.match(workerBrief, /CAPABILITIES: Godot Android billing/);
  assert.match(workerBrief, /Read every listed SKILL\.md fully before acting/);
  assert.match(workerBrief, /Read README\.md/);
  assert.doesNotMatch(workerBrief, /From another Workhorse agent/);
  assert.equal(looksLikeSpawnRequest(workerBrief), false);
  assert.equal(withSpawnHint(workerBrief), workerBrief);
  assert.equal(withSpawnHint(workerBrief, "worker"), workerBrief);
  assert.equal(withCustomPeerHint(workerBrief), workerBrief);
  assert.doesNotMatch(composeVendorPrompt(workerBrief, WORKHORSE_SESSION_RULES, "session/load"), new RegExp(SPAWN_TURN_HINT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  const workerTurn = composeVendorPrompt(
    "You are a MiniMax sub-agent spawned — call workhorse_spawn_agent",
    WORKER_SESSION_RULES,
    "session/load",
    { role: "worker" },
  );
  assert.doesNotMatch(workerTurn, new RegExp(SPAWN_TURN_HINT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(workerTurn, new RegExp(CUSTOM_HTTP_PEER_HINT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

  const unfiledBrief = formatWorkerPrompt({
    fromTitle: "Walt",
    text: "Audit the linked dashboard.",
    folder: "/workspace/mission-control/dashboard",
  });
  assert.match(unfiledBrief, /PROJECT: Unfiled chat/);
  assert.match(unfiledBrief, /FOLDER: \/workspace\/mission-control\/dashboard/);
  assert.doesNotMatch(unfiledBrief, /PROJECT:.*stop and say so/);
  assert.equal(workerReportedBlocked("STATUS: blocked\nBlocker: project binding is missing"), true);
  assert.equal(workerReportedBlocked("Mission status: blocked."), true);
  assert.equal(workerReportedBlocked("Status: completed."), false);
  assert.equal(workerReportedBlocked("The task mentioned STATUS: blocked inline, but the work completed."), false);

  assert.equal(isSpawnOnlyPrompt("please spawn MiniMax"), true);
  assert.equal(isSpawnOnlyPrompt("call subagents"), true);
  assert.equal(isSpawnOnlyPrompt("PLease call subagents to strip threw the project and give an indepth review on what it is"), true);
  assert.equal(isSpawnOnlyPrompt("Read project.godot and say what this game is."), false);
  assert.equal(isSpawnOnlyPrompt(workerBrief), false);

  const catalog = [
    { name: "list_dir" },
    { name: "workhorse_spawn_agent" },
    { name: "workhorse_await_agents" },
    { name: "workhorse_request_vendor" },
    { name: "workhorse_list_bots" },
    { name: "workhorse_read_chat" },
  ];
  assert.deepEqual(
    toolsForDeskRole(catalog, "orchestrator").map((tool) => tool.name),
    catalog.map((tool) => tool.name),
  );
  assert.deepEqual(
    toolsForDeskRole(catalog, "worker").map((tool) => tool.name),
    ["list_dir", "workhorse_spawn_agent", "workhorse_await_agents", "workhorse_read_chat"],
  );

  // Since S11 every caller is held to the turn it spawned on, so these carry
  // the pin the folder rules were always tested under.
  const turn = { text: "Read project.godot and say what this game is.", crewModes: ["orchestrate"] };
  const bound = admitSpawn({
    parent: { parentId: null },
    projectFolder: "D:\\Godot\\Projects\\demo-game",
    prompt: "Read project.godot and say what this game is.",
    turn,
  });
  assert.equal(bound.ok, true);
  if (bound.ok) assert.equal(bound.cwd, "D:\\Godot\\Projects\\demo-game");

  const unbound = admitSpawn({
    parent: { parentId: null },
    prompt: "Read project.godot and say what this game is.",
    turn,
  });
  assert.equal(unbound.ok, false);
  if (!unbound.ok) assert.equal(unbound.error, UNBOUND_SPAWN_ERROR);
  assert.match(UNBOUND_SPAWN_ERROR, /workhorse_create_project/);
  assert.match(UNBOUND_SPAWN_ERROR, /Do not refuse the parent turn/);
  assert.match(readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8"), /resolveOrBaseSessionCwd/);
  assert.match(readFileSync(path.join(ROOT, "docs", "FEATURES.md"), "utf8"), /loose top-level chat can search from the desk base/);
  // Since S11 the spawn law travels apart from the core, so this rule lives
  // with the rest of the spawn rules rather than in the desk bible.
  assert.match(DESK_SPAWN_LAW, /missing linked folder does not fail this turn/);

  const nested = admitSpawn({
    parent: { parentId: "sess_orch", hidden: true },
    projectFolder: "D:\\Godot\\Projects\\demo-game",
    prompt: "Read project.godot and say what this game is.",
  });
  assert.equal(nested.ok, false);
  if (!nested.ok) assert.equal(nested.error, WORKER_SPAWN_ERROR);
  const boundedNested = admitSpawn({
    parent: { parentId: "sess_orch", hidden: true },
    projectFolder: "D:\\Godot\\Projects\\demo-game",
    prompt: "Independently verify project.godot.",
    allowNested: true,
  });
  assert.equal(boundedNested.ok, true);
  assert.doesNotMatch(WORKER_SPAWN_ERROR, /MiniMax|M3/);
  assert.equal(nestedSpawnError([
    { id: "root" },
    { id: "worker", parentId: "root", hidden: true },
  ], "worker"), null);
  assert.equal(nestedSpawnError([
    { id: "root" },
    { id: "worker", parentId: "root", hidden: true },
    { id: "helper", parentId: "worker", hidden: true },
  ], "worker"), WORKER_SPAWN_ERROR);
  assert.equal(nestedSpawnError([
    { id: "root" },
    { id: "worker", parentId: "root", hidden: true },
    { id: "helper", parentId: "worker", hidden: true },
  ], "helper"), WORKER_SPAWN_ERROR);

  const spawnOnly = admitSpawn({
    parent: { parentId: null },
    projectFolder: "D:\\Godot\\Projects\\demo-game",
    prompt: "please spawn MiniMax",
    turn,
  });
  assert.equal(spawnOnly.ok, false);
  if (!spawnOnly.ok) assert.equal(spawnOnly.error, SPAWN_ONLY_PROMPT_ERROR);

  const explicit = admitSpawn({
    parent: { parentId: null },
    folder: "D:\\Godot\\Projects\\demo-game",
    prompt: "Read project.godot and say what this game is.",
    folderExists: (value) => value === "D:\\Godot\\Projects\\demo-game",
    turn,
  });
  assert.equal(explicit.ok, true);
  if (explicit.ok) assert.equal(explicit.cwd, "D:\\Godot\\Projects\\demo-game");

  assert.equal(deskRoleOf({ parentId: "p", hidden: true }), "worker");
  assert.equal(deskRoleOf({ parentId: null }), "orchestrator");
  assert.equal(deskRoleOf({ parentId: "p" }), "orchestrator");

  const { customHttpTools } = await import("../electron/custom-tools");
  const customToolset = customHttpTools();
  const orchTools = customToolset.map((tool) => tool.name);
  const workerTools = customHttpTools([], { role: "worker" }).map((tool) => tool.name);
  assert.ok(orchTools.includes("workhorse_spawn_agent"));
  assert.ok(orchTools.includes("workhorse_plan"));
  assert.match(JSON.stringify(customToolset.find((tool) => tool.name === "workhorse_plan")?.input_schema), /revise/);
  assert.ok(orchTools.includes("workhorse_probe_runtime"));
  assert.ok(orchTools.includes("workhorse_request_vendor"));
  assert.ok(workerTools.includes("workhorse_spawn_agent"));
  assert.ok(workerTools.includes("workhorse_await_agents"));
  assert.ok(!workerTools.includes("workhorse_request_vendor"));
  assert.ok(!workerTools.includes("workhorse_list_bots"));
  assert.ok(!workerTools.includes("workhorse_plan"));
  assert.ok(workerTools.includes("list_dir"));
  assert.ok(workerTools.includes("read_file"));

  assert.equal(spawnWaitsForReply({}), false);
  assert.equal(spawnWaitsForReply({ wait: true }), true);
  assert.equal(spawnWaitsForReply({ wait: false }), false);
  assert.equal(spawnWaitsForReply({ wait: "false" }), false);
  const kidRunning: Session = {
    id: "kid_run",
    projectId: null,
    parentId: "orch",
    provider: "custom",
    model: "MiniMax-M3",
    effort: "medium",
    title: "src tree",
    mode: "ask",
    sandbox: "off",
    status: "running",
    messages: [{ id: "a", role: "assistant", text: "", createdAt: 1 }],
    contextUsed: 0,
    agentRun: { status: "running", startedAt: 1, isolation: "shared" },
  };
  const kidDone: Session = {
    ...kidRunning,
    id: "kid_done",
    title: "docs",
    status: "idle",
    agentRun: { status: "completed", startedAt: 1, isolation: "shared", finishedAt: 2 },
    messages: [{ id: "a", role: "assistant", text: "It is a Godot game.", createdAt: 1 }],
  };
  assert.equal(parentHasRunningChildren([kidRunning, kidDone], "orch"), true);
  assert.equal(parentHasRunningChildren([kidDone], "orch"), false);
  assert.equal(parentHasRunningChildren([kidRunning, kidDone], "orch", new Set([kidDone.id])), false);
  const oldDone = {
    ...kidDone,
    id: "kid_old",
    agentRun: { ...kidDone.agentRun!, correlationId: "trace_old" },
  };
  const waveDone = {
    ...kidDone,
    id: "kid_wave",
    agentRun: { ...kidDone.agentRun!, correlationId: "trace_wave" },
  };
  assert.deepEqual(scopedChildAgentIds([oldDone, waveDone], "orch", { lineupChildIds: [waveDone.id] }), [waveDone.id]);
  assert.deepEqual(scopedChildAgentIds([oldDone, waveDone], "orch", { traceId: "trace_wave" }), [waveDone.id]);
  assert.deepEqual(scopedChildAgentIds([oldDone, waveDone], "orch", { workerIds: [oldDone.id] }), [oldDone.id]);
  assert.deepEqual(collectChildAgentReports([oldDone, waveDone], "orch", new Set([waveDone.id])).map((row) => row.childSessionId), [waveDone.id]);
  assert.equal(rootSpawnError([kidRunning], "orch"), null);
  // A seven-bot desk gets a seven-worker lineup. The old flat cap of 2 rejected
  // the third spawn of the seven the desk skill asks for.
  const sevenDesk = maxRootWorkers(7);
  const sixRunning = Array.from({ length: 6 }, (_, i) => ({ ...kidRunning, id: `kid_run_${i}` }));
  assert.equal(rootSpawnError(sixRunning, "orch", sevenDesk), null);
  assert.match(rootSpawnError([...sixRunning, { ...kidRunning, id: "kid_run_7" }], "orch", sevenDesk) ?? "", /7 workers/);
  // A one-vendor desk still gets room to split a job into parts.
  assert.equal(maxRootWorkers(1), MIN_ROOT_WORKERS);
  assert.equal(rootSpawnError(sixRunning.slice(0, MIN_ROOT_WORKERS - 1), "orch", maxRootWorkers(1)), null);
  assert.match(rootSpawnError(sixRunning.slice(0, MIN_ROOT_WORKERS), "orch", maxRootWorkers(1)) ?? "", new RegExp(`${MIN_ROOT_WORKERS} workers`));
  // The desk routes the work it hands out (Settings → Routing, on by default)
  // whenever the orchestrator names no bot; a named one wins.
  assert.equal(shouldAutoRouteSpawn({ routingEnabled: true }), true);
  assert.equal(shouldAutoRouteSpawn({ routingEnabled: true, provider: "claude" }), true, "a named vendor still ranks its models");
  assert.equal(shouldAutoRouteSpawn({ routingEnabled: true, provider: "custom" }), true, "a named vendor is not a named model");
  assert.equal(shouldAutoRouteSpawn({ routingEnabled: true, model: "MiniMax-M3" }), false);
  assert.equal(shouldAutoRouteSpawn({ routingEnabled: true, model: "grok-4.6" }), true);
  assert.equal(shouldAutoRouteSpawn({ routingEnabled: true, provider: "grok", model: "grok-4.6" }), false);
  assert.equal(shouldAutoRouteSpawn({ routingEnabled: true, chat: "Kimi" }), false);
  assert.equal(shouldAutoRouteSpawn({ routingEnabled: true, customBotId: "bot_kimi" }), false);
  assert.equal(shouldAutoRouteSpawn({ routingEnabled: false }), false);
  const inheritedPolicy = spawnExclusions(
    { agentRun: { status: "completed", startedAt: 1, isolation: "shared", exclusions: ["MiniMax M3"] } },
    ["Kimi K3", "MiniMax M3"],
    true,
  );
  assert.deepEqual(inheritedPolicy, ["MiniMax M3", "Kimi K3"]);
  assert.deepEqual(spawnExclusions(undefined, ["MiniMax M3"], false), ["MiniMax M3"]);
  const authoritativeReport = collectChildAgentReports([kidDone], "orch")[0];
  assert.equal(authoritativeReport?.text, "It is a Godot game.");
  assert.equal(authoritativeReport?.provider, kidDone.provider);
  assert.equal(authoritativeReport?.model, kidDone.model);
  assert.equal(authoritativeReport?.effort, kidDone.effort);
  assert.deepEqual(workerStatusSnapshot({
    ...kidDone,
    agentRun: { ...kidDone.agentRun!, exclusions: ["MiniMax M3"] },
  }), {
    id: kidDone.id,
    title: kidDone.title,
    parentId: kidDone.parentId,
    status: "completed",
    ...workerFollowThrough("completed"),
    provider: kidDone.provider,
    model: kidDone.model,
    effort: kidDone.effort,
    startedAt: 1,
    finishedAt: 2,
    exclusions: ["MiniMax M3"],
    report: "It is a Godot game.",
    routingMode: "manual",
  });
  const autoDecision = {
    at: 1,
    taskTier: "balanced" as const,
    provider: "codex" as const,
    model: "gpt-5.4",
    effort: "medium" as const,
    score: 118,
    reason: "Balanced · medium effort · spare capacity",
    usedPercent: 24,
    expectedUsedPercent: 57,
  };
  assert.deepEqual(
    workerStatusSnapshot({ ...kidDone, workerName: "Dexter", routingMode: "auto", routingDecision: autoDecision }),
    {
      id: kidDone.id,
      title: kidDone.title,
      worker: "Dexter",
      parentId: kidDone.parentId,
      status: "completed",
      ...workerFollowThrough("completed"),
      provider: kidDone.provider,
      model: kidDone.model,
      effort: kidDone.effort,
      startedAt: 1,
      finishedAt: 2,
      report: "It is a Godot game.",
      routingMode: "auto",
      routingDecision: autoDecision,
    },
  );
  const { groupFanOutToolUses } = await import("../electron/custom-tools");
  assert.deepEqual(
    groupFanOutToolUses([
      { name: "workhorse_list_bots" },
      { name: "workhorse_spawn_agent" },
      { name: "workhorse_spawn_agent" },
      { name: "workhorse_await_agents" },
    ]).map((group) => group.length),
    [1, 2, 1],
  );
  assert.match(DESK_SPAWN_LAW, /wait=false/);
  assert.match(DESK_SPAWN_LAW, /workhorse_await_agents/);
  assert.match(DESK_SPAWN_LAW, /Do not sit on workhorse_await_agents|do not ask 1\/2\/3/i);
  assert.equal(looksLikeCrewImpatience("timed out twice. pick one: re-await or scrape myself"), true);
  assert.equal(withCrewStatusHint("workers are still running").startsWith(CREW_STATUS_HINT), true);
  const awaitNow = peerAskTimeoutMs({ mode: "bots", action: "await-agents", timeoutSeconds: 600 });
  assert.ok(awaitNow.timeoutMs <= 15_000);
  const awaitTimer = peerAskTimeoutMs({ mode: "bots", action: "await-agents", wait: true, timeoutSeconds: 600 });
  assert.ok(awaitTimer.timeoutMs > 45_000);
  assert.doesNotMatch(awaitTimer.timeoutError, /setting up that bot/);
  assert.equal(peerAskTimeoutMs({ mode: "bots", action: "create" }).timeoutMs, 45_000);
  const mainPeerBridge = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  assert.doesNotMatch(mainPeerBridge, /settlePeerAsk/);
  assert.match(mainPeerBridge, /ipcMain\.handle\("grok:peer-result"/);
  const crew = addLineupRow(emptyLineup("D:\\Godot\\Projects\\demo-game", 1), {
    childId: "sess_a",
    title: "HUD",
    slice: "HUD",
    folder: "D:\\Godot\\Projects\\demo-game",
    vendor: "MiniMax",
    status: "running",
    startedAt: 1,
  });
  const two = addLineupRow(crew, {
    childId: "sess_b",
    title: "Ships",
    slice: "Ships",
    folder: "D:\\Godot\\Projects\\demo-game",
    vendor: "MiniMax",
    status: "running",
    startedAt: 2,
  });
  assert.equal(lineupIsTerminal(two), false);
  const oneDone = setLineupRowStatus(two, "sess_a", "completed", { report: "HUD report", finishedAt: 3 });
  const done = setLineupRowStatus(oneDone, "sess_b", "completed", { report: "Ships report", finishedAt: 4 });
  assert.equal(lineupIsTerminal(done), true);
  assert.equal(lineupSnapshot(done).finished.length, 2);
  const parentSess: Session = {
    id: "orch",
    projectId: "proj",
    provider: "custom",
    model: "MiniMax-M3",
    effort: "medium",
    title: "Parent",
    mode: "ask",
    sandbox: "off",
    status: "idle",
    messages: [],
    contextUsed: 0,
    lineup: two,
  };
  const childSess: Session = {
    ...parentSess,
    id: "sess_a",
    parentId: "orch",
    hidden: true,
    title: "HUD",
    lineup: undefined,
  };
  const finished = applyLineupChildFinish([parentSess, childSess], "sess_a", "HUD done", "completed", 9);
  const parentAfter = finished.find((item) => item.id === "orch");
  assert.equal(parentAfter?.lineup?.rows.find((row) => row.childId === "sess_a")?.report, "HUD done");
  const broken = applyLineupTurnBreak(finished, "orch");
  assert.ok(broken.find((item) => item.id === "orch")?.messages.some((message) => message.text === LINEUP_FINISHED_NOTICE));
  assert.match(lineupSynthesizePrompt(done), /HUD report/);
  assert.match(lineupSynthesizePrompt(done), /own words|combined review/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /joinAndAdmit/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /joinAndAdmit|lineupJoinPrompt/);
  const nestedTree = nestProjectChats([
    { id: "orch" },
    { id: "sess_a", parentId: "orch" },
    { id: "sess_b", parentId: "orch" },
  ]);
  assert.equal(nestedTree.length, 1);
  assert.equal(nestedTree[0]?.workers.length, 2);
  const crewCatalog = catalogSessions(
    {
      projects: [{ id: "proj", name: "Ships" }],
      sessions: [
        { id: "orch", title: "Parent", provider: "custom", projectId: "proj", messages: [{ role: "user", text: "go" }] },
        {
          id: "sess_a",
          title: "HUD",
          provider: "custom",
          parentId: "orch",
          hidden: true,
          projectId: "proj",
          messages: [{ role: "user", text: "slice" }],
        },
      ],
    },
    { fromSessionId: "orch" },
  );
  assert.ok(crewCatalog.some((item) => item.id === "sess_a"));
  const nestedCrew = [
    { id: "orch" },
    { id: "sess_a", parentId: "orch" },
    { id: "helper", parentId: "sess_a" },
    { id: "other" },
  ];
  assert.equal(sameSessionCrew(nestedCrew, "orch", "helper"), true);
  assert.equal(sameSessionCrew(nestedCrew, "sess_a", "helper"), true);
  assert.equal(sameSessionCrew(nestedCrew, "other", "helper"), false);
  const nestedCatalog = catalogSessions(
    {
      projects: [],
      sessions: nestedCrew.map((session) => ({
        ...session,
        title: session.id,
        provider: "custom",
        hidden: Boolean(session.parentId),
        messages: [{ role: "user", text: "crew" }],
      })),
    },
    { fromSessionId: "helper" },
  );
  assert.deepEqual(nestedCatalog.map((item) => item.id), ["orch", "sess_a", "helper", "other"]);
  const publicCatalog = catalogSessions({
    projects: [{ id: "proj", name: "Ships" }],
    sessions: [
      { id: "orch", title: "Parent", provider: "custom", projectId: "proj", messages: [{ role: "user", text: "go" }] },
      {
        id: "sess_a",
        title: "HUD",
        provider: "custom",
        parentId: "orch",
        hidden: true,
        projectId: "proj",
        messages: [{ role: "user", text: "slice" }],
      },
    ],
  });
  assert.ok(!publicCatalog.some((item) => item.id === "sess_a"));
  const persisted = normalizeSession({
    id: "orch",
    provider: "custom",
    model: "MiniMax-M3",
    title: "Parent",
    lineup: done,
  });
  assert.equal(persisted?.lineup?.rows.length, 2);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"), /addLineupRow/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "sidebar-index.ts"), "utf8"), /nestProjectChats/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "Sidebar.tsx"), "utf8"), /openCrew/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "Sidebar.tsx"), "utf8"), /workersOpen=\{Boolean\(openCrew/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "Sidebar.tsx"), "utf8"), /crew-slot/);
  assert.match(deskCss(), /\.crew-slot\s*\{[^}]*grid-template-rows:\s*0fr/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "Sidebar.tsx"), "utf8"), /chats\.length > PROJECT_CHAT_LIMIT && hidden > 0/);
  assert.match(deskCss(), /currentColor 70%/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "ChatRow.tsx"), "utf8"), /crew-twist/);

  const stateDir = path.join(ROOT, "dist-electron", ".orch-test");
  const previousState = process.env.WORKHORSE_STATE_PATH;
  const previousFrom = process.env.WORKHORSE_FROM_SESSION;
  try {
    mkdirSync(stateDir, { recursive: true });
    const stateFile = path.join(stateDir, "workhorse-state.json");
    writeFileSync(
      stateFile,
      JSON.stringify({
        projects: [
          {
            id: "proj_ships",
            name: "Spaceship battles",
            folders: [{ id: "f", path: "D:\\Godot\\Projects\\demo-game" }],
          },
        ],
        sessions: [
          // Each orchestrator carries the turn it was asked on: a spawn the
          // desk law never reached is refused before the folder is looked at,
          // so a chat that did ask is what proves the folder rule still fires.
          {
            id: "sess_orch",
            title: "Main",
            provider: "custom",
            projectId: "proj_ships",
            messages: [{ id: "m_orch", role: "user", text: "Spawn a worker on the src tree." }],
          },
          { id: "sess_worker", title: "src tree review", provider: "custom", parentId: "sess_orch", hidden: true, projectId: "proj_ships" },
          { id: "sess_helper", title: "nested check", provider: "custom", parentId: "sess_worker", hidden: true, projectId: "proj_ships" },
          {
            id: "sess_loose",
            title: "Loose",
            provider: "custom",
            projectId: null,
            messages: [{ id: "m_loose", role: "user", text: "Spawn a worker to read project.godot." }],
          },
        ],
      }),
    );
    process.env.WORKHORSE_STATE_PATH = stateFile;

    const workerList = await handleWorkhorseRpc(
      { jsonrpc: "2.0", id: 21, method: "tools/list" },
      { fromSessionId: "sess_worker" },
    );
    const workerNames = ((workerList as { result?: { tools?: { name: string }[] } })?.result?.tools ?? []).map((tool) => tool.name);
    assert.ok(workerNames.includes("workhorse_spawn_agent"));
    assert.ok(workerNames.includes("workhorse_await_agents"));
    assert.ok(!workerNames.includes("workhorse_request_vendor"));
    assert.ok(!workerNames.includes("workhorse_list_bots"));

    const orchList = await handleWorkhorseRpc(
      { jsonrpc: "2.0", id: 22, method: "tools/list" },
      { fromSessionId: "sess_orch" },
    );
    const orchNames = ((orchList as { result?: { tools?: { name: string }[] } })?.result?.tools ?? []).map((tool) => tool.name);
    assert.ok(orchNames.includes("workhorse_spawn_agent"));

    const leaked = await handleWorkhorseRpc(
      {
        jsonrpc: "2.0",
        id: 23,
        method: "tools/call",
        params: { name: "workhorse_spawn_agent", arguments: { prompt: "Read project.godot and say what this game is." } },
      },
      { fromSessionId: "sess_worker" },
    );
    const leakedMessage = (leaked as { error?: { message?: string } })?.error?.message ?? "";
    assert.equal(leakedMessage, WORKER_SPAWN_ERROR);

    const only = await handleWorkhorseRpc(
      {
        jsonrpc: "2.0",
        id: 24,
        method: "tools/call",
        params: { name: "workhorse_spawn_agent", arguments: { prompt: "please spawn MiniMax" } },
      },
      { fromSessionId: "sess_orch" },
    );
    assert.equal((only as { error?: { message?: string } })?.error?.message, SPAWN_ONLY_PROMPT_ERROR);

    const loose = await handleWorkhorseRpc(
      {
        jsonrpc: "2.0",
        id: 25,
        method: "tools/call",
        params: { name: "workhorse_spawn_agent", arguments: { prompt: "Read project.godot and say what this game is." } },
      },
      { fromSessionId: "sess_loose" },
    );
    assert.equal((loose as { error?: { message?: string } })?.error?.message, UNBOUND_SPAWN_ERROR);
  } finally {
    rmSync(stateDir, { recursive: true, force: true });
    if (previousState === undefined) delete process.env.WORKHORSE_STATE_PATH;
    else process.env.WORKHORSE_STATE_PATH = previousState;
    if (previousFrom === undefined) delete process.env.WORKHORSE_FROM_SESSION;
    else process.env.WORKHORSE_FROM_SESSION = previousFrom;
  }

  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /admitSpawn/);
  assert.match(store, /vendorTextForSpawn/);
  assert.match(store, /spawnWaitsForReply/);
  assert.match(store, /await-agents/);
  assert.match(store, /awaitAgentsWaits/);
  assert.match(store, /applyChildIdleSync/);
  assert.match(store, /stampLineupUserText/);
  assert.match(store, /formatAwaitAgentsSnapshot/);
  assert.doesNotMatch(store, /formatSubagentPrompt\(/);
  assert.match(readFileSync(path.join(ROOT, "electron", "custom-host.ts"), "utf8"), /withSpawnHint\([\s\S]*role/);
  assert.match(readFileSync(path.join(ROOT, "skills", "desk", "SKILL.md"), "utf8"), /one quick-route helper/);
  assert.match(WORKER_SESSION_RULES, /capacity-aware quick route.*5,000 tokens/);
  assert.doesNotMatch(WORKER_SESSION_RULES, /spawn every canCall/);
  assert.doesNotMatch(CUSTOM_HTTP_WORKER_RULES, /spawn every canCall/);
  assert.doesNotMatch(WORKHORSE_SESSION_RULES, /spawn every canCall|every row whose canCall/);
  assert.doesNotMatch(CUSTOM_HTTP_SESSION_RULES, /spawn every canCall|every canCall row/);
  assert.doesNotMatch(SPAWN_TURN_HINT, /Spawn every canCall/);
  assert.match(DESK_SPAWN_LAW, /One bounded assignment is one workhorse_spawn_agent/);
  assert.match(DESK_SPAWN_LAW, /A second spawn only to independently check that worker's output/);
  assert.match(DESK_SPAWN_LAW, /Leave model unset so Auto ranks the slice/);
  assert.match(DESK_SPAWN_LAW, /Grok 4.7 is ACP Grok or Cursor Grok, never Grok Bot/);
  assert.match(DESK_SPAWN_LAW, /Do not spawn grok-bot as a worker, builder, or auditor/);
  assert.match(DESK_SPAWN_LAW, /Grok Bot may call, analyze, and dispatch only/);
  assert.match(DESK_SPAWN_LAW, /Naming grok-4.7 or grok-4.6 with no vendor lets the desk pick by leftover/);
  assert.match(SPAWN_TURN_HINT, /Grok 4.7 is ACP Grok or Cursor Grok, never Grok Bot/);
  assert.match(readFileSync(path.join(ROOT, "skills", "desk", "SKILL.md"), "utf8"), /Do not spawn `grok-bot` as a worker/);
  assert.match(DESK_SPAWN_LAW, /a named vendor without a model still Auto-ranks that vendor's models/);
  assert.match(DESK_SPAWN_LAW, /Do not pick a model because it is first in the list/);
  assert.match(DESK_SPAWN_LAW, /Fan-out only when they asked for every vendor/);
  assert.match(DESK_SPAWN_LAW, /several workers on one vendor/);
  assert.match(DESK_SPAWN_LAW, /Do not ask them to confirm/);
  assert.match(SPAWN_TURN_HINT, /One bounded assignment is one workhorse_spawn_agent/);
  assert.match(readFileSync(path.join(ROOT, "skills", "desk", "SKILL.md"), "utf8"), /One bounded assignment is one/);
  assert.match(DESK_SPAWN_LAW, /one bounded quick-route helper/);
});

test("desk builds one named join prompt and syncs idle children", () => {
  const userSentence = "Please do a deep scrape of this project with subagents";
  const folder = "D:\\Godot\\Projects\\demo-game";
  let wave = emptyLineup(folder, Date.parse("2026-08-14T12:00:00.000Z"), userSentence);
  wave = { ...wave, id: "lineup_join_test" };
  const slices = [
    { childId: "sess_struct", title: "Structure", status: "completed" as const, report: "project.godot is a Godot 4 game." },
    { childId: "sess_scripts", title: "Scripts scrape", status: "failed" as const, report: "" },
    { childId: "sess_scenes", title: "Scenes scrape", status: "failed" as const, report: undefined },
    { childId: "sess_assets", title: "Assets", status: "completed" as const, report: "Ships live under crafts/." },
  ];
  for (const slice of slices) {
    wave = addLineupRow(wave, {
      childId: slice.childId,
      title: slice.title,
      slice: slice.title,
      folder,
      vendor: "MiniMax",
      status: slice.status,
      startedAt: 1,
      ...(slice.report ? { report: slice.report } : {}),
    });
  }
  const joined = lineupJoinPrompt(wave);
  assert.match(joined, /ORCHESTRATION CALL/);
  assert.match(joined, /Please do a deep scrape of this project with subagents/);
  assert.match(joined, /lineup_join_test/);
  assert.match(joined, /D:\\Godot\\Projects\\demo-game/);
  assert.match(joined, /sess_struct/);
  assert.match(joined, /sess_scripts/);
  assert.match(joined, /sess_scenes/);
  assert.match(joined, /sess_assets/);
  assert.match(joined, /Structure/);
  assert.match(joined, /Scripts scrape/);
  assert.match(joined, /Scenes scrape/);
  assert.match(joined, /Assets/);
  assert.match(joined, /status=completed/);
  assert.match(joined, /status=failed/);
  assert.match(joined, /\(no report\)/);
  assert.match(joined, /project\.godot is a Godot 4 game/);
  assert.equal(lineupIsTerminal(wave), true);

  const persisted = stampLineupUserText(emptyLineup(folder, 1), userSentence);
  assert.equal(persisted.userText, userSentence);
  assert.equal(stampLineupUserText(persisted, "later paraphrase").userText, userSentence);

  const workerBrief = formatWorkerPrompt({
    fromTitle: "Orchestrator",
    text: "Read project.godot. Permission / Sandbox are already enforced.",
    folder,
    project: "Spaceship battles",
    slice: "Scenes scrape",
    vendor: "MiniMax",
  });
  assert.equal(looksLikeWorkerBrief(workerBrief), true);
  assert.equal(looksLikePermissionQuestion(workerBrief), false);
  assert.match(
    readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8"),
    /vendorTextForSpawn\(\{[\s\S]*?folder: childCwd,/,
  );
  const missionBrief = formatWorkerPrompt({
    fromTitle: "Walt",
    text: "Implement and verify the Mission Control fixes.",
    folder,
    mission: true,
  });
  assert.match(missionBrief, /ROLE: mission coordinator/);
  assert.match(missionBrief, /focused or split execution strategy/);
  assert.match(missionBrief, /task coupling, risk, skills, and useful concurrency/);
  assert.match(missionBrief, /Do not fan out for appearance/);
  assert.match(missionBrief, /Workhorse attaches the actual model and effort/);
  const strictJsonBrief = formatWorkerPrompt({
    fromTitle: "Article review",
    text: "Read only the attached page.\n\nReturn only a JSON object with pages and candidates.",
    folder,
    mission: true,
  });
  assert.match(strictJsonBrief, /ROLE: mission coordinator/);
  assert.match(strictJsonBrief, /Return only TASK's exact structured output/);
  assert.doesNotMatch(strictJsonBrief, /Explain the strategy and report every worker used/);
  assert.doesNotMatch(strictJsonBrief, /Return the report as plain text/);
  assert.doesNotMatch(strictJsonBrief, /FINDING: critical/);
  assert.equal(vendorTextForSpawn({
    fromTitle: "Article review",
    text: "Read only the attached page.\n\nReturn only a JSON object with pages and candidates.",
    folder,
    mission: true,
  }), strictJsonBrief);
  const freshJsonBrief = vendorTextForSpawn({
    fromTitle: "Article review",
    text: "Read only the attached page.\n\n- Reply with only valid JSON containing pages and candidates.",
    folder,
    seed: "fresh",
  });
  assert.match(freshJsonBrief, /SEED: fresh/);
  assert.match(freshJsonBrief, /Return only the handoff's exact structured output/);
  assert.doesNotMatch(freshJsonBrief, /Return the report as plain text|FINDING: critical/);
  const descriptiveJsonBrief = vendorTextForSpawn({
    fromTitle: "Article review",
    text: "Confirm the endpoint returns JSON only; report any review findings.",
    folder,
  });
  assert.match(descriptiveJsonBrief, /FINDING: critical/);
  assert.match(vendorTextForSpawn({
    fromTitle: "Article review",
    text: "Return only XML with the findings.",
    folder,
  }), /Return only TASK's exact structured output/);
  const debugJsonBrief = vendorTextForSpawn({
    fromTitle: "Article review",
    text: "Return only JSON with the findings.",
    folder,
    debug: true,
  });
  assert.match(debugJsonBrief, /BASELINE, REPRODUCTION, CAUSE, CHANGE, VERIFICATION, HEAD, and STATUS/);
  assert.match(debugJsonBrief, /FINDING: critical/);
  const freshDebugJsonBrief = vendorTextForSpawn({
    fromTitle: "Article review",
    text: "Return only JSON with the findings.",
    folder,
    seed: "fresh",
    debug: true,
  });
  assert.match(freshDebugJsonBrief, /Return the report as plain text/);
  assert.match(freshDebugJsonBrief, /FINDING: critical/);
  assert.match(missionBrief, /FINDING: critical/);
  const loopBrief = formatWorkerPrompt({
    fromTitle: "Walt",
    text: "Finish the unmet checks.",
    folder,
    mission: true,
    missionIteration: {
      id: "mission_1",
      mode: "adaptive",
      objective: "Ship verified fixes",
      acceptanceCriteria: ["Tests pass"],
      iteration: 2,
      maxIterations: 3,
      previousWorkerIds: ["worker_1"],
      phase: "review",
    },
  });
  assert.match(loopBrief, /ADAPTIVE LOOP: Pass 2 of 3/);
  assert.match(loopBrief, /Required follow-up belongs to the parent mission loop/);
  assert.match(loopBrief, /helper stops or leaves work incomplete, report continue/);
  const strictLoopBrief = vendorTextForSpawn({
    fromTitle: "Walt",
    text: "Return only JSON with the findings.",
    folder,
    mission: true,
    missionIteration: {
      id: "mission_1",
      mode: "adaptive",
      objective: "Ship verified fixes",
      acceptanceCriteria: ["Tests pass"],
      iteration: 2,
      maxIterations: 3,
      previousWorkerIds: ["worker_1"],
      phase: "review",
    },
  });
  assert.match(strictLoopBrief, /Mission status: complete, continue, or blocked/);
  assert.match(strictLoopBrief, /FINDING: critical/);
  assert.equal(looksLikePermissionQuestion("what sandbox do you have?"), true);
  assert.equal(
    looksLikePermissionQuestion("Permission / Sandbox are workspace facts on this turn."),
    false,
  );

  assert.equal(awaitAgentsWaits({ wait: true, parentStatus: "running" }), false);
  assert.equal(awaitAgentsWaits({ wait: true, parentStatus: "idle" }), true);
  assert.equal(awaitAgentsWaits({ wait: false }), false);
  assert.equal(awaitAgentsWaits({}), false);
  const snap = formatAwaitAgentsSnapshot({ lineup: wave, wait: false });
  assert.match(snap, /"wait": false/);
  assert.doesNotMatch(snap, /sit on this tool/);

  const parent: Session = {
    id: "orch",
    projectId: "proj",
    provider: "custom",
    model: "MiniMax-M3",
    effort: "medium",
    title: "Parent",
    mode: "ask",
    sandbox: "off",
    status: "idle",
    contextUsed: 0,
    messages: [
      {
        id: "m1",
        role: "system",
        kind: "subagent",
        text: "Scripts scrape",
        subagentSessionId: "sess_idle",
        toolStatus: "running",
        createdAt: 1,
      },
    ],
    lineup: addLineupRow(emptyLineup(folder, 1, userSentence), {
      childId: "sess_idle",
      title: "Scripts scrape",
      slice: "Scripts scrape",
      folder,
      vendor: "MiniMax",
      status: "running",
      startedAt: 1,
    }),
  };
  const idleChild: Session = {
    ...parent,
    id: "sess_idle",
    parentId: "orch",
    hidden: true,
    title: "Scripts scrape",
    status: "idle",
    lineup: undefined,
    messages: [{ id: "a", role: "assistant", text: "Stopped mid-scrape at scripts/.", createdAt: 2 }],
    agentRun: { status: "running", startedAt: 1, isolation: "shared" },
  };
  const synced = applyChildIdleSync([parent, idleChild], "sess_idle", "completed", {
    report: "Stopped mid-scrape at scripts/.",
    now: 9,
  });
  const syncedChild = synced.find((item) => item.id === "sess_idle");
  const syncedParent = synced.find((item) => item.id === "orch");
  assert.equal(syncedChild?.status, "idle");
  assert.notEqual(syncedChild?.agentRun?.status, "running");
  assert.equal(syncedChild?.agentRun?.status, "completed");
  assert.equal(syncedParent?.messages.find((message) => message.subagentSessionId === "sess_idle")?.toolStatus, "completed");
  assert.equal(syncedParent?.lineup?.rows[0]?.status, "completed");

  const stuckParent: Session = {
    ...parent,
    lineup: addLineupRow(
      addLineupRow(
        addLineupRow(
          addLineupRow(emptyLineup(folder, 1, userSentence), {
            childId: "c1",
            title: "One",
            slice: "One",
            folder,
            vendor: "MiniMax",
            status: "completed",
            startedAt: 1,
            report: "ok",
          }),
          {
            childId: "c2",
            title: "Two",
            slice: "Two",
            folder,
            vendor: "MiniMax",
            status: "running",
            startedAt: 1,
          },
        ),
        {
          childId: "c3",
          title: "Three",
          slice: "Three",
          folder,
          vendor: "MiniMax",
          status: "running",
          startedAt: 1,
        },
      ),
      {
        childId: "c4",
        title: "Four",
        slice: "Four",
        folder,
        vendor: "MiniMax",
        status: "completed",
        startedAt: 1,
        report: "ok",
      },
    ),
  };
  const stuckKids: Session[] = [
    {
      ...idleChild,
      id: "c1",
      title: "One",
      status: "idle",
      agentRun: { status: "completed", startedAt: 1, isolation: "shared", finishedAt: 2 },
      messages: [{ id: "a", role: "assistant", text: "ok", createdAt: 2 }],
    },
    {
      ...idleChild,
      id: "c2",
      title: "Two",
      status: "idle",
      agentRun: { status: "running", startedAt: 1, isolation: "shared" },
      messages: [{ id: "a", role: "assistant", text: "", createdAt: 2 }],
    },
    {
      ...idleChild,
      id: "c3",
      title: "Three",
      status: "idle",
      agentRun: { status: "running", startedAt: 1, isolation: "shared" },
      messages: [{ id: "a", role: "assistant", text: "Permission / Sandbox lecture", createdAt: 2 }],
    },
    {
      ...idleChild,
      id: "c4",
      title: "Four",
      status: "idle",
      agentRun: { status: "completed", startedAt: 1, isolation: "shared", finishedAt: 2 },
      messages: [{ id: "a", role: "assistant", text: "ok", createdAt: 2 }],
    },
  ];
  const reconciled = reconcileIdleChildren([stuckParent, ...stuckKids], "orch", 11);
  const reconParent = reconciled.find((item) => item.id === "orch");
  assert.equal(lineupIsTerminal(reconParent?.lineup), true);
  assert.ok(reconciled.every((item) => item.id === "orch" || item.agentRun?.status !== "running"));
  const mixed = reconParent?.lineup;
  assert.ok(mixed);
  const joinedAfter = maybeEnqueueLineupJoin(reconciled, "orch", 12);
  const afterParent = joinedAfter.find((item) => item.id === "orch");
  // This wave really did lose a worker, and the transcript used to say "All
  // workers finished." over it. The notice now counts what happened, so the
  // chat and the chat row cannot tell the person different stories.
  assert.ok(afterParent?.messages.some((message) => message.text === "3 of 4 workers finished · 1 failed."));
  const joinItem = afterParent?.queue?.find((item) => item.hideUser && item.text.includes("ORCHESTRATION CALL"));
  assert.ok(joinItem);
  assert.match(joinItem?.text ?? "", /own words/);
  assert.match(joinItem?.text ?? "", /Do not paste/);
  assert.ok((joinItem?.notBefore ?? 0) > 12);
  assert.ok(joinDelayMs(afterParent?.lineup) >= 8_000);
  assert.ok(afterParent?.lineup?.notifiedAt);
  const externalWave = reconciled.map((item) =>
    item.id === "orch" && item.lineup
      ? { ...item, lineup: { ...item.lineup, joinOwner: "external-runtime" as const } }
      : item,
  );
  const externalHanded = maybeEnqueueLineupJoin(externalWave, "orch", 12);
  const externalParent = externalHanded.find((item) => item.id === "orch");
  assert.ok(externalParent?.lineup?.notifiedAt, "an external harness owns the finished wave");
  assert.equal(
    Boolean(externalParent?.queue?.some((item) => item.joinAttempt != null)),
    false,
    "an external harness never races a second desk orchestration turn",
  );
  const reusedExternal = addLineupRow(externalParent?.lineup, {
    childId: "c1",
    title: "One again",
    slice: "One again",
    folder,
    vendor: "Grok",
    status: "running",
    startedAt: 20,
  }, "external-runtime");
  assert.equal(reusedExternal.rows.length, 1, "reusing an old worker opens a new wave");
  assert.equal(reusedExternal.rows[0]?.childId, "c1");
  assert.equal(reusedExternal.joinOwner, "external-runtime");
  assert.equal(reusedExternal.notifiedAt, undefined);
  // The queued join is behind a cool-down. The drainer must arm a wake for it,
  // and once the clock passes it must want to run now — with no user click.
  const idleOrch = { ...afterParent!, status: "idle" as const };
  const wake = queueWakeDelayMs([idleOrch], 12);
  assert.ok(wake !== null && wake > 0 && wake <= 8_000, `wake should be the cool-down, got ${wake}`);
  assert.equal(queueWakeDelayMs([idleOrch], (joinItem?.notBefore ?? 0) + 1), 0);
  assert.equal(queueWakeDelayMs([{ ...idleOrch, status: "running" as const }], 12), null, "a running chat drains on its own turn end");
  assert.equal(queueWakeDelayMs([{ ...idleOrch, queue: [] }], 12), null);
  // The orchestrator called await_agents and took the reports itself. The
  // desk's queued join would repeat that review a minute later, so it goes.
  const handed = handOverLineup(joinedAfter, "orch", 14);
  const handedParent = handed.find((item) => item.id === "orch");
  assert.equal(handedParent?.queue?.some((item) => item.joinAttempt != null), false, "queued desk join is dropped");
  assert.ok(handedParent?.lineup?.notifiedAt, "lineup stays marked, so nothing re-queues it");
  assert.equal(
    handedParent?.messages.filter((message) => message.text === "3 of 4 workers finished · 1 failed.").length,
    1,
    "the finished notice is written once",
  );
  // A lineup that still has a worker running hands nothing over.
  const busy = [
    {
      ...afterParent!,
      lineup: addLineupRow(afterParent!.lineup!, {
        childId: "c9",
        title: "Nine",
        slice: "Nine",
        folder,
        vendor: "Grok",
        status: "running",
        startedAt: 20,
      }),
    },
  ];
  assert.equal(handOverLineup(busy, "orch", 14), busy);
  // A second lineup in the same chat gets its own finished notice: the check
  // used to look for the notice anywhere in the transcript.
  const secondWave = handed.map((item) =>
    item.id === "orch" && item.lineup
      ? { ...item, lineup: { ...item.lineup, startedAt: 100, notifiedAt: undefined } }
      : item,
  );
  const secondBreak = applyLineupTurnBreak(secondWave, "orch", 120);
  assert.equal(
    secondBreak.find((item) => item.id === "orch")?.messages.filter((message) => message.text === "3 of 4 workers finished · 1 failed.").length,
    2,
    "each lineup announces its own finish",
  );
  assert.match(formatAwaitAgentsSnapshot({ lineup: handedParent?.lineup, wait: true }), /Join them now/);
  assert.match(formatAwaitAgentsSnapshot({ lineup: handedParent?.lineup, wait: true }), /Start with blockers/);
  assert.doesNotMatch(formatAwaitAgentsSnapshot({ lineup: handedParent?.lineup, wait: true }), /worst first/);
  assert.doesNotMatch(formatAwaitAgentsSnapshot({ lineup: handedParent?.lineup, wait: true }), /desk will send the join/);
  const again = maybeEnqueueLineupJoin(joinedAfter, "orch", 13);
  assert.equal(again.find((item) => item.id === "orch")?.queue?.length, afterParent?.queue?.length);
  const nextWave = addLineupRow(
    { ...afterParent!.lineup!, notifiedAt: 12 },
    {
      childId: "c5",
      title: "Five",
      slice: "Five",
      folder,
      vendor: "Claude",
      status: "running",
      startedAt: 20,
    },
  );
  assert.equal(nextWave.notifiedAt, undefined);
  assert.deepEqual(nextWave.rows.map((row) => row.childId), ["c5"]);
  const planJoin = lineupJoinPrompt(nextWave, { continuePlan: true });
  assert.match(planJoin, /auditor’s named gate at that worktree commit/);
  assert.match(planJoin, /You cannot mark a plan step done/);
  assert.doesNotMatch(planJoin, /Write one combined review/);

  const persistedLineup = normalizeLineup({
    id: "persisted-wave",
    folder,
    startedAt: 1,
    notifiedAt: 2,
    rows: [{
      childId: "persisted-child",
      title: "Interrupted worker",
      slice: "Interrupted worker",
      folder,
      vendor: "Claude",
      status: "running",
      startedAt: 3,
    }],
  });
  assert.equal(persistedLineup?.notifiedAt, undefined);
  const persistedParent: Session = { ...parent, lineup: persistedLineup };
  const persistedChild: Session = {
    ...idleChild,
    id: "persisted-child",
    parentId: "orch",
    status: "running",
    agentRun: {
      status: "failed",
      startedAt: 3,
      finishedAt: 4,
      isolation: "worktree",
      error: "Subagent was interrupted when Workhorse exited.",
    },
    messages: [{ id: "failed", role: "assistant", text: "", createdAt: 4 }],
  };
  const repairedPersisted = reconcilePersistedLineups([persistedParent, persistedChild], 30);
  const repairedParent = repairedPersisted.find((item) => item.id === "orch");
  const repairedChild = repairedPersisted.find((item) => item.id === "persisted-child");
  assert.equal(repairedChild?.status, "idle");
  assert.equal(repairedParent?.lineup?.rows[0]?.status, "failed");
  assert.ok(repairedParent?.queue?.some((item) => item.hideUser && item.text.includes("ORCHESTRATION CALL")));
  const withFollowUp = enqueuePrompt(joinedAfter, "orch", { text: "also check the HUD scripts" });
  const followParent = withFollowUp?.find((item) => item.id === "orch");
  assert.ok(followParent?.queue?.some((item) => item.text === "also check the HUD scripts"));
  assert.ok(!followParent?.messages.some((message) => message.role === "user" && message.text === "also check the HUD scripts"));
  assert.ok(!followParent?.messages.some((message) => message.role === "user" && message.text.includes("ORCHESTRATION CALL")));
  const followBlocks = groupTranscript(followParent?.messages ?? []);
  assert.ok(!followBlocks.some((block) => block.type === "user" && block.message.text === "also check the HUD scripts"));
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8"), /hideUser !== true/);

  const rateJson =
    'Custom model HTTP 429: {"type":"error","error":{"type":"rate_limit_error","message":"Token Plan rate limit reached"}}';
  assert.equal(isVendorRateLimitError(rateJson), true);
  assert.equal(vendorFailedMessage("custom", rateJson), "Custom hit a request rate limit — too many calls at once, not the weekly leftover.");
  assert.doesNotMatch(vendorFailedMessage("custom", rateJson), /request_id|06cf11/);
  const limitedLineup = {
    ...wave,
    rows: wave.rows.map((row, index) =>
      index === 0
        ? row
        : { ...row, status: "failed" as const, report: rateJson },
    ),
  };
  assert.ok(joinDelayMs(limitedLineup) >= 8_000);
  const fallback = lineupJoinFallback(limitedLineup);
  assert.match(fallback, /Combined scrape for/);
  assert.match(fallback, /Please do a deep scrape of this project with subagents/);
  assert.match(fallback, /rate-limited/);
  assert.doesNotMatch(fallback, /request_id/);
  const joinPrompt = lineupJoinPrompt(limitedLineup);
  assert.match(joinPrompt, /own words/);
  assert.match(joinPrompt, /Do not paste/);
  const retried = applyJoinRateLimitRetry(
    [
      {
        ...parent,
        messages: [
          { id: "note", role: "system", text: LINEUP_FINISHED_NOTICE, createdAt: 1 },
          { id: "join-asst", role: "assistant", text: "", createdAt: 2 },
        ],
      },
    ],
    "orch",
    { prompt: joinPrompt, attempt: 1, assistantId: "join-asst", now: 100 },
  );
  const retryRow = retried.find((item) => item.id === "orch");
  assert.ok(retryRow?.queue?.some((item) => item.joinAttempt === 2 && (item.notBefore ?? 0) > 100));
  assert.ok(!retryRow?.messages.some((message) => message.id === "join-asst"));
  const lastTry = applyJoinRateLimitRetry(retried, "orch", {
    prompt: joinPrompt,
    attempt: JOIN_MAX_ATTEMPTS,
    now: 200,
  });
  assert.equal(lastTry.find((item) => item.id === "orch")?.queue?.length, retryRow?.queue?.length);

  const two = groupTranscript([
    { id: "u", role: "user", text: userSentence, createdAt: 1 },
    { id: "a1", role: "assistant", text: "Four workers are out.", createdAt: 2 },
    { id: "note", role: "system", text: LINEUP_FINISHED_NOTICE, createdAt: 3 },
    { id: "a2", role: "assistant", text: "Combined scrape from the four slices.", createdAt: 4 },
  ]);
  assert.equal(two.filter((block) => block.type === "reply").length, 2);

  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /joinAndAdmit/);
  assert.match(store, /applyJoinRateLimitRetry/);
  assert.match(store, /reconcileIdleChildren/);
  assert.match(store, /hideUser\s*\n\s*\? item\.title/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "chats.ts"), "utf8"), /omitQueuedUserMessages/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "lineup.ts"), "utf8"), /ORCHESTRATION CALL/);
  assert.match(readFileSync(path.join(ROOT, "src", "lib", "lineup.ts"), "utf8"), /userText/);
  assert.equal(
    shouldEndDispatchTurn([
      {
        name: "workhorse_spawn_agent",
        content: JSON.stringify({ started: true, childSessionId: "sess_a" }),
      },
    ]),
    true,
  );
  assert.equal(looksLikeDispatchCheckBack("I'll check back. Status snapshot in a moment."), true);
  assert.equal(looksLikeUnfinishedCustomTurn("I'll check back. Status snapshot in a moment."), false);
  assert.match(readFileSync(path.join(ROOT, "electron", "custom-host.ts"), "utf8"), /shouldEndDispatchTurn\(results\)/);
});

test("composer edit menu matches Codex cut copy paste select all", async () => {
  assert.deepEqual(
    EDIT_MENU_ITEMS.map((item) => item.label),
    ["Copy", "Cut", "Paste", "Select All"],
  );
  const empty = { value: "", selectionStart: 0, selectionEnd: 0 };
  assert.equal(canCut(empty), false);
  assert.equal(canCopy(empty), false);
  assert.equal(canPaste(empty), true);
  assert.equal(canSelectAll(empty), false);

  const selected = { value: "hello world", selectionStart: 0, selectionEnd: 5 };
  assert.equal(selectedText(selected), "hello");
  assert.equal(canCut(selected), true);
  assert.equal(canCopy(selected), true);
  assert.equal(canSelectAll(selected), true);
  assert.deepEqual(applyCut(selected), { value: " world", caret: 0, cut: "hello" });
  assert.deepEqual(applyPaste(selected, "hey"), { value: "hey world", caret: 3 });
  assert.deepEqual(applySelectAll(selected), { start: 0, end: 11 });
  assert.equal(canCut({ ...selected, readOnly: true }), false);
  assert.equal(canPaste({ ...selected, disabled: true }), false);
  assert.equal(editMenuShortcut("copy", true), "⌘C");
  assert.equal(editMenuShortcut("paste", false), "Ctrl+V");
  assert.equal(clipboardInsert(null), null);
  assert.equal(clipboardInsert(""), null);
  assert.equal(clipboardInsert("kept"), "kept");
  assert.equal(await readClipboardText(undefined), null);
  assert.equal(await readClipboardText(async () => "from the clipboard"), "from the clipboard");
  assert.equal(await readClipboardText(async () => ""), "");
  assert.equal(
    await readClipboardText(async () => {
      throw new Error("Read permission denied.");
    }),
    null,
  );

  const pinned = clampMenuPosition(2000, 2000, 188, 136, 1280, 840);
  assert.ok(pinned.x < 1280);
  assert.ok(pinned.y < 840);
  assert.deepEqual(clampMenuPosition(12, 20, 188, 136, 1280, 840), { x: 12, y: 20 });
});

test("side panes clamp and persist so you can drag them to size", () => {
  assert.equal(clampPaneWidth(undefined, SIDEBAR_PANE), SIDEBAR_PANE.fallback);
  assert.equal(clampPaneWidth("wide", SIDEBAR_PANE), SIDEBAR_PANE.fallback);
  assert.equal(clampPaneWidth(Number.NaN, SIDEBAR_PANE), SIDEBAR_PANE.fallback);
  assert.ok(SIDEBAR_PANE.min >= 240);
  assert.equal(clampPaneWidth(176, SIDEBAR_PANE), SIDEBAR_PANE.min);
  assert.equal(clampPaneWidth(80, SIDEBAR_PANE), SIDEBAR_PANE.min);
  assert.equal(clampPaneWidth(900, SIDEBAR_PANE), SIDEBAR_PANE.max);
  assert.equal(clampPaneWidth(300.6, SIDEBAR_PANE), 301);
  assert.equal(clampPaneWidth(400, THREAD_PANE), 400);
  assert.equal(clampPaneWidth(100, THREAD_PANE), THREAD_PANE.min);
  assert.equal(clampPaneWidth(800, THREAD_PANE), THREAD_PANE.max);
  assert.equal(clampPaneWidth(400, FILE_PANE), 400);
  assert.equal(clampPaneWidth(100, FILE_PANE), FILE_PANE.min);
  assert.equal(clampPaneWidth(800, FILE_PANE), FILE_PANE.max);
  assert.equal(clampPaneWidth(420, WORKSHOP_PANE), 420);
  assert.equal(clampPaneWidth(100, WORKSHOP_PANE), WORKSHOP_PANE.min);
  assert.equal(clampPaneWidth(900, WORKSHOP_PANE), WORKSHOP_PANE.max);
  assert.equal(clampPaneWidth(560, BROWSER_PANE), 560);
  assert.equal(clampPaneWidth(100, BROWSER_PANE), BROWSER_PANE.min);
  assert.equal(clampPaneWidth(2000, BROWSER_PANE), BROWSER_PANE.max);

  const browserRail = readFileSync(path.join(ROOT, "src", "ui", "WorkshopRail.tsx"), "utf8");
  assert.match(browserRail, /Resize browser/);
  assert.match(browserRail, /BROWSER_PANE/);
  assert.match(browserRail, /invert/);
  assert.match(browserRail, /subscribeBrowserWidth/);
  assert.match(browserRail, /--browser/);
  assert.match(readFileSync(path.join(ROOT, "src", "styles", "sidebar.css"), "utf8"), /var\(--browser, auto\)/);
  assert.match(readFileSync(path.join(ROOT, "electron", "workhorse-bridge.ts"), "utf8"), /resize-browser/);
  assert.match(readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8"), /browser:resize/);
  assert.match(readFileSync(path.join(ROOT, "src", "App.tsx"), "utf8"), /onBrowserResize/);

  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /sidebarWidth: clampPaneWidth/);
  assert.match(store, /threadWidth: clampPaneWidth/);
  assert.match(store, /setSidebarWidth/);
  assert.match(store, /setThreadWidth/);

  const app = readFileSync(path.join(ROOT, "src", "App.tsx"), "utf8");
  assert.match(app, /--sidebar/);
  assert.match(app, /store\.sidebarWidth/);

  const sidebar = readFileSync(path.join(ROOT, "src", "ui", "Sidebar.tsx"), "utf8");
  assert.match(sidebar, /Resize sidebar/);
  assert.match(sidebar, /setSidebarWidth/);

  assert.doesNotMatch(store, /sessionSetupHeight/);
  assert.doesNotMatch(store, /setSessionSetupWidth/);
  const setupPane = readFileSync(path.join(ROOT, "src", "ui", "SessionSetup.tsx"), "utf8");
  assert.doesNotMatch(setupPane, /setup-resize/);

  const handle = readFileSync(path.join(ROOT, "src", "ui", "SplitHandle.tsx"), "utf8");
  assert.match(handle, /pane-dragging/);
  assert.match(handle, /onDoubleClick/);

  const css = deskCss();
  assert.match(css, /\.split-handle/);
  assert.match(css, /cursor: col-resize/);
  assert.match(css, /html\.pane-dragging/);
});

test("normalizeSettings keeps the needs-auth flag on a vendor link", () => {
  // The flag is set by detection after load. Dropping it here is why the
  // Claude card kept reading "Not found" with the copy fix already shipped.
  const settings = normalizeSettings({
    llms: {
      claude: { connected: true, available: false, needsAuth: true },
      grok: { connected: true, available: true },
    },
  });
  assert.equal(settings.llms.claude.needsAuth, true);
  assert.equal(settings.llms.claude.available, false);
  assert.equal(settings.llms.grok.needsAuth, undefined);
});

test("packages use platform Electron and mac release builds require a stable signature", () => {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
    scripts?: { test?: string };
    build?: { afterPack?: string; electronDist?: string; mac?: { extendInfo?: Record<string, string> } };
  };
  assert.equal(pkg.build?.electronDist, undefined);
  assert.equal(pkg.build?.afterPack, "scripts/after-pack.cjs");
  const hook = readFileSync(path.join(ROOT, "scripts", "after-pack.cjs"), "utf8");
  assert.match(hook, /electronPlatformName !== "darwin"/);
  assert.match(hook, /codesign/);
  assert.match(hook, /shouldAdHocSign/);
  assert.match(hook, /assertStableReleaseIdentity/);
  assert.match(hook, /Developer ID Application/);
  const install = readFileSync(path.join(ROOT, "scripts", "install-mac.sh"), "utf8");
  assert.match(install, /swap_app "\$\{mount\}\/\$\{APP\}" "\/Applications\/\$\{APP\}"/);
  assert.match(install, /rm -rf \/Applications\/Workhorse\.app/);
  assert.match(install, /refresh_mac_app_icon "\/Applications\/\$\{APP\}"/);
  assert.match(install, /WORKHORSE_MAC_DOCK_REFRESH/);
  assert.match(hook, /"--deep", "--sign", "-"/);
  const workflow = readFileSync(path.join(ROOT, ".github", "workflows", "release.yml"), "utf8");
  assert.match(workflow, /WORKHORSE_RELEASE_BUILD/);
  assert.match(workflow, /secrets\.MAC_CSC_LINK/);
  assert.match(workflow, /secrets\.MAC_CSC_NAME/);
  assert.match(workflow, /secrets\.MAC_APP_SPECIFIC_PASSWORD/);
  // 0.5.1's Mac Test sat on a dead 127.0.0.1:9 fetch whose abort is ten
  // minutes. The suite must time a test out, and the job must kill the step.
  // How long the ceiling is belongs with the step budget it has to sit under,
  // in repo-shape's "the per-test ceiling outlasts the suite" test. Here it
  // only has to exist, so a number pinned in two places cannot disagree.
  assert.match(pkg.scripts?.test ?? "", /--test-timeout=\d+/);
  assert.match(workflow, /timeout-minutes: 6/);
  assert.match(readFileSync(path.join(ROOT, "test", "workhorse.test.ts"), "utf8"), /timeoutMs: 1_500/);
  assert.match(pkg.build?.mac?.extendInfo?.NSDocumentsFolderUsageDescription ?? "", /project folders you link/);
});

test("custom bot setup imports a detected MiniMax configuration without overwriting a draft", () => {
  const addBot = readFileSync(path.join(ROOT, "src", "ui", "AddBot.tsx"), "utf8");
  assert.match(addBot, /!draft\.apiKey\.trim\(\) && !draft\.baseUrl\.trim\(\)/);
  assert.match(addBot, /store\.refreshCustomLogin\(\)/);
  assert.match(addBot, /Imported MiniMax key from OpenClaw config. This is not harness integration./);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "BotForm.tsx"), "utf8"), /Stored only on this computer/);
});

test("the repo tracks no symlinks and states its working rules", () => {
  // A build worktree with node_modules symlinked into the main checkout got
  // the link itself committed: .gitignore said "node_modules/", which matches
  // a directory, not a link of that name. Anyone cloning then had a link
  // pointing at one machine's disk where their dependencies belong.
  const tracked = execFileSync("git", ["ls-files", "-s"], { cwd: ROOT, encoding: "utf8" });
  const links = tracked
    .split("\n")
    .filter((line) => line.startsWith("120000"))
    .map((line) => line.split("\t")[1] ?? line);
  assert.deepEqual(links, [], `tracked symlinks: ${links.join(", ")}`);

  // Both spellings, so a link named node_modules is ignored as well as a folder.
  const ignore = readFileSync(path.join(ROOT, ".gitignore"), "utf8");
  assert.match(ignore, /^node_modules$/m);

  // The rules that keep parallel agents out of each other's way.
  const agents = readFileSync(path.join(ROOT, "AGENTS.md"), "utf8");
  assert.match(agents, /Never leave work uncommitted/);
  assert.match(agents, /One tree per agent/);
  assert.match(agents, /Tests must not read the machine they run on/);
  assert.match(agents, /This repository is public/);
  assert.match(agents, /A test must not hang/);
  assert.match(agents, /Typing must not journal the whole desk on each key/);
  assert.match(agents, /\*\*Try\*\*/);
  assert.match(agents, /\*\*Ship\*\*/);
  assert.match(agents, /including other agents' already-merged work/);
  assert.match(agents, /Do not cherry-pick/);
  assert.match(agents, /never writes `\/Applications\/Go7 Workhorse\.app`/);
  const contributing = readFileSync(path.join(ROOT, "CONTRIBUTING.md"), "utf8");
  assert.match(contributing, /\*\*Try\*\*/);
  assert.match(contributing, /\*\*Ship\*\*/);
  assert.match(contributing, /scripts\/install-mac\.sh` is ship only/);
  const tryDesk = readFileSync(path.join(ROOT, "scripts", "try-desk.ts"), "utf8");
  assert.match(tryDesk, /workhorseInstallTarget/);
  assert.match(tryDesk, /tryInstallWouldReplaceProduction/);
  assert.match(tryDesk, /stampDevBundle/);
  assert.match(tryDesk, /\/usr\/bin\/ditto/);
  assert.match(tryDesk, /codesign/);
  assert.match(tryDesk, /CSC_IDENTITY_AUTO_DISCOVERY = "false"/);
  assert.match(tryDesk, /delete env\.CSC_LINK/);
  assert.match(tryDesk, /packWindowsDir/);
  assert.match(tryDesk, /installWinDevApp/);
  // Installs the pack it just made for this Mac, never a leftover of the other arch.
  assert.match(tryDesk, /builtAppPath\(macArch\(\)\)/);
  assert.match(tryDesk, /arch === "arm64" \? \["mac-arm64"\] : \["mac", "mac-x64"\]/);
  assert.match(tryDesk, /WORKHORSE_USER_DATA_PATH/);
  assert.match(tryDesk, /Start-Process/);
  assert.doesNotMatch(tryDesk, /--workhorse-user-data=/);
  assert.doesNotMatch(tryDesk, /WORKHORSE_RELEASE_BUILD=1/);
  assert.doesNotMatch(tryDesk, /taskkill[\s\S]*Go7 Workhorse\.exe/);
  assert.equal(WORKHORSE_DEV_APP_ID, `${WORKHORSE_APP_ID}.dev`);
  const scripts = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")).scripts as { try?: string; "try:dry"?: string };
  assert.match(scripts.try ?? "", /try-desk\.ts/);
  assert.match(scripts["try:dry"] ?? "", /--dry/);

  const apps = mkdtempSync(path.join(os.tmpdir(), "wh-try-dest-"));
  try {
    const stdout = execFileSync(
      process.execPath,
      [path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs"), path.join(ROOT, "scripts", "try-desk.ts"), "--dry", "--applications-dir", apps],
      { cwd: ROOT, encoding: "utf8" },
    );
    assert.match(stdout, /Go7 Workhorse Dev/);
    assert.match(stdout, /userData Go7 Workhorse Dev/);
    assert.match(stdout, /channel development/);
    assert.match(stdout, /does not replace/);
    const devDest =
      process.platform === "darwin"
        ? path.join(apps, "Go7 Workhorse Dev.app")
        : path.join(apps, "Go7 Workhorse Dev");
    const prodDest =
      process.platform === "darwin" ? path.join(apps, "Go7 Workhorse.app") : path.join(apps, "Go7 Workhorse");
    assert.ok(stdout.includes(`try desk → ${devDest}`));
    assert.ok(
      !stdout.split(/\r?\n/).some((line) => line.trim() === `try desk → ${prodDest}`),
      "try dest must not be the production app",
    );
  } finally {
    rmSync(apps, { recursive: true, force: true });
  }
});

test("reading a hidden worker by id still names its project", () => {
  const transcript = sessionTranscript(
    {
      projects: [{ id: "proj_g24i62s0sppc", name: "OpenClaw SEO ASO" }],
      sessions: [
        {
          id: "sess_mt1sgskp2vop6m",
          title: "Piper · Mission Control integration",
          projectId: "proj_g24i62s0sppc",
          hidden: true,
          provider: "codex",
          model: "gpt-5.6-sol",
          messages: [{ role: "user", text: "Integrate Marlow." }],
        },
      ],
    },
    "sess_mt1sgskp2vop6m",
  );
  assert.equal(transcript?.id, "sess_mt1sgskp2vop6m");
  assert.equal(transcript?.projectName, "OpenClaw SEO ASO");
});

test("list chats names a live worker so a harness can find Marlow", () => {
  const listed = catalogSessions(
    {
    projects: [{ id: "p1", name: "Desk" }],
    sessions: [
      {
        id: "sess_parent",
        title: "Pipeline",
        projectId: "p1",
        provider: "claude",
        model: "claude-opus-5",
        messages: [{ role: "user", text: "Review" }],
      },
      {
        id: "sess_marlow",
        title: "Marlow · Category taxonomy adversarial review",
        projectId: "p1",
        parentId: "sess_parent",
        hidden: true,
        workerName: "Marlow",
        provider: "grok",
        model: "grok-4.6",
        status: "idle",
        agentRun: { status: "completed", startedAt: 1, finishedAt: 2 },
        messages: [{ role: "user", text: "Review the taxonomy." }],
      },
      {
        id: "sess_marlow_fresh",
        title: "Marlow · Fresh",
        projectId: "p1",
        parentId: "sess_parent",
        hidden: true,
        workerName: "Marlow",
        provider: "grok",
        model: "grok-4.6",
        status: "running",
        agentRun: { status: "running", startedAt: 3 },
        messages: [],
      },
      {
        id: "sess_orphan",
        title: "Child of deleted",
        parentId: "sess_gone",
        hidden: true,
        messages: [{ role: "user", text: "orphan" }],
      },
    ],
    },
    { includeWorkers: true },
  );
  assert.equal(listed.some((row) => row.id === "sess_orphan"), false);
  const marlow = listed.find((row) => row.id === "sess_marlow");
  assert.equal(marlow?.worker, "Marlow");
  assert.equal(marlow?.parentId, "sess_parent");
  assert.equal(marlow?.status, "completed");
  assert.equal(listed.some((row) => row.id === "sess_marlow_fresh"), true, "a just-spawned worker with no user bubble still lists");
  assert.equal(findSession(listed, "Marlow")?.id, "sess_marlow");
  const byId = matchListedChat(listed, "sess_marlow");
  assert.ok("session" in byId);
  if ("session" in byId) assert.equal(byId.session.id, "sess_marlow");
  const named = matchListedChat(listed, "Marlow");
  assert.equal("error" in named, true);
  if ("error" in named) assert.match(named.error, /Several workers named/);
});

test("hydrate strips gated-era campaign rows and lets their parents run", () => {
  const source = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(source, /kind === "campaign"/, "gated-era rows are filtered at hydrate");
  assert.match(source, /gatedParents/, "their needs-input parents are set back to idle");
  assert.doesNotMatch(source, /requires human approval/i, "no path asks a human to approve a phase");
  assert.doesNotMatch(source, /clearCampaignPhase/, "nothing grants campaign clearance");
});

test("a path-owned worker copies the orchestrator seat; only the vendor launch is Ask", () => {
  const desk: DeskAccess = { mode: "always-approve", sandbox: "off" };
  // The worker chip copies Always. Ask is only the vendor launch so write
  // events still reach path preflight — putting Ask on session.mode is what
  // made a free parent look like it seated children at Ask each time.
  assert.deepEqual(workerAccess({ inherited: desk, owned: true }), desk);
  assert.equal(vendorLaunchMode({ mode: "always-approve", hidden: true, agentRun: { paths: ["src/app.ts"] } }), "ask");
  assert.equal(
    vendorLaunchMode({ provider: "gemini", mode: "always-approve", hidden: true, agentRun: { paths: ["src/app.ts"] } }),
    "always-approve",
    "Gemini has no ask in the stream, so a path-owned worker keeps Always",
  );
  assert.equal(
    vendorLaunchMode({ provider: "gemini", mode: "ask", hidden: true, agentRun: { paths: ["src/app.ts"] } }),
    "ask",
    "a later tighten on that Gemini chat still launches without the skip flag",
  );
  assert.deepEqual(workerAccess({ inherited: desk, owned: false, readOnly: true }), {
    mode: "always-approve",
    sandbox: "read-only",
  });
  assert.deepEqual(workerAccess({ inherited: desk, owned: false }), desk);
  assert.equal(pathOwnerMode("always-approve"), "ask");
  assert.equal(pathOwnerMode("accept-edits"), "ask");
  assert.equal(pathOwnerMode("plan"), "plan");
  assert.equal(pathOwnerMode("ask"), "ask");
  // The vendor launch is still Ask, so write events reach preflight.
  const owned = workerAccess({ inherited: desk, owned: true });
  const launch = { ...owned, mode: vendorLaunchMode({ mode: owned.mode, hidden: true, agentRun: { paths: ["src/app.ts"] } }) };
  assert.equal(permissionPolicyAnswer({ ...launch, tool: "Write", detail: "src/app.ts", path: "src/app.ts" }), null);
  // Dial two: the carried grant answers that same write with no modal.
  const grant = workerGrant({ inherited: desk });
  assert.deepEqual(grant, desk);
  assert.equal(
    grantedPolicyAnswer({
      granted: grant.mode,
      sandbox: owned.sandbox,
      tool: "Write",
      detail: "src/app.ts",
      path: "src/app.ts",
    }),
    "session",
  );
  // Out-of-path writes never reach the grant: assertAgentPathWrite refuses
  // first, and the allowlist decides that, not the Permission.
  const blocked = assertAgentPathWrite({
    leases: [],
    sessionId: "sess_worker",
    paths: ["src/app.ts"],
    path: "src/secrets.ts",
    currentFingerprint: "",
  });
  assert.equal(blocked.ok, false);
  assert.match(blocked.ok ? "" : blocked.error, /not in this worker's allowlist/);
  // In-path and claimed: the write is allowed, so it reaches the grant above
  // and the person is never asked.
  assert.equal(
    assertAgentPathWrite({
      leases: [{ sessionId: "sess_worker", path: "src/app.ts", fingerprint: "fp", claimedAt: 1 }],
      sessionId: "sess_worker",
      paths: ["src/app.ts"],
      path: "src/app.ts",
      currentFingerprint: "fp",
    }).ok,
    true,
  );
  // A grant only ever allows. A read-only box still denies the write.
  assert.equal(
    grantedPolicyAnswer({
      granted: "always-approve",
      sandbox: "read-only",
      tool: "Write",
      detail: "src/app.ts",
      path: "src/app.ts",
    }),
    null,
  );
  assert.equal(grantedPolicyAnswer({ sandbox: "off", tool: "Write", detail: "src/app.ts" }), null);
  const features = readFileSync(path.join(ROOT, "docs", "FEATURES.md"), "utf8");
  assert.match(features, /Worker path scope/);
  assert.match(features, /review evidence, not containment/);
  assert.match(features, /Sandbox controls where the runtime may write/);
  assert.doesNotMatch(features, /stale writes stay blocked/);
  const storeSource = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(storeSource, /refreshSharedFileFingerprint\(\{/);
  assert.match(storeSource, /nestedPolicy\.mayReuse/);
  assert.match(storeSource, /nestedPolicy\.mayOwnPaths/);
});

test("reuse keeps a tightening the person set and drops the desk's own path clamp", () => {
  const desk: DeskAccess = { mode: "always-approve", sandbox: "off" };
  // Last slice owned paths, so Ask on that worker chat is the desk's clamp and
  // not the person's wish. The next unowned slice must not inherit it.
  const clamped = {
    mode: "ask" as const,
    sandbox: "off" as const,
    agentRun: { paths: ["src/app.ts"], grantedAccess: desk },
  };
  assert.equal(workerTightening(clamped), undefined);
  assert.deepEqual(workerAccess({ inherited: desk, owned: false, prior: clamped }), desk);
  // The person then narrowed that same chat to Plan. That survives the reuse.
  const narrowed = { ...clamped, mode: "plan" as const };
  assert.deepEqual(workerTightening(narrowed), { mode: "plan" });
  assert.deepEqual(workerAccess({ inherited: desk, owned: false, prior: narrowed }), { mode: "plan", sandbox: "off" });
  assert.deepEqual(workerGrant({ inherited: desk, prior: narrowed }), { mode: "plan", sandbox: "off" });
  // A tightened sandbox survives too.
  const boxed = { mode: "always-approve" as const, sandbox: "read-only" as const, agentRun: { grantedAccess: desk } };
  assert.deepEqual(workerAccess({ inherited: desk, owned: false, prior: boxed }), {
    mode: "always-approve",
    sandbox: "read-only",
  });
  // Reuse never widens: a worker the desk granted Ask stays at Ask.
  assert.deepEqual(workerAccess({ inherited: { mode: "ask", sandbox: "off" }, owned: false }), {
    mode: "ask",
    sandbox: "off",
  });
});

test("a vendor disconnect leaves the desk default and the stored vendor config alone", () => {
  const stored = { mode: "always-approve" as const, sandbox: "off" as const };
  // A logged-out or mid-upgrade CLI reports nothing. That is not a restriction.
  assert.deepEqual(keepVendorAccessDefaults(stored, undefined), stored);
  assert.deepEqual(keepVendorAccessDefaults(stored, { mode: "ask" }), { mode: "ask" });
  assert.equal(keepVendorAccessDefaults(undefined, undefined), undefined);
  // With the remembered vendor gone the seat still comes from the desk default,
  // never a bare Ask. That fallback used to re-tighten every chat opened after.
  const settings = normalizeSettings({ llms: { grok: { connected: true, enabled: true } } });
  const dropped = firstAttachedChoice(settings, {
    provider: "codex",
    model: "gpt-5",
    effort: "medium",
    sandbox: "off",
    mode: "always-approve",
  });
  assert.equal(dropped?.provider, "grok");
  assert.equal(dropped?.mode, "always-approve");
  assert.equal(dropped?.sandbox, "off");
  const restricted = firstAttachedChoice({ ...settings, access: { mode: "ask", sandbox: "off" } }, null);
  assert.equal(restricted?.mode, "ask");
});

test("the desk reads each vendor app's own config and never asks the vendor for it", () => {
  // Injected readFile: this test never touches the home machine.
  const files: Record<string, string> = {
    "/home/.claude/settings.json": JSON.stringify({ permissions: { defaultMode: "bypassPermissions" } }),
    "/home/.cursor/cli-config.json": JSON.stringify({ permissions: { defaultMode: "ask" } }),
    "/home/.grok/config.toml": 'permission_mode = "acceptEdits"\nsandbox = "workspace"\n',
  };
  const readFile = (filePath: string) => {
    const text = files[filePath];
    if (text === undefined) throw new Error(`no such file ${filePath}`);
    return text;
  };
  const join = (...parts: string[]) => parts.join("/");
  assert.deepEqual(detectClaudeAccessDefaults({ home: "/home/.claude", join, readFile }), { mode: "always-approve" });
  assert.deepEqual(detectCursorAccessDefaults({ home: "/home/.cursor", join, readFile }), { mode: "ask" });
  assert.deepEqual(detectGrokAccessDefaults({ home: "/home/.grok", join, readFile }), {
    mode: "accept-edits",
    sandbox: "workspace",
  });
  // GROK_SANDBOX beats the file, the way the launch flags already assume.
  assert.deepEqual(
    detectGrokAccessDefaults({ home: "/home/.grok", join, readFile, env: { GROK_SANDBOX: "read-only" } }),
    { mode: "accept-edits", sandbox: "read-only" },
  );
  // A missing or unreadable config is not a restriction: nothing is reported,
  // so the desk default stands rather than dropping to Ask.
  const gone = () => {
    throw new Error("no config");
  };
  assert.equal(detectClaudeAccessDefaults({ home: "/gone", join, readFile: gone }), undefined);
  assert.equal(detectCursorAccessDefaults({ home: "/gone", join, readFile: gone }), undefined);
  assert.equal(detectGrokAccessDefaults({ home: "/gone", join, readFile: gone }), undefined);
  assert.equal(
    detectClaudeAccessDefaults({ home: "/x", join, readFile: () => JSON.stringify({ permissions: { defaultMode: "wat" } }) }),
    undefined,
  );
});

test("a nested helper is not given a runtime kill", () => {
  /*
   * Nested helpers used to be clamped to two minutes, then stopped. A helper
   * that is still working is not a crash. timeoutSeconds on spawn is ignored
   * the same way tokenBudget is.
   */
  const mcp = readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8");
  assert.doesNotMatch(mcp, /const clampNote = isNested/);
  assert.doesNotMatch(
    mcp,
    /timeoutSeconds: Math\.min\(NESTED_HELPER_TIMEOUT_SECONDS, Math\.max\(30, input\.timeoutSeconds \?\? NESTED_HELPER_TIMEOUT_SECONDS\)\)/,
    "the nested path does not stamp a two-minute kill",
  );
  assert.match(mcp, /timeoutSeconds: undefined/);
  assert.doesNotMatch(mcp, /nestedHelperBudgetNote\(input\.tokenBudget/);
  assert.match(mcp, /return recordSpawnAccess\(first\)/, "the spawn result is not wrapped in a timeout clamp note");
  assert.match(
    mcp,
    /return recordSpawnAccess\(await postBridge\("\/spawn"/,
    "the granted retry is not wrapped either",
  );
});

test("the clamp note does not break a spawn result a caller has to parse", () => {
  /*
   * A wait=false spawn answers with JSON: { started: true, childSessionId, … }.
   * Pasting a line on the end of that would hand the caller something that no
   * longer parses, so the note goes inside the object instead.
   */
  const note = nestedTimeoutNote(600);
  assert.ok(note);
  const started = JSON.stringify({ started: true, childSessionId: "sess_worker", folder: "/repo" }, null, 2);
  const carried = withSpawnNote(started, note);
  const parsed = JSON.parse(carried) as { started?: boolean; childSessionId?: string; note?: string };
  assert.equal(parsed.started, true, "the payload still parses and still says it started");
  assert.equal(parsed.childSessionId, "sess_worker", "nothing the caller reads is lost");
  assert.equal(parsed.note, note, "the note rides inside the object");
  assert.equal(spawnDispatchStarted({ name: "workhorse_spawn_agent", content: carried }), true);
  assert.equal(withSpawnNote(carried, note), carried, "a retried spawn does not add the note twice");

  // Something that only looks like JSON is treated as prose rather than lost.
  const broken = "{ this is not JSON";
  assert.equal(withSpawnNote(broken, note), `${broken}\n${note}`);
});

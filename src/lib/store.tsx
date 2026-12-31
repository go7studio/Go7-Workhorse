import {
  JUDGE_MODEL,
  boundJudgeReport,
  declaredStatus,
  forgetJudgeFailures,
  judgeBotsFor,
  judgeFailureAfter,
  judgeMayTry,
  judgeRunKey,
  normalizeJudge,
  type JudgeOutcome,
  type JudgeSettings,
  type RunJudgeOutcome,
} from "./judge";
import { createJudgeSlots, judgeSlotKey, rearmJudgeSlots, runWithOutcome, sweepJudgeSlots, type JudgeSlot, type JudgeSlots } from "./judge-slots";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { claudeAuthFailure } from "./claude-auth-failure";
import { receipts } from "./turn-receipts";
import { permissionDelivery, deliverPermission, expirePermission } from "./permission-delivery";
import { StoreContext, StoreRuntimeContext, useStoreSelector } from "./store-context";
export { useStore, useStoreReader, useStoreSelector } from "./store-context";
import { ClosedTurns } from "./turn-usage";
import { pauseStoppedGoal } from "./goal";
import { canApplyWatch, localCommandRefusal, steerQueueItem, queuedDelivery, type ReturnedPrompt } from "./send-ownership";
import { commandContinuesToVendor, commandsForSession, filterPalette, insertSlashCommand, matchCommand, slashTokenAtCaret } from "./commands";
import { driveComposer } from "./composer-drive";
import {
  BLENDER_OFF_NOTE,
  BLENDER_ON_NOTE,
  blenderStatusNote,
  parseBlenderCommand,
  presetOn,
  withPreset,
} from "./environment-presets";
import { applyVisualReply, requestVisualMessage, requestVisualScope, requestVisualSelect, requestVisualView } from "./visualize";
import { browserDebugSnap, closeBrowser, openNewBrowserTab, requestBrowserAdd, type BrowserAdd } from "../ui/pane-browser";
import { closeRewindAsk, showRewindAsk } from "../ui/rewind-ask";
import { openPaneMedia } from "../ui/pane-media";
import { rememberWorkedOpen } from "../ui/worked-open";
import { landingSettled, transcriptLandingGap } from "./transcript-scroll";
import { looksLikePaneMedia } from "./pane-media";
import { applyGoalIdleAndQueue, isWorkhorseGoalControl, isWorkhorseGoalIntent, parseGoalInput, parseGrokGoalLine } from "./goal";
import { nextGoalForSend, planHaltForward, prepareVendorSend, shouldIgnoreRedirectedCancel, stalePromptEvent, vendorTerminalAction } from "./vendor-send";
import { customPromptHistorySlice, customReplaySlice } from "./custom-history";
import { uid } from "./id";
import {
  archiveChat,
  autoRenameChat,
  deleteChat,
  deletedLiveSessions,
  vendorTurnIsLive,
  withComposerDrafts,
  appendUserMessage,
  deleteWorkerChats,
  dropQueuedPrompt,
  enqueuePrompt,
  canFlushQueuedHead,
  shouldEnqueueInsteadOfLiveSend,
  forkChat,
  lastUserMessage,
  applyDeleteWave,
  applyRenameDeskChat,
  listedChats,
  retainChatPreview as retainPreviewChat,
  applyComposerDrafts,
  pruneComposerDrafts,
  sameComposerDraft,
  snapComposerDraft,
  type ComposerDraftSnap,
  moveChat,
  projectAgentId,
  resolveListedChat,
  openDraft,
  renameChat,
  rewindToUserMessage,
  shiftQueuedPrompt,
  sidebarKeepsChat,
} from "./chats";
import { userIdsFromMessage } from "./rewind-checkpoint";
import { settledWorkers, workerJustSettled } from "./worker-settled";
import { foldersToCount, leftInFolderNote, workerLabel } from "./worker-folders";
import { createDeleteLane } from "./delete-lane";
import { deskPersistBodyEqual, hotSavePayload, persistDelayMs } from "./desk-persist";
import { restoredPanel } from "./restored-panel";
import { matchesTranscript, releaseTranscripts, viewTranscript, mergeTranscriptRows, normalizeRetentionDays, transcriptFetchPlan, transcriptStillOnDisk, transcriptTailStaysInline } from "./transcript-sidecar";
import { autoTitleForSend, firstUserText, suggestedTitleForSession, titleAcceptsVendor } from "./titles";
import {
  applyPermissionAnswer,
  autoAllowPermission,
  classifyPermissionTool,
  deskClampNote,
  describeElevation,
  elevationStillNeeded,
  standingGrant,
  elevationForBlock,
  enqueuePermission,
  grantedAccessLine,
  grantedPolicyAnswer,
  inboundAccess,
  classifyElevationInput,
  lineageGrant,
  continuedInheritedAccess,
  parseContinuedAccess,
  parseElevationInput,
  permissionPolicyAnswer,
  permissionResumeStatus,
  permissionSourceNote,
  promptOwner,
  requestedWorkerAccess,
  sandboxSourceNote,
  securityPolicyAnswer,
  spawnAccessLogDetail,
  vendorLaunchMode,
  workerAccess,
  workerGrant,
} from "./permissions";
import {
  computerForNewChat,
  computerForSpawnedWorker,
  computerHandDown,
  computerModelIsAlways,
  computerModelKey,
  withModelComputerAlways,
} from "./computer-seat";
import type { ComputerChoice, ComputerSeat } from "./computer-seat";
import {
  applyDeleteCustomBot,
  applyInstallCustomBot,
  publicBotCard,
  type PublicBotCard,
} from "./bot-setup";
import {
  applyUpdateCustomBot,
  botFromDraft,
  customBotAttached,
  customBotForSession,
  customBotServes,
  customEndpoint,
  draftReady,
  EMPTY_CUSTOM_DRAFT,
  normalizeCustomModelList,
} from "./custom-bots";
import { customSlotDrops, deskAfterCustomBotDeleted, deskAfterCustomBotEnabled } from "./custom-slot";
import {
  EMPTY_BOT_SEATS,
  noteBotSeat,
  normalizeBotSeats,
  rememberedVendorModel,
  replyForBot,
  withBotContext,
} from "./bot-seats";
import {
  DEFAULT_CHOICE,
  applyVendorCatalog,
  canonicalCustomModelQuery,
  contextWindowFor,
  contextWindowsFor,
  defaultModel,
  findChoice,
  findModel,
  modelName,
  normalizeModelId,
  parseEffort,
  parseEffortFromText,
  supportsFastMode,
  withEffort,
} from "./models";
import { applyStreamQueues, createStreamCommitScheduler, mergeStreamChunk, takeTurnTail } from "./stream-commit";
import { APP_VERSION } from "./app-info";
import type { AppUpdateCheckResult, AppUpdateOffer } from "./app-update";
import type { GrokBotWakeInput, GrokBotWakeStatus } from "./grok-bot-wake";
import {
  applyArchiveProject,
  applyCreateWorkhorseProject,
  applyDeleteProject,
  applyProjectChatFate,
  applyRenameDeskProject,
  applyReorderProjects,
  renameTookOnDesk,
  visibleProjectNames,
  emptyProject,
  findProjectByQuery,
  appendProjectFolder,
  chatContextFolders,
  folderKey,
  normalizeProject,
  primaryFolder,
  projectFolderPaths,
  projectForSpawn,
} from "./project";
import { isParentTakeoverTool, isWriteToolTitle, projectEdits, workerChangedFiles, writePathFromToolEvent } from "./project-edits";
import { isGrokBotModel, isGrokBotName, isLocalCustomUrl } from "./custom-http-identity";
import { workerCanReassign, workerCanRetry } from "./orchestration-ui";
import { assessWorkerVerification, unverifiedResult, verificationFromExec } from "./worker-verify";
import { GEMINI_LOGIN_REMOVED, isProviderId, providerById } from "./providers";
import { requiredSkillNotInstalled, sameDeskSkills, settleSpawnSkillReads, skillsForAutoLoad } from "./skills-catalog";
import { withSkillDiscoveryHint } from "./skill-suggestions";
import { mcpServersForSession, restrictMcpServersToTools } from "./mcp-servers";
import {
  fillSpawnAssignment,
  planDeskAssignment,
  withLoadedSkills,
} from "./desk-assignment";
import {
  filterCandidatesBySpawnAllowlist,
  filterCatalogBySpawnAllowlist,
  intersectSpawnAllowlists,
  normalizeSpawnAllowlist,
  resolveRequestedSpawnAllowlist,
  spawnAllowlistBlockedError,
  spawnAllowlistForCaller,
  spawnAllowlistNames,
  spawnSpecAllowed,
  spawnSpecDisplayName,
} from "./spawn-allowlist";
import {
  applyUpdateStockBot,
  DEFAULT_SETTINGS,
  firstAttachedChoice,
  isSettingsSection,
  keepVendorAccessDefaults,
  normalizeSettings,
  normalizeAgentSystems,
  normalizeRouting,
  normalizeSkillDiscovery,
  vendorAttachedForSession,
  vendorLaunchGate,
  withoutGeminiLogin,
} from "./settings";
import { acceptInboundEnvelope, allowedExternalCandidates, formatExternalAgentRef, parseExternalAgentRef } from "./agent-runtime";
import { decideDispatch } from "./dispatch";
import { projectExternalAgentCatalog } from "./external-catalog";
import { inboundDeskAction, inboundSpawnParent, mcpExposureProfile } from "../../electron/mcp-exposure";
import { linkBridgeHostFor } from "./link-bridge";
import {
  emptyTaskStore,
  envelopeForTrace,
  launchExternalAssignment,
  normalizeTaskStore,
  reconcileLineupOnRestart,
  reconcileTaskStoreOnRestart,
} from "./external-task";
import {
  activeRouteLoad,
  candidatesNamedBy,
  chooseRoutingDecision,
  retiredAutoModelError,
  describeRoutingMiss,
  inferTaskDomain,
  outcomesFromLearningEvents,
  RECENT_ROUTE_MS,
  routingCandidatesForDesk,
  routingPoolKey,
  routingDecisionEvidence,
  routingDecisionLogDetail,
  routingIdentityExcluded,
  routingProfileForModel,
  savedBotKnowledgeDepth,
  shouldRouteSessionTurn,
  shouldShadowRouteSessionTurn,
  spawnEffortFor,
  withBotKnowledgeDepth,
  withRunDraws,
} from "./routing";
import { mergeBotKnowledgeRubric, normalizeBotKnowledge } from "./bot-knowledge-rubric";
import { botKnowledgeSnapshot, orchestrationKnowledgeBrief, ORCHESTRATION_TASK_DOMAINS } from "./domain-benchmark";
import type { TaskDomain } from "./types";
import { applyBotScoresFeed, normalizeBotScoresFeed, type BotScoresView } from "./bot-scores";
import { applyModelPrices, normalizeModelPricesFeed } from "./model-prices";
import { botKnowledgeForAgents, findBots, findBotsDigest } from "./bot-search";
import type { RoutingCandidate } from "./routing";
import { orchestrationEnabled, toggleCrewMode } from "./workhorse-rules";
import type {
  AgentRun,
  AgentSystemsSettings,
  ChatMessage,
  ExternalTask,
  FileLease,
} from "./types";
import {
  approvePlanRun,
  assignPlanStep,
  blockPlanRun,
  cancelPlanRun,
  completePlanRun,
  grantExternalAgents,
  normalizePlanRun,
  pausePlanRun,
  readyAfterCancel,
  readyPlanStepIds,
  recordPlanEvidence,
  recordPlanEvent,
  reopenPlanStep,
  revisePlanStep,
  resumePlanRun,
  revokeExternalAgents,
  setPlanStepStatus,
  startPlanRun,
} from "./plan";
import {
  applyBackgroundBrowserSession,
  applyChromeAccessAnswer,
  chromeAccessDecision,
  chromeAccessPromptForBrowserTool,
  chromeGrantsFromSessions,
  restoreChromeAccess,
  restoredChromeAccessPrompt,
} from "./background-browser";
import { browserControlRefusal } from "./browser-access";
import { applyVendorBackgroundTask, dismissVendorTaskInList } from "./vendor-tasks";
import {
  applyCompactUsage,
  formatCompactLine,
  applyFailedPeerAsk,
  failPeerAskMessages,
  finishOpenToolMessages,
  mergeThoughtText,
  toolIsFinished,
  upsertCompactMessage,
  upsertToolMessage,
} from "./grok-events";
import { catalogSessions, chatPreview, formatPeerPrompt, matchListedChat, sameSessionCrew } from "./session-bridge";
import {
  boundLinkRead,
  linkReadMaxBytes,
  projectLinkCapacity,
  projectLinkChat,
  projectLinkChats,
  projectLinkStatus,
  type LinkReadRoute,
  type LinkReadState,
} from "./link-read";
import {
  addLineupRow,
  applyChildIdleSync,
  lineupStatusForTerminalRun,
  awaitAgentsWaits,
  buildLineupJoinPrompt,
  childReportText,
  deniedToolReason,
  emptyLineup,
  formatAwaitAgentsSnapshot,
  lineupIsTerminal,
  lineupSnapshot,
  VENDOR_ENDED_UNFINISHED,
  applyJoinRateLimitRetry,
  isJoinAssistantTurn,
  isLocalCustomSession,
  finishedAssignmentSpawnError,
  JOIN_MAX_ATTEMPTS,
  looksLikeJoinPrompt,
  handOverLineup,
  maybeEnqueueLineupJoin,
  queueWakeDelayMs,
  shouldJoinAfterChildSettle,
  reconcileIdleChildren,
  reconcilePersistedLineups,
  resolveLineupJoinOwner,
  setLineupRowStatus,
  stampLineupUserText,
  queueOpenPlanResume,
} from "./lineup";
import { boundLinkReply, linkLabel } from "./link-reply";
import { applyPlanAuditorSpawn, joinAndAdmit } from "./plan-admission";
import {
  applyJudgeOutcomes,
  workerReportText,
  applyCancelWorker,
  admitSpawn,
  callerExecutionFolder,
  spawnChildFolder,
  alwaysSkipsPathAllowlist,
  assertAgentPathWrite,
  pathOwnershipViolation,
  campaignGateError,
  claimSharedFiles,
  collectChildAgentReports,
  deskRoleOf,
  descendantSessionIds,
  vendorTextForSpawn,
  isHiddenSession,
  nestedSpawnError,
  nestedWorkerPolicy,
  normalizeMissionIteration,
  normalizeFileLeases,
  normalizePathAllowlist,
  overlappingAgentFiles,
  parentCrewSnapshot,
  parentHasRunningChildren,
  maxRootWorkers,
  nextCampaignPhase,
  nextMissionIteration,
  missionCapError,
  lowerMissionCap,
  rootSpawnError,
  resolveSpawnSpec,
  missionForDeskSpawn,
  findReusableWorker,
  findRunningWorkerOnSlice,
  formatParentCrewLine,
  fileContentsFingerprint,
  leasePathForWrite,
  refreshSharedFileFingerprint,
  resolveNamedWorker,
  spawnSliceLabel,
  resolveWorkerIsolation,
  parseWorkerHandoff,
  workerStartMessages,
  reserveWorkerName,
  pruneSpawnReservations,
  reserveSpawnAdmission,
  type SpawnReservation,
  recordParentTakeover,
  releaseCancelledSessionLeases,
  releaseDeletedSessionLeases,
  releaseSessionLeases,
  scopedChildAgentIds,
  type WorkerNameReservation,
  type WorkerRecord,
  shouldAutoRouteSpawn,
  parseProviderId,
  userLockedSpawnModel,
  lockedCursorGrokSpawn,
  predecessorRun,
  type PredecessorRun,
  predecessorStillWaiting,
  routingDecisionMatchesSpawn,
  constrainRouteCandidatesForSpawn,
  localBotModelConflictError,
  filterLocalHostModelConflicts,
  spawnContinuationHowToUse,
  afterBlockedReason,
  afterBriefFor,
  resolveSpawnAfter,
  spawnExclusions,
  spawnTurnOf,
  spawnWaitsForReply,
  withSubagentStatus,
  withFinishedTurnSubagentStatus,
  resolveAgentStatus,
  workerStatusSnapshot,
  workerSliceFromTitle,
  workerTaskTitle,
  continueWorkerRun,
  vendorDisplayName,
  workerReportedBlocked,
  isRetryableWorkerError,
} from "./subagents";
import {
  applySessionModelChange,
  applySessionPolicyChange,
  applyVendorTurnIdle,
  brainStamp,
  closeTurnLedgerOnly,
  customBotDisplayLabel,
  formatChatSidebar,
  normalizeMissionCaps,
  parsePermissionMode,
  parseSandbox,
  stampUnstampedMessages,
  vendorBrainChanged,
  vendorSessionForSend,
  applyStandingGrant,
  applySessionElevation,
} from "./session";
import { restoreApprovals, restoreSessions } from "./restore-sessions";
import { applyEnvironmentChange, sessionEnvironmentKind, sessionExecutionCwd } from "./session-environment";
import { parseScheduleCommand } from "./schedule";
import { withPortableHistory } from "./portable-history";
import { createPortableCheckpoint, messagesForPortableReplay } from "./portable-compaction";
import { appendLiveTool, appendOpenTurnUser, recordLiveCompact } from "./session-ledger";
import { fitModelImages, hasSendableAttachment } from "./images";
import { estimateMessageTokens } from "./context-stats";
import { buildSessionPreface, buildTurnContext, type PrefaceInput } from "./context-preface";
import {
  applyCompactOutcome,
  applyCursorLedger,
  applyUsageContext,
  backfillCursorUsage,
  estimateFromSessionTurn,
  joinCursorLedgerEvents,
  measureRunDraws,
  normalizeUsage,
  occupancyFromUsage,
  rangeStart,
  rehomeCustomUsage,
  rollupAgedUsage,
  settleTurnUsage,
  usageHasBilledTokens,
  usageHomeForReport,
  parseTokenUsageRange,
  tokenUsageReport,
} from "./usage";
import {
  beginAssignmentBudget,
  bookWorkerUsage,
  missionUsedTokens,
} from "./worker-budget";
import { clampPaneWidth, SIDEBAR_PANE, THREAD_PANE } from "./pane";
import {
  assistantHasVisibleReply,
  isCursorAuthRefusal,
  isVendorRateLimitError,
  isDeskAssistantNotice,
  keepStreamedAssistantText,
  shouldReviveIdleTurn,
  settleEmptyAssistantText,
  TURN_IDLE_AFTER_DONE_MS,
  TURN_IDLE_AFTER_TRAILING_MS,
  turnEndedWithoutProse,
  turnWorkedAfterAssistant,
  vendorFailedMessage,
  vendorSendTarget,
} from "./vendor-bridge";
import { cursorUsageLane } from "./cursor-lane";
import {
  collectWatchNotices,
  deskCallCatalog,
  deskCallRowFor,
  formatDeskRoster,
  evaluateWatchHold,
  vendorCallBlocked,
  vendorDeclinedForBot,
  vendorCardPermitKey,
  vendorGrantedForChat,
  vendorOverrideNeeded,
  spawnIsNoGo,
  watchHoldMessage,
  leftoverByWatchKey,
  dayKey,
  watchKeyForSession,
  normalizeWatch,
  normalizeWatchDayMarks,
  normalizeWatchPermits,
  customEditRetriesMeter,
  customMeterHealthAfter,
  dropBotEntry,
  planAfterRefresh,
  pruneWatchPermits,
  runCustomMeterBeat,
  PLAN_BEAT_MS,
  shouldRefreshPlansForRouting,
  syncWatchDayMarks,
  watchVendorStatuses,
  type CustomMeterHealth,
  type WatchHold,
  type WatchNotice,
} from "./watch";
import { applyWorkhorseToggle, isConcreteTheme, isTheme, nextTheme } from "./theme";
import { effectiveLearningMode, learningCaptures, normalizeLearning } from "./learning-policy";
import { normalizeLocalComputeSettings } from "./local-compute";
import { normalizeWorkshopPackIds, normalizeWorkshopSettings, type WorkshopSettings } from "./workshop-pack";
import { useTeamDesk, type TeamDeskApi } from "./team-desk";
import { agentTurnEvidence, learningEvidenceId } from "./learning-agent-evidence";
import { settleSessionGoals } from "./learning-goal";
import { BACKFILL_SUMMARY_CHARS, backfillEventId } from "./learning-backfill";
import type {
  AppState,
  CrewMode,
  CampaignPhase,
  CustomBot,
  CustomLlm,
  DeskAccess,
  EffortLevel,
  GrokPlanUsage,
  LinkedReference,
  McpServerConfig,
  PermissionMode,
  PermissionRequest,
  Profile,
  Project,
  ProviderId,
  ReferenceKind,
  SandboxProfile,
  Session,
  SessionEnvironment,
  SessionSecurityPolicy,
  MissionCaps,
  MissionIteration,
  DeskExportKind,
  DeskExportResult,
  DeskSkill,
  SettingsSection,
  Sheet,
  Theme,
  UsageDraft,
  UsageRange,
  SkillDiscoverySettings,
  WatchSettings,
  RoutingSettings,
} from "./types";

/** Authoritative concrete model ID for this turn's preface; omits auto/blank picks. */
function sessionPrefaceActiveModel(
  session: Pick<Session, "provider" | "model" | "customBotId">,
  settings: Pick<AppState["settings"], "customBots" | "llms">,
): string | undefined {
  if (session.provider === "custom") {
    const bot = customBotForSession(settings.customBots, session);
    const id = (session.model || bot?.model || settings.llms.custom.model || "").trim();
    return id && id.toLowerCase() !== "auto" ? id : undefined;
  }
  const id = (session.model || "").trim();
  return id && id.toLowerCase() !== "auto" ? id : undefined;
}

const EMPTY: AppState = {
  theme: "system",
  projects: [],
  sessions: [],
  activeProjectId: null,
  activeSessionId: null,
  pending: [],
  chromeAccessPrompt: null,
  leases: [],
  dismissedAttention: [],
  sheet: null,
  panel: null,
  settingsSection: "profile",
  settings: structuredClone(DEFAULT_SETTINGS),
  watchPermits: {},
  watchDayMarks: {},
  usage: [],
  usageRange: "month",
  usagePlanWindow: "weekly",
  sidebarWidth: SIDEBAR_PANE.fallback,
  threadWidth: THREAD_PANE.fallback,
  lastModel: DEFAULT_CHOICE,
  botSeats: EMPTY_BOT_SEATS,
  externalTasks: emptyTaskStore(),
};

export type Store = AppState & {
  ready: boolean;
  catalogRev: number;
  createProject: (name: string, folderPaths?: string[]) => string;
  openSheet: (sheet: Sheet) => void;
  closeSheet: () => void;
  selectProject: (id: string) => void;
  linkFolder: (path?: string) => Promise<void>;
  unlinkFolder: (folderId: string) => void;
  linkSessionFolder: (path: string, ownerId?: string) => void;
  unlinkSessionFolder: (folderId: string) => void;
  addReference: (kind: ReferenceKind, value: string, label?: string) => void;
  removeReference: (referenceId: string) => void;
  archiveProject: (id: string, archived?: boolean) => void;
  deleteProject: (id: string, chats: "keep" | "remove") => void;
  reorderProjects: (fromId: string, toId: string, place: "before" | "after") => void;
  startSession: (projectId?: string | null, provider?: ProviderId) => void;
  /** Open the chat that belongs to this project, or start one. Not the chat already on screen. */
  openProjectAgent: (projectId: string) => string | null;
  retainChatPreview: (sessionId: string) => void;
  summarizeLineup: (sessionId: string) => void;
  setSessionModel: (provider: ProviderId, model: string, customBotId?: string) => void;
  /** Provider button. Returns to that bot's last model and reply settings. */
  setSessionVendor: (provider: ProviderId, customBotId?: string) => void;
  setSessionRoutingMode: (mode: "auto" | "manual") => void;
  setCrewMode: (modes: CrewMode[] | undefined) => void;
  setMissionCaps: (caps: MissionCaps | undefined) => void;
  setSpawnAllowlist: (ids: string[] | undefined) => void;
  /** Pick an interrupted worker back up. Returns why not, when it cannot. */
  resumeAgentRun: (sessionId: string) => { ok: boolean; message: string };
  /** Re-run a failed, timed-out, or cancelled worker slice cleanly from its brief. */
  retryAgentRun: (sessionId: string) => { ok: boolean; message: string };
  /** Reassign an idle/stopped worker slice onto another vendor/model slot. */
  reassignAgentRun: (
    sessionId: string,
    target: { provider: ProviderId; model: string; effort?: EffortLevel | null; customBotId?: string },
  ) => { ok: boolean; message: string };
  createCustomBot: () => string | null;
  installCustomBot: (draft: CustomLlm) => { ok: boolean; created: boolean; bot?: PublicBotCard; error?: string };
  deleteCustomBot: (id: string) => void;
  updateCustomBot: (id: string, patch: Partial<CustomBot>) => void;
  setCustomBotEnabled: (id: string, enabled: boolean) => void;
  probeCustomDraft: () => Promise<{ ok: boolean; message: string }>;
  probeCustomBot: (id: string) => Promise<{ ok: boolean; message: string }>;
  /** Re-read the desk catalog. A custom host's freshly read model list lands here. */
  refreshVendorModels: () => void;
  setSessionEffort: (effort: EffortLevel) => void;
  setSessionFastMode: (on: boolean) => void;
  setSessionContextWindow: (tokens: number) => void;
  setSessionEnvironment: (kind: "local" | "worktree") => Promise<{ ok: boolean; message: string }>;
  selectSession: (id: string) => void;
  setComposerDraft: (id: string, text: string, images?: import("./types").ChatImage[], commit?: boolean) => void;
  renameSession: (id: string, title: string) => void;
  deleteSession: (id: string) => void;
  deleteWorkers: (parentId: string) => void;
  archiveSession: (id: string, archived?: boolean) => void;
  moveSession: (id: string, projectId: string) => void;
  forkFrom: (messageId: string, sessionId?: string) => void;
  send: (
    text: string,
    options?: { replaceUserId?: string; images?: import("./types").ChatImage[]; steer?: boolean; permit?: boolean; sessionId?: string; queueId?: string; vendorText?: string; onRefusal?: (message: string) => void },
  ) => boolean | void;
  dropQueued: (id: string) => void;
  steerQueued: (id: string) => string | void;
  resendFrom: (messageId: string, text: string) => void;
  rewindTo: (messageId: string) => void;
  editMessageId: string | null;
  requestEditMessage: (messageId: string) => void;
  requestEditLastPrompt: (sessionId?: string) => void;
  clearEditMessage: () => void;
  cancelRun: (sessionId?: string) => void;
  stopVendorTask: (sessionId: string, taskId: string) => void;
  dismissVendorTask: (sessionId: string, taskId: string) => void;
  setMode: (mode: PermissionMode) => void;
  setDeskAccess: (patch: Partial<DeskAccess>) => void;
  setSandbox: (sandbox: SandboxProfile) => void;
  setComputer: (choice: ComputerChoice) => void;
  setComputerDefault: (computer: ComputerSeat) => void;
  setChatPreset: (id: "blender", on: boolean) => void;
  setSessionVisual: (sessionId: string, visual: import("./visualize").StoredVisual | null) => void;
  noteDiagramReply: (sessionId: string, messageId: string, text: string) => void;
  setSecurityPolicy: (patch: Partial<SessionSecurityPolicy>) => void;
  setMcpServers: (servers: McpServerConfig[]) => Promise<void>;
  probeMcpServer: (serverName: string) => Promise<import("./types").McpProbeResult>;
  setApiTools: (tools: import("./types").ApiToolConfig[]) => Promise<void>;
  testApiTool: (tool: import("./types").ApiToolConfig) => Promise<{ ok: boolean; message: string }>;
  refreshGrokLogin: () => void;
  refreshCodexLogin: () => void;
  refreshClaudeLogin: (options?: { recheck?: boolean }) => void;
  refreshCursorLogin: () => void;
  refreshGeminiLogin: () => void;
  refreshCustomLogin: () => void;
  cycleTheme: () => void;
  toggleWorkhorseTheme: () => void;
  answerPermission: (id: string, answer: "once" | "session" | "deny") => void;
  /** Show the in-chat Chrome access prompt for browser tools. */
  promptChromeAccess: (sessionId: string, name?: string) => void;
  /**
   * This chat saves the allow on that chat. All chats saves it for every chat.
   * Decline starts a headless browser for this chat.
   */
  answerChromeAccess: (sessionId: string, access: "granted" | "declined", scope?: "session" | "always") => void;
  /** Standing Chrome switch. Off asks each chat that has not answered. */
  setChromeAlways: (on: boolean) => void;
  demoPermission: () => void;
  recordUsage: (draft: UsageDraft) => void;
  openSettings: (section?: SettingsSection) => void;
  closeSettings: () => void;
  openAddBot: () => void;
  closeAddBot: () => void;
  setSettingsSection: (section: SettingsSection) => void;
  /** False for a linked folder that has been moved or deleted. */
  folderExists: (path: string) => boolean;
  /**
   * The same answer, as a value that changes identity when it changes — so a
   * screen showing linked folders redraws when one of them dies.
   */
  missingFolderPaths: ReadonlySet<string>;
  deskSkills: DeskSkill[];
  listDeskSkills: () => Promise<DeskSkill[]>;
  refreshDeskSkills: () => Promise<DeskSkill[]>;
  massSendVendor: (
    id: ProviderId,
    kind: DeskExportKind,
    options?: { customBotId?: string; botName?: string },
  ) => Promise<DeskExportResult>;
  exportSession: (sessionId: string) => Promise<DeskExportResult>;
  importDeskSkill: () => Promise<DeskExportResult>;
  readDeskSkill: (
    query: string,
  ) => Promise<{ ok: boolean; skill?: { name: string; origin: import("./types").SkillOrigin; dir: string; text: string }; message?: string }>;
  deleteDeskSkill: (dir: string) => Promise<DeskExportResult>;
  pushDeskSkill: (dir: string, target: "grok" | "codex" | "claude" | "cursor", name?: string) => Promise<DeskExportResult>;
  updateProfile: (patch: Partial<Profile>) => void;
  setLlmConnected: (id: Exclude<ProviderId, "custom">, connected: boolean) => void;
  setLlmEnabled: (id: Exclude<ProviderId, "custom">, enabled: boolean) => void;
  updateLlmLink: (id: Exclude<ProviderId, "custom">, patch: Partial<Pick<import("./types").LlmLink, "name" | "color">>) => void;
  updateCustomLlm: (patch: Partial<CustomLlm>) => void;
  setTheme: (theme: Theme) => void;
  openUsage: () => void;
  closeUsage: () => void;
  setUsageRange: (range: UsageRange) => void;
  setUsagePlanWindow: (window: import("./types").UsagePlanWindow) => void;
  setSidebarWidth: (width: number) => void;
  setThreadWidth: (width: number) => void;

  setUsageBudget: (provider: ProviderId, tokens: number | null) => void;
  setRetentionDays: (days: number) => void;
  updateWatch: (patch: Partial<WatchSettings>) => void;
  updateRouting: (patch: Partial<RoutingSettings>) => void;
  saveBotKnowledgeRubric: (key: string, rubric: import("./bot-knowledge-rubric").BotKnowledgeRubricOverride | null) => void;
  /** Cheap / Balanced / Expensive. This is the depth Orchestrate uses. */
  saveBotKnowledgeDepth: (tier: "quick" | "balanced" | "deep") => void;
  updateSkillDiscovery: (patch: Partial<SkillDiscoverySettings>) => void;
  updateAgentSystems: (patch: Partial<AgentSystemsSettings>) => void;
  updateJudge: (patch: Partial<JudgeSettings>) => void;
  updateLocalCompute: (settings: import("./types").LocalComputeSettings) => void;
  updateWorkshop: (settings: WorkshopSettings) => Promise<void>;
  /** Which installed add-ons this chat has turned on. Empty clears the field. */
  setSessionWorkshopPacks: (sessionId: string, packIds: string[]) => void;
  /** Uninstall, yank, or a forced off: the add-on leaves every chat immediately. */
  dropWorkshopPackFromChats: (packId: string) => void;
  grantPlanExternalAgents: (sessionId: string, allow: boolean) => void;
  /** Take the plan off this chat. The bar goes away, and a cancelled lane is not picked back up. */
  dropPlan: (sessionId: string) => void;
  /** Public leaderboard scores the desk holds (LMArena), and the last check. Null outside the desktop app. */
  botScores: BotScoresView | null;
  /** Check the leaderboard now; download it if it moved. */
  refreshBotScores: () => Promise<void>;
  agentRuntimes: import("./external-catalog").AgentRuntimeStatus[];
  agentCatalog: import("./external-catalog").ExternalAgent[];
  refreshAgentRuntimes: () => Promise<void>;
  installExternalMcp: (hosts?: string[]) => Promise<{ ok: boolean; message?: string }>;
  linkConfig: () => Promise<string>;
  linkGrokBotOneshot: () => Promise<string>;
  grokBotWakeStatus: GrokBotWakeStatus | null;
  refreshGrokBotWake: () => Promise<GrokBotWakeStatus>;
  saveGrokBotWake: (input: GrokBotWakeInput) => Promise<GrokBotWakeStatus>;
  installLinkCommand: () => Promise<{ ok: boolean; message?: string }>;
  updateLearning: (patch: Partial<import("./learning-types").LearningSettings>) => void;
  watchNotices: WatchNotice[];
  watchHold: WatchHold | null;
  watchRestore: ReturnedPrompt | null;
  permitWatchHold: (kind: "once" | "conversation" | "until-reset") => void;
  denyWatchHold: () => void;
  clearWatchRestore: () => void;
  grokPlan?: import("./types").GrokPlanUsage;
  refreshGrokPlan: () => void;
  codexPlan?: import("./types").GrokPlanUsage;
  refreshCodexPlan: () => void;
  claudePlan?: import("./types").GrokPlanUsage;
  refreshClaudePlan: () => void;
  cursorPlan?: import("./types").GrokPlanUsage;
  refreshCursorPlan: () => void;
  geminiPlan?: import("./types").GrokPlanUsage;
  refreshGeminiPlan: () => void;
  customPlans: Record<string, import("./types").GrokPlanUsage | undefined>;
  customPlanKnown: Record<string, boolean>;
  /** Built-in vendors whose meter has answered at least once, by provider id. */
  vendorPlanKnown: Record<string, boolean>;
  refreshCustomPlans: () => void;
  quit: () => void;
  appUpdate: AppUpdateOffer | null;
  appUpdateBusy: boolean;
  appUpdateError: string | null;
  checkAppUpdate: (opts?: { reveal?: boolean }) => Promise<AppUpdateCheckResult>;
  applyAppUpdate: (version?: string) => Promise<void>;
  /** People sharing a project across desks through its journal. Not the crew tray. */
  team: TeamDeskApi;
};

function isLocalCustomTarget(
  bots: readonly import("./types").CustomBot[],
  hint: { provider?: string; model?: string; chat?: string; bot?: string; localOnly?: boolean; allowedBots?: string[] },
): boolean {
  if (hint.localOnly === true) {
    return bots.some((bot) => bot.enabled !== false && isLocalCustomUrl(bot.baseUrl));
  }
  const matchesLocalBot = (query: string) =>
    bots.some((bot) => {
      if (!isLocalCustomUrl(bot.baseUrl)) return false;
      const names = [bot.id, `bot:${bot.id}`, bot.name, bot.model, ...(bot.models ?? [])]
        .map((item) => item?.trim().toLowerCase())
        .filter((item): item is string => Boolean(item));
      return names.includes(query) || query.startsWith(`bot:${bot.id.toLowerCase()}:`);
    });
  if (Array.isArray(hint.allowedBots) && hint.allowedBots.length > 0) {
    const allowed = hint.allowedBots
      .map((value) => (typeof value === "string" ? value.trim().toLowerCase() : ""))
      .filter(Boolean);
    if (allowed.length > 0 && allowed.every(matchesLocalBot)) return true;
  }
  if (hint.provider && hint.provider !== "custom") return false;
  const candidates = [hint.bot, hint.model, hint.chat]
    .map((value) => (typeof value === "string" ? value.trim().toLowerCase() : ""))
    .filter(Boolean);
  if (candidates.length === 0) return false;
  return candidates.some(matchesLocalBot);
}

type SendOptions = {
  replaceUserId?: string;
  images?: import("./types").ChatImage[];
  steer?: boolean;
  permit?: boolean;
  permitKey?: string;
  fromQueue?: boolean;
  onRefusal?: (message: string) => void;
  queueId?: string;
  sessionId?: string;
  scheduledRunId?: string;
  hideUser?: boolean;
  joinAttempt?: number;
  afterGoalHalt?: boolean;
  /** Model payload when the bubble should show a shorter request. */
  vendorText?: string;
};

type LearningTurnLink = {
  correlationId: string;
  agentRunId: string;
  toolIds: string[];
};

const learningOutcomeEvents: Array<{
  kind: "outcome";
  provider?: ProviderId;
  model?: string;
  customBotId?: string;
  payload: Record<string, unknown>;
}> = [];

function emitLearningEvent(draft: {
  id?: string;
  createdAt?: number;
  kind: import("./learning-types").LearningEventKind;
  projectId?: string | null;
  sessionId?: string;
  provider?: ProviderId;
  model?: string;
  effort?: EffortLevel | null;
  payload: Record<string, unknown>;
  actorClass?: "human" | "agent" | "system";
  correlationId?: string;
  agentRunId?: string;
  toolIds?: string[];
  customBotId?: string;
}) {
  if (draft.kind === "outcome") {
    learningOutcomeEvents.push({
      kind: "outcome",
      provider: draft.provider,
      model: draft.model,
      customBotId: draft.customBotId,
      payload: draft.payload,
    });
    if (learningOutcomeEvents.length > 200) learningOutcomeEvents.splice(0, learningOutcomeEvents.length - 200);
  }
  void window.workhorse?.learningRecord?.({
    id: draft.id ?? uid("lev"),
    createdAt: draft.createdAt ?? Date.now(),
    kind: draft.kind,
    actorClass: draft.actorClass ?? "system",
    projectId: draft.projectId ?? undefined,
    sessionId: draft.sessionId,
    provider: draft.provider,
    model: draft.model,
    effort: draft.effort,
    correlationId: draft.correlationId,
    agentRunId: draft.agentRunId,
    toolIds: draft.toolIds,
    payload: draft.payload,
  });
}

/** Stable, so a second failed open replaces the note rather than stacking another. */
function deskForStorage(state: AppState): AppState {
  const sessions = releaseTranscripts(state.sessions);
  return sessions === state.sessions ? state : { ...state, sessions };
}

function storedChats(sessions: Session[]) {
  return listedChats(releaseTranscripts(sessions));
}

function missingTranscriptId(sessionId: string): string {
  return `msg_transcript_missing_${sessionId}`;
}

/**
 * Say it in the chat when a worker's steps will not load.
 *
 * Silence here reads as "this worker did no thinking", which is a lie about
 * what happened. One line, at the end, saying where the rest is. It costs a row
 * in the saved chat and it is worth that: the alternative is somebody deciding
 * a worker was lazy on the strength of a file that failed to open.
 *
 * The note is appended, and `mergeTranscriptRows` tolerates appended rows, so a
 * later launch that does find the sidecar still puts everything back in order.
 */
function noteMissingTranscript(state: AppState, sessionId: string, offloaded: number): AppState {
  const id = missingTranscriptId(sessionId);
  const session = state.sessions.find((item) => item.id === sessionId);
  if (!session || session.messages.some((message) => message.id === id)) return state;
  const note: ChatMessage = {
    id,
    role: "system",
    text: `${offloaded} ${offloaded === 1 ? "step is" : "steps are"} on disk and could not be loaded.`,
    createdAt: Date.now(),
  };
  return {
    ...state,
    sessions: state.sessions.map((item) =>
      item.id === sessionId ? { ...item, messages: [...item.messages, note] } : item,
    ),
  };
}

export function hydrateInterruptedPathLeases(raw: unknown, sessions: Session[]): FileLease[] {
  return normalizeFileLeases(raw).filter((lease) =>
    sessions.some((session) => {
      if (session.id !== lease.sessionId || !session.agentRun) return false;
      if (session.agentRun.status !== "running" && session.agentRun.status !== "interrupted") return false;
      return normalizePathAllowlist(session.agentRun.paths).some(
        (owned) => owned.toLowerCase() === lease.path.toLowerCase(),
      );
    }),
  );
}

/**
 * The worker already carrying this mission pass, when it is still going.
 *
 * A spawn that lands on a pass another worker is running now is a duplicate,
 * and the caller should be handed that worker rather than a second one. A pass
 * that has already ENDED is last wave's work: answering a new call with it
 * spawns nothing and hands back a report nobody asked for, which is how a
 * chat's finished mission came to swallow every later delegation.
 */
export function livePassForSpawn(
  sessions: Pick<Session, "id" | "parentId" | "agentRun" | "title" | "workerName" | "messages">[],
  callerId: string,
  mission: Pick<MissionIteration, "id" | "iteration">,
  requestedSlice?: string,
  options?: { prompt?: string; seed?: string },
): Pick<Session, "id" | "parentId" | "agentRun" | "title" | "workerName" | "messages"> | undefined {
  if (options?.seed === "fresh") return undefined;
  const want = requestedSlice?.trim().toLowerCase() ?? "";
  const wantPrompt = options?.prompt?.trim() ?? "";
  return sessions.find((session) => {
    if (session.parentId !== callerId) return false;
    if (session.agentRun?.status !== "running") return false;
    if (session.agentRun.mission?.id !== mission.id) return false;
    if (session.agentRun.mission?.iteration !== mission.iteration) return false;
    if (!want) return true;
    const existingSlice = workerSliceFromTitle(session.title ?? "", session.workerName).trim().toLowerCase();
    if (existingSlice && existingSlice !== want) return false;
    if (wantPrompt && existingSlice === want) {
      const existingPrompt = session.messages?.find((message) => message.role === "user")?.text?.trim() ?? "";
      if (existingPrompt && existingPrompt !== wantPrompt && !existingPrompt.includes(wantPrompt)) {
        return false;
      }
    }
    return true;
  });
}

export function cohereOpenWaveMission(input: {
  requested?: MissionIteration;
  lineup?: { mission?: MissionIteration; notifiedAt?: number };
  parentUserText?: string;
  isContinuation?: boolean;
  isVisibleMissionParent?: boolean;
}): MissionIteration | undefined {
  if (
    !input.isContinuation &&
    input.lineup?.mission &&
    !input.lineup.notifiedAt &&
    (input.requested?.previousWorkerIds.length ?? 0) === 0
  ) {
    return input.lineup.mission;
  }
  const parentText = input.parentUserText?.trim() ?? "";
  if (
    input.requested &&
    input.isVisibleMissionParent &&
    !input.isContinuation &&
    input.requested.iteration === 1 &&
    input.requested.previousWorkerIds.length === 0 &&
    parentText &&
    input.requested.acceptanceCriteria.length === 1 &&
    input.requested.acceptanceCriteria[0] === "The assigned task is complete and verified."
  ) {
    return { ...input.requested, objective: parentText };
  }
  return input.requested;
}

/**
 * The ceilings the person set under Mission on this chat. The desk applies
 * them itself, so a bot cannot drop the person's stop by leaving loop out of
 * the call. The person's field is a ceiling, never a default: where the call
 * named one too the lower of the two stands, dollars and tokens apart, so a
 * call may tighten the person's stop and never loosen it.
 */
export function withDeskMissionCaps(
  mission: MissionIteration | undefined,
  caps: MissionCaps | undefined,
): MissionIteration | undefined {
  if (!mission) return undefined;
  if (caps?.maxCostUsd === undefined && caps?.maxTokens === undefined) return mission;
  return {
    ...mission,
    maxCostUsd: lowerMissionCap(mission.maxCostUsd, caps.maxCostUsd),
    maxTokens: lowerMissionCap(mission.maxTokens, caps.maxTokens),
  };
}

export function campaignSpawnGate(input: {
  campaignContext: boolean;
  requested: MissionIteration | undefined;
  desk: MissionIteration | undefined;
}): { mission: MissionIteration | undefined; error: string | undefined; phase: Exclude<CampaignPhase, "build"> | undefined } {
  const mission = missionForDeskSpawn(input.requested, input.desk);
  const error = input.campaignContext ? campaignGateError(mission, input.desk) : undefined;
  const phase = mission && mission.phase !== "build" ? mission.phase : undefined;
  return { mission, error, phase };
}

/**
 * The mission contract the phase check rests on. maxCostUsd and maxTokens are
 * left out on purpose: they are the caller's ceiling, not part of that
 * contract, and a continuation is allowed to raise them. Comparing them would
 * make a raised cap look like a different mission and knock a build pass back.
 */
function sameMissionIteration(left: MissionIteration, right: MissionIteration): boolean {
  return (
    left.id === right.id &&
    left.mode === right.mode &&
    left.objective === right.objective &&
    JSON.stringify(left.acceptanceCriteria) === JSON.stringify(right.acceptanceCriteria) &&
    left.iteration === right.iteration &&
    left.maxIterations === right.maxIterations &&
    JSON.stringify(left.previousWorkerIds) === JSON.stringify(right.previousWorkerIds) &&
    left.phase === right.phase &&
    left.tokenBudget === right.tokenBudget
  );
}

/**
 * The Link continuation has already read the live worker wave before it asks the
 * store to spawn the next pass. A debounced store snapshot can still say that
 * those workers are running. Reconcile only that lifecycle lag,
 * and only when the desk's persisted lineup holds the exact prior manifest and
 * the request is the one-phase successor of it.
 */
function sessionsForDeskMissionDerivation(input: {
  sessions: Session[];
  requested: MissionIteration;
  lineup: MissionIteration | undefined;
  liveContinuation: { previousWorkerIds: string[]; completedWorkerIds: string[]; previousPass: number } | undefined;
}): Session[] {
  const prior = input.lineup;
  if (!prior || prior.iteration >= prior.maxIterations) return input.sessions;
  const ids = [...new Set(input.requested.previousWorkerIds.map((id) => id.trim()).filter(Boolean))];
  const liveIds = [...new Set((input.liveContinuation?.previousWorkerIds ?? []).map((id) => id.trim()).filter(Boolean))];
  const completedIds = [...new Set((input.liveContinuation?.completedWorkerIds ?? []).map((id) => id.trim()).filter(Boolean))];
  if (
    input.liveContinuation?.previousPass !== prior.iteration ||
    JSON.stringify(liveIds) !== JSON.stringify(ids) ||
    JSON.stringify(completedIds) !== JSON.stringify(ids)
  ) {
    return input.sessions;
  }
  const coordinator = ids
    .map((id) => input.sessions.find((session) => session.id === id))
    .find((session) => session?.agentRun?.mission?.mode === "adaptive");
  if (!coordinator?.agentRun?.mission || !sameMissionIteration(coordinator.agentRun.mission, prior)) {
    return input.sessions;
  }
  const phase = nextCampaignPhase(prior.phase);
  if (!phase) return input.sessions;
  const expected: MissionIteration = {
    ...prior,
    iteration: prior.iteration + 1,
    previousWorkerIds: ids,
    phase,
    clearance: undefined,
  };
  if (!sameMissionIteration(expected, input.requested)) return input.sessions;
  const workerIds = new Set(ids);
  return input.sessions.map((session) => {
    if (!workerIds.has(session.id) || !session.agentRun) return session;
    if (session.agentRun.status !== "running") return session;
    return { ...session, agentRun: { ...session.agentRun, status: "completed" } };
  });
}

/**
 * A build claim is never trusted. The desk may hold the requested pass because
 * it already persisted that exact lineup mission, or because it independently
 * derives the next pass from workers that carry its exact prior manifest.
 */
export function deskMissionForStoreSpawn(input: {
  sessions: Session[];
  parentId: string;
  requested: MissionIteration | undefined;
  lineup: MissionIteration | undefined;
  agentRun: MissionIteration | undefined;
  liveContinuation?: { previousWorkerIds: string[]; completedWorkerIds: string[]; previousPass: number };
}): MissionIteration | undefined {
  const requested = input.requested;
  if (requested && input.lineup?.id === requested.id && input.lineup.iteration === requested.iteration) {
    return input.lineup;
  }
  if (requested && requested.previousWorkerIds.length > 0) {
    const sessions = sessionsForDeskMissionDerivation({
      sessions: input.sessions,
      requested,
      lineup: input.lineup,
      liveContinuation: input.liveContinuation,
    });
    const derived = nextMissionIteration(
      sessions,
      input.parentId,
      requested.previousWorkerIds,
      requested.iteration - 1,
    );
    if (derived.ok && sameMissionIteration(derived.mission, requested)) return derived.mission;
  }
  return input.agentRun;
}

async function hydrate(value: unknown, liveRunIds: ReadonlySet<string>, cancelled: () => boolean): Promise<AppState | null> {
  if (!value || typeof value !== "object") return EMPTY;
  const { watchDismissed: _droppedWatchDismissed, ...record } = value as Partial<AppState> & {
    watchDismissed?: unknown;
    projects?: unknown[];
  };
  const projects = Array.isArray(record.projects)
    ? record.projects.map(normalizeProject).filter((item): item is Project => item !== null)
    : [];
  const panel = (record as { panel?: unknown }).panel;
  const settings = withBotKnowledgeDepth(normalizeSettings(record.settings), record.settings);
  const normalizedSessions = Array.isArray(record.sessions)
    ? await restoreSessions(record.sessions, liveRunIds, cancelled)
    : [];
  if (!normalizedSessions || cancelled()) return null;
  // The ledger is built before the lineups are reconciled, because a wave that
  // was mid-flight when the desk closed joins on restart and that join names
  // each worker's spend. Neither step reads anything reconcile writes: rehoming
  // reads provider, model and customBotId, the Cursor backfill reads the
  // transcript, and reconcile only touches status, titles, lineups and queues.
  const restored = rehomeCustomUsage(normalizeUsage(record.usage), settings.customBots, normalizedSessions);
  const usage = [...backfillCursorUsage(normalizedSessions, restored), ...restored];
  const rawSessions = reconcilePersistedLineups(normalizedSessions, Date.now(), usage);
  const sessions = queueOpenPlanResume(listedChats(
    applyUsageContext(rawSessions, usage).map((session) => {
      // Local intent titles only for defaults / old prompt slices. Do not rewrite
      // unlocked vendor, manual, or already-reduced titles on launch.
      const suggested = suggestedTitleForSession(session);
      const titled = suggested ? { ...session, title: suggested } : session;
      const lineup = reconcileLineupOnRestart(titled.lineup);
      const lined = lineup ? { ...titled, lineup } : titled;
      return withModelComputerAlways(lined, settings.computerAlways);
    }),
  ));
  const activeSessionId =
    typeof record.activeSessionId === "string" && sessions.some((session) => session.id === record.activeSessionId)
      ? record.activeSessionId
      : null;
  const rawPending = Array.isArray(record.pending) ? record.pending : [];
  const keptPending = restoreApprovals(sessions, rawPending.filter(
    (item) => !(item && typeof item === "object" && (item as { kind?: unknown }).kind === "campaign"),
  ), liveRunIds);
  const gatedParents = new Set(
    rawPending
      .filter((item) => item && typeof item === "object" && (item as { kind?: unknown }).kind === "campaign")
      .map((item) => String((item as { sessionId?: unknown }).sessionId ?? ""))
      .filter(Boolean),
  );
  for (const parent of gatedParents) {
    if (keptPending.some((item) => item && typeof item === "object" && (item as { sessionId?: unknown }).sessionId === parent)) continue;
    const index = sessions.findIndex((session) => session.id === parent);
    if (index >= 0 && sessions[index]?.status === "needs-input") {
      sessions[index] = { ...sessions[index]!, status: "idle" };
    }
  }
  const compactUsage = rollupAgedUsage(usage, settings.retentionDays);
  const leases = hydrateInterruptedPathLeases(record.leases, sessions);
  return {
    ...EMPTY,
    ...record,
    projects,
    sessions,
    activeSessionId,
    // A campaign row persisted from the gated era has no approver any more; it
    // would render as an ordinary ask and hold its parent at needs-input for a
    // click that must never be asked for. Drop it, and let the parent run.
    pending: keptPending,
    leases,
    dismissedAttention: Array.isArray(record.dismissedAttention)
      ? record.dismissedAttention.filter((item): item is string => typeof item === "string")
      : [],
    sheet: null,
    panel: restoredPanel(panel),
    settingsSection:
      panel === "usage"
        ? "usage"
        : isSettingsSection(record.settingsSection)
          ? record.settingsSection
          : "profile",
    settings,
    chromeAccessPrompt: restoredChromeAccessPrompt(record.chromeAccessPrompt, {
      deskAlways: settings.chromeAlways === true,
      sessions,
    }),
    watchPermits: normalizeWatchPermits((record as { watchPermits?: unknown }).watchPermits),
    watchDayMarks: normalizeWatchDayMarks((record as { watchDayMarks?: unknown }).watchDayMarks),
    deskPlans: (record as { deskPlans?: AppState["deskPlans"] }).deskPlans,
    usage: compactUsage,
    usageRange:
      record.usageRange === "today" || record.usageRange === "week" || record.usageRange === "all"
        ? record.usageRange
        : "month",
    usagePlanWindow: record.usagePlanWindow === "short" || record.usagePlanWindow === "weekly"
      ? record.usagePlanWindow
      : "weekly",
    sidebarWidth: clampPaneWidth((record as { sidebarWidth?: unknown }).sidebarWidth, SIDEBAR_PANE),
    threadWidth: clampPaneWidth((record as { threadWidth?: unknown }).threadWidth, THREAD_PANE),
    lastModel: normalizeChoice(record.lastModel),
    botSeats: normalizeBotSeats((record as { botSeats?: unknown }).botSeats),
    externalTasks: reconcileTaskStoreOnRestart(normalizeTaskStore((record as { externalTasks?: unknown }).externalTasks)),
    theme: isTheme(record.theme) ? record.theme : "system",
    themeReturn: isConcreteTheme(record.themeReturn) ? record.themeReturn : undefined,
    dismissedUpdateVersion:
      typeof (record as { dismissedUpdateVersion?: unknown }).dismissedUpdateVersion === "string"
        ? (record as { dismissedUpdateVersion: string }).dismissedUpdateVersion
        : undefined,
  };
}

function normalizeChoice(raw: unknown): AppState["lastModel"] {
  if (!raw || typeof raw !== "object") return DEFAULT_CHOICE;
  const record = raw as Partial<AppState["lastModel"]>;
  const provider = isProviderId(record.provider) ? record.provider : DEFAULT_CHOICE.provider;
  const model = normalizeModelId(
    provider,
    typeof record.model === "string" && record.model ? record.model : defaultModel(provider).id,
  );
  return {
    provider,
    model,
    effort: withEffort(provider, model, record.effort ?? DEFAULT_CHOICE.effort),
    sandbox: parseSandbox(String((record as { sandbox?: string }).sandbox ?? "")) ?? DEFAULT_CHOICE.sandbox ?? "off",
    mode: parsePermissionMode(String((record as { mode?: string }).mode ?? "")) ?? DEFAULT_CHOICE.mode ?? "ask",
    customBotId:
      typeof (record as { customBotId?: string }).customBotId === "string"
        ? (record as { customBotId?: string }).customBotId
        : undefined,
  };
}

function presetFrom(
  session: Pick<Session, "provider" | "model" | "effort" | "sandbox" | "mode" | "customBotId">,
  patch: Partial<AppState["lastModel"]> = {},
): AppState["lastModel"] {
  return {
    provider: patch.provider ?? session.provider,
    model: patch.model ?? session.model,
    effort: patch.effort !== undefined ? patch.effort : session.effort,
    sandbox: patch.sandbox ?? session.sandbox,
    mode: patch.mode ?? session.mode,
    customBotId:
      (patch.provider ?? session.provider) === "custom" ? patch.customBotId ?? session.customBotId : undefined,
  };
}

/** lastModel is the person's remembered brain. A hidden worker must not write it. */
function rememberLastModel(
  lastModel: AppState["lastModel"],
  session: Pick<Session, "provider" | "model" | "effort" | "sandbox" | "mode" | "customBotId" | "hidden"> | undefined,
  patch: Partial<AppState["lastModel"]> = {},
): AppState["lastModel"] {
  if (!session || session.hidden) return lastModel;
  return presetFrom(session, patch);
}

/**
 * Which run of a session the desk has told the vendor to stop.
 *
 * `cancelled` has to mean somebody cancelled it. A vendor CLI that ends its
 * turn after a denied tool reports the same stop reason as a real cancel, so
 * the only honest way to tell them apart is whether the desk asked.
 *
 * The mark is per run, not per chat. A reused worker keeps its session id, so
 * a mark left by the slice that was stopped would be read as a cancel of the
 * slice after it — a run nobody touched, reported as cancelled and quietly
 * denied its join. A new run writes its own key over the old one, so a stale
 * mark cannot be consumed by the run that follows it.
 */
const cancelAsked = new Map<string, string>();

/** The run a settle or a stop belongs to. A worker's id is not its run. */
function runKeyOf(session: Pick<Session, "agentRun"> | undefined): string {
  const run = session?.agentRun;
  if (!run) return "chat";
  return run.correlationId?.trim() || String(run.startedAt ?? "");
}

function peekCancelAsked(sessionId: string, runKey: string): boolean {
  const mark = cancelAsked.get(sessionId);
  return Boolean(mark) && mark === runKey;
}

function takeCancelAsked(sessionId: string, runKey: string): boolean {
  const mark = cancelAsked.get(sessionId);
  cancelAsked.delete(sessionId);
  return Boolean(mark) && mark === runKey;
}

function cancelVendorSession(session: Pick<Session, "id" | "provider" | "agentRun">) {
  receipts.cancelPreparation(session.id);
  cancelAsked.set(session.id, runKeyOf(session));
  if (session.provider === "codex") void window.workhorse?.codexCancel?.(session.id);
  else if (session.provider === "claude") void window.workhorse?.claudeCancel?.(session.id);
  else if (session.provider === "cursor") void window.workhorse?.cursorCancel?.(session.id);
  else if (session.provider === "gemini") void window.workhorse?.geminiCancel?.(session.id);
  else if (session.provider === "custom") void window.workhorse?.customCancel?.(session.id);
  else void window.workhorse?.grokCancel?.(session.id);
  // Stop kills the background browser process tree with the chat.
  void window.workhorse?.backgroundBrowserStopSession?.(session.id);
}

function stopDeletedWorkerSessions(before: Session[], after: Session[]) {
  for (const session of deletedLiveSessions(before, after)) cancelVendorSession(session);
}

function occupancyForSession(
  session:
    | {
        provider: ProviderId;
        model: string;
        customBotId?: string;
        contextWindow?: number;
        messages?: Parameters<typeof estimateMessageTokens>[0];
      }
    | undefined,
  draft: UsageDraft,
  seen?: number,
): number | undefined {
  if (typeof seen === "number" && seen > 0) return seen;
  const window = session
    ? contextWindowFor(session.provider, session.model, undefined, session.customBotId, session.contextWindow)
    : 0;
  if (draft.source === "estimate") {
    const occupying = session?.messages ? estimateMessageTokens(session.messages).tokens : 0;
    return occupancyFromUsage(
      { contextUsed: typeof draft.contextUsed === "number" && draft.contextUsed > 0 ? draft.contextUsed : undefined },
      window,
      occupying,
    );
  }
  return occupancyFromUsage(draft, window);
}

function settlePlanAssignment(
  sessions: Session[],
  parentId: string,
  childId: string,
  outcome: "completed" | "failed",
  report: string,
): Session[] {
  const child = sessions.find((item) => item.id === childId);
  if (child?.agentRun?.role === "auditor") {
    return applyPlanAuditorSpawn(sessions, parentId, [], { childId: uid("sess") }).sessions;
  }
  const stepId = child?.agentRun?.planStepId;
  if (!stepId) return sessions;
  return sessions.map((session) => {
    if (session.id !== parentId || !session.planRun || session.planRun.status !== "running") return session;
    let plan = session.planRun;
    const now = Date.now();
    if (outcome === "completed") {
      const evidence = recordPlanEvidence(plan, stepId, {
        id: uid("evidence"),
        kind: "runtime",
        label: child?.title || "Agent report",
        value: report.trim().slice(0, 4_000) || "Completed",
        recordedAt: now,
        sessionId: childId,
      }, now);
      if (evidence.ok) plan = evidence.plan;
    }
    if (outcome === "failed") {
      const settled = setPlanStepStatus(plan, stepId, "failed", {
        error: report.trim().slice(0, 1_000) || "Agent failed",
        now,
      });
      if (!settled.ok) return session;
      const logged = recordPlanEvent(settled.plan, {
        type: "agent.failed",
        stepId,
        sessionId: childId,
        correlationId: child?.agentRun?.correlationId,
      }, now);
      return { ...session, planRun: logged.ok ? logged.plan : settled.plan };
    }
    const logged = recordPlanEvent(plan, {
      type: "agent.completed",
      stepId,
      sessionId: childId,
      correlationId: child?.agentRun?.correlationId,
    }, now);
    return { ...session, planRun: logged.ok ? logged.plan : plan };
  });
}

function joinAdmit(
  sessions: Session[],
  parentId: string,
  state: Pick<AppState, "settings" | "usage" | "watchPermits" | "watchDayMarks">,
  plans: import("./watch").WatchPlans,
) {
  return joinAndAdmit(sessions, parentId, deskCallCatalog({
    settings: state.settings,
    usage: state.usage,
    plans,
    permits: state.watchPermits,
    dayMarks: state.watchDayMarks,
  }), { childId: uid("sess"), usage: state.usage });
}

function snapshotWriteInstance(
  state: AppState,
  sessionId: string,
  title: string,
  detail: string,
  toolCallId = "",
): void {
  if (!window.workhorse?.recordFileWrite || !isWriteToolTitle(title)) return;
  const filePath = writePathFromToolEvent(title, detail, toolCallId);
  if (!filePath) return;
  const session = state.sessions.find((item) => item.id === sessionId);
  const project =
    state.projects.find((item) => item.id === session?.projectId) ??
    state.projects.find((item) => item.id === state.activeProjectId);
  const roots = projectFolderPaths(project);
  void window.workhorse.recordFileWrite(filePath, roots);
}

/** Stable identity for "nothing is missing", so a redraw needs a real change. */
const NO_MISSING_FOLDERS: ReadonlySet<string> = new Set<string>();

/** How often a queued slice looks at the workers it comes after, and how long it waits for them. */
const AFTER_POLL_MS = 2_000;
const AFTER_WAIT_MS = 6 * 60 * 60_000;

/**
 * Folders the operating system empties on its own. `/private/tmp` is swept on a
 * schedule and `/var/folders` is per-boot scratch, so a project linked to either
 * is a project whose files are on a timer nobody set. `/tmp` is the same place
 * as `/private/tmp` under a symlink and has to be named separately, because the
 * picker hands back whichever one the person walked through.
 */
const VOLATILE_FOLDER_ROOTS = ["/tmp", "/private/tmp", "/var/folders", "/private/var/folders"];

export function volatileFolderPath(folder: string): boolean {
  const normalized = folder.trim().replace(/\/+$/, "");
  if (!normalized) return false;
  return VOLATILE_FOLDER_ROOTS.some((root) => normalized === root || normalized.startsWith(`${root}/`));
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(EMPTY);
  const [ready, setReady] = useState(false);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [appUpdate, setAppUpdate] = useState<AppUpdateOffer | null>(null);
  const [appUpdateBusy, setAppUpdateBusy] = useState(false);
  const [appUpdateError, setAppUpdateError] = useState<string | null>(null);
  const [catalogRev, setCatalogRev] = useState(0);
  const [deskSkills, setDeskSkills] = useState<DeskSkill[]>([]);
  const [grokPlan, setGrokPlan] = useState<GrokPlanUsage | undefined>();
  const [codexPlan, setCodexPlan] = useState<GrokPlanUsage | undefined>();
  const [claudePlan, setClaudePlan] = useState<GrokPlanUsage | undefined>();
  const [cursorPlan, setCursorPlan] = useState<GrokPlanUsage | undefined>();
  const [geminiPlan, setGeminiPlan] = useState<GrokPlanUsage | undefined>();
  const [customPlans, setCustomPlans] = useState<Record<string, GrokPlanUsage | undefined>>({});
  const [customPlanKnown, setCustomPlanKnown] = useState<Record<string, boolean>>({});
  // Runtime health, not settings: how many beats in a row this bot's meter has
  // answered nothing, so a host that rejects the key is not asked every beat.
  const [customMeterHealth, setCustomMeterHealth] = useState<Record<string, CustomMeterHealth | undefined>>({});
  const [vendorPlanKnown, setVendorPlanKnown] = useState<Record<string, boolean>>({});
  const [editMessageId, setEditMessageId] = useState<string | null>(null);
  const [watchHolds, setWatchHolds] = useState<WatchHold[]>([]);
  const watchHold = watchHolds.find(hold => hold.sessionId === state.activeSessionId) ?? null;
  const consumedHolds = useRef(new WeakSet<WatchHold>());
  const [returnedPrompts, setReturnedPrompts] = useState<ReturnedPrompt[]>([]);
  const watchRestore = returnedPrompts.find(item => item.sessionId === state.activeSessionId) ?? null;
  useEffect(() => {
    if (!watchHolds.length && !returnedPrompts.length) return;
    const ids = new Set(state.sessions.map(session => session.id));
    if (watchHolds.some(item => !ids.has(item.sessionId))) setWatchHolds(list => list.filter(item => ids.has(item.sessionId)));
    if (returnedPrompts.some(item => !ids.has(item.sessionId))) setReturnedPrompts(list => list.filter(item => ids.has(item.sessionId)));
  }, [state.sessions, watchHolds, returnedPrompts]);
  const persistTimer = useRef<number | null>(null);
  /** A worker finished and its write has not gone out yet. */
  const settledPending = useRef(false);
  const lateAckPending = useRef<Map<string, string>>(new Map());
  const persistBody = useRef<AppState | null>(null);
  /** When the oldest change not yet written was made; null once a save goes out. */
  const persistDirtySince = useRef<number | null>(null);
  /** Object identity of each listed chat in the last payload that left this window. */
  const persistSentRefs = useRef(new Map<string, AppState["sessions"][number]>());
  /** Object identity of the usage array in the last payload that left this window. */
  const persistSentUsageRef = useRef<AppState["usage"] | undefined>(undefined);
  const transcriptVisit = useRef<{
    id: string | null; path?: string; count?: number; asked: Set<string>;
  } | null>(null);
  const draftPersistTimer = useRef<number | null>(null);
  const composerDraftsRef = useRef<Record<string, ComposerDraftSnap>>({});
  const plansRef = useRef<import("./watch").WatchPlans>({});
  /** Orchestration routes handed out in the last few seconds, per pool. */
  const recentRoutesRef = useRef<Array<{ key: string; at: number }>>([]);
  // Read by the refresh loop, which is declared with no deps so it can be
  // called from the routing paths. Mirrors customMeterHealth, like plansRef.
  const meterHealthRef = useRef<Record<string, CustomMeterHealth | undefined>>({});
  /**
   * Synchronous per-bot generation counter for the custom meter beat.
   *
   * `meterHealthRef.current` only updates on render, so two overlapping
   * beats whose answers land in the same React batch both read the OLD
   * `lastTriedAt` and the older beat overwrites the newer one. The
   * generation counter is bumped inside `reserve` at dispatch time and
   * read inside `liveGeneration` at answer time, so a beat dispatched
   * after another one already started waiting on its host sees a live
   * figure strictly greater than its own reservation and drops the stale
   * write. Lives outside React state on purpose: the whole point is to
   * make the order not depend on when React happens to commit.
   */
  const meterGenerationRef = useRef<Record<string, number>>({});
  /**
   * Meter freshness on the routing paths (MASTER-AUDIT Repair 16).
   *
   * Nothing refreshed deskPlans except boot, the Usage pane and the setup
   * sheet, so a desk left open all day paced every spawn against a stale
   * reading. `runPlanRefresh` is filled in below, once the per-vendor
   * refreshers exist; `planRefreshAt` is the debounce, so a burst of spawns
   * costs one round of meter calls, not one per spawn.
   */
  const runPlanRefresh = useRef<() => void>(() => undefined);
  const planRefreshAt = useRef<number | undefined>(undefined);
  const pathLeasesRef = useRef<FileLease[]>([]);
  /** Root and nested spawns admitted before React commits the session. */
  const spawnAdmitRef = useRef<SpawnReservation[]>([]);
  const pathPermissionPreflight = useRef(new Set<string>());
  const approvedPathWrites = useRef(new Map<string, Array<{ path: string; root: string }>>());
  const pathFingerprintRefreshes = useRef(new Map<string, Promise<void>>());
  const forkFromRef = useRef<(messageId: string, sessionId?: string) => void>(() => undefined);
  const stateRef = useRef<AppState>(EMPTY);
  // Reports being scored right now, so two payload builds in flight do not bill twice.
  /** The judge's in-flight table. See judge-slots.ts. */
  const judgeSlotsRef = useRef<JudgeSlots>(createJudgeSlots());
  const workerNameReservations = useRef<WorkerNameReservation[]>([]);
  const deskSkillsRef = useRef<DeskSkill[]>([]);
  const grokAssistantId = useRef<Record<string, string>>({});
  /** Live vendor turn started, React has not committed `running` yet. */
  const liveTurnPending = useRef(new Set<string>());
  const grokChunkQueue = useRef<Record<string, string>>({});
  const grokChunkTextModes = useRef<Record<string, "delta" | undefined>>({});
  const grokThoughtQueue = useRef<Record<string, string>>({});
  const grokThoughtTextModes = useRef<Record<string, "delta" | undefined>>({});
  const [closedTurns] = useState(() => new ClosedTurns());
  const grokUsagePending = useRef<Record<string, (UsageDraft & { workerRunId?: string })[]>>({});
  const grokContextSeen = useRef<Record<string, number>>({});
  const turnIdleTimer = useRef<Record<string, number>>({});
  const verifyingRunRef = useRef<Set<string>>(new Set());
  const childSettlingRef = useRef<Map<string, string>>(new Map());
  const childTerminalRef = useRef<
    Map<
      string,
      {
        correlationId?: string;
        status: "failed" | "cancelled" | "timed-out" | "budget-exceeded" | "interrupted";
        error?: string;
      }
    >
  >(new Map());
  const recordChildTerminal = (
    sessionId: string,
    correlationId: string | undefined,
    status: "failed" | "cancelled" | "timed-out" | "budget-exceeded" | "interrupted",
    error?: string,
  ) => {
    childTerminalRef.current.set(sessionId, {
      correlationId,
      status,
      ...(error ? { error } : {}),
    });
  };
  const turnIdleStopReason = useRef<Record<string, string | undefined>>({});
  const pendingIdleClose = useRef<Record<string, () => void>>({});
  const redirectedAssistant = useRef<Record<string, string>>({});
  const ingestCursorLedgerRef = useRef<() => void>(() => undefined);
  const learningTurns = useRef<Record<string, LearningTurnLink>>({});
  const agentCatalogRef = useRef<import("./external-catalog").ExternalAgent[]>([]);
  const agentRuntimesRef = useRef<import("./external-catalog").AgentRuntimeStatus[]>([]);
  /**
   * Linked folders that are no longer on disk. The renderer decides which folder
   * a chat runs in but cannot stat, so a project that kept a link to a moved
   * repo went on choosing it and every agent died on a cwd that was not there.
   * Refreshed from the main process; empty until the first answer, which only
   * costs the old behaviour for a moment.
   */
  const missingFolders = useRef<ReadonlySet<string>>(NO_MISSING_FOLDERS);
  /*
   * The answer also has to be drawable. It stays in a ref because every caller
   * of folderExists needs the current one — a stale closure there sends an agent
   * to a folder that is gone — and it is mirrored into state because a ref
   * mutated inside a promise tells React nothing: Project Home went on drawing a
   * deleted folder as a live one until something unrelated forced a redraw.
   */
  const [missingFolderPaths, setMissingFolderPaths] = useState<ReadonlySet<string>>(NO_MISSING_FOLDERS);
  const folderExists = useCallback((path: string) => !missingFolders.current.has(path), []);
  const applyMissingFolders = useCallback((next: ReadonlySet<string>) => {
    const current = missingFolders.current;
    if (current.size === next.size && [...next].every((path) => current.has(path))) return;
    missingFolders.current = next;
    setMissingFolderPaths(next);
  }, []);

  const goalHaltedSessions = useRef(new Set<string>());
  const goalForwardAfterHalt = useRef<Record<string, { text: string; images: import("./types").ChatImage[]; hideUser: boolean }>>({});
  const claudePlanRetry = useRef<number | null>(null);
  const selectorStore = useRef<Store | null>(null);
  const selectorListeners = useRef(new Set<() => void>());
  const selectorRuntime = useMemo(
    () => ({
      getSnapshot: () => {
        if (!selectorStore.current) throw new Error("Workhorse store is not ready");
        return selectorStore.current;
      },
      subscribe: (listener: () => void) => {
        selectorListeners.current.add(listener);
        return () => selectorListeners.current.delete(listener);
      },
    }),
    [],
  );
  stateRef.current = state;
  const team = useTeamDesk({ ready, stateRef, setState });
  const teamRef = useRef(team);
  teamRef.current = team;
  pathLeasesRef.current = state.leases ?? [];
  spawnAdmitRef.current = pruneSpawnReservations(spawnAdmitRef.current, state.sessions);
  plansRef.current = { grok: grokPlan, codex: codexPlan, claude: claudePlan, cursor: cursorPlan, gemini: geminiPlan, custom: customPlans };
  meterHealthRef.current = customMeterHealth;

  /** Ask the meters again when a routing path is about to pace on an old reading. */
  const refreshPlansForRouting = useCallback((plans: import("./watch").WatchPlans, now = Date.now()) => {
    if (!shouldRefreshPlansForRouting({ plans, now, lastRefreshAt: planRefreshAt.current })) return;
    planRefreshAt.current = now;
    runPlanRefresh.current();
  }, []);

  /**
   * The desk wrote down what it picked and nothing about what it refused, so
   * "why has Auto never sent this bot real work" could only be answered by
   * replaying the ranker outside the app. One line per decision answers it here.
   */
  const recordRoutingDecision = useCallback(
    (input: Parameters<typeof routingDecisionLogDetail>[0]) => {
      if (!window.workhorse?.recordRoutingDecision) return;
      try {
        void window.workhorse.recordRoutingDecision(routingDecisionLogDetail(input)).catch(() => {});
      } catch {
        // A desk that cannot log still has to route.
      }
    },
    [],
  );
  useEffect(() => {
    setState((current) => ({ ...current, deskPlans: plansRef.current }));
  }, [grokPlan, codexPlan, claudePlan, cursorPlan, geminiPlan, customPlans]);

  // A built-in meter that has answered once is known, whatever it answered. A
  // 404, an auth failure, or a dead socket must read unknown, not "Loading…"
  // forever. Declared beside the plan state so every later fetch can reach it.
  const markVendorPlanKnown = useCallback((provider: ProviderId) => {
    setVendorPlanKnown((current) => (current[provider] ? current : { ...current, [provider]: true }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      // Ask what is live BEFORE reading state, and the gap between the two
      // cannot lie. A run that ends in between is already terminal on disk by
      // the time state is read, and terminal always wins; ask the other way
      // round and that run reads as running with no live handle, which is the
      // false death this whole change exists to stop. Nothing can start a run
      // in the gap, because the desk that starts them is the one booting.
      const live = window.workhorse?.liveRunIds ? await window.workhorse.liveRunIds() : [];
      if (cancelled) return;
      const saved = window.workhorse ? await window.workhorse.loadState() : null;
      if (!cancelled) {
        const next = await hydrate(saved, new Set(live), () => cancelled);
        if (!next || cancelled) return;
        await restoreChromeAccess(
          { deskAlways: next.settings.chromeAlways === true, grants: chromeGrantsFromSessions(next.sessions) },
          {
            setAlways: window.workhorse?.backgroundBrowserSetChromeAlways,
            setSession: window.workhorse?.backgroundBrowserSetChromeAccess,
          },
        );
        if (cancelled) return;
        setState(next);
        setReady(true);
        void (async () => {
          const grok = window.workhorse?.detectGrokLogin
            ? await window.workhorse.detectGrokLogin()
            : { connected: false, accessDefaults: undefined };
          const codex = window.workhorse?.detectCodexLogin
            ? await window.workhorse.detectCodexLogin()
            : { connected: false, accessDefaults: undefined };
          const claude = window.workhorse?.detectClaudeLogin
            ? await window.workhorse.detectClaudeLogin()
            : { connected: false, accessDefaults: undefined };
          const cursor = window.workhorse?.detectCursorLogin
            ? await window.workhorse.detectCursorLogin()
            : { connected: false, binary: null, accessDefaults: undefined };
          const catalog = window.workhorse?.listVendorModels
            ? await window.workhorse.listVendorModels()
            : null;
          if (catalog) {
            applyVendorCatalog(catalog);
            setCatalogRev((value) => value + 1);
          }
          setState((current) => {
            return {
              ...current,
              settings: {
                ...current.settings,
                llms: {
                  ...current.settings.llms,
                  // Each vendor's own recorded defaults, read off this machine.
                  // A detect that came back empty keeps what is already stored:
                  // a logged-out or mid-upgrade CLI is not the person tightening
                  // the desk, and writing its silence here used to do exactly
                  // that to every chat opened afterwards.
                  //
                  // vendorLaunchGate carries the other half of each detect: a
                  // vendor whose CLI is missing from the desk's PATH is
                  // connected and cannot start, and routing refuses it only if
                  // that reaches the link from here.
                  grok: {
                    ...current.settings.llms.grok,
                    available: Boolean(grok.connected),
                    accessDefaults: keepVendorAccessDefaults(
                      current.settings.llms.grok.accessDefaults,
                      grok.accessDefaults,
                    ),
                    ...vendorLaunchGate(grok),
                  },
                  codex: {
                    ...current.settings.llms.codex,
                    available: Boolean(codex.connected),
                    accessDefaults: keepVendorAccessDefaults(
                      current.settings.llms.codex.accessDefaults,
                      codex.accessDefaults,
                    ),
                    ...vendorLaunchGate(codex),
                  },
                  claude: {
                    ...current.settings.llms.claude,
                    available: Boolean(claude.connected),
                    needsAuth: Boolean((claude as { needsAuth?: boolean }).needsAuth),
                    accessDefaults: keepVendorAccessDefaults(
                      current.settings.llms.claude.accessDefaults,
                      claude.accessDefaults,
                    ),
                    ...vendorLaunchGate(claude),
                  },
                  cursor: {
                    ...current.settings.llms.cursor,
                    available: Boolean(cursor.binary || cursor.connected),
                    needsAuth: Boolean((cursor as { needsAuth?: boolean }).needsAuth) && !cursor.connected,
                    accessDefaults: keepVendorAccessDefaults(
                      current.settings.llms.cursor.accessDefaults,
                      cursor.accessDefaults,
                    ),
                    ...vendorLaunchGate(cursor),
                  },
                  gemini: withoutGeminiLogin(current.settings.llms.gemini),
                  custom: { ...current.settings.llms.custom, connected: false },
                },
              },
            };
          });
        })();
      }
    };
    void load().catch(() => { if (!cancelled) setRestoreFailed(true); });
    return () => {
      cancelled = true;
    };
  }, []);

  /*
   * A worker that ends with work no commit holds says so, once, in the chat
   * that sent it. A finished fix once sat uncommitted in a worker's folder for
   * five hours because nothing mentioned it. The count is main's, read from the
   * worker's own managed folder; it lands only if the worker is still on the
   * run that ended.
   */
  const countedFolders = useRef(new Set<string>());
  const noteFoldersLeft = useCallback((workers: Array<{ id: string; runKey: string }>) => {
    const count = window.workhorse?.folderLeft;
    if (!count) return;
    for (const { id, runKey } of workers) {
      if (countedFolders.current.has(runKey)) continue;
      countedFolders.current.add(runKey);
      void count(id)
        .then((left) => {
          if (!left?.ok) return;
          const files = left.changed + left.untracked;
          if (files <= 0) return;
          const at = Date.now();
          setState((current) => {
            const worker = current.sessions.find((session) => session.id === id);
            const run = worker?.agentRun;
            if (!worker || !run || `${id}:${run.runId ?? run.startedAt ?? ""}` !== runKey) return current;
            const note = leftInFolderNote(workerLabel(worker), files);
            return {
              ...current,
              sessions: current.sessions.map((session) => {
                if (session.id === id) return { ...session, agentRun: { ...run, leftInFolder: { files, at } } };
                if (worker.parentId && session.id === worker.parentId) {
                  return {
                    ...session,
                    messages: [
                      ...session.messages,
                      { id: uid("msg"), role: "system" as const, text: note, createdAt: at, subagentSessionId: id },
                    ],
                  };
                }
                return session;
              }),
            };
          });
        })
        .catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    if (!ready || !window.workhorse) return;
    const previous = persistBody.current;
    const durable = deskForStorage(state);
    persistBody.current = durable;
    // A chat click only changes the selection. Cloning the whole desk here
    // freezes the renderer so other chats cannot be selected.
    if (previous && deskPersistBodyEqual(previous, durable)) return;
    if (persistTimer.current) window.clearTimeout(persistTimer.current);
    const busy = state.sessions.some((session) => session.status === "running" || session.status === "needs-input");
    // A worker reaching a terminal state is the one write an outside caller is
    // waiting on. The Link helper learns a slice finished by reading this file,
    // so holding a settled worker behind the 2s busy debounce — which applies
    // exactly when other workers are still running — leaves a harness blind for
    // the whole window. Everything else can wait its turn.
    // Latched, not recomputed. Every state change clears the pending timer and
    // re-enters here; if a worker settled and then anything else moved before
    // that 0ms write ran — another worker streaming, which is the normal case
    // mid-wave — the recomputed `settled` would be false against the newer
    // previous and the finish would fall back to the 2s debounce. The latch
    // holds until a write actually happens.
    if (workerJustSettled(previous?.sessions, state.sessions)) settledPending.current = true;
    // A settled worker just spent a pool. The meter should say so before the
    // next routing call, not sixteen hours later when someone opens Usage. The
    // refresh is debounced to a minute and asks only for plans past the stale
    // age, so the latch staying up for a state change or two costs nothing.
    if (settledPending.current) refreshPlansForRouting(plansRef.current);
    if (settledPending.current) noteFoldersLeft(foldersToCount(settledWorkers(previous?.sessions, state.sessions), state.sessions));
    const now = Date.now();
    const dirtySince = persistDirtySince.current ?? now;
    persistDirtySince.current = dirtySince;
    persistTimer.current = window.setTimeout(() => {
      settledPending.current = false;
      persistDirtySince.current = null;
      const saved = storedChats(applyComposerDrafts(state.sessions, composerDraftsRef.current));
      const activeSessionId =
        state.activeSessionId && saved.some((session) => session.id === state.activeSessionId)
          ? state.activeSessionId
          : null;
      // While chats are running, send the ones that moved. The main process
      // already holds the rest; shipping them again clones every transcript.
      const payload = hotSavePayload({
        state,
        sessions: saved,
        activeSessionId,
        sent: persistSentRefs.current,
        sentUsage: persistSentUsageRef.current,
        busy,
      });
      persistSentRefs.current = payload.sent;
      persistSentUsageRef.current = payload.sentUsage;
      void window.workhorse
        ?.saveState(payload.body)
        .then((outcome) => {
          if (outcome?.reset) {
            persistSentRefs.current = new Map();
            persistSentUsageRef.current = undefined;
          }
          if (!lateAckPending.current.size) return;
          // Only a save that landed may acknowledge. Main coalesces saves under
          // load, refuses an empty snapshot over a richer file, and swallows a
          // failed write; each answers `written: false`, and no answer at all is
          // no landing either. The acknowledgement waits for a save that does.
          if (!outcome || !outcome.written) return;
          // Spent when this save carried the message — or when the chat that
          // asked is gone from the state this save was made from, so nothing
          // can ever carry it. A chat cannot reappear; an append cannot be
          // mistaken for one, because the asking chat existed to ask.
          for (const [reqId, sessionId] of [...lateAckPending.current]) {
            const landed = saved.some((session) => session.messages.some((message) => message.id === `msg_late_${reqId}`));
            const chatGone = !state.sessions.some((session) => session.id === sessionId);
            if (landed || chatGone) {
              lateAckPending.current.delete(reqId);
              void window.workhorse?.ackGrokBotLateAnswer?.(reqId);
            }
          }
        })
        .catch(() => undefined);
    }, persistDelayMs({ settled: settledPending.current, busy, dirtySince, now }));
  }, [ready, state]);

  // One read per visit. Do not let an old A request win after A → B → A.
  // The token survives unrelated renders while the same file is in flight.
  useEffect(() => {
    if (!ready) return;
    const id = state.activeSessionId;
    const open = state.sessions.find(item => item.id === id);
    const prior = transcriptVisit.current;
    if (!prior || prior.id !== id || prior.path !== open?.transcriptSidecar || prior.count !== open?.transcriptOffloaded) {
      if (prior?.id && prior.id !== id && releaseTranscripts(state.sessions, id) !== state.sessions) {
        setState(current => {
          const sessions = releaseTranscripts(current.sessions, current.activeSessionId);
          return sessions === current.sessions ? current : { ...current, sessions };
        });
      }
      transcriptVisit.current = { id, path: open?.transcriptSidecar, count: open?.transcriptOffloaded, asked: new Set() };
    }
    const visit = transcriptVisit.current!;
    const plan = transcriptFetchPlan({
      activeSessionId: id,
      sessions: state.sessions,
      asked: visit.asked,
    });
    if (!plan || !open) return;
    visit.asked.add(plan.sessionId);
    // Earlier reads older steps beside the session when a tail is inline.
    if (transcriptTailStaysInline(open.messages)) return;
    const bridge = window.workhorse?.loadTranscript;
    if (!bridge) return;
    const { sessionId, offloaded } = plan;
    void bridge(sessionId).catch(() => null).then(sidecar => {
      setState(current => {
        if (transcriptVisit.current !== visit || current.activeSessionId !== sessionId) return current;
        const live = current.sessions.find(item => item.id === sessionId);
        if (!live?.transcriptSidecar || live.transcriptSidecar !== visit.path || live.transcriptOffloaded !== offloaded) return current;
        const merged = matchesTranscript(live, sidecar) ? mergeTranscriptRows(live.messages, sidecar) : null;
        if (!merged) return noteMissingTranscript(current, sessionId, offloaded);
        const rows = merged.filter(message => message.id !== missingTranscriptId(sessionId));
        const inline = live.messages.filter(message => message.id !== missingTranscriptId(sessionId));
        const source = inline.length === live.messages.length ? live : { ...live, messages: inline };
        const view = viewTranscript(source, rows);
        return { ...current, sessions: current.sessions.map(item => item === live ? view : item) };
      });
    });
  }, [ready, state.activeSessionId, state.sessions]);

  const createProject = useCallback((name: string, folderPaths: string[] = []) => {
    const project = emptyProject(name, folderPaths);
    setState((current) => ({
      ...current,
      projects: [project, ...current.projects],
      sessions: withComposerDrafts(current.sessions, composerDraftsRef.current),
      activeProjectId: project.id,
      activeSessionId: null,
      panel: null,
    }));
    return project.id;
  }, []);

  const openSheet = useCallback((sheet: Sheet) => {
    setState((current) => ({ ...current, sheet }));
  }, []);

  const closeSheet = useCallback(() => {
    setState((current) => ({ ...current, sheet: null }));
  }, []);

  const selectProject = useCallback((id: string) => {
    setState((current) => ({
      ...current,
      panel: null,
      activeProjectId: id,
      activeSessionId: null,
      sessions: withComposerDrafts(current.sessions, composerDraftsRef.current),
      projects: current.projects.map((project) =>
        project.id === id ? { ...project, openedAt: Date.now() } : project,
      ),
    }));
  }, []);

  const linkFolder = useCallback(async (path?: string) => {
    const projectId = stateRef.current.activeProjectId;
    const picked = path
      ? { path }
      : window.workhorse
        ? await window.workhorse.pickFolder()
        : null;
    const folderPath = picked?.path;
    if (!folderPath) return;
    /*
     * Not a refusal. A project is a name and its folders are optional links, and
     * someone pointing a throwaway project at a scratch folder means it. But the
     * folder is emptied by the operating system, not by them, and a person who
     * links one without knowing that loses the work rather than the link. So:
     * said out loud once, at the moment of choosing, and marked on Project Home
     * for as long as the link is there.
     */
    if (volatileFolderPath(folderPath)) {
      void window.workhorse?.notifyDesktop?.({
        title: "That folder is temporary",
        body: `${folderPath} is cleared by the system, so work saved there can be gone after a restart. Link a folder you keep if the work matters.`,
      });
    }
    setState((current) => {
      if (!projectId) return current;
      return {
        ...current,
        projects: current.projects.map((project) => {
          if (project.id !== projectId) return project;
          const folders = appendProjectFolder(project.folders, folderPath, picked.bookmark);
          return folders === project.folders ? project : { ...project, folders };
        }),
      };
    });
  }, []);

  const unlinkFolder = useCallback((folderId: string) => {
    setState((current) => ({
      ...current,
      projects: current.projects.map((project) =>
        project.id === current.activeProjectId
          ? { ...project, folders: project.folders.filter((folder) => folder.id !== folderId) }
          : project,
      ),
    }));
  }, []);

  const linkSessionFolder = useCallback((folderPath: string, ownerId?: string) => {
    const next = folderPath.trim();
    if (!next) return;
    setState((current) => {
      const sessionId = ownerId ?? current.activeSessionId;
      if (!sessionId) return current;
      return {
        ...current,
        sessions: current.sessions.map((session) => {
          if (session.id !== sessionId) return session;
          const folders = appendProjectFolder(session.folders ?? [], next);
          return folders === session.folders ? session : { ...session, folders };
        }),
      };
    });
  }, []);

  const unlinkSessionFolder = useCallback((folderId: string) => {
    setState((current) => ({
      ...current,
      sessions: current.sessions.map((session) =>
        session.id === current.activeSessionId
          ? { ...session, folders: (session.folders ?? []).filter((folder) => folder.id !== folderId) }
          : session,
      ),
    }));
  }, []);

  const addReference = useCallback((kind: ReferenceKind, value: string, label?: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    const reference: LinkedReference = {
      id: uid("ref"),
      kind,
      value: trimmed,
      label: (label ?? trimmed).trim(),
    };
    setState((current) => ({
      ...current,
      projects: current.projects.map((project) =>
        project.id === current.activeProjectId
            && !(kind === "file" && project.references.some(item => item.kind === "file" && folderKey(item.value) === folderKey(trimmed)))
          ? { ...project, references: [...project.references, reference] }
          : project,
      ),
    }));
  }, []);

  const removeReference = useCallback((referenceId: string) => {
    setState((current) => ({
      ...current,
      projects: current.projects.map((project) =>
        project.id === current.activeProjectId
          ? { ...project, references: project.references.filter((item) => item.id !== referenceId) }
          : project,
      ),
    }));
  }, []);

  const archiveProject = useCallback((id: string, archived = true) => {
    setState((current) => {
      const projects = applyArchiveProject(current.projects, id, archived);
      if (!projects) return current;
      return { ...current, projects };
    });
  }, []);

  const reorderProjects = useCallback((fromId: string, toId: string, place: "before" | "after") => {
    setState((current) => {
      const projects = applyReorderProjects(current.projects, fromId, toId, place);
      if (!projects) return current;
      return { ...current, projects };
    });
  }, []);

  const deleteProject = useCallback((id: string, chats: "keep" | "remove") => {
    setState((current) => {
      const projects = applyDeleteProject(current.projects, id);
      if (!projects) return current;
      const sessions = applyProjectChatFate(current.sessions, id, chats);
      const gone = new Set(
        current.sessions.filter((session) => !sessions.some((item) => item.id === session.id)).map((session) => session.id),
      );
      stopDeletedWorkerSessions(current.sessions, sessions);
      const leases = releaseDeletedSessionLeases(current.leases ?? [], current.sessions, sessions);
      pathLeasesRef.current = leases;
      return {
        ...current,
        projects,
        sessions,
        leases,
        pending: current.pending.filter((item) => !gone.has(item.sessionId)),
        activeProjectId: current.activeProjectId === id ? null : current.activeProjectId,
        activeSessionId: current.activeSessionId && gone.has(current.activeSessionId) ? null : current.activeSessionId,
      };
    });
  }, []);

  const startSession = useCallback((projectId?: string | null, provider?: ProviderId) => {
    setState((current) => {
      const targetId = projectId === undefined ? null : projectId;
      const project = targetId ? current.projects.find((item) => item.id === targetId) ?? null : null;
      if (targetId && !project) return current;
      const remembered = firstAttachedChoice(current.settings, current.lastModel);
      if (!remembered && !provider) {
        return { ...current, panel: "settings", settingsSection: "llms" };
      }
      const picked = provider ?? remembered!.provider;
      if (picked === "gemini") return current;
      const model = provider ? defaultModel(provider).id : remembered!.model;
      const customBotId = picked === "custom" ? remembered?.customBotId : undefined;
      // A new chat starts at the desk default. It no longer copies the last
      // chat of the same vendor, and it no longer folds that vendor app's own
      // config in: one Codex read-only default then made every next Codex chat
      // read-only, and nobody had asked for that. Vendor, model and effort
      // still come from memory below.
      const seat = inboundAccess({
        desk: current.settings.access,
      });
      const choice = {
        provider: picked,
        model,
        effort: withEffort(picked, model, remembered?.effort ?? null),
        sandbox: seat.sandbox,
        mode: seat.mode,
        customBotId,
      };
      const opened = openDraft(applyComposerDrafts(current.sessions, composerDraftsRef.current), {
        id: uid("sess"),
        projectId: project?.id ?? null,
        provider: choice.provider,
        model: choice.model,
        customBotId,
        effort: withEffort(choice.provider, choice.model, choice.effort),
        title: "New chat",
        mode: choice.mode,
        sandbox: choice.sandbox,
        environment: { kind: "local" },
        securityPolicy: { network: "allowed", root: "allowed" },
        status: "idle",
        contextUsed: 0,
        messages: [],
        // A new chat keeps the model the person picked. Auto is a pick they
        // make on the chat afterwards; no setting puts a chat on Auto for them.
        routingMode: "manual",
        ...(computerForNewChat({
          appDefault: current.settings.computerDefault,
          modelAlways: computerModelIsAlways(current.settings.computerAlways, choice.provider, choice.model, customBotId),
        }) === "on"
          ? { computer: "on" as const }
          : {}),
      });
      return {
        ...current,
        lastModel: choice,
        sessions: opened.sessions,
        activeProjectId: project?.id ?? null,
        activeSessionId: opened.session.id,
        panel: null,
      };
    });
  }, []);

  const openProjectAgent = useCallback((projectId: string): string | null => {
    const current = stateRef.current;
    const project = current.projects.find((item) => item.id === projectId && item.archivedAt == null);
    if (!project) return null;
    const existing = projectAgentId(current.sessions, project.id);
    if (existing) {
      const next = {
        ...current,
        panel: null,
        activeProjectId: project.id,
        activeSessionId: existing,
        sessions: withComposerDrafts(current.sessions, composerDraftsRef.current, existing),
        projects: current.projects.map((item) =>
          item.id === project.id ? { ...item, openedAt: Date.now() } : item,
        ),
      };
      stateRef.current = next;
      setState(next);
      return existing;
    }
    const remembered = firstAttachedChoice(current.settings, current.lastModel);
    if (!remembered) {
      setState({ ...current, panel: "settings", settingsSection: "llms" });
      return null;
    }
    const picked = remembered.provider;
    if (picked === "gemini") return null;
    const model = remembered.model;
    const customBotId = picked === "custom" ? remembered.customBotId : undefined;
    const seat = inboundAccess({ desk: current.settings.access });
    const choice = {
      provider: picked,
      model,
      effort: withEffort(picked, model, remembered.effort ?? null),
      sandbox: seat.sandbox,
      mode: seat.mode,
      customBotId,
    };
    const opened = openDraft(applyComposerDrafts(current.sessions, composerDraftsRef.current), {
      id: uid("sess"),
      projectId: project.id,
      provider: choice.provider,
      model: choice.model,
      customBotId,
      effort: withEffort(choice.provider, choice.model, choice.effort),
      title: "New chat",
      mode: choice.mode,
      sandbox: choice.sandbox,
      environment: { kind: "local" },
      securityPolicy: { network: "allowed", root: "allowed" },
      status: "idle",
      contextUsed: 0,
      messages: [],
      routingMode: "manual",
      ...(computerForNewChat({
        appDefault: current.settings.computerDefault,
        modelAlways: computerModelIsAlways(current.settings.computerAlways, choice.provider, choice.model, customBotId),
      }) === "on"
        ? { computer: "on" as const }
        : {}),
    });
    const next = {
      ...current,
      lastModel: choice,
      sessions: opened.sessions,
      activeProjectId: project.id,
      activeSessionId: opened.session.id,
      panel: null,
      projects: current.projects.map((item) =>
        item.id === project.id ? { ...item, openedAt: Date.now() } : item,
      ),
    };
    stateRef.current = next;
    setState(next);
    return opened.session.id;
  }, []);

  const retainChatPreview = useCallback((sessionId: string) => {
    setState((current) => {
      const sessions = retainPreviewChat(current.sessions, sessionId);
      return sessions === current.sessions ? current : { ...current, sessions };
    });
  }, []);

  const summarizeLineup = useCallback((sessionId: string) => {
    const current = stateRef.current;
    const parentSession = current.sessions.find((item) => item.id === sessionId);
    const prompt = buildLineupJoinPrompt(current.sessions, sessionId, current.usage, {
      localModel: isLocalCustomSession(parentSession, current.settings.customBots),
    });
    if (!prompt) return;
    sendRef.current(prompt, { sessionId, hideUser: true, joinAttempt: 1 });
  }, []);

  const setSessionModel = useCallback((provider: ProviderId, model: string, customBotId?: string) => {
    const current = stateRef.current;
    const session = current.sessions.find((item) => item.id === current.activeSessionId);
    if (!session) return;
    const botId = provider === "custom" ? customBotId : undefined;
    if (provider === "custom" && botId) {
      const bot = current.settings.customBots.find((item) => item.id === botId);
      if (!bot || !customBotServes(bot, model)) return;
    }
    // A hidden worker keeps the effort it was given. A visible chat restores
    // the bot it is moving to, after the one it is leaving has been saved.
    const remember = session.hidden !== true;
    const booked = remember ? noteBotSeat(current.botSeats, session) : current.botSeats;
    const arrival = remember
      ? replyForBot(booked, session, { provider, model, customBotId: botId, effort: null })
      : { effort: withEffort(provider, model, session.effort) };
    const switched =
      session.provider !== provider ||
      session.customBotId !== botId ||
      session.model !== model ||
      session.effort !== arrival.effort ||
      (remember && Boolean(session.fastMode) !== (arrival.fastMode === true));
    if (switched) {
      receipts.resetWindow(session.id);
      // One router for every vendor: this and the mode, sandbox and network
      // switches below had copies with no Cursor branch, so a Cursor run kept
      // going on the model or the access the person had just taken from it.
      cancelVendorSession(session);
    }
    setState((latest) => {
      const live = latest.sessions.find((item) => item.id === session.id);
      if (!live) return latest;
      if (provider === "custom" && botId) {
        const bot = latest.settings.customBots.find((item) => item.id === botId);
        if (!bot || !customBotServes(bot, model)) return latest;
      }
      const rememberLive = live.hidden !== true;
      const bookedLive = rememberLive ? noteBotSeat(latest.botSeats, live) : latest.botSeats;
      const arrivalLive = rememberLive
        ? replyForBot(bookedLive, live, { provider, model, customBotId: botId, effort: null })
        : { effort: withEffort(provider, model, live.effort) };
      const next = applySessionModelChange(live, {
        provider,
        model,
        effort: arrivalLive.effort,
        customBotId: botId,
        ...(rememberLive ? { fastMode: arrivalLive.fastMode === true } : {}),
      });
      const replied = rememberLive ? withBotContext(next, arrivalLive.contextWindow) : next;
      const modelAlways = computerModelIsAlways(latest.settings.computerAlways, provider, model, botId);
      const seated = modelAlways ? { ...replied, computer: "on" as const, computerHold: undefined } : replied;
      const nextState = {
        ...latest,
        botSeats: rememberLive ? noteBotSeat(bookedLive, seated) : latest.botSeats,
        lastModel: rememberLastModel(latest.lastModel, seated),
        sessions: latest.sessions.map((item) =>
          item.id === live.id ? { ...seated, routingMode: "manual" as const, routingDecision: undefined } : item,
        ),
      };
      stateRef.current = nextState;
      return nextState;
    });
  }, []);

  const setSessionVendor = useCallback((provider: ProviderId, customBotId?: string) => {
    if (provider === "gemini") return;
    const current = stateRef.current;
    const session = current.sessions.find((item) => item.id === current.activeSessionId);
    if (!session) return;
    const botId = provider === "custom" ? customBotId?.trim() : undefined;
    if (provider === "custom" && !botId) return;
    const already =
      session.routingMode !== "auto" &&
      session.provider === provider &&
      (session.customBotId || undefined) === botId;
    if (already) return;
    let model = rememberedVendorModel(current.botSeats, provider, botId);
    if (provider === "custom") {
      const bot = current.settings.customBots.find((item) => item.id === botId);
      if (!bot) return;
      // No memory yet: keep a model this connection already serves, so the
      // first return does not demote a chat onto the bot's default.
      if (!model || !customBotServes(bot, model)) {
        model = customBotServes(bot, session.model) ? session.model : bot.model;
      }
    } else if (!model || !findModel(provider, model)) {
      model = defaultModel(provider).id;
    }
    setSessionModel(provider, model, botId);
  }, [setSessionModel]);

  const setSessionRoutingMode = useCallback((mode: "auto" | "manual") => {
    setState((current) => ({
      ...current,
      sessions: current.sessions.map((item) =>
        item.id === current.activeSessionId
          ? { ...item, routingMode: mode, ...(mode === "manual" ? { routingDecision: undefined } : {}) }
          : item,
      ),
    }));
  }, []);

  const setCrewMode = useCallback((modes: CrewMode[] | undefined) => {
    setState((current) => ({
      ...current,
      sessions: current.sessions.map((item) =>
        item.id === current.activeSessionId ? { ...item, crewModes: modes } : item,
      ),
    }));
  }, []);

  const setMissionCaps = useCallback((caps: MissionCaps | undefined) => {
    const missionCaps = normalizeMissionCaps(caps);
    setState((current) => ({
      ...current,
      sessions: current.sessions.map((item) =>
        item.id === current.activeSessionId ? { ...item, missionCaps } : item,
      ),
    }));
  }, []);

  const setSpawnAllowlist = useCallback((ids: string[] | undefined) => {
    const spawnAllowlist = normalizeSpawnAllowlist(ids);
    setState((current) => ({
      ...current,
      sessions: current.sessions.map((item) =>
        item.id === current.activeSessionId ? { ...item, spawnAllowlist } : item,
      ),
    }));
  }, []);

  const setSessionEffort = useCallback((effort: EffortLevel) => {
    setState((current) => {
      const session = current.sessions.find((item) => item.id === current.activeSessionId);
      if (!session || !withEffort(session.provider, session.model, effort)) return current;
      const seated = { ...session, effort };
      return {
        ...current,
        botSeats: session.hidden ? current.botSeats : noteBotSeat(current.botSeats, seated),
        lastModel: rememberLastModel(current.lastModel, session, { effort }),
        sessions: current.sessions.map((item) =>
          item.id === session.id ? seated : item,
        ),
      };
    });
  }, []);

  const setSessionFastMode = useCallback((on: boolean) => {
    const current = stateRef.current;
    const session = current.sessions.find((item) => item.id === current.activeSessionId);
    if (!session || !supportsFastMode(session.provider, session.model)) return;
    const nextFast = on === true;
    if (Boolean(session.fastMode) === nextFast) return;
    cancelVendorSession(session);
    setState((latest) => {
      const live = latest.sessions.find((item) => item.id === latest.activeSessionId);
      if (!live || !supportsFastMode(live.provider, live.model)) return latest;
      const next = applySessionModelChange(live, {
        provider: live.provider,
        model: live.model,
        effort: live.effort,
        customBotId: live.customBotId,
        fastMode: nextFast,
      });
      return {
        ...latest,
        botSeats: live.hidden ? latest.botSeats : noteBotSeat(latest.botSeats, next),
        sessions: latest.sessions.map((item) => (item.id === live.id ? next : item)),
      };
    });
  }, []);

  const setSessionContextWindow = useCallback(async (tokens: number) => {
    const pick = Math.round(tokens);
    const session = stateRef.current.sessions.find((item) => item.id === stateRef.current.activeSessionId);
    if (!session) return;
    if (!contextWindowsFor(session.provider, session.model).includes(pick)) return;
    const sessionId = session.id;
    const result = await receipts.changeWindow(session, pick, () => session.provider === "grok"
      ? window.workhorse?.grokContextWindow?.(sessionId, pick, session.model) : undefined);
    if (!result) return;
    setState((current) => {
      const live = current.sessions.find((item) => item.id === sessionId);
      if (!live || live.provider !== session.provider || live.model !== session.model) return current;
      const applied = result.status === "rejected" ? result.effective : pick;
      if (!applied || !contextWindowsFor(live.provider, live.model).includes(applied)) return current;
      if (live.contextWindow === applied) return current;
      const seated = { ...live, contextWindow: applied };
      return {
        ...current,
        botSeats: live.hidden ? current.botSeats : noteBotSeat(current.botSeats, seated),
        sessions: current.sessions.map((item) =>
          item.id === live.id ? seated : item,
        ),
      };
    });
  }, []);

  const setSessionEnvironment = useCallback(async (kind: "local" | "worktree") => {
    const snapshot = stateRef.current;
    const session = snapshot.sessions.find(item => item.id === snapshot.activeSessionId);
    if (!session) return { ok: false, message: "No chat is selected." };
    if (session.status !== "idle") {
      return { ok: false, message: "Wait for this turn to finish before changing its environment." };
    }
    if (kind === sessionEnvironmentKind(session.environment)) {
      return { ok: true, message: "This workspace is already selected." };
    }
    const project = snapshot.projects.find(item => item.id === session.projectId);
    const root = primaryFolder(project, folderExists)?.path ?? "";
    const apply = (next: SessionEnvironment, message: string) => {
      const change = (current: AppState) => applyEnvironmentChange(current, session, root, next, folderExists);
      if (change(stateRef.current) === stateRef.current) {
        return { ok: false, message: "The chat or folder changed. Select the workspace again." };
      }
      setState(change);
      return { ok: true, message };
    };
    if (kind === "local") return apply({ kind }, "This chat now works in the linked project folder.");
    if (!root) return { ok: false, message: "Link a project folder before creating a worktree." };
    if (!window.workhorse?.ensureWorktree) {
      return { ok: false, message: "Restart Workhorse before creating a managed worktree." };
    }
    const result = await window.workhorse.ensureWorktree({ sessionId: session.id, root })
      .catch(() => ({ ok: false as const, message: "Could not create the worktree. Check the folder and try again." }));
    if (!result.ok) return result;
    return apply(
      { kind, path: result.path, gitRoot: result.gitRoot, head: result.head },
      result.reused ? "Reopened this chat's managed worktree." : "Created an isolated worktree for this chat.",
    );
  }, [folderExists]);

  const selectSession = useCallback((id: string) => {
    setState((current) => {
      const session = current.sessions.find((item) => item.id === id);
      return {
        ...current,
        panel: null,
        activeSessionId: id,
        activeProjectId: session?.projectId ?? null,
        sessions: withComposerDrafts(current.sessions, composerDraftsRef.current, id),
      };
    });
  }, []);

  const flushDrafts = useCallback(() => {
    if (draftPersistTimer.current !== null) window.clearTimeout(draftPersistTimer.current);
    draftPersistTimer.current = null;
    pruneComposerDrafts(composerDraftsRef.current, stateRef.current.sessions);
    void window.workhorse?.saveComposerDrafts?.(composerDraftsRef.current);
  }, []);

  // Unmount can commit once more after a project disappears. Check again at
  // flush, and avoid building a set on every token while the list is stable.
  const draftOwners = useRef<string[]>([]);
  useEffect(() => {
    if (!ready) return;
    const ids = draftOwners.current;
    if (ids.length === state.sessions.length && ids.every((id, i) => id === state.sessions[i]?.id)) return;
    draftOwners.current = state.sessions.map(session => session.id);
    if (pruneComposerDrafts(composerDraftsRef.current, state.sessions)) flushDrafts();
  }, [ready, state.sessions, flushDrafts]);

  const setComposerDraft = useCallback((id: string, text: string, images?: import("./types").ChatImage[], commit = false) => {
    const snap = snapComposerDraft(text, images);
    if (sameComposerDraft(composerDraftsRef.current[id], snap)) {
      if (!commit) return;
    } else {
      // Visiting an empty chat alone should not create a draft or schedule I/O.
      if (!composerDraftsRef.current[id] && !snap.text && !snap.images?.length && !commit) return;
      composerDraftsRef.current[id] = snap;
      if (draftPersistTimer.current) window.clearTimeout(draftPersistTimer.current);
      draftPersistTimer.current = window.setTimeout(flushDrafts, 800);
    }
    if (!commit) return;
    setState((current) => {
      const session = current.sessions.find((item) => item.id === id);
      if (!session) return current;
      if (sameComposerDraft({ text: session.composerDraft, images: session.composerImages }, snap)) return current;
      return {
        ...current,
        sessions: current.sessions.map((item) =>
          item.id === id ? { ...item, composerDraft: snap.text, composerImages: snap.images } : item,
        ),
      };
    });
  }, [flushDrafts]);

  useEffect(() => {
    const flush = () => {
      if (draftPersistTimer.current !== null) flushDrafts();
    };
    window.addEventListener("beforeunload", flush);
    return () => window.removeEventListener("beforeunload", flush);
  }, [flushDrafts]);

  const renameSession = useCallback((id: string, title: string) => {
    setState((current) => {
      const sessions = renameChat(current.sessions, id, title);
      return sessions ? { ...current, sessions } : current;
    });
  }, []);

  const deleteSession = useCallback((id: string) => {
    setState((current) => {
      const sessions = deleteChat(current.sessions, id);
      if (!sessions) return current;
      stopDeletedWorkerSessions(current.sessions, sessions);
      const leases = releaseDeletedSessionLeases(current.leases ?? [], current.sessions, sessions);
      pathLeasesRef.current = leases;
      // The chat's workers and helpers went with it, and so do their cards.
      const kept = new Set(sessions.map((session) => session.id));
      return {
        ...current,
        sessions,
        leases,
        pending: current.pending.filter((item) => kept.has(item.sessionId)),
        activeSessionId: current.activeSessionId && kept.has(current.activeSessionId) ? current.activeSessionId : null,
      };
    });
  }, []);

  const deleteWorkers = useCallback((parentId: string) => {
    setState((current) => {
      const sessions = deleteWorkerChats(current.sessions, parentId);
      if (!sessions) return current;
      stopDeletedWorkerSessions(current.sessions, sessions);
      const kept = new Set(sessions.map((session) => session.id));
      const gone = new Set(current.sessions.filter((session) => !kept.has(session.id)).map((session) => session.id));
      const leases = releaseDeletedSessionLeases(current.leases ?? [], current.sessions, sessions);
      pathLeasesRef.current = leases;
      return {
        ...current,
        sessions,
        leases,
        pending: current.pending.filter((item) => !gone.has(item.sessionId)),
        activeSessionId: gone.has(current.activeSessionId ?? "") ? parentId : current.activeSessionId,
      };
    });
  }, []);

  const archiveSession = useCallback((id: string, archived = true) => {
    setState((current) => {
      const sessions = archiveChat(current.sessions, id, archived);
      if (!sessions) return current;
      return {
        ...current,
        sessions,
        activeSessionId: archived && current.activeSessionId === id ? null : current.activeSessionId,
      };
    });
  }, []);

  const moveSession = useCallback((id: string, projectId: string) => {
    setState((current) => {
      if (!current.projects.some((project) => project.id === projectId)) return current;
      const sessions = moveChat(current.sessions, id, projectId);
      if (!sessions) return current;
      return {
        ...current,
        sessions,
        activeProjectId: projectId,
        activeSessionId: id,
        panel: null,
      };
    });
  }, []);

  const setMode = useCallback((mode: PermissionMode) => {
    const session = stateRef.current.sessions.find((item) => item.id === stateRef.current.activeSessionId);
    if (session && session.mode !== mode) {
      cancelVendorSession(session);
    }
    setState((current) => {
      const live = current.sessions.find((item) => item.id === current.activeSessionId);
      if (!live) return { ...current, lastModel: { ...current.lastModel, mode } };
      const next = applySessionPolicyChange(live, { mode });
      return {
        ...current,
        lastModel: rememberLastModel(current.lastModel, next, { mode }),
        sessions: current.sessions.map((item) => (item.id === live.id ? next : item)),
      };
    });
  }, []);

  // The desk default only ever moves because the person moved it here. No
  // detect, disconnect, or vendor switch writes this.
  const setDeskAccess = useCallback((patch: Partial<DeskAccess>) => {
    setState((current) => ({
      ...current,
      settings: { ...current.settings, access: { ...current.settings.access, ...patch } },
    }));
  }, []);

  const setChatPreset = useCallback((id: "blender", on: boolean) => {
    const session = stateRef.current.sessions.find((item) => item.id === stateRef.current.activeSessionId);
    if (!session) return;
    const presets = withPreset(session.presets, id, on);
    const unchanged = presetOn(session.presets, id) === on;
    if (unchanged) return;
    cancelVendorSession(session);
    const note = on ? BLENDER_ON_NOTE : BLENDER_OFF_NOTE;
    setState((current) => ({
      ...current,
      sessions: current.sessions.map((item) =>
        item.id === session.id
          ? {
              ...item,
              presets,
              vendorSessionId: undefined,
              vendorProvider: undefined,
              status: item.status === "running" || item.status === "needs-input" ? "idle" : item.status,
              messages: [...item.messages, { id: uid("msg"), role: "system" as const, text: note, createdAt: Date.now() }],
            }
          : item,
      ),
    }));
  }, []);

  const noteDiagramReply = useCallback((sessionId: string, messageId: string, text: string) => {
    const note = text.trim();
    if (!note) return;
    setState((current) => {
      const next = {
        ...current,
        sessions: current.sessions.map((item) =>
          item.id === sessionId
            ? {
                ...item,
                messages: item.messages.map((message) =>
                  message.id === messageId && message.diagram ? { ...message, text: note } : message,
                ),
              }
            : item,
        ),
      };
      stateRef.current = next;
      return next;
    });
  }, []);

  const setSessionVisual = useCallback((sessionId: string, visual: import("./visualize").StoredVisual | null) => {
    setState((current) => {
      const session = current.sessions.find((item) => item.id === sessionId);
      if (!session) return current;
      const next = visual ?? undefined;
      return {
        ...current,
        sessions: current.sessions.map((item) =>
          item.id === sessionId ? { ...item, visualize: next } : item,
        ),
      };
    });
  }, []);

  /**
   * Write the desk now. A Chrome click cannot wait on the live-turn timer:
   * quit only finishes a save the window has already sent.
   */
  const persistDeskNow = useCallback((next: AppState) => {
    stateRef.current = next;
    setState(next);
    persistBody.current = deskForStorage(next);
    if (persistTimer.current) {
      window.clearTimeout(persistTimer.current);
      persistTimer.current = null;
    }
    persistDirtySince.current = null;
    if (!window.workhorse?.saveState) return;
    const saved = storedChats(applyComposerDrafts(next.sessions, composerDraftsRef.current));
    const activeSessionId =
      next.activeSessionId && saved.some((session) => session.id === next.activeSessionId)
        ? next.activeSessionId
        : null;
    persistSentRefs.current = new Map(saved.map((session) => [session.id, session]));
    persistSentUsageRef.current = next.usage;
    void window.workhorse
      .saveState({
        ...next,
        sessions: saved,
        activeSessionId,
      })
      .then((outcome) => {
        if (outcome?.reset) {
          persistSentRefs.current = new Map();
          persistSentUsageRef.current = undefined;
        }
      })
      .catch(() => undefined);
  }, []);

  const setComputer = useCallback((choice: ComputerChoice) => {
    const current = stateRef.current;
    const live = current.sessions.find((item) => item.id === current.activeSessionId);
    if (!live) return;
    const key = computerModelKey(live.provider, live.model, live.customBotId);
    const always = new Set(current.settings.computerAlways);
    if (choice === "always") {
      if (key) always.add(key);
      persistDeskNow({
        ...current,
        settings: { ...current.settings, computerAlways: [...always] },
        sessions: current.sessions.map((item) => {
          if (computerModelKey(item.provider, item.model, item.customBotId) !== key) return item;
          if (item.id === live.id) return { ...item, computer: "on" as const, computerHold: undefined };
          if (item.computerHold) return item;
          return item.computer === "on" ? item : { ...item, computer: "on" as const };
        }),
      });
      return;
    }
    if (key) always.delete(key);
    const computer = choice === "on" ? ("on" as const) : undefined;
    const unchanged =
      (live.computer === "on" ? "on" : "off") === (computer ?? "off") &&
      !live.computerHold &&
      current.settings.computerAlways.length === always.size;
    if (unchanged) return;
    persistDeskNow({
      ...current,
      settings: { ...current.settings, computerAlways: [...always] },
      sessions: current.sessions.map((item) =>
        item.id === live.id ? { ...item, computer, computerHold: undefined } : item,
      ),
    });
  }, [persistDeskNow]);

  const setComputerDefault = useCallback((computer: ComputerSeat) => {
    const next = computer === "on" ? "on" : "off";
    setState((current) =>
      current.settings.computerDefault === next
        ? current
        : { ...current, settings: { ...current.settings, computerDefault: next } },
    );
  }, []);

  const setSandbox = useCallback((sandbox: SandboxProfile) => {
    const session = stateRef.current.sessions.find((item) => item.id === stateRef.current.activeSessionId);
    if (session && session.sandbox !== sandbox) {
      cancelVendorSession(session);
    }
    setState((current) => {
      const live = current.sessions.find((item) => item.id === current.activeSessionId);
      if (!live) return { ...current, lastModel: { ...current.lastModel, sandbox } };
      const next = applySessionPolicyChange(live, { sandbox });
      return {
        ...current,
        lastModel: rememberLastModel(current.lastModel, next, { sandbox }),
        sessions: current.sessions.map((item) => (item.id === live.id ? next : item)),
      };
    });
  }, []);

  const setSecurityPolicy = useCallback((patch: Partial<SessionSecurityPolicy>) => {
    const session = stateRef.current.sessions.find((item) => item.id === stateRef.current.activeSessionId);
    if (!session) return;
    const current = session.securityPolicy ?? { network: "allowed", root: "allowed" };
    const securityPolicy: SessionSecurityPolicy = { ...current, ...patch };
    if (securityPolicy.network === current.network && securityPolicy.root === current.root) return;
    cancelVendorSession(session);
    setState((state) => ({
      ...state,
      sessions: state.sessions.map((item) =>
        item.id === session.id ? applySessionPolicyChange(item, { securityPolicy }) : item,
      ),
    }));
  }, []);

  const setMcpServers = useCallback(async (servers: McpServerConfig[]) => {
    const current = stateRef.current;
    const next = {
      ...current,
      settings: { ...current.settings, mcpServers: servers },
    };
    stateRef.current = next;
    setState(next);
    if (persistTimer.current) {
      window.clearTimeout(persistTimer.current);
      persistTimer.current = null;
    }
    if (!window.workhorse?.saveState) return;
    const saved = storedChats(applyComposerDrafts(next.sessions, composerDraftsRef.current));
    await window.workhorse.saveState({
      ...next,
      sessions: saved,
      activeSessionId:
        next.activeSessionId && saved.some((session) => session.id === next.activeSessionId)
          ? next.activeSessionId
          : null,
    });
  }, []);

  const probeMcpServer = useCallback(async (serverName: string) => {
    if (!window.workhorse?.probeMcpServer) {
      return { ok: false, message: "MCP testing runs in the Workhorse desktop window.", tools: [] };
    }
    return window.workhorse.probeMcpServer(serverName);
  }, []);

  const setApiTools = useCallback(async (tools: import("./types").ApiToolConfig[]) => {
    const current = stateRef.current;
    const next = {
      ...current,
      settings: { ...current.settings, apiTools: tools },
    };
    stateRef.current = next;
    setState(next);
    if (persistTimer.current) {
      window.clearTimeout(persistTimer.current);
      persistTimer.current = null;
    }
    if (!window.workhorse?.saveState) return;
    const saved = storedChats(applyComposerDrafts(next.sessions, composerDraftsRef.current));
    await window.workhorse.saveState({
      ...next,
      sessions: saved,
      activeSessionId:
        next.activeSessionId && saved.some((session) => session.id === next.activeSessionId)
          ? next.activeSessionId
          : null,
    });
  }, []);

  const testApiTool = useCallback(async (tool: import("./types").ApiToolConfig) => {
    if (!window.workhorse?.testApiTool) {
      return { ok: false, message: "API tool testing runs in the Workhorse desktop window." };
    }
    return window.workhorse.testApiTool(tool);
  }, []);

  const refreshVendorModels = useCallback(() => {
    void (async () => {
      const catalog = window.workhorse?.listVendorModels
        ? await window.workhorse.listVendorModels()
        : null;
      if (!catalog) return;
      applyVendorCatalog(catalog);
      setCatalogRev((value) => value + 1);
    })();
  }, []);

  const refreshGrokLogin = useCallback(() => {
    void (async () => {
      const detected = window.workhorse?.detectGrokLogin
        ? await window.workhorse.detectGrokLogin()
        : { connected: false, accessDefaults: undefined };
      setState((current) => ({
        ...current,
        settings: {
          ...current.settings,
          llms: {
            ...current.settings.llms,
            grok: {
              ...current.settings.llms.grok,
              available: Boolean(detected.connected),
              accessDefaults: keepVendorAccessDefaults(
                current.settings.llms.grok.accessDefaults,
                detected.accessDefaults,
              ),
              // Recheck is the button the blocker tells the person to press, so
              // it has to be able to clear the blocker.
              ...vendorLaunchGate(detected),
            },
          },
        },
      }));
      refreshVendorModels();
    })();
  }, [refreshVendorModels]);

  const refreshCodexLogin = useCallback(() => {
    void (async () => {
      const detected = window.workhorse?.detectCodexLogin
        ? await window.workhorse.detectCodexLogin()
        : { connected: false, accessDefaults: undefined };
      setState((current) => {
        return {
          ...current,
          settings: {
            ...current.settings,
            llms: {
              ...current.settings.llms,
              codex: {
                ...current.settings.llms.codex,
                available: Boolean(detected.connected),
                accessDefaults: keepVendorAccessDefaults(
                  current.settings.llms.codex.accessDefaults,
                  detected.accessDefaults,
                ),
                ...vendorLaunchGate(detected),
              },
            },
          },
        };
      });
      refreshVendorModels();
    })();
  }, [refreshVendorModels]);

  const refreshCursorLogin = useCallback(() => {
    void (async () => {
      const detected = window.workhorse?.detectCursorLogin
        ? await window.workhorse.detectCursorLogin()
        : { connected: false, binary: null, accessDefaults: undefined };
      setState((current) => ({
        ...current,
        settings: {
          ...current.settings,
          llms: {
            ...current.settings.llms,
            cursor: {
              ...current.settings.llms.cursor,
              available: Boolean(detected.binary || detected.connected),
              needsAuth: Boolean((detected as { needsAuth?: boolean }).needsAuth) && !detected.connected,
              accessDefaults: keepVendorAccessDefaults(
                current.settings.llms.cursor.accessDefaults,
                detected.accessDefaults,
              ),
              ...vendorLaunchGate(detected),
            },
          },
        },
      }));
      refreshVendorModels();
    })();
  }, [refreshVendorModels]);

  const refreshGeminiLogin = useCallback(() => {
    setState((current) => ({
      ...current,
      settings: {
        ...current.settings,
        llms: {
          ...current.settings.llms,
          gemini: withoutGeminiLogin(current.settings.llms.gemini),
        },
      },
    }));
  }, []);

  const refreshClaudeLogin = useCallback((options?: { recheck?: boolean }) => {
    void (async () => {
      const detected = window.workhorse?.detectClaudeLogin
        ? await window.workhorse.detectClaudeLogin(options?.recheck ? { recheck: true } : undefined)
        : { connected: false, accessDefaults: undefined };
      setState((current) => ({
        ...current,
        settings: {
          ...current.settings,
          llms: {
            ...current.settings.llms,
            claude: {
              ...current.settings.llms.claude,
              available: Boolean(detected.connected),
              needsAuth: Boolean((detected as { needsAuth?: boolean }).needsAuth),
              authProblem: (detected as { authProblem?: string }).authProblem,
              accessDefaults: keepVendorAccessDefaults(
                current.settings.llms.claude.accessDefaults,
                detected.accessDefaults,
              ),
              ...vendorLaunchGate(detected),
            },
          },
        },
      }));
      refreshVendorModels();
    })();
  }, [refreshVendorModels]);

  const cycleTheme = useCallback(() => {
    setState((current) => ({ ...current, theme: nextTheme(current.theme) }));
  }, []);

  const toggleWorkhorseTheme = useCallback(() => {
    setState((current) => ({ ...current, ...applyWorkhorseToggle(current.theme, current.themeReturn) }));
  }, []);

  const elevatePeerReply = useRef<Map<string, (result: { text?: string; error?: string }) => Promise<boolean> | undefined>>(new Map());

  const promptChromeAccess = useCallback((sessionId: string, name?: string) => {
    const id = sessionId.trim();
    if (!id) return;
    setState((current) => ({
      ...current,
      chromeAccessPrompt: { sessionId: id, ...(name?.trim() ? { name: name.trim() } : {}) },
    }));
  }, []);

  const answerChromeAccess = useCallback((sessionId: string, access: "granted" | "declined", scope: "session" | "always" = "session") => {
    const id = sessionId.trim();
    if (!id) return;
    const current = stateRef.current;
    const decision = applyChromeAccessAnswer({
      access,
      scope,
      deskAlways: current.settings.chromeAlways === true,
    });
    const sessionAccess = decision.sessionAccess;
    const next: AppState = {
      ...current,
      chromeAccessPrompt:
        decision.clearPrompt && current.chromeAccessPrompt?.sessionId === id ? null : current.chromeAccessPrompt,
      settings:
        decision.deskAlways === current.settings.chromeAlways
          ? current.settings
          : { ...current.settings, chromeAlways: decision.deskAlways },
      sessions: sessionAccess
        ? current.sessions.map((session) =>
            session.id === id ? { ...session, chromeAccess: sessionAccess } : session,
          )
        : current.sessions,
    };
    persistDeskNow(next);
    if (!decision.start || !sessionAccess) return;
    const start = decision.start;
    void (async () => {
      if (decision.deskAlways) await window.workhorse?.backgroundBrowserSetChromeAlways?.(true);
      const recorded = await window.workhorse?.backgroundBrowserSetChromeAccess?.(id, sessionAccess);
      if (recorded !== sessionAccess) return;
      const session = stateRef.current.sessions.find((item) => item.id === id);
      if (browserControlRefusal({ permissionMode: session?.mode, sandbox: session?.sandbox })) return;
      await window.workhorse?.backgroundBrowserStart?.({
        sessionId: id,
        name: start === "chrome" ? "Chrome" : "Background browser",
        preferHeadless: start !== "chrome",
        permissionMode: session?.mode,
        sandbox: session?.sandbox,
      });
    })();
  }, [persistDeskNow]);

  const setChromeAlways = useCallback((on: boolean) => {
    const enabled = on === true;
    const current = stateRef.current;
    if (current.settings.chromeAlways === enabled && (!enabled || !current.chromeAccessPrompt)) {
      void window.workhorse?.backgroundBrowserSetChromeAlways?.(enabled);
      return;
    }
    persistDeskNow({
      ...current,
      settings: { ...current.settings, chromeAlways: enabled },
      chromeAccessPrompt: enabled ? null : current.chromeAccessPrompt,
    });
    void window.workhorse?.backgroundBrowserSetChromeAlways?.(enabled);
  }, [persistDeskNow]);

  const demoCards = useRef(new WeakSet<PermissionRequest>());
  const answerPermission = useCallback(async (id: string, answer: "once" | "session" | "deny") => {
    const pending = stateRef.current.pending.find((item) => item.id === id);
    if (!pending) return;
    const session = stateRef.current.sessions.find((item) => item.id === pending.sessionId);
    const expire = () => {
      elevatePeerReply.current.delete(id);
      const message = uid("msg");
      setState(current => expirePermission(current, pending, message));
    };
    if (!session || session.provider !== pending.provider) return expire();
    const peer = elevatePeerReply.current.get(id);
    const vendorAsk = pending.kind === "vendor" ? pending.vendor : undefined;
    const result = await permissionDelivery.send(pending, answer, (request, decision) => {
      if (demoCards.current.has(pending)) return Promise.resolve(true);
      if (!peer) return deliverPermission(request, decision);
      const live = pending.elevate ? applySessionElevation(session, pending.elevate) : session;
      if (answer === "deny") {
        return peer({
          text: vendorAsk
            ? vendorDeclinedForBot(vendorAsk.name)
            : "The user kept the current desk limits. Do not retry the blocked action.",
        });
      } else if (vendorAsk) {
        return peer({
          text: JSON.stringify({
            ok: true,
            allowed: true,
            retrySpawn: true,
            vendor: vendorAsk.name,
            howToUse: `${vendorAsk.name} is allowed for this chat. Continue — spawn or ask it now.`,
          }),
        });
      } else {
        return peer({
          text: JSON.stringify({
            ok: true,
            elevated: true,
            mode: live.mode,
            sandbox: live.sandbox,
            howToUse: `Elevated ${describeElevation(session, pending.elevate ?? {})}. Continue the work.`,
          }),
        });
      }
    });
    if (result === "failed" || result === "duplicate") return;
    if (!stateRef.current.pending.includes(pending)) return;
    if (result === "expired" || !stateRef.current.sessions.some(item =>
      item.id === session.id && item.provider === pending.provider)) return expire();
    teamRef.current.noteAnswer(pending, answer);
    elevatePeerReply.current.delete(id);
    const allowVendor = Boolean(vendorAsk && answer !== "deny" && session);
    const vendorKey = vendorCardPermitKey(vendorAsk);
    if (allowVendor && vendorAsk?.status !== "disabled" && vendorKey && session) {
      const today = dayKey();
      const nextPermits = {
        ...stateRef.current.watchPermits,
        [vendorKey]: {
          ...stateRef.current.watchPermits[vendorKey],
          sessions: { ...stateRef.current.watchPermits[vendorKey]?.sessions, [session.id]: today },
        },
      };
      stateRef.current = { ...stateRef.current, watchPermits: nextPermits };
    }
    if (allowVendor && vendorAsk?.status === "disabled" && vendorAsk.provider !== "custom") {
      const id = vendorAsk.provider;
      const nextSettings = {
        ...stateRef.current.settings,
        llms: {
          ...stateRef.current.settings.llms,
          [id]: { ...stateRef.current.settings.llms[id], enabled: true },
        },
      };
      stateRef.current = { ...stateRef.current, settings: nextSettings };
    }
    setState((current) => {
      if (!current.pending.includes(pending) || !current.sessions.some(s => s.id === session.id && s.provider === pending.provider)) return current;
      const next = applyPermissionAnswer(current, id, answer);
      if (!next) return current;
      const live = next.sessions.find((item) => item.id === pending?.sessionId);
      let watchPermits = current.watchPermits;
      let settings = current.settings;
      if (allowVendor && vendorAsk && live) {
        if (vendorAsk.status === "disabled" && vendorAsk.provider !== "custom") {
          settings = {
            ...settings,
            llms: {
              ...settings.llms,
              [vendorAsk.provider]: { ...settings.llms[vendorAsk.provider], enabled: true },
            },
          };
        } else if (vendorKey) {
          const today = dayKey();
          watchPermits = {
            ...watchPermits,
            [vendorKey]: {
              ...watchPermits[vendorKey],
              sessions: { ...watchPermits[vendorKey]?.sessions, [live.id]: today },
            },
          };
        }
      }
      return {
        ...current,
        ...next,
        watchPermits,
        settings,
        lastModel:
          pending?.kind === "elevate" && answer !== "deny" && live
            ? rememberLastModel(current.lastModel, live)
            : current.lastModel,
      };
    });
    if ((pending?.tool === "computer" || pending?.tool === "workhorse_computer") && answer === "session") {
      window.setTimeout(() => persistDeskNow(stateRef.current), 0);
    }
  }, [persistDeskNow]);

  const demoPermission = useCallback(() => {
    setState((current) => {
      const session = current.sessions.find((item) => item.id === current.activeSessionId);
      if (!session) return current;
      const project = current.projects.find((item) => item.id === session.projectId);
      const request: PermissionRequest = {
        id: uid("perm"),
        sessionId: session.id,
        provider: session.provider,
        tool: "run command",
        detail: "git status",
        path: project ? primaryFolder(project, folderExists)?.path : undefined,
      };
      demoCards.current.add(request);
      return {
        ...current,
        pending: [request, ...current.pending.filter((item) => item.sessionId !== session.id)],
        sessions: current.sessions.map((item) =>
          item.id === session.id ? { ...item, status: "needs-input" } : item,
        ),
      };
    });
  }, []);

  const send = useCallback((raw: string, options?: SendOptions) => {
    let text = raw.trim();
    const originalText = text;
    let hideUser = options?.hideUser === true;
    const images = (options?.images ?? []).filter(hasSendableAttachment);
    if (!text && images.length === 0) return;

    const targetSessionId = options?.sessionId ?? stateRef.current.activeSessionId;
    const refuse = (message: string) => {
      options?.onRefusal?.(message);
      if (targetSessionId && options?.fromQueue && !hideUser) {
        setReturnedPrompts(list => [...list, { sessionId: targetSessionId, text: originalText, images }]);
      }
      return false as const;
    };
    const teamStop = targetSessionId ? teamRef.current.sendStop(targetSessionId) : null;
    if (teamStop && targetSessionId) {
      setState((current) => ({
        ...current,
        sessions: current.sessions.map((session) =>
          session.id === targetSessionId
            ? { ...session, messages: [...session.messages, { id: uid("msg"), role: "system" as const, text: teamStop, createdAt: Date.now() }] }
            : session,
        ),
      }));
      return refuse(teamStop);
    }
    const liveSession = stateRef.current.sessions.find((item) => item.id === targetSessionId);
    const palette = liveSession ? commandsForSession(liveSession, deskSkillsRef.current) : [];
    const match = originalText.startsWith("/") ? matchCommand(originalText, palette) : undefined;
    const refusal = localCommandRefusal(match?.run, targetSessionId, stateRef.current.activeSessionId,
      !!liveSession && (liveSession.status === "running" || liveSession.status === "needs-input" || liveTurnPending.current.has(liveSession.id)),
      options?.fromQueue === true);
    if (refusal) return refuse(refusal);
    const prep = prepareVendorSend({
      provider: liveSession?.provider,
      text: originalText,
      goal: liveSession?.goal,
      match,
    });
    // A local status query must not open a vendor turn. Pause and clear
    // still use the halt path below to stop any active work.
    if (prep.skipVendor && !prep.haltVendor) {
      const sessionId = liveSession?.id;
      if (!sessionId) return;
      const note = prep.error ?? prep.localReply ?? "Command unavailable.";
      setState((current) => ({
        ...current,
        sessions: (prep.localReply ? appendUserMessage(current.sessions, sessionId, originalText) : current.sessions).map((item) =>
          item.id === sessionId
            ? {
                ...item,
                messages: [...item.messages, { id: uid("msg"), role: "system" as const, text: note, createdAt: Date.now() }],
              }
            : item,
        ),
      }));
      return;
    }
    const goalInput = liveSession && (
      liveSession.provider !== "grok" ||
      isWorkhorseGoalIntent(originalText) ||
      isWorkhorseGoalControl(originalText, liveSession.goal)
    ) ? parseGoalInput(originalText) : null;
    let vendorText = prep.vendorText;
    const suppliedVendor = options?.vendorText?.trim() ?? "";
    if (suppliedVendor) vendorText = suppliedVendor;
    // Vendor slash commands must remain the first bytes of the prompt. The
    // radar is for natural language; explicit commands already chose a route.
    // A diagram request already names its own reply shape, so desk hints stay off it.
    if (!originalText.startsWith("/")) {
      if (!suppliedVendor) {
        const policy = stateRef.current.settings.skills ?? DEFAULT_SETTINGS.skills;
        const catalog = policy.suggestFromWording === false ? [] : skillsForAutoLoad(deskSkillsRef.current, policy);
        vendorText = withSkillDiscoveryHint(vendorText, originalText, catalog);
      }
    }
    if (
      !suppliedVendor &&
      liveSession &&
      !liveSession.parentId &&
      orchestrationEnabled(liveSession.crewModes) &&
      deskRoleOf(liveSession) === "orchestrator"
    ) {
      const statuses = watchVendorStatuses({
        settings: stateRef.current.settings,
        usage: stateRef.current.usage,
        plans: plansRef.current,
        permits: stateRef.current.watchPermits,
        dayMarks: stateRef.current.watchDayMarks,
      });
      const domain = inferTaskDomain(originalText, images);
      const allowlist = spawnAllowlistForCaller(stateRef.current.sessions, liveSession.id);
      const lockedModel = userLockedSpawnModel([
        ...liveSession.messages,
        { id: "__next_user__", role: "user" as const, text: originalText, createdAt: Date.now() },
      ]);
      const baseCandidates = filterLocalHostModelConflicts(
        allowlist
          ? filterCandidatesBySpawnAllowlist(
              routingCandidatesForDesk(stateRef.current.settings, statuses, plansRef.current),
              allowlist,
            )
          : routingCandidatesForDesk(stateRef.current.settings, statuses, plansRef.current),
        stateRef.current.settings.customBots,
        stateRef.current.sessions,
        liveSession,
      );
      const lockedCandidates = lockedModel ? candidatesNamedBy(baseCandidates, { model: lockedModel }) : [];
      const preTurnCandidates = lockedCandidates.length > 0 ? lockedCandidates : baseCandidates;
      const brief = orchestrationKnowledgeBrief(
        botKnowledgeSnapshot({
          settings: stateRef.current.settings,
          routing: stateRef.current.settings.routing,
          statuses,
          plans: plansRef.current,
          domain,
          tier: savedBotKnowledgeDepth(stateRef.current.settings.botKnowledge) ?? "balanced",
          prompt: originalText,
          candidates: preTurnCandidates,
          activeLoad: activeRouteLoad(stateRef.current.sessions, recentRoutesRef.current),
          draws: measureRunDraws(stateRef.current.usage, stateRef.current.sessions),
        }),
      );
      vendorText = `${brief}\n\n${vendorText}`;
    }
    const haltPlan = options?.afterGoalHalt
      ? "send-now"
      : planHaltForward({
          haltVendor: prep.haltVendor,
          skipVendor: prep.skipVendor,
          sessionStatus: liveSession?.status,
        });
    if (liveSession && prep.haltVendor && !options?.afterGoalHalt) {
      if (liveSession.status === "running" || liveSession.status === "needs-input") {
        cancelVendorSession(liveSession);
        goalHaltedSessions.current.add(liveSession.id);
      }
      const cleared =
        liveSession.provider === "grok" && !isWorkhorseGoalIntent(originalText) && !isWorkhorseGoalControl(originalText, liveSession.goal)
          ? parseGrokGoalLine(originalText)?.action === "clear"
          : parseGoalInput(originalText)?.action === "clear";
      const halt = cleared ? "goal cleared" : "goal paused";
      if (haltPlan === "desk-halt-only") {
        setState((current) => ({
          ...current,
          sessions: appendUserMessage(
            current.sessions.map((item) =>
              item.id === liveSession.id
                ? {
                    ...item,
                    status: "idle" as const,
                    goal: nextGoalForSend(item.provider, item.goal, originalText, prep.applyDeskGoal),
                    messages: [
                      ...finishOpenToolMessages(item.messages, "failed", halt).filter((message) =>
                        message.id !== grokAssistantId.current[item.id] || Boolean(message.text.trim() || message.thought?.trim()),
                      ),
                      ...(cleared
                        ? [
                            {
                              id: uid("msg"),
                              role: "system" as const,
                              text: "Goal cleared.",
                              createdAt: Date.now(),
                            },
                          ]
                        : []),
                    ],
                  }
                : item,
            ),
            liveSession.id,
            originalText,
          ),
        }));
        return;
      }
      setState((current) => ({
        ...current,
        sessions: current.sessions.map((item) =>
          item.id === liveSession.id
            ? {
                ...item,
                goal: nextGoalForSend(item.provider, item.goal, originalText, prep.applyDeskGoal),
                messages: finishOpenToolMessages(item.messages, "failed", halt).filter((message) =>
                  message.id !== grokAssistantId.current[item.id] || Boolean(message.text.trim() || message.thought?.trim()),
                ),
              }
            : item,
        ),
      }));
      if (haltPlan === "defer-until-cancelled-done") {
        goalForwardAfterHalt.current[liveSession.id] = {
          text: originalText,
          images,
          hideUser,
        };
        return;
      }
    } else if (liveSession && prep.applyDeskGoal) {
      if (!options?.afterGoalHalt) goalHaltedSessions.current.delete(liveSession.id);
      setState((current) => ({
        ...current,
        sessions: current.sessions.map((item) =>
          item.id === liveSession.id
            ? { ...item, goal: nextGoalForSend(item.provider, item.goal, originalText, true) }
            : item,
        ),
      }));
    } else if (liveSession && !options?.afterGoalHalt) {
      goalHaltedSessions.current.delete(liveSession.id);
    }
    const skipQueue = haltPlan === "defer-until-cancelled-done";
    if (
      liveSession &&
      shouldEnqueueInsteadOfLiveSend({
        status: liveSession.status,
        liveTurnPending: liveTurnPending.current.has(liveSession.id),
        skipQueue,
        afterGoalHalt: options?.afterGoalHalt,
        steer: options?.steer,
        replaceUserId: options?.replaceUserId,
      })
    ) {
      setState((current) => {
        const sessions = enqueuePrompt(current.sessions, liveSession.id, {
          id: options?.queueId,
          text: originalText,
          images,
          hideUser,
          ...(vendorText !== originalText ? { vendorText } : {}),
        });
        return sessions ? { ...current, sessions } : current;
      });
      return;
    }

    if (!goalInput && originalText.startsWith("/")) {
      const live = liveSession;
      if (match?.run === "new") {
        setState((current) => ({
          ...current,
          sessions: withComposerDrafts(current.sessions, composerDraftsRef.current),
          activeSessionId: null,
        }));
        return;
      }
      if (match?.run === "project") {
        setState((current) => ({ ...current, sheet: "project" }));
        return;
      }
      if (match?.run === "link") {
        void linkFolder();
        return;
      }
      if (match?.run === "providers") {
        setState((current) => ({ ...current, activeSessionId: null }));
        return;
      }
      if (match?.run.startsWith("mode:")) {
        setMode(match.run.slice(5) as PermissionMode);
        return;
      }
      if (match?.run === "sandbox") {
        const profile = parseSandbox(text.replace(/^\/sandbox\s*/i, ""));
        if (profile) setSandbox(profile);
        return;
      }
      if (match?.run === "blender") {
        if (!live) return;
        const action = parseBlenderCommand(text);
        if (!action) {
          setState((current) => ({
            ...current,
            sessions: current.sessions.map((item) =>
              item.id === live.id
                ? {
                    ...item,
                    messages: [...item.messages, { id: uid("msg"), role: "system" as const, text: "Use /blender, /blender on, or /blender off.", createdAt: Date.now() }],
                  }
                : item,
            ),
          }));
          return;
        }
        if (action === "status") {
          setState((current) => ({
            ...current,
            sessions: current.sessions.map((item) =>
              item.id === live.id
                ? {
                    ...item,
                    messages: [...item.messages, { id: uid("msg"), role: "system" as const, text: blenderStatusNote(presetOn(item.presets, "blender")), createdAt: Date.now() }],
                  }
                : item,
            ),
          }));
          return;
        }
        setChatPreset("blender", action === "on");
        return;
      }
      if (match?.run === "demo-permission") {
        demoPermission();
        return;
      }
      if (match?.run === "theme") {
        cycleTheme();
        return;
      }
      if (match?.run === "usage") {
        setState((current) => ({ ...current, panel: "settings", settingsSection: "usage" }));
        return;
      }
      if (match?.run === "watch") {
        setState((current) => ({ ...current, panel: "settings", settingsSection: "watch" }));
        return;
      }
      if (match?.run === "schedule") {
        const scheduled = parseScheduleCommand(text);
        if (!live) return;
        if (!scheduled) {
          setState((current) => ({
            ...current,
            sessions: current.sessions.map((item) =>
              item.id === live.id
                ? {
                    ...item,
                    messages: [...item.messages, { id: uid("msg"), role: "system", text: "Use /schedule 30m prompt, or /schedule every 30m prompt.", createdAt: Date.now() }],
                  }
                : item,
            ),
          }));
          return;
        }
        setState((current) => ({
          ...current,
          sessions: current.sessions.map((item) =>
            item.id === live.id
              ? {
                  ...item,
                  scheduledRuns: [
                    ...(item.scheduledRuns ?? []),
                    { ...scheduled, id: uid("run"), createdAt: Date.now() },
                  ],
                }
              : item,
          ),
        }));
        return;
      }
      if (match?.run === "settings") {
        setState((current) => ({ ...current, panel: "settings" }));
        return;
      }
      if (match?.run === "model") {
        const query = text.replace(/^\/m(odel)?\s*/i, "");
        const choice = findChoice(query);
        if (choice) setSessionModel(choice.provider, choice.model);
        return;
      }
      if (match?.run === "effort") {
        const level = parseEffort(text.replace(/^\/effort\s*/i, ""));
        if (level) setSessionEffort(level);
        return;
      }
      if (match?.run === "compact") {
        const note = text.replace(/^\/compact\s*/i, "").trim();
        const snapshot = stateRef.current;
        const session = snapshot.sessions.find((item) => item.id === snapshot.activeSessionId);
        if (!session) return;
        const noteSidecarUnavailable = (sessionId: string) => {
          setState((latest) => ({
            ...latest,
            sessions: latest.sessions.map((item) =>
              item.id === sessionId
                ? {
                    ...item,
                    messages: [...item.messages, {
                      id: uid("msg"), role: "system" as const, kind: "compact" as const,
                      text: "This chat's earlier rows are still in the transcript store. Reopen it so they load, then compact.",
                      createdAt: Date.now(),
                    }],
                  }
                : item,
            ),
          }));
        };
        const applyPortableCompaction = (
          sessionId: string,
          checkpoint: ReturnType<typeof createPortableCheckpoint>,
          sourceMessages?: ChatMessage[],
          replaceWithMerged = false,
        ) => {
          setState((latest) => ({
            ...latest,
            sessions: latest.sessions.map((item) => {
              if (item.id !== sessionId) return item;
              if (!checkpoint) {
                return {
                  ...item,
                  messages: [...item.messages, {
                    id: uid("msg"), role: "system" as const, kind: "compact" as const,
                    text: "This chat is already short enough to carry without compaction.", createdAt: Date.now(),
                  }],
                };
              }
              const countSource = sourceMessages ?? item.messages;
              const visible = countSource.filter((message) =>
                !message.kind && (message.role === "user" || message.role === "assistant") &&
                (message.text.trim() || (message.images?.length ?? 0) > 0));
              const outcome = applyCompactOutcome({
                leftoverPercent: 0,
                contextUsed: item.contextUsed,
                windowSize: contextWindowFor(item.provider, item.model, undefined, item.customBotId, item.contextWindow),
                omittedMessages: checkpoint.omittedMessages,
                keptMessages: Math.max(0, visible.length - checkpoint.omittedMessages),
                summaryChars: checkpoint.summary.length,
                usage: latest.usage,
              });
              const compactId = uid("msg");
              const nextMessages = replaceWithMerged && sourceMessages ? sourceMessages : item.messages;
              return {
                ...item,
                contextCheckpoint: checkpoint,
                vendorSessionId: undefined,
                vendorProvider: undefined,
                contextUsed: outcome.contextUsed,
                ledger: recordLiveCompact(item.ledger, {
                  id: compactId,
                  text: checkpoint.summary,
                  throughMessageId: checkpoint.throughMessageId,
                }),
                ...(replaceWithMerged && sourceMessages
                  ? { transcriptSidecar: undefined, transcriptOffloaded: undefined }
                  : {}),
                messages: [...nextMessages, {
                  id: compactId, role: "system" as const, kind: "compact" as const,
                  text: `Workhorse compacted ${checkpoint.omittedMessages} earlier messages into a portable checkpoint${note ? ` · kept: ${note}` : ""}.`,
                  createdAt: Date.now(),
                }],
              };
            }),
          }));
        };
        /*
         * Compaction rewrites a chat down to a summary and drops what it
         * summarised. A chat whose rows are still in its sidecar holds only part
         * of itself, so load the sidecar before computing the checkpoint rather
         * than leaving long active chats unable to compact.
         */
        if (transcriptStillOnDisk(session)) {
          if (session.provider !== "grok" && window.workhorse?.loadTranscript) {
            void window.workhorse
              .loadTranscript(session.id)
              .then((sidecar) => {
                const live = stateRef.current.sessions.find((item) => item.id === session.id);
                if (!live) return;
                if (!sidecar) {
                  noteSidecarUnavailable(session.id);
                  return;
                }
                const merged = mergeTranscriptRows(live.messages, sidecar);
                if (!merged) {
                  noteSidecarUnavailable(session.id);
                  return;
                }
                const checkpoint = createPortableCheckpoint(merged, note);
                const tailHasBoundary =
                  Boolean(checkpoint) &&
                  transcriptTailStaysInline(live.messages) &&
                  live.messages.some((message) => message.id === checkpoint?.throughMessageId);
                applyPortableCompaction(session.id, checkpoint, merged, !tailHasBoundary);
              })
              .catch(() => {
                noteSidecarUnavailable(session.id);
              });
            return;
          }
          noteSidecarUnavailable(session.id);
          return;
        }
        if (session.provider !== "grok") {
          const checkpoint = createPortableCheckpoint(session.messages, note);
          applyPortableCompaction(session.id, checkpoint);
          return;
        }
        const project = snapshot.projects.find((item) => item.id === session.projectId);
        const cwd = callerExecutionFolder(session, primaryFolder(project, folderExists)?.path ?? "");
        setState((latest) => ({
          ...latest,
          sessions: latest.sessions.map((item) =>
            item.id === session.id ? { ...item, status: "running" } : item,
          ),
        }));
        void (async () => {
          if (!window.workhorse?.grokCompact) {
            throw new Error("Grok compact runs in the Workhorse desktop window.");
          }
          const result = await window.workhorse.grokCompact({
            sessionId: session.id,
            projectId: session.projectId ?? undefined,
            text: note,
            model: session.model,
            effort: session.effort,
            mode: session.mode,
            cwd,
            note,
            vendorSessionId: vendorSessionForSend(session),
            sandbox: session.sandbox,
            mcpServers: mcpServersForSession(stateRef.current.settings.mcpServers, session),
            contextWindow: session.contextWindow,
          });
          setState((latest) => ({
            ...latest,
            sessions: latest.sessions.map((item) => {
              if (item.id !== session.id) return item;
              const contextUsed = applyCompactUsage(item.contextUsed, result);
              return {
                ...item,
                status: "idle",
                contextUsed,
                ledger: recordLiveCompact(item.ledger, {
                  id: uid("msg"),
                  text: formatCompactLine({ ...result, contextUsed, note: note || result.note }),
                }),
                messages: upsertCompactMessage(item.messages, { ...result, contextUsed, note: note || result.note }),
              };
            }),
          }));
        })().catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          setState((latest) => ({
            ...latest,
            sessions: latest.sessions.map((item) =>
              item.id === session.id
                ? {
                    ...item,
                    status: "idle",
                    messages: [
                      ...item.messages,
                      {
                        id: uid("msg"),
                        role: "system",
                        kind: "compact",
                        text: `Compact failed: ${message}`,
                        createdAt: Date.now(),
                      },
                    ],
                  }
                : item,
            ),
          }));
        });
        return;
      }
      if (match?.run === "rename") {
        const title = text.replace(/^\/rename\s*/i, "");
        setState((current) => {
          if (!targetSessionId) return current;
          const sessions = renameChat(current.sessions, targetSessionId, title);
          return sessions ? { ...current, sessions } : current;
        });
        return;
      }
      if (match?.run === "delete") {
        setState((current) => {
          if (!targetSessionId) return current;
          const sessions = deleteChat(current.sessions, targetSessionId);
          if (!sessions) return current;
          stopDeletedWorkerSessions(current.sessions, sessions);
          const leases = releaseDeletedSessionLeases(current.leases ?? [], current.sessions, sessions);
          pathLeasesRef.current = leases;
          const kept = new Set(sessions.map((session) => session.id));
          return {
            ...current,
            sessions,
            leases,
            pending: current.pending.filter((item) => kept.has(item.sessionId)),
            activeSessionId: current.activeSessionId === targetSessionId ? null : current.activeSessionId,
          };
        });
        return;
      }
      if (match?.run === "archive") {
        setState((current) => {
          if (!targetSessionId) return current;
          const sessions = archiveChat(current.sessions, targetSessionId, true);
          if (!sessions) return current;
          return { ...current, sessions, activeSessionId: current.activeSessionId === targetSessionId ? null : current.activeSessionId };
        });
        return;
      }
      if (match?.run === "quit") {
        void window.workhorse?.quit();
        return;
      }
      if (match?.run === "copy") {
        const session = liveSession;
        const last = [...(session?.messages ?? [])]
          .reverse()
          .find((message) => message.role === "assistant" && message.text.trim());
        if (last?.text) void navigator.clipboard?.writeText(last.text);
        return;
      }
      if (match?.run === "fork") {
        const session = liveSession;
        const last = [...(session?.messages ?? [])]
          .reverse()
          .find(
            (message) =>
              message.role === "user" || (message.role === "assistant" && Boolean(message.text.trim())),
          );
        if (last) forkFromRef.current(last.id);
        return;
      }
      if (match?.run === "skill") {
        text = prep.vendorText;
      } else if (match && !commandContinuesToVendor(match.run)) {
        return;
      }
    }

    const current = stateRef.current;
    let session = current.sessions.find((item) => item.id === targetSessionId);
    if (!session) return;
    const turnCorrelationId = hideUser && learningTurns.current[session.id]
      ? learningTurns.current[session.id]!.correlationId
      : uid("corr");
    // A person's chat routes only when that chat is set to Auto. The Settings
    // switch decides how a new chat starts; it does not reach into a chat the
    // person has already set one way or the other.
    let pendingRoutedCommit: (() => void) | null = null;
    if (shouldRouteSessionTurn({ routingMode: session.routingMode, text: originalText, hideUser }) || retiredAutoModelError(session)) {
      // The next turn gets the fresher meters; this one still routes now rather
      // than waiting on a network round trip to pick a model.
      refreshPlansForRouting(plansRef.current);
      const statuses = watchVendorStatuses({
        settings: current.settings,
        usage: current.usage,
        plans: plansRef.current,
        permits: current.watchPermits,
        dayMarks: current.watchDayMarks,
      });
      const routeCandidates = routingCandidatesForDesk(current.settings, statuses, plansRef.current);
      const routeRequest = {
        prompt: originalText,
        attachments: images,
        parentTier: hideUser ? session.routingDecision?.taskTier : undefined,
        role: session.parentId ? ("worker" as const) : undefined,
        outcomes: outcomesFromLearningEvents(learningOutcomeEvents),
        current: {
          provider: session.provider,
          model: session.model,
          customBotId: session.customBotId,
        },
        // The conversation must fit the picked model. Spawn routing skips
        // this on purpose: a worker starts a fresh session.
        contextNeed: session.contextUsed || undefined,
      };
      const decision = chooseRoutingDecision(
        routeCandidates,
        routeRequest,
        current.settings.routing,
        current.settings.botKnowledge,
      );
      if (!decision && retiredAutoModelError(session)) {
        recordRoutingDecision({
          source: "chat",
          candidates: routeCandidates,
          request: routeRequest,
          settings: current.settings.routing,
          botKnowledge: current.settings.botKnowledge,
        });
        const blockedId = session.id;
        const reason = `${retiredAutoModelError(session)} ${describeRoutingMiss(routeCandidates, routeRequest, current.settings.routing)}`;
        setState((latest) => {
          const blocked = latest.sessions.find((item) => item.id === blockedId);
          let sessions = latest.sessions;
          let leases = latest.leases;
          if (blocked?.parentId && (blocked.agentRun?.status === "running" || blocked.agentRun?.status === "interrupted")) {
            sessions = applyChildIdleSync(sessions, blockedId, "failed", { report: reason, error: reason });
            sessions = settlePlanAssignment(sessions, blocked.parentId, blockedId, "failed", reason);
            const admitted = joinAdmit(sessions, blocked.parentId, latest, plansRef.current);
            sessions = admitted.sessions;
            queueMicrotask(() => {
              if (admitted.auditor) sendRef.current(admitted.auditor.brief, { sessionId: admitted.auditor.id, hideUser: true });
            });
            leases = releaseSessionLeases(leases ?? [], blockedId);
            pathLeasesRef.current = leases;
          }
          return {
            ...latest,
            leases,
            sessions: sessions.map((item) => item.id === blockedId
              ? { ...item, messages: [...item.messages, { id: uid("msg"), role: "system" as const, text: reason, createdAt: Date.now() }] }
              : item),
          };
        });
        return;
      }
      // Auto picks the effort with the model: a quick task at low, a deep
      // one at high. Keeping the person's old effort here left Auto choosing
      // half of what it was asked to choose.
      if (decision) {
        const baseSession = session;
        const materializeRouted = (decision: NonNullable<ReturnType<typeof chooseRoutingDecision>>): Session => {
          const routed = applySessionModelChange(baseSession, {
            provider: decision.provider,
            model: decision.model,
            customBotId: decision.customBotId,
            effort: decision.effort ?? withEffort(decision.provider, decision.model, baseSession.effort),
          });
          return withModelComputerAlways(
            { ...routed, routingMode: "auto", routingDecision: decision },
            current.settings.computerAlways,
          );
        };
        const chatCandidateBlocked = (candidate: Session) =>
          !vendorAttachedForSession(candidate, current.settings) ||
          Boolean(evaluateWatchHold({
            session: candidate,
            settings: current.settings,
            plans: plansRef.current,
            permits: current.watchPermits,
            permitted: options?.permit === true && options.permitKey === watchKeyForSession(candidate),
            usage: current.usage,
            dayMarks: current.watchDayMarks,
          }));
        let selectedDecision = decision;
        let routedSession = materializeRouted(selectedDecision);
        let remainingCandidates = routeCandidates;
        let candidateSession = routedSession;
        while (chatCandidateBlocked(candidateSession)) {
          const blockedKey = watchKeyForSession(candidateSession);
          remainingCandidates = remainingCandidates.filter((item) => watchKeyForSession(item) !== blockedKey);
          if (remainingCandidates.length === 0) break;
          const fallback = chooseRoutingDecision(
            remainingCandidates,
            routeRequest,
            current.settings.routing,
            current.settings.botKnowledge,
          );
          if (!fallback) break;
          candidateSession = materializeRouted(fallback);
          if (!chatCandidateBlocked(candidateSession)) {
            selectedDecision = fallback;
            routedSession = candidateSession;
            break;
          }
        }
        recordRoutingDecision({
          source: "chat",
          candidates: routeCandidates,
          request: routeRequest,
          settings: current.settings.routing,
          botKnowledge: current.settings.botKnowledge,
          selected: selectedDecision,
        });
        session = routedSession;
        const evidence = routingDecisionEvidence({
          candidates: routeCandidates,
          request: routeRequest,
          settings: current.settings.routing,
          botKnowledge: current.settings.botKnowledge,
          selected: selectedDecision,
          mode: "live-auto",
          source: "chat",
        });
        pendingRoutedCommit = () => {
          emitLearningEvent({
            kind: "routing",
            correlationId: turnCorrelationId,
            projectId: routedSession.projectId,
            sessionId: routedSession.id,
            provider: selectedDecision.provider,
            model: selectedDecision.model,
            effort: selectedDecision.effort,
            payload: {
              summary: selectedDecision.reason,
              ...(evidence ?? {}),
            },
          });
          // lastModel is what the user last chose, and seeds the next new chat.
          // A routed pick is not a choice: writing it here made one routed turn
          // to Kimi the default for every chat opened after it.
          setState((latest) => ({
            ...latest,
            sessions: latest.sessions.map((item) => (item.id === routedSession.id ? routedSession : item)),
          }));
        };
      } else {
        recordRoutingDecision({
          source: "chat",
          candidates: routeCandidates,
          request: routeRequest,
          settings: current.settings.routing,
          botKnowledge: current.settings.botKnowledge,
        });
      }
    }
    if (shouldShadowRouteSessionTurn({
      learningEnabled: learningCaptures(effectiveLearningMode(current.settings.learning, session.projectId)),
      routingMode: session.routingMode,
      text: originalText,
      hideUser,
    })) {
      const statuses = watchVendorStatuses({
        settings: current.settings,
        usage: current.usage,
        plans: plansRef.current,
        permits: current.watchPermits,
        dayMarks: current.watchDayMarks,
      });
      const routeCandidates = routingCandidatesForDesk(current.settings, statuses, plansRef.current);
      const routeRequest = {
        prompt: originalText,
        attachments: images,
        outcomes: outcomesFromLearningEvents(learningOutcomeEvents),
        current: {
          provider: session.provider,
          model: session.model,
          customBotId: session.customBotId,
        },
        contextNeed: session.contextUsed || undefined,
      };
      const evidence = routingDecisionEvidence({
        candidates: routeCandidates,
        request: routeRequest,
        settings: current.settings.routing,
        botKnowledge: current.settings.botKnowledge,
        selected: session,
        mode: "shadow",
        source: "chat",
      });
      if (evidence) {
        emitLearningEvent({
          kind: "routing",
          correlationId: turnCorrelationId,
          projectId: session.projectId,
          sessionId: session.id,
          provider: session.provider,
          model: session.model,
          effort: session.effort,
          payload: {
            summary: "Shadow routing recommendation recorded",
            ...evidence,
          },
        });
      }
    }
    if (!vendorAttachedForSession(session, current.settings)) {
      if (session.id === current.activeSessionId) setState((latest) => ({ ...latest, panel: "settings", settingsSection: "llms" }));
      return refuse("Connect the selected provider before sending. Your draft is here.");
    }
    const hold = evaluateWatchHold({
      session,
      settings: current.settings,
      plans: plansRef.current,
      permits: current.watchPermits,
      permitted: options?.permit === true && options.permitKey === watchKeyForSession(session),
      usage: current.usage,
      dayMarks: current.watchDayMarks,
    });
    if (hold) {
      const pendingHold: WatchHold = {
        ...hold,
        sessionId: session.id,
        text,
        images: images.length > 0 ? images : undefined,
        replaceUserId: options?.replaceUserId,
        steer: options?.steer,
        hideUser,
        restoreText: originalText,
        vendorText: suppliedVendor || undefined,
      };
      setWatchHolds(list => [...list, pendingHold]);
      return false;
    }
    if (liveSession?.status === "running" && options?.steer) {
      const currentAssistant = grokAssistantId.current[liveSession.id];
      if (currentAssistant) redirectedAssistant.current[liveSession.id] = currentAssistant;
      cancelVendorSession(liveSession);
    }
    pendingRoutedCommit?.();
    const userMessageId = !hideUser && !options?.replaceUserId ? uid("msg") : undefined;
    const ledgerUserId = userMessageId ?? uid("msg");
    const userMessageCreatedAt = Date.now();
    if (!hideUser) {
      emitLearningEvent({
        id: userMessageId ? backfillEventId(userMessageId) : undefined,
        createdAt: userMessageCreatedAt,
        kind: originalText !== text || options?.replaceUserId ? "human-edit" : "human-prompt",
        actorClass: "human",
        projectId: session.projectId,
        sessionId: session.id,
        provider: session.provider,
        model: session.model,
        effort: session.effort,
        correlationId: turnCorrelationId,
        payload: { summary: originalText.slice(0, BACKFILL_SUMMARY_CHARS) },
      });
    }
    const project = current.projects.find((item) => item.id === session.projectId);
    let working = session.messages;
    let vendorSessionId = vendorSessionForSend(session);
    let keepBefore = -1;
    if (options?.replaceUserId) {
      const next = rewindToUserMessage(session.messages, options.replaceUserId, text);
      if (!next) return;
      working = next;
      keepBefore = next.filter((message) => message.role === "user").length - 2;
      if (session.status === "running") {
        const currentAssistant = grokAssistantId.current[session.id];
        if (currentAssistant) redirectedAssistant.current[session.id] = currentAssistant;
        cancelVendorSession(session);
      }
      setEditMessageId(null);
    }
    const live = vendorSendTarget(session.provider);
    if (live !== "preview") {
      const previousAssistantId = grokAssistantId.current[session.id];
      const assistantId = uid("msg");
      if (previousAssistantId && (options?.steer || options?.replaceUserId)) {
        redirectedAssistant.current[session.id] = previousAssistantId;
      }
      const previousText = grokChunkQueue.current[session.id] ?? "";
      const finishPrevious = takeTurnTail(session.id, previousAssistantId, {
        chunkQueue: grokChunkQueue.current, chunkTextModes: grokChunkTextModes.current,
        thoughtQueue: grokThoughtQueue.current, thoughtTextModes: grokThoughtTextModes.current,
      });
      grokAssistantId.current[session.id] = assistantId;
      receipts.prepare(session.id, assistantId);
      liveTurnPending.current.add(session.id);
      const idleHandle = turnIdleTimer.current[session.id];
      if (idleHandle) window.clearTimeout(idleHandle);
      delete turnIdleTimer.current[session.id];
      delete turnIdleStopReason.current[session.id];
      delete pendingIdleClose.current[session.id];
      const leftover = grokUsagePending.current[session.id];
      if (leftover?.length) {
        const leftoverSettled = settleTurnUsage({
          pending: leftover,
          provider: session.provider,
          model: session.model,
          projectId: session.projectId ?? undefined,
          sessionId: session.id,
          customBotId: session.provider === "custom" ? session.customBotId : undefined,
          estimate: estimateFromSessionTurn({
            messages: session.messages,
            assistantId: previousAssistantId,
            queuedText: previousText,
          }),
        });
        if (leftoverSettled && usageHasBilledTokens(leftoverSettled)) {
          recordUsage({
            ...leftoverSettled,
            contextUsed: occupancyForSession(session, leftoverSettled, grokContextSeen.current[session.id]),
          }, leftover?.[0]?.workerRunId);
        }
      }
      delete grokUsagePending.current[session.id];
      delete grokContextSeen.current[session.id];
      learningTurns.current[session.id] = {
        correlationId: turnCorrelationId,
        agentRunId: assistantId,
        toolIds: [],
      };
      emitLearningEvent({
        id: learningEvidenceId("execution", assistantId),
        kind: "execution",
        actorClass: "agent",
        projectId: session.projectId,
        sessionId: session.id,
        provider: session.provider,
        model: session.model,
        effort: session.effort,
        correlationId: turnCorrelationId,
        agentRunId: assistantId,
        payload: {
          summary: `${session.provider} ${session.model} model call started`,
          status: "started",
          mode: session.mode,
          sandbox: session.sandbox,
          hiddenWorker: Boolean(session.hidden),
        },
      });
      const cwd = callerExecutionFolder(session, primaryFolder(project, folderExists)?.path ?? "");
      setState((latest) => {
        const live = latest.sessions.find((item) => item.id === session.id);
        const base = options?.replaceUserId || !live ? working : finishPrevious(live);
        return {
          ...latest,
          sessions: latest.sessions.map((item) =>
            item.id === session.id
              ? {
                  ...item,
                  status: "running",
                  goal: nextGoalForSend(item.provider, item.goal, originalText, prep.applyDeskGoal),
                  title: hideUser
                    ? item.title
                    : autoTitleForSend(item, originalText || images[0]?.name || "Image") ?? item.title,
                  ledger: appendOpenTurnUser(item.ledger, {
                    id: ledgerUserId,
                    text: hideUser ? vendorText : originalText,
                    source: hideUser ? "goal" : "human",
                    at: userMessageCreatedAt,
                  }),
                  messages: [
                    ...base,
                    ...(options?.replaceUserId || hideUser
                      ? []
                      : [
                          {
                            id: userMessageId!,
                            role: "user" as const,
                            text: originalText,
                            ...(images.length > 0 ? { images } : {}),
                            createdAt: userMessageCreatedAt,
                            correlationId: turnCorrelationId,
                            ...brainStamp(session),
                          },
                        ]),
                    {
                      id: assistantId,
                      role: "assistant",
                      text: "",
                      ...(suppliedVendor.startsWith("Reply with one JSON object") ? { diagram: true } : {}),
                      createdAt: Date.now(),
                      correlationId: turnCorrelationId,
                      ...brainStamp(session),
                    },
                  ],
                }
              : item,
          ),
        };
      });
      void (async () => {
        const checkpointUserId = options?.replaceUserId ?? userMessageId;
        if (options?.replaceUserId && window.workhorse?.restoreRewindFiles) {
          const paths = await window.workhorse.restoreRewindFiles({
            sessionId: session.id,
            userMessageIds: userIdsFromMessage(session.messages, options.replaceUserId),
          });
          if (!receipts.preparing(session.id, assistantId)) return;
          if (paths.length > 0) window.dispatchEvent(new CustomEvent("workhorse-rewind-files", { detail: paths }));
        }
        if (checkpointUserId) await window.workhorse?.armRewindCheckpoint?.({ sessionId: session.id, userMessageId: checkpointUserId });
        if (!receipts.preparing(session.id, assistantId)) return;
        const promptText = vendorText;
        const activeCustomBot = customBotForSession(stateRef.current.settings.customBots, session);
        const activeModel = sessionPrefaceActiveModel(session, stateRef.current.settings);
        const prefaceInput: PrefaceInput = {
          sessionId: session.id,
          cwd,
          folders: chatContextFolders(project, session, folderExists),
          references: project?.references ?? [],
          mode: session.mode,
          sandbox: session.sandbox,
          computer: session.computer,
          surface: session.provider === "custom" ? "http" : session.provider === "cursor" ? "cursor" : "mcp",
          role: deskRoleOf(session),
          activeModel,
          desk: {
            title: session.title,
            projectName: project?.name,
            sidebar: formatChatSidebar({
              provider: session.provider,
              model: session.model,
              effort: session.effort,
              fastMode: session.fastMode,
              mode: session.mode,
              botName: activeCustomBot ? customBotDisplayLabel(activeCustomBot, session.model) : undefined,
            }),
            model: activeModel,
            preview: chatPreview(working),
            ...(session.parentId
              ? {}
              : {
                  crew: formatParentCrewLine(parentCrewSnapshot(stateRef.current.sessions, session.id)),
                }),
          },
        };
        const promptInput = {
          assistantId,
          sessionId: session.id,
          projectId: session.projectId ?? undefined,
          text: promptText,
          visibleText: firstUserText({ messages: working }) || originalText || images[0]?.name || "Image",
          images,
          model: session.model,
          effort: session.effort,
          ...(supportsFastMode(session.provider, session.model) && session.fastMode === true
            ? { fastMode: true as const }
            : {}),
          mode: vendorLaunchMode(session),
          cwd,
          vendorSessionId,
          sandbox: session.sandbox,
          computer: session.computer,
          securityPolicy: session.securityPolicy,
          parentId: session.parentId,
          hidden: session.hidden,
          role: deskRoleOf(session),
          crewModes: session.crewModes,
          spawnNames: spawnAllowlistNames(session.spawnAllowlist, stateRef.current.settings),
          priorUserTexts: spawnTurnOf({ messages: working, queue: session.queue }).priorTexts,
          planOpen: session.planRun?.status === "running",
          mcpServers: restrictMcpServersToTools(
            mcpServersForSession(stateRef.current.settings.mcpServers, session),
            session.agentRun?.tools,
            session.provider,
          ),
          contextWindow: session.contextWindow,
          turnContext: buildTurnContext(prefaceInput),
          preface: withPortableHistory(buildSessionPreface(prefaceInput), session.provider === "custom" ? [] : messagesForPortableReplay(working, session.contextCheckpoint)),
        };
        if (live === "custom") {
          if (!window.workhorse?.customPrompt) {
            throw new Error("Custom model runs in the Workhorse desktop window.");
          }
          const bot = customBotForSession(stateRef.current.settings.customBots, session);
          if (session.customBotId && !bot) throw new Error("This model is not approved on this key.");
          const custom = bot ?? stateRef.current.settings.llms.custom;
          if (!custom.apiKey?.trim() || !custom.baseUrl?.trim()) {
            throw new Error("Create this bot in Settings first.");
          }
          const target = customEndpoint(custom, session.model || custom.model);
          const replay = messagesForPortableReplay(working, session.contextCheckpoint);
          const prior = options?.replaceUserId ? replay.slice(0, -1) : replay;
          const history = customPromptHistorySlice(
            prior,
            contextWindowFor(
              "custom",
              session.model || custom.model,
              target.contextWindow ?? custom.contextWindow,
              session.customBotId ?? ("id" in custom ? custom.id : undefined),
              session.contextWindow,
            ),
            {
              reserveChars:
                promptInput.preface.length +
                promptText.length +
                Math.min((images ?? []).reduce((sum, img) => sum + (img.text?.length ?? 0), 0), 64_000) +
                32_000,
            },
          );
          if (!receipts.invoke(session.id, assistantId)) return;
          const result = await window.workhorse.customPrompt({
            assistantId,
            sessionId: session.id,
            projectId: session.projectId ?? undefined,
            text: promptText,
            images,
            model: session.model || custom.model,
            effort: session.effort,
            cwd,
            mode: vendorLaunchMode(session),
            sandbox: session.sandbox,
            computer: session.computer,
            preface: promptInput.preface,
            history,
            mcpServers: restrictMcpServersToTools(
              mcpServersForSession(stateRef.current.settings.mcpServers, session),
              session.agentRun?.tools,
              session.provider,
            ),
            securityPolicy: session.securityPolicy,
            permissionGrants: session.permissionGrants,
            folders: projectFolderPaths(project, folderExists),
            parentId: session.parentId,
            hidden: session.hidden,
            role: deskRoleOf(session),
            crewModes: session.crewModes,
            spawnNames: spawnAllowlistNames(session.spawnAllowlist, stateRef.current.settings),
            customBotId: session.customBotId ?? ("id" in custom ? custom.id : undefined),
            config: {
              baseUrl: target.baseUrl || custom.baseUrl,
              apiKey: custom.apiKey,
              model: session.model || custom.model,
              api: "api" in custom ? custom.api : undefined,
              inputs: routingProfileForModel("custom", session.model || custom.model, "routingProfile" in custom ? custom.routingProfile : undefined).inputs,
            },
          });
          if (stalePromptEvent("done", assistantId, grokAssistantId.current[session.id])) return;
          const reply = typeof result?.text === "string" ? result.text.trim() : "";
          setState((latest) => ({
            ...latest,
            sessions: latest.sessions.map((item) =>
              item.id === session.id
                ? {
                    ...item,
                    messages: item.messages.map((entry) =>
                      entry.id === assistantId
                        ? { ...entry, text: keepStreamedAssistantText({ reply, existingText: entry.text }) }
                        : entry,
                    ),
                  }
                : item,
            ),
          }));
          return;
        }
        if (live === "claude") {
          if (!window.workhorse?.claudePrompt) {
            throw new Error("Claude agent runs in the Workhorse desktop window.");
          }
          if (options?.replaceUserId) vendorSessionId = undefined;
          if (!receipts.invoke(session.id, assistantId)) return;
          const result = await window.workhorse.claudePrompt({ ...promptInput, vendorSessionId }).catch((error: unknown) => {
            // The card must not keep saying On while the vendor refuses the login.
            if (claudeAuthFailure(error)) refreshClaudeLogin();
            throw error;
          });
          if (stalePromptEvent("done", assistantId, grokAssistantId.current[session.id])) return;
          const reply = typeof result?.text === "string" ? result.text.trim() : "";
          vendorSessionId =
            typeof result?.vendorSessionId === "string" && result.vendorSessionId
              ? result.vendorSessionId
              : vendorSessionId;
          setState((latest) => ({
            ...latest,
            sessions: latest.sessions.map((item) =>
              item.id === session.id
                ? {
                    ...item,
                    vendorSessionId,
                    messages: item.messages.map((entry) =>
                      entry.id === assistantId
                        ? { ...entry, text: keepStreamedAssistantText({ reply, existingText: entry.text }) }
                        : entry,
                    ),
                  }
                : item,
            ),
          }));
          return;
        }
        if (live === "cursor") {
          if (!window.workhorse?.cursorPrompt) {
            throw new Error("Cursor agent runs in the Workhorse desktop window.");
          }
          if (options?.replaceUserId) vendorSessionId = undefined;
          if (!receipts.invoke(session.id, assistantId)) return;
          const result = await window.workhorse.cursorPrompt({ ...promptInput, vendorSessionId });
          if (stalePromptEvent("done", assistantId, grokAssistantId.current[session.id])) return;
          const reply = typeof result?.text === "string" ? result.text.trim() : "";
          vendorSessionId =
            typeof result?.vendorSessionId === "string" && result.vendorSessionId
              ? result.vendorSessionId
              : vendorSessionId;
          setState((latest) => ({
            ...latest,
            sessions: latest.sessions.map((item) =>
              item.id === session.id
                ? {
                    ...item,
                    vendorSessionId,
                    messages: item.messages.map((entry) =>
                      entry.id === assistantId
                        ? { ...entry, text: keepStreamedAssistantText({ reply, existingText: entry.text }) }
                        : entry,
                    ),
                  }
                : item,
            ),
          }));
          void window.workhorse?.cursorPlanUsage?.()
            // The same rule as the refreshers below. These two fire when a
            // Cursor turn ends, which is exactly when the meter is busiest, and
            // they were still blanking the reading on an answer of nothing.
            .then((plan) => {
              setCursorPlan((previous) => planAfterRefresh(previous, plan));
              markVendorPlanKnown("cursor");
            })
            .catch(() => markVendorPlanKnown("cursor"));
          ingestCursorLedgerRef.current();
          return;
        }
        if (live === "gemini") throw new Error(GEMINI_LOGIN_REMOVED);
        if (live === "codex") {
          if (!window.workhorse?.codexPrompt) {
            throw new Error("Codex agent runs in the Workhorse desktop window.");
          }
          if (options?.replaceUserId) vendorSessionId = undefined;
          if (!receipts.invoke(session.id, assistantId)) return;
          const result = await window.workhorse.codexPrompt({ ...promptInput, vendorSessionId });
          if (stalePromptEvent("done", assistantId, grokAssistantId.current[session.id])) return;
          const reply = typeof result?.text === "string" ? result.text.trim() : "";
          vendorSessionId = result?.nativeSessionArchived
            ? undefined
            : typeof result?.vendorSessionId === "string" && result.vendorSessionId
              ? result.vendorSessionId
              : vendorSessionId;
          setState((latest) => ({
            ...latest,
            sessions: latest.sessions.map((item) =>
              item.id === session.id
                ? {
                    ...item,
                    vendorSessionId,
                    messages: item.messages.map((entry) =>
                      entry.id === assistantId
                        ? { ...entry, text: keepStreamedAssistantText({ reply, existingText: entry.text }) }
                        : entry,
                    ),
                  }
                : item,
            ),
          }));
          return;
        }
        if (!window.workhorse?.grokPrompt) {
          throw new Error("Grok agent runs in the Workhorse desktop window.");
        }
        if (options?.replaceUserId && window.workhorse.grokRewind) {
          const rewound = await window.workhorse.grokRewind({
            ...promptInput,
            keepUserIndex: keepBefore,
          });
          if (rewound?.reset) vendorSessionId = undefined;
        }
        if (!receipts.invoke(session.id, assistantId)) return;
        const result = await window.workhorse.grokPrompt({ ...promptInput, vendorSessionId, assistantId });
        if (stalePromptEvent("done", assistantId, grokAssistantId.current[session.id])) return;
        const reply = typeof result?.text === "string" ? result.text.trim() : "";
        vendorSessionId =
          typeof result?.vendorSessionId === "string" && result.vendorSessionId
            ? result.vendorSessionId
            : vendorSessionId;
        setState((latest) => ({
          ...latest,
          sessions: latest.sessions.map((item) =>
            item.id === session.id
              ? {
                  ...item,
                  vendorSessionId,
                  messages: item.messages.map((entry) =>
                    entry.id === assistantId
                      ? { ...entry, text: keepStreamedAssistantText({ reply, existingText: entry.text }) }
                      : entry,
                  ),
                }
              : item,
          ),
        }));
      })().catch((error: unknown) => {
        if (stalePromptEvent("error", assistantId, grokAssistantId.current[session.id])) return;
        const row = receipts.read(session.id);
        if (row.launch === assistantId && row.phase === "stopped") return;
        if (row.launch === assistantId && !row.dispatch) receipts.observe(session.id, assistantId, "error");
        const message = error instanceof Error ? error.message : String(error);
        const failedSession = stateRef.current.sessions.find((item) => item.id === session.id);
        const turn = learningTurns.current[session.id];
        const joinTurn = looksLikeJoinPrompt(text) || isJoinAssistantTurn(
          stateRef.current.sessions.find((item) => item.id === session.id)?.messages ?? [],
          assistantId,
        );
        const attempt = options?.joinAttempt ?? 1;
        if (joinTurn && isVendorRateLimitError(message) && attempt < JOIN_MAX_ATTEMPTS) {
          if (turn) {
            emitLearningEvent({
              id: learningEvidenceId("retry", assistantId, String(attempt)),
              kind: "execution",
              actorClass: "agent",
              projectId: failedSession?.projectId,
              sessionId: session.id,
              provider: failedSession?.provider ?? session.provider,
              model: failedSession?.model ?? session.model,
              effort: failedSession?.effort ?? session.effort,
              correlationId: turn.correlationId,
              agentRunId: assistantId,
              payload: { summary: "Model call rate-limited; retry queued", status: "retry", attempt, error: message },
            });
          }
          setState((latest) => ({
            ...latest,
            sessions: applyJoinRateLimitRetry(latest.sessions, session.id, {
              prompt: text,
              attempt,
              assistantId,
            }),
          }));
          return;
        }
        if (turn && failedSession) {
          const evidence = agentTurnEvidence({
            messages: finishOpenToolMessages(failedSession.messages, "failed", message),
            assistantId,
            outcome: "failed",
            queuedText: grokChunkQueue.current[session.id],
            error: message,
            workedMs: Math.max(0, Date.now() - (failedSession.messages.find((entry) => entry.id === assistantId)?.createdAt ?? Date.now())),
          });
          emitLearningEvent({
            id: learningEvidenceId("outcome", assistantId),
            kind: "outcome",
            actorClass: "agent",
            projectId: failedSession.projectId,
            sessionId: failedSession.id,
            provider: failedSession.provider,
            model: failedSession.model,
            customBotId: failedSession.customBotId,
            effort: failedSession.effort,
            correlationId: turn.correlationId,
            agentRunId: assistantId,
            toolIds: evidence.toolIds,
            payload: evidence.payload,
          });
          delete learningTurns.current[session.id];
        }
        setState((latest) => ({
          ...latest,
          sessions: latest.sessions.map((item) =>
            item.id === session.id
              ? applyVendorTurnIdle({
                  ...item,
                  messages: finishOpenToolMessages(
                    item.messages.map((entry) =>
                      entry.id === assistantId
                        ? {
                            ...entry,
                            turnFailed: true,
                            text: entry.text || vendorFailedMessage(session.provider, message),
                          }
                        : entry,
                    ),
                    "failed",
                    message,
                  ),
                }, { assistantId, failed: true })
              : item,
          ),
        }));
      });
      return true;
    }
    const where = project && project.folders.length > 0
      ? project.folders.map((folder) => folder.path).join("\n")
      : "(no folder linked — basic chat)";
    const reply = [
      `Preview only. ${providerById(session.provider).name} would answer in “${project?.name ?? "this project"}”.`,
      where,
      "",
      `You said: ${text || "(image)"}`,
      ...(images.length > 0 ? [`Attached: ${images.map((image) => image.name).join(", ")}`] : []),
    ].join("\n");
    setState((latest) => ({
      ...latest,
      sessions: latest.sessions.map((item) =>
        item.id === session.id
          ? {
              ...item,
              goal: nextGoalForSend(item.provider, item.goal, originalText, prep.applyDeskGoal),
              title: hideUser
                ? item.title
                : autoTitleForSend(item, originalText || images[0]?.name || "Image") ?? item.title,
              messages: [
                ...working,
                ...(options?.replaceUserId || hideUser
                  ? []
                  : [
                      {
                        id: uid("msg"),
                        role: "user" as const,
                        text: originalText,
                        ...(images.length > 0 ? { images } : {}),
                        createdAt: Date.now(),
                        ...brainStamp(session),
                      },
                    ]),
                { id: uid("msg"), role: "assistant", text: reply, createdAt: Date.now(), ...brainStamp(session) },
              ],
            }
          : item,
      ),
    }));
  }, [cycleTheme, demoPermission, linkFolder, setMode, setSandbox, setChatPreset, setSessionEffort, setSessionModel]);

  /**
   * Pick up a worker the desk interrupted.
   *
   * Closing Workhorse mid-wave used to mark every running worker "failed" and
   * leave it there — four of them, sixty-odd messages of finished work each,
   * with no way back. Nothing was actually lost: the brief, the transcript,
   * the folder and the model are all on disk. This puts the worker back to
   * running and re-sends its brief; the vendor sees the chat it already has,
   * so it continues rather than starting over.
   */
  const resumeAgentRun = useCallback((sessionId: string) => {
    const snapshot = stateRef.current;
    const child = snapshot.sessions.find((item) => item.id === sessionId);
    if (!child) return { ok: false, message: "That chat is gone." };
    if (!child.agentRun) return { ok: false, message: "This chat is not a worker." };
    if (child.agentRun.status === "running" || child.status === "running") {
      return { ok: false, message: "It is already running." };
    }
    if (child.agentRun.status !== "interrupted") {
      return { ok: false, message: "Only an interrupted worker can be resumed." };
    }
    const brief = lastUserMessage(child)?.text?.trim();
    if (!brief) return { ok: false, message: "This worker has no brief to resume from." };

    const startedAt = Date.now();
    setState((current) => ({
      ...current,
      sessions: current.sessions.map((item) => {
        if (item.id === child.id) {
          return {
            ...item,
            agentRun: { ...item.agentRun!, status: "running" as const, startedAt, finishedAt: undefined, error: undefined },
          };
        }
        if (item.id === child.parentId && item.lineup) {
          return {
            ...item,
            lineup: {
              ...item.lineup,
              rows: item.lineup.rows.map((row) =>
                row.childId === child.id ? { ...row, status: "running" as const, startedAt, finishedAt: undefined } : row,
              ),
            },
          };
        }
        return item;
      }),
    }));
    // hideUser: the brief is already the first thing in this chat. Showing it
    // again would read as the user asking twice.
    const resume = () => send(brief, { sessionId: child.id, hideUser: true });
    // The sweep may have let this worker's folder go once it kept the work at a
    // rescue ref. Main answers with the folder as it is, or rebuilt from that
    // ref. A folder it cannot give back, or a call that fails outright, leaves
    // the worker interrupted and saying why; the turn never starts without it.
    const environment = child.environment;
    if (environment?.kind === "worktree" && environment.gitRoot && window.workhorse?.ensureWorktree) {
      const interrupt = (error: string) => {
        const finishedAt = Date.now();
        setState((current) => ({
          ...current,
          sessions: current.sessions.map((item) => {
            if (item.id === child.id && item.agentRun) {
              return { ...item, agentRun: { ...item.agentRun, status: "interrupted" as const, finishedAt, error } };
            }
            if (item.id === child.parentId && item.lineup) {
              return {
                ...item,
                lineup: {
                  ...item.lineup,
                  rows: item.lineup.rows.map((row) =>
                    row.childId === child.id ? { ...row, status: "interrupted" as const, finishedAt } : row,
                  ),
                },
              };
            }
            return item;
          }),
        }));
      };
      void window.workhorse.ensureWorktree({ sessionId: child.id, root: environment.gitRoot }).then(
        (result) => (result.ok ? resume() : interrupt(result.message)),
        (error: unknown) => interrupt(`Could not get the worker's folder back: ${error instanceof Error ? error.message : String(error)}`),
      );
    } else {
      resume();
    }
    return { ok: true, message: "Resumed." };
  }, [send]);

  const rerunWorkerWithTarget = useCallback(
    (
      sessionId: string,
      target?: { provider: ProviderId; model: string; effort?: EffortLevel | null; customBotId?: string },
    ): { ok: boolean; message: string } => {
      const snapshot = stateRef.current;
      const child = snapshot.sessions.find((item) => item.id === sessionId);
      if (!child) return { ok: false, message: "That chat is gone." };
      if (!child.agentRun) return { ok: false, message: "This chat is not a worker." };
      if (child.agentRun.status === "running" || child.status === "running") {
        return { ok: false, message: "It is already running." };
      }
      if (target) {
        if (target.provider === "gemini") {
          return { ok: false, message: GEMINI_LOGIN_REMOVED };
        }
        const matchedBot =
          target.provider === "custom" && target.customBotId
            ? snapshot.settings.customBots.find((bot) => bot.id === target.customBotId)
            : undefined;
        if (isGrokBotModel(target.model) || (matchedBot && isGrokBotName(matchedBot.name))) {
          return { ok: false, message: "Grok Bot cannot be assigned as a worker." };
        }
        if (!workerCanReassign(child)) {
          return { ok: false, message: "Only a failed, timed-out, cancelled, or interrupted worker can be reassigned." };
        }
      } else if (!workerCanRetry(child) && child.agentRun.status !== "interrupted") {
        return { ok: false, message: "Only a failed, timed-out, cancelled, or interrupted worker can be retried." };
      }

      const brief = lastUserMessage(child)?.text?.trim();
      if (!brief) return { ok: false, message: "This worker has no brief to retry from." };

      const startedAt = Date.now();
      setState((current) => ({
        ...current,
        sessions: current.sessions.map((item) => {
          if (item.id === child.id) {
            const switched = target
              ? applySessionModelChange(item, {
                  provider: target.provider,
                  model: target.model,
                  effort: target.effort !== undefined ? target.effort : item.effort,
                  customBotId: target.customBotId,
                })
              : item;
            return {
              ...switched,
              vendorSessionId: undefined,
              vendorProvider: undefined,
              agentRun: item.agentRun
                ? {
                    ...item.agentRun,
                    status: "running" as const,
                    startedAt,
                    finishedAt: undefined,
                    error: undefined,
                    verification: undefined,
                  }
                : undefined,
            };
          }
          if (item.id === child.parentId && item.lineup) {
            return {
              ...item,
              lineup: {
                ...item.lineup,
                notifiedAt: undefined,
                rows: item.lineup.rows.map((row) =>
                  row.childId === child.id
                    ? {
                        ...row,
                        status: "running" as const,
                        startedAt,
                        finishedAt: undefined,
                        error: undefined,
                        report: undefined,
                        ...(target ? { vendor: target.provider, model: target.model } : {}),
                      }
                    : row,
                ),
              },
            };
          }
          return item;
        }),
      }));

      const launch = () => send(brief, { sessionId: child.id, hideUser: true });
      const environment = child.environment;
      if (environment?.kind === "worktree" && environment.gitRoot && window.workhorse?.ensureWorktree) {
        const failEnsure = (error: string) => {
          const finishedAt = Date.now();
          setState((current) => ({
            ...current,
            sessions: current.sessions.map((item) => {
              if (item.id === child.id && item.agentRun) {
                return { ...item, agentRun: { ...item.agentRun, status: "failed" as const, finishedAt, error } };
              }
              if (item.id === child.parentId && item.lineup) {
                return {
                  ...item,
                  lineup: {
                    ...item.lineup,
                    rows: item.lineup.rows.map((row) =>
                      row.childId === child.id ? { ...row, status: "failed" as const, finishedAt, error } : row,
                    ),
                  },
                };
              }
              return item;
            }),
          }));
        };
        void window.workhorse.ensureWorktree({ sessionId: child.id, root: environment.gitRoot }).then(
          (result) => (result.ok ? launch() : failEnsure(result.message)),
          (error: unknown) =>
            failEnsure(`Could not prepare the worker folder: ${error instanceof Error ? error.message : String(error)}`),
        );
      } else {
        launch();
      }
      return { ok: true, message: target ? "Reassigned." : "Retried." };
    },
    [send],
  );

  const retryAgentRun = useCallback((sessionId: string) => rerunWorkerWithTarget(sessionId), [rerunWorkerWithTarget]);

  const reassignAgentRun = useCallback(
    (
      sessionId: string,
      target: { provider: ProviderId; model: string; effort?: EffortLevel | null; customBotId?: string },
    ) => rerunWorkerWithTarget(sessionId, target),
    [rerunWorkerWithTarget],
  );

  const resendFrom = useCallback(
    (messageId: string, text: string) => {
      const session = stateRef.current.sessions.find((item) => item.id === stateRef.current.activeSessionId);
      const current = session?.messages.find((item) => item.id === messageId);
      send(text, { replaceUserId: messageId, images: current?.images });
    },
    [send],
  );

  const rewindTo = useCallback((messageId: string) => {
    const session = stateRef.current.sessions.find((item) => item.id === stateRef.current.activeSessionId);
    const current = session?.messages.find((item) => item.id === messageId && item.role === "user");
    if (!session || !current) return;
    const next = rewindToUserMessage(session.messages, messageId, current.text);
    if (!next) return;
    if (session.status === "running") cancelVendorSession(session);
    setEditMessageId(null);
    setState((latest) => ({
      ...latest,
      sessions: latest.sessions.map((item) =>
        item.id === session.id ? { ...item, status: "idle", messages: next, queue: [] } : item,
      ),
    }));
    void window.workhorse?.restoreRewindFiles?.({
      sessionId: session.id,
      userMessageIds: userIdsFromMessage(session.messages, messageId),
    }).then((paths) => {
      if (paths && paths.length > 0) window.dispatchEvent(new CustomEvent("workhorse-rewind-files", { detail: paths }));
    });
  }, []);

  const sendRef = useRef(send);
  sendRef.current = send;
  const flushing = useRef(new Set<string>());
  // Bumped when a queued prompt's notBefore passes. It has to be a dependency
  // of the drainer: re-setting state with the same sessions array re-ran
  // nothing, and a join queued behind an 8s cool-down sat there until a click.
  const [queueWake, setQueueWake] = useState(0);

  useEffect(() => {
    for (const session of state.sessions) {
      if (watchHolds.some(hold => hold.sessionId === session.id)) continue;
      if (session.status === "running" || session.status === "needs-input") {
        flushing.current.delete(session.id);
        liveTurnPending.current.delete(session.id);
        continue;
      }
      if (session.status !== "idle" || session.goal?.status === "paused") continue;
      if (!session.queue?.length) {
        flushing.current.delete(session.id);
        continue;
      }
      if (flushing.current.has(session.id) || !canFlushQueuedHead(session)) continue;
      const item = session.queue[0];
      if (!item) continue;
      flushing.current.add(session.id);
      // Hold the lock until send starts a live turn (or bails). Releasing it
      // in this microtask before React commits `running` flushed every queued
      // user turn when a worker-finish render saw the parent still idle.
      setState((current) => {
        const shifted = shiftQueuedPrompt(current.sessions, session.id);
        return shifted ? { ...current, sessions: shifted.sessions } : current;
      });
      queueMicrotask(() => {
        if (item.scheduledRunId) {
          setState((current) => ({
            ...current,
            sessions: current.sessions.map((row) =>
              row.id === session.id
                ? {
                    ...row,
                    scheduledRuns: (row.scheduledRuns ?? []).map((run) =>
                      run.id === item.scheduledRunId ? { ...run, status: "running" as const } : run,
                    ),
                  }
                : row,
            ),
          }));
        }
        try {
          let promptText = item.text;
          if (item.joinAttempt != null) {
            const latestSessions = stateRef.current.sessions;
            const latestParent = latestSessions.find((row) => row.id === session.id);
            const matchesWave =
              !item.joinLineupId || !latestParent?.lineup?.id || item.joinLineupId === latestParent.lineup.id;
            const rebuiltJoin = matchesWave
              ? buildLineupJoinPrompt(latestSessions, session.id, stateRef.current.usage, {
                  localModel: isLocalCustomSession(latestParent, stateRef.current.settings.customBots),
                })
              : null;
            if (!rebuiltJoin) {
              flushing.current.delete(session.id);
              if (matchesWave && latestParent?.lineup && !lineupIsTerminal(latestParent.lineup) && latestParent.lineup.notifiedAt) {
                const waveId = latestParent.lineup.id;
                setState((current) => ({
                  ...current,
                  sessions: current.sessions.map((row) =>
                    row.id === session.id && row.lineup?.id === waveId
                      ? { ...row, lineup: { ...row.lineup, notifiedAt: undefined } }
                      : row,
                  ),
                }));
              }
              setQueueWake((n) => n + 1);
              return;
            }
            promptText = rebuiltJoin;
          }
          const started = sendRef.current(promptText, {
            fromQueue: true,
            ...queuedDelivery(item),
            sessionId: session.id,
            joinAttempt: item.joinAttempt,
            hideUser: item.hideUser === true,
            scheduledRunId: item.scheduledRunId,
          });
          if (started !== true) flushing.current.delete(session.id);
        } catch {
          flushing.current.delete(session.id);
        }
      });
    }
    const wait = queueWakeDelayMs(state.sessions);
    if (wait === null) return;
    const timer = window.setTimeout(() => setQueueWake((n) => n + 1), wait);
    return () => window.clearTimeout(timer);
  }, [state.sessions, watchHolds, queueWake]);

  useEffect(() => {
    if (!ready || !window.workhorse?.onGrokBotLateAnswer) return;
    const accept = (answers: import("../../electron/grok-bot-late").GrokBotLateAnswer[]) => {
      if (!answers.length) return;
      setState((current) => {
        let changed = false;
        const sessions = current.sessions.map((session) => {
          const mine = answers.filter((answer) => answer.sessionId === session.id);
          if (!mine.length) return session;
          const fresh = mine.filter((answer) => !session.messages.some((message) => message.id === `msg_late_${answer.reqId}`));
          if (!fresh.length) return session;
          changed = true;
          return {
            ...session,
            messages: [
              ...session.messages,
              ...fresh.map((answer) => ({
                id: `msg_late_${answer.reqId}`,
                role: "assistant" as const,
                text: answer.text,
                createdAt: Date.now(),
                correlationId: answer.reqId,
                // The answering brain, not whatever the chat is set to by now.
                provider: "custom" as const,
                model: "grok-bot",
              })),
            ],
          };
        });
        return changed ? { ...current, sessions } : current;
      });
      // Every answer is spent through the persist pass below: an appended one
      // once its save lands, and one whose chat is gone once a saved state
      // shows that chat absent. Deciding here would race the updater on a
      // stale snapshot.
      for (const answer of answers) lateAckPending.current.set(answer.reqId, answer.sessionId);
    };
    const off = window.workhorse.onGrokBotLateAnswer(accept);
    void window.workhorse.lateGrokBotAnswers?.().then((answers) => answers?.length && accept(answers)).catch(() => undefined);
    return off;
  }, [ready]);

  useEffect(() => {
    if (!ready || !window.workhorse?.syncJobs || !window.workhorse.onJobDue) return;
    const accept = (events: import("../../electron/job-engine").DurableJobEvent[]) => {
      if (!events.length) return;
      const now = Date.now();
      setState((current) => ({
        ...current,
        sessions: current.sessions.map((session) => {
          const due = events.filter((event) => event.sessionId === session.id);
          if (!due.length) return session;
          const runIds = new Set(due.map((event) => event.run.id));
          const queuedIds = new Set((session.queue ?? []).flatMap((item) => item.scheduledRunId ? [item.scheduledRunId] : []));
          const additions = due.filter((event) => !queuedIds.has(event.run.id));
          const nextRuns = due.flatMap((event) => event.nextRun ? [event.nextRun] : []);
          const existingRuns = new Set((session.scheduledRuns ?? []).map((run) => run.id));
          return {
            ...session,
            queue: [
              ...(session.queue ?? []),
              ...additions.map((event) => ({ id: uid("queue"), text: event.run.prompt, createdAt: now, scheduledRunId: event.run.id })),
            ],
            scheduledRuns: [
              ...(session.scheduledRuns ?? []).map((run) => runIds.has(run.id) ? { ...run, status: "queued" as const } : run),
              ...nextRuns.filter((run) => !existingRuns.has(run.id)),
            ],
          };
        }),
      }));
    };
    const off = window.workhorse.onJobDue(accept);
    void window.workhorse.syncJobs(stateRef.current.sessions).then(accept).catch(() => undefined);
    return off;
  }, [ready]);

  const dropQueued = useCallback((id: string) => {
    const sessionId = stateRef.current.activeSessionId;
    if (!sessionId) return;
    setState((current) => {
      const sessions = dropQueuedPrompt(current.sessions, sessionId, id);
      return sessions ? { ...current, sessions } : current;
    });
  }, []);

  const steerQueued = useCallback(
    (id: string) => {
      const sessionId = stateRef.current.activeSessionId;
      const session = stateRef.current.sessions.find((item) => item.id === sessionId);
      return steerQueueItem(session, id, (item, owner, onRefusal) => {
        send(item.text, { sessionId: owner, ...queuedDelivery(item), steer: true, onRefusal });
      }, owner => {
        setState(current => {
          const sessions = dropQueuedPrompt(current.sessions, owner, id);
          return sessions ? { ...current, sessions } : current;
        });
      });
    },
    [send],
  );

  const requestEditMessage = useCallback((messageId: string) => {
    setEditMessageId(messageId);
  }, []);

  const clearEditMessage = useCallback(() => {
    setEditMessageId(null);
  }, []);

  const forkFrom = useCallback((messageId: string, sessionId?: string) => {
    const current = stateRef.current;
    const sourceId = sessionId ?? current.activeSessionId;
    if (!sourceId) return;
    const source = current.sessions.find((item) => item.id === sourceId);
    if (!source) return;
    const nextId = uid("sess");
    const forked = forkChat(current.sessions, sourceId, messageId, nextId);
    if (!forked) return;
    setState({
      ...current,
      sessions: forked.sessions,
      activeSessionId: forked.session.id,
      activeProjectId: forked.session.projectId,
      panel: null,
    });
    const project = current.projects.find((item) => item.id === source.projectId);
    const root = primaryFolder(project, folderExists)?.path ?? "";
    const attachGrokFork = (cwd: string) => {
      if (source.provider !== "grok" || !window.workhorse?.grokFork) return;
      void window.workhorse
        .grokFork({
          sessionId: source.id,
          projectId: source.projectId ?? undefined,
          text: "",
          model: source.model,
          effort: source.effort,
          mode: source.mode,
          cwd,
          vendorSessionId: source.vendorSessionId,
          sandbox: source.sandbox,
          mcpServers: mcpServersForSession(current.settings.mcpServers, source),
          contextWindow: source.contextWindow,
        })
        .then((result) => {
          if (!result?.vendorSessionId) return;
          setState((latest) => ({
            ...latest,
            sessions: latest.sessions.map((item) =>
              item.id === nextId ? { ...item, vendorSessionId: result.vendorSessionId } : item,
            ),
          }));
        })
        .catch(() => undefined);
    };
    if (root && window.workhorse?.ensureWorktree) {
      void window.workhorse
        .ensureWorktree({ sessionId: nextId, root })
        .then((isolated) => {
          const cwd = isolated.ok && isolated.path ? isolated.path : root;
          if (isolated.ok && isolated.path && isolated.gitRoot) {
            setState((latest) => ({
              ...latest,
              sessions: latest.sessions.map((item) =>
                item.id === nextId
                  ? {
                      ...item,
                      environment: {
                        kind: "worktree" as const,
                        path: isolated.path,
                        gitRoot: isolated.gitRoot,
                        ...(isolated.head ? { head: isolated.head } : {}),
                      },
                    }
                  : item,
              ),
            }));
          }
          attachGrokFork(cwd);
        })
        .catch(() => attachGrokFork(root));
      return;
    }
    attachGrokFork(sessionExecutionCwd(source.environment, root));
  }, []);
  forkFromRef.current = forkFrom;

  const requestEditLastPrompt = useCallback((sessionId?: string) => {
    const id = sessionId ?? stateRef.current.activeSessionId;
    if (!id) return;
    const session = stateRef.current.sessions.find((item) => item.id === id);
    const last = session ? lastUserMessage(session) : undefined;
    setState((current) => ({
      ...current,
      activeSessionId: id,
      activeProjectId: session?.projectId ?? current.activeProjectId,
      panel: null,
    }));
    setEditMessageId(last?.id ?? null);
  }, []);

  const recordUsage = useCallback((draft: UsageDraft, workerRunId?: string, turnUsageId?: string) => {
    // Cursor estimates when ACP omits a bill. Grok/Claude/Codex stay unknown.
    if (draft.source === "estimate" && draft.provider !== "cursor") return;
    const model = normalizeModelId(draft.provider, draft.model);
    const tokenCount = (value: unknown) => {
      const number = Number(value);
      return Number.isFinite(number) ? Math.max(0, Math.round(number)) : 0;
    };
    const inputTokens = tokenCount(draft.inputTokens);
    const outputTokens = tokenCount(draft.outputTokens);
    const cacheReadTokens = tokenCount(draft.cacheReadTokens);
    const cacheWriteTokens = tokenCount(draft.cacheWriteTokens);
    const contextUsed = draft.contextUsed === undefined ? undefined : tokenCount(draft.contextUsed);
    const costUsd = typeof draft.costUsd === "number" && Number.isFinite(draft.costUsd) && draft.costUsd >= 0
      ? draft.costUsd
      : undefined;
    const turn = draft.sessionId ? learningTurns.current[draft.sessionId] : undefined;
    emitLearningEvent({
      kind: "usage",
      actorClass: "agent",
      projectId: draft.projectId,
      sessionId: draft.sessionId,
      provider: draft.provider,
      model,
      correlationId: turn?.correlationId,
      agentRunId: turn?.agentRunId,
      toolIds: turn?.toolIds,
      payload: {
        summary: `${draft.provider} usage`,
        inputTokens,
        outputTokens,
        costUsd,
        signals: { adapterTerminal: true },
      },
    });
    setState((current) => {
      const sessionId = draft.sessionId ?? current.activeSessionId ?? undefined;
      const previous = turnUsageId ? current.usage.find(row => row.id === turnUsageId) : undefined;
      if (previous && (previous.source !== "estimate" || draft.source === "estimate")) return current;
      // A worker can receive request bills, repeated turn totals and gauges.
      // Its meter must use the same settled turn as the usage history.
      const sessions = workerRunId && draft.sessionId && draft.source !== "estimate"
        ? bookWorkerUsage(current.sessions, draft.sessionId, {
            freshInputTokens: inputTokens, outputTokens, cacheReadTokens,
          }, workerRunId)
        : current.sessions;
      return {
        ...current,
        usage: [
          {
            id: turnUsageId ?? uid("use"),
            at: previous?.at ?? Date.now(),
            provider: draft.provider,
            model,
            projectId: draft.projectId ?? current.activeProjectId ?? undefined,
            sessionId,
            customBotId: draft.customBotId,
            lane: draft.lane ?? (draft.provider === "cursor" ? cursorUsageLane(model) : undefined),
            inputTokens,
            outputTokens,
            cacheReadTokens,
            cacheWriteTokens,
            costUsd,
            contextUsed,
            ...(draft.source ? { source: draft.source } : {}),
          },
          ...(previous ? current.usage.filter(row => row !== previous) : current.usage),
        ],
        sessions:
          contextUsed === undefined
            ? sessions
            : sessions.map((item) =>
                item.id === sessionId ? { ...item, contextUsed } : item,
              ),
      };
    });
  }, []);

  /**
   * Score the finished mission workers among `ids` that have no score yet.
   * Runs when a payload that carries reports is built, so the last pass and
   * an auditor are covered the same as a pass with a continuation. Main holds
   * the key and makes the call; this only stores what came back. Returns the
   * fresh scores so the payload can carry them before the save lands.
   */
  /**
   * Finished mission workers in `ids` with no score yet go to the judge, at
   * most twice each. The table in judge-slots.ts holds each call while it is
   * out and its outcome until the store shows it on the run, so a poll that
   * lands mid-call waits on the same call and one that lands before React
   * commits reads the outcome instead of paying for another. Every outcome,
   * score or failure, comes back for the payload being built now. A worker
   * reused while a call was out keeps its id and gets a new run; that run
   * never wears the old outcome.
   */
  const judgeCompletedWorkers = useCallback(async (ids: Iterable<string>): Promise<Map<string, RunJudgeOutcome>> => {
    const outcomes = new Map<string, RunJudgeOutcome>();
    const judge = window.workhorse?.judgeReport;
    if (!stateRef.current.settings.judge?.enabled || !judge) return outcomes;
    const wanted = new Set(ids);
    const now = Date.now();
    const slots = judgeSlotsRef.current;
    sweepJudgeSlots(slots, stateRef.current.sessions);
    const candidates = stateRef.current.sessions.filter(
      (session) =>
        wanted.has(session.id) &&
        session.agentRun?.status === "completed" &&
        (session.agentRun.mission?.acceptanceCriteria?.length ?? 0) > 0,
    );
    const judgeOne = async (session: Session, run: AgentRun, generation: number): Promise<RunJudgeOutcome> => {
      const runKey = judgeRunKey(run);
      const fail = (why: string, called: boolean): JudgeOutcome => ({ failed: judgeFailureAfter(run.judgeFailed, why, called, Date.now()) });
      const attempt = async (): Promise<JudgeOutcome> => {
        const report = workerReportText(session);
        if (!report) return fail("the worker left no report to score", false);
        // Cut here, before the text crosses IPC; main refuses anything past the cut.
        const bounded = boundJudgeReport(report);
        const result = await judge({
          criteria: run.mission!.acceptanceCriteria,
          report: bounded.text,
          truncated: bounded.truncated,
          workerStatus: declaredStatus(report),
        });
        // The judge's tokens are this worker's spend, on the bot whose key it
        // borrowed, whether or not a verdict came back: a 200 with nothing
        // usable in it was billed all the same.
        const usage = result?.verdict?.usage ?? result?.usage;
        if (usage && result?.botId) {
          recordUsage({
            provider: "custom",
            model: JUDGE_MODEL,
            customBotId: result.botId,
            sessionId: session.id,
            projectId: session.projectId ?? undefined,
            inputTokens: usage.inputTokens ?? 0,
            outputTokens: usage.outputTokens ?? 0,
            source: "request",
          });
        }
        if (!result?.verdict) return fail(result?.why ?? "no verdict", result?.called === true);
        return { verdict: result.verdict };
      };
      const outcome = await attempt().catch((error: unknown) => fail(`desk error: ${error instanceof Error ? error.message : String(error)}`, false));
      // A failure from a call that started before the person re-armed the
      // judge is not written: the store just cleared that run, and this
      // failure counted tries the person has asked to forget. A score is a
      // score whenever it lands.
      const stale = "failed" in outcome && generation !== judgeSlotsRef.current.generation;
      if (!stale) {
        setState((current) => ({
          ...current,
          sessions: current.sessions.map((item) =>
            item.id === session.id && item.agentRun && judgeRunKey(item.agentRun) === runKey && !item.agentRun.verdict
              ? { ...item, agentRun: "verdict" in outcome ? { ...item.agentRun, verdict: outcome.verdict } : { ...item.agentRun, judgeFailed: outcome.failed } }
              : item,
          ),
        }));
      }
      return { ...outcome, runKey };
    };
    await Promise.all(
      candidates.map(async (session) => {
        const key = judgeSlotKey(session.id, session.agentRun!);
        const slot = slots.map.get(key);
        if (slot && !slot.settled) {
          outcomes.set(session.id, await slot.task);
          return;
        }
        // Settled, and after the sweep that means not yet on the run in
        // state: the payload carries it, and the try count reads from it.
        const run = slot?.settled ? runWithOutcome(session.agentRun!, slot.settled) : session.agentRun!;
        if (slot?.settled) outcomes.set(session.id, slot.settled);
        if (!judgeMayTry(run, now)) return;
        const fresh: JudgeSlot = { task: judgeOne(session, run, slots.generation), generation: slots.generation };
        slots.map.set(key, fresh);
        const outcome = await fresh.task;
        fresh.settled = outcome;
        outcomes.set(session.id, outcome);
      }),
    );
    return outcomes;
  }, [recordUsage]);

  useEffect(() => {
    if (!window.workhorse?.onPeerAsk) return;
    const deleteLane = createDeleteLane(
      async (
        jobs: ReadonlyArray<{
          payload: {
            chat?: string;
            name?: string;
            ids?: string[];
            scope?: string;
            chats?: string;
            fromSessionId?: string;
            onlyThis?: boolean;
          };
          replyAsk: (result: { text?: string; error?: string }) => Promise<void>;
        }>,
      ) => {
        const latest = stateRef.current;
        const wave = applyDeleteWave(
          latest.sessions,
          jobs.map((job) => ({
            chat: (job.payload.chat || job.payload.name || "").trim(),
            ids: job.payload.ids,
            scope: job.payload.scope,
            chats: job.payload.chats,
            fromSessionId: job.payload.fromSessionId,
            onlyThis: job.payload.onlyThis === true,
          })),
        );
        if (wave.sessions !== latest.sessions) {
          const sessions = wave.sessions;
          stopDeletedWorkerSessions(latest.sessions, sessions);
          const leases = releaseDeletedSessionLeases(latest.leases ?? [], latest.sessions, sessions);
          pathLeasesRef.current = leases;
          const gone = new Set(
            latest.sessions.filter((item) => !sessions.some((row) => row.id === item.id)).map((item) => item.id),
          );
          setState((current) => ({
            ...current,
            sessions,
            leases,
            pending: current.pending.filter((item) => !gone.has(item.sessionId)),
            activeSessionId: current.activeSessionId && gone.has(current.activeSessionId) ? null : current.activeSessionId,
          }));
          void window.workhorse
            ?.saveState({
              ...latest,
              sessions: storedChats(sessions),
              leases,
              activeSessionId:
                latest.activeSessionId && gone.has(latest.activeSessionId) ? null : latest.activeSessionId,
            })
            .catch(() => undefined);
        }
        for (let index = 0; index < jobs.length; index += 1) {
          const reply = wave.replies[index];
          if (!reply) continue;
          if (reply.ok) await jobs[index].replyAsk({ text: reply.text });
          else await jobs[index].replyAsk({ error: reply.error });
        }
        return jobs.map(() => undefined);
      },
      75,
    );
    return window.workhorse.onPeerAsk((payload) => {
      void (async () => {
        const replyAsk = async (result: { text?: string; error?: string }) => {
          try {
            await window.workhorse?.replyPeerAsk({ id: payload.id, ...result });
          } catch {
            /* host waiter may already have settled */
          }
        };
        if (payload.deliver === "send" || payload.steer === true) {
          let sessionId = payload.toSessionId?.trim() || "";
          if (!sessionId || sessionId === "new") {
            const model = (payload.model || "").trim();
            const latest = stateRef.current;
            const bot = (latest.settings.customBots ?? []).find(
              (item) => item.enabled !== false && (item.model === model || (item.models ?? []).includes(model)),
            );
            if (!model || !bot) {
              await replyAsk({ error: "That model is not on this desk." });
              return;
            }
            const seat = inboundAccess({ desk: latest.settings.access });
            const id = uid("sess");
            const opened = openDraft(applyComposerDrafts(latest.sessions, composerDraftsRef.current), {
              id,
              projectId: latest.activeProjectId,
              provider: "custom",
              model,
              customBotId: bot.id,
              effort: withEffort("custom", model, null),
              title: (payload.chat || "").trim() || "Spark steer check",
              mode: seat.mode,
              sandbox: seat.sandbox,
              environment: { kind: "local" },
              securityPolicy: { network: "allowed", root: "allowed" },
              status: "idle",
              contextUsed: 0,
              messages: [],
              routingMode: "manual",
            });
            const next = {
              ...latest,
              sessions: opened.sessions,
              activeSessionId: opened.session.id,
              panel: null,
              sheet: null,
            };
            stateRef.current = next;
            flushSync(() => setState(next));
            sessionId = id;
          } else {
            const latest = stateRef.current;
            if (!latest.sessions.some((item) => item.id === sessionId)) {
              await replyAsk({ error: "That chat is not on this desk." });
              return;
            }
            if (latest.activeSessionId !== sessionId) {
              const next = { ...latest, activeSessionId: sessionId, panel: null, sheet: null };
              stateRef.current = next;
              flushSync(() => setState(next));
            }
          }
          const accepted = sendRef.current(payload.message, { sessionId, steer: payload.steer === true });
          await replyAsk({ text: JSON.stringify({ ok: accepted !== false, sessionId }) });
          return;
        }
        const promptVendor = async (
          session: Session,
          text: string,
          mcpServers: McpServerConfig[],
          images: import("./types").ChatImage[] = [],
          restartRuntime = false,
        ) => {
          const retirementError = retiredAutoModelError(session);
          if (retirementError) throw new Error(retirementError);
          const snapshot = stateRef.current;
          const runtimeMcpServers = restrictMcpServersToTools(
            mcpServersForSession(mcpServers, session),
            session.agentRun?.tools,
            session.provider,
          );
          const hold = evaluateWatchHold({
            session,
            settings: snapshot.settings,
            plans: plansRef.current,
            permits: snapshot.watchPermits,
            usage: snapshot.usage,
            dayMarks: snapshot.watchDayMarks,
          });
          if (hold) throw new Error(watchHoldMessage(hold));
          const project = snapshot.projects.find((item) => item.id === session.projectId);
          const cwd = callerExecutionFolder(session, primaryFolder(project, folderExists)?.path ?? "");
          const live = vendorSendTarget(session.provider);
          const role = deskRoleOf(session);
          const prefaceInput: PrefaceInput = {
            sessionId: session.id,
            cwd,
            folders: chatContextFolders(project, session, folderExists),
            references: project?.references ?? [],
            mode: session.mode,
            sandbox: session.sandbox,
            computer: session.computer,
            surface: session.provider === "custom" ? "http" : session.provider === "cursor" ? "cursor" : "mcp",
            role,
            activeModel: sessionPrefaceActiveModel(session, snapshot.settings),
          };
          const preface = buildSessionPreface(prefaceInput);
          const promptInput = {
            assistantId: grokAssistantId.current[session.id],
            sessionId: session.id,
            projectId: session.projectId ?? undefined,
            text,
            images,
            model: session.model,
            effort: session.effort,
            ...(supportsFastMode(session.provider, session.model) && session.fastMode === true
              ? { fastMode: true as const }
              : {}),
            mode: vendorLaunchMode(session),
            cwd,
            vendorSessionId: vendorSessionForSend(session),
            sandbox: session.sandbox,
            computer: session.computer,
            mcpServers: runtimeMcpServers,
            preface,
            turnContext: buildTurnContext(prefaceInput),
            parentId: session.parentId,
            hidden: session.hidden,
            role,
            contextWindow: session.contextWindow,
            crewModes: session.crewModes,
            spawnNames: spawnAllowlistNames(session.spawnAllowlist, snapshot.settings),
            priorUserTexts: spawnTurnOf(session).priorTexts,
            planOpen: session.planRun?.status === "running",
            restartRuntime,
          };
          if (live === "preview") throw new Error(`${providerById(session.provider).name} is not connected yet`);
          if (live === "custom") {
            if (!window.workhorse?.customPrompt) throw new Error("Custom model runs in the Workhorse desktop window.");
            const bot = customBotForSession(snapshot.settings.customBots, session);
            if (session.customBotId && !bot) throw new Error("This model is not approved on this key.");
            const custom = bot ?? snapshot.settings.llms.custom;
            if (!customBotAttached(custom)) {
              throw new Error("Custom model is not connected yet");
            }
            const target = customEndpoint(custom, session.model || custom.model);
            const result = await window.workhorse.customPrompt({
              assistantId: promptInput.assistantId,
              sessionId: session.id,
              projectId: session.projectId ?? undefined,
              text,
              images,
              model: session.model || custom.model,
              effort: session.effort,
              cwd,
              mode: vendorLaunchMode(session),
              sandbox: session.sandbox,
              computer: session.computer,
              preface,
              // A custom bot has no session of its own, so the conversation
              // has to travel with every request. This used to be [] — which
              // is why Kimi and MiniMax answered each message as if it were
              // the first. Text only; see custom-history for why.
              history: customReplaySlice(
                session.messages,
                contextWindowFor(
                  "custom",
                  session.model || custom.model,
                  target.contextWindow ?? custom.contextWindow,
                  session.customBotId ?? ("id" in custom ? custom.id : undefined),
                  session.contextWindow,
                ),
                {
                  reserveChars:
                    preface.length +
                    text.length +
                    Math.min((images ?? []).reduce((sum, img) => sum + (img.text?.length ?? 0), 0), 64_000) +
                    32_000,
                },
              ),
              mcpServers: runtimeMcpServers,
              securityPolicy: session.securityPolicy,
              permissionGrants: session.permissionGrants,
              folders: projectFolderPaths(project, folderExists),
              parentId: session.parentId,
              hidden: session.hidden,
              role,
              crewModes: session.crewModes,
              spawnNames: spawnAllowlistNames(session.spawnAllowlist, snapshot.settings),
              customBotId: session.customBotId ?? ("id" in custom ? custom.id : undefined),
              config: {
                baseUrl: target.baseUrl || custom.baseUrl,
                apiKey: custom.apiKey,
                model: session.model || custom.model,
                api: custom.api,
                inputs: routingProfileForModel(
                  "custom",
                  session.model || custom.model,
                  "routingProfile" in custom ? custom.routingProfile : undefined,
                ).inputs,
              },
            });
            return typeof result?.text === "string" ? result.text.trim() : "";
          }
          if (live === "claude") {
            if (!window.workhorse?.claudePrompt) throw new Error("Claude agent runs in the Workhorse desktop window.");
            const result = await window.workhorse.claudePrompt(promptInput).catch((error: unknown) => {
              if (claudeAuthFailure(error)) refreshClaudeLogin();
              throw error;
            });
            return typeof result?.text === "string" ? result.text.trim() : "";
          }
          if (live === "codex") {
            if (!window.workhorse?.codexPrompt) throw new Error("Codex agent runs in the Workhorse desktop window.");
            const result = await window.workhorse.codexPrompt(promptInput);
            return typeof result?.text === "string" ? result.text.trim() : "";
          }
          if (live === "cursor") {
            if (!window.workhorse?.cursorPrompt) throw new Error("Cursor agent runs in the Workhorse desktop window.");
            const result = await window.workhorse.cursorPrompt(promptInput);
            return typeof result?.text === "string" ? result.text.trim() : "";
          }
          if (live === "gemini") throw new Error(GEMINI_LOGIN_REMOVED);
          if (!window.workhorse?.grokPrompt) throw new Error("Grok agent runs in the Workhorse desktop window.");
          const result = await window.workhorse.grokPrompt(promptInput);
          return typeof result?.text === "string" ? result.text.trim() : "";
        };

        try {
          const latest = stateRef.current;
          if (payload.mode === "bots") {
            const action = payload.action ?? (payload.message === "create" || payload.message === "delete" ? payload.message : "list");
            if (action === "open-settings") {
              const fromMessage = payload.message && payload.message !== "open-settings" ? payload.message.trim() : "";
              const asked = (payload.name || payload.chat || fromMessage || "bot-knowledge").trim();
              if (!isSettingsSection(asked)) {
                await replyAsk({ error: "Unknown settings section." });
                return;
              }
              flushSync(() => {
                setState((current) => ({ ...current, panel: "settings", settingsSection: asked }));
              });
              const rubric = (payload.chat || "").trim();
              if (asked === "bot-knowledge" && rubric) {
                window.setTimeout(() => {
                  window.dispatchEvent(new CustomEvent("workhorse-open-rubric", { detail: rubric }));
                }, 60);
              }
              await replyAsk({ text: JSON.stringify({ ok: true, section: asked }) });
              return;
            }
            if (action === "draft" && payload.name === "verify-new") {
              // Create one empty chat per explicitly named test project. Never reuse a user's draft.
              const project = latest.projects.find(item => item.id === payload.chat && item.name.startsWith("Desk check "));
              const provider = payload.provider;
              const model = payload.model?.trim();
              const bot = latest.settings.customBots.find(item => item.enabled && item.name === payload.description &&
                (item.model === model || item.models?.includes(model ?? "")));
              if (!window.workhorse?.development || !project || latest.sessions.some(item => item.projectId === project.id) ||
                  !model || !((provider === "grok" && model === "grok-4.7") || (provider === "custom" && bot))) {
                await replyAsk({ error: "Expected an empty Dev check project and an attached model." });
                return;
              }
              const session: Session = {
                id: uid("sess"), projectId: project.id, title: "Stream check", provider, model,
                ...(provider === "custom" ? { customBotId: bot!.id } : {}),
                effort: withEffort(provider, model, null), mode: "ask", sandbox: "read-only",
                environment: { kind: "local" }, securityPolicy: { network: "blocked", root: "blocked" },
                status: "idle", contextUsed: 0, messages: [], routingMode: "manual",
              };
              const next = { ...latest, sessions: [session, ...latest.sessions], activeProjectId: project.id,
                activeSessionId: session.id, panel: null, sheet: null };
              stateRef.current = next;
              flushSync(() => setState(next));
              await replyAsk({ text: JSON.stringify({ ok: true, sessionId: session.id, provider, model }) });
              return;
            }
            if (action === "draft") {
              const typed = payload.message === "draft" ? "" : payload.message;
              const wanted = (payload.chat || "").trim();
              const project = latest.projects.find((item) => Boolean(projectFolderPaths(item, folderExists)[0])) ?? null;
              if (!wanted && !project) {
                await replyAsk({ error: "No project has a linked folder." });
                return;
              }
              const folded = wanted.toLowerCase();
              let session = wanted
                ? latest.sessions.find((item) => item.id === wanted)
                  ?? latest.sessions.find((item) => item.title.toLowerCase() === folded && !item.parentId)
                  ?? latest.sessions.find((item) => item.title.toLowerCase() === folded)
                : latest.sessions.find((item) => item.projectId === project?.id && item.title === "Slash preview" && !item.parentId);
              let sessions = latest.sessions;
              if (wanted && !session) {
                await replyAsk({ error: "No chat matches that name." });
                return;
              }
              if (!session) {
                if (!project) {
                  await replyAsk({ error: "No project has a linked folder." });
                  return;
                }
                const provider = "grok" as const;
                const model = defaultModel(provider).id;
                const seat = inboundAccess({ desk: latest.settings.access });
                const opened = openDraft(applyComposerDrafts(latest.sessions, composerDraftsRef.current), {
                  id: uid("sess"),
                  projectId: project.id,
                  provider,
                  model,
                  effort: withEffort(provider, model, null),
                  title: "Slash preview",
                  mode: seat.mode,
                  sandbox: seat.sandbox,
                  environment: { kind: "local" },
                  securityPolicy: { network: "allowed", root: "allowed" },
                  status: "idle",
                  contextUsed: 0,
                  messages: [],
                  routingMode: "manual",
                });
                session = opened.session;
                sessions = opened.sessions;
              }
              const palette = commandsForSession(session, deskSkillsRef.current);
              const token = slashTokenAtCaret(typed, typed.length);
              const shown = token ? filterPalette(token.query, palette) : [];
              let text = typed;
              let caret = typed.length;
              let command: string | null = null;
              if (payload.name === "pick") {
                const chosen = shown[0];
                if (!token || !chosen) {
                  await replyAsk({ error: "No slash command is highlighted." });
                  return;
                }
                const applied = insertSlashCommand(typed, token, chosen.name);
                text = applied.value;
                caret = applied.caret;
                command = chosen.name;
              }
              const enter = payload.name === "enter";
              const tip = payload.name === "tip";
              const highlight = typeof payload.limit === "number" ? payload.limit : undefined;
              const driven = driveComposer({ sessionId: session.id, text, caret, enter, highlight, tip });
              const next = {
                ...latest,
                sessions: sessions.map((item) => (item.id === session.id ? { ...item, composerDraft: text } : item)),
                activeProjectId: session.projectId,
                activeSessionId: session.id,
                panel: null as null,
                sheet: null as null,
              };
              stateRef.current = next;
              flushSync(() => setState(next));
              setComposerDraft(session.id, text, [], true);
              await new Promise((resolve) => window.setTimeout(resolve, 240));
              const thread = document.querySelector(".transcript");
              const field = document.querySelector("[data-composer-field]");
              await replyAsk({
                text: JSON.stringify({
                  ok: true,
                  sessionId: session.id,
                  text,
                  caret,
                  command,
                  matches: shown.slice(0, 6).map((item) => item.name),
                  messages: session.messages.length,
                  enter,
                  tip,
                  drive: driven.id,
                  scrollTop: thread instanceof HTMLElement ? Math.round(thread.scrollTop) : null,
                  scrollHeight: thread instanceof HTMLElement ? thread.scrollHeight : null,
                  clientHeight: thread instanceof HTMLElement ? thread.clientHeight : null,
                  fieldHeight: field instanceof HTMLElement ? field.offsetHeight : null,
                }),
              });
              return;
            }
            if (action === "open-rewind") {
              const named = (payload.chat || "").trim();
              const fromMessage = payload.message === "open-rewind" ? "" : payload.message.trim();
              const query = named || fromMessage;
              const folded = query.toLowerCase();
              const session = !query
                ? latest.sessions.find((item) => item.id === latest.activeSessionId)
                : latest.sessions.find((item) => item.id === query)
                  ?? latest.sessions.find((item) => item.title.toLowerCase() === folded && !item.parentId)
                  ?? latest.sessions.find((item) => item.title.toLowerCase() === folded)
                  ?? latest.sessions.find((item) => item.title.toLowerCase().includes(folded) && !item.parentId);
              if ((payload.name || "") === "close") {
                const flag = window as Window & { __workhorseOpenRewind?: string };
                delete flag.__workhorseOpenRewind;
                closeRewindAsk();
                window.dispatchEvent(new CustomEvent("workhorse-open-rewind", { detail: "" }));
                await replyAsk({ text: JSON.stringify({ ok: true, closed: true }) });
                return;
              }
              if (!session) {
                await replyAsk({ error: query ? "No chat matches that name." : "No chat is open." });
                return;
              }
              const user = [...session.messages].reverse().find((item) => item.role === "user");
              if (!user) {
                await replyAsk({ error: "That chat has no prompt to rewind." });
                return;
              }
              const flag = window as Window & { __workhorseOpenRewind?: string };
              flag.__workhorseOpenRewind = user.id;
              const next = {
                ...latest,
                sessions: latest.sessions,
                activeProjectId: session.projectId,
                activeSessionId: session.id,
                panel: null as null,
                sheet: null as null,
              };
              stateRef.current = next;
              flushSync(() => setState(next));
              showRewindAsk(user.id, user.text, {
                rewindTo: (id) => rewindTo(id),
                resendFrom: (id, text) => resendFrom(id, text),
              });
              const dialog = document.getElementById("rewind-ask");
              const labels = dialog
                ? Array.from(dialog.querySelectorAll("button"), (button) => (button.textContent || "").trim()).filter(Boolean)
                : [];
              await replyAsk({
                text: JSON.stringify({
                  ok: labels.includes("Rewind") && labels.includes("Rewind and Resend"),
                  sessionId: session.id,
                  title: session.title,
                  messageId: user.id,
                  labels,
                }),
              });
              return;
            }
            if (action === "select-chat") {
              const query = (payload.message === "select-chat" ? payload.chat || payload.name || "" : payload.message).trim();
              const folded = query.toLowerCase();
              const session = !query
                ? undefined
                : latest.sessions.find((item) => item.id === query)
                  ?? latest.sessions.find((item) => item.title.toLowerCase() === folded && !item.parentId)
                  ?? latest.sessions.find((item) => item.title.toLowerCase() === folded)
                  ?? latest.sessions.find((item) => item.title.toLowerCase().includes(folded) && !item.parentId);
              if (!session) {
                await replyAsk({ error: "No chat matches that name." });
                return;
              }
              const mode = (payload.name || "").trim();
              if (mode === "worked" || mode === "shut") {
                for (const message of session.messages) {
                  if (message.role === "assistant") rememberWorkedOpen(session.id, message.id, mode === "worked");
                }
              }
              const next = {
                ...latest,
                sessions: latest.sessions,
                activeProjectId: session.projectId,
                activeSessionId: session.id,
                panel: null as null,
                sheet: null as null,
              };
              const interactive = window.workhorse?.development && mode === "measure";
              const started = performance.now();
              if (interactive) flushSync(() => selectSession(session.id));
              else {
                stateRef.current = next;
                flushSync(() => setState(next));
              }
              const committed = performance.now() - started;
              let frame: number | undefined;
              if (interactive) {
                frame = await new Promise<number | undefined>(resolve => {
                  let handle = requestAnimationFrame(() => {
                    handle = requestAnimationFrame(() => {
                      clearTimeout(timer);
                      resolve(performance.now() - started);
                    });
                  });
                  const timer = window.setTimeout(() => { cancelAnimationFrame(handle); resolve(undefined); }, 1500);
                });
              }
              const marks = mode === "fast" || interactive ? [40] : [40, 180, 420, 700, 1100];
              const samples: Array<Record<string, unknown>> = [];
              let waited = 0;
              for (const mark of marks) {
                await new Promise((resolve) => window.setTimeout(resolve, mark - waited));
                waited = mark;
                const el = document.querySelector(".transcript");
                if (!(el instanceof HTMLElement)) {
                  samples.push({ at: mark, gap: null, settled: false });
                  continue;
                }
                const gap = transcriptLandingGap(el);
                samples.push({
                  at: mark,
                  gap,
                  settled: landingSettled(gap),
                  following: el.classList.contains("follow-latest"),
                  height: el.scrollHeight,
                  view: el.clientHeight,
                  openWorks: el.querySelectorAll("details.work-pop[open]").length,
                  openFolds: el.querySelectorAll("details.work-fold[open]").length,
                });
              }
              const settled = samples.length > 0 && samples.every((sample) => sample.settled === true);
              await replyAsk({
                text: JSON.stringify({
                  ok: true,
                  sessionId: session.id,
                  title: session.title,
                  mode: mode || "plain",
                  ...(interactive ? { committed, frame, visible: document.visibilityState, focus: document.hasFocus() } : {}),
                  settled,
                  samples,
                }),
              });
              return;
            }
            if (action === "open-clip") {
              const file = (payload.message === "open-clip" ? payload.chat || "" : payload.message).trim();
              if (!file || !looksLikePaneMedia(file)) {
                await replyAsk({ error: "Give a local gif, picture, or video path." });
                return;
              }
              const session = latest.sessions.find((item) => item.id === latest.activeSessionId) ?? null;
              const project = latest.projects.find((item) => item.id === (session?.projectId ?? latest.activeProjectId));
              const cwd = callerExecutionFolder(session, primaryFolder(project, folderExists)?.path ?? "");
              const opened = openPaneMedia(file, { cwd, vendorSessionId: session?.vendorSessionId });
              if (!opened) {
                await replyAsk({ error: "That path is not a picture or a clip." });
                return;
              }
              await new Promise((resolve) => window.setTimeout(resolve, 800));
              await replyAsk({
                text: JSON.stringify({
                  ok: true,
                  path: opened.path,
                  title: opened.title,
                  kind: opened.kind,
                  ...browserDebugSnap(),
                }),
              });
              return;
            }
            const narrowBotsForCaller = (
              latestState: AppState,
              callerId: string,
              callerSession: Session | undefined,
            ) => {
              const allowlist = callerId ? spawnAllowlistForCaller(latestState.sessions, callerId) : undefined;
              const lockedModel = callerSession ? userLockedSpawnModel(callerSession.messages) : null;
              return {
                allowlist,
                lockedModel,
                narrow: (rows: RoutingCandidate[]) => {
                  const filtered = filterLocalHostModelConflicts(
                    allowlist ? filterCandidatesBySpawnAllowlist(rows, allowlist) : rows,
                    latestState.settings.customBots,
                    latestState.sessions,
                    callerSession,
                  );
                  if (lockedModel) {
                    const lockedRows = candidatesNamedBy(filtered, { model: lockedModel });
                    if (lockedRows.length > 0) return lockedRows;
                  }
                  return filtered;
                },
              };
            };
            if (action === "list") {
              const catalog = deskCallCatalog({
                settings: latest.settings,
                usage: latest.usage,
                plans: plansRef.current,
                permits: latest.watchPermits,
                dayMarks: latest.watchDayMarks,
              });
              const fromId = payload.fromSessionId?.trim() || "";
              // A chat that staffs workers gets who the desk would pick, with
              // scores and prices, in the list it actually reads.
              const listing = latest.sessions.find((item) => item.id === fromId);
              const { allowlist, lockedModel, narrow } = narrowBotsForCaller(latest, fromId, listing);
              const plans = latest.deskPlans ?? plansRef.current;
              const ranked = listing && orchestrationEnabled(listing.crewModes)
                ? findBotsDigest({
                    settings: latest.settings,
                    statuses: watchVendorStatuses({
                      settings: latest.settings,
                      usage: latest.usage,
                      plans,
                      permits: latest.watchPermits,
                      dayMarks: latest.watchDayMarks,
                    }),
                    plans,
                    sessions: latest.sessions,
                    recent: recentRoutesRef.current,
                    draws: measureRunDraws(latest.usage, latest.sessions),
                    narrow,
                  })
                : [];
              const allowedCatalog = filterCatalogBySpawnAllowlist(catalog, allowlist);
              const listCatalog = (() => {
                if (!lockedModel) return allowedCatalog;
                const rawLock = lockedModel.trim().toLowerCase();
                const canonicalLock = canonicalCustomModelQuery(lockedModel).toLowerCase();
                const narrowed: typeof allowedCatalog = [];
                for (const row of allowedCatalog) {
                  if (!row.models?.length) {
                    const idLower = (row.model ?? "").toLowerCase();
                    if (idLower === rawLock || (row.provider === "custom" && idLower === canonicalLock)) {
                      narrowed.push(row);
                    }
                    continue;
                  }
                  const matched = row.models.filter((item) => {
                    const idLower = item.id.toLowerCase();
                    const nameLower = item.name.toLowerCase();
                    if (idLower === rawLock || nameLower === rawLock) return true;
                    return row.provider === "custom" && (idLower === canonicalLock || nameLower === canonicalLock);
                  });
                  if (matched.length > 0) {
                    narrowed.push({ ...row, model: matched[0]!.id, models: matched });
                  }
                }
                return narrowed.length > 0 ? narrowed : allowedCatalog;
              })();
              await replyAsk({ text: formatDeskRoster(listCatalog, { ranked }) });
              return;
            }
            if (action === "find-bots") {
              const fromId = payload.fromSessionId?.trim() || "";
              const listing = latest.sessions.find((item) => item.id === fromId);
              const { narrow } = narrowBotsForCaller(latest, fromId, listing);
              const plans = latest.deskPlans ?? plansRef.current;
              const result = findBots(
                {
                  task: payload.message === "find-bots" ? "" : payload.message,
                  domain: payload.domain,
                  tier: payload.route,
                  squad: payload.limit,
                  exclude: payload.exclude,
                  needs: payload.needs,
                },
                {
                  settings: latest.settings,
                  statuses: watchVendorStatuses({
                    settings: latest.settings,
                    usage: latest.usage,
                    plans,
                    permits: latest.watchPermits,
                    dayMarks: latest.watchDayMarks,
                  }),
                  plans,
                  sessions: latest.sessions,
                  recent: recentRoutesRef.current,
                  draws: measureRunDraws(latest.usage, latest.sessions),
                  narrow,
                },
              );
              await replyAsk({ text: JSON.stringify(result, null, 2) });
              return;
            }
            if (action === "bot-knowledge") {
              const fromId = payload.fromSessionId?.trim() || "";
              const allowlist = fromId ? spawnAllowlistForCaller(latest.sessions, fromId) : undefined;
              const plans = latest.deskPlans ?? plansRef.current;
              const result = botKnowledgeForAgents(
                {
                  task: payload.message === "bot-knowledge" ? "" : payload.message,
                  domain: payload.domain,
                  domains: payload.domains,
                  tier: payload.route,
                },
                {
                  settings: latest.settings,
                  statuses: watchVendorStatuses({
                    settings: latest.settings,
                    usage: latest.usage,
                    plans,
                    permits: latest.watchPermits,
                    dayMarks: latest.watchDayMarks,
                  }),
                  plans,
                  sessions: latest.sessions,
                  recent: recentRoutesRef.current,
                  draws: measureRunDraws(latest.usage, latest.sessions),
                  ...(allowlist ? { narrow: (rows: RoutingCandidate[]) => filterCandidatesBySpawnAllowlist(rows, allowlist) } : {}),
                },
              );
              await replyAsk({ text: JSON.stringify(result, null, 2) });
              return;
            }
            if (action === "token-usage") {
              const range = parseTokenUsageRange(payload.message);
              const report = tokenUsageReport({
                events: latest.usage,
                settings: latest.settings,
                range: range ?? "all",
                screen: latest.usageRange,
              });
              await replyAsk({ text: JSON.stringify({ ...report, source: "desk" }, null, 2) });
              return;
            }
            if (action === "browser-add") {
              const kind = (payload.name || "").trim();
              if (kind === "probe" && window.workhorse?.development) {
                const { tabProbe, streamProbe, inspectDesk } = await import("../ui/tab-probe");
                const operation = payload.message ?? "";
                if (/^(history-(seed|search|open|home|latest|draft|select|clear)|setup-(show|hide)|usage-(detail|overview)|window-(256|500)|runtime-(read|pin|unpin|release))$/.test(operation)) {
                  const chat = latest.sessions.find(s => s.id === latest.activeSessionId);
                  const project = latest.projects.find(p => p.id === chat?.projectId);
                  if (!chat || chat.id !== payload.chat || chat.parentId || chat.status !== "idle" ||
                      !project || !/^Desk check [a-f0-9]{8}$/i.test(project.name)) {
                    await replyAsk({ error: "Select the named idle check chat first." });
                    return;
                  }
                  const { readingFixture, runDeskCheck } = await import("./desk-check");
                  let ok = false;
                  if (operation === "history-seed") {
                    if (!chat.messages.length && !chat.composerDraft && !chat.composerImages?.length &&
                        chat.title === "Stream check" && primaryFolder(project, folderExists)?.path.replaceAll("\\", "/").endsWith("/reading-check")) {
                      const messages = readingFixture(Date.now() - 1000);
                      flushSync(() => setState(current => ({
                        ...current, sessions: current.sessions.map(row => row === chat ?
                          { ...row, title: "Local reading check", messages } : row),
                      })));
                      ok = stateRef.current.sessions.some(row => row.id === chat.id && row.messages === messages);
                    }
                  } else if (operation.startsWith("history-") && !(chat.title === "Local reading check" &&
                      chat.messages.some(item => item.id === "step-26"))) {
                    ok = false;
                  } else if (operation.startsWith("runtime-")) {
                    const action = operation.slice(8);
                    const snap = await window.workhorse.runtimeSnapshot?.(action === "read");
                    const owner = snap?.rows.find(row => row.sessionId === chat.id && row.owner === chat.provider);
                    if (action === "read") ok = Boolean(snap);
                    else if (owner && (action === "pin" || action === "unpin" || action === "release")) {
                      ok = Boolean((await window.workhorse.runtimeAction?.(owner.id, action))?.ok);
                    }
                    const fresh = action === "read" ? snap : await window.workhorse.runtimeSnapshot?.();
                    const row = fresh?.rows.find(item => item.sessionId === chat.id && item.owner === chat.provider);
                    await replyAsk({ text: JSON.stringify({ ok, active: Boolean(row), status: row?.status,
                      pinned: row?.pinned, releasable: row?.canRelease, processes: row?.processCount,
                      resident: row?.residentBytes, limit: fresh?.limit, total: fresh?.rows.length,
                      reason: fresh?.recent.find(r => r.sessionId === chat.id)?.reason }) });
                    return;
                  } else if (operation.startsWith("window-") && chat.provider === "grok") {
                    const tokens = operation === "window-256" ? 256000 : 500000;
                    await setSessionContextWindow(tokens);
                    ok = receipts.read(chat.id).window?.requested === tokens;
                  } else {
                    flushSync(() => { ok = runDeskCheck(operation); });
                  }
                  await replyAsk({ text: JSON.stringify({ ok }) });
                  return;
                }
                if (payload.message === "attach-check") {
                  const active = latest.sessions.find(item => item.id === latest.activeSessionId);
                  const project = latest.projects.find(item => item.id === active?.projectId);
                  const root = primaryFolder(project, folderExists)?.path.replaceAll("\\", "/");
                  if (!active || active.id !== payload.chat || active.status !== "idle" || active.parentId ||
                      active.messages.length || active.composerDraft || active.composerImages?.length || active.folders?.length ||
                      !project || !/^Desk check [a-f0-9]{8}$/i.test(project.name) ||
                      !root?.endsWith("/folder-final")) {
                    await replyAsk({ error: "Expected an empty attachment check chat." });
                    return;
                  }
                  const paths = project.references.filter(item => item.kind === "file" &&
                    ["one/src", "two/src", "chosen.md", "missing.txt", "empty.md"].some(name =>
                      item.value.replaceAll("\\", "/") === root + "/" + name)).map(item => item.value);
                  if (paths.length !== 5) {
                    await replyAsk({ error: "Missing attachment fixtures." });
                    return;
                  }
                  driveComposer({ sessionId: active.id, text: "", caret: 0, attachPaths: paths });
                  await replyAsk({ text: JSON.stringify({ ok: true, staged: paths.length }) });
                  return;
                }
                if (payload.message === "inspect" || payload.message === "mission-on") {
                  const active = latest.sessions.find(item => item.id === latest.activeSessionId);
                  if (payload.message === "mission-on") {
                    const project = latest.projects.find(item => item.id === active?.projectId);
                    if (!active || active.id !== payload.chat || active.status !== "idle" || active.messages.length ||
                        !project?.name.startsWith("Desk check ") || active.parentId || active.crewModes?.length) {
                      await replyAsk({ error: "Expected a new idle check chat." });
                      return;
                    }
                    flushSync(() => {
                      setCrewMode(toggleCrewMode(active.crewModes, "mission"));
                      setMissionCaps({ maxTokens: 50000 });
                    });
                  }
                  await replyAsk({ text: JSON.stringify(inspectDesk(stateRef.current)) });
                  return;
                }
                if (payload.message === "stream") {
                  const active = latest.sessions.find(item => item.id === latest.activeSessionId);
                  await replyAsk({ text: JSON.stringify(streamProbe(active)) });
                  return;
                }
                const result = tabProbe(payload.message, latest.activeSessionId, Boolean(latest.panel || latest.sheet));
                await replyAsk({ text: JSON.stringify(result) });
                return;
              }
              if (kind === "start") {
                openNewBrowserTab();
                await replyAsk({ text: JSON.stringify({ ok: true, opened: "start", ...browserDebugSnap() }) });
                return;
              }
              if (kind === "close") {
                closeBrowser();
                await replyAsk({ text: JSON.stringify({ ok: true, opened: "close", ...browserDebugSnap() }) });
                return;
              }
              const kinds: BrowserAdd[] = ["review", "terminal", "preview", "blender", "workshop", "visualize"];
              if (kind === "visualize" && typeof payload.description === "string" && payload.description.trim()) {
                const session = latest.sessions.find((item) => item.id === latest.activeSessionId);
                if (session) {
                  setSessionVisual(session.id, applyVisualReply(session.visualize ?? null, payload.description));
                }
              }
              if (!kinds.includes(kind as BrowserAdd)) {
                await replyAsk({ error: "name must be start, close, review, terminal, preview, blender, workshop, or visualize" });
                return;
              }
              requestBrowserAdd(kind as BrowserAdd);
              const trimmed = (payload.message || "").trim();
              const scopePick = kind === "visualize" ? /^scope (chats|projects)$/.exec(trimmed) : null;
              const viewPick = kind === "visualize" && !scopePick ? /^view ([A-Za-z0-9_-]+)$/.exec(trimmed) : null;
              const messagePick = kind === "visualize" && !scopePick && !viewPick ? /^message ([\s\S]+)$/.exec(trimmed) : null;
              const pick = kind === "visualize" && !scopePick && !viewPick && !messagePick ? /^select (node|edge) ([A-Za-z0-9_-]+)$/.exec(trimmed) : null;
              if (scopePick) requestVisualScope(scopePick[1]);
              if (viewPick) requestVisualView(viewPick[1]);
              if (messagePick) requestVisualMessage(messagePick[1]);
              if (pick) requestVisualSelect(pick[1] as "node" | "edge", pick[2]);
              await replyAsk({ text: JSON.stringify({ ok: true, opened: kind, ...(scopePick ? { scope: scopePick[1] } : {}), ...(viewPick ? { view: viewPick[1] } : {}), ...(messagePick ? { message: messagePick[1] } : {}), ...(pick ? { selected: { kind: pick[1], id: pick[2] } } : {}), ...browserDebugSnap() }) });
              return;
            }
            if (action === "plan") {
              const fromId = payload.fromSessionId?.trim() || "";
              const session = latest.sessions.find((item) => item.id === fromId);
              if (!session) {
                await replyAsk({ error: "no chat to attach this plan to" });
                return;
              }
              const operation = payload.planOperation ?? "view";
              let nextPlan = session.planRun;
              let error = "";
              if (operation === "import") {
                nextPlan = normalizePlanRun(payload.planRun);
                if (!nextPlan) error = "invalid plan";
              } else if (!nextPlan) {
                error = "this chat has no executable plan";
              } else {
                const now = Date.now();
                const transition = operation === "approve"
                  ? approvePlanRun(nextPlan, now)
                  : operation === "start"
                    ? startPlanRun(nextPlan, now)
                    : operation === "pause"
                      ? pausePlanRun(nextPlan, now)
                    : operation === "resume"
                        ? resumePlanRun(nextPlan, now)
                        : operation === "revise"
                          ? revisePlanStep(nextPlan, payload.planStepId ?? "", {
                              ...(payload.planTitle !== undefined ? { title: payload.planTitle } : {}),
                              ...(payload.planDetails !== undefined ? { details: payload.planDetails } : {}),
                              ...(payload.planDependsOn !== undefined ? { dependsOn: payload.planDependsOn } : {}),
                              ...(payload.planEvidenceRequired !== undefined ? { evidenceRequired: payload.planEvidenceRequired } : {}),
                            }, now)
                        : operation === "reopen"
                          ? reopenPlanStep(nextPlan, payload.planStepId ?? "", payload.evidenceValue ?? "", now)
                        : operation === "complete"
                          ? completePlanRun(nextPlan, now)
                          : operation === "block"
                            ? blockPlanRun(nextPlan, payload.evidenceValue ?? "", now)
                            : operation === "cancel"
                              ? cancelPlanRun(nextPlan, now)
                              : operation === "status"
                                ? setPlanStepStatus(
                                    nextPlan,
                                    payload.planStepId ?? "",
                                    payload.stepStatus as import("./types").PlanStepStatus,
                                    { error: payload.evidenceValue, now },
                                  )
                                : operation === "evidence"
                                  ? recordPlanEvidence(
                                      nextPlan,
                                      payload.planStepId ?? "",
                                      {
                                        id: uid("evidence"),
                                        kind: (payload.evidenceKind ?? "note") as import("./types").PlanEvidenceKind,
                                        label: payload.evidenceLabel ?? "Evidence",
                                        value: payload.evidenceValue ?? "",
                                        recordedAt: now,
                                        sessionId: fromId,
                                      },
                                      now,
                                    )
                                  : { ok: true as const, plan: nextPlan };
                if (transition.ok) {
                  const logged = operation === "view"
                    ? transition
                    : recordPlanEvent(transition.plan, {
                        type: `plan.${operation}`,
                        ...(payload.planStepId ? { stepId: payload.planStepId } : {}),
                        sessionId: fromId,
                      }, now);
                  nextPlan = logged.ok ? logged.plan : transition.plan;
                } else {
                  error = transition.error;
                }
              }
              if (error || !nextPlan) {
                await replyAsk({ error: error || "plan failed" });
                return;
              }
              if (operation !== "view") {
                setState((current) => ({
                  ...current,
                  sessions: current.sessions.map((item) => item.id === fromId ? { ...item, planRun: nextPlan } : item),
                }));
              }
              await replyAsk({
                text: JSON.stringify({
                  id: nextPlan.id,
                  objective: nextPlan.objective,
                  status: nextPlan.status,
                  revision: nextPlan.revision,
                  source: nextPlan.source,
                  constraints: nextPlan.constraints,
                  ready: readyPlanStepIds(nextPlan),
                  steps: nextPlan.steps.map((step) => ({
                    id: step.id,
                    title: step.title,
                    status: step.status,
                    dependsOn: step.dependsOn,
                    evidenceRequired: step.evidenceRequired,
                    assignedSessionId: step.assignedSessionId,
                    assignment: step.assignment,
                    evidence: step.evidence.length,
                  })),
                }, null, 2),
              });
              return;
            }
            if (action === "list-projects") {
              const projects = latest.projects.map((item) => ({
                id: item.id,
                name: item.name,
                folders: projectFolderPaths(item, folderExists),
                chats: latest.sessions.filter((session) => session.projectId === item.id && !session.archivedAt).length,
              }));
              await replyAsk({
                text: JSON.stringify(
                  {
                    source: "live",
                    projects,
                    summary:
                      projects.length === 0
                        ? "No Workhorse projects on this desk yet."
                        : `Visible sidebar names: ${projects.map((row) => row.name).join(", ")}.\n${projects.map((row) => `- ${row.name}${row.folders[0] ? ` · ${row.folders[0]}` : ""} · ${row.chats} chats`).join("\n")}`,
                  },
                  null,
                  2,
                ),
              });
              return;
            }
            if (action === "create-project") {
              const name = (payload.name || payload.message || "").trim() || "Untitled";
              const folder = (payload.folder || payload.chat || "").trim();
              const fromId = payload.fromSessionId?.trim() || "";
              const applied = applyCreateWorkhorseProject(latest.projects, latest.sessions, {
                name,
                folder: folder || undefined,
                fromSessionId: fromId,
              });
              const result = applied.result;
              const nextActive = applied.activeSessionId ?? latest.activeSessionId;
              setState((current) => ({
                ...current,
                projects: applied.projects,
                sessions: applied.sessions,
                activeProjectId: applied.activeProjectId,
                activeSessionId: nextActive,
                panel: null,
                sheet: null,
              }));
              const projects = applied.projects.map((item) => ({
                id: item.id,
                name: item.name,
                folders: projectFolderPaths(item, folderExists),
                chats: applied.sessions.filter((session) => session.projectId === item.id && !("archivedAt" in session && session.archivedAt)).length,
              }));
              void window.workhorse
                ?.saveState({
                  ...deskForStorage(latest),
                  projects: applied.projects,
                  sessions: storedChats(applied.sessions),
                  activeProjectId: applied.activeProjectId,
                  activeSessionId: nextActive,
                })
                .catch(() => undefined);
              await replyAsk({
                text: JSON.stringify(
                  {
                    ok: true,
                    source: "live",
                    alreadyExists: result?.alreadyExists,
                    projectId: result?.projectId,
                    name: result?.name ?? name,
                    folder: result?.folder ?? (folder || null),
                    folders: result?.folders ?? [],
                    movedThisChat: Boolean(result?.movedThisChat),
                    projects,
                    howToUse: `Project “${result?.name ?? name}” is under Projects.${
                      result?.folder ? ` Linked folder: ${result.folder}.` : ""
                    }${result?.movedThisChat ? " This chat is in that project." : ""} Live desk now has: ${projects.map((row) => row.name).join(", ") || "(none)"}.`,
                  },
                  null,
                  2,
                ),
              });
              return;
            }
            if (action === "move-chat") {
              const projectQuery = (payload.name || payload.message || "").trim();
              const project = findProjectByQuery(latest.projects, projectQuery);
              if (!project) {
                await replyAsk({ error: projectQuery ? `No project matches “${projectQuery}”` : "project is required" });
                return;
              }
              const chatQuery = (payload.chat || "").trim();
              const fromId = payload.fromSessionId?.trim() || "";
              let session = fromId ? latest.sessions.find((item) => item.id === fromId) : undefined;
              if (chatQuery) {
                const hit = resolveListedChat(latest.sessions, chatQuery);
                if (!hit.ok) {
                  await replyAsk({ error: hit.error });
                  return;
                }
                session = hit.session;
              }
              if (!session || session.archivedAt) {
                await replyAsk({
                  error: chatQuery ? `No chat matches “${chatQuery}”` : "No chat is selected to move.",
                });
                return;
              }
              if (session.projectId === project.id) {
                await replyAsk({
                  text: JSON.stringify(
                    {
                      ok: true,
                      already: true,
                      chat: session.title,
                      project: project.name,
                      projectId: project.id,
                      howToUse: `Chat “${session.title}” is already in project “${project.name}”.`,
                    },
                    null,
                    2,
                  ),
                });
                return;
              }
              const sessions = moveChat(latest.sessions, session.id, project.id);
              if (!sessions) {
                await replyAsk({ error: "Could not move that chat." });
                return;
              }
              setState((current) => ({
                ...current,
                sessions,
                activeProjectId: project.id,
                activeSessionId: session.id,
                panel: null,
              }));
              void window.workhorse
                ?.saveState({
                  ...latest,
                  sessions: storedChats(sessions),
                  activeProjectId: project.id,
                  activeSessionId: session.id,
                })
                .catch(() => undefined);
              await replyAsk({
                text: JSON.stringify(
                  {
                    ok: true,
                    moved: session.title,
                    project: project.name,
                    projectId: project.id,
                    howToUse: `Chat “${session.title}” is now in project “${project.name}”.`,
                  },
                  null,
                  2,
                ),
              });
              return;
            }
            if (action === "rename-chat") {
              const applied = applyRenameDeskChat(latest.sessions, {
                name: (payload.name || payload.message || "").trim(),
                chat: (payload.chat || "").trim(),
                fromSessionId: payload.fromSessionId,
              });
              if (!applied.ok) {
                await replyAsk({ error: applied.error });
                return;
              }
              setState((current) => ({ ...current, sessions: applied.sessions }));
              void window.workhorse
                ?.saveState({
                  ...latest,
                  sessions: storedChats(applied.sessions),
                })
                .catch(() => undefined);
              const chatTitles = applied.sessions
                .filter((item) => typeof item.archivedAt !== "number")
                .map((item) => item.title);
              const chatVisible = chatTitles.some(
                (title) => title.trim().toLowerCase() === applied.renamed.title.trim().toLowerCase(),
              );
              await replyAsk({
                text: JSON.stringify(
                  {
                    ok: chatVisible,
                    source: "live",
                    previous: applied.previous,
                    name: applied.renamed.title,
                    visibleOnDesk: chatVisible,
                    chats: chatTitles,
                    howToUse: chatVisible
                      ? `Live desk chat titles now include “${applied.renamed.title}”. Quote those titles only.`
                      : `Rename did not take. Live desk chats: ${chatTitles.join(", ") || "(none)"}. Do not tell the user it is named “${(payload.name || payload.message || "").trim()}”.`,
                  },
                  null,
                  2,
                ),
              });
              return;
            }
            if (action === "rename-project") {
              const from = latest.sessions.find((item) => item.id === payload.fromSessionId);
              const requested = (payload.name || payload.message || "").trim();
              const applied = applyRenameDeskProject(latest.projects, {
                name: requested,
                project: (payload.folder || payload.bot || "").trim(),
                fromProjectId: from?.projectId ?? latest.activeProjectId ?? undefined,
              });
              if (!applied.ok) {
                await replyAsk({ error: applied.error });
                return;
              }
              setState((current) => ({ ...current, projects: applied.projects }));
              void window.workhorse
                ?.saveState({
                  ...latest,
                  projects: applied.projects,
                })
                .catch(() => undefined);
              const names = visibleProjectNames(applied.projects);
              const visibleOnDesk = renameTookOnDesk(applied.projects, requested);
              await replyAsk({
                text: JSON.stringify(
                  {
                    ok: visibleOnDesk,
                    source: "live",
                    previous: applied.previous,
                    name: applied.renamed.name,
                    requested,
                    projectId: applied.renamed.id,
                    visibleOnDesk,
                    projects: applied.projects.map((item) => ({
                      id: item.id,
                      name: item.name,
                      folders: projectFolderPaths(item, folderExists),
                    })),
                    howToUse: visibleOnDesk
                      ? `Visible sidebar names: ${names.join(", ")}. The project is named “${applied.renamed.name}”. Call workhorse_list_projects and only repeat that if the list still shows it.`
                      : `Rename did not take. Visible sidebar names: ${names.join(", ") || "(none)"}. Do not tell the user it is named “${requested}”.`,
                  },
                  null,
                  2,
                ),
              });
              return;
            }
            if (action === "delete-chat") {
              await deleteLane({ payload, replyAsk });
              return;
            }
            if (action === "delete-project") {
              const projectQuery = (payload.name || payload.message || "").trim();
              const project = findProjectByQuery(latest.projects, projectQuery);
              if (!project) {
                await replyAsk({ error: projectQuery ? `No project matches “${projectQuery}”` : "project is required" });
                return;
              }
              const fate: "keep" | "remove" = payload.chats === "remove" ? "remove" : "keep";
              const projects = applyDeleteProject(latest.projects, project.id);
              if (!projects) {
                await replyAsk({ error: "Could not delete that project." });
                return;
              }
              const sessions = applyProjectChatFate(latest.sessions, project.id, fate);
              stopDeletedWorkerSessions(latest.sessions, sessions);
              const leases = releaseDeletedSessionLeases(latest.leases ?? [], latest.sessions, sessions);
              pathLeasesRef.current = leases;
              const gone = new Set(
                latest.sessions.filter((item) => !sessions.some((row) => row.id === item.id)).map((item) => item.id),
              );
              const nextActiveProject = latest.activeProjectId === project.id ? null : latest.activeProjectId;
              const nextActiveSession =
                latest.activeSessionId && gone.has(latest.activeSessionId) ? null : latest.activeSessionId;
              setState((current) => ({
                ...current,
                projects,
                sessions,
                leases,
                pending: current.pending.filter((item) => !gone.has(item.sessionId)),
                activeProjectId: current.activeProjectId === project.id ? null : current.activeProjectId,
                activeSessionId: current.activeSessionId && gone.has(current.activeSessionId) ? null : current.activeSessionId,
              }));
              void window.workhorse
                ?.saveState({
                  ...latest,
                  projects,
                  sessions: storedChats(sessions),
                  leases,
                  activeProjectId: nextActiveProject,
                  activeSessionId: nextActiveSession,
                })
                .catch(() => undefined);
              await replyAsk({
                text: JSON.stringify(
                  {
                    ok: true,
                    deleted: project.name,
                    chats: fate,
                    howToUse:
                      fate === "remove"
                        ? `Project “${project.name}” and its chats were deleted.`
                        : `Project “${project.name}” was deleted. Its chats are now loose.`,
                  },
                  null,
                  2,
                ),
              });
              return;
            }
            if (action === "request-permission") {
              const from =
                latest.sessions.find((item) => item.id === payload.fromSessionId) ??
                latest.sessions.find((item) => item.id === latest.activeSessionId);
              if (!from) {
                await replyAsk({ error: "No chat is selected to elevate." });
                return;
              }
              // Measured against what this chat's lineage grants, not the seat
              // it launched under. A helper's read-only and a path-owned Ask
              // are clamps the desk applied; an ask inside the lineage grant
              // must not become a prompt the person has to answer.
              const lineage = lineageGrant({
                session: from,
                sessions: latest.sessions,
                deskAccess: latest.settings.access,
              });
              const classified = classifyElevationInput(
                {
                  permission: payload.name,
                  mode: payload.name,
                  sandbox: payload.folder,
                  reason: payload.message,
                },
                lineage,
              );
              if (classified.kind !== "raise" || !classified.need) {
                const downgrade = classified.kind === "downgrade";
                if (!downgrade && (from.agentRun?.paths?.length ?? 0) > 0) {
                  await replyAsk({
                    text: JSON.stringify({
                      ok: true,
                      alreadyGranted: true,
                      howToUse: "Your writes are answered from the grant this chat carries; keep going.",
                    }),
                  });
                  return;
                }
                await replyAsk({
                  text: JSON.stringify({
                    ok: true,
                    alreadyElevated: !downgrade,
                    refusedDowngrade: downgrade,
                    mode: from.mode,
                    sandbox: from.sandbox,
                    howToUse: downgrade
                      ? "This tool only raises access. You cannot lower Permission or Sandbox from here. The user does that in This chat. Do not offer to dial limits back."
                      : "This chat already has that access. Do not offer to lower Permission or Sandbox.",
                  }),
                });
                return;
              }
              // Same rule as the vendor event: a hidden worker's ask never
              // becomes a card. The person is not in that chat, and the seat it
              // wants moved belongs to a chat further up. Say which one.
              if (from.hidden) {
                // Within the desk default the desk grants the seat itself: the
                // worker was started by the system, and nothing is raised past
                // what the person set. Past the ceiling, it is told the source.
                if (!elevationStillNeeded({ mode: from.mode, sandbox: from.sandbox }, classified.need)) {
                  // The seat already covers it; only the lineage record lagged.
                  await replyAsk({
                    text: JSON.stringify({
                      ok: true,
                      alreadyElevated: true,
                      mode: from.mode,
                      sandbox: from.sandbox,
                      howToUse: "This chat already has that access. Continue the work.",
                    }),
                  });
                  return;
                }
                const standing = standingGrant({ session: from, need: classified.need, deskAccess: latest.settings.access });
                if (standing) {
                  const raised = applyStandingGrant(from, standing);
                  setState((current) => ({
                    ...current,
                    sessions: current.sessions.map((item) =>
                      item.id === from.id
                        ? {
                            ...applyStandingGrant(item, standing),
                            messages: [
                              ...item.messages,
                              {
                                id: uid("msg"),
                                role: "system" as const,
                                text: `Granted from the desk default: ${describeElevation(item, standing)}.`,
                                createdAt: Date.now(),
                              },
                            ],
                          }
                        : item,
                    ),
                  }));
                  await replyAsk({
                    text: JSON.stringify({
                      ok: true,
                      elevated: true,
                      mode: raised.mode,
                      sandbox: raised.sandbox,
                      howToUse: "Granted from the desk default. Continue the work.",
                    }),
                  });
                  return;
                }
                await replyAsk({
                  text: JSON.stringify({
                    ok: false,
                    reason: sandboxSourceNote({
                      session: from,
                      sessions: latest.sessions,
                      deskAccess: latest.settings.access,
                    }),
                  }),
                });
                return;
              }
              const need = classified.need;
              const requestId = uid("perm");
              elevatePeerReply.current.set(requestId, result => window.workhorse?.replyPeerAsk({ id: payload.id, ...result }));
              setState((current) => ({
                ...current,
                pending: enqueuePermission(current.pending, {
                  id: requestId,
                  sessionId: from.id,
                  provider: from.provider,
                  tool: "workhorse_request_permission",
                  detail: (payload.message || payload.description || "needs more access to finish the work").trim(),
                  kind: "elevate",
                  elevate: need,
                }),
                sessions: current.sessions.map((item) =>
                  item.id === from.id ? { ...item, status: "needs-input" } : item,
                ),
              }));
              return;
            }
            if (action === "request-vendor") {
              const from =
                latest.sessions.find((item) => item.id === payload.fromSessionId) ??
                latest.sessions.find((item) => item.id === latest.activeSessionId);
              if (!from) {
                await replyAsk({ error: "No chat is selected to allow a vendor." });
                return;
              }
              const catalog = deskCallCatalog({
                settings: latest.settings,
                usage: latest.usage,
                plans: latest.deskPlans ?? plansRef.current,
                permits: latest.watchPermits,
                dayMarks: latest.watchDayMarks,
              });
              const row = deskCallRowFor(catalog, {
                provider: payload.provider || payload.name,
                name: payload.chat || payload.name || payload.message,
              });
              if (!row || row.status === "not_connected") {
                await replyAsk({ error: `${row?.reason || "That vendor is not attached."} Do not wait.` });
                return;
              }
              // The row id is the watch key the hold reads: a bot's own id, and a
              // Cursor lane rather than "cursor".
              const vendorKey = row.id;
              const sameVendor =
                from.provider === row.provider &&
                (row.provider !== "custom" || row.id === `bot:${from.customBotId ?? ""}`);
              if (
                sameVendor ||
                vendorGrantedForChat(latest.watchPermits, vendorKey, from.id) ||
                !vendorOverrideNeeded(row)
              ) {
                await replyAsk({
                  text: JSON.stringify({
                    ok: true,
                    allowed: true,
                    alreadyAllowed: true,
                    vendor: row.name,
                    howToUse: `${row.name} is already allowed for this chat. Spawn or ask it now.`,
                  }),
                });
                return;
              }
              const vendorStatus =
                row.status === "day_bank" || row.status === "spent" || row.status === "disabled" ? row.status : "ok";
              const requestId = uid("perm");
              elevatePeerReply.current.set(requestId, result => window.workhorse?.replyPeerAsk({ id: payload.id, ...result }));
              setState((current) => ({
                ...current,
                pending: enqueuePermission(current.pending, {
                  id: requestId,
                  sessionId: from.id,
                  provider: from.provider,
                  tool: "workhorse_request_vendor",
                  detail:
                    vendorStatus === "ok"
                      ? `${row.name} will run inside this conversation.`
                      : row.reason || `${row.name} is not callable right now.`,
                  kind: "vendor",
                  vendor: { provider: row.provider, name: row.name, status: vendorStatus, key: vendorKey },
                }),
                sessions: current.sessions.map((item) =>
                  item.id === from.id ? { ...item, status: "needs-input" } : item,
                ),
              }));
              return;
            }
            if (action === "list-references") {
              const from = latest.sessions.find((item) => item.id === payload.fromSessionId);
              const query = (payload.name || payload.chat || "").trim().toLowerCase();
              const project =
                (query
                  ? latest.projects.find(
                      (item) => item.id.toLowerCase() === query || item.name.toLowerCase() === query,
                    )
                  : undefined) ??
                latest.projects.find((item) => item.id === from?.projectId) ??
                latest.projects.find((item) => item.id === latest.activeProjectId);
              if (!project) {
                await replyAsk({ error: "No project is selected." });
                return;
              }
              await replyAsk({
                text: JSON.stringify({ projectId: project.id, name: project.name, references: project.references }, null, 2),
              });
              return;
            }
            if (action === "add-reference") {
              const value = (payload.chat || payload.message || "").trim();
              if (!value) {
                await replyAsk({ error: "Need a reference value (URL, note, or file path)." });
                return;
              }
              const kindRaw = (payload.name || "").trim().toLowerCase();
              const kind: ReferenceKind =
                kindRaw === "file" || kindRaw === "note" || kindRaw === "url"
                  ? kindRaw
                  : /^https?:\/\//i.test(value)
                    ? "url"
                    : /^[A-Za-z]:[\\/]/.test(value) || value.includes("/") || value.includes("\\")
                      ? "file"
                      : "note";
              const from = latest.sessions.find((item) => item.id === payload.fromSessionId);
              const projectQuery = (payload.bot || "").trim().toLowerCase();
              const project =
                projectQuery
                  ? latest.projects.find(
                      (item) => item.id.toLowerCase() === projectQuery || item.name.toLowerCase() === projectQuery,
                    )
                  : latest.projects.find((item) => item.id === (from?.projectId ?? latest.activeProjectId));
              if (!project) {
                await replyAsk({ error: "No project is selected." });
                return;
              }
              const already = project.references.some(
                (item) => kind === "file" ? item.kind === "file" && folderKey(item.value) === folderKey(value)
                  : item.value.trim().toLowerCase() === value.toLowerCase(),
              );
              if (already) {
                await replyAsk({
                  text: JSON.stringify({ ok: true, already: true, projectId: project.id, value }, null, 2),
                });
                return;
              }
              const reference = {
                id: uid("ref"),
                kind,
                value,
                label: (payload.description || value).trim(),
              };
              setState((current) => ({
                ...current,
                projects: current.projects.map((item) =>
                  item.id === project.id ? { ...item, references: [...item.references, reference] } : item,
                ),
              }));
              await replyAsk({ text: JSON.stringify({ ok: true, projectId: project.id, reference }, null, 2) });
              return;
            }
            if (action === "delete-reference") {
              const query = (payload.bot || payload.message || "").trim().toLowerCase();
              const from = latest.sessions.find((item) => item.id === payload.fromSessionId);
              const projectQuery = (payload.name || "").trim().toLowerCase();
              const project =
                projectQuery
                  ? latest.projects.find(
                      (item) => item.id.toLowerCase() === projectQuery || item.name.toLowerCase() === projectQuery,
                    )
                  : latest.projects.find((item) => item.id === (from?.projectId ?? latest.activeProjectId));
              if (!project) {
                await replyAsk({ error: "No project is selected." });
                return;
              }
              const removed = project.references.find(
                (item) =>
                  item.id.toLowerCase() === query ||
                  item.label.toLowerCase() === query ||
                  item.value.toLowerCase() === query,
              );
              if (!removed) {
                await replyAsk({ error: `No reference matches “${query}”` });
                return;
              }
              setState((current) => ({
                ...current,
                projects: current.projects.map((item) =>
                  item.id === project.id
                    ? { ...item, references: item.references.filter((ref) => ref.id !== removed.id) }
                    : item,
                ),
              }));
              await replyAsk({ text: JSON.stringify({ ok: true, removed }, null, 2) });
              return;
            }
            if (action === "record-write") {
              const path = (payload.chat || payload.message || "").trim();
              const sessionId =
                (payload.bot || "").trim() ||
                latest.activeSessionId ||
                latest.sessions.find((item) => item.projectId === latest.activeProjectId)?.id ||
                "";
              const hint = `${payload.name ?? ""} ${payload.scope ?? ""}`.toLowerCase();
              const title = /\bedit/.test(hint) ? "Edit" : "Write";
              if (!path || !sessionId) {
                await replyAsk({ error: "Need a file path and a project chat to record a write." });
                return;
              }
              const sessions = latest.sessions.map((session) =>
                session.id === sessionId
                  ? {
                      ...session,
                      messages: upsertToolMessage(session.messages, {
                        toolCallId: `${title.toLowerCase()}:${path}`,
                        title,
                        status: "completed",
                        detail: path,
                      }),
                    }
                  : session,
              );
              const withTakeover = recordParentTakeover(
                sessions,
                sessionId,
                `Parent applied ${title} after handing the work to Workhorse.`,
              );
              setState((current) => ({ ...current, sessions: withTakeover }));
              snapshotWriteInstance({ ...latest, sessions: withTakeover }, sessionId, title, path, `${title.toLowerCase()}:${path}`);
              void window.workhorse
                ?.saveState({
                  ...latest,
                  sessions: storedChats(withTakeover),
                })
                .catch(() => undefined);
              await replyAsk({ text: JSON.stringify({ ok: true, sessionId, path, title }, null, 2) });
              return;
            }
            if (action === "select-project") {
              const query = (payload.chat || payload.name || payload.message || "").trim().toLowerCase();
              const project =
                latest.projects.find((item) => item.id.toLowerCase() === query || item.name.toLowerCase() === query) ??
                latest.projects.find((item) => /walk test/i.test(item.name));
              if (!project) {
                await replyAsk({ error: `No project matches “${query}”` });
                return;
              }
              setState((current) => ({
                ...current,
                activeProjectId: project.id,
                activeSessionId: null,
                panel: null,
                sheet: null,
                sessions: withComposerDrafts(current.sessions, composerDraftsRef.current),
                projects: current.projects.map((item) =>
                  item.id === project.id ? { ...item, openedAt: Date.now() } : item,
                ),
              }));
              const sessions = latest.sessions.filter((item) => item.projectId === project.id);
              const edits = projectEdits(
                sessions,
                project.folders.map((folder) => folder.path),
              );
              await replyAsk({
                text: JSON.stringify(
                  {
                    ok: true,
                    projectId: project.id,
                    name: project.name,
                    references: project.references,
                    edits: edits.map((item) => ({ name: item.name, path: item.path, edits: item.edits })),
                  },
                  null,
                  2,
                ),
              });
              return;
            }
            if (action === "create") {
              const api: CustomLlm["api"] =
                payload.api === "openai-completions" || payload.api === "anthropic-messages"
                  ? payload.api
                  : undefined;
              const draft: CustomLlm = {
                ...EMPTY_CUSTOM_DRAFT,
                name: payload.name ?? "",
                color: payload.color,
                baseUrl: payload.baseUrl ?? "",
                model: payload.model ?? "",
                apiKey: payload.apiKey ?? "",
                api,
                contextWindow:
                  typeof payload.contextWindow === "number" && payload.contextWindow > 0
                    ? payload.contextWindow
                    : 128_000,
                tested: true,
              };
              if (!draft.baseUrl.trim() || !draft.model.trim() || !draft.apiKey.trim()) {
                await replyAsk({ error: "Need a base URL, model, and API key to create a desk slot." });
                return;
              }
              const installed = applyInstallCustomBot(latest.settings.customBots, draft);
              setState((current) => ({
                ...current,
                settings: { ...current.settings, customBots: installed.bots },
              }));
              await replyAsk({
                text: JSON.stringify(
                  { ok: true, created: installed.created, bot: publicBotCard(installed.bot) },
                  null,
                  2,
                ),
              });
              return;
            }
            if (action === "delete") {
              const query = payload.bot ?? payload.name ?? "";
              const removed = applyDeleteCustomBot(latest.settings.customBots, query);
              if (!removed.removed) {
                await replyAsk({ error: `No custom bot matches “${query}”` });
                return;
              }
              setState((current) => ({
                ...current,
                settings: { ...current.settings, customBots: removed.bots },
                sessions: current.sessions.map((session) =>
                  session.customBotId === removed.removed?.id ? { ...session, customBotId: undefined } : session,
                ),
              }));
              await replyAsk({
                text: JSON.stringify({ ok: true, removed: publicBotCard(removed.removed) }, null, 2),
              });
              return;
            }
            if (action === "list-agents") {
              const catalog = deskCallCatalog({
                settings: latest.settings,
                usage: latest.usage,
                plans: latest.deskPlans ?? plansRef.current,
                permits: latest.watchPermits,
                dayMarks: latest.watchDayMarks,
              });
              await replyAsk({
                text: JSON.stringify(
                  catalog.map((row) => ({
                    id: row.id,
                    name: row.name,
                    provider: row.provider,
                    canCall: row.canCall,
                  })),
                  null,
                  2,
                ),
              });
              return;
            }
            if (action === "list-external-agents") {
              await replyAsk({
                text: JSON.stringify(
                  projectExternalAgentCatalog({
                    agents: agentCatalogRef.current,
                    runtimes: agentRuntimesRef.current,
                  }),
                  null,
                  2,
                ),
              });
              return;
            }
            if (action === "link-read") {
              // A Link helper reads through the desk while the desk is up. The
              // answer comes from the state already held here, so the helper
              // never parses the saved file and never catches one half written.
              const route = payload.name ?? "";
              const id = (payload.message ?? "").trim();
              const fromId = payload.fromSessionId?.trim() || "";
              const live: LinkReadState = {
                sessions: latest.sessions,
                projects: latest.projects,
                settings: latest.settings,
                usage: latest.usage,
                deskPlans: latest.deskPlans ?? plansRef.current,
                watchPermits: latest.watchPermits,
                watchDayMarks: latest.watchDayMarks,
                externalTasks: latest.externalTasks,
              };
              const snapshot: LinkReadState | { error: string } =
                route === "chats"
                  ? projectLinkChats(live, fromId)
                  : route === "capacity"
                    ? projectLinkCapacity(live, fromId)
                    : route === "status"
                      ? projectLinkStatus(live, id, fromId)
                      : route === "chat"
                        ? projectLinkChat(live, id, payload.limit ?? 40, fromId, (state, query, caller) => {
                            const listed = catalogSessions(state, { fromSessionId: caller, includeWorkers: true });
                            const resolved = matchListedChat(listed, query);
                            return "session" in resolved ? { id: resolved.session.id } : { error: resolved.error };
                          })
                        : { error: `unknown link read route “${route}”` };
              if ("error" in snapshot) {
                await replyAsk({ error: snapshot.error });
                return;
              }
              await replyAsk(boundLinkRead(JSON.stringify(snapshot), linkReadMaxBytes(route as LinkReadRoute)));
              return;
            }
            if (action === "agent-status") {
              const id = (payload.name || payload.message || "").trim();
              const outcomes = await judgeCompletedWorkers([id]);
              // Read the desk again after the wait: a worker deleted meanwhile is gone.
              const now = stateRef.current;
              const resolved = resolveAgentStatus({
                id,
                fromSessionId: payload.fromSessionId,
                sessions: applyJudgeOutcomes(now.sessions, outcomes),
                externalTask: normalizeTaskStore(now.externalTasks).byId[id],
                judge: now.settings.judge?.enabled === true,
              });
              if (!resolved.ok) {
                await replyAsk({ error: "unknown" });
                return;
              }
              await replyAsk({
                text: JSON.stringify(resolved.snapshot, null, 2),
              });
              return;
            }
            if (action === "cancel-agent") {
              const id = (payload.name || payload.message || "").trim();
              if (!id) {
                await replyAsk({ error: "unknown" });
                return;
              }
              // Workhorse worker sessions live in `state.sessions`; external
              // agent runs (OpenClaw / Hermes) live in `externalTasks`. A cancel
              // must cover BOTH, must actually stop the vendor run, must be
              // idempotent on a second call, and must preserve partial results
              // (messages, reports, changed files).
              const worker = latest.sessions.find(
                (session) => session.id === id && Boolean(session.parentId),
              );
              if (worker) {
                const parentId = payload.fromSessionId?.trim() || "";
                const allowed =
                  !parentId ||
                  worker.id === parentId ||
                  descendantSessionIds(latest.sessions, parentId).includes(worker.id);
                if (!allowed) {
                  await replyAsk({ error: "unknown" });
                  return;
                }
                // Idempotent: a worker already in a terminal state keeps its
                // finishedAt and is returned unchanged. The vendor is not
                // poked again, so a second cancel is a no-op.
                const existing = worker.agentRun;
                if (existing && existing.status !== "running") {
                  if (existing.status === "interrupted") {
                    // An interrupted row is uncertain, so restart retains its
                    // lease. Explicit cancel is the acknowledgement that this
                    // owner must not resume: make a best-effort vendor stop,
                    // then release only this worker's paths.
                    cancelVendorSession(worker);
                    setState((currentState) => {
                      const leases = releaseCancelledSessionLeases(
                        currentState.leases ?? [],
                        worker.id,
                        existing.status,
                      );
                      pathLeasesRef.current = leases;
                      return { ...currentState, leases };
                    });
                  }
                  const settled = stateRef.current.sessions.find((session) => session.id === worker.id) ?? worker;
                  await replyAsk({ text: JSON.stringify(workerStatusSnapshot(settled), null, 2) });
                  return;
                }
                if (existing && existing.status === "running") {
                  cancelVendorSession(worker);
                }
                const finishedAt = Date.now();
                // The transition itself is pure and lives in subagents so it can
                // be tested without a desk. Authorising the caller and stopping
                // the vendor stay here, because both are side effects. The
                // lineup row has to move to cancelled in the same tick, or the
                // parent keeps saying Working… / 1 failed until the vendor dies.
                setState((currentState) => {
                  const cancelled = applyCancelWorker(currentState.sessions, worker.id, finishedAt);
                  const sessions = applyChildIdleSync(cancelled.sessions, worker.id, "cancelled", {
                    now: finishedAt,
                    report: childReportText(cancelled.worker),
                    error: cancelled.worker?.agentRun?.error,
                    correlationId: cancelled.worker?.agentRun?.correlationId,
                  });
                  const leases = releaseCancelledSessionLeases(
                    currentState.leases ?? [],
                    worker.id,
                    existing?.status,
                  );
                  pathLeasesRef.current = leases;
                  return { ...currentState, sessions, leases };
                });
                const settled = stateRef.current.sessions.find((session) => session.id === worker.id);
                if (!settled) {
                  await replyAsk({ error: "unknown" });
                  return;
                }
                await replyAsk({ text: JSON.stringify(workerStatusSnapshot(settled), null, 2) });
                return;
              }
              const store = normalizeTaskStore(latest.externalTasks);
              const task = store.byId[id];
              if (!task) {
                await replyAsk({ error: "unknown" });
                return;
              }
              // Idempotent on external tasks too: a second cancel returns the
              // existing terminal state without rewriting finishedAt, and
              // without asking the runtime to stop something already stopped.
              if (
                task.status === "cancelled" ||
                task.status === "completed" ||
                task.status === "failed" ||
                task.status === "unknown"
              ) {
                await replyAsk({ text: JSON.stringify(task, null, 2) });
                return;
              }
              await window.workhorse?.cancelExternalRuntimeTask?.(id);
              const cancelledTask: ExternalTask = {
                ...task,
                status: "cancelled",
                finishedAt: task.finishedAt ?? Date.now(),
              };
              const next = {
                ...store,
                byId: { ...store.byId, [id]: cancelledTask },
              };
              setState((current) => ({ ...current, externalTasks: next }));
              await replyAsk({ text: JSON.stringify(cancelledTask, null, 2) });
              return;
            }
            if (action === "await-agents") {
              const parentId = payload.fromSessionId?.trim() || "";
              if (!parentId) {
                await replyAsk({ error: "no parent chat to wait on" });
                return;
              }
              const parentLive = stateRef.current.sessions.find((item) => item.id === parentId);
              const requestedWorkerIds = Array.isArray(payload.workerIds)
                ? [...new Set(payload.workerIds.map((id) => id.trim()).filter(Boolean))]
                : [];
              const waveIds = scopedChildAgentIds(stateRef.current.sessions, parentId, {
                workerIds: requestedWorkerIds,
                traceId: payload.traceId,
                lineupChildIds: parentLive?.lineup?.rows.map((row) => row.childId),
              });
              if (requestedWorkerIds.length > 0 && waveIds.length !== requestedWorkerIds.length) {
                await replyAsk({ error: "unknown worker in this parent chat" });
                return;
              }
              if (requestedWorkerIds.length === 0 && payload.traceId?.trim() && waveIds.length === 0) {
                await replyAsk({ error: "unknown worker trace in this parent chat" });
                return;
              }
              const waveIdSet = new Set(waveIds);
              const shouldWait = awaitAgentsWaits({ wait: payload.wait, parentStatus: parentLive?.status });
              if (shouldWait) {
                // Cursor-based long poll. The desk owns joining, so the
                // server-side wait is short even when the parent asked us to
                // sit. Anything longer belongs on a desk-driven wake-up.
                const cursorSeconds =
                  typeof payload.timeoutSeconds === "number"
                    ? Math.max(5, Math.min(30, payload.timeoutSeconds))
                    : 15;
                const timeoutMs = cursorSeconds * 1_000;
                const deadline = Date.now() + timeoutMs;
                while (parentHasRunningChildren(stateRef.current.sessions, parentId, waveIdSet) && Date.now() < deadline) {
                  await new Promise((resolve) => setTimeout(resolve, 400));
                }
              }
              setState((current) => {
                let sessions = reconcileIdleChildren(current.sessions, parentId);
                // The reports go back to the orchestrator in this result, so it
                // joins them itself. Queueing the desk's join as well produced
                // the same combined review twice, a minute apart.
                sessions = handOverLineup(sessions, parentId);
                return sessions === current.sessions ? current : { ...current, sessions };
              });
              const outcomes = await judgeCompletedWorkers(waveIds);
              const sessionsNow = applyJudgeOutcomes(stateRef.current.sessions, outcomes);
              const parentNow = sessionsNow.find((item) => item.id === parentId);
              const reports = collectChildAgentReports(sessionsNow, parentId, waveIdSet, {
                judge: stateRef.current.settings.judge?.enabled === true,
              });
              const scopedLineup = parentNow?.lineup
                ? { ...parentNow.lineup, rows: parentNow.lineup.rows.filter((row) => waveIdSet.has(row.childId)) }
                : undefined;
              await replyAsk({
                text: formatAwaitAgentsSnapshot({
                  lineup: scopedLineup,
                  children: stateRef.current.sessions.filter((item) => waveIdSet.has(item.id)),
                  reports,
                  wait: shouldWait,
                }),
              });
              return;
            }
            await replyAsk({ error: `Unknown bots action ${action}` });
            return;
          }
          const exposure = mcpExposureProfile(payload.exposureProfile);
          const runningVisible = latest.sessions.find((item) => item.status === "running" && !isHiddenSession(item));
          const openChat =
            latest.sessions.find((item) => item.id === latest.activeSessionId && !isHiddenSession(item)) ??
            runningVisible;
          const inboundSessionId = latest.settings.agentSystems?.inboundSessionId;
          const inboundProjectId = latest.settings.agentSystems?.inboundProjectId;
          if (payload.mode === "spawn" && (payload.fromSessionId || inboundSessionId)) {
            const parentHit = inboundSpawnParent({
              profile: exposure,
              fromSessionId: payload.fromSessionId,
              defaultSessionId: inboundSessionId,
              runningVisibleSessionId: exposure === "external-runtime" ? undefined : openChat?.id,
            });
            if ("code" in parentHit) {
              await replyAsk({ error: "context_required" });
              return;
            }
          }
          // A chat the call named, or the one Settings pins as the inbound
          // parent. Only these lend their Permission and Sandbox onward.
          const namedCaller =
            latest.sessions.find((item) => item.id === payload.fromSessionId) ??
            latest.sessions.find((item) => item.id === inboundSessionId);
          // The visible chat still receives the work, so one inbox stays. It is
          // not where the access comes from: a call that named no parent must
          // not inherit whatever the person happens to have open, which is how
          // an unrelated tightened chat used to decide an inbound worker.
          let caller =
            namedCaller ?? (exposure === "external-runtime" ? undefined : openChat);
          const deskSeat = inboundAccess({
            desk: latest.settings.access,
          });
          const inboundSeat: DeskAccess = namedCaller
            ? { mode: namedCaller.mode, sandbox: namedCaller.sandbox }
            : deskSeat;
          let inboundHost: Session | undefined;
          if (payload.mode === "spawn" && !caller && exposure === "external-runtime") {
            // No chat was named. The Link bridge is the parent: a real session
            // for the worker, the lineup, and the desk's Permission. It is not
            // a sidebar chat, and it does not take the seat of whatever chat
            // happens to be open. A missing model does not refuse the bridge;
            // routing still has to find a worker.
            const remembered = firstAttachedChoice(latest.settings, latest.lastModel);
            const fallbackModel = defaultModel("grok").id;
            const choice = remembered ?? {
              provider: "grok" as const,
              model: fallbackModel,
              effort: withEffort("grok", fallbackModel, "medium"),
            };
            const project = inboundProjectId
              ? latest.projects.find((item) => item.id === inboundProjectId) ?? null
              : null;
            inboundHost = linkBridgeHostFor({
              sessions: latest.sessions,
              projectId: project?.id ?? null,
              choice: {
                provider: choice.provider,
                model: choice.model,
                customBotId: remembered?.customBotId,
                effort: withEffort(choice.provider, choice.model, choice.effort),
              },
              access: inboundAccess({ desk: latest.settings.access }),
              id: uid("sess"),
            });
            caller = inboundHost;
          }
          const parent = caller;
          // A chat the call named, and the desk's own inbound host, both lend
          // their access down. A chat that merely happens to be open does not:
          // the desk default answers for a call that named no parent.
          const inheritedAccess: DeskAccess =
            (namedCaller ?? inboundHost) && parent
              ? { mode: parent.mode, sandbox: parent.sandbox }
              : inboundSeat;
          if (payload.mode === "spawn") {
            if (!caller) {
              await replyAsk({ error: exposure === "external-runtime" ? "context_required" : "no parent chat to attach this subagent to" });
              return;
            }
            const localSpawn =
              isLocalCustomSession(caller, latest.settings.customBots) ||
              isLocalCustomTarget(latest.settings.customBots, payload);
            const finishedAssignment = finishedAssignmentSpawnError(caller, {
              localModel: localSpawn,
              externalRuntime: exposure === "external-runtime",
            });
            if (finishedAssignment) {
              await replyAsk({ error: finishedAssignment });
              return;
            }
            const suppliedMission = normalizeMissionIteration(payload.missionIteration ?? caller.agentRun?.mission);
            const parentUserText = [...caller.messages].reverse().find((message) => message.role === "user" && message.kind !== "peer")?.text;
            const requestedMission = cohereOpenWaveMission({
              requested: suppliedMission,
              lineup: caller.lineup,
              parentUserText,
              isContinuation: Boolean(payload.missionContinuation),
              isVisibleMissionParent: Boolean(!caller.parentId && caller.crewModes?.includes("mission")),
            });
            const lineupMission = caller.lineup?.mission;
            const deskMission = deskMissionForStoreSpawn({
              sessions: latest.sessions,
              parentId: caller.id,
              requested: requestedMission,
              lineup: lineupMission,
              agentRun: caller.agentRun?.mission,
              liveContinuation: payload.missionContinuation,
            });
            const gate = campaignSpawnGate({
              // Same rule as the caller side: a lineup mission on its own is
              // not context. A chat that merely once ran a mission is an
              // ordinary chat, and its next delegation is ordinary work.
              campaignContext: Boolean(
                payload.missionIteration ||
                  caller.agentRun?.mission ||
                  (lineupMission && caller.crewModes?.includes("mission")),
              ),
              requested: requestedMission,
              desk: deskMission,
            });
            const spawnMission = withDeskMissionCaps(gate.mission, caller.missionCaps);
            if (gate.error) {
              await replyAsk({ error: gate.error });
              return;
            }
            if (spawnMission) {
              const mission = spawnMission;
              const requestedSlice =
                (typeof payload.description === "string" && payload.description.trim()) ||
                spawnSliceLabel(String(payload.message ?? "")) ||
                String(payload.message ?? "").trim().slice(0, 120);
              const existingPass = livePassForSpawn(latest.sessions, caller.id, mission, requestedSlice, {
                prompt: String(payload.message ?? ""),
                seed: typeof payload.seed === "string" ? payload.seed : undefined,
              });
              if (existingPass) {
                await replyAsk({
                  text: JSON.stringify(
                    {
                      ...workerStatusSnapshot(existingPass as Session),
                      spawned: false,
                      note: `Pass ${mission.iteration} of this mission is already running as ${existingPass.id}. Nothing new was spawned.`,
                    },
                    null,
                    2,
                  ),
                });
                return;
              }
              // The stop is here, before the pass starts. A worker already
              // running is left alone above; nothing below ends a live turn.
              const capped = missionCapError({
                sessions: latest.sessions,
                parentId: caller.id,
                mission,
                usage: latest.usage,
              });
              if (capped) {
                await replyAsk({
                  text: JSON.stringify(
                    {
                      next: "failed",
                      spawned: false,
                      error: capped,
                      mission: mission.id,
                      pass: mission.iteration,
                      how: "The mission met its ceiling. Report the spend. Continue only with a higher cap.",
                    },
                    null,
                    2,
                  ),
                });
                return;
              }
            }
            if (exposure === "external-runtime") {
              const inboundHop = acceptInboundEnvelope({
                stored: envelopeForTrace(normalizeTaskStore(latest.externalTasks), payload.traceId),
                claimed: {
                  hopCount: payload.hopCount,
                  visitedSystems: payload.visitedSystems,
                  traceId: payload.traceId,
                  idempotencyKey: payload.idempotencyKey,
                },
                caller: payload.origin === "hermes" ? "hermes" : "openclaw",
              });
              if (!inboundHop.ok) {
                await replyAsk({ error: inboundHop.code });
                return;
              }
              const gate = inboundDeskAction({
                profile: exposure,
                tool: "workhorse_spawn_agent",
                spawnProvider: typeof payload.provider === "string" ? payload.provider : payload.chat,
                fromSessionId: caller.id,
              });
              if (!gate.ok) {
                await replyAsk({ error: gate.code });
                return;
              }
            }
            const dispatch = decideDispatch({
              namedProvider: payload.provider,
              namedModel: payload.model,
              namedChat: payload.chat,
              namedExternal: parseExternalAgentRef(payload.provider) ?? parseExternalAgentRef(payload.chat),
              routing: latest.settings.routing,
              grant: caller.planRun?.externalGrant,
              externalCandidates: allowedExternalCandidates(
                latest.settings.agentSystems?.allowedAgents,
                agentCatalogRef.current,
              ),
            });
            if (exposure !== "external-runtime" && dispatch.kind === "external-agent") {
              const taskStore = normalizeTaskStore(latest.externalTasks) || emptyTaskStore();
              const storedEnvelope = envelopeForTrace(taskStore, payload.traceId);
              const started = await launchExternalAssignment({
                profile: exposure,
                explicitTarget: formatExternalAgentRef({ runtimeId: dispatch.runtimeId, agentId: dispatch.agentId }),
                grant: caller.planRun?.externalGrant,
                routing: latest.settings.routing,
                prompt: payload.message,
                fromSessionId: caller.id,
                workspace: callerExecutionFolder(
                  caller,
                  (() => {
                    const project = latest.projects.find((item) => item.id === caller.projectId);
                    return project ? primaryFolder(project, folderExists)?.path ?? "" : "";
                  })(),
                ),
                store: taskStore,
                envelope: storedEnvelope ?? {
                  origin: "workhorse",
                  visitedSystems: ["workhorse"],
                  hopCount: 0,
                  traceId: payload.traceId,
                  idempotencyKey: payload.idempotencyKey,
                },
                startRuntime: (request) =>
                  window.workhorse?.startExternalRuntimeTask?.(request) ?? Promise.resolve(null),
                onStarted: (running) => {
                  setState((current) => ({
                    ...current,
                    externalTasks: running.store,
                    sessions: current.sessions.map((session) =>
                      session.id === caller.id
                        ? {
                            ...session,
                            lineup: addLineupRow(session.lineup, running.row, undefined, spawnMission),
                            ...(running.grant ? { planRun: session.planRun ? { ...session.planRun, externalGrant: running.grant } : session.planRun } : {}),
                          }
                        : session,
                    ),
                  }));
                },
              });
              if (!started.ok) {
                await replyAsk({ error: started.code });
                return;
              }
              setState((current) => ({
                ...current,
                externalTasks: started.store,
                sessions: current.sessions.map((session) =>
                  session.id === caller.id
                    ? {
                        ...session,
                        lineup: setLineupRowStatus(session.lineup, started.task.id, started.row.status, {
                          report: started.task.result,
                          finishedAt: started.task.finishedAt,
                          correlationId: started.task.envelope.traceId,
                        }) ?? addLineupRow(session.lineup, started.row, undefined, spawnMission),
                        ...(started.grant ? { planRun: session.planRun ? { ...session.planRun, externalGrant: started.grant } : session.planRun } : {}),
                      }
                    : session,
                ),
              }));
              await replyAsk({ text: JSON.stringify(started.run, null, 2) });
              return;
            }
            const boundProject = projectForSpawn(latest.projects, caller.projectId, payload.folder);
            const spawnProjectId = boundProject?.id ?? null;
            const isNested = deskRoleOf(caller) === "worker";
            const catalog = deskCallCatalog({
              settings: latest.settings,
              usage: latest.usage,
              plans: latest.deskPlans ?? plansRef.current,
              permits: latest.watchPermits,
              dayMarks: latest.watchDayMarks,
            });
            if (isNested) {
              const blocked = nestedSpawnError(latest.sessions, caller.id);
              if (blocked) {
                await replyAsk({ error: blocked });
                return;
              }
            } else {
              // One worker per bot on the desk: the lineup the skill asks for.
              const blocked = rootSpawnError(latest.sessions, caller.id, maxRootWorkers(catalog.length));
              if (blocked) {
                await replyAsk({ error: blocked });
                return;
              }
            }
            const savedDepth = savedBotKnowledgeDepth(latest.settings.botKnowledge);
            const routeTier = payload.route === "quick" || payload.route === "balanced" || payload.route === "deep"
              ? payload.route
              : undefined;
            const effectiveExclusions = spawnExclusions(caller, payload.exclude, isNested);
            const orchestrationBench = orchestrationEnabled(caller.crewModes);
            const userLockedModel = userLockedSpawnModel(caller.messages);
            const cursorGrokLock = lockedCursorGrokSpawn(userLockedModel);
            const coordinatorModel = typeof payload.model === "string" && Boolean(payload.model.trim());
            const routeSpawn = shouldAutoRouteSpawn({
              routingEnabled: latest.settings.routing.enabled,
              provider: payload.provider,
              model: payload.model,
              chat: payload.chat,
              coordinatorModel: orchestrationBench && coordinatorModel,
              userLockedModel,
            });
            if (routeSpawn) refreshPlansForRouting(latest.deskPlans ?? plansRef.current);
            const routeStatuses = routeSpawn
              ? watchVendorStatuses({
                  settings: latest.settings,
                  usage: latest.usage,
                  plans: latest.deskPlans ?? plansRef.current,
                  permits: latest.watchPermits,
                  dayMarks: latest.watchDayMarks,
                })
              : [];
            const linkedFolder = primaryFolder(boundProject, folderExists)?.path ?? "";
            const parentCwd = callerExecutionFolder(caller, linkedFolder);
            const nestedPolicy = nestedWorkerPolicy({
              nested: isNested,
              parentEnvironment: caller.environment,
              projectFolder: isNested ? parentCwd : linkedFolder,
            });
            // Permission and Sandbox are the person's settings. A coordinator
            // may pick who works, not what they are allowed to do: permission
            // and sandbox on the call are ignored. The child copies the parent
            // chat, or the desk default when no chat was named.
            const continuedAccess = parseContinuedAccess(payload.continuedAccess);
            const callerAccess = continuedInheritedAccess({
              continued: continuedAccess,
              caller: inheritedAccess,
              ceiling: latest.settings.access,
            });
            const callAccess = requestedWorkerAccess({
              inherited: callerAccess,
            });
            const spawnRole = nestedPolicy.role ??
              (payload.role === "auditor" ? "auditor" as const : routeSpawn ? "worker" as const : undefined);
            const routingRole = spawnRole === "helper" ? "worker" as const : spawnRole;
            const rankCoordinatorPick = orchestrationBench && coordinatorModel && !userLockedModel;
            const callerAllowlist = spawnAllowlistForCaller(latest.sessions, caller.id);
            const requestedAllowedBots = Array.isArray(payload.allowedBots)
              ? payload.allowedBots.filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
              : undefined;
            const requestedLocalOnly = payload.localOnly === true;
            const resolvedAllowlist =
              requestedAllowedBots?.length || requestedLocalOnly
                ? resolveRequestedSpawnAllowlist(
                    { allowedBots: requestedAllowedBots, localOnly: requestedLocalOnly },
                    latest.settings,
                  )
                : {};
            if (resolvedAllowlist.error) {
              await replyAsk({ error: resolvedAllowlist.error });
              return;
            }
            const combinedAllowlist = intersectSpawnAllowlists(callerAllowlist, resolvedAllowlist.allowlist);
            if (combinedAllowlist.empty) {
              await replyAsk({ error: "requested allowedBots/localOnly conflicts with this chat's Orchestrate allowlist" });
              return;
            }
            const spawnAllowlist = combinedAllowlist.allowlist;
            const routeSettings = requestedLocalOnly
              ? { ...latest.settings.routing, allowLocal: true }
              : latest.settings.routing;
            const routeSettingsSnapshot = requestedLocalOnly
              ? { ...latest.settings, routing: routeSettings }
              : latest.settings;
            const runDraws = orchestrationBench ? measureRunDraws(latest.usage, latest.sessions) : undefined;
            const baseRouteCandidates = routeSpawn
              ? filterLocalHostModelConflicts(
                  filterCandidatesBySpawnAllowlist(
                    constrainRouteCandidatesForSpawn(
                      withRunDraws(
                        routingCandidatesForDesk(routeSettingsSnapshot, routeStatuses, latest.deskPlans ?? plansRef.current),
                        runDraws,
                      ),
                      {
                        provider: userLockedModel && !cursorGrokLock ? undefined : payload.provider,
                        ...(userLockedModel && !cursorGrokLock
                          ? { model: userLockedModel }
                          : rankCoordinatorPick
                            ? {}
                            : { model: payload.model }),
                      },
                    ),
                    spawnAllowlist,
                  ),
                  latest.settings.customBots,
                  latest.sessions,
                  caller,
                )
              : [];
            const lockedRouteCandidates =
              userLockedModel && !cursorGrokLock
                ? candidatesNamedBy(baseRouteCandidates, { model: userLockedModel })
                : [];
            const routeCandidates =
              lockedRouteCandidates.length > 0 ? lockedRouteCandidates : baseRouteCandidates;
            // A coordinator that read the desk (workhorse_find_bots) and named a
            // row keeps it when that row clears the domain bar; otherwise the
            // desk ranks as if nothing was named.
            const coordinatorRows = rankCoordinatorPick
              ? candidatesNamedBy(routeCandidates, {
                  provider: parseProviderId(typeof payload.provider === "string" ? payload.provider : undefined) ?? undefined,
                  model: String(payload.model),
                })
              : [];
            const runningOnSlice = findRunningWorkerOnSlice(
              latest.sessions as Array<WorkerRecord & { title?: string }>,
              { parentId: caller.id, projectId: spawnProjectId },
              spawnSliceLabel(String(payload.message ?? "")),
            );
            const deskDepth = isNested ? ("quick" as const) : (savedDepth ?? "balanced");
            const routeRequest = {
              prompt: payload.message,
              attachments: payload.attachments,
              tier: routeTier ?? deskDepth,
              role: routingRole,
              outcomes: outcomesFromLearningEvents(learningOutcomeEvents),
              exclude: effectiveExclusions,
              useOrchestrationBenchmark: orchestrationBench,
              ...(runningOnSlice
                ? {
                    current: {
                      provider: runningOnSlice.provider,
                      model: runningOnSlice.model,
                      customBotId: runningOnSlice.customBotId,
                    },
                  }
                : {}),
              // Rank and record the slice on the domain the head named, or the
              // task text implies — never default silently to general when the
              // head passed a find_bots row without repeating domain on spawn.
              ...(routeSpawn
                ? {
                    taskDomain: (ORCHESTRATION_TASK_DOMAINS as readonly string[]).includes(String(payload.domain))
                      ? (payload.domain as TaskDomain)
                      : inferTaskDomain(String(payload.message ?? ""), payload.attachments ?? []),
                  }
                : {}),
              effortHint: parseEffort(String(payload.effort ?? "")) ?? null,
              ...(orchestrationBench ? { activeLoad: activeRouteLoad(latest.sessions, recentRoutesRef.current) } : {}),
              ...(runDraws?.typical ? { typicalRun: runDraws.typical } : {}),
              ...(coordinatorRows.length > 0
                ? { preferred: coordinatorRows.map(({ provider, model, customBotId }) => ({ provider, model, customBotId })) }
                : {}),
            };
            const routeDecision = routeSpawn
              ? chooseRoutingDecision(
                  routeCandidates,
                  routeRequest,
                  routeSettings,
                  latest.settings.botKnowledge,
                )
              : null;
            if (routeSpawn && !routeDecision) {
              recordRoutingDecision({
                source: "spawn",
                candidates: routeCandidates,
                request: routeRequest,
                settings: routeSettings,
                botKnowledge: latest.settings.botKnowledge,
              });
              await replyAsk({
                error: `no capable route: ${describeRoutingMiss(routeCandidates, routeRequest, routeSettings)}`,
              });
              return;
            }
            const requestedEffort = parseEffort(String(payload.effort ?? ""))
              ?? parseEffortFromText(lastUserMessage(caller)?.text ?? "")
              ?? parseEffortFromText(String(payload.message ?? ""));
            const spawnIsolation = nestedPolicy.isolation ?? resolveWorkerIsolation({
              isolation: payload.isolation,
              nested: isNested,
              parentEnvironment: caller.environment,
            });
            const admitted = admitSpawn({
              parent: caller,
              projectFolder: nestedPolicy.projectFolder,
              folder: typeof payload.folder === "string" ? payload.folder : undefined,
              prompt: payload.message,
              allowNested: isNested,
              // The same law the MCP door reads, read again on the ask that
              // carries the spawn: every caller is held to the turn it asked
              // on, and the only way past is the exempt set below. The store
              // derives both itself — the turn from the caller session, the
              // exemption from the profile on the ask — so no field on the
              // wire can be dropped or forged into an admission.
              turn: spawnTurnOf(caller),
              // A Link harness never opened with a desk core, so it never had
              // the law to lose. Nothing else is exempt: workhorse_delegate,
              // a mission continuation and a plan step are all tools a model
              // calls, and they are held on the turn they were called on.
              deskLoop: exposure === "external-runtime",
              // The MCP door has always checked this. Without it here, the store
              // admitted a spawn onto a folder that is no longer on disk and the
              // worker died on its cwd instead of being turned away.
              folderExists,
            });
            if (!admitted.ok) {
              await replyAsk({ error: admitted.error });
              return;
            }
            if (!parent) {
              await replyAsk({ error: "no parent chat to attach this subagent to" });
              return;
            }
            // Named before anything is started or leased, so a wrong name
            // costs the head one error and the desk nothing.
            const spawnAfter = resolveSpawnAfter(payload.after, parent.id, latest.sessions);
            if (!spawnAfter.ok) {
              await replyAsk({ error: spawnAfter.error });
              return;
            }
            const spawnSeed =
              payload.seed === "fresh" ? ("fresh" as const)
              : payload.seed === "inherit" ? ("inherit" as const)
              : undefined;
            const spawnHandoff = parseWorkerHandoff(payload.handoff);
            const askedWorkerName = typeof payload.worker === "string" ? payload.worker.trim() : "";
            const namedResolution = askedWorkerName
              ? resolveNamedWorker(
                  { name: askedWorkerName, seed: spawnSeed },
                  latest.sessions as unknown as WorkerRecord[],
                  { parentId: parent.id, projectId: spawnProjectId },
                )
              : null;
            if (namedResolution && !namedResolution.ok) {
              await replyAsk({ error: namedResolution.error });
              return;
            }
            const activeSessions = latest.sessions.filter((item) => !isHiddenSession(item) && !item.archivedAt);
            const evaluateSpawnCandidate = (routeDecision: ReturnType<typeof chooseRoutingDecision>) => {
              const lockedCandidate =
                userLockedModel && !cursorGrokLock
                  ? (routeDecision &&
                      lockedRouteCandidates.some(
                        (row) =>
                          row.provider === routeDecision.provider &&
                          row.model === routeDecision.model &&
                          row.customBotId === routeDecision.customBotId,
                      )
                      ? routeDecision
                      : lockedRouteCandidates[0])
                  : undefined;
              const spawnProvider =
                cursorGrokLock?.provider ??
                lockedCandidate?.provider ??
                routeDecision?.provider ??
                (userLockedModel && !cursorGrokLock ? undefined : payload.provider);
              const spawnModel =
                cursorGrokLock?.model ??
                lockedCandidate?.model ??
                userLockedModel ??
                routeDecision?.model ??
                payload.model;
              const spawnCustomBotId = cursorGrokLock
                ? undefined
                : (lockedCandidate?.customBotId ?? routeDecision?.customBotId);
              const selectedTier = routeDecision?.taskTier ?? routeTier ?? deskDepth;
              const resolvedSpec = resolveSpawnSpec(
                {
                  fromSessionId: parent.id,
                  prompt: payload.message,
                  description: payload.description,
                  provider: spawnProvider,
                  model: spawnModel,
                  customBotId: spawnCustomBotId,
                  chat: payload.chat,
                  effort: requestedEffort ?? routeDecision?.effort ?? undefined,
                },
                activeSessions,
                parent,
                latest.settings.customBots,
              );
              /*
               * Hand the slice back to the worker that already did the last one.
               *
               * Without this, an orchestrator finishing a Grok 4.6 medium job
               * started a SECOND Grok 4.6 medium from cold for the next slice on
               * the same project — the first one idle beside it, still holding
               * the tree and the task. Only an IDLE worker of this chat, in this
               * project, is reused; a busy one still gets a colleague, because
               * running several at once is the point of the desk.
               *
               * Resolve reuse before thinking level. A named or inherited worker
               * keeps its effort unless the user asked to change it.
               */
              const wantsIdleReuse = !askedWorkerName && payload.seed === "inherit";
              const reusedWorker = nestedPolicy.mayReuse ? namedResolution?.worker
                ?? (wantsIdleReuse
                  ? findReusableWorker(
                      {
                        provider: resolvedSpec.provider,
                        model: resolvedSpec.model,
                        ...(requestedEffort ? { effort: requestedEffort } : {}),
                        customBotId: resolvedSpec.customBotId,
                        seed: spawnSeed,
                      },
                      latest.sessions as unknown as WorkerRecord[],
                      {
                        parentId: parent.id,
                        projectId: spawnProjectId,
                        waveChildIds: parent.lineup?.rows.map((row) => row.childId),
                      },
                    )
                  : null) : null;
              const spec = {
                ...resolvedSpec,
                effort: spawnEffortFor({
                  provider: resolvedSpec.provider,
                  model: resolvedSpec.model,
                  tier: selectedTier,
                  requested: requestedEffort,
                  routed: routeDecision?.effort,
                  reused: reusedWorker?.effort,
                  inherited: resolvedSpec.effort,
                }),
              };
              const routedWorkerIsRouted = routingDecisionMatchesSpawn(routeDecision, spec);
              const spawnModelLabel = (() => {
                if (spec.provider !== "custom") return modelName(spec.provider, spec.model);
                const bot = latest.settings.customBots.find((item) => item.id === spec.customBotId);
                const displayName = modelName("custom", spec.model);
                const botName = bot?.name?.trim() ?? "";
                if (
                  bot &&
                  spec.model.toLowerCase() !== bot.model.toLowerCase() &&
                  botName.toLowerCase() === modelName("custom", bot.model).toLowerCase()
                ) {
                  return displayName;
                }
                if (botName && botName.toLowerCase() !== displayName.toLowerCase()) {
                  return `${botName} · ${displayName}`;
                }
                return displayName;
              })();
              if (resolvedSpec.provider === "gemini") {
                return {
                  decision: routeDecision,
                  reusedWorker,
                  spec,
                  routedWorkerIsRouted,
                  spawnModelLabel,
                  blocked: { error: GEMINI_LOGIN_REMOVED, recordPeerAsk: false, scope: "model" as const },
                };
              }
              if (routingIdentityExcluded({
                provider: spec.provider,
                model: spec.model,
                customBotId: spec.customBotId,
              }, effectiveExclusions)) {
                return {
                  decision: routeDecision,
                  reusedWorker,
                  spec,
                  routedWorkerIsRouted,
                  spawnModelLabel,
                  blocked: {
                    error: `no capable route: ${describeRoutingMiss(routeCandidates, routeRequest, latest.settings.routing)}`,
                    recordPeerAsk: false,
                    scope: "model" as const,
                  },
                };
              }
              if (!spawnSpecAllowed(spawnAllowlist, spec)) {
                return {
                  decision: routeDecision,
                  reusedWorker,
                  spec,
                  routedWorkerIsRouted,
                  spawnModelLabel,
                  blocked: {
                    error: spawnAllowlistBlockedError(spawnSpecDisplayName(spec, latest.settings)),
                    recordPeerAsk: false,
                    scope: "model" as const,
                  },
                };
              }
              if (vendorSendTarget(spec.provider) === "preview") {
                return {
                  decision: routeDecision,
                  reusedWorker,
                  spec,
                  routedWorkerIsRouted,
                  spawnModelLabel,
                  blocked: {
                    error: `${providerById(spec.provider).name} is not connected yet`,
                    recordPeerAsk: false,
                    scope: "pool" as const,
                  },
                };
              }
              const row = deskCallRowFor(catalog, {
                provider: spec.provider,
                customBotId: spec.customBotId,
                name: spec.title,
              });
              const vendorKey = watchKeyForSession(spec);
              const sameVendor =
                spec.provider === parent.provider && spec.customBotId === parent.customBotId;
              const granted = vendorGrantedForChat(latest.watchPermits, vendorKey, parent.id);
              const noGo = !sameVendor && !granted ? spawnIsNoGo(row) : null;
              if (noGo) {
                return {
                  decision: routeDecision,
                  reusedWorker,
                  spec,
                  routedWorkerIsRouted,
                  spawnModelLabel,
                  blocked: { error: noGo, recordPeerAsk: false, scope: "pool" as const },
                };
              }
              const spawnHold = vendorCallBlocked({
                session: { ...spec, id: parent.id, parentId: parent.id },
                settings: latest.settings,
                plans: latest.deskPlans ?? plansRef.current,
                permits: latest.watchPermits,
                usage: latest.usage,
                dayMarks: latest.watchDayMarks,
              });
              if (spawnHold) {
                return {
                  decision: routeDecision,
                  reusedWorker,
                  spec,
                  routedWorkerIsRouted,
                  spawnModelLabel,
                  blocked: { error: spawnHold, recordPeerAsk: true, scope: "pool" as const },
                };
              }
              if (spec.provider === "custom") {
                const localModelConflict = localBotModelConflictError({
                  spec,
                  customBots: latest.settings.customBots,
                  sessions: latest.sessions,
                  parent,
                });
                if (localModelConflict) {
                  return {
                    decision: routeDecision,
                    reusedWorker,
                    spec,
                    routedWorkerIsRouted,
                    spawnModelLabel,
                    blocked: { error: localModelConflict, recordPeerAsk: false, scope: "model" as const },
                  };
                }
                const custom = customBotForSession(latest.settings.customBots, {
                  customBotId: spec.customBotId,
                  model: spec.model,
                });
                if (spec.customBotId && !custom) {
                  return {
                    decision: routeDecision,
                    reusedWorker,
                    spec,
                    routedWorkerIsRouted,
                    spawnModelLabel,
                    blocked: { error: "That model is not approved on this key", recordPeerAsk: false, scope: "model" as const },
                  };
                }
                const config = custom ?? latest.settings.llms.custom;
                if (!customBotAttached(config) || !spec.model?.trim()) {
                  return {
                    decision: routeDecision,
                    reusedWorker,
                    spec,
                    routedWorkerIsRouted,
                    spawnModelLabel,
                    blocked: { error: "Custom model is not connected yet", recordPeerAsk: false, scope: "pool" as const },
                  };
                }
              }
              return {
                decision: routeDecision,
                reusedWorker,
                spec,
                routedWorkerIsRouted,
                spawnModelLabel,
                blocked: null,
              };
            };
            let chosenSpawn = evaluateSpawnCandidate(routeDecision);
            let remainingCandidates = routeCandidates;
            let currentCandidate = chosenSpawn;
            while (
              currentCandidate.blocked &&
              routeSpawn &&
              currentCandidate.decision &&
              !cursorGrokLock &&
              !currentCandidate.reusedWorker &&
              !askedWorkerName
            ) {
              const failedDecision = currentCandidate.decision;
              const blockedKey = watchKeyForSession(currentCandidate.spec);
              const blockScope = currentCandidate.blocked.scope;
              remainingCandidates = remainingCandidates.filter((item) =>
                blockScope === "pool"
                  ? watchKeyForSession({
                      provider: item.provider,
                      customBotId: item.customBotId,
                    }) !== blockedKey
                  : !(
                      item.provider === failedDecision.provider &&
                      item.model === failedDecision.model &&
                      (item.customBotId ?? "") === (failedDecision.customBotId ?? "")
                    ),
              );
              if (remainingCandidates.length === 0) break;
              const fallbackDecision = chooseRoutingDecision(
                remainingCandidates,
                routeRequest,
                latest.settings.routing,
                latest.settings.botKnowledge,
              );
              if (!fallbackDecision) break;
              currentCandidate = evaluateSpawnCandidate(fallbackDecision);
              if (!currentCandidate.blocked) {
                chosenSpawn = currentCandidate;
                break;
              }
            }
            const selectedRouteDecision = chosenSpawn.decision;
            if (routeSpawn) {
              recordRoutingDecision({
                source: "spawn",
                candidates: routeCandidates,
                request: routeRequest,
                settings: latest.settings.routing,
                botKnowledge: latest.settings.botKnowledge,
                ...(selectedRouteDecision ? { selected: selectedRouteDecision } : {}),
              });
            }
            const {
              reusedWorker,
              spec,
              routedWorkerIsRouted,
              spawnModelLabel,
            } = chosenSpawn;
            if (chosenSpawn.blocked) {
              if (chosenSpawn.blocked.recordPeerAsk) {
                const blocked = chosenSpawn.blocked.error;
                setState((current) => ({
                  ...current,
                  sessions: applyFailedPeerAsk(current.sessions, {
                    parentId: parent.id,
                    targetTitle: spec.title || providerById(spec.provider).name,
                    error: blocked,
                  }),
                }));
              }
              await replyAsk({ error: chosenSpawn.blocked.error });
              return;
            }
            if (selectedRouteDecision && orchestrationBench) {
              // Counted as load only once admission clears, so blocked picks never leave phantom load.
              const at = Date.now();
              recentRoutesRef.current = [
                ...recentRoutesRef.current.filter((item) => at - item.at <= RECENT_ROUTE_MS),
                { key: routingPoolKey(selectedRouteDecision), at },
              ];
            }
            const childId = reusedWorker?.id || payload.childSessionId?.trim() || uid("sess");
            const assistantId = uid("msg");
            const startedAt = Date.now();
            // A slice that comes after others is queued on the lineup until they end.
            const waitingOn = spawnAfter.waitFor.filter((item) => item.id !== childId);
            // The run each named worker is on at this request. A finish that
            // belongs to an earlier slice is not the run this checker waits for.
            const afterSeen = new Map(
              waitingOn.map((item) => {
                const earlier = latest.sessions.find((session) => session.id === item.id);
                return [item.id, predecessorRun(earlier?.agentRun)] as const;
              }),
            );
            const waitingAtStart = waitingOn.some((item) => {
              const earlier = latest.sessions.find((session) => session.id === item.id);
              const seen = afterSeen.get(item.id);
              return Boolean(earlier) && predecessorStillWaiting(seen, seen);
            });
            // The caller learns its child's seat from the spawn result, not
            // from a card the person has to answer. `log` is the main-log line
            // the Link helper records — identifiers and seats, no brief.
            const accessReceipt = {
              granted: callAccess.granted,
              source: callAccess.source,
              ...(callAccess.refused ? { refused: callAccess.refused } : {}),
              summary: grantedAccessLine(callAccess),
              log: spawnAccessLogDetail({
                child: childId,
                parent: parent.id,
                granted: callAccess.granted,
                ceiling: latest.settings.access,
                source: callAccess.source,
                ...(continuedAccess?.pass ? { pass: continuedAccess.pass } : {}),
              }),
            };
            let spawnImages: import("./types").ChatImage[] = [];
            try {
              spawnImages = await fitModelImages(payload.attachments ?? []);
            } catch (error) {
              await replyAsk({ error: error instanceof Error ? error.message : String(error) });
              return;
            }
            let assignedPlan = parent.planRun;
            const planStepId = payload.planStepId?.trim() || "";
            const rationale = payload.rationale?.trim() || "";
            let assignedSkills = Array.isArray(payload.skills) ? payload.skills.filter(Boolean) : [];
            let assignedSkillFiles = Array.isArray(payload.skillFiles) ? payload.skillFiles.filter(Boolean) : [];
            const assignedCapabilities = Array.isArray(payload.capabilities) ? payload.capabilities.filter(Boolean) : [];
            let assignedTools = Array.isArray(payload.tools) ? payload.tools.filter(Boolean) : [];
            if (!isNested && orchestrationEnabled(caller.crewModes)) {
              const planned = planDeskAssignment({
                task: String(payload.message ?? ""),
                crewModes: caller.crewModes,
                role: deskRoleOf(caller),
                skills: skillsForAutoLoad(deskSkillsRef.current, latest.settings.skills ?? DEFAULT_SETTINGS.skills),
                servers: latest.settings.mcpServers.map((server) => ({ name: server.name, tools: server.includeTools })),
                suggestFromWording: latest.settings.skills?.suggestFromWording !== false,
              });
              const filled = fillSpawnAssignment({ skills: assignedSkills, tools: assignedTools }, planned);
              if (assignedSkills.length === 0) {
                assignedSkills = filled.skills;
                assignedSkillFiles = filled.skillFiles;
              }
              if (assignedTools.length === 0) assignedTools = filled.tools;
            }
            const assignedConstraints = Array.isArray(payload.constraints) ? payload.constraints.filter(Boolean) : [];
            const assignedDoneWhen = typeof payload.doneWhen === "string" ? payload.doneWhen.trim() : "";
            const assignedVerifyCommand = typeof payload.verifyCommand === "string" ? payload.verifyCommand.trim() : "";
            const assignedPaths = nestedPolicy.mayOwnPaths
              ? normalizePathAllowlist((payload as unknown as { paths?: unknown }).paths)
              : [];
            if (planStepId) {
              if (!assignedPlan) {
                await replyAsk({ error: "this chat has no executable plan" });
                return;
              }
              if (!rationale) {
                await replyAsk({ error: "plan assignments need a routing rationale" });
                return;
              }
              const assigned = assignPlanStep(assignedPlan, planStepId, {
                sessionId: childId,
                provider: spec.provider,
                model: spec.model,
                ...(spec.effort ? { effort: spec.effort } : {}),
                ...(spec.customBotId ? { customBotId: spec.customBotId } : {}),
                rationale,
                skills: assignedSkills,
                tools: assignedTools,
                constraints: assignedConstraints,
                requested: [payload.provider, payload.model, payload.chat].filter(Boolean).join(":"),
              }, startedAt);
              if (!assigned.ok) {
                await replyAsk({ error: assigned.error });
                return;
              }
              const running = setPlanStepStatus(assigned.plan, planStepId, "running", { now: startedAt });
              if (!running.ok) {
                await replyAsk({ error: running.error });
                return;
              }
              assignedPlan = running.plan;
            }
            const project = boundProject;
            const root = admitted.cwd;
            let environment: SessionEnvironment = { kind: "local" };
            let isolation: "worktree" | "shared" = spawnIsolation === "worktree" ? "worktree" : "shared";
            const folderPlan = spawnChildFolder({
              admittedCwd: root,
              requestedFolder: typeof payload.folder === "string" ? payload.folder : undefined,
              parentEnvironment: caller.environment,
              parentCwd,
              projectFolder: linkedFolder,
              isolation,
            });
            const priorWorker = reusedWorker
              ? latest.sessions.find((item) => item.id === reusedWorker.id)
              : undefined;
            /*
             * What the reused worker remembers.
             *
             * A worker handed a second slice inherits the first one's messages,
             * and a worker that finished a week ago holds none of them: they are
             * in its sidecar. Seeding the new run from the empty array would
             * hand the vendor a worker with no past and call it continuity. The
             * rows come back first, and only a merge that lines up is used.
             */
            let priorMessages = priorWorker?.messages;
            if (priorWorker?.transcriptSidecar) {
              const sidecar = await window.workhorse?.loadTranscript?.(priorWorker.id).catch(() => null);
              const merged = matchesTranscript(priorWorker, sidecar ?? null) && sidecar
                ? mergeTranscriptRows(priorWorker.messages, sidecar) : null;
              if (!merged) {
                await replyAsk({ error: "Could not restore this worker's history. Retry or start a new worker." });
                return;
              }
              priorMessages = merged.filter(row => row.id !== missingTranscriptId(priorWorker.id));
            }
            if (priorWorker) {
              // A reused worker stays where it already worked. Legacy saves
              // may lack environment; treat that as the project folder, do
              // not cut a new worktree under the same name.
              environment = priorWorker.environment ?? { kind: "local" };
              isolation = environment.kind === "worktree" ? "worktree" : "shared";
              // The sweep may have let that folder go after keeping its work at
              // a rescue ref. Ask for it back before the new slice starts there.
              if (environment.kind === "worktree" && environment.gitRoot && window.workhorse?.ensureWorktree) {
                const again = await window.workhorse
                  .ensureWorktree({ sessionId: priorWorker.id, root: environment.gitRoot })
                  .catch((error: unknown) => ({
                    ok: false as const,
                    message: `Could not get the worker's folder back: ${error instanceof Error ? error.message : String(error)}`,
                  }));
                if (!again.ok) {
                  await replyAsk({ error: again.message });
                  return;
                }
                environment = { kind: "worktree", path: again.path, gitRoot: again.gitRoot, head: again.head };
              }
            } else if (folderPlan.outsideParent) {
              // The named folder is the cwd, even when it sits outside this project.
              isolation = "shared";
              environment = folderPlan.environment;
            } else if (isolation === "worktree") {
              if (!root || !window.workhorse?.ensureWorktree) {
                await replyAsk({ error: "Worktree isolation is unavailable for this folder." });
                return;
              }
              const isolated = await window.workhorse.ensureWorktree({ sessionId: childId, root });
              if (!isolated.ok) {
                await replyAsk({ error: isolated.message });
                return;
              }
              if (!isolated.path || !isolated.gitRoot || !isolated.head) {
                await replyAsk({ error: "Could not create the worker worktree." });
                return;
              }
              environment = { kind: "worktree", path: isolated.path, gitRoot: isolated.gitRoot, head: isolated.head };
            } else {
              isolation = "shared";
              environment = folderPlan.environment;
            }
            const childCwd = priorWorker
              ? environment.kind === "local"
                ? callerExecutionFolder(priorWorker, linkedFolder)
                : sessionExecutionCwd(environment, root)
              : isolation === "worktree" && !folderPlan.outsideParent
                ? sessionExecutionCwd(environment, root)
                : folderPlan.cwd;
            const childBound = !priorWorker && environment.kind === "local" ? folderPlan.boundFolder : undefined;
            let claimedLeases = releaseSessionLeases(pathLeasesRef.current, childId);
            let deferredPathClaim = false;
            if (assignedPaths.length > 0) {
              if (!childCwd || !window.workhorse?.readSourceFile) {
                await replyAsk({ error: "Path ownership is unavailable for this worker folder." });
                return;
              }
              const files: Array<{ path: string; fingerprint: string }> = [];
              for (const ownedPath of assignedPaths) {
                const source = await window.workhorse.readSourceFile(ownedPath, [childCwd]);
                if (!source || source.directory || source.unreadable) {
                  await replyAsk({ error: `Cannot lease path: ${ownedPath}.` });
                  return;
                }
                files.push({ path: ownedPath, fingerprint: fileContentsFingerprint(source.text) });
              }
              const latestLeases = releaseSessionLeases(pathLeasesRef.current, childId);
              const claim = claimSharedFiles({
                leases: latestLeases,
                sessionId: childId,
                isolation,
                role: spawnRole,
                // The seat this worker will actually run under decides the write,
                // not the label on its role.
                sandbox: callAccess.granted.sandbox,
                files,
                // A path leased only by someone this spawn is waiting on does not
                // reject the queue. The claim is taken when this worker starts.
                deferTo: waitingOn.map((item) => item.id),
              });
              if (!claim.ok) {
                await replyAsk({ error: claim.error });
                return;
              }
              claimedLeases = claim.leases;
              deferredPathClaim = claim.deferred === true;
            }
            // Folder/lease preparation awaited I/O. Cancellation may have
            // closed the assignment while this request was preparing.
            const currentParent = stateRef.current.sessions.find((item) => item.id === parent.id) ?? inboundHost;
            const postIoBots = stateRef.current.settings.customBots;
            const localPostIo =
              isLocalCustomSession(currentParent, postIoBots) ||
              (spec.provider === "custom" &&
                Boolean(spec.customBotId && postIoBots.some((bot) => bot.id === spec.customBotId && isLocalCustomUrl(bot.baseUrl))));
            const closedAssignment = currentParent
              ? finishedAssignmentSpawnError(currentParent, {
                  localModel: localPostIo,
                  externalRuntime: exposure === "external-runtime",
                })
              : "The parent chat no longer exists.";
            if (closedAssignment) {
              await replyAsk({ error: closedAssignment });
              return;
            }
            // Reserve synchronously. Concurrent HTTP spawn handlers can run
            // before React commits state; the ref closes that admission race.
            pathLeasesRef.current = claimedLeases;
            const spawnCandidate = {
              childId,
              parentId: parent.id,
              projectId: spawnProjectId,
              slice: spawnSliceLabel(String(payload.message ?? "")),
              limit: maxRootWorkers(catalog.length),
              nested: isNested,
            };
            // rootSpawnError above read a snapshot taken before the awaits.
            // Reserve this worker before React commits, and count reservations
            // already held by an updater that has not committed.
            const spawnAdmit = reserveSpawnAdmission(
              spawnAdmitRef.current,
              stateRef.current.sessions,
              spawnCandidate,
            );
            if (!spawnAdmit.ok) {
              pathLeasesRef.current = releaseSessionLeases(pathLeasesRef.current, childId);
              await replyAsk({ error: spawnAdmit.error });
              return;
            }
            spawnAdmitRef.current = spawnAdmit.reservations;
            grokAssistantId.current[childId] = assistantId;
            const childCorrelationId = payload.traceId || learningTurns.current[parent.id]?.correlationId || payload.id || uid("corr");
            learningTurns.current[childId] = { correlationId: childCorrelationId, agentRunId: assistantId, toolIds: [] };
            if (selectedRouteDecision) {
              const evidence = routingDecisionEvidence({
                candidates: routeCandidates,
                request: routeRequest,
                settings: latest.settings.routing,
                botKnowledge: latest.settings.botKnowledge,
                selected: spec,
                mode: "live-auto",
                source: "spawn",
              });
              emitLearningEvent({
                kind: "routing",
                actorClass: "agent",
                projectId: spawnProjectId,
                sessionId: childId,
                provider: spec.provider,
                model: spec.model,
                effort: spec.effort,
                correlationId: childCorrelationId,
                agentRunId: assistantId,
                payload: {
                  summary: selectedRouteDecision.reason,
                  ...(evidence ?? {}),
                },
              });
            }
            emitLearningEvent({
              id: learningEvidenceId("execution", assistantId),
              kind: "execution",
              actorClass: "agent",
              projectId: spawnProjectId,
              sessionId: childId,
              provider: spec.provider,
              model: spec.model,
              effort: spec.effort,
              correlationId: childCorrelationId,
              agentRunId: assistantId,
              payload: { summary: `${spec.provider} ${spec.model} worker call started`, status: "started", hiddenWorker: true },
            });
            let workerName = priorWorker?.workerName ?? (namedResolution && namedResolution.ok && !namedResolution.worker ? namedResolution.createName : undefined);
            if (!workerName) {
              const reserved = reserveWorkerName(
                workerNameReservations.current,
                stateRef.current.sessions,
                { workerId: childId, parentId: parent.id },
              );
              workerNameReservations.current = reserved.reservations;
              workerName = reserved.name;
            }
            const assignmentBudget = beginAssignmentBudget(priorWorker?.agentRun, {
              mission: spawnMission
                ? {
                    usedTokens: missionUsedTokens(latest.sessions, spawnMission.id),
                    iteration: spawnMission.iteration,
                    maxIterations: spawnMission.maxIterations,
                  }
                : undefined,
            });
            const childMission = spawnMission;
            const spawnFastMode =
              typeof (payload as { fast?: unknown }).fast === "boolean"
                ? (payload as { fast: boolean }).fast === true
                : priorWorker?.fastMode === true;
            const childComputer =
              spawnRole === "auditor" || spawnRole === "helper"
                ? undefined
                : computerForSpawnedWorker({
                    parent: parent.computer,
                    handDown: payload.computer,
                    modelAlways: computerModelIsAlways(latest.settings.computerAlways, spec.provider, spec.model, spec.customBotId),
                  });
            const inheritedComputerGrants =
              childComputer === "on"
                ? [
                    ...(priorWorker?.permissionGrants ?? []),
                    ...(parent.permissionGrants ?? []).filter(
                      (grant) =>
                        grant.key.startsWith("computer:") &&
                        (!grant.expiresAt || grant.expiresAt > startedAt) &&
                        !(priorWorker?.permissionGrants ?? []).some((existing) => existing.key === grant.key),
                    ),
                  ]
                : priorWorker?.permissionGrants;
            const nextBrain = {
              provider: spec.provider,
              model: spec.model,
              effort: spec.effort,
              customBotId: spec.customBotId,
              fastMode: spawnFastMode || undefined,
            };
            // Continuity keeps vendorSessionId only when the brain is the same.
            // A named Wren handed Composer → Cursor Grok must cancel and reopen,
            // not fail against the old ACP session.
            const brainChanged = priorWorker ? vendorBrainChanged(priorWorker, nextBrain) : false;
            if (priorWorker && brainChanged) cancelVendorSession(priorWorker);
            const child: Session = {
              // A reused worker keeps the desk transcript and folder. The vendor
              // session is continuity only when provider/model/effort/fast match.
              ...(priorWorker ?? {}),
              // The pointer belongs to the transcript that was retired, and the
              // new run's messages start from that transcript already merged
              // back in. Carrying it forward would have the desk fetch those
              // rows a second time and splice them into an array they are
              // already in.
              transcriptSidecar: undefined,
              transcriptOffloaded: undefined,
              retainedReport: undefined,
              id: childId,
              workerName,
              projectId: spawnProjectId,
              parentId: parent.id,
              hidden: true,
              provider: spec.provider,
              model: spec.model,
              customBotId: spec.customBotId,
              effort: spec.effort,
              ...(supportsFastMode(spec.provider, spec.model) && spawnFastMode
                ? { fastMode: true as const }
                : { fastMode: undefined }),
              title: workerTaskTitle(workerName, spec.title),
              titleLocked: true,
              // Two dials. The vendor session is the first: a path-owned worker
              // launches at Ask so its write events still reach the ownership
              // preflight, because Always would map to approval_policy="never"
              // and those events would never arrive. The grant below is the
              // second — it silences the modal without loosening the launch.
              // A tightening the person put on this worker chat outranks both.
              ...workerAccess({
                inherited: callAccess.granted,
                owned: assignedPaths.length > 0,
                prior: priorWorker,
              }),
              ...(childComputer === "on" ? { computer: "on" as const } : { computer: undefined }),
              ...(inheritedComputerGrants?.length ? { permissionGrants: inheritedComputerGrants } : {}),
              computerHold: childComputer === "on" && computerHandDown(payload.computer) ? undefined : computerHandDown(payload.computer) ? undefined : (true as const),
              securityPolicy: parent.securityPolicy,
              environment,
              ...(childBound ? { boundFolder: childBound } : {}),
              ...(spawnAllowlist ? { spawnAllowlist } : {}),
              status: "running",
              contextUsed: 0,
              agentRun: {
                status: "running",
                startedAt,
                runId: uid("run"),
                isolation,
                executionOwner: "workhorse",
                ...assignmentBudget,
                ...(spawnSeed === "fresh" ? { seed: "fresh" as const } : {}),
                ...(spawnRole !== "worker" ? { role: spawnRole } : {}),
                ...(planStepId ? { planStepId } : {}),
                ...(rationale ? { rationale } : {}),
                ...(assignedSkills.length > 0 ? { skills: assignedSkills } : {}),
                ...(assignedSkillFiles.length > 0 ? { skillFiles: assignedSkillFiles } : {}),
                ...(assignedCapabilities.length > 0 ? { capabilities: assignedCapabilities } : {}),
                ...(assignedTools.length > 0 ? { tools: assignedTools } : {}),
                ...(assignedConstraints.length > 0 ? { constraints: assignedConstraints } : {}),
                ...(assignedPaths.length > 0 ? { paths: assignedPaths } : {}),
                ...(assignedDoneWhen ? { doneWhen: assignedDoneWhen } : {}),
                ...(assignedVerifyCommand ? { verifyCommand: assignedVerifyCommand } : {}),
                ...(effectiveExclusions.length > 0 ? { exclusions: effectiveExclusions } : {}),
                grantedAccess: { ...workerGrant({ inherited: callAccess.granted, prior: priorWorker }), source: callAccess.source },
                correlationId: childCorrelationId,
                ...(childMission ? { mission: childMission } : {}),
              },
              ...(routedWorkerIsRouted
                ? { routingMode: "auto" as const, routingDecision: selectedRouteDecision ?? undefined }
                : { routingMode: "manual" as const }),
              ...(spawnSeed === "fresh" || brainChanged
                ? { vendorSessionId: undefined, vendorProvider: undefined }
                : {}),
              messages: workerStartMessages({
                seed: spawnSeed,
                priorMessages: brainChanged && priorMessages
                  ? stampUnstampedMessages(priorMessages, brainStamp(priorWorker!))
                  : priorMessages,
                userId: uid("msg"),
                assistantId,
                fromTitle: parent.title?.trim() || "another agent",
                text: payload.message.trim(),
                createdAt: startedAt,
                handoff: spawnHandoff,
                images: spawnImages.length ? spawnImages : undefined,
                correlationId: childCorrelationId,
                ...brainStamp(spec),
              }),
            };
            const waveText = lastUserMessage(parent)?.text ?? "";
            let spawnAdmitError: string | null = null;
            flushSync(() => {
              setState((current) => {
              // Count sessions this update will commit and reservations whose
              // updater has not committed. Refuse a duplicate slice or one past the cap.
              const again = reserveSpawnAdmission(
                spawnAdmitRef.current.filter((row) => row.childId !== childId),
                current.sessions,
                spawnCandidate,
              );
              if (!again.ok) {
                spawnAdmitError = again.error;
                return current;
              }
              const joinOwner = resolveLineupJoinOwner({
                exposure,
                parentStatus: parent.status,
                linkBridge: parent.linkBridge,
                hidden: isHiddenSession(parent),
              });
              const base =
                inboundHost && !current.sessions.some((item) => item.id === inboundHost.id)
                  ? [inboundHost, ...current.sessions]
                  : current.sessions;
              return {
                ...current,
                leases: claimedLeases,
                activeProjectId: current.activeSessionId === parent.id ? spawnProjectId : current.activeProjectId,
                sessions: [
                  ...base.map((item) =>
                    item.id === parent.id
                      ? {
                          ...item,
                          ...(parent.linkBridge
                            ? { linkBridge: true as const, mode: parent.mode, sandbox: parent.sandbox }
                            : {}),
                          title: parent.title,
                          titleLocked: parent.titleLocked,
                          projectId: spawnProjectId,
                          lineup: stampLineupUserText(
                            addLineupRow(
                              item.lineup ?? emptyLineup(childCwd, startedAt),
                              {
                                childId,
                                title: spec.title,
                                slice: payload.description?.trim() || spec.title,
                                folder: childCwd,
                                vendor: vendorDisplayName(spec.provider),
                                ...(spawnModelLabel ? { model: spawnModelLabel } : {}),
                                status: waitingAtStart ? "queued" : "running",
                                startedAt,
                                correlationId: childCorrelationId,
                                // The caller is known here and was being dropped, so a
                                // Link wave could not say who drove it. Only for an
                                // inbound harness: a desk wave has no caller to name.
                                ...(joinOwner === "external-runtime" && payload.origin && payload.origin !== "workhorse"
                                  ? { caller: payload.origin }
                                  : {}),
                                ...(spawnMission ? {
                                  missionId: spawnMission.id,
                                  iteration: spawnMission.iteration,
                                } : {}),
                                ...(planStepId ? { planStepId } : {}),
                                ...(rationale ? { rationale } : {}),
                                ...(assignedPaths.length > 0 ? { paths: assignedPaths } : {}),
                              },
                              joinOwner,
                              spawnMission,
                            ),
                            waveText,
                          ),
                          ...(assignedPlan ? { planRun: assignedPlan } : {}),
                          messages: [
                            ...item.messages,
                            {
                              id: uid("msg"),
                              role: "system" as const,
                              kind: "subagent" as const,
                              fromTitle: spec.title,
                              subagentSessionId: childId,
                              toolCallId: payload.id,
                              toolStatus: "running",
                              text: spec.title,
                              createdAt: startedAt,
                              correlationId: childCorrelationId,
                            },
                          ],
                        }
                      : item,
                  ).map((item) => (item.id === childId ? child : item)),
                  ...(priorWorker ? [] : [child]),
                ],
              };
              });
            });
            if (spawnAdmitError) {
              spawnAdmitRef.current = spawnAdmitRef.current.filter((row) => row.childId !== childId);
              pathLeasesRef.current = releaseSessionLeases(pathLeasesRef.current, childId);
              workerNameReservations.current = workerNameReservations.current.filter((row) => row.workerId !== childId);
              delete grokAssistantId.current[childId];
              delete learningTurns.current[childId];
              await replyAsk({ error: spawnAdmitError });
              return;
            }
            const waitForReply = spawnWaitsForReply(payload);
            // Uncapped on purpose: `boundLinkReply` picks the board and counts
            // the rest, so `crewCount` is what this parent has had, not what
            // the snapshot cap happened to leave.
            const spawnCrew = parentCrewSnapshot(
              latest.sessions.some((item) => item.id === childId)
                ? latest.sessions.map((item) => (item.id === childId ? child : item))
                : [...latest.sessions, child],
              parent.id,
              Number.MAX_SAFE_INTEGER,
            );
            let terminalFailure: "failed" | "timed-out" | "cancelled" | "budget-exceeded" | "interrupted" | undefined;
            const readChildTerminal = ():
              | { status: "failed" | "timed-out" | "cancelled" | "budget-exceeded" | "interrupted"; error?: string }
              | undefined => {
              const recorded = childTerminalRef.current.get(childId);
              if (recorded && (!recorded.correlationId || recorded.correlationId === childCorrelationId)) {
                return { status: recorded.status, ...(recorded.error ? { error: recorded.error } : {}) };
              }
              const liveRun = stateRef.current.sessions.find((item) => item.id === childId)?.agentRun;
              if (
                liveRun &&
                (!liveRun.correlationId || liveRun.correlationId === childCorrelationId) &&
                (liveRun.status === "failed" ||
                  liveRun.status === "timed-out" ||
                  liveRun.status === "cancelled" ||
                  liveRun.status === "budget-exceeded" ||
                  liveRun.status === "interrupted")
              ) {
                return { status: liveRun.status, ...(liveRun.error ? { error: liveRun.error } : {}) };
              }
              return undefined;
            };
            const settleAbortedChild = (aborted: {
              status: "failed" | "timed-out" | "cancelled" | "budget-exceeded" | "interrupted";
              error?: string;
            }) => {
              terminalFailure = aborted.status;
              setState((current) => {
                const currentChild = current.sessions.find((item) => item.id === childId);
                if (!currentChild?.agentRun || (currentChild.agentRun.correlationId && currentChild.agentRun.correlationId !== childCorrelationId)) {
                  return current;
                }
                const rowStatus = lineupStatusForTerminalRun(aborted.status);
                let sessions = applyChildIdleSync(current.sessions, childId, rowStatus, {
                  report: childReportText(currentChild),
                  error: aborted.error ?? aborted.status,
                  correlationId: childCorrelationId,
                });
                const settledChild = sessions.find((item) => item.id === childId);
                const planOutcome = settledChild?.agentRun?.status === "completed" ? "completed" : "failed";
                sessions = settlePlanAssignment(sessions, parent.id, childId, planOutcome, aborted.error ?? aborted.status);
                sessions = sessions.map((item) =>
                  item.id === childId
                    ? applyGoalIdleAndQueue(item, { assistantId, failed: planOutcome === "failed" })
                    : item,
                );
                const admitted = shouldJoinAfterChildSettle(rowStatus)
                  ? joinAdmit(sessions, parent.id, current, plansRef.current)
                  : { sessions };
                queueMicrotask(() => {
                  if (admitted.auditor) sendRef.current(admitted.auditor.brief, { sessionId: admitted.auditor.id, hideUser: true });
                });
                const leases = releaseSessionLeases(current.leases ?? [], childId);
                pathLeasesRef.current = leases;
                return { ...current, sessions: admitted.sessions, leases };
              });
            };
            const markChildFailure = (error: unknown) => {
              const message = error instanceof Error ? error.message : String(error);
              setState((current) => {
                let sessions = applyChildIdleSync(current.sessions, childId, "failed", {
                  report: message,
                  error: message,
                  correlationId: childCorrelationId,
                });
                sessions = settlePlanAssignment(sessions, parent.id, childId, "failed", message);
                const admitted = joinAdmit(sessions, parent.id, current, plansRef.current);
                queueMicrotask(() => {
                  if (admitted.auditor) sendRef.current(admitted.auditor.brief, { sessionId: admitted.auditor.id, hideUser: true });
                });
                const leases = releaseSessionLeases(current.leases ?? [], childId);
                pathLeasesRef.current = leases;
                return { ...current, sessions: admitted.sessions, leases };
              });
            };
            // Filled in when a queued slice's turn comes: who finished first and what they said.
            let afterNote = "";
            let notStarted: string | undefined;
            const runChild = async () => {
              childSettlingRef.current.set(childId, childCorrelationId);
              childTerminalRef.current.delete(childId);
              try {
              const spawnHead = window.workhorse?.gitHead && childCwd
                ? await window.workhorse.gitHead(childCwd)
                : "";
              const spawnChanges = window.workhorse?.listGitChanges && childCwd
                ? await window.workhorse.listGitChanges(childCwd, spawnHead || undefined)
                : [];
              let reply = "";
              const brief = vendorTextForSpawn({
                  seed: spawnSeed,
                  handoff: spawnHandoff,
                  fromTitle: parent.title?.trim() || "another agent",
                  text: afterNote ? `${payload.message}\n\n${afterNote}` : payload.message,
                  folder: childCwd,
                  project: project?.name,
                  slice: payload.description,
                  vendor: vendorDisplayName(spec.provider),
                  constraints: assignedConstraints,
                  skills: assignedSkills.map((name, index) => ({ name, file: assignedSkillFiles[index] ?? "" })).filter((skill) => skill.file),
                  capabilities: assignedCapabilities,
                  paths: assignedPaths,
                  ...(assignedDoneWhen ? { doneWhen: assignedDoneWhen } : {}),
                  ...(assignedVerifyCommand ? { verifyCommand: assignedVerifyCommand } : {}),
                  mission: payload.mission === true,
                  missionIteration: spawnMission,
                  debug: parent.crewModes?.includes("debug") === true,
                });
                const loaded: Array<{ name: string; body: string }> = [];
                if (assignedSkills.length > 0) {
                  const reads: { name: string; text?: string; origin?: string; skillName?: string }[] = [];
                  if (!window.workhorse?.readDeskSkill) {
                    for (const name of assignedSkills) reads.push({ name });
                  } else {
                    const folders = projectFolderPaths(project, folderExists);
                    for (const name of assignedSkills) {
                      const read = await window.workhorse.readDeskSkill(name, folders).catch(() => null);
                      reads.push({
                        name,
                        text: read?.ok ? read.skill?.text : "",
                        origin: read?.ok ? read.skill?.origin : undefined,
                        skillName: read?.ok ? read.skill?.name : undefined,
                      });
                    }
                  }
                  const settled = settleSpawnSkillReads(reads);
                  if (settled.missing.length > 0) {
                    const message = requiredSkillNotInstalled(settled.missing);
                    notStarted = message;
                    markChildFailure(new Error(message));
                    return "";
                  }
                  loaded.push(...settled.loaded);
                }
                const childPrompt = withLoadedSkills(brief, loaded);
                const maxAttempts = 2;
                let lastRetryMessage = "";
                for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
                  try {
                    const attemptChild =
                      attempt === 0
                        ? child
                        : stateRef.current.sessions.find((item) => item.id === childId) ?? child;
                    const attemptText =
                      attempt === 0
                        ? childPrompt
                        : `${childPrompt}\n\nNote: your previous attempt hit a transient error (${lastRetryMessage}). Inspect current files on disk first so you do not redo completed work, and use smaller edits if a large tool call timed out.`;
                    reply = await promptVendor(
                      attemptChild,
                      attemptText,
                      latest.settings.mcpServers,
                      spawnImages,
                      Boolean(priorWorker && payload.mission) || attempt > 0,
                    );
                    break;
                  } catch (error) {
                    const liveRun = stateRef.current.sessions.find((item) => item.id === childId)?.agentRun;
                    if (liveRun?.status === "budget-exceeded") {
                      terminalFailure = "budget-exceeded";
                      recordChildTerminal(childId, childCorrelationId, "budget-exceeded", liveRun.error);
                      throw error;
                    }
                    const msg = error instanceof Error ? error.message : String(error);
                    lastRetryMessage = msg;
                    if (
                      attempt + 1 >= maxAttempts ||
                      readChildTerminal() ||
                      !isRetryableWorkerError(error)
                    ) {
                      throw error;
                    }
                    setState((current) => ({
                      ...current,
                      sessions: current.sessions.map((item) =>
                        item.id === childId
                          ? {
                              ...item,
                              messages: [
                                ...item.messages,
                                {
                                  id: uid("msg"),
                                  role: "system" as const,
                                  kind: "compact" as const,
                                  text: `Transient error (${msg}) — retrying once automatically.`,
                                  createdAt: Date.now(),
                                },
                              ],
                            }
                          : item,
                      ),
                    }));
                    await new Promise((resolve) => setTimeout(resolve, 1_500));
                    if (readChildTerminal()) throw error;
                  }
                }
              const abortedAfterPrompt = readChildTerminal();
              if (abortedAfterPrompt) {
                settleAbortedChild(abortedAfterPrompt);
                return "";
              }
              const liveChild = stateRef.current.sessions.find((item) => item.id === childId);
              const worked = liveChild
                ? turnWorkedAfterAssistant(liveChild.messages, assistantId)
                : false;
              const fallback = settleEmptyAssistantText({
                provider: spec.provider,
                reply,
                existingText: liveChild?.messages.find((entry) => entry.id === assistantId)?.text,
                worked,
              });
              const afterChanges = window.workhorse?.listGitChanges && childCwd
                ? await window.workhorse.listGitChanges(childCwd, spawnHead || undefined)
                : [];
              const changedFiles = workerChangedFiles(spawnChanges, afterChanges);
              const unauthorizedFiles = assignedPaths.length > 0
                ? changedFiles.filter((file) => pathOwnershipViolation({
                    file,
                    owned: assignedPaths,
                    root: childCwd,
                    mode: liveChild?.mode,
                    sandbox: liveChild?.sandbox,
                  }))
                : [];
              const ownershipError = unauthorizedFiles.length > 0
                ? `Path ownership blocked completion: worker changed ${unauthorizedFiles.join(", ")}.`
                : "";
              let verification: import("./types").AgentVerification | undefined;
              let verifyError = "";
              if (assignedVerifyCommand && !ownershipError && !workerReportedBlocked(fallback)) {
                const observed = assessWorkerVerification(liveChild?.messages ?? [], assignedVerifyCommand);
                if (observed) {
                  verification = observed;
                } else if (
                  childCwd &&
                  liveChild?.mode !== "plan" &&
                  liveChild?.sandbox !== "read-only" &&
                  window.workhorse?.runVerifyCommand
                ) {
                  verifyingRunRef.current.add(childId);
                  try {
                    const exec = await window.workhorse.runVerifyCommand({
                      command: assignedVerifyCommand,
                      cwd: childCwd,
                      timeoutMs: 180_000,
                    });
                    verification = verificationFromExec(assignedVerifyCommand, exec);
                  } finally {
                    verifyingRunRef.current.delete(childId);
                  }
                } else {
                  verification = unverifiedResult(assignedVerifyCommand);
                }
                if (verification.status === "failed") {
                  const tail = verification.output?.replace(/\s+/g, " ").trim().slice(-200);
                  verifyError = `Verification failed (exit ${verification.exitCode ?? "?"}): ${verification.command}${tail ? ` — ${tail}` : ""}`;
                }
              }
              const extraError = [ownershipError, verifyError].filter(Boolean).join("\n");
              const finalReport = extraError ? `${fallback}\n\n${extraError}`.trim() : fallback;
              const reportedBlocked =
                workerReportedBlocked(fallback) || Boolean(ownershipError) || verification?.status === "failed";
              const abortedBeforeSave = readChildTerminal();
              if (abortedBeforeSave) {
                settleAbortedChild(abortedBeforeSave);
                return "";
              }
              setState((current) => {
                const currentChild = current.sessions.find((item) => item.id === childId);
                if (!currentChild?.agentRun || (currentChild.agentRun.correlationId && currentChild.agentRun.correlationId !== childCorrelationId)) {
                  return current;
                }
                const alreadyTerminal =
                  currentChild.agentRun.status !== "running" && currentChild.agentRun.status !== "completed"
                    ? { status: currentChild.agentRun.status, error: currentChild.agentRun.error }
                    : readChildTerminal();
                if (
                  alreadyTerminal &&
                  (alreadyTerminal.status === "failed" ||
                    alreadyTerminal.status === "timed-out" ||
                    alreadyTerminal.status === "cancelled" ||
                    alreadyTerminal.status === "budget-exceeded" ||
                    alreadyTerminal.status === "interrupted")
                ) {
                  const terminalStatus = alreadyTerminal.status;
                  terminalFailure = terminalStatus;
                  const rowStatus = lineupStatusForTerminalRun(terminalStatus);
                  let sessions = applyChildIdleSync(current.sessions, childId, rowStatus, {
                    report: childReportText(currentChild),
                    error: alreadyTerminal.error ?? alreadyTerminal.status,
                    correlationId: childCorrelationId,
                  });
                  sessions = settlePlanAssignment(sessions, parent.id, childId, "failed", alreadyTerminal.error ?? alreadyTerminal.status);
                  sessions = sessions.map((item) =>
                    item.id === childId
                      ? applyGoalIdleAndQueue(item, { assistantId, failed: true })
                      : item,
                  );
                  const admitted = shouldJoinAfterChildSettle(rowStatus)
                    ? joinAdmit(sessions, parent.id, current, plansRef.current)
                    : { sessions };
                  queueMicrotask(() => {
                    if (admitted.auditor) sendRef.current(admitted.auditor.brief, { sessionId: admitted.auditor.id, hideUser: true });
                  });
                  const leases = releaseSessionLeases(current.leases ?? [], childId);
                  pathLeasesRef.current = leases;
                  return { ...current, sessions: admitted.sessions, leases };
                }
                const withReply = current.sessions.map((item) =>
                  item.id === childId
                    ? {
                        ...item,
                        agentRun: item.agentRun
                          ? {
                              ...item.agentRun,
                              changedFiles,
                              conflictFiles: overlappingAgentFiles(current.sessions, childId, changedFiles),
                              ...(verification ? { verification } : {}),
                            }
                          : undefined,
                        messages: item.messages.map((entry) =>
                          entry.id === assistantId && !assistantHasVisibleReply(entry.text)
                            ? {
                                ...entry,
                                text: settleEmptyAssistantText({
                                  provider: spec.provider,
                                  reply,
                                  existingText: entry.text,
                                  worked: turnWorkedAfterAssistant(item.messages, assistantId),
                                }),
                              }
                            : entry,
                        ),
                      }
                    : item,
                );
                const outcome = reportedBlocked ? "failed" as const : "completed" as const;
                let sessions = applyChildIdleSync(withReply, childId, outcome, {
                  report: finalReport,
                  ...(reportedBlocked ? { error: ownershipError || verifyError || "Worker reported blocked." } : {}),
                  correlationId: childCorrelationId,
                });
                const settledChild = sessions.find((item) => item.id === childId);
                const actualOutcome = settledChild?.agentRun?.status === "completed" ? ("completed" as const) : ("failed" as const);
                sessions = settlePlanAssignment(sessions, parent.id, childId, actualOutcome, finalReport);
                sessions = sessions.map((item) =>
                  item.id === childId
                    ? applyGoalIdleAndQueue(item, { assistantId, failed: actualOutcome === "failed" })
                    : item,
                );
                const admitted = joinAdmit(sessions, parent.id, current, plansRef.current);
                queueMicrotask(() => {
                  if (admitted.auditor) sendRef.current(admitted.auditor.brief, { sessionId: admitted.auditor.id, hideUser: true });
                });
                const leases = releaseSessionLeases(current.leases ?? [], childId);
                pathLeasesRef.current = leases;
                return { ...current, sessions: admitted.sessions, leases };
              });
              return finalReport;
              } finally {
                if (childSettlingRef.current.get(childId) === childCorrelationId) {
                  childSettlingRef.current.delete(childId);
                }
              }
            };
            /*
             * A slice that comes after others starts when the run named at this
             * request has ended, or a later run on that worker has. A slice
             * already completed then does not release the checker. Failed still
             * blocks the follower. Cancelled does not: start, and put the
             * cancellation in the after brief. A worker stopped while it waited
             * stays stopped.
             */
            const claimDeferredPaths = async (): Promise<string | undefined> => {
              if (!deferredPathClaim) return undefined;
              if (!childCwd || !window.workhorse?.readSourceFile) return "Path ownership is unavailable for this worker folder.";
              const fresh: Array<{ path: string; fingerprint: string }> = [];
              for (const ownedPath of assignedPaths) {
                const source = await window.workhorse.readSourceFile(ownedPath, [childCwd]);
                if (!source || source.directory || source.unreadable) return `Cannot lease path: ${ownedPath}.`;
                fresh.push({ path: ownedPath, fingerprint: fileContentsFingerprint(source.text) });
              }
              const taken = claimSharedFiles({
                leases: releaseSessionLeases(pathLeasesRef.current, childId),
                sessionId: childId,
                isolation,
                role: spawnRole,
                sandbox: callAccess.granted.sandbox,
                files: fresh,
              });
              if (!taken.ok) return taken.error;
              flushSync(() => {
                pathLeasesRef.current = taken.leases;
                setState((current) => ({ ...current, leases: taken.leases }));
              });
              return undefined;
            };
            const startWhenReady = async (): Promise<string> => {
              let finished: Array<{
                id: string;
                name: string;
                status: string;
                report: string;
                run: PredecessorRun;
                changedFiles?: string[];
              }> = [];
              if (waitingOn.length > 0) {
                const deadline = Date.now() + AFTER_WAIT_MS;
                const readFinished = () => {
                  const sessionsNow = stateRef.current.sessions;
                  const rows = sessionsNow.find((session) => session.id === parent.id)?.lineup?.rows ?? [];
                  return waitingOn.map((item) => {
                    const earlier = sessionsNow.find((session) => session.id === item.id);
                    const run: PredecessorRun = earlier ? predecessorRun(earlier.agentRun) : { status: "completed" };
                    return {
                      id: item.id,
                      name: item.name,
                      status: run.status ?? "",
                      run,
                      report: rows.find((row) => row.childId === item.id)?.report ?? childReportText(earlier) ?? "",
                      ...(earlier?.agentRun?.changedFiles?.length ? { changedFiles: earlier.agentRun.changedFiles } : {}),
                    };
                  });
                };
                finished = readFinished();
                while (finished.some((item) => predecessorStillWaiting(item.run, afterSeen.get(item.id))) && Date.now() < deadline) {
                  await new Promise((resolve) => setTimeout(resolve, AFTER_POLL_MS));
                  finished = readFinished();
                }
                const open = finished.filter((item) => predecessorStillWaiting(item.run, afterSeen.get(item.id)));
                notStarted = open.length > 0
                  ? `Did not start: ${open.map((item) => item.name).join(", ")} had not finished after ${Math.round(AFTER_WAIT_MS / 3_600_000)} hours.`
                  : afterBlockedReason(finished);
                if (notStarted) {
                  markChildFailure(new Error(notStarted));
                  return "";
                }
                if (stateRef.current.sessions.find((session) => session.id === childId)?.agentRun?.status !== "running") return "";
              }
              const claimError = await claimDeferredPaths();
              if (claimError) {
                notStarted = claimError;
                markChildFailure(new Error(claimError));
                return "";
              }
              if (waitingOn.length > 0) {
                afterNote = afterBriefFor(finished);
                setState((current) => ({
                  ...current,
                  sessions: current.sessions.map((session) =>
                    session.id === parent.id && session.lineup
                      ? { ...session, lineup: setLineupRowStatus(session.lineup, childId, "running") }
                      : session,
                  ),
                }));
              }
              return runChild();
            };
            if (!waitForReply) {
              const startedBoard = boundLinkReply({
                crew: spawnCrew,
                lineup: lineupSnapshot(
                  addLineupRow(parent.lineup ?? emptyLineup(childCwd, startedAt), {
                    childId,
                    title: spec.title,
                    slice: payload.description?.trim() || spec.title,
                    folder: childCwd,
                    vendor: vendorDisplayName(spec.provider),
                    ...(spawnModelLabel ? { model: spawnModelLabel } : {}),
                    status: waitingAtStart ? "queued" : "running",
                    startedAt,
                    ...(planStepId ? { planStepId } : {}),
                    ...(rationale ? { rationale } : {}),
                    ...(assignedPaths.length > 0 ? { paths: assignedPaths } : {}),
                  }, undefined, spawnMission),
                ),
              });
              await replyAsk({
                text: JSON.stringify(
                  {
                    started: true,
                    // A label, not the brief. A mission names its workers after
                    // its objective, so this field carried the whole task text
                    // back to the caller that had just sent it.
                    title: linkLabel(spec.title),
                    childSessionId: childId,
                    folder: childCwd,
                    lineup: startedBoard.lineup,
                    worker: workerName,
                    // Which bot took the slice, so the caller never has to infer it.
                    bot: [vendorDisplayName(spec.provider), spawnModelLabel].filter(Boolean).join(" · "),
                    reused: Boolean(priorWorker),
                    crew: startedBoard.crew,
                    crewCount: startedBoard.crewCount,
                    access: accessReceipt,
                    routingMode: routedWorkerIsRouted ? "auto" : "manual",
                    ...(routedWorkerIsRouted && selectedRouteDecision ? { routingDecision: selectedRouteDecision } : {}),
                    ...(waitingAtStart ? { waitingFor: waitingOn.map((item) => item.name) } : {}),
                    howToUse: spawnContinuationHowToUse(
                      workerName,
                      Boolean(priorWorker),
                      waitingAtStart ? waitingOn.map((item) => item.name) : [],
                    ),
                  },
                  null,
                  2,
                ),
              });
              void startWhenReady().catch(markChildFailure);
              return;
            }
            let fallback = "";
            try {
              fallback = await startWhenReady();
            } catch (error) {
              markChildFailure(error);
              throw error;
            }
            if (notStarted) {
              await replyAsk({ error: notStarted });
              return;
            }
            if (terminalFailure) {
              const failed = stateRef.current.sessions.find((item) => item.id === childId);
              await replyAsk({
                error: failed?.agentRun?.error || `Worker ended ${terminalFailure}.`,
              });
              return;
            }
            const finished = stateRef.current.sessions.find((item) => item.id === childId);
            const finishedBoard = boundLinkReply({
              crew: parentCrewSnapshot(stateRef.current.sessions, parent.id, Number.MAX_SAFE_INTEGER),
            });
            await replyAsk({
              text: JSON.stringify(
                {
                  completed: true,
                  childSessionId: childId,
                  worker: finished?.workerName ?? workerName,
                  title: linkLabel(finished?.title ?? spec.title),
                  provider: finished?.provider ?? spec.provider,
                  model: finished?.model ?? spec.model,
                  effort: finished?.effort ?? null,
                  access: accessReceipt,
                  exclusions: finished?.agentRun?.exclusions ?? effectiveExclusions,
                  routingMode: finished?.routingMode ?? (selectedRouteDecision ? "auto" : "manual"),
                  ...(finished?.routingDecision ?? selectedRouteDecision
                    ? { routingDecision: finished?.routingDecision ?? selectedRouteDecision }
                    : {}),
                  crew: finishedBoard.crew,
                  crewCount: finishedBoard.crewCount,
                  report: fallback,
                },
                null,
                2,
              ),
            });
            return;
          }

          const target = latest.sessions.find((item) => item.id === payload.toSessionId);
          const from = parent ?? latest.sessions.find((item) => item.id === payload.fromSessionId);
          const canReachHiddenTarget = Boolean(
            target && from && sameSessionCrew(latest.sessions, from.id, target.id),
          );
          if (!target || (isHiddenSession(target) && !canReachHiddenTarget) || target.archivedAt) {
            await replyAsk({ error: "that chat is not available" });
            return;
          }
          if (vendorSendTarget(target.provider) === "preview") {
            await replyAsk({ error: `${providerById(target.provider).name} is not connected yet` });
            return;
          }
          const askHold = vendorCallBlocked({
            session: { ...target, parentId: from?.id },
            settings: latest.settings,
            plans: latest.deskPlans ?? plansRef.current,
            permits: latest.watchPermits,
            usage: latest.usage,
            dayMarks: latest.watchDayMarks,
          });
          if (askHold && from) {
            const catalog = deskCallCatalog({
              settings: latest.settings,
              usage: latest.usage,
              plans: latest.deskPlans ?? plansRef.current,
              permits: latest.watchPermits,
              dayMarks: latest.watchDayMarks,
            });
            const row = deskCallRowFor(catalog, {
              provider: target.provider,
              customBotId: target.customBotId,
              name: target.title,
            });
            if (row && vendorOverrideNeeded(row)) {
              const requestId = uid("perm");
              elevatePeerReply.current.set(requestId, result => window.workhorse?.replyPeerAsk({ id: payload.id, ...result }));
              setState((current) => ({
                ...current,
                pending: enqueuePermission(current.pending, {
                  id: requestId,
                  sessionId: from.id,
                  provider: from.provider,
                  tool: "workhorse_request_vendor",
                  detail: row.reason || `${row.name} will answer from another sidebar chat.`,
                  kind: "vendor",
                  vendor: { provider: row.provider, name: row.name, status: "day_bank", key: row.id },
                }),
                sessions: current.sessions.map((item) =>
                  item.id === from.id ? { ...item, status: "needs-input" } : item,
                ),
              }));
              return;
            }
            setState((current) => ({
              ...current,
              sessions: applyFailedPeerAsk(current.sessions, {
                parentId: from.id,
                childId: target.id,
                targetTitle: target.title,
                error: askHold,
              }),
            }));
            await replyAsk({ error: askHold });
            return;
          }
          if (askHold) {
            await replyAsk({ error: askHold });
            return;
          }
          const fromTitle = from?.title?.trim() || "another chat";
          const prompt = formatPeerPrompt(fromTitle, payload.message);
          const assistantId = uid("msg");
          grokAssistantId.current[target.id] = assistantId;
          const startedAt = Date.now();
          const peerCorrelationId = payload.traceId || (from ? learningTurns.current[from.id]?.correlationId : undefined) || payload.id || uid("corr");
          learningTurns.current[target.id] = { correlationId: peerCorrelationId, agentRunId: assistantId, toolIds: [] };
          emitLearningEvent({
            id: learningEvidenceId("execution", assistantId),
            kind: "execution",
            actorClass: "agent",
            projectId: target.projectId,
            sessionId: target.id,
            provider: target.provider,
            model: target.model,
            effort: target.effort,
            correlationId: peerCorrelationId,
            agentRunId: assistantId,
            payload: { summary: `${target.provider} ${target.model} peer call started`, status: "started", peerCall: true },
          });
          setState((current) => ({
            ...current,
            sessions: current.sessions.map((item) => {
              if (from && item.id === from.id && item.id !== target.id) {
                return {
                  ...item,
                  messages: [
                    ...item.messages,
                    {
                      id: uid("msg"),
                      role: "system" as const,
                      kind: "subagent" as const,
                      fromTitle: target.title,
                      subagentSessionId: target.id,
                      toolCallId: payload.id,
                      toolStatus: "running",
                      text: target.title,
                      createdAt: startedAt,
                      correlationId: peerCorrelationId,
                    },
                  ],
                };
              }
              if (item.id !== target.id) return item;
              return {
                ...item,
                status: "running",
                agentRun: item.agentRun
                  ? continueWorkerRun(item.agentRun, { now: startedAt, correlationId: peerCorrelationId })
                  : undefined,
                messages: [
                  ...item.messages,
                  {
                    id: uid("msg"),
                    role: "user" as const,
                    kind: "peer" as const,
                    fromTitle,
                    peerFromSessionId: from?.id,
                    correlationId: peerCorrelationId,
                    text: payload.message.trim(),
                    createdAt: startedAt,
                    ...brainStamp(target),
                  },
                  { id: assistantId, role: "assistant", text: "", createdAt: startedAt, correlationId: peerCorrelationId, ...brainStamp(target) },
                ],
              };
            }),
          }));
          const runPeer = async () => {
            const reply = await promptVendor(target, prompt, stateRef.current.settings.mcpServers);
            const liveTarget = stateRef.current.sessions.find((item) => item.id === target.id);
            const fallback = settleEmptyAssistantText({
              provider: target.provider,
              reply,
              existingText: liveTarget?.messages.find((entry) => entry.id === assistantId)?.text,
              worked: liveTarget ? turnWorkedAfterAssistant(liveTarget.messages, assistantId) : false,
            });
            const finishedAt = Date.now();
            setState((current) => ({
              ...current,
              sessions: withSubagentStatus(
                current.sessions.map((item) =>
                  item.id === target.id
                    ? {
                        ...item,
                        status: "idle",
                        agentRun: item.agentRun
                          ? { ...item.agentRun, status: "completed" as const, finishedAt, error: undefined }
                          : undefined,
                        messages: item.messages.map((entry) =>
                          entry.id === assistantId && !assistantHasVisibleReply(entry.text)
                            ? {
                                ...entry,
                                text: settleEmptyAssistantText({
                                  provider: target.provider,
                                  reply,
                                  existingText: entry.text,
                                  worked: turnWorkedAfterAssistant(item.messages, assistantId),
                                }),
                              }
                            : entry,
                        ),
                      }
                    : item,
                ),
                target.id,
                "completed",
                { correlationId: peerCorrelationId, toolCallId: payload.id },
              ),
            }));
            return fallback;
          };
          if (payload.wait === false) {
            await replyAsk({
              text: JSON.stringify(
                {
                  accepted: true,
                  childSessionId: target.id,
                  worker: target.workerName,
                  provider: target.provider,
                  model: target.model,
                  effort: target.effort,
                  routingMode: target.routingMode ?? "manual",
                  ...(target.routingDecision ? { routingDecision: target.routingDecision } : {}),
                  status: "running",
                  howToUse: "Accepted. Stop this turn. The desk journals the reply and wakes the parent chat. Later, workhorse_agent_status on this chat.",
                },
                null,
                2,
              ),
            });
            void runPeer().catch((error) => {
              const message = error instanceof Error ? error.message : String(error);
              setState((current) => ({
                ...current,
                sessions: applyFailedPeerAsk(
                  current.sessions.map((item) =>
                    item.id === target.id && item.agentRun
                      ? {
                          ...item,
                          status: "idle" as const,
                          agentRun: { ...item.agentRun, status: "failed" as const, finishedAt: Date.now(), error: message },
                        }
                      : item,
                  ),
                  {
                    parentId: from?.id,
                    childId: target.id,
                    targetTitle: target.title,
                    error: message,
                    correlationId: peerCorrelationId,
                    toolCallId: payload.id,
                  },
                ),
              }));
            });
            return;
          }
          const fallback = await runPeer();
          await replyAsk({ text: fallback });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const childId = payload.childSessionId || payload.toSessionId;
          const latest = stateRef.current;
          const target = latest.sessions.find((item) => item.id === childId);
          setState((current) => {
            let failed = applyFailedPeerAsk(
              applyChildIdleSync(
                current.sessions.map((item) =>
                  item.id === payload.toSessionId || item.id === payload.childSessionId
                    ? {
                        ...item,
                        status: "idle" as const,
                        agentRun: item.agentRun
                          ? {
                              ...item.agentRun,
                              status: "failed" as const,
                              finishedAt: Date.now(),
                              error: message,
                            }
                          : undefined,
                      }
                    : item,
                ),
                childId,
                "failed",
                { error: message },
              ),
              {
                parentId: payload.fromSessionId,
                childId,
                targetTitle: target?.title,
                error: message,
                correlationId: payload.traceId || payload.id,
                toolCallId: payload.id,
              },
            );
            const parentId = payload.fromSessionId || target?.parentId;
            if (parentId && childId) failed = settlePlanAssignment(failed, parentId, childId, "failed", message);
            const admitted = parentId ? joinAdmit(failed, parentId, current, plansRef.current) : { sessions: failed };
            queueMicrotask(() => {
              if (admitted.auditor) sendRef.current(admitted.auditor.brief, { sessionId: admitted.auditor.id, hideUser: true });
            });
            return {
              ...current,
              sessions: admitted.sessions,
            };
          });
          await replyAsk({ error: message });
        }
      })();
    });
  }, []);

  /** Caller cancel still shares this path. The desk does not fire it for a runtime limit. */
  const stopWorker = useCallback((childSessionId: string, reason: "timed-out" | "cancelled") => {
    const child = stateRef.current.sessions.find((session) => session.id === childSessionId);
    // A worker waiting on a card is mid-turn too. Stopped only when running,
    // it was marked cancelled while its vendor sat on the request and its card
    // stayed in the inbox for a worker nobody could resume.
    if (child && vendorTurnIsLive(child)) cancelVendorSession(child);
    if (child) {
      recordChildTerminal(
        childSessionId,
        child.agentRun?.correlationId,
        reason,
        reason === "timed-out" ? "Subagent exceeded its runtime limit." : "Subagent was cancelled.",
      );
    }
    setState((current) => {
      const rowStatus = reason === "timed-out" ? "timed-out" as const : "cancelled" as const;
      // The stop names the run it was aimed at. If the worker has been reused
      // since, the new slice is not the one the caller asked to stop.
      let sessions = applyChildIdleSync(current.sessions, childSessionId, rowStatus, {
        error: reason === "timed-out" ? "Subagent exceeded its runtime limit." : "Subagent was cancelled.",
        ...(child?.agentRun?.correlationId ? { correlationId: child.agentRun.correlationId } : {}),
        ...(child?.agentRun?.startedAt !== undefined ? { runStartedAt: child.agentRun.startedAt } : {}),
      });
      const parentId = child?.parentId;
      if (parentId) sessions = settlePlanAssignment(sessions, parentId, childSessionId, "failed", reason);
      const admitted =
        parentId && shouldJoinAfterChildSettle(rowStatus)
          ? joinAdmit(sessions, parentId, current, plansRef.current)
          : { sessions };
      queueMicrotask(() => {
        if (admitted.auditor) sendRef.current(admitted.auditor.brief, { sessionId: admitted.auditor.id, hideUser: true });
      });
      return {
        ...current,
        sessions: admitted.sessions,
        pending: current.pending.filter((item) => item.sessionId !== childSessionId),
      };
    });
  }, []);

  useEffect(() => {
    if (!window.workhorse?.onPeerCancel) return;
    return window.workhorse.onPeerCancel(({ childSessionId, reason }) => stopWorker(childSessionId, reason));
  }, [stopWorker]);

  useEffect(() => {
    const flushStreams = () => {
      if (
        Object.keys(grokChunkQueue.current).length === 0 &&
        Object.keys(grokThoughtQueue.current).length === 0
      ) {
        return;
      }
      setState((current) => {
        const drained = applyStreamQueues({
          sessions: current.sessions,
          chunkQueue: grokChunkQueue.current,
          chunkTextModes: grokChunkTextModes.current,
          thoughtQueue: grokThoughtQueue.current,
          thoughtTextModes: grokThoughtTextModes.current,
          assistantIdFor: (sessionId, session) =>
            grokAssistantId.current[sessionId] ??
            [...session.messages].reverse().find((message) => message.role === "assistant")?.id,
        });
        grokChunkQueue.current = drained.chunkQueue;
        grokChunkTextModes.current = drained.chunkTextModes;
        grokThoughtQueue.current = drained.thoughtQueue;
        grokThoughtTextModes.current = drained.thoughtTextModes;
        return drained.changed ? { ...current, sessions: drained.sessions } : current;
      });
    };
    const streamCommits = createStreamCommitScheduler(flushStreams, {
      frame: (run) => requestAnimationFrame(run),
      cancelFrame: (handle) => cancelAnimationFrame(handle),
    });
    const armTurnIdle = (sessionId: string, delayMs: number) => {
      const handle = turnIdleTimer.current[sessionId];
      if (handle) window.clearTimeout(handle);
      turnIdleTimer.current[sessionId] = window.setTimeout(() => {
        delete turnIdleTimer.current[sessionId];
        pendingIdleClose.current[sessionId]?.();
      }, delayMs);
    };
    const noteTrailingTurnActivity = (sessionId: string) => {
      // A timer without a pending close cannot return a revived chat to idle.
      if (!pendingIdleClose.current[sessionId]) return;
      const session = stateRef.current.sessions.find((item) => item.id === sessionId);
      const assistantId = grokAssistantId.current[sessionId];
      const canRevive = Boolean(
        session &&
          shouldReviveIdleTurn({
            status: session.status,
            assistantId,
            messages: session.messages,
          }),
      );
      if (canRevive) {
        setState((current) => ({
          ...current,
          sessions: current.sessions.map((item) => {
            if (item.id !== sessionId) return item;
            return {
              ...item,
              status: "running" as const,
              messages: item.messages.map((message) =>
                assistantId && message.id === assistantId && isDeskAssistantNotice(message.text)
                  ? { ...message, text: "" }
                  : message,
              ),
            };
          }),
        }));
        if (turnIdleStopReason.current[sessionId] === undefined) {
          turnIdleStopReason.current[sessionId] = "end_turn";
        }
      }
      armTurnIdle(sessionId, TURN_IDLE_AFTER_TRAILING_MS);
    };
    const raiseBrowserAccess = (sessionId: string, tool: string) => {
      const owner = stateRef.current.sessions.find((item) => item.id === sessionId);
      if (browserControlRefusal({ permissionMode: owner?.mode, sandbox: owner?.sandbox })) return;
      if (!chromeAccessPromptForBrowserTool(tool, owner?.chromeAccess, stateRef.current.settings.chromeAlways)) return;
      if (stateRef.current.chromeAccessPrompt?.sessionId === sessionId) return;
      promptChromeAccess(sessionId, tool);
      void window.workhorse?.backgroundBrowserEnsure?.({
        sessionId,
        name: tool,
        permissionMode: owner?.mode,
        sandbox: owner?.sandbox,
      });
    };
    const apply = (event: GrokBridgeEvent) => {
      try {
      if (stalePromptEvent(event.type, event.assistantId, grokAssistantId.current[event.sessionId])) {
        receipts.ignored.stale++;
        return;
      }
      if (event.type === "dispatch") {
        receipts.dispatch(event);
        return;
      }
      if (event.type === "context-ack") {
        receipts.applied(event.sessionId, event.model, event.requested, event.effective);
        return;
      }
      const stopped = event.type === "done" && event.stopReason === "cancelled";
      const draining = Boolean(pendingIdleClose.current[event.sessionId]);
      if (!receipts.observe(event.sessionId, event.assistantId, event.type, stopped, draining)) return;
      const redirectedId = event.assistantId ? undefined : redirectedAssistant.current[event.sessionId];
      if (
        shouldIgnoreRedirectedCancel({
          eventType: event.type,
          stopReason: event.type === "done" ? event.stopReason : undefined,
          redirectedAssistantId: redirectedId,
        })
      ) {
        delete redirectedAssistant.current[event.sessionId];
        return;
      }
      if (event.type === "done" || event.type === "error") {
        delete redirectedAssistant.current[event.sessionId];
      }
      const goalHalted = goalHaltedSessions.current.has(event.sessionId);
      const terminal = vendorTerminalAction({
        halted: goalHalted,
        eventType: event.type,
        eventAssistantId: event.assistantId,
        liveAssistantId: grokAssistantId.current[event.sessionId],
      });
      if (terminal === "ignore") return;
      if (terminal === "consume-halt-then-forward") {
        streamCommits.flushNow();
        goalHaltedSessions.current.delete(event.sessionId);
        const haltedAssistantId = grokAssistantId.current[event.sessionId];
        const pending = goalForwardAfterHalt.current[event.sessionId];
        delete goalForwardAfterHalt.current[event.sessionId];
        setState((current) => ({
          ...current,
          sessions: current.sessions.map((session) =>
            session.id === event.sessionId
              ? {
                  ...session,
                  status: "idle" as const,
                  messages: session.messages.filter((message) =>
                    message.id !== haltedAssistantId || Boolean(message.text.trim() || message.thought?.trim()),
                  ),
                }
              : session,
          ),
        }));
        if (pending) {
          queueMicrotask(() => {
            sendRef.current(pending.text, {
              images: pending.images,
              hideUser: pending.hideUser,
              sessionId: event.sessionId,
              afterGoalHalt: true,
            });
          });
        }
        return;
      }
      // Tokens buffer into the existing per-session queues and flush once a
      // frame. Everything else forces a drain first so permission, tools, and
      // turn-end never race a pending rAF.
      if (event.type === "chunk") {
        if (!event.text) return;
        grokChunkQueue.current[event.sessionId] = mergeStreamChunk(
          grokChunkQueue.current[event.sessionId] ?? "",
          event.text,
          event.textMode,
        );
        grokChunkTextModes.current[event.sessionId] = event.textMode;
        noteTrailingTurnActivity(event.sessionId);
        streamCommits.request();
        return;
      }
      if (event.type === "thought") {
        if (!event.text) return;
        grokThoughtQueue.current[event.sessionId] = mergeThoughtText(
          grokThoughtQueue.current[event.sessionId] ?? "",
          event.text,
          event.textMode,
        );
        grokThoughtTextModes.current[event.sessionId] = event.textMode;
        noteTrailingTurnActivity(event.sessionId);
        streamCommits.request();
        return;
      }
      streamCommits.flushNow();
      if (event.type === "commands") {
        setState((current) => ({
          ...current,
          sessions: current.sessions.map((session) =>
            session.id === event.sessionId ? { ...session, grokCommands: event.commands } : session,
          ),
        }));
        return;
      }
      if (event.type === "title") {
        // Free vendor metadata (generated_title / session_info_update / summary.json /
        // session/new display names). Never bill a model. It may replace the initial
        // placeholder once; later metadata cannot retitle a task in progress.
        setState((current) => {
          const owner = current.sessions.find((item) => item.id === event.sessionId);
          if (!owner || !titleAcceptsVendor(owner, event.title)) return current;
          const sessions = autoRenameChat(current.sessions, event.sessionId, event.title);
          return sessions ? { ...current, sessions } : current;
        });
        return;
      }
      if (event.type === "vendor-models") {
        refreshVendorModels();
        return;
      }
      if (event.type === "vendor-session") {
        setState((current) => ({
          ...current,
          sessions: current.sessions.map((session) =>
            session.id === event.sessionId
              ? {
                  ...session,
                  vendorSessionId: event.vendorSessionId,
                  vendorProvider: session.provider,
                  ...(event.opened === "session/new" ? { vendorTasks: undefined } : {}),
                }
              : session,
          ),
        }));
        return;
      }
      if (event.type === "background-task") {
        const { sessionId: _sessionId, type: _type, ...task } = event;
        setState((current) => ({
          ...current,
          sessions: current.sessions.map((session) =>
            session.id === event.sessionId
              ? { ...session, vendorTasks: applyVendorBackgroundTask(session.vendorTasks, task) }
              : session,
          ),
        }));
        return;
      }
      if (event.type === "tool") {
        noteTrailingTurnActivity(event.sessionId);
        raiseBrowserAccess(event.sessionId, event.title);
        const owner = stateRef.current.sessions.find((item) => item.id === event.sessionId);
        const turn = learningTurns.current[event.sessionId];
        if (turn && event.toolCallId && !turn.toolIds.includes(event.toolCallId)) turn.toolIds.push(event.toolCallId);
        if (turn && toolIsFinished(event.status)) {
          const category = /\b(test|verify|check|lint|build)\b/i.test(`${event.title} ${event.detail}`)
            ? "verification"
            : /\b(write|edit|create|patch|render|export|save|screenshot)\b/i.test(event.title)
              ? "artifact"
              : "tool";
          emitLearningEvent({
            id: learningEvidenceId("tool", turn.agentRunId, event.toolCallId),
            kind: "tool",
            actorClass: "agent",
            projectId: owner?.projectId,
            sessionId: event.sessionId,
            provider: owner?.provider,
            model: owner?.model,
            effort: owner?.effort,
            correlationId: turn.correlationId,
            agentRunId: turn.agentRunId,
            toolIds: [event.toolCallId],
            payload: {
              summary: `${event.title} ${event.status}`,
              title: event.title,
              status: event.status,
              detail: event.detail,
              category,
            },
          });
        }
        setState((current) => ({
          ...current,
          sessions: current.sessions.map((session) =>
            session.id === event.sessionId
              ? {
                  ...session,
                  messages: upsertToolMessage(session.messages, {
                    toolCallId: event.toolCallId,
                    title: event.title,
                    status: event.status,
                    detail: event.detail,
                  }),
                  ledger:
                    toolIsFinished(event.status) && event.toolCallId
                      ? appendLiveTool(session.ledger, {
                          callId: event.toolCallId,
                          name: event.title,
                          // A finished event's detail is not reliably the original input;
                          // it can be a result or status preview. Do not label it as arguments.
                          result: event.detail,
                        })
                      : session.ledger,
                }
              : session,
          ),
        }));
        const status = (event.status ?? "").toLowerCase().replaceAll("_", " ");
        if (!toolIsFinished(event.status) && isWriteToolTitle(event.title)) {
          const filePath = writePathFromToolEvent(event.title, event.detail, event.toolCallId);
          if (filePath) void window.workhorse?.captureRewindFile?.(event.sessionId, filePath);
        }
        if (toolIsFinished(event.status) && status !== "completed" && status !== "complete" && isWriteToolTitle(event.title)) {
          const pending = approvedPathWrites.current.get(event.sessionId) ?? [];
          const reportedPath = writePathFromToolEvent(event.title, event.detail, event.toolCallId);
          const pendingIndex = reportedPath
            ? pending.findIndex((item) =>
                leasePathForWrite(item.path, item.root).toLowerCase() ===
                leasePathForWrite(reportedPath, item.root).toLowerCase())
            : pending.length === 1 ? 0 : -1;
          if (pendingIndex >= 0) {
            const remaining = pending.filter((_, index) => index !== pendingIndex);
            if (remaining.length > 0) approvedPathWrites.current.set(event.sessionId, remaining);
            else approvedPathWrites.current.delete(event.sessionId);
          }
        }
        if ((status === "completed" || status === "complete") && toolIsFinished(event.status)) {
          snapshotWriteInstance(stateRef.current, event.sessionId, event.title, event.detail, event.toolCallId);
          const owner = stateRef.current.sessions.find((item) => item.id === event.sessionId);
          const pending = approvedPathWrites.current.get(event.sessionId) ?? [];
          if (owner && pending.length > 0 && isWriteToolTitle(event.title)) {
            const reportedPath = writePathFromToolEvent(event.title, event.detail, event.toolCallId);
            const pendingIndex = reportedPath
              ? pending.findIndex((item) =>
                  leasePathForWrite(item.path, item.root).toLowerCase() ===
                  leasePathForWrite(reportedPath, item.root).toLowerCase())
              : pending.length === 1 ? 0 : -1;
            if (pendingIndex >= 0) {
              const approved = pending[pendingIndex]!;
              const remaining = pending.filter((_, index) => index !== pendingIndex);
              if (remaining.length > 0) approvedPathWrites.current.set(event.sessionId, remaining);
              else approvedPathWrites.current.delete(event.sessionId);
              if (window.workhorse?.readSourceFile) {
                const refreshKey = `${event.sessionId}:${leasePathForWrite(approved.path, approved.root).toLowerCase()}`;
                const priorRefresh = pathFingerprintRefreshes.current.get(refreshKey) ?? Promise.resolve();
                const refresh = priorRefresh.catch(() => undefined).then(async () => {
                  const source = await window.workhorse!.readSourceFile!(approved.path, approved.root ? [approved.root] : []);
                  if (!source || source.directory || source.unreadable) return;
                  const leases = refreshSharedFileFingerprint({
                    leases: pathLeasesRef.current,
                    sessionId: event.sessionId,
                    path: approved.path,
                    root: approved.root,
                    fingerprint: fileContentsFingerprint(source.text),
                  });
                  if (leases === pathLeasesRef.current) return;
                  pathLeasesRef.current = leases;
                  setState((current) => ({ ...current, leases }));
                }).catch(() => undefined);
                pathFingerprintRefreshes.current.set(refreshKey, refresh);
                void refresh.finally(() => {
                  if (pathFingerprintRefreshes.current.get(refreshKey) === refresh) {
                    pathFingerprintRefreshes.current.delete(refreshKey);
                  }
                });
              }
            }
          }
          if (isParentTakeoverTool(event.title)) {
            setState((current) => {
              const sessions = recordParentTakeover(
                current.sessions,
                event.sessionId,
                `Parent applied ${event.title} after handing the work to Workhorse.`,
              );
              return sessions === current.sessions ? current : { ...current, sessions };
            });
          }
        }
        return;
      }
      if (event.type === "compact") {
        setState((current) => ({
          ...current,
          sessions: current.sessions.map((session) => {
            if (session.id !== event.sessionId) return session;
            const contextUsed = applyCompactUsage(session.contextUsed, event);
            return {
              ...session,
              contextUsed,
              ledger: recordLiveCompact(session.ledger, {
                id: uid("msg"),
                text: formatCompactLine({ ...event, contextUsed }),
              }),
              messages: upsertCompactMessage(session.messages, { ...event, contextUsed }),
            };
          }),
        }));
        return;
      }
      if (event.type === "permission") {
        raiseBrowserAccess(event.sessionId, event.tool);
        if (event.rawTool) raiseBrowserAccess(event.sessionId, event.rawTool);
        const owner = stateRef.current.sessions.find((item) => item.id === event.sessionId);
        const provider =
          owner?.provider === "codex" ||
          owner?.provider === "claude" ||
          owner?.provider === "cursor" ||
          owner?.provider === "gemini" ||
          owner?.provider === "custom"
            ? owner.provider
            : "grok";
        const ownedPaths = owner?.agentRun?.paths ?? [];
        // ACP write/edit requests are the only pre-write path chokepoint the
        // renderer receives. Path-owned workers run in Ask mode so these are
        // checked against the desk lease before normal permission policy.
        // Always with Sandbox Off or Workspace skips that allowlist. Ask,
        // accept-edits, read-only, and strict still match the slice list.
        // An opaque shell command has no reliable target path; changed-file
        // review remains the backstop for vendors that report only the shell.
        if (owner && ownedPaths.length > 0 && isWriteToolTitle(event.tool)) {
          if (!pathPermissionPreflight.current.has(event.requestId)) {
            const writePath = event.path || writePathFromToolEvent(event.tool, event.detail, event.requestId);
            const deny = (reason: string) => {
              if (provider === "codex") void window.workhorse?.codexAnswerPermission?.(event.requestId, "deny");
              else if (provider === "claude") void window.workhorse?.claudeAnswerPermission?.(event.requestId, "deny");
              else if (provider === "cursor") void window.workhorse?.cursorAnswerPermission?.(event.requestId, "deny");
              else if (provider === "gemini") void window.workhorse?.geminiAnswerPermission?.(event.requestId, "deny");
              else if (provider === "custom") void window.workhorse?.customAnswerPermission?.(event.requestId, "deny");
              else void window.workhorse?.grokAnswerPermission?.(event.requestId, "deny");
              setState((current) => ({
                ...current,
                sessions: current.sessions.map((session) =>
                  session.id === owner.id
                    ? {
                        ...session,
                        status: permissionResumeStatus({ hasOtherPending: false, agentRun: session.agentRun }),
                        messages: [
                          ...session.messages,
                          { id: uid("msg"), role: "system" as const, text: reason, createdAt: Date.now() },
                        ],
                      }
                    : session,
                ),
              }));
            };
            const project = stateRef.current.projects.find((item) => item.id === owner.projectId);
            const root = callerExecutionFolder(
              owner,
              project ? primaryFolder(project, folderExists)?.path ?? "" : "",
            );
            if (alwaysSkipsPathAllowlist({
              mode: owner.mode,
              sandbox: owner.sandbox,
            })) {
              if (writePath) {
                const pending = approvedPathWrites.current.get(owner.id) ?? [];
                approvedPathWrites.current.set(owner.id, [...pending, { path: writePath, root }]);
              }
              pathPermissionPreflight.current.add(event.requestId);
              apply(event);
              return;
            }
            if (!writePath || !window.workhorse?.readSourceFile) {
              deny("Path ownership blocked a write whose target path could not be verified.");
              return;
            }
            const refreshKey = `${owner.id}:${leasePathForWrite(writePath, root).toLowerCase()}`;
            const pendingRefresh = pathFingerprintRefreshes.current.get(refreshKey) ?? Promise.resolve();
            void pendingRefresh.then(() => window.workhorse!.readSourceFile!(writePath, root ? [root] : [])).then((source) => {
              const decision = assertAgentPathWrite({
                leases: pathLeasesRef.current,
                sessionId: owner.id,
                paths: ownedPaths,
                path: writePath,
                root,
                currentFingerprint: fileContentsFingerprint(source?.text ?? ""),
                role: owner.agentRun?.role,
                mode: owner.mode,
                sandbox: owner.sandbox,
              });
              if (!decision.ok) {
                deny(decision.error);
                return;
              }
              const pending = approvedPathWrites.current.get(owner.id) ?? [];
              approvedPathWrites.current.set(owner.id, [...pending, { path: writePath, root }]);
              pathPermissionPreflight.current.add(event.requestId);
              apply(event);
            }).catch(() => deny(`Path ownership could not verify ${writePath}.`));
            return;
          }
          pathPermissionPreflight.current.delete(event.requestId);
        }
        const eventVendor =
          "vendor" in event && event.vendor && typeof event.vendor === "object"
            ? (event.vendor as { provider?: string; name?: string; status?: string })
            : undefined;
        if (eventVendor && owner) {
          const catalog = deskCallCatalog({
            settings: stateRef.current.settings,
            usage: stateRef.current.usage,
            plans: plansRef.current,
            permits: stateRef.current.watchPermits,
            dayMarks: stateRef.current.watchDayMarks,
          });
          const row = deskCallRowFor(catalog, {
            provider: eventVendor.provider,
            name: eventVendor.name,
          });
          const vendorStatus =
            row?.status === "day_bank" || row?.status === "spent" || row?.status === "disabled"
              ? row.status
              : "ok";
          const vendorName = row?.name || eventVendor.name || "that vendor";
          const vendorProvider =
            row?.provider ||
            (eventVendor.provider === "codex" || eventVendor.provider === "claude" || eventVendor.provider === "custom"
              ? eventVendor.provider
              : "grok");
          const vendorKey = row?.id ?? vendorProvider;
          if (vendorGrantedForChat(stateRef.current.watchPermits, vendorKey, owner.id) || !vendorOverrideNeeded(row)) {
            if (provider === "custom") void window.workhorse?.customAnswerPermission?.(event.requestId, "once");
            return;
          }
          setState((current) => ({
            ...current,
            pending: enqueuePermission(current.pending, {
              id: event.requestId,
              sessionId: event.sessionId,
              provider,
              tool: event.tool,
              detail:
                vendorStatus === "ok"
                  ? `${vendorName} will run inside this conversation.`
                  : row?.reason || `${vendorName} is not callable right now.`,
              kind: "vendor",
              vendor: { provider: vendorProvider, name: vendorName, status: vendorStatus, key: vendorKey },
            }),
            sessions: current.sessions.map((session) =>
              session.id === event.sessionId ? { ...session, status: "needs-input" } : session,
            ),
          }));
          return;
        }
        const eventElevate =
          "elevate" in event && event.elevate && typeof event.elevate === "object"
            ? event.elevate
            : undefined;
        const ownerProject = owner ? stateRef.current.projects.find((item) => item.id === owner.projectId) : undefined;
        // The card shows the title the desk's labeller made — "Run a command".
        // The classifiers need the vendor's own name for the same call, which
        // rides alongside it, because a title no classifier knew read as
        // not-a-shell and denied a Claude worker's grep on a read-only seat.
        const classifyTool = classifyPermissionTool(
          event.tool,
          "rawTool" in event && typeof event.rawTool === "string" ? event.rawTool : undefined,
        );
        const security = owner
          ? securityPolicyAnswer({
              policy: owner.securityPolicy,
              tool: classifyTool,
              detail: event.detail,
              path: event.path,
              roots: ownerProject?.folders.map((folder) => folder.path) ?? [],
              // Where this worker actually runs, so a `..` inside a command is
              // measured from there. A worktree session is not its project
              // folder, and resolving against the wrong one moves the boundary.
              cwd: callerExecutionFolder(owner, primaryFolder(ownerProject, folderExists)?.path ?? ""),
            })
          : { answer: null };
        const forced = security.answer ?? (owner
          ? permissionPolicyAnswer({
              mode: owner.mode,
              sandbox: owner.sandbox,
              tool: classifyTool,
              detail: event.detail,
              path: event.path,
            })
          : null);
        const blocked =
          eventElevate && owner
            ? parseElevationInput(eventElevate as Record<string, unknown>, owner)
            : owner && forced === "deny" && !security.boundary
              ? elevationForBlock({
                  mode: owner.mode,
                  sandbox: owner.sandbox,
                  tool: classifyTool,
                  detail: event.detail,
                  path: event.path,
                })
              : null;
        // A prompt reaches the person only when a setting they made is what
        // blocks the work. A read-only helper or a path-owned launch under a
        // lineage that already grants the write is the desk's own clamp, so the
        // desk answers it and the denial says which clamp did it. Asking here
        // would be the desk asking the person to approve the desk.
        const lineage = lineageGrant({
          session: owner,
          sessions: stateRef.current.sessions,
          deskAccess: stateRef.current.settings.access,
        });
        // The desk default is the standing permission for work the system
        // started. A hidden worker blocked by a seat the desk default already
        // covers is handed that seat here: allowed, raised, and told so in its
        // transcript. No card, no denial note, no second call to fix.
        // A security boundary is never granted past: an elevate event arrives
        // with `blocked` set whatever the policy said, so the gate sits here.
        const standing =
          blocked && owner && !security.boundary && security.answer !== "deny"
            ? standingGrant({ session: owner, need: blocked, deskAccess: stateRef.current.settings.access })
            : null;
        // A subagent never asks the person. Its chat is hidden, the person is
        // not in it, and the setting it wants moved lives on some other chat
        // entirely — so the card was unanswerable where it appeared. The desk
        // denies and names the source of the sandbox instead; the worker reads
        // that in its own transcript and asks for the seat in its next call.
        // A VISIBLE chat's own vendor session still gets its card: that is the
        // person asking to lift their own setting, in front of them.
        const deskClamp =
          blocked && owner && !standing
            ? owner.hidden
              ? sandboxSourceNote({
                  session: owner,
                  sessions: stateRef.current.sessions,
                  deskAccess: stateRef.current.settings.access,
                })
              : promptOwner(blocked, lineage) === "desk"
                ? deskClampNote(owner.agentRun)
                : null
            : null;
        const need = deskClamp || standing ? null : blocked;
        if (need && owner) {
          setState((current) => ({
            ...current,
            pending: enqueuePermission(current.pending, {
              id: event.requestId,
              sessionId: event.sessionId,
              provider,
              tool: event.tool,
              detail: event.detail,
              path: event.path,
              ...(event.preview ? { preview: event.preview } : {}),
              kind: "elevate",
              elevate: need,
            }),
            sessions: current.sessions.map((session) =>
              session.id === event.sessionId ? { ...session, status: "needs-input" } : session,
            ),
          }));
          return;
        }
        // The desk answers from the grant it handed this worker. A path-owned
        // worker launched at Ask so the preflight above could read its writes;
        // by here that check has passed, so an in-path write the desk already
        // decided to allow must not surface as a modal. Out-of-path writes
        // never reach this line — the preflight denied and returned.
        const granted = owner
          ? grantedPolicyAnswer({
              granted: owner.agentRun?.grantedAccess?.mode,
              sandbox: owner.sandbox,
              tool: classifyTool,
              detail: event.detail,
              path: event.path,
            })
          : null;
        // A block the desk owns is answered here whatever the policy said. The
        // grant it recorded may allow the work outright; if nothing allows it,
        // the desk denies and names its own clamp. Falling through to the
        // prompt below would put the desk's narrowing in front of the person
        // again, which is the whole thing this lane removes.
        const answered =
          (standing ? ("once" as const) : null) ??
          forced ??
          granted ??
          autoAllowPermission({
            tool: event.tool,
            detail: event.detail,
            path: event.path,
            grants: owner?.permissionGrants,
          }) ??
          (deskClamp ? ("deny" as const) : null);
        // The elevate card was only one of the two doors into the person's
        // inbox. A worker seated at Ask is refused by nothing above — Ask does
        // not deny, it declines to answer — so its request fell through to the
        // ordinary prompt below and carded the person from a chat they are not
        // in. A subagent's request is answered here instead: by its grant if
        // that allows it, and otherwise denied with the seat that stopped it
        // named, so the coordinator can ask for it in the next call.
        const hiddenDeny = !answered && owner?.hidden === true;
        const allowed = answered ?? (hiddenDeny ? ("deny" as const) : null);
        const deskNote =
          deskClamp ??
          (hiddenDeny
            ? permissionSourceNote({
                session: owner,
                sessions: stateRef.current.sessions,
                deskAccess: stateRef.current.settings.access,
              })
            : null);
        const deniedBy =
          security.boundary ??
          (forced === "deny"
            ? owner?.sandbox === "read-only" || owner?.sandbox === "strict"
              ? "sandbox"
              : "plan"
            : "the desk");
        if (allowed) {
          if (provider === "codex") void window.workhorse?.codexAnswerPermission?.(event.requestId, allowed);
          else if (provider === "claude") void window.workhorse?.claudeAnswerPermission?.(event.requestId, allowed);
          else if (provider === "cursor") void window.workhorse?.cursorAnswerPermission?.(event.requestId, allowed);
          else if (provider === "gemini") void window.workhorse?.geminiAnswerPermission?.(event.requestId, allowed);
          else if (provider === "custom") void window.workhorse?.customAnswerPermission?.(event.requestId, allowed);
          else void window.workhorse?.grokAnswerPermission?.(event.requestId, allowed);
          setState((current) => ({
            ...current,
            pending: current.pending.filter((item) => item.id !== event.requestId),
            sessions: current.sessions.map((session) =>
              session.id === event.sessionId
                ? {
                    ...session,
                    status: permissionResumeStatus({
                      hasOtherPending: current.pending.some(
                        (item) => item.sessionId === event.sessionId && item.id !== event.requestId,
                      ),
                      agentRun: session.agentRun,
                    }),
                    ...(standing ? applyStandingGrant(session, standing) : {}),
                    messages:
                      allowed === "deny"
                        ? [
                            ...session.messages,
                            {
                              id: uid("msg"),
                              role: "system" as const,
                              text: `Denied by ${deniedBy}: ${event.tool} — ${event.detail}${deskNote ? ` · ${deskNote}` : ""}`,
                              createdAt: Date.now(),
                            },
                          ]
                        : standing
                          ? [
                              ...session.messages,
                              {
                                id: uid("msg"),
                                role: "system" as const,
                                text: `Granted from the desk default: ${describeElevation(session, standing)}. ${event.tool} — ${event.detail}`,
                                createdAt: Date.now(),
                              },
                            ]
                          : session.messages,
                  }
                : session,
            ),
          }));
          return;
        }
        setState((current) => ({
          ...current,
          pending: enqueuePermission(current.pending, {
            id: event.requestId,
            sessionId: event.sessionId,
            provider,
            tool: event.tool,
            detail: event.detail,
            path: event.path,
            ...(event.preview ? { preview: event.preview } : {}),
          }),
          sessions: current.sessions.map((session) =>
            session.id === event.sessionId ? { ...session, status: "needs-input" } : session,
          ),
        }));
        return;
      }
      if (event.type === "usage") {
        const owner = stateRef.current.sessions.find((item) => item.id === event.sessionId);
        // A worker's report can arrive under its orchestrator's session, so the
        // session's provider is not enough on its own: a Kimi worker under a
        // Cursor chat filed as cursor/Kimi-K3 that way. The model names the bot.
        const home = usageHomeForReport(event, owner, stateRef.current.settings.customBots);
        const incoming: UsageDraft = {
          provider: home.provider,
          model: event.model,
          projectId: event.projectId,
          sessionId: event.sessionId,
          customBotId: home.customBotId,
          lane: home.provider === "cursor" ? cursorUsageLane(event.model) : undefined,
          inputTokens: event.inputTokens,
          outputTokens: event.outputTokens,
          cacheReadTokens: event.cacheReadTokens,
          cacheWriteTokens: event.cacheWriteTokens,
          costUsd: event.costUsd,
          contextUsed: event.contextUsed,
          source: event.source,
        };
        // A vendor's own subagent reports once, when it is already done, and
        // several can land inside a single parent turn. Book it now: queueing
        // would hand it to a fold that keeps one draft and drops the rest.
        // It carries this chat's session id, so it rolls up on this chat.
        if (incoming.source === "subagent") {
          if (usageHasBilledTokens(incoming)) recordUsage(incoming);
          return;
        }
        const closed = closedTurns.read(event.sessionId, event.assistantId ?? grokAssistantId.current[event.sessionId]);
        if (closed) {
          const late = closedTurns.lateBill(closed, incoming);
          if (late) recordUsage(late, closed.runId, closed.id);
          return;
        }
        // A gauge has no tokens but carries the context and cost the turn
        // should end with, so it queues too; the fold books zero from it.
        if (usageHasBilledTokens(incoming) || (incoming.source === "gauge" && (incoming.contextUsed !== undefined || incoming.costUsd !== undefined))) {
          const pending = grokUsagePending.current[event.sessionId] ?? [];
          grokUsagePending.current[event.sessionId] = [...pending, { ...incoming, workerRunId: owner?.agentRun?.runId }];
        }
        const liveSession = owner;
        const occupancy = occupancyFromUsage(
          incoming,
          liveSession
            ? contextWindowFor(
                liveSession.provider,
                liveSession.model,
                undefined,
                liveSession.customBotId,
                liveSession.contextWindow,
              )
            : 0,
        );
        if (occupancy !== undefined) {
          grokContextSeen.current[event.sessionId] = occupancy;
          setState((current) => ({
            ...current,
            sessions: current.sessions.map((session) =>
              session.id === event.sessionId ? { ...session, contextUsed: occupancy } : session,
            ),
          }));
        }
        return;
      }
      if (event.type === "done") {
        const safetyPaused = event.stopReason === "safety_pause";
        const pending = grokUsagePending.current[event.sessionId];
        delete grokUsagePending.current[event.sessionId];
        const session = stateRef.current.sessions.find((item) => item.id === event.sessionId);
        const settled = settleTurnUsage({
          pending: pending ?? [],
          provider: session?.provider ?? "grok",
          model: session?.model ?? "",
          projectId: session?.projectId ?? undefined,
          sessionId: event.sessionId,
          customBotId: session?.provider === "custom" ? session.customBotId : undefined,
          estimate: session
            ? estimateFromSessionTurn({
                messages: session.messages,
                assistantId: grokAssistantId.current[event.sessionId],
                queuedText: grokChunkQueue.current[event.sessionId] ?? "",
              })
            : undefined,
        });
        const closed = closedTurns.close(session, event.assistantId ?? grokAssistantId.current[event.sessionId], settled);
        if (settled && usageHasBilledTokens(settled)) {
          recordUsage({
            ...settled,
            contextUsed: occupancyForSession(session, settled, grokContextSeen.current[event.sessionId]),
          }, pending?.[0]?.workerRunId, closed?.id);
        }
        const turn = learningTurns.current[event.sessionId];
        const assistantId = grokAssistantId.current[event.sessionId];
        const cursorAuthFailed = session?.provider === "cursor" && isCursorAuthRefusal(
          session.messages.find((message) => message.id === assistantId)?.text,
        );
        if (cursorAuthFailed) refreshCursorLogin();
        if (turn && session && assistantId) {
          const evidence = agentTurnEvidence({
            messages: finishOpenToolMessages(session.messages, stopped ? "cancelled" : safetyPaused || cursorAuthFailed ? "failed" : "completed"),
            assistantId,
            outcome: safetyPaused ? "safety-paused" : stopped || cursorAuthFailed ? "failed" : "completed",
            queuedText: grokChunkQueue.current[event.sessionId],
            stopReason: event.stopReason,
            workedMs: Math.max(0, Date.now() - (session.messages.find((message) => message.id === assistantId)?.createdAt ?? Date.now())),
          });
          emitLearningEvent({
            id: learningEvidenceId("outcome", assistantId),
            kind: "outcome",
            actorClass: "agent",
            projectId: session.projectId,
            sessionId: session.id,
            provider: session.provider,
            model: session.model,
            customBotId: session.customBotId,
            effort: session.effort,
            correlationId: turn.correlationId,
            agentRunId: assistantId,
            toolIds: evidence.toolIds,
            payload: evidence.payload,
          });
          delete learningTurns.current[event.sessionId];
        }
        if (session?.provider === "cursor") {
          void window.workhorse?.cursorPlanUsage?.()
            // The same rule as the refreshers below. These two fire when a
            // Cursor turn ends, which is exactly when the meter is busiest, and
            // they were still blanking the reading on an answer of nothing.
            .then((plan) => {
              setCursorPlan((previous) => planAfterRefresh(previous, plan));
              markVendorPlanKnown("cursor");
            })
            .catch(() => markVendorPlanKnown("cursor"));
          ingestCursorLedgerRef.current();
        }
        const doneTurnOwner = stateRef.current.sessions.find((item) => item.id === event.sessionId);
        const doneCorrelationId = doneTurnOwner?.agentRun?.correlationId;
        const doneRunStartedAt = doneTurnOwner?.agentRun?.startedAt;
        const doneDeskAskedToStop = peekCancelAsked(event.sessionId, runKeyOf(doneTurnOwner));
        if (event.stopReason === "cancelled") {
          recordChildTerminal(
            event.sessionId,
            doneCorrelationId,
            doneDeskAskedToStop ? "cancelled" : "failed",
            doneDeskAskedToStop ? "Subagent was cancelled." : undefined,
          );
        } else if (event.stopReason === "safety_pause") {
          recordChildTerminal(
            event.sessionId,
            doneCorrelationId,
            "failed",
            "Agent paused before completing its goal.",
          );
        }
        const closingId = assistantId;
        const closeTurn = () => {
        if (stalePromptEvent("done", closingId, grokAssistantId.current[event.sessionId])) return;
        // A covered window can still have the final delta waiting for a frame.
        if (grokChunkQueue.current[event.sessionId] || grokThoughtQueue.current[event.sessionId]) streamCommits.flushNow();
        const idleHandle = turnIdleTimer.current[event.sessionId];
        if (idleHandle) window.clearTimeout(idleHandle);
        delete turnIdleTimer.current[event.sessionId];
        delete turnIdleStopReason.current[event.sessionId];
        delete pendingIdleClose.current[event.sessionId];
        // The run this ending is about. A vendor event names only the session,
        // and a reused worker keeps that name across slices, so the desk reads
        // the run off the child and carries it into the settle. A row that has
        // already moved to a later run refuses the older news.
        const turnOwner = stateRef.current.sessions.find((item) => item.id === event.sessionId);
        if (doneCorrelationId && turnOwner?.agentRun?.correlationId && turnOwner.agentRun.correlationId !== doneCorrelationId) {
          return;
        }
        const turnCorrelationId = doneCorrelationId ?? turnOwner?.agentRun?.correlationId;
        const turnRunStartedAt = doneRunStartedAt ?? turnOwner?.agentRun?.startedAt;
        const deskAskedToStop = takeCancelAsked(event.sessionId, runKeyOf(turnOwner));
        setState((current) => {
          const currentOwner = current.sessions.find((session) => session.id === event.sessionId);
          const liveRun = currentOwner?.agentRun;
          if (doneCorrelationId && liveRun?.correlationId && liveRun.correlationId !== doneCorrelationId) {
            return current;
          }
          const queued = grokChunkQueue.current[event.sessionId] ?? "";
          delete grokChunkQueue.current[event.sessionId];
          delete grokChunkTextModes.current[event.sessionId];
          const assistantId = grokAssistantId.current[event.sessionId];
          const activeSettleId = childSettlingRef.current.get(event.sessionId);
          const holdForRunChild = Boolean(
            activeSettleId &&
            (!doneCorrelationId || activeSettleId === doneCorrelationId) &&
            event.stopReason !== "cancelled" &&
            !safetyPaused,
          );
          const holdForVerify = verifyingRunRef.current.has(event.sessionId);
          const holdForHandoff =
            liveRun?.status === "running" &&
            (holdForVerify || holdForRunChild || liveRun.budgetPhase === "verify" || liveRun.budgetPhase === "handoff");
          let sessions = current.sessions.map((session) => {
            if (session.id !== event.sessionId) return session;
            const messages = finishOpenToolMessages(
              failPeerAskMessages(
                assistantId
                  ? (() => {
                      // Did this turn leave anything behind? Thinking and tool
                      // calls land as their own messages after the assistant
                      // one, so ask the transcript rather than the message.
                      const worked = turnWorkedAfterAssistant(session.messages, assistantId);
                      return session.messages.map((message) => {
                        if (message.id !== assistantId) return message;
                        const body = message.text ?? "";
                        const raw = session.provider === "gemini"
                          ? (body.trim() ? body : queued)
                          : body.trim() || queued.trim();
                        const authFailed = session.provider === "cursor" && isCursorAuthRefusal(raw);
                        const text = authFailed
                          ? vendorFailedMessage("cursor", "Authentication required")
                          : raw;
                        return {
                          ...message,
                          text: (session.provider === "gemini" ? Boolean(text.trim()) : assistantHasVisibleReply(text))
                            ? text
                            : turnEndedWithoutProse({
                                provider: session.provider,
                                stopReason: event.stopReason,
                                worked,
                              }),
                          workedMs: Math.max(0, Date.now() - message.createdAt),
                        };
                      });
                    })()
                  : session.messages,
                { error: "the other chat did not answer" },
              ),
              stopped ? "cancelled" : safetyPaused ? "failed" : "completed",
            );
            const reportedBlocked = Boolean(session.parentId) && workerReportedBlocked(childReportText({ messages }));
            const authFailed = session.provider === "cursor" && isCursorAuthRefusal(
              messages.find((message) => message.id === assistantId)?.text,
            );
            const turnVerification =
              session.parentId &&
              !holdForHandoff &&
              !safetyPaused &&
              !reportedBlocked &&
              !authFailed &&
              session.agentRun?.verifyCommand &&
              !session.agentRun.verification
                ? (assessWorkerVerification(messages, session.agentRun.verifyCommand) ??
                    unverifiedResult(session.agentRun.verifyCommand))
                : undefined;
            const failed = stopped || safetyPaused || reportedBlocked || authFailed || turnVerification?.status === "failed";
            const updatedSession = {
              ...session,
              goal: stopped ? pauseStoppedGoal(session.goal) : session.goal,
              ...(turnVerification && session.agentRun
                ? { agentRun: { ...session.agentRun, verification: turnVerification } }
                : {}),
              scheduledRuns: (session.scheduledRuns ?? []).map((run) =>
                run.status === "running"
                  ? { ...run, status: failed ? ("failed" as const) : ("completed" as const) }
                  : run,
              ),
              messages,
            };
            return holdForHandoff
              ? closeTurnLedgerOnly(updatedSession, {
                  assistantId,
                  failed: failed || safetyPaused,
                  compacted: event.stopReason === "compacted",
                })
              : applyVendorTurnIdle(updatedSession, {
                  assistantId,
                  safetyPaused,
                  failed,
                  compacted: event.stopReason === "compacted",
                });
          });
          const finishedTurn = sessions.find((session) => session.id === event.sessionId);
          const reportedBlocked = Boolean(finishedTurn?.parentId) && workerReportedBlocked(childReportText(finishedTurn));
          const authFailed = finishedTurn?.provider === "cursor" && isCursorAuthRefusal(
            finishedTurn.messages.find((message) => message.id === assistantId)?.text,
          );
          const verifyFailed = finishedTurn?.agentRun?.verification?.status === "failed";
          const alreadySettledRun = finishedTurn?.agentRun?.status;
          const failed = stopped || safetyPaused || reportedBlocked || authFailed || verifyFailed;
          const subagentStatus = holdForHandoff
            ? "running"
            : alreadySettledRun === "cancelled"
              ? "cancelled"
              : failed || alreadySettledRun === "failed" || alreadySettledRun === "timed-out" || alreadySettledRun === "budget-exceeded"
                ? "failed"
                : "completed";
          sessions = withFinishedTurnSubagentStatus(
            sessions,
            event.sessionId,
            subagentStatus,
            assistantId,
          );
          const finished = sessions.find((session) => session.id === event.sessionId);
          if (finished?.parentId && !holdForHandoff) {
            // A denied tool ends that one call. When the vendor answers by
            // ending the whole turn, nobody cancelled anything: that is a run
            // that failed, and the denial the desk already wrote in the
            // transcript is the reason it failed.
            const vendorQuit = event.stopReason === "cancelled" && !deskAskedToStop;
            const denial = vendorQuit ? deniedToolReason(finished.messages) : "";
            const childSettleStatus =
              event.stopReason === "cancelled" && !vendorQuit
                ? ("cancelled" as const)
                : failed || vendorQuit
                  ? ("failed" as const)
                  : ("completed" as const);
            const verifyErr =
              verifyFailed && finished.agentRun?.verification
                ? `Verification failed (${finished.agentRun.verification.command}).`
                : "";
            sessions = applyChildIdleSync(sessions, event.sessionId, childSettleStatus, {
              report: childReportText(finished),
              ...(turnCorrelationId ? { correlationId: turnCorrelationId } : {}),
              ...(turnRunStartedAt !== undefined ? { runStartedAt: turnRunStartedAt } : {}),
              ...(safetyPaused
                ? { error: "Agent paused before completing its goal." }
                : verifyErr
                  ? { error: verifyErr }
                  : reportedBlocked
                    ? { error: "Worker reported blocked." }
                    : vendorQuit
                      ? { error: denial || VENDOR_ENDED_UNFINISHED }
                      : event.stopReason === "cancelled"
                        ? { error: "Subagent was cancelled." }
                        : {}),
            });
            const admitted = shouldJoinAfterChildSettle(childSettleStatus)
              ? joinAdmit(sessions, finished.parentId, current, plansRef.current)
              : { sessions };
            queueMicrotask(() => {
              if (admitted.auditor) sendRef.current(admitted.auditor.brief, { sessionId: admitted.auditor.id, hideUser: true });
            });
            sessions = admitted.sessions;
          } else if (finished && !finished.parentId && finished.lineup) {
            // The deferred join. joinAdmit above no-ops while the parent is
            // still talking, which is the normal case mid-wave, so this is the
            // call that actually enqueues most joins. It needs the ledger too,
            // or the spend lines appear only when the parent happened to be idle.
            sessions = maybeEnqueueLineupJoin(sessions, finished.id, Date.now(), current.usage);
          }
          return { ...current, sessions };
        });
        };
        const stopReason = event.stopReason;
        if (stopReason === "cancelled" || stopReason === "safety_pause") {
          const handle = turnIdleTimer.current[event.sessionId];
          if (handle) window.clearTimeout(handle);
          delete turnIdleTimer.current[event.sessionId];
          delete turnIdleStopReason.current[event.sessionId];
          delete pendingIdleClose.current[event.sessionId];
          closeTurn();
          return;
        }
        turnIdleStopReason.current[event.sessionId] = stopReason;
        pendingIdleClose.current[event.sessionId] = closeTurn;
        // A Grok response can precede a final pipe read. Allow a longer drain
        // for empty replies only. Answered turns retain the normal short delay.
        const reply = session?.messages.find(item => item.id === assistantId);
        if (session?.provider === "grok" && !assistantHasVisibleReply(reply?.text)) {
          armTurnIdle(event.sessionId, TURN_IDLE_AFTER_TRAILING_MS);
        } else {
          armTurnIdle(event.sessionId, TURN_IDLE_AFTER_DONE_MS);
        }
        return;
      }
      if (event.type === "error") {
        // A stop the desk asked for is a cancel however the vendor spells its
        // ending. Some report it as a done with stopReason cancelled, some
        // raise an error on the way down; who decided does not change with the
        // shape of the message. The mark and the settle both name the run, so
        // neither can be read against the slice that follows it.
        const errorTurnOwner = stateRef.current.sessions.find((item) => item.id === event.sessionId);
        const errorCorrelationId = errorTurnOwner?.agentRun?.correlationId;
        const errorRunStartedAt = errorTurnOwner?.agentRun?.startedAt;
        const deskAskedToStop = takeCancelAsked(event.sessionId, runKeyOf(errorTurnOwner));
        recordChildTerminal(
          event.sessionId,
          errorCorrelationId,
          deskAskedToStop ? "cancelled" : "failed",
          deskAskedToStop ? "Subagent was cancelled." : event.message,
        );
        const idleHandle = turnIdleTimer.current[event.sessionId];
        if (idleHandle) window.clearTimeout(idleHandle);
        delete turnIdleTimer.current[event.sessionId];
        delete turnIdleStopReason.current[event.sessionId];
        delete pendingIdleClose.current[event.sessionId];
        const pending = grokUsagePending.current[event.sessionId];
        delete grokUsagePending.current[event.sessionId];
        const failedSession = stateRef.current.sessions.find((item) => item.id === event.sessionId);
        if (failedSession?.provider === "cursor" && (
          isCursorAuthRefusal(event.message) ||
          isCursorAuthRefusal(failedSession.messages.find((message) => message.id === grokAssistantId.current[event.sessionId])?.text)
        )) refreshCursorLogin();
        const settled = settleTurnUsage({
          pending: pending ?? [],
          provider: failedSession?.provider ?? "grok",
          model: failedSession?.model ?? "",
          projectId: failedSession?.projectId ?? undefined,
          sessionId: event.sessionId,
          customBotId: failedSession?.provider === "custom" ? failedSession.customBotId : undefined,
          estimate: failedSession
            ? estimateFromSessionTurn({
                messages: failedSession.messages,
                assistantId: grokAssistantId.current[event.sessionId],
                queuedText: grokChunkQueue.current[event.sessionId] ?? "",
              })
            : undefined,
        });
        const closed = closedTurns.close(failedSession, event.assistantId ?? grokAssistantId.current[event.sessionId], settled);
        if (settled && usageHasBilledTokens(settled)) {
          recordUsage({
            ...settled,
            contextUsed: occupancyForSession(failedSession, settled, grokContextSeen.current[event.sessionId]),
          }, pending?.[0]?.workerRunId, closed?.id);
        }
        const assistantId = grokAssistantId.current[event.sessionId];
        const turn = learningTurns.current[event.sessionId];
        if (turn && failedSession && assistantId) {
          const evidence = agentTurnEvidence({
            messages: finishOpenToolMessages(failedSession.messages, "failed", event.message),
            assistantId,
            outcome: "failed",
            queuedText: grokChunkQueue.current[event.sessionId],
            error: event.message,
            workedMs: Math.max(0, Date.now() - (failedSession.messages.find((message) => message.id === assistantId)?.createdAt ?? Date.now())),
          });
          emitLearningEvent({
            id: learningEvidenceId("outcome", assistantId),
            kind: "outcome",
            actorClass: "agent",
            projectId: failedSession.projectId,
            sessionId: failedSession.id,
            provider: failedSession.provider,
            model: failedSession.model,
            customBotId: failedSession.customBotId,
            effort: failedSession.effort,
            correlationId: turn.correlationId,
            agentRunId: assistantId,
            toolIds: evidence.toolIds,
            payload: evidence.payload,
          });
          delete learningTurns.current[event.sessionId];
        }
        setState((current) => {
          let sessions = withFinishedTurnSubagentStatus(
            current.sessions.map((session) =>
              session.id === event.sessionId
                ? applyVendorTurnIdle({
                    ...session,
                    scheduledRuns: (session.scheduledRuns ?? []).map((run) =>
                      run.status === "running" ? { ...run, status: "failed" as const } : run,
                    ),
                    messages: finishOpenToolMessages(
                      session.messages.map((message) => {
                        if (message.id !== assistantId) return message;
                        const authFailed = session.provider === "cursor" && (
                          isCursorAuthRefusal(message.text) || isCursorAuthRefusal(event.message)
                        );
                        if (!message.text || authFailed) {
                          if (isJoinAssistantTurn(session.messages, assistantId ?? "")) return message;
                          return {
                            ...message,
                            turnFailed: !deskAskedToStop,
                            text: vendorFailedMessage(
                              session.provider,
                              authFailed ? "Authentication required" : event.message,
                            ),
                          };
                        }
                        return deskAskedToStop ? message : { ...message, turnFailed: true };
                      }),
                      "failed",
                      event.message,
                    ),
                  }, { assistantId, failed: true })
                : session,
            ),
            event.sessionId,
            "failed",
            assistantId,
          );
          const failed = sessions.find((session) => session.id === event.sessionId);
          if (failed?.parentId) {
            const childSettleStatus = deskAskedToStop ? ("cancelled" as const) : ("failed" as const);
            sessions = applyChildIdleSync(sessions, event.sessionId, childSettleStatus, {
              report: childReportText(failed),
              error: deskAskedToStop ? "Subagent was cancelled." : event.message,
              ...(errorCorrelationId ? { correlationId: errorCorrelationId } : {}),
              ...(errorRunStartedAt !== undefined ? { runStartedAt: errorRunStartedAt } : {}),
            });
            const admitted = shouldJoinAfterChildSettle(childSettleStatus)
              ? joinAdmit(sessions, failed.parentId, current, plansRef.current)
              : { sessions };
            queueMicrotask(() => {
              if (admitted.auditor) sendRef.current(admitted.auditor.brief, { sessionId: admitted.auditor.id, hideUser: true });
            });
            sessions = admitted.sessions;
          }
          return { ...current, sessions };
        });
      }
      } catch (error) {
        console.error("workhorse vendor event failed", error);
      }
    };
    const offGrok = window.workhorse?.onGrokEvent?.(apply);
    const offCodex = window.workhorse?.onCodexEvent?.(apply);
    const offClaude = window.workhorse?.onClaudeEvent?.(apply);
    const offCursor = window.workhorse?.onCursorEvent?.(apply);
    const offGemini = window.workhorse?.onGeminiEvent?.(apply);
    const offCustom = window.workhorse?.onCustomEvent?.(apply);
    const offBrowser = window.workhorse?.onBackgroundBrowserEvent?.((event) => {
      if (event.type === "chrome-prompt") {
        const current = stateRef.current;
        const owner = current.sessions.find((session) => session.id === event.sessionId);
        const decision = chromeAccessDecision({
          sessionAccess: owner?.chromeAccess,
          deskAlways: current.settings.chromeAlways === true,
        });
        if (decision !== "unset") {
          if (current.settings.chromeAlways) void window.workhorse?.backgroundBrowserSetChromeAlways?.(true);
          if (owner?.chromeAccess === "granted" || owner?.chromeAccess === "declined") {
            void window.workhorse?.backgroundBrowserSetChromeAccess?.(event.sessionId, owner.chromeAccess);
          }
          return;
        }
        promptChromeAccess(event.sessionId, event.name);
        return;
      }
      if (event.type === "chrome-access") {
        setState((current) => ({
          ...current,
          sessions: current.sessions.map((session) =>
            session.id === event.sessionId ? { ...session, chromeAccess: event.access } : session,
          ),
          chromeAccessPrompt: current.chromeAccessPrompt?.sessionId === event.sessionId ? null : current.chromeAccessPrompt,
        }));
        return;
      }
      if (event.type === "session") {
        const row = event.session;
        setState((current) => ({
          ...current,
          sessions: current.sessions.map((session) =>
            session.id === row.sessionId
              ? { ...session, backgroundBrowsers: applyBackgroundBrowserSession(session.backgroundBrowsers, row) }
              : session,
          ),
        }));
      }
    });
    return () => {
      streamCommits.stop();
      for (const handle of Object.values(turnIdleTimer.current)) window.clearTimeout(handle);
      turnIdleTimer.current = {};
      pendingIdleClose.current = {};
      turnIdleStopReason.current = {};
      offGrok?.();
      offCodex?.();
      offClaude?.();
      offCursor?.();
      offGemini?.();
      offCustom?.();
      offBrowser?.();
    };
  }, [recordUsage]);

  const openSettings = useCallback((section?: SettingsSection) => {
    setState((current) => ({
      ...current,
      panel: "settings",
      settingsSection: section ?? current.settingsSection,
    }));
  }, []);

  const closeSettings = useCallback(() => {
    setState((current) => ({ ...current, panel: null }));
  }, []);

  const openAddBot = useCallback(() => {
    setState((current) => ({
      ...current,
      panel: "add-bot",
      settings: {
        ...current.settings,
        llms: { ...current.settings.llms, custom: structuredClone(EMPTY_CUSTOM_DRAFT) },
      },
    }));
  }, []);

  const closeAddBot = useCallback(() => {
    setState((current) => ({ ...current, panel: "settings", settingsSection: "llms" }));
  }, []);

  const setSettingsSection = useCallback((section: SettingsSection) => {
    setState((current) => ({ ...current, settingsSection: section }));
  }, []);

  const projectFolders = useCallback(() => {
    return stateRef.current.projects.flatMap((project) => project.folders.map((folder) => folder.path).filter(Boolean));
  }, []);

  /*
   * Keep the missing-folder set current. A folder can be moved or deleted while
   * the desk is open, and the answer decides where every agent runs, so this
   * re-checks whenever the linked folders change and again when the window is
   * focused — coming back from Finder after moving a repo is exactly when it
   * has gone stale.
   */
  const linkedFolderKey = state.projects.flatMap((project) => project.folders.map((folder) => folder.path)).join("\n");
  useEffect(() => {
    if (!window.workhorse?.missingFolders) return;
    let live = true;
    const refresh = async () => {
      const paths = projectFolders();
      if (paths.length === 0) {
        applyMissingFolders(NO_MISSING_FOLDERS);
        return;
      }
      try {
        const gone = await window.workhorse!.missingFolders!(paths);
        if (live) applyMissingFolders(new Set(gone));
      } catch {
        // A probe that cannot answer must not strand every chat: leaving the
        // set as it was keeps the previous, working choice.
      }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      live = false;
      window.removeEventListener("focus", refresh);
    };
  }, [linkedFolderKey, projectFolders, applyMissingFolders]);

  const skillRequest = useRef(0);
  const listDeskSkills = useCallback(async () => {
    if (!window.workhorse?.listDeskSkills) return deskSkillsRef.current;
    const request = ++skillRequest.current;
    const folders = projectFolders();
    const rows = await window.workhorse.listDeskSkills(folders);
    if (request !== skillRequest.current || JSON.stringify(projectFolders()) !== JSON.stringify(folders)) {
      return deskSkillsRef.current;
    }
    if (sameDeskSkills(deskSkillsRef.current, rows)) return deskSkillsRef.current;
    deskSkillsRef.current = rows;
    setDeskSkills(rows);
    return rows;
  }, [projectFolders]);

  const refreshDeskSkills = useCallback(async () => {
    return listDeskSkills();
  }, [listDeskSkills]);

  useEffect(() => {
    if (!ready) return;
    void listDeskSkills().catch(() => { /* Keep the last catalog. Settings offers a retry. */ });
  }, [ready, listDeskSkills, linkedFolderKey]);

  const massSendVendor = useCallback(
    async (
      id: ProviderId,
      kind: DeskExportKind,
      options?: { customBotId?: string; botName?: string },
    ): Promise<DeskExportResult> => {
      if (!window.workhorse?.exportVendor) {
        return { ok: false, message: "Mass send runs in the Workhorse desktop window." };
      }
      const snapshot = stateRef.current;
      const result = await window.workhorse.exportVendor({
        provider: id,
        kind,
        sessions: snapshot.sessions,
        projects: snapshot.projects,
        projectFolders: projectFolders(),
        customBotId: options?.customBotId,
        botName: options?.botName,
      });
      if (result.ok && result.dest) void window.workhorse.revealProject?.(result.dest);
      return result;
    },
    [projectFolders],
  );

  const exportSession = useCallback(async (sessionId: string): Promise<DeskExportResult> => {
    if (!window.workhorse?.exportChat) {
      return { ok: false, message: "Export runs in the Workhorse desktop window." };
    }
    const snapshot = stateRef.current;
    const session = snapshot.sessions.find((item) => item.id === sessionId);
    if (!session) return { ok: false, message: "That chat is gone." };
    const project = session.projectId ? snapshot.projects.find((item) => item.id === session.projectId) : undefined;
    const result = await window.workhorse.exportChat({ session, projectName: project?.name });
    if (result.ok && result.dest) void window.workhorse.revealProject?.(result.dest);
    return result;
  }, []);

  const importDeskSkill = useCallback(async (): Promise<DeskExportResult> => {
    if (!window.workhorse?.pickFolder || !window.workhorse.importSkill) {
      return { ok: false, message: "Import runs in the Workhorse desktop window." };
    }
    const from = await window.workhorse.pickFolder();
    if (!from) return { ok: false, canceled: true };
    return window.workhorse.importSkill(from.path);
  }, []);

  const readDeskSkill = useCallback(async (query: string) => {
    if (!window.workhorse?.readDeskSkill) return { ok: false, message: "Skill read runs in the Workhorse desktop window." };
    return window.workhorse.readDeskSkill(query, projectFolders());
  }, [projectFolders]);

  const deleteDeskSkill = useCallback(async (dir: string): Promise<DeskExportResult> => {
    if (!window.workhorse?.deleteSkill) return { ok: false, message: "Delete runs in the Workhorse desktop window." };
    return window.workhorse.deleteSkill(dir);
  }, []);

  const pushDeskSkill = useCallback(
    async (dir: string, target: "grok" | "codex" | "claude" | "cursor", name?: string): Promise<DeskExportResult> => {
      if (!window.workhorse?.pushSkill) return { ok: false, message: "Push runs in the Workhorse desktop window." };
      return window.workhorse.pushSkill({ dir, target, name });
    },
    [],
  );

  const updateProfile = useCallback((patch: Partial<Profile>) => {
    setState((current) => {
      const settings = current.settings ?? structuredClone(DEFAULT_SETTINGS);
      return {
        ...current,
        settings: {
          ...settings,
          profile: { ...settings.profile, ...patch },
        },
      };
    });
  }, []);

  const setLlmConnected = useCallback((id: Exclude<ProviderId, "custom">, connected: boolean) => {
    if (id === "gemini") {
      setState((current) => ({
        ...current,
        settings: {
          ...current.settings,
          llms: { ...current.settings.llms, gemini: withoutGeminiLogin(current.settings.llms.gemini) },
        },
      }));
      return;
    }
    setState((current) => {
      const currentLink = current.settings.llms[id];
      return {
        ...current,
        settings: {
          ...current.settings,
          llms: {
            ...current.settings.llms,
            [id]: { ...currentLink, connected, ...(connected ? { enabled: true } : {}) },
          },
        },
        lastModel:
          !connected && current.lastModel.provider === id ? { ...DEFAULT_CHOICE } : current.lastModel,
      };
    });
  }, []);

  const setLlmEnabled = useCallback((id: Exclude<ProviderId, "custom">, enabled: boolean) => {
    if (id === "gemini") {
      setState((current) => ({
        ...current,
        settings: {
          ...current.settings,
          llms: { ...current.settings.llms, gemini: withoutGeminiLogin(current.settings.llms.gemini) },
        },
      }));
      return;
    }
    setState((current) => ({
      ...current,
      settings: {
        ...current.settings,
        llms: {
          ...current.settings.llms,
          [id]: { ...current.settings.llms[id], enabled },
        },
      },
    }));
  }, []);

  const updateLlmLink = useCallback(
    (id: Exclude<ProviderId, "custom">, patch: Partial<Pick<import("./types").LlmLink, "name" | "color">>) => {
      setState((current) => ({
        ...current,
        settings: {
          ...current.settings,
          llms: {
            ...current.settings.llms,
            [id]: applyUpdateStockBot(current.settings.llms[id], patch),
          },
        },
      }));
    },
    [],
  );

  const updateCustomLlm = useCallback((patch: Partial<CustomLlm>) => {
    setState((current) => {
      const custom = { ...current.settings.llms.custom, ...patch, connected: false };
      if (patch.baseUrl !== undefined || patch.model !== undefined || patch.apiKey !== undefined) {
        custom.tested = patch.tested ?? false;
      }
      return {
        ...current,
        settings: {
          ...current.settings,
          llms: { ...current.settings.llms, custom },
        },
      };
    });
  }, []);

  const probeCustomDraft = useCallback(async () => {
    const draft = stateRef.current.settings.llms.custom;
    if (!window.workhorse?.probeCustom) return { ok: false, message: "Restart Workhorse to test this API." };
    const result = await window.workhorse.probeCustom({
      baseUrl: draft.baseUrl,
      apiKey: draft.apiKey,
      model: draft.model,
      api: draft.api,
    });
    // Ask the provider what it serves. Synthetic sells many models behind one
    // key and one quota, and typing one id by hand made each its own bot —
    // which draws one leftover ring per bot from a single shared pool.
    //
    // This is the offer, not the choice. The owner ticks what they want; a
    // chat should never reach a model nobody approved. A provider that
    // publishes no /models simply keeps the id that was typed.
    const listed = result.ok && window.workhorse?.customModels
      ? await window.workhorse.customModels({ baseUrl: draft.baseUrl, apiKey: draft.apiKey }).catch(() => [])
      : [];
    const discovered = normalizeCustomModelList(listed);
    setState((current) => ({
      ...current,
      settings: {
        ...current.settings,
        llms: {
          ...current.settings.llms,
          custom: {
            ...current.settings.llms.custom,
            tested: result.ok,
            contextWindow: result.contextWindow ?? current.settings.llms.custom.contextWindow,
            api: result.api ?? current.settings.llms.custom.api,
            model: result.model ?? current.settings.llms.custom.model,
            ...(discovered ? { discovered } : {}),
          },
        },
      },
    }));
    const offered = discovered ? discovered.filter((id) => id !== (result.model ?? draft.model)).length : 0;
    return {
      ok: result.ok,
      message:
        offered > 0
          ? `${result.message} This key also serves ${offered} other model${offered === 1 ? "" : "s"} — tick the ones you want.`
          : result.message,
    };
  }, []);

  const createCustomBot = useCallback(() => {
    const draft = stateRef.current.settings.llms.custom;
    if (!draftReady(draft)) return null;
    const bot = botFromDraft(draft);
    setState((current) => ({
      ...current,
      settings: {
        ...current.settings,
        customBots: [...current.settings.customBots, bot],
        llms: { ...current.settings.llms, custom: structuredClone(EMPTY_CUSTOM_DRAFT) },
      },
    }));
    return bot.id;
  }, []);

  const installCustomBot = useCallback((draft: CustomLlm) => {
    if (!draft.baseUrl.trim() || !draft.model.trim() || !draft.apiKey.trim()) {
      return { ok: false, created: false, error: "Need a base URL, model, and API key to create a desk slot." };
    }
    const installed = applyInstallCustomBot(stateRef.current.settings.customBots, draft);
    setState((current) => ({
      ...current,
      settings: { ...current.settings, customBots: installed.bots },
    }));
    return { ok: true, created: installed.created, bot: publicBotCard(installed.bot) };
  }, []);

  /**
   * Everything the desk holds for one slot outside `settings.customBots`.
   *
   * Three records keyed by bot id, dropped together, so a slot that has gone or
   * gone quiet cannot leave a reading in one of them. Delete and Off both come
   * through here rather than each writing their own three setters.
   */
  const forgetCustomSlotRecords = useCallback((id: string, keepPlan = false) => {
    const drops = customSlotDrops(id, keepPlan);
    setCustomPlans(drops.plans);
    setCustomPlanKnown(drops.known);
    setCustomMeterHealth(drops.health);
  }, []);

  /**
   * Remove a connection, and every trace of the slot with it.
   *
   * The row leaving `settings.customBots` is what stops the leftover ping, the
   * routing candidate, the catalog fetch and the model rows: all four walk that
   * one list. What it did not stop was the reading — `customPlans` is keyed by
   * bot id and was only ever written to, so a deleted bot's leftover figure sat
   * in `deskPlans.custom` for the life of the desk and was saved to disk with
   * it. A meter for a bot nobody can see is a number nobody can check.
   */
  const deleteCustomBot = useCallback(
    (id: string) => {
      setState((current) => deskAfterCustomBotDeleted(current, id));
      forgetCustomSlotRecords(id);
    },
    [forgetCustomSlotRecords],
  );

  const updateCustomBot = useCallback((id: string, patch: Partial<CustomBot>) => {
    // A new key, host, model list or on-switch on a bot the judge could borrow
    // is the person asking for the reports it gave up on to be tried again. A
    // name or a routing edit, or any edit to another bot, is not. The judge's
    // table moves on first, so a failure it still holds is not read back.
    const after = applyUpdateCustomBot(stateRef.current.settings.customBots, id, patch).find((item) => item.id === id);
    const rearmsJudge =
      after !== undefined &&
      judgeBotsFor([after]).length > 0 &&
      (["apiKey", "credentialId", "baseUrl", "models", "model", "enabled"] as const).some((field) => field in patch);
    if (rearmsJudge) rearmJudgeSlots(judgeSlotsRef.current);
    setState((current) => {
      const customBots = applyUpdateCustomBot(current.settings.customBots, id, patch);
      const bot = customBots.find((item) => item.id === id);
      const repairModel = (model: string) => bot && customBotServes(bot, model) ? model : bot?.model ?? model;
      const repaired = current.sessions.map((session) => (session.customBotId === id ? { ...session, model: repairModel(session.model) } : session));
      return {
        ...current,
        settings: { ...current.settings, customBots },
        lastModel:
          current.lastModel.customBotId === id
            ? { ...current.lastModel, model: repairModel(current.lastModel.model) }
            : current.lastModel,
        // The failures go, the scores stay.
        sessions: rearmsJudge ? forgetJudgeFailures(repaired) : repaired,
      };
    });
    // A new key or a new host is somebody asking for this bot to be tried now.
    // Waiting out a backoff earned by the credentials they just replaced would
    // leave the ring dark for up to an hour after the fix.
    if (customEditRetriesMeter(patch)) setCustomMeterHealth((current) => dropBotEntry(current, id));
  }, []);

  const probeCustomBot = useCallback(async (id: string) => {
    const bot = stateRef.current.settings.customBots.find((item) => item.id === id);
    if (!bot) return { ok: false, message: "That bot is gone." };
    if (!window.workhorse?.probeCustom) return { ok: false, message: "Restart Workhorse to test this API." };
    const result = await window.workhorse.probeCustom({
      baseUrl: bot.baseUrl,
      apiKey: bot.apiKey,
      model: bot.model,
      api: bot.api,
    });
    // Same as a new connection: ask what else this key serves, and cache the
    // offer so more models can be approved later without testing again.
    const listed = result.ok && window.workhorse?.customModels
      ? await window.workhorse.customModels({ baseUrl: bot.baseUrl, apiKey: bot.apiKey }).catch(() => [])
      : [];
    const discovered = normalizeCustomModelList(listed);
    if (result.ok) {
      updateCustomBot(id, {
        ...(result.contextWindow ? { contextWindow: result.contextWindow } : {}),
        ...(result.api ? { api: result.api } : {}),
        ...(result.model ? { model: result.model } : {}),
        ...(discovered ? { discovered } : {}),
      });
    }
    const offered = discovered ? discovered.filter((item) => item !== (result.model ?? bot.model)).length : 0;
    return {
      ok: result.ok,
      message:
        offered > 0
          ? `${result.message} This key also serves ${offered} other model${offered === 1 ? "" : "s"} — tick the ones you want.`
          : result.message,
    };
  }, [updateCustomBot]);

  /**
   * On and off are the same switch as far as the slot is concerned.
   *
   * Off must cost nothing: no meter call, no catalog fetch, no routing
   * candidate, and no stale ring left behind reading a figure from before the
   * switch. On is somebody asking for it to be tried now, so any backoff the
   * meter had built up is cleared rather than waited out.
   */
  const setCustomBotEnabled = useCallback(
    (id: string, enabled: boolean) => {
      setState((current) => deskAfterCustomBotEnabled(current, id, enabled));
      // Off drops all three. On keeps the reading the ring is showing and drops
      // the backoff, which is what "try it now" means.
      forgetCustomSlotRecords(id, enabled);
    },
    [forgetCustomSlotRecords],
  );

  const refreshCustomLogin = useCallback(() => {
    void (async () => {
      const detected = window.workhorse?.detectCustomLogin
        ? await window.workhorse.detectCustomLogin()
        : { connected: false, source: "none" as const, config: stateRef.current.settings.llms.custom, models: [] };
      setState((current) => ({
        ...current,
        settings: {
          ...current.settings,
          llms: {
            ...current.settings.llms,
            custom: detected.config.apiKey
              ? { ...EMPTY_CUSTOM_DRAFT, ...detected.config, connected: false, tested: false }
              : { ...current.settings.llms.custom, connected: false },
          },
        },
      }));
    })();
  }, []);

  const setTheme = useCallback((theme: Theme) => {
    setState((current) => {
      if (theme === "workhorse") {
        return {
          ...current,
          theme,
          themeReturn:
            current.theme === "workhorse"
              ? current.themeReturn
              : isConcreteTheme(current.theme)
                ? current.theme
                : "system",
        };
      }
      return { ...current, theme, themeReturn: undefined };
    });
  }, []);

  const openUsage = useCallback(() => {
    setState((current) => ({ ...current, panel: "settings", settingsSection: "usage" }));
  }, []);

  const closeUsage = useCallback(() => {
    setState((current) => ({ ...current, panel: null }));
  }, []);

  const setUsageRange = useCallback((range: UsageRange) => {
    setState((current) => ({ ...current, usageRange: range }));
  }, []);

  const setUsagePlanWindow = useCallback((window: import("./types").UsagePlanWindow) => {
    setState((current) => (current.usagePlanWindow === window ? current : { ...current, usagePlanWindow: window }));
  }, []);

  const setSidebarWidth = useCallback((width: number) => {
    setState((current) => ({ ...current, sidebarWidth: clampPaneWidth(width, SIDEBAR_PANE) }));
  }, []);

  const setThreadWidth = useCallback((width: number) => {
    setState((current) => ({ ...current, threadWidth: clampPaneWidth(width, THREAD_PANE) }));
  }, []);

  /**
   * A refresh that fails must not spend the reading the desk already has.
   *
   * Every refresher used to write undefined into its plan on a rejection, and
   * on an answer of nothing. That was survivable while plans were only fetched
   * at boot and in the Usage pane. Routing now asks whenever a plan is over
   * fifteen minutes old, so one flaky call in the middle of a spawn wave would
   * have turned a known meter into an unknown one and pulled a vendor's
   * capacity term out from under the ranking.
   *
   * Unknown still means unknown. A vendor that has never answered holds
   * undefined already, so leaving the previous value alone keeps a first
   * failure reading unknown and keeps a later failure reading what it last
   * knew. Grok alone uses null when the current billing reply has no usable
   * subscription meter, or the selected auth uses a different pool.
   */
  const refreshGrokPlan = useCallback(() => {
    if (!window.workhorse?.grokPlanUsage) return;
    void window.workhorse
      .grokPlanUsage()
      .then((plan) => {
        // An authoritative missing meter or another pool clears the old reading.
        setGrokPlan((previous) => plan === null ? undefined : planAfterRefresh(previous, plan));
        markVendorPlanKnown("grok");
      })
      .catch(() => {
        setGrokPlan((previous) => planAfterRefresh(previous, undefined));
        markVendorPlanKnown("grok");
      });
  }, [markVendorPlanKnown]);

  const refreshCodexPlan = useCallback(() => {
    if (!window.workhorse?.codexPlanUsage) return;
    void window.workhorse
      .codexPlanUsage()
      .then((plan) => {
        setCodexPlan((previous) => planAfterRefresh(previous, plan));
        markVendorPlanKnown("codex");
      })
      .catch(() => {
        setCodexPlan((previous) => planAfterRefresh(previous, undefined));
        markVendorPlanKnown("codex");
      });
  }, [markVendorPlanKnown]);

  const ingestCursorLedger = useCallback(() => {
    if (!window.workhorse?.cursorLedgerEvents) return;
    void window.workhorse
      .cursorLedgerEvents({ startDate: rangeStart("today"), endDate: Date.now() })
      .then((events) => {
        if (!events?.length) return;
        setState((current) => {
          const joined = joinCursorLedgerEvents({
            events,
            sessions: current.sessions
              .filter((session) => session.provider === "cursor")
              .map((session) => ({
                id: session.id,
                vendorSessionId: session.vendorSessionId,
                model: session.model,
                projectId: session.projectId,
              })),
          });
          if (!joined.length) return current;
          const usage = applyCursorLedger(current.usage, joined);
          if (usage === current.usage) return current;
          return { ...current, usage };
        });
      })
      .catch(() => undefined);
  }, []);
  ingestCursorLedgerRef.current = ingestCursorLedger;

  const refreshCursorPlan = useCallback(() => {
    // No bridge method at all is not a failed reading, it is no meter.
    if (!window.workhorse?.cursorPlanUsage) {
      setCursorPlan(undefined);
      return;
    }
    void window.workhorse
      .cursorPlanUsage()
      .then((plan) => {
        setCursorPlan((previous) => planAfterRefresh(previous, plan));
        markVendorPlanKnown("cursor");
      })
      .catch(() => {
        setCursorPlan((previous) => planAfterRefresh(previous, undefined));
        markVendorPlanKnown("cursor");
      });
    ingestCursorLedger();
  }, [ingestCursorLedger, markVendorPlanKnown]);

  const refreshGeminiPlan = useCallback(() => {
    setGeminiPlan(undefined);
    markVendorPlanKnown("gemini");
  }, [markVendorPlanKnown]);

  const refreshClaudePlan = useCallback(() => {
    if (!window.workhorse?.claudePlanUsage) return;
    void window.workhorse
      .claudePlanUsage()
      .then((plan) => {
        setClaudePlan((previous) => planAfterRefresh(previous, plan));
        markVendorPlanKnown("claude");
        if (plan) {
          if (claudePlanRetry.current) window.clearTimeout(claudePlanRetry.current);
          claudePlanRetry.current = null;
          return;
        }
        if (claudePlanRetry.current) return;
        claudePlanRetry.current = window.setTimeout(() => {
          claudePlanRetry.current = null;
          void window.workhorse?.claudePlanUsage?.().then((again) => {
            if (again) setClaudePlan(again);
          });
        }, 90_000);
      })
      .catch(() => {
        setClaudePlan((previous) => planAfterRefresh(previous, undefined));
        markVendorPlanKnown("claude");
      });
  }, [markVendorPlanKnown]);

  const refreshCustomPlans = useCallback(() => {
    const askHost = window.workhorse?.customPlanUsage;
    if (!askHost) return;
    const now = Date.now();
    // Who is asked, and whose answer is kept, are both `runCustomMeterBeat`'s
    // call: only bots that are on, hold a key, and are not backing off after a
    // run of silent rounds, and only slots still on the desk when the answer
    // lands. The store owns the four writes and the clock, nothing else.
    void runCustomMeterBeat({
      bots: stateRef.current.settings.customBots,
      health: meterHealthRef.current,
      now,
      ask: (bot) =>
        askHost({
          baseUrl: bot.baseUrl,
          apiKey: bot.apiKey,
          model: bot.model,
          credentialId: bot.credentialId || `custom-bot-${bot.id}`,
        }),
      // Read at the moment the answer lands, not closed over at the moment the
      // question was asked: a delete or a switch-off in the gap wins.
      liveBots: () => stateRef.current.settings.customBots,
      // Two leftover beats can run in parallel; an older one must not write
      // past a newer one. The live `lastTriedAt` ref only updates on render,
      // so the previous check — comparing a beat's `now` against it — read
      // a stale value whenever two answers landed in the same React batch
      // and let the slower older beat overwrite the faster newer one. The
      // per-bot generation counter lives outside React state and is bumped
      // synchronously at dispatch, so the second beat's `reserve` makes
      // the first beat's answer-time check fire and drop the stale write.
      reserve: (id) => {
        const current = meterGenerationRef.current[id] ?? 0;
        meterGenerationRef.current[id] = current + 1;
        return current + 1;
      },
      liveGeneration: (id) => meterGenerationRef.current[id],
      writePlan: (id, plan) =>
        setCustomPlans((current) => ({ ...current, [id]: planAfterRefresh(current[id], plan) })),
      markKnown: (id) => setCustomPlanKnown((current) => ({ ...current, [id]: true })),
      writeHealth: (id, answered) =>
        setCustomMeterHealth((current) => ({ ...current, [id]: customMeterHealthAfter(current[id], answered, now) })),
    });
  }, []);

  const refreshAllPlans = useCallback(() => {
    refreshGrokPlan();
    refreshCodexPlan();
    refreshClaudePlan();
    refreshCursorPlan();
    refreshGeminiPlan();
    refreshCustomPlans();
  }, [refreshGrokPlan, refreshCodexPlan, refreshClaudePlan, refreshCursorPlan, refreshGeminiPlan, refreshCustomPlans]);

  /*
   * The meters used to refresh on launch, while the Usage pane was open, and
   * when Auto routed a send. A desk with routing set by hand and Usage closed
   * therefore served its launch reading for as long as it stayed up: sixteen
   * hours on 2026-09-22, "6% left" the whole time four workers spent the pool.
   * Leftover the desk cannot see is leftover it cannot finish. The beat asks
   * only for plans older than the routing stale age, so a fresh reading costs
   * nothing and an idle desk makes four calls an hour per vendor at most.
   */
  useEffect(() => {
    if (!ready) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      refreshPlansForRouting(plansRef.current);
    }, PLAN_BEAT_MS);
    return () => window.clearInterval(timer);
  }, [ready, refreshPlansForRouting]);
  // Declared far above, beside plansRef, because the routing paths run before
  // any of these refreshers exist in this body.
  runPlanRefresh.current = refreshAllPlans;

  useEffect(() => {
    if (ready) refreshAllPlans();
  }, [ready, refreshAllPlans]);

  const setRetentionDays = useCallback((days: number) => {
    setState((current) => ({
      ...current,
      settings: { ...current.settings, retentionDays: normalizeRetentionDays(days) },
    }));
  }, []);

  const setUsageBudget = useCallback((provider: ProviderId, tokens: number | null) => {
    setState((current) => {
      const usageBudgets = { ...current.settings.usageBudgets };
      if (tokens && tokens > 0) usageBudgets[provider] = Math.round(tokens);
      else delete usageBudgets[provider];
      return { ...current, settings: { ...current.settings, usageBudgets } };
    });
  }, []);

  const updateWatch = useCallback((patch: Partial<WatchSettings>) => {
    setState((current) => ({
      ...current,
      settings: {
        ...current.settings,
        watch: normalizeWatch({ ...current.settings.watch, ...patch }),
      },
    }));
  }, []);

  const updateRouting = useCallback((patch: Partial<RoutingSettings>) => {
    setState((current) => ({
      ...current,
      settings: {
        ...current.settings,
        routing: normalizeRouting({ ...current.settings.routing, ...patch }),
      },
    }));
  }, []);

  const saveBotKnowledgeRubric = useCallback(
    (key: string, rubric: import("./bot-knowledge-rubric").BotKnowledgeRubricOverride | null) => {
      setState((current) => {
        const depth = savedBotKnowledgeDepth(current.settings.botKnowledge);
        const merged = mergeBotKnowledgeRubric(current.settings.botKnowledge, key, rubric);
        const normalized = normalizeBotKnowledge(merged);
        const botKnowledge = (depth ? { ...normalized, depth } : normalized) as typeof normalized;
        const nextSettings = { ...current.settings };
        const hasModels = Boolean(botKnowledge.byModel && Object.keys(botKnowledge.byModel).length > 0);
        if (hasModels || depth) nextSettings.botKnowledge = botKnowledge;
        else delete nextSettings.botKnowledge;
        return { ...current, settings: nextSettings };
      });
    },
    [],
  );

  const saveBotKnowledgeDepth = useCallback((tier: "quick" | "balanced" | "deep") => {
    setState((current) => ({
      ...current,
      settings: {
        ...current.settings,
        botKnowledge: {
          ...(current.settings.botKnowledge ?? {}),
          depth: tier,
        } as NonNullable<typeof current.settings.botKnowledge>,
      },
    }));
  }, []);

  const updateSkillDiscovery = useCallback((patch: Partial<SkillDiscoverySettings>) => {
    setState((current) => ({
      ...current,
      settings: {
        ...current.settings,
        skills: normalizeSkillDiscovery({ ...current.settings.skills, ...patch }),
      },
    }));
  }, []);

  const updateJudge = useCallback((patch: Partial<JudgeSettings>) => {
    // Switching the judge on again is asking for another try at the reports
    // it gave up on. The table moves on first, so a failure it still holds is
    // not read back onto a run the store just cleared.
    if (patch.enabled === true) rearmJudgeSlots(judgeSlotsRef.current);
    setState((current) => ({
      ...current,
      settings: {
        ...current.settings,
        judge: normalizeJudge({ ...(current.settings.judge ?? {}), ...patch }),
      },
      sessions: patch.enabled === true ? forgetJudgeFailures(current.sessions) : current.sessions,
    }));
  }, []);

  const updateAgentSystems = useCallback((patch: Partial<AgentSystemsSettings>) => {
    setState((current) => ({
      ...current,
      settings: {
        ...current.settings,
        agentSystems: normalizeAgentSystems({
          inboundSessionId: patch.inboundSessionId ?? "",
          inboundProjectId: patch.inboundProjectId ?? "",
        }),
      },
    }));
  }, []);

  const updateLocalCompute = useCallback((settings: import("./types").LocalComputeSettings) => {
    setState((current) => ({
      ...current,
      settings: {
        ...current.settings,
        localCompute: { ...normalizeLocalComputeSettings(settings), legacyEnvironmentFallback: false },
      },
    }));
  }, []);

  const updateWorkshop = useCallback(async (settings: WorkshopSettings) => {
    const current = stateRef.current;
    const next = {
      ...current,
      settings: {
        ...current.settings,
        workshop: normalizeWorkshopSettings(settings),
      },
    };
    stateRef.current = next;
    setState(next);
    if (persistTimer.current) {
      window.clearTimeout(persistTimer.current);
      persistTimer.current = null;
    }
    if (!window.workhorse?.saveState) return;
    const saved = storedChats(applyComposerDrafts(next.sessions, composerDraftsRef.current));
    await window.workhorse.saveState({
      ...next,
      sessions: saved,
      activeSessionId:
        next.activeSessionId && saved.some((session) => session.id === next.activeSessionId)
          ? next.activeSessionId
          : null,
    });
  }, []);

  const setSessionWorkshopPacks = useCallback((sessionId: string, packIds: string[]) => {
    const ids = normalizeWorkshopPackIds(packIds) ?? [];
    const current = stateRef.current;
    let changed = false;
    const sessions = current.sessions.map((session) => {
      if (session.id !== sessionId) return session;
      const prev = session.workshopPacks ?? [];
      if (prev.length === ids.length && prev.every((id, index) => id === ids[index])) return session;
      changed = true;
      return { ...session, workshopPacks: ids.length > 0 ? ids : undefined };
    });
    if (!changed) return;
    // Written onto the ref first so a following updateWorkshop snapshot keeps this chat's list.
    const next = { ...current, sessions };
    stateRef.current = next;
    setState(next);
  }, []);

  const dropWorkshopPackFromChats = useCallback((packId: string) => {
    const id = packId.trim();
    if (!id) return;
    const current = stateRef.current;
    let changed = false;
    const sessions = current.sessions.map((session) => {
      const ids = session.workshopPacks;
      if (!ids?.includes(id)) return session;
      changed = true;
      const nextIds = ids.filter((item) => item !== id);
      return { ...session, workshopPacks: nextIds.length > 0 ? nextIds : undefined };
    });
    if (!changed) return;
    const next = { ...current, sessions };
    stateRef.current = next;
    setState(next);
  }, []);

  const dropPlan = useCallback((sessionId: string) => {
    const current = stateRef.current;
    let changed = false;
    const sessions = current.sessions.map((session) => {
      if (session.id !== sessionId || !session.planRun) return session;
      changed = true;
      return { ...session, planRun: undefined };
    });
    if (!changed) return;
    const next = { ...current, sessions };
    stateRef.current = next;
    setState(next);
  }, []);

  const grantPlanExternalAgents = useCallback((sessionId: string, allow: boolean) => {
    setState((current) => ({
      ...current,
      sessions: current.sessions.map((session) => {
        if (session.id !== sessionId || !session.planRun) return session;
        return {
          ...session,
          planRun: allow ? grantExternalAgents(session.planRun) : revokeExternalAgents(session.planRun),
        };
      }),
    }));
  }, []);

  // Public leaderboard scores. Main downloads and caches them; this applies the
  // table routing reads and keeps the status the Bot knowledge pane shows.
  const [botScores, setBotScores] = useState<BotScoresView | null>(null);
  const applyBotScoresView = useCallback((raw: unknown) => {
    if (!raw || typeof raw !== "object") return;
    const view = raw as Partial<BotScoresView>;
    const feed = normalizeBotScoresFeed(view.feed);
    const prices = normalizeModelPricesFeed(view.prices);
    applyBotScoresFeed(feed);
    applyModelPrices(prices);
    setBotScores({ feed, prices, status: { refreshing: false, ...(view.status ?? {}) } });
  }, []);
  useEffect(() => {
    if (!ready) return;
    void window.workhorse?.scoresRead?.().then(applyBotScoresView).catch(() => undefined);
    return window.workhorse?.onScoresUpdated?.(applyBotScoresView);
  }, [ready, applyBotScoresView]);
  const refreshBotScores = useCallback(async () => {
    if (!window.workhorse?.scoresRefresh) return;
    setBotScores((current) => (current ? { ...current, status: { ...current.status, refreshing: true } } : current));
    try {
      applyBotScoresView(await window.workhorse.scoresRefresh());
    } catch {
      setBotScores((current) => (current ? { ...current, status: { ...current.status, refreshing: false } } : current));
    }
  }, [applyBotScoresView]);

  const [agentRuntimes, setAgentRuntimes] = useState<import("./external-catalog").AgentRuntimeStatus[]>([]);
  const [agentCatalog, setAgentCatalog] = useState<import("./external-catalog").ExternalAgent[]>([]);

  const refreshAgentRuntimes = useCallback(async () => {
    const result = await window.workhorse?.detectAgentRuntimes?.();
    if (!result) return;
    setAgentRuntimes(result.statuses ?? []);
    agentRuntimesRef.current = result.statuses ?? [];
    agentCatalogRef.current = result.agents ?? [];
    setAgentCatalog(agentCatalogRef.current);
  }, []);

  useEffect(() => {
    if (ready) void refreshAgentRuntimes();
  }, [ready, refreshAgentRuntimes]);

  const installExternalMcp = useCallback(async (hosts?: string[]) => {
    const result = await window.workhorse?.installExternalMcp?.(hosts);
    return result ?? { ok: false, message: "Workhorse desktop only." };
  }, []);

  const linkConfig = useCallback(async () => {
    return (await window.workhorse?.linkConfig?.()) ?? "";
  }, []);

  const linkGrokBotOneshot = useCallback(async () => {
    return (await window.workhorse?.linkGrokBotOneshot?.()) ?? "";
  }, []);

  const [grokBotWakeStatus, setGrokBotWakeStatus] = useState<GrokBotWakeStatus | null>(null);
  const refreshGrokBotWake = useCallback(async () => {
    const status = await window.workhorse?.grokBotWakeStatus?.() ?? {
      configured: false,
      shimReachable: false,
      ready: false,
      message: "Workhorse desktop only.",
    };
    setGrokBotWakeStatus(status);
    return status;
  }, []);
  const saveGrokBotWake = useCallback(async (input: GrokBotWakeInput) => {
    const status = await window.workhorse?.saveGrokBotWake?.(input) ?? {
      configured: false,
      shimReachable: false,
      ready: false,
      message: "Workhorse desktop only.",
    };
    setGrokBotWakeStatus(status);
    return status;
  }, []);

  useEffect(() => {
    if (ready) void refreshGrokBotWake();
  }, [ready, refreshGrokBotWake]);

  const installLinkCommand = useCallback(async () => {
    const result = await window.workhorse?.installLinkCommand?.();
    return result ?? { ok: false, message: "Workhorse desktop only." };
  }, []);

  const updateLearning = useCallback((patch: Partial<import("./learning-types").LearningSettings>) => {
    setState((current) => ({
      ...current,
      settings: {
        ...current.settings,
        learning: normalizeLearning({ ...current.settings.learning, ...patch }),
      },
    }));
  }, []);

  const denyWatchHold = useCallback(() => {
    if (!watchHold || consumedHolds.current.has(watchHold)) return;
    consumedHolds.current.add(watchHold);
    setWatchHolds(list => list.filter(item => item !== watchHold));
    if (!watchHold.hideUser) setReturnedPrompts(list => [...list, {
      sessionId: watchHold.sessionId, text: watchHold.restoreText ?? watchHold.text, images: watchHold.images,
    }]);
  }, [watchHold]);

  const clearWatchRestore = useCallback(() => {
    setReturnedPrompts(list => list.filter(item => item !== watchRestore));
  }, [watchRestore]);

  const permitWatchHold = useCallback(
    (kind: "once" | "conversation" | "until-reset") => {
      const hold = watchHold;
      const sessionId = state.activeSessionId;
      const session = stateRef.current.sessions.find(item => item.id === sessionId);
      if (!session || !canApplyWatch(hold, stateRef.current.activeSessionId, session)) {
        if (hold) denyWatchHold();
        return;
      }
      if (hold && consumedHolds.current.has(hold)) return;
      if (hold) consumedHolds.current.add(hold);
      const key = watchKeyForSession(session);
      if (kind === "until-reset" && key) {
        setState((current) => ({
          ...current,
          watchPermits: {
            ...current.watchPermits,
            [key]: { ...current.watchPermits[key], day: dayKey() },
          },
        }));
      }
      if (kind === "conversation" && key && sessionId) {
        const today = dayKey();
        setState((current) => ({
          ...current,
          watchPermits: {
            ...current.watchPermits,
            [key]: {
              ...current.watchPermits[key],
              sessions: { ...current.watchPermits[key]?.sessions, [sessionId]: today },
            },
          },
        }));
      }
      setWatchHolds(list => list.filter(item => item !== hold));
      if (!hold?.text.trim() && !(hold?.images && hold.images.length > 0)) return;
      send(hold.restoreText ?? hold.text, {
        sessionId: hold.sessionId,
        permitKey: key,
        onRefusal: () => {
          if (!hold.hideUser) setReturnedPrompts(list => [...list, {
            sessionId: hold.sessionId, text: hold.restoreText ?? hold.text, images: hold.images,
          }]);
        },
        images: hold.images,
        replaceUserId: hold.replaceUserId,
        steer: hold.steer,
        vendorText: hold.vendorText,
        permit: true,
        hideUser: hold.hideUser,
      });
    },
    [send, watchHold, state.activeSessionId, denyWatchHold],
  );

  const watchStatuses = useMemo(
    () =>
      watchVendorStatuses({
        settings: state.settings,
        usage: state.usage,
        plans: { grok: grokPlan, codex: codexPlan, claude: claudePlan, cursor: cursorPlan, gemini: geminiPlan, custom: customPlans },
        permits: state.watchPermits,
        dayMarks: state.watchDayMarks,
      }),
    [state.settings, state.usage, state.watchPermits, state.watchDayMarks, grokPlan, codexPlan, claudePlan, cursorPlan, geminiPlan, customPlans],
  );

  const watchNotices = useMemo(() => collectWatchNotices(watchStatuses), [watchStatuses]);

  useEffect(() => {
    const leftovers = leftoverByWatchKey(watchStatuses);
    const marks = syncWatchDayMarks(state.watchDayMarks ?? {}, leftovers);
    const permits = pruneWatchPermits(state.watchPermits);
    if (marks === state.watchDayMarks && permits === state.watchPermits) return;
    setState((current) => ({
      ...current,
      watchDayMarks: marks,
      watchPermits: permits,
    }));
  }, [state.watchPermits, state.watchDayMarks, watchStatuses]);

  const cancelRun = useCallback((sessionId?: string) => {
    const asked = sessionId ?? stateRef.current.activeSessionId;
    if (!asked || !teamRef.current.canStop(asked)) return;
    const snapshot = stateRef.current;
    const targets = new Set([asked, ...descendantSessionIds(snapshot.sessions, asked)]);
    const active = (session: Session) => session.status === "running" || session.status === "needs-input" || session.agentRun?.status === "running";
    const awaiting = new Set<string>();
    for (const child of snapshot.sessions) {
      if (!targets.has(child.id) || (!active(child) && !liveTurnPending.current.has(child.id))) continue;
      liveTurnPending.current.delete(child.id);
      if (receipts.requestStop(child.id, grokAssistantId.current[child.id])) awaiting.add(child.id);
      cancelVendorSession(child);
    }
    setState((current) => {
      const now = Date.now();
      let sessions = current.sessions.map((session) => {
        if (!targets.has(session.id)) return session;
        return {
          ...session,
          queue: (session.queue ?? []).filter(item => item.joinAttempt == null &&
            !(session.goal?.status === "active" && item.hideUser && !item.scheduledRunId)),
          goal: pauseStoppedGoal(session.goal),
          lineup: session.lineup ? { ...session.lineup, notifiedAt: now } : undefined,
          status: awaiting.has(session.id) && active(session) ? "running" as const : "idle" as const,
          agentRun: session.agentRun && active(session) && !awaiting.has(session.id) ? {
            ...session.agentRun,
            status: "cancelled" as const,
            finishedAt: now,
            error: "Cancelled with its parent lifecycle.",
          } : session.agentRun,
        };
      });
      for (const session of current.sessions) {
        if (!targets.has(session.id) || !session.parentId) continue;
        if (!active(session) || awaiting.has(session.id)) continue;
        sessions = applyChildIdleSync(sessions, session.id, "cancelled", { now });
        const stepId = session.agentRun?.planStepId;
        const parentId = session.parentId;
        if (!stepId || !parentId) continue;
        sessions = sessions.map((item) => {
          if (item.id !== parentId || item.planRun?.status !== "running") return item;
          const plan = readyAfterCancel(item.planRun, stepId, now);
          return plan ? { ...item, planRun: plan } : item;
        });
      }
      sessions = queueOpenPlanResume(sessions, now);
      return { ...current, sessions };
    });
  }, []);

  const stopVendorTask = useCallback((sessionId: string, taskId: string) => {
    const snapshot = stateRef.current;
    const owner = snapshot.sessions.find((item) => item.id === sessionId);
    const target = owner?.vendorTasks?.find((task) => task.id === taskId);
    if (!owner || target?.status !== "running" ||
        (owner.status !== "running" && owner.status !== "needs-input")) return;
    // This protocol cancels a turn and cannot attest to an individual task's exit.
    // Keep the vendor task protected until an actual task update arrives.
    cancelRun(sessionId);
  }, [cancelRun]);

  const dismissVendorTask = useCallback((sessionId: string, taskId: string) => {
    setState((current) => ({
      ...current,
      sessions: current.sessions.map((session) => {
        if (session.id !== sessionId) return session;
        const vendorTasks = dismissVendorTaskInList(session.vendorTasks, taskId);
        return vendorTasks === session.vendorTasks ? session : { ...session, vendorTasks };
      }),
    }));
  }, []);

  const quit = useCallback(() => {
    void window.workhorse?.quit();
  }, []);

  const checkAppUpdate = useCallback(async (opts?: { reveal?: boolean }): Promise<AppUpdateCheckResult> => {
    if (!window.workhorse?.checkAppUpdate) {
      return { offer: null, error: "Restart Workhorse once so it can check for updates." };
    }
    const result = await window.workhorse.checkAppUpdate();
    if (result.error) {
      setAppUpdate(null);
      return result;
    }
    const offer = result.offer && result.offer.version !== APP_VERSION ? result.offer : null;
    setAppUpdate(() => {
      if (!offer) return null;
      if (!opts?.reveal && offer.version === stateRef.current.dismissedUpdateVersion) return null;
      return offer;
    });
    return { offer };
  }, []);

  const applyAppUpdate = useCallback(async (version?: string) => {
    const wanted = version ?? appUpdate?.version;
    if (!wanted || appUpdateBusy) return;
    if (!window.workhorse?.applyAppUpdate) {
      setAppUpdateError("Restart Workhorse once so it can install updates in place.");
      return;
    }
    setAppUpdateBusy(true);
    setAppUpdateError(null);
    const result = await window.workhorse.applyAppUpdate(wanted);
    if (result.ok) return;
    setAppUpdateBusy(false);
    setAppUpdateError(result.message);
  }, [appUpdate, appUpdateBusy]);

  useEffect(() => {
    if (!ready) return;
    void checkAppUpdate().catch(() => {});
    const timer = window.setInterval(() => void checkAppUpdate().catch(() => {}), 6 * 60 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [ready, checkAppUpdate]);

  useEffect(() => {
    void window.workhorse?.learningConfigure?.(state.settings);
  }, [state.settings.learning, state.settings.customBots]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const due = stateRef.current.sessions.filter(
        (session) => session.goal && !session.goal.terminal && session.goal.deadlineAt && Date.now() >= session.goal.deadlineAt,
      );
      if (due.length === 0) return;
      for (const session of due) {
        if (session.status === "running" || session.status === "needs-input") cancelVendorSession(session);
      }
      setState((current) => {
        const settled = settleSessionGoals(current.sessions);
        if (!settled.changed) return current;
        return { ...current, sessions: settled.sessions };
      });
    }, 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const value = useMemo<Store>(
    () => ({
      ...state,
      ready,
      catalogRev,
      deskSkills,
      createProject,
      openSheet,
      closeSheet,
      selectProject,
      linkFolder,
      unlinkFolder,
      linkSessionFolder,
      unlinkSessionFolder,
      addReference,
      removeReference,
      archiveProject,
      deleteProject,
      reorderProjects,
      startSession,
      openProjectAgent,
      retainChatPreview,
      summarizeLineup,
      setSessionModel,
      setSessionVendor,
      setSessionRoutingMode,
      setCrewMode,
      setMissionCaps,
      setSpawnAllowlist,
      resumeAgentRun,
      retryAgentRun,
      reassignAgentRun,
      createCustomBot,
      installCustomBot,
      deleteCustomBot,
      updateCustomBot,
      setCustomBotEnabled,
      probeCustomDraft,
      probeCustomBot,
      refreshVendorModels,
      setSessionEffort,
      setSessionFastMode,
      setSessionContextWindow,
      setSessionEnvironment,
      selectSession,
      setComposerDraft,
      renameSession,
      deleteSession,
      deleteWorkers,
      archiveSession,
      moveSession,

      forkFrom,
      send,
      dropQueued,
      steerQueued,
      resendFrom,
      rewindTo,
      editMessageId,
      requestEditMessage,
      requestEditLastPrompt,
      clearEditMessage,
      cancelRun,
      stopVendorTask,
      dismissVendorTask,
      setMode,
      setDeskAccess,
      setSandbox,
      setComputer,
      setComputerDefault,
      setChatPreset,
      setSessionVisual,
      noteDiagramReply,
      setSecurityPolicy,
      setMcpServers,
      probeMcpServer,
      setApiTools,
      testApiTool,
      refreshGrokLogin,
      refreshCodexLogin,
      refreshClaudeLogin,
      refreshCursorLogin,
      refreshGeminiLogin,
      refreshCustomLogin,
      cycleTheme,
      toggleWorkhorseTheme,
      answerPermission,
      promptChromeAccess,
      answerChromeAccess,
      setChromeAlways,
      demoPermission,
      recordUsage,
      openSettings,
      closeSettings,
      openAddBot,
      closeAddBot,
      setSettingsSection,
      folderExists,
      missingFolderPaths,
      listDeskSkills,
      refreshDeskSkills,
      massSendVendor,
      exportSession,
      importDeskSkill,
      readDeskSkill,
      deleteDeskSkill,
      pushDeskSkill,
      updateProfile,
      setLlmConnected,
      setLlmEnabled,
      updateLlmLink,
      updateCustomLlm,
      setTheme,
      openUsage,
      closeUsage,
      setUsageRange,
      setUsagePlanWindow,
      setSidebarWidth,
      setThreadWidth,
      setUsageBudget,
      setRetentionDays,
      updateWatch,
      updateRouting,
      saveBotKnowledgeRubric,
      saveBotKnowledgeDepth,
      updateSkillDiscovery,
      updateAgentSystems,
      updateJudge,
      updateLocalCompute,
      updateWorkshop,
      setSessionWorkshopPacks,
      dropWorkshopPackFromChats,
      dropPlan,
      grantPlanExternalAgents,
      botScores,
      refreshBotScores,
      agentRuntimes,
      agentCatalog,
      refreshAgentRuntimes,
      installExternalMcp,
      linkConfig,
      linkGrokBotOneshot,
      grokBotWakeStatus,
      refreshGrokBotWake,
      saveGrokBotWake,
      installLinkCommand,
      updateLearning,
      watchNotices,
      watchHold,
      watchRestore,
      permitWatchHold,
      denyWatchHold,
      clearWatchRestore,
      grokPlan,
      refreshGrokPlan,
      codexPlan,
      refreshCodexPlan,
      claudePlan,
      refreshClaudePlan,
      cursorPlan,
      refreshCursorPlan,
      geminiPlan,
      refreshGeminiPlan,
      customPlans,
      customPlanKnown,
      vendorPlanKnown,
      refreshCustomPlans,
      quit,
      appUpdate,
      appUpdateBusy,
      appUpdateError,
      checkAppUpdate,
      applyAppUpdate,
      team,
    }),
    [
      team,
      state,
      ready,
      catalogRev,
      deskSkills,
      // A folder dying is a redraw: without this the memo holds the old set and
      // Project Home never hears about it.
      missingFolderPaths,
      createProject,
      openSheet,
      closeSheet,
      selectProject,
      linkFolder,
      unlinkFolder,
      linkSessionFolder,
      unlinkSessionFolder,
      addReference,
      removeReference,
      archiveProject,
      deleteProject,
      reorderProjects,
      startSession,
      openProjectAgent,
      retainChatPreview,
      summarizeLineup,
      setSessionModel,
      setSessionVendor,
      setSessionRoutingMode,
      setCrewMode,
      setMissionCaps,
      setSpawnAllowlist,
      resumeAgentRun,
      retryAgentRun,
      reassignAgentRun,
      createCustomBot,
      installCustomBot,
      deleteCustomBot,
      updateCustomBot,
      setCustomBotEnabled,
      probeCustomDraft,
      probeCustomBot,
      refreshVendorModels,
      setSessionEffort,
      setSessionFastMode,
      setSessionContextWindow,
      setSessionEnvironment,
      selectSession,
      setComposerDraft,
      renameSession,
      deleteSession,
      deleteWorkers,
      archiveSession,
      moveSession,

      forkFrom,
      send,
      dropQueued,
      steerQueued,
      resendFrom,
      rewindTo,
      editMessageId,
      requestEditMessage,
      requestEditLastPrompt,
      clearEditMessage,
      cancelRun,
      stopVendorTask,
      dismissVendorTask,
      setMode,
      setDeskAccess,
      setSandbox,
      setComputer,
      setComputerDefault,
      setChatPreset,
      setSessionVisual,
      noteDiagramReply,
      setSecurityPolicy,
      setMcpServers,
      probeMcpServer,
      setApiTools,
      testApiTool,
      refreshGrokLogin,
      refreshCodexLogin,
      refreshClaudeLogin,
      refreshCursorLogin,
      refreshGeminiLogin,
      refreshCustomLogin,
      cycleTheme,
      toggleWorkhorseTheme,
      answerPermission,
      promptChromeAccess,
      answerChromeAccess,
      setChromeAlways,
      demoPermission,
      recordUsage,
      openSettings,
      closeSettings,
      openAddBot,
      closeAddBot,
      setSettingsSection,
      listDeskSkills,
      refreshDeskSkills,
      massSendVendor,
      exportSession,
      importDeskSkill,
      readDeskSkill,
      deleteDeskSkill,
      pushDeskSkill,
      updateProfile,
      setLlmConnected,
      setLlmEnabled,
      updateLlmLink,
      updateCustomLlm,
      setTheme,
      openUsage,
      closeUsage,
      setUsageRange,
      setUsagePlanWindow,
      setSidebarWidth,
      setThreadWidth,
      setUsageBudget,
      setRetentionDays,
      updateWatch,
      updateRouting,
      saveBotKnowledgeRubric,
      saveBotKnowledgeDepth,
      updateSkillDiscovery,
      updateAgentSystems,
      updateJudge,
      updateLocalCompute,
      updateWorkshop,
      setSessionWorkshopPacks,
      dropWorkshopPackFromChats,
      dropPlan,
      grantPlanExternalAgents,
      botScores,
      refreshBotScores,
      agentRuntimes,
      agentCatalog,
      refreshAgentRuntimes,
      installExternalMcp,
      linkConfig,
      linkGrokBotOneshot,
      grokBotWakeStatus,
      refreshGrokBotWake,
      saveGrokBotWake,
      installLinkCommand,
      updateLearning,
      watchNotices,
      watchHold,
      watchRestore,
      permitWatchHold,
      denyWatchHold,
      clearWatchRestore,
      grokPlan,
      refreshGrokPlan,
      codexPlan,
      refreshCodexPlan,
      claudePlan,
      refreshClaudePlan,
      cursorPlan,
      refreshCursorPlan,
      geminiPlan,
      refreshGeminiPlan,
      customPlans,
      customPlanKnown,
      vendorPlanKnown,
      refreshCustomPlans,
      quit,
      appUpdate,
      appUpdateBusy,
      appUpdateError,
      checkAppUpdate,
      applyAppUpdate,
    ],
  );

  selectorStore.current = value;
  useLayoutEffect(() => {
    for (const listener of selectorListeners.current) listener();
  }, [value]);

  // An empty, editable desk during startup could swallow the first chat
  // when the saved snapshot arrived. Keep actions off the placeholder.
  if (!ready) {
    return (
      <main style={{ display: "grid", placeContent: "center", height: "100vh", textAlign: "center", gap: 12 }}>
        {restoreFailed ? (
          <>
            <p role="alert">Workhorse couldn’t open this desk. Check that its files are available.</p>
            <button type="button" onClick={() => window.location.reload()}>Try again</button>
          </>
        ) : <p role="status">Opening your desk…</p>}
      </main>
    );
  }
  return (
    <StoreRuntimeContext.Provider value={selectorRuntime}>
      <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
    </StoreRuntimeContext.Provider>
  );
}

const EMPTY_SESSIONS: Session[] = [];

function sameSessionList(left: Session[], right: Session[]): boolean {
  return left.length === right.length && left.every((session, index) => session === right[index]);
}

export function useActiveProject() {
  return useStoreSelector((store) => store.projects.find((project) => project.id === store.activeProjectId) ?? null);
}

export function useActiveSession() {
  return useStoreSelector((store) => store.sessions.find((session) => session.id === store.activeSessionId) ?? null);
}

export function useProjectSessions(projectId: string | null, archived = false) {
  return useStoreSelector(
    (store) => (projectId ? store.sessions.filter((session) => sidebarKeepsChat(session, { projectId, archived })) : EMPTY_SESSIONS),
    sameSessionList,
  );
}

/** Chats with no project. Same rule as the project list — see sidebarKeepsChat. */
export function useLooseSessions(archived = false) {
  return useStoreSelector(
    (store) => store.sessions.filter((session) => sidebarKeepsChat(session, { projectId: null, archived })),
    sameSessionList,
  );
}

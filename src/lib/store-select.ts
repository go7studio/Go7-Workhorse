import { crewWorkers } from "./crew-tray";
import { sortActivityWorkers } from "./orchestration-ui";
import { projectWritesKey } from "./project-edits";
import type { Store } from "./store";
import type { PlanStep, Project, Session } from "./types";

/**
 * Desk slices for the surfaces that sit beside a running chat.
 *
 * A streamed token rewrites the whole desk snapshot, so anything reading the
 * full store commits once per token. Each equality here names the fields its
 * surface can actually show and holds the previous value otherwise, which is
 * the same bargain `sameSidebarSessions` makes: assistant prose grows, these
 * do not repaint. Callbacks are compared by identity so a held slice can
 * never hand back a stale action.
 */

export function activeDeskSession(store: Pick<Store, "sessions" | "activeSessionId">): Session | null {
  return store.sessions.find((session) => session.id === store.activeSessionId) ?? null;
}

export type ComposerDesk = {
  session: Session | null;
  settings: Store["settings"];
  deskSkills: Store["deskSkills"];
  watchRestore: Store["watchRestore"];
  send: Store["send"];
  cancelRun: Store["cancelRun"];
  dropQueued: Store["dropQueued"];
  steerQueued: Store["steerQueued"];
  clearWatchRestore: Store["clearWatchRestore"];
  setComposerDraft: Store["setComposerDraft"];
  setCrewMode: Store["setCrewMode"];
  setMissionCaps: Store["setMissionCaps"];
  setSpawnAllowlist: Store["setSpawnAllowlist"];
  linkSessionFolder: Store["linkSessionFolder"];
  unlinkSessionFolder: Store["unlinkSessionFolder"];
};

export function selectComposerDesk(store: Store): ComposerDesk {
  return {
    session: activeDeskSession(store),
    settings: store.settings,
    deskSkills: store.deskSkills,
    watchRestore: store.watchRestore,
    send: store.send,
    cancelRun: store.cancelRun,
    dropQueued: store.dropQueued,
    steerQueued: store.steerQueued,
    clearWatchRestore: store.clearWatchRestore,
    setComposerDraft: store.setComposerDraft,
    setCrewMode: store.setCrewMode,
    setMissionCaps: store.setMissionCaps,
    setSpawnAllowlist: store.setSpawnAllowlist,
    linkSessionFolder: store.linkSessionFolder,
    unlinkSessionFolder: store.unlinkSessionFolder,
  };
}

/** Everything the composer chip, the queue, and the send buttons can show. */
export function sameComposerSession(left: Session | null, right: Session | null): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.id === right.id &&
    left.status === right.status &&
    left.provider === right.provider &&
    left.model === right.model &&
    left.customBotId === right.customBotId &&
    left.effort === right.effort &&
    Boolean(left.fastMode) === Boolean(right.fastMode) &&
    left.mode === right.mode &&
    left.routingMode === right.routingMode &&
    (left.crewModes ?? []).join() === (right.crewModes ?? []).join() &&
    left.missionCaps?.maxCostUsd === right.missionCaps?.maxCostUsd &&
    left.missionCaps?.maxTokens === right.missionCaps?.maxTokens &&
    left.queue === right.queue &&
    left.grokCommands === right.grokCommands &&
    left.composerDraft === right.composerDraft &&
    left.composerImages === right.composerImages &&
    (left.spawnAllowlist ?? []).join() === (right.spawnAllowlist ?? []).join() &&
    (left.folders ?? []).map((folder) => folder.path).join("\0") === (right.folders ?? []).map((folder) => folder.path).join("\0")
  );
}

export function sameComposerDesk(left: ComposerDesk, right: ComposerDesk): boolean {
  if (left === right) return true;
  return (
    sameComposerSession(left.session, right.session) &&
    left.settings === right.settings &&
    left.deskSkills === right.deskSkills &&
    left.watchRestore === right.watchRestore &&
    left.send === right.send &&
    left.cancelRun === right.cancelRun &&
    left.dropQueued === right.dropQueued &&
    left.steerQueued === right.steerQueued &&
    left.clearWatchRestore === right.clearWatchRestore &&
    left.setComposerDraft === right.setComposerDraft &&
    left.setCrewMode === right.setCrewMode &&
    left.setMissionCaps === right.setMissionCaps &&
    left.setSpawnAllowlist === right.setSpawnAllowlist &&
    left.linkSessionFolder === right.linkSessionFolder &&
    left.unlinkSessionFolder === right.unlinkSessionFolder
  );
}

export type ContextDesk = {
  session: Session | null;
  settings: Store["settings"];
  usage: Store["usage"];
};

export function selectContextDesk(store: Store): ContextDesk {
  return { session: activeDeskSession(store), settings: store.settings, usage: store.usage };
}

/**
 * The meter estimates from the transcript, so a held session means the ring
 * settles on turn boundaries rather than ticking per token. A finished turn
 * changes `status`, a new turn changes the message count, and a vendor-read
 * window changes `contextUsed` — all three still move it.
 */
export function sameContextSession(left: Session | null, right: Session | null): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.id === right.id &&
    left.provider === right.provider &&
    left.model === right.model &&
    left.customBotId === right.customBotId &&
    left.status === right.status &&
    left.contextUsed === right.contextUsed &&
    left.messages.length === right.messages.length
  );
}

export function sameContextDesk(left: ContextDesk, right: ContextDesk): boolean {
  if (left === right) return true;
  return sameContextSession(left.session, right.session) && left.settings === right.settings && left.usage === right.usage;
}

export type ChatSpendSession = Pick<Session, "id" | "title" | "parentId">;

export type ChatSpendDesk = {
  session: ChatSpendSession | null;
  workers: ChatSpendSession[];
  usage: Store["usage"];
};

function chatSpendSession(session: Session | null): ChatSpendSession | null {
  if (!session) return null;
  return { id: session.id, title: session.title, parentId: session.parentId };
}

export function selectChatSpendDesk(store: Store): ChatSpendDesk {
  const session = activeDeskSession(store);
  const workers = session
    ? store.sessions
        .filter((item) => item.parentId === session.id)
        .map((item) => ({ id: item.id, title: item.title, parentId: item.parentId }))
    : [];
  return { session: chatSpendSession(session), workers, usage: store.usage };
}

function sameChatSpendSession(left: ChatSpendSession | null, right: ChatSpendSession | null): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return left.id === right.id && left.title === right.title && left.parentId === right.parentId;
}

export function sameChatSpendDesk(left: ChatSpendDesk, right: ChatSpendDesk): boolean {
  if (left === right) return true;
  if (left.usage !== right.usage) return false;
  if (!sameChatSpendSession(left.session, right.session)) return false;
  if (left.workers.length !== right.workers.length) return false;
  return left.workers.every((worker, index) => sameChatSpendSession(worker, right.workers[index] ?? null));
}

export type WatchDesk = {
  session: Session | null;
  settings: Store["settings"];
  watchHold: Store["watchHold"];
  watchNotices: Store["watchNotices"];
  watchPermits: Store["watchPermits"];
  watchDayMarks: Store["watchDayMarks"];
  usage: Store["usage"];
  pending: Store["pending"];
  grokPlan: Store["grokPlan"];
  codexPlan: Store["codexPlan"];
  claudePlan: Store["claudePlan"];
  cursorPlan: Store["cursorPlan"];
  geminiPlan: Store["geminiPlan"];
  customPlans: Store["customPlans"];
  answerPermission: Store["answerPermission"];
  permitWatchHold: Store["permitWatchHold"];
  denyWatchHold: Store["denyWatchHold"];
};

export function selectWatchDesk(store: Store): WatchDesk {
  return {
    session: activeDeskSession(store),
    settings: store.settings,
    watchHold: store.watchHold,
    watchNotices: store.watchNotices,
    watchPermits: store.watchPermits,
    watchDayMarks: store.watchDayMarks,
    usage: store.usage,
    pending: store.pending,
    grokPlan: store.grokPlan,
    codexPlan: store.codexPlan,
    claudePlan: store.claudePlan,
    cursorPlan: store.cursorPlan,
    geminiPlan: store.geminiPlan,
    customPlans: store.customPlans,
    answerPermission: store.answerPermission,
    permitWatchHold: store.permitWatchHold,
    denyWatchHold: store.denyWatchHold,
  };
}

/** A watch hold is keyed by vendor, bot, and chat — never by what was said. */
export function sameWatchSession(left: Session | null, right: Session | null): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.id === right.id &&
    left.parentId === right.parentId &&
    left.provider === right.provider &&
    left.model === right.model &&
    left.customBotId === right.customBotId
  );
}

export function sameWatchDesk(left: WatchDesk, right: WatchDesk): boolean {
  if (left === right) return true;
  return (
    sameWatchSession(left.session, right.session) &&
    left.settings === right.settings &&
    left.watchHold === right.watchHold &&
    left.watchNotices === right.watchNotices &&
    left.watchPermits === right.watchPermits &&
    left.watchDayMarks === right.watchDayMarks &&
    left.usage === right.usage &&
    left.pending === right.pending &&
    left.grokPlan === right.grokPlan &&
    left.codexPlan === right.codexPlan &&
    left.claudePlan === right.claudePlan &&
    left.cursorPlan === right.cursorPlan &&
    left.geminiPlan === right.geminiPlan &&
    left.customPlans === right.customPlans &&
    left.answerPermission === right.answerPermission &&
    left.permitWatchHold === right.permitWatchHold &&
    left.denyWatchHold === right.denyWatchHold
  );
}

export type SessionPaneDesk = {
  session: Session | null;
  projects: Store["projects"];
  settings: Store["settings"];
  forkFrom: Store["forkFrom"];
  selectSession: Store["selectSession"];
  folderExists: Store["folderExists"];
  setChatPreset: Store["setChatPreset"];
  setSessionVisual: Store["setSessionVisual"];
  noteDiagramReply: Store["noteDiagramReply"];
  openProjectAgent: Store["openProjectAgent"];
  send: Store["send"];
  retainChatPreview: Store["retainChatPreview"];
  summarizeLineup: Store["summarizeLineup"];
  stopVendorTask: Store["stopVendorTask"];
  dismissVendorTask: Store["dismissVendorTask"];
};

export function selectSessionPaneDesk(store: Store): SessionPaneDesk {
  return {
    session: activeDeskSession(store),
    projects: store.projects,
    settings: store.settings,
    forkFrom: store.forkFrom,
    selectSession: store.selectSession,
    folderExists: store.folderExists,
    setChatPreset: store.setChatPreset,
    setSessionVisual: store.setSessionVisual,
    noteDiagramReply: store.noteDiagramReply,
    openProjectAgent: store.openProjectAgent,
    send: store.send,
    retainChatPreview: store.retainChatPreview,
    summarizeLineup: store.summarizeLineup,
    stopVendorTask: store.stopVendorTask,
    dismissVendorTask: store.dismissVendorTask,
  };
}

/**
 * The transcript is the live surface, so this one keeps the session by
 * identity — every token of *this* chat still paints. What it drops is every
 * token of every other chat, and every unrelated desk write.
 */
export function sameSessionPaneDesk(left: SessionPaneDesk, right: SessionPaneDesk): boolean {
  if (left === right) return true;
  return (
    left.session === right.session &&
    left.projects === right.projects &&
    left.settings === right.settings &&
    left.forkFrom === right.forkFrom &&
    left.selectSession === right.selectSession &&
    left.folderExists === right.folderExists &&
    left.setChatPreset === right.setChatPreset &&
    left.setSessionVisual === right.setSessionVisual &&
    left.noteDiagramReply === right.noteDiagramReply &&
    left.openProjectAgent === right.openProjectAgent &&
    left.send === right.send &&
    left.retainChatPreview === right.retainChatPreview &&
    left.summarizeLineup === right.summarizeLineup &&
    left.stopVendorTask === right.stopVendorTask &&
    left.dismissVendorTask === right.dismissVendorTask
  );
}

/**
 * Usage is a settings surface, not the live transcript. It reads the event log,
 * the weekly plans, the fetch-known marks, and the range chip — never the
 * growing assistant message. Identity on those fields holds through a stream;
 * a finished turn that records usage, a plan refresh, or a settled fetch still
 * moves the pane.
 */
export type UsageDesk = {
  usage: Store["usage"];
  usageRange: Store["usageRange"];
  setUsageRange: Store["setUsageRange"];
  usagePlanWindow: Store["usagePlanWindow"];
  setUsagePlanWindow: Store["setUsagePlanWindow"];
  closeUsage: Store["closeUsage"];
  grokPlan: Store["grokPlan"];
  refreshGrokPlan: Store["refreshGrokPlan"];
  codexPlan: Store["codexPlan"];
  refreshCodexPlan: Store["refreshCodexPlan"];
  claudePlan: Store["claudePlan"];
  refreshClaudePlan: Store["refreshClaudePlan"];
  cursorPlan: Store["cursorPlan"];
  refreshCursorPlan: Store["refreshCursorPlan"];
  geminiPlan: Store["geminiPlan"];
  refreshGeminiPlan: Store["refreshGeminiPlan"];
  customPlans: Store["customPlans"];
  customPlanKnown: Store["customPlanKnown"];
  vendorPlanKnown: Store["vendorPlanKnown"];
  refreshCustomPlans: Store["refreshCustomPlans"];
  settings: Store["settings"];
};

export function selectUsageDesk(store: Store): UsageDesk {
  return {
    usage: store.usage,
    usageRange: store.usageRange,
    setUsageRange: store.setUsageRange,
    usagePlanWindow: store.usagePlanWindow,
    setUsagePlanWindow: store.setUsagePlanWindow,
    closeUsage: store.closeUsage,
    grokPlan: store.grokPlan,
    refreshGrokPlan: store.refreshGrokPlan,
    codexPlan: store.codexPlan,
    refreshCodexPlan: store.refreshCodexPlan,
    claudePlan: store.claudePlan,
    refreshClaudePlan: store.refreshClaudePlan,
    cursorPlan: store.cursorPlan,
    refreshCursorPlan: store.refreshCursorPlan,
    geminiPlan: store.geminiPlan,
    refreshGeminiPlan: store.refreshGeminiPlan,
    customPlans: store.customPlans,
    customPlanKnown: store.customPlanKnown,
    vendorPlanKnown: store.vendorPlanKnown,
    refreshCustomPlans: store.refreshCustomPlans,
    settings: store.settings,
  };
}

export function sameUsageDesk(left: UsageDesk, right: UsageDesk): boolean {
  if (left === right) return true;
  return (
    left.usage === right.usage &&
    left.usageRange === right.usageRange &&
    left.setUsageRange === right.setUsageRange &&
    left.usagePlanWindow === right.usagePlanWindow &&
    left.setUsagePlanWindow === right.setUsagePlanWindow &&
    left.closeUsage === right.closeUsage &&
    left.grokPlan === right.grokPlan &&
    left.refreshGrokPlan === right.refreshGrokPlan &&
    left.codexPlan === right.codexPlan &&
    left.refreshCodexPlan === right.refreshCodexPlan &&
    left.claudePlan === right.claudePlan &&
    left.refreshClaudePlan === right.refreshClaudePlan &&
    left.cursorPlan === right.cursorPlan &&
    left.refreshCursorPlan === right.refreshCursorPlan &&
    left.geminiPlan === right.geminiPlan &&
    left.refreshGeminiPlan === right.refreshGeminiPlan &&
    left.customPlans === right.customPlans &&
    left.customPlanKnown === right.customPlanKnown &&
    left.vendorPlanKnown === right.vendorPlanKnown &&
    left.refreshCustomPlans === right.refreshCustomPlans &&
    left.settings === right.settings
  );
}

export type PermissionBarDesk = {
  request: Store["pending"][number] | null;
  queueCount: number;
  child: Session | undefined;
  parent: Session | undefined;
  settings: Store["settings"];
  activeSessionId: Store["activeSessionId"];
  answerPermission: Store["answerPermission"];
  selectSession: Store["selectSession"];
};

export function selectPermissionBarDesk(store: Store): PermissionBarDesk {
  let request: Store["pending"][number] | null = null;
  let queueCount = 0;
  for (const item of store.pending) {
    if (item.kind === "vendor") continue;
    if (!request) request = item;
    queueCount += 1;
  }
  const child = request ? store.sessions.find((item) => item.id === request.sessionId) : undefined;
  const parent = child?.parentId ? store.sessions.find((item) => item.id === child.parentId) : undefined;
  return {
    request,
    queueCount,
    child,
    parent,
    settings: store.settings,
    activeSessionId: store.activeSessionId,
    answerPermission: store.answerPermission,
    selectSession: store.selectSession,
  };
}

export function samePermissionBarDesk(left: PermissionBarDesk, right: PermissionBarDesk): boolean {
  if (left === right) return true;
  if (!left.request && !right.request) {
    return (
      left.activeSessionId === right.activeSessionId &&
      left.settings === right.settings &&
      left.answerPermission === right.answerPermission &&
      left.selectSession === right.selectSession
    );
  }
  return (
    left.request === right.request &&
    left.queueCount === right.queueCount &&
    left.child === right.child &&
    left.parent === right.parent &&
    left.settings === right.settings &&
    left.activeSessionId === right.activeSessionId &&
    left.answerPermission === right.answerPermission &&
    left.selectSession === right.selectSession
  );
}

export type ChromeAccessDesk = {
  chromeAccessPrompt: Store["chromeAccessPrompt"];
  session: Session | undefined;
  deskAlways: Store["settings"]["chromeAlways"];
  answerChromeAccess: Store["answerChromeAccess"];
};

export function selectChromeAccessDesk(store: Store): ChromeAccessDesk {
  const sid = store.chromeAccessPrompt?.sessionId;
  return {
    chromeAccessPrompt: store.chromeAccessPrompt,
    session: sid ? store.sessions.find((item) => item.id === sid) : undefined,
    deskAlways: store.settings.chromeAlways,
    answerChromeAccess: store.answerChromeAccess,
  };
}

export function sameChromeAccessDesk(left: ChromeAccessDesk, right: ChromeAccessDesk): boolean {
  if (left === right) return true;
  return (
    left.chromeAccessPrompt === right.chromeAccessPrompt &&
    left.session === right.session &&
    left.deskAlways === right.deskAlways &&
    left.answerChromeAccess === right.answerChromeAccess
  );
}

export type SheetDesk = {
  sheet: Store["sheet"];
  createProject: Store["createProject"];
  addReference: Store["addReference"];
  closeSheet: Store["closeSheet"];
};

export function selectSheetDesk(store: Store): SheetDesk {
  return {
    sheet: store.sheet,
    createProject: store.createProject,
    addReference: store.addReference,
    closeSheet: store.closeSheet,
  };
}

export function sameSheetDesk(left: SheetDesk, right: SheetDesk): boolean {
  if (left === right) return true;
  return (
    left.sheet === right.sheet &&
    left.createProject === right.createProject &&
    left.addReference === right.addReference &&
    left.closeSheet === right.closeSheet
  );
}

export type ProfileHorseDesk = {
  usage: Store["usage"];
  settings: Store["settings"];
};

export function selectProfileHorseDesk(store: Store): ProfileHorseDesk {
  return {
    usage: store.usage,
    settings: store.settings,
  };
}

export function sameProfileHorseDesk(left: ProfileHorseDesk, right: ProfileHorseDesk): boolean {
  if (left === right) return true;
  return left.usage === right.usage && left.settings === right.settings;
}

export type GoalWorkerSummary = {
  id: string;
  title: string;
  workerName?: string;
  planStepId?: string;
};

export type GoalBarSession = Pick<Session, "id" | "provider" | "status" | "goal" | "planRun">;

export type GoalBarDesk = {
  session: GoalBarSession | null;
  workers: GoalWorkerSummary[];
  grantPlanExternalAgents: Store["grantPlanExternalAgents"];
  dropPlan: Store["dropPlan"];
  send: Store["send"];
  selectSession: Store["selectSession"];
};

export function selectGoalBarDesk(store: Store): GoalBarDesk {
  const active = activeDeskSession(store);
  const session: GoalBarSession | null = active
    ? {
        id: active.id,
        provider: active.provider,
        status: active.status,
        goal: active.goal,
        planRun: active.planRun,
      }
    : null;
  const workers: GoalWorkerSummary[] = active?.planRun
    ? crewWorkers(store.sessions, active.id).map((worker) => ({
        id: worker.id,
        title: worker.title,
        workerName: worker.workerName,
        planStepId: worker.agentRun?.planStepId,
      }))
    : [];
  return {
    session,
    workers,
    grantPlanExternalAgents: store.grantPlanExternalAgents,
    dropPlan: store.dropPlan,
    send: store.send,
    selectSession: store.selectSession,
  };
}

export function sameGoalBarDesk(left: GoalBarDesk, right: GoalBarDesk): boolean {
  if (left === right) return true;
  if (
    left.session?.id !== right.session?.id ||
    left.session?.provider !== right.session?.provider ||
    left.session?.status !== right.session?.status ||
    left.session?.goal !== right.session?.goal ||
    left.session?.planRun !== right.session?.planRun ||
    left.grantPlanExternalAgents !== right.grantPlanExternalAgents ||
    left.dropPlan !== right.dropPlan ||
    left.send !== right.send ||
    left.selectSession !== right.selectSession ||
    left.workers.length !== right.workers.length
  ) {
    return false;
  }
  return left.workers.every(
    (worker, index) =>
      worker.id === right.workers[index]?.id &&
      worker.title === right.workers[index]?.title &&
      worker.workerName === right.workers[index]?.workerName &&
      worker.planStepId === right.workers[index]?.planStepId,
  );
}

export type SubagentRowDesk = {
  child: Session | undefined;
  planStep: PlanStep | undefined;
  settings: Store["settings"];
  resumeAgentRun: Store["resumeAgentRun"];
  retryAgentRun: Store["retryAgentRun"];
  reassignAgentRun: Store["reassignAgentRun"];
};

export function selectSubagentRowDesk(store: Store, subagentSessionId?: string): SubagentRowDesk {
  const child = subagentSessionId ? store.sessions.find((item) => item.id === subagentSessionId) : undefined;
  const stepId = child?.agentRun?.planStepId;
  const planStep = stepId
    ? store.sessions
        .find((session) => session.planRun?.steps?.some((item) => item.id === stepId))
        ?.planRun?.steps?.find((item) => item.id === stepId)
    : undefined;
  return {
    child,
    planStep,
    settings: store.settings,
    resumeAgentRun: store.resumeAgentRun,
    retryAgentRun: store.retryAgentRun,
    reassignAgentRun: store.reassignAgentRun,
  };
}

export function sameSubagentRowDesk(left: SubagentRowDesk, right: SubagentRowDesk): boolean {
  if (left === right) return true;
  return (
    left.child === right.child &&
    left.planStep === right.planStep &&
    left.settings === right.settings &&
    left.resumeAgentRun === right.resumeAgentRun &&
    left.retryAgentRun === right.retryAgentRun &&
    left.reassignAgentRun === right.reassignAgentRun
  );
}

export type ActivityPanelDesk = {
  sessionId: string | null;
  sessionTitle: string;
  planRun?: Session["planRun"];
  taskOwnerActive?: boolean;
  vendorTasks?: Session["vendorTasks"];
  backgroundBrowsers?: Session["backgroundBrowsers"];
  scheduledRuns?: Session["scheduledRuns"];
  workers: Session[];
  approvals: Store["pending"];
  approvalTargets: Array<Session | undefined>;
  settings: Store["settings"];
  answerPermission: Store["answerPermission"];
  selectSession: Store["selectSession"];
  resumeAgentRun: Store["resumeAgentRun"];
  retryAgentRun: Store["retryAgentRun"];
  reassignAgentRun: Store["reassignAgentRun"];
  cancelRun: Store["cancelRun"];
  stopVendorTask: Store["stopVendorTask"];
  dismissVendorTask: Store["dismissVendorTask"];
};

export function selectActivityPanelDesk(store: Store): ActivityPanelDesk {
  const session = activeDeskSession(store);
  const workers = session ? sortActivityWorkers(crewWorkers(store.sessions, session.id)) : [];
  const workerIds = new Set(workers.map((item) => item.id));
  const approvals = session
    ? store.pending.filter((item) => item.kind !== "vendor" && (item.sessionId === session.id || workerIds.has(item.sessionId)))
    : [];
  const approvalTargets = approvals.map((req) => store.sessions.find((item) => item.id === req.sessionId));
  return {
    sessionId: session?.id ?? null,
    sessionTitle: session?.title ?? "",
    planRun: session?.planRun,
    taskOwnerActive: session?.status === "running" || session?.status === "needs-input",
    vendorTasks: session?.vendorTasks,
    backgroundBrowsers: session?.backgroundBrowsers,
    scheduledRuns: session?.scheduledRuns,
    workers,
    approvals,
    approvalTargets,
    settings: store.settings,
    answerPermission: store.answerPermission,
    selectSession: store.selectSession,
    resumeAgentRun: store.resumeAgentRun,
    retryAgentRun: store.retryAgentRun,
    reassignAgentRun: store.reassignAgentRun,
    cancelRun: store.cancelRun,
    stopVendorTask: store.stopVendorTask,
    dismissVendorTask: store.dismissVendorTask,
  };
}

export function sameActivityPanelDesk(left: ActivityPanelDesk, right: ActivityPanelDesk): boolean {
  if (left === right) return true;
  return (
    left.sessionId === right.sessionId &&
    left.sessionTitle === right.sessionTitle &&
    left.planRun === right.planRun &&
    left.taskOwnerActive === right.taskOwnerActive &&
    left.vendorTasks === right.vendorTasks &&
    left.backgroundBrowsers === right.backgroundBrowsers &&
    left.scheduledRuns === right.scheduledRuns &&
    left.settings === right.settings &&
    left.answerPermission === right.answerPermission &&
    left.selectSession === right.selectSession &&
    left.resumeAgentRun === right.resumeAgentRun &&
    left.retryAgentRun === right.retryAgentRun &&
    left.reassignAgentRun === right.reassignAgentRun &&
    left.cancelRun === right.cancelRun &&
    left.stopVendorTask === right.stopVendorTask &&
    left.dismissVendorTask === right.dismissVendorTask &&
    left.workers.length === right.workers.length &&
    left.workers.every((worker, i) => worker === right.workers[i]) &&
    left.approvals.length === right.approvals.length &&
    left.approvals.every((req, i) => req === right.approvals[i]) &&
    left.approvalTargets.length === right.approvalTargets.length &&
    left.approvalTargets.every((target, i) => target === right.approvalTargets[i])
  );
}

export type PlaceInProjectDesk = {
  projects: Store["projects"];
  openSheet: Store["openSheet"];
  moveSession: Store["moveSession"];
};

export function selectPlaceInProjectDesk(store: Store): PlaceInProjectDesk {
  return {
    projects: store.projects,
    openSheet: store.openSheet,
    moveSession: store.moveSession,
  };
}

export function samePlaceInProjectDesk(left: PlaceInProjectDesk, right: PlaceInProjectDesk): boolean {
  if (left === right) return true;
  return (
    left.projects === right.projects &&
    left.openSheet === right.openSheet &&
    left.moveSession === right.moveSession
  );
}

export type WorkshopPanelDesk = {
  settingsWorkshop: Store["settings"]["workshop"];
  workshopPackKey: string;
  sessions: Store["sessions"];
  setSessionWorkshopPacks: Store["setSessionWorkshopPacks"];
  updateWorkshop: Store["updateWorkshop"];
};

export function selectWorkshopPanelDesk(store: Store): WorkshopPanelDesk {
  const workshopPackKey = store.sessions
    .filter((session) => (session.workshopPacks?.length ?? 0) > 0)
    .map((session) => `${session.id}:${(session.workshopPacks ?? []).join(",")}`)
    .join("|");
  return {
    settingsWorkshop: store.settings.workshop,
    workshopPackKey,
    sessions: store.sessions,
    setSessionWorkshopPacks: store.setSessionWorkshopPacks,
    updateWorkshop: store.updateWorkshop,
  };
}

export function sameWorkshopPanelDesk(left: WorkshopPanelDesk, right: WorkshopPanelDesk): boolean {
  if (left === right) return true;
  return (
    left.settingsWorkshop === right.settingsWorkshop &&
    left.workshopPackKey === right.workshopPackKey &&
    left.setSessionWorkshopPacks === right.setSessionWorkshopPacks &&
    left.updateWorkshop === right.updateWorkshop
  );
}

export type SessionSetupDesk = {
  session: Session | null;
  settings: Store["settings"];
  projects: Store["projects"];
  usage: Store["usage"];
  grokPlan: Store["grokPlan"];
  codexPlan: Store["codexPlan"];
  claudePlan: Store["claudePlan"];
  cursorPlan: Store["cursorPlan"];
  geminiPlan: Store["geminiPlan"];
  customPlans: Store["customPlans"];
  folderExists: Store["folderExists"];
  setMode: Store["setMode"];
  setSandbox: Store["setSandbox"];
  setComputer: Store["setComputer"];
  setSessionEffort: Store["setSessionEffort"];
  setSessionFastMode: Store["setSessionFastMode"];
  setSessionContextWindow: Store["setSessionContextWindow"];
  setSessionEnvironment: Store["setSessionEnvironment"];
  setSessionModel: Store["setSessionModel"];
  setSessionVendor: Store["setSessionVendor"];
  setSessionRoutingMode: Store["setSessionRoutingMode"];
  openSettings: Store["openSettings"];
  refreshGrokPlan: Store["refreshGrokPlan"];
  refreshCodexPlan: Store["refreshCodexPlan"];
  refreshClaudePlan: Store["refreshClaudePlan"];
  refreshCursorPlan: Store["refreshCursorPlan"];
  refreshGeminiPlan: Store["refreshGeminiPlan"];
  refreshCustomPlans: Store["refreshCustomPlans"];
  setChatPreset: Store["setChatPreset"];
};

export function selectSessionSetupDesk(store: Store): SessionSetupDesk {
  return {
    session: activeDeskSession(store),
    settings: store.settings,
    projects: store.projects,
    usage: store.usage,
    grokPlan: store.grokPlan,
    codexPlan: store.codexPlan,
    claudePlan: store.claudePlan,
    cursorPlan: store.cursorPlan,
    geminiPlan: store.geminiPlan,
    customPlans: store.customPlans,
    folderExists: store.folderExists,
    setMode: store.setMode,
    setSandbox: store.setSandbox,
    setComputer: store.setComputer,
    setSessionEffort: store.setSessionEffort,
    setSessionFastMode: store.setSessionFastMode,
    setSessionContextWindow: store.setSessionContextWindow,
    setSessionEnvironment: store.setSessionEnvironment,
    setSessionModel: store.setSessionModel,
    setSessionVendor: store.setSessionVendor,
    setSessionRoutingMode: store.setSessionRoutingMode,
    openSettings: store.openSettings,
    refreshGrokPlan: store.refreshGrokPlan,
    refreshCodexPlan: store.refreshCodexPlan,
    refreshClaudePlan: store.refreshClaudePlan,
    refreshCursorPlan: store.refreshCursorPlan,
    refreshGeminiPlan: store.refreshGeminiPlan,
    refreshCustomPlans: store.refreshCustomPlans,
    setChatPreset: store.setChatPreset,
  };
}

export function sameSessionSetupSession(left: Session | null, right: Session | null): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.id === right.id &&
    left.projectId === right.projectId &&
    left.provider === right.provider &&
    left.model === right.model &&
    left.customBotId === right.customBotId &&
    left.effort === right.effort &&
    Boolean(left.fastMode) === Boolean(right.fastMode) &&
    left.contextWindow === right.contextWindow &&
    left.mode === right.mode &&
    left.sandbox === right.sandbox &&
    left.computer === right.computer &&
    Boolean(left.computerHold) === Boolean(right.computerHold) &&
    Boolean(left.hidden) === Boolean(right.hidden) &&
    left.routingMode === right.routingMode &&
    left.routingDecision === right.routingDecision &&
    left.environment === right.environment &&
    left.presets === right.presets &&
    (left.folders ?? []).map((folder) => folder.path).join("\0") === (right.folders ?? []).map((folder) => folder.path).join("\0")
  );
}

export function sameSessionSetupDesk(left: SessionSetupDesk, right: SessionSetupDesk): boolean {
  if (left === right) return true;
  return (
    sameSessionSetupSession(left.session, right.session) &&
    left.settings === right.settings &&
    left.projects === right.projects &&
    left.usage === right.usage &&
    left.grokPlan === right.grokPlan &&
    left.codexPlan === right.codexPlan &&
    left.claudePlan === right.claudePlan &&
    left.cursorPlan === right.cursorPlan &&
    left.geminiPlan === right.geminiPlan &&
    left.customPlans === right.customPlans &&
    left.folderExists === right.folderExists &&
    left.setMode === right.setMode &&
    left.setSandbox === right.setSandbox &&
    left.setComputer === right.setComputer &&
    left.setSessionEffort === right.setSessionEffort &&
    left.setSessionFastMode === right.setSessionFastMode &&
    left.setSessionContextWindow === right.setSessionContextWindow &&
    left.setSessionEnvironment === right.setSessionEnvironment &&
    left.setSessionModel === right.setSessionModel &&
    left.setSessionVendor === right.setSessionVendor &&
    left.setSessionRoutingMode === right.setSessionRoutingMode &&
    left.openSettings === right.openSettings &&
    left.refreshGrokPlan === right.refreshGrokPlan &&
    left.refreshCodexPlan === right.refreshCodexPlan &&
    left.refreshClaudePlan === right.refreshClaudePlan &&
    left.refreshCursorPlan === right.refreshCursorPlan &&
    left.refreshGeminiPlan === right.refreshGeminiPlan &&
    left.refreshCustomPlans === right.refreshCustomPlans &&
    left.setChatPreset === right.setChatPreset
  );
}

export type ProjectHomeDesk = {
  project: Project | null;
  sessions: Store["sessions"];
  writesKey: string;
  missingFolderPaths: Store["missingFolderPaths"];
  linkFolder: Store["linkFolder"];
  unlinkFolder: Store["unlinkFolder"];
  removeReference: Store["removeReference"];
  openSheet: Store["openSheet"];
  deleteProject: Store["deleteProject"];
  archiveProject: Store["archiveProject"];
};

export function selectProjectHomeDesk(store: Store): ProjectHomeDesk {
  const project = store.projects.find((item) => item.id === store.activeProjectId) ?? null;
  return {
    project,
    sessions: store.sessions,
    writesKey: project ? projectWritesKey(store.sessions, project.id) : "",
    missingFolderPaths: store.missingFolderPaths,
    linkFolder: store.linkFolder,
    unlinkFolder: store.unlinkFolder,
    removeReference: store.removeReference,
    openSheet: store.openSheet,
    deleteProject: store.deleteProject,
    archiveProject: store.archiveProject,
  };
}

export function sameProjectHomeDesk(left: ProjectHomeDesk, right: ProjectHomeDesk): boolean {
  if (left === right) return true;
  return (
    left.project === right.project &&
    left.writesKey === right.writesKey &&
    left.missingFolderPaths === right.missingFolderPaths &&
    left.linkFolder === right.linkFolder &&
    left.unlinkFolder === right.unlinkFolder &&
    left.removeReference === right.removeReference &&
    left.openSheet === right.openSheet &&
    left.deleteProject === right.deleteProject &&
    left.archiveProject === right.archiveProject
  );
}

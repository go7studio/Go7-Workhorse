import { modeLabel, shortModeLabel } from "./commands";
import { normalizeQueuedPrompt } from "./chats";
import { collapseToolText, splitToolLine } from "./grok-events";
import { normalizeImages } from "./images";
import { defaultModel, effortLabel, modelName, normalizeModelId, supportsFastMode, withEffort } from "./models";
import { isProviderId } from "./providers";
import { applyGoalIdleAndQueue, grokGoalAfterTurnIdle, normalizeGoal } from "./goal";
import { normalizePresets } from "./environment-presets";
import { normalizeSessionEnvironment } from "./session-environment";
import { normalizePermissionGrants } from "./permission-grants";
import { normalizeScheduledRuns } from "./schedule";
import { normalizeLineup } from "./lineup";
import { normalizePlanRun } from "./plan";
import { normalizeAgentRun, workerNameFromTitle } from "./subagents";
import { normalizeVendorTasks } from "./vendor-tasks";
import { closeOpenTurn, normalizeLedger } from "./session-ledger";
import { normalizePortableCheckpoint } from "./portable-compaction";
import { normalizeRoutingDecision } from "./routing";
import { normalizeCrewModes } from "./workhorse-rules";
import { normalizeSpawnAllowlist } from "./spawn-allowlist";
import { folderFromPath } from "./project";
import { normalizeStoredVisual } from "./visualize";
import { normalizeWorkshopPackIds } from "./workshop-pack";
import { normalizeHeldAttachments, normalizeSessionTeam } from "./team";
import type { ChatMessage, CustomBot, EffortLevel, LinkedFolder, MissionCaps, PermissionMode, ProviderId, SandboxProfile, Session } from "./types";

export type BrainStamp = {
  provider: ProviderId;
  model: string;
  customBotId?: string;
};

export function brainStamp(session: Pick<Session, "provider" | "model" | "customBotId">): BrainStamp {
  return {
    provider: session.provider,
    model: session.model,
    ...(session.customBotId ? { customBotId: session.customBotId } : {}),
  };
}

export function stampUnstampedMessages(messages: ChatMessage[], stamp: BrainStamp): ChatMessage[] {
  return messages.map((message) => (message.provider ? message : { ...message, ...stamp }));
}

export function messageBrain(
  message: Pick<ChatMessage, "provider" | "model" | "customBotId">,
  fallback: BrainStamp,
): BrainStamp {
  if (!message.provider) return fallback;
  return {
    provider: message.provider,
    model: message.model ?? fallback.model,
    ...(message.customBotId ? { customBotId: message.customBotId } : {}),
  };
}

export function asProviderId(value: string | undefined): ProviderId {
  return isProviderId(value) ? value : "grok";
}

/** Visible sidebar subtitle: model · effort, plus mode only when it is not Always approve. */
/**
 * The sidebar line under a chat title. In auto mode the model and effort are
 * decided on every send, so naming the last pick here read as a promise:
 * a chat showed "Composer 2.5 · High" and the prompt went to Kimi K3. The
 * line says Auto instead; the reply header says what actually answered.
 * Always approve is the usual permission, so the row omits it; Ask, Accept
 * edits, and Plan still show because they change what the chat will do.
 */
export function formatChatSidebar(input: {
  provider: string;
  model: string;
  effort?: string | null;
  mode?: string;
  botName?: string;
  routingMode?: string;
  worker?: boolean;
  fastMode?: boolean;
}): string {
  const parsed = parsePermissionMode(input.mode ?? "") ?? "always-approve";
  const mode = input.worker
    ? shortModeLabel(parsed)
    : parsed === "always-approve"
      ? ""
      : modeLabel(parsed);
  const fast = input.fastMode === true ? "Fast" : "";
  if (input.routingMode === "auto") {
    return [input.worker ? "Worker" : "", "Auto", effortLabel((input.effort as EffortLevel | null) ?? null), fast, mode]
      .filter(Boolean)
      .join(" · ");
  }
  const provider = asProviderId(input.provider);
  const name = input.botName?.trim() || modelName(provider, input.model);
  const effort = effortLabel((input.effort as EffortLevel | null) ?? null);
  return [input.worker ? "Worker" : "", name, effort, fast, mode].filter(Boolean).join(" · ");
}

export function applySessionPolicyChange(
  session: Session,
  patch: { mode?: PermissionMode; sandbox?: SandboxProfile; securityPolicy?: import("./types").SessionSecurityPolicy },
): Session {
  const mode = patch.mode ?? session.mode;
  const sandbox = patch.sandbox ?? session.sandbox;
  const securityPolicy = patch.securityPolicy ?? session.securityPolicy;
  const changed =
    mode !== session.mode ||
    sandbox !== session.sandbox ||
    JSON.stringify(securityPolicy) !== JSON.stringify(session.securityPolicy);
  return {
    ...session,
    mode,
    sandbox,
    securityPolicy,
    vendorSessionId: changed ? undefined : session.vendorSessionId,
    vendorProvider: changed ? undefined : session.vendorProvider,
    permissionGrants: changed ? undefined : session.permissionGrants,
    status: changed && (session.status === "running" || session.status === "needs-input") ? "idle" : session.status,
  };
}

/** Raise Permission/Sandbox for a live turn without dropping the vendor session. */
export function applySessionElevation(
  session: Session,
  patch: { mode?: PermissionMode; sandbox?: SandboxProfile },
): Session {
  return {
    ...session,
    mode: patch.mode ?? session.mode,
    sandbox: patch.sandbox ?? session.sandbox,
  };
}

/**
 * A standing grant raises the seat AND the record the lineage reads. Without
 * the second half, the next ask classifies against a stale grant, finds a
 * raise, then finds nothing missing from the seat, and denies work the desk
 * had just allowed.
 */
export function applyStandingGrant(
  session: Session,
  standing: { mode?: PermissionMode; sandbox?: SandboxProfile },
): Session {
  const raised = applySessionElevation(session, standing);
  const granted = session.agentRun?.grantedAccess;
  if (!session.agentRun || !granted) return raised;
  return {
    ...raised,
    agentRun: {
      ...session.agentRun,
      grantedAccess: { ...granted, mode: raised.mode, sandbox: raised.sandbox },
    },
  };
}

/** True when the next brain cannot keep talking to the previous vendor session. */
export function vendorBrainChanged(
  prior: Pick<Session, "provider" | "model" | "effort" | "customBotId" | "fastMode">,
  next: Pick<Session, "provider" | "model" | "effort" | "customBotId" | "fastMode">,
): boolean {
  return (
    prior.provider !== next.provider ||
    (prior.customBotId || undefined) !== (next.customBotId || undefined) ||
    prior.model !== next.model ||
    prior.effort !== next.effort ||
    Boolean(prior.fastMode) !== Boolean(next.fastMode)
  );
}

export function applySessionModelChange(
  session: Session,
  next: {
    provider: ProviderId;
    model: string;
    effort: EffortLevel | null;
    customBotId?: string;
    fastMode?: boolean;
  },
): Session {
  // Google Gemini login was removed. Do not move a chat onto that vendor.
  if (next.provider === "gemini") return session;
  const providerChanged =
    session.provider !== next.provider || (session.customBotId || undefined) !== (next.customBotId || undefined);
  const nextFast =
    next.fastMode !== undefined
      ? next.fastMode === true
      : supportsFastMode(next.provider, next.model) && session.fastMode === true;
  const switched = vendorBrainChanged(session, {
    provider: next.provider,
    model: next.model,
    effort: next.effort,
    customBotId: next.customBotId,
    fastMode: nextFast,
  });
  return {
    ...session,
    provider: next.provider,
    model: next.model,
    effort: next.effort,
    fastMode: nextFast || undefined,
    mode: session.mode,
    customBotId: next.customBotId,
    vendorSessionId: switched ? undefined : session.vendorSessionId,
    vendorProvider: switched ? undefined : session.vendorProvider,
    permissionGrants: providerChanged ? undefined : session.permissionGrants,
    status: switched && (session.status === "running" || session.status === "needs-input") ? "idle" : session.status,
    messages: switched ? stampUnstampedMessages(session.messages, brainStamp(session)) : session.messages,
  };
}

export function vendorSessionForSend(
  session: Pick<Session, "provider" | "vendorSessionId" | "vendorProvider">,
): string | undefined {
  if (!session.vendorSessionId?.trim()) return undefined;
  if (session.vendorProvider && session.vendorProvider !== session.provider) return undefined;
  return session.vendorSessionId;
}

export function customBotDisplayLabel(
  bot: Pick<CustomBot, "name" | "model"> | undefined,
  model?: string,
): string {
  const rawModel = model?.trim() ?? "";
  if (!bot) return rawModel ? modelName("custom", rawModel) : "Custom";
  const botName = bot.name.trim();
  const defaultModel = bot.model.trim();
  if (!rawModel || rawModel.toLowerCase() === defaultModel.toLowerCase()) {
    return botName || (rawModel ? modelName("custom", rawModel) : "Custom");
  }
  return modelName("custom", rawModel);
}

export function brainCaption(
  stamp: BrainStamp,
  bots: CustomBot[],
  llms?: import("./types").Settings["llms"],
): { name: string; provider: ProviderId; color?: string } {
  if (stamp.customBotId) {
    const bot = bots.find((item) => item.id === stamp.customBotId);
    if (bot) return { name: customBotDisplayLabel(bot, stamp.model), provider: "custom", color: bot.color };
  }
  const link = stamp.provider !== "custom" ? llms?.[stamp.provider] : undefined;
  return {
    name: link?.name?.trim() || modelName(stamp.provider, stamp.model),
    provider: stamp.provider,
    color: link?.color,
  };
}

export const SANDBOX_PROFILES: SandboxProfile[] = ["off", "workspace", "read-only", "strict"];

export function parsePermissionMode(value: string): PermissionMode | null {
  if (value === "ask" || value === "accept-edits" || value === "always-approve" || value === "plan") return value;
  return null;
}

export function parseSandbox(value: string): SandboxProfile | null {
  const trimmed = value.trim().toLowerCase();
  if (trimmed === "readonly") return "read-only";
  if (SANDBOX_PROFILES.includes(trimmed as SandboxProfile)) return trimmed as SandboxProfile;
  return null;
}

export function normalizeSandbox(raw: unknown): SandboxProfile {
  return typeof raw === "string" ? parseSandbox(raw) ?? "off" : "off";
}

export function normalizeSessionSecurityPolicy(_raw?: unknown): import("./types").SessionSecurityPolicy {
  return { network: "allowed", root: "allowed" };
}

/** Live idle path: close the turn log, then admit the next goal round on this chat. */
export function applyVendorTurnIdle(
  session: Session,
  options?: { safetyPaused?: boolean; failed?: boolean; compacted?: boolean; now?: number; assistantId?: string },
): Session {
  const assistant = options?.assistantId
    ? session.messages.find((message) => message.id === options.assistantId)
    : [...session.messages].reverse().find((message) => message.role === "assistant" && !message.kind);
  const assistantId = assistant?.id ?? options?.assistantId;
  // Hosts emit done then return from *Prompt. A second idle on the same
  // assistant must not close a turn the queue flusher already opened.
  if (assistantId && session.goal?.lastIdleAssistantId === assistantId) {
    return session;
  }
  const closed: Session = {
    ...session,
    status: "idle",
    ledger: closeOpenTurn(session.ledger, {
      assistant: assistant
        ? { id: assistant.id, text: assistant.text }
        : undefined,
      reason: options?.compacted ? "compacted" : options?.failed || options?.safetyPaused ? "error" : "ok",
      at: options?.now,
    }),
  };
  return applyGoalIdleAndQueue(closed, {
    safetyPaused: options?.safetyPaused,
    failed: options?.failed,
    compacted: options?.compacted,
    assistantId,
    now: options?.now,
  });
}

/** Close only the turn ledger while handoff/verify runs; keeps status running and defers goal idle. */
export function closeTurnLedgerOnly(
  session: Session,
  options?: { failed?: boolean; compacted?: boolean; now?: number; assistantId?: string },
): Session {
  const assistant = options?.assistantId
    ? session.messages.find((message) => message.id === options.assistantId)
    : [...session.messages].reverse().find((message) => message.role === "assistant" && !message.kind);
  return {
    ...session,
    ledger: closeOpenTurn(session.ledger, {
      assistant: assistant ? { id: assistant.id, text: assistant.text } : undefined,
      reason: options?.compacted ? "compacted" : options?.failed ? "error" : "ok",
      at: options?.now,
    }),
  };
}

export function normalizeSession(raw: unknown, liveRunIds?: ReadonlySet<string>): Session | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Partial<Session>;
  if (typeof record.id !== "string") return null;
  const provider = isProviderId(record.provider) ? record.provider : "grok";
  const model = normalizeModelId(
    provider,
    typeof record.model === "string" && record.model ? record.model : defaultModel(provider).id,
  );
  const mode = parsePermissionMode(String(record.mode ?? "")) ?? "ask";
  return {
    id: record.id,
    projectId: typeof record.projectId === "string" && record.projectId ? record.projectId : null,
    parentId: typeof record.parentId === "string" && record.parentId.trim() ? record.parentId.trim() : undefined,
    hidden: record.hidden === true || undefined,
    ...(record.linkBridge === true ? { linkBridge: true as const } : {}),
    workerName:
      typeof record.workerName === "string" && record.workerName.trim()
        ? record.workerName.trim()
        : record.hidden === true || record.agentRun
          ? workerNameFromTitle(typeof record.title === "string" ? record.title : "")
          : undefined,
    provider,
    model,
    customBotId:
      typeof record.customBotId === "string" && record.customBotId.trim() ? record.customBotId.trim() : undefined,
    effort: withEffort(provider, model, record.effort ?? "medium"),
    ...(typeof record.contextWindow === "number" && Number.isFinite(record.contextWindow) && record.contextWindow > 0
      ? { contextWindow: Math.round(record.contextWindow) }
      : {}),
    ...(record.fastMode === true ? { fastMode: true as const } : {}),
    title: typeof record.title === "string" ? record.title : "New chat",
    titleLocked: record.titleLocked === true,
    mode,
    sandbox: normalizeSandbox(record.sandbox),
    ...(record.computer === "on" ? { computer: "on" as const } : {}),
    ...(record.computerHold === true ? { computerHold: true as const } : {}),
    securityPolicy: normalizeSessionSecurityPolicy(record.securityPolicy),
    environment: normalizeSessionEnvironment(record.environment),
    ...(typeof record.boundFolder === "string" && record.boundFolder.trim()
      ? { boundFolder: record.boundFolder.trim() }
      : {}),
    ...(normalizePresets(record.presets) ? { presets: normalizePresets(record.presets) } : {}),
    ...(record.previewUsed === true ? { previewUsed: true as const } : {}),
    ...(() => {
      const visualize = normalizeStoredVisual(record.visualize);
      return visualize ? { visualize } : {};
    })(),
    folders: (() => {
      if (!Array.isArray(record.folders)) return undefined;
      const folders: LinkedFolder[] = [];
      const seen = new Set<string>();
      for (const item of record.folders) {
        if (!item || typeof item !== "object") continue;
        const folder = item as Record<string, unknown>;
        const folderPath = typeof folder.path === "string" ? folder.path.trim() : "";
        if (!folderPath || seen.has(folderPath)) continue;
        seen.add(folderPath);
        const bookmark = typeof folder.bookmark === "string" ? folder.bookmark.trim() : "";
        const next = folderFromPath(folderPath, bookmark);
        folders.push({
          ...next,
          id: typeof folder.id === "string" && folder.id ? folder.id : next.id,
          label: typeof folder.label === "string" && folder.label.trim() ? folder.label.trim() : next.label,
        });
      }
      return folders.length > 0 ? folders : undefined;
    })(),
    vendorSessionId:
      typeof record.vendorSessionId === "string" && record.vendorSessionId.trim()
        ? record.vendorSessionId.trim()
        : undefined,
    vendorProvider: isProviderId(record.vendorProvider) ? record.vendorProvider : undefined,
    status: record.status === "needs-input" ? "needs-input" : "idle",
    messages: Array.isArray(record.messages)
      ? record.messages
          .map(normalizeMessage)
          .filter((item): item is ChatMessage => item !== null && !isSessionIntro(item))
      : [],
    // The link to this chat's offloaded steps. `normalizeSession` builds an
    // allowlist, so a field left out here is a field the desk silently throws
    // away — and throwing this one away orphans the sidecar: the chat would
    // load the prose, save the prose back, and nothing on disk would point at
    // the thinking and tool rows again. Kept as a pair, or not at all.
    ...(typeof record.transcriptSidecar === "string" &&
    record.transcriptSidecar.trim() &&
    typeof record.transcriptOffloaded === "number" &&
    record.transcriptOffloaded > 0
      ? {
          transcriptSidecar: record.transcriptSidecar.trim(),
          transcriptOffloaded: Math.round(record.transcriptOffloaded),
        }
      : {}),
    // Same allowlist, same reason. A retired worker whose report is dropped here
    // loads as a blank row: no preview, no report for a harness that asks, and
    // nothing on screen to say the chat has anything in it at all.
    ...(typeof record.retainedReport === "string" && record.retainedReport.trim()
      ? { retainedReport: record.retainedReport }
      : {}),
    contextUsed: typeof record.contextUsed === "number" ? Math.max(0, record.contextUsed) : 0,
    archivedAt: typeof record.archivedAt === "number" ? record.archivedAt : null,
    permissionGrants: normalizePermissionGrants(record.permissionGrants),
    queue: (() => {
      if (!Array.isArray(record.queue)) return undefined;
      const rows = record.queue.map(normalizeQueuedPrompt).filter((item): item is NonNullable<typeof item> => item !== null);
      return rows.length > 0 ? rows : undefined;
    })(),
    scheduledRuns: normalizeScheduledRuns(record.scheduledRuns),
    contextCheckpoint: normalizePortableCheckpoint(record.contextCheckpoint),
    ledger: normalizeLedger(record.ledger),
    composerDraft:
      typeof record.composerDraft === "string" && record.composerDraft ? record.composerDraft : undefined,
    composerImages: (() => {
      const images = normalizeImages(record.composerImages);
      return images.length > 0 ? images : undefined;
    })(),
    goal:
      record.status === "needs-input"
        ? normalizeGoal(record.goal)
        : grokGoalAfterTurnIdle(provider, normalizeGoal(record.goal)),
    // The environment goes with it: an interrupted worker's message names the
    // folder its work is sitting in, and only the session knows that folder.
    agentRun: normalizeAgentRun(
      record.agentRun,
      normalizeSessionEnvironment(record.environment),
      typeof record.id === "string" && liveRunIds ? liveRunIds.has(record.id) : false,
    ),
    ...(record.chromeAccess === "granted" || record.chromeAccess === "declined"
      ? { chromeAccess: record.chromeAccess }
      : {}),
    lineup: normalizeLineup(record.lineup),
    planRun: normalizePlanRun(record.planRun),
    ...(() => {
      const stillLive = typeof record.id === "string" && liveRunIds ? liveRunIds.has(record.id) : false;
      const vendorTasks = normalizeVendorTasks(record.vendorTasks, stillLive);
      return vendorTasks ? { vendorTasks } : {};
    })(),
    routingMode: record.routingMode === "auto" ? "auto" : "manual",
    routingDecision: normalizeRoutingDecision(record.routingDecision),
    crewModes: (() => {
      const raw = record as { crewModes?: unknown; crewMode?: unknown };
      const modes = normalizeCrewModes(raw.crewModes ?? raw.crewMode);
      return modes.length > 0 ? modes : undefined;
    })(),
    spawnAllowlist: normalizeSpawnAllowlist((record as { spawnAllowlist?: unknown }).spawnAllowlist),
    missionCaps: normalizeMissionCaps((record as { missionCaps?: unknown }).missionCaps),
    workshopPacks: normalizeWorkshopPackIds((record as { workshopPacks?: unknown }).workshopPacks),
    ...(() => {
      const team = normalizeSessionTeam((record as { team?: unknown }).team);
      return team ? { team } : {};
    })(),
  };
}

/** Only a positive number is a ceiling. Anything else is no ceiling at all. */
export function normalizeMissionCaps(raw: unknown): MissionCaps | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const row = raw as { maxCostUsd?: unknown; maxTokens?: unknown };
  const cost =
    typeof row.maxCostUsd === "number" && Number.isFinite(row.maxCostUsd) && row.maxCostUsd > 0 ? row.maxCostUsd : undefined;
  const tokens =
    typeof row.maxTokens === "number" && Number.isFinite(row.maxTokens) && row.maxTokens > 0 ? Math.floor(row.maxTokens) : undefined;
  if (cost === undefined && tokens === undefined) return undefined;
  return { ...(cost === undefined ? {} : { maxCostUsd: cost }), ...(tokens === undefined ? {} : { maxTokens: tokens }) };
}

export function isSessionIntro(message: Pick<ChatMessage, "role" | "kind" | "text">): boolean {
  if (message.role !== "system" || message.kind) return false;
  return /\bis live via (?:the )?Grok Build(?: CLI)?\b/.test(message.text) || /\bis not connected yet\./.test(message.text);
}

export function normalizeMessage(raw: unknown): ChatMessage | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Partial<ChatMessage>;
  if (typeof record.id !== "string") return null;
  if (typeof record.text !== "string" && !Array.isArray(record.images)) return null;
  const role = record.role === "user" || record.role === "assistant" || record.role === "system" ? record.role : null;
  if (!role) return null;
  const kind =
    record.kind === "tool" ||
    record.kind === "compact" ||
    record.kind === "thought" ||
    record.kind === "peer" ||
    record.kind === "subagent"
      ? record.kind
      : undefined;
  const images = normalizeImages(record.images);
  const rawText = typeof record.text === "string" ? record.text : "";
  const toolStatus = typeof record.toolStatus === "string" ? record.toolStatus : undefined;
  const collapsedText = kind === "tool" ? collapseToolText(rawText, toolStatus) : rawText;
  const explicitDetail =
    typeof record.toolDetail === "string" && record.toolDetail.trim()
      ? record.toolDetail.trim().slice(0, 2400)
      : undefined;
  const rescuedDetail = (() => {
    if (kind !== "tool" || explicitDetail) return undefined;
    const rawDetail = splitToolLine(rawText).detail.trim();
    const collapsedDetail = splitToolLine(collapsedText).detail.trim();
    return rawDetail && rawDetail !== collapsedDetail ? rawDetail.slice(0, 2400) : undefined;
  })();
  const toolDetail = explicitDetail ?? rescuedDetail;
  return {
    id: record.id,
    role,
    createdAt: typeof record.createdAt === "number" ? record.createdAt : 0,
    ...(images.length > 0 ? { images } : {}),
    kind,
    fromTitle: typeof record.fromTitle === "string" && record.fromTitle.trim() ? record.fromTitle.trim() : undefined,
    subagentSessionId:
      typeof record.subagentSessionId === "string" && record.subagentSessionId.trim()
        ? record.subagentSessionId.trim()
        : undefined,
    toolCallId: typeof record.toolCallId === "string" ? record.toolCallId : undefined,
    toolStatus,
    ...(toolDetail ? { toolDetail } : {}),
    thought: typeof record.thought === "string" && record.thought ? record.thought : undefined,
    startedAt: typeof record.startedAt === "number" && record.startedAt > 0 ? Math.round(record.startedAt) : undefined,
    ...(record.turnFailed === true && record.role === "assistant" ? { turnFailed: true } : {}),
    workedMs: typeof record.workedMs === "number" && record.workedMs >= 0 ? Math.round(record.workedMs) : undefined,
    provider: isProviderId(record.provider) ? record.provider : undefined,
    model:
      typeof record.model === "string" && record.model.trim()
        ? normalizeModelId(isProviderId(record.provider) ? record.provider : "grok", record.model)
        : undefined,
    customBotId:
      typeof record.customBotId === "string" && record.customBotId.trim() ? record.customBotId.trim() : undefined,
    peerFromSessionId:
      typeof record.peerFromSessionId === "string" && record.peerFromSessionId.trim() ? record.peerFromSessionId.trim() : undefined,
    correlationId:
      typeof record.correlationId === "string" && record.correlationId.trim() ? record.correlationId.trim() : undefined,
    ...(role === "user" && typeof record.seat === "string" && record.seat.trim() ? { seat: record.seat.trim().slice(0, 40) } : {}),
    ...(() => {
      const held = normalizeHeldAttachments(record.teamAttachments);
      return held ? { teamAttachments: held } : {};
    })(),
    text: collapsedText,
  };
}

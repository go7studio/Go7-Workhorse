export type ProviderId = "grok" | "claude" | "codex" | "cursor" | "gemini" | "custom";

export type PermissionMode = "ask" | "accept-edits" | "always-approve" | "plan";

export type SandboxProfile = "off" | "workspace" | "read-only" | "strict";

export type BotAccessDefaults = {
  mode?: PermissionMode;
  sandbox?: SandboxProfile;
};

/**
 * The desk's own standing answer for inbound work — CLI, MCP, and tool calls
 * that arrive with no chat of their own. Always / Off unless the person
 * restricts it in Settings, because restriction is the explicit change. Both
 * fields are required: this is the desk's answer, not a hint, so nothing
 * downstream has to guess what silence meant.
 */
export type DeskAccess = {
  mode: PermissionMode;
  sandbox: SandboxProfile;
};

/**
 * A worker's seat plus who decided it: the delegating call, the caller it was
 * inherited from, or the desk default. A subagent's block is answered by the
 * desk, so the denial has to be able to say which of the three to change.
 */
export type GrantedAccess = DeskAccess & {
  source?: "call" | "inherited" | "desk";
};

export type SessionSecurityPolicy = {
  network: "blocked" | "allowed";
  root: "ask" | "blocked" | "allowed";
};

export type McpServerConfig = {
  name: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
  /** References to OS-encrypted environment values; hydrated into `env` only in memory. */
  envCredentialIds?: Record<string, string>;
  /** Missing keeps older saved servers enabled. */
  enabled?: boolean;
  /** Missing means every runtime for backward compatibility; an empty list means none. */
  runtimeIds?: McpRuntimeId[];
  /** Missing means every tool reported by the server; an empty list means none. */
  includeTools?: string[];
  /**
   * Slice names from the custom filter, so a foreign merge can be restricted
   * again. Not saved. ACP lists do not carry it.
   */
  sliceTools?: string[];
};

export type McpRuntimeId = ProviderId | `custom:${string}`;

export type McpProbeResult = {
  ok: boolean;
  message: string;
  tools: string[];
};

export type SessionStatus = "idle" | "running" | "needs-input";

export type SessionEnvironment =
  | { kind: "local" }
  | { kind: "worktree"; path: string; gitRoot: string; head?: string }
  | { kind: "cloud"; environmentId: string; cwd?: string };

export type EffortLevel = "off" | "adaptive" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | "ultra";

/** Reply settings last used on one model. File access and approval stay on the chat. */
export type BotReplyMemory = {
  effort: EffortLevel | null;
  contextWindow?: number;
  fastMode?: boolean;
};

/**
 * Last reply seat for each bot.
 * `vendorModel` is the model the vendor button returns to.
 * `models` is that model's effort, context, and fast toggle.
 */
export type BotSeatBook = {
  vendorModel: Record<string, string>;
  models: Record<string, BotReplyMemory>;
};

/** Pinned on a chat from the composer + menu. Orchestrate spawns; Mission loops; Debug proves before changing. */
export type CrewMode = "orchestrate" | "mission" | "debug";

export type Theme = "system" | "light" | "dark" | "workhorse";

export type ReferenceKind = "file" | "url" | "note";

export type Provider = {
  id: ProviderId;
  name: string;
  short: string;
  tagline: string;
  connected: boolean;
  statusNote: string;
};

export type LinkedFolder = {
  id: string;
  path: string;
  label: string;
  /** macOS security-scoped bookmark so a later launch can reopen this folder. */
  bookmark?: string;
};

export type LinkedReference = {
  id: string;
  kind: ReferenceKind;
  value: string;
  label: string;
};

export type Project = {
  id: string;
  name: string;
  createdAt: number;
  openedAt: number;
  archivedAt?: number | null;
  folders: LinkedFolder[];
  references: LinkedReference[];
  /** This desk's link to the project's team journal. Missing on a project that is not shared. */
  team?: import("./team").TeamLink;
  /** Older saves kept one diagram here. A diagram now stays on the chat that made it. */
  visualize?: import("./visualize").StoredVisual;
};

export type ChatMessageKind = "tool" | "compact" | "thought" | "peer" | "subagent";

export type AttachmentKind = "image" | "file" | "document" | "audio" | "video";

/** Legacy name retained for saved-chat compatibility. Represents every composer attachment. */
export type ChatImage = {
  id: string;
  name: string;
  mimeType: string;
  data: string;
  kind?: AttachmentKind;
  text?: string;
  folder?: string;
  /** Absolute directory this file came from when a folder was attached. */
  folderPath?: string;
  /** True when this row is the folder itself, not a file inside it. */
  directory?: boolean;
  sourcePath?: string;
  /** Original video or audio path when a Direct attention note's JPEG is offloaded. */
  mediaPath?: string;
  size?: number;
  durationMs?: number;
  /** Representative video frames prepared for vision-only models. */
  derivedImages?: ChatImage[];
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  createdAt: number;
  images?: ChatImage[];
  kind?: ChatMessageKind;
  /** This reply is a Visualize diagram. The chat shows a short line, not the JSON. */
  diagram?: boolean;
  fromTitle?: string;
  toolCallId?: string;
  toolStatus?: string;
  toolDetail?: string;
  thought?: string;
  /** When this tool row started. Later updates keep it and refresh createdAt. */
  startedAt?: number;
  workedMs?: number;
  /** The provider failed before this reply completed. Its partial text stays readable. */
  turnFailed?: boolean;
  subagentSessionId?: string;
  provider?: ProviderId;
  model?: string;
  customBotId?: string;
  peerFromSessionId?: string;
  correlationId?: string;
  memoryIds?: string[];
  /** Team seat handle of the person who typed this prompt. */
  seat?: string;
  /** Attachments whose bytes stayed on the teammate's desk that added them. */
  teamAttachments?: import("./team").HeldAttachment[];
};

export type CommandSource = "workhorse" | "grok" | "codex" | "claude" | "skill";

export type Command = {
  id: string;
  name: string;
  hint: string;
  run: string;
  source?: CommandSource;
  inputHint?: string;
  aliases?: string[];
  /** SKILL.md text for a slash skill. Absent when the file was not read. */
  skillBody?: string;
  skillOrigin?: SkillOrigin;
};

export type QueuedPrompt = {
  id: string;
  text: string;
  images?: ChatImage[];
  createdAt: number;
  scheduledRunId?: string;
  hideUser?: boolean;
  /** Model payload when it differs from the visible player text (e.g. /goal). */
  vendorText?: string;
  /** Leftover from older builds that inserted the bubble while queued. Flush strips it. */
  userMessageId?: string;
  /** Do not flush this queued send until this time. Used to cool a rate-limited key before join. */
  notBefore?: number;
  joinAttempt?: number;
  joinLineupId?: string;
};

export type ScheduledRun = {
  id: string;
  prompt: string;
  dueAt: number;
  createdAt: number;
  status: "pending" | "queued" | "running" | "completed" | "failed";
  /** Workhorse-owned recurrence. Each occurrence remains an independently auditable run. */
  repeatEveryMs?: number;
  occurrence?: number;
};

export type PortableCheckpoint = {
  createdAt: number;
  throughMessageId: string;
  omittedMessages: number;
  summary: string;
};

export type DeskLineupRowStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "timed-out"
  /** The orchestrator or person stopped this worker. Not a failure. */
  | "cancelled"
  /** The desk exited mid-run. The slice is unfinished but the worker can be resumed. */
  | "interrupted"
  /** External runtime task could not be reconciled after restart. */
  | "unknown";

export type AgentRuntimeId = "openclaw" | "hermes";

export type ExternalAgentRef = {
  runtimeId: AgentRuntimeId;
  agentId: string;
};

export type AgentGrant = {
  id: string;
  waveId: string;
  runtimeId?: AgentRuntimeId;
  agentId?: string;
  createdAt: number;
  consumedAt?: number;
};

export type CorrelationOrigin = "workhorse" | "openclaw" | "hermes";

export type CorrelationEnvelope = {
  traceId: string;
  idempotencyKey: string;
  origin: CorrelationOrigin;
  visitedSystems: CorrelationOrigin[];
  hopCount: number;
};

export type ExternalTaskStatus = "queued" | "running" | "completed" | "failed" | "cancelled" | "unknown";

export type ExternalTask = {
  id: string;
  ref: ExternalAgentRef;
  status: ExternalTaskStatus;
  startedAt: number;
  finishedAt?: number;
  workspace?: string;
  result?: string;
  evidence?: string;
  envelope: CorrelationEnvelope;
  grantId: string;
};

export type ExternalAgentRun = {
  kind: "external";
  taskId: string;
  runtimeId: AgentRuntimeId;
  agentId: string;
  status: ExternalTaskStatus;
  startedAt: number;
  finishedAt?: number;
  workspace?: string;
  result?: string;
  correlationId: string;
};

export type McpExposureProfile = "desk" | "worker" | "auditor" | "external-runtime";

export type DeskLineupRow = {
  childId: string;
  title: string;
  slice: string;
  folder: string;
  vendor: string;
  /** The model that ran this worker, as the desk names it. The join says it so the head never has to guess. */
  model?: string;
  status: DeskLineupRowStatus;
  startedAt: number;
  finishedAt?: number;
  report?: string;
  /** Why this slice stopped short, when it did. The parent reads this. */
  error?: string;
  findings?: WorkerFinding[];
  planStepId?: string;
  rationale?: string;
  constraints?: string[];
  /** Repo-relative files this worker is allowed to change. Attachments remain `files`. */
  paths?: string[];
  kind?: "workhorse" | "external";
  /**
   * Which harness asked for this work, when one did. `runtimeId` below is the
   * runtime a task was sent OUT to; this is the caller that came IN. A wave
   * with no caller is the desk's own, and shows no attribution.
   */
  caller?: CorrelationOrigin;
  runtimeId?: AgentRuntimeId;
  agentId?: string;
  workspace?: string;
  correlationId?: string;
  missionId?: string;
  iteration?: number;
};

export type DeskLineup = {
  id: string;
  folder: string;
  startedAt: number;
  rows: DeskLineupRow[];
  notifiedAt?: number;
  /** External harnesses join their own reports; the desk must not start a second orchestration turn. */
  joinOwner?: "desk" | "external-runtime";
  /** Original user sentence that started this wave. Desk-owned; not a model paraphrase. */
  userText?: string;
  /** Set once when a still-running plan is handed back to the same ask after a cancel. */
  openResumeAt?: number;
  /** Desk-owned campaign state for the current adaptive pass. */
  mission?: MissionIteration;
};

export type WorkerSeed = "inherit" | "fresh";

export type WorkerHandoff = {
  status: string;
  summary: string;
  evidence?: string;
  nextSteps?: string;
  blocker?: string;
};

export type WorkerFindingSeverity = "critical" | "high" | "medium" | "low";

/** A fixed review receipt parsed from a worker's terminal prose. */
export type WorkerFinding = {
  severity: WorkerFindingSeverity;
  title: string;
  file: string;
  evidence: string;
};

export type ExecutionOwner = "workhorse" | "parent";

export type BudgetPhase = "produce" | "verify" | "handoff" | "exhausted";

export type AgentRunEvent = {
  at: number;
  type: "budget-warn" | "budget-verify" | "budget-handoff" | "budget-exceeded" | "takeover";
  detail: string;
};

export type AgentRun = {
  /**
   * `interrupted` is the desk stopping, not the worker failing — Workhorse
   * exited while this run was going. The brief, the transcript and the folder
   * all survive, so it can be picked up again; `failed` cannot.
   */
  status: "running" | "completed" | "failed" | "cancelled" | "timed-out" | "budget-exceeded" | "interrupted";
  startedAt: number;
  /** Unique to this run. A worker keeps its session id across runs; this does not carry, and neither does a score. */
  runId?: string;
  finishedAt?: number;
  timeoutMs?: number;
  /** Persisted from older desks. The live path never writes or enforces a ceiling. */
  tokenBudget?: number;
  /** Persisted mission-level ceiling. No longer assigned. */
  missionTokenBudget?: number;
  /**
   * The report scored against the mission's acceptance criteria, once. It
   * is evidence about the report, not a check of the work, and it is kept
   * here so a status poll never scores the same report twice.
   */
  verdict?: import("./judge").JudgeVerdict;
  /** The last judge call that gave no score, with why and how many calls reached the gateway. A run is tried at most twice. */
  judgeFailed?: import("./judge").JudgeFailure;
  /** Files this run left uncommitted in its own folder, counted when it ended. */
  leftInFolder?: { files: number; at: number };
  /** Current assignment spend. Resets when a reused worker takes a new slice. */
  usedTokens?: number;
  /** Sum of prior assignments on this worker. Not a ceiling. */
  lifetimeUsedTokens?: number;
  /** Fresh input at the first meter this slice. Later input growth is new work. */
  budgetBaseline?: number;
  /** Output summed across this slice's turns. Per-turn, so it accumulates. */
  outputTokensTotal?: number;
  /** Cached reads summed across this slice's turns. Discounted, never free. */
  cacheTokensTotal?: number;
  budgetPhase?: BudgetPhase;
  budgetWarnedAt?: number;
  budgetHandoffAt?: number;
  /** Who actually executed the work. Parent takeover is a recorded fact, not a lock. */
  executionOwner?: ExecutionOwner;
  takeoverReason?: string;
  takeoverAt?: number;
  events?: AgentRunEvent[];
  isolation: "worktree" | "shared";
  /** inherit keeps prior conversation. fresh starts cold with only a handoff. */
  seed?: WorkerSeed;
  /** Review-only workers: plan auditor siblings and bounded nested helpers. */
  role?: "auditor" | "helper";
  changedFiles?: string[];
  conflictFiles?: string[];
  error?: string;
  planStepId?: string;
  rationale?: string;
  skills?: string[];
  skillFiles?: string[];
  capabilities?: string[];
  tools?: string[];
  constraints?: string[];
  /** Repo-relative files this worker is allowed to change. */
  paths?: string[];
  /** Explicit completion condition for this worker slice. */
  doneWhen?: string;
  /** Exact shell command the worker should run before reporting complete. */
  verifyCommand?: string;
  /** Recorded verification outcome when a slice defines verifyCommand. */
  verification?: AgentVerification;
  /**
   * The access the desk handed this worker. A path-owned worker still launches
   * the vendor at Ask so writes reach preflight; the chat itself keeps this
   * grant, so the chip matches the orchestrator instead of reading Ask each
   * time. The desk answers in-path events from this grant. It is also the mark
   * that tells the desk's own clamp apart from a narrowing the person set.
   */
  grantedAccess?: GrantedAccess;
  /** Structured review receipts parsed from the worker's terminal output. */
  findings?: WorkerFinding[];
  /** Structured routing policy inherited by every nested worker. */
  exclusions?: string[];
  correlationId?: string;
  mission?: MissionIteration;
};

export type CampaignPhase = "scout" | "review" | "approve" | "build";

export type CampaignClearance = {
  phase: "scout" | "review" | "approve";
  clearedAt: number;
  clearedBy: "human";
};

export type MissionIteration = {
  id: string;
  mode: "adaptive";
  objective: string;
  acceptanceCriteria: string[];
  iteration: number;
  maxIterations: number;
  previousWorkerIds: string[];
  phase: CampaignPhase;
  /** Gated-era leftover, tolerated on persisted state; nothing grants or honours it. */
  clearance?: CampaignClearance;
  /** Mission-level token ceiling. One pass cannot spend this whole amount. */
  tokenBudget?: number;
  /** Dollar ceiling for the whole mission. Read between passes, never mid-turn. */
  maxCostUsd?: number;
  /** Token ceiling for the whole mission. Read between passes, never mid-turn. */
  maxTokens?: number;
};

/** What the person set on the desk's own mission start, before any pass runs. */
export type MissionCaps = {
  maxCostUsd?: number;
  maxTokens?: number;
};

export type FileLease = {
  sessionId: string;
  path: string;
  fingerprint: string;
  claimedAt: number;
};

export type AgentVerificationStatus = "passed" | "failed" | "unverified" | "skipped";

export type AgentVerification = {
  command: string;
  status: AgentVerificationStatus;
  exitCode?: number;
  output?: string;
  source: "harness" | "worker-tool" | "missing";
  checkedAt: number;
};

export type WorkhorseWorkerRun = AgentRun & { kind?: "workhorse" };

export type DeskRun = WorkhorseWorkerRun | ExternalAgentRun;

export type PlanRunStatus =
  | "draft"
  | "approved"
  | "running"
  | "paused"
  | "completed"
  | "blocked"
  | "cancelled";

export type PlanStepStatus =
  | "pending"
  | "ready"
  | "running"
  | "completed"
  | "failed"
  | "blocked"
  | "cancelled";

export type PlanEvidenceKind = "note" | "file" | "test" | "screenshot" | "runtime";

export type PlanEvidence = {
  id: string;
  kind: PlanEvidenceKind;
  label: string;
  value: string;
  recordedAt: number;
  sessionId?: string;
  /** Auditor-only: 40-char worktree HEAD. */
  head?: string;
  /** Auditor-only: named gate command. */
  gate?: string;
  /** Auditor-only: the gate’s literal last line. */
  lastLine?: string;
  role?: "auditor";
  status?: "pass" | "fail";
};

export type PlanAssignment = {
  sessionId: string;
  assignedAt: number;
  provider: ProviderId;
  model: string;
  effort?: EffortLevel;
  customBotId?: string;
  rationale: string;
  skills: string[];
  tools: string[];
  constraints: string[];
  requested?: string;
};

export type PlanEvent = {
  id: string;
  at: number;
  type: string;
  stepId?: string;
  sessionId?: string;
  correlationId?: string;
  detail?: string;
};

export type PlanStep = {
  id: string;
  title: string;
  details?: string;
  status: PlanStepStatus;
  dependsOn: string[];
  evidenceRequired: boolean;
  evidence: PlanEvidence[];
  assignedSessionId?: string;
  assignment?: PlanAssignment;
  startedAt?: number;
  finishedAt?: number;
  reopenedAt?: number;
  error?: string;
};

export type PlanSource = {
  kind: "markdown" | "generated" | "manual";
  label?: string;
  path?: string;
  contentHash?: string;
  importedAt?: number;
};

export type PlanConstraints = {
  tokenBudget?: number;
  timeoutMs?: number;
  maxConcurrency?: number;
};

export type PlanRun = {
  id: string;
  objective: string;
  status: PlanRunStatus;
  revision: number;
  createdAt: number;
  updatedAt: number;
  source?: PlanSource;
  constraints?: PlanConstraints;
  /** Named test command the auditor must re-run, e.g. `npm test`. */
  gate?: string;
  steps: PlanStep[];
  events?: PlanEvent[];
  approvedAt?: number;
  startedAt?: number;
  pausedAt?: number;
  completedAt?: number;
  blockedReason?: string;
  externalGrant?: AgentGrant;
};

export type Session = {
  id: string;
  projectId: string | null;
  parentId?: string;
  hidden?: boolean;
  /**
   * Parent for an external Link call that named no chat.
   * Workers, lineup, and the desk's Permission stay on this session.
   * The sidebar does not list it.
   */
  linkBridge?: true;
  provider: ProviderId;
  model: string;
  customBotId?: string;
  effort: EffortLevel | null;
  /**
   * Window this chat picked, when the model offers more than one.
   * Missing means the model's own default. A number the model does not offer is ignored.
   */
  contextWindow?: number;
  /**
   * Fast call option when the vendor offers it. Grok and Claude send it as the
   * ACP session config `fast` on/off. Cursor picks a `-fast` launch slug.
   * Missing means off (the vendor's ordinary speed).
   */
  fastMode?: boolean;
  /** Claude Code main-thread agent persona, or null for the standard one. */
  agentName?: string | null;
  /**
   * This worker's name on the desk — Wren, Dexter, Marlow. Set once when the
   * worker is first started and kept for its life, so a later slice can be
   * handed back to the worker that already did the last one instead of
   * starting an identical bot from cold.
   */
  workerName?: string;
  title: string;
  titleLocked?: boolean;
  mode: PermissionMode;
  sandbox: SandboxProfile;
  /**
   * Desktop control for this chat. Missing means off. A spawn hands the parent
   * seat down unless that call passes computer false.
   */
  computer?: "off" | "on";
  /**
   * A parent spawn passed computer false. Model Always does not turn this chat
   * back on. Cleared when the person sets Computer on this chat.
   */
  computerHold?: true;
  /** Controls that are independent from the filesystem sandbox. */
  securityPolicy?: SessionSecurityPolicy;
  /** Where this chat executes. Missing on older saves means the project's local folder. */
  environment?: SessionEnvironment;
  /**
   * Local folder this chat executes in when that is not the linked project folder.
   * A spawn into another existing folder sets it. Moving the chat onto another
   * project clears it, so the next spawn uses the project it was moved onto.
   */
  boundFolder?: string;
  /** Optional chat tools such as Blender. Missing means off. The 3D preview does not use this. */
  presets?: Array<"blender">;
  /** Explicit preview use makes a chat durable even before its first message. */
  previewUsed?: true;
  /** Latest Visualize diagram for this chat. Closing the tab does not drop it. */
  visualize?: import("./visualize").StoredVisual;
  /** Extra folders linked on this chat, besides the project's. */
  folders?: LinkedFolder[];
  vendorSessionId?: string;
  /** Provider that owns vendorSessionId. Cleared when This-chat vendor changes. */
  vendorProvider?: ProviderId;
  status: SessionStatus;
  messages: ChatMessage[];
  queue?: QueuedPrompt[];
  /** Persisted background runs. Electron main dispatches pending entries and recovers interrupted work. */
  scheduledRuns?: ScheduledRun[];
  /**
   * Live Grok ACP Tasks / Watchers (scripts the vendor started). Not Settings → Watch,
   * and not Workhorse scheduledRuns. Dropped on load; ACP events refill the strip.
   */
  vendorTasks?: import("./vendor-tasks").VendorBackgroundTask[];
  /**
   * Chat-owned Chromium/Playwright sessions (background browser). Not the person's
   * real Chrome profile. Dropped on load; main refills from the live host.
   */
  backgroundBrowsers?: import("./background-browser").BackgroundBrowserSession[];
  /** Chrome access for browser tools: unset prompts, granted uses Piper, declined is headless. */
  chromeAccess?: import("./background-browser").ChromeAccessState;
  /** Workhorse-owned context checkpoint used when a provider has no native compaction. */
  contextCheckpoint?: PortableCheckpoint;
  /** Unsent composer text. Kept when leaving this chat. */
  composerDraft?: string;
  /** Unsent composer attachments. Kept with composerDraft. */
  composerImages?: ChatImage[];
  contextUsed: number;
  archivedAt?: number | null;
  grokCommands?: Command[];
  /** Thread-scoped Codex/Grok Goal lifecycle. */
  goal?: {
    status: "active" | "paused";
    objective: string;
    mode?: "goal" | "loop";
    startedAt?: number;
    budgetMs?: number;
    deadlineAt?: number;
    terminal?: "completed" | "timed-out" | "cancelled";
    rounds?: number;
    roundCap?: number;
    lastRoundAt?: number;
    lastHandoff?: WorkerHandoff;
    lastIdleAssistantId?: string;
  };
  /** Reconstructable turn/step log. Model history projects from this when present. */
  ledger?: import("./session-ledger").SessionLedger;
  /**
   * Where this finished worker's thinking and tool rows were moved, and how
   * many went. The pair is the only thing linking the chat to that file, so it
   * has to survive every load: a chat that arrives without it holds the prose,
   * saves the prose back, and orphans its own steps on disk with nothing left
   * pointing at them. Cleared when a fully stripped chat merges the rows back.
   * A chat that still holds its newest steps inline keeps the pointer.
   */
  transcriptSidecar?: string;
  transcriptOffloaded?: number;
  /**
   * The bounded last report of a worker whose whole transcript has been retired
   * to its sidecar. It is a copy, not the original — the full text is row-for-row
   * on disk and comes back when the chat is opened or read.
   *
   * It exists so the cheap readers stay cheap. A worker board, a chat list, a
   * status answer to a harness: none of those may turn into eight hundred file
   * reads because the transcripts moved.
   */
  retainedReport?: string;
  /** Workhorse-owned lifecycle and review record for hidden cross-provider children. */
  agentRun?: AgentRun;
  /** Active worker crew for this orchestrator chat. */
  lineup?: DeskLineup;
  /** Workhorse-owned executable plan for this orchestrator chat. */
  planRun?: PlanRun;
  /** Exact operations allowed for the live vendor session. */
  permissionGrants?: PermissionGrant[];
  /** Manual preserves the selected model. Auto may route before a new turn. */
  routingMode?: "auto" | "manual";
  routingDecision?: RoutingDecision;
  /** Composer + pins. Orchestrate and Mission can be on together. */
  crewModes?: CrewMode[];
  /** Cost and token ceilings the person typed under Mission. Carried into loop. */
  missionCaps?: MissionCaps;
  /** This-chat Orchestrate bot list. Empty means all bots. */
  spawnAllowlist?: string[];
  /**
   * Workshop add-ons turned on in this chat. Settings only installs and
   * removes them. Missing means none are on here.
   */
  workshopPacks?: string[];
  /** Set on a chat that arrived from a teammate's desk: where it started and where it runs. */
  team?: import("./team").SessionTeamOrigin;
};

export type PermissionRequest = {
  id: string;
  sessionId: string;
  provider: ProviderId;
  tool: string;
  detail: string;
  path?: string;
  /** What the call carries, for the person to read. Never classified and never part of a grant. */
  preview?: string;
  kind?: "tool" | "elevate" | "vendor";
  elevate?: { mode?: PermissionMode; sandbox?: SandboxProfile };
  vendor?: {
    provider: ProviderId;
    name: string;
    status: "day_bank" | "spent" | "disabled" | "ok";
    /**
     * The watch key Allow grants: `bot:<id>` for a custom bot, the lane for
     * Cursor, the provider otherwise. It is the row that was asked for, not
     * the chat that asked, so it rides on the card.
     */
    key?: string;
  };
};

export type PermissionGrant = {
  id: string;
  /** Exact normalized scope. Broad legacy shell/write grants are discarded on load. */
  key: string;
  tool: string;
  detail: string;
  path?: string;
  createdAt: number;
  expiresAt: number;
};

export type Sheet = "project" | "reference" | null;

export type Panel = "settings" | "add-bot" | null;

export type SettingsSection =
  | "profile"
  | "llms"
  | "skills"
  | "workshop"
  | "bot-knowledge"
  | "routing"
  | "learning"
  | "usage"
  | "watch";

export type SkillOrigin = "grok" | "codex" | "claude" | "cursor" | "workhorse";

export type SkillSource = "home" | "plugin";

export type DeskSkill = {
  name: string;
  description: string;
  origin: SkillOrigin;
  dir: string;
  skillFile: string;
  /** True only for copies stored in Workhorse's own skills home. */
  managed?: boolean;
  /** Plugin trees are listed in Settings; auto-load omits them unless the person opts in. */
  source?: SkillSource;
  /** SKILL.md as read. Slash send loads this. Empty when the file had no text. */
  text?: string;
};

export type DeskExportKind = "skills" | "chats";

export type DeskExportResult = {
  ok: boolean;
  canceled?: boolean;
  dest?: string;
  skills?: number;
  chats?: number;
  message?: string;
};

export type Profile = {
  name: string;
  handle: string;
};

export type LlmLink = {
  connected: boolean;
  enabled?: boolean;
  available?: boolean;
  /** Installed, but the login is missing or expired. */
  needsAuth?: boolean;
  /** The vendor refused the desk's login with this reason. Sign in again clears it. */
  authProblem?: string;
  /**
   * Whether the desk can start this vendor. Connected says a login artifact is
   * on disk; launchable says the binary the launch shells out to is somewhere
   * this process can see. Absent means launchable — stored state written before
   * this field says nothing, and a vendor whose launch needs no binary never
   * sets it. Only `false` stops routing.
   */
  launchable?: boolean;
  /** Why it cannot start, in one line. Absent when it can. */
  launchBlocker?: string;
  name?: string;
  color?: string;
  /** Native vendor defaults used only when seeding a new chat. */
  accessDefaults?: BotAccessDefaults;
};

export type CustomLlm = {
  connected: boolean;
  baseUrl: string;
  model: string;
  apiKey: string;
  /** Reference to an OS-encrypted secret; apiKey is hydrated only in memory. */
  credentialId?: string;
  contextWindow: number;
  api?: "anthropic-messages" | "openai-completions";
  source?: "openclaw" | "env" | "manual";
  name?: string;
  color?: string;
  tested?: boolean;
  /** Models the user approved for this bot. `model` is always among them. */
  models?: string[];
  /**
   * Everything the provider's own /models endpoint offered. The offer, not the
   * choice: Synthetic lists dozens, and a chat should only ever reach one its
   * owner ticked. Never saved on the bot.
   */
  discovered?: string[];
};

/** One approved model that lives on a different host than the bot itself. */
export type CustomModelEndpoint = {
  baseUrl: string;
  contextWindow?: number;
  /** Vault id when this host does not share the bot's key. */
  credentialId?: string;
  /**
   * Present only while the vault cannot store it. A persisting vault moves
   * this into credentialId on save and deletes it. Dev's vault is memory-only,
   * so this is how a second host key survives a restart.
   */
  apiKey?: string;
};

export type CustomBot = {
  id: string;
  name: string;
  color: string;
  baseUrl: string;
  /** The model a new chat on this bot starts with. Always one of `models`. */
  model: string;
  /**
   * The models approved for this connection. A provider like Synthetic sells
   * many behind a single key and a single quota, so they belong to one bot
   * rather than one bot each: two bots on one account would draw two leftover
   * rings from the same pool and report it twice.
   *
   * Approved, not offered — the provider's list is shown when the connection
   * is tested and the owner ticks what they want. Absent means just `model`.
   */
  models?: string[];
  /**
   * What the provider's /models last offered. Cached so more models can be
   * approved later without testing the connection again. The offer, never the
   * permission — only `models` decides what a chat may reach.
   */
  discovered?: string[];
  apiKey: string;
  /** Reference to an OS-encrypted secret; apiKey is hydrated only in memory. */
  credentialId?: string;
  /**
   * A key exists, without saying which or where. Set only on a read reply, so a
   * reader over `/link/capacity` can still be told the bot is attached: that
   * route sends neither `apiKey` nor `credentialId` and never will. Never saved.
   */
  hasCredential?: boolean;
  api: "anthropic-messages" | "openai-completions";
  contextWindow: number;
  createdAt: number;
  enabled?: boolean;
  /** Override for the bot's default `model` only. Other approved ids use the family table. */
  routingProfile?: StoredRoutingProfile;
  /** Per-model overrides. Keyed by approved model id. */
  routingProfiles?: Record<string, StoredRoutingProfile>;
  /**
   * A model that does not answer on this bot's own URL. Keyed by approved
   * model id. Absent means the bot URL, key, and context.
   */
  endpoints?: Record<string, CustomModelEndpoint>;
  /**
   * The write-back cleanup has run for this bot. Set once, never cleared.
   *
   * The cleanup recognises a rating by its shape, so leaving it armed would
   * strip the same shape again if a person ever chose it deliberately. Marking
   * the bot makes it what it was always meant to be: a one-time repair of what
   * an old pane wrote, not a standing rule about which triples are allowed.
   */
  ratingsMigrated?: boolean;
};

/**
 * A routing override as it is stored: every field optional, including each
 * modality on its own. Absent means the family default, so ticking one box
 * cannot author an answer for the others.
 */
export type StoredRoutingProfile = Partial<Omit<ModelRoutingProfile, "inputs">> & {
  inputs?: Partial<ModelInputCapabilities>;
};

export type RoutingTaskTier = "quick" | "balanced" | "deep";

export type ModelInputCapabilities = {
  text: boolean;
  images: boolean;
  documents: boolean;
  audio: boolean;
  video: boolean;
};

/** What a prompt is mostly about. Routing tie-breaks toward models strong there. */
export type TaskDomain = "coding" | "computer-use" | "research" | "image-generation" | "writing" | "visual" | "data" | "general";

export type ModelRoutingProfile = {
  /** 1 is lightweight; 5 is frontier reasoning. */
  intelligence: number;
  /** 1 is slow; 5 is optimized for latency. */
  speed: number;
  /** 1 is inexpensive; 5 is expensive. */
  cost: number;
  local: boolean;
  inputs: ModelInputCapabilities;
  /** Domains this family is notably strong in. Absent means no tilt either way. */
  strengths?: readonly TaskDomain[];
  /**
   * Absent or true: Auto may pick this model. False: training / test only.
   * A person or a named call still reaches it. Orchestration does not.
   */
  autoRoute?: boolean;
};

export type RoutingSettings = {
  enabled: boolean;
  capacityAware: boolean;
  preferExcess: boolean;
  allowLocal: boolean;
  /** Keep this percentage of a weekly allowance in reserve. */
  reservePercent: number;
  /** Opt-in. Off never auto-picks OpenClaw or Hermes. */
  includeExternalAgents?: boolean;
};

/** How the desk auto-loads skills into a turn. Settings lists the full catalog either way. */
export type SkillDiscoverySettings = {
  /** Radar may suggest from wording. Off still keeps slash and Settings. */
  suggestFromWording: boolean;
  /** Plugin trees (`~/.codex/plugins`, `~/.cursor/plugins`, …) join radar and list_skills. Off by default. */
  includePluginPacks: boolean;
};

export type AgentSystemsSettings = {
  inboundSessionId?: string;
  inboundProjectId?: string;
  /** Harness agents the owner permits Auto routing to consider. */
  allowedAgents?: string[];
};

/** Execution callers that may be explicitly granted a local capability. */
export type LocalComputeCallerRole = "desk" | "external-runtime" | "worker" | "auditor";

/** Exact continuation adapter identity; capability alone is not authority. */
export type LocalComputeContinuationGrant = {
  capability: string;
  tool: string;
};

/**
 * Safe, persisted connection metadata for one local execution host. Tokens
 * stay in a mode-restricted file owned by the operating system user.
 */
export type LocalComputeHostSettings = {
  id: string;
  label: string;
  baseUrl: string;
  tokenFile: string;
  enabled: boolean;
  allowedCallerRoles: LocalComputeCallerRole[];
  /** Empty means no capability is authorized. It is never a wildcard. */
  allowedCapabilities: string[];
  /** Source capability grants never imply continuation authority. */
  allowedContinuations: LocalComputeContinuationGrant[];
};

export type LocalComputeSettings = {
  version: 1;
  hosts: LocalComputeHostSettings[];
  /** Migration bridge; any explicit Local Compute edit permanently disables it. */
  legacyEnvironmentFallback: boolean;
};

export type RoutingDecision = {
  at: number;
  taskTier: RoutingTaskTier;
  provider: ProviderId;
  model: string;
  effort?: EffortLevel | null;
  customBotId?: string;
  score: number;
  reason: string;
  /** Task domain the slice was ranked for (coding, image-generation, …). */
  taskDomain?: TaskDomain;
  /** That domain's fit score out of 100 for the picked model. */
  domainScore?: number;
  usedPercent?: number;
  expectedUsedPercent?: number;
};

export type WatchSettings = {
  dailyLimitPercent: number;
  lockDaily: boolean;
  desktopNotify: boolean;
  /** Bots on the daily bank. Missing means every bot (older saves). */
  lockKeys?: string[];
  /** Leftover percent at or below which a vendor counts as spent. */
  spentPercent?: number;
};

export type WatchPermit = {
  untilReset?: boolean;
  day?: string;
  /** Session ids allowed to keep going, stamped with the local day. */
  sessions?: Record<string, string>;
};

export type WatchPermits = Record<string, WatchPermit>;

export type WatchDayMark = {
  day: string;
  leftover: number;
};

export type WatchDayMarks = Record<string, WatchDayMark>;

/**
 * Crew (team) settings. Core, staff-gated until dogfood passes, default off.
 * Phase 0: pair + journal. Phase 1: home-desk execute with usage tagging.
 */
export type CrewSettings = {
  /** Master switch. Off by default until staff dogfood passes. */
  enabled: boolean;
};

export type ApiToolAuthScheme = "bearer" | "x-api-key" | "header" | "lovart-hmac";

export type ApiToolMethod = "GET" | "POST" | "PUT" | "DELETE";

export type ApiToolAction = {
  name: string;
  description: string;
  method: ApiToolMethod;
  path: string;
  defaultBody?: Record<string, unknown>;
  saveBinaryOutput?: boolean;
};

export type ApiToolConfig = {
  id: string;
  name: string;
  description: string;
  baseUrl: string;
  authScheme: ApiToolAuthScheme;
  authHeaderName?: string;
  apiKey: string;
  credentialId?: string;
  enabled?: boolean;
  runtimeIds?: McpRuntimeId[];
  actions: ApiToolAction[];
  createdAt?: number;
};

export type Settings = {
  profile: Profile;
  llms: {
    grok: LlmLink;
    claude: LlmLink;
    codex: LlmLink;
    cursor: LlmLink;
    gemini: LlmLink;
    custom: CustomLlm;
  };
  customBots: CustomBot[];
  mcpServers: McpServerConfig[];
  /** Non-LLM tool / generation APIs (art, image, audio, video, REST). Secrets live in the vault. */
  apiTools?: ApiToolConfig[];
  /** Desk default for inbound work. Only the person may tighten it. */
  access: DeskAccess;
  usageBudgets: Partial<Record<ProviderId, number>>;
  watch: WatchSettings;
  routing: RoutingSettings;
  /** Manual Bot knowledge rubrics per model. Catalog scores stay the default. */
  botKnowledge?: import("./bot-knowledge-rubric").BotKnowledgeSettings;
  skills: SkillDiscoverySettings;
  learning: import("./learning-types").LearningSettings;
  agentSystems?: AgentSystemsSettings;
  /** Score mission reports against their acceptance criteria. Off by default. */
  judge?: import("./judge").JudgeSettings;
  localCompute: LocalComputeSettings;
  workshop: import("./workshop-pack").WorkshopSettings;
  /** Days a finished worker's transcript stays in the desk file. Nought keeps every row in it. */
  retentionDays: number;
  /**
   * Installed Chrome is allowed for every chat, including after a restart.
   * Off leaves the choice on each chat.
   */
  chromeAlways: boolean;
  /**
   * Computer for a new chat that has no model Always. Off unless the person
   * sets it. Existing chats keep the seat they were saved with.
   */
  computerDefault: "off" | "on";
  /**
   * Models that stay on across chats and restarts. Each key is
   * `provider:model`, or `provider:bot:model` for a custom slot.
   */
  computerAlways: string[];
  /** Crew (team sharing) settings. Off by default, staff-gated until dogfood. */
  crew?: CrewSettings;
};

export type UsageRange = "today" | "week" | "month" | "all";
/** Plan leftover window on Usage: 5h burst vs weekly allowance. */
export type UsagePlanWindow = "short" | "weekly";

export type GrokPlanProduct = {
  product: string;
  label: string;
  usagePercent: number;
  resetsAt?: string;
  /** No cap on this window (MiniMax weekly on some seats). Do not turn this into 100%. */
  unlimited?: boolean;
};

export type GrokPlanUsage = {
  usedPercent: number;
  leftPercent: number;
  period: "weekly" | "monthly" | "unknown";
  resetsAt?: string;
  observedAt?: string;
  prepaidBalance: number;
  products: GrokPlanProduct[];
};

/**
 * Where a usage number came from. The source decides how numbers combine, so
 * it travels with them instead of being guessed from their size afterwards.
 *
 * - `turn`     — one authoritative total for the whole turn (ACP
 *                PromptResponse.usage, Codex turn end). Replaces anything
 *                collected mid-turn; never summed with it.
 * - `request`  — one HTTP request's own bill. A turn made of many requests
 *                (tool loops) sums these, and only these.
 * - `gauge`    — a context meter (ACP usage_update `used`/`size`, Codex
 *                token_count). Carries contextUsed and cost. Never tokens.
 * - `estimate` — characters / 4 because the vendor reported nothing.
 */
/**
 * How the numbers were obtained.
 *
 * `subagent` is a vendor's own child reporting what it already spent. It is
 * booked on its own rather than folded, because several can finish inside one
 * parent turn and the fold keeps only one draft.
 */
export type UsageSource = "turn" | "request" | "gauge" | "estimate" | "subagent" | "compact";

export type UsageEvent = {
  id: string;
  at: number;
  provider: ProviderId;
  model: string;
  projectId?: string;
  sessionId?: string;
  customBotId?: string;
  /** Fresh prompt tokens the model read for the first time. Excludes cache reads. */
  inputTokens: number;
  outputTokens: number;
  /** Prompt tokens served from cache. Context replayed, not new work. */
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd?: number;
  /** Context retained by the model for the final request in this turn. */
  contextUsed?: number;
  /** How the numbers were obtained. Absent on events written before it was recorded. */
  source?: UsageSource;
  /** Cursor two-pool lane. Required on new Cursor events. */
  lane?: import("./cursor-lane").CursorUsageLane;
  /** Crew journal id when this turn ran on a team project. Phase 1+. */
  crewId?: string;
  /** Device id of the desk that ran this turn. Phase 1+. */
  deskId?: string;
  /** Seat handle of the person who prompted this turn. Phase 1+. */
  humanId?: string;
};

export type UsageDraft = {
  provider: ProviderId;
  model: string;
  projectId?: string;
  sessionId?: string;
  customBotId?: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  costUsd?: number;
  contextUsed?: number;
  source?: UsageSource;
  lane?: import("./cursor-lane").CursorUsageLane;
  /** Crew journal id when this turn ran on a team project. Phase 1+. */
  crewId?: string;
  /** Device id of the desk that ran this turn. Phase 1+. */
  deskId?: string;
  /** Seat handle of the person who prompted this turn. Phase 1+. */
  humanId?: string;
};

export type AppState = {
  theme: Theme;
  /** Look to restore when leaving Workhorse theme via the horse mark. */
  themeReturn?: Exclude<Theme, "workhorse">;
  projects: Project[];
  sessions: Session[];
  activeProjectId: string | null;
  activeSessionId: string | null;
  pending: PermissionRequest[];
  /**
   * In-chat Chrome access prompt for browser tools. Not a Settings tab.
   * Cleared when the person allows or declines.
   */
  chromeAccessPrompt?: { sessionId: string; name?: string } | null;
  /** Active path claims. Released when their worker reaches a terminal state. */
  leases?: FileLease[];
  /** Stable ids dismissed from the derived attention inbox. */
  dismissedAttention?: string[];
  sheet: Sheet;
  panel: Panel;
  settingsSection: SettingsSection;
  settings: Settings;
  watchPermits: WatchPermits;
  watchDayMarks: WatchDayMarks;
  usage: UsageEvent[];
  usageRange: UsageRange;
  /** Which plan leftover window Usage draws: 5h or weekly. Survives restart. */
  usagePlanWindow?: UsagePlanWindow;
  externalTasks?: { byId: Record<string, ExternalTask>; byKey: Record<string, string> };
  deskPlans?: {
    grok?: GrokPlanUsage;
    codex?: GrokPlanUsage;
    claude?: GrokPlanUsage;
    custom?: Record<string, GrokPlanUsage | undefined>;
  };
  sidebarWidth: number;
  threadWidth: number;
  lastModel: {
    provider: ProviderId;
    model: string;
    effort: EffortLevel | null;
    sandbox: SandboxProfile;
    mode?: PermissionMode;
    customBotId?: string;
  };
  /** Per-bot reply memory. Switching away and back restores that bot, not the chat's current effort. */
  botSeats: BotSeatBook;
  dismissedUpdateVersion?: string;
};

/// <reference types="vite/client" />

type GrokPromptBridgeInput = {
  assistantId?: string;
  sessionId: string;
  projectId?: string;
  text: string;
  visibleText?: string;
  /** Current workspace and desk facts, separate from opening rules and history. */
  turnContext?: string;
  images?: import("./lib/types").ChatImage[];
  model: string;
  effort: import("./lib/types").EffortLevel | null;
  /** Window this chat picked, when the model offers more than one. */
  contextWindow?: number;
  /** Fast call option for Grok, Claude, and Cursor when the model offers it. */
  fastMode?: boolean;
  mode: import("./lib/types").PermissionMode;
  cwd: string;
  vendorSessionId?: string;
  sandbox?: import("./lib/types").SandboxProfile;
  computer?: "off" | "on";
  mcpServers?: import("./lib/types").McpServerConfig[];
  preface?: string;
  crewModes?: import("./lib/types").CrewMode[];
  spawnNames?: string[];
};

type GrokBridgeEvent = GrokEventPayload & { assistantId?: string };

type GrokEventPayload =
  | import("./lib/turn-receipts").Dispatch
  | { type: "context-ack"; sessionId: string; model: string; requested: number; effective?: number }
  | { type: "chunk"; sessionId: string; text: string; textMode?: "delta" }
  | { type: "thought"; sessionId: string; text: string; textMode?: "delta" }
  | { type: "done"; sessionId: string; stopReason?: string }
  | { type: "error"; sessionId: string; message: string }
  | {
      type: "permission";
      sessionId: string;
      requestId: string;
      tool: string;
      /** The vendor's own name for the call. The classifiers judge this; the card shows `tool`. */
      rawTool?: string;
      detail: string;
      path?: string;
      /** Shown on the card beside the detail. Never classified and never part of a grant. */
      preview?: string;
      elevate?: { mode?: import("./lib/types").PermissionMode; sandbox?: import("./lib/types").SandboxProfile };
      vendor?: { provider: import("./lib/types").ProviderId; name: string; status?: string };
    }
  | { type: "tool"; sessionId: string; toolCallId: string; title: string; status: string; detail: string }
  | { type: "background-task"; sessionId: string } & import("./lib/vendor-tasks").VendorBackgroundTask
  | {
      type: "compact";
      sessionId: string;
      trigger: "manual" | "auto";
      note?: string;
      contextUsed?: number;
      tokensBefore?: number;
      tokensAfter?: number;
    }
  | {
      type: "usage";
      sessionId: string;
      model: string;
      projectId?: string;
      provider?: import("./lib/types").ProviderId;
      inputTokens: number;
      outputTokens: number;
      cacheReadTokens: number;
      cacheWriteTokens: number;
      costUsd?: number;
      contextUsed?: number;
      source?: import("./lib/types").UsageSource;
    }
  | {
      type: "vendor-session";
      sessionId: string;
      vendorSessionId: string;
      opened: "session/new" | "session/load";
    }
  | { type: "vendor-models"; sessionId: string; provider: import("./lib/types").ProviderId; models: string[] }
  | { type: "title"; sessionId: string; title: string }
  | { type: "commands"; sessionId: string; commands: import("./lib/types").Command[] };

type WorkhorseBridge = {
  pickFolder: () => Promise<import("./lib/project").PickedFolder | null>;
  pickExportFolder: () => Promise<import("./lib/project").PickedFolder | null>;
  listDeskSkills: (projectFolders?: string[]) => Promise<import("./lib/types").DeskSkill[]>;
  exportVendor: (input: {
    provider: string;
    dest?: string;
    kind: import("./lib/types").DeskExportKind;
    sessions?: import("./lib/types").Session[];
    projects?: import("./lib/types").Project[];
    projectFolders?: string[];
    customBotId?: string;
    botName?: string;
  }) => Promise<import("./lib/types").DeskExportResult>;
  exportChat: (input: {
    dest?: string;
    session: import("./lib/types").Session;
    projectName?: string;
  }) => Promise<import("./lib/types").DeskExportResult>;
  importSkill: (from: string) => Promise<import("./lib/types").DeskExportResult>;
  readDeskSkill: (
    query: string,
    projectFolders?: string[],
  ) => Promise<{
    ok: boolean;
    skill?: { name: string; origin: import("./lib/types").SkillOrigin; dir: string; text: string };
    message?: string;
  }>;
  deleteSkill: (dir: string) => Promise<import("./lib/types").DeskExportResult>;
  pushSkill: (input: {
    dir: string;
    name?: string;
    target: "grok" | "codex" | "claude" | "cursor";
  }) => Promise<import("./lib/types").DeskExportResult>;
  pickFile: () => Promise<string | null>;
  teamPickFolder?: () => Promise<import("./lib/project").PickedFolder | null>;
  teamDevice?: () => Promise<string>;
  teamStaffDefault?: () => Promise<boolean>;
  teamRead?: (
    folder: string,
    journalId: string,
  ) => Promise<{ events: import("./lib/team").TeamEvent[]; presence: import("./lib/team").PresenceBeat[]; error?: string }>;
  teamAppend?: (
    folder: string,
    journalId: string,
    device: string,
    events: import("./lib/team").TeamEvent[],
  ) => Promise<{ written: number; refused: number }>;
  teamPresence?: (folder: string, journalId: string, beat: import("./lib/team").PresenceBeat) => Promise<boolean>;
  pickAttach?: () => Promise<string[]>;
  micRequestAccess?: () => Promise<import("../electron/mic-host").MicAccessResult>;
  micGetStatus?: () => Promise<import("../electron/mic-host").MicAccessStatus>;
  micTranscribeLocal?: (input: {
    audioBase64: string;
    mimeType: string;
  }) => Promise<import("../electron/mic-host").MicTranscriptResult>;
  micDictateStart?: (deviceId?: string) => Promise<{ ok: true } | { ok: false; reason: string }>;
  micDictateStop?: () => Promise<boolean>;
  micListDevices?: () => Promise<
    | { ok: true; devices: import("../electron/mic-host").MicDeviceInfo[]; selected: string }
    | { ok: false; reason: string }
  >;
  micChooseDevice?: (deviceId: string) => Promise<boolean>;
  onMicDictation?: (handler: (event: import("../electron/mic-host").DictationLine) => void) => () => void;
  pickLocalComputeTokenFile?: () => Promise<string | null>;
  mediaSrc: (href: string, cwd?: string, vendorSessionId?: string) => Promise<string | null>;
  mediaTracks?: (filePath: string) => Promise<Array<{ index: number; codec: string; channels: number; label: string }>>;
  mediaWave?: (filePath: string) => Promise<Array<{ label: string; peaks: number[] }>>;
  onMediaOpen?: (handler: (filePath: string) => void) => () => void;
  pathForFile: (file: File) => string;
  listDropFiles: (paths: string[]) => Promise<ReturnType<typeof import("../electron/drop-files").listDropBatch>>;
  revealProject: (folder: string) => Promise<void>;
  missingFolders: (folders: string[]) => Promise<string[]>;
  openExternal?: (href: string) => Promise<boolean>;
  /** Open a local .html/.htm page in the OS handler. Anything else returns false. */
  openLocalHtml?: (filePath: string) => Promise<boolean>;
  development?: boolean;
  fileDiff: (
    filePath: string,
    roots?: string[],
    created?: boolean,
  ) => Promise<import("./lib/file-diff").FileDiff | null>;
  armRewindCheckpoint?: (input: { sessionId: string; userMessageId: string }) => Promise<void>;
  captureRewindFile?: (sessionId: string, filePath: string) => Promise<void>;
  restoreRewindFiles?: (input: { sessionId: string; userMessageIds: string[] }) => Promise<string[]>;
  recordFileWrite?: (filePath: string, roots?: string[]) => Promise<string>;
  readSourceFile?: (
    filePath: string,
    roots?: string[],
  ) => Promise<import("../electron/project-diff").SourceRead | null>;
  gitHead?: (cwd: string) => Promise<string>;
  listGitChanges?: (cwd: string, baseRef?: string) => Promise<import("../electron/project-diff").GitChange[]>;
  resolveFile?: (filePath: string, roots?: string[]) => Promise<string | null>;
  editStats: (
    paths: string[],
    roots?: string[],
    createdPaths?: string[],
  ) => Promise<Record<string, { added: number; deleted: number }>>;
  ensureWorktree: (
    input: import("../electron/worktree-host").EnsureWorktreeInput,
  ) => Promise<import("../electron/worktree-host").EnsureWorktreeResult>;
  folderLeft?: (sessionId: string) => Promise<import("../electron/worktree-host").FolderLeft>;
  worktreesReport?: () => Promise<import("../electron/worktree-host").WorktreeSweepReport | null>;
  revealWorktrees?: () => Promise<void>;
  terminalStart?: (sessionId: string, cwd: string) => Promise<{ ok: boolean; message?: string; retryStop?: boolean }>;
  terminalWrite?: (sessionId: string, text: string) => Promise<{ ok: boolean; message?: string }>;
  terminalStop?: (sessionId: string) => Promise<import("../electron/owned-process").StopResult>;
  runtimeSnapshot?: (measure?: boolean) => Promise<import("../electron/runtime-leases").RuntimeSnapshot>;
  runtimeAction?: (id: string, action: import("../electron/runtime-leases").RuntimeAction) => Promise<import("../electron/owned-process").StopResult>;
  onTerminalEvent?: (handler: (event: import("../electron/terminal-host").TerminalEvent) => void) => () => void;
  backgroundBrowserSetChromeAccess?: (
    sessionId: string,
    access: import("./lib/background-browser").ChromeAccessState,
  ) => Promise<import("./lib/background-browser").ChromeAccessState>;
  backgroundBrowserSetChromeAlways?: (on: boolean) => Promise<boolean>;
  backgroundBrowserEnsure?: (input: {
    sessionId: string;
    name?: string;
    url?: string;
    preferHeadless?: boolean;
    helperCommand?: string;
    permissionMode?: import("./lib/types").PermissionMode;
    sandbox?: import("./lib/types").SandboxProfile;
    attachRealProfile?: boolean;
    realProfileDir?: string;
  }) => Promise<import("../electron/background-browser-host").BackgroundBrowserStartResult>;
  backgroundBrowserStart?: (input: {
    sessionId: string;
    name?: string;
    url?: string;
    preferHeadless?: boolean;
    helperCommand?: string;
    permissionMode?: import("./lib/types").PermissionMode;
    sandbox?: import("./lib/types").SandboxProfile;
    attachRealProfile?: boolean;
    realProfileDir?: string;
  }) => Promise<import("../electron/background-browser-host").BackgroundBrowserStartResult>;
  backgroundBrowserStop?: (browserId: string) => Promise<boolean>;
  backgroundBrowserStopSession?: (sessionId: string) => Promise<number>;
  backgroundBrowserList?: (
    sessionId?: string,
  ) => Promise<import("./lib/background-browser").BackgroundBrowserSession[]>;
  onBackgroundBrowserEvent?: (
    handler: (event: import("../electron/background-browser-host").BackgroundBrowserEvent) => void,
  ) => () => void;
  loadState: () => Promise<Record<string, unknown>>;
  liveRunIds: () => Promise<string[]>;
  /** `written: true` only when this exact snapshot was written and the write landed; superseded, refused, or failed saves answer false. `reset` means the main process had no desk to fold a partial save onto, so the next save must carry every chat. */
  saveState: (state: Record<string, unknown>) => Promise<{ written: boolean; reset?: boolean } | void>;
  /** One routing:decision line in main.log. Optional, like every other bridge method. */
  recordRoutingDecision?: (detail: string) => Promise<void>;
  /** Optional, like every other bridge method: an older shell simply shows the prose. */
  searchOlder?: (query: string, ids: string[]) => Promise<import("./lib/older-search").OlderResults | null>;
  loadTranscript?: (sessionId: string) => Promise<import("./lib/transcript-sidecar").TranscriptSidecar | null>;
  saveComposerDrafts?: (drafts: Record<string, { text?: string; images?: import("./lib/types").ChatImage[] }>) => Promise<void>;
  syncJobs?: (sessions: import("./lib/types").Session[]) => Promise<import("../electron/job-engine").DurableJobEvent[]>;
  onJobDue?: (handler: (events: import("../electron/job-engine").DurableJobEvent[]) => void) => () => void;
  onGrokBotLateAnswer?: (handler: (answers: import("../electron/grok-bot-late").GrokBotLateAnswer[]) => void) => () => void;
  lateGrokBotAnswers?: () => Promise<import("../electron/grok-bot-late").GrokBotLateAnswer[]>;
  ackGrokBotLateAnswer?: (reqId: string) => Promise<void>;
  quit: () => Promise<void>;
  notifyDesktop?: (input: { title: string; body?: string }) => Promise<boolean>;
  collectDiagnostics?: () => Promise<import("../electron/diagnostics").SupportReport>;
  exportDiagnostics?: () => Promise<{ ok: boolean; canceled?: boolean; path?: string }>;
  grokPrompt: (input: GrokPromptBridgeInput) => Promise<{
    text?: string;
    stopReason?: string;
    vendorSessionId?: string;
    opened?: "session/new" | "session/load";
  }>;
  detectGrokLogin: () => Promise<import("../electron/grok-login").GrokLoginDetectResult>;
  detectCodexLogin: () => Promise<import("../electron/codex-login").CodexLoginDetectResult>;
  detectCodexRuntime?: () => Promise<import("../electron/codex-app-server").CodexRuntimeInfo>;
  listCodexNativeThreads?: (limit?: number) => Promise<import("../electron/codex-app-server").CodexNativeThread[]>;
  codexCapabilities?: (projectRoot?: string) => Promise<ReturnType<typeof import("../electron/codex-capabilities").codexCapabilitySummary>>;
  detectClaudeLogin: (input?: { recheck?: boolean }) => Promise<import("../electron/claude-login").ClaudeLoginDetectResult>;
  claudeSetupToken: () => Promise<{ ok: boolean; message?: string; reason?: import("../electron/claude-auth").SetupTokenReason }>;
  claudeStoreToken: (token: string) => Promise<{ ok: boolean; message?: string }>;
  claudePrompt: (input: GrokPromptBridgeInput) => Promise<{
    text?: string;
    stopReason?: string;
    vendorSessionId?: string;
    opened?: "session/new" | "session/load";
  }>;
  claudeAnswerPermission: (requestId: string, answer: import("./lib/permissions").PermissionAnswer) => Promise<boolean>;
  claudeCancel: (sessionId: string) => Promise<void>;
  onClaudeEvent: (handler: (event: GrokBridgeEvent) => void) => () => void;
  detectCursorLogin?: () => Promise<{ connected: boolean; needsAuth?: boolean; binary: string | null; accessDefaults?: import("./lib/types").BotAccessDefaults }>;
  cursorPrompt?: (input: GrokPromptBridgeInput) => Promise<{
    text?: string;
    stopReason?: string;
    vendorSessionId?: string;
    opened?: "session/new" | "session/load";
  }>;
  cursorAnswerPermission?: (requestId: string, answer: import("./lib/permissions").PermissionAnswer) => Promise<boolean>;
  cursorCancel?: (sessionId: string) => Promise<void>;
  onCursorEvent?: (handler: (event: GrokBridgeEvent) => void) => () => void;
  cursorPlanUsage?: () => Promise<import("./lib/types").GrokPlanUsage | null | undefined>;
  detectGeminiLogin?: () => Promise<{ connected: boolean; needsAuth?: boolean; launchable?: boolean; binary: string | null; launchBlocker?: string; accessDefaults?: import("./lib/types").BotAccessDefaults }>;
  geminiPrompt?: (input: GrokPromptBridgeInput) => Promise<{
    text?: string;
    stopReason?: string;
    vendorSessionId?: string;
    opened?: "session/new" | "session/load";
  }>;
  geminiAnswerPermission?: (requestId: string, answer: import("./lib/permissions").PermissionAnswer) => Promise<boolean>;
  geminiCancel?: (sessionId: string) => Promise<void>;
  onGeminiEvent?: (handler: (event: GrokBridgeEvent) => void) => () => void;
  geminiPlanUsage?: () => Promise<import("./lib/types").GrokPlanUsage | null | undefined>;
  cursorLedgerEvents?: (input?: { startDate?: number; endDate?: number }) => Promise<import("./lib/usage").CursorLedgerJoinRow[] | null | undefined>;
  detectCustomLogin: () => Promise<{
    connected: boolean;
    source: "openclaw" | "env" | "none";
    config: import("./lib/types").CustomLlm;
    models: import("./lib/models").ModelInfo[];
  }>;
  /** Models the provider itself lists. Empty when it publishes none. */
  customModels?: (config: { baseUrl: string; apiKey: string }) => Promise<string[]>;
  probeCustom: (config: {
    baseUrl: string;
    apiKey: string;
    model: string;
    api?: "anthropic-messages" | "openai-completions";
  }) => Promise<{ ok: boolean; message: string; contextWindow?: number; model?: string; api?: "anthropic-messages" | "openai-completions" }>;
  /** What the bot's host publishes at /v1/models. Null when it publishes none. */
  customBotCatalog?: (
    botId: string,
    refresh?: boolean,
  ) => Promise<import("../electron/custom-catalog").CustomCatalog | null>;
  /** One short completion through this bot at one model, for the editor's row test. */
  testCustomBotModel?: (
    botId: string,
    model: string,
  ) => Promise<import("../electron/custom-http").CustomModelTestResult>;
  customAnswerPermission: (requestId: string, answer: import("./lib/permissions").PermissionAnswer) => Promise<boolean>;
  customPrompt: (input: {
    assistantId?: string;
    sessionId: string;
    projectId?: string;
    text: string;
    images?: import("./lib/types").ChatImage[];
    model: string;
    effort: import("./lib/types").EffortLevel | null;
    cwd: string;
    mode?: import("./lib/types").PermissionMode;
    sandbox?: import("./lib/types").SandboxProfile;
    computer?: "off" | "on";
    preface?: string;
    history?: { role: "user" | "assistant"; text: string }[];
    mcpServers?: import("./lib/types").McpServerConfig[];
    securityPolicy?: import("./lib/types").SessionSecurityPolicy;
    permissionGrants?: import("./lib/types").PermissionGrant[];
    folders?: string[];
    parentId?: string;
    hidden?: boolean;
    role?: import("./lib/workhorse-rules").DeskRole;
    crewModes?: import("./lib/types").CrewMode[];
    spawnNames?: string[];
    customBotId?: string;
    config: {
      baseUrl: string;
      apiKey: string;
      model: string;
      api?: "anthropic-messages" | "openai-completions";
      inputs?: Partial<import("./lib/types").ModelInputCapabilities>;
    };
  }) => Promise<{ text?: string; stopReason?: string }>;
  probeMcpServer?: (serverName: string) => Promise<import("./lib/types").McpProbeResult>;
  testApiTool?: (tool: import("./lib/types").ApiToolConfig) => Promise<{ ok: boolean; message: string }>;
  customCancel: (sessionId: string) => Promise<void>;
  onCustomEvent: (handler: (event: GrokBridgeEvent) => void) => () => void;
  listVendorModels: () => Promise<Record<import("./lib/types").ProviderId, import("./lib/models").ModelInfo[]>>;
  codexPrompt: (input: GrokPromptBridgeInput) => Promise<{
    text?: string;
    stopReason?: string;
    vendorSessionId?: string;
    opened?: "session/new" | "session/load";
    nativeSessionArchived?: boolean;
  }>;
  codexAnswerPermission: (requestId: string, answer: import("./lib/permissions").PermissionAnswer) => Promise<boolean>;
  codexCancel: (sessionId: string) => Promise<void>;
  onCodexEvent: (handler: (event: GrokBridgeEvent) => void) => () => void;
  /** Null explicitly selects a non-subscription pool; undefined is an unavailable refresh. */
  grokPlanUsage: () => Promise<import("./lib/types").GrokPlanUsage | null | undefined>;
  codexPlanUsage: () => Promise<import("./lib/types").GrokPlanUsage | undefined>;
  claudePlanUsage: () => Promise<import("./lib/types").GrokPlanUsage | undefined>;
  customPlanUsage: (input: {
    baseUrl: string;
    apiKey: string;
    model?: string;
    credentialId?: string;
  }) => Promise<import("./lib/types").GrokPlanUsage | undefined>;
  grokAnswerPermission: (requestId: string, answer: import("./lib/permissions").PermissionAnswer) => Promise<boolean>;
  grokCancel: (sessionId: string) => Promise<void>;
  grokCompact: (input: GrokPromptBridgeInput & { note?: string }) => Promise<{
    trigger?: "manual" | "auto";
    note?: string;
    contextUsed?: number;
    tokensBefore?: number;
    tokensAfter?: number;
  }>;
  grokSessionInfo: (sessionId: string) => Promise<import("./lib/context-stats").ChatContextStats | null>;
  grokContextWindow: (sessionId: string, tokens: number, model?: string) => Promise<import("./lib/turn-receipts").WindowAck>;
  grokRewind: (input: GrokPromptBridgeInput & { keepUserIndex: number }) => Promise<{
    reset?: boolean;
    rewound?: boolean;
  }>;
  grokFork: (input: GrokPromptBridgeInput) => Promise<{ vendorSessionId?: string }>;
  onPeerAsk: (
    handler: (payload: { id: string; childSessionId?: string } & import("../electron/peer-inbox").PeerAsk) => void,
  ) => () => void;
  replyPeerAsk: (payload: { id: string; text?: string; error?: string }) => Promise<boolean>;
  onPeerCancel?: (handler: (payload: { childSessionId: string; reason: "timed-out" | "cancelled" }) => void) => () => void;
  onGrokEvent: (handler: (event: GrokBridgeEvent) => void) => () => void;
  checkAppUpdate: () => Promise<import("./lib/app-update").AppUpdateCheckResult>;
  applyAppUpdate: (version: string) => Promise<import("./lib/app-update").AppUpdateApplyResult>;
  learningConfigure?: (settings: import("./lib/types").Settings) => Promise<boolean>;
  learningProbe?: () => Promise<import("./lib/learning-types").LearningProbeResult>;
  learningRecord?: (event: unknown) => Promise<{ inserted: boolean }>;
  learningRetrieve?: (query: import("./lib/learning-types").RetrievalQuery) => Promise<{
    items: import("./lib/learning-types").RankedMemory[];
    frame: string;
    auditId?: string;
  }>;
  learningCompile?: () => Promise<import("./lib/learning-types").CompileResult>;
  /** Score one finished mission report against its criteria. Main holds the key; the renderer never sees it. */
  judgeReport?: (input: { criteria: string[]; report: string; truncated?: boolean; workerStatus?: string }) => Promise<{
    verdict?: import("./lib/judge").JudgeVerdict;
    botId?: string;
    why?: string;
    called?: boolean;
    /** Billed even when no verdict came back. */
    usage?: { inputTokens?: number; outputTokens?: number };
  }>;
  /** Whether the judge could run on these bots: one with jev ticked and a key main can read. Never the key. */
  judgeReadiness?: (input: { bots: import("./lib/types").CustomBot[] }) => Promise<{ ready: boolean; botId?: string; why?: string }>;
  learningMemories?: () => Promise<import("./lib/learning-types").MemoryItem[]>;
  learningStats?: () => Promise<import("./lib/learning-types").LearningIndexStats>;
  learningApprove?: (id: string) => Promise<import("./lib/learning-types").MemoryItem | undefined>;
  learningForget?: (target: import("./lib/learning-types").ForgetTarget) => Promise<{ tombstoned: number }>;
  learningPurge?: (target: import("./lib/learning-types").ForgetTarget) => Promise<import("./lib/learning-types").PurgeResult>;
  learningExport?: (dest: string) => Promise<{ ok: boolean; dest?: string; message?: string }>;
  probeLocalCompute?: (
    hosts: import("./lib/types").LocalComputeHostSettings[],
  ) => Promise<import("./lib/local-compute").LocalComputeHostProbe[]>;
  detectAgentRuntimes?: () => Promise<{
    statuses: import("./lib/external-catalog").AgentRuntimeStatus[];
    agents: import("./lib/external-catalog").ExternalAgent[];
  }>;
  installExternalMcp?: (hosts?: string[]) => Promise<{ ok: boolean; message?: string }>;
  linkConfig?: () => Promise<string>;
  linkGrokBotOneshot?: () => Promise<string>;
  linkHistory?: () => Promise<import("./lib/link-history").LinkInspectFile>;
  linkBridge?: () => Promise<{ listening: boolean }>;
  onLinkHistory?: (handler: () => void) => () => void;
  grokBotWakeStatus?: () => Promise<import("./lib/grok-bot-wake").GrokBotWakeStatus>;
  saveGrokBotWake?: (input: import("./lib/grok-bot-wake").GrokBotWakeInput) => Promise<import("./lib/grok-bot-wake").GrokBotWakeStatus>;
  installLinkCommand?: () => Promise<{ ok: boolean; message?: string }>;
  startExternalRuntimeTask?: (
    request: import("./lib/external-task").RuntimeStartRequest,
  ) => Promise<import("./lib/types").ExternalTask | null>;
  cancelExternalRuntimeTask?: (taskId: string) => Promise<boolean>;
  /** Installed packs with their sources, install provenance, and the user's grant state. Settings → Workshop. */
  workshopList?: () => Promise<import("./lib/workshop-pack").PackListing[]>;
  /** Packs that are On, with layout and the documents main has fetched. Main owns the timers; this returns its cache. */
  workshopView?: () => Promise<import("./lib/workshop-pack").PackView[]>;
  /** Download the highest semver tag of a public https GitHub repo, stage, validate, install. No git. */
  workshopCatalog?: () => Promise<import("./lib/workshop-catalog").CatalogViewState>;
  workshopInstallCatalog?: (input: { id: string }) => Promise<import("./lib/workshop-pack").InstallResult>;
  workshopInstallRepo?: (input: { url: string }) => Promise<import("./lib/workshop-pack").InstallResult>;
  /** Folder picker in main; the folder is copied, never referenced. */
  workshopInstallFolder?: () => Promise<import("./lib/workshop-pack").InstallResult>;
  workshopRemove?: (input: { id: string }) => Promise<{ ok: boolean; reason?: string }>;
  workshopCheckUpdate?: (input: { id: string }) => Promise<{ ok: boolean; current: string; latest?: string; reason?: string }>;
  /** Re-installs the latest tag. When sources changed (any pack in the archive) those packs turn off and `reconfirm`/`reconfirmIds` are set. */
  workshopUpdate?: (input: { id: string }) => Promise<import("./lib/workshop-pack").InstallResult>;
  /** Shows the pack's collector folder in the OS file manager. Never runs anything in it. */
  workshopRevealCollector?: (input: { id: string }) => Promise<boolean>;
  workshopOpenBreakout?: () => Promise<boolean>;
  workshopCloseBreakout?: () => Promise<boolean>;
  /** Move this window from a header drag. screenX/screenY are the pointer. */
  beginWindowDrag?: (point: { screenX: number; screenY: number }) => void;
  moveWindowDrag?: (point: { screenX: number; screenY: number }) => void;
  endWindowDrag?: () => void;
  deskOpenLocalPath?: (path: string, kind?: "image" | "video") => Promise<boolean>;
  deskRevealLocalPath?: (path: string) => Promise<boolean>;
  deskOpenLocalFile?: (path: string) => Promise<boolean>;
  runVerifyCommand?: (input: { command: string; cwd: string; timeoutMs?: number }) => Promise<{
    ok: boolean;
    exitCode: number | null;
    output: string;
    timedOut: boolean;
  }>;
  localMediaCreate?: (input: {
    hostId: string;
    capability: string;
    templateId: string;
    fields?: Record<string, string | number | boolean>;
  }) => Promise<{ ok: true; jobId?: string; message: string } | { ok: false; reason: string }>;
  onWorkshopChanged?: (handler: () => void) => () => void;
  /** Public leaderboard scores the desk cached (LMArena, CC BY 4.0), and when it last checked. */
  scoresRead?: () => Promise<import("./lib/bot-scores").BotScoresView>;
  /** Check the leaderboard now and download it if it moved. */
  scoresRefresh?: () => Promise<import("./lib/bot-scores").BotScoresView>;
  onScoresUpdated?: (handler: (view: unknown) => void) => () => void;
  viewerWatchStart?: (
    sessionId: string,
    cwd: string,
  ) => Promise<{ ok: boolean; folder?: string; message?: string }>;
  viewerWatchStop?: (sessionId: string) => Promise<void>;
  viewerResolveAsset?: (path: string, cwd?: string) => Promise<string | null>;
  viewerSaveAnnotations?: (
    sessionId: string,
    annotations: unknown[],
  ) => Promise<boolean>;
  viewerLoadAnnotations?: (sessionId: string) => Promise<unknown[]>;
  viewerSnapshot?: (sessionId: string) => Promise<{ ok: boolean; path?: string }>;
  onViewerRequest?: (handler: (request: import("../electron/viewer-host").ViewerRequest) => void) => () => void;
  onBrowserResize?: (handler: (width: number) => void) => () => void;
  viewerReplyRequest?: (reply: import("../electron/viewer-host").ViewerReply) => Promise<boolean>;
  onViewerFileChanged?: (
    handler: (event: { sessionId: string; path: string; format: string; type: string; initial?: boolean; scopeRoot?: string }) => void,
  ) => () => void;
};

interface Window {
  workhorse?: WorkhorseBridge;
}

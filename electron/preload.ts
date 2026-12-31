import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from "electron";
import type { PermissionAnswer } from "../src/lib/permissions";
import type { GrokCompactInput, GrokIpcEvent, GrokPromptInput } from "./grok-host";
import type { CodexPromptInput } from "./codex-host";

ipcRenderer.on("desk:hidden", (_event, hidden: boolean) => {
  const root = document.documentElement;
  // The main process sends the current state again after every load.
  if (!root || root.hasAttribute("data-desk-hidden") === hidden) return;
  root.toggleAttribute("data-desk-hidden", hidden);
  document.dispatchEvent(new Event("desk-visibility"));
});

contextBridge.exposeInMainWorld("workhorse", {
  development: ipcRenderer.sendSync("workhorse:development") === true,
  pickFolder: () =>
    ipcRenderer.invoke("folder:pick") as Promise<import("../src/lib/project").PickedFolder | null>,
  pickExportFolder: () =>
    ipcRenderer.invoke("folder:pick-export") as Promise<import("../src/lib/project").PickedFolder | null>,
  listDeskSkills: (projectFolders: string[] = []) =>
    ipcRenderer.invoke("desk:list-skills", projectFolders) as Promise<import("../src/lib/types").DeskSkill[]>,
  exportVendor: (input: {
    provider: string;
    dest?: string;
    kind: import("../src/lib/types").DeskExportKind;
    sessions?: import("../src/lib/types").Session[];
    projects?: import("../src/lib/types").Project[];
    projectFolders?: string[];
    customBotId?: string;
    botName?: string;
  }) => ipcRenderer.invoke("desk:export-vendor", input) as Promise<import("../src/lib/types").DeskExportResult>,
  exportChat: (input: {
    dest?: string;
    session: import("../src/lib/types").Session;
    projectName?: string;
  }) => ipcRenderer.invoke("desk:export-chat", input) as Promise<import("../src/lib/types").DeskExportResult>,
  importSkill: (from: string) =>
    ipcRenderer.invoke("desk:import-skill", from) as Promise<import("../src/lib/types").DeskExportResult>,
  readDeskSkill: (query: string, projectFolders: string[] = []) =>
    ipcRenderer.invoke("desk:read-skill", query, projectFolders) as Promise<{
      ok: boolean;
      skill?: { name: string; origin: import("../src/lib/types").SkillOrigin; dir: string; text: string };
      message?: string;
    }>,
  deleteSkill: (dir: string) =>
    ipcRenderer.invoke("desk:delete-skill", dir) as Promise<import("../src/lib/types").DeskExportResult>,
  pushSkill: (input: { dir: string; name?: string; target: "grok" | "codex" | "claude" | "cursor" }) =>
    ipcRenderer.invoke("desk:push-skill", input) as Promise<import("../src/lib/types").DeskExportResult>,
  teamPickFolder: () =>
    ipcRenderer.invoke("team:pick-folder") as Promise<import("../src/lib/project").PickedFolder | null>,
  teamDevice: () => ipcRenderer.invoke("team:device") as Promise<string>,
  teamStaffDefault: () => ipcRenderer.invoke("team:staff-default") as Promise<boolean>,
  teamRead: (folder: string, journalId: string) =>
    ipcRenderer.invoke("team:read", folder, journalId) as Promise<{
      events: import("../src/lib/team").TeamEvent[];
      presence: import("../src/lib/team").PresenceBeat[];
      error?: string;
    }>,
  teamAppend: (folder: string, journalId: string, device: string, events: import("../src/lib/team").TeamEvent[]) =>
    ipcRenderer.invoke("team:append", folder, journalId, device, events) as Promise<{ written: number; refused: number }>,
  teamPresence: (folder: string, journalId: string, beat: import("../src/lib/team").PresenceBeat) =>
    ipcRenderer.invoke("team:presence", folder, journalId, beat) as Promise<boolean>,
  pickFile: () => ipcRenderer.invoke("file:pick") as Promise<string | null>,
  pickAttach: () => ipcRenderer.invoke("attach:pick") as Promise<string[]>,
  micRequestAccess: () =>
    ipcRenderer.invoke("mic:request-access") as Promise<import("./mic-host").MicAccessResult>,
  micGetStatus: () => ipcRenderer.invoke("mic:get-status") as Promise<import("./mic-host").MicAccessStatus>,
  micTranscribeLocal: (input: { audioBase64: string; mimeType: string }) =>
    ipcRenderer.invoke("mic:transcribe", input) as Promise<import("./mic-host").MicTranscriptResult>,
  micDictateStart: (deviceId?: string) =>
    ipcRenderer.invoke("mic:dictate-start", deviceId ?? null) as Promise<{ ok: true } | { ok: false; reason: string }>,
  micDictateStop: () => ipcRenderer.invoke("mic:dictate-stop") as Promise<boolean>,
  micListDevices: () =>
    ipcRenderer.invoke("mic:list-devices") as Promise<
      | { ok: true; devices: import("./mic-host").MicDeviceInfo[]; selected: string }
      | { ok: false; reason: string }
    >,
  micChooseDevice: (deviceId: string) => ipcRenderer.invoke("mic:choose-device", deviceId) as Promise<boolean>,
  onMicDictation: (handler: (event: import("./mic-host").DictationLine) => void) => {
    const listener = (_event: IpcRendererEvent, payload: import("./mic-host").DictationLine) => handler(payload);
    ipcRenderer.on("mic:dictation", listener);
    return () => { ipcRenderer.removeListener("mic:dictation", listener); };
  },
  pickLocalComputeTokenFile: () => ipcRenderer.invoke("localCompute:pickTokenFile") as Promise<string | null>,
  mediaSrc: (href: string, cwd?: string, vendorSessionId?: string) =>
    ipcRenderer.invoke("media:src", href, cwd, vendorSessionId) as Promise<string | null>,
  mediaTracks: (filePath: string) =>
    ipcRenderer.invoke("media:tracks", filePath) as Promise<Array<{ index: number; codec: string; channels: number; label: string }>>,
  mediaWave: (filePath: string) =>
    ipcRenderer.invoke("media:wave", filePath) as Promise<Array<{ label: string; peaks: number[] }>>,
  onMediaOpen: (handler: (filePath: string) => void) => {
    const listener = (_event: IpcRendererEvent, filePath: string) => handler(filePath);
    ipcRenderer.on("media:open", listener);
    return () => { ipcRenderer.removeListener("media:open", listener); };
  },
  pathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return "";
    }
  },
  listDropFiles: (paths: string[]) => ipcRenderer.invoke("drop:list", paths) as Promise<ReturnType<typeof import("./drop-files").listDropBatch>>,
  revealProject: (folder: string) => ipcRenderer.invoke("project:reveal", folder),
  missingFolders: (folders: string[]) => ipcRenderer.invoke("project:missing-folders", folders),
  openExternal: (href: string) => ipcRenderer.invoke("shell:open", href) as Promise<boolean>,
  openLocalHtml: (filePath: string) => ipcRenderer.invoke("desk:open-local-html", filePath) as Promise<boolean>,
  runVerifyCommand: (input: { command: string; cwd: string; timeoutMs?: number }) =>
    ipcRenderer.invoke("desk:run-verify", input) as Promise<{
      ok: boolean;
      exitCode: number | null;
      output: string;
      timedOut: boolean;
    }>,
  fileDiff: (filePath: string, roots: string[] = [], created = false) =>
    ipcRenderer.invoke("project:file-diff", filePath, roots, created),
  armRewindCheckpoint: (input: { sessionId: string; userMessageId: string }) =>
    ipcRenderer.invoke("rewind:arm", input) as Promise<void>,
  captureRewindFile: (sessionId: string, filePath: string) =>
    ipcRenderer.invoke("rewind:capture", { sessionId, filePath }) as Promise<void>,
  restoreRewindFiles: (input: { sessionId: string; userMessageIds: string[] }) =>
    ipcRenderer.invoke("rewind:restore", input) as Promise<string[]>,
  recordFileWrite: (filePath: string, roots: string[] = []) =>
    ipcRenderer.invoke("project:record-write", filePath, roots) as Promise<string>,
  readSourceFile: (filePath: string, roots: string[] = []) =>
    ipcRenderer.invoke("project:read-file", filePath, roots) as Promise<import("./project-diff").SourceRead | null>,
  gitHead: (cwd: string) => ipcRenderer.invoke("project:git-head", cwd) as Promise<string>,
  listGitChanges: (cwd: string, baseRef?: string) =>
    ipcRenderer.invoke("project:git-changes", cwd, baseRef) as Promise<import("./project-diff").GitChange[]>,
  resolveFile: (filePath: string, roots: string[] = []) =>
    ipcRenderer.invoke("project:resolve-file", filePath, roots) as Promise<string | null>,
  editStats: (paths: string[], roots: string[] = [], createdPaths: string[] = []) =>
    ipcRenderer.invoke("project:edit-stats", paths, roots, createdPaths),
  ensureWorktree: (input: import("./worktree-host").EnsureWorktreeInput) =>
    ipcRenderer.invoke("project:ensure-worktree", input) as Promise<import("./worktree-host").EnsureWorktreeResult>,
  folderLeft: (sessionId: string) =>
    ipcRenderer.invoke("project:folder-left", sessionId) as Promise<import("./worktree-host").FolderLeft>,
  worktreesReport: () => ipcRenderer.invoke("worktrees:report") as Promise<import("./worktree-host").WorktreeSweepReport | null>,
  revealWorktrees: () => ipcRenderer.invoke("worktrees:reveal") as Promise<void>,
  terminalStart: (sessionId: string, cwd: string) => ipcRenderer.invoke("terminal:start", { sessionId, cwd }),
  terminalWrite: (sessionId: string, text: string) => ipcRenderer.invoke("terminal:write", { sessionId, text }),
  terminalStop: (sessionId: string) => ipcRenderer.invoke("terminal:stop", sessionId),
  runtimeSnapshot: (measure?: boolean) => ipcRenderer.invoke("runtime:snapshot", measure),
  runtimeAction: (id: string, action: import("./runtime-leases").RuntimeAction) => ipcRenderer.invoke("runtime:action", id, action),
  onTerminalEvent: (handler: (event: import("./terminal-host").TerminalEvent) => void) => {
    const listener = (_event: IpcRendererEvent, payload: import("./terminal-host").TerminalEvent) => handler(payload);
    ipcRenderer.on("terminal:event", listener);
    return () => { ipcRenderer.removeListener("terminal:event", listener); };
  },
  /* Browser seat — Piper Chrome grant + background fallback. Wren mic / Dexter Computer sit beside this. */
  backgroundBrowserSetChromeAccess: (sessionId: string, access: import("../src/lib/background-browser").ChromeAccessState) =>
    ipcRenderer.invoke("backgroundBrowser:setChromeAccess", sessionId, access) as Promise<
      import("../src/lib/background-browser").ChromeAccessState
    >,
  backgroundBrowserSetChromeAlways: (on: boolean) =>
    ipcRenderer.invoke("backgroundBrowser:setChromeAlways", on) as Promise<boolean>,
  backgroundBrowserEnsure: (input: {
    sessionId: string;
    name?: string;
    url?: string;
    preferHeadless?: boolean;
    helperCommand?: string;
    permissionMode?: import("../src/lib/types").PermissionMode;
    sandbox?: import("../src/lib/types").SandboxProfile;
    attachRealProfile?: boolean;
    realProfileDir?: string;
  }) =>
    ipcRenderer.invoke("backgroundBrowser:ensure", input) as Promise<
      import("./background-browser-host").BackgroundBrowserStartResult
    >,
  backgroundBrowserStart: (input: {
    sessionId: string;
    name?: string;
    url?: string;
    preferHeadless?: boolean;
    helperCommand?: string;
    permissionMode?: import("../src/lib/types").PermissionMode;
    sandbox?: import("../src/lib/types").SandboxProfile;
    attachRealProfile?: boolean;
    realProfileDir?: string;
  }) =>
    ipcRenderer.invoke("backgroundBrowser:start", input) as Promise<
      import("./background-browser-host").BackgroundBrowserStartResult
    >,
  backgroundBrowserStop: (browserId: string) => ipcRenderer.invoke("backgroundBrowser:stop", browserId) as Promise<boolean>,
  backgroundBrowserStopSession: (sessionId: string) =>
    ipcRenderer.invoke("backgroundBrowser:stopSession", sessionId) as Promise<number>,
  backgroundBrowserList: (sessionId?: string) =>
    ipcRenderer.invoke("backgroundBrowser:list", sessionId) as Promise<
      import("../src/lib/background-browser").BackgroundBrowserSession[]
    >,
  onBackgroundBrowserEvent: (handler: (event: import("./background-browser-host").BackgroundBrowserEvent) => void) => {
    const listener = (_event: IpcRendererEvent, payload: import("./background-browser-host").BackgroundBrowserEvent) =>
      handler(payload);
    ipcRenderer.on("background-browser:event", listener);
    return () => { ipcRenderer.removeListener("background-browser:event", listener); };
  },
  loadState: () => ipcRenderer.invoke("state:load") as Promise<Record<string, unknown>>,
  liveRunIds: () => ipcRenderer.invoke("runs:live") as Promise<string[]>,
  saveState: (state: Record<string, unknown>) => ipcRenderer.invoke("state:save", state),
  /** One routing:decision line in the desk's own main.log. Identities and numbers only. */
  recordRoutingDecision: (detail: string) => ipcRenderer.invoke("routing:record-decision", detail),
  /** A finished worker's offloaded thinking and tool rows, each with the seat it held. */
  searchOlder: (query: string, ids: string[]) =>
    ipcRenderer.invoke("transcript:lookup", query, ids) as Promise<import("../src/lib/older-search").OlderResults | null>,
  loadTranscript: (sessionId: string) =>
    ipcRenderer.invoke("transcript:load", sessionId) as Promise<
      import("../src/lib/transcript-sidecar").TranscriptSidecar | null
    >,
  saveComposerDrafts: (drafts: Record<string, { text?: string; images?: import("../src/lib/types").ChatImage[] }>) =>
    ipcRenderer.invoke("state:save-drafts", drafts),
  probeLocalCompute: (hosts: import("../src/lib/types").LocalComputeHostSettings[]) =>
    ipcRenderer.invoke("localCompute:probe", hosts) as Promise<import("../src/lib/local-compute").LocalComputeHostProbe[]>,
  detectAgentRuntimes: () => ipcRenderer.invoke("agentRuntime:detect"),
  installExternalMcp: (hosts?: string[]) => ipcRenderer.invoke("agentRuntime:installMcp", hosts),
  linkConfig: () => ipcRenderer.invoke("agentRuntime:linkConfig"),
  linkGrokBotOneshot: () => ipcRenderer.invoke("agentRuntime:linkGrokBotOneshot"),
  linkHistory: () => ipcRenderer.invoke("link:history") as Promise<import("../src/lib/link-history").LinkInspectFile>,
  linkBridge: () => ipcRenderer.invoke("link:bridge") as Promise<{ listening: boolean }>,
  onLinkHistory: (handler: () => void) => {
    const listener = () => handler();
    ipcRenderer.on("link:history", listener);
    return () => { ipcRenderer.removeListener("link:history", listener); };
  },
  grokBotWakeStatus: () =>
    ipcRenderer.invoke("grokBotWake:status") as Promise<import("../src/lib/grok-bot-wake").GrokBotWakeStatus>,
  saveGrokBotWake: (input: import("../src/lib/grok-bot-wake").GrokBotWakeInput) =>
    ipcRenderer.invoke("grokBotWake:save", input) as Promise<import("../src/lib/grok-bot-wake").GrokBotWakeStatus>,
  installLinkCommand: () => ipcRenderer.invoke("agentRuntime:installLinkCommand"),
  startExternalRuntimeTask: (request: import("../src/lib/external-task").RuntimeStartRequest) =>
    ipcRenderer.invoke("agentRuntime:start", request) as Promise<import("../src/lib/types").ExternalTask | null>,
  cancelExternalRuntimeTask: (taskId: string) =>
    ipcRenderer.invoke("agentRuntime:cancel", taskId) as Promise<boolean>,
  syncJobs: (sessions: import("../src/lib/types").Session[]) =>
    ipcRenderer.invoke("jobs:sync", sessions) as Promise<import("./job-engine").DurableJobEvent[]>,
  onJobDue: (handler: (events: import("./job-engine").DurableJobEvent[]) => void) => {
    const listener = (_event: IpcRendererEvent, events: import("./job-engine").DurableJobEvent[]) => handler(events);
    ipcRenderer.on("jobs:due", listener);
    return () => { ipcRenderer.removeListener("jobs:due", listener); };
  },
  onGrokBotLateAnswer: (handler: (answers: import("./grok-bot-late").GrokBotLateAnswer[]) => void) => {
    const listener = (_event: IpcRendererEvent, answers: import("./grok-bot-late").GrokBotLateAnswer[]) => handler(answers);
    ipcRenderer.on("grok-bot:late-answer", listener);
    return () => { ipcRenderer.removeListener("grok-bot:late-answer", listener); };
  },
  lateGrokBotAnswers: () => ipcRenderer.invoke("grokBot:lateAnswers") as Promise<import("./grok-bot-late").GrokBotLateAnswer[]>,
  ackGrokBotLateAnswer: (reqId: string) => ipcRenderer.invoke("grokBot:ackLateAnswer", reqId) as Promise<void>,
  quit: () => ipcRenderer.invoke("app:quit"),
  checkAppUpdate: () =>
    ipcRenderer.invoke("app:check-update") as Promise<import("../src/lib/app-update").AppUpdateCheckResult>,
  applyAppUpdate: (version: string) =>
    ipcRenderer.invoke("app:apply-update", version) as Promise<import("../src/lib/app-update").AppUpdateApplyResult>,
  notifyDesktop: (input: { title: string; body?: string }) =>
    ipcRenderer.invoke("notify:desktop", input) as Promise<boolean>,
  collectDiagnostics: () => ipcRenderer.invoke("diagnostics:collect") as Promise<import("./diagnostics").SupportReport>,
  exportDiagnostics: () => ipcRenderer.invoke("diagnostics:export") as Promise<{ ok: boolean; canceled?: boolean; path?: string }>,
  grokPrompt: (input: GrokPromptInput) => ipcRenderer.invoke("grok:prompt", input),
  grokAnswerPermission: (requestId: string, answer: PermissionAnswer) =>
    ipcRenderer.invoke("grok:answer-permission", { requestId, answer }),
  grokCancel: (sessionId: string) => ipcRenderer.invoke("grok:cancel", sessionId),
  codexPrompt: (input: CodexPromptInput) => ipcRenderer.invoke("codex:prompt", input),
  codexAnswerPermission: (requestId: string, answer: PermissionAnswer) =>
    ipcRenderer.invoke("codex:answer-permission", { requestId, answer }),
  codexCancel: (sessionId: string) => ipcRenderer.invoke("codex:cancel", sessionId),
  detectCodexLogin: () =>
    ipcRenderer.invoke("codex:detect-login") as Promise<import("./codex-login").CodexLoginDetectResult>,
  detectCodexRuntime: () =>
    ipcRenderer.invoke("codex:detect-runtime") as Promise<import("./codex-app-server").CodexRuntimeInfo>,
  listCodexNativeThreads: (limit = 12) =>
    ipcRenderer.invoke("codex:list-native-threads", limit) as Promise<import("./codex-app-server").CodexNativeThread[]>,
  codexCapabilities: (projectRoot?: string) =>
    ipcRenderer.invoke("codex:capabilities", projectRoot) as Promise<ReturnType<typeof import("./codex-capabilities").codexCapabilitySummary>>,
  detectClaudeLogin: (input?: { recheck?: boolean }) =>
    ipcRenderer.invoke("claude:detect-login", input ?? {}) as Promise<import("./claude-login").ClaudeLoginDetectResult>,
  claudeSetupToken: () =>
    ipcRenderer.invoke("claude:setup-token") as Promise<{ ok: boolean; message?: string; reason?: import("./claude-auth").SetupTokenReason }>,
  claudeStoreToken: (token: string) =>
    ipcRenderer.invoke("claude:store-token", token) as Promise<{ ok: boolean; message?: string }>,
  claudePrompt: (input: GrokPromptInput) => ipcRenderer.invoke("claude:prompt", input),
  claudeAnswerPermission: (requestId: string, answer: PermissionAnswer) =>
    ipcRenderer.invoke("claude:answer-permission", { requestId, answer }),
  claudeCancel: (sessionId: string) => ipcRenderer.invoke("claude:cancel", sessionId),
  onClaudeEvent: (handler: (event: GrokIpcEvent) => void) => {
    const listener = (_event: IpcRendererEvent, payload: GrokIpcEvent) => handler(payload);
    ipcRenderer.on("claude:event", listener);
    return () => {
      ipcRenderer.removeListener("claude:event", listener);
    };
  },
  detectCursorLogin: () =>
    ipcRenderer.invoke("cursor:detect-login") as Promise<import("./cursor-login").CursorLoginDetectResult>,
  cursorPrompt: (input: GrokPromptInput) => ipcRenderer.invoke("cursor:prompt", input),
  cursorAnswerPermission: (requestId: string, answer: PermissionAnswer) =>
    ipcRenderer.invoke("cursor:answer-permission", { requestId, answer }),
  cursorCancel: (sessionId: string) => ipcRenderer.invoke("cursor:cancel", sessionId),
  cursorPlanUsage: () => ipcRenderer.invoke("cursor:plan-usage") as Promise<import("../src/lib/types").GrokPlanUsage | null>,
  cursorLedgerEvents: (input?: { startDate?: number; endDate?: number }) =>
    ipcRenderer.invoke("cursor:ledger-events", input) as Promise<import("../src/lib/usage").CursorLedgerJoinRow[] | null>,
  onCursorEvent: (handler: (event: GrokIpcEvent) => void) => {
    const listener = (_event: IpcRendererEvent, payload: GrokIpcEvent) => handler(payload);
    ipcRenderer.on("cursor:event", listener);
    return () => {
      ipcRenderer.removeListener("cursor:event", listener);
    };
  },
  detectGeminiLogin: () =>
    ipcRenderer.invoke("gemini:detect-login") as Promise<{ connected: boolean; needsAuth?: boolean; launchable?: boolean; binary: string | null; launchBlocker?: string }>,
  geminiPrompt: (input: GrokPromptInput) => ipcRenderer.invoke("gemini:prompt", input),
  geminiAnswerPermission: (requestId: string, answer: PermissionAnswer) =>
    ipcRenderer.invoke("gemini:answer-permission", { requestId, answer }),
  geminiCancel: (sessionId: string) => ipcRenderer.invoke("gemini:cancel", sessionId),
  geminiPlanUsage: () => ipcRenderer.invoke("gemini:plan-usage") as Promise<import("../src/lib/types").GrokPlanUsage | null>,
  onGeminiEvent: (handler: (event: GrokIpcEvent) => void) => {
    const listener = (_event: IpcRendererEvent, payload: GrokIpcEvent) => handler(payload);
    ipcRenderer.on("gemini:event", listener);
    return () => {
      ipcRenderer.removeListener("gemini:event", listener);
    };
  },
  detectCustomLogin: () => ipcRenderer.invoke("custom:detect"),
  customModels: (config: { baseUrl: string; apiKey: string }) => ipcRenderer.invoke("custom:models", config),
  probeCustom: (config: { baseUrl: string; apiKey: string; model: string; api?: "anthropic-messages" | "openai-completions" }) =>
    ipcRenderer.invoke("custom:probe", config),
  /** What this bot's host lists, by bot id. The key is resolved in main and never crosses. */
  customBotCatalog: (botId: string, refresh?: boolean) =>
    ipcRenderer.invoke("customBot:catalog", { botId, refresh }) as Promise<
      import("./custom-catalog").CustomCatalog | null
    >,
  testCustomBotModel: (botId: string, model: string) =>
    ipcRenderer.invoke("customBot:test-model", { botId, model }) as Promise<
      import("./custom-http").CustomModelTestResult
    >,
  customPrompt: (input: import("./custom-host").CustomPromptInput) => ipcRenderer.invoke("custom:prompt", input),
  probeMcpServer: (serverName: string) =>
    ipcRenderer.invoke("mcp:probe", serverName) as Promise<import("../src/lib/types").McpProbeResult>,
  testApiTool: (tool: import("../src/lib/types").ApiToolConfig) =>
    ipcRenderer.invoke("apiTools:test", tool) as Promise<{ ok: boolean; message: string }>,
  customAnswerPermission: (requestId: string, answer: PermissionAnswer) =>
    ipcRenderer.invoke("custom:answer-permission", { requestId, answer }),
  customCancel: (sessionId: string) => ipcRenderer.invoke("custom:cancel", sessionId),
  onCustomEvent: (handler: (event: GrokIpcEvent) => void) => {
    const listener = (_event: IpcRendererEvent, payload: GrokIpcEvent) => handler(payload);
    ipcRenderer.on("custom:event", listener);
    return () => {
      ipcRenderer.removeListener("custom:event", listener);
    };
  },
  listVendorModels: () => ipcRenderer.invoke("models:list"),
  onCodexEvent: (handler: (event: GrokIpcEvent) => void) => {
    const listener = (_event: IpcRendererEvent, payload: GrokIpcEvent) => handler(payload);
    ipcRenderer.on("codex:event", listener);
    return () => {
      ipcRenderer.removeListener("codex:event", listener);
    };
  },
  grokCompact: (input: GrokCompactInput) => ipcRenderer.invoke("grok:compact", input),
  grokSessionInfo: (sessionId: string) => ipcRenderer.invoke("grok:session-info", sessionId),
  grokContextWindow: (sessionId: string, tokens: number, model?: string) =>
    ipcRenderer.invoke("grok:context-window", sessionId, tokens, model) as Promise<import("../src/lib/turn-receipts").WindowAck>,
  grokRewind: (input: GrokPromptInput & { keepUserIndex: number }) => ipcRenderer.invoke("grok:rewind", input),
  grokFork: (input: GrokPromptInput) => ipcRenderer.invoke("grok:fork", input),
  detectGrokLogin: () =>
    ipcRenderer.invoke("grok:detect-login") as Promise<import("./grok-login").GrokLoginDetectResult>,
  grokPlanUsage: () => ipcRenderer.invoke("grok:plan-usage"),
  codexPlanUsage: () => ipcRenderer.invoke("codex:plan-usage"),
  claudePlanUsage: () => ipcRenderer.invoke("claude:plan-usage"),
  customPlanUsage: (input: { baseUrl: string; apiKey: string; model?: string; credentialId?: string }) =>
    ipcRenderer.invoke("custom:plan-usage", input),
  onPeerAsk: (
    handler: (payload: { id: string; childSessionId?: string } & import("./peer-inbox").PeerAsk) => void,
  ) => {
    const listener = (
      _event: IpcRendererEvent,
      payload: { id: string; childSessionId?: string } & import("./peer-inbox").PeerAsk,
    ) => handler(payload);
    ipcRenderer.on("grok:peer-ask", listener);
    return () => {
      ipcRenderer.removeListener("grok:peer-ask", listener);
    };
  },
  replyPeerAsk: (payload: { id: string; text?: string; error?: string }) =>
    ipcRenderer.invoke("grok:peer-result", payload),
  onPeerCancel: (handler: (payload: { childSessionId: string; reason: "timed-out" | "cancelled" }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { childSessionId: string; reason: "timed-out" | "cancelled" }) => handler(payload);
    ipcRenderer.on("grok:peer-cancel", listener);
    return () => { ipcRenderer.removeListener("grok:peer-cancel", listener); };
  },
  onGrokEvent: (handler: (event: GrokIpcEvent) => void) => {
    const listener = (_event: IpcRendererEvent, payload: GrokIpcEvent) => handler(payload);
    ipcRenderer.on("grok:event", listener);
    return () => {
      ipcRenderer.removeListener("grok:event", listener);
    };
  },
  learningConfigure: (settings: import("../src/lib/types").Settings) => ipcRenderer.invoke("learning:configure", settings),
  learningProbe: () => ipcRenderer.invoke("learning:probe"),
  learningRecord: (event: unknown) => ipcRenderer.invoke("learning:record", event),
  learningRetrieve: (query: unknown) => ipcRenderer.invoke("learning:retrieve", query),
  learningCompile: () => ipcRenderer.invoke("learning:compile"),
  judgeReport: (input: unknown) => ipcRenderer.invoke("judge:report", input),
  judgeReadiness: (input: unknown) => ipcRenderer.invoke("judge:readiness", input),
  learningMemories: () => ipcRenderer.invoke("learning:memories"),
  learningStats: () => ipcRenderer.invoke("learning:stats"),
  learningApprove: (id: string) => ipcRenderer.invoke("learning:approve", id),
  learningForget: (target: unknown) => ipcRenderer.invoke("learning:forget", target),
  learningPurge: (target: unknown) => ipcRenderer.invoke("learning:purge", target),
  learningExport: (dest: string) => ipcRenderer.invoke("learning:export", dest),
  workshopList: () => ipcRenderer.invoke("workshop:list"),
  workshopView: () => ipcRenderer.invoke("workshop:view"),
  workshopCatalog: () => ipcRenderer.invoke("workshop:catalog"),
  workshopInstallCatalog: (input: { id: string }) => ipcRenderer.invoke("workshop:install-catalog", input),
  workshopInstallRepo: (input: { url: string }) => ipcRenderer.invoke("workshop:install-repo", input),
  workshopInstallFolder: () => ipcRenderer.invoke("workshop:install-folder"),
  workshopRemove: (input: { id: string }) => ipcRenderer.invoke("workshop:remove", input),
  workshopCheckUpdate: (input: { id: string }) => ipcRenderer.invoke("workshop:check-update", input),
  workshopUpdate: (input: { id: string }) => ipcRenderer.invoke("workshop:update", input),
  workshopRevealCollector: (input: { id: string }) => ipcRenderer.invoke("workshop:reveal-collector", input),
  workshopOpenBreakout: () => ipcRenderer.invoke("workshop:open-breakout"),
  workshopCloseBreakout: () => ipcRenderer.invoke("workshop:close-breakout"),
  beginWindowDrag: (point: { screenX: number; screenY: number }) => ipcRenderer.send("window:drag-start", point),
  moveWindowDrag: (point: { screenX: number; screenY: number }) => ipcRenderer.send("window:drag-move", point),
  endWindowDrag: () => ipcRenderer.send("window:drag-end"),
  deskOpenLocalPath: (path: string, kind?: "image" | "video") =>
    ipcRenderer.invoke("desk:open-local-path", path, kind) as Promise<boolean>,
  deskRevealLocalPath: (path: string) => ipcRenderer.invoke("desk:reveal-local-path", path) as Promise<boolean>,
  deskOpenLocalFile: (path: string) => ipcRenderer.invoke("desk:open-local-file", path) as Promise<boolean>,
  localMediaCreate: (input: {
    hostId: string;
    capability: string;
    templateId: string;
    fields?: Record<string, string | number | boolean>;
  }) =>
    ipcRenderer.invoke("localMedia:create", input) as Promise<
      { ok: true; jobId?: string; message: string } | { ok: false; reason: string }
    >,
  onWorkshopChanged: (handler: () => void) => {
    const listener = () => handler();
    ipcRenderer.on("workshop:changed", listener);
    return () => {
      ipcRenderer.removeListener("workshop:changed", listener);
    };
  },
  scoresRead: () => ipcRenderer.invoke("scores:read"),
  scoresRefresh: () => ipcRenderer.invoke("scores:refresh"),
  onScoresUpdated: (handler: (view: unknown) => void) => {
    const listener = (_event: unknown, view: unknown) => handler(view);
    ipcRenderer.on("scores:updated", listener);
    return () => {
      ipcRenderer.removeListener("scores:updated", listener);
    };
  },
  viewerWatchStart: (sessionId: string, folder: string) =>
    ipcRenderer.invoke("viewer:watch-start", sessionId, folder) as Promise<boolean>,
  viewerWatchStop: (sessionId: string) =>
    ipcRenderer.invoke("viewer:watch-stop", sessionId) as Promise<void>,
  viewerResolveAsset: (href: string, cwd?: string) =>
    ipcRenderer.invoke("viewer:resolve-asset", href, cwd) as Promise<string | null>,
  viewerSaveAnnotations: (sessionId: string, annotations: unknown[]) =>
    ipcRenderer.invoke("viewer:save-annotations", sessionId, annotations) as Promise<boolean>,
  viewerLoadAnnotations: (sessionId: string) =>
    ipcRenderer.invoke("viewer:load-annotations", sessionId) as Promise<unknown[]>,
  viewerSnapshot: (sessionId: string) =>
    ipcRenderer.invoke("viewer:snapshot", sessionId) as Promise<{ ok: boolean; path?: string }>,
  onViewerRequest: (handler: (request: import("./viewer-host").ViewerRequest) => void) => {
    const listener = (_event: IpcRendererEvent, request: import("./viewer-host").ViewerRequest) => handler(request);
    ipcRenderer.on("viewer:request", listener);
    return () => { ipcRenderer.removeListener("viewer:request", listener); };
  },
  onBrowserResize: (handler: (width: number) => void) => {
    const listener = (_event: IpcRendererEvent, width: number) => handler(width);
    ipcRenderer.on("browser:resize", listener);
    return () => { ipcRenderer.removeListener("browser:resize", listener); };
  },
  viewerReplyRequest: (reply: import("./viewer-host").ViewerReply) =>
    ipcRenderer.invoke("viewer:reply-request", reply) as Promise<boolean>,
  onViewerFileChanged: (handler: (event: { sessionId: string; path: string; format: string; type: string }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { sessionId: string; path: string; format: string; type: string }) => handler(payload);
    ipcRenderer.on("viewer:file-changed", listener);
    return () => { ipcRenderer.removeListener("viewer:file-changed", listener); };
  },
});

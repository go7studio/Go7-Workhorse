import { enqueueSession } from "./session-queue";
import fs from "node:fs";
import path from "node:path";
import { deskRoleOf } from "../src/lib/subagents";
import { GrokAgent, spawnGrokProcess, type GrokPromptResult, type GrokSpawnFn, type GrokToolEvent } from "./grok-agent";
import { buildGrokLaunchSpec } from "./grok-launch";
import { readGrokGeneratedTitle, titleFromRecord } from "./grok-title";
import { parseSessionContext, type ChatContextStats } from "../src/lib/context-stats";
import { composeVendorPrompt } from "../src/lib/context-preface";
import { launchedComputer } from "../src/lib/computer-seat";
import { answerComputerPermission } from "./computer-host";
import type { PermissionAnswer } from "../src/lib/permissions";
import type { CrewMode, EffortLevel, McpServerConfig, PermissionMode, SandboxProfile, SessionSecurityPolicy } from "../src/lib/types";

export type GrokSessionOpenInput = {
  sessionId: string;
  projectId?: string;
  model: string;
  effort: EffortLevel | null;
  /** Window this chat picked. Kept off the launch key so the native session stays. */
  contextWindow?: number;
  fastMode?: boolean;
  agentName?: string | null;
  mode: PermissionMode;
  cwd: string;
  vendorSessionId?: string;
  sandbox?: SandboxProfile;
  /** Desktop control for this chat. Missing means off. */
  computer?: "off" | "on";
  securityPolicy?: SessionSecurityPolicy;
  mcpServers?: McpServerConfig[];
  /** Set when Workhorse is handing Cursor's MCP rows itself. */
  suppressCursorMcpImport?: boolean;
  preface?: string;
  parentId?: string;
  hidden?: boolean;
  role?: import("../src/lib/workhorse-rules").DeskRole;
  /** Reopen the vendor runtime while loading the same native session. */
  restartRuntime?: boolean;
  /**
   * The model was typed, not picked from any list the desk holds. The vendor
   * is asked to take it before the turn runs, and a refusal is an error with
   * the model's name rather than a turn on whatever the vendor fell back to.
   */
  unlistedModel?: boolean;
};

export type GrokPromptInput = GrokSessionOpenInput & {
  assistantId?: string;
  text: string;
  /** Exact visible user prompt, before Workhorse adds goal/skill/desk context. */
  visibleText?: string;
  /** Current workspace and desk facts, kept separate from opening rules and history. */
  turnContext?: string;
  images?: import("../src/lib/types").ChatImage[];
  crewModes?: CrewMode[];
  spawnNames?: string[];
  /** User turns before this one. A continuation of an earlier ask carries the spawn law. */
  priorUserTexts?: readonly string[];
  /** The chat's plan is still running, so this ask is already open. */
  planOpen?: boolean;
};

export type GrokCompactInput = GrokSessionOpenInput & {
  note?: string;
};

export type GrokIpcEvent =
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
      elevate?: { mode?: import("../src/lib/types").PermissionMode; sandbox?: import("../src/lib/types").SandboxProfile };
      vendor?: { provider: import("../src/lib/types").ProviderId; name: string; status?: string };
    }
  | { type: "tool"; sessionId: string } & GrokToolEvent
  | { type: "background-task"; sessionId: string } & import("../src/lib/vendor-tasks").VendorBackgroundTask
  | { type: "compact"; sessionId: string } & import("./grok-agent").GrokCompactEvent
  | {
      type: "usage";
      sessionId: string;
      model: string;
      projectId?: string;
      provider?: import("../src/lib/types").ProviderId;
      customBotId?: string;
      inputTokens: number;
      outputTokens: number;
      cacheReadTokens: number;
      cacheWriteTokens: number;
      costUsd?: number;
      contextUsed?: number;
      source?: import("../src/lib/types").UsageSource;
    }
  | {
      type: "vendor-session";
      sessionId: string;
      vendorSessionId: string;
      opened: "session/new" | "session/load";
    }
  | { type: "title"; sessionId: string; title: string }
  | { type: "commands"; sessionId: string; commands: import("../src/lib/types").Command[] }
  /** The vendor's own list of models it offers, as it said at session start. */
  | { type: "vendor-models"; sessionId: string; provider: import("../src/lib/types").ProviderId; models: string[] };

export type GrokEventSink = (event: GrokIpcEvent) => void;

export function launchKey(
  input: Pick<GrokSessionOpenInput, "model" | "effort" | "fastMode" | "agentName" | "mode" | "cwd" | "sandbox" | "computer" | "mcpServers" | "suppressCursorMcpImport">,
): string {
  const spec = buildGrokLaunchSpec({
    model: input.model,
    effort: input.effort,
    fastMode: input.fastMode,
    agentName: input.agentName,
    cwd: input.cwd,
    mode: input.mode,
    sandbox: input.sandbox,
    computer: launchedComputer(input.computer),
    mcpServers: input.mcpServers,
    suppressCursorMcpImport: input.suppressCursorMcpImport,
  });
  return `${spec.argv.join("\0")}\0${spec.cwd}\0${JSON.stringify(spec.sessionParams.mcpServers)}\0${spec.fastMode === true ? "fast" : "normal"}\0${spec.agentName ?? ""}\0${spec.suppressCursorMcpImport ? "cursor-mcp-owned" : ""}`;
}

/**
 * The turn Stop reached before it began. The vendor session is open and kept;
 * the prompt is never sent, and the desk hears the same ending a vendor gives
 * a cancelled turn.
 */
export function stoppedBeforePrompt(
  sessionId: string,
  agent: Pick<GrokAgent, "sessionId" | "opened">,
  emit: GrokEventSink,
): GrokPromptResult {
  emit({ type: "done", sessionId, stopReason: "cancelled" });
  return { text: "", stopReason: "cancelled", vendorSessionId: agent.sessionId, opened: agent.opened };
}

export function isWorkerRuntime(input: { parentId?: string; hidden?: boolean; role?: string }): boolean {
  return Boolean(input.parentId || input.hidden || input.role === "worker");
}

export function shouldLoadVendorSession(input: {
  vendorSessionId?: string;
  existingSlotKey?: string;
  nextKey: string;
  restartRuntime?: boolean;
}): "reuse" | "load" | "new" {
  if (input.restartRuntime) return input.vendorSessionId?.trim() ? "load" : "new";
  if (input.existingSlotKey && input.existingSlotKey === input.nextKey) return "reuse";
  if (input.existingSlotKey && input.existingSlotKey !== input.nextKey) return "new";
  if (input.vendorSessionId?.trim()) return "load";
  return "new";
}

export function resolveSessionCwd(folderPath?: string | null): string {
  const candidate = folderPath?.trim() ?? "";
  return candidate && path.isAbsolute(candidate) ? candidate : "";
}

/** Empty bootstrap under userData. Not the app launch directory and not a project. */
export const DESK_BASE_DIR = "base";

export function deskBaseCwd(userData?: string | null): string {
  const root = userData?.trim() ?? "";
  return root ? path.join(root, DESK_BASE_DIR) : "";
}

/**
 * Bound project folder, or the desk base so an unbound chat can still start,
 * search the machine, and then link a folder. Never the app launch cwd.
 */
export function resolveOrBaseSessionCwd(
  folderPath?: string | null,
  userData?: string | null,
  mkdir: typeof fs.mkdirSync = fs.mkdirSync,
): string {
  const bound = resolveSessionCwd(folderPath);
  if (bound) return bound;
  const base = deskBaseCwd(userData);
  if (!base) return "";
  mkdir(base, { recursive: true });
  return base;
}

export class GrokSessionHost {
  private slots = new Map<string, { key: string; agent: GrokAgent }>();

  /**
   * The sessions this host is still driving right now.
   *
   * A window reload is not a crash. The desk used to rewrite every run marked
   * running straight to interrupted on any state load, so reopening the window
   * killed live work that this process was still carrying.
   */
  liveSessionIds(): string[] {
    return [...this.slots.keys()];
  }
  private readonly tails = new Map<string, Promise<void>>();
  /**
   * Sessions whose vendor is still starting, and the ones Stop reached then.
   * Until `session/new` answers there is no vendor session to cancel, so a
   * Stop pressed during a slow start went nowhere and the prompt ran anyway.
   */
  private starting = new Set<string>();
  private stoppedWhileStarting = new Set<string>();

  constructor(private readonly spawn: GrokSpawnFn = spawnGrokProcess) {}

  async prompt(input: GrokPromptInput, emit: GrokEventSink): Promise<GrokPromptResult> {
    return enqueueSession(this.tails, input.sessionId, () => this.promptUnlocked(input, emit));
  }

  private async promptUnlocked(input: GrokPromptInput, emit: GrokEventSink): Promise<GrokPromptResult> {
    // A Stop left over from an earlier start belongs to that start, not this prompt.
    this.stoppedWhileStarting.delete(input.sessionId);
    await this.ensureAgent(input, emit);
    const slot = this.slots.get(input.sessionId);
    if (!slot) throw new Error("grok agent is not running");
    if (input.contextWindow && input.assistantId) emit({
      type: "context-ack", sessionId: input.sessionId, model: input.model,
      requested: input.contextWindow, effective: slot.agent.acknowledgedWindow,
    });
    const text = composeVendorPrompt(input.text, input.preface, slot.agent.promptContext, {
      mode: input.mode,
      sandbox: input.sandbox,
      computer: input.computer,
      role: input.role ?? (input.parentId || input.hidden ? "worker" : "orchestrator"),
      crewMode: input.crewModes,
      spawnNames: input.spawnNames,
      priorUserTexts: input.priorUserTexts,
      planOpen: input.planOpen,
    }, input.visibleText, input.turnContext);

    try {
      if (this.stoppedWhileStarting.delete(input.sessionId)) return stoppedBeforePrompt(input.sessionId, slot.agent, emit);
      const result = await slot.agent.prompt(text, this.handlersFor(input, emit), input.images ?? []);
      this.emitDiscoveredTitle(input, emit, result.vendorSessionId ?? slot.agent.sessionId);
      emit({ type: "done", sessionId: input.sessionId, stopReason: result.stopReason });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      emit({ type: "error", sessionId: input.sessionId, message });
      throw error;
    } finally {
      this.releaseWorkerRuntime(input);
    }
  }

  private releaseWorkerRuntime(input: { sessionId: string; parentId?: string; hidden?: boolean; role?: string }) {
    if (!isWorkerRuntime(input)) return;
    this.dispose(input.sessionId);
  }

  async compact(input: GrokCompactInput, emit: GrokEventSink): Promise<import("./grok-agent").GrokCompactEvent> {
    return enqueueSession(this.tails, input.sessionId, () => this.compactUnlocked(input, emit));
  }

  private async compactUnlocked(input: GrokCompactInput, emit: GrokEventSink) {
    await this.ensureAgent(input, emit);
    const slot = this.slots.get(input.sessionId);
    if (!slot) throw new Error("grok agent is not running");
    try {
      const result = await slot.agent.compact(input.note, this.handlersFor(input, emit));
      emit({ type: "compact", sessionId: input.sessionId, ...result });
      emit({ type: "done", sessionId: input.sessionId, stopReason: "compacted" });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      emit({ type: "error", sessionId: input.sessionId, message });
      throw error;
    }
  }

  private handlersFor(
    input: Pick<GrokPromptInput, "sessionId" | "projectId" | "model">,
    emit: GrokEventSink,
  ) {
    return {
      onChunk: (text: string) => emit({ type: "chunk" as const, sessionId: input.sessionId, text, textMode: "delta" }),
      onThought: (text: string) => emit({ type: "thought" as const, sessionId: input.sessionId, text }),
      onUsage: (usage: {
        inputTokens: number;
        outputTokens: number;
        cacheReadTokens: number;
        cacheWriteTokens: number;
        costUsd?: number;
        contextUsed?: number;
        source?: import("../src/lib/types").UsageSource;
      }) =>
        emit({
          type: "usage" as const,
          sessionId: input.sessionId,
          model: input.model,
          projectId: input.projectId,
          provider: "grok",
          ...usage,
        }),
      onPermission: (ask: { requestId: string; tool: string; rawTool?: string; detail: string; path?: string }) =>
        emit({
          type: "permission" as const,
          sessionId: input.sessionId,
          requestId: ask.requestId,
          tool: ask.tool,
          rawTool: ask.rawTool,
          detail: ask.detail,
          path: ask.path,
        }),
      onTool: (tool: GrokToolEvent) => emit({ type: "tool" as const, sessionId: input.sessionId, ...tool }),
      onBackgroundTask: (task: import("../src/lib/vendor-tasks").VendorBackgroundTask) =>
        emit({ type: "background-task" as const, sessionId: input.sessionId, ...task }),
      onCompact: (compact: import("./grok-agent").GrokCompactEvent) =>
        emit({ type: "compact" as const, sessionId: input.sessionId, ...compact }),
      onTitle: (title: string) => emit({ type: "title" as const, sessionId: input.sessionId, title }),
      onCommands: (commands: import("../src/lib/types").Command[]) =>
        emit({ type: "commands" as const, sessionId: input.sessionId, commands }),
    };
  }

  private emitDiscoveredTitle(
    input: Pick<GrokPromptInput, "sessionId" | "cwd">,
    emit: GrokEventSink,
    vendorSessionId?: string,
  ): void {
    const title = vendorSessionId ? readGrokGeneratedTitle(input.cwd, vendorSessionId) : undefined;
    if (title) emit({ type: "title", sessionId: input.sessionId, title });
    if (!vendorSessionId || title) return;
    let left = 4;
    const tick = () => {
      const next = readGrokGeneratedTitle(input.cwd, vendorSessionId);
      if (next) {
        emit({ type: "title", sessionId: input.sessionId, title: next });
        return;
      }
      left -= 1;
      if (left > 0) setTimeout(tick, 2000);
    };
    setTimeout(tick, 2000);
  }

  private async ensureAgent(input: GrokSessionOpenInput, emit: GrokEventSink): Promise<void> {
    const key = launchKey(input);
    let slot = this.slots.get(input.sessionId);
    if (slot && !slot.agent.canReuse) {
      slot.agent.dispose();
      this.slots.delete(input.sessionId);
      slot = undefined;
    }
    const action = shouldLoadVendorSession({
      vendorSessionId: input.vendorSessionId,
      existingSlotKey: slot?.key,
      nextKey: key,
      restartRuntime: input.restartRuntime,
    });
    if (action === "reuse" && slot) {
      slot.agent.noteSeat(input);
      await slot.agent.preferContextWindow(input.contextWindow);
      return;
    }
    slot?.agent.dispose();
    const spec = buildGrokLaunchSpec({
      sessionId: input.sessionId,
      role: input.role ?? deskRoleOf({ parentId: input.parentId, hidden: input.hidden }),
      model: input.model,
      effort: input.effort,
      fastMode: input.fastMode,
      agentName: input.agentName,
      cwd: input.cwd,
      mode: input.mode,
      sandbox: input.sandbox,
      computer: launchedComputer(input.computer),
      mcpServers: input.mcpServers,
      suppressCursorMcpImport: input.suppressCursorMcpImport,
      contextWindow: input.contextWindow,
    });
    const agent = new GrokAgent(spec, this.spawn);
    agent.noteSeat(input);
    const chatId = input.sessionId;
    this.starting.add(input.sessionId);
    try {
      const started = await agent.start({
        chatId, owner: "grok",
        onExit: () => {
          if (this.slots.get(chatId)?.agent === agent) this.slots.delete(chatId);
        },
        vendorSessionId: action === "load" ? input.vendorSessionId : undefined,
      });
      emit({
        type: "vendor-session",
        sessionId: input.sessionId,
        vendorSessionId: started.sessionId,
        opened: started.opened,
      });
      // Steal Grok session/new + ~/.grok summary.json generated_title. No billed generate.
      const titled = titleFromRecord(started.sessionNew) ?? readGrokGeneratedTitle(input.cwd, started.sessionId);
      if (titled) emit({ type: "title", sessionId: input.sessionId, title: titled });
    } catch (error) {
      agent.dispose();
      const message = error instanceof Error ? error.message : String(error);
      emit({ type: "error", sessionId: input.sessionId, message });
      throw error;
    } finally {
      this.starting.delete(input.sessionId);
    }
    this.slots.set(input.sessionId, { key, agent });
  }

  answerPermission(requestId: string, answer: PermissionAnswer): boolean {
    for (const item of this.slots.values()) {
      if (item.agent.answerPermission(requestId, answer)) return true;
    }
    return answerComputerPermission(requestId, answer);
  }

  async fork(
    input: GrokSessionOpenInput,
    emit: GrokEventSink = () => undefined,
  ): Promise<{ vendorSessionId?: string }> {
    await this.ensureAgent(input, emit);
    const slot = this.slots.get(input.sessionId);
    if (!slot) return {};
    try {
      const vendorSessionId = await slot.agent.forkSession();
      return vendorSessionId ? { vendorSessionId } : {};
    } catch {
      return {};
    }
  }

  async sessionInfo(sessionId: string): Promise<ChatContextStats | null> {
    const slot = this.slots.get(sessionId);
    if (!slot) return null;
    try {
      return parseSessionContext(await slot.agent.sessionInfo());
    } catch {
      return null;
    }
  }

  /** Push a 256k/500k pick into the live Grok session. No slot yet means the next prompt applies it. */
  async preferContextWindow(sessionId: string, tokens: number, model?: string): Promise<import("../src/lib/turn-receipts").WindowAck> {
    const slot = this.slots.get(sessionId);
    if (!slot || !slot.agent.sessionId || (model && slot.agent.launchModel !== model)) return { status: "next" };
    const pick = Math.round(tokens);
    if (!Number.isFinite(pick) || pick <= 0) return { status: "rejected" };
    try {
      await slot.agent.preferContextWindow(pick);
    } catch {
      return { status: "rejected", effective: slot.agent.acknowledgedWindow };
    }
    if (this.slots.get(sessionId) !== slot) return { status: "next" };
    const effective = slot.agent.acknowledgedWindow;
    return { status: effective === pick ? "accepted" : "rejected", effective };
  }

  async rewind(
    input: GrokSessionOpenInput & { keepUserIndex: number },
    emit: GrokEventSink = () => undefined,
  ): Promise<{ reset: boolean; rewound: boolean }> {
    if (input.keepUserIndex < 0) {
      this.dispose(input.sessionId);
      return { reset: true, rewound: true };
    }
    await this.ensureAgent(input, emit);
    const slot = this.slots.get(input.sessionId);
    if (!slot) return { reset: true, rewound: false };
    try {
      const rewound = await slot.agent.rewindToUser(input.keepUserIndex);
      return { reset: false, rewound };
    } catch {
      return { reset: false, rewound: false };
    }
  }

  cancel(sessionId: string): void {
    if (this.starting.has(sessionId)) this.stoppedWhileStarting.add(sessionId);
    this.slots.get(sessionId)?.agent.cancel();
  }

  runtimeSlots() {
    return Array.from(this.slots, ([sessionId, { agent }]) => ({
      sessionId, agent, busy: this.tails.has(sessionId) || this.starting.has(sessionId),
    }));
  }

  dispose(sessionId: string) {
    const agent = this.slots.get(sessionId)?.agent;
    this.slots.delete(sessionId);
    return agent?.dispose();
  }

  disposeAll(): void {
    for (const item of this.slots.values()) item.agent.dispose();
    this.slots.clear();
  }
}

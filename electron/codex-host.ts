import { enqueueSession } from "./session-queue";
import { spawnCwd } from "./spawn-cwd";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { groupSpawnOptions } from "./process-registry";
import { deskRoleOf } from "../src/lib/subagents";
import fs from "node:fs";
import path from "node:path";
import { GrokAgent, usageHasBilledTokens, type GrokPromptResult, type GrokToolEvent } from "./grok-agent";
import { harvestCodexSessionBills } from "./codex-usage";
import { isWorkerRuntime, shouldLoadVendorSession, stoppedBeforePrompt, type GrokCompactInput, type GrokEventSink, type GrokPromptInput, type GrokSessionOpenInput } from "./grok-host";
import { CODEX_ACP_NOT_INSTALLED } from "./codex-login";
import { buildCodexLaunchSpec, codexSpawnArgs } from "./codex-launch";
import { composeVendorPrompt } from "../src/lib/context-preface";
import { titleFromRecord } from "./grok-title";
import { launchedComputer } from "../src/lib/computer-seat";
import { answerComputerPermission } from "./computer-host";
import type { PermissionAnswer } from "../src/lib/permissions";

export type CodexPromptInput = GrokPromptInput;
export type CodexEventSink = GrokEventSink;
type CodexSpawnFn = (spec: ReturnType<typeof buildCodexLaunchSpec>) => ChildProcessWithoutNullStreams;

const CODEX_SKILL_BUDGET_PREFIX = "Warning: Skill descriptions were shortened to fit the ";
const CODEX_SKILL_BUDGET_SUFFIX =
  "skills context budget. Codex can still see every skill, but some descriptions are shorter. Disable unused skills or plugins to leave more room for the rest.";

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const CODEX_SKILL_BUDGET_WARNING = new RegExp(
  `${escapeRegExp(CODEX_SKILL_BUDGET_PREFIX)}(?:\\d+(?:\\.\\d+)?%\\s+)?${escapeRegExp(CODEX_SKILL_BUDGET_SUFFIX)}(?:\\r?\\n){0,2}`,
  "g",
);

export function stripCodexRuntimeNotices(text: string): string {
  CODEX_SKILL_BUDGET_WARNING.lastIndex = 0;
  return text.replace(CODEX_SKILL_BUDGET_WARNING, "");
}

function couldBeCodexSkillBudgetWarning(text: string): boolean {
  // A complete warning is done. Holding it for a following chunk left Piper's
  // assistant empty while Codex sat in the worktree with nothing else to send.
  if (stripCodexRuntimeNotices(text) !== text) return false;
  if (CODEX_SKILL_BUDGET_PREFIX.startsWith(text)) return true;
  if (!text.startsWith(CODEX_SKILL_BUDGET_PREFIX)) return false;
  const remainder = text.slice(CODEX_SKILL_BUDGET_PREFIX.length);
  if (CODEX_SKILL_BUDGET_SUFFIX.startsWith(remainder)) return true;
  if (/^\d+(?:\.\d*)?%?\s*$/.test(remainder)) return true;
  const percentage = remainder.match(/^\d+(?:\.\d+)?%\s+/)?.[0];
  return Boolean(percentage && CODEX_SKILL_BUDGET_SUFFIX.startsWith(remainder.slice(percentage.length)));
}

export function createCodexChunkFilter(emit: (text: string) => void) {
  let pending = "";
  return {
    push(chunk: string) {
      const combined = pending + chunk;
      if (couldBeCodexSkillBudgetWarning(combined)) {
        pending = combined;
        return;
      }
      pending = "";
      const clean = stripCodexRuntimeNotices(combined);
      if (clean) emit(clean);
    },
    flush() {
      const clean = stripCodexRuntimeNotices(pending);
      pending = "";
      if (clean) emit(clean);
    },
  };
}

export function codexLaunchKey(
  input: Pick<GrokSessionOpenInput, "model" | "effort" | "mode" | "cwd" | "sandbox" | "computer" | "securityPolicy" | "mcpServers">,
): string {
  const spec = buildCodexLaunchSpec({
    model: input.model,
    effort: input.effort,
    cwd: input.cwd,
    mode: input.mode,
    sandbox: input.sandbox,
    computer: launchedComputer(input.computer),
    securityPolicy: input.securityPolicy,
    mcpServers: input.mcpServers,
  });
  return `${spec.command}\0${spec.argv.join("\0")}\0${spec.cwd}\0${JSON.stringify(spec.sessionParams.mcpServers)}\0${spec.model}\0${spec.effort}\0${spec.sandbox}\0${input.mode}\0${spec.approvalPolicy}\0${spec.agentMode}\0${spec.env?.INITIAL_AGENT_MODE ?? ""}\0${spec.env?.CODEX_CONFIG ?? ""}`;
}

function isBareWindowsCmd(command: string): boolean {
  return /\.(cmd|bat)$/i.test(command) && path.basename(command).toLowerCase() !== "cmd.exe";
}

export function spawnCodexProcess(spec: ReturnType<typeof buildCodexLaunchSpec>): ChildProcessWithoutNullStreams {
  const { command, args, cwd, env } = codexSpawnArgs(spec);
  if (!command.trim()) throw new Error(CODEX_ACP_NOT_INSTALLED);
  if (command.toLowerCase() === "grok" || /(^|[\\/])grok(\.exe)?$/i.test(command)) {
    throw new Error("Codex ACP refused to spawn grok");
  }
  if (isBareWindowsCmd(command)) {
    throw new Error(CODEX_ACP_NOT_INSTALLED);
  }
  if (!fs.existsSync(command)) {
    throw new Error(CODEX_ACP_NOT_INSTALLED);
  }
  const script = args[0];
  if (script && /\.(c?js|mjs)$/i.test(script) && !fs.existsSync(script)) {
    throw new Error(CODEX_ACP_NOT_INSTALLED);
  }
  return spawn(command, args, {
    cwd: spawnCwd(cwd),
    env,
    stdio: ["pipe", "pipe", "pipe"],
    // The CLI leads its own group, so a stop reaches what the CLI started too.
    ...groupSpawnOptions(),
  }) as ChildProcessWithoutNullStreams;
}

export class CodexSessionHost {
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
  /** Sessions still starting, and the ones Stop reached then. See GrokSessionHost. */
  private starting = new Set<string>();
  private stoppedWhileStarting = new Set<string>();

  constructor(private readonly spawn: CodexSpawnFn = spawnCodexProcess) {}

  async prompt(input: CodexPromptInput, emit: CodexEventSink): Promise<GrokPromptResult> {
    return enqueueSession(this.tails, input.sessionId, () => this.promptUnlocked(input, emit));
  }

  private async promptUnlocked(input: CodexPromptInput, emit: CodexEventSink): Promise<GrokPromptResult> {
    // A Stop left over from an earlier start belongs to that start, not this prompt.
    this.stoppedWhileStarting.delete(input.sessionId);
    await this.ensureAgent(input, emit);
    const slot = this.slots.get(input.sessionId);
    if (!slot) throw new Error("Codex agent is not running");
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
      const handlers = this.handlersFor(input, emit);
      const chunks = createCodexChunkFilter(handlers.onChunk);
      const startedAt = Date.now() - 2_000;
      const result = await slot.agent.prompt(text, { ...handlers, onChunk: chunks.push }, input.images ?? []);
      chunks.flush();
      const bills = harvestCodexSessionBills(slot.agent.sessionId, startedAt);
      if (bills.length > 0) {
        for (const bill of bills) handlers.onUsage?.(bill);
      } else if (result.usage && usageHasBilledTokens(result.usage)) {
        handlers.onUsage?.({ ...result.usage, source: "request" });
      }
      let nativeSessionArchived = false;
      if (input.parentId || input.hidden || input.role === "worker") {
        try {
          nativeSessionArchived = await slot.agent.archiveSession();
        } catch (error) {
          console.warn("workhorse Codex worker archive failed", error);
        }
        if (nativeSessionArchived) {
          slot.agent.dispose();
          if (this.slots.get(input.sessionId) === slot) this.slots.delete(input.sessionId);
        }
      }
      emit({ type: "done", sessionId: input.sessionId, stopReason: result.stopReason });
      return {
        ...result,
        ...(nativeSessionArchived ? { vendorSessionId: undefined, nativeSessionArchived: true } : {}),
        text: stripCodexRuntimeNotices(result.text).trimStart(),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      emit({ type: "error", sessionId: input.sessionId, message });
      throw error;
    } finally {
      if (isWorkerRuntime(input) && this.slots.has(input.sessionId)) this.dispose(input.sessionId);
    }
  }

  private handlersFor(
    input: Pick<CodexPromptInput, "sessionId" | "projectId" | "model">,
    emit: CodexEventSink,
  ) {
    return {
      onChunk: (text: string) => emit({ type: "chunk" as const, sessionId: input.sessionId, text }),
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
          provider: "codex",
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
      onTitle: (title: string) => emit({ type: "title" as const, sessionId: input.sessionId, title }),
      onCommands: (commands: import("../src/lib/types").Command[]) =>
        emit({ type: "commands" as const, sessionId: input.sessionId, commands }),
      emitResultUsage: false,
    };
  }

  private async ensureAgent(input: GrokSessionOpenInput, emit: CodexEventSink): Promise<void> {
    const key = codexLaunchKey(input);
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
      return;
    }
    slot?.agent.dispose();
    const spec = buildCodexLaunchSpec({
      sessionId: input.sessionId,
      role: input.role ?? deskRoleOf({ parentId: input.parentId, hidden: input.hidden }),
      model: input.model,
      effort: input.effort,
      cwd: input.cwd,
      mode: input.mode,
      sandbox: input.sandbox,
      computer: launchedComputer(input.computer),
      securityPolicy: input.securityPolicy,
      mcpServers: input.mcpServers,
    });
    const agent = new GrokAgent(spec, (launchSpec) => this.spawn(launchSpec as typeof spec));
    agent.noteSeat(input);
    const chatId = input.sessionId;
    this.starting.add(input.sessionId);
    try {
      const started = await agent.start({
        chatId, owner: "codex",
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
      // Steal Codex ACP session/new / thread title when present. No billed generate.
      const titled = titleFromRecord(started.sessionNew);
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

/** Codex ACP has no Workhorse-wired compact/rewind/session-info; do not fake those IPC methods. */
export type CodexCompactInput = GrokCompactInput;

import { enqueueSession } from "./session-queue";
import { spawnCwd } from "./spawn-cwd";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { groupSpawnOptions } from "./process-registry";
import { deskRoleOf } from "../src/lib/subagents";
import fs from "node:fs";
import path from "node:path";
import { GrokAgent, type GrokPromptResult, type GrokToolEvent } from "./grok-agent";
import {
  isWorkerRuntime,
  shouldLoadVendorSession,
  stoppedBeforePrompt,
  type GrokEventSink,
  type GrokPromptInput,
  type GrokSessionOpenInput,
} from "./grok-host";
import { CURSOR_ACP_NOT_INSTALLED, isCursorAppCommand, isGrokCommand } from "./cursor-login";
import { buildCursorLaunchSpec, cursorSpawnArgs } from "./cursor-launch";
import { cursorFamilyId, rememberedCursorBases } from "../src/lib/cursor-catalog";
import { listVendorModelsAsync } from "./vendor-models";
import { composeVendorPrompt } from "../src/lib/context-preface";
import { titleFromRecord } from "./grok-title";
import { answerComputerPermission } from "./computer-host";
import type { PermissionAnswer } from "../src/lib/permissions";

export type CursorPromptInput = GrokPromptInput;
export type CursorEventSink = GrokEventSink;
type CursorSpawnFn = (spec: ReturnType<typeof buildCursorLaunchSpec>) => ChildProcessWithoutNullStreams;

export function cursorLaunchKey(
  input: Pick<GrokSessionOpenInput, "model" | "effort" | "fastMode" | "mode" | "cwd" | "sandbox" | "computer" | "mcpServers">,
): string {
  const spec = buildCursorLaunchSpec({
    model: input.model,
    effort: input.effort,
    fastMode: input.fastMode,
    cwd: input.cwd,
    mode: input.mode,
    sandbox: input.sandbox,
    computer: input.computer,
    mcpServers: input.mcpServers,
  });
  return `${spec.command}\0${spec.argv.join("\0")}\0${spec.cwd}\0${JSON.stringify(spec.sessionParams.mcpServers)}\0${spec.model}\0${spec.effort}\0${spec.sandbox}\0${input.mode}\0${input.computer === "on" ? "on" : "off"}\0${input.fastMode === true ? "fast" : "normal"}`;
}

/** A failed `cursor-agent models` read should not re-stall every launch. */
const CURSOR_CATALOG_RETRY_MS = 60_000;
let lastCursorCatalogRead = 0;

/**
 * `cursor-agent models` is the only source of real launch slugs, and in the
 * main process nothing reads it until the renderer asks for `models:list`.
 * A desk that restores a Cursor chat on boot launches before that, so the
 * family id would resolve against an empty catalog and Cursor would reject it.
 */
async function warmCursorCatalog(model: string | null | undefined): Promise<void> {
  const family = cursorFamilyId(model?.trim() || "");
  const known = rememberedCursorBases();
  if (family && known.some((row) => row.id === family)) return;
  const now = Date.now();
  if (known.length > 0 && now - lastCursorCatalogRead < CURSOR_CATALOG_RETRY_MS) return;
  lastCursorCatalogRead = now;
  try {
    await listVendorModelsAsync();
  } catch {
    // Stock fallback still resolves to a slug Cursor listed.
  }
}

function isBareWindowsCmd(command: string): boolean {
  return /\.(cmd|bat)$/i.test(command) && path.basename(command).toLowerCase() !== "cmd.exe";
}

export function spawnCursorProcess(spec: ReturnType<typeof buildCursorLaunchSpec>): ChildProcessWithoutNullStreams {
  const { command, args, cwd, env } = cursorSpawnArgs(spec);
  if (!command.trim()) throw new Error(CURSOR_ACP_NOT_INSTALLED);
  if (isGrokCommand(command)) throw new Error("Cursor ACP refused to spawn grok");
  if (isCursorAppCommand(command)) throw new Error("Cursor ACP refused to spawn Cursor.app");
  if (isBareWindowsCmd(command)) throw new Error(CURSOR_ACP_NOT_INSTALLED);
  if (!fs.existsSync(command)) throw new Error(CURSOR_ACP_NOT_INSTALLED);
  return spawn(command, args, {
    cwd: spawnCwd(cwd),
    env,
    stdio: ["pipe", "pipe", "pipe"],
    // The CLI leads its own group, so a stop reaches what the CLI started too.
    ...groupSpawnOptions(),
  }) as ChildProcessWithoutNullStreams;
}

export class CursorSessionHost {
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

  constructor(private readonly spawn: CursorSpawnFn = spawnCursorProcess) {}

  async prompt(input: CursorPromptInput, emit: CursorEventSink): Promise<GrokPromptResult> {
    return enqueueSession(this.tails, input.sessionId, () => this.promptUnlocked(input, emit));
  }

  private async promptUnlocked(input: CursorPromptInput, emit: CursorEventSink): Promise<GrokPromptResult> {
    // A Stop left over from an earlier start belongs to that start, not this prompt.
    this.stoppedWhileStarting.delete(input.sessionId);
    await this.ensureAgent(input, emit);
    const slot = this.slots.get(input.sessionId);
    if (!slot) throw new Error("Cursor agent is not running");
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
      emit({ type: "done", sessionId: input.sessionId, stopReason: result.stopReason });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      emit({ type: "error", sessionId: input.sessionId, message });
      throw error;
    } finally {
      if (isWorkerRuntime(input)) this.dispose(input.sessionId);
    }
  }

  private handlersFor(input: Pick<CursorPromptInput, "sessionId" | "projectId" | "model">, emit: CursorEventSink) {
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
          provider: "cursor",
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
    };
  }

  private async ensureAgent(input: GrokSessionOpenInput, emit: CursorEventSink): Promise<void> {
    await warmCursorCatalog(input.model);
    const key = cursorLaunchKey(input);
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
    const spec = buildCursorLaunchSpec({
      sessionId: input.sessionId,
      role: input.role ?? deskRoleOf({ parentId: input.parentId, hidden: input.hidden }),
      model: input.model,
      effort: input.effort,
      fastMode: input.fastMode,
      cwd: input.cwd,
      mode: input.mode,
      sandbox: input.sandbox,
      computer: input.computer,
      mcpServers: input.mcpServers,
    });
    const agent = new GrokAgent({ ...spec, agentLabel: "Cursor" }, (launchSpec) => this.spawn(launchSpec as typeof spec));
    agent.noteSeat(input);
    const chatId = input.sessionId;
    this.starting.add(input.sessionId);
    try {
      const started = await agent.start({
        chatId, owner: "cursor",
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
      // Steal Cursor ACP session/new display name when present. No billed generate.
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

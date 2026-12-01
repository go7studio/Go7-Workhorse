import fs from "node:fs";
import path from "node:path";
import { WORKHORSE_SESSION_RULES, sessionRulesFor, type DeskRole } from "../src/lib/workhorse-rules";
import type { ComputerSeat } from "../src/lib/computer-seat";
import type { EffortLevel, McpServerConfig, PermissionMode, SandboxProfile } from "../src/lib/types";
import { APP_VERSION } from "../src/lib/app-info";
import { normalizeModelId } from "../src/lib/models";

export { WORKHORSE_SESSION_RULES };

/** Stock Grok models. The `grok` command is the Grok Build CLI client. */
export const GROK_MODELS = ["grok-4.7", "grok-4.6", "grok-4.5"] as const;
export const GROK_EFFORT_GATES = ["low", "medium", "high", "xhigh"] as const;
export const GROK_EFFORT_INPUTS = ["low", "medium", "high", "extra", "xhigh"] as const;

export type GrokModelId = (typeof GROK_MODELS)[number];
export type GrokEffortGate = (typeof GROK_EFFORT_GATES)[number];
export type GrokEffortInput = (typeof GROK_EFFORT_INPUTS)[number];

export type GrokLaunchInput = {
  sessionId?: string;
  model: string;
  effort: EffortLevel | string | null;
  cwd: string;
  mode: PermissionMode;
  sandbox?: SandboxProfile;
  /** Off keeps GUI launches on the permission channel. Omitted leaves Always as it was. */
  computer?: ComputerSeat | null;
  mcpServers?: McpServerConfig[];
  /** Which rules the CLI is launched with. A worker gets worker rules. */
  role?: DeskRole;
  /**
   * Window this chat picked. Not an argv flag: grok has none.
   * It rides on the launch spec so a new session can ask for it, and it stays
   * out of the launch key so a change does not drop the native transcript.
   */
  contextWindow?: number;
  /** ACP session config `fast` on/off when the model advertises it. */
  fastMode?: boolean;
  /** ACP agent persona when the session lists one. */
  agentName?: string | null;
  /**
   * Workhorse already handed over Cursor's mcp.json with the paths expanded.
   * Grok's own import would launch the same rows with the placeholders intact.
   */
  suppressCursorMcpImport?: boolean;
};

export type GrokMcpEnvVar = { name: string; value: string };

export type GrokMcpServer = {
  type?: "stdio";
  name: string;
  command: string;
  args: string[];
  env?: GrokMcpEnvVar[];
};

export function toAcpMcpEnv(env: Record<string, string> | undefined): GrokMcpEnvVar[] | undefined {
  if (!env) return undefined;
  const rows = Object.entries(env)
    .filter(([name]) => name.trim())
    .map(([name, value]) => ({ name, value: String(value) }));
  return rows.length > 0 ? rows : undefined;
}

export type GrokSessionMeta = {
  yoloMode?: boolean;
  autoMode?: boolean;
  // ACP session/new documents yoloMode/autoMode only. Plan is Grok permission-mode
  // `plan` / plan-mode; we pass the same shape plus --permission-mode plan.
  planMode?: boolean;
  /** Ask Grok to enable /goal (writer + evidence review). Ignored if the child has no such switch. */
  goalMode?: boolean;
  rules?: string;
};

export const WORKHORSE_CLIENT_CAPABILITIES = {
  sessionLoad: true,
  permissionPrompts: true,
} as const;

function binaryName(command: string): string {
  return path.basename(command).toLowerCase();
}

export function isNodeBinary(command: string): boolean {
  const name = binaryName(command);
  return name === "node" || name === "node.exe";
}

export function isElectronBinary(command: string): boolean {
  const name = binaryName(command);
  return name === "electron" || name === "electron.exe";
}

/** Packaged builds rename Electron to the product name. Spawning that
 *  without ELECTRON_RUN_AS_NODE opens another desk window. */
export function isElectronAppCommand(command: string, execPath = process.execPath): boolean {
  if (isElectronBinary(command)) return true;
  const name = binaryName(command);
  if (name === "workhorse" || name === "workhorse.exe") return true;
  return Boolean(process.versions.electron) && command === execPath;
}

function findNodeOnPath(): string | null {
  const name = process.platform === "win32" ? "node.exe" : "node";
  const dirs = (process.env.PATH ?? "").split(path.delimiter);
  for (const raw of dirs) {
    const dir = raw.replace(/^"+|"+$/g, "").trim();
    if (!dir) continue;
    const candidate = path.join(dir, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export function resolveNodeExecutable(): { command: string; runAsNode: boolean } {
  if (!process.versions.electron && isNodeBinary(process.execPath)) {
    return { command: process.execPath, runAsNode: false };
  }
  const npmNode = process.env.npm_node_execpath?.trim();
  const found =
    findNodeOnPath() ?? (npmNode && !isElectronBinary(npmNode) && fs.existsSync(npmNode) ? npmNode : null);
  if (found && !isElectronBinary(found)) {
    return { command: found, runAsNode: false };
  }
  if (process.versions.electron) {
    return { command: process.execPath, runAsNode: true };
  }
  return { command: "node", runAsNode: false };
}

export function workhorseMcpScript(script: string): string {
  const base = path.basename(script).toLowerCase();
  if (base === "main.js" || base === "main.ts") {
    return path.join(path.dirname(script), "workhorse-mcp.js");
  }
  return script;
}

export function workhorseMcpServer(fromSessionId?: string, options?: { name?: string }): GrokMcpServer | null {
  const scriptEnv = process.env.WORKHORSE_MCP_SCRIPT?.trim();
  const url = process.env.WORKHORSE_BRIDGE_URL?.trim();
  const token = process.env.WORKHORSE_BRIDGE_TOKEN?.trim();
  const statePath = process.env.WORKHORSE_STATE_PATH?.trim();
  if (!scriptEnv || !url || !token || !statePath) return null;
  const script = workhorseMcpScript(scriptEnv);
  // A missing helper exits at once and Grok reports "pipe is being closed" (os 232).
  if (!fs.existsSync(script)) return null;
  const override = process.env.WORKHORSE_MCP_COMMAND?.trim();
  const resolved = override
    ? { command: override, runAsNode: isElectronAppCommand(override) }
    : resolveNodeExecutable();
  const env: Record<string, string> = {
    WORKHORSE_BRIDGE_URL: url,
    WORKHORSE_BRIDGE_TOKEN: token,
    WORKHORSE_STATE_PATH: statePath,
    WORKHORSE_MCP_PROFILE: "desk",
  };
  if (fromSessionId?.trim()) env.WORKHORSE_FROM_SESSION = fromSessionId.trim();
  if (resolved.runAsNode || isElectronAppCommand(resolved.command)) {
    env.ELECTRON_RUN_AS_NODE = "1";
  }
  const serverName = options?.name?.trim() || "workhorse";
  return {
    type: "stdio",
    name: serverName,
    command: resolved.command,
    args: [script],
    env: toAcpMcpEnv(env),
  };
}

export type GrokLaunchSpec = {
  /** Vendor name for messages. The ACP agent is shared, so Claude and Codex
   *  failures would otherwise all report themselves as grok. */
  agentLabel?: string;
  command: string;
  argv: string[];
  cwd: string;
  model: string;
  effort: string;
  /** Claude Code Fast mode, sent as a session config option after session/new. */
  fastMode?: boolean;
  /** Claude Code agent persona, sent the same way. */
  agentName?: string | null;
  /** The model is on no list the desk holds; the vendor must accept it or the session fails. */
  unlistedModel?: boolean;
  /** Grok window this chat picked, in tokens. Omitted when the chat left the default, which is the largest size the session advertises. */
  contextWindow?: number;
  alwaysApprove: boolean;
  sandbox: SandboxProfile;
  initializeParams: {
    protocolVersion: 1;
    clientInfo: { name: string; title: string; version: string };
    clientCapabilities: { sessionLoad: true; permissionPrompts: true };
  };
  sessionParams: {
    cwd: string;
    mcpServers: GrokMcpServer[];
    _meta?: GrokSessionMeta;
  };
  suppressCursorMcpImport?: boolean;
};

const DEFAULT_MODEL = "grok-4.7";
const DEFAULT_EFFORT = "medium";

export function resolveGrokModel(model: string | null | undefined): string {
  const trimmed = model?.trim();
  return normalizeModelId("grok", trimmed || DEFAULT_MODEL);
}

/** "500k", "500000", and "0.5m" are the same size. Anything else is not a size. */
export function parseWindowLabel(raw: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?)([km])?$/.exec(raw.trim().toLowerCase().replace(/,/g, "").replace(/\s+/g, ""));
  if (!match) return undefined;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  const scale = match[2] === "m" ? 1_000_000 : match[2] === "k" ? 1_000 : 1;
  return Math.round(value * scale);
}

/** The high ceiling among advertised labels, such as "500k" over "256000". */
export function largestAdvertisedWindow(option: { options?: unknown }): number | undefined {
  if (!Array.isArray(option.options)) return undefined;
  let best = 0;
  for (const choice of option.options) {
    const raw = choice && typeof choice === "object" ? (choice as { value?: unknown }).value : choice;
    if (typeof raw !== "string") continue;
    const size = parseWindowLabel(raw);
    if (size && size > best) best = size;
  }
  return best > 0 ? best : undefined;
}

/**
 * The option value that means `tokens`. An open list gets the decimal count.
 * A listed set gets the choice whose label is that count, such as "500k".
 */
export function matchContextWindowValue(tokens: number, option: { options?: unknown }): string | undefined {
  const wanted = Math.round(tokens);
  if (!Number.isFinite(wanted) || wanted <= 0) return undefined;
  const allowed = Array.isArray(option.options)
    ? option.options
        .map((choice) => (choice && typeof choice === "object" ? (choice as { value?: unknown }).value : choice))
        .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    : [];
  if (allowed.length === 0) return String(wanted);
  return allowed.find((value) => parseWindowLabel(value) === wanted);
}

export function resolveGrokEffort(effort: EffortLevel | string | null | undefined): string {
  if (effort === "extra" || effort === "max" || effort === "ultra") return "xhigh";
  if (typeof effort === "string" && effort.trim()) return effort.trim();
  return DEFAULT_EFFORT;
}

export function resolveGrokSandbox(sandbox: SandboxProfile | string | null | undefined): SandboxProfile {
  if (sandbox === "workspace" || sandbox === "read-only" || sandbox === "strict" || sandbox === "off") return sandbox;
  return "off";
}

/** Grok `--permission-mode` values. accept-edits is acceptEdits, not autoMode. */
export type GrokPermissionMode = "default" | "acceptEdits" | "auto" | "dontAsk" | "bypassPermissions" | "plan";

export function resolveGrokPermissionMode(
  mode: PermissionMode,
  sandbox?: SandboxProfile | string | null,
  computer?: ComputerSeat | null,
): GrokPermissionMode {
  const boxed = sandbox === "read-only" || sandbox === "strict";
  if (mode === "plan") return "plan";
  if (boxed) return "dontAsk";
  // Computer off: Always still asks, and the permission handler denies the four GUI launchers.
  if (mode === "always-approve" && computer !== "off") return "bypassPermissions";
  if (mode === "accept-edits") return "acceptEdits";
  return "default";
}

export function mergeMcpServers(user: McpServerConfig[] | undefined, extra: GrokMcpServer | null): GrokMcpServer[] {
  const servers: GrokMcpServer[] = [];
  for (const item of user ?? []) {
    // ACP clients own their MCP process and cannot enforce a per-tool subset.
    // Refuse restricted rows here as well as in the renderer so a missed send
    // path or forged IPC payload cannot silently widen access.
    if (item.enabled === false || item.includeTools !== undefined) continue;
    const name = item.name?.trim();
    const command = item.command?.trim();
    if (!name || !command) continue;
    servers.push({
      type: "stdio",
      name,
      command,
      args: Array.isArray(item.args) ? item.args.map(String) : [],
      // ACP requires the env array even when a server has no variables.
      // Cursor rejects an omitted env as "Internal error" during session/new.
      env: toAcpMcpEnv(item.env) ?? [],
    });
  }
  if (extra) {
    const filtered = servers.filter((item) => item.name !== extra.name);
    filtered.push(extra);
    return filtered;
  }
  return servers;
}

export function buildGrokLaunchSpec(input: GrokLaunchInput): GrokLaunchSpec {
  const model = resolveGrokModel(input.model);
  const effort = resolveGrokEffort(input.effort);
  const sandbox = resolveGrokSandbox(input.sandbox);
  const permissionMode = resolveGrokPermissionMode(input.mode, sandbox, input.computer);
  const alwaysApprove =
    input.mode === "always-approve" && sandbox !== "read-only" && sandbox !== "strict" && input.computer !== "off";
  // `--sandbox` and `--permission-mode` are top-level `grok` flags.
  // Current grok agent rejects them after `agent` (`unexpected argument '--sandbox'`).
  // Always pass both so ~/.grok/config.toml and GROK_SANDBOX cannot override This chat.
  const argv: string[] = ["--sandbox", sandbox, "--permission-mode", permissionMode];
  if (permissionMode === "acceptEdits") argv.push("--allow", "Edit", "--allow", "Write");
  argv.push("agent", "--no-leader");
  if (alwaysApprove) argv.push("--always-approve");
  argv.push("--model", model, "--reasoning-effort", effort, "stdio");

  const meta: GrokSessionMeta = { rules: sessionRulesFor(input.role, "grok"), goalMode: true };
  if (alwaysApprove) meta.yoloMode = true;
  else if (input.mode === "plan") meta.planMode = true;
  // Grok's ~/.grok/config.toml often holds `[mcp_servers.workhorse]` from Link
  // (`enabled = false`, `WORKHORSE_MCP_PROFILE=external-runtime`), which causes
  // Grok CLI to drop an ACP server also named "workhorse". Using `workhorse_desk`
  // avoids that collision while matching `MCPTool(workhorse_*)` allowlists.
  const builtIn = workhorseMcpServer(input.sessionId, { name: "workhorse_desk" });
  const mcpServers = mergeMcpServers(input.mcpServers, builtIn);
  const contextWindow =
    typeof input.contextWindow === "number" && Number.isFinite(input.contextWindow) && input.contextWindow > 0
      ? Math.round(input.contextWindow)
      : undefined;

  return {
    command: "grok",
    argv,
    cwd: input.cwd,
    model,
    effort,
    ...(typeof input.fastMode === "boolean" ? { fastMode: input.fastMode } : {}),
    ...(input.agentName !== undefined ? { agentName: input.agentName } : {}),
    ...(contextWindow ? { contextWindow } : {}),
    alwaysApprove,
    sandbox,
    initializeParams: {
      protocolVersion: 1,
      clientInfo: {
        name: "go7-workhorse",
        title: "Workhorse",
        version: APP_VERSION,
      },
      clientCapabilities: { ...WORKHORSE_CLIENT_CAPABILITIES },
    },
    sessionParams: {
      cwd: input.cwd,
      mcpServers,
      ...(Object.keys(meta).length > 0 ? { _meta: meta } : {}),
    },
    ...(input.suppressCursorMcpImport ? { suppressCursorMcpImport: true } : {}),
  };
}

export function grokSpawnArgs(spec: GrokLaunchSpec): { command: string; args: string[]; cwd: string } {
  return { command: spec.command, args: spec.argv, cwd: spec.cwd };
}

import type { EffortLevel, McpServerConfig, PermissionMode, SandboxProfile } from "../src/lib/types";
import { APP_VERSION } from "../src/lib/app-info";
import { launchedComputer, type ComputerSeat } from "../src/lib/computer-seat";
import {
  WORKHORSE_CLIENT_CAPABILITIES,
  mergeMcpServers,
  workhorseMcpServer,
  type GrokLaunchSpec,
} from "./grok-launch";
import { sessionRulesFor, type DeskRole } from "../src/lib/workhorse-rules";
import { cursorUsageLane } from "../src/lib/cursor-lane";
import { cursorSlugForEffort } from "../src/lib/cursor-catalog";
import { findChoice, findChoiceOnProvider, normalizeModelId } from "../src/lib/models";
import {
  isCursorAppCommand,
  isGrokCommand,
  resolveCursorBinary,
  resolveCursorPrefixArgs,
  type CursorLoginDetectInput,
} from "./cursor-login";
import { withDeskToolEnv, withoutWorkhorsePrivateEnv } from "./desk-path";

export type CursorLaunchInput = {
  sessionId?: string;
  model: string;
  effort: EffortLevel | string | null;
  cwd: string;
  mode: PermissionMode;
  sandbox?: SandboxProfile;
  computer?: ComputerSeat;
  mcpServers?: McpServerConfig[];
  detect?: CursorLoginDetectInput;
  /** Which rules the CLI is launched with. A worker gets worker rules. */
  role?: DeskRole;
  /** Prefer a Cursor `-fast` launch slug when the family lists one. */
  fastMode?: boolean;
};

const DEFAULT_MODEL = "composer-2.5";

export function resolveCursorModel(
  model: string | null | undefined,
  effort?: EffortLevel | string | null,
  options?: { fast?: boolean },
): string {
  const trimmed = model?.trim() || DEFAULT_MODEL;
  const normalized = normalizeModelId("cursor", trimmed);
  const onCursor = findChoiceOnProvider("cursor", normalized) ?? findChoiceOnProvider("cursor", trimmed);
  const global = onCursor ? null : findChoice(trimmed);
  const hosted =
    global &&
    global.provider !== "custom" &&
    global.provider !== "grok" &&
    (global.provider === "cursor" || cursorUsageLane(global.model) === "other-models");
  const id = onCursor?.model ?? (hosted ? global!.model : null) ?? normalized;
  return cursorSlugForEffort(id, effort ?? null, { fast: options?.fast === true });
}

export function resolveCursorEffort(effort: EffortLevel | string | null | undefined): string {
  if (effort === "extra") return "xhigh";
  if (
    effort === "low" ||
    effort === "medium" ||
    effort === "high" ||
    effort === "xhigh" ||
    effort === "max" ||
    effort === "ultra"
  ) {
    return effort;
  }
  if (typeof effort === "string" && effort.trim()) return effort.trim();
  return "medium";
}

export function resolveCursorPermissionMode(
  mode: PermissionMode,
  sandbox: SandboxProfile = "off",
  computer?: ComputerSeat | null,
): "ask" | "agent" | "plan" {
  if (mode === "plan") return "plan";
  if (mode === "always-approve") {
    if (sandbox === "off" && computer !== undefined && launchedComputer(computer) !== "on") return "ask";
    return "agent";
  }
  if (mode === "accept-edits") return "agent";
  return "ask";
}

export function buildCursorLaunchSpec(input: CursorLaunchInput): GrokLaunchSpec {
  // The binary, and nothing about the login. `detectCursorLogin` also runs
  // `cursor-agent about` to ask whether the person is signed in, and this spec
  // is built for every Cursor prompt — twice for a new runtime — so each one
  // froze the desk's main process for as long as that command took, up to 8s.
  const binary = resolveCursorBinary(input.detect);
  let command = binary ?? "";
  if (command && (isCursorAppCommand(command) || isGrokCommand(command))) command = "";
  const prefixArgs = command ? resolveCursorPrefixArgs(input.detect, command) : [];
  const effort = resolveCursorEffort(input.effort);
  const model = resolveCursorModel(input.model, effort, { fast: input.fastMode === true });
  const permissionMode = resolveCursorPermissionMode(input.mode, input.sandbox ?? "off", input.computer ?? "off");
  const argv = [...prefixArgs, "--model", model, "acp"];
  const builtIn = workhorseMcpServer(input.sessionId);
  const mcpServers = mergeMcpServers(input.mcpServers, builtIn);
  const env: Record<string, string> = {};
  const key = (input.detect?.env ?? process.env).CURSOR_API_KEY?.trim();
  const token = (input.detect?.env ?? process.env).CURSOR_AUTH_TOKEN?.trim();
  if (key) env.CURSOR_API_KEY = key;
  if (token) env.CURSOR_AUTH_TOKEN = token;
  return {
    agentLabel: "Cursor",
    command,
    argv,
    cwd: input.cwd,
    model,
    effort,
    alwaysApprove: input.mode === "always-approve" && permissionMode === "agent",
    sandbox: input.sandbox ?? "off",
    initializeParams: {
      protocolVersion: 1,
      clientInfo: { name: "go7-workhorse", title: "Workhorse", version: APP_VERSION },
      clientCapabilities: { ...WORKHORSE_CLIENT_CAPABILITIES },
    },
    sessionParams: {
      cwd: input.cwd,
      mcpServers,
      _meta: {
        rules: sessionRulesFor(input.role, "cursor"),
        model,
        effort,
        permissionMode,
      } as GrokLaunchSpec["sessionParams"]["_meta"] & { model: string; effort: string; permissionMode: string },
    },
    ...(Object.keys(env).length > 0 ? { env } : {}),
  } as GrokLaunchSpec & { env?: Record<string, string> };
}

export function cursorSpawnArgs(spec: GrokLaunchSpec & { env?: Record<string, string> }): {
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
} {
  return {
    command: spec.command,
    args: spec.argv,
    cwd: spec.cwd,
    // Same desk environment the other three vendors get. Without it a
    // Finder-launched app hands Cursor a bare PATH, so its tools cannot find
    // git, node, ripgrep or a command-named MCP server.
    env: withDeskToolEnv({ ...withoutWorkhorsePrivateEnv(process.env), ...(spec as { env?: Record<string, string> }).env }),
  };
}

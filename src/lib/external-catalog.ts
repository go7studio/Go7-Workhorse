import { isAgentRuntimeId, type AgentRuntimeId } from "./agent-runtime";
import type { ExternalAgentRef } from "./types";

export type DetectIo = {
  existsSync: (path: string) => boolean;
  execFile?: (file: string, args: string[]) => { status: number; stdout: string; stderr: string };
};

export type DetectIoAsync = {
  existsSync: (path: string) => boolean;
  execFile?: (file: string, args: string[]) => Promise<{ status: number; stdout: string; stderr: string }>;
};

export type AgentRuntimeStatus = {
  runtimeId: AgentRuntimeId;
  binaryPresent: boolean;
  configPresent: boolean;
  version?: string;
  authenticated: boolean;
  reachable: boolean;
  binaryPath?: string;
  configPath?: string;
};

export type ExternalAgent = ExternalAgentRef & {
  name: string;
  workspace?: string;
};

export type CatalogPaths = {
  home: string;
  pathEnv?: string;
  platform: "darwin" | "win32" | "linux";
  env?: Record<string, string | undefined>;
};

function joinHome(home: string, ...parts: string[]): string {
  const slash = home.includes("\\") || /^[A-Za-z]:/.test(home) ? "\\" : "/";
  const trimmed = home.replace(/[\\/]+$/, "");
  return [trimmed, ...parts].join(slash);
}

export function openClawConfigPath(input: Pick<CatalogPaths, "home" | "platform">): string {
  return joinHome(input.home, ".openclaw", "openclaw.json");
}

export function hermesConfigPath(input: Pick<CatalogPaths, "home" | "platform">): string {
  return joinHome(input.home, ".hermes", "config.yaml");
}

function pathEntries(pathEnv: string | undefined, platform: CatalogPaths["platform"]): string[] {
  if (!pathEnv) return [];
  return pathEnv.split(platform === "win32" ? ";" : ":").filter(Boolean);
}

function binaryCandidates(runtimeId: AgentRuntimeId, input: CatalogPaths): string[] {
  const names = runtimeId === "openclaw" ? ["openclaw", "openclaw.exe"] : ["hermes", "hermes.exe"];
  const dirs = pathEntries(input.pathEnv, input.platform);
  const extra =
    input.platform === "win32"
      ? [joinHome(input.home, "AppData", "Local", runtimeId), joinHome(input.home, runtimeId)]
      : [joinHome(input.home, ".local", "bin"), "/usr/local/bin"];
  const hits: string[] = [];
  for (const dir of [...dirs, ...extra]) {
    for (const name of names) {
      hits.push(dir.endsWith("\\") || dir.endsWith("/") ? `${dir}${name}` : `${dir}${dir.includes("\\") ? "\\" : "/"}${name}`);
    }
  }
  return hits;
}

function readFlag(io: DetectIo, file: string, args: string[]): { ok: boolean; text: string } {
  if (!io.execFile) return { ok: false, text: "" };
  try {
    const result = io.execFile(file, args);
    return { ok: result.status === 0, text: `${result.stdout ?? ""}${result.stderr ?? ""}`.trim() };
  } catch {
    return { ok: false, text: "" };
  }
}

async function readFlagAsync(io: DetectIoAsync, file: string, args: string[]): Promise<{ ok: boolean; text: string }> {
  if (!io.execFile) return { ok: false, text: "" };
  try {
    const result = await io.execFile(file, args);
    return { ok: result.status === 0, text: `${result.stdout ?? ""}${result.stderr ?? ""}`.trim() };
  } catch {
    return { ok: false, text: "" };
  }
}

function findRuntimePaths(runtimeId: AgentRuntimeId, paths: CatalogPaths, existsSync: (path: string) => boolean) {
  const configPath = runtimeId === "openclaw" ? openClawConfigPath(paths) : hermesConfigPath(paths);
  const configPresent = existsSync(configPath);
  let binaryPath: string | undefined;
  for (const candidate of binaryCandidates(runtimeId, paths)) {
    if (existsSync(candidate)) {
      binaryPath = candidate;
      break;
    }
  }
  return { configPath, configPresent, binaryPath };
}

function finalizeRuntimeStatus(
  runtimeId: AgentRuntimeId,
  found: { configPath: string; configPresent: boolean; binaryPath?: string },
  versionHit: { ok: boolean; text: string },
  statusHit: { ok: boolean; text: string },
): AgentRuntimeStatus {
  const version = versionHit.text.match(/\d+\.\d+(?:\.\d+)?/)?.[0];
  const reachable = Boolean(found.binaryPath && statusHit.ok);
  const authenticated = Boolean(found.binaryPath && statusHit.ok && !/unauth|login required|not logged/i.test(statusHit.text));
  return {
    runtimeId,
    binaryPresent: Boolean(found.binaryPath),
    configPresent: found.configPresent,
    authenticated,
    reachable,
    ...(version ? { version } : {}),
    ...(found.binaryPath ? { binaryPath: found.binaryPath } : {}),
    ...(found.configPresent ? { configPath: found.configPath } : {}),
  };
}

export function detectAgentRuntime(runtimeId: AgentRuntimeId, paths: CatalogPaths, io: DetectIo): AgentRuntimeStatus {
  const found = findRuntimePaths(runtimeId, paths, io.existsSync);
  if (!found.binaryPath) return finalizeRuntimeStatus(runtimeId, found, { ok: false, text: "" }, { ok: false, text: "" });
  const versionHit = readFlag(io, found.binaryPath, ["--version"]);
  const statusArgs = runtimeId === "openclaw" ? ["status", "--json"] : ["status"];
  const statusHit = readFlag(io, found.binaryPath, statusArgs);
  return finalizeRuntimeStatus(runtimeId, found, versionHit, statusHit);
}

export async function detectAgentRuntimeAsync(
  runtimeId: AgentRuntimeId,
  paths: CatalogPaths,
  io: DetectIoAsync,
): Promise<AgentRuntimeStatus> {
  const found = findRuntimePaths(runtimeId, paths, io.existsSync);
  if (!found.binaryPath) return finalizeRuntimeStatus(runtimeId, found, { ok: false, text: "" }, { ok: false, text: "" });
  const statusArgs = runtimeId === "openclaw" ? ["status", "--json"] : ["status"];
  const [versionHit, statusHit] = await Promise.all([
    readFlagAsync(io, found.binaryPath, ["--version"]),
    readFlagAsync(io, found.binaryPath, statusArgs),
  ]);
  return finalizeRuntimeStatus(runtimeId, found, versionHit, statusHit);
}

export function detectAllRuntimes(paths: CatalogPaths, io: DetectIo): AgentRuntimeStatus[] {
  return (["openclaw", "hermes"] as const).map((id) => detectAgentRuntime(id, paths, io));
}

export function detectAllRuntimesAsync(paths: CatalogPaths, io: DetectIoAsync): Promise<AgentRuntimeStatus[]> {
  return Promise.all((["openclaw", "hermes"] as const).map((id) => detectAgentRuntimeAsync(id, paths, io)));
}

export function defaultCatalogAgents(status: AgentRuntimeStatus): ExternalAgent[] {
  if (!status.binaryPresent && !status.configPresent) return [];
  if (status.runtimeId === "openclaw") {
    return [{ runtimeId: "openclaw", agentId: "main", name: "openclaw/main" }];
  }
  return [{ runtimeId: "hermes", agentId: "default", name: "hermes/default" }];
}

export function catalogFromStatuses(statuses: AgentRuntimeStatus[]): ExternalAgent[] {
  return statuses.flatMap(defaultCatalogAgents);
}

export type PublicExternalAgent = {
  id: string;
  name: string;
  runtime: AgentRuntimeId;
  reachable: boolean;
  authenticated: boolean;
  asOf: string;
};

/** Discovery for harness MCP. Catalog only — never task history or workspace paths. */
export function projectExternalAgentCatalog(input: {
  agents: ExternalAgent[];
  runtimes?: AgentRuntimeStatus[];
  now?: number;
}): { asOf: string; agents: PublicExternalAgent[] } {
  const asOf = new Date(input.now ?? Date.now()).toISOString();
  const byRuntime = new Map((input.runtimes ?? []).map((item) => [item.runtimeId, item]));
  const agents: PublicExternalAgent[] = [];
  for (const agent of input.agents) {
    if (!isAgentRuntimeId(agent.runtimeId) || !agent.agentId.trim()) continue;
    const runtime = byRuntime.get(agent.runtimeId);
    agents.push({
      id: `${agent.runtimeId}/${agent.agentId}`,
      name: agent.name || `${agent.runtimeId}/${agent.agentId}`,
      runtime: agent.runtimeId,
      reachable: Boolean(runtime?.reachable),
      authenticated: Boolean(runtime?.authenticated),
      asOf,
    });
  }
  return { asOf, agents };
}

export function parseCatalogAgents(runtimeId: AgentRuntimeId, raw: unknown): ExternalAgent[] {
  if (!isAgentRuntimeId(runtimeId)) return [];
  if (!Array.isArray(raw)) return [];
  const agents: ExternalAgent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as { id?: unknown; name?: unknown; agent?: unknown; profile?: unknown; workspace?: unknown };
    const agentId = [record.id, record.agent, record.profile, record.name].find(
      (value): value is string => typeof value === "string" && value.trim().length > 0,
    );
    if (!agentId) continue;
    const id = agentId.includes("/") ? agentId.slice(agentId.indexOf("/") + 1) : agentId;
    agents.push({
      runtimeId,
      agentId: id.trim(),
      name: `${runtimeId}/${id.trim()}`,
      ...(typeof record.workspace === "string" && record.workspace.trim() ? { workspace: record.workspace.trim() } : {}),
    });
  }
  return agents;
}

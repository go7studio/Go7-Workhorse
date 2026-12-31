import type { AppState, Session, SessionEnvironment } from "./types";
import { primaryFolder } from "./project";

export type SessionEnvironmentKind = SessionEnvironment["kind"];

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function normalizeSessionEnvironment(raw: unknown): SessionEnvironment {
  if (!raw || typeof raw !== "object") return { kind: "local" };
  const record = raw as Partial<SessionEnvironment> & Record<string, unknown>;
  if (record.kind === "worktree") {
    const path = clean(record.path);
    const gitRoot = clean(record.gitRoot);
    if (path && gitRoot) {
      const head = clean(record.head);
      return { kind: "worktree", path, gitRoot, ...(head ? { head } : {}) };
    }
  }
  if (record.kind === "cloud") {
    const environmentId = clean(record.environmentId);
    if (environmentId) {
      const cwd = clean(record.cwd);
      return { kind: "cloud", environmentId, ...(cwd ? { cwd } : {}) };
    }
  }
  return { kind: "local" };
}

export function sessionEnvironmentKind(environment: SessionEnvironment | undefined): SessionEnvironmentKind {
  return normalizeSessionEnvironment(environment).kind;
}

export function sessionExecutionCwd(environment: SessionEnvironment | undefined, localCwd: string): string {
  const normalized = normalizeSessionEnvironment(environment);
  if (normalized.kind === "worktree") return normalized.path;
  if (normalized.kind === "cloud" && normalized.cwd) return normalized.cwd;
  return clean(localCwd);
}

/** The filesystem call can outlast the chat that requested it. Keep the
 * original runtime until the same idle turn still owns the same folder. */
export function applyEnvironmentChange(
  state: AppState, requested: Session, root: string, next: SessionEnvironment,
  folderExists: (path: string) => boolean,
): AppState {
  if (state.activeSessionId !== requested.id) return state;
  const live = state.sessions.find(item => item.id === requested.id);
  if (!live || live.status !== "idle" || live.projectId !== requested.projectId ||
      live.environment !== requested.environment || live.messages !== requested.messages ||
      live.vendorSessionId !== requested.vendorSessionId || live.vendorProvider !== requested.vendorProvider ||
      live.provider !== requested.provider || live.model !== requested.model ||
      sessionEnvironmentKind(live.environment) === next.kind) return state;
  if (next.kind === "worktree") {
    const project = state.projects.find(item => item.id === live.projectId);
    if (!root || primaryFolder(project, folderExists)?.path !== root) return state;
  }
  const changed = { ...live, environment: next, vendorSessionId: undefined, vendorProvider: undefined, permissionGrants: undefined };
  return { ...state, sessions: state.sessions.map(item => item === live ? changed : item) };
}

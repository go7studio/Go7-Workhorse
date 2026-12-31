import type { AppState, Session } from "./types";

/** A delayed folder result belongs to a particular launch, not just a chat. */
export function ownsWorkerStart(session: Session | undefined, runId: string): session is Session {
  return session?.agentRun?.runId === runId && session.agentRun.status === "running";
}

export function refuseWorkerStart(
  state: AppState, id: string, runId: string, status: "interrupted" | "failed",
  error: string, finishedAt: number,
): AppState {
  const child = state.sessions.find(item => item.id === id);
  if (!ownsWorkerStart(child, runId)) return state;
  return {
    ...state,
    sessions: state.sessions.map(item => {
      if (item === child && item.agentRun) {
        return { ...item, agentRun: { ...item.agentRun, status, finishedAt, error } };
      }
      if (item.id !== child.parentId || !item.lineup) return item;
      return {
        ...item,
        lineup: {
          ...item.lineup,
          rows: item.lineup.rows.map(row => row.childId === id ? { ...row, status, finishedAt, error } : row),
        },
      };
    }),
  };
}

export function prepareWorkerStart(
  runId: string,
  read: () => Session | undefined,
  stopped: () => boolean,
  fail: (error: string) => void,
) {
  const row = read();
  const expected = row && { projectId: row.projectId, environment: row.environment,
    provider: row.provider, model: row.model, customBotId: row.customBotId, vendorSessionId: row.vendorSessionId };
  let settled = false;
  const current = () => {
    const live = read();
    return !stopped() && ownsWorkerStart(live, runId) ? live : undefined;
  };
  const reject = (error: string) => {
    if (settled || !current()) return;
    settled = true;
    fail(error);
  };
  const start = (send: () => unknown): boolean => {
    const live = current();
    if (settled || !live || !expected) return false;
    if (live.status !== "idle" || live.projectId !== expected.projectId ||
        live.environment !== expected.environment || live.provider !== expected.provider ||
        live.model !== expected.model || live.customBotId !== expected.customBotId ||
        live.vendorSessionId !== expected.vendorSessionId) {
      reject("Worker settings changed while preparing the folder. Try again.");
      return false;
    }
    try {
      if (send() !== false) { settled = true; return true; }
    } catch {
      // Do not expose provider or filesystem details from an exception.
    }
    reject("The worker could not start. Check the connection, permissions and folder, then retry.");
    return false;
  };
  return { start, reject };
}

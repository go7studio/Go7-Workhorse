import { missionTitle } from "./lineup";
import type { AppState, Session } from "./types";

export type ChatSearchResult = {
  sessionId: string;
  messageId?: string;
  title: string;
  project: string;
  provider: string;
  snippet: string;
  at: number;
};

/** Same words the sidebar row shows: a Link wave's name, else the stored title. */
export function searchDisplayTitle(session: Pick<Session, "title" | "lineup">): string {
  return missionTitle(session.lineup) ?? session.title;
}

const clip = (text: string, query: string, limit = 140) => {
  const clean = text.replace(/\s+/g, " ").trim();
  const at = clean.toLowerCase().indexOf(query.toLowerCase());
  const start = Math.max(0, at < 0 ? 0 : at - 45);
  const value = clean.slice(start, start + limit);
  return `${start > 0 ? "..." : ""}${value}${start + limit < clean.length ? "..." : ""}`;
};

export function searchChats(
  sessions: Session[],
  projects: AppState["projects"],
  query: string,
  limit = 30,
): ChatSearchResult[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const names = new Map(projects.map((project) => [project.id, project.name]));
  // Only format snippets that can be shown. Keep a bounded, stable shortlist:
  // an older row cannot displace an equal timestamp already in the list.
  const take = Math.max(1, Math.floor(limit) || 1);
  const rows: ChatSearchResult[] = [];
  const latest = (a: ChatSearchResult, b: ChatSearchResult) => b.at - a.at;
  let cutoff = -Infinity;
  const keep = (row: ChatSearchResult) => {
    rows.push(row);
    if (rows.length < 2 * take) return;
    rows.sort(latest);
    rows.length = take;
    cutoff = rows[take - 1].at;
  };
  for (const session of sessions) {
    if (session.hidden || session.linkBridge) continue;
    const project = session.projectId ? names.get(session.projectId) ?? "" : "Loose chats";
    const title = searchDisplayTitle(session);
    const header = `${title} ${session.title} ${project} ${session.provider} ${session.model}`;
    if (header.toLowerCase().includes(needle)) {
      let at = 0;
      for (const message of session.messages) at = Math.max(at, message.createdAt);
      if (at > cutoff) keep({
        sessionId: session.id,
        title,
        project,
        provider: session.provider,
        snippet: header,
        at,
      });
    }
    for (const message of session.messages) {
      if (message.createdAt <= cutoff || !message.text.toLowerCase().includes(needle)) continue;
      keep({
        sessionId: session.id,
        messageId: message.id,
        title,
        project,
        provider: message.provider ?? session.provider,
        snippet: message.text,
        at: message.createdAt,
      });
    }
  }
  return rows.sort(latest).slice(0, take).map(row => ({ ...row, snippet: clip(row.snippet, needle) }));
}

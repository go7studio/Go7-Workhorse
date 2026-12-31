import { missionTitle } from "./lineup";
import type { AppState, Session } from "./types";

import { matches, type ChatSearchResult, type SearchHeader } from "./search-core";
export type { ChatSearchResult } from "./search-core";

/** Same words the sidebar row shows: a Link wave's name, else the stored title. */
export function searchDisplayTitle(session: Pick<Session, "title" | "lineup">): string {
  return missionTitle(session.lineup) ?? session.title;
}

export function* visibleHeaders(sessions: Session[], projects: AppState["projects"]) {
  const names = new Map(projects.map((project) => [project.id, project.name]));
  for (const session of sessions) {
    if (session.hidden || session.linkBridge) continue;
    const project = session.projectId ? names.get(session.projectId) ?? "" : "Loose chats";
    const title = searchDisplayTitle(session);
    const header = `${title} ${session.title} ${project} ${session.provider} ${session.model}`;
    const meta: SearchHeader = { id: session.id, project, title, header, provider: session.provider };
    yield { meta, messages: session.messages };
  }
}

export function searchChats(
  sessions: Session[],
  projects: AppState["projects"],
  query: string,
  limit = 30,
): ChatSearchResult[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const entries = Array.from(visibleHeaders(sessions, projects));
  const messages = new Map(entries.map(({ meta, messages }) => [meta.id, messages]));
  const queryRows = matches(entries.map(row => row.meta), id => messages.get(id)!, needle, limit);
  for (;;) {
    const step = queryRows.next();
    if (step.done) return step.value;
  }
}

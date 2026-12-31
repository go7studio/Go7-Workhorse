import { crewActivityLine, crewTurnInFlight } from "./crew-live";
import { currentMissionRows, missionState } from "./lineup";
import type { DeskLineup, Session } from "./types";

export function crewWorkers(sessions: Session[], parentId: string): Session[] {
  return sessions.filter((session) => session.parentId === parentId && !session.archivedAt);
}

export function crewIsLive(session: Session): boolean {
  return crewTurnInFlight(session);
}

export function crewActivity(session: Session): string {
  return crewActivityLine(session);
}

/** Only the current wave belongs in the mission fraction. Crew history includes older passes. */
export function missionProgress(lineup: DeskLineup | undefined, workers: Session[]) {
  const pass = lineup?.mission;
  if (!lineup || !pass) return;
  const rows = currentMissionRows(lineup);
  const state = missionState(lineup, workers);
  if (!state) return;
  const phase = pass.phase[0].toUpperCase() + pass.phase.slice(1);
  const title = "Mission · " + phase + " · Pass " + pass.iteration + " of " + pass.maxIterations;
  const detail = state.done + " of " + rows.length + " complete" +
    (state.word === "Needs you" ? " · Needs you" : state.live ? " · " + state.live + " active" : state.word ? " · " + state.word : "");
  return { title, detail, state, total: rows.length };
}

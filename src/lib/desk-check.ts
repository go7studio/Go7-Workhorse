import { useEffect } from "react";
import type { ChatMessage } from "./types";

/** Dev checks call the mounted actions. No pointer, synthesized key events,
 * arbitrary script, arbitrary file access or retrieval of result text. */
type Command = "history-draft" | "history-select" | "history-clear" | "history-search" | "history-open" | "history-home" | "history-latest" | "setup-show" | "setup-hide" | "usage-detail" | "usage-overview";
type Action = (command: Command) => boolean;
const mounted = new Set<Action>();

export function useDeskCheck(action: Action) {
  useEffect(() => {
    if (typeof window === "undefined" || !window.workhorse?.development) return;
    mounted.add(action);
    return () => { mounted.delete(action); };
  }, [action]);
}

export function runDeskCheck(command: string) {
  for (const action of mounted) if (action(command as Command)) return true;
  return false;
}

export const LOOKUP = "Desk history marker 4731";
export function readingFixture(start: number): ChatMessage[] {
  const rows: ChatMessage[] = [];
  for (let i = 1; i <= 120; i++) {
    rows.push({ id: "question-" + i, role: "user", text: "Reading check " + i, createdAt: start + i * 4 });
    if (i === 26) rows.push({
      id: "step-26", role: "assistant", kind: "thought", text: LOOKUP,
      createdAt: start + i * 4 + 1,
    });
    rows.push({
      id: "reply-" + i, role: "assistant", createdAt: start + i * 4 + 2,
      text: "Sample " + i + "\n\nThis is a local reading fixture. The line numbers help check where the page returns after a search or a chat switch.",
    });
  }
  return rows;
}

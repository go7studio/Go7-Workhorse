import type { Session, UsageDraft } from "./types";
import { usageHasBilledTokens } from "./usage";

type Closed = {
  id: string;
  assistantId: string;
  provider: Session["provider"];
  model: string;
  customBotId?: string;
  projectId?: string;
  runId?: string;
  billed: boolean;
};

/** Remember just the last closed turn in each chat. A final bill can follow
 * done. Never put that bill into the next prompt's pending list. */
export class ClosedTurns {
  private readonly rows = new Map<string, Closed>();

  close(session: Pick<Session, "id" | "provider" | "model" | "customBotId" | "projectId" | "agentRun"> | undefined,
    assistantId: string | undefined, settled: UsageDraft | undefined) {
    if (!session || !assistantId) return;
    const previous = this.read(session.id, assistantId);
    if (previous) return previous;
    const row: Closed = {
      id: "use_turn_" + assistantId, assistantId, provider: session.provider, model: session.model,
      customBotId: session.customBotId, projectId: session.projectId ?? undefined,
      runId: session.agentRun?.runId,
      billed: !!settled && settled.source !== "estimate" && usageHasBilledTokens(settled),
    };
    this.rows.delete(session.id);
    this.rows.set(session.id, row);
    if (this.rows.size > 512) this.rows.delete(this.rows.keys().next().value!);
    return row;
  }

  read(id: string, assistantId: string | undefined) {
    const row = this.rows.get(id);
    return row && row.assistantId === assistantId ? row : undefined;
  }

  lateBill(row: Closed, draft: UsageDraft): UsageDraft | undefined {
    if (row.billed || draft.source === "estimate" || draft.source === "gauge" ||
        draft.source === "subagent" || !usageHasBilledTokens(draft)) return;
    row.billed = true;
    return { ...draft, provider: row.provider, model: draft.model || row.model,
      projectId: row.projectId, customBotId: row.customBotId, contextUsed: undefined };
  }
}

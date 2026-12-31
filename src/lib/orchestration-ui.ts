import { crewTurnInFlight } from "./crew-live";
import { customBotEnabled, customBotModels } from "./custom-bots";
import { isGrokBotModel, isGrokBotName, isGrokBotUrl } from "./custom-http-identity";
import { collapseToolText, splitToolLine } from "./grok-events";
import { defaultModel } from "./models";
import { providerById } from "./providers";
import { vendorLabel } from "./settings";
import type { ChatMessage, CustomBot, ProviderId, Session, Settings } from "./types";
import { leftoverPercentForKey, type WatchPlans } from "./watch";

function titleCaseWord(word: string): string {
  const trimmed = word.trim();
  if (!trimmed) return "";
  return trimmed[0]!.toUpperCase() + trimmed.slice(1).toLowerCase();
}

/**
 * Turn structured worker report fields (`STATUS:`, `CHANGED_FILES:`,
 * `CHECKS_RUN:`, `REMAINING:`) into a readable single-line summary while
 * leaving ordinary prose untouched.
 */
export function formatWorkerSummary(text: string): string {
  const raw = String(text ?? "").trim();
  if (!raw) return "";
  const isStructured = /^(?:STATUS|CHANGED_FILES|CHECKS_RUN|REMAINING)\s*:/im.test(raw);
  if (!isStructured) {
    return raw.replace(/\s+/g, " ").slice(0, 180);
  }
  const fields = new Map<string, string>();
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^\s*(STATUS|CHANGED_FILES|CHECKS_RUN|REMAINING)\s*:\s*(.+?)\s*$/i);
    if (match) {
      fields.set(match[1]!.toUpperCase(), match[2]!);
    }
  }
  const parts: string[] = [];
  const status = fields.get("STATUS");
  if (status) parts.push(titleCaseWord(status));
  const changed = fields.get("CHANGED_FILES");
  if (changed && !/^none$/i.test(changed)) {
    const count = changed
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean).length;
    parts.push(count === 1 ? "1 file changed" : `${count} files changed`);
  } else if (changed && /^none$/i.test(changed)) {
    parts.push("no files changed");
  }
  const checks = fields.get("CHECKS_RUN");
  if (checks && !/^none$/i.test(checks)) {
    parts.push(checks.replace(/\s+/g, " ").trim());
  }
  const remaining = fields.get("REMAINING");
  if (remaining && !/^none$/i.test(remaining)) {
    parts.push(`Remaining: ${remaining.replace(/\s+/g, " ").trim()}`);
  }
  const summary = parts.join(" · ").replace(/\s+/g, " ").trim();
  return (summary || raw.replace(/\s+/g, " ")).slice(0, 180);
}

/** One-line failure reason for a failed worker (explicit error, last message, or "Failed"). */
export function workerFailureReason(
  session: Pick<Session, "agentRun" | "messages">,
): string {
  const explicit = session.agentRun?.error?.trim();
  if (explicit) return explicit.replace(/\s+/g, " ").slice(0, 140);
  const messages = session.messages ?? [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (!msg || msg.role === "user" || msg.kind === "subagent") continue;
    const text = msg.text?.trim();
    if (!text) continue;
    const firstLine = text.split(/\r?\n/).find((line) => line.trim().length > 0) ?? text;
    return firstLine.replace(/\s+/g, " ").trim().slice(0, 140);
  }
  return "Failed";
}

export type CrewTrayCounts = {
  total: number;
  active: number;
  working: number;
  needsYou: number;
  failed: number;
  done: number;
};

export function crewTrayCounts(workers: Array<Pick<Session, "status" | "agentRun" | "messages">>): CrewTrayCounts {
  let active = 0;
  let working = 0;
  let needsYou = 0;
  let failed = 0;
  let done = 0;
  for (const worker of workers) {
    const isLive = crewTurnInFlight(worker);
    if (isLive) {
      active += 1;
      if (worker.status === "needs-input") needsYou += 1;
      else working += 1;
    } else if (worker.agentRun?.status === "failed") {
      failed += 1;
    } else if (!worker.agentRun || worker.agentRun.status === "completed") {
      done += 1;
    }
  }
  const total = workers.length;
  return { total, active, working, needsYou, failed, done };
}

export function crewTraySummaryText(counts: CrewTrayCounts): { title: string; detail: string } {
  if (counts.active > 0) {
    return {
      title: counts.working > 0 ? `Working ${counts.working}` : `Needs you ${counts.needsYou}`,
      detail: `${counts.total} total`,
    };
  }
  return {
    title: "Crew history",
    detail: counts.done === counts.total ? `${counts.total} finished · 0 active` : `${counts.done} of ${counts.total} finished · 0 active`,
  };
}

export function vendorLeftoverBadge(
  id: string,
  plans: WatchPlans,
  settings: { customBots: CustomBot[] },
): string {
  if (id === "cursor") {
    const c1 = leftoverPercentForKey("cursor:cursor-models", plans, settings);
    const c2 = leftoverPercentForKey("cursor:other-models", plans, settings);
    const has1 = typeof c1 === "number" && Number.isFinite(c1);
    const has2 = typeof c2 === "number" && Number.isFinite(c2);
    if (has1 && has2) return `${Math.round(c1)}% · ${Math.round(c2)}%`;
    if (has1) return `${Math.round(c1)}%`;
    if (has2) return `${Math.round(c2)}%`;
    return "";
  }
  const pct = leftoverPercentForKey(id, plans, settings);
  return typeof pct === "number" && Number.isFinite(pct) ? `${Math.round(pct)}%` : "";
}

export function permissionCardSubject(
  child: Pick<Session, "title" | "workerName" | "hidden" | "agentRun"> | undefined,
  parent: Pick<Session, "title"> | undefined,
  providerLabel: string,
): { who: string; role: string; parentTitle: string; isSubagent: boolean } {
  if (child?.hidden || child?.agentRun) {
    const who = child.title?.trim() || child.workerName?.trim() || `${providerLabel} subagent`;
    const role = child.agentRun?.role === "auditor" ? "Auditor" : child.agentRun?.role === "helper" ? "Helper" : "";
    const parentTitle = parent?.title?.trim() ?? "";
    return { who, role, parentTitle, isSubagent: true };
  }
  return { who: providerLabel, role: "", parentTitle: "", isSubagent: false };
}

export function toolDetailPreview(
  tool: Pick<ChatMessage, "text" | "toolDetail" | "toolStatus">,
): string {
  const stored = tool.toolDetail?.trim();
  if (stored) return stored;
  const raw = splitToolLine(tool.text).detail.trim();
  if (!raw) return "";
  const collapsed = splitToolLine(collapseToolText(tool.text, tool.toolStatus)).detail.trim();
  if (raw !== collapsed || raw.length > 24) return raw;
  return "";
}

function workerActivityPriority(worker: Session): number {
  if (worker.status === "needs-input") return 0;
  if (crewTurnInFlight(worker)) return 1;
  if (worker.agentRun?.status === "failed") return 2;
  if (worker.agentRun?.status === "interrupted") return 3;
  return 4;
}

function sessionLastAt(worker: Pick<Session, "messages" | "agentRun">): number {
  const last = worker.messages.at(-1)?.createdAt;
  return typeof last === "number" ? last : worker.agentRun?.startedAt ?? 0;
}

export function sortActivityWorkers(workers: Session[]): Session[] {
  return [...workers].sort((a, b) => {
    const diff = workerActivityPriority(a) - workerActivityPriority(b);
    if (diff !== 0) return diff;
    return sessionLastAt(b) - sessionLastAt(a);
  });
}

const RETRYABLE_RUN_STATUSES = new Set(["failed", "timed-out", "cancelled", "budget-exceeded"]);

export function workerCanRetry(
  session: Pick<Session, "status" | "agentRun" | "messages"> | null | undefined,
): boolean {
  if (!session?.agentRun) return false;
  if (crewTurnInFlight(session)) return false;
  if (RETRYABLE_RUN_STATUSES.has(session.agentRun.status)) return true;
  return session.agentRun.verification?.status === "failed";
}

export function workerCanReassign(
  session: Pick<Session, "status" | "agentRun" | "messages"> | null | undefined,
): boolean {
  if (!session?.agentRun) return false;
  if (crewTurnInFlight(session)) return false;
  if (workerCanRetry(session)) return true;
  return session.agentRun.status === "interrupted";
}

export type ReassignCandidate = {
  key: string;
  provider: ProviderId;
  model: string;
  customBotId?: string;
  label: string;
  badge: string;
};

const REASSIGN_STOCK_VENDORS: ReadonlyArray<Exclude<ProviderId, "custom" | "gemini">> = [
  "grok",
  "codex",
  "claude",
  "cursor",
];

export function reassignCandidates(
  worker: Pick<Session, "provider" | "model" | "customBotId">,
  settings: Pick<Settings, "llms" | "customBots">,
  plans: WatchPlans,
): ReassignCandidate[] {
  const out: ReassignCandidate[] = [];
  for (const vendor of REASSIGN_STOCK_VENDORS) {
    const link = settings.llms[vendor];
    if (!link?.connected || link?.enabled === false) continue;
    const model = defaultModel(vendor).id;
    if (worker.provider === vendor && !worker.customBotId) continue;
    const label = vendorLabel(vendor, link) || providerById(vendor).name;
    out.push({
      key: `${vendor}:${model}`,
      provider: vendor,
      model,
      label,
      badge: vendorLeftoverBadge(vendor, plans, settings),
    });
  }
  for (const bot of settings.customBots) {
    if (!customBotEnabled(bot)) continue;
    if (isGrokBotUrl(bot.baseUrl) || isGrokBotModel(bot.model) || isGrokBotName(bot.name)) continue;
    const badge = vendorLeftoverBadge(`bot:${bot.id}`, plans, settings);
    const botLabel = bot.name.trim() || bot.model;
    for (const model of customBotModels(bot)) {
      if (isGrokBotModel(model)) continue;
      if (worker.provider === "custom" && worker.customBotId === bot.id && worker.model === model) continue;
      out.push({
        key: `custom:${bot.id}:${model}`,
        provider: "custom",
        model,
        customBotId: bot.id,
        label: model === bot.model ? botLabel : `${botLabel} · ${model}`,
        badge,
      });
    }
  }
  return out;
}

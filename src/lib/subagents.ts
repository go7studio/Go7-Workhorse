import { JUDGE_NOTE, judgeRunKey, normalizeJudgeFailure, normalizeJudgeVerdict, reportSaysFor, type ReportSays, type RunJudgeOutcome } from "./judge";
import { isExternalAgentAddress } from "./agent-runtime";
import { crewTurnInFlight } from "./crew-live";
import { customBotModels } from "./custom-bots";
import { isGrokBotModel, isGrokBotName, isGrokBotUrl } from "./custom-http-identity";
import { uid } from "./id";
import { cursorUsageLane } from "./cursor-lane";
import { canonicalCustomModelQuery, defaultModel, findChoice, findChoiceOnProvider, modelName, modelsFor, normalizeModelId, parseEffort, withEffort } from "./models";
import type { RoutingCandidate } from "./routing";
import { routingModelFamily, spawnModelFamilyKey } from "./routing";
import { findSession, type SessionSnapshot } from "./session-bridge";
import { sessionExecutionCwd } from "./session-environment";
import type {
  AgentRun,
  AgentRunEvent,
  AgentVerification,
  AgentVerificationStatus,
  BudgetPhase,
  CampaignPhase,
  ChatMessage,
  EffortLevel,
  ExecutionOwner,
  FileLease,
  MissionCaps,
  MissionIteration,
  ModelRoutingProfile,
  PermissionMode,
  ProviderId,
  RoutingDecision,
  Session,
  SessionEnvironment,
  UsageEvent,
  WorkerFinding,
  WorkerFindingSeverity,
  WorkerHandoff,
  WorkerSeed,
  SandboxProfile,
} from "./types";
import { isLocalEndpoint, isPrivateOrTailnetHost, sessionSpend } from "./usage";
import { beginAssignmentBudget } from "./worker-budget";
import { isTerminalRunStatus } from "./worker-settled";
import {
  looksLikeWorkerBrief,
  type DeskRole,
} from "./workhorse-rules";

export type { DeskRole };

export type SpawnRequest = {
  fromSessionId: string;
  prompt: string;
  description?: string;
  provider?: string;
  model?: string;
  customBotId?: string;
  chat?: string;
  effort?: string;
  timeoutSeconds?: number;
  tokenBudget?: number;
  isolation?: "worktree" | "shared";
  /** inherit (default) may reuse an idle worker. fresh starts cold with only a handoff. */
  seed?: WorkerSeed;
  handoff?: WorkerHandoff;
  folder?: string;
  wait?: boolean;
  route?: "auto" | "quick" | "balanced" | "deep";
  planStepId?: string;
  rationale?: string;
  skills?: string[];
  capabilities?: string[];
  tools?: string[];
  constraints?: string[];
  paths?: string[];
};

export type CustomBotHint = {
  id: string;
  name: string;
  model: string;
  models?: string[];
  baseUrl?: string;
  routingProfile?: Pick<ModelRoutingProfile, "local"> | { local?: boolean };
  routingProfiles?: Record<string, { local?: boolean } | undefined>;
};

export type ResolvedSpawn = {
  provider: ProviderId;
  model: string;
  effort: EffortLevel | null;
  title: string;
  customBotId?: string;
};

const VENDOR_ALIASES: Record<string, ProviderId> = {
  grok: "grok",
  xai: "grok",
  x: "grok",
  codex: "codex",
  openai: "codex",
  gpt: "codex",
  chatgpt: "codex",
  terra: "codex",
  sol: "codex",
  luna: "codex",
  claude: "claude",
  anthropic: "claude",
  custom: "custom",
  minimax: "custom",
  minipax: "custom",
  cursor: "cursor",
  composer: "cursor",
  gemini: "gemini",
  antigravity: "gemini",
  agy: "gemini",
};

function tokensOf(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9.]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function parseProviderId(value?: string): ProviderId | null {
  const raw = value?.trim().toLowerCase();
  if (!raw) return null;
  if (raw === "grok" || raw === "claude" || raw === "codex" || raw === "cursor" || raw === "gemini" || raw === "custom") return raw;
  return VENDOR_ALIASES[raw] ?? null;
}

const VENDOR_FILLER = new Set(["please", "bot", "agent", "model", "the", "a", "an", "use", "call", "spawn"]);

/** True when the query is a vendor/model name (Sol, Codex, Grok), not a sidebar title. */
export function isBareVendorOrModel(query: string): boolean {
  const hinted = resolveModelHint(query);
  if (!hinted) return false;
  const tokens = tokensOf(query);
  if (tokens.length === 0 || tokens.length > 4) return false;
  return tokens.every((token) => {
    if (VENDOR_FILLER.has(token) || VENDOR_ALIASES[token] || parseProviderId(token)) return true;
    return modelsFor(hinted.provider).some((model) => `${model.id} ${model.name}`.toLowerCase().includes(token));
  });
}

export function resolveModelHint(query: string): { provider: ProviderId; model: string } | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  const exact = findChoice(trimmed);
  if (exact) return { provider: exact.provider, model: exact.model };
  const tokens = tokensOf(trimmed);
  if (tokens.length === 0) return null;

  let best: { provider: ProviderId; model: string; score: number } | null = null;
  for (const provider of ["codex", "grok", "claude", "cursor", "custom"] as ProviderId[]) {
    for (const model of modelsFor(provider)) {
      const hay = `${model.id} ${model.name}`.toLowerCase();
      const score = tokens.filter((token) => token.length >= 3 && hay.includes(token)).length;
      if (score > 0 && (!best || score > best.score)) best = { provider, model: model.id, score };
    }
  }
  if (best) return { provider: best.provider, model: best.model };

  for (const token of tokens) {
    const alias = VENDOR_ALIASES[token];
    if (alias) return { provider: alias, model: defaultModel(alias).id };
  }
  return null;
}

export function isHiddenSession(session: Pick<Session, "hidden" | "parentId">): boolean {
  return Boolean(session.hidden);
}

export function isWorkerSession(
  session?: Pick<Session, "hidden" | "parentId" | "agentRun"> | { hidden?: boolean; parentId?: string | null; agentRun?: unknown } | null,
): boolean {
  return Boolean(session?.hidden || session?.agentRun);
}

export function deskRoleOf(
  session?: Pick<Session, "hidden" | "parentId" | "agentRun"> | { hidden?: boolean; parentId?: string | null; agentRun?: unknown } | null,
): DeskRole {
  if (!session) return "orchestrator";
  if (session.agentRun && typeof session.agentRun === "object") {
    const role = (session.agentRun as { role?: string }).role;
    if (role === "auditor" || role === "helper") return role;
  }
  return isWorkerSession(session) ? "worker" : "orchestrator";
}

export const WORKER_SPAWN_ERROR =
  "Nested agent limit reached. A worker may create one bounded helper, and grandchildren cannot spawn again.";

export const MAX_AGENT_DEPTH = 2;
export const MAX_NESTED_CHILDREN = 1;
export const SPAWN_ONLY_PROMPT_ERROR = "Worker prompt is a spawn request, not a slice. Write the actual job.";

export const UNBOUND_SPAWN_ERROR =
  "No project folder is bound. Search the machine and attach one with workhorse_create_project, or pass folder, then spawn. Do not refuse the parent turn.";

/**
 * Workers are people, not paper cups.
 *
 * A worker used to be anonymous and disposable: every slice made a new hidden
 * chat, so one orchestrator finished a Grok 4.6 medium job and then started a
 * SECOND Grok 4.6 medium from cold for the next slice on the same project.
 * The first one already knew the tree, the task and what it had just read,
 * and all of that was thrown away.
 *
 * A name is what makes reuse possible: something the desk, the orchestrator
 * and the person can all point at. Plain English, no theme — the point is to
 * be memorable in a sidebar, not clever.
 */
export const WORKER_NAMES = [
  "Wren", "Dexter", "Marlow", "Piper", "Otis", "Hazel", "Rufus", "Nadia",
  "Silas", "Greta", "Milo", "Odette", "Barnaby", "Juno", "Casper", "Wanda",
] as const;

/** The first unused name, then Wren 2, Wren 3 — never a collision. */
export function nextWorkerName(taken: Iterable<string>): string {
  const used = new Set(Array.from(taken, (name) => name.trim().toLowerCase()).filter(Boolean));
  for (const name of WORKER_NAMES) {
    if (!used.has(name.toLowerCase())) return name;
  }
  for (let round = 2; ; round += 1) {
    for (const name of WORKER_NAMES) {
      const candidate = `${name} ${round}`;
      if (!used.has(candidate.toLowerCase())) return candidate;
    }
  }
}

/** Keep the worker identity, but show the slice it is doing now. */
export function workerTaskTitle(workerName: string, taskTitle: string): string {
  return `${workerName.trim()} · ${taskTitle.trim()}`;
}

/** Recover names written by builds that only persisted them in the title. */
export function workerNameFromTitle(title: string): string | undefined {
  const candidate = title.split("·", 1)[0]?.trim();
  if (!candidate) return undefined;
  return WORKER_NAMES.some((name) => candidate === name || new RegExp(`^${name} \\d+$`).test(candidate))
    ? candidate
    : undefined;
}

export type WorkerRecord = {
  id: string;
  workerName?: string;
  provider: ProviderId;
  model: string;
  effort: EffortLevel | null;
  customBotId?: string;
  projectId: string | null;
  parentId?: string;
  hidden?: boolean;
  archivedAt?: number;
  status: string;
  agentRun?: { status?: string };
};

/** Named worker exists on this parent but is bound to another project or folder. */
export const WORKER_BOUND_ELSEWHERE_ERROR = "worker_bound_elsewhere";

export type WorkerNameReservation = {
  workerId: string;
  parentId: string;
  name: string;
};

/**
 * Claim a name before React has committed the new worker to the session list.
 *
 * Several tool calls can spawn at once. They all begin with the same render,
 * so allocating only from that render lets every call choose the same next
 * name. Reservations bridge that short gap. Once a worker is visible in the
 * supplied records, its reservation is pruned because the record itself now
 * keeps the name taken.
 */
export function reserveWorkerName(
  reservations: readonly WorkerNameReservation[],
  workers: readonly Pick<WorkerRecord, "id" | "parentId" | "workerName">[],
  scope: { workerId: string; parentId: string },
): { name: string; reservations: WorkerNameReservation[] } {
  const committedIds = new Set(workers.map((worker) => worker.id));
  const pending = reservations.filter((reservation) => !committedIds.has(reservation.workerId));
  const existing = pending.find((reservation) => reservation.workerId === scope.workerId);
  if (existing) return { name: existing.name, reservations: pending };

  const taken = [
    ...workers
      .filter((worker) => worker.parentId === scope.parentId && worker.workerName)
      .map((worker) => worker.workerName as string),
    ...pending
      .filter((reservation) => reservation.parentId === scope.parentId)
      .map((reservation) => reservation.name),
  ];
  const name = nextWorkerName(taken);
  return {
    name,
    reservations: [...pending, { workerId: scope.workerId, parentId: scope.parentId, name }],
  };
}

/** Busy means it is mid-slice. Reusing a busy worker would queue behind it. */
export function workerIsFree(worker: Pick<WorkerRecord, "status" | "agentRun">): boolean {
  return worker.status !== "running" && worker.agentRun?.status !== "running";
}

/**
 * Did this worker's last run end cleanly?
 *
 * `workerIsFree` only asks whether a worker is busy, so a run that ended
 * `failed`, `cancelled`, `timed-out`, `budget-exceeded` or `interrupted`
 * reads as available — new work could land on a worker that died mid-slice,
 * and inherit would carry that broken turn into the next one. An interrupted
 * worker is resumable, but resuming its own brief is a different act from
 * handing it a new one.
 *
 * Naming a worker is still a decision the caller owns; this only filters the
 * pool the desk picks from when nobody was named.
 */
export function workerEndedWell(worker: Pick<WorkerRecord, "agentRun">): boolean {
  const status = worker.agentRun?.status;
  return !status || status === "completed";
}

/**
 * The worker this slice should go back to, or null to start a new one.
 *
 * Scoped to the asking chat and its project, because a name means something
 * to that orchestrator and its work — reaching across projects would hand a
 * worker context from a business it was never shown.
 *
 * Never reuses a BUSY worker. Fanning several slices out at once is the
 * point of the desk, and each of those needs its own worker; the duplicate
 * this fixes is the SEQUENTIAL one, where the first worker had long since
 * finished and was sitting idle with everything it had learned.
 */
export function findReusableWorker(
  want: {
    name?: string;
    provider: ProviderId;
    model: string;
    /** Omit to match any thinking level on that bot; pass a level to require it. */
    effort?: EffortLevel | null;
    customBotId?: string;
    seed?: WorkerSeed;
  },
  workers: WorkerRecord[],
  scope: { parentId: string; projectId: string | null; waveChildIds?: readonly string[] },
): WorkerRecord | null {
  if (want.seed === "fresh") return null;
  // Continuation, not an idle pool. An unnamed pick may only land on a worker
  // from the wave this parent is actually running, and only one that finished
  // cleanly. Without a wave there is nothing to continue, so nobody is picked
  // and a fresh worker starts — which is the safe answer, not a missing one.
  const wave = scope.waveChildIds;
  const mine = wave
    ? workers.filter(
        (worker) =>
          worker.hidden &&
          !worker.archivedAt &&
          worker.parentId === scope.parentId &&
          worker.projectId === scope.projectId &&
          workerIsFree(worker) &&
          workerEndedWell(worker) &&
          wave.includes(worker.id),
      )
    : [];
  const asked = want.name?.trim().toLowerCase();
  if (asked) {
    // Named is an address. A legacy worker that never received a project
    // folder binding still is that address — do not invent "Wren 2".
    const named = workers.filter(
      (worker) =>
        worker.hidden &&
        !worker.archivedAt &&
        worker.parentId === scope.parentId &&
        workerIsFree(worker) &&
        worker.workerName?.trim().toLowerCase() === asked,
    );
    return (
      named.find((worker) => worker.projectId === scope.projectId) ??
      named.find((worker) => worker.projectId == null) ??
      null
    );
  }
  const sameBot = mine.filter(
    (worker) =>
      worker.provider === want.provider &&
      worker.model === want.model &&
      (want.effort === undefined || (worker.effort ?? null) === (want.effort ?? null)) &&
      (worker.customBotId ?? "") === (want.customBotId ?? ""),
  );
  // The most recently used one knows the most about where this work got to.
  return sameBot.length ? sameBot[sameBot.length - 1] : null;
}

export type NamedWorkerResolution =
  | { ok: true; worker: WorkerRecord }
  | { ok: true; worker: null; createName: string }
  | { ok: false; error: string };

/**
 * Resolve an explicit worker name as a durable address.
 *
 * Reuse the named worker when it is free on this parent. A missing project
 * folder on an older save is backfilled. A name already bound to another
 * project is `worker_bound_elsewhere` — never a silent "Wren 2".
 */
export function resolveNamedWorker(
  want: { name: string; seed?: WorkerSeed },
  workers: WorkerRecord[],
  scope: { parentId: string; projectId: string | null },
): NamedWorkerResolution {
  const asked = want.name.trim();
  if (!asked) {
    return { ok: true, worker: null, createName: nextWorkerName(takenWorkerNames(workers, scope.parentId)) };
  }
  if (want.seed === "fresh") {
    const holder = namedWorkerOnParent(workers, scope.parentId, asked);
    // A fresh start on a name this chat already has is that worker again,
    // with the old vendor session dropped by the caller. Refusing it made a
    // model change look like the name was taken.
    if (
      holder &&
      workerIsFree(holder) &&
      (holder.projectId == null || holder.projectId === scope.projectId)
    ) {
      return { ok: true, worker: holder };
    }
    if (holder) return { ok: false, error: WORKER_BOUND_ELSEWHERE_ERROR };
    return { ok: true, worker: null, createName: asked };
  }
  const reused = findReusableWorker(
    { name: asked, provider: "grok", model: "", effort: null, seed: want.seed },
    workers,
    scope,
  );
  if (reused) return { ok: true, worker: reused };
  const holder = namedWorkerOnParent(workers, scope.parentId, asked);
  if (holder && holder.projectId != null && holder.projectId !== scope.projectId) {
    return { ok: false, error: WORKER_BOUND_ELSEWHERE_ERROR };
  }
  if (holder && !workerIsFree(holder)) {
    // A correction to a slice that worker is already running stays on that
    // worker. Minting "Wren 2" because Wren is busy was a second hire for
    // the same slice, not parallel work on a new one.
    return { ok: true, worker: holder };
  }
  return { ok: true, worker: null, createName: asked };
}

/** SLICE line from a spawn brief, when the head labeled the slice. */
export function spawnSliceLabel(message: string): string {
  for (const line of message.split(/\r?\n/)) {
    const tagged = line.match(/^\s*SLICE:\s*(.+)/i);
    if (tagged?.[1]?.trim()) return tagged[1].trim();
  }
  return "";
}

/**
 * A worker still running this slice on the parent. Corrections should steer
 * that worker, not open a second one on the same subject.
 */
export function findRunningWorkerOnSlice(
  workers: readonly (WorkerRecord & { title?: string })[],
  scope: { parentId: string; projectId: string | null },
  sliceLabel: string,
): (WorkerRecord & { title?: string }) | undefined {
  const want = sliceLabel.trim().toLowerCase();
  if (!want) return undefined;
  return workers.find(
    (worker) =>
      worker.hidden &&
      !worker.archivedAt &&
      worker.parentId === scope.parentId &&
      (worker.projectId == null || worker.projectId === scope.projectId) &&
      !workerIsFree(worker) &&
      workerSliceFromTitle(worker.title ?? "", worker.workerName).trim().toLowerCase() === want,
  );
}

function namedWorkerOnParent(
  workers: WorkerRecord[],
  parentId: string,
  name: string,
): WorkerRecord | undefined {
  const asked = name.trim().toLowerCase();
  return workers.find(
    (worker) =>
      worker.hidden &&
      !worker.archivedAt &&
      worker.parentId === parentId &&
      worker.workerName?.trim().toLowerCase() === asked,
  );
}

function takenWorkerNames(workers: WorkerRecord[], parentId: string): string[] {
  return workers
    .filter((worker) => worker.parentId === parentId && worker.workerName)
    .map((worker) => worker.workerName as string);
}

/** Enough for the first name round plus a few suffixes, without dumping transcripts. */
export const PARENT_CREW_CAP = 24;

export type ParentCrewMember = {
  worker: string;
  slice: string;
  status: string;
  free: boolean;
};

export type ParentCrewRecord = Pick<
  WorkerRecord,
  "id" | "workerName" | "parentId" | "hidden" | "status" | "agentRun"
> & { title?: string; archivedAt?: number | null };

/** Slice label after `Wanda · `, or the whole title when there is no name prefix. */
export function workerSliceFromTitle(title: string, workerName?: string): string {
  const trimmed = title.trim();
  const name = (workerName?.trim() || workerNameFromTitle(trimmed) || "").trim();
  if (name) {
    const prefix = `${name} · `;
    if (trimmed.startsWith(prefix)) return trimmed.slice(prefix.length).trim();
    if (trimmed.toLowerCase() === name.toLowerCase()) return "";
  }
  const sep = trimmed.indexOf("·");
  if (sep >= 0) return trimmed.slice(sep + 1).trim();
  return trimmed;
}

/**
 * This parent's live workers only. Wanda on another chat is a different address.
 * Latest workers stay when the crew is longer than the cap.
 */
export function parentCrewSnapshot(
  workers: readonly ParentCrewRecord[],
  parentId: string,
  cap = PARENT_CREW_CAP,
): ParentCrewMember[] {
  const mine = workers.filter(
    (worker) =>
      worker.parentId === parentId &&
      worker.hidden &&
      typeof worker.archivedAt !== "number" &&
      (worker.workerName?.trim() || workerNameFromTitle(worker.title ?? "")),
  );
  const rows = mine.map((worker) => {
    const name = worker.workerName?.trim() || workerNameFromTitle(worker.title ?? "") || "worker";
    return {
      worker: name,
      slice: workerSliceFromTitle(worker.title ?? "", name),
      status: worker.agentRun?.status || worker.status || "idle",
      free: workerIsFree(worker),
    };
  });
  return rows.length > cap ? rows.slice(rows.length - cap) : rows;
}

export function formatParentCrewLine(crew: readonly ParentCrewMember[]): string | undefined {
  if (crew.length === 0) return undefined;
  return `Crew on this chat: ${crew
    .map((row) => `${row.worker}${row.slice ? ` · ${row.slice}` : ""} (${row.free ? "idle" : "busy"})`)
    .join("; ")}`;
}

export function spawnContinuationHowToUse(workerName: string, reused: boolean, waitingFor: string[] = []): string {
  const who = reused
    ? `${workerName} picked this up with what it already knew.`
    : `${workerName} is new to this work.`;
  const start = waitingFor.length > 0
    ? `${workerName} starts when ${joinNames(waitingFor)} ${waitingFor.length === 1 ? "finishes" : "finish"}, and gets ${waitingFor.length === 1 ? "that report" : "their reports"}.`
    : "Worker is running in its own chat.";
  return `${start} ${who} For the same topic pass worker="${workerName}" so it keeps what it learned. Leave worker empty to mint a new name for a new topic. A busy worker still gets a colleague. Spawn the rest with wait=false, then stop. The desk joins reports later. Do not sit on workhorse_await_agents or ask the user to pick.`;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** A worker a spawn waits on: its chat id and the name the head knows it by. */
export type SpawnPrerequisite = { id: string; name: string };

/**
 * Who a spawn waits for, by the names the head gave them.
 *
 * A release note written beside the code it announces documented a function
 * that did not exist yet: the head started both at once because it had no way
 * to say one comes after the other. Only this chat's own workers can be named,
 * by name or chat id.
 */
export function resolveSpawnAfter(
  after: unknown,
  parentId: string,
  sessions: ReadonlyArray<Pick<Session, "id" | "parentId" | "workerName" | "archivedAt">>,
): { ok: true; waitFor: SpawnPrerequisite[] } | { ok: false; error: string } {
  const names = (Array.isArray(after) ? after : typeof after === "string" ? [after] : [])
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
  const waitFor: SpawnPrerequisite[] = [];
  for (const name of names) {
    const asked = name.toLowerCase();
    const worker = sessions.find(
      (session) =>
        session.parentId === parentId &&
        !session.archivedAt &&
        (session.id === name || session.workerName?.trim().toLowerCase() === asked),
    );
    if (!worker) return { ok: false, error: `after names ${name}, but this chat has no worker by that name` };
    if (!waitFor.some((item) => item.id === worker.id)) waitFor.push({ id: worker.id, name: worker.workerName?.trim() || name });
  }
  return { ok: true, waitFor };
}

/** How much of each earlier report a waiting worker is handed. */
const AFTER_REPORT_CHARS = 1_200;

/**
 * What a worker that waited is told when its turn comes: who finished first,
 * how, what they changed, and what they reported. It is added under the
 * head's brief, never in place of it.
 */
export function afterBriefFor(
  finished: Array<{ name: string; status: string; report: string; changedFiles?: string[] }>,
): string {
  if (finished.length === 0) return "";
  const lines = ["You started after these workers on this chat finished. Read what they changed before you begin:"];
  for (const item of finished) {
    const report = item.report.replace(/\s+/g, " ").trim();
    const said = report
      ? `${report.slice(0, AFTER_REPORT_CHARS)}${report.length > AFTER_REPORT_CHARS ? "…" : ""}`
      : "no report";
    const changed = item.changedFiles?.length ? ` Changed: ${item.changedFiles.slice(0, 12).join(", ")}.` : "";
    const cancelledNote = item.status === "cancelled" ? " Cancelled." : "";
    lines.push(`- ${item.name} (${item.status}).${cancelledNote}${changed} Report: ${said}`);
  }
  return lines.join("\n");
}

/**
 * Why a waiting worker never started: one it waited on failed, or ended
 * some way other than completed or cancelled. A cancel is not a failed
 * ground. The follower starts, and the after brief names who was cancelled.
 * Failed still blocks.
 */
export function afterBlockedReason(
  finished: Array<{ name: string; status: string }>,
): string | undefined {
  const broken = finished.filter((item) => item.status !== "completed" && item.status !== "cancelled");
  if (broken.length === 0) return undefined;
  return `Did not start: ${broken.map((item) => `${item.name} ${item.status}`).join(", ")}, and this slice was to come after ${broken.length === 1 ? "it" : "them"}.`;
}

/** The run a checker can see on a worker it named in `after`. */
export type PredecessorRun = {
  status?: string;
  runId?: string;
  startedAt?: number;
};

export function predecessorRun(
  run: { status?: string; runId?: string; startedAt?: number } | null | undefined,
): PredecessorRun {
  if (!run) return {};
  return {
    ...(typeof run.status === "string" ? { status: run.status } : {}),
    ...(typeof run.runId === "string" && run.runId ? { runId: run.runId } : {}),
    ...(typeof run.startedAt === "number" ? { startedAt: run.startedAt } : {}),
  };
}

function samePredecessorRun(seen: PredecessorRun, current: PredecessorRun): boolean {
  if (seen.runId && current.runId) return seen.runId === current.runId;
  if (typeof seen.startedAt === "number" && typeof current.startedAt === "number") {
    return seen.startedAt === current.startedAt;
  }
  return !seen.runId && !current.runId && seen.startedAt == null && current.startedAt == null;
}

/**
 * Keep waiting while the predecessor run this checker is bound to is still open.
 *
 * `seen` is the run on that worker when the checker was requested. A slice
 * already completed then does not release the checker: a reused worker's old
 * finish is not the run just asked for. A run that is in progress at the
 * request holds the checker until that same run ends. A later run, with a new
 * id, is the one the checker waits for, and it starts when that run completes.
 * Cancelled is an end. With no `seen` run, a terminal status is an end too.
 */
export function predecessorStillWaiting(
  current: string | PredecessorRun | undefined,
  seen?: PredecessorRun,
): boolean {
  const now: PredecessorRun = typeof current === "string" || current == null
    ? (typeof current === "string" ? { status: current } : {})
    : current;
  if (now.status === "cancelled") return false;
  if (!seen) return !isTerminalRunStatus(now.status);
  if (samePredecessorRun(seen, now) && seen.status === "completed") return true;
  return !isTerminalRunStatus(now.status);
}

/**
 * The desk tools a worker may call. A worker does its slice in the bound
 * folder: read and ask other chats, spawn one bounded helper and wait for it,
 * ask to raise a block for work it must do now, read the skills and references
 * it was pointed at. It does not reshape the desk. Only `workhorse_*` names
 * are governed here; a worker keeps its file, shell and bridged MCP tools.
 *
 * An allowlist, because the old three-name denylist left every new desk tool
 * open to workers by default and only hid names from the list — a worker that
 * knew a name could still call it. Seven workers each carried ~3k tokens of
 * schemas for tools their brief forbade. electron/mcp-exposure.ts mirrors this
 * for the MCP transport; the two lists are asserted equal.
 */
export const WORKER_DESK_TOOLS = [
  "workhorse_capabilities",
  "workhorse_list_chats",
  "workhorse_read_chat",
  "workhorse_ask_chat",
  "workhorse_spawn_agent",
  "workhorse_await_agents",
  "workhorse_agent_status",
  "workhorse_request_permission",
  "workhorse_list_references",
  "workhorse_list_skills",
  "workhorse_read_skill",
  "workhorse_bot_knowledge",
  "workhorse_token_usage",
  "workhorse_list_api_tools",
  "workhorse_call_api_tool",
  "workhorse_chrome",
  "workhorse_computer",
  "workhorse_probe_runtime",
  // Local Compute is still fail closed here: these static names are visible
  // only when the product registry grants this worker a healthy capability.
  "workhorse_local_hosts",
  "workhorse_local_capabilities",
  "workhorse_local_upload",
  "workhorse_local_invoke",
  "workhorse_local_job",
  "workhorse_local_artifact",
  "workhorse_local_materialize",
  "workhorse_local_continue",
] as const;

/** Auditor may read the folder and chats. It may not spawn or raise access. */
export const AUDITOR_DESK_TOOLS = [
  "workhorse_capabilities",
  "workhorse_list_chats",
  "workhorse_read_chat",
  "workhorse_list_references",
  "workhorse_list_skills",
  "workhorse_read_skill",
  "workhorse_bot_knowledge",
  "workhorse_token_usage",
  "workhorse_list_api_tools",
  "workhorse_probe_runtime",
  // Auditors may inspect granted local outputs but never submit or cancel work.
  "workhorse_local_hosts",
  "workhorse_local_capabilities",
  "workhorse_local_job",
  "workhorse_local_artifact",
] as const;

/** Auditor and helper roles may inspect the folder read-only and run verification commands. */
export const AUDITOR_WORKSPACE_TOOLS = [
  "list_dir",
  "read_file",
  "search_files",
  "inspect_media",
  "run_command",
] as const;

export function agentDepth(
  sessions: Array<{ id: string; parentId?: string | null }>,
  sessionId: string,
): number {
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const seen = new Set<string>();
  let depth = 0;
  let current = byId.get(sessionId);
  while (current?.parentId && !seen.has(current.parentId)) {
    seen.add(current.parentId);
    depth += 1;
    current = byId.get(current.parentId);
  }
  return depth;
}

export function nestedSpawnError(
  sessions: Array<{ id: string; parentId?: string | null; hidden?: boolean; agentRun?: unknown }>,
  parentId: string,
): string | null {
  const parent = sessions.find((session) => session.id === parentId);
  if (!isWorkerSession(parent)) return null;
  if (agentDepth(sessions, parentId) >= MAX_AGENT_DEPTH) return WORKER_SPAWN_ERROR;
  if (
    sessions.filter((session) => session.parentId === parentId && isWorkerSession(session)).length >= MAX_NESTED_CHILDREN
  ) {
    return WORKER_SPAWN_ERROR;
  }
  return null;
}

/**
 * A lineup is every bot on the desk, once. The cap used to be a flat 2, which
 * rejected the third spawn of the seven the desk skill itself asks for — the
 * orchestrator then reported "only two bots were callable", which was untrue.
 * Spend per vendor is the Watch daily bank's job, not this number's; this only
 * stops a runaway loop. The floor lets a one-vendor desk split a job in parts.
 */
export const MIN_ROOT_WORKERS = 4;

export function maxRootWorkers(deskBots: number): number {
  return Math.max(MIN_ROOT_WORKERS, Math.floor(deskBots));
}

export function rootSpawnError(
  sessions: Array<{
    parentId?: string | null;
    status?: string | null;
    agentRun?: { status?: string | null } | null;
    hidden?: boolean;
  }>,
  parentId: string,
  limit = MIN_ROOT_WORKERS,
): string | null {
  const running = sessions.filter(
    (session) =>
      session.parentId === parentId &&
      isWorkerSession(session) &&
      (session.agentRun?.status === "running" || session.status === "running"),
  ).length;
  return running >= limit
    ? `This plan already has ${limit} workers running. Await one before spawning another.`
    : null;
}

export const SAME_SLICE_SPAWN_ERROR =
  "A worker is already running this slice. Await it before spawning another.";

/**
 * A worker admitted by an updater React has not committed yet.
 * Two delegates can both pass a snapshot taken before an await. The
 * reservation is that worker until the session list shows it.
 */
export type SpawnReservation = {
  childId: string;
  parentId: string;
  projectId: string | null;
  slice: string;
  nested: boolean;
};

export type SpawnAdmitSession = {
  id: string;
  parentId?: string | null;
  projectId?: string | null;
  hidden?: boolean;
  archivedAt?: number | null;
  status?: string;
  title?: string;
  workerName?: string;
  agentRun?: { status?: string } | null;
};

function spawnSessionRunning(session: SpawnAdmitSession): boolean {
  return session.status === "running" || session.agentRun?.status === "running";
}

/** Drop a reservation once its worker is in the list and no longer running. */
export function pruneSpawnReservations(
  reservations: readonly SpawnReservation[],
  sessions: readonly SpawnAdmitSession[],
): SpawnReservation[] {
  if (reservations.length === 0) return reservations as SpawnReservation[];
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const next = reservations.filter((reservation) => {
    const session = byId.get(reservation.childId);
    if (!session) return true;
    return spawnSessionRunning(session);
  });
  return next.length === reservations.length ? (reservations as SpawnReservation[]) : next;
}

/** Same project rule as findRunningWorkerOnSlice: a null project matches any scope. */
function reservationOnSlice(row: SpawnReservation, candidate: SpawnReservation, want: string): boolean {
  if (row.parentId !== candidate.parentId) return false;
  if (row.slice.trim().toLowerCase() !== want) return false;
  return row.projectId == null || row.projectId === candidate.projectId;
}

/**
 * Decide a spawn against the committed sessions and reservations an updater
 * has not committed. Room under the cap admits. The same slice, or one past
 * the cap, refuses. Reserving this child does not count it twice.
 */
export function reserveSpawnAdmission(
  reservations: readonly SpawnReservation[],
  sessions: readonly SpawnAdmitSession[],
  candidate: SpawnReservation & { limit: number },
): { ok: true; reservations: SpawnReservation[] } | { ok: false; error: string } {
  const kept = pruneSpawnReservations(reservations, sessions).filter((row) => row.childId !== candidate.childId);
  const slice = candidate.slice.trim();
  if (slice) {
    const want = slice.toLowerCase();
    const running = findRunningWorkerOnSlice(
      sessions as Array<WorkerRecord & { title?: string }>,
      { parentId: candidate.parentId, projectId: candidate.projectId },
      slice,
    );
    if (running && running.id !== candidate.childId) return { ok: false, error: SAME_SLICE_SPAWN_ERROR };
    const reserved = kept.find((row) => reservationOnSlice(row, candidate, want));
    if (reserved) return { ok: false, error: SAME_SLICE_SPAWN_ERROR };
  }
  if (candidate.nested) {
    const withoutSelf = sessions.filter((session) => session.id !== candidate.childId);
    const synthetic = kept
      .filter((row) => row.nested && row.parentId === candidate.parentId && !withoutSelf.some((session) => session.id === row.childId))
      .map((row) => ({
        id: row.childId,
        parentId: row.parentId,
        hidden: true,
        agentRun: { status: "running" },
      }));
    const blocked = nestedSpawnError([...withoutSelf, ...synthetic], candidate.parentId);
    if (blocked) return { ok: false, error: blocked };
  } else {
    const withoutSelf = sessions.filter((session) => session.id !== candidate.childId);
    const synthetic = kept
      .filter((row) => !row.nested && row.parentId === candidate.parentId && !withoutSelf.some((session) => session.id === row.childId))
      .map((row) => ({
        id: row.childId,
        parentId: row.parentId,
        hidden: true,
        status: "running" as const,
        agentRun: { status: "running" },
      }));
    const counted = [
      ...withoutSelf.map((session) => ({
        parentId: session.parentId,
        hidden: session.hidden,
        status: session.status ?? "idle",
        agentRun: session.agentRun ?? undefined,
      })),
      ...synthetic,
    ];
    const blocked = rootSpawnError(counted, candidate.parentId, candidate.limit);
    if (blocked) return { ok: false, error: blocked };
  }
  return {
    ok: true,
    reservations: [
      ...kept,
      {
        childId: candidate.childId,
        parentId: candidate.parentId,
        projectId: candidate.projectId,
        slice: candidate.slice,
        nested: candidate.nested,
      },
    ],
  };
}

function namedSpawnPick(value: unknown): boolean {
  return typeof value === "string" && Boolean(value.trim());
}

/**
 * When a chat hands out work, the desk ranks the slice unless the
 * orchestrator named a model or a sidebar chat. This is the desk's own
 * routing — Settings → Routing, on unless the person turns it off. A named
 * vendor without a model still ranks that vendor's models. An explicit
 * provider with a model is a lock. Cursor Grok in the person's ask locks
 * Cursor. grok-4.7 with no vendor still competes. Nothing is pinned to
 * catalog-first. A person's own chat still routes only when they set
 * that chat to Auto.
 */
export function shouldAutoRouteSpawn(input: {
  routingEnabled: boolean;
  provider?: unknown;
  model?: unknown;
  chat?: unknown;
  customBotId?: unknown;
  /** Orchestrator wrote model on the spawn; still rank unless the user named it in their ask. */
  coordinatorModel?: boolean;
  /** Model the user named in their ask to this chat; locks routing when set. */
  userLockedModel?: unknown;
}): boolean {
  if (isExternalAgentAddress(input.provider) || isExternalAgentAddress(input.model) || isExternalAgentAddress(input.chat)) {
    return false;
  }
  if (!input.routingEnabled) return false;
  if (namedSpawnPick(input.chat) || namedSpawnPick(input.customBotId)) return false;
  if (lockedCursorGrokSpawn(input.userLockedModel)) return false;
  const provider = parseProviderId(typeof input.provider === "string" ? input.provider : undefined);
  // An explicit provider with a model is that spawn's lock. A vendor alone
  // still ranks its own models.
  if (provider && namedSpawnPick(input.model)) return false;
  if (namedSpawnPick(input.model)) {
    const locked = namedSpawnPick(input.userLockedModel);
    if (input.coordinatorModel && !locked) return true;
    const family = spawnModelFamilyKey(input.model);
    // grok-4.7 with no vendor and no Cursor phrase still competes.
    if (family && !provider) return true;
    return false;
  }
  return true;
}

/** The person's "Cursor Grok" phrase, including "cursor grok 4.7". */
export function lockedCursorGrokSpawn(model: unknown): { provider: "cursor"; model: string } | null {
  if (typeof model !== "string") return null;
  const folded = model.trim().toLowerCase().replace(/[\s_]+/g, "-");
  if (folded !== "cursor-grok-4.7") return null;
  return { provider: "cursor", model: "grok-4.7-high" };
}

const GENERIC_USE_MODEL_WORDS = new Set([
  "auto",
  "all",
  "any",
  "only",
  "just",
  "strictly",
  "exclusively",
  "always",
  "the",
  "this",
  "that",
  "your",
  "them",
  "those",
  "these",
  "a",
  "an",
  "workhorse",
  "orchestrate",
  "mission",
  "debug",
  "fast",
  "quick",
  "deep",
  "balanced",
  "high",
  "medium",
  "low",
  "off",
  "minimax",
  "deepseek",
  "local",
  "custom",
  "model",
  "models",
  "bot",
  "bots",
]);

const SPAWN_MODEL_LOCK_CUE =
  /\b(?:only|strictly|exclusively|always|pin(?:ned)?|lock(?:ed)?|stick\s+to|stay\s+on|don'?t\s+switch|do\s+not\s+switch|never\s+use|stop\s+using)\b/i;

const SPAWN_MODEL_UNLOCK_CUE =
  /\b(?:use\s+auto|auto[\s-]*route|all\s+bots|any\s+bot|unlock\s+(?:the\s+)?model|stop\s+locking|back\s+to\s+auto|no\s+longer\s+lock)\b/i;

const NEGATED_MODEL_CLAUSE =
  /\b(?:do\s+not|don'?t|never|stop|avoid|exclude|forbid|no\s+longer)\s+(?:use|using|spawn|spawning|call|calling|run|running|pick|picking|route\s+to|switch\s+to|assign\s+to)\b(?:[^.!?\n;—–]|\.(?=\d))*/gi;

const NEGATED_MODEL_MENTION =
  /\b(?:instead\s+of|rather\s+than|not\s+on|not\s+via|not)\s+(?:the\s+)?(?:minimax[\s-]*(?:m[234](?:\.7)?)?|deepseek[\s-]*(?:v?4(?:\.1)?[\s-]*)?(?:flas?h|flahs)(?:[\s_-]*\d{4,})?|claude[\s-]*(?:opus|sonnet|fable|haiku)[\s-]*[\d.-]+|opus[\s-]*[\d.-]+|sonnet[\s-]*[\d.-]+|fable[\s-]*[\d.-]+|haiku[\s-]*[\d.-]+|gpt[\s-]*[\d.]+(?:[\s-]*(?:sol|terra|luna|astra|mini))?|grok[\s-]*[\d.]+|cursor[\s-]*grok(?:\s*[\d.]+)?|composer[\s-]*[\d.]+|qwen[\s-]*[\w.-]+|dgx[\s-]*spark)/gi;

const POSITIVE_DIRECTIVE_CLAUSE =
  /\b(?:only|strictly|exclusively|always|pin(?:ned)?\s+to|lock(?:ed)?\s+to|want\s+you\s+on|stick\s+to|stay\s+on)\b(?:[^.!?\n;—–]|\.(?=\d))*/gi;

function stripNegatedModelClauses(text: string): string {
  return text.replace(NEGATED_MODEL_CLAUSE, " ").replace(NEGATED_MODEL_MENTION, " ");
}

function matchExplicitSpawnModel(text: string): string | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  // Exact dated local DeepSeek checkpoint (e.g. deepseek-v4-flash-0731) must
  // match before the MiniMax "DeepSeek-Flash" patterns so it never conflates.
  const localDeepseek = lower.match(/\b(deepseek[\s_-]*v4[\s_-]*flash[\s_-]*\d{4,})\b/i);
  if (localDeepseek) {
    return localDeepseek[1]!.replace(/[\s_]+/g, "-");
  }
  // "Cursor Grok" and "cursor grok 4.7" name Cursor's model. grok-4.7
  // with a hyphen and no Cursor word does not, and may still compete.
  if (/\bcursor[\s-]+grok\b/i.test(trimmed)) return "cursor-grok-4.7";
  // Hosted DeepSeek V4.1 Flash (check before MiniMax-M3/M4 so a phrase like
  // "MiniMax DeepSeek V4.1 Flash" or "MiniMax M3 · DeepSeek-Flash" resolves here).
  if (
    /\bdeepseek-flash\b/i.test(lower) ||
    /\bdeepseek[\s-]+(?:flas?h|flahs)(?![\s_-]*\d{4,})(?:\s+v?4(?:\.1)?)?\b/i.test(lower) ||
    /\bdeepseek[\s-]+v?4\.1(?:[\s-]+(?:flas?h|flahs)(?:\s+1214)?)?\b/i.test(lower) ||
    /\bminimax[\s-]+deepseek(?:\s+v?4(?:\.1)?)?(?:\s+(?:flas?h|flahs))?\b/i.test(lower)
  ) {
    return "DeepSeek-Flash";
  }
  // MiniMax M4 / M3
  if (/\bminimax[\s-]+m4\b/i.test(lower)) return "MiniMax-M4";
  if (/\bminimax[\s-]+m3\b/i.test(lower)) return "MiniMax-M3";
  // Claude sub-models
  if (/\b(?:claude[\s-]+)?opus[\s-]+5[.-]5\b/i.test(lower)) return "claude-opus-5-5";
  if (/\b(?:claude[\s-]+)?opus[\s-]+5\b/i.test(lower)) return "claude-opus-5";
  if (/\b(?:claude[\s-]+)?opus[\s-]+4[.-]8\b/i.test(lower)) return "claude-opus-4-8";
  if (/\b(?:claude[\s-]+)?fable[\s-]+5[.-]1\b/i.test(lower)) return "claude-fable-5-1";
  if (/\b(?:claude[\s-]+)?fable[\s-]+5\b/i.test(lower)) return "claude-fable-5";
  if (/\b(?:claude[\s-]+)?sonnet[\s-]+5[.-]5\b/i.test(lower)) return "claude-sonnet-5-5";
  if (/\b(?:claude[\s-]+)?sonnet[\s-]+5\b/i.test(lower)) return "claude-sonnet-5";
  if (/\b(?:claude[\s-]+)?sonnet[\s-]+4[.-]6\b/i.test(lower)) return "claude-sonnet-4-6";
  if (/\b(?:claude[\s-]+)?haiku[\s-]+5[.-]5\b/i.test(lower)) return "claude-haiku-5-5";
  if (/\b(?:claude[\s-]+)?haiku[\s-]+4[.-]5\b/i.test(lower)) return "claude-haiku-4-5";
  // Codex sub-models
  if (/\bgpt[\s-]*6[\s-]+astra\b/i.test(lower)) return "gpt-6-astra";
  const gpt56 = lower.match(/\bgpt[\s-]*5\.6[\s-]+(sol|terra|luna)\b/i);
  if (gpt56) return `gpt-5.6-${gpt56[1]!.toLowerCase()}`;
  if (/\bgpt[\s-]*5\.4[\s-]+mini\b/i.test(lower)) return "gpt-5.4-mini";
  const gpt5 = lower.match(/\bgpt[\s-]*5\.([45])\b/i);
  if (gpt5) return `gpt-5.${gpt5[1]}`;
  // Grok (without "cursor")
  const grokVer = lower.match(/\bgrok[\s-]+4\.([567])\b/i);
  if (grokVer) return `grok-4.${grokVer[1]}`;
  // Local DGX Spark Qwen 4
  if (/\bqwen[\s-]*4[\s-]+35b[\s-]+a3b\b/i.test(lower)) return "qwen4-35b-a3b";
  // Cursor Composer
  if (/\bcomposer[\s-]+2\.5\b/i.test(lower)) return "composer-2.5";
  if (/\bcomposer[\d.-]*/i.test(lower)) return trimmed.match(/\bcomposer[\d.-]*/i)![0];
  const useModel =
    trimmed.match(/\buse\s+(?:(?:only|just|strictly|exclusively)\s+)?([a-z0-9][a-z0-9._:/-]{2,})\b/i)?.[1] ??
    trimmed.match(/\bwith\s+([a-z0-9][a-z0-9._:/-]{2,})\b/i)?.[1];
  if (useModel && !GENERIC_USE_MODEL_WORDS.has(useModel.trim().toLowerCase())) {
    return useModel.trim();
  }
  return undefined;
}

function extractExplicitSpawnModel(text: string): string | undefined {
  const cleaned = stripNegatedModelClauses(text).trim();
  if (!cleaned) return undefined;
  const directives = cleaned.match(POSITIVE_DIRECTIVE_CLAUSE) ?? [];
  for (const clause of directives) {
    const hit = matchExplicitSpawnModel(clause);
    if (hit) return hit;
  }
  return matchExplicitSpawnModel(cleaned);
}

/** Model name the user explicitly assigned in their ask (not the orchestrator's spawn field). */
export function userLockedSpawnModel(
  messages: Array<{ role?: string; text?: string; hideUser?: boolean }> | undefined,
): string | undefined {
  if (!messages?.length) return undefined;
  const recentUsers = [...messages]
    .reverse()
    .filter((item) => item.role === "user" && !item.hideUser && item.text?.trim())
    .slice(0, 12);
  for (let index = 0; index < recentUsers.length; index += 1) {
    const text = recentUsers[index]!.text!.trim();
    if (SPAWN_MODEL_UNLOCK_CUE.test(text)) return undefined;
    const explicit = extractExplicitSpawnModel(text);
    if (index === 0) {
      if (explicit) return explicit;
      continue;
    }
    if (explicit) {
      if (SPAWN_MODEL_LOCK_CUE.test(text)) return explicit;
      return undefined;
    }
  }
  return undefined;
}

/** Keep Auto inside a named vendor; a family name without a vendor ranks those vendors. */
export function constrainRouteCandidatesForSpawn(
  candidates: RoutingCandidate[],
  input: { provider?: unknown; model?: unknown },
): RoutingCandidate[] {
  const provider = parseProviderId(typeof input.provider === "string" ? input.provider : undefined);
  const family = spawnModelFamilyKey(input.model);
  let rows = candidates;
  if (provider) rows = rows.filter((row) => row.provider === provider);
  else if (family) rows = rows.filter((row) => routingModelFamily(row) === family);
  return rows;
}

export function spawnExclusions(
  parent: Pick<Session, "agentRun"> | undefined,
  requested: unknown,
  nested: boolean,
): string[] {
  const inherited = nested ? parent?.agentRun?.exclusions ?? [] : [];
  const added = Array.isArray(requested)
    ? requested.filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
    : typeof requested === "string" && requested.trim()
      ? [requested.trim()]
      : [];
  return [...new Set([...inherited, ...added].map((item) => item.trim()))];
}

export function spawnWaitsForReply(input: { wait?: unknown }): boolean {
  return input.wait === true || input.wait === "true" || input.wait === 1 || input.wait === "1";
}

export function parentHasRunningChildren(
  sessions: Array<Pick<Session, "id" | "parentId" | "status" | "agentRun" | "hidden">>,
  parentId: string,
  childIds?: ReadonlySet<string>,
): boolean {
  return sessions.some(
    (session) =>
      session.parentId === parentId &&
      (!childIds || childIds.has(session.id)) &&
      isWorkerSession(session) &&
      (session.agentRun?.status === "running" || session.status === "running"),
  );
}

export function scopedChildAgentIds(
  sessions: Session[],
  parentId: string,
  input: { workerIds?: string[]; traceId?: string; lineupChildIds?: string[] } = {},
): string[] {
  const children = sessions.filter((session) => session.parentId === parentId && isWorkerSession(session));
  const childIds = new Set(children.map((session) => session.id));
  const requested = [...new Set((input.workerIds ?? []).map((id) => id.trim()).filter(Boolean))];
  if (requested.length > 0) return requested.filter((id) => childIds.has(id));
  const traceId = input.traceId?.trim();
  if (traceId) {
    return children.filter((session) => session.agentRun?.correlationId === traceId).map((session) => session.id);
  }
  const lineup = [...new Set((input.lineupChildIds ?? []).map((id) => id.trim()).filter(Boolean))]
    .filter((id) => childIds.has(id));
  return lineup.length > 0 ? lineup : children.map((session) => session.id);
}

export function collectChildAgentReports(
  sessions: Session[],
  parentId: string,
  childIds?: ReadonlySet<string>,
  opts?: { judge?: boolean },
): Array<{
  title: string;
  status: string;
  text: string;
  childSessionId: string;
  provider: Session["provider"];
  model: string;
  effort: Session["effort"];
  reportSays?: ReportSays;
  exclusions?: string[];
  mission?: MissionIteration;
  findings?: WorkerFinding[];
}> {
  return sessions
    .filter((session) => session.parentId === parentId && (!childIds || childIds.has(session.id)) && isWorkerSession(session))
    .map((session) => {
      const reply = [...session.messages]
        .reverse()
        .find((message) => message.role === "assistant" && message.text.trim());
      const reportSays = reportSaysFor(session.agentRun, opts?.judge === true);
      const findings = normalizeWorkerFindings(session.agentRun?.findings)
        ?? (reply ? parseWorkerFindings(reply.text) : undefined);
      return {
        title: session.title,
        status: session.agentRun?.status ?? session.status,
        text: reply?.text.trim() ?? "",
        childSessionId: session.id,
        provider: session.provider,
        model: session.model,
        effort: session.effort,
        ...(session.agentRun?.exclusions?.length ? { exclusions: session.agentRun.exclusions } : {}),
        ...(reportSays ? { reportSays } : {}),
        ...(session.agentRun?.mission ? { mission: session.agentRun.mission } : {}),
        ...(findings?.length ? { findings } : {}),
      };
    });
}

export const WORKER_REPORT_CHAR_LIMIT = 4_000;

export type WorkerProgressCheckpoint = {
  phase: string;
  currentStep: string;
  lastActivityAt: number | null;
  changedFiles: string[];
  checksRun: string[];
  blockers: string[];
  partialReport: string | null;
};

const WORKER_FINDING_SEVERITIES: WorkerFindingSeverity[] = ["critical", "high", "medium", "low"];
const WORKER_FINDING_LIMIT = 20;
const WORKER_FINDING_TITLE_LIMIT = 240;
const WORKER_FINDING_FILE_LIMIT = 500;
const WORKER_FINDING_EVIDENCE_LIMIT = 1_000;

function boundedFindingText(value: unknown, limit: number): string {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

/** Normalize persisted findings so restart cannot revive an unbounded or malformed receipt. */
export function normalizeWorkerFindings(raw: unknown): WorkerFinding[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const findings = raw.flatMap((item): WorkerFinding[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Partial<WorkerFinding>;
    const severity = typeof row.severity === "string" ? row.severity.toLowerCase() as WorkerFindingSeverity : undefined;
    const title = boundedFindingText(row.title, WORKER_FINDING_TITLE_LIMIT);
    const file = boundedFindingText(row.file, WORKER_FINDING_FILE_LIMIT);
    const evidence = boundedFindingText(row.evidence, WORKER_FINDING_EVIDENCE_LIMIT);
    if (!severity || !WORKER_FINDING_SEVERITIES.includes(severity) || !title || !file || !evidence) return [];
    return [{ severity, title, file, evidence }];
  });
  return findings.length > 0 ? findings.slice(0, WORKER_FINDING_LIMIT) : undefined;
}

type WorkerFindingDraft = Partial<Record<"severity" | "title" | "file" | "evidence", string>>;

const WORKER_FINDING_LABEL = /^\s*(?:[-*]\s+)?(?:#{1,6}\s*)?(?:(\*\*|__)(FINDING|TITLE|FILE|EVIDENCE)(?:\1\s*:|:\s*\1)|(FINDING|TITLE|FILE|EVIDENCE)\s*:)\s*(.*?)\s*$/i;

/** Parse one or more labelled receipts from a worker's ordinary prose report. */
export function parseWorkerFindings(text: string): WorkerFinding[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const receipts: WorkerFinding[] = [];

  let draft: WorkerFindingDraft | undefined;
  const finishDraft = () => {
    if (!draft || receipts.length >= WORKER_FINDING_LIMIT) return;
    const normalized = normalizeWorkerFindings([draft]);
    if (normalized?.[0]) receipts.push(normalized[0]);
  };

  for (const line of lines) {
    const match = line.match(WORKER_FINDING_LABEL);
    if (!match) continue;
    const label = (match[2] ?? match[3])?.toLowerCase();
    const value = match[4]?.trim();
    if (label === "finding") {
      finishDraft();
      if (receipts.length >= WORKER_FINDING_LIMIT) break;
      const severity = value?.match(/^(?:\*\*|__)?(critical|high|medium|low)\b/i)?.[1]?.toLowerCase();
      draft = severity ? { severity } : {};
      continue;
    }
    if (!draft || !value || (label !== "title" && label !== "file" && label !== "evidence")) continue;
    draft[label] = value;
  }
  finishDraft();
  return receipts;
}

const CHECK_MARKERS: Array<[RegExp, string]> = [
  [/\bnpm test\b/i, "npm test"],
  [/\bnpm run build\b/i, "npm run build"],
  [/\btypecheck\b|\btsc --noEmit\b|\btsc\b/i, "typecheck"],
  [/\beslint\b|\bnpm run lint\b/i, "lint"],
];

/** The whole last reply, or the shortened copy a retired worker kept. The judge reads this, never the bounded copy. */
/**
 * The text the judge scores: this run's last reply. A reused worker keeps
 * its earlier replies, so a run that ended on tool rows alone has no
 * report, not the previous pass's. A retired worker's messages are gone
 * and its retained report stands in.
 */
export function workerReportText(session: Pick<Session, "messages" | "retainedReport" | "agentRun">): string {
  const since = session.agentRun?.startedAt;
  const reply = lastAssistantReport(session.messages, since)?.text.trim();
  if (reply) return reply;
  const anyReply = (session.messages ?? []).some((message) => message.role === "assistant");
  return anyReply ? "" : session.retainedReport?.trim() || "";
}

/**
 * Sessions with fresh judge outcomes set on their runs, for a payload built
 * before the store has saved them. An outcome fits only the run it scored: a
 * worker reused meanwhile keeps its id but not its run.
 */
export function applyJudgeOutcomes(sessions: Session[], outcomes: Map<string, RunJudgeOutcome>): Session[] {
  if (outcomes.size === 0) return sessions;
  return sessions.map((session) => {
    const outcome = outcomes.get(session.id);
    if (!outcome || !session.agentRun || judgeRunKey(session.agentRun) !== outcome.runKey) return session;
    return "verdict" in outcome
      ? { ...session, agentRun: { ...session.agentRun, verdict: outcome.verdict } }
      : { ...session, agentRun: { ...session.agentRun, judgeFailed: outcome.failed } };
  });
}

function lastAssistantReport(messages: ChatMessage[] | undefined, since?: number): ChatMessage | undefined {
  return [...(messages ?? [])]
    .reverse()
    .find(
      (message) =>
        message.role === "assistant" &&
        message.kind !== "tool" &&
        message.kind !== "thought" &&
        (since === undefined || message.createdAt >= since) &&
        message.text.trim(),
    );
}

export function boundWorkerReport(
  text: string,
  source: { workerId: string; limit?: number },
): { report: string; truncated: boolean; chars: number; omittedChars?: number } {
  const limit = source.limit ?? WORKER_REPORT_CHAR_LIMIT;
  const chars = text.length;
  if (chars <= limit) {
    return {
      report: text,
      truncated: false,
      chars,
    };
  }
  const omittedChars = chars - limit;
  return {
    report: `${text.slice(0, limit).trimEnd()}\n\n[report truncated: ${omittedChars} chars omitted. The full text lives in workhorse_read_chat; pass worker id "${source.workerId}" (${chars} chars total).]`,
    truncated: true,
    chars,
    omittedChars,
  };
}

function extractChecks(messages: ChatMessage[] | undefined): string[] {
  const found = new Set<string>();
  for (const message of messages ?? []) {
    if (message.role !== "assistant") continue;
    for (const [pattern, name] of CHECK_MARKERS) {
      if (pattern.test(message.text)) found.add(name);
    }
  }
  return [...found];
}

function extractBlockers(text: string | undefined): string[] {
  if (!text) return [];
  const blockers: string[] = [];
  for (const match of text.matchAll(/^blocker:\s*(.+)$/gim)) {
    const note = match[1]?.trim();
    if (note) blockers.push(note);
  }
  if (workerReportedBlocked(text) && blockers.length === 0) blockers.push("Worker reported blocked");
  return blockers;
}

/** A model may finish its turn while explicitly saying the assigned work did not finish. */
export function workerReportedBlocked(text: string | undefined): boolean {
  if (!text) return false;
  const declarations = [...text.matchAll(/^\s*(?:mission\s+)?status:\s*(blocked|continue|complete(?:d)?)\s*[.!]?\s*$/gim)];
  return declarations.at(-1)?.[1]?.toLowerCase() === "blocked";
}

/**
 * When this worker last did anything. Split out of workerProgressCheckpoint so
 * a list of hundreds of workers can date every row without building a bounded
 * report for each one.
 */
export function workerLastActivityAt(worker: Pick<Session, "agentRun" | "messages">): number | null {
  const lastMeaningful = [...(worker.messages ?? [])].reverse().find((message) => {
    if (message.kind === "tool" && message.text.trim()) return true;
    if (message.role === "assistant" && message.kind !== "tool" && message.kind !== "thought" && message.text.trim()) return true;
    if (message.role === "user" && message.text.trim()) return true;
    return false;
  });
  return lastMeaningful?.createdAt ?? worker.agentRun?.finishedAt ?? worker.agentRun?.startedAt ?? null;
}

export function workerProgressCheckpoint(
  worker: Pick<Session, "id" | "status" | "agentRun" | "messages"> & Pick<Partial<Session>, "retainedReport">,
): WorkerProgressCheckpoint {
  const messages = worker.messages ?? [];
  const status = worker.agentRun?.status ?? worker.status;
  const lastTool = [...messages].reverse().find((message) => message.kind === "tool" && message.text.trim());
  // Same fallback as the status snapshot, so "this worker's last report" means
  // one thing whether the rows are still in the chat or already on disk.
  const note = lastAssistantReport(messages)?.text.trim() || worker.retainedReport?.trim() || "";
  const currentStep = lastTool?.text.trim().split("\n")[0]?.trim()
    || note.split("\n")[0]?.trim()
    || (status === "running" ? "no vendor output" : status);
  const bounded = note ? boundWorkerReport(note, { workerId: worker.id }) : null;
  return {
    phase: status,
    currentStep,
    lastActivityAt: workerLastActivityAt(worker),
    changedFiles: worker.agentRun?.changedFiles ?? [],
    checksRun: extractChecks(messages),
    blockers: extractBlockers(note),
    partialReport: bounded?.report ?? null,
  };
}

export type WorkerFollowNext = "wait" | "done" | "failed";

/** What a harness does next. One word, so Claude/Codex/OpenClaw do not invent a loop. */
export function workerFollowThrough(
  status: string,
  opts?: { hasReport?: boolean },
): { next: WorkerFollowNext; how: string } {
  if (status === "running" || status === "queued") {
    return {
      next: "wait",
      how: "Wait for notifications/workhorse/worker_terminal, call workhorse_agent_status with waitSeconds (event-driven, no poll loop), or run 'link wait <id>' as a background task. Do not spawn another worker for the same slice.",
    };
  }
  if (status === "completed") {
    if (opts?.hasReport === false) {
      return {
        next: "failed",
        how: "This worker finished without a durable report. Do not treat a missing report as success.",
      };
    }
    return {
      next: "done",
      how: "The report is in this payload. workhorse_continue_mission if work remains (previousWorkerIds: this id). workhorse_ask_chat to talk to this worker.",
    };
  }
  return {
    next: "failed",
    how: "This worker did not finish. Do not treat a missing report as success. Delegate remaining work as a new slice if the user still wants it.",
  };
}

/** Parent chats are not workers. Idle must not become next=failed. */
export function listedChatFollowThrough(row: {
  parentId?: string;
  worker?: string;
  status: string;
}): { next?: WorkerFollowNext } {
  if (!row.parentId && !row.worker) return {};
  return { next: workerFollowThrough(row.status).next };
}

/** Attach `next`/`how` to any status payload, including an ExternalTask dump. */
export function withFollowThrough<T extends Record<string, unknown>>(payload: T): T & { next: WorkerFollowNext; how: string } {
  const status = typeof payload.status === "string" ? payload.status : "";
  const follow = workerFollowThrough(status);
  return { ...payload, next: follow.next, how: follow.how };
}

const ASKED_WAIT_HOW =
  "Call workhorse_agent_status with this id later. Do not spawn another worker for the same slice.";
const ASKED_PERMISSION_HOW =
  "This chat is waiting on permission. Call workhorse_agent_status with this id later. Do not treat partial text as the answer.";
const ASKED_DONE_HOW = "The report is in this payload. workhorse_ask_chat to talk to this chat.";
const ASKED_FAIL_HOW =
  "This chat did not finish the asked turn. Do not treat an older report as the new response.";
const ASKED_INTERRUPTED_HOW =
  "This ask was interrupted. workhorse_ask_chat on this chat to continue. Do not treat partial text as the answer.";

type StatusSession = Pick<
  Session,
  | "id"
  | "parentId"
  | "status"
  | "title"
  | "workerName"
  | "provider"
  | "model"
  | "effort"
  | "agentRun"
  | "routingMode"
  | "routingDecision"
  | "messages"
>;

function isPeerAsk(message: ChatMessage, fromSessionId?: string): boolean {
  if (message.kind !== "peer" || message.role !== "user") return false;
  const from = fromSessionId?.trim();
  if (!from) return true;
  return message.peerFromSessionId === from;
}

function latestPeerAsk(messages: ChatMessage[] | undefined, fromSessionId?: string): ChatMessage | undefined {
  return [...(messages ?? [])].reverse().find((message) => isPeerAsk(message, fromSessionId));
}

function isAskedTurnAssistant(message: ChatMessage, peer: ChatMessage): boolean {
  if (message.role !== "assistant" || message.kind === "tool" || message.kind === "thought") return false;
  if (peer.correlationId && message.correlationId && message.correlationId !== peer.correlationId) return false;
  return true;
}

/** Messages after the asked peer until the next user/peer turn. */
function askedTurnWindow(messages: ChatMessage[] | undefined, peer: ChatMessage): {
  turn: ChatMessage[];
  closedByLaterUser: boolean;
} {
  const list = messages ?? [];
  const start = list.findIndex((message) => message.id === peer.id);
  const rest = start >= 0 ? list.slice(start + 1) : list.filter((message) => message.createdAt >= peer.createdAt);
  const boundary = rest.findIndex((message) => message.role === "user");
  return {
    turn: boundary >= 0 ? rest.slice(0, boundary) : rest,
    closedByLaterUser: boundary >= 0,
  };
}

function lastAskedTurnReply(turn: ChatMessage[], peer: ChatMessage): ChatMessage | undefined {
  const assistants = turn.filter((message) => isAskedTurnAssistant(message, peer));
  return [...assistants].reverse().find((message) => message.text.trim()) ?? assistants.at(-1);
}

export function askedChatAllows(session: Pick<Session, "messages">, fromSessionId?: string): boolean {
  return Boolean(latestPeerAsk(session.messages, fromSessionId));
}

function askedRunFailed(status: string | undefined): boolean {
  return (
    status === "failed" ||
    status === "cancelled" ||
    status === "timed-out" ||
    status === "budget-exceeded" ||
    status === "interrupted"
  );
}

function askedRunForPeer(run: Session["agentRun"], peer: ChatMessage): Session["agentRun"] {
  if (!run) return undefined;
  if (peer.correlationId && run.correlationId) {
    return run.correlationId === peer.correlationId ? run : undefined;
  }
  if (typeof run.finishedAt === "number" && run.finishedAt < peer.createdAt) return undefined;
  if (run.startedAt < peer.createdAt) return undefined;
  return run;
}

function askedFollowChip(
  sessions: StatusSession[],
  callerId: string | undefined,
  targetId: string,
  peer?: ChatMessage,
): ChatMessage | undefined {
  const from = callerId?.trim();
  if (!from || from === targetId) return undefined;
  const parent = sessions.find((row) => row.id === from);
  if (!parent) return undefined;
  const chips = (parent.messages ?? []).filter(
    (message) => message.kind === "subagent" && message.subagentSessionId === targetId,
  );
  if (peer?.correlationId) {
    const matched = chips.filter((chip) => !chip.correlationId || chip.correlationId === peer.correlationId);
    if (matched.length) return matched.at(-1);
  }
  return chips.at(-1);
}

function chipFailed(status?: string): boolean {
  const value = (status ?? "").toLowerCase();
  return value === "failed" || value === "error" || value === "cancelled" || value === "canceled" || value === "denied";
}

function chipRunning(status?: string): boolean {
  const value = (status ?? "").toLowerCase();
  return value === "running" || value === "queued" || value === "working";
}

/** Status of the latest asked turn only. Older assistant text is never the new report. */
export function askedChatStatusSnapshot(
  session: StatusSession,
  fromSessionId?: string,
  sessions: StatusSession[] = [],
): Record<string, unknown> | null {
  const peer = latestPeerAsk(session.messages, fromSessionId);
  if (!peer) return null;
  const { turn, closedByLaterUser } = askedTurnWindow(session.messages, peer);
  const reply = lastAskedTurnReply(turn, peer);
  const replyText = reply?.text.trim() ?? "";
  const bounded = replyText ? boundWorkerReport(replyText, { workerId: session.id }) : null;
  const run = askedRunForPeer(session.agentRun, peer);
  const callerId = fromSessionId?.trim() || peer.peerFromSessionId;
  const chip = askedFollowChip(sessions, callerId, session.id, peer);
  const failed = askedRunFailed(run?.status) || chipFailed(chip?.toolStatus);
  const waitingOnPermission = !closedByLaterUser && session.status === "needs-input";
  const sessionLive = crewTurnInFlight(session);
  const live = !closedByLaterUser && sessionLive;
  const interrupted = !closedByLaterUser && !sessionLive && chipRunning(chip?.toolStatus);
  let next: WorkerFollowNext;
  let how: string;
  let status: string;
  if (failed) {
    next = "failed";
    how = ASKED_FAIL_HOW;
    status = run?.status ?? "failed";
  } else if (waitingOnPermission) {
    next = "wait";
    how = ASKED_PERMISSION_HOW;
    status = "needs-input";
  } else if (live) {
    next = "wait";
    how = ASKED_WAIT_HOW;
    status = "running";
  } else if (interrupted) {
    next = "failed";
    how = ASKED_INTERRUPTED_HOW;
    status = "interrupted";
  } else if (!replyText) {
    next = "failed";
    how = ASKED_FAIL_HOW;
    status = "failed";
  } else {
    next = "done";
    how = ASKED_DONE_HOW;
    status = "completed";
  }
  const failText = failed ? (chip?.text.trim() || "") : "";
  const failBounded = failText && failText !== replyText ? boundWorkerReport(failText, { workerId: session.id }) : null;
  return {
    id: session.id,
    title: session.title,
    ...(session.workerName ? { worker: session.workerName } : {}),
    ...(session.parentId ? { parentId: session.parentId } : {}),
    status,
    next,
    how,
    provider: session.provider,
    model: session.model,
    effort: session.effort,
    ...(next === "wait" && bounded ? { partialReport: bounded.report } : {}),
    ...(status === "interrupted" && bounded ? { partialReport: bounded.report } : {}),
    ...(next === "failed" && status !== "interrupted" && failBounded ? { report: failBounded.report } : {}),
    ...(next === "done" && bounded ? { report: bounded.report } : {}),
  };
}

export type AgentStatusLookup = {
  id: string;
  fromSessionId?: string;
  sessions: StatusSession[];
  externalTask?: (Record<string, unknown> & { id: string; status: string }) | null;
  /** Desk usage ledger. Pass it and a worker's status carries `spend`. */
  usage?: UsageEvent[];
  /** Judge on: a finished mission worker with no score is marked not-scored. */
  judge?: boolean;
};

export type AgentStatusResult =
  | { ok: true; snapshot: Record<string, unknown> }
  | { ok: false; error: "unknown" };

/**
 * Follow-through for delegated workers, asked chats, and external tasks.
 * `fromSessionId` is the parent that spawned or asked; it never broadens access.
 */
export function resolveAgentStatus(input: AgentStatusLookup): AgentStatusResult {
  const id = input.id.trim();
  if (!id) return { ok: false, error: "unknown" };
  const from = input.fromSessionId?.trim() || "";
  const session = input.sessions.find((row) => row.id === id);
  if (session) {
    const isWorker = Boolean(session.parentId);
    const descendantOk = isWorker && (!from || descendantSessionIds(input.sessions, from).includes(session.id));
    if (descendantOk) return { ok: true, snapshot: workerStatusSnapshot(session, { usage: input.usage, judge: input.judge }) };
    const asked = askedChatStatusSnapshot(session, from || undefined, input.sessions);
    if (asked) return { ok: true, snapshot: asked };
    return { ok: false, error: "unknown" };
  }
  if (input.externalTask && input.externalTask.id === id) {
    return { ok: true, snapshot: { ...input.externalTask, status: input.externalTask.status } };
  }
  return { ok: false, error: "unknown" };
}

/**
 * `usage` is the desk ledger. Pass it and the snapshot carries `spend`, so an
 * app delegating on someone's behalf can answer what the slice cost without a
 * second ledger of its own.
 */
export function workerStatusSnapshot(
  worker: Pick<Session, "id" | "title" | "workerName" | "parentId" | "status" | "provider" | "model" | "effort" | "agentRun" | "routingMode" | "routingDecision" | "messages"> &
    Pick<Partial<Session>, "retainedReport">,
  opts?: { usage?: UsageEvent[]; judge?: boolean },
): Record<string, unknown> {
  const spend = sessionSpend(opts?.usage, worker.id);
  const last = lastAssistantReport(worker.messages);
  // A retired worker keeps a shortened copy of its last report and nothing
  // else. Reaching for the sidecar here would turn one harness question about
  // one worker into a file read, and a list of them into hundreds; the copy is
  // in the desk file precisely so this stays free. The full text comes back
  // through `workhorse_read_chat`, which the truncation note names.
  const raw = last?.text.trim() || worker.retainedReport?.trim();
  const bounded = raw ? boundWorkerReport(raw, { workerId: worker.id }) : null;
  const status = worker.agentRun?.status ?? worker.status;
  const checkpoint = workerProgressCheckpoint(worker);
  const follow = workerFollowThrough(status, { hasReport: Boolean(raw) });
  const findings = normalizeWorkerFindings(worker.agentRun?.findings) ?? (raw ? parseWorkerFindings(raw) : undefined);
  return {
    id: worker.id,
    title: worker.title,
    ...(worker.workerName ? { worker: worker.workerName } : {}),
    parentId: worker.parentId,
    status,
    next: follow.next,
    // A score on the payload says what it is, right where a caller reads it.
    how: reportSaysFor(worker.agentRun, opts?.judge === true) ? `${follow.how} ${JUDGE_NOTE}` : follow.how,
    provider: worker.provider,
    model: worker.model,
    effort: worker.effort,
    ...(worker.agentRun?.startedAt ? { startedAt: worker.agentRun.startedAt } : {}),
    ...(worker.agentRun?.finishedAt ? { finishedAt: worker.agentRun.finishedAt } : {}),
    ...(worker.agentRun?.error ? { error: worker.agentRun.error } : {}),
    ...(worker.agentRun?.exclusions?.length ? { exclusions: worker.agentRun.exclusions } : {}),
    ...(worker.agentRun?.changedFiles?.length ? { changedFiles: worker.agentRun.changedFiles } : {}),
    ...(worker.agentRun?.leftInFolder ? { leftInFolder: worker.agentRun.leftInFolder.files } : {}),
    ...(worker.agentRun?.mission ? { mission: worker.agentRun.mission } : {}),
    // The report scored against the mission's criteria: evidence in the report, not a check of the work.
    ...(reportSaysFor(worker.agentRun, opts?.judge === true) ? { reportSays: reportSaysFor(worker.agentRun, opts?.judge === true) } : {}),
    ...(worker.agentRun?.executionOwner ? { executionOwner: worker.agentRun.executionOwner } : {}),
    ...(worker.agentRun?.takeoverReason ? { takeoverReason: worker.agentRun.takeoverReason } : {}),
    // Two token counts, never a sum. usedTokens is the budget meter and bills
    // cache reads at CACHE_BILLED_RATIO; spend.tokens is the ledger total and
    // keeps cache reads in spend.cachedTokens. docs/LINK.md says so too.
    ...(typeof worker.agentRun?.usedTokens === "number" ? { usedTokens: worker.agentRun.usedTokens } : {}),
    ...(spend ? { spend } : {}),
    ...(worker.agentRun?.budgetPhase ? { budgetPhase: worker.agentRun.budgetPhase } : {}),
    ...(status !== "running" && bounded ? { report: bounded.report } : {}),
    ...(status !== "running" && findings?.length ? { findings } : {}),
    ...(status === "running"
      ? {
          phase: checkpoint.phase,
          currentStep: checkpoint.currentStep,
          lastActivityAt: checkpoint.lastActivityAt,
          ...(checkpoint.checksRun.length ? { checksRun: checkpoint.checksRun } : {}),
          ...(checkpoint.blockers.length ? { blockers: checkpoint.blockers } : {}),
          ...(checkpoint.partialReport ? { partialReport: checkpoint.partialReport } : {}),
        }
      : {}),
    routingMode: worker.routingMode ?? "manual",
    ...(worker.routingDecision ? { routingDecision: worker.routingDecision } : {}),
  };
}

export function isWorkerOmittedTool(name: string): boolean {
  const key = name.trim();
  if (!key.startsWith("workhorse_")) return false;
  return !(WORKER_DESK_TOOLS as readonly string[]).includes(key);
}

export function workerOmittedToolError(name: string): string {
  if (name === "workhorse_request_vendor") return WORKER_SPAWN_ERROR;
  return "Workers cannot use this desk tool. Do the assigned slice and return the report.";
}

export function toolsForDeskRole<T extends { name: string }>(tools: T[], role: DeskRole = "orchestrator"): T[] {
  if (role === "auditor" || role === "helper") {
    return tools.filter(
      (tool) =>
        (AUDITOR_DESK_TOOLS as readonly string[]).includes(tool.name) ||
        (AUDITOR_WORKSPACE_TOOLS as readonly string[]).includes(tool.name),
    );
  }
  if (role !== "worker") return tools;
  return tools.filter((tool) => !isWorkerOmittedTool(tool.name));
}

export type WorkerBriefInput = {
  fromTitle: string;
  text: string;
  folder: string;
  project?: string;
  slice?: string;
  vendor?: string;
  constraints?: string[];
  paths?: string[];
  doneWhen?: string;
  verifyCommand?: string;
  skills?: Array<{ name: string; file: string }>;
  capabilities?: string[];
  mission?: boolean;
  missionIteration?: MissionIteration;
  /** Parent Debug pin. The desk injects this; the orchestrator need not remember it. */
  debug?: boolean;
};

export function stripSpawnPreamble(text: string): string {
  let value = text.replace(/\r\n/g, "\n").trim();
  const patterns = [
    /^from another workhorse agent[^\n]*\n+/i,
    /^you are a[^\n]{0,160}(sub-?agent|worker)[^\n]*\n+/i,
    /^the user asked you to (spawn|summon|call)[^\n]*\n+/i,
    /^(please\s+)?(call|spawn|summon)\s+(sub-?agents?|agents?|bots?)[^\n]*\n+/i,
  ];
  let changed = true;
  while (changed) {
    changed = false;
    for (const pattern of patterns) {
      const next = value.replace(pattern, "").trim();
      if (next !== value) {
        value = next;
        changed = true;
      }
    }
  }
  return value;
}

export function isSpawnOnlyPrompt(text: string): boolean {
  const trimmed = text.replace(/\r\n/g, "\n").trim();
  if (!trimmed) return true;
  if (looksLikeWorkerBrief(trimmed)) return false;
  const first = trimmed.split("\n")[0]?.trim() ?? "";
  const spawnLead =
    /^(please\s+)?(call|spawn|summon)\s+((a|an|the|some)\s+)?(sub-?agents?|agents?|bots?|vendors?|minimax|grok|codex|claude)\b/i;
  if (spawnLead.test(first) && !/\b(your slice|slice:)\b/i.test(trimmed)) return true;
  const only =
    /^(please\s+)?(call|spawn|summon)\s+((a|an|the|some)\s+)?((sub-?agents?|agents?|bots?|vendors?)(\s+and\s+(sub-?agents?|agents?|bots?))?)(\s+(for me|now))?\s*\.?$/i;
  const vendorOnly =
    /^(please\s+)?(call|spawn|summon)\s+((a|an|the)\s+)?(minimax|grok|codex|claude|sol|terra|luna)(\s+bot)?\s*\.?$/i;
  if (only.test(trimmed) || vendorOnly.test(trimmed)) return true;
  return !stripSpawnPreamble(trimmed);
}

export function parseWorkerHandoff(raw: unknown): WorkerHandoff | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const row = raw as Partial<WorkerHandoff>;
  const summary = typeof row.summary === "string" ? row.summary.trim() : "";
  const status = typeof row.status === "string" ? row.status.trim() : "";
  if (!summary || !status) return undefined;
  return {
    status,
    summary,
    ...(typeof row.evidence === "string" && row.evidence.trim() ? { evidence: row.evidence.trim() } : {}),
    ...(typeof row.nextSteps === "string" && row.nextSteps.trim() ? { nextSteps: row.nextSteps.trim() } : {}),
    ...(typeof row.blocker === "string" && row.blocker.trim() ? { blocker: row.blocker.trim() } : {}),
  };
}

function requestsStrictStructuredOutput(task: string): boolean {
  return task.split(/\r?\n/).some((line) =>
    /^\s*(?:[-*]\s*)?(?:please\s+)?(?:return|reply|respond|output|write|emit)(?:\s+with)?\s+only\s+(?:(?:a|an|the|raw|valid)\s+)*(?:json|csv|xml|yaml)\b/i.test(line) ||
    /^\s*(?:json|csv|xml|yaml)\s+only\s*[.!]?\s*$/i.test(line),
  );
}

export type FreshHandoffContext = {
  folder?: string;
  paths?: string[];
  constraints?: string[];
  skills?: Array<{ name: string; file: string }>;
  doneWhen?: string;
  verifyCommand?: string;
  debug?: boolean;
  missionIteration?: MissionIteration;
};

export function formatFreshHandoffPrompt(
  handoff: WorkerHandoff,
  strictStructuredOutput = requestsStrictStructuredOutput(
    [handoff.summary, handoff.nextSteps ?? ""].join("\n"),
  ),
  context?: FreshHandoffContext,
): string {
  const lines = [
    "ROLE: worker",
    "SEED: fresh",
    "You have no parent conversation. Use only this handoff and the bound folder.",
  ];
  if (context?.folder?.trim()) lines.push(`FOLDER: ${context.folder.trim()}`);
  if (context?.constraints?.length) lines.push(`CONSTRAINTS: ${context.constraints.join("; ")}`);
  if (context?.paths?.length) lines.push(`PATHS: ${context.paths.join("; ")}`);
  if (context?.skills?.length) lines.push(`SKILLS: ${context.skills.map((skill) => `${skill.name} @ ${skill.file}`).join("; ")}`);
  if (context?.doneWhen?.trim()) lines.push(`DONE_WHEN: ${context.doneWhen.trim()}`);
  if (context?.verifyCommand?.trim()) lines.push(`VERIFY: ${context.verifyCommand.trim()}`);
  lines.push(
    "",
    `status: ${handoff.status}`,
    handoff.summary,
  );
  if (handoff.evidence) lines.push(`evidence: ${handoff.evidence}`);
  if (handoff.nextSteps) lines.push(`next: ${handoff.nextSteps}`);
  if (handoff.blocker) lines.push(`blocker: ${handoff.blocker}`);
  if (context?.missionIteration) {
    lines.push(
      `ADAPTIVE LOOP: Pass ${context.missionIteration.iteration} of ${context.missionIteration.maxIterations}`,
      "Acceptance:",
      ...context.missionIteration.acceptanceCriteria.map((criterion) => `- ${criterion}`),
      "Verify the acceptance criteria after the work. End with Mission status: complete, continue, or blocked, plus evidence or remaining work.",
    );
  }
  if (context?.debug) {
    lines.push(
      "DEBUG EXECUTION:",
      "Establish evidence before edits, isolate the cause, make the smallest authorized fix, verify the real artifact or runtime, and end with BASELINE, REPRODUCTION, CAUSE, CHANGE, VERIFICATION, HEAD, and STATUS.",
    );
  }
  lines.push("", "Do this slice only. Quote real files.");
  if (context?.paths?.length) {
    lines.push("Own only PATHS. Do not edit files outside PATHS; stop and report if an out-of-scope file must change.");
  }
  if (context?.skills?.length) lines.push("Read every listed SKILL.md fully before acting.");
  if (context?.verifyCommand?.trim()) lines.push("Run VERIFY before reporting complete and quote its literal exit status or last line.");
  if (strictStructuredOutput) {
    lines.push("Return only the handoff's exact structured output. Do not add markdown fences, finding receipts, or explanations outside its schema.");
  } else {
    lines.push("Return the report as plain text.");
    if (!context?.debug) {
      lines.push("When changing files or running checks, include CHANGED_FILES, CHECKS_RUN (literal command + pass/fail), STATUS (complete|blocked), and REMAINING (if blocked).");
    }
    lines.push("When you have review findings, append one fixed four-line receipt per finding:");
    lines.push("FINDING: critical|high|medium|low");
    lines.push("TITLE: <short finding>");
    lines.push("FILE: <repo-relative path:line>");
    lines.push("EVIDENCE: <one-line concrete evidence>");
  }
  return lines.join("\n");
}

export function formatAuditorPrompt(input: { folder: string; gate: string; debug?: boolean }): string {
  const folder = input.folder.trim() || "(none — stop and say so)";
  const gate = input.gate.trim() || "npm test";
  const lines = [
    "ROLE: auditor",
    "SEED: fresh",
    "You have no parent conversation and no builder transcript.",
    `FOLDER: ${folder}`,
    `GATE: ${gate}`,
    "",
    "Re-run GATE in FOLDER. Do not write files. Do not spawn. Do not ask the user. Do not review any other tree.",
    "Reply with exactly these four lines:",
    "HEAD: <git rev-parse HEAD, 40 hex>",
    "GATE: <the gate command>",
    "LAST: <the gate's literal last line>",
    "STATUS: pass",
    "or STATUS: fail",
  ];
  if (input.debug) {
    lines.splice(6, 0,
      "Debug verification: before GATE, identify the actual source and runtime under test. In Git verify full HEAD, branch, working-tree state, and intended comparison base. A version label is not source identity.",
      "Fail instead of grading the wrong source, runtime, or artifact. For packaged, generated, or visual behavior, GATE must inspect the real artifact or rendered result.",
    );
  }
  return lines.join("\n");
}

/** Text the vendor actually sees. Fresh seed is the handoff only — never the parent brief. */
export function vendorTextForSpawn(
  input: WorkerBriefInput & { seed?: WorkerSeed; handoff?: WorkerHandoff; role?: DeskRole; gate?: string },
): string {
  if (input.role === "auditor") {
    return formatAuditorPrompt({ folder: input.folder, gate: input.gate ?? input.text, debug: input.debug });
  }
  if (input.seed === "fresh") {
    const handoff =
      input.handoff ??
      (input.text.trim() ? { status: "ok", summary: input.text.trim() } : undefined);
    if (handoff) {
      const hasContext = Boolean(
        input.paths?.length ||
        input.constraints?.length ||
        input.skills?.length ||
        input.doneWhen?.trim() ||
        input.verifyCommand?.trim() ||
        input.debug ||
        input.missionIteration,
      );
      return formatFreshHandoffPrompt(
        handoff,
        !input.debug && !input.missionIteration && requestsStrictStructuredOutput(
          [handoff.summary, handoff.nextSteps ?? ""].join("\n"),
        ),
        hasContext
          ? {
              folder: input.folder,
              paths: input.paths,
              constraints: input.constraints,
              skills: input.skills,
              doneWhen: input.doneWhen,
              verifyCommand: input.verifyCommand,
              debug: input.debug,
              missionIteration: input.missionIteration,
            }
          : undefined,
      );
    }
  }
  return formatWorkerPrompt(input);
}

export function workerStartMessages(input: {
  seed?: WorkerSeed;
  priorMessages?: ChatMessage[];
  userId: string;
  assistantId: string;
  fromTitle: string;
  text: string;
  createdAt: number;
  handoff?: WorkerHandoff;
  images?: ChatMessage["images"];
  correlationId?: string;
  provider?: ProviderId;
  model?: string;
  customBotId?: string;
}): ChatMessage[] {
  const stamp = {
    ...(input.provider ? { provider: input.provider } : {}),
    ...(input.model ? { model: input.model } : {}),
    ...(input.customBotId ? { customBotId: input.customBotId } : {}),
    ...(input.correlationId ? { correlationId: input.correlationId } : {}),
  };
  const text =
    input.seed === "fresh"
      ? vendorTextForSpawn({
          seed: "fresh",
          handoff: input.handoff,
          fromTitle: input.fromTitle,
          text: input.text,
          folder: "",
        })
      : input.text;
  const user: ChatMessage = {
    id: input.userId,
    role: "user",
    kind: "peer",
    fromTitle: input.fromTitle.trim() || "another agent",
    text,
    createdAt: input.createdAt,
    ...(input.images?.length ? { images: input.images } : {}),
    ...stamp,
  };
  const assistant: ChatMessage = {
    id: input.assistantId,
    role: "assistant",
    text: "",
    createdAt: input.createdAt,
    ...stamp,
  };
  if (input.seed === "fresh") return [user, assistant];
  return [...(input.priorMessages ?? []), user, assistant];
}

export function formatWorkerPrompt(input: WorkerBriefInput): string {
  const folder = input.folder.trim();
  const project = input.project?.trim();
  const slice = input.slice?.trim();
  const vendor = input.vendor?.trim();
  const task = stripSpawnPreamble(input.text) || input.text.trim();
  // A strict data slice must not receive the ordinary prose/receipt suffix:
  // it makes JSON-only worker answers unparseable even when the model obeys TASK.
  const strictStructuredOutput = !input.debug && !input.missionIteration && requestsStrictStructuredOutput(task);
  const lines = [
    input.mission ? "ROLE: mission coordinator" : "ROLE: worker",
    `ORCHESTRATOR: ${input.fromTitle.trim() || "another agent"}`,
    `PROJECT: ${project || "Unfiled chat"}`,
    `FOLDER: ${folder || "(none — stop and say so)"}`,
  ];
  if (slice) lines.push(`SLICE: ${slice}`);
  if (vendor) lines.push(`VENDOR: ${vendor}`);
  if (input.constraints?.length) lines.push(`CONSTRAINTS: ${input.constraints.join("; ")}`);
  if (input.paths?.length) lines.push(`PATHS: ${input.paths.join("; ")}`);
  if (input.skills?.length) lines.push(`SKILLS: ${input.skills.map((skill) => `${skill.name} @ ${skill.file}`).join("; ")}`);
  if (input.capabilities?.length) lines.push(`CAPABILITIES: ${input.capabilities.join("; ")}`);
  if (input.doneWhen?.trim()) lines.push(`DONE_WHEN: ${input.doneWhen.trim()}`);
  if (input.verifyCommand?.trim()) lines.push(`VERIFY: ${input.verifyCommand.trim()}`);
  lines.push("");
  if (input.mission) {
    lines.push("Choose a focused or split execution strategy from task coupling, risk, skills, and useful concurrency.");
    lines.push("Focused is valid when one worker can safely own the coupled change; split is valid when an independent slice adds value.");
    lines.push("If split, dispatch one bounded helper before the main work. Do not fan out for appearance.");
    if (!strictStructuredOutput) lines.push("Explain the strategy and report every worker used. Workhorse attaches the actual model and effort to the result.");
  }
  if (input.missionIteration) {
    lines.push(`ADAPTIVE LOOP: Pass ${input.missionIteration.iteration} of ${input.missionIteration.maxIterations}`);
    lines.push("Acceptance:");
    input.missionIteration.acceptanceCriteria.forEach((criterion) => lines.push(`- ${criterion}`));
    lines.push("Required follow-up belongs to the parent mission loop. A leaf helper is only an optional bounded check.");
    lines.push("If that helper stops or leaves work incomplete, report continue with the remaining work; do not claim completion.");
    lines.push("Verify the acceptance criteria after the work. End with Mission status: complete, continue, or blocked, plus evidence or remaining work.");
  }
  if (input.debug) {
    lines.push("DEBUG EXECUTION:");
    lines.push("Establish evidence before edits. State expected versus observed behavior and reproduce the problem.");
    lines.push("Identify the actual source and runtime under test. In Git, report full HEAD, branch, working-tree state, and intended comparison base; a version label is not source identity.");
    lines.push("If source, runtime, or base is wrong, stop blocked with that mismatch. Preserve unrelated work.");
    lines.push("Isolate the cause, make the smallest authorized fix, then run the direct regression and relevant neighboring checks.");
    lines.push("Verify the real artifact or runtime when packaging, rendering, generated assets, or environment matters. Visually inspect rendered UI work.");
    lines.push("End with BASELINE, REPRODUCTION, CAUSE, CHANGE, VERIFICATION, HEAD, and STATUS. Complete requires verified requested behavior; otherwise report blocked with remaining work.");
  }
  lines.push("Do this slice only. Use list_dir / read_file on FOLDER. Quote real files.");
  if (input.paths?.length) {
    lines.push("Own only PATHS. Do not edit files outside PATHS; stop and report if an out-of-scope file must change.");
  }
  if (input.skills?.length) lines.push("Read every listed SKILL.md fully before acting.");
  if (input.verifyCommand?.trim()) lines.push("Run VERIFY before reporting complete and quote its literal exit status or last line.");
  lines.push("For one independent check, you may spawn one quick-route helper (read-only verification only), then await it. That helper cannot spawn again.");
  lines.push("Do not list bots or request another vendor. Do not ask the user. Do not review any other tree.");
  if (strictStructuredOutput) {
    lines.push("Return only TASK's exact structured output. Do not add strategy prose, markdown fences, finding receipts, or explanations outside its schema.");
  } else {
    lines.push("Return the report as plain text.");
    if (!input.debug) {
      lines.push(
        "When changing files or running checks, structure the report briefly with CAUSE_OR_FINDING, DECISIONS (key choices or fixes hit along the way), CHANGED_FILES, CHECKS_RUN (literal command + pass/fail, or 'not run' with why — never omit skipped checks), STATUS (complete|blocked), and REMAINING (if blocked).",
      );
    }
    lines.push("When you have review findings, append one fixed four-line receipt per finding so the desk can carry it without paraphrase:");
    lines.push("FINDING: critical|high|medium|low");
    lines.push("TITLE: <short finding>");
    lines.push("FILE: <repo-relative path:line>");
    lines.push("EVIDENCE: <one-line concrete evidence>");
  }
  lines.push("");
  lines.push("TASK:");
  lines.push(task);
  return lines.join("\n");
}

/**
 * The turn a model called workhorse_spawn_agent on: the user's own words and
 * this chat's pins, which together decide whether DESK_SPAWN_LAW was injected.
 * Both are already on the caller session, so nothing new has to be persisted.
 */
export type SpawnTurn = {
  text: string;
  /** User turns before this one, oldest first. A continuation reads them. */
  priorTexts?: readonly string[];
  crewModes?: readonly string[] | null;
  /** The chat's plan is still running, so this ask is already open. */
  planOpen?: boolean;
};

/**
 * That turn, read off the caller session. Both doors call this rather than
 * each picking their own last message: a queued prompt has not been through
 * composeVendorPrompt yet, so a queued "spawn two reviewers" sitting behind a
 * plain live turn never handed anybody the law and must not admit one.
 */
export function spawnTurnOf(
  session:
    | {
        messages?: ReadonlyArray<{ id?: string; role?: string; text?: string }> | null;
        queue?: ReadonlyArray<{ userMessageId?: string }> | null;
        crewModes?: readonly string[] | null;
        planRun?: { status?: string } | null;
      }
    | null
    | undefined,
): SpawnTurn {
  const messages = session?.messages ?? [];
  const queued = new Set((session?.queue ?? []).map((item) => item.userMessageId).filter(Boolean));
  const userTexts: string[] = [];
  for (const message of messages) {
    if (message?.role !== "user") continue;
    if (message.id && queued.has(message.id)) continue;
    userTexts.push(message.text ?? "");
  }
  const text = userTexts.length > 0 ? userTexts[userTexts.length - 1]! : "";
  return {
    text,
    priorTexts: userTexts.slice(0, -1),
    crewModes: session?.crewModes ?? undefined,
    planOpen: session?.planRun?.status === "running",
  };
}

export type SpawnAdmissionInput = {
  // `agentRun` is read here too: deskRoleOf uses it to spot an auditor parent.
  parent?: { parentId?: string | null; hidden?: boolean; projectId?: string | null; agentRun?: unknown } | null;
  projectFolder?: string;
  folder?: string;
  prompt: string;
  folderExists?: (path: string) => boolean;
  allowNested?: boolean;
  /**
   * The turn this spawn was asked on, read off the caller session with
   * `spawnTurnOf`. Every caller passes it. A door that forgets is refused,
   * because a turn nobody can produce carried nothing.
   */
  turn?: SpawnTurn;
  /**
   * The whole exempt set, and it is short. Today it is the Link harness
   * profile, which never opened with a desk core and so never had the law to
   * lose; each door works that out from the profile it runs under rather than
   * from anything the caller sent. A desk loop that ever spawns with no model
   * turn behind it says so here, and that is the only way in.
   *
   * Every other caller is a door a model can reach — workhorse_delegate, an
   * ask that resolves to a spawn, a mission continuation, a plan step — and
   * the law is read for all of them. Opt out, never opt in: the first cut of
   * this was a flag each door set to be held, and the doors that set nothing
   * were the hole.
   */
  deskLoop?: boolean;
};

export type SpawnAdmission = { ok: true; cwd: string } | { ok: false; error: string };

export function admitSpawn(input: SpawnAdmissionInput): SpawnAdmission {
  const parentRole = deskRoleOf(input.parent);
  if (parentRole === "auditor") return { ok: false, error: "Auditors cannot spawn." };
  if (parentRole === "helper") return { ok: false, error: WORKER_SPAWN_ERROR };
  if (parentRole === "worker" && !input.allowNested) return { ok: false, error: WORKER_SPAWN_ERROR };
  // An orchestrator's call is the perception. A phrase list cannot hear
  // "assign out the work to agents", and it cannot hear an implication.
  // Auditors, helpers, and workers stay limited above. The folder check below
  // still refuses an unbound spawn.
  if (isSpawnOnlyPrompt(input.prompt)) return { ok: false, error: SPAWN_ONLY_PROMPT_ERROR };
  const cwd = (input.folder ?? "").trim() || (input.projectFolder ?? "").trim();
  if (!cwd) return { ok: false, error: UNBOUND_SPAWN_ERROR };
  if (input.folderExists && !input.folderExists(cwd)) {
    return { ok: false, error: `Folder does not exist: ${cwd}` };
  }
  return { ok: true, cwd };
}

export function vendorDisplayName(provider: ProviderId): string {
  return { grok: "Grok", claude: "Claude", codex: "Codex", cursor: "Cursor", gemini: "Gemini", custom: "Custom" }[provider];
}

export function subagentLabel(provider: ProviderId, model: string, description?: string): string {
  const named = description?.trim();
  if (named) return named;
  const vendor = vendorDisplayName(provider);
  const short = model.replace(/^gpt-/, "").replace(/^grok-/, "");
  return short && short !== model ? `${vendor} · ${short}` : vendor;
}

/**
 * Keep the original slice clock when a checkpoint hits a still-running
 * worker. A finished worker sent on is a new run: a new id, and no score or
 * judge failure carried from the report it has yet to write.
 */
export function continueWorkerRun(
  run: AgentRun,
  input: { now: number; correlationId?: string },
): AgentRun {
  const keepClock = run.status === "running" && typeof run.startedAt === "number" && run.startedAt > 0;
  return {
    ...run,
    ...(keepClock ? {} : beginAssignmentBudget(run, {})),
    status: "running",
    startedAt: keepClock ? run.startedAt : input.now,
    finishedAt: undefined,
    error: undefined,
    ...(keepClock
      ? {}
      : {
          runId: uid("run"),
          verdict: undefined,
          judgeFailed: undefined,
          tokenBudget: undefined,
          usedTokens: undefined,
          budgetBaseline: undefined,
          outputTokensTotal: undefined,
          cacheTokensTotal: undefined,
          budgetPhase: undefined,
          budgetWarnedAt: undefined,
          budgetHandoffAt: undefined,
          missionTokenBudget: undefined,
          findings: undefined,
          leftInFolder: undefined,
        }),
    ...(input.correlationId ? { correlationId: input.correlationId } : {}),
  };
}

function isGrokBotHint(bot: CustomBotHint): boolean {
  return isGrokBotModel(bot.model) || isGrokBotName(bot.name);
}

function queryNamesGrokBot(query: string): boolean {
  return /\bgrok-bot\b|\bgrok bot\b/i.test(query);
}

function customBotHintModels(bot: CustomBotHint): string[] {
  return customBotModels(bot);
}

function approvedModelOnBot(bot: CustomBotHint, rawModel: string): string | undefined {
  const rawLower = rawModel.trim().toLowerCase();
  if (!rawLower) return bot.model;
  const canonical = canonicalCustomModelQuery(rawModel).toLowerCase();
  const models = customBotHintModels(bot);
  const byModel = models.find((item) => {
    const idLower = item.toLowerCase();
    const displayLower = modelName("custom", item).toLowerCase();
    return idLower === rawLower || idLower === canonical || displayLower === rawLower || displayLower === canonical;
  });
  if (byModel) return byModel;
  if (rawLower === bot.id.trim().toLowerCase() || rawLower === bot.name.trim().toLowerCase()) return bot.model;
  return undefined;
}

/** True when a custom bot is hosted on local/LAN/Tailscale hardware (never Grok Bot). */
export function isLocalCustomBot(
  bot: Pick<CustomBotHint, "baseUrl" | "routingProfile" | "routingProfiles"> | undefined,
): boolean {
  if (!bot) return false;
  if (bot.baseUrl && isGrokBotUrl(bot.baseUrl)) return false;
  if (bot.routingProfile?.local === true) return true;
  if (Object.values(bot.routingProfiles ?? {}).some((profile) => profile?.local === true)) return true;
  return Boolean(bot.baseUrl && (isLocalEndpoint(bot.baseUrl) || isPrivateOrTailnetHost(bot.baseUrl)));
}

/**
 * The resident model currently held in GPU memory on a single-slot multi-model
 * local host (e.g., DGX Spark). Parallel requests on that active model run
 * concurrently, whereas requesting another model forces a weight swap.
 */
type LocalSessionHint = Pick<Session, "provider" | "model" | "customBotId" | "archivedAt"> & {
  status?: Session["status"];
  agentRun?: Session["agentRun"];
};

export function activeLocalBotModel(
  bot: CustomBotHint | undefined,
  sessions: LocalSessionHint[],
  parent?: Pick<Session, "provider" | "customBotId" | "model"> | null,
): string | null {
  if (!bot || !isLocalCustomBot(bot) || customBotHintModels(bot).length <= 1) return null;
  if (parent?.provider === "custom" && parent.customBotId === bot.id && parent.model?.trim()) {
    return parent.model.trim();
  }
  const active = sessions.find(
    (session) =>
      typeof session.archivedAt !== "number" &&
      session.provider === "custom" &&
      session.customBotId === bot.id &&
      (session.status === "running" || session.agentRun?.status === "running") &&
      Boolean(session.model?.trim()),
  );
  return active?.model?.trim() || null;
}

/** Blocks spawning a different model onto an active single-resident multi-model local bot. */
export function localBotModelConflictError(input: {
  spec: { provider: ProviderId; model: string; customBotId?: string };
  customBots: CustomBotHint[] | undefined;
  sessions: LocalSessionHint[];
  parent?: Pick<Session, "provider" | "customBotId" | "model"> | null;
}): string | null {
  if (input.spec.provider !== "custom" || !input.spec.customBotId) return null;
  const bot = input.customBots?.find((item) => item.id === input.spec.customBotId);
  const resident = activeLocalBotModel(bot, input.sessions, input.parent);
  if (!resident || !bot) return null;
  const requested = input.spec.model.trim();
  if (!requested || requested.toLowerCase() === resident.toLowerCase()) return null;
  return `${bot.name} is currently serving ${resident}. Local multi-model hosts can run parallel workers on the active model (${resident}), but cannot spawn a different model (${requested}) without unloading weights. Spawn on ${resident} or pick another vendor.`;
}

/** Excludes conflicting alternate models on an active local multi-model custom bot while keeping the active resident model callable in parallel. */
export function filterLocalHostModelConflicts<
  T extends Pick<RoutingCandidate, "provider" | "model" | "customBotId">,
>(
  candidates: T[],
  customBots: CustomBotHint[] | undefined,
  sessions: LocalSessionHint[],
  parent?: Pick<Session, "provider" | "customBotId" | "model"> | null,
): T[] {
  if (!customBots?.length) return candidates;
  return candidates.filter(
    (candidate) =>
      localBotModelConflictError({
        spec: {
          provider: candidate.provider,
          model: candidate.model,
          customBotId: candidate.customBotId,
        },
        customBots,
        sessions,
        parent,
      }) === null,
  );
}

function resolveCustomBotModel(bot: CustomBotHint, rawModel: string, preferredFallback?: string | null): string {
  const trimmed = rawModel.trim();
  if (!trimmed) return preferredFallback?.trim() || bot.model;
  const approved = approvedModelOnBot(bot, trimmed);
  if (approved) return approved;
  const choices = customBotHintModels(bot).map((id) => {
    const display = modelName("custom", id);
    return display.toLowerCase() !== id.toLowerCase() ? `${display} (${id})` : id;
  });
  throw new Error(
    `Model ${trimmed} is not approved on ${bot.name}. Approved models: ${choices.join(", ")}.`,
  );
}

function matchCustomBot(bots: CustomBotHint[] | undefined, query: string): CustomBotHint | undefined {
  if (!bots?.length) return undefined;
  const lower = query.trim().toLowerCase();
  if (!lower) return undefined;
  const tokens = tokensOf(lower);
  const namesGrokBot = queryNamesGrokBot(lower);
  return bots.find((bot) => {
    if (isGrokBotHint(bot) && !namesGrokBot) return false;
    const name = bot.name.toLowerCase();
    const id = bot.id.toLowerCase();
    const models = customBotHintModels(bot).map((m) => m.toLowerCase());
    return (
      name === lower ||
      id === lower ||
      models.includes(lower) ||
      tokens.some((token) => token.length >= 3 && (name.includes(token) || models.some((m) => m.includes(token))))
    );
  });
}

/**
 * Naming it on purpose, as opposed to writing its name.
 *
 * matchCustomBot already refuses a bot the query only mentions, and its comment
 * says forbidding is not selecting. The inheritance guard did not use the same
 * standard: it asked only whether the words appeared. So a brief that said
 * "Provider must be grok/grok-4.6. Do not use Grok Bot" counted as naming the
 * bot, kept the parent's slot, and ran the slice on the one vendor it forbade.
 */
function namesGrokBotOnPurpose(query: string, bots: CustomBotHint[] | undefined): boolean {
  if (!queryNamesGrokBot(query)) return false;
  return isBareBotReference(query, bots);
}

/** A task may name a custom bot, but merely mentioning or forbidding one is not a selection. */
function isBareBotReference(query: string, bots: CustomBotHint[] | undefined): boolean {
  const bot = matchCustomBot(bots, query);
  if (!bot) return false;
  const meaningful = tokensOf(query).filter((token) => !VENDOR_FILLER.has(token));
  if (meaningful.length === 0 || meaningful.length > 4) return false;
  const hay = `${bot.name} ${customBotHintModels(bot).join(" ")} ${bot.id}`.toLowerCase();
  return meaningful.every((token) => hay.includes(token));
}

function exactCustomBot(bots: CustomBotHint[] | undefined, query: string): CustomBotHint | undefined {
  const lower = query.trim().toLowerCase();
  if (!lower) return undefined;
  const canonical = canonicalCustomModelQuery(query).toLowerCase();
  return bots?.find((bot) =>
    customBotHintModels(bot).some((model) => {
      const idLower = model.toLowerCase();
      const displayLower = modelName("custom", model).toLowerCase();
      return idLower === lower || idLower === canonical || displayLower === lower || displayLower === canonical;
    }),
  ) ?? bots?.find((bot) =>
    bot.id.toLowerCase() === lower ||
    bot.name.toLowerCase() === lower,
  );
}

/**
 * Cursor · API is the other leftover pool on the Cursor login. Fable, Opus,
 * GPT, and Gemini keep their Claude/Codex ids there; that is not a vendor
 * mismatch the way grok-4.6 on Codex is. A custom-bot id is a different login.
 */
function cursorHostsForeignModel(hint: { provider: ProviderId; model: string }): boolean {
  if (hint.provider === "custom" || hint.provider === "grok") return false;
  return cursorUsageLane(hint.model) === "other-models";
}

/** Resolve only an explicit model value; surrounding task copy must not influence identity. */
function explicitModelHint(
  rawModel: string,
  provider: ProviderId | null,
): { provider: ProviderId; model: string } | null {
  const raw = rawModel.trim();
  if (!raw) return null;
  if (provider) {
    const canonical = normalizeModelId(provider, raw);
    if (canonical !== raw) return { provider, model: canonical };
    const onVendor = findChoiceOnProvider(provider, raw);
    if (onVendor) return { provider, model: onVendor.model };
    const exact = findChoice(raw);
    if (exact && provider === "cursor" && cursorHostsForeignModel(exact)) {
      const listed = findChoiceOnProvider("cursor", exact.model);
      return { provider: "cursor", model: listed?.model ?? exact.model };
    }
    if (exact) return { provider: exact.provider, model: exact.model };
    return isBareVendorOrModel(raw) ? resolveModelHint(raw) : null;
  }
  const legacyGrok = normalizeModelId("grok", raw);
  if (legacyGrok !== raw) return { provider: "grok", model: legacyGrok };
  const exact = findChoice(raw);
  if (exact) return { provider: exact.provider, model: exact.model };
  return isBareVendorOrModel(raw) ? resolveModelHint(raw) : null;
}

export function resolveSpawnSpec(
  input: SpawnRequest,
  sessions: Array<
    Pick<Session, "id" | "title" | "provider" | "model" | "effort" | "customBotId" | "archivedAt"> & {
      status?: Session["status"];
      agentRun?: Session["agentRun"];
    }
  >,
  parent?: Pick<Session, "provider" | "effort" | "customBotId" | "model"> | null,
  customBots?: CustomBotHint[],
): ResolvedSpawn {
  const listed = sessions
    .filter((session) => typeof session.archivedAt !== "number")
    .map((session) => ({
      id: session.id,
      title: session.title,
      projectId: null,
      projectName: null,
      model: session.model,
      status: "idle",
      archived: false,
      preview: "",
      messageCount: 0,
      provider: session.provider,
    }));
  const chat = input.chat?.trim() ?? "";
  const explicit = parseProviderId(input.provider);
  const rawModel = input.model?.trim() ?? "";
  // A custom bot's exact model is an address, not a stock-model nickname.
  // Resolve it before resolveModelHint: that fuzzy helper intentionally sees
  // "grok-bot" as Grok-shaped language and otherwise turns the explicit
  // custom handoff into custom/grok-4.6 with no customBotId. The callability
  // gate then cannot find the bot row even though capacity just listed it.
  const assignedCustom = (input.customBotId
    ? customBots?.find((bot) => bot.id === input.customBotId)
    : undefined) ??
    ((!explicit || explicit === "custom")
      ? exactCustomBot(customBots, rawModel) ?? (chat ? exactCustomBot(customBots, chat) : undefined)
      : undefined);
  if (assignedCustom && explicit !== "grok") {
    const resident = activeLocalBotModel(assignedCustom, sessions, parent);
    const parentModel = parent?.provider === "custom" && parent.customBotId === assignedCustom.id ? parent.model : undefined;
    const resolvedModel = resolveCustomBotModel(assignedCustom, rawModel, resident ?? parentModel);
    return {
      provider: "custom",
      model: resolvedModel,
      customBotId: assignedCustom.id,
      effort: withEffort(
        "custom",
        resolvedModel,
        parseEffort(input.effort ?? "") ?? parent?.effort ?? "medium",
      ),
      title: subagentLabel("custom", resolvedModel, input.description || assignedCustom.name),
    };
  }
  const modelHint = explicitModelHint(rawModel, explicit);
  if (
    explicit &&
    explicit !== "custom" &&
    modelHint &&
    modelHint.provider !== explicit &&
    !(explicit === "cursor" && cursorHostsForeignModel(modelHint)) &&
    !findChoiceOnProvider(explicit, rawModel) &&
    !findChoiceOnProvider(explicit, modelHint.model)
  ) {
    throw new Error(`Model ${rawModel} belongs to ${modelHint.provider}, not ${explicit}.`);
  }
  const chatHint = chat && isBareVendorOrModel(chat) ? resolveModelHint(chat) : null;
  const named = modelHint ?? chatHint;
  const namedStock = named && named.provider !== "custom" ? named : null;
  const stockPick = Boolean((explicit && explicit !== "custom") || namedStock);

  const match = chat && !namedStock ? findSession(listed as SessionSnapshot[], chat) : null;
  const matched = match ? sessions.find((session) => session.id === match.id) : undefined;
  if (matched && !stockPick) {
    return {
      provider: matched.provider,
      model: matched.model,
      customBotId: matched.customBotId,
      effort: withEffort(matched.provider, matched.model, parseEffort(input.effort ?? "") ?? matched.effort),
      title: subagentLabel(matched.provider, matched.model, input.description || matched.title),
    };
  }

  const custom = !stockPick
    ? exactCustomBot(customBots, rawModel) ??
      (!rawModel || explicit === "custom"
        ? (() => {
            const query = [input.chat, input.description].filter(Boolean).join(" ");
            return isBareBotReference(query, customBots) ? matchCustomBot(customBots, query) : undefined;
          })()
        : undefined)
    : undefined;
  if (custom) {
    const resident = activeLocalBotModel(custom, sessions, parent);
    const parentModel = parent?.provider === "custom" && parent.customBotId === custom.id ? parent.model : undefined;
    const resolvedModel = resolveCustomBotModel(custom, rawModel, resident ?? parentModel);
    return {
      provider: "custom",
      model: resolvedModel,
      customBotId: custom.id,
      effort: withEffort("custom", resolvedModel, parseEffort(input.effort ?? "") ?? parent?.effort ?? "medium"),
      title: subagentLabel("custom", resolvedModel, input.description || custom.name),
    };
  }

  const namedGrokBot =
    isGrokBotModel(rawModel) ||
    isGrokBotName(rawModel) ||
    isGrokBotModel(chat) ||
    isGrokBotName(chat) ||
    namesGrokBotOnPurpose(`${chat} ${input.description ?? ""}`, customBots);
  const parentIsGrokBot =
    parent?.provider === "custom" &&
    (isGrokBotModel(parent.model ?? "") ||
      Boolean(customBots?.some((bot) => bot.id === parent.customBotId && isGrokBotHint(bot))));
  // Grok Bot may call, analyze, and dispatch from its own chat. An unnamed
  // child is a worker slice, so it must not inherit the grok-bot slot.
  const inheritParent = !(parentIsGrokBot && !namedGrokBot);
  const parentCustom =
    inheritParent && !stockPick && parent?.provider === "custom" && (!explicit || explicit === "custom")
      ? customBots?.find((bot) => bot.id === parent.customBotId) ??
        customBots?.find((bot) => bot.model === parent.model) ??
        customBots?.[0]
      : undefined;
  if (parentCustom) {
    const resident = activeLocalBotModel(parentCustom, sessions, parent);
    const parentModel =
      parent?.provider === "custom" && (!parent.customBotId || parent.customBotId === parentCustom.id)
        ? parent.model?.trim()
        : undefined;
    const resolvedModel = rawModel || resident || parentModel || parentCustom.model;
    return {
      provider: "custom",
      model: resolvedModel,
      customBotId: parentCustom.id,
      effort: withEffort("custom", resolvedModel, parseEffort(input.effort ?? "") ?? parent?.effort ?? "medium"),
      title: subagentLabel("custom", resolvedModel, input.description || parentCustom.name),
    };
  }

  const hinted = namedStock ?? named;
  const provider = explicit ?? hinted?.provider ?? (inheritParent ? parent?.provider : undefined) ?? "grok";
  const model =
    (modelHint?.provider === provider ? modelHint.model : "") ||
    (explicit && !rawModel ? defaultModel(provider).id : hinted?.model) ||
    (rawModel ? normalizeModelId(provider, rawModel) : defaultModel(provider).id);
  return {
    provider,
    model,
    effort: withEffort(provider, model, parseEffort(input.effort ?? "") ?? parent?.effort ?? "medium"),
    title: subagentLabel(provider, model, input.description),
  };
}

/** Routing evidence is truthful only when the route is the worker that actually ran. */
export function routingDecisionMatchesSpawn(
  decision: Pick<RoutingDecision, "provider" | "model" | "customBotId"> | null | undefined,
  spec: Pick<ResolvedSpawn, "provider" | "model" | "customBotId">,
): boolean {
  return Boolean(
    decision &&
      decision.provider === spec.provider &&
      decision.model === spec.model &&
      (decision.customBotId ?? undefined) === (spec.customBotId ?? undefined),
  );
}

export function shouldSpawnInsteadOfAsk(chat: string, sessions: SessionSnapshot[]): boolean {
  if (findSession(sessions, chat)) return false;
  return resolveModelHint(chat) !== null;
}

export function formatSubagentPrompt(fromTitle: string, text: string, folder = ""): string {
  return formatWorkerPrompt({ fromTitle, text, folder });
}

/** Settle the ask that owns this assistant, never a historical peer from another turn. */
export function withFinishedTurnSubagentStatus(
  sessions: Session[],
  childId: string,
  status: string,
  assistantId: string | undefined,
): Session[] {
  const child = sessions.find((session) => session.id === childId);
  const assistantIndex = child?.messages.findIndex((message) => message.id === assistantId) ?? -1;
  const user = assistantIndex >= 0
    ? [...child!.messages.slice(0, assistantIndex)].reverse().find((message) => message.role === "user")
    : undefined;
  if (user?.kind === "peer") {
    return withSubagentStatus(sessions, childId, status,
      user.correlationId ? { correlationId: user.correlationId } : undefined);
  }
  // Delegated workers still settle their parent link on ordinary worker turns.
  return child?.parentId ? withSubagentStatus(sessions, childId, status) : sessions;
}

export function withSubagentStatus(
  sessions: Session[],
  childId: string,
  status: string,
  match?: { correlationId?: string; toolCallId?: string },
): Session[] {
  const correlationId = match?.correlationId?.trim() ?? "";
  const toolCallId = match?.toolCallId?.trim() ?? "";
  return sessions.map((session) => {
    if (!session.messages.some((message) => message.kind === "subagent" && message.subagentSessionId === childId)) {
      return session;
    }
    return {
      ...session,
      messages: session.messages.map((message) => {
        if (message.kind !== "subagent" || message.subagentSessionId !== childId) return message;
        if (correlationId && message.correlationId && message.correlationId !== correlationId) return message;
        if (toolCallId && message.toolCallId && message.toolCallId !== toolCallId) return message;
        return { ...message, toolStatus: status };
      }),
    };
  });
}

export function descendantSessionIds(sessions: Pick<Session, "id" | "parentId">[], parentId: string): string[] {
  const found = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const session of sessions) {
      if (!session.parentId || found.has(session.id)) continue;
      if (session.parentId === parentId || found.has(session.parentId)) {
        found.add(session.id);
        changed = true;
      }
    }
  }
  return [...found];
}

/** What builds before the `interrupted` status wrote for the same thing. */
export const LEGACY_INTERRUPTED_ERROR = "Subagent was interrupted when Workhorse exited.";

export function normalizeMissionIteration(raw: unknown): MissionIteration | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const row = raw as Partial<MissionIteration>;
  if (row.mode !== "adaptive" || typeof row.id !== "string" || !row.id.trim()) return undefined;
  if (typeof row.objective !== "string" || !row.objective.trim()) return undefined;
  const iteration = typeof row.iteration === "number" ? Math.floor(row.iteration) : 0;
  const maxIterations = typeof row.maxIterations === "number" ? Math.floor(row.maxIterations) : 0;
  if (iteration < 1 || maxIterations < 2 || iteration > maxIterations || maxIterations > 8) return undefined;
  const acceptanceCriteria = Array.isArray(row.acceptanceCriteria)
    ? row.acceptanceCriteria.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).map((item) => item.trim())
    : [];
  if (acceptanceCriteria.length === 0) return undefined;
  return {
    id: row.id.trim(),
    mode: "adaptive",
    objective: row.objective.trim(),
    acceptanceCriteria,
    iteration,
    maxIterations,
    previousWorkerIds: Array.isArray(row.previousWorkerIds)
      ? [...new Set(row.previousWorkerIds.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).map((item) => item.trim()))]
      : [],
    phase:
      row.phase === "scout" || row.phase === "review" || row.phase === "approve" || row.phase === "build"
        ? row.phase
        : "scout",
    ...(row.clearance &&
    typeof row.clearance === "object" &&
    (row.clearance.phase === "scout" || row.clearance.phase === "review" || row.clearance.phase === "approve") &&
    typeof row.clearance.clearedAt === "number" &&
    row.clearance.clearedBy === "human"
      ? {
          clearance: {
            phase: row.clearance.phase,
            clearedAt: row.clearance.clearedAt,
            clearedBy: "human" as const,
          },
        }
      : {}),
    ...(typeof row.tokenBudget === "number" && row.tokenBudget > 0 ? { tokenBudget: Math.floor(row.tokenBudget) } : {}),
    ...(typeof row.maxCostUsd === "number" && Number.isFinite(row.maxCostUsd) && row.maxCostUsd > 0
      ? { maxCostUsd: row.maxCostUsd }
      : {}),
    ...(typeof row.maxTokens === "number" && Number.isFinite(row.maxTokens) && row.maxTokens > 0
      ? { maxTokens: Math.floor(row.maxTokens) }
      : {}),
  };
}

const CAMPAIGN_PHASES: CampaignPhase[] = ["scout", "review", "approve", "build"];

export function nextCampaignPhase(phase: unknown): CampaignPhase | undefined {
  const index = (CAMPAIGN_PHASES as unknown[]).indexOf(phase);
  if (index < 0) return undefined;
  return CAMPAIGN_PHASES[Math.min(index + 1, CAMPAIGN_PHASES.length - 1)];
}

/**
 * Missions run without a click. Steve, 2026-08-29: the desk never asks a human
 * to approve a campaign phase. What remains is forgery rejection: a payload
 * claiming the build phase must match the desk's own mission state, because
 * build is where workers write.
 */
/**
 * Workers whose persisted runtime limit has passed.
 *
 * The desk no longer stops a worker on that clock. A timeoutSeconds on spawn is
 * ignored the same way a tokenBudget is: spend stays on the meter, the worker
 * runs until it finishes or is cancelled. This helper still names the ids so a
 * saved timeoutMs can be read; nothing in the desk uses it as a kill list.
 */
export function expiredWorkerIds(
  sessions: Array<{
    id?: unknown;
    agentRun?: { status?: unknown; startedAt?: unknown; timeoutMs?: unknown } | undefined;
  }>,
  now: number,
): string[] {
  const expired: string[] = [];
  for (const session of sessions) {
    const id = typeof session.id === "string" ? session.id : "";
    const run = session.agentRun;
    if (!id || !run || run.status !== "running") continue;
    const timeoutMs = typeof run.timeoutMs === "number" ? run.timeoutMs : 0;
    const startedAt = typeof run.startedAt === "number" ? run.startedAt : 0;
    if (timeoutMs <= 0 || startedAt <= 0) continue;
    if (now - startedAt <= timeoutMs) continue;
    expired.push(id);
  }
  return expired;
}

/** How often the desk checks. Short enough to be honest about the limit, cheap enough to ignore. */
export const WORKER_DEADLINE_SWEEP_MS = 15_000;

export function campaignGateError(
  mission: MissionIteration | undefined,
  desk?: MissionIteration,
): string | undefined {
  if (!mission || mission.phase !== "build") return undefined;
  const matchingDesk = desk?.id === mission.id && desk.iteration === mission.iteration && desk.phase === "build";
  return matchingDesk ? undefined : "Campaign build requires matching desk state before a worker can start.";
}

/** Ignore markers supplied by a caller; only a matching manifest already on the desk can clear a gate. */
export function missionForDeskSpawn(
  requested: MissionIteration | undefined,
  desk: MissionIteration | undefined,
): MissionIteration | undefined {
  if (!requested) return undefined;
  const clean = { ...requested, clearance: undefined };
  const matchingDesk = desk?.id === requested.id && desk.iteration === requested.iteration;
  if (requested.phase === "build") {
    // Build is honoured only when the desk itself holds it; anything else runs
    // one phase back. Nothing grants clearance any more, so none is read.
    if (!matchingDesk || desk.phase !== "build") return { ...clean, phase: "approve" };
    return clean;
  }
  // A clearance persisted from the gated era buys nothing: the click is gone,
  // and phases advance only by passes completing.
  return clean;
}

const BUDGET_PHASES: BudgetPhase[] = ["produce", "verify", "handoff", "exhausted"];
const EXECUTION_OWNERS: ExecutionOwner[] = ["workhorse", "parent"];
const RUN_EVENT_TYPES: AgentRunEvent["type"][] = [
  "budget-warn",
  "budget-verify",
  "budget-handoff",
  "budget-exceeded",
  "takeover",
];

function normalizeBudgetPhase(value: unknown): BudgetPhase | undefined {
  return typeof value === "string" && (BUDGET_PHASES as string[]).includes(value) ? (value as BudgetPhase) : undefined;
}

function normalizeExecutionOwner(value: unknown): ExecutionOwner | undefined {
  return typeof value === "string" && (EXECUTION_OWNERS as string[]).includes(value)
    ? (value as ExecutionOwner)
    : undefined;
}

function normalizeRunEvents(raw: unknown): AgentRunEvent[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const events = raw.flatMap((item): AgentRunEvent[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Partial<AgentRunEvent>;
    if (typeof row.at !== "number" || typeof row.detail !== "string" || !row.detail.trim()) return [];
    if (typeof row.type !== "string" || !(RUN_EVENT_TYPES as string[]).includes(row.type)) return [];
    return [{ at: row.at, type: row.type as AgentRunEvent["type"], detail: row.detail.trim() }];
  });
  return events.length > 0 ? events.slice(-20) : undefined;
}

export function appendRunEvent(run: AgentRun, event: AgentRunEvent): AgentRun {
  return { ...run, events: [...(run.events ?? []), event].slice(-20) };
}

export function markExecutionTakeover(run: AgentRun, reason: string, at = Date.now()): AgentRun {
  if (run.executionOwner === "parent") return run;
  const detail = reason.trim() || "Parent took over this run.";
  return appendRunEvent(
    {
      ...run,
      executionOwner: "parent",
      takeoverReason: detail,
      takeoverAt: at,
    },
    { at, type: "takeover", detail },
  );
}

/**
 * Record that the parent finished Workhorse-assigned work itself.
 * A recorded fact plus a visible notice — not a lock.
 */
export function recordParentTakeover(
  sessions: Session[],
  parentId: string,
  reason: string,
  at = Date.now(),
): Session[] {
  const parent = sessions.find((session) => session.id === parentId);
  if (!parent || (parent.hidden && parent.agentRun)) return sessions;
  const crew = sessions.filter((session) => session.parentId === parentId && session.agentRun);
  if (crew.length === 0 && !parent.lineup?.rows.length) return sessions;
  const detail = reason.trim() || "Parent applied shell or patch changes after handing the work to Workhorse.";
  const text =
    detail === "Parent applied shell or patch changes after handing the work to Workhorse."
      ? "This chat took the work back."
      : `Parent took over: ${detail}`;
  const notice = (): ChatMessage => ({
    id: uid("msg"),
    role: "system",
    text,
    createdAt: at,
  });
  const takeoverNotice = (message: ChatMessage) =>
    message.role === "system" &&
    (message.text.startsWith("Parent took over:") || message.text === "This chat took the work back.");
  let changed = false;
  const next = sessions.map((session) => {
    if (session.id === parentId) {
      const run = session.agentRun ? markExecutionTakeover(session.agentRun, detail, at) : session.agentRun;
      const already = session.messages.some(takeoverNotice);
      changed = true;
      return {
        ...session,
        ...(run ? { agentRun: run } : {}),
        messages: already ? session.messages : [...session.messages, notice()],
      };
    }
    if (session.parentId === parentId && session.agentRun && session.agentRun.executionOwner !== "parent") {
      changed = true;
      const already = session.messages.some(takeoverNotice);
      return {
        ...session,
        agentRun: markExecutionTakeover(session.agentRun, detail, at),
        messages: already ? session.messages : [...session.messages, notice()],
      };
    }
    return session;
  });
  return changed ? next : sessions;
}

export function crewHasParentTakeover(sessions: Pick<Session, "parentId" | "agentRun">[], parentId: string): boolean {
  return sessions.some(
    (session) => session.parentId === parentId && session.agentRun?.executionOwner === "parent",
  );
}

export type MissionContinuationDecision =
  | { ok: true; mission: MissionIteration }
  | { ok: false; error: string };

/**
 * Role of a worker inside a mission pass. Coordinator carries the mission
 * manifest, implementers share the same parent and pass, and supporting
 * reviewers are siblings spawned without adaptive metadata — they may
 * legitimately lack `agentRun.mission`, so requiring it on every passed-in
 * worker would reject a valid continuation.
 */
export type MissionParticipantRole = "coordinator" | "implementer" | "supporting-reviewer";

export type MissionParticipant = {
  sessionId: string;
  role: MissionParticipantRole;
};

/**
 * Classify each worker id as coordinator, implementer, or supporting reviewer.
 * The coordinator is the one (or one of the ones) that carries the mission
 * metadata for this pass; implementers are siblings with matching metadata;
 * supporting reviewers are siblings with no mission field of their own.
 */
export function classifyMissionParticipants(
  sessions: Session[],
  parentId: string,
  workerIds: string[],
  missionId: string,
  iteration: number,
): MissionParticipant[] {
  return workerIds.map((id) => {
    const session = sessions.find((row) => row.id === id);
    if (!session || session.parentId !== parentId) {
      return { sessionId: id, role: "supporting-reviewer" as const };
    }
    const ownMission = session.agentRun?.mission;
    if (ownMission && ownMission.id === missionId && ownMission.iteration === iteration) {
      // Two coordinator markers today: mission metadata, or being the first
      // declared worker of this pass. The first declared worker is treated as
      // the coordinator so a future revision can store the manifest in just
      // one place instead of duplicating it on every implementer.
      return { sessionId: id, role: "coordinator" as const };
    }
    if (ownMission && ownMission.id !== missionId) {
      // From a different mission; we cannot accept it under this continuation.
      return { sessionId: id, role: "supporting-reviewer" as const };
    }
    // No mission metadata but parentId matches: a reviewer that joined this
    // pass without carrying adaptive metadata. Accept it.
    return { sessionId: id, role: "supporting-reviewer" as const };
  });
}

/**
 * Resolve the mission manifest for a parent. The coordinator is the only
 * place adaptive metadata is required; implementers and supporting reviewers
 * are accepted on parentId alone. If no coordinator is present, the call is
 * not a valid adaptive pass.
 */
export function resolveMissionManifest(
  sessions: Session[],
  parentId: string,
  workerIds: string[],
  previousIteration?: number,
): { mission: MissionIteration; coordinatorId: string } | { error: string } {
  if (workerIds.length === 0) return { error: "previous worker ids are required" };
  const workers = workerIds.map((id) => sessions.find((session) => session.id === id));
  if (workers.some((worker) => !worker || worker.parentId !== parentId)) {
    return { error: "unknown worker in this mission" };
  }
  const coordinator = workers.find((worker) => worker?.agentRun?.mission?.mode === "adaptive");
  if (!coordinator || !coordinator.agentRun?.mission) {
    return { error: "sequential mode was not enabled for this mission" };
  }
  const first = coordinator.agentRun.mission;
  // Every implementer that does carry metadata must agree with the coordinator.
  for (const worker of workers) {
    const own = worker?.agentRun?.mission;
    if (!own) continue; // supporting reviewer; allowed
    if (own.id !== first.id || own.iteration !== first.iteration) {
      return { error: "workers are not from one mission pass" };
    }
    if (own.maxIterations !== first.maxIterations || own.objective !== first.objective || JSON.stringify(own.acceptanceCriteria) !== JSON.stringify(first.acceptanceCriteria)) {
      return { error: "workers do not share one mission contract" };
    }
  }
  if (typeof previousIteration === "number" && first.iteration !== Math.floor(previousIteration)) {
    return {
      error: `previousPass ${Math.floor(previousIteration)} does not match the selected workers' pass ${first.iteration}; call workhorse_agent_status for the latest terminal worker ids, then retry with previousPass ${first.iteration}`,
    };
  }
  return { mission: first, coordinatorId: coordinator.id };
}

/**
 * Every worker the desk seated in that mission pass: the caller's ids plus
 * every sibling on the same parent carrying the same mission id and
 * iteration. Phase, running and unfinished checks read the wave, so a caller
 * cannot shape the verdict by choosing which workers to mention.
 */
export function missionWave(
  sessions: Session[],
  parentId: string,
  ids: readonly string[],
  mission: { id: string; iteration: number },
): string[] {
  const bearing = sessions.filter(
    (session) =>
      session.parentId === parentId &&
      session.agentRun?.mission?.id === mission.id &&
      session.agentRun?.mission?.iteration === mission.iteration,
  );
  // A supporting worker the parent ran during the pass may carry no mission
  // metadata at all (a plain delegation beside the coordinator). It is still
  // part of what the desk ran for that pass, so it counts from the moment the
  // pass began. Anything that started before the pass belongs to an earlier
  // one and is left out.
  const passStart = bearing.reduce(
    (min, session) => Math.min(min, session.agentRun?.startedAt ?? Number.POSITIVE_INFINITY),
    Number.POSITIVE_INFINITY,
  );
  // The window closes when the next pass begins: the earliest start of any
  // same-parent worker carrying this mission at a later iteration. A helper of
  // a later pass must not make this one look unfinished or still running.
  const passEnd = sessions.reduce((min, session) => {
    const run = session.agentRun;
    if (session.parentId !== parentId || run?.mission?.id !== mission.id) return min;
    if ((run.mission?.iteration ?? 0) <= mission.iteration || typeof run.startedAt !== "number") return min;
    return Math.min(min, run.startedAt);
  }, Number.POSITIVE_INFINITY);
  const plain = sessions.filter(
    (session) =>
      session.parentId === parentId &&
      !session.agentRun?.mission &&
      typeof session.agentRun?.startedAt === "number" &&
      session.agentRun.startedAt >= passStart &&
      session.agentRun.startedAt < passEnd,
  );
  return [...new Set([...ids, ...bearing.map((session) => session.id), ...plain.map((session) => session.id)])];
}

/**
 * Every worker that belongs to the mission, pass one up to the pass named. It
 * is the wave of each pass unioned, so a plain sibling that ran beside a
 * coordinator is counted with it.
 */
export function missionMembers(
  sessions: Session[],
  parentId: string,
  mission: { id: string; iteration: number },
): string[] {
  const ids = new Set<string>();
  for (let pass = 1; pass <= mission.iteration; pass += 1) {
    for (const id of missionWave(sessions, parentId, [], { id: mission.id, iteration: pass })) ids.add(id);
  }
  return [...ids];
}

/** Mission spend, summed in the shape one worker's spend already reports. */
export type MissionSpend = {
  tokens: number;
  costUsd: number;
  /** False when the ledger priced none of the mission's workers. */
  costKnown: boolean;
  /** How many of the mission's workers the ledger holds anything for. */
  workers: number;
};

/**
 * What the mission has cost across every worker that belongs to it. Usage
 * lands at turn end, so this is whatever the desk has recorded when the next
 * pass is about to start. A worker the meter never priced adds no dollars; its
 * tokens still count.
 */
export function missionSpend(
  sessions: Session[],
  parentId: string,
  mission: { id: string; iteration: number },
  usage?: UsageEvent[],
): MissionSpend {
  return missionMembers(sessions, parentId, mission).reduce<MissionSpend>(
    (sum, id) => {
      const spend = sessionSpend(usage, id);
      if (!spend) return sum;
      return {
        tokens: sum.tokens + spend.tokens,
        costUsd: sum.costUsd + (spend.costUsd ?? 0),
        costKnown: sum.costKnown || spend.costUsd !== undefined,
        workers: sum.workers + 1,
      };
    },
    { tokens: 0, costUsd: 0, costKnown: false, workers: 0 },
  );
}

function missionCap(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return undefined;
  return value;
}

/**
 * The tighter of two ceilings, which is how a cap may be narrowed and never
 * widened. One side missing leaves the other standing.
 */
export function lowerMissionCap(left: unknown, right: unknown): number | undefined {
  const first = missionCap(left);
  const second = missionCap(right);
  if (first === undefined) return second;
  if (second === undefined) return first;
  return Math.min(first, second);
}

/**
 * The two ceilings this pass runs under: the call's own number, with any raise
 * this continuation asked for, held under the field the person typed on the
 * chat. A raise lifts the call's number as far as the person's ceiling and no
 * further; where the person left the field blank it lifts freely.
 */
export function missionCapsFor(
  mission: Pick<MissionIteration, "maxCostUsd" | "maxTokens">,
  raise?: MissionCaps,
  desk?: MissionCaps,
): MissionCaps {
  const maxCostUsd = lowerMissionCap(missionCap(raise?.maxCostUsd) ?? mission.maxCostUsd, desk?.maxCostUsd);
  const maxTokens = lowerMissionCap(missionCap(raise?.maxTokens) ?? mission.maxTokens, desk?.maxTokens);
  return {
    ...(maxCostUsd === undefined ? {} : { maxCostUsd }),
    ...(maxTokens === undefined ? {} : { maxTokens }),
  };
}

/** How every cap refusal opens, so a caller can tell a stop from a bad call. */
export const MISSION_CAP_PREFIX = "mission cap reached:";

/**
 * The stop before the next pass starts. Undefined means the pass may start.
 * Dollars are read before tokens, so a mission over both says what the money
 * did. A mission with no cap is never stopped. The desk still never stops a
 * worker mid-turn on either ceiling.
 */
export function missionCapError(input: {
  sessions: Session[];
  parentId: string;
  mission: Pick<MissionIteration, "id" | "iteration" | "maxCostUsd" | "maxTokens">;
  usage?: UsageEvent[];
  raise?: MissionCaps;
  /** The ceilings the person set under Mission on this chat. */
  desk?: MissionCaps;
}): string | undefined {
  const caps = missionCapsFor(input.mission, input.raise, input.desk);
  if (caps.maxCostUsd === undefined && caps.maxTokens === undefined) return undefined;
  const spend = missionSpend(input.sessions, input.parentId, input.mission, input.usage);
  if (caps.maxCostUsd !== undefined && spend.costUsd >= caps.maxCostUsd) {
    return `${MISSION_CAP_PREFIX} $${spend.costUsd.toFixed(2)} of $${caps.maxCostUsd.toFixed(2)}`;
  }
  if (caps.maxTokens !== undefined && spend.tokens >= caps.maxTokens) {
    return `${MISSION_CAP_PREFIX} ${spend.tokens} of ${caps.maxTokens} tokens`;
  }
  return undefined;
}

export function nextMissionIteration(
  sessions: Session[],
  parentId: string,
  previousWorkerIds: string[],
  previousIteration?: number,
  /**
   * A caller asking to CONTINUE may carry on past a worker that ended badly:
   * one dead worker must not strand a mission's id, pass count and acceptance
   * criteria forever. Phase derivation must not, because the desk holding a
   * mission at a phase is what forgery rejection rests on — a pass nobody
   * finished is not proof the desk reached the next one.
   */
  options?: {
    allowUnfinished?: boolean;
    /** The desk ledger. Pass it and the mission's cost cap is read here. */
    usage?: UsageEvent[];
    /** New ceilings this continuation asked for. A higher one resumes the mission. */
    raise?: MissionCaps;
    /**
     * The ceilings the person set under Mission on the parent chat. A raise is
     * held under them, so a continuation cannot lift a cap the person set.
     */
    deskCaps?: MissionCaps;
  },
): MissionContinuationDecision {
  const ids = [...new Set(previousWorkerIds.map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) return { ok: false, error: "previous worker ids are required" };
  const manifest = resolveMissionManifest(sessions, parentId, ids, previousIteration);
  if ("error" in manifest) return { ok: false, error: manifest.error };
  const first = manifest.mission;
  if (ids.some((id) => !sessions.find((session) => session.id === id && session.parentId === parentId))) {
    return { ok: false, error: "unknown worker in this mission" };
  }
  if (missionWave(sessions, parentId, ids, first).some((id) => sessions.find((session) => session.id === id)?.agentRun?.status === "running")) {
    return { ok: false, error: "previous mission pass is still running" };
  }
  // A pass that ENDED badly is not a reason to end the mission. It used to be:
  // an interrupted worker refused the continuation, and no tool could resume
  // one, so the caller was told to do something it had no way to do. The
  // mission's id, pass count and acceptance criteria were stranded with it.
  // A continuation may carry on and inherit that work; deriving a phase may
  // not, because the desk holding a mission at a phase is what stops a caller
  // forging the build phase.
  // Anything short of completed is unfinished: interrupted, failed, timed out,
  // cancelled, over budget. Deriving a phase from any of them would let a
  // caller claim a phase the desk never reached.
  // The wave is the desk's own record of that pass, not the caller's list. A
  // caller who names only the sibling that completed must not earn the next
  // phase for a wave whose reviewer failed; the omitted worker still counts.
  const wave = missionWave(sessions, parentId, ids, first);
  const unfinished = wave.filter((id) => sessions.find((session) => session.id === id)?.agentRun?.status !== "completed");
  if (!options?.allowUnfinished && unfinished.length > 0) {
    return { ok: false, error: "that pass did not finish; continue the mission to pick its work up" };
  }
  const latest = sessions
    .filter((session) => session.parentId === parentId && session.agentRun?.mission?.id === first.id)
    .reduce((max, session) => Math.max(max, session.agentRun?.mission?.iteration ?? 0), 0);
  if (latest > first.iteration) return { ok: false, error: "this mission pass already continued" };
  if (first.iteration >= first.maxIterations) return { ok: false, error: "mission iteration limit reached" };
  // A phase is earned by finishing it. A continuation that carries a dead
  // worker's slice forward re-runs the SAME phase; only a pass every worker
  // completed moves the mission on. Without this a failed approve pass rolled
  // straight into build, which is the forgery the campaign gate exists to stop.
  const phase = unfinished.length > 0 ? first.phase : nextCampaignPhase(first.phase);
  if (!phase) return { ok: false, error: "mission campaign phase is missing or invalid" };
  // Last gate, because it is a stop before the next pass starts. The caller
  // hands the ledger in, so this reads what the desk has recorded, and a
  // continuation that raised the ceiling is measured against the new one, up
  // to the person's ceiling, which no raise reaches past.
  const caps = missionCapsFor(first, options?.raise, options?.deskCaps);
  const capped = missionCapError({
    sessions,
    parentId,
    mission: first,
    usage: options?.usage,
    raise: options?.raise,
    desk: options?.deskCaps,
  });
  if (capped) return { ok: false, error: capped };
  return {
    ok: true,
    mission: {
      ...first,
      iteration: first.iteration + 1,
      previousWorkerIds: wave,
      phase,
      clearance: undefined,
      maxCostUsd: caps.maxCostUsd,
      maxTokens: caps.maxTokens,
    },
  };
}

/**
 * Nested helpers stay shared. An explicit isolation wins. When isolation is
 * omitted, the child follows the parent chat's workspace: an isolated
 * worktree parent mints a worktree; a local parent stays in that folder.
 * Without a parent, omitted isolation stays worktree so persisted runs and
 * callers with no environment keep the old default.
 */
export function resolveWorkerIsolation(input: {
  isolation?: string | null;
  nested?: boolean;
  parentEnvironment?: Session["environment"];
} = {}): "worktree" | "shared" {
  if (input.nested) return "shared";
  if (input.isolation === "shared") return "shared";
  if (input.isolation === "worktree") return "worktree";
  if (input.parentEnvironment?.kind === "worktree") return "worktree";
  if (input.parentEnvironment) return "shared";
  return "worktree";
}

/** Slash-insensitive, and case-insensitive for a Windows drive path. */
export function sameSpawnFolder(left: string, right: string): boolean {
  const normalize = (value: string) => {
    const trimmed = value.trim().replace(/[\\/]+$/, "").replace(/\\/g, "/");
    return /^[a-z]:/i.test(trimmed) ? trimmed.toLowerCase() : trimmed;
  };
  return normalize(left) === normalize(right);
}

/**
 * The folder a vendor process for this chat starts in.
 *
 * A spawn folder stored on the chat wins over the linked project. A worktree
 * or cloud environment still wins over that stored folder. After the chat
 * moves onto another project, the stored folder is gone and this returns the
 * new project's folder.
 */
export function callerExecutionFolder(
  session: { environment?: SessionEnvironment; boundFolder?: string } | null | undefined,
  projectFolder: string,
): string {
  const environment = session?.environment;
  if (environment?.kind === "worktree" || environment?.kind === "cloud") {
    return sessionExecutionCwd(environment, projectFolder);
  }
  const bound = session?.boundFolder?.trim() ?? "";
  if (bound) return bound;
  return sessionExecutionCwd(environment, projectFolder);
}

export type SpawnChildFolder = {
  /** Process cwd, lineup folder, and the child chat's bound folder. */
  cwd: string;
  environment: SessionEnvironment;
  /** Set when this local chat runs outside its linked project folder. */
  boundFolder?: string;
  /** The call named a folder other than the one the parent is running in. */
  outsideParent: boolean;
};

/**
 * One path for a spawn.
 *
 * An existing folder on the call is the child's cwd, including a folder
 * outside the parent project. The parent project is left alone. With no
 * folder on the call, the child runs where the parent runs now, which is
 * the project folder the parent was moved onto.
 */
export function spawnChildFolder(input: {
  admittedCwd: string;
  requestedFolder?: string;
  parentEnvironment?: SessionEnvironment;
  parentCwd: string;
  projectFolder: string;
  isolation: "worktree" | "shared";
}): SpawnChildFolder {
  const requested = (input.requestedFolder ?? "").trim();
  const admitted = input.admittedCwd.trim();
  const parentCwd = input.parentCwd.trim();
  const projectFolder = input.projectFolder.trim();
  const outsideParent = Boolean(requested) && !sameSpawnFolder(requested, parentCwd);
  if (outsideParent) {
    const cwd = admitted || requested;
    return {
      cwd,
      environment: { kind: "local" },
      boundFolder: cwd,
      outsideParent: true,
    };
  }
  const environment = input.parentEnvironment ?? { kind: "local" };
  const cwd = input.isolation === "worktree"
    ? admitted || parentCwd
    : sessionExecutionCwd(environment, admitted || parentCwd);
  const boundFolder =
    input.isolation !== "worktree" &&
    environment.kind === "local" &&
    cwd &&
    !sameSpawnFolder(cwd, projectFolder)
      ? cwd
      : undefined;
  return { cwd, environment, ...(boundFolder ? { boundFolder } : {}), outsideParent: false };
}

export function nestedWorkerPolicy(input: {
  nested: boolean;
  parentEnvironment?: Session["environment"];
  projectFolder: string;
}): {
  projectFolder: string;
  isolation?: "shared";
  role?: "helper";
  readOnly: boolean;
  mayReuse: boolean;
  mayOwnPaths: boolean;
} {
  if (!input.nested) {
    return {
      projectFolder: input.projectFolder,
      readOnly: false,
      mayReuse: true,
      mayOwnPaths: true,
    };
  }
  return {
    projectFolder: sessionExecutionCwd(input.parentEnvironment, input.projectFolder),
    isolation: "shared",
    role: "helper",
    // Helpers inherit the parent seat. A spawn call cannot clamp them.
    readOnly: false,
    mayReuse: false,
    mayOwnPaths: false,
  };
}

/**
 * The seat decides. A role is a routing hint — auditor routes deep, helper is
 * bounded — not a second permission system. Refusing every auditor and helper
 * outright meant a review that needed to write its own report under a desk
 * default of always-approve / off was told "Review-only agents cannot write"
 * and then asked the person to elevate. Only a sandbox that is actually
 * read-only or strict refuses a write.
 */
export function workerMayWrite(role?: DeskRole, sandbox?: SandboxProfile): boolean {
  void role;
  return sandbox !== "read-only" && sandbox !== "strict";
}

export type CancelWorkerResult = {
  sessions: Session[];
  found: boolean;
  alreadyTerminal: boolean;
  worker?: Session;
};

/**
 * The state half of cancelling a worker, with no side effects.
 *
 * The desk also has to authorise the caller and stop the vendor process, and
 * both of those belong to the store. Keeping the transition itself pure is what
 * makes cancellation testable: idempotent on an already-terminal run, and it
 * never discards the messages or reports a cancelled worker already produced.
 */
export function applyCancelWorker(sessions: Session[], workerId: string, now = Date.now()): CancelWorkerResult {
  const worker = sessions.find((session) => session.id === workerId && Boolean(session.parentId));
  if (!worker) return { sessions, found: false, alreadyTerminal: false };
  const existing = worker.agentRun;
  if (existing && existing.status !== "running") {
    return { sessions, found: true, alreadyTerminal: true, worker };
  }
  const next = sessions.map((session) => {
    if (session.id !== worker.id) return session;
    const baseRun: AgentRun = session.agentRun
      ? { ...session.agentRun }
      : { status: "running", startedAt: now, isolation: "shared" };
    return {
      ...session,
      status: "idle" as const,
      agentRun: {
        ...baseRun,
        status: "cancelled" as const,
        finishedAt: now,
        error: baseRun.error?.trim() ? baseRun.error : "This chat cancelled the worker before it finished.",
      },
    };
  });
  return {
    sessions: next,
    found: true,
    alreadyTerminal: false,
    worker: next.find((session) => session.id === worker.id),
  };
}

/**
 * What the desk did about the processes an interrupted worker left behind.
 *
 * The one question this message never answered is the one that cost an owner
 * an hour: is it still running? A worker's shells outlive the desk that
 * started them, so the boot after an interrupt reaps their groups — and says
 * so here, or says it could not, rather than leaving the person to guess from
 * a load average.
 */
export const WORKER_PROCESSES_REAPED = "Workhorse stopped its processes on the next launch.";
export const WORKER_PROCESSES_NOT_REAPED =
  "Workhorse could not stop its processes. Check this machine for work it left running.";

/**
 * What an interrupted worker's chat says, and where its work is.
 *
 * "Its brief and its work are kept" was true and useless: it named no place. A
 * worker in its own worktree has a folder on disk holding everything it wrote,
 * and the person is the one who has to go and look at it. Quote the path when
 * the session carries one; say the shape of the answer when it does not.
 */
export function interruptedWorkerError(environment?: SessionEnvironment, processesReaped = true): string {
  const opening = "Workhorse quit while this worker was running.";
  const processes = processesReaped ? WORKER_PROCESSES_REAPED : WORKER_PROCESSES_NOT_REAPED;
  const where =
    environment?.kind === "worktree" && environment.path
      ? environment.path
      : environment?.kind === "cloud"
        ? "its cloud environment"
        : "the chat's own folder";
  return `${opening} The brief and the work are in ${where}. Resume from this chat. ${processes}`;
}

function normalizeAgentVerification(raw: unknown): AgentVerification | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const row = raw as Record<string, unknown>;
  const command = typeof row.command === "string" ? row.command.trim() : "";
  const status = row.status as AgentVerificationStatus | undefined;
  const source = row.source as AgentVerification["source"] | undefined;
  if (!command) return undefined;
  if (status !== "passed" && status !== "failed" && status !== "unverified" && status !== "skipped") return undefined;
  if (source !== "harness" && source !== "worker-tool" && source !== "missing") return undefined;
  const checkedAt = typeof row.checkedAt === "number" && Number.isFinite(row.checkedAt) ? row.checkedAt : Date.now();
  const exitCode = typeof row.exitCode === "number" && Number.isFinite(row.exitCode) ? Math.trunc(row.exitCode) : undefined;
  const output = typeof row.output === "string" && row.output.trim() ? row.output.trim().slice(-600) : undefined;
  return {
    command,
    status,
    source,
    checkedAt,
    ...(exitCode !== undefined ? { exitCode } : {}),
    ...(output ? { output } : {}),
  };
}

export function normalizeAgentRun(
  raw: unknown,
  environment?: SessionEnvironment,
  stillRunning = false,
): AgentRun | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const row = raw as Partial<AgentRun>;
  const statuses: AgentRun["status"][] = ["running", "completed", "failed", "cancelled", "timed-out", "budget-exceeded", "interrupted"];
  if (!statuses.includes(row.status as AgentRun["status"]) || typeof row.startedAt !== "number") return undefined;
  // A run still marked running when state was written is a run the desk never
  // got to finish. Calling that "failed" hid the one thing that mattered: the
  // worker was fine, and everything needed to pick it up again is right here.
  //
  // Builds before this wrote that verdict straight to disk, so a wave already
  // on disk reads as failed and the truth is gone — except the old code signed
  // its work. That exact sentence is its fingerprint, and no vendor failure
  // carries it, so an exact match recovers those runs without guessing.
  // `running` on disk means the desk was driving this worker when state was
  // written. Whether that is still true is something only the main process
  // knows, so it is passed in. Without it the answer is no, which is right
  // after a real exit and was the only behaviour before.
  const interrupted =
    (row.status === "running" && !stillRunning) ||
    (row.status === "failed" && (row.error ?? "").trim() === LEGACY_INTERRUPTED_ERROR);
  const mission = normalizeMissionIteration(row.mission);
  const verdict = normalizeJudgeVerdict(row.verdict);
  const judgeFailed = normalizeJudgeFailure(row.judgeFailed);
  const findings = normalizeWorkerFindings(row.findings);
  const verification = normalizeAgentVerification(row.verification);
  return {
    status: interrupted ? "interrupted" : row.status as AgentRun["status"],
    startedAt: row.startedAt,
    ...(typeof row.runId === "string" && row.runId ? { runId: row.runId } : {}),
    isolation: resolveWorkerIsolation({ isolation: row.isolation }),
    ...(row.seed === "fresh" ? { seed: "fresh" as const } : {}),
    ...(row.role === "auditor" || row.role === "helper" ? { role: row.role } : {}),
    ...(typeof row.finishedAt === "number" ? { finishedAt: row.finishedAt } : interrupted ? { finishedAt: Date.now() } : {}),
    ...(typeof row.timeoutMs === "number" && row.timeoutMs > 0 ? { timeoutMs: row.timeoutMs } : {}),
    ...(typeof row.tokenBudget === "number" && row.tokenBudget > 0 ? { tokenBudget: Math.floor(row.tokenBudget) } : {}),
    ...(typeof row.missionTokenBudget === "number" && row.missionTokenBudget > 0
      ? { missionTokenBudget: Math.floor(row.missionTokenBudget) }
      : {}),
    ...(typeof row.usedTokens === "number" && row.usedTokens >= 0 ? { usedTokens: Math.floor(row.usedTokens) } : {}),
    ...(typeof row.lifetimeUsedTokens === "number" && row.lifetimeUsedTokens >= 0
      ? { lifetimeUsedTokens: Math.floor(row.lifetimeUsedTokens) }
      : {}),
    ...(typeof row.budgetBaseline === "number" && row.budgetBaseline >= 0 ? { budgetBaseline: Math.floor(row.budgetBaseline) } : {}),
    ...(normalizeBudgetPhase(row.budgetPhase) ? { budgetPhase: normalizeBudgetPhase(row.budgetPhase) } : {}),
    ...(typeof row.budgetWarnedAt === "number" && row.budgetWarnedAt > 0 ? { budgetWarnedAt: row.budgetWarnedAt } : {}),
    ...(typeof row.budgetHandoffAt === "number" && row.budgetHandoffAt > 0 ? { budgetHandoffAt: row.budgetHandoffAt } : {}),
    ...(normalizeExecutionOwner(row.executionOwner) ? { executionOwner: normalizeExecutionOwner(row.executionOwner) } : {}),
    ...(typeof row.takeoverReason === "string" && row.takeoverReason.trim()
      ? { takeoverReason: row.takeoverReason.trim() }
      : {}),
    ...(typeof row.takeoverAt === "number" && row.takeoverAt > 0 ? { takeoverAt: row.takeoverAt } : {}),
    ...(normalizeRunEvents(row.events) ? { events: normalizeRunEvents(row.events) } : {}),
    ...(Array.isArray(row.changedFiles) ? { changedFiles: row.changedFiles.filter((item): item is string => typeof item === "string") } : {}),
    ...(Array.isArray(row.conflictFiles) ? { conflictFiles: row.conflictFiles.filter((item): item is string => typeof item === "string") } : {}),
    ...(typeof row.error === "string" && row.error.trim()
      ? { error: row.error.trim() }
      : interrupted
        ? { error: interruptedWorkerError(environment) }
        : {}),
    ...(typeof row.planStepId === "string" && row.planStepId.trim() ? { planStepId: row.planStepId.trim() } : {}),
    ...(typeof row.rationale === "string" && row.rationale.trim() ? { rationale: row.rationale.trim() } : {}),
    ...(Array.isArray(row.skills) ? { skills: row.skills.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) } : {}),
    ...(Array.isArray(row.skillFiles) ? { skillFiles: row.skillFiles.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) } : {}),
    ...(Array.isArray(row.capabilities) ? { capabilities: row.capabilities.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) } : {}),
    ...(Array.isArray(row.tools) ? { tools: row.tools.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) } : {}),
    ...(Array.isArray(row.constraints) ? { constraints: row.constraints.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) } : {}),
    ...(Array.isArray(row.paths) ? { paths: normalizePathAllowlist(row.paths) } : {}),
    ...(typeof row.doneWhen === "string" && row.doneWhen.trim() ? { doneWhen: row.doneWhen.trim() } : {}),
    ...(typeof row.verifyCommand === "string" && row.verifyCommand.trim() ? { verifyCommand: row.verifyCommand.trim() } : {}),
    ...(verification ? { verification } : {}),
    ...(Array.isArray(row.exclusions) ? { exclusions: row.exclusions.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) } : {}),
    ...(findings ? { findings } : {}),
    ...(typeof row.correlationId === "string" && row.correlationId.trim() ? { correlationId: row.correlationId.trim() } : {}),
    ...(mission ? { mission } : {}),
    ...(verdict ? { verdict } : {}),
    ...(judgeFailed ? { judgeFailed } : {}),
    ...(row.leftInFolder &&
    typeof row.leftInFolder === "object" &&
    Number.isInteger(row.leftInFolder.files) &&
    row.leftInFolder.files > 0 &&
    typeof row.leftInFolder.at === "number"
      ? { leftInFolder: { files: row.leftInFolder.files, at: row.leftInFolder.at } }
      : {}),
  };
}

export function overlappingAgentFiles(
  sessions: Pick<Session, "id" | "parentId" | "agentRun">[],
  childId: string,
  files: string[],
): string[] {
  const child = sessions.find((session) => session.id === childId);
  if (!child?.parentId || child.agentRun?.isolation === "worktree") return [];
  const wanted = new Set(files.map((file) => file.replaceAll("\\", "/").toLowerCase()));
  const conflicts = new Set<string>();
  for (const sibling of sessions) {
    if (sibling.id === childId || sibling.parentId !== child.parentId || sibling.agentRun?.isolation === "worktree") continue;
    for (const file of sibling.agentRun?.changedFiles ?? []) {
      if (wanted.has(file.replaceAll("\\", "/").toLowerCase())) conflicts.add(file);
    }
  }
  return [...conflicts];
}

export function normalizeLeasePath(file: string): string {
  return file.replaceAll("\\", "/").replace(/^\.\/+/, "").replace(/^\/+|\/+$/g, "");
}

export function normalizePathAllowlist(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => Boolean(item) && !item.startsWith("/") && !item.startsWith("\\\\") && !/^[A-Za-z]:[\\/]/.test(item))
    .map(normalizeLeasePath)
    .filter((item) => item !== ".." && !item.startsWith("../")))];
}

export function leasePathForWrite(file: string, root = ""): string {
  const clean = normalizeLeasePath(file);
  const base = normalizeLeasePath(root);
  if (base && clean.toLowerCase().startsWith(`${base.toLowerCase()}/`)) return clean.slice(base.length + 1);
  return clean;
}

export function fileContentsFingerprint(contents: string): string {
  let hash = 2166136261;
  let mix = 0;
  for (let index = 0; index < contents.length; index += 1) {
    const code = contents.charCodeAt(index);
    hash ^= code;
    hash = Math.imul(hash, 16777619);
    mix = (mix + code * (index + 1)) >>> 0;
  }
  return `${(hash >>> 0).toString(16).padStart(8, "0")}${mix.toString(16).padStart(8, "0")}:${contents.length}`;
}

export function releaseSessionLeases(leases: FileLease[], sessionId: string): FileLease[] {
  return leases.filter((lease) => lease.sessionId !== sessionId);
}

export function releaseCancelledSessionLeases(
  leases: FileLease[],
  sessionId: string,
  status: AgentRun["status"] | undefined,
): FileLease[] {
  return status === "running" || status === "interrupted"
    ? releaseSessionLeases(leases, sessionId)
    : leases;
}

/** Release only owners removed by this deletion; unrelated orphan recovery is explicit. */
export function releaseDeletedSessionLeases(
  leases: FileLease[],
  before: Array<Pick<Session, "id" | "agentRun">>,
  after: Array<Pick<Session, "id">>,
): FileLease[] {
  const kept = new Set(after.map((session) => session.id));
  const deleted = new Set(before.filter((session) => !kept.has(session.id)).map((session) => session.id));
  const stillWriting = new Set(
    before
      .filter((session) => deleted.has(session.id) && session.agentRun?.status === "running")
      .map((session) => session.id),
  );
  return leases.filter((lease) => !deleted.has(lease.sessionId) || stillWriting.has(lease.sessionId));
}

export function normalizeFileLeases(raw: unknown): FileLease[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Partial<FileLease>;
    const path = typeof row.path === "string" ? normalizeLeasePath(row.path) : "";
    if (!path || typeof row.sessionId !== "string" || !row.sessionId.trim() || typeof row.fingerprint !== "string") return [];
    return [{
      sessionId: row.sessionId.trim(),
      path,
      fingerprint: row.fingerprint,
      claimedAt: typeof row.claimedAt === "number" ? row.claimedAt : 0,
    }];
  });
}

export function claimSharedFiles(input: {
  leases: FileLease[];
  sessionId: string;
  isolation?: "worktree" | "shared";
  role?: DeskRole;
  sandbox?: SandboxProfile;
  files: Array<{ path: string; fingerprint: string }>;
  now?: number;
  /**
   * Sessions this spawn is waiting on. When every conflicting lease is
   * theirs, the queue is accepted and the claim is taken when the waiter starts.
   */
  deferTo?: readonly string[];
}): { ok: true; leases: FileLease[]; deferred?: boolean } | { ok: false; error: string; conflicts: string[] } {
  if (!workerMayWrite(input.role, input.sandbox)) {
    return { ok: false, error: "This worker's sandbox is read-only, so it cannot write.", conflicts: input.files.map((file) => file.path) };
  }
  const now = input.now ?? Date.now();
  const next = [...input.leases];
  const conflicts: string[] = [];
  const holderIds = new Set<string>();
  const deferTo = new Set(
    (input.deferTo ?? []).filter((id) => typeof id === "string" && id.trim()).map((id) => id.trim()),
  );
  for (const file of input.files) {
    const path = normalizeLeasePath(file.path);
    const key = path.toLowerCase();
    const held = input.leases.filter(
      (lease) => lease.sessionId !== input.sessionId && normalizeLeasePath(lease.path).toLowerCase() === key,
    );
    if (held.length === 0) continue;
    conflicts.push(file.path);
    for (const lease of held) holderIds.add(lease.sessionId);
  }
  if (conflicts.length) {
    const waitingHoldsAll = holderIds.size > 0 && [...holderIds].every((id) => deferTo.has(id));
    if (waitingHoldsAll) return { ok: true, leases: input.leases, deferred: true };
    return {
      ok: false,
      error: `Shared-folder claim blocked: ${conflicts.join(", ")} already leased.`,
      conflicts,
    };
  }
  for (const file of input.files) {
    next.push({
      sessionId: input.sessionId,
      path: normalizeLeasePath(file.path),
      fingerprint: file.fingerprint,
      claimedAt: now,
    });
  }
  return { ok: true, leases: next };
}

export function assertSharedWrite(input: {
  leases: FileLease[];
  sessionId: string;
  isolation?: "worktree" | "shared";
  role?: DeskRole;
  sandbox?: SandboxProfile;
  path: string;
  currentFingerprint: string;
}): { ok: true } | { ok: false; error: string } {
  if (!workerMayWrite(input.role, input.sandbox)) {
    return { ok: false, error: "This worker's sandbox is read-only, so it cannot write." };
  }
  const key = normalizeLeasePath(input.path).toLowerCase();
  const lease = input.leases.find((item) => item.sessionId === input.sessionId && normalizeLeasePath(item.path).toLowerCase() === key);
  if (!lease) return { ok: false, error: `No shared-folder claim for ${input.path}.` };
  if (lease.fingerprint !== input.currentFingerprint) {
    return { ok: false, error: `File changed since claim: ${input.path}. Re-read before writing.` };
  }
  return { ok: true };
}

export function refreshSharedFileFingerprint(input: {
  leases: FileLease[];
  sessionId: string;
  path: string;
  root?: string;
  fingerprint: string;
}): FileLease[] {
  const key = leasePathForWrite(input.path, input.root).toLowerCase();
  const index = input.leases.findIndex(
    (lease) => lease.sessionId === input.sessionId && normalizeLeasePath(lease.path).toLowerCase() === key,
  );
  if (index < 0 || input.leases[index]?.fingerprint === input.fingerprint) return input.leases;
  return input.leases.map((lease, leaseIndex) =>
    leaseIndex === index ? { ...lease, fingerprint: input.fingerprint } : lease,
  );
}

/**
 * Always (`always-approve`) with Sandbox Off or Workspace is not path-owned.
 * Those seats skip the slice allowlist and may write any path. Ask,
 * accept-edits, read-only, and strict stay on the allowlist, so a `tmp/../`
 * escape is not a sandbox bypass for them.
 */
export function alwaysSkipsPathAllowlist(input: {
  mode?: PermissionMode;
  sandbox?: SandboxProfile;
}): boolean {
  if (input.mode !== "always-approve") return false;
  return input.sandbox === "off" || input.sandbox === "workspace";
}

/** Git changes that fail path ownership at completion. Always (Off or Workspace) does not. */
export function pathOwnershipViolation(input: {
  file: string;
  owned: string[];
  root?: string;
  mode?: PermissionMode;
  sandbox?: SandboxProfile;
}): boolean {
  if (alwaysSkipsPathAllowlist({ mode: input.mode, sandbox: input.sandbox })) return false;
  const key = input.file.replaceAll("\\", "/").toLowerCase();
  return !input.owned.some((owned) => owned.toLowerCase() === key);
}

export function assertAgentPathWrite(input: {
  leases: FileLease[];
  sessionId: string;
  paths: string[];
  path: string;
  root?: string;
  currentFingerprint: string;
  role?: DeskRole;
  mode?: PermissionMode;
  sandbox?: SandboxProfile;
}): { ok: true } | { ok: false; error: string } {
  if (alwaysSkipsPathAllowlist({ mode: input.mode, sandbox: input.sandbox })) {
    return { ok: true };
  }
  const path = leasePathForWrite(input.path, input.root);
  const allowed = normalizePathAllowlist(input.paths);
  if (!allowed.some((item) => item.toLowerCase() === path.toLowerCase())) {
    return { ok: false, error: `Path ownership blocked write: ${path || input.path} is not in this worker's allowlist.` };
  }
  return assertSharedWrite({
    leases: input.leases,
    sessionId: input.sessionId,
    role: input.role,
    sandbox: input.sandbox,
    path,
    currentFingerprint: input.currentFingerprint,
  });
}

export function subagentTurns(
  session: Pick<Session, "messages"> | undefined,
  since = 0,
  until?: number,
): Array<{ id: string; role: "user" | "assistant"; text: string; fromTitle?: string }> {
  if (!session) return [];
  const rows: Array<{ id: string; role: "user" | "assistant"; text: string; fromTitle?: string }> = [];
  for (const message of session.messages) {
    if (message.createdAt < since) continue;
    if (until !== undefined && message.createdAt >= until) continue;
    if (message.role !== "user" && message.role !== "assistant") continue;
    if (message.kind === "tool" || message.kind === "compact" || message.kind === "thought" || message.kind === "subagent") {
      continue;
    }
    const text = message.text.trim();
    if (!text && message.role === "user") continue;
    rows.push({
      id: message.id,
      role: message.role,
      text,
      fromTitle: message.kind === "peer" ? message.fromTitle || "another agent" : undefined,
    });
  }
  return rows;
}

/** True for transient worker runtime errors (stream timeouts, malformed tool-call parsing, dropped sockets, 502/503/504) that should retry once automatically. */
export function isRetryableWorkerError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error ?? "")).trim();
  if (!msg) return false;
  if (
    /abort|cancel|stopped|budget|upgrade your plan|quota|billing|rate.?limit|authentication|unauthorized|forbidden|not connected|not approved|model_not_found|http\s*(400|401|402|403|404)\b/i.test(
      msg,
    )
  ) {
    return false;
  }
  if (error instanceof Error && error.name === "TimeoutError") return true;
  return /timed?\s*out|malformed\b.*\btool\s*call|text outside a parameter|upstream_unavailable|render_busy|model is unavailable|dropped|terminated|econnreset|epipe|etimedout|fetch failed|http\s*(502|503|504)\b/i.test(
    msg,
  );
}

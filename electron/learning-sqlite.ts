import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { learningDatabasePath } from "../src/lib/learning-paths";
import {
  ABANDONED_INPUT,
  AGENT_INTELLIGENCE_LANE,
  boundedCompilerMemories,
  capRetrieved,
  DEFAULT_ITEM_CAP,
  DEFAULT_TOKEN_CAP,
  HUMAN_INTELLIGENCE_LANE,
  lexicalScore,
  matchesForgetTarget,
  MISMATCH_INTELLIGENCE_LANE,
  rankMemories,
} from "../src/lib/learning-policy";
import { LEARNING_SCHEMA_VERSION, type CompilerRun, type EventFilter, type ForgetTarget, type IntelligenceLane, type LearningEvent, type LearningExportPayload, type LearningIndexStats, type LearningProbeResult, type MemoryFilter, type MemoryItem, type PurgeResult, type RankedMemory, type RetrievalAudit, type RetrievalQuery } from "../src/lib/learning-types";
import { boundedReplace, expandDependentMemoryIds, removeSidecars, type MemoryStore } from "../src/lib/learning-store";

const BUSY_MS = 5_000;

/** Equality on status so the planner can use idx_runs_lane_status_started. */
export const COMPLETED_SETTLED_LOOKUP_SQL =
  "SELECT *, rowid AS settled_rowid FROM compiler_runs WHERE intelligence_lane = ? AND status = 'completed' ORDER BY started_at DESC LIMIT 1";

/** Same order `boundedCompilerMemories` sorts a durable or proposed group, then rowid. */
const COMPILER_MEMORY_RECENT =
  "(CASE WHEN last_confirmed_at IS NOT NULL AND last_confirmed_at != 0 THEN last_confirmed_at ELSE created_at END)";

export const COMPILER_MEMORY_SQL =
  `SELECT * FROM memory_items WHERE intelligence_lane = ? AND status = ? AND IFNULL(deleted_at, 0) = 0 ORDER BY ${COMPILER_MEMORY_RECENT} DESC, rowid ASC`;

/**
 * Lane and status through the existing memory index, oldest row first.
 * `INDEXED BY` keeps the compiler-order index from changing which pair is first.
 */
export const PAIR_LANE_STATUS_SQL =
  "SELECT * FROM memory_items INDEXED BY idx_memory_lane_status WHERE intelligence_lane = ? AND status = ? AND IFNULL(deleted_at, 0) = 0 ORDER BY rowid ASC";

export const PAIR_CANDIDATE_SQL =
  "SELECT id, project_id, correlation_ids FROM memory_items INDEXED BY idx_memory_lane_status WHERE intelligence_lane = ? AND status = ? AND IFNULL(deleted_at, 0) = 0 AND project_id IS NOT NULL AND project_id != '' AND correlation_ids IS NOT NULL AND correlation_ids != '[]' AND correlation_ids != 'null' ORDER BY rowid ASC";

export const RUN_COMPLETED_INPUT_IDS_SQL =
  "SELECT input_memory_ids FROM compiler_runs WHERE intelligence_lane = ? AND status = 'completed' AND input_memory_ids IS NOT NULL";

export const RUN_ABANDONED_INPUT_IDS_SQL =
  "SELECT input_memory_ids FROM compiler_runs WHERE intelligence_lane = ? AND status = 'failed' AND error_class = ? AND input_memory_ids IS NOT NULL";

const MEMORY_BY_ID_SQL = "SELECT * FROM memory_items WHERE id = ? LIMIT 1";

export const RUN_MENTIONS_MEMORY_SQL =
  "SELECT 1 AS hit FROM compiler_runs WHERE intelligence_lane = ? AND status = 'completed' AND instr(input_memory_ids, ?) > 0 LIMIT 1";

export const RUN_ABANDONED_MENTIONS_SQL =
  "SELECT 1 AS hit FROM compiler_runs WHERE intelligence_lane = ? AND status = 'failed' AND error_class = ? AND instr(input_memory_ids, ?) > 0 LIMIT 1";

export const PANE_EVENT_COUNT_SQL =
  "SELECT COUNT(*) AS n, MAX(created_at) AS latest FROM learning_events WHERE actor_class = ? AND tombstone = 0 AND purged = 0";

export const PANE_MEMORY_COUNT_SQL =
  "SELECT COUNT(*) AS n FROM memory_items WHERE intelligence_lane = ? AND status = ? AND IFNULL(deleted_at, 0) = 0";

export const PANE_RUN_COUNT_SQL =
  "SELECT COUNT(*) AS n, MAX(IFNULL(ended_at, 0)) AS latest FROM compiler_runs WHERE intelligence_lane = ? AND status = 'completed'";

export const PANE_LAST_COMPLETED_SQL =
  "SELECT event_watermark FROM compiler_runs WHERE intelligence_lane = ? AND status = 'completed' ORDER BY started_at DESC, rowid DESC LIMIT 1";

export const PANE_COMPILED_COUNT_SQL =
  `SELECT COUNT(*) AS n FROM learning_events
   WHERE tombstone = 0 AND purged = 0 AND actor_class = ?
     AND EXISTS (
       SELECT 1 FROM learning_events AS mark
       WHERE mark.id = ? AND mark.tombstone = 0 AND mark.purged = 0 AND mark.actor_class = ?
     )
     AND (
       created_at < (SELECT created_at FROM learning_events WHERE id = ?)
       OR (created_at = (SELECT created_at FROM learning_events WHERE id = ?) AND id <= ?)
     )`;

const PAIR_STATUSES = ["active", "approved", "proposed"] as const;
const VISIBLE_MEMORY_STATUSES = ["active", "approved", "proposed", "superseded"] as const;
const PANE_ACTORS = ["human", "agent", "system"] as const;

/**
 * The later `started_at` of the two equality lookups. NULL loses to any
 * stamp, matching `ORDER BY started_at DESC`. An equal stamp keeps the row
 * the hash index would meet first: smaller input hash, then smaller rowid.
 */
function laterSettledRow(
  completed: Record<string, unknown> | undefined,
  abandoned: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!completed) return abandoned;
  if (!abandoned) return completed;
  const left = settledStartedAt(completed);
  const right = settledStartedAt(abandoned);
  if (left === right) return settledTieBreak(completed, abandoned);
  if (left === null) return abandoned;
  if (right === null) return completed;
  return left > right ? completed : abandoned;
}

function settledTieBreak(completed: Record<string, unknown>, abandoned: Record<string, unknown>): Record<string, unknown> {
  const completedHash = String(completed.input_hash ?? "");
  const abandonedHash = String(abandoned.input_hash ?? "");
  if (completedHash !== abandonedHash) return completedHash < abandonedHash ? completed : abandoned;
  return Number(completed.settled_rowid ?? 0) <= Number(abandoned.settled_rowid ?? 0) ? completed : abandoned;
}

function settledStartedAt(row: Record<string, unknown>): number | null {
  const value = row.started_at;
  if (value == null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

type SqliteDatabase = InstanceType<typeof DatabaseSync>;

function json(value: unknown): string {
  return JSON.stringify(value ?? null);
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || !value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

const MIGRATIONS: string[] = [
  `CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS learning_events (
     id TEXT PRIMARY KEY,
     created_at INTEGER NOT NULL,
     local_day TEXT NOT NULL,
     kind TEXT NOT NULL,
     schema_version INTEGER NOT NULL,
     user_id TEXT,
     project_id TEXT,
     session_id TEXT,
     plan_step_id TEXT,
     agent_run_id TEXT,
     correlation_id TEXT,
     actor_class TEXT NOT NULL,
     provider TEXT,
     model TEXT,
     effort TEXT,
     skill_ids TEXT,
     tool_ids TEXT,
     payload TEXT NOT NULL,
     redaction_version INTEGER NOT NULL,
     sensitivity TEXT NOT NULL,
     source_hash TEXT NOT NULL,
     tombstone INTEGER NOT NULL DEFAULT 0,
     purged INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE IF NOT EXISTS memory_items (
     id TEXT PRIMARY KEY,
     intelligence_lane TEXT NOT NULL DEFAULT 'legacy-unclassified',
     memory_class TEXT NOT NULL,
     scope TEXT NOT NULL,
     project_id TEXT,
     provider_scope TEXT,
     statement TEXT NOT NULL,
     tags TEXT,
     source_event_ids TEXT NOT NULL,
     source_memory_ids TEXT,
     correlation_ids TEXT,
     compiler_run_id TEXT,
     confidence REAL,
     verification TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     last_confirmed_at INTEGER,
     superseded_at INTEGER,
     expires_at INTEGER,
     deleted_at INTEGER,
     supersedes_id TEXT,
     contradicts_id TEXT,
     status TEXT NOT NULL
   );
   CREATE TABLE IF NOT EXISTS compiler_runs (
     id TEXT PRIMARY KEY,
     intelligence_lane TEXT NOT NULL DEFAULT 'legacy-unclassified',
     input_from INTEGER,
     input_to INTEGER,
     event_watermark TEXT,
     memory_watermark TEXT,
     input_memory_ids TEXT,
     provider TEXT,
     model TEXT,
     effort TEXT,
     rationale TEXT,
     status TEXT NOT NULL,
     attempt INTEGER NOT NULL,
     started_at INTEGER,
     ended_at INTEGER,
     input_tokens INTEGER,
     output_tokens INTEGER,
     cost_usd REAL,
     error_class TEXT,
     output_memory_ids TEXT,
     input_hash TEXT NOT NULL
   );
   CREATE TABLE IF NOT EXISTS retrieval_audit (
     id TEXT PRIMARY KEY,
     created_at INTEGER NOT NULL,
     session_id TEXT,
     project_id TEXT,
     provider TEXT,
     query_scope TEXT NOT NULL,
     candidate_ids TEXT NOT NULL,
     selected_ids TEXT NOT NULL,
     excluded_ids TEXT NOT NULL,
     scores TEXT NOT NULL,
     token_budget INTEGER NOT NULL
   );`,
];

function rowEvent(row: Record<string, unknown>): LearningEvent {
  return {
    id: String(row.id),
    createdAt: Number(row.created_at),
    localDay: String(row.local_day),
    kind: row.kind as LearningEvent["kind"],
    schemaVersion: Number(row.schema_version),
    userId: row.user_id ? String(row.user_id) : undefined,
    projectId: row.project_id ? String(row.project_id) : undefined,
    sessionId: row.session_id ? String(row.session_id) : undefined,
    planStepId: row.plan_step_id ? String(row.plan_step_id) : undefined,
    agentRunId: row.agent_run_id ? String(row.agent_run_id) : undefined,
    correlationId: row.correlation_id ? String(row.correlation_id) : undefined,
    actorClass: row.actor_class as LearningEvent["actorClass"],
    provider: row.provider ? (String(row.provider) as LearningEvent["provider"]) : undefined,
    model: row.model ? String(row.model) : undefined,
    effort: row.effort === null || row.effort === undefined ? undefined : (String(row.effort) as LearningEvent["effort"]),
    skillIds: parseJson<string[]>(row.skill_ids, undefined as unknown as string[]),
    toolIds: parseJson<string[]>(row.tool_ids, undefined as unknown as string[]),
    payload: parseJson<Record<string, unknown>>(row.payload, {}),
    redactionVersion: Number(row.redaction_version),
    sensitivity: row.sensitivity as LearningEvent["sensitivity"],
    sourceHash: String(row.source_hash),
    tombstone: Number(row.tombstone) === 1,
    purged: Number(row.purged) === 1,
  };
}

function rowMemory(row: Record<string, unknown>): MemoryItem {
  return {
    id: String(row.id),
    intelligenceLane: row.intelligence_lane ? (String(row.intelligence_lane) as MemoryItem["intelligenceLane"]) : "legacy-unclassified",
    memoryClass: row.memory_class as MemoryItem["memoryClass"],
    scope: row.scope as MemoryItem["scope"],
    projectId: row.project_id ? String(row.project_id) : undefined,
    providerScope: row.provider_scope ? (String(row.provider_scope) as MemoryItem["providerScope"]) : undefined,
    statement: String(row.statement),
    tags: parseJson<string[]>(row.tags, undefined as unknown as string[]),
    sourceEventIds: parseJson<string[]>(row.source_event_ids, []),
    sourceMemoryIds: parseJson<string[]>(row.source_memory_ids, undefined as unknown as string[]),
    correlationIds: parseJson<string[]>(row.correlation_ids, undefined as unknown as string[]),
    compilerRunId: row.compiler_run_id ? String(row.compiler_run_id) : undefined,
    confidence: typeof row.confidence === "number" ? row.confidence : undefined,
    verification: row.verification as MemoryItem["verification"],
    createdAt: Number(row.created_at),
    lastConfirmedAt: row.last_confirmed_at ? Number(row.last_confirmed_at) : undefined,
    supersededAt: row.superseded_at ? Number(row.superseded_at) : undefined,
    expiresAt: row.expires_at ? Number(row.expires_at) : undefined,
    deletedAt: row.deleted_at ? Number(row.deleted_at) : undefined,
    supersedesId: row.supersedes_id ? String(row.supersedes_id) : undefined,
    contradictsId: row.contradicts_id ? String(row.contradicts_id) : undefined,
    status: row.status as MemoryItem["status"],
  };
}

function rowRun(row: Record<string, unknown>): CompilerRun {
  return {
    id: String(row.id),
    intelligenceLane: row.intelligence_lane ? (String(row.intelligence_lane) as CompilerRun["intelligenceLane"]) : "legacy-unclassified",
    inputFrom: row.input_from == null ? undefined : Number(row.input_from),
    inputTo: row.input_to == null ? undefined : Number(row.input_to),
    eventWatermark: row.event_watermark ? String(row.event_watermark) : undefined,
    memoryWatermark: row.memory_watermark ? String(row.memory_watermark) : undefined,
    inputMemoryIds: parseJson<string[]>(row.input_memory_ids, undefined as unknown as string[]),
    provider: row.provider ? (String(row.provider) as CompilerRun["provider"]) : undefined,
    model: row.model ? String(row.model) : undefined,
    effort: row.effort == null ? undefined : (String(row.effort) as CompilerRun["effort"]),
    rationale: row.rationale ? String(row.rationale) : undefined,
    status: row.status as CompilerRun["status"],
    attempt: Number(row.attempt),
    startedAt: row.started_at == null ? undefined : Number(row.started_at),
    endedAt: row.ended_at == null ? undefined : Number(row.ended_at),
    inputTokens: row.input_tokens == null ? undefined : Number(row.input_tokens),
    outputTokens: row.output_tokens == null ? undefined : Number(row.output_tokens),
    costUsd: row.cost_usd == null ? undefined : Number(row.cost_usd),
    errorClass: row.error_class ? String(row.error_class) : undefined,
    outputMemoryIds: parseJson<string[]>(row.output_memory_ids, undefined as unknown as string[]),
    inputHash: String(row.input_hash),
  };
}

function rowAudit(row: Record<string, unknown>): RetrievalAudit {
  return {
    id: String(row.id),
    createdAt: Number(row.created_at),
    sessionId: row.session_id ? String(row.session_id) : undefined,
    projectId: row.project_id ? String(row.project_id) : undefined,
    provider: row.provider ? (String(row.provider) as RetrievalAudit["provider"]) : undefined,
    queryScope: String(row.query_scope),
    candidateIds: parseJson<string[]>(row.candidate_ids, []),
    selectedIds: parseJson<string[]>(row.selected_ids, []),
    excludedIds: parseJson<string[]>(row.excluded_ids, []),
    scores: parseJson<Record<string, number>>(row.scores, {}),
    tokenBudget: Number(row.token_budget),
  };
}

/**
 * A kept compiler run whose watermark is a purged event would lose its place:
 * the lookup by id finds nothing, the watermark is dropped, and the lane reads
 * every event since its first as new, compiling the whole history again. The
 * run is pointed at the newest kept event at or before the purged one instead,
 * which leaves exactly the same later events waiting.
 */
function keptWatermarks(runs: CompilerRun[], events: LearningEvent[], dropped: ReadonlySet<string>): CompilerRun[] {
  const order = (a: LearningEvent, b: LearningEvent) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const byId = new Map(events.map((event) => [event.id, event]));
  const kept = events.filter((event) => !dropped.has(event.id)).sort(order);
  return runs.map((run) => {
    const gone = run.eventWatermark && dropped.has(run.eventWatermark) ? byId.get(run.eventWatermark) : undefined;
    if (!gone) return run;
    let before: LearningEvent | undefined;
    for (const event of kept) {
      if (order(event, gone) > 0) break;
      before = event;
    }
    return { ...run, eventWatermark: before?.id };
  });
}

export class SqliteMemoryStore implements MemoryStore {
  readonly path: string;
  private db: SqliteDatabase | null = null;
  private fts = false;

  constructor(userData: string, private readonly io: { mkdirSync?: typeof fs.mkdirSync; existsSync?: typeof fs.existsSync } = {}) {
    this.path = userData === ":memory:" ? ":memory:" : learningDatabasePath(userData);
    this.open();
  }

  private open() {
    if (this.path !== ":memory:") {
      const dir = path.dirname(this.path);
      (this.io.mkdirSync ?? fs.mkdirSync)(dir, { recursive: true });
    }
    this.db = new DatabaseSync(this.path);
    try {
      this.db.exec(`PRAGMA busy_timeout = ${BUSY_MS};`);
      if (this.path !== ":memory:") {
        try {
          this.db.exec("PRAGMA journal_mode = WAL;");
        } catch {
          /* some volumes reject WAL; capture still works */
        }
      }
      this.migrate();
      this.prepareFts();
    } catch (error) {
      // A store that will not open lets go of its file. Held, it stayed locked
      // on Windows for the rest of the session, whatever took its place.
      try {
        this.db.close();
      } catch {
        /* already unusable */
      }
      this.db = null;
      throw error;
    }
  }

  private conn(): SqliteDatabase {
    if (!this.db) throw new Error("Learning store is closed");
    return this.db;
  }

  private migrate() {
    const db = this.conn();
    db.exec("BEGIN");
    try {
      for (const sql of MIGRATIONS) db.exec(sql);
      const columns = (table: string) =>
        new Set((db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((row) => row.name));
      if (!columns("memory_items").has("intelligence_lane")) {
        db.exec("ALTER TABLE memory_items ADD COLUMN intelligence_lane TEXT NOT NULL DEFAULT 'legacy-unclassified'");
      }
      if (!columns("compiler_runs").has("intelligence_lane")) {
        db.exec("ALTER TABLE compiler_runs ADD COLUMN intelligence_lane TEXT NOT NULL DEFAULT 'legacy-unclassified'");
      }
      if (!columns("memory_items").has("source_memory_ids")) {
        db.exec("ALTER TABLE memory_items ADD COLUMN source_memory_ids TEXT");
      }
      if (!columns("memory_items").has("correlation_ids")) {
        db.exec("ALTER TABLE memory_items ADD COLUMN correlation_ids TEXT");
      }
      if (!columns("compiler_runs").has("memory_watermark")) {
        db.exec("ALTER TABLE compiler_runs ADD COLUMN memory_watermark TEXT");
      }
      if (!columns("compiler_runs").has("input_memory_ids")) {
        db.exec("ALTER TABLE compiler_runs ADD COLUMN input_memory_ids TEXT");
      }
      if (!columns("memory_items").has("last_confirmed_at")) {
        db.exec("ALTER TABLE memory_items ADD COLUMN last_confirmed_at INTEGER");
      }
      if (!columns("memory_items").has("deleted_at")) {
        db.exec("ALTER TABLE memory_items ADD COLUMN deleted_at INTEGER");
      }
      // A desk that has compiled for weeks holds tens of thousands of runs and
      // memories. The attempt budget, the watermark, a lane's memories, and the
      // event scan are read on every quiet tick, so those reads must be index
      // seeks rather than table scans.
      db.exec("CREATE INDEX IF NOT EXISTS idx_runs_lane_hash ON compiler_runs (intelligence_lane, input_hash)");
      db.exec("CREATE INDEX IF NOT EXISTS idx_runs_lane_status_started ON compiler_runs (intelligence_lane, status, started_at)");
      db.exec("CREATE INDEX IF NOT EXISTS idx_memory_lane_status ON memory_items (intelligence_lane, status)");
      db.exec("CREATE INDEX IF NOT EXISTS idx_events_actor_time ON learning_events (actor_class, tombstone, purged, created_at, id)");
      db.exec(
        `CREATE INDEX IF NOT EXISTS idx_memory_compiler_recent ON memory_items (intelligence_lane, status, ${COMPILER_MEMORY_RECENT} DESC)`,
      );
      db.prepare("INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('schema_version', ?)").run(String(LEARNING_SCHEMA_VERSION));
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  private prepareFts() {
    const db = this.conn();
    try {
      db.exec(
        "CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(memory_id UNINDEXED, statement, summary, tokenize='porter');",
      );
      this.fts = true;
    } catch {
      this.fts = false;
    }
  }

  probe(): LearningProbeResult {
    let sqliteVersion: string | undefined;
    let integrity = false;
    let writable = false;
    try {
      const db = this.conn();
      sqliteVersion = (db.prepare("select sqlite_version() as v").get() as { v: string }).v;
      integrity = (db.prepare("PRAGMA integrity_check").get() as { integrity_check?: string })?.integrity_check === "ok";
      db.prepare("SELECT 1").get();
      writable = true;
    } catch {
      writable = false;
    }
    return {
      nodeSqlite: true,
      fts5: this.fts,
      writable,
      schemaVersion: LEARNING_SCHEMA_VERSION,
      integrity,
      path: this.path,
      sqliteVersion,
      fallback: this.fts ? "none" : "lexical",
    };
  }

  close(): void {
    if (!this.db) return;
    try {
      if (this.path !== ":memory:") this.db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    } catch {
      /* closing anyway */
    }
    this.db.close();
    this.db = null;
  }

  reopen(): void {
    if (this.db) return;
    this.open();
  }

  recordEvent(event: LearningEvent): { inserted: boolean } {
    const db = this.conn();
    const result = db.prepare(
      `INSERT OR IGNORE INTO learning_events (
        id, created_at, local_day, kind, schema_version, user_id, project_id, session_id, plan_step_id, agent_run_id,
        correlation_id, actor_class, provider, model, effort, skill_ids, tool_ids, payload, redaction_version, sensitivity,
        source_hash, tombstone, purged
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      event.id,
      event.createdAt,
      event.localDay,
      event.kind,
      event.schemaVersion,
      event.userId ?? null,
      event.projectId ?? null,
      event.sessionId ?? null,
      event.planStepId ?? null,
      event.agentRunId ?? null,
      event.correlationId ?? null,
      event.actorClass,
      event.provider ?? null,
      event.model ?? null,
      event.effort ?? null,
      event.skillIds ? json(event.skillIds) : null,
      event.toolIds ? json(event.toolIds) : null,
      json(event.payload),
      event.redactionVersion,
      event.sensitivity,
      event.sourceHash,
      event.tombstone ? 1 : 0,
      event.purged ? 1 : 0,
    );
    return { inserted: Number(result.changes ?? 0) > 0 };
  }

  getEvent(id: string): LearningEvent | undefined {
    const row = this.conn().prepare("SELECT * FROM learning_events WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    return row ? rowEvent(row) : undefined;
  }

  listEvents(filter: EventFilter = {}): LearningEvent[] {
    const database = this.conn();
    const clauses = [];
    const params: Array<string | number> = [];
    if (!filter.includeTombstones) {
      clauses.push("tombstone = 0 AND purged = 0");
    }
    if (filter.projectId) {
      clauses.push("project_id = ?");
      params.push(filter.projectId);
    }
    if (filter.provider) {
      clauses.push("provider = ?");
      params.push(filter.provider);
    }
    if (filter.actorClass) {
      clauses.push("actor_class = ?");
      params.push(filter.actorClass);
    }
    if (filter.afterWatermark) {
      const watermark = database
        .prepare("SELECT created_at FROM learning_events WHERE id = ?")
        .get(filter.afterWatermark) as { created_at?: unknown } | undefined;
      if (typeof watermark?.created_at === "number") {
        clauses.push("(created_at > ? OR (created_at = ? AND id > ?))");
        params.push(watermark.created_at, watermark.created_at, filter.afterWatermark);
      }
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = filter.limit ? ` LIMIT ${Math.max(1, Math.round(filter.limit))}` : "";
    const rows = database
      .prepare(`SELECT * FROM learning_events ${where} ORDER BY created_at ASC, id ASC${limit}`)
      .all(...params) as Record<string, unknown>[];
    return rows
      .map(rowEvent)
      .filter((event) => !filter.kinds || filter.kinds.includes(event.kind));
  }

  tombstone(target: ForgetTarget, at = Date.now()): number {
    const db = this.conn();
    db.exec("BEGIN");
    try {
      const events = this.listEvents({ includeTombstones: true }).filter((event) => matchesForgetTarget(event, target));
      for (const event of events) {
        db.prepare("UPDATE learning_events SET tombstone = 1 WHERE id = ?").run(event.id);
      }
      const allMemories = this.listMemories({ includeDeleted: true });
      const directMemoryIds = new Set(allMemories.filter(
        (memory) =>
          matchesForgetTarget({ id: memory.id, projectId: memory.projectId, providerScope: memory.providerScope }, target) ||
          memory.sourceEventIds.some((id) => events.some((event) => event.id === id)),
      ).map((memory) => memory.id));
      const memoryIds = expandDependentMemoryIds(allMemories, directMemoryIds);
      const memories = allMemories.filter((memory) => memoryIds.has(memory.id));
      for (const memory of memories) {
        db.prepare("UPDATE memory_items SET status = 'deleted', deleted_at = ? WHERE id = ?").run(at, memory.id);
        this.unindex(memory.id);
      }
      db.exec("COMMIT");
      return events.length + memories.length;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  purge(target: ForgetTarget): PurgeResult {
    if (this.path === ":memory:") {
      const snapshot = this.exportAll();
      const dropEvents = new Set(snapshot.events.filter((event) => matchesForgetTarget(event, target)).map((event) => event.id));
      this.close();
      this.reopen();
      for (const event of snapshot.events.filter((event) => !dropEvents.has(event.id))) this.recordEvent(event);
      const directMemoryIds = new Set(snapshot.memories.filter(
        (memory) =>
          matchesForgetTarget({ id: memory.id, projectId: memory.projectId, providerScope: memory.providerScope }, target) ||
          memory.sourceEventIds.some((id) => dropEvents.has(id)),
      ).map((memory) => memory.id));
      const dropMemoryIds = expandDependentMemoryIds(snapshot.memories, directMemoryIds);
      const keepMemories = snapshot.memories.filter((memory) => !dropMemoryIds.has(memory.id));
      for (const memory of keepMemories) this.putMemory(memory);
      const keepRuns = snapshot.compilerRuns.filter((item) => !item.outputMemoryIds?.some((id) => dropMemoryIds.has(id)));
      for (const run of keptWatermarks(keepRuns, snapshot.events, dropEvents)) this.putCompilerRun(run);
      for (const audit of snapshot.audits.filter((item) => !item.selectedIds.some((id) => dropMemoryIds.has(id)))) this.putRetrievalAudit(audit);
      return {
        ok: true,
        closed: true,
        eventsRemoved: dropEvents.size,
        memoriesRemoved: dropMemoryIds.size,
        ftsRemoved: dropMemoryIds.size,
        walRemoved: true,
        verifiedAbsent: true,
      };
    }
    const snapshot = this.exportAll();
    this.close();
    const keepEvents = snapshot.events.filter((event) => !matchesForgetTarget(event, target));
    const dropEventIds = new Set(snapshot.events.filter((event) => matchesForgetTarget(event, target)).map((event) => event.id));
    const directMemoryIds = new Set(snapshot.memories.filter(
      (memory) =>
        matchesForgetTarget({ id: memory.id, projectId: memory.projectId, providerScope: memory.providerScope }, target) ||
        memory.sourceEventIds.some((id) => dropEventIds.has(id)),
    ).map((memory) => memory.id));
    const dropMemoryIds = expandDependentMemoryIds(snapshot.memories, directMemoryIds);
    const keepMemories = snapshot.memories.filter((memory) => !dropMemoryIds.has(memory.id));
    const keepRuns = keptWatermarks(
      snapshot.compilerRuns.filter((run) => !run.outputMemoryIds?.some((id) => dropMemoryIds.has(id))),
      snapshot.events,
      dropEventIds,
    );
    const keepAudits = snapshot.audits.filter((audit) => !audit.selectedIds.some((id) => dropMemoryIds.has(id)));
    /*
     * The new database is built whole, in one transaction, beside the live
     * one, and only then renamed over it. This used to delete the live file
     * first, rename an empty schema into its place, and put the kept rows back
     * one at a time from memory: a crash or a force-quit in that stretch,
     * seconds long with the loop held on a large desk, lost every row not yet
     * put back. A rebuild file such a crash left behind then made every later
     * purge fail, and the store stayed closed. A failure anywhere now reopens
     * the live file as it was.
     */
    const temp = `${this.path}.rebuild`;
    let walRemoved = false;
    try {
      for (const leftover of [temp, `${temp}-journal`, `${temp}-wal`, `${temp}-shm`]) fs.rmSync(leftover, { force: true });
      const rebuilt = new DatabaseSync(temp);
      this.db = rebuilt;
      try {
        this.migrate();
        this.prepareFts();
        rebuilt.exec("BEGIN");
        try {
          for (const event of keepEvents) this.recordEvent(event);
          for (const memory of keepMemories) this.putMemory(memory);
          for (const run of keepRuns) this.putCompilerRun(run);
          for (const audit of keepAudits) this.putRetrievalAudit(audit);
          rebuilt.exec("COMMIT");
        } catch (error) {
          rebuilt.exec("ROLLBACK");
          throw error;
        }
      } finally {
        this.db = null;
        rebuilt.close();
      }
      walRemoved = removeSidecars(this.path, fs.existsSync, fs.unlinkSync);
      boundedReplace(temp, this.path, {
        renameSync: fs.renameSync,
        unlinkSync: fs.unlinkSync,
        existsSync: fs.existsSync,
        sleep: (ms) => {
          const until = Date.now() + ms;
          while (Date.now() < until) {
            /* bounded spin; tests inject a fake sleep */
          }
        },
      });
      walRemoved = removeSidecars(this.path, fs.existsSync, fs.unlinkSync) || walRemoved;
    } catch (error) {
      this.reopen();
      throw error;
    }
    this.reopen();
    const verifiedAbsent = this.listEvents({ includeTombstones: true }).every((event) => !matchesForgetTarget(event, target)) &&
      this.listMemories({ includeDeleted: true }).every(
        (memory) => !matchesForgetTarget({ id: memory.id, projectId: memory.projectId, providerScope: memory.providerScope }, target),
      );
    return {
      ok: true,
      closed: true,
      eventsRemoved: dropEventIds.size,
      memoriesRemoved: dropMemoryIds.size,
      ftsRemoved: dropMemoryIds.size,
      walRemoved,
      verifiedAbsent,
    };
  }

  putMemory(item: MemoryItem): void {
    const db = this.conn();
    db.prepare(
      `INSERT OR REPLACE INTO memory_items (
        id, intelligence_lane, memory_class, scope, project_id, provider_scope, statement, tags, source_event_ids, source_memory_ids,
        correlation_ids, compiler_run_id, confidence,
        verification, created_at, last_confirmed_at, superseded_at, expires_at, deleted_at, supersedes_id, contradicts_id, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      item.id,
      item.intelligenceLane ?? "legacy-unclassified",
      item.memoryClass,
      item.scope,
      item.projectId ?? null,
      item.providerScope ?? null,
      item.statement,
      item.tags ? json(item.tags) : null,
      json(item.sourceEventIds),
      item.sourceMemoryIds ? json(item.sourceMemoryIds) : null,
      item.correlationIds ? json(item.correlationIds) : null,
      item.compilerRunId ?? null,
      item.confidence ?? null,
      item.verification,
      item.createdAt,
      item.lastConfirmedAt ?? null,
      item.supersededAt ?? null,
      item.expiresAt ?? null,
      item.deletedAt ?? null,
      item.supersedesId ?? null,
      item.contradictsId ?? null,
      item.status,
    );
    this.indexMemory(item);
  }

  private indexMemory(item: MemoryItem) {
    if (!this.fts) return;
    this.unindex(item.id);
    if (item.status === "deleted" || item.status === "superseded" || item.deletedAt) return;
    if (item.status !== "active" && item.status !== "approved") return;
    this.conn()
      .prepare("INSERT INTO memory_fts (memory_id, statement, summary) VALUES (?, ?, ?)")
      .run(item.id, item.statement, (item.tags ?? []).join(" "));
  }

  private unindex(id: string) {
    if (!this.fts) return;
    try {
      this.conn().prepare("DELETE FROM memory_fts WHERE memory_id = ?").run(id);
    } catch {
      /* table may be missing in fallback */
    }
  }

  getMemory(id: string): MemoryItem | undefined {
    const row = this.conn().prepare("SELECT * FROM memory_items WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    return row ? rowMemory(row) : undefined;
  }

  listMemories(filter: MemoryFilter = {}): MemoryItem[] {
    if (filter.statuses && filter.statuses.length === 0) return [];
    const clauses: string[] = [];
    const params: string[] = [];
    if (filter.intelligenceLane) {
      clauses.push("intelligence_lane = ?");
      params.push(filter.intelligenceLane);
    }
    if (filter.statuses && filter.statuses.length > 0) {
      clauses.push(`status IN (${filter.statuses.map(() => "?").join(", ")})`);
      params.push(...filter.statuses);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = this.conn()
      .prepare(`SELECT * FROM memory_items ${where} ORDER BY rowid ASC`)
      .all(...params) as Record<string, unknown>[];
    return rows.map(rowMemory).filter((item) => {
      if (!filter.includeDeleted && (item.status === "deleted" || item.deletedAt)) return false;
      if (filter.intelligenceLane && item.intelligenceLane !== filter.intelligenceLane) return false;
      if (filter.memoryClass && item.memoryClass !== filter.memoryClass) return false;
      if (filter.projectId && item.projectId !== filter.projectId && item.scope !== "global-user") return false;
      if (filter.provider && item.memoryClass === "operations" && item.providerScope !== filter.provider) return false;
      if (filter.statuses && !filter.statuses.includes(item.status)) return false;
      return true;
    });
  }

  searchMemories(query: RetrievalQuery): RankedMemory[] {
    const visible = this.listMemories({ includeDeleted: false });
    if (this.fts && query.text?.trim()) {
      try {
        const hits = this.conn()
          .prepare("SELECT memory_id FROM memory_fts WHERE memory_fts MATCH ? ORDER BY rank")
          .all(query.text.trim()) as { memory_id: string }[];
        const byId = new Map(visible.map((item) => [item.id, item]));
        const boosted = hits
          .map((hit) => byId.get(hit.memory_id))
          .filter((item): item is MemoryItem => Boolean(item));
        const rest = visible.filter((item) => !boosted.some((hit) => hit.id === item.id));
        return capRetrieved(
          rankMemories([...boosted, ...rest], query).map((item) => ({
            ...item,
            score: item.score + lexicalScore(item.statement, query.text ?? ""),
          })),
          query.itemCap ?? DEFAULT_ITEM_CAP,
          query.tokenCap ?? DEFAULT_TOKEN_CAP,
        );
      } catch {
        /* MATCH syntax can fail; fall through */
      }
    }
    return capRetrieved(rankMemories(visible, query), query.itemCap ?? DEFAULT_ITEM_CAP, query.tokenCap ?? DEFAULT_TOKEN_CAP);
  }

  putCompilerRun(run: CompilerRun): void {
    this.conn()
      .prepare(
        `INSERT OR REPLACE INTO compiler_runs (
          id, intelligence_lane, input_from, input_to, event_watermark, memory_watermark, input_memory_ids, provider, model, effort, rationale,
          status, attempt, started_at, ended_at,
          input_tokens, output_tokens, cost_usd, error_class, output_memory_ids, input_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        run.id,
        run.intelligenceLane ?? "legacy-unclassified",
        run.inputFrom ?? null,
        run.inputTo ?? null,
        run.eventWatermark ?? null,
        run.memoryWatermark ?? null,
        run.inputMemoryIds ? json(run.inputMemoryIds) : null,
        run.provider ?? null,
        run.model ?? null,
        run.effort ?? null,
        run.rationale ?? null,
        run.status,
        run.attempt,
        run.startedAt ?? null,
        run.endedAt ?? null,
        run.inputTokens ?? null,
        run.outputTokens ?? null,
        run.costUsd ?? null,
        run.errorClass ?? null,
        run.outputMemoryIds ? json(run.outputMemoryIds) : null,
        run.inputHash,
      );
  }

  getCompilerRun(id: string): CompilerRun | undefined {
    const row = this.conn().prepare("SELECT * FROM compiler_runs WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    return row ? rowRun(row) : undefined;
  }

  listCompilerRuns(): CompilerRun[] {
    return (this.conn().prepare("SELECT * FROM compiler_runs ORDER BY started_at ASC").all() as Record<string, unknown>[]).map(rowRun);
  }

  lastCompletedRun(lane: IntelligenceLane): CompilerRun | undefined {
    const row = this.conn()
      .prepare("SELECT * FROM compiler_runs WHERE intelligence_lane = ? AND status = 'completed' ORDER BY started_at DESC LIMIT 1")
      .get(lane) as Record<string, unknown> | undefined;
    return row ? rowRun(row) : undefined;
  }

  runsForInput(lane: IntelligenceLane, inputHash: string): CompilerRun[] {
    return (
      this.conn()
        .prepare("SELECT * FROM compiler_runs WHERE intelligence_lane = ? AND input_hash = ? ORDER BY started_at ASC")
        .all(lane, inputHash) as Record<string, unknown>[]
    ).map(rowRun);
  }

  listCompletedRuns(lane: IntelligenceLane): CompilerRun[] {
    return (
      this.conn()
        .prepare("SELECT * FROM compiler_runs WHERE intelligence_lane = ? AND status = 'completed' ORDER BY started_at ASC")
        .all(lane) as Record<string, unknown>[]
    ).map(rowRun);
  }

  listSettledRuns(lane: IntelligenceLane): CompilerRun[] {
    return (
      this.conn()
        .prepare(
          "SELECT * FROM compiler_runs WHERE intelligence_lane = ? AND (status = 'completed' OR (status = 'failed' AND error_class = ?)) ORDER BY started_at ASC",
        )
        .all(lane, ABANDONED_INPUT) as Record<string, unknown>[]
    ).map(rowRun);
  }

  lastSettledRun(lane: IntelligenceLane): CompilerRun | undefined {
    const db = this.conn();
    const completed = db.prepare(COMPLETED_SETTLED_LOOKUP_SQL).get(lane) as Record<string, unknown> | undefined;
    const abandoned = db
      .prepare(
        "SELECT *, rowid AS settled_rowid FROM compiler_runs WHERE intelligence_lane = ? AND status = 'failed' AND error_class = ? ORDER BY started_at DESC LIMIT 1",
      )
      .get(lane, ABANDONED_INPUT) as Record<string, unknown> | undefined;
    const row = laterSettledRow(completed, abandoned);
    return row ? rowRun(row) : undefined;
  }

  unfinishedCompilerRun(): CompilerRun | undefined {
    const row = this.conn()
      .prepare("SELECT * FROM compiler_runs WHERE status IN ('pending', 'running', 'interrupted') ORDER BY started_at ASC LIMIT 1")
      .get() as Record<string, unknown> | undefined;
    return row ? rowRun(row) : undefined;
  }

  putRetrievalAudit(audit: RetrievalAudit): void {
    this.conn()
      .prepare(
        `INSERT OR REPLACE INTO retrieval_audit (
          id, created_at, session_id, project_id, provider, query_scope, candidate_ids, selected_ids, excluded_ids, scores, token_budget
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        audit.id,
        audit.createdAt,
        audit.sessionId ?? null,
        audit.projectId ?? null,
        audit.provider ?? null,
        audit.queryScope,
        json(audit.candidateIds),
        json(audit.selectedIds),
        json(audit.excludedIds),
        json(audit.scores),
        audit.tokenBudget,
      );
  }

  listAudits(): RetrievalAudit[] {
    return (this.conn().prepare("SELECT * FROM retrieval_audit").all() as Record<string, unknown>[]).map(rowAudit);
  }

  /**
   * The memory block a compile embeds. Read in the order
   * `boundedCompilerMemories` sorts, and stop once a group's cost passes the
   * same ceiling, so a lane that only grows is not loaded whole.
   */
  compilerMemories(lane: IntelligenceLane, maxMemoryChars: number): MemoryItem[] {
    return boundedCompilerMemories(
      [
        ...this.readCompilerStatus(lane, "active", maxMemoryChars),
        ...this.readCompilerStatus(lane, "approved", maxMemoryChars),
        ...this.readCompilerStatus(lane, "proposed", maxMemoryChars),
      ],
      maxMemoryChars,
    );
  }

  private readCompilerStatus(lane: IntelligenceLane, status: string, maxMemoryChars: number): MemoryItem[] {
    const kept: MemoryItem[] = [];
    let used = 0;
    for (const raw of this.conn().prepare(COMPILER_MEMORY_SQL).iterate(lane, status) as Iterable<Record<string, unknown>>) {
      const item = rowMemory(raw);
      const cost = (item.statement ?? "").length + (item.id ?? "").length + 64;
      if (kept.length > 0 && used + cost > maxMemoryChars) break;
      kept.push(item);
      used += cost;
    }
    return kept;
  }

  /**
   * One human record and one agent record that still share a project and a
   * correlation and are not both already settled. Preloads mismatch-settled IDs
   * and scans each lane once (projected to id/project/correlations via
   * `idx_memory_lane_status`) so large agent tables do not trigger O(H * A)
   * nested full-table scans on the main thread.
   */
  unreconciledPair(): MemoryItem[] {
    const db = this.conn();
    type HumanCandidate = { rank: number; id: string; reconciled: boolean };
    const humansByProject = new Map<string, Map<string, HumanCandidate[]>>();
    let humanRank = 0;

    const humanStmt = db.prepare(PAIR_CANDIDATE_SQL);
    for (const status of PAIR_STATUSES) {
      for (const raw of humanStmt.iterate(HUMAN_INTELLIGENCE_LANE, status) as Iterable<Record<string, unknown>>) {
        const projectId = typeof raw.project_id === "string" ? raw.project_id : "";
        if (!projectId) continue;
        const corrIds = parseJson<string[]>(raw.correlation_ids, []);
        if (!Array.isArray(corrIds) || corrIds.length === 0) continue;
        const id = String(raw.id);
        let byCorr = humansByProject.get(projectId);
        if (!byCorr) {
          byCorr = new Map<string, HumanCandidate[]>();
          humansByProject.set(projectId, byCorr);
        }
        const entry: HumanCandidate = { rank: humanRank++, id, reconciled: false };
        for (const corrId of corrIds) {
          if (typeof corrId !== "string" || !corrId) continue;
          let list = byCorr.get(corrId);
          if (!list) {
            list = [];
            byCorr.set(corrId, list);
          }
          list.push(entry);
        }
      }
    }
    if (humanRank === 0) return [];

    const reconciledIds = new Set<string>();
    const addSettledIds = (rawIds: unknown) => {
      const ids = parseJson<string[]>(rawIds, []);
      if (!Array.isArray(ids)) return;
      for (const id of ids) {
        if (typeof id === "string" && id) reconciledIds.add(id);
      }
    };
    for (const row of db.prepare(RUN_COMPLETED_INPUT_IDS_SQL).iterate(MISMATCH_INTELLIGENCE_LANE) as Iterable<Record<string, unknown>>) {
      addSettledIds(row.input_memory_ids);
    }
    for (const row of db.prepare(RUN_ABANDONED_INPUT_IDS_SQL).iterate(MISMATCH_INTELLIGENCE_LANE, ABANDONED_INPUT) as Iterable<Record<string, unknown>>) {
      addSettledIds(row.input_memory_ids);
    }
    if (reconciledIds.size > 0) {
      for (const byCorr of humansByProject.values()) {
        for (const list of byCorr.values()) {
          for (const entry of list) {
            if (reconciledIds.has(entry.id)) entry.reconciled = true;
          }
        }
      }
    }

    let bestHumanRank = Number.POSITIVE_INFINITY;
    let bestHumanId = "";
    let bestAgentId = "";
    const agentStmt = db.prepare(PAIR_CANDIDATE_SQL);
    for (const status of PAIR_STATUSES) {
      for (const raw of agentStmt.iterate(AGENT_INTELLIGENCE_LANE, status) as Iterable<Record<string, unknown>>) {
        const projectId = typeof raw.project_id === "string" ? raw.project_id : "";
        const byCorr = humansByProject.get(projectId);
        if (!byCorr) continue;
        const corrIds = parseJson<string[]>(raw.correlation_ids, []);
        if (!Array.isArray(corrIds) || corrIds.length === 0) continue;
        const agentId = String(raw.id);
        let agentReconciled: boolean | undefined;
        for (const corrId of corrIds) {
          if (typeof corrId !== "string" || !corrId) continue;
          const candidates = byCorr.get(corrId);
          if (!candidates) continue;
          for (const candidate of candidates) {
            if (candidate.rank >= bestHumanRank) break;
            if (candidate.reconciled) {
              if (agentReconciled === undefined) agentReconciled = reconciledIds.has(agentId);
              if (agentReconciled) continue;
            }
            bestHumanRank = candidate.rank;
            bestHumanId = candidate.id;
            bestAgentId = agentId;
            break;
          }
        }
        if (bestHumanRank === 0) break;
      }
      if (bestHumanRank === 0) break;
    }

    if (!bestHumanId || !bestAgentId) return [];
    const byId = db.prepare(MEMORY_BY_ID_SQL);
    const humanRaw = byId.get(bestHumanId) as Record<string, unknown> | undefined;
    const agentRaw = byId.get(bestAgentId) as Record<string, unknown> | undefined;
    if (!humanRaw || !agentRaw) return [];
    return [rowMemory(humanRaw), rowMemory(agentRaw)];
  }

  /** Counts for the Learning pane. Aggregates only: the tables are not loaded. */
  paneStats(): LearningIndexStats {
    const db = this.conn();
    const eventCount = db.prepare(PANE_EVENT_COUNT_SQL);
    let indexedEvents = 0;
    let indexedHumanEvents = 0;
    let indexedAgentEvents = 0;
    let latestEventAt: number | undefined;
    for (const actor of PANE_ACTORS) {
      const row = eventCount.get(actor) as { n?: number | bigint; latest?: number | null };
      const count = Number(row?.n ?? 0);
      indexedEvents += count;
      if (actor === "human") indexedHumanEvents = count;
      if (actor === "agent") indexedAgentEvents = count;
      if (typeof row?.latest === "number" && (latestEventAt === undefined || row.latest > latestEventAt)) {
        latestEventAt = row.latest;
      }
    }
    const memoryCount = db.prepare(PANE_MEMORY_COUNT_SQL);
    const memoriesIn = (lane: IntelligenceLane) => {
      let count = 0;
      for (const status of VISIBLE_MEMORY_STATUSES) {
        count += Number((memoryCount.get(lane, status) as { n?: number | bigint } | undefined)?.n ?? 0);
      }
      return count;
    };
    const runCount = db.prepare(PANE_RUN_COUNT_SQL);
    let completedRuns = 0;
    let latestCompileAt = 0;
    for (const lane of [HUMAN_INTELLIGENCE_LANE, AGENT_INTELLIGENCE_LANE, MISMATCH_INTELLIGENCE_LANE]) {
      const row = runCount.get(lane) as { n?: number | bigint; latest?: number | null };
      completedRuns += Number(row?.n ?? 0);
      if (typeof row?.latest === "number" && row.latest > latestCompileAt) latestCompileAt = row.latest;
    }
    return {
      indexedEvents,
      indexedHumanEvents,
      indexedAgentEvents,
      compiledEvents: this.compiledCount(HUMAN_INTELLIGENCE_LANE, "human"),
      compiledAgentEvents: this.compiledCount(AGENT_INTELLIGENCE_LANE, "agent"),
      memories: memoriesIn(HUMAN_INTELLIGENCE_LANE),
      agentMemories: memoriesIn(AGENT_INTELLIGENCE_LANE),
      mismatchMemories: memoriesIn(MISMATCH_INTELLIGENCE_LANE),
      completedRuns,
      latestEventAt: indexedEvents > 0 ? latestEventAt : undefined,
      latestCompileAt: latestCompileAt > 0 ? latestCompileAt : undefined,
    };
  }

  private compiledCount(lane: IntelligenceLane, actor: "human" | "agent"): number {
    const db = this.conn();
    const last = db.prepare(PANE_LAST_COMPLETED_SQL).get(lane) as { event_watermark?: unknown } | undefined;
    const watermark = typeof last?.event_watermark === "string" ? last.event_watermark : "";
    if (!watermark) return 0;
    const row = db.prepare(PANE_COMPILED_COUNT_SQL).get(
      actor,
      watermark,
      actor,
      watermark,
      watermark,
      watermark,
    ) as { n?: number | bigint } | undefined;
    return Number(row?.n ?? 0);
  }

  exportAll(): LearningExportPayload {
    return {
      exportedAt: Date.now(),
      schemaVersion: LEARNING_SCHEMA_VERSION,
      events: this.listEvents({ includeTombstones: true }),
      memories: this.listMemories({ includeDeleted: true }),
      compilerRuns: this.listCompilerRuns(),
      audits: this.listAudits(),
    };
  }

  integrityCheck(): { ok: boolean; fts: boolean } {
    const probe = this.probe();
    return { ok: probe.integrity && probe.writable, fts: this.fts };
  }
}

/**
 * The learning store on disk, or one in memory when the file will not open.
 *
 * The desk opens this in its ready handler, before its window exists. A
 * learning.sqlite that is not a database, or a disk too full to migrate it,
 * threw out of that handler: no window, the single-instance lock still held,
 * and every relaunch focused a window that was never made. Learning is
 * optional and the desk is not, so this session learns in memory and the file
 * stays where it is for the person to keep or remove.
 */
export function openSqliteMemoryStore(userData: string, onFail?: (error: unknown) => void): SqliteMemoryStore {
  try {
    return new SqliteMemoryStore(userData);
  } catch (error) {
    onFail?.(error);
    return new SqliteMemoryStore(":memory:");
  }
}

export { learningDatabasePath, learningSidecarPaths } from "../src/lib/learning-paths";

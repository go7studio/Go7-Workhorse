import { customBotAttached, customBotEnabled, customBotModels } from "./custom-bots";
import { isGrokBotModel, isGrokBotName, isGrokBotUrl } from "./custom-http-identity";
import { canonicalCustomModelQuery, modelName } from "./models";
import { providerById } from "./providers";
import { customBotDisplayLabel } from "./session";
import type { CustomBot, ProviderId, Session, Settings } from "./types";
import type { RoutingCandidate } from "./routing";
import { isLocalEndpoint, isPrivateOrTailnetHost } from "./usage";
import type { DeskCallRow } from "./watch";

export const STOCK_SPAWN_IDS = ["grok", "claude", "codex", "cursor", "gemini"] as const;

export type SpawnAllowlistId = (typeof STOCK_SPAWN_IDS)[number] | `bot:${string}`;

export type SpawnPickerModelRow = {
  id: string;
  model: string;
  name: string;
};

export type SpawnPickerRow = {
  id: string;
  name: string;
  models?: SpawnPickerModelRow[];
};

const STOCK_ID_SET = new Set<string>(STOCK_SPAWN_IDS);

function isStockSpawnId(value: string): value is (typeof STOCK_SPAWN_IDS)[number] {
  return STOCK_ID_SET.has(value);
}

export function parseCustomSpawnId(value: string): { botId: string; model?: string } | null {
  if (!value.startsWith("bot:")) return null;
  const rest = value.slice(4);
  const sep = rest.indexOf(":");
  if (sep === -1) {
    const botId = rest.trim();
    return botId ? { botId } : null;
  }
  const botId = rest.slice(0, sep).trim();
  const model = rest.slice(sep + 1).trim();
  return botId && model ? { botId, model } : null;
}

function isCustomSpawnId(value: string): value is `bot:${string}` {
  return parseCustomSpawnId(value) !== null;
}

/** Stored ids only. Empty or junk means all bots. */
export function normalizeSpawnAllowlist(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const ids: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const id = trimmed.startsWith("cursor:") ? "cursor" : trimmed.startsWith("gemini:") ? "gemini" : trimmed;
    if (!isStockSpawnId(id) && !isCustomSpawnId(id)) continue;
    if (!ids.includes(id)) ids.push(id);
  }
  return ids.length > 0 ? ids : undefined;
}

export function spawnAllowlistActive(raw: unknown): boolean {
  return Boolean(normalizeSpawnAllowlist(raw));
}

export function isGrokBotCustom(bot: Pick<CustomBot, "name" | "model" | "baseUrl">): boolean {
  return isGrokBotUrl(bot.baseUrl) || isGrokBotModel(bot.model) || isGrokBotName(bot.name);
}

export function spawnAllowlistIdForCatalogRow(row: Pick<DeskCallRow, "id" | "provider" | "kind">): string | undefined {
  if (row.kind === "custom" || row.provider === "custom") {
    return row.id.startsWith("bot:") ? row.id : `bot:${row.id}`;
  }
  if (row.provider === "cursor" || row.id.startsWith("cursor:")) return "cursor";
  if (row.provider === "gemini" || row.id.startsWith("gemini:")) return "gemini";
  if (row.provider === "grok" || row.provider === "claude" || row.provider === "codex") return row.provider;
  return undefined;
}

export function spawnAllowlistIdForSpec(spec: {
  provider?: ProviderId | string;
  customBotId?: string;
}): string | undefined {
  if (spec.customBotId?.trim()) return `bot:${spec.customBotId.trim()}`;
  const provider = typeof spec.provider === "string" ? spec.provider.trim() : "";
  if (provider === "cursor") return "cursor";
  if (provider === "gemini") return "gemini";
  if (provider === "grok" || provider === "claude" || provider === "codex") return provider;
  return undefined;
}

export function spawnIdentityAllowed(allowlist: string[] | undefined, id: string | undefined): boolean {
  const ids = normalizeSpawnAllowlist(allowlist);
  if (!ids) return true;
  if (!id) return false;
  if (ids.includes(id)) return true;
  const parsed = parseCustomSpawnId(id);
  if (!parsed) return false;
  if (parsed.model) {
    const wantModel = parsed.model.toLowerCase();
    return ids.some((entry) => {
      const candidate = parseCustomSpawnId(entry);
      if (!candidate || candidate.botId !== parsed.botId) return false;
      return !candidate.model || candidate.model.toLowerCase() === wantModel;
    });
  }
  return ids.some((entry) => {
    const candidate = parseCustomSpawnId(entry);
    return candidate !== null && candidate.botId === parsed.botId;
  });
}

export function spawnSpecAllowed(
  allowlist: string[] | undefined,
  spec: { provider?: ProviderId | string; customBotId?: string; model?: string },
): boolean {
  const ids = normalizeSpawnAllowlist(allowlist);
  if (!ids) return true;
  if (spec.customBotId?.trim() && spec.model?.trim()) {
    return spawnIdentityAllowed(ids, `bot:${spec.customBotId.trim()}:${spec.model.trim()}`);
  }
  return spawnIdentityAllowed(ids, spawnAllowlistIdForSpec(spec));
}

export function filterCatalogBySpawnAllowlist<
  T extends Pick<DeskCallRow, "id" | "provider" | "kind"> & {
    model?: string;
    models?: Array<{ id: string; name: string }>;
  },
>(
  rows: T[],
  allowlist: string[] | undefined,
): T[] {
  const ids = normalizeSpawnAllowlist(allowlist);
  if (!ids) return rows;
  const out: T[] = [];
  for (const row of rows) {
    const rowId = spawnAllowlistIdForCatalogRow(row);
    if (!spawnIdentityAllowed(ids, rowId)) continue;
    const parsedRow = rowId ? parseCustomSpawnId(rowId) : null;
    if (parsedRow && !parsedRow.model && row.models?.length) {
      const botEntries = ids
        .map((entry) => parseCustomSpawnId(entry))
        .filter((entry): entry is { botId: string; model?: string } => entry !== null && entry.botId === parsedRow.botId);
      const hasWholeBot = botEntries.some((entry) => !entry.model);
      if (!hasWholeBot && botEntries.length > 0) {
        const allowedModels = new Set(
          botEntries.map((entry) => entry.model!.toLowerCase()),
        );
        const pruned = row.models.filter((item) => allowedModels.has(item.id.toLowerCase()));
        if (pruned.length === 0) continue;
        out.push({
          ...row,
          model: pruned[0]!.id,
          models: pruned,
        });
        continue;
      }
    }
    out.push(row);
  }
  return out;
}

export function filterCandidatesBySpawnAllowlist<
  T extends Pick<RoutingCandidate, "provider" | "customBotId"> & { model?: string },
>(
  candidates: T[],
  allowlist: string[] | undefined,
): T[] {
  const ids = normalizeSpawnAllowlist(allowlist);
  if (!ids) return candidates;
  return candidates.filter((candidate) => spawnSpecAllowed(ids, candidate));
}

export function spawnAllowlistBlockedError(name: string): string {
  const label = name.trim() || "that bot";
  return `this chat’s Orchestrate setting does not include ${label}`;
}

export function spawnPickerRows(settings: {
  llms: Settings["llms"];
  customBots: CustomBot[];
}): SpawnPickerRow[] {
  const rows: SpawnPickerRow[] = [];
  for (const id of STOCK_SPAWN_IDS) {
    if (id === "gemini") continue;
    const link = settings.llms[id];
    if (!link?.connected || link.enabled === false) continue;
    rows.push({ id, name: providerById(id).name });
  }
  for (const bot of settings.customBots) {
    if (!customBotEnabled(bot) || !customBotAttached(bot) || isGrokBotCustom(bot)) continue;
    const models = customBotModels(bot);
    rows.push({
      id: `bot:${bot.id}`,
      name: bot.name.trim() || bot.model,
      ...(models.length > 1
        ? {
            models: models.map((model) => ({
              id: `bot:${bot.id}:${model}`,
              model,
              name: modelName("custom", model),
            })),
          }
        : {}),
    });
  }
  return rows;
}

export function toggleSpawnAllowlistId(
  current: string[] | undefined,
  id: string,
  availableIds: string[],
): string[] | undefined {
  if (!availableIds.includes(id)) return normalizeSpawnAllowlist(current);
  const active = normalizeSpawnAllowlist(current);
  const on = new Set(active ?? availableIds);
  if (on.has(id)) on.delete(id);
  else on.add(id);
  const next = availableIds.filter((item) => on.has(item));
  if (next.length === 0 || next.length === availableIds.length) return undefined;
  return next;
}

function finalizeSpawnAllowlist(ids: string[], rows: SpawnPickerRow[]): string[] | undefined {
  const deduped: string[] = [];
  for (const raw of ids) {
    if (!deduped.includes(raw)) deduped.push(raw);
  }
  if (deduped.length === 0) return undefined;
  const allWhole = rows.every((row) => {
    if (deduped.includes(row.id)) return true;
    if (!row.models?.length) return false;
    return row.models.every((m) =>
      deduped.some((entry) => entry.toLowerCase() === m.id.toLowerCase()),
    );
  });
  return allWhole ? undefined : deduped;
}

export function toggleSpawnAllowlistTarget(
  current: string[] | undefined,
  targetId: string,
  rows: SpawnPickerRow[],
): string[] | undefined {
  const active = normalizeSpawnAllowlist(current);
  const parsed = parseCustomSpawnId(targetId);
  const baseIds = active ? [...active] : rows.map((row) => row.id);

  if (parsed?.model) {
    const parentRow = rows.find((row) => row.id === `bot:${parsed.botId}`);
    if (!parentRow?.models?.length) {
      return toggleSpawnAllowlistId(current, `bot:${parsed.botId}`, rows.map((row) => row.id));
    }
    const wantModel = parsed.model.toLowerCase();
    const matchedModel = parentRow.models.find((m) => m.model.toLowerCase() === wantModel);
    if (!matchedModel) return normalizeSpawnAllowlist(current);
    const hasWholeBot = baseIds.includes(parentRow.id);
    if (hasWholeBot) {
      const next = baseIds.filter((entry) => {
        if (entry === parentRow.id) return false;
        const c = parseCustomSpawnId(entry);
        return !(c && c.botId === parsed.botId);
      });
      for (const m of parentRow.models) {
        if (m.id !== matchedModel.id) next.push(m.id);
      }
      return finalizeSpawnAllowlist(next, rows);
    }
    const alreadyOn = baseIds.some((entry) => entry.toLowerCase() === matchedModel.id.toLowerCase());
    let next = alreadyOn
      ? baseIds.filter((entry) => entry.toLowerCase() !== matchedModel.id.toLowerCase())
      : [...baseIds, matchedModel.id];
    const selectedModelsForBot = parentRow.models.filter((m) =>
      next.some((entry) => entry.toLowerCase() === m.id.toLowerCase()),
    );
    if (selectedModelsForBot.length === parentRow.models.length) {
      next = [
        ...next.filter((entry) => {
          const c = parseCustomSpawnId(entry);
          return !(c && c.botId === parsed.botId);
        }),
        parentRow.id,
      ];
    }
    return finalizeSpawnAllowlist(next, rows);
  }

  const row = rows.find((item) => item.id === targetId);
  if (!row) return normalizeSpawnAllowlist(current);
  const botParsed = parseCustomSpawnId(targetId);
  if (botParsed && !botParsed.model) {
    const hasWholeBot = baseIds.includes(row.id);
    const withoutBot = baseIds.filter((entry) => {
      if (entry === row.id) return false;
      const c = parseCustomSpawnId(entry);
      return !(c && c.botId === botParsed.botId);
    });
    const next = hasWholeBot ? withoutBot : [...withoutBot, row.id];
    return finalizeSpawnAllowlist(next, rows);
  }
  return toggleSpawnAllowlistId(current, targetId, rows.map((item) => item.id));
}

export function selectOnlySpawnAllowlistTarget(
  targetId: string,
  rows: SpawnPickerRow[],
): string[] | undefined {
  const parsed = parseCustomSpawnId(targetId);
  if (parsed?.model) {
    const parentRow = rows.find((row) => row.id === `bot:${parsed.botId}`);
    const matched = parentRow?.models?.find((m) => m.model.toLowerCase() === parsed.model!.toLowerCase());
    if (!matched) return undefined;
    return finalizeSpawnAllowlist([matched.id], rows);
  }
  if (!rows.some((row) => row.id === targetId)) return undefined;
  return finalizeSpawnAllowlist([targetId], rows);
}

export function rootSessionOf<T extends { id: string; parentId?: string }>(
  sessions: T[],
  fromId: string,
): T | undefined {
  let current = sessions.find((item) => item.id === fromId);
  const seen = new Set<string>();
  while (current?.parentId && !seen.has(current.id)) {
    seen.add(current.id);
    const parent = sessions.find((item) => item.id === current!.parentId);
    if (!parent) break;
    current = parent;
  }
  return current;
}

function intersectPair(left: string, right: string): string | null {
  if (left === right) return left;
  const a = parseCustomSpawnId(left);
  const b = parseCustomSpawnId(right);
  if (!a || !b || a.botId !== b.botId) return null;
  if (!a.model && b.model) return right;
  if (a.model && !b.model) return left;
  if (a.model && b.model && a.model.toLowerCase() === b.model.toLowerCase()) return left;
  return null;
}

export function intersectSpawnAllowlists(
  left: string[] | undefined,
  right: string[] | undefined,
): { allowlist?: string[]; empty?: boolean } {
  const a = normalizeSpawnAllowlist(left);
  const b = normalizeSpawnAllowlist(right);
  if (!a && !b) return { allowlist: undefined };
  if (!a) return { allowlist: b };
  if (!b) return { allowlist: a };
  const common: string[] = [];
  for (const itemA of a) {
    for (const itemB of b) {
      const hit = intersectPair(itemA, itemB);
      if (hit && !common.some((existing) => existing.toLowerCase() === hit.toLowerCase())) {
        common.push(hit);
      }
    }
  }
  return common.length > 0 ? { allowlist: common } : { allowlist: [], empty: true };
}

function isLocalCustomBotForAllowlist(bot: CustomBot): boolean {
  if (isGrokBotCustom(bot)) return false;
  if (bot.routingProfile?.local === true) return true;
  if (Object.values(bot.routingProfiles ?? {}).some((profile) => profile?.local === true)) return true;
  return Boolean(bot.baseUrl && (isLocalEndpoint(bot.baseUrl) || isPrivateOrTailnetHost(bot.baseUrl)));
}

/**
 * Resolve positive `allowedBots` names/ids/models and/or `localOnly: true` into
 * canonical desk allowlist ids (`grok`, `claude`, `codex`, `cursor`, `bot:<id>`).
 */
export function resolveRequestedSpawnAllowlist(
  input: { allowedBots?: string[]; localOnly?: boolean },
  settings: { llms: Settings["llms"]; customBots: CustomBot[] },
): { allowlist?: string[]; error?: string } {
  const enabledBots = settings.customBots.filter(
    (bot) => customBotEnabled(bot) && customBotAttached(bot) && !isGrokBotCustom(bot),
  );
  let requestedIds: string[] | undefined;
  const entries = (input.allowedBots ?? [])
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
  if (entries.length > 0) {
    const resolved: string[] = [];
    for (const entry of entries) {
      const lower = entry.toLowerCase();
      const normalized = normalizeSpawnAllowlist([entry])?.[0];
      let matchedId: string | undefined;
      if (normalized) {
        if (normalized.startsWith("bot:")) {
          const parsed = parseCustomSpawnId(normalized);
          if (parsed) {
            const bot = enabledBots.find((candidate) => candidate.id === parsed.botId);
            if (bot) {
              if (!parsed.model) {
                matchedId = `bot:${bot.id}`;
              } else {
                const want = parsed.model.toLowerCase();
                const canonicalWant = canonicalCustomModelQuery(parsed.model).toLowerCase();
                const models = customBotModels(bot);
                const exactModel = models.find((model) => {
                  const idLower = model.trim().toLowerCase();
                  const displayLower = modelName("custom", model).toLowerCase();
                  return idLower === want || idLower === canonicalWant || displayLower === want || displayLower === canonicalWant;
                });
                if (exactModel) matchedId = `bot:${bot.id}:${exactModel}`;
              }
            }
          }
        } else if (isStockSpawnId(normalized) && normalized !== "gemini") {
          const link = settings.llms[normalized];
          if (link?.connected && link.enabled !== false) matchedId = normalized;
        }
      }
      if (!matchedId) {
        for (const id of STOCK_SPAWN_IDS) {
          if (id === "gemini") continue;
          const link = settings.llms[id];
          if (!link?.connected || link.enabled === false) continue;
          if (id === lower || providerById(id).name.toLowerCase() === lower) {
            matchedId = id;
            break;
          }
        }
      }
      if (!matchedId) {
        const byBot = enabledBots.find(
          (candidate) => candidate.id.toLowerCase() === lower || candidate.name.trim().toLowerCase() === lower,
        );
        if (byBot) {
          matchedId = `bot:${byBot.id}`;
        } else {
          const canonicalEntry = canonicalCustomModelQuery(entry).toLowerCase();
          for (const candidate of enabledBots) {
            const models = customBotModels(candidate);
            const matchedModel = models.find((model) => {
              const idLower = model.trim().toLowerCase();
              const displayLower = modelName("custom", model).toLowerCase();
              return idLower === lower || idLower === canonicalEntry || displayLower === lower || displayLower === canonicalEntry;
            });
            if (matchedModel) {
              matchedId = models.length > 1 ? `bot:${candidate.id}:${matchedModel}` : `bot:${candidate.id}`;
              break;
            }
          }
        }
      }
      if (!matchedId) {
        return { error: `allowedBots entry "${entry}" does not match any enabled bot on this desk` };
      }
      if (!resolved.includes(matchedId)) resolved.push(matchedId);
    }
    requestedIds = resolved;
  }

  let localIds: string[] | undefined;
  if (input.localOnly === true) {
    localIds = enabledBots.filter(isLocalCustomBotForAllowlist).map((bot) => `bot:${bot.id}`);
    if (localIds.length === 0) {
      return { error: "localOnly requested, but no enabled local custom bot is configured on this desk" };
    }
  }

  const combined = intersectSpawnAllowlists(requestedIds, localIds);
  if (combined.empty) {
    return { error: "allowedBots and localOnly leave no eligible local bots on this desk" };
  }
  return { allowlist: combined.allowlist };
}

export function spawnAllowlistForCaller(
  sessions: Pick<Session, "id" | "parentId" | "spawnAllowlist">[],
  fromId: string,
): string[] | undefined {
  let current = sessions.find((item) => item.id === fromId);
  const seen = new Set<string>();
  let effective: string[] | undefined;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    const own = normalizeSpawnAllowlist(current.spawnAllowlist);
    if (own) {
      effective = effective ? intersectSpawnAllowlists(effective, own).allowlist ?? [] : own;
    }
    if (!current.parentId) break;
    current = sessions.find((item) => item.id === current!.parentId);
  }
  return effective;
}

export function orchestrateChipLabel(allowlist: string[] | undefined): string {
  const ids = normalizeSpawnAllowlist(allowlist);
  if (!ids) return "Orchestrate";
  return `Orchestrate · ${ids.length}`;
}

export function spawnAllowlistNames(
  allowlist: string[] | undefined,
  settings: { llms: Settings["llms"]; customBots: CustomBot[] },
): string[] | undefined {
  const ids = normalizeSpawnAllowlist(allowlist);
  if (!ids) return undefined;
  const rows = spawnPickerRows(settings);
  const names: string[] = [];
  for (const id of ids) {
    const parsed = parseCustomSpawnId(id);
    if (parsed?.model) {
      const label = modelName("custom", parsed.model);
      if (!names.includes(label)) names.push(label);
      continue;
    }
    const row = rows.find((item) => item.id === id);
    if (row && !names.includes(row.name)) names.push(row.name);
  }
  return names.length > 0 ? names : ids;
}

export function spawnSpecDisplayName(
  spec: { provider?: ProviderId | string; customBotId?: string; model?: string; title?: string },
  settings?: { customBots?: CustomBot[] },
): string {
  if (spec.customBotId) {
    const bot = settings?.customBots?.find((item) => item.id === spec.customBotId);
    if (bot) return customBotDisplayLabel(bot, spec.model);
    if (spec.model?.trim()) return modelName("custom", spec.model);
  }
  const title = spec.title?.trim();
  if (title) return title;
  const provider = typeof spec.provider === "string" ? spec.provider : "";
  if (provider === "grok" || provider === "claude" || provider === "codex" || provider === "cursor" || provider === "gemini") {
    return providerById(provider).name;
  }
  return "that bot";
}

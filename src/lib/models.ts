import { cursorFamilyId } from "./cursor-catalog";
import { isGrokBotModel } from "./custom-http-identity";
import type { EffortLevel, ProviderId, SandboxProfile } from "./types";

export type ReasoningLevel = {
  id: EffortLevel;
  label: string;
  hint?: string;
};

export type ModelInfo = {
  id: string;
  name: string;
  effort: boolean;
  contextWindow: number;
  /**
   * Sizes this model can run at, when it offers more than one.
   * `contextWindow` stays the size a new chat uses until someone picks.
   */
  contextWindows?: number[];
  reasoningLevels?: ReasoningLevel[];
  /** Other vendor ids that are this same family (effort/fast spellings). */
  aliases?: string[];
  /**
   * The host itself published this row, window included. Only a custom host
   * sets it, and only its own `/models` answer can: a seeded row is Workhorse
   * guessing, and a guess must never outrank the window an owner saved.
   */
  hostListed?: boolean;
  /**
   * Which custom slot published it. Two bots may serve the same model id at
   * different windows — a Synthetic key and a self-hosted box both answer
   * `hf:moonshotai/Kimi-K3` — and neither may inherit the other's number.
   * Context never pools across slots, so a window is only ever read back with
   * the bot it came from.
   */
  customBotId?: string;
};

export type ModelChoice = {
  provider: ProviderId;
  model: string;
  effort: EffortLevel | null;
  sandbox: SandboxProfile;
  mode?: import("./types").PermissionMode;
  customBotId?: string;
  /** Typed by the person, not on any list; the vendor decides at the first turn. */
  unlisted?: boolean;
};

export const EFFORTS: ReasoningLevel[] = [
  { id: "low", label: "Low", hint: "Faster replies. Lighter reasoning." },
  { id: "medium", label: "Medium", hint: "Balanced speed and depth." },
  { id: "high", label: "High", hint: "More time on hard steps." },
  { id: "xhigh", label: "Extra", hint: "Deepest Grok reasoning." },
];

/**
 * Claude Code's own levels: `claude --effort <low|medium|high|xhigh|max>`, plus
 * the Default the agent starts a session on, where the model decides how long
 * to think. The session advertises exactly these for the picked model.
 */
export const CLAUDE_EFFORTS: ReasoningLevel[] = [
  { id: "adaptive", label: "Default", hint: "Claude decides how long to think per step." },
  { id: "low", label: "Low", hint: "Short thinking. Quick edits and questions." },
  { id: "medium", label: "Medium", hint: "Everyday work. Balances speed and depth." },
  { id: "high", label: "High", hint: "Longer thinking on hard steps." },
  { id: "xhigh", label: "Xhigh", hint: "Sustained thinking for long agent runs." },
  { id: "max", label: "Max", hint: "The most thinking this model will do." },
];

export const MINIMAX_EFFORTS: ReasoningLevel[] = [
  { id: "off", label: "Off", hint: "Answer directly. No thinking blocks." },
  { id: "minimal", label: "Minimal", hint: "A short think, then answer." },
  { id: "low", label: "Low", hint: "Light reasoning for simple steps." },
  { id: "medium", label: "Medium", hint: "Balanced MiniMax thinking." },
  { id: "high", label: "High", hint: "Deep thinking for hard work." },
];

/** M4 thinking stays on. The dial changes the budget. There is no Off. */
export const MINIMAX_M4_EFFORTS: ReasoningLevel[] = MINIMAX_EFFORTS.filter((item) => item.id !== "off");

/** Qwen 3.8's published reasoning controls, plus its explicit direct mode. */
export const QWEN38_EFFORTS: ReasoningLevel[] = [
  { id: "off", label: "Off", hint: "Answer directly without a thinking block." },
  { id: "low", label: "Low", hint: "Efficient reasoning for quick tasks." },
  { id: "medium", label: "Medium", hint: "Balanced Qwen reasoning." },
  { id: "xhigh", label: "Extra", hint: "Qwen's deepest reasoning mode." },
];

export const CODEX_EFFORTS: ReasoningLevel[] = [
  { id: "low", label: "Low", hint: "Fast responses with lighter reasoning." },
  { id: "medium", label: "Medium", hint: "Balances speed and reasoning depth for everyday tasks." },
  { id: "high", label: "High", hint: "Greater reasoning depth for complex problems." },
  { id: "xhigh", label: "Extra", hint: "Extra high reasoning depth for complex problems." },
  { id: "max", label: "Max", hint: "Maximum reasoning depth for the hardest problems." },
  { id: "ultra", label: "Ultra", hint: "Maximum reasoning with automatic task delegation." },
];

/** Last-resort list when a vendor cache is missing. Live lists overlay this. */
export const MODEL_CATALOG: Record<ProviderId, ModelInfo[]> = {
  grok: [
    { id: "grok-4.7", name: "Grok 4.7", effort: true, contextWindow: 500_000, contextWindows: [256_000, 500_000] },
    { id: "grok-4.6", name: "Grok 4.6", effort: true, contextWindow: 500_000, contextWindows: [256_000, 500_000] },
    { id: "grok-4.5", name: "Grok 4.5", effort: true, contextWindow: 500_000, contextWindows: [256_000, 500_000] },
  ],
  claude: [
    { id: "claude-fable-5", name: "Fable 5", effort: true, contextWindow: 1_000_000 },
    { id: "claude-fable-5-1", name: "Fable 5.1", effort: true, contextWindow: 1_000_000 },
    { id: "claude-opus-5-5", name: "Opus 5.5", effort: true, contextWindow: 1_000_000 },
    { id: "claude-opus-5", name: "Opus 5", effort: true, contextWindow: 1_000_000 },
    { id: "claude-sonnet-5", name: "Sonnet 5", effort: true, contextWindow: 1_000_000 },
    { id: "claude-sonnet-5-5", name: "Sonnet 5.5", effort: true, contextWindow: 1_000_000 },
    { id: "claude-haiku-5-5", name: "Haiku 5.5", effort: true, contextWindow: 1_000_000 },
    { id: "claude-haiku-4-5", name: "Haiku 4.5", effort: true, contextWindow: 200_000 },
    { id: "claude-opus-4-8", name: "Opus 4.8", effort: true, contextWindow: 1_000_000 },
    { id: "claude-sonnet-4-6", name: "Sonnet 4.6", effort: true, contextWindow: 1_000_000 },
  ],
  codex: [
    { id: "gpt-5.6-sol", name: "GPT-5.6-Sol", effort: true, contextWindow: 1_050_000 },
    { id: "gpt-5.6-terra", name: "GPT-5.6-Terra", effort: true, contextWindow: 1_050_000 },
    { id: "gpt-5.6-luna", name: "GPT-5.6-Luna", effort: true, contextWindow: 1_050_000 },
    { id: "gpt-6-astra", name: "GPT-6-Astra", effort: true, contextWindow: 872_000 },
    { id: "gpt-5.5", name: "GPT-5.5", effort: true, contextWindow: 1_050_000 },
    { id: "gpt-5.4", name: "GPT-5.4", effort: true, contextWindow: 1_050_000 },
    { id: "gpt-5.4-mini", name: "GPT-5.4-Mini", effort: true, contextWindow: 400_000 },
  ],
  cursor: [
    { id: "composer-2.5", name: "Composer 2.5", effort: true, contextWindow: 200_000 },
    { id: "auto", name: "Auto (Cursor)", effort: true, contextWindow: 200_000 },
    {
      id: "grok-4.7-high",
      name: "Cursor Grok 4.7",
      effort: false,
      contextWindow: 500_000,
      contextWindows: [256_000, 500_000],
    },
    { id: "cursor-grok-4.6-high", name: "Cursor Grok 4.6", effort: false, contextWindow: 200_000 },
    { id: "cursor-grok-4.5-high", name: "Cursor Grok 4.5", effort: false, contextWindow: 200_000 },
  ],
  gemini: [
    { id: "gemini-3.8-flash-high", name: "Gemini 3.8 Flash (High)", effort: false, contextWindow: 1_000_000 },
    { id: "gemini-3.8-flash-medium", name: "Gemini 3.8 Flash (Medium)", effort: false, contextWindow: 1_000_000 },
    { id: "gemini-3.8-flash-low", name: "Gemini 3.8 Flash (Low)", effort: false, contextWindow: 1_000_000 },
    { id: "gemini-4-argon-medium", name: "Gemini 4 Argon (Medium)", effort: false, contextWindow: 1_000_000 },
    { id: "gemini-4-argon-high", name: "Gemini 4 Argon (High)", effort: false, contextWindow: 1_000_000 },
    { id: "gemini-4-argon-low", name: "Gemini 4 Argon (Low)", effort: false, contextWindow: 1_000_000 },
    { id: "claude-opus-5-5-low", name: "Claude Opus 5.5 (Low)", effort: false, contextWindow: 1_000_000 },
    { id: "claude-opus-5-5-medium", name: "Claude Opus 5.5 (Medium)", effort: false, contextWindow: 1_000_000 },
    { id: "claude-opus-5-5-high", name: "Claude Opus 5.5 (High)", effort: false, contextWindow: 1_000_000 },
    { id: "claude-sonnet-5-5-low", name: "Claude Sonnet 5.5 (Low)", effort: false, contextWindow: 1_000_000 },
    { id: "claude-sonnet-5-5-medium", name: "Claude Sonnet 5.5 (Medium)", effort: false, contextWindow: 1_000_000 },
    { id: "claude-sonnet-5-5-high", name: "Claude Sonnet 5.5 (High)", effort: false, contextWindow: 1_000_000 },
    { id: "gpt-oss-120b-medium", name: "GPT-OSS 120B (Medium)", effort: false, contextWindow: 1_000_000 },
  ],
  custom: [
    {
      id: "MiniMax-M3",
      name: "MiniMax M3",
      effort: true,
      contextWindow: 1_000_000,
      reasoningLevels: MINIMAX_EFFORTS,
    },
    {
      id: "MiniMax-M4",
      name: "MiniMax M4",
      effort: true,
      contextWindow: 1_000_000,
      reasoningLevels: MINIMAX_M4_EFFORTS,
    },
    {
      id: "DeepSeek-Flash",
      name: "DeepSeek V4.1 Flash",
      effort: true,
      contextWindow: 1_000_000,
      reasoningLevels: MINIMAX_EFFORTS,
    },
    {
      id: "MiniMax-M2.7",
      name: "MiniMax M2.7",
      effort: true,
      contextWindow: 204_800,
      reasoningLevels: MINIMAX_EFFORTS,
    },
    // Synthetic's published catalog (GET https://api.synthetic.new/v1/models,
    // no key needed), with the context length each model reports. A bot saved
    // before its model was listed here keeps the 128k default it was created
    // with, and contextWindowFor takes the wider of the two, so a 524k Kimi is
    // no longer treated as a 128k one and skipped on a long thread.
    { id: "hf:moonshotai/Kimi-K3", name: "Kimi K3", effort: false, contextWindow: 524_288 },
    { id: "hf:zai-org/GLM-5.2", name: "GLM 5.2", effort: false, contextWindow: 524_288 },
    { id: "hf:zai-org/GLM-5.3-Flash", name: "GLM 5.3 Flash", effort: false, contextWindow: 524_288 },
    { id: "hf:zai-org/GLM-4.7-Flash", name: "GLM 4.7 Flash", effort: false, contextWindow: 196_608 },
    { id: "hf:Qwen/Qwen3.8-27B", name: "Qwen3.8 27B", effort: false, contextWindow: 262_144 },
    { id: "hf:openai/gpt-oss-120b", name: "GPT-OSS 120B", effort: false, contextWindow: 131_072 },
    {
      id: "hf:nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4",
      name: "Nemotron 3 Super 120B",
      effort: false,
      contextWindow: 262_144,
    },
    // Aliases. Synthetic points these at whichever model it currently runs for
    // that size and modality, so the window here is the one the alias reports,
    // not a copy of a particular model's.
    { id: "syn:large:text", name: "Synthetic Large", effort: false, contextWindow: 524_288 },
    { id: "syn:large:vision", name: "Synthetic Large Vision", effort: false, contextWindow: 524_288 },
    { id: "syn:small:text", name: "Synthetic Small", effort: false, contextWindow: 196_608 },
    { id: "syn:small:vision", name: "Synthetic Small Vision", effort: false, contextWindow: 262_144 },
  ],
};

const CURSOR_MODEL_ALIASES: Record<string, string> = {
  "auto-smart": "auto",
  "grok-4.7": "grok-4.7-high",
  "grok-4.6": "cursor-grok-4.6-high",
  "grok-4.5": "cursor-grok-4.5-high",
  // The picker stores collapsed family ids. On a just-opened desk the main
  // process may launch before `cursor-agent models` has populated its variant
  // cache, so these must still resolve to slugs Cursor accepts on their own.
  // Cursor Grok 4.7 is listed as grok-4.7-high (no cursor- prefix).
  "cursor-grok-4.7": "grok-4.7-high",
  "cursor-grok-4.6": "cursor-grok-4.6-high",
  "cursor-grok-4.5": "cursor-grok-4.5-high",
};

const GROK_RETIRED_MODEL_ALIASES: Record<string, string> = {
  // Grok Build is the local CLI/client, never a model. Older Workhorse
  // versions exposed it as a model-shaped default alias.
  "grok-build": "grok-4.7",
};

/**
 * Grok's model cache lists a Fast spelling beside the real model
 * (`grok-4.7-build-fast`, shown as "Grok 4.7 Fast"). That id does not
 * launch. Fast is the reply toggle, which sets the session config option.
 */
export function isGrokFastVariant(modelId: string, name?: string, description?: string): boolean {
  const id = modelId.trim().toLowerCase();
  if (/-build-fast$/.test(id)) return true;
  if (name && /^grok\b/i.test(name.trim()) && /\sfast$/i.test(name.trim())) return true;
  if (description && /^fast variant\b/i.test(description.trim())) return true;
  return false;
}

/** The model id under a Fast spelling, such as grok-4.7-build-fast → grok-4.7. */
export function grokModelWithoutFast(modelId: string): string {
  const id = modelId.trim();
  return id.replace(/-build-fast$/i, "");
}

/** Canonicalize retired or invalid model-shaped aliases at the persistence boundary. */
export function normalizeModelId(provider: ProviderId, modelId: string): string {
  const id = modelId.trim();
  if (provider === "grok") {
    const base = grokModelWithoutFast(id).toLowerCase();
    return GROK_RETIRED_MODEL_ALIASES[base] ?? (base === id.toLowerCase() ? id : base);
  }
  if (provider === "cursor") return CURSOR_MODEL_ALIASES[id.toLowerCase()] ?? id;
  return id;
}

/**
 * Clean a custom-bot model reference from a tool call, pasted label, or user
 * prompt into the canonical offering ID when it matches a known multi-model
 * alias. Never aliases dated local DeepSeek checkpoints (e.g. -0731).
 */
export function canonicalCustomModelQuery(raw: string): string {
  let cleaned = raw.trim();
  if (!cleaned) return "";
  // Extract inner ID from labels like "DeepSeek V4.1 Flash (DeepSeek-Flash)".
  const paren = cleaned.match(/\(([^()]+)\)\s*$/);
  if (paren && paren[1]!.trim()) {
    cleaned = paren[1]!.trim();
  }
  // Strip optional custom-bot slot prefix separated by " · " or " / " (with spaces,
  // never bare "/" inside ids like "hf:zai-org/GLM-5.2" or "openai/gpt-6-astra").
  const dotParts = cleaned.split(/\s+·\s+/);
  if (dotParts.length > 1) {
    cleaned = dotParts[dotParts.length - 1]!.trim();
  } else {
    const slashParts = cleaned.split(/\s+\/\s+/);
    if (slashParts.length > 1) {
      cleaned = slashParts[slashParts.length - 1]!.trim();
    }
  }
  if (!cleaned) return "";
  // Preserve dated local DeepSeek checkpoints (e.g. deepseek-v4-flash-0731) untouched.
  if (/\bdeepseek[\s_-]*v4[\s_-]*flash[\s_-]*\d{4,}\b/i.test(cleaned)) {
    return cleaned;
  }
  if (
    /^deepseek[\s_-]*(?:flas?h|flahs)(?:[\s_-]+v?4(?:\.1)?)?$/i.test(cleaned) ||
    /^deepseek[\s_-]*v?4\.1(?:[\s_-]*(?:flas?h|flahs)(?:[\s_-]*1214)?)?$/i.test(cleaned) ||
    /^minimax[\s_-]+deepseek(?:[\s_-]*v?4(?:\.1)?)?(?:[\s_-]*(?:flas?h|flahs))?$/i.test(cleaned)
  ) {
    return "DeepSeek-Flash";
  }
  if (/^minimax[\s_-]+m4$/i.test(cleaned)) return "MiniMax-M4";
  if (/^minimax[\s_-]+m3$/i.test(cleaned)) return "MiniMax-M3";
  if (/^minimax[\s_-]+m2\.7$/i.test(cleaned)) return "MiniMax-M2.7";
  const lower = cleaned.toLowerCase();
  const byName = MODEL_CATALOG.custom.find((item) => item.name.toLowerCase() === lower);
  if (byName) return byName.id;
  return cleaned;
}

let liveCatalog: Partial<Record<ProviderId, ModelInfo[]>> = {};

export function applyVendorCatalog(lists: Partial<Record<ProviderId, ModelInfo[]>>): void {
  const next: Partial<Record<ProviderId, ModelInfo[]>> = {};
  for (const provider of Object.keys(MODEL_CATALOG) as ProviderId[]) {
    const rows = lists[provider];
    if (Array.isArray(rows) && rows.length > 0) next[provider] = rows;
  }
  liveCatalog = next;
}

export function resetVendorCatalog(): void {
  liveCatalog = {};
}

export function cursorModelDisplayName(modelId: string, name?: string): string {
  const id = modelId.trim().toLowerCase();
  const canonicalId = normalizeModelId("cursor", id);
  const stock = MODEL_CATALOG.cursor.find((item) => item.id === canonicalId);
  const supplied = name?.trim();
  const raw = (
    id === "auto-smart" && (!supplied || supplied.toLowerCase() === "auto-smart")
      ? "Auto"
      : supplied ?? stock?.name ?? modelId
  ).trim();
  if (id === "auto-smart" || id === "auto") {
    if (!raw || /^auto$/i.test(raw)) return "Auto (Cursor)";
    if (/\bcursor\b/i.test(raw)) return raw;
    return `${raw} (Cursor)`;
  }
  if (stock?.name && /^grok-4\.\d/.test(id) && !/cursor/i.test(raw)) return stock.name;
  return raw || modelId;
}

export function modelsFor(provider: ProviderId): ModelInfo[] {
  const live = liveCatalog[provider];
  const rows = live?.length ? live : MODEL_CATALOG[provider];
  const filtered = rows.filter((model) => model.id !== "custom" && model.name !== "Custom");
  if (provider === "custom") {
    // The live custom list carries one row per slot per model, because a window
    // belongs to the slot that published it. Everything that reads this as a
    // catalog wants one row per id, so collapse it here and leave the per-slot
    // rows where `contextWindowFor` can still find them.
    const byId = new Map<string, ModelInfo>();
    for (const model of filtered) if (!byId.has(model.id)) byId.set(model.id, model);
    return [...byId.values()];
  }
  if (provider === "grok") return filtered.filter((model) => !isGrokFastVariant(model.id, model.name));
  if (provider !== "cursor") return filtered;
  return filtered.map((model) => {
    const name = cursorModelDisplayName(model.id, model.name);
    return name === model.name ? model : { ...model, name };
  });
}

export const DEFAULT_CHOICE: ModelChoice = {
  provider: "grok",
  model: "grok-4.7",
  effort: "medium",
  sandbox: "off",
  mode: "ask",
};

function rowMatches(item: ModelInfo, modelId: string, canonicalId: string): boolean {
  return (
    item.id === modelId ||
    item.id === canonicalId ||
    item.aliases?.includes(modelId) === true ||
    item.aliases?.includes(canonicalId) === true
  );
}

export function findModel(provider: ProviderId, modelId: string): ModelInfo | undefined {
  const canonicalId = normalizeModelId(provider, modelId);
  return (
    modelsFor(provider).find((item) => rowMatches(item, modelId, canonicalId)) ??
    MODEL_CATALOG[provider].find((item) => rowMatches(item, modelId, canonicalId))
  );
}

/**
 * Chips on the chat card. Cursor shows a short subset of the same catalog
 * rows Auto ranks — not 204 effort spellings, and not a parallel stock list.
 */
const CURSOR_PICKER_FAMILIES = ["composer-2.5", "auto", "grok-4.7", "cursor-grok-4.6", "cursor-grok-4.5"];

export function modelsForPicker(provider: ProviderId): ModelInfo[] {
  const rows = modelsFor(provider);
  if (provider !== "cursor") return rows;
  const picked: ModelInfo[] = [];
  const seen = new Set<string>();
  const take = (row: ModelInfo | undefined) => {
    if (!row || seen.has(row.id)) return;
    seen.add(row.id);
    picked.push(row);
  };
  for (const family of CURSOR_PICKER_FAMILIES) {
    take(rows.find((row) => row.id === family || cursorFamilyId(row.id) === family));
  }
  for (const stock of MODEL_CATALOG.cursor) {
    const family = cursorFamilyId(stock.id);
    take(rows.find((row) => row.id === family || row.id === stock.id));
  }
  return picked.length > 0 ? picked : rows.slice(0, 4);
}

export function modelName(provider: ProviderId, modelId: string): string {
  const name = findModel(provider, modelId)?.name ?? modelId;
  return provider === "cursor" ? cursorModelDisplayName(modelId, name) : name;
}

/** Overview list: desk vendor plus model, without double-prefixing Grok 4.6. */
export function usageModelLabel(provider: ProviderId, modelId: string): string {
  const name = modelName(provider, modelId);
  if (provider === "custom") return name;
  const vendor = { grok: "Grok", claude: "Claude", codex: "Codex", cursor: "Cursor", gemini: "Gemini" }[provider];
  if (!vendor) return name;
  if (name.toLowerCase().startsWith(vendor.toLowerCase())) return name;
  return `${vendor} · ${name}`;
}

/** Color/vendor family from the model slug, not which desk bot recorded the spend. */
export function usageToneForModel(model: string, fallback: ProviderId = "custom"): ProviderId {
  const id = model.trim().toLowerCase();
  if (!id) return fallback;
  if (
    id.includes("claude") ||
    id.includes("anthropic") ||
    id.includes("fable") ||
    id.includes("sonnet") ||
    id.includes("opus") ||
    id.includes("haiku")
  ) {
    return "claude";
  }
  if (id.includes("grok")) return "grok";
  if (id.includes("gpt") || id.includes("codex") || /(^|[^a-z])o[1-4]([^a-z]|$)/.test(id)) return "codex";
  return fallback;
}

export function usageModelKey(model: string): string {
  return model.trim().toLowerCase().replace(/\s+/g, "-");
}

export function shortModelName(provider: ProviderId, modelIdOrName: string): string {
  const found =
    findModel(provider, modelIdOrName) ??
    modelsFor(provider).find((model) => model.name === modelIdOrName) ??
    MODEL_CATALOG[provider].find((model) => model.name === modelIdOrName);
  const full = found?.name ?? modelIdOrName;
  const vendor = { grok: "Grok", claude: "Claude", codex: "Codex", cursor: "Cursor", gemini: "Gemini", custom: "Custom" }[provider];
  if (vendor && full.toLowerCase().startsWith(vendor.toLowerCase())) {
    return full.slice(vendor.length).trim() || full;
  }
  return full;
}

export function defaultModel(provider: ProviderId): ModelInfo {
  const rows = modelsFor(provider);
  if (provider === "gemini") {
    return (
      rows.find((row) => row.id === "gemini-3.8-flash-high") ??
      rows.find((row) => row.id.includes("flash")) ??
      rows[0] ??
      MODEL_CATALOG.gemini[0]
    );
  }
  return rows[0] ?? MODEL_CATALOG[provider][0];
}

/** 0–1 along the thinking slider. The last available level sits at the end of the bar. */
export function effortStopPos(index: number, count: number): number {
  if (count <= 1) return 1;
  return Math.min(1, Math.max(0, index / (count - 1)));
}

export function effortStopAt(pos: number, count: number): number {
  if (count <= 1) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(pos * (count - 1))));
}

export function effortsFor(provider: ProviderId, modelId?: string): ReasoningLevel[] {
  const model = modelId ? findModel(provider, modelId) : undefined;
  if (model?.reasoningLevels?.length) return model.reasoningLevels;
  const fromApi = thinkingLevelsForModel(modelId ?? model?.id);
  if (fromApi) return fromApi;
  if (model && !model.effort) return [];
  if (provider === "codex") return CODEX_EFFORTS;
  if (provider === "claude") return CLAUDE_EFFORTS;
  return model?.effort === false ? [] : EFFORTS;
}

/**
 * Grok and Claude advertise ACP `fast` on/off. Cursor lists `-fast` variants
 * for the same family. Codex, Gemini, and custom HTTP do not.
 */
export function supportsFastMode(provider: ProviderId, _modelId?: string): boolean {
  return provider === "grok" || provider === "claude" || provider === "cursor";
}

/** Official thinking controls for a known API model. Empty means the model has no user-facing levels. */
export function thinkingLevelsForModel(modelId?: string): ReasoningLevel[] | undefined {
  if (!modelId) return undefined;
  const slug = modelId.trim().toLowerCase();
  if (/qwen(?:[^a-z0-9]+)?3[._]8(?!\d)/.test(slug)) return QWEN38_EFFORTS;
  if (slug.includes("minimax-m4")) return MINIMAX_M4_EFFORTS;
  if (slug === "deepseek-flash") return MINIMAX_EFFORTS;
  if (!slug.includes("minimax")) return undefined;
  return MINIMAX_EFFORTS;
}

export function withEffort(provider: ProviderId, modelId: string, effort: EffortLevel | null): EffortLevel | null {
  const levels = effortsFor(provider, modelId);
  if (levels.length === 0) return null;
  if (effort && levels.some((item) => item.id === effort)) return effort;
  return (
    levels.find((item) => item.id === "adaptive")?.id ??
    levels.find((item) => item.id === "medium")?.id ??
    levels[Math.floor(levels.length / 2)].id
  );
}

export function parseEffort(value: string): EffortLevel | null {
  if (value === "extra") return "xhigh";
  if (
    value === "off" ||
    value === "adaptive" ||
    value === "minimal" ||
    value === "low" ||
    value === "medium" ||
    value === "high" ||
    value === "xhigh" ||
    value === "max" ||
    value === "ultra"
  ) {
    return value;
  }
  return null;
}

const ASSIGNED_EFFORTS = new Set<EffortLevel>(["high", "xhigh", "max", "ultra"]);

/** High (and above) is an assignment. Medium is the desk default Auto may still replace. */
export function isAssignedEffort(effort?: EffortLevel | null): boolean {
  return Boolean(effort && ASSIGNED_EFFORTS.has(effort));
}

/**
 * Thinking level named in prose. Requires "on high", "high effort", or
 * "effort: high" — a lone "high" in "high-priority" is not an assignment.
 */
export function parseEffortFromText(text: string): EffortLevel | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  const match =
    t.match(/\bon\s+(low|medium|high|xhigh|extra|max)\b/) ||
    t.match(/\b(?:effort|brain|thinking)\s*[:=]\s*(low|medium|high|xhigh|extra|max)\b/) ||
    t.match(/\b(low|medium|high|xhigh|extra|max)\s+effort\b/);
  if (!match?.[1]) return null;
  return parseEffort(match[1]);
}

/**
 * A model the desk has never heard of is still a choice when its id names a
 * vendor's family. A release should not be the gate on a model the vendor
 * already serves; the vendor's own refusal at the first turn is.
 */
export function unlistedChoice(query: string): ModelChoice | null {
  const id = query.trim();
  const slug = id.toLowerCase();
  if (!slug || /\s/.test(slug)) return null;
  // grok-bot is the Grok Bot custom slot on 127.0.0.1:8787, never ACP Grok.
  // Read as a grok- id, `/model grok-bot` relaunched the Grok CLI on a model
  // it does not serve.
  if (isGrokBotModel(slug)) return null;
  const provider: ProviderId | null = slug.startsWith("claude-")
    ? "claude"
    : slug.startsWith("gpt-") || slug.startsWith("codex") || /^o[1-9]/.test(slug)
      ? "codex"
      : slug.startsWith("grok-")
        ? "grok"
        : slug.startsWith("composer") || slug.startsWith("cursor-")
          ? "cursor"
          : null;
  if (!provider) return null;
  return { provider, model: id, effort: "medium", sandbox: "off", unlisted: true };
}

/**
 * Names fold spaces and underscores to hyphens on both sides, so the way a
 * harness writes a model ("GPT-6 Astra", "Fable 5.1") meets the way the
 * catalog spells it ("GPT-6-Astra", "gpt-6-astra"). Dots stay: 5.6 is not 56.
 */
export function foldModelName(text: string): string {
  return text.trim().toLowerCase().replace(/[\s_]+/g, "-");
}

/**
 * Fold a typed name onto a vendor-agnostic key so "Fable 5.1", "claude-fable-5-1",
 * and "Claude Fable 5.1" meet. Dots in versions become dashes; a leading
 * "claude-" is dropped. Not a launch id.
 */
export function modelChoiceKey(text: string): string {
  return foldModelName(text)
    .replace(/^claude-/, "")
    .replace(/(\d)\.(\d)/g, "$1-$2");
}

function catalogRowMatches(model: ModelInfo, q: string, provider: ProviderId): boolean {
  const keys = [model.id, model.name, ...(model.aliases ?? [])];
  if (keys.some((id) => foldModelName(id) === q || modelChoiceKey(id) === modelChoiceKey(q))) return true;
  if (provider === "cursor") {
    const family = cursorFamilyId(model.id);
    if (foldModelName(family) === q || modelChoiceKey(family) === modelChoiceKey(q)) return true;
  }
  return false;
}

/** Resolve a typed model against one vendor's live overlay and seed, not the whole desk. */
export function findChoiceOnProvider(provider: ProviderId, query: string): ModelChoice | null {
  const q = foldModelName(query);
  if (!q) return null;
  const seen = new Set<string>();
  for (const model of [...modelsFor(provider), ...MODEL_CATALOG[provider]]) {
    if (seen.has(model.id)) continue;
    seen.add(model.id);
    if (!catalogRowMatches(model, q, provider)) continue;
    return {
      provider,
      model: model.id,
      effort: model.effort ? "medium" : null,
      sandbox: "off",
    };
  }
  return null;
}

export function findChoice(query: string): ModelChoice | null {
  const q = foldModelName(query);
  if (!q) return null;
  for (const provider of Object.keys(MODEL_CATALOG) as ProviderId[]) {
    const seen = new Set<string>();
    for (const model of [...modelsFor(provider), ...MODEL_CATALOG[provider]]) {
      if (seen.has(model.id)) continue;
      seen.add(model.id);
      if (foldModelName(model.id) === q || foldModelName(model.name) === q) {
        return {
          provider,
          model: model.id,
          effort: model.effort ? "medium" : null,
          sandbox: "off",
        };
      }
    }
  }
  return unlistedChoice(query);
}

export function effortLabel(effort: EffortLevel | null): string {
  if (!effort) return "";
  return (
    MINIMAX_EFFORTS.find((item) => item.id === effort)?.label ??
    EFFORTS.find((item) => item.id === effort)?.label ??
    CODEX_EFFORTS.find((item) => item.id === effort)?.label ??
    CLAUDE_EFFORTS.find((item) => item.id === effort)?.label ??
    effort
  );
}

/** Official Claude API windows. Live caches overlay but cannot shrink below these. */
const CLAUDE_MODEL_WINDOWS: Record<string, number> = {
  "claude-fable-5": 1_000_000,
  "claude-fable-5-1": 1_000_000,
  "claude-mythos-5": 1_000_000,
  "claude-mythos-5-1": 1_000_000,
  "claude-opus-5-5": 1_000_000,
  "claude-opus-5.5": 1_000_000,
  "claude-opus-5": 1_000_000,
  "claude-sonnet-5": 1_000_000,
  "claude-sonnet-5-5": 1_000_000,
  "claude-haiku-5-5": 1_000_000,
  "claude-opus-4-8": 1_000_000,
  "claude-opus-4-7": 1_000_000,
  "claude-opus-4-6": 1_000_000,
  "claude-sonnet-4-6": 1_000_000,
  "claude-haiku-4-5": 200_000,
  "claude-haiku-4-5-20251001": 200_000,
  "claude-sonnet-4-5": 200_000,
  "claude-sonnet-4-5-20250929": 200_000,
  "claude-opus-4-5": 200_000,
  "claude-opus-4-5-20251101": 200_000,
  "claude-opus": 1_000_000,
  "claude-sonnet": 1_000_000,
  "claude-haiku": 200_000,
};

export function advertisedClaudeWindow(modelId: string, reported?: number): number {
  const slug = modelId.trim().toLowerCase().replace(/\[1m\]$/i, "");
  const known = CLAUDE_MODEL_WINDOWS[slug] ?? 0;
  const seen = typeof reported === "number" && Number.isFinite(reported) && reported > 0 ? Math.round(reported) : 0;
  return Math.max(known, seen) || 200_000;
}

/** Official model windows. Codex CLI caches a smaller session cap (272k); do not use that as Sol's size. */
const CODEX_MODEL_WINDOWS: Record<string, number> = {
  // GPT-6 Astra: the max_context_window Codex's own model cache reports (2026-09-07).
  // No official figure is published yet; a larger live reading still wins.
  "gpt-6-astra": 872_000,
  "gpt-5.6-sol": 1_050_000,
  "gpt-5.6-terra": 1_050_000,
  "gpt-5.6-luna": 1_050_000,
  "gpt-5.5": 1_050_000,
  "gpt-5.4": 1_050_000,
  "gpt-5.4-mini": 400_000,
};

export function advertisedCodexWindow(modelId: string, reported?: number): number {
  const slug = modelId.trim().toLowerCase().replace(/-wm$/, "");
  const known = CODEX_MODEL_WINDOWS[slug] ?? 0;
  const seen = typeof reported === "number" && Number.isFinite(reported) && reported > 0 ? Math.round(reported) : 0;
  return Math.max(known, seen) || 272_000;
}

/**
 * The window a live custom host published for this id.
 *
 * Only a row the host itself listed counts. `MODEL_CATALOG.custom` is a seed —
 * Workhorse's guess about three ids — and the number an owner typed into the
 * bot beats a guess. Neither beats the host saying what it actually serves, so
 * that answer, and only that answer, is preferred here.
 */
/** The seeded figure for a custom id. Never a live row: those belong to one slot. */
function seededCustomWindow(modelId: string): number {
  const canonicalId = normalizeModelId("custom", modelId);
  return MODEL_CATALOG.custom.find((item) => rowMatches(item, modelId, canonicalId))?.contextWindow ?? 0;
}

function liveCustomWindow(modelId: string, customBotId?: string): number | undefined {
  const id = modelId.trim();
  if (!id) return undefined;
  const rows = (liveCatalog.custom ?? []).filter(
    (item) => item.hostListed === true && item.contextWindow > 0 && (item.id === id || item.aliases?.includes(id)),
  );
  if (rows.length === 0) return undefined;
  const bot = customBotId?.trim();
  if (bot) return rows.find((item) => item.customBotId === bot)?.contextWindow;
  // No slot named, so there is no way to tell whose window this is. One answer
  // shared by every slot serving the id is still that id's window; two
  // different answers are two different hosts, and picking either would hand
  // one slot the other's context. Fall back to what the caller saved instead.
  const windows = new Set(rows.map((item) => item.contextWindow));
  return windows.size === 1 ? rows[0]!.contextWindow : undefined;
}

/** Sizes a chat can switch between. Empty when the model offers only one. */
export function contextWindowsFor(provider: ProviderId, modelId: string): number[] {
  const raw = findModel(provider, modelId)?.contextWindows;
  if (!raw || raw.length < 2) return [];
  const unique = [
    ...new Set(raw.filter((value) => Number.isFinite(value) && value > 0).map((value) => Math.round(value))),
  ].sort((left, right) => left - right);
  return unique.length > 1 ? unique : [];
}

export function contextWindowFor(
  provider: ProviderId,
  modelId: string,
  customWindow?: number,
  customBotId?: string,
  picked?: number,
): number {
  if (provider === "custom") {
    // What this slot's own host said, if it said anything. That answer outranks
    // widest-wins below, and it is allowed to be narrower: a box on this machine
    // serving a familiar id at 32k is not the hosted model of the same name, and
    // widening it to the catalog's figure would send it threads it cannot hold.
    const listed = liveCustomWindow(modelId, customBotId);
    if (listed) return listed;
    // Otherwise widest wins. The bot's own number is whatever it was created
    // with, and a connection saved before its model was catalogued carries the
    // 128k default. Taking it on its own read a 524k Kimi K3 as 128k, and
    // routing then skipped it on any thread wider than that. The catalog is the
    // vendor's published figure, the bot's is a default or a probe, and neither
    // is allowed to shrink the other.
    //
    // The seed, never the live rows: those are per-slot, and reading one here
    // would hand a slot that published nothing another slot's context.
    const known = seededCustomWindow(modelId);
    const reported = customWindow && customWindow > 0 ? customWindow : 0;
    return Math.max(known, reported) || 128_000;
  }
  const base =
    provider === "claude"
      ? advertisedClaudeWindow(modelId, findModel(provider, modelId)?.contextWindow)
      : findModel(provider, modelId)?.contextWindow ?? 128_000;
  const choice = typeof picked === "number" && Number.isFinite(picked) ? Math.round(picked) : 0;
  if (choice > 0 && contextWindowsFor(provider, modelId).includes(choice)) return choice;
  return base;
}

/**
 * The widest prompt any model on the desk can hold, from the catalog. A single
 * turn's fresh input past this cannot be one prompt; it is a sum of prompts.
 */
export function largestKnownContextWindow(): number {
  let widest = 0;
  for (const models of Object.values(MODEL_CATALOG)) {
    for (const model of models) widest = Math.max(widest, model.contextWindow);
  }
  return widest;
}

export function formatWindow(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`;
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}k`;
  return String(tokens);
}

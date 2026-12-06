import { contextWindowsFor, parseEffort, supportsFastMode, withEffort } from "./models";
import type { BotReplyMemory, BotSeatBook, EffortLevel, ProviderId } from "./types";

export const EMPTY_BOT_SEATS: BotSeatBook = { vendorModel: {}, models: {} };

export type BotSeatInput = {
  provider: ProviderId;
  model: string;
  customBotId?: string;
  effort: EffortLevel | null;
  contextWindow?: number;
  fastMode?: boolean;
};

/** Vendor button key. A custom connection is its own bot, not the whole Custom row. */
export function vendorSeatKey(provider: ProviderId, customBotId?: string): string {
  if (provider === "custom") return `custom:${(customBotId ?? "").trim()}`;
  return provider;
}

/** One model on one bot. Grok 4.7 and Grok 4.6 keep separate reply settings. */
export function modelSeatKey(provider: ProviderId, model: string, customBotId?: string): string {
  const id = model.trim();
  if (provider === "custom") return `custom:${(customBotId ?? "").trim()}:${id}`;
  return `${provider}:${id}`;
}

/** A saved window counts only when this model still offers that chip. */
export function offeredContextWindow(provider: ProviderId, model: string, tokens: number | undefined): number | undefined {
  if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens <= 0) return undefined;
  const pick = Math.round(tokens);
  return contextWindowsFor(provider, model).includes(pick) ? pick : undefined;
}

function replyFrom(seat: BotSeatInput): BotReplyMemory {
  const reply: BotReplyMemory = {
    effort: withEffort(seat.provider, seat.model, seat.effort),
  };
  const window = offeredContextWindow(seat.provider, seat.model, seat.contextWindow);
  if (window) reply.contextWindow = window;
  if (supportsFastMode(seat.provider, seat.model) && seat.fastMode === true) reply.fastMode = true;
  return reply;
}

/** Remember what this visible chat is using on its current bot. */
export function noteBotSeat(book: BotSeatBook | undefined, seat: BotSeatInput): BotSeatBook {
  const base = book?.vendorModel && book.models ? book : EMPTY_BOT_SEATS;
  if (seat.provider === "gemini") return base;
  const model = seat.model.trim();
  if (!model) return base;
  return {
    vendorModel: { ...base.vendorModel, [vendorSeatKey(seat.provider, seat.customBotId)]: model },
    models: { ...base.models, [modelSeatKey(seat.provider, model, seat.customBotId)]: replyFrom({ ...seat, model }) },
  };
}

export function rememberedVendorModel(
  book: BotSeatBook | undefined,
  provider: ProviderId,
  customBotId?: string,
): string | undefined {
  const model = book?.vendorModel?.[vendorSeatKey(provider, customBotId)];
  return typeof model === "string" && model.trim() ? model.trim() : undefined;
}

/**
 * Settings to put on the bot being selected.
 * A bot we have sat before returns its own effort, context, and fast toggle.
 * The first model on the same bot keeps the chat's current reply settings.
 * A different bot starts from the seat it last used, or that model's own default
 * effort when this desk has never sat it. It does not inherit the chat's current effort.
 */
export function replyForBot(book: BotSeatBook | undefined, from: BotSeatInput, to: BotSeatInput): BotReplyMemory {
  const saved = book?.models?.[modelSeatKey(to.provider, to.model, to.customBotId)];
  if (saved) {
    return replyFrom({
      provider: to.provider,
      model: to.model,
      customBotId: to.customBotId,
      effort: saved.effort,
      contextWindow: saved.contextWindow,
      fastMode: saved.fastMode,
    });
  }
  const sameBot =
    from.provider === to.provider && (from.customBotId || undefined) === (to.customBotId || undefined);
  if (sameBot) {
    return replyFrom({
      provider: to.provider,
      model: to.model,
      customBotId: to.customBotId,
      effort: from.effort,
      contextWindow: from.contextWindow,
      fastMode: from.fastMode,
    });
  }
  return replyFrom({
    provider: to.provider,
    model: to.model,
    customBotId: to.customBotId,
    effort: null,
  });
}

/** Put a restored window on the chat, or take the previous bot's window off. */
export function withBotContext<T extends { contextWindow?: number }>(session: T, tokens: number | undefined): T {
  if (tokens) return { ...session, contextWindow: tokens };
  if (session.contextWindow === undefined) return session;
  const { contextWindow: _omit, ...rest } = session;
  return rest as T;
}

export function normalizeBotSeats(raw: unknown): BotSeatBook {
  if (!raw || typeof raw !== "object") return EMPTY_BOT_SEATS;
  const record = raw as { vendorModel?: unknown; models?: unknown };
  const vendorModel: Record<string, string> = {};
  if (record.vendorModel && typeof record.vendorModel === "object" && !Array.isArray(record.vendorModel)) {
    for (const [key, value] of Object.entries(record.vendorModel)) {
      if (typeof value === "string" && value.trim()) vendorModel[key] = value.trim();
    }
  }
  const models: Record<string, BotReplyMemory> = {};
  if (record.models && typeof record.models === "object" && !Array.isArray(record.models)) {
    for (const [key, value] of Object.entries(record.models)) {
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const row = value as { effort?: unknown; contextWindow?: unknown; fastMode?: unknown };
      const effort =
        row.effort === null ? null : typeof row.effort === "string" ? parseEffort(row.effort) : undefined;
      if (effort === undefined || (typeof row.effort === "string" && effort === null)) continue;
      const reply: BotReplyMemory = { effort };
      if (typeof row.contextWindow === "number" && Number.isFinite(row.contextWindow) && row.contextWindow > 0) {
        reply.contextWindow = Math.round(row.contextWindow);
      }
      if (row.fastMode === true) reply.fastMode = true;
      models[key] = reply;
    }
  }
  return { vendorModel, models };
}

/** A deleted custom connection must not keep a reply seat under its old id. */
export function forgetCustomBotSeats(book: BotSeatBook | undefined, id: string): BotSeatBook {
  const base = book?.vendorModel && book.models ? book : EMPTY_BOT_SEATS;
  const vendor = `custom:${id.trim()}`;
  const modelPrefix = `${vendor}:`;
  if (!(vendor in base.vendorModel) && !Object.keys(base.models).some((key) => key.startsWith(modelPrefix))) {
    return base;
  }
  const vendorModel = { ...base.vendorModel };
  delete vendorModel[vendor];
  const models: Record<string, BotReplyMemory> = {};
  for (const [key, value] of Object.entries(base.models)) {
    if (key.startsWith(modelPrefix)) continue;
    models[key] = value;
  }
  return { vendorModel, models };
}

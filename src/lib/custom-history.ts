import { messagesForPortableReplay } from "./portable-compaction";
import type { ChatImage, ChatMessage, PortableCheckpoint } from "./types";

/**
 * What a custom HTTP bot is told about the conversation so far.
 *
 * ACP vendors keep their own session and reload it by id, so Grok, Claude,
 * Codex and Cursor remember without help. A custom bot has no session: every
 * request carries the whole conversation or none of it, and Workhorse sent
 * `history: []` — so a custom bot answered every message as if it were the
 * first. Kimi and MiniMax were not forgetful; they were never told.
 *
 * Only plain text is replayed, never tool calls. Both dialects require an
 * assistant `tool_use` to be answered by a matching `tool_result` in the very
 * next message, and the desk stores tool activity as its own system messages
 * without the pairing — so a faithful replay is not reconstructible, while an
 * unfaithful one is a 400. Text-only is always valid in both.
 */
export type CustomHistoryMessage = { role: "user" | "assistant"; text: string };

/** Roughly 4 characters a token. Used only when the bot's window is not known. */
export const CUSTOM_HISTORY_MAX_CHARS = 60_000;

/** Tokens held back so the model can still answer. */
export const CUSTOM_HISTORY_REPLY_RESERVE = 8_192;

const CUSTOM_HISTORY_CHARS_PER_TOKEN = 4;

/**
 * Character cap for one custom replay.
 * A known window leaves a reserve. An unknown window stays on the old cap.
 * This does not invent a token window.
 */
export function customHistoryCharCap(windowTokens?: number): number {
  if (typeof windowTokens !== "number" || !Number.isFinite(windowTokens) || windowTokens <= 0) {
    return CUSTOM_HISTORY_MAX_CHARS;
  }
  const window = Math.floor(windowTokens);
  const reserve = Math.min(CUSTOM_HISTORY_REPLY_RESERVE, Math.max(1, Math.floor(window / 2)));
  const usable = Math.max(1, window - reserve);
  return usable * CUSTOM_HISTORY_CHARS_PER_TOKEN;
}

export type CustomReplayTurn = { role: "user" | "assistant"; text: string; images?: ChatImage[] };

/** The messages a custom bot will see again. The context estimate uses this same slice. */
export function customReplaySlice(
  messages: ChatMessage[],
  windowTokens?: number,
  checkpoint?: PortableCheckpoint,
): CustomHistoryMessage[] {
  const turns = customReplayForSend(messages, windowTokens, checkpoint).flatMap((item) =>
    item.text ? [{ role: item.role, text: item.text }] : [],
  );
  while (turns.length > 0 && turns[0]!.role === "assistant") turns.shift();
  return turns;
}

/**
 * Desk-authored lines that were never the model speaking. Replaying them
 * teaches a bot that it says "Stopped." when it has nothing to add.
 */
function isDeskNotice(text: string): boolean {
  const line = text.trim();
  return (
    line === "Stopped." ||
    /(?:finished without a visible reply|sent no reply)\.$/.test(line) ||
    /^Preview only\./.test(line) ||
    /^(Grok|Claude|Codex|Cursor|Custom) agent failed:/.test(line)
  );
}

type SpokenTurn = CustomReplayTurn & { checkpoint?: boolean };

function spokenTurns(messages: ChatMessage[], keepImages: boolean): SpokenTurn[] {
  // Only what was actually said. Peer user messages are real turns in the
  // target chat; tool, thought, compact, and subagent rows are desk records.
  const spoken: SpokenTurn[] = [];
  for (const message of messages) {
    if (message.kind && message.kind !== "peer") continue;
    if (message.role !== "user" && message.role !== "assistant") continue;
    const text = (message.text ?? "").trim();
    const images = keepImages && message.images?.length ? message.images : undefined;
    if (!text && !images) continue;
    if (message.role === "assistant" && isDeskNotice(text)) continue;
    spoken.push({
      role: message.role,
      text,
      ...(images ? { images } : {}),
      ...(message.id.startsWith("checkpoint-") ? { checkpoint: true } : {}),
    });
  }
  // A trailing user turn with no answer is the turn being sent right now — it
  // arrives as the prompt itself, so replaying it would ask the same thing
  // twice. Dropping it is right whether or not the caller has appended it yet.
  while (spoken.length > 0 && spoken[spoken.length - 1]!.role === "user") spoken.pop();
  return spoken;
}

/** Newest turns that fit. A trim that would start on the assistant is dropped: Anthropic rejects it. */
function takeNewest(spoken: SpokenTurn[], maxChars: number): SpokenTurn[] {
  let total = 0;
  const kept: SpokenTurn[] = [];
  for (let index = spoken.length - 1; index >= 0; index -= 1) {
    const message = spoken[index]!;
    total += message.text.length;
    if (total > maxChars && kept.length > 0) break;
    kept.unshift(message);
  }
  while (kept.length > 0 && kept[0]!.role === "assistant") kept.shift();
  return kept;
}

function withoutCheckpointFlag(turns: SpokenTurn[]): CustomReplayTurn[] {
  return turns.map(({ role, text, images }) => ({ role, text, ...(images ? { images } : {}) }));
}

/**
 * History for one custom HTTP request.
 * A portable checkpoint is pinned, then folded into the first user turn so
 * the summary survives the cap and the transcript still starts with the user.
 * Images stay on the turns the cap kept.
 */
export function customReplayForSend(
  messages: ChatMessage[],
  windowTokens?: number,
  checkpoint?: PortableCheckpoint,
): CustomReplayTurn[] {
  const spoken = spokenTurns(messagesForPortableReplay(messages, checkpoint), true);
  const cap = customHistoryCharCap(windowTokens);
  const pinned = spoken[0]?.checkpoint ? spoken[0] : undefined;
  if (!pinned) return withoutCheckpointFlag(takeNewest(spoken, cap));
  const room = Math.max(0, cap - pinned.text.length);
  const kept = takeNewest(spoken.slice(1), room);
  if (kept.length === 0 || kept[0]!.role !== "user") {
    return [{ role: "user", text: pinned.text }, ...withoutCheckpointFlag(kept)];
  }
  const [first, ...tail] = kept;
  return [
    { role: "user", text: `${pinned.text}\n\n${first!.text}`, ...(first!.images ? { images: first!.images } : {}) },
    ...withoutCheckpointFlag(tail),
  ];
}

export function customChatHistory(
  messages: ChatMessage[],
  options?: { maxChars?: number },
): CustomHistoryMessage[] {
  const maxChars = options?.maxChars ?? CUSTOM_HISTORY_MAX_CHARS;
  return takeNewest(spokenTurns(messages, false), maxChars).map(({ role, text }) => ({ role, text }));
}

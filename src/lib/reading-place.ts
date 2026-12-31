import type { ChatMessage } from "./types";
import type { TranscriptBlock } from "./turns";
import type { ScrollAnchor } from "./transcript-scroll";

export const TRANSCRIPT_LIMIT = 40;
type WindowRange = { from: number; to: number };
type Cursor = { count: number; id: string; length: number; steps: number };
type DraftSelection = {
  length: number;
  start: number;
  end: number;
  direction: "forward" | "backward" | "none";
  scrollTop: number;
};

export type ReadingPlace = {
  anchor?: ScrollAnchor & { body?: boolean; step?: string };
  search?: { turn: string; step: string };
  range?: WindowRange;
  cursor?: Cursor;
  region?: "transcript" | "draft";
  selection?: DraftSelection;
};

// One window, no message text, DOM nodes, draft contents or store writes.
const places = new Map<string, ReadingPlace>();

export function readingPlace(id: string): ReadingPlace {
  const place = places.get(id) ?? {};
  places.delete(id);
  places.set(id, place);
  if (places.size > 128) places.delete(places.keys().next().value!);
  return place;
}

export function draftSelection(place: ReadingPlace, length: number): DraftSelection {
  if (place.selection?.length === length) return place.selection;
  return { length, start: length, end: length, direction: "none", scrollTop: 0 };
}

export function turnId(block: TranscriptBlock): string {
  return block.type === "reply" ? block.assistant.id : block.message.id;
}

export function resultTurn(blocks: TranscriptBlock[], messageId: string, messages?: ChatMessage[]): number {
  const index = blocks.findIndex(block => turnId(block) === messageId ||
    (block.type === "reply" && block.steps.some(step => step.message.id === messageId)));
  if (index >= 0) return index;
  // A final answer can replace an empty assistant placeholder but keep its id.
  const message = messages?.find(row => row.id === messageId);
  if (message?.role !== "assistant" || !message.text) return -1;
  return blocks.findIndex(block => block.type === "reply" && block.assistant.createdAt === message.createdAt &&
    block.assistant.text === message.text);
}

/** Consecutive thoughts share one visible row keyed by its first message. */
export function resultStep(block: TranscriptBlock, messageId: string): string | undefined {
  if (block.type !== "reply") return undefined;
  let index = block.steps.findIndex(row => row.message.id === messageId);
  if (index < 0) return undefined;
  if (block.steps[index].type === "thought") {
    while (index > 0 && block.steps[index - 1].type === "thought") index--;
  }
  return block.steps[index].message.id;
}

/** Mount only a short tail initially. Slide with overlap so trimming the opposite end leaves the visible turn mounted. */
export function transcriptWindow(total: number, start: number, end: number = total): WindowRange {
  const to = Math.min(total, Math.max(0, end));
  return { from: Math.max(0, Math.min(to, start), to - TRANSCRIPT_LIMIT), to };
}

export function windowAtTurn(total: number, index: number): WindowRange {
  const from = Math.max(0, index - Math.floor(TRANSCRIPT_LIMIT / 2));
  return transcriptWindow(total, from, from + TRANSCRIPT_LIMIT);
}

/** Reuse an existing range until a rehydration or compaction moves the anchor. */
export function readingWindow(blocks: TranscriptBlock[], place: ReadingPlace, initial: number): WindowRange {
  const { range, anchor } = place;
  if (!range || (range.from >= blocks.length && !anchor)) return transcriptWindow(blocks.length, initial);
  if (!place.cursor) return transcriptWindow(blocks.length, range.from);
  if (anchor) {
    const mounted = blocks.slice(range.from, range.to).some(block => turnId(block) === anchor.id);
    if (!mounted) {
      const index = blocks.findIndex(block => turnId(block) === anchor.id);
      if (index >= 0) return windowAtTurn(blocks.length, index);
      return transcriptWindow(blocks.length, initial);
    }
  }
  return transcriptWindow(blocks.length, range.from, range.to);
}

export function markRead(blocks: TranscriptBlock[]): Cursor {
  const tail = blocks.at(-1);
  return {
    count: blocks.length,
    id: tail ? turnId(tail) : "",
    length: tail?.type === "reply" ? tail.assistant.text.length : 0,
    steps: tail?.type === "reply" ? tail.steps.length : 0,
  };
}

/** Count a growing answer once no matter how many tokens or tool rows it gains. */
export function unreadTurns(blocks: TranscriptBlock[], cursor?: Cursor): number {
  if (!cursor) return 0;
  let index = cursor.count - 1;
  if (index < 0) return blocks.length;
  if (!blocks[index] || turnId(blocks[index]) !== cursor.id) {
    index = blocks.findIndex(block => turnId(block) === cursor.id);
    if (index < 0) return Math.max(0, blocks.length - cursor.count);
  }
  const tail = blocks[index];
  const grew = tail.type === "reply" && (tail.assistant.text.length > cursor.length || tail.steps.length > cursor.steps);
  return blocks.length - index - 1 + Number(grew);
}

/** Coalesce streamed token commits to one React flush per frame. */

import { upsertThoughtMessage } from "./grok-events";
import { mergeStreamedText } from "./markdown";
import type { Session } from "./types";
import type { FrameClock } from "./transcript-scroll";
import { isDeskAssistantNotice } from "./vendor-bridge";

export type { FrameClock };

/** Native deltas are verbatim; other adapters retain their replay handling. */
export function mergeStreamChunk(left: string, right: string, textMode?: "delta"): string {
  return textMode === "delta" ? left + right : mergeStreamedText(left, right);
}

/**
 * One desk commit per frame for streamed tokens. Chunks and thoughts land in
 * the per-session queues; `request` schedules at most one flush. `flushNow`
 * drains immediately so done / cancel / permission never lose a token.
 */
export function createStreamCommitScheduler(
  flush: () => void,
  clock: FrameClock,
): { request: () => void; flushNow: () => void; stop: () => void } {
  let handle = 0;
  let waiting = false;
  return {
    request() {
      if (waiting) return;
      waiting = true;
      handle = clock.frame(() => {
        waiting = false;
        handle = 0;
        flush();
      });
    },
    flushNow() {
      if (waiting) {
        clock.cancelFrame(handle);
        waiting = false;
        handle = 0;
      }
      flush();
    },
    stop() {
      if (waiting) clock.cancelFrame(handle);
      waiting = false;
      handle = 0;
    },
  };
}

export type StreamQueueDrain = {
  sessions: Session[];
  chunkQueue: Record<string, string>;
  chunkTextModes: Record<string, "delta" | undefined>;
  thoughtQueue: Record<string, string>;
  thoughtTextModes: Record<string, "delta" | undefined>;
  changed: boolean;
};

/**
 * Move queued chunk/thought text into live assistant messages. When the
 * assistant row is not on the desk yet, the queues stay put for the send path.
 */
export function applyStreamQueues(input: {
  sessions: Session[];
  chunkQueue: Record<string, string>;
  chunkTextModes?: Record<string, "delta" | undefined>;
  thoughtQueue: Record<string, string>;
  thoughtTextModes?: Record<string, "delta" | undefined>;
  assistantIdFor: (sessionId: string, session: Session) => string | undefined;
}): StreamQueueDrain {
  const chunkQueue = { ...input.chunkQueue };
  const chunkTextModes = { ...input.chunkTextModes };
  const thoughtQueue = { ...input.thoughtQueue };
  const thoughtTextModes = { ...input.thoughtTextModes };
  const sessionIds = new Set([...Object.keys(chunkQueue), ...Object.keys(thoughtQueue)]);
  if (sessionIds.size === 0) {
    return { sessions: input.sessions, chunkQueue, chunkTextModes, thoughtQueue, thoughtTextModes, changed: false };
  }

  let changed = false;
  const sessions = input.sessions.map((session) => {
    if (!sessionIds.has(session.id)) return session;
    const assistantId = input.assistantIdFor(session.id, session);
    const hasMessage = Boolean(assistantId && session.messages.some((message) => message.id === assistantId));
    if (!hasMessage || !assistantId) return session;

    let messages = session.messages;
    let touched = false;
    const chunk = chunkQueue[session.id];
    if (chunk) {
      delete chunkQueue[session.id];
      const textMode = chunkTextModes[session.id];
      delete chunkTextModes[session.id];
      messages = messages.map((message) =>
        message.id === assistantId
          ? {
              ...message,
              text: textMode !== "delta" && isDeskAssistantNotice(message.text) ? chunk : mergeStreamChunk(message.text, chunk, textMode),
            }
          : message,
      );
      touched = true;
    }
    const thought = thoughtQueue[session.id];
    if (thought) {
      delete thoughtQueue[session.id];
      const thoughtTextMode = thoughtTextModes[session.id];
      delete thoughtTextModes[session.id];
      messages = upsertThoughtMessage(messages, thought, Date.now(), thoughtTextMode);
      touched = true;
    }
    if (!touched) return session;
    changed = true;
    return { ...session, messages };
  });

  return { sessions, chunkQueue, chunkTextModes, thoughtQueue, thoughtTextModes, changed };
}

/** Detach before changing the owner. React may run or replay the send updater
 * after the next prompt has already started streaming. */
export function takeTurnTail(id: string, assistantId: string | undefined, queues: Omit<StreamQueueDrain, "sessions" | "changed">) {
  const chunk = queues.chunkQueue[id];
  const mode = queues.chunkTextModes[id];
  const thought = queues.thoughtQueue[id];
  const thoughtMode = queues.thoughtTextModes[id];
  delete queues.chunkQueue[id];
  delete queues.chunkTextModes[id];
  delete queues.thoughtQueue[id];
  delete queues.thoughtTextModes[id];
  return (session: Session) => {
    if (!assistantId || session.id !== id || (!chunk && !thought)) return session.messages;
    return applyStreamQueues({
      sessions: [session], assistantIdFor: () => assistantId,
      chunkQueue: { [id]: chunk }, chunkTextModes: { [id]: mode },
      thoughtQueue: { [id]: thought }, thoughtTextModes: { [id]: thoughtMode },
    }).sessions[0].messages;
  };
}

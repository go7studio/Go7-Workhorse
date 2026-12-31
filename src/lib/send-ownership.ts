import { commandContinuesToVendor } from "./commands";
import type { ChatImage, QueuedPrompt, Session } from "./types";
import { watchKeyForSession, type WatchHold } from "./watch";

export type ReturnedPrompt = { sessionId: string; text: string; images?: ChatImage[] };

export function localCommandRefusal(
  run: string | undefined, owner: string | null, selected: string | null, busy: boolean, queued: boolean,
) {
  // Goals have their own pause, clear and resume lifecycle.
  if (!run || run === "goal" || commandContinuesToVendor(run)) return;
  if (queued || owner !== selected) return "This desk command was not run. Open its chat and send it again.";
  if (busy) return "Wait for this turn to finish before running a desk command.";
}

export function canApplyWatch(
  request: WatchHold | null, selected: string | null,
  session?: Parameters<typeof watchKeyForSession>[0] & { id: string },
) {
  return !!session && session.id === selected && (!request ||
    (request.sessionId === session.id && request.key === watchKeyForSession(session)));
}

export function restorePrompt(draft: ReturnedPrompt, original: ReturnedPrompt) {
  if (draft.sessionId !== original.sessionId) return draft;
  // Never discard a newer draft or silently truncate a set of attachments.
  const text = draft.text && original.text ? draft.text + "\n\n" + original.text : draft.text || original.text;
  const current = draft.images ?? [];
  const added = original.images?.filter(image => !current.some(item => item.id === image.id)) ?? [];
  return { sessionId: draft.sessionId, text, images: [...current, ...added] };
}

/** A Watch hold takes ownership. A synchronous refusal leaves this exact
 * prompt in its original position, including any attachments. */
export function steerQueueItem(
  session: Pick<Session, "id" | "status" | "queue"> | undefined,
  id: string,
  send: (item: QueuedPrompt, owner: string, refuse: (message: string) => void) => void,
  drop: (owner: string) => void,
) {
  const item = session?.queue?.find(row => row.id === id && !row.hideUser);
  if (!session || !item || session.status !== "running") return;
  let reason: string | undefined;
  send(item, session.id, message => { reason = message; });
  if (reason === undefined) drop(session.id);
  return reason;
}

/** Keep the original diagram or other explicit context across both delivery
 * paths. A rebuilt join must always use its freshly generated prompt. */
export function queuedDelivery(item: QueuedPrompt) {
  return { images: item.images, vendorText: item.joinAttempt == null ? item.vendorText : undefined };
}

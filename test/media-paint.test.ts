import { test } from "node:test";
import assert from "node:assert/strict";
import { createMediaPaintQueue, enqueueMediaPaint, resetMediaPaint } from "../src/lib/media-paint";

test("switching chats cancels only the old frame and preserves the new first thumbnail", () => {
  const callbacks = new Map<number, () => void>();
  const schedule = (fn: () => void) => {
    const id = callbacks.size + 1;
    callbacks.set(id, fn);
    return id;
  };
  const cancel = (id: number) => { callbacks.delete(id); };
  const old = createMediaPaintQueue();
  const next = createMediaPaintQueue();
  const shown: string[] = [];
  const add = (name: string) => enqueueMediaPaint(old, () => shown.push(name), schedule, cancel);
  const first = add("first");
  const last = add("last");
  first();
  assert.equal(callbacks.size, 1);
  enqueueMediaPaint(next, () => shown.push("next"), schedule, cancel);
  last();
  assert.equal(old.frame, null);
  assert.equal(callbacks.size, 1);
  resetMediaPaint(old, cancel);
  last();
  callbacks.get(2)!();
  assert.deepEqual(shown, ["next"]);
  assert.equal(next.frame, null);
});

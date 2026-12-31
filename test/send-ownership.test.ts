import assert from "node:assert/strict";
import { test } from "node:test";
import { shouldEnqueueInsteadOfLiveSend } from "../src/lib/chats";
import { matchCommand } from "../src/lib/commands";
import { canApplyWatch, localCommandRefusal, restorePrompt, steerQueueItem, queuedDelivery } from "../src/lib/send-ownership";
import { pauseStoppedGoal } from "../src/lib/goal";
import { applyVendorTurnIdle, normalizeSession } from "../src/lib/session";
import { finishOpenToolMessages } from "../src/lib/grok-events";
import type { WatchHold } from "../src/lib/watch";

test("desk commands cannot run from a queue, on a sibling or during live work", () => {
  for (const input of ["/delete", "/rename x", "/quit", "/archive", "/sandbox workspace-write", "/copy"]) {
    const run = matchCommand(input)?.run;
    assert.ok(run, input);
    assert.ok(localCommandRefusal(run, "A", "A", true, false));
    assert.ok(localCommandRefusal(run, "A", "B", false, false));
    assert.ok(localCommandRefusal(run, "A", "A", false, true));
    assert.equal(localCommandRefusal(run, "A", "A", false, false), undefined);
  }
  for (const run of ["goal", "vendor", "skill", undefined]) {
    assert.equal(localCommandRefusal(run, "A", "B", true, true), undefined);
  }
});

test("an approval cannot be overtaken by a second turn", () => {
  for (const options of [{}, { steer: true }, { replaceUserId: "prompt" }]) {
    assert.ok(shouldEnqueueInsteadOfLiveSend({ status: "needs-input", ...options }));
  }
});

test("Watch grants remain tied to the selected owner and provider account", () => {
  const a = { id: "A", provider: "custom" as const, customBotId: "one" };
  const pending = { sessionId: "A", key: "bot:one" } as WatchHold;
  assert.equal(canApplyWatch(pending, "B", a), false);
  assert.equal(canApplyWatch(pending, "B", { ...a, id: "B" }), false);
  assert.equal(canApplyWatch(pending, "A", { ...a, customBotId: "two" }), false);
  assert.ok(canApplyWatch(pending, "A", a));
});

test("returned text and files cannot overwrite another draft or displace newer files", () => {
  const image = { id: "1", name: "one", mimeType: "text/plain", data: "" };
  const current = { sessionId: "A", text: "newer", images: [image] };
  const original = { sessionId: "B", text: "held", images: [image, { ...image, id: "2" }] };
  assert.equal(restorePrompt(current, original), current);
  const merged = restorePrompt(current, { ...original, sessionId: "A" });
  assert.equal(merged.text, "newer\n\nheld");
  assert.deepEqual(merged.images?.map(item => item.id), ["1", "2"]);
});

test("Stop prevents a late successful idle from starting another loop or completing unfinished tools", () => {
  const chat = normalizeSession({ id: "loop", provider: "grok", messages: [] })!;
  chat.goal = pauseStoppedGoal({ mode: "loop", objective: "Check work", status: "active", rounds: 2, roundCap: 5 });
  chat.messages = finishOpenToolMessages([
    { id: "item", role: "assistant", kind: "tool", text: "Read", toolStatus: "running", createdAt: 1 },
    { id: "answer", role: "assistant", text: "partial", createdAt: 2 },
  ], "cancelled");
  const idle = applyVendorTurnIdle(chat, { assistantId: "answer" });
  assert.equal(idle.goal?.status, "paused");
  assert.equal(idle.goal?.rounds, 2);
  assert.equal(idle.queue?.length ?? 0, 0);
  assert.equal(idle.messages[0].toolStatus, "cancelled");
  assert.equal(applyVendorTurnIdle(idle, { assistantId: "answer" }), idle);
});
test("Steer takes only its own queue ID and keeps a refused or approval-blocked prompt", () => {
  const queue = ["old", "new"].map(id => ({
    id, text: "same text", vendorText: "diagram " + id, createdAt: 1, images: [{ id, name: id, mimeType: "text/plain", data: "" }],
  }));
  const session = { id: "here", queue, status: "running" as const };
  const drops: string[] = [];
  const drop = (owner: string) => { drops.push(owner); };
  assert.equal(steerQueueItem(session, "new", (item, owner, refuse) => {
    assert.equal(owner, "here");
    assert.equal(item.images?.[0].id, "new");
    assert.equal(queuedDelivery(item).vendorText, "diagram new");
    assert.equal(queuedDelivery({ ...item, joinAttempt: 1 }).vendorText, undefined);
    assert.equal(item.text, "same text");
    refuse("offline");
  }, drop), "offline");
  steerQueueItem({ ...session, status: "needs-input" }, "new", () => assert.fail(), drop);
  steerQueueItem(session, "removed", () => assert.fail(), drop);
  assert.deepEqual(drops, []);
  steerQueueItem(session, "old", item => assert.equal(item.images?.[0].id, "old"), drop);
  assert.deepEqual(drops, ["here"]);
});

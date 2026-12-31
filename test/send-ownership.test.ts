import assert from "node:assert/strict";
import { test } from "node:test";
import { shouldEnqueueInsteadOfLiveSend } from "../src/lib/chats";
import { matchCommand } from "../src/lib/commands";
import { canApplyWatch, localCommandRefusal, restorePrompt } from "../src/lib/send-ownership";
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

import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareVendorSend } from "../src/lib/vendor-send";

test("Workhorse status and empty resume answer locally while native Grok commands pass through", () => {
  for (const provider of ["custom", "codex", "cursor", "claude"]) {
    for (const text of ["/goal", "/goal status", "/loop status", "/goal resume"]) {
      const prep = prepareVendorSend({ provider, text });
      assert.equal(prep.skipVendor, true);
      assert.equal(prep.haltVendor, false);
      assert.match(prep.localReply ?? "", /No Workhorse goal or loop/);
    }
  }
  const native = prepareVendorSend({ provider: "grok", text: "/goal status" });
  assert.equal(native.skipVendor, false);
  assert.equal(native.vendorText, "/goal status");
  assert.equal(native.localReply, undefined);
});

test("local status describes the stored objective without resuming, pausing or dispatching", () => {
  for (const provider of ["grok", "custom"]) {
    const goal = { mode: "loop", status: "paused", objective: "Review snapshots" } as const;
    const prep = prepareVendorSend({ provider, goal, text: "/loop status" });
    assert.equal(prep.localReply, "Loop paused · Review snapshots");
    assert.equal(prep.haltVendor, false);
    assert.equal(prep.skipVendor, true);
    assert.equal(prep.applyDeskGoal, false);
    assert.equal(prepareVendorSend({ provider, goal, text: "/loop resume" }).skipVendor, false);
    assert.equal(prepareVendorSend({ provider, goal, text: "/loop clear" }).haltVendor, true);
  }
});

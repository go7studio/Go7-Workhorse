import assert from "node:assert/strict";
import { test } from "node:test";
import {
  exitPlanModeClientResult,
  planExitReplyStopsTurn,
} from "../electron/grok-agent";
import { GrokSessionHost, type GrokIpcEvent } from "../electron/grok-host";
import { fakeAcpVendor, settle, type FakeAcpMessage } from "./fake-acp-vendor";

/**
 * Grok asks the desk to approve a plan with `x.ai/exit_plan_mode`. A JSON-RPC
 * error is a client disconnect: Grok cancels the parent turn and leaves plan
 * mode on, so later edits are refused. The desk must answer with a result.
 */

const PLAN = "# Merge vendors\n\nKeep the Deepseek slot on DGX Spark.";

test("a failed plan exit answers without cancelling the turn or leaving plan mode on", () => {
  for (const method of ["_x.ai/exit_plan_mode", "x.ai/exit_plan_mode"]) {
    const answer = exitPlanModeClientResult(method, {
      sessionId: "vendor-session",
      toolCallId: "call-exit-1",
      planContent: PLAN,
    });
    assert.ok(answer, method);
    assert.equal(answer.stopsTurn, false, method);
    assert.equal(answer.releasePlanMode, true, method);
    assert.equal(answer.result.outcome, "abandoned", method);
    assert.equal(answer.plan, PLAN);
    assert.equal(planExitReplyStopsTurn({ result: answer.result }), false, method);
  }
  assert.equal(exitPlanModeClientResult("session/request_permission", {}), null);
  // The old reply. Grok reads an error as "client disconnected" and stops.
  assert.equal(
    planExitReplyStopsTurn({ error: { code: -32601, message: "Unsupported method _x.ai/exit_plan_mode" } }),
    true,
  );
});

test("a failed plan exit does not end the parent turn, and the plan stays visible", async () => {
  const replies: FakeAcpMessage[] = [];
  let promptId: number | string | undefined;
  const vendor = fakeAcpVendor((message, self) => {
    if (message.method === "session/prompt") {
      promptId = message.id;
      self.send({
        id: 0,
        method: "_x.ai/exit_plan_mode",
        params: {
          sessionId: "vendor-session",
          toolCallId: "call-exit-1",
          planContent: PLAN,
        },
      });
      return true;
    }
    if (message.id === 0 && !message.method) {
      replies.push(message);
      // What Grok does: an error cancels the turn. A result lets it continue.
      if (message.error) {
        self.send({ id: promptId, result: { stopReason: "cancelled" } });
        return true;
      }
      self.send({
        method: "session/update",
        params: {
          sessionId: "vendor-session",
          update: {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "still editing after the failed plan exit" },
          },
        },
      });
      self.send({ id: promptId, result: { stopReason: "end_turn" } });
      return true;
    }
    return false;
  });
  const host = new GrokSessionHost((() => vendor.child) as never);
  const events: GrokIpcEvent[] = [];
  try {
    const run = host.prompt(
      { sessionId: "chat-A", text: "plan the merge", model: "grok-4.7", effort: null, mode: "ask", cwd: "" },
      (event) => events.push(event),
    );
    await settle();
    const result = await run;
    assert.equal(replies.length, 1);
    const reply = replies[0]!;
    assert.equal(reply.error, undefined, "a method-not-found error is the disconnect that stops the turn");
    assert.equal(planExitReplyStopsTurn(reply as { error?: unknown; result?: { outcome?: string } }), false);
    assert.equal((reply.result as { outcome?: string } | undefined)?.outcome, "abandoned");
    assert.equal(result.stopReason, "end_turn");
    const text = events
      .filter((event) => event.type === "chunk")
      .map((event) => ("text" in event ? event.text : ""))
      .join("");
    assert.match(text, /Keep the Deepseek slot/, "the plan is still presented");
    assert.match(text, /still editing after the failed plan exit/, "the parent turn kept going");
    const failed = events.find(
      (event) => event.type === "tool" && event.title === "Plan: Exit" && event.status === "failed",
    );
    assert.ok(failed, "the failed plan exit stays visible");
    assert.match(failed && "detail" in failed ? failed.detail : "", /Plan approval could not be completed/);
  } finally {
    host.disposeAll();
  }
});

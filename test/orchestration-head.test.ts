import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { applyAnthropicEvent, buildAnthropicBody, streamCustomHttp, type AnthropicStreamState } from "../electron/custom-http";
import { lineupJoinPrompt, normalizeLineup } from "../src/lib/lineup";
import {
  afterBlockedReason,
  afterBriefFor,
  lockedCursorGrokSpawn,
  predecessorStillWaiting,
  resolveSpawnAfter,
  shouldAutoRouteSpawn,
  spawnContinuationHowToUse,
  userLockedSpawnModel,
} from "../src/lib/subagents";
import { asksForProse, inferTaskDomain } from "../src/lib/task-domain";

const ROOT = path.resolve(import.meta.dirname, "..");

// One Anthropic-style response: a signed thinking block, then a spawn call.
const EVENTS = [
  { type: "message_start", message: { id: "m1", role: "assistant", content: [] } },
  { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } },
  { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "Coding goes to Grok, " } },
  { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "prose to Sonnet." } },
  { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "sig-1" } },
  { type: "content_block_stop", index: 0 },
  { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "t1", name: "workhorse_spawn_agent", input: {} } },
  { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"prompt":"Implement it"}' } },
  { type: "content_block_stop", index: 1 },
  { type: "message_delta", delta: { stop_reason: "tool_use" } },
  { type: "message_stop" },
];

test("a streamed thinking block keeps its text and signature", () => {
  const state: AnthropicStreamState = { json: "" };
  for (const event of EVENTS) applyAnthropicEvent(event, {}, state);
  assert.deepEqual(state.blocks, [{ type: "thinking", thinking: "Coding goes to Grok, prose to Sonnet.", signature: "sig-1" }]);
  // A redacted block is kept as the host sent it.
  const redacted: AnthropicStreamState = { json: "" };
  applyAnthropicEvent({ type: "content_block_start", index: 0, content_block: { type: "redacted_thinking", data: "opaque" } }, {}, redacted);
  applyAnthropicEvent({ type: "content_block_stop", index: 0 }, {}, redacted);
  assert.deepEqual(redacted.blocks, [{ type: "redacted_thinking", data: "opaque" }]);
});

test("the tool round sends the thinking back first and unchanged", () => {
  const thinking = [{ type: "thinking" as const, thinking: "Coding goes to Grok.", signature: "sig-1" }];
  const body = buildAnthropicBody({
    model: "MiniMax-M3",
    messages: [
      { role: "user", text: "Staff it" },
      { role: "assistant", text: "Starting.", toolUses: [{ id: "t1", name: "workhorse_spawn_agent", input: { prompt: "x" } }], thinking },
      { role: "user", text: "", toolResults: [{ id: "t1", name: "workhorse_spawn_agent", content: "{}" }] },
    ],
  });
  const content = (body.messages as Array<{ content: Array<Record<string, unknown>> }>)[1]!.content;
  assert.deepEqual(content[0], thinking[0]);
  assert.equal(content[1]?.type, "text");
  assert.equal(content.at(-1)?.type, "tool_use");
});

test("a streamed response hands its thinking blocks to the tool loop", async () => {
  const sse = EVENTS.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join("");
  const fetchImpl = (async () =>
    new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } })) as unknown as typeof fetch;
  const result = await streamCustomHttp(
    { baseUrl: "https://example.test/anthropic", apiKey: "k", model: "MiniMax-M3", api: "anthropic-messages" },
    { messages: [{ role: "user", text: "Staff it" }] },
    {},
    fetchImpl,
  );
  assert.deepEqual(result.thinking, [{ type: "thinking", thinking: "Coding goes to Grok, prose to Sonnet.", signature: "sig-1" }]);
  assert.equal(result.toolUses?.[0]?.name, "workhorse_spawn_agent");
  const host = readFileSync(path.join(ROOT, "electron", "custom-host.ts"), "utf8");
  assert.match(host, /\.\.\.\(result\.thinking\?\.length \? \{ thinking: result\.thinking \} : \{\}\)/, "the loop keeps them on the row");
});

test("the join says which bot ran each slice, and tells the head to read it", () => {
  const lineup = normalizeLineup({
    id: "lineup_1",
    folder: "/project",
    startedAt: 1,
    rows: [
      { childId: "c1", title: "Wren · Implement weeklyTotals", slice: "code", folder: "/project", vendor: "Grok", model: "Grok 4.7 Build Fast", status: "completed", startedAt: 1, report: "3/3 pass" },
      { childId: "c2", title: "Marlow · Release note", slice: "prose", folder: "/project", vendor: "Cursor", model: "Claude 4.6 Sonnet", status: "completed", startedAt: 1, report: "91 words" },
    ],
  });
  assert.equal(lineup?.rows[0]?.model, "Grok 4.7 Build Fast", "the model survives a save and load");
  const prompt = lineupJoinPrompt(lineup);
  assert.match(prompt, /### 1\. Wren · Implement weeklyTotals.*\nran on: Grok · Grok 4\.7 Build Fast/);
  assert.match(prompt, /### 2\. Marlow · Release note.*\nran on: Cursor · Claude 4\.6 Sonnet/);
  assert.match(prompt, /use its `ran on` line above\. Do not name one from memory\./);
});

test("a spawn can wait for this chat's own workers, named the way the head knows them", () => {
  const sessions = [
    { id: "w1", parentId: "orch", workerName: "Wren" },
    { id: "w2", parentId: "orch", workerName: "Dexter" },
    { id: "w3", parentId: "orch", workerName: "Old", archivedAt: 5 },
    { id: "x1", parentId: "other", workerName: "Marlow" },
  ];
  assert.deepEqual(resolveSpawnAfter(["wren", " Dexter ", "Wren"], "orch", sessions), {
    ok: true,
    waitFor: [
      { id: "w1", name: "Wren" },
      { id: "w2", name: "Dexter" },
    ],
  });
  assert.deepEqual(resolveSpawnAfter("w2", "orch", sessions), { ok: true, waitFor: [{ id: "w2", name: "Dexter" }] }, "a chat id works too");
  assert.deepEqual(resolveSpawnAfter(undefined, "orch", sessions), { ok: true, waitFor: [] });
  assert.equal(resolveSpawnAfter(["Marlow"], "orch", sessions).ok, false, "another chat's worker is not this head's to wait on");
  assert.equal(resolveSpawnAfter(["Old"], "orch", sessions).ok, false, "an archived worker is gone");
  const missing = resolveSpawnAfter(["Wanda"], "orch", sessions);
  assert.equal(missing.ok, false);
  assert.match(missing.ok ? "" : missing.error, /after names Wanda, but this chat has no worker by that name/);
});

test("a queued slice starts with the earlier reports, and does not start on a failed one", () => {
  const brief = afterBriefFor([
    { name: "Wren", status: "completed", report: "weeklyTotals implemented.\n3/3 tests pass.", changedFiles: ["src/stats.mjs"] },
  ]);
  assert.match(brief, /^You started after these workers on this chat finished\. Read what they changed before you begin:\n- Wren \(completed\)\. Changed: src\/stats\.mjs\. Report: weeklyTotals implemented\. 3\/3 tests pass\.$/);
  assert.match(afterBriefFor([{ name: "Wren", status: "completed", report: "x".repeat(2_000) }]), /x{1200}…$/, "a long report is cut");
  assert.equal(afterBriefFor([]), "");
  assert.equal(afterBlockedReason([{ name: "Wren", status: "completed" }]), undefined);
  assert.equal(
    afterBlockedReason([{ name: "Wren", status: "failed" }, { name: "Dexter", status: "completed" }]),
    "Did not start: Wren failed, and this slice was to come after it.",
  );
  assert.equal(afterBlockedReason([{ name: "Dexter", status: "cancelled" }]), undefined, "a cancel does not block the follower");
  assert.equal(
    afterBlockedReason([{ name: "Wren", status: "failed" }, { name: "Dexter", status: "cancelled" }]),
    "Did not start: Wren failed, and this slice was to come after it.",
    "failed still blocks when a sibling was only cancelled",
  );
  assert.match(
    afterBriefFor([{ name: "Dexter", status: "cancelled", report: "stopped early" }]),
    /Dexter \(cancelled\)\. Cancelled\. Report: stopped early/,
    "the cancellation is in the after brief",
  );
  assert.equal(predecessorStillWaiting("running"), true, "a session that is running again keeps the follower waiting");
  assert.equal(predecessorStillWaiting("cancelled"), false);
  assert.equal(predecessorStillWaiting("failed"), false);
  assert.equal(predecessorStillWaiting("completed"), false);
  assert.match(spawnContinuationHowToUse("Marlow", false, ["Wren", "Dexter"]), /^Marlow starts when Wren and Dexter finish, and gets their reports\./);
  assert.match(spawnContinuationHowToUse("Marlow", false), /^Worker is running in its own chat\./);
});

test("a checker queued on a reused worker waits for the new run, not the finished slice", () => {
  const oldSlice = { status: "completed", runId: "run-old", startedAt: 1 };
  assert.equal(
    predecessorStillWaiting(oldSlice, oldSlice),
    true,
    "a previously completed slice does not release the checker",
  );
  const started = { status: "running", runId: "run-new", startedAt: 50 };
  assert.equal(predecessorStillWaiting(started, oldSlice), true, "the new run still holds the checker");
  assert.equal(
    predecessorStillWaiting({ status: "completed", runId: "run-new", startedAt: 50 }, oldSlice),
    false,
    "the checker starts when that new run completes",
  );
  assert.equal(
    predecessorStillWaiting({ status: "failed", runId: "run-new", startedAt: 50 }, oldSlice),
    false,
    "a new run that failed has ended, so the follower can be blocked on it",
  );
  const underway = { status: "running", runId: "run-live", startedAt: 10 };
  assert.equal(predecessorStillWaiting(underway, underway), true, "a run in progress at the request holds the checker");
  assert.equal(
    predecessorStillWaiting({ status: "completed", runId: "run-live", startedAt: 10 }, underway),
    false,
    "that same run releases the checker when it completes",
  );
});

test("after reaches the desk from both spawn doors and holds the row as queued", () => {
  const mcp = readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8");
  assert.match(mcp, /after: \{\s*type: "array",\s*items: \{ type: "string" \},\s*description:\s*"Names of this chat's workers that must finish first/);
  assert.equal((mcp.match(/\.\.\.\(spawnInput\.after\?\.length \? \{ after: spawnInput\.after \} : \{\}\),/g) ?? []).length, 2, "both bridge posts carry it");
  const custom = readFileSync(path.join(ROOT, "electron", "custom-tools.ts"), "utf8");
  assert.match(custom, /after: \{\s*type: "array",\s*items: \{ type: "string" \},\s*description:\s*"Names of this chat's workers that must finish first/, "a custom head sees it");
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /const spawnAfter = resolveSpawnAfter\(payload\.after, parent\.id, latest\.sessions\);/);
  assert.equal((store.match(/status: waitingAtStart \? "queued" : "running",/g) ?? []).length, 2, "the lineup and the reply both say queued");
  assert.match(store, /void startWhenReady\(\)\.catch\(markChildFailure\);/);
  assert.match(store, /fallback = await startWhenReady\(\);/);
  assert.match(store, /text: afterNote \? `\$\{payload\.message\}\\n\\n\$\{afterNote\}` : payload\.message,/, "the waiting worker gets the earlier reports under its brief");
  assert.match(store, /deferTo: waitingOn\.map\(\(item\) => item\.id\)/, "a queue accepts a path held only by the worker it waits on");
  assert.match(store, /predecessorStillWaiting\(seen, seen\)/);
  assert.match(store, /predecessorStillWaiting\(item\.run, afterSeen\.get\(item\.id\)\)/);
  assert.match(store, /cursorGrokLock\?\.provider \?\?\s*lockedCandidate\?\.provider \?\?\s*routeDecision\?\.provider/);
});

test("Cursor Grok with a space locks Cursor, and grok-4.7 alone may still compete", () => {
  assert.equal(
    userLockedSpawnModel([{ role: "user", text: "Please use Cursor Grok 4.7 for this slice." }]),
    "cursor-grok-4.7",
  );
  assert.equal(userLockedSpawnModel([{ role: "user", text: "cursor grok 4.7" }]), "cursor-grok-4.7");
  assert.equal(userLockedSpawnModel([{ role: "user", text: "use grok-4.7" }]), "grok-4.7");
  assert.deepEqual(lockedCursorGrokSpawn("cursor-grok-4.7"), { provider: "cursor", model: "grok-4.7-high" });
  assert.equal(lockedCursorGrokSpawn("grok-4.7"), null);
  assert.equal(
    shouldAutoRouteSpawn({
      routingEnabled: true,
      provider: "cursor",
      model: "grok-4.7",
      coordinatorModel: true,
    }),
    false,
    "an explicit provider on the spawn is a lock",
  );
  assert.equal(
    shouldAutoRouteSpawn({
      routingEnabled: true,
      model: "grok-4.7",
      coordinatorModel: true,
      userLockedModel: "cursor-grok-4.7",
    }),
    false,
    "the Cursor Grok phrase does not compete with ACP Grok",
  );
  assert.equal(
    shouldAutoRouteSpawn({ routingEnabled: true, model: "grok-4.7", coordinatorModel: true }),
    true,
    "grok-4.7 with no vendor and no Cursor phrase may still compete",
  );
  assert.equal(
    shouldAutoRouteSpawn({ routingEnabled: true, provider: "claude" }),
    true,
    "a named vendor with no model still ranks its models",
  );
});

test("a release note is writing even when it names the code it announces", () => {
  const brief =
    "You are a writing worker. Write a short, friendly release note (under 120 words) for the new weeklyTotals in src/stats.mjs. Save it to docs/RELEASE.md.";
  assert.equal(asksForProse(brief), true);
  assert.equal(inferTaskDomain(brief), "writing");
  // Code work that also wants a note stays code work.
  assert.equal(inferTaskDomain("Implement weeklyTotals in src/stats.mjs, then add a release note"), "coding");
  assert.equal(asksForProse("```js\nconst x = 1\n```\nwrite a blog post about this"), false);
});

test("a spawn can say what kind of work its slice is", () => {
  const mcp = readFileSync(path.join(ROOT, "electron", "workhorse-mcp.ts"), "utf8");
  assert.match(mcp, /domain: typeof args\.domain === "string" \? args\.domain : undefined,/);
  assert.equal((mcp.match(/\.\.\.\(spawnInput\.domain \? \{ domain: spawnInput\.domain \} : \{\}\),/g) ?? []).length, 2, "both bridge posts carry it");
  const custom = readFileSync(path.join(ROOT, "electron", "custom-tools.ts"), "utf8");
  assert.match(custom, /domain: \{\s*type: "string",\s*description: "Optional: coding, image-generation, writing/);
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(
    store,
    /taskDomain: \(ORCHESTRATION_TASK_DOMAINS as readonly string\[]\)\.includes\(String\(payload\.domain\)\)\r?\n\s+\? \(payload\.domain as TaskDomain\)\r?\n\s+: inferTaskDomain/,
    "spawn ranks on the named domain or what the slice text implies",
  );
  assert.match(store, /bot: \[vendorDisplayName\(spec\.provider\), spawnModelLabel\]/, "the spawn reply names the bot");
});

import assert from "node:assert/strict";
import test from "node:test";
import { finishOpenToolMessages, upsertToolMessage } from "../src/lib/grok-events";
import { toolLineTimeLabel } from "../src/lib/turns";
import type { ChatMessage } from "../src/lib/types";

const start = 1_700_000_000_000;

test("a long tool line keeps its start and shows how long it took", () => {
  const opened = upsertToolMessage(
    [],
    { toolCallId: "call_ci", title: "Execute", status: "in_progress", detail: "Wait for the second CI run to finish" },
    start,
  );
  const still = upsertToolMessage(
    opened,
    { toolCallId: "call_ci", title: "Execute", status: "in_progress", detail: "Wait for the second CI run to finish" },
    start + 4_000,
  );
  assert.equal(still[0]?.startedAt, start);
  assert.equal(still[0]?.createdAt, start + 4_000);
  assert.equal(still[0]?.workedMs, undefined);
  assert.equal(toolLineTimeLabel(still[0]!, start + 9_000), undefined);
  assert.equal(toolLineTimeLabel(still[0]!, start + 13 * 60_000 + 17_000), "13m 17s");

  const done = upsertToolMessage(
    still,
    { toolCallId: "call_ci", title: "Execute", status: "completed", detail: "Wait for the second CI run to finish" },
    start + 13 * 60_000 + 17_000,
  );
  assert.equal(done[0]?.startedAt, start);
  assert.equal(done[0]?.workedMs, 13 * 60_000 + 17_000);
  assert.equal(toolLineTimeLabel(done[0]!, start + 99_000), "13m 17s");

  const again = upsertToolMessage(
    done,
    { toolCallId: "call_ci", title: "Execute", status: "completed", detail: "Wait for the second CI run to finish" },
    start + 20 * 60_000,
  );
  assert.equal(again[0]?.workedMs, 13 * 60_000 + 17_000);
});

test("a short tool line does not keep a duration", () => {
  const quick = upsertToolMessage(
    upsertToolMessage([], { toolCallId: "call_read", title: "Read", status: "in_progress", detail: "src/lib/turns.ts" }, start),
    { toolCallId: "call_read", title: "Read", status: "completed", detail: "src/lib/turns.ts" },
    start + 2_000,
  );
  assert.equal(quick[0]?.workedMs, 2_000);
  assert.equal(toolLineTimeLabel(quick[0]!, start + 2_000), undefined);
});

test("stopping an open tool stamps the time it had already taken", () => {
  const open: ChatMessage = {
    id: "open",
    role: "system",
    kind: "tool",
    text: "Execute · working — Wait for the second CI run to finish",
    toolStatus: "running",
    createdAt: start,
    startedAt: start,
  };
  const closed = finishOpenToolMessages([open], "failed", "stopped", start + 42_000);
  assert.equal(closed[0]?.toolStatus, "failed");
  assert.equal(closed[0]?.workedMs, 42_000);
  assert.equal(toolLineTimeLabel(closed[0]!, start + 42_000), "42s");
});

test("an older finished tool without a stored span stays unlabeled", () => {
  const older: ChatMessage = {
    id: "old",
    role: "system",
    kind: "tool",
    text: "Execute · completed — Poll until the new CI run is listed",
    toolStatus: "completed",
    createdAt: start,
  };
  assert.equal(toolLineTimeLabel(older, start + 60_000), undefined);
});

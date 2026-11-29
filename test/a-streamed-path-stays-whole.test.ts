import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { joinChatText, mergeStreamedText } from "../src/lib/markdown";
import { mergeStreamChunk } from "../src/lib/stream-commit";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const LEFT = "![clip](C:\\Users\\lgovo\\App";
const RIGHT = "Data\\Local\\Temp\\workhorse-video-check.mp4)";

test("a streamed Windows path is not split at a capital letter", () => {
  assert.equal(joinChatText(LEFT, RIGHT), LEFT + RIGHT);
  assert.equal(mergeStreamedText(LEFT, RIGHT), LEFT + RIGHT);
  assert.equal(mergeStreamChunk(LEFT, "Data", "delta"), `${LEFT}Data`);
  assert.equal(joinChatText("Saved C:\\Temp", "Please play it."), "Saved C:\\Temp Please play it.");
  assert.equal(joinChatText("so you can see the result.", "Yes. Here's a sample:"), "so you can see the result. Yes. Here's a sample:");
});

test("grok answer chunks are verbatim deltas", () => {
  const host = readFileSync(path.join(ROOT, "electron", "grok-host.ts"), "utf8");
  assert.match(
    host,
    /onChunk: \(text: string\) => emit\(\{ type: "chunk" as const, sessionId: input\.sessionId, text, textMode: "delta" \}\)/,
  );
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildAnthropicBody, buildOpenAiBody } from "../electron/custom-http";
import { splitCachedPreface } from "../src/lib/context-preface";
import { customReplayForSend, customReplaySlice } from "../src/lib/custom-history";
import { createPortableCheckpoint } from "../src/lib/portable-compaction";
import type { ChatMessage } from "../src/lib/types";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");

const msg = (
  id: string,
  role: ChatMessage["role"],
  text: string,
  extra?: Partial<ChatMessage>,
): ChatMessage => ({ id, role, text, createdAt: 1, ...extra });

test("a custom preface keeps the rules stable and the live desk map apart", () => {
  const preface = [
    "You are a custom bot on the Workhorse desk.",
    "This chat's immutable Workhorse session ID is sess_a.",
    "This chat’s live desk limits for THIS turn (already enforced — do not probe them).",
    "- Permission: Ask",
    "This Workhorse chat:",
    "- Preview (last message snippet): newest",
  ].join("\n");
  const split = splitCachedPreface(preface);
  assert.match(split.stable, /custom bot/);
  assert.match(split.stable, /sess_a/);
  assert.doesNotMatch(split.stable, /Preview/);
  assert.match(split.live, /Permission: Ask/);
  assert.match(split.live, /newest/);
  assert.deepEqual(splitCachedPreface("Stay in the project."), { stable: "Stay in the project.", live: "" });

  const anthropic = buildAnthropicBody({ model: "MiniMax-M3", preface, messages: [{ role: "user", text: "go" }] });
  const system = anthropic.system as Array<{ text: string; cache_control?: { type: string } }>;
  assert.equal(system.length, 2);
  assert.equal(system[0]?.cache_control?.type, "ephemeral");
  assert.equal(system[1]?.cache_control, undefined);
  assert.match(system[0]?.text ?? "", /sess_a/);
  assert.match(system[1]?.text ?? "", /newest/);

  const openai = buildOpenAiBody({ model: "kimi", preface, messages: [{ role: "user", text: "go" }] }) as {
    messages: Array<{ role: string; content: string }>;
  };
  assert.equal(openai.messages[0]?.role, "system");
  assert.equal(openai.messages[1]?.role, "system");
  assert.match(String(openai.messages[0]?.content), /sess_a/);
  assert.match(String(openai.messages[1]?.content), /newest/);
  assert.equal(JSON.stringify(openai).includes("cache_control"), false);
});

test("custom replay keeps the newest turns, an image on a kept turn, and the compact summary", () => {
  const image = { id: "img", name: "shot.png", mimeType: "image/png", data: "abc" };
  const long: ChatMessage[] = [];
  for (let index = 0; index < 12; index += 1) {
    long.push(msg(`u${index}`, "user", `old-${index}-` + "q".repeat(800)));
    long.push(msg(`a${index}`, "assistant", `old-${index}-` + "a".repeat(800), index === 11 ? { images: [image] } : undefined));
  }
  const sent = customReplayForSend(long, 3_000);
  assert.ok(sent.length >= 2);
  assert.equal(sent[0]?.role, "user");
  assert.ok(sent.some((turn) => turn.images?.[0]?.name === "shot.png"));
  assert.equal(sent.some((turn) => turn.text.includes("old-0-")), false);
  const chars = sent.reduce((sum, turn) => sum + turn.text.length, 0);
  assert.ok(chars <= 3_000 * 4);

  const many = Array.from({ length: 20 }, (_, index) => msg(`m${index}`, index % 2 ? "assistant" : "user", `decision ${index} ` + "x".repeat(40)));
  const checkpoint = createPortableCheckpoint(many, "keep the API", 8, 50);
  assert.ok(checkpoint);
  const replay = customReplayForSend(many, 8_000, checkpoint);
  assert.equal(replay[0]?.role, "user");
  assert.match(replay[0]?.text ?? "", /Workhorse portable context checkpoint/);
  assert.match(replay[0]?.text ?? "", /keep the API/);
  assert.match(replay.at(-1)?.text ?? "", /decision 19/);
  const textOnly = customReplaySlice(many, 8_000, checkpoint);
  assert.equal(textOnly[0]?.role, "user");
  assert.match(textOnly[0]?.text ?? "", /keep the API/);
});

test("a native compact stores a portable checkpoint and keeps the vendor session", () => {
  const grok = store.indexOf("The vendor session stays. This checkpoint is for a later switch");
  const end = store.indexOf("upsertCompactMessage(item.messages", grok);
  const branch = store.slice(grok, end);
  assert.ok(grok > 0 && end > grok);
  assert.match(branch, /contextCheckpoint: checkpoint/);
  assert.doesNotMatch(branch, /vendorSessionId: undefined/);
  assert.match(store, /createPortableCheckpoint\(session\.messages, event\.note\)/);
  assert.match(store, /const history = customReplayForSend\(/);
  assert.match(store, /customReplaySlice\(\s*session\.messages,[\s\S]*?session\.contextCheckpoint/);
});

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fillEmptyCustomBotKeys, hydrateDetectedCustomCredentials, detectCustomLogin } from "../electron/custom-login";
import { hydrateChatImages, offloadStateAttachments } from "../electron/attachment-store";
import type { ChatImage } from "../src/lib/types";

test("credential discovery only copies settings, even when it fills an empty key", () => {
  const io = { homedir: "unused", existsSync: () => false, env: { MINIMAX_API_KEY: "example-only" } };
  const detected = detectCustomLogin(io);
  const bot = { ...detected.config, apiKey: "" };
  const desk = { settings: { llms: { custom: bot }, customBots: [{ ...bot }] },
    sessions: [{ id: "big", messages: [{ text: "preserve" }] }] };
  for (const next of [hydrateDetectedCustomCredentials(desk, detected), fillEmptyCustomBotKeys(desk, io)]) {
    assert.ok(next.sessions === desk.sessions, "the whole conversation list was copied");
    assert.equal(next.settings.llms.custom.apiKey, "example-only");
    assert.equal(next.settings.customBots[0]?.apiKey, "example-only");
    assert.equal(desk.settings.llms.custom.apiKey, "");
    assert.equal(desk.settings.customBots[0]?.apiKey, "");
  }
});

test("moving one nested attachment shares untouched messages and chats", t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "wh-move-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const inline: ChatImage = { id: "preview", name: "test.png", kind: "image", mimeType: "image/png", data: "YWJj" };
  const carrier: ChatImage = { ...inline, id: "parent", data: "", derivedImages: [inline] };
  const row = { text: "unchanged", images: [] as ChatImage[] };
  const cold = { id: "cold", messages: [row], composerImages: [{ directory: true, sourcePath: dir }] };
  const active = { id: "active", messages: [row, { text: "changed", images: [carrier] }] };
  const state = { sessions: [cold, active] };
  const after = offloadStateAttachments(state, dir);
  assert.ok(after.sessions[0] === cold, "an unrelated chat was copied");
  assert.ok(after.sessions[1]!.messages[0] === row);
  assert.equal(inline.data, "YWJj");
  const images = after.sessions[1]!.messages[1]!.images;
  assert.equal(images[0]!.derivedImages?.[0]?.data, "");
  assert.equal(hydrateChatImages(images)[0]!.derivedImages?.[0]?.data, inline.data);
  assert.ok(offloadStateAttachments(after, dir) === after);
});

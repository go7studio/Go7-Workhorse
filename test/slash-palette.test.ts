import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { composerEnterAction, filterPalette, highlightedSlashCommand, insertSlashCommand, slashDraftParts, slashFillSuffix, slashTokenAtCaret, type SlashToken } from "../src/lib/commands";
import type { Command } from "../src/lib/types";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const palette: Command[] = [
  { id: "new", name: "/new", hint: "Back to this project’s home", run: "new" },
  { id: "rename", name: "/rename", hint: "Rename this chat", run: "rename" },
  { id: "watch", name: "/watch", hint: "Leftover and daily spend", run: "watch" },
  { id: "dev", name: "/workhorse-dev", hint: "Drive the Dev desk", run: "skill" },
];

function token(value: string, caret: number): SlashToken {
  const found = slashTokenAtCaret(value, caret);
  assert.ok(found, `expected a slash token in ${JSON.stringify(value)} at ${caret}`);
  return found;
}

test("a slash opens on the token at the caret, including after other words", () => {
  assert.equal(slashTokenAtCaret("hello", 5), null);
  assert.equal(slashTokenAtCaret("src/ui/Composer", 14), null);
  assert.deepEqual(slashTokenAtCaret("hello /wor", 10), { start: 6, end: 10, query: "wor" });
  assert.equal(slashTokenAtCaret("hello /wor more", 11), null);
});

test("choosing a command fills that token and leaves the caret so typing continues", () => {
  const mid = token("check /wo please", 8);
  const filled = insertSlashCommand("check /wo please", mid, "/workhorse-dev");
  assert.equal(filled.value, "check /workhorse-dev please");
  assert.equal(slashTokenAtCaret(filled.value, filled.caret), null);
});

test("slash commands in a sentence are the only colored parts", () => {
  assert.deepEqual(slashDraftParts("please check the water /workhorse-dev now"), [
    { text: "please check the water ", command: false },
    { text: "/workhorse-dev", command: true },
    { text: " now", command: false },
  ]);
  assert.deepEqual(slashDraftParts("see http://example and src/ui"), [
    { text: "see http://example and src/ui", command: false },
  ]);
  assert.equal(filterPalette("workhorse-d", palette)[0]?.name, "/workhorse-dev");
  assert.equal(slashFillSuffix("workhorse-d", palette), "ev");
  assert.equal(slashFillSuffix("work", [{ name: "/workflows" }]), "flows");
  assert.equal(slashFillSuffix("work", [{ name: "/workhorse-dev" }]), "horse-dev");
  assert.equal(slashFillSuffix("work", [{ name: "/sandbox" }]), "");
  assert.equal(slashFillSuffix("", palette), "");
  assert.equal(slashFillSuffix("zzzz-nope", palette), "");
});

test("enter completes a half-filled slash command and a second enter steers", () => {
  assert.equal(composerEnterAction({
    slashFill: true,
    running: true,
    alt: false,
    meta: false,
    draft: "fancy /workhorse-d",
    sinceQueueMs: null,
  }), "fill");
  assert.equal(composerEnterAction({
    slashFill: false,
    running: true,
    alt: false,
    meta: false,
    draft: "keep going",
    sinceQueueMs: null,
  }), "queue");
  assert.equal(composerEnterAction({
    slashFill: false,
    running: true,
    alt: false,
    meta: false,
    draft: "",
    sinceQueueMs: 200,
  }), "steer-queued");
  assert.equal(composerEnterAction({
    slashFill: false,
    running: true,
    alt: false,
    meta: false,
    draft: "",
    sinceQueueMs: 2000,
  }), "queue");
  assert.equal(composerEnterAction({
    slashFill: false,
    running: false,
    alt: false,
    meta: false,
    draft: "/workhorse-dev ",
    sinceQueueMs: null,
  }), "send");
  const composer = readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8");
  assert.match(composer, /composerEnterAction\(/);
  assert.match(composer, /steerQueued\(item\.id\)/);
  assert.equal(highlightedSlashCommand(["/workhorse-dev", "/desk"], 0), "/workhorse-dev");
  assert.equal(highlightedSlashCommand(["/workhorse-dev", "/desk"], 1), "/desk");
  assert.equal(highlightedSlashCommand(["/workhorse-dev", "/desk"], 9), "/workhorse-dev");
  assert.match(composer, /highlightedSlashCommand\(matches, active\)/);
  assert.doesNotMatch(composer, /active === 0 && caret === slash\.end/);
  assert.match(composer, /drive\.enter/);
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /payload\.name === "enter"/);
});

test("an attached picture does not hide the slash fill", () => {
  const composer = readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8");
  assert.doesNotMatch(composer, /images\.length === 0 \? slashTokenAtCaret/);
  assert.match(composer, /slashFillSuffix\(/);
  assert.match(composer, /composer-slash-fill/);
});

test("the composer paints a slash command instead of sending the highlight", () => {
  const composer = readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8");
  const css = readFileSync(path.join(ROOT, "src", "styles", "chat.2.css"), "utf8");
  assert.match(composer, /slashDraftParts\(value\)/);
  assert.match(composer, /className="composer-slash"/);
  assert.match(composer, /insertSlashCommand\(/);
  assert.doesNotMatch(composer, /value\.startsWith\("\/"\)/);
  assert.match(css, /\.composer-slash \{[^}]*color: var\(--command\)/);
  assert.match(css, /\.palette code \{[^}]*color: var\(--command\)/);
});

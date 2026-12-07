import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { commandsForBubbles, composerEnterAction, filterPalette, highlightedSlashCommand, insertSlashCommand, logicalSlashDraft, plainSlashSpacing, presentSlashDraft, SLASH_GAP, SLASH_MARK, slashBubbleCommand, slashBubbleLabel, slashBubbles, slashDraftParts, slashFillSuffix, slashTokenAtCaret, spaceAroundSlashBubbles, type SlashToken } from "../src/lib/commands";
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

test("a finished slash name is a bubble and a prefix stays text", () => {
  assert.equal(slashBubbleCommand("/workhorse-d", palette), undefined);
  assert.equal(slashBubbleCommand("/workhorse-dev", palette)?.hint, "Drive the Dev desk");
  assert.equal(slashBubbleCommand("/WORKHORSE-DEV", palette)?.id, "dev");
  assert.equal(slashBubbleCommand("/clear", [
    { id: "new", name: "/new", hint: "Back to this project’s home", run: "new", aliases: ["/clear"] },
  ])?.id, "new");
  assert.deepEqual(
    slashBubbles("please /workhorse-dev now /sand", palette).map((bubble) => bubble.text),
    ["/workhorse-dev"],
  );
  assert.equal(slashBubbles("/watch", palette)[0]?.hint, "Leftover and daily spend");
  assert.equal(slashBubbles("/watch", palette)[0]?.label, "What is /watch?");
});

test("the composer paints a slash command instead of sending the highlight", () => {
  const composer = readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8");
  const css = readFileSync(path.join(ROOT, "src", "styles", "chat.2.css"), "utf8");
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  const drive = readFileSync(path.join(ROOT, "src", "lib", "composer-drive.ts"), "utf8");
  assert.match(composer, /slashDraftParts\(spaced\)/);
  assert.match(composer, /slashBubbleLabel\(part\.text\)/);
  assert.match(composer, /composer-slash composer-slash-bubble/);
  assert.match(composer, /data-slash-hint/);
  assert.match(composer, /<InfoPop/);
  assert.match(composer, /insertSlashCommand\(/);
  assert.doesNotMatch(composer, /value\.startsWith\("\/"\)/);
  assert.match(css, /\.composer-slash \{[^}]*color: var\(--command\)/);
  assert.match(css, /\.composer-slash-bubble::before \{[^}]*left: -6px/);
  assert.doesNotMatch(css, /word-spacing: 0\.45em/);
  assert.match(css, /\.slash-bubble \{[^}]*margin-inline: 0\.28em/);
  const gapped = spaceAroundSlashBubbles("please /sandbox check the folder", [
    { id: "sandbox", name: "/sandbox", hint: "Sandbox", run: "sandbox" },
  ]);
  assert.equal(gapped, `please${SLASH_GAP}/sandbox${SLASH_GAP}check the folder`);
  assert.equal(plainSlashSpacing(gapped), "please /sandbox check the folder");
  assert.equal(slashBubbleLabel("/sandbox"), "sandbox");
  const shown = presentSlashDraft("please /sandbox check the folder", [
    { id: "sandbox", name: "/sandbox", hint: "Sandbox", run: "sandbox" },
  ]);
  assert.equal(shown, `please${SLASH_GAP}${SLASH_MARK}sandbox${SLASH_GAP}check the folder`);
  assert.equal(logicalSlashDraft(shown), "please /sandbox check the folder");
  assert.equal(presentSlashDraft("please /not-a-command check", [
    { id: "sandbox", name: "/sandbox", hint: "Sandbox", run: "sandbox" },
  ]), "please /not-a-command check");
  assert.equal(spaceAroundSlashBubbles("please /sand check", [
    { id: "sandbox", name: "/sandbox", hint: "Sandbox", run: "sandbox" },
  ]), "please /sand check");
  const known = [
    { id: "sandbox", name: "/sandbox", hint: "Sandbox", run: "sandbox" },
    { id: "dev", name: "/workhorse-dev", hint: "Drive the Dev desk", run: "skill" },
  ];
  assert.equal(slashBubbleCommand("/not-a-command", known), undefined);
  assert.equal(spaceAroundSlashBubbles("please /not-a-command check the folder", known), "please /not-a-command check the folder");
  assert.deepEqual(
    slashBubbles("I ran /sandbox then /not-a-command and /workhorse-dev", known).map((bubble) => bubble.text),
    ["/sandbox", "/workhorse-dev"],
  );
  const assistant = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  const userTurn = readFileSync(path.join(ROOT, "src", "ui", "UserTurn.tsx"), "utf8");
  assert.match(assistant, /<MessageBody text=\{body\}/);
  assert.match(userTurn, /<MessageBody text=\{visible\}/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8"), /<SlashText /);
  assert.equal(commandsForBubbles().some((command) => command.name === "/sandbox"), true);
  const body = readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8");
  assert.match(body, /<SlashText /);
  assert.match(css, /\.palette code \{[^}]*color: var\(--command\)/);
  assert.match(store, /payload\.name === "tip"/);
  assert.match(drive, /tip\?: boolean/);
});

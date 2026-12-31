import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { applyPaste } from "../src/lib/edit-menu";
import { stageForSession } from "../src/lib/composer-drive";
import {
  draftSelection, markRead, readingPlace, readingWindow, resultStep, resultTurn, transcriptWindow, TRANSCRIPT_LIMIT,
  turnId, unreadTurns, windowAtTurn, type ReadingPlace,
} from "../src/lib/reading-place";
import {
  finishSearchLanding, requestSearchLanding, searchLanding, subscribeSearchLanding,
} from "../src/lib/search-landing";
import { captureScrollAnchor, keepViewportOnAnchor } from "../src/lib/transcript-scroll";
import { groupTranscript, nextTranscriptPaintStart, transcriptPaintStart, type TranscriptBlock } from "../src/lib/turns";
import { foldChoice, rememberFoldChoice } from "../src/ui/worked-open";

const rows = (total: number): TranscriptBlock[] => Array.from({ length: total }, (_, i) => ({
  type: "user", message: { id: "u" + i, role: "user", createdAt: i, text: "Turn " + i },
}));

test("scroll through 10,000 turns in both directions with bounded overlap and exact pixel compensation", () => {
  const blocks = rows(10_000);
  const height = (i: number) => 68 + i % 75;
  const total = blocks.length;
  let range = readingWindow(blocks, {}, transcriptPaintStart(total));
  assert.equal(range.to - range.from, 10);
  const move = (next: typeof range, visible: number) => {
    const id = turnId(blocks[visible]);
    const anchor = captureScrollAnchor([{ id, top: -22.5, bottom: height(visible) - 22.5 }], 0);
    assert.ok(anchor);
    assert.ok(next.to - next.from <= TRANSCRIPT_LIMIT);
    assert.ok(next.from <= visible && next.to > visible);
    const el = { scrollTop: 22.5 };
    for (let i = range.from; i < visible; i++) el.scrollTop += height(i);
    let top = 0;
    for (let i = next.from; i < visible; i++) top += height(i);
    assert.equal(keepViewportOnAnchor(el, [{ id, top: top - el.scrollTop }], anchor), true);
    assert.equal(top - el.scrollTop, -22.5);
    range = next;
  };
  while (range.from > 0) {
    const from = nextTranscriptPaintStart(range.from);
    move(transcriptWindow(total, from, Math.min(range.to, from + TRANSCRIPT_LIMIT)), range.from + 2);
  }
  while (range.to < total) move(transcriptWindow(total, range.from, range.to + 10), range.to - 6);
  assert.equal(range.to, total);
});

test("a detached window stays still while following a tall viewport tracks newly appended replies", () => {
  const blocks = rows(121);
  const range = { from: 100, to: 120 };
  assert.deepEqual(readingWindow(blocks, { range }, 111), { from: 100, to: 121 });
  const place: ReadingPlace = {
    range, cursor: markRead(blocks.slice(0, 120)), anchor: { id: "u104", top: -17 },
  };
  assert.deepEqual(readingWindow(blocks, place, 111), range);
  assert.equal(unreadTurns(blocks, place.cursor), 1);
  const rehydrated = [...rows(60).map((block, index) => ({
    ...block, type: "user" as const, message: { role: "user" as const, id: "old" + index, createdAt: 0, text: "" },
  })), ...blocks];
  const restored = readingWindow(rehydrated, place, 171);
  assert.ok(restored.from <= 164 && restored.to > 164);
  assert.equal(unreadTurns(rehydrated, place.cursor), 1);
  assert.equal(place.anchor?.top, -17);
});

test("unread counts one evolving reply and its tools once, plus subsequent turns", () => {
  const stream = (text: string) => groupTranscript([
    { id: "a", role: "assistant", text, createdAt: 2 },
    { id: "tool", role: "system", kind: "tool", text: "Read", createdAt: 3 },
  ]);
  const seen = markRead(stream("first"));
  assert.equal(unreadTurns(stream("first"), seen), 0);
  for (let i = 1; i <= 200; i++) assert.equal(unreadTurns(stream("first" + ".".repeat(i)), seen), 1);
  assert.equal(unreadTurns([...stream("first and last"), ...rows(2)], seen), 3);
  assert.equal(unreadTurns(stream("first"), undefined), 0);
  assert.equal(unreadTurns(stream("first"), markRead([])), 1);
});

test("history requests survive delayed mounts, support same-chat repeats and ignore superseded completions", () => {
  const blocks = rows(1_000);
  requestSearchLanding("one", "u13");
  assert.equal(searchLanding("two"), undefined);
  const first = searchLanding("one");
  assert.ok(first);
  const position = resultTurn(blocks, first.messageId);
  assert.equal(position, 13);
  const range = windowAtTurn(blocks.length, position);
  assert.ok(range.from <= position && range.to > position && range.to - range.from <= TRANSCRIPT_LIMIT);
  let notified = 0;
  const off = subscribeSearchLanding(() => { notified++; });
  requestSearchLanding("one", "u876");
  finishSearchLanding(first);
  assert.equal(notified, 1);
  const second = searchLanding("one");
  assert.equal(second?.messageId, "u876");
  assert.ok(second);
  off();
  finishSearchLanding(second);
  assert.equal(notified, 1);
  assert.equal(searchLanding("one"), undefined);
});

test("a nested tool and a final answer merged into a placeholder land on their visible turn", () => {
  const messages = [
    { id: "u", role: "user" as const, text: "hello", createdAt: 1 },
    { id: "placeholder", role: "assistant" as const, text: "", createdAt: 2 },
    { id: "tool", role: "system" as const, kind: "tool" as const, text: "Read", createdAt: 3 },
    { id: "answer", role: "assistant" as const, text: "ok", createdAt: 4 },
  ];
  const blocks = groupTranscript(messages);
  assert.equal(turnId(blocks[1]), "placeholder");
  for (const id of ["placeholder", "tool", "answer"]) assert.equal(resultTurn(blocks, id, messages), 1);
  assert.equal(resultTurn(blocks, "missing", messages), -1);
});

test("when thought chunks merge a search opens their first visible disclosure", () => {
  const blocks = groupTranscript([
    { id: "a", role: "assistant", text: "done", createdAt: 1 },
    { id: "t1", role: "system", kind: "thought", text: "first", createdAt: 2 },
    { id: "t2", role: "system", kind: "thought", text: "second", createdAt: 3 },
    { id: "tool", role: "system", kind: "tool", text: "Read", createdAt: 4 },
  ]);
  assert.equal(resultStep(blocks[0], "a"), undefined);
  assert.equal(resultStep(blocks[0], "t2"), "t1");
  assert.equal(resultStep(blocks[0], "tool"), "tool");
});

test("switching chats retains the draft selection and region without a second copy of the draft", () => {
  const a = readingPlace("a");
  a.region = "draft";
  a.selection = { start: 1, end: 4, direction: "backward", length: 5, scrollTop: 31 };
  readingPlace("b").region = "transcript";
  const restored = readingPlace("a");
  assert.equal(restored.region, "draft");
  const { start, end, direction, scrollTop } = draftSelection(restored, 5);
  assert.equal(direction, "backward");
  assert.equal(scrollTop, 31);
  assert.deepEqual(applyPaste({ value: "abcde", selectionStart: start, selectionEnd: end }, "X"), { value: "aXe", caret: 2 });
  assert.equal(draftSelection(restored, 0).start, 0);
  assert.equal(draftSelection(readingPlace("b"), 8).start, 8);
});

test("manual work choices survive remounts while reads and old choices stay bounded", () => {
  const key = "a\0turn\0fold";
  assert.equal(foldChoice(key), undefined);
  rememberFoldChoice(key, true);
  assert.equal(foldChoice(key), true);
  rememberFoldChoice(key, false);
  assert.equal(foldChoice(key), false);
  const old = readingPlace("old");
  for (let i = 0; i < 513; i++) {
    rememberFoldChoice("choice" + i, true);
    readingPlace("chat" + i);
  }
  assert.equal(foldChoice(key), undefined);
  assert.notEqual(readingPlace("old"), old);
});

const source = (path: string) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

test("keyboard access to latest and to a specific result works even in the mounted chat", () => {
  const pane = source("ui/SessionPane.tsx");
  assert.ok(pane.includes("Jump to latest"), "the reader can return to live output");
  assert.ok(pane.includes("subscribeSearchLanding"), "selecting another result in the same chat causes a landing");
  assert.ok(pane.includes("blocks.slice(paintFrom, paintTo)"), "both ends of the mounted transcript are bounded");
});

test("work completion does not expand previous thoughts or render closed worker histories", () => {
  const popout = source("ui/WorkPopout.tsx");
  assert.ok(!popout.includes("reveal={review || active}"), "only active rows auto-expand");
  assert.ok(popout.includes("open ? subagentTurns("), "closed worker threads do not format chat history");
  assert.ok(popout.includes("earlierOpen ? earlier.map("), "closed Earlier does not mount hidden work");
});

test("a chat switch before layout cleanup cannot stage another chat's prompt or files", () => {
  for (const stage of [
    { id: 1, sessionId: "a", text: "recover the previous instruction" },
    { id: 2, sessionId: "a", attachPaths: ["example.txt"] },
  ]) {
    assert.equal(stageForSession(stage, "a"), stage);
    assert.equal(stageForSession(stage, "b"), null);
    assert.equal(stageForSession(null, "a"), null);
  }
  assert.ok(source("ui/SessionPane.tsx").includes("stage={stageForSession(chatStage, session.id)}"));
  const composer = source("ui/Composer.tsx");
  const submit = composer.slice(composer.indexOf("const submit ="), composer.indexOf("pressEnterRef.current = (alt"));
  assert.match(submit, /send\(spoken, \{\s*sessionId,/);
  assert.match(submit, /imagesRef\.current = \[\];/, "submit and unmount in one commit must not restore a file");
});

test("type-to-focus inserts at the restored selection and never appends via a stale frame", () => {
  const composer = source("ui/Composer.tsx");
  const shortcut = composer.slice(composer.indexOf("const onKey = (event: KeyboardEvent)"), composer.indexOf('document.addEventListener("keydown", onKey, true)'));
  assert.ok(shortcut.includes("applyPaste("), "respect the current selection");
  assert.ok(!shortcut.includes("requestAnimationFrame(place)"), "a frame must not undo the second keystroke");
  assert.ok(composer.includes("if (event.repeat) return;"), "holding Enter does not submit another turn");
  const escape = composer.slice(composer.indexOf('if (event.key === "Escape")'));
  assert.ok(escape.includes("setComposerDraft(sessionId, valueRef.current, imagesRef.current, true)"));
  assert.ok(!escape.includes('setComposerDraft(sessionId, "", [], true)'), "Escape keeps text and attachments");
});
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { doneStep, noteIsParked, videoNoteFor } from "../src/ui/MediaFocus";
import { parkMediaNote } from "../src/ui/PhotoEdit";
import { buildAcpPrompt, normalizeImages } from "../src/lib/images";
import type { ChatImage } from "../src/lib/types";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLIP = "C:\\Temp\\pelican.mp4";

function note(id: string, sourcePath = CLIP): ChatImage {
  return {
    id,
    name: "pelican.mp4",
    mimeType: "image/jpeg",
    data: "AAAA",
    kind: "image",
    text: "Direct attention: read note 1 with picture 1.\nNotes:\n1. Note: look here",
    sourcePath,
  };
}

test("Done with nothing written closes and sends nothing", () => {
  assert.equal(doneStep(0, false), "close");
  assert.equal(doneStep(0, true), "close");
  assert.equal(doneStep(1, true), "send-frame");
  assert.equal(doneStep(2, false), "send-text");
});

test("finish leaves the editor on every path", () => {
  const editor = readFileSync(path.join(ROOT, "src", "ui", "MediaFocus.tsx"), "utf8");
  const finish = editor.slice(editor.indexOf("const finish = async"), editor.indexOf("const region ="));
  assert.doesNotMatch(finish, /if \(!written\.length\) return;/);
  assert.doesNotMatch(finish, /if \(!frame\) return;/);
  assert.match(finish, /doneStep\(written\.length, false\) === "close"\) \{\s*leave\(\);\s*return;/);
  assert.match(finish, /leave\(\);\s*\};\s*$/);
  const escape = editor.slice(editor.indexOf("const onKey ="), editor.indexOf('window.addEventListener("keydown", onKey)'));
  assert.match(escape, /event\.target instanceof HTMLInputElement && event\.target\.value\) return;/);
});

test("a note parks beside its video and replaces the older note", () => {
  const first = parkMediaNote([], note("n1"));
  assert.equal(first.length, 2);
  assert.equal(first[0].kind, "video");
  assert.equal(first[0].sourcePath, CLIP);
  assert.equal(first[0].name, "pelican.mp4");
  assert.equal(noteIsParked(first[1], first), true);
  assert.equal(videoNoteFor(first[0], first)?.id, "n1");

  const second = parkMediaNote(first, note("n2"));
  assert.deepEqual(second.map((item) => item.id), [first[0].id, "n2"]);

  const loose = note("n3", "C:\\Temp\\other.mp4");
  assert.equal(noteIsParked(loose, first), false);
  const plain: ChatImage = { id: "v", name: "bars.mp4", mimeType: "video/mp4", data: "", kind: "video", sourcePath: "C:\\Temp\\bars.mp4" };
  assert.equal(videoNoteFor(plain, first), undefined);
});

test("a note keeps its text across a reload and reaches the model", () => {
  const [kept] = normalizeImages([{ ...note("n1"), derivedImages: [{ id: "d", name: "pelican.mp4", mimeType: "image/jpeg", data: "BBBB", kind: "image" }] }]);
  assert.match(kept.text ?? "", /^Direct attention:/);
  assert.equal(kept.derivedImages?.length, 1);
  const blocks = buildAcpPrompt("", [kept]);
  assert.deepEqual(blocks.map((block) => block.type), ["text", "image", "image"]);
});

test("the sent turn and the composer pair a video with its note", () => {
  const turn = readFileSync(path.join(ROOT, "src", "ui", "UserTurn.tsx"), "utf8");
  assert.match(turn, /<MediaNoteCard image=\{note\} \/>\s*<em>Modified<\/em>/);
  assert.match(turn, /note=\{videoNoteFor\(group\.file, message\.images\)\}/);
  assert.match(turn, /noteIsParked\(group\.file, message\.images \?\? \[\]\)\s*\?\s*null/);

  const composer = readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8");
  assert.match(composer, /if \(noteIsParked\(image, images\)\) return null;/);
  assert.match(composer, /\{videoNote \? "clip" : image\.name\}/);
  assert.match(composer, /\{videoNote \? "Modified" : attachmentLabel\(image\)\}/);
  assert.match(composer, /setVideoEditorId\(image\.id\)/);
  assert.doesNotMatch(composer, /<MediaNoteCard image=\{videoNote\}/);
  assert.match(composer, /parkMediaNote\(current, frame\)/);
  assert.match(composer, /isMediaNote\(item\) && item\.sourcePath === image\.sourcePath\) return false;/);
});

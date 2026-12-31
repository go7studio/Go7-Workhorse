import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { containedMediaRect, latestMediaNote, MediaNoteCard, noteIsParked, videoNoteFor } from "../src/ui/MediaFocus";
import { parkMediaNote } from "../src/ui/PhotoEdit";
import { ImageZoom } from "../src/ui/ImageZoom";
import type { ChatImage } from "../src/lib/types";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("containedMediaRect matches object-fit: contain for portrait and landscape media", () => {
  // Portrait 9:16 inside a wide 800x400 stage leaves horizontal pillarboxes.
  const portrait = containedMediaRect(800, 400, 1080, 1920);
  assert.equal(portrait.height, 400);
  assert.equal(portrait.width, 225);
  assert.equal(portrait.left, 287.5);
  assert.equal(portrait.top, 0);

  // Landscape 16:9 inside a tall 400x400 stage leaves vertical letterboxes.
  const landscape = containedMediaRect(400, 400, 1920, 1080);
  assert.equal(landscape.width, 400);
  assert.equal(landscape.height, 225);
  assert.equal(landscape.left, 0);
  assert.equal(landscape.top, 87.5);
});

test("offloaded MediaFocus notes stay paired with their video via mediaPath and paint a thumbnail", () => {
  const video: ChatImage = {
    id: "v1",
    name: "scene.mp4",
    mimeType: "video/mp4",
    data: "",
    kind: "video",
    sourcePath: "/proj/scene.mp4",
  };
  const offloadedNote: ChatImage = {
    id: "n1",
    name: "scene.mp4",
    mimeType: "image/jpeg",
    data: "",
    kind: "image",
    sourcePath: "/userData/attachments/abcd.jpg",
    mediaPath: "/proj/scene.mp4",
    text: "Direct attention: read note 1.\nNotes:\n1. check frame",
  };

  assert.equal(videoNoteFor(video, [video, offloadedNote])?.id, "n1");
  assert.equal(noteIsParked(offloadedNote, [video, offloadedNote]), true);

  const parked = parkMediaNote([video], offloadedNote);
  assert.equal(parked.length, 2);

  const html = renderToStaticMarkup(createElement(MediaNoteCard, { image: offloadedNote }));
  assert.match(html, /<img src="workhorse-media:/);
});

test("ImageZoom places onClick on the focusable button and MediaFocus never auto-mutes on missing ffprobe", () => {
  const zoomHtml = renderToStaticMarkup(createElement(ImageZoom, { src: "https://example.com/a.png", alt: "shot" }));
  assert.match(zoomHtml, /<button[^>]*class="image-zoom-open"/);
  const zoomSource = readFileSync(path.join(ROOT, "src", "ui", "ImageZoom.tsx"), "utf8");
  assert.match(zoomSource, /<button[^>]*onClick=\{openAt\}>/);

  const mediaFocusSource = readFileSync(path.join(ROOT, "src", "ui", "MediaFocus.tsx"), "utf8");
  assert.doesNotMatch(mediaFocusSource, /muted=\{!probed/);
  assert.match(mediaFocusSource, /muted=\{probed && tracks\.length > 0 && heard\.length === 0\}/);
});

test("latest saved note follows its source path and unsent edits override old transcript entries", () => {
  const image = { id: "image", kind: "image" as const, name: "shared.png", data: "", mimeType: "image/png", sourcePath: "a/file" };
  const note = { ...image, id: "v1", text: "Direct attention: original" };
  const other = { ...note, id: "elsewhere", sourcePath: "b/file" };
  const edit = { ...note, id: "v2", text: "Direct attention: corrected" };
  const row = { id: "u", role: "user" as const, createdAt: 1, text: "", images: [image, note, other] };
  const messages = [row];
  assert.equal(latestMediaNote(image, messages), note);
  assert.equal(latestMediaNote(image, messages, [edit]), edit);
  assert.equal(latestMediaNote(image, messages), note);
  assert.equal(latestMediaNote(image, [...messages, { ...row, id: "next", images: [edit] }]), edit);
  assert.equal(latestMediaNote({ ...image, sourcePath: "c/file" }, messages), undefined);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chatClip, chatPhoto, photoFromPath } from "../src/ui/PhotoEdit";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("a local picture opens in the photo editor and a clip does not", () => {
  const photo = photoFromPath("C:\\Users\\lgovo\\AppData\\Local\\Temp\\desk-photo.png");
  assert.equal(photo?.image.kind, "image");
  assert.equal(photo?.image.name, "desk-photo.png");
  assert.match(photo?.src ?? "", /workhorse-media:\/\/local\/\?p=/);
  assert.equal(photoFromPath("C:\\Temp\\clip.mp4"), null);
  const note = chatPhoto("C:\\shots\\lane.jpg", "Lane", "workhorse-media://local/?p=lane");
  assert.equal(note.sourcePath, "C:\\shots\\lane.jpg");
  assert.equal(note.name, "Lane");
});

test("chat photos and the desk bridge open the existing editor", () => {
  const body = readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8");
  const composer = readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8");
  const turn = readFileSync(path.join(ROOT, "src", "ui", "UserTurn.tsx"), "utf8");
  const bridge = readFileSync(path.join(ROOT, "electron", "workhorse-bridge.ts"), "utf8");
  const main = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  const editor = readFileSync(path.join(ROOT, "src", "ui", "MediaFocus.tsx"), "utf8");
  assert.match(body, /Edit photo/);
  assert.match(body, /openPhoto\(photo, load\.src\)/);
  assert.match(composer, /aria-label=\{`Edit photo \$\{image\.name\}`\}/);
  assert.match(composer, /openPhoto\(image, imageSrc\(image\)\)/);
  assert.match(turn, /Edit photo/);
  assert.match(bridge, /raw\.action === "open-media"/);
  assert.match(main, /ask\.action === "open-media"/);
  assert.match(main, /webContents\.send\("media:open", file\)/);
  assert.match(editor, /This is a still\. The marks apply to this picture\./);
});

test("a posted clip is a tile that opens the media editor, not a native bar", () => {
  const clip = chatClip("C:\\Temp\\pelican.mp4", "");
  assert.equal(clip.kind, "video");
  assert.equal(clip.name, "pelican.mp4");
  assert.equal(clip.mimeType, "video/mp4");
  assert.equal(clip.sourcePath, "C:\\Temp\\pelican.mp4");
  assert.equal(clip.data, "");
  assert.equal(chatClip("https://example.com/a/b.webm", "Bars").name, "Bars");
  assert.equal(chatClip("https://example.com/a/b.webm", "Bars").sourcePath, undefined);
  assert.equal(chatClip("/tmp/b.mov", "").mimeType, "video/quicktime");

  const body = readFileSync(path.join(ROOT, "src", "ui", "MessageBody.tsx"), "utf8");
  const player = body.slice(body.indexOf("export function MdPlayable"), body.indexOf("function CodeBlock"));
  assert.match(player, /kind === "video"\) return <MediaFocus image=\{chatClip\(href, alt\)\} src=\{load\.src\}/);
  assert.doesNotMatch(body, /md-video/);
  assert.doesNotMatch(player, /<video/);
  assert.match(player, /<audio className="md-audio"[^>]*controls/);

  const editor = readFileSync(path.join(ROOT, "src", "ui", "MediaFocus.tsx"), "utf8");
  const tile = editor.slice(editor.indexOf('className={`tool-player-slot'), editor.indexOf('className="image-zoom media-focus"'));
  assert.match(tile, /className="tool-player-hit" onClick=\{reveal\}/);
  assert.match(tile, /className="tool-player-name" onClick=\{reveal\}/);
  assert.doesNotMatch(tile, /controls/);
});

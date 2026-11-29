import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { parseAudioTracks, peaksFromPcm, trackLabel } from "../electron/media-probe";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("the editor names each audio track the way the comparison desk did", () => {
  assert.equal(trackLabel("Dialogue", 1, 2), "Dialogue");
  assert.equal(trackLabel("  ", 0, 2), "Track 1 · full mix");
  assert.equal(trackLabel(undefined, 1, 2), "Track 2");
  const tracks = parseAudioTracks(JSON.stringify({
    streams: [
      { codec_name: "aac", channels: 2 },
      { codec_name: "aac", channels: 1, tags: { title: "Voice" } },
    ],
  }));
  assert.equal(tracks[0]?.label, "Track 1 · full mix");
  assert.equal(tracks[1]?.label, "Voice");
  assert.equal(tracks[1]?.channels, 1);
  assert.deepEqual(parseAudioTracks("not json"), []);
});

test("a waveform is 140 bars from the clip's samples", () => {
  const raw = Buffer.alloc(140 * 2);
  raw.writeInt16LE(16384, 0);
  const peaks = peaksFromPcm(raw);
  assert.equal(peaks.length, 140);
  assert.ok((peaks[0] ?? 0) > 0);
  assert.deepEqual(peaksFromPcm(Buffer.alloc(2)), []);
});

test("the Dev main process serves tracks and waveform to the editor", () => {
  const main = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  const preload = readFileSync(path.join(ROOT, "electron", "preload.ts"), "utf8");
  const editor = readFileSync(path.join(ROOT, "src", "ui", "PhotoEdit.tsx"), "utf8");
  assert.match(main, /ipcMain.handle\("media:tracks"/);
  assert.match(main, /ipcMain.handle\("media:wave"/);
  assert.match(preload, /mediaTracks:/);
  assert.match(preload, /mediaWave:/);
  assert.match(editor, /chatClip\(filePath, ""\)/);
});

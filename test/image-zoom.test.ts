import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { zoomOriginPercent } from "../src/ui/ImageZoom";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("a click on the right edge is the right edge of the picture", () => {
  const origin = zoomOriginPercent({ left: 400, top: 200, width: 1100, height: 600 }, 1500, 500);
  assert.equal(origin.x, 100);
  assert.equal(origin.y, 50);
});

test("a click in the corner stays that corner", () => {
  const origin = zoomOriginPercent({ left: 100, top: 50, width: 200, height: 100 }, 100, 50);
  assert.deepEqual(origin, { x: 0, y: 0 });
});

test("zooming does not change the picture layout size", () => {
  const css = readFileSync(path.join(root, "src", "styles", "chat.2.css"), "utf8");
  const block = css.slice(css.indexOf(".image-zoom img.zoomed"));
  const body = block.slice(block.indexOf("{") + 1, block.indexOf("}"));
  assert.match(body, /cursor:\s*zoom-out/);
  assert.doesNotMatch(body, /width|max-width|max-height|display|margin|transform/);
  assert.doesNotMatch(css, /\.image-zoom\.is-zoomed/);
  const pane = readFileSync(path.join(root, "src", "ui", "PaneMedia.tsx"), "utf8");
  assert.match(pane, /zoomOriginPercent/);
  const player = readFileSync(path.join(root, "src", "ui", "MediaFocus.tsx"), "utf8");
  assert.match(player, /event\.target === event\.currentTarget\) close\(\)/);
});

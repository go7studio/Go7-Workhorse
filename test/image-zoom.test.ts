import assert from "node:assert/strict";
import { test } from "node:test";
import { zoomScrollDelta } from "../src/ui/ImageZoom";

test("zoom keeps the clicked pixel under the cursor after the picture recenters", () => {
  // Fitted picture is 400px wide, centered, left edge at 300. The cursor is
  // 20px into it. Growing the picture to 800px and recentering puts that
  // same pixel at x=140. Scroll back by the difference.
  const delta = zoomScrollDelta({
    fitted: { left: 300, top: 200, width: 400, height: 300 },
    zoomed: { left: 100, top: 80, width: 800, height: 600 },
    cursorX: 320,
    cursorY: 260,
  });
  assert.equal(delta.left, 140 - 320);
  assert.equal(delta.top, 200 - 260);
});

test("a click in the corner stays the corner after the picture grows", () => {
  const delta = zoomScrollDelta({
    fitted: { left: 100, top: 50, width: 200, height: 100 },
    zoomed: { left: 0, top: 0, width: 400, height: 200 },
    cursorX: 100,
    cursorY: 50,
  });
  assert.deepEqual(delta, { left: -100, top: -50 });
});

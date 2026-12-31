import assert from "node:assert/strict";
import test from "node:test";
import { whileDeskVisible } from "../src/lib/desk-visibility";

test("native minimize pauses decoration even while capture reports a visible page", () => {
  let minimized = true;
  const page = Object.assign(new EventTarget(), {
    hidden: false,
    documentElement: { hasAttribute: (key: string) => key === "data-desk-hidden" && minimized },
  });
  let starts = 0, stops = 0;
  const dispose = whileDeskVisible(page, () => {
    starts++;
    return () => { stops++; };
  });
  const notify = (name = "desk-visibility") => page.dispatchEvent(new Event(name));
  notify("visibilitychange");
  assert.equal(starts, 0);
  minimized = false;
  notify();
  notify();
  assert.equal(starts, 1);
  page.hidden = true;
  notify("visibilitychange");
  assert.equal(stops, 1);
  minimized = true;
  notify();
  page.hidden = false;
  notify("visibilitychange");
  assert.equal(starts, 1);
  minimized = false;
  notify();
  minimized = true;
  notify();
  assert.deepEqual([starts, stops], [2, 2]);
  minimized = false;
  notify();
  dispose();
  notify();
  notify("visibilitychange");
  assert.deepEqual([starts, stops], [3, 3]);
});

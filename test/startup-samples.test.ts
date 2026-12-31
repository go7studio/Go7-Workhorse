import assert from "node:assert/strict";
import test from "node:test";
import type { Profiler } from "node:inspector";
import { startupHotspots } from "../electron/startup-samples";

test("sampled time aggregates into the closest desk code and emits only coordinates and counts", () => {
  function row(id: number, url: string, children: number[]): Profiler.ProfileNode {
    return { id, children, callFrame: {
      functionName: "private", lineNumber: 10, columnNumber: id, scriptId: "1", url,
    } };
  }
  const profile = {
    startTime: 0, endTime: 1, samples: [1, 2, 3, 3, 4, 5, 4],
    nodes: [row(1, "root", [2, 5]), row(2, "desk", [3]), row(3, "node:fs", [4]),
      row(4, "desk", []), row(5, "other", [])],
  };
  assert.deepEqual(startupHotspots(profile, "desk"), [["11:3", 3], ["11:5", 2]]);
  assert.deepEqual(startupHotspots(profile, "no match"), []);
});

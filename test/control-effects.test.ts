import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = fileURLToPath(new URL("../", import.meta.url));

test("rendered controls dispatch the intended action and resolve to inventory locations", { timeout: 55_000 }, () => {
  const run = (args: string[]) => JSON.parse(execFileSync(process.execPath, args, {
    cwd: root, encoding: "utf8", timeout: 25_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true,
  }));
  const { checks, seen } = run(["--import", "tsx", "scripts/verify-controls.mjs"]);
  const { controls } = run(["scripts/desk-inventory.mjs"]);
  const locations = new Set(controls.map((row: { id: string }) => row.id));
  const rendered = new Set(seen);
  const exercised = new Set<string>();
  for (const { id, effect } of checks) {
    assert.ok(effect && locations.has(id), id);
    assert.ok(rendered.has(id), "discarded JSX cannot establish a check: " + id);
    exercised.add(id);
  }
  assert.ok(exercised.size >= 65, "check for dropped workflows");
});

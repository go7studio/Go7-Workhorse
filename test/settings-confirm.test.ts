import assert from "node:assert/strict";
import test from "node:test";
import { confirmSettingWrite } from "../src/lib/desk-persist";

test("only announce success after a confirmed save that still matches the edited setting", async () => {
  const original = ["one"];
  let live = original;
  let count = 0;
  const versions: number[] = [];
  let version = 1;
  await confirmSettingWrite(original, () => live, async () => {
    versions.push(version++);
    return { written: ++count === 2 };
  });
  assert.deepEqual(versions, [1, 2]);
  for (const outcome of [undefined, { written: false }]) {
    count = 0;
    await assert.rejects(confirmSettingWrite(original, () => live, async () => { count++; return outcome; }));
    assert.equal(count, 2);
  }
  for (const written of [true, false]) {
    count = 0;
    live = original;
    await assert.rejects(confirmSettingWrite(original, () => live, async () => {
      count++;
      live = ["newer"];
      return { written };
    }));
    assert.equal(count, 1, "do not resubmit stale settings");
    assert.deepEqual(live, ["newer"]);
  }
});

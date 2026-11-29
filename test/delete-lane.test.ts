import assert from "node:assert/strict";
import test from "node:test";
import { createDeleteLane } from "../src/lib/delete-lane";

test("a burst of deletes is one desk write", async () => {
  let writes = 0;
  const lane = createDeleteLane(async (batch: readonly string[]) => {
    writes += 1;
    return batch.map((item) => item);
  }, 30);
  const got = await Promise.all(["a", "b", "c"].map((id) => lane(id)));
  assert.equal(writes, 1);
  assert.deepEqual(got, ["a", "b", "c"]);
});

test("a delete that arrives after the hold is the next write", async () => {
  let writes = 0;
  const lane = createDeleteLane(async (batch: readonly string[]) => {
    writes += 1;
    return batch;
  }, 20);
  assert.equal(await lane("a"), "a");
  assert.equal(writes, 1);
  assert.equal(await lane("b"), "b");
  assert.equal(writes, 2);
});

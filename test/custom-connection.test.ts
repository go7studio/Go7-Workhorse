import assert from "node:assert/strict";
import test from "node:test";
import { checkCustomConnection } from "../src/lib/custom-bots";

const draft = { model: "chosen", apiKey: "fixture", baseUrl: "https://example.invalid" };
const ok = { ok: true, message: "Available", model: draft.model };

test("edits while testing a connection invalidate both the answer and the advertised models", async () => {
  for (const during of ["test", "catalog"]) {
    let current = true;
    let lists = 0;
    const answer = await checkCustomConnection(draft, () => current, {
      async probeCustom() {
        current = during !== "test";
        return ok;
      },
      async customModels() {
        lists++;
        current = false;
        return ["stale"];
      },
    });
    assert.equal(answer.result.ok, false);
    assert.equal(answer.discovered, undefined);
    assert.equal(lists, during === "test" ? 0 : 1);
  }
});

test("a rejected connection can be tested again and a missing catalog is optional", async () => {
  const failure = await checkCustomConnection(draft, () => true, {
    async probeCustom() { throw Error("sensitive"); },
  });
  assert.equal(failure.result.ok, false);
  assert.doesNotMatch(failure.result.message, /sensitive/);
  const accepted = await checkCustomConnection(draft, () => true, {
    async probeCustom() { return ok; },
    async customModels() { throw Error("no catalog"); },
  });
  assert.equal(accepted.result.ok, true);
  const offered = await checkCustomConnection(draft, () => true, {
    async probeCustom() { return ok; },
    async customModels() { return [draft.model, "extra", "extra"]; },
  });
  assert.match(offered.result.message, /1 other model/);
  assert.equal(offered.result.model, draft.model);
  assert.deepEqual(offered.discovered, [draft.model, "extra"]);
});

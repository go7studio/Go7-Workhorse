import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { handleWorkhorseRpc } from "../electron/workhorse-mcp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("brand PNG assets are size-optimized valid PNGs with required inspect mark metadata", () => {
  const horse = fs.readFileSync(path.join(ROOT, "assets", "app-icons", "go7-workhorse-transparent.png"));
  const inspect = fs.readFileSync(path.join(ROOT, "assets", "app-icons", "go7-inspect-mark.png"));
  const sig = "89504e470d0a1a0a";
  assert.equal(horse.subarray(0, 8).toString("hex"), sig);
  assert.equal(inspect.subarray(0, 8).toString("hex"), sig);
  assert.ok(horse.length < 120 * 1024, `expected go7-workhorse-transparent.png < 120 KB, got ${horse.length}`);
  assert.ok(inspect.length < 150 * 1024, `expected go7-inspect-mark.png < 150 KB, got ${inspect.length}`);
  assert.equal(inspect.includes(Buffer.from("Lovart drew the Inspect mark")), true);
});

test("src/main.tsx lazy-loads WorkshopBreakout instead of bundling it eagerly", () => {
  const entry = fs.readFileSync(path.join(ROOT, "src", "main.tsx"), "utf8");
  assert.doesNotMatch(entry, /import\s+\{\s*WorkshopBreakout\s*\}\s+from\s+"\.\/ui\/WorkshopBreakout"/);
  assert.match(entry, /const\s+WorkshopBreakout\s*=\s*lazy\(/);
  assert.match(entry, /<Suspense\b/);
});

test("worker and auditor profiles receive compacted MCP tool schemas without orchestrator-only fields", async () => {
  const prevProfile = process.env.WORKHORSE_MCP_PROFILE;
  try {
    process.env.WORKHORSE_MCP_PROFILE = "desk";
    const deskRes = (await handleWorkhorseRpc({ jsonrpc: "2.0", id: 1, method: "tools/list" })) as {
      result?: { tools?: Array<{ name: string; inputSchema?: { properties?: Record<string, unknown> } }> };
    };
    const deskTools = deskRes.result?.tools ?? [];
    const deskBytes = JSON.stringify(deskTools).length;

    process.env.WORKHORSE_MCP_PROFILE = "worker";
    const workerRes = (await handleWorkhorseRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" })) as {
      result?: { tools?: Array<{ name: string; inputSchema?: { properties?: Record<string, unknown> } }> };
    };
    const workerTools = workerRes.result?.tools ?? [];
    const workerBytes = JSON.stringify(workerTools).length;

    const workerSpawn = workerTools.find((t) => t.name === "workhorse_spawn_agent");
    assert.ok(workerSpawn);
    const props = workerSpawn.inputSchema?.properties ?? {};
    for (const keep of ["prompt", "description", "paths", "doneWhen", "verifyCommand", "fromSessionId", "traceId"]) {
      assert.ok(keep in props, `worker spawn keeps ${keep}`);
    }
    for (const drop of ["loop", "missionIteration", "planStepId", "after", "seed", "handoff", "tokenBudget"]) {
      assert.equal(drop in props, false, `worker spawn omits orchestrator-only field ${drop}`);
    }
    assert.ok(workerBytes < 8_000, `expected worker schema < 8,000 bytes, got ${workerBytes}`);
    assert.ok(workerBytes < deskBytes / 2);

    process.env.WORKHORSE_MCP_PROFILE = "auditor";
    const auditorRes = (await handleWorkhorseRpc({ jsonrpc: "2.0", id: 3, method: "tools/list" })) as {
      result?: { tools?: Array<{ name: string }> };
    };
    const auditorBytes = JSON.stringify(auditorRes.result?.tools ?? []).length;
    assert.ok(auditorBytes < 2_500, `expected auditor schema < 2,500 bytes, got ${auditorBytes}`);

    process.env.WORKHORSE_MCP_PROFILE = "external-runtime";
    const initRes = (await handleWorkhorseRpc({ jsonrpc: "2.0", id: 4, method: "initialize" })) as {
      result?: { instructions?: string };
    };
    const instr = initRes.result?.instructions ?? "";
    assert.ok(instr.length < 1_400, `expected external-runtime instructions < 1,400 chars, got ${instr.length}`);
    const linkRes = (await handleWorkhorseRpc({ jsonrpc: "2.0", id: 5, method: "tools/list" })) as {
      result?: { tools?: Array<{ name: string }> };
    };
    const linkBytes = JSON.stringify(linkRes.result?.tools ?? []).length;
    assert.ok(linkBytes < 6_500, `expected external-runtime tools/list < 6,500 bytes, got ${linkBytes}`);
  } finally {
    if (prevProfile === undefined) delete process.env.WORKHORSE_MCP_PROFILE;
    else process.env.WORKHORSE_MCP_PROFILE = prevProfile;
  }
});

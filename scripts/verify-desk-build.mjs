// Check the built bits, including worker entry points outside app.asar.
// Pass the packaged resources directory. No installed desk or vendor access.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { extractFile, listPackage } from "@electron/asar";

const resources = path.resolve(process.argv[2] || "");
const bundle = path.join(resources, "app.asar");
const files = listPackage(bundle).map(name => name.replaceAll("\\", "/").replace(/^\//, ""));
for (const file of ["dist/index.html", "dist-electron/main.js", "dist-electron/preload.mjs", "dist-electron/workhorse-mcp.js"]) {
  assert.ok(files.includes(file) && extractFile(bundle, path.normalize(file)).length > 128, "Missing or empty " + file);
}
const main = extractFile(bundle, "dist-electron/main.js").toString();
assert.ok(main.includes("workhorse:development") && main.includes("record-frame") && main.includes("transcript:lookup"));
const web = files.find(name => /^dist\/assets\/history\.worker-.*\.js$/.test(name));
assert.ok(web && extractFile(bundle, path.normalize(web)).length > 400, "Missing history worker");
assert.ok(files.some(name => name.includes("tab-probe-") && name.endsWith(".js")));
function entry(name) {
  const target = path.join(resources, "app.asar.unpacked", "dist-electron", name + ".mjs");
  assert.ok(main.includes(name + ".mjs") && fs.statSync(target).size > 512, "Missing worker " + name);
  return target;
}
const disk = entry("desk-jobs");
const meter = entry("meter-job");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "desk-pack-"));
async function job(file, workerData) {
  const worker = new Worker(file, { workerData, env: {
    ...process.env, HOME: root, USERPROFILE: root, GROK_HOME: root, CODEX_HOME: root,
  } });
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Worker deadline")), 15000);
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.once("exit", () => reject(new Error("No worker reply")));
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}
try {
  const first = path.join(root, "one", "src");
  const second = path.join(root, "two", "src");
  for (const folder of [first, second]) fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(first, "one.txt"), "pack-check");
  const files = await job(disk, { type: "selection", paths: [first, second, path.join(root, "missing.txt")] });
  assert.equal(files.files.filter(f => f.directory).length, 2);
  assert.equal(files.files[2].text, "pack-check");
  assert.match(files.notice, /missing.txt/);
  fs.mkdirSync(path.join(root, "transcripts"));
  fs.writeFileSync(path.join(root, "transcripts", "stored.json"), JSON.stringify({
    version: 1, sessionId: "stored", total: 1,
    rows: [{ index: 0, message: { id: "thought", kind: "thought", text: "packed result", createdAt: 1 } }],
  }));
  const search = await job(disk, { type: "older", userData: root, ids: ["stored", "missing"], query: "packed",
    stop: new Int32Array(new SharedArrayBuffer(4)) });
  assert.equal(search.hits.length, 1);
  assert.equal(search.hits[0].messageId, "thought");
  assert.equal(search.unavailable, 1);
  const skills = await job(disk, { type: "skills", home: root, folders: [], shipped: path.join(root, "none") });
  assert.ok(Array.isArray(skills));
  const sweep = await job(disk, { type: "maintenance", userData: root, keep: ["active"], resumable: [],
    stop: new Int32Array(new SharedArrayBuffer(4)) });
  assert.deepEqual(sweep.pruned.removed, []);
  // Unknown operation loads the whole bundle and must never call a provider.
  assert.equal(await job(meter, { type: "unrecognized" }), null);
} finally {
  const safe = fs.realpathSync(root);
  assert.equal(path.dirname(safe), fs.realpathSync(os.tmpdir()));
  assert.ok(path.basename(safe).startsWith("desk-pack-"));
  fs.rmSync(safe, { recursive: true, force: true });
}
console.log(JSON.stringify({ entries: files.length, history: web, disk: fs.statSync(disk).size, meter: fs.statSync(meter).size }));

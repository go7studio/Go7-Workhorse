// Run after npm run build. Same shape for each leg, no real conversations.
// The worker is the actual bundled browser entry with a Node message port.
import assert from "node:assert/strict";
import fs from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { Worker as Thread } from "node:worker_threads";
import { HistorySearch } from "../src/lib/history-search";
import { searchChats, type ChatSearchResult } from "../src/lib/search";
import { normalizeSession } from "../src/lib/session";

const count = 816;
const total = 79751;
const long = 5480;
let id = 0;
const desk = {
  projects: [],
  sessions: Array.from({ length: count }, (_, n) => normalizeSession({
    id: "chat" + n, title: "Session " + n, provider: "grok", model: "grok-4.7",
    messages: Array.from({ length: n === 0 ? long :
      Math.floor((total - long) / (count - 1)) + Number(n <= (total - long) % (count - 1)) }, (_, i) => ({
        id: "row" + ++id, createdAt: 1790000000000 + id, role: i % 2 ? "assistant" : "user",
        text: "Sample " + n + " " + i + " " + "A paragraph of local sample data. ".repeat(26) +
          (id === total - 7 ? "scarce-result" : ""),
      })),
  })!),
};
assert.equal(id, total);
const path = fs.readdirSync("dist/assets").find(name => /^history\.worker-.*\.js$/.test(name));
assert.ok(path, "Build the renderer first");
const url = pathToFileURL(process.argv[2] || "dist/assets/" + path).href;
let patches = 0;
let changed = 0;
let disposed = Promise.resolve(0);
const index = new HistorySearch(() => {
  const worker = new Thread(`
    const {parentPort} = require("node:worker_threads");
    globalThis.self = {postMessage: m => parentPort.postMessage(m)};
    import(${JSON.stringify(url)}).then(() => parentPort.on("message", data => self.onmessage({ data })));
  `, { eval: true, execArgv: [] });
  const client = {
    postMessage(input: { kind: string; rows?: unknown[] }) {
      if (input.kind === "patch") {
        patches++;
        changed += input.rows?.length ?? 0;
      }
      worker.postMessage(input);
    },
    terminate() { disposed = worker.terminate(); },
    onmessage: (_event: unknown) => {},
    onerror: () => {},
  };
  worker.on("message", data => client.onmessage({ data }));
  worker.on("error", error => { throw error; });
  return client as unknown as Worker;
});

async function measure(read: () => ChatSearchResult[] | Promise<ChatSearchResult[]>) {
  let tick = performance.now();
  let gap = 0;
  const observe = () => {
    const now = performance.now();
    gap = Math.max(gap, now - tick - 5);
    tick = now;
  };
  const handle = setInterval(observe, 5);
  await delay(10);
  const start = performance.now();
  let hits: ChatSearchResult[];
  try { hits = await read(); } finally { clearInterval(handle); }
  const elapsed = performance.now() - start;
  observe();
  return { hits, ms: +elapsed.toFixed(2), maxTimerDelay: +gap.toFixed(2) };
}
const query = (term: string) => new Promise<ChatSearchResult[]>((resolve, reject) => {
  index.find(desk, term, (rows, mode) => mode === "worker" ? resolve(rows) : reject(new Error("Unexpected fallback")));
});

async function run() {
  const observations = [];
  const deadline = setTimeout(() => { throw Error("History benchmark exceeded deadline"); }, 90000);
  try {
    const cold = await measure(() => query("scarce-result"));
    assert.equal(cold.hits.length, 1);
    assert.equal(changed, total);
    for (let leg = 0; leg < 6; leg++) {
      for (const term of ["sample", "scarce-result", "never-present"]) {
        const direct = () => measure(() => searchChats(desk.sessions, [], term));
        const indexed = () => measure(() => query(term));
        const a = await (leg % 2 ? direct() : indexed());
        const b = await (leg % 2 ? indexed() : direct());
        const [before, after] = leg % 2 ? [a, b] : [b, a];
        assert.deepEqual(before.hits, after.hits);
        observations.push({ term, leg, before: before.ms, after: after.ms, beforeGap: before.maxTimerDelay, afterGap: after.maxTimerDelay });
      }
    }
    assert.equal(changed, total);
    const active = desk.sessions[0];
    active.messages = [...active.messages, { ...active.messages[0], id: "next", text: "new-suffix" }];
    const append = await measure(() => query("new-suffix"));
    assert.equal(append.hits.length, 1);
    assert.equal(changed, total + 1);
    const rss = process.memoryUsage().rss;
    index.close();
    await disposed;
    await delay(500);
    console.log(JSON.stringify({
      chats: count, messages: total, longest: long, patches, changed, coldMs: cold.ms,
      coldGap: cold.maxTimerDelay, appendMs: append.ms, observations, rss, closedRss: process.memoryUsage().rss,
    }));
  } finally { index.close(); clearTimeout(deadline); }
}
void run();

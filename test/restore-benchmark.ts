// Generated data only. Same message counts as a large desk, no state file I/O.
import assert from "node:assert/strict";
import { setImmediate as resume, setTimeout as delay } from "node:timers/promises";
import { normalizeSession } from "../src/lib/session";
import { restoreSessions } from "../src/lib/restore-sessions";

const total = 79751;
const longest = 5480;
const remaining = total - longest;
const chats = 816;
const raw = Array.from({ length: chats }, (_, i) => ({
  id: "chat-" + i,
  title: "Test " + i,
  createdAt: 1720000000 + i,
  messages: Array.from({ length: i === 0 ? longest :
    Math.floor(remaining / (chats - 1)) + Number(i <= remaining % (chats - 1)) }, (_, n) => ({
      id: "m-" + i + "-" + n, role: n % 2 ? "assistant" : "user",
      createdAt: 1720000000 + n, text: "Example " + n + " " + "local message ".repeat(61),
  })),
}));
const live = new Set<string>();
async function measure(cooperative: boolean) {
  let tick = performance.now();
  let gap = 0;
  let pauses = 0;
  function check() {
    const now = performance.now();
    gap = Math.max(gap, now - tick - 5);
    tick = now;
  }
  const timer = setInterval(check, 5);
  try {
    await delay(10);
    tick = performance.now();
    const start = tick;
    const rows = cooperative
      ? await restoreSessions(raw, live, () => false, async () => { pauses++; await resume(); })
      : raw.map(row => normalizeSession(row, live));
    const ms = performance.now() - start;
    check();
    assert.ok(rows);
    assert.equal(rows.length, chats);
    let count = 0;
    for (const [i, chat] of rows.entries()) {
      assert.equal(chat?.id, raw[i].id);
      assert.equal(chat?.messages.length, raw[i].messages.length);
      count += chat!.messages.length;
    }
    assert.equal(count, total);
    return { ms: Math.round(ms), maxTimerDelay: Math.round(gap), pauses };
  } finally { clearInterval(timer); }
}
async function run() {
  const samples = [];
  for (let i = 0; i < 6; i++) {
    const first = await measure(i % 2 === 1);
    const second = await measure(i % 2 === 0);
    samples.push(i % 2 ? { before: second, after: first } : { before: first, after: second });
  }
  console.log(JSON.stringify({ chats, total, longest, samples }));
}
void run();

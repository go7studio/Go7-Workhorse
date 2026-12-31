import { test } from "node:test";
import assert from "node:assert/strict";
import { HistoryIndex, type IndexReply, type IndexRequest } from "../src/lib/history-index";
import { HistorySearch, syncHistory } from "../src/lib/history-search";
import { searchChats, type ChatSearchResult } from "../src/lib/search";
import type { Session } from "../src/lib/types";

function chat(id: string, count: number): Session {
  const messages = Array.from({ length: count }, (_, i) => ({
    id: id + i, text: (i % 4 === 1 ? "FİND ΚΟΣΜΟΣ" : "find  here") + " " + i,
    createdAt: i % 17, role: "assistant", provider: i % 3 ? "grok" : "codex",
  }));
  return { id, messages, title: id, provider: "grok", model: "sample" } as Session;
}

test("indexed and reference search agree across ties, Unicode, edits, truncation and removal", async () => {
  const desk = { sessions: [chat("one", 550), chat("two", 1000), chat("three", 0)], projects: [] };
  const index = new HistoryIndex();
  const arrays = new Map<string, Session["messages"]>();
  let revision = 0;
  const check = async (needle: string, expected: number) => {
    const changed: number[] = [];
    const answer = await new Promise<IndexReply>(resolve => {
      const send = (message: IndexRequest) => {
        if (message.kind === "patch") changed.push(message.rows.length);
        index.accept(message, resolve);
      };
      send({ kind: "begin", revision: ++revision });
      const sync = syncHistory(desk, arrays, send);
      for (;;) {
        const step = sync.next();
        if (step.done) {
          send({ kind: "find", revision, needle, headers: step.value });
          break;
        }
      }
    });
    assert.ok(changed.every(n => n <= 256));
    assert.equal(changed.reduce((a, b) => a + b, 0), expected);
    assert.deepEqual(answer.hits, searchChats(desk.sessions, [], needle));
  };
  await check("find", 1550);
  await check("sample", 0);
  await check("κοσμος", 0);
  const first = desk.sessions[0];
  first.messages = [...first.messages, { ...first.messages[5], id: "extra", text: "walnut" }];
  await check("walnut", 1);
  first.messages = first.messages.slice(0, 2);
  await check("walnut", 0);
  first.messages = [first.messages[0], { ...first.messages[1], text: "nutmeg" }];
  await check("nutmeg", 1);
  desk.sessions[1].hidden = true;
  desk.sessions.pop();
  await check("find", 0);
  assert.equal(index.count(), 1);
  assert.equal(arrays.size, 1);
});

test("cancelled partial replacement cannot leave a stale prefix on a restored snapshot", () => {
  const original = chat("one", 1000);
  const changed = chat("one", 1000);
  const arrays = new Map([[original.id, original.messages]]);
  const begin = syncHistory({ sessions: [changed], projects: [] }, arrays, () => {});
  begin.next();
  assert.equal(arrays.size, 0);
  let start = -1;
  syncHistory({ sessions: [original], projects: [] }, arrays, input => {
    if (input.kind === "patch") start = input.from;
  }).next();
  assert.equal(start, 0);
  assert.throws(() => new HistoryIndex().accept({ kind: "patch", id: "none", from: 10, rows: [] }, () => {}));
});

test("late worker answers cannot replace the latest query or reopen a closed search", async () => {
  const desk = { sessions: [chat("one", 50)], projects: [] };
  const calls: string[] = [];
  let send: (revision: number) => void;
  let ended = false;
  const worker = {
    onmessage: (_event: unknown) => {},
    postMessage: (input: IndexRequest) => {
      if (input.kind === "find") {
        send = revision => worker.onmessage({ data: { revision, hits: [] } });
        if (input.needle === "second") {
          send(input.revision - 1);
          send(input.revision);
          send(input.revision);
        }
      }
    },
    terminate: () => { ended = true; },
  };
  const search = new HistorySearch(() => worker as unknown as Worker);
  search.find(desk, "first", () => calls.push("first"));
  await new Promise<void>(resolve => search.find(desk, "second", () => { calls.push("second"); resolve(); }));
  search.close();
  send!(2);
  assert.equal(ended, true);
  assert.deepEqual(calls, ["second"]);
});

test("a missing worker uses the same ranking without serializing the desk", async () => {
  const desk = { sessions: [chat("one", 815)], projects: [] };
  const search = new HistorySearch(() => { throw new Error("worker unavailable"); });
  const results = await new Promise<ChatSearchResult[]>(resolve => {
    search.find(desk, " find ", (rows, mode) => {
      assert.equal(mode, "fallback");
      resolve(rows);
    });
  });
  assert.deepEqual(results, searchChats(desk.sessions, [], "find"));
  search.close();
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { streamCustomHttp } from "../electron/custom-http";

const config = { api: "openai-completions" as const, baseUrl: "http://127.0.0.1:9", apiKey: "fixture", model: "fixture" };
const input = { messages: [{ role: "user" as const, text: "hello" }], idleTimeoutMs: 1200, progressTimeoutMs: 140 };

for (const partial of [false, true]) {
  test("transport keepalives cannot hold " + (partial ? "a partial answer" : "an empty answer") + " open", async () => {
    let ended = 0;
    let timer: ReturnType<typeof setInterval>;
    const stream = new ReadableStream<Uint8Array>({
      start(writer) {
        if (partial) writer.enqueue(Buffer.from('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n'));
        timer = setInterval(() => writer.enqueue(Buffer.from(": ping\n\ndata: {}\n\n")), 12);
      },
      cancel() { clearInterval(timer); ended++; },
    });
    let calls = 0;
    try {
      await assert.rejects(streamCustomHttp(config, input, {}, async () => { calls++; return new Response(stream); }),
        (error: Error) => error.name === "ProgressTimeoutError" && error.message.includes(partial ? "No new model output" : "No model output"));
      assert.equal(ended, 1);
      assert.equal(calls, 1);
    } finally { clearInterval(timer!); }
  });
}

test("incoming partial tool arguments count as progress even without visible text", async () => {
  const data = [
    { index: 0, id: "a", function: { name: "read", arguments: "{" } },
    { index: 0, function: { arguments: '"path":' } },
    { index: 0, function: { arguments: '"example"' } },
    { index: 0, function: { arguments: "}" } },
  ];
  let timer: ReturnType<typeof setInterval>;
  const stream = new ReadableStream<Uint8Array>({
    start(writer) {
      timer = setInterval(() => {
        const part = data.shift();
        if (part) {
          const message = { choices: [{ delta: { tool_calls: [part] } }] };
          writer.enqueue(Buffer.from("data: " + JSON.stringify(message) + "\n\n"));
        } else {
          writer.enqueue(Buffer.from("data: [DONE]\n\n"));
          clearInterval(timer);
          writer.close();
        }
      }, 70);
    },
    cancel() { clearInterval(timer); },
  });
  const result = await streamCustomHttp(config, { ...input, progressTimeoutMs: 240 }, {}, async () => new Response(stream));
  assert.equal(result.toolUses?.length, 1);
  assert.equal(result.toolUses?.[0].name, "read_file");
});

import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  CustomSessionHost,
  looksLikeUnfinishedDeskTurn,
  looksLikeWaitingOnUser,
} from "../electron/custom-host";
import { buildOpenAiBody, streamCustomHttp } from "../electron/custom-http";
import { upsertThoughtMessage } from "../src/lib/grok-events";
import { applyStreamQueues } from "../src/lib/stream-commit";
import type { Session } from "../src/lib/types";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("looksLikeUnfinishedDeskTurn avoids phantom loops on conversational closings and long replies", () => {
  assert.equal(looksLikeWaitingOnUser("Let me know if you need anything else."), true);
  assert.equal(looksLikeUnfinishedDeskTurn("Let me know if you need anything else."), false);
  assert.equal(looksLikeUnfinishedDeskTurn("I'll keep this brief and summarize the fix."), false);
  assert.equal(looksLikeUnfinishedDeskTurn("Try another question whenever you want."), false);
  assert.equal(looksLikeUnfinishedDeskTurn("One more detail: the server stays warm for 5 minutes."), false);
  assert.equal(looksLikeUnfinishedDeskTurn(`${"Summary point. ".repeat(45)}Let me know what to test.`), false);
  assert.equal(looksLikeUnfinishedDeskTurn("Let me check the server logs next."), true);
  assert.equal(looksLikeUnfinishedDeskTurn("Let me search more broadly for it."), true);
});

test("CustomSessionHost emits delta textMode, avoids repeat loops on Let me know, and separates multi-round chunks", async () => {
  let singleCalls = 0;
  const singleEvents: Array<{ type: string; text?: string; textMode?: "delta" }> = [];
  const singleHost = new CustomSessionHost(async (_config, _input, handlers) => {
    singleCalls += 1;
    handlers?.onThought?.("Check ");
    handlers?.onThought?.("the question.");
    handlers?.onChunk?.("All set. ");
    handlers?.onChunk?.("Let me know if you want another check.");
    return { text: "All set. Let me know if you want another check.", thought: "Check the question." };
  });

  const singleReply = await singleHost.prompt(
    {
      sessionId: "ds-single",
      text: "Status?",
      model: "deepseek-v4-flash-0731",
      effort: "high",
      cwd: ROOT,
      mode: "always-approve",
      sandbox: "off",
      history: [],
      config: { baseUrl: "https://spark.example/v1", apiKey: "sk-test", model: "deepseek-v4-flash-0731", api: "openai-completions" },
    },
    (event) => singleEvents.push(event),
  );
  assert.equal(singleCalls, 1);
  assert.equal(singleReply.text, "All set. Let me know if you want another check.");
  assert.ok(singleEvents.filter((e) => e.type === "chunk").every((e) => e.textMode === "delta"));
  assert.ok(singleEvents.filter((e) => e.type === "thought").every((e) => e.textMode === "delta"));

  let round = 0;
  const multiEvents: Array<{ type: string; text?: string; textMode?: "delta" }> = [];
  const multiHost = new CustomSessionHost(
    async (_config, _input, handlers) => {
      round += 1;
      if (round === 1) {
        handlers?.onChunk?.("Checking tools first.");
        return {
          text: "Checking tools first.",
          toolUses: [{ id: "t-1", name: "workhorse_list_tools", input: {} }],
        };
      }
      handlers?.onChunk?.("Tools listed cleanly.");
      return { text: "Tools listed cleanly." };
    },
  );
  const multiReply = await multiHost.prompt(
    {
      sessionId: "ds-multi",
      text: "Inspect tools",
      model: "deepseek-v4-flash-0731",
      effort: "high",
      cwd: ROOT,
      mode: "always-approve",
      sandbox: "off",
      history: [],
      config: { baseUrl: "https://spark.example/v1", apiKey: "sk-test", model: "deepseek-v4-flash-0731", api: "openai-completions" },
    },
    (event) => multiEvents.push(event),
  );
  assert.equal(round, 2);
  assert.equal(multiReply.text, "Checking tools first.\n\nTools listed cleanly.");
  assert.deepEqual(
    multiEvents.filter((e) => e.type === "chunk").map((e) => e.text),
    ["Checking tools first.", "\n\nTools listed cleanly."],
  );
});

test("applyStreamQueues and upsertThoughtMessage preserve verbatim delta tokens and spacing", () => {
  const session: Session = {
    id: "ds-stream",
    projectId: "p1",
    title: "DeepSeek stream",
    status: "running",
    provider: "custom",
    model: "deepseek-v4-flash-0731",
    effort: "high",
    mode: "always-approve",
    sandbox: "off",
    contextUsed: 0,
    messages: [{ id: "a1", role: "assistant", text: "", createdAt: 1 }],
  };

  let sessions = [session];
  const chunkTokens = ["Deep", "Se", "ek", "-", "V4", "-", "Flash", "-", "0731", " returning", " 404"];
  const thoughtTokens = ["See", " ", "e", "x", "a", "c", "t", "-", "-", "token", " ", "404"];

  for (const token of thoughtTokens) {
    const drained = applyStreamQueues({
      sessions,
      chunkQueue: {},
      chunkTextModes: {},
      thoughtQueue: { "ds-stream": token },
      thoughtTextModes: { "ds-stream": "delta" },
      assistantIdFor: () => "a1",
    });
    sessions = drained.sessions;
  }
  for (const token of chunkTokens) {
    const drained = applyStreamQueues({
      sessions,
      chunkQueue: { "ds-stream": token },
      chunkTextModes: { "ds-stream": "delta" },
      thoughtQueue: {},
      thoughtTextModes: {},
      assistantIdFor: () => "a1",
    });
    sessions = drained.sessions;
  }

  const thoughtMsg = sessions[0]?.messages.find((m) => m.kind === "thought");
  const assistantMsg = sessions[0]?.messages.find((m) => m.id === "a1");
  assert.equal(thoughtMsg?.text, "See exact--token 404");
  assert.equal(assistantMsg?.text, "DeepSeek-V4-Flash-0731 returning 404");

  const emptyDirect = upsertThoughtMessage([], "   ", 100, "delta");
  assert.equal(emptyDirect.length, 0);
});

test("buildOpenAiBody configures local DeepSeek-V4 sampling and chat_template_kwargs without altering official DeepSeek", () => {
  const thinkingOn = buildOpenAiBody({
    model: "deepseek-v4-flash-0731",
    baseUrl: "https://spark.example/v1",
    effort: "high",
    messages: [],
  }) as Record<string, any>;
  assert.deepEqual(thinkingOn.thinking, { type: "enabled" });
  assert.equal(thinkingOn.reasoning_effort, "max");
  assert.equal(thinkingOn.temperature, 0.8);
  assert.equal(thinkingOn.top_p, 0.95);
  assert.equal(thinkingOn.min_p, 0.05);
  assert.equal(thinkingOn.presence_penalty, 0.15);
  assert.deepEqual(thinkingOn.chat_template_kwargs, { enable_thinking: true });

  const thinkingOff = buildOpenAiBody({
    model: "deepseek-v4-flash-0731",
    baseUrl: "https://spark.example/v1",
    effort: "off",
    messages: [],
  }) as Record<string, any>;
  assert.deepEqual(thinkingOff.thinking, { type: "disabled" });
  assert.equal(thinkingOff.temperature, 0.6);
  assert.deepEqual(thinkingOff.chat_template_kwargs, { enable_thinking: false });

  const official = buildOpenAiBody({
    model: "deepseek-v4-pro",
    baseUrl: "https://api.deepseek.com",
    effort: "high",
    messages: [],
  }) as Record<string, any>;
  assert.deepEqual(official.thinking, { type: "enabled" });
  assert.equal(official.chat_template_kwargs, undefined);
  assert.equal(official.min_p, undefined);
});

test("streamCustomHttp holds partial <think / </think / <｜DSML｜ tags split across SSE chunks", async () => {
  const chunks: string[] = [];
  const thoughts: string[] = [];
  const res = await streamCustomHttp(
    { baseUrl: "https://spark.example/v1", apiKey: "sk-test", model: "deepseek-v4-flash-0731", api: "openai-completions" },
    { messages: [{ role: "user", text: "Hi" }] },
    {
      onChunk: (chunk) => chunks.push(chunk),
      onThought: (thought) => thoughts.push(thought),
    },
    async () =>
      new Response(
        [
          'data: {"choices":[{"delta":{"content":"<thi"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"nk>plan "}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"step</thin"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"k>DeepSeek-V4"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"-Flash"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"<｜DSML"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"｜function_calls><｜DSML｜invoke name=\\"x\\"/></｜DSML｜function_calls>"}}]}\n\n',
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
          "data: [DONE]\n\n",
        ].join(""),
        { status: 200, headers: { "content-type": "text/event-stream" } },
      ),
  );

  assert.equal(thoughts.join(""), "plan step");
  assert.equal(chunks.join(""), "DeepSeek-V4-Flash");
  assert.equal(res.text, "DeepSeek-V4-Flash");
  assert.ok(!chunks.some((c) => /<thi|<\/thin|DSML/i.test(c)));
});

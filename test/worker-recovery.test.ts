import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  CustomSessionHost,
  TOKEN_LIMIT_TOOL_NUDGE,
  isContextLengthError,
  isMalformedToolCallError,
  isStreamIdleTimeoutError,
} from "../electron/custom-host";
import {
  CUSTOM_LOCAL_STREAM_IDLE_TIMEOUT_MS,
  CUSTOM_STREAM_IDLE_TIMEOUT_MS,
  MAX_INLINE_ATTACHMENT_CHARS,
  buildAnthropicBody,
  buildOpenAiBody,
  defaultStreamIdleTimeoutMs,
} from "../electron/custom-http";
import { findBots } from "../src/lib/bot-search";
import { customHistoryCharCap, customPromptHistorySlice, customReplaySlice } from "../src/lib/custom-history";
import { normalizeSettings } from "../src/lib/settings";
import { filterCandidatesBySpawnAllowlist } from "../src/lib/spawn-allowlist";
import { filterLocalHostModelConflicts, isRetryableWorkerError } from "../src/lib/subagents";
import { vendorFailedMessage } from "../src/lib/vendor-bridge";
import type { ChatImage, ChatMessage, CustomBot, Settings } from "../src/lib/types";

const SPARK_CONFIG = {
  baseUrl: "https://go7-dgx-spark.taila81b51.ts.net/v1",
  apiKey: "sk-test",
  model: "qwen4-35b-a3b",
  api: "openai-completions" as const,
};

function sparkPrompt(sessionId: string, text: string) {
  return {
    sessionId,
    text,
    model: "qwen4-35b-a3b",
    effort: "high" as const,
    cwd: os.tmpdir(),
    mode: "always-approve" as const,
    sandbox: "off" as const,
    config: SPARK_CONFIG,
  };
}

test("defaultStreamIdleTimeoutMs gives local/Spark hosts 5m while keeping remote hosts and Grok Bot at 120s", () => {
  assert.equal(defaultStreamIdleTimeoutMs("https://go7-dgx-spark.taila81b51.ts.net/v1"), CUSTOM_LOCAL_STREAM_IDLE_TIMEOUT_MS);
  assert.equal(defaultStreamIdleTimeoutMs("http://127.0.0.1:11434/v1"), CUSTOM_LOCAL_STREAM_IDLE_TIMEOUT_MS);
  assert.equal(defaultStreamIdleTimeoutMs("http://100.68.2.120:8795/v1"), CUSTOM_LOCAL_STREAM_IDLE_TIMEOUT_MS);
  assert.equal(defaultStreamIdleTimeoutMs("http://127.0.0.1:8787/v1"), CUSTOM_STREAM_IDLE_TIMEOUT_MS);
  assert.equal(defaultStreamIdleTimeoutMs("https://api.minimax.io/v1"), CUSTOM_STREAM_IDLE_TIMEOUT_MS);
});

test("error classifiers distinguish transient Spark/runtime faults from non-retryable quota/auth/cancel errors", () => {
  assert.equal(isMalformedToolCallError(new Error("Malformed Qwen4 tool call: text outside a parameter")), true);
  assert.equal(isMalformedToolCallError(new Error("404 model_not_found")), false);

  const timeout = new Error("Custom model stream timed out after 120s with no data.");
  timeout.name = "TimeoutError";
  assert.equal(isStreamIdleTimeoutError(timeout), true);
  assert.equal(isStreamIdleTimeoutError(new Error("Custom model stream timed out after 300s with no data.")), true);
  assert.equal(isStreamIdleTimeoutError(new Error("HTTP 401 unauthorized")), false);

  assert.equal(isRetryableWorkerError(new Error("Custom model stream timed out after 120s with no data.")), true);
  assert.equal(isRetryableWorkerError(new Error("Malformed Qwen4 tool call: text outside a parameter")), true);
  assert.equal(isRetryableWorkerError(new Error("Custom model HTTP 503: upstream_unavailable")), true);
  assert.equal(isRetryableWorkerError(new Error("Custom model socket ended early (ECONNRESET)")), true);

  assert.equal(isRetryableWorkerError(new Error("Upgrade your plan to continue")), false);
  assert.equal(isRetryableWorkerError(new Error("Authentication required")), false);
  assert.equal(isRetryableWorkerError(new Error("Custom model HTTP 404: model_not_found")), false);
  assert.equal(isRetryableWorkerError(new Error("Worker run cancelled")), false);
  assert.equal(isRetryableWorkerError(new Error("Worker budget exceeded")), false);
});

test("CustomSessionHost recovers automatically from Malformed Qwen4 tool call in-turn and stops at retry cap", async () => {
  let calls = 0;
  const thoughts: string[] = [];
  const host = new CustomSessionHost(
    async (_config, input, handlers) => {
      calls += 1;
      if (calls === 1) {
        handlers?.onThought?.("Drafting file edit");
        throw new Error("Malformed Qwen4 tool call: text outside a parameter");
      }
      const repair = input.messages.at(-1)?.text ?? "";
      assert.match(repair, /failed host parsing/i);
      assert.match(repair, /text outside a parameter/i);
      return { text: "Recovered cleanly." };
    },
    { executeTool: async (use) => ({ id: use.id, name: use.name, content: "ok" }) },
  );

  const result = await host.prompt(sparkPrompt("qwen4-malformed-recover", "fix the maze"), (event) => {
    if (event.type === "thought") thoughts.push(event.text);
  });
  assert.equal(calls, 2);
  assert.equal(result.text, "Recovered cleanly.");
  assert.ok(thoughts.some((item) => /Recovering from malformed tool call/i.test(item)));

  let persistentCalls = 0;
  const failingHost = new CustomSessionHost(
    async () => {
      persistentCalls += 1;
      throw new Error("Malformed Qwen4 tool call: text outside a parameter");
    },
    { executeTool: async (use) => ({ id: use.id, name: use.name, content: "ok" }) },
  );
  await assert.rejects(
    () => failingHost.prompt(sparkPrompt("qwen4-malformed-fail", "fix the maze"), () => {}),
    /Malformed Qwen4 tool call/,
  );
  // 1 initial attempt + 2 retries = 3 total model calls.
  assert.equal(persistentCalls, 3);
});

test("CustomSessionHost recovers once from stream idle timeout and never retries user abort", async () => {
  let calls = 0;
  const host = new CustomSessionHost(
    async (_config, input) => {
      calls += 1;
      if (calls === 1) {
        const err = new Error("Custom model stream timed out after 120s with no data.");
        err.name = "TimeoutError";
        throw err;
      }
      const repair = input.messages.at(-1)?.text ?? "";
      assert.match(repair, /stream timed out/i);
      assert.match(repair, /smaller write_file\/edit_file steps/i);
      return { text: "Finished after splitting edits." };
    },
    { executeTool: async (use) => ({ id: use.id, name: use.name, content: "ok" }) },
  );

  const ok = await host.prompt(sparkPrompt("timeout-recover", "rebuild game"), () => {});
  assert.equal(calls, 2);
  assert.equal(ok.text, "Finished after splitting edits.");

  let abortCalls = 0;
  const abortHost = new CustomSessionHost(
    async (_config, input) => {
      abortCalls += 1;
      const err = new Error("Malformed Qwen4 tool call: text outside a parameter");
      if (input.signal) {
        setTimeout(() => abortHost.cancel("abort-case"), 0);
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
      throw err;
    },
    { executeTool: async (use) => ({ id: use.id, name: use.name, content: "ok" }) },
  );
  const abortedResult = await abortHost.prompt(sparkPrompt("abort-case", "stop"), () => {});
  assert.equal(abortedResult.stopReason, "cancelled");
  assert.equal(abortCalls, 1);
});

test("buildOpenAiBody omits max_tokens on local and generic OpenAI endpoints while keeping official DeepSeek and explicit overrides", () => {
  for (const request of [
    { model: "qwen4-35b-a3b", effort: "high", baseUrl: SPARK_CONFIG.baseUrl, messages: [] },
    { model: "qwen4-35b-a3b", effort: "off", baseUrl: SPARK_CONFIG.baseUrl, messages: [] },
    { model: "qwen3.8-27b", effort: "high", baseUrl: SPARK_CONFIG.baseUrl, messages: [] },
    { model: "deepseek-v4-flash-0731", effort: "high", baseUrl: SPARK_CONFIG.baseUrl, messages: [] },
    { model: "openai/gpt-oss-120b", effort: "high", baseUrl: "https://openrouter.ai/api/v1", messages: [] },
  ]) {
    const body = buildOpenAiBody(request);
    assert.equal("max_tokens" in body, false);
    assert.equal(body.max_tokens, undefined);
  }
  assert.equal(
    buildOpenAiBody({ model: "deepseek-v4-pro", effort: "high", baseUrl: "https://api.deepseek.com", messages: [] }).max_tokens,
    8_192,
  );
  assert.equal(
    buildOpenAiBody({ model: "qwen4-35b-a3b", effort: "high", maxTokens: 12_345, baseUrl: SPARK_CONFIG.baseUrl, messages: [] }).max_tokens,
    12_345,
  );
});

test("CustomSessionHost explicitly nudges smaller writes when finish_reason=length truncates a buffered tool call", async () => {
  let calls = 0;
  const host = new CustomSessionHost(
    async (_config, input) => {
      calls += 1;
      if (calls === 1) {
        return {
          text: "",
          thought: "Writing entire Street Brawl HTML in one call...",
          stopReason: "length",
          toolUses: [],
        };
      }
      assert.equal(input.messages.at(-1)?.text, TOKEN_LIMIT_TOOL_NUDGE);
      assert.match(input.messages.at(-2)?.text ?? "", /truncated at max_tokens/);
      return { text: "Split into write_file + edit_file steps and verified." };
    },
    { executeTool: async (use) => ({ id: use.id, name: use.name, content: "ok" }) },
  );

  const result = await host.prompt(sparkPrompt("length-tool-truncation", "build street brawl"), () => {});
  assert.equal(calls, 2);
  assert.equal(result.text, "Split into write_file + edit_file steps and verified.");
});

test("buildOpenAiBody and buildAnthropicBody never duplicate text attachments and bound multi-file folder payloads", () => {
  const smallText = "export const hello = 'world';";
  const singleFile: ChatImage = {
    id: "att-1",
    name: "hello.ts",
    mimeType: "text/plain",
    kind: "file",
    data: "",
    text: smallText,
    sourcePath: "/tmp/attachments/hello.ts",
  };

  const openAiSingle = buildOpenAiBody({
    model: "qwen4-35b-a3b",
    baseUrl: SPARK_CONFIG.baseUrl,
    messages: [{ role: "user", text: "Review", images: [singleFile] }],
  }) as { messages: Array<{ content: unknown }> };
  const openAiSerialized = JSON.stringify(openAiSingle.messages);
  assert.equal(openAiSerialized.split(smallText).length - 1, 1, "OpenAI body must emit text attachment once");

  const anthropicSingle = buildAnthropicBody({
    model: "MiniMax-M3",
    messages: [{ role: "user", text: "Review", images: [singleFile] }],
  }) as { messages: Array<{ content: unknown }> };
  const anthropicSerialized = JSON.stringify(anthropicSingle.messages);
  assert.equal(anthropicSerialized.split(smallText).length - 1, 1, "Anthropic body must emit text attachment once");

  // Simulate dropping prism-breaker: 22 small files (~4.7 KB each) + one 92 KB engine.ts (~195 KB total).
  const folderFiles: ChatImage[] = [
    ...Array.from({ length: 22 }, (_, i) => ({
      id: `pf-${i}`,
      name: `src/part-${i}.ts`,
      mimeType: "text/plain",
      kind: "file" as const,
      data: "",
      text: `// part ${i}\n` + "a".repeat(4_700),
      sourcePath: `/tmp/attachments/prism-breaker/src/part-${i}.ts`,
    })),
    {
      id: "pf-engine",
      name: "src/game/engine.ts",
      mimeType: "text/plain",
      kind: "file" as const,
      data: "",
      text: "// large engine\n" + "e".repeat(92_300),
      sourcePath: "/tmp/attachments/prism-breaker/src/game/engine.ts",
    },
  ];

  const boundedOpenAi = buildOpenAiBody({
    model: "qwen4-35b-a3b",
    baseUrl: SPARK_CONFIG.baseUrl,
    messages: [{ role: "user", text: "Analyze prism-breaker", images: folderFiles }],
  }) as { messages: Array<{ content: Array<{ type: string; text?: string }> }> };
  const userParts = boundedOpenAi.messages.at(-1)!.content;
  const totalPayloadChars = userParts.reduce((sum, part) => sum + (part.text?.length ?? 0), 0);
  assert.ok(
    totalPayloadChars < MAX_INLINE_ATTACHMENT_CHARS + 8_000,
    `bounded OpenAI attachment payload should stay compact, got ${totalPayloadChars} chars`,
  );
  const enginePart = userParts.find((part) => part.text?.includes("src/game/engine.ts"))?.text ?? "";
  assert.match(enginePart, /^Linked file `src\/game\/engine\.ts` at `\/tmp\/attachments\/prism-breaker\/src\/game\/engine\.ts`/);
});

test("customReplaySlice reserves headroom for preface, tools, and the live turn", () => {
  const longHistory: ChatMessage[] = Array.from({ length: 40 }, (_, i) => [
    { id: `u-${i}`, role: "user" as const, text: `q${i}: ` + "x".repeat(20_000), createdAt: i * 2 + 1 },
    { id: `a-${i}`, role: "assistant" as const, text: `a${i}: ` + "y".repeat(20_000), createdAt: i * 2 + 2 },
  ]).flat();

  const rawCap = customHistoryCharCap(262_144);
  const unreserved = customReplaySlice(longHistory, 262_144);
  const reserved = customReplaySlice(longHistory, 262_144, { reserveChars: 120_000 });
  const totalChars = (rows: Array<{ text: string }>) => rows.reduce((sum, row) => sum + row.text.length, 0);

  assert.ok(totalChars(unreserved) <= rawCap);
  assert.ok(
    totalChars(reserved) <= Math.floor(rawCap * 0.75) - 120_000,
    "reserved replay slice must leave headroom below 0.75x base cap minus reserveChars",
  );
  assert.ok(totalChars(reserved) < totalChars(unreserved));
});

test("CustomSessionHost automatically recovers from HTTP 400 context-length errors by offloading files and trimming history", async () => {
  assert.equal(
    isContextLengthError(
      new Error(
        `Custom model HTTP 400 — {"object":"error","message":"The input (299272 tokens) is longer than the model's context length (262144 tokens).","type":"BadRequestError","param":null,"code":400}`,
      ),
    ),
    true,
  );
  assert.equal(isContextLengthError(new Error("Custom model HTTP 401 unauthorized")), false);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wh-ctx-recover-"));
  const enginePath = path.join(tempDir, "engine.ts");
  fs.writeFileSync(enginePath, "export const big = true;\n", "utf8");
  try {
    let calls = 0;
    const host = new CustomSessionHost(
      async (_config, input) => {
        calls += 1;
        if (calls === 1) {
          throw new Error(
            `Custom model HTTP 400 — {"object":"error","message":"The input (299272 tokens) is longer than the model's context length (262144 tokens).","type":"BadRequestError","param":null,"code":400}`,
          );
        }
        assert.ok(input.messages.length < 5, "older history turns should be trimmed after context overflow");
        assert.equal(input.messages.at(-1)?.images?.[0]?.text, undefined, "file bytes should be offloaded to disk path");
        assert.equal(input.messages.at(-1)?.images?.[0]?.sourcePath, enginePath);
        return { text: `Recovered and read ${enginePath} in slices.` };
      },
      { executeTool: async (use) => ({ id: use.id, name: use.name, content: "ok" }) },
    );

    const result = await host.prompt(
      {
        ...sparkPrompt("ctx-overflow-recovery", "fold in prism-breaker"),
        history: [
          { role: "user", text: "turn 1" },
          { role: "assistant", text: "reply 1" },
          { role: "user", text: "turn 2" },
          { role: "assistant", text: "reply 2" },
        ],
        images: [
          {
            id: "eng-1",
            name: "engine.ts",
            mimeType: "text/plain",
            kind: "file",
            data: "",
            text: "export const big = true;\n",
            sourcePath: enginePath,
          },
        ],
      },
      () => {},
    );

    assert.equal(calls, 2);
    assert.equal(result.text, `Recovered and read ${enginePath} in slices.`);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("customPromptHistorySlice offloads historical file text onto disk paths, respects reserveChars, and starts on user", () => {
  const fileAttachment: ChatImage = {
    id: "hist-file-1",
    name: "engine.ts",
    mimeType: "text/plain",
    kind: "file",
    data: "",
    text: "x".repeat(90_000),
    sourcePath: "/tmp/attachments/prism-breaker/src/game/engine.ts",
  };
  const inlineOnlyFile: ChatImage = {
    id: "hist-file-2",
    name: "notes.txt",
    mimeType: "text/plain",
    kind: "file",
    data: "",
    text: "n".repeat(12_000),
  };
  const imageAttachment: ChatImage = {
    id: "hist-img-1",
    name: "screen.png",
    mimeType: "image/png",
    kind: "image",
    data: "iVBORw0KGgo=",
  };

  const messages: ChatMessage[] = [
    { id: "m0", role: "assistant", text: "stray leading assistant reply", createdAt: 1 },
    { id: "m1", role: "user", text: "old folder drop", images: [fileAttachment, inlineOnlyFile], createdAt: 2 },
    { id: "m2", role: "assistant", text: "a1: " + "y".repeat(25_000), createdAt: 3 },
    { id: "m3", role: "user", text: "recent turn with shot", images: [imageAttachment], createdAt: 4 },
    { id: "m4", role: "assistant", text: "recent answer", createdAt: 5 },
    { id: "m5", role: "user", text: "continue", createdAt: 6 },
  ];

  const sliced = customPromptHistorySlice(messages, 16_000, { reserveChars: 15_000 });
  assert.ok(sliced.length >= 2);
  assert.equal(sliced[0]?.role, "user", "sliced history must start on user");
  assert.equal(sliced.at(-1)?.text, "recent answer");

  const fullSlice = customPromptHistorySlice(messages, 262_144);
  const droppedRow = fullSlice.find((item) => item.text === "old folder drop");
  assert.ok(droppedRow, "earlier user turn should remain when window fits");
  assert.equal(droppedRow?.images?.[0]?.text, undefined, "historical file with sourcePath must offload bytes");
  assert.equal(
    droppedRow?.images?.[0]?.sourcePath,
    "/tmp/attachments/prism-breaker/src/game/engine.ts",
    "sourcePath must be preserved",
  );
  assert.ok(
    (droppedRow?.images?.[1]?.text?.length ?? 0) < 4_200,
    "historical in-memory file without sourcePath must be truncated",
  );
  const shotRow = fullSlice.find((item) => item.text === "recent turn with shot");
  assert.equal(shotRow?.images?.[0]?.data, "iVBORw0KGgo=", "image attachments must remain intact");
});

test("join-turn failures use vendorFailedMessage instead of masking every error as a rate limit, and /compact auto-loads sidecar", () => {
  const storePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "lib", "store.tsx");
  const storeSource = fs.readFileSync(storePath, "utf8");

  assert.doesNotMatch(
    storeSource,
    /joinTurn\s*\?\s*vendorRateLimitNotice\(session\.provider\)/,
    "join turns must not blindly mislabel HTTP 400 or other errors as rate limits",
  );
  assert.match(
    vendorFailedMessage("custom", 'Custom model HTTP 400 — {"object":"error","message":"The input (433284 tokens) is longer than the model\'s context length"}'),
    /Custom agent failed: Custom model HTTP 400/,
  );
  assert.equal(
    vendorFailedMessage("custom", "Custom model HTTP 429: rate limited"),
    "Custom hit a request rate limit — too many calls at once, not the weekly leftover.",
  );

  const compactIdx = storeSource.indexOf('if (match?.run === "compact")');
  const guardIdx = storeSource.indexOf("if (transcriptStillOnDisk(session))", compactIdx);
  const loadIdx = storeSource.indexOf(".loadTranscript(session.id)", guardIdx);
  const fallbackIdx = storeSource.indexOf("createPortableCheckpoint(session.messages", compactIdx);
  assert.ok(compactIdx > 0 && guardIdx > compactIdx && loadIdx > guardIdx && loadIdx < fallbackIdx);
});

test("pre-turn botKnowledgeSnapshot narrows candidates for local host conflicts, allowlists, and user-locked models", () => {
  const storePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "lib", "store.tsx");
  const storeSource = fs.readFileSync(storePath, "utf8");
  const preTurnStart = storeSource.indexOf("const allowlist = spawnAllowlistForCaller(stateRef.current.sessions, liveSession.id);");
  const preTurnEnd = storeSource.indexOf("botKnowledgeSnapshot({", preTurnStart);
  assert.ok(preTurnStart > 0 && preTurnEnd > preTurnStart);
  const preTurnSlice = storeSource.slice(preTurnStart, preTurnEnd);
  assert.match(preTurnSlice, /filterLocalHostModelConflicts\(/);
  assert.match(preTurnSlice, /filterCandidatesBySpawnAllowlist\(/);
  assert.match(preTurnSlice, /userLockedSpawnModel\(/);
  assert.match(preTurnSlice, /candidatesNamedBy\(/);
  assert.match(storeSource.slice(preTurnEnd, preTurnEnd + 450), /candidates: preTurnCandidates/);

  const spark: CustomBot = {
    id: "bot_073z7u6n2d3j",
    name: "DGX Spark",
    color: "#0071e3",
    baseUrl: "https://go7-dgx-spark.taila81b51.ts.net/v1",
    model: "qwen4-35b-a3b",
    models: ["qwen4-35b-a3b", "qwen3.8-27b", "bloom-v40-continue", "deepseek-v4-flash-0731"],
    apiKey: "sk-test",
    api: "openai-completions",
    contextWindow: 262_144,
    createdAt: 1,
    routingProfile: { intelligence: 1, speed: 2, cost: 1, local: true },
  };
  const settings = normalizeSettings({
    customBots: [spark],
    routing: { enabled: true, auto: true, allowLocal: true },
  }) as Settings;
  const parentSession = {
    id: "sess_parent",
    provider: "custom" as const,
    model: "qwen4-35b-a3b",
    customBotId: spark.id,
    status: "running" as const,
    spawnAllowlist: [`bot:${spark.id}`],
  };
  const result = findBots(
    { task: "fix fullscreen UI", squad: 1 },
    {
      settings,
      statuses: [],
      plans: {},
      sessions: [parentSession],
      narrow: (rows) =>
        filterLocalHostModelConflicts(
          filterCandidatesBySpawnAllowlist(rows, [`bot:${spark.id}`]),
          settings.customBots,
          [parentSession],
          parentSession,
        ),
    },
  );
  assert.equal(result.squad.length, 1);
  assert.equal(result.squad[0]?.model, "qwen4-35b-a3b");
});

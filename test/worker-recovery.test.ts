import assert from "node:assert/strict";
import os from "node:os";
import { test } from "node:test";
import {
  CustomSessionHost,
  TOKEN_LIMIT_TOOL_NUDGE,
  isMalformedToolCallError,
  isStreamIdleTimeoutError,
} from "../electron/custom-host";
import {
  CUSTOM_LOCAL_STREAM_IDLE_TIMEOUT_MS,
  CUSTOM_STREAM_IDLE_TIMEOUT_MS,
  buildOpenAiBody,
  defaultStreamIdleTimeoutMs,
} from "../electron/custom-http";
import { isRetryableWorkerError } from "../src/lib/subagents";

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

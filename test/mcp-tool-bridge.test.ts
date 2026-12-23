import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { buildAnthropicBody, buildOpenAiBody } from "../electron/custom-http";
import { CustomSessionHost, MCP_ARGUMENTS_PREVIEW_CHARS, mcpArgumentsPreview } from "../electron/custom-host";
import { MCP_HANDSHAKE_TIMEOUT_MS, MCP_TOOL_CALL_TIMEOUT_MS, MCP_TOOL_NAME_MAX, McpToolBridge, mcpExposedToolName, mcpNeedsWindowsShell, mcpSpawnEnvironment, mcpToolDefinition, probeMcpServer } from "../electron/mcp-tool-bridge";
import { mergeMcpServers } from "../electron/grok-launch";
import { mcpRuntimeChoices, mcpServersForSession, mcpToolAllowed } from "../src/lib/mcp-servers";
import { normalizeMcpServers, normalizeSettings } from "../src/lib/settings";
import { PROVIDERS } from "../src/lib/providers";
import type { McpServerConfig } from "../src/lib/types";

const FAKE_MCP = String.raw`
const readline = require("node:readline");
const lines = readline.createInterface({ input: process.stdin });
lines.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  if (message.method === "initialize") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "fake", version: "1" } } }) + "\n");
    return;
  }
  if (message.method === "tools/list") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { tools: [
      { name: "search_graph", description: "Search", inputSchema: { type: "object", properties: {} } },
      { name: "delete_graph", description: "Delete", inputSchema: { type: "object", properties: {} } }
    ] } }) + "\n");
    return;
  }
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: "ok" }] } }) + "\n");
});
`;

test("MCP tools receive collision-resistant provider names and retain JSON schema", () => {
  assert.equal(mcpExposedToolName("Git Hub", "issue-create"), "mcp__Git_Hub__issue_create");
  const tool = mcpToolDefinition("GitHub", {
    name: "create_issue",
    description: "Create an issue",
    inputSchema: { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
  });
  assert.equal(tool.name, "mcp__GitHub__create_issue");
  assert.deepEqual(tool.input_schema.required, ["title"]);
});

test("custom Anthropic and OpenAI Chat Completions requests expose translated MCP tools", () => {
  const extra = [{ name: "mcp__git__status", description: "Git status", input_schema: { type: "object", properties: {} } }];
  const anthropic = buildAnthropicBody({ model: "MiniMax-M3", messages: [{ role: "user", text: "status" }], tools: extra });
  assert.ok((anthropic.tools as { name: string }[]).some((tool) => tool.name === extra[0]?.name));
  const openai = buildOpenAiBody({ model: "local-model", messages: [{ role: "user", text: "status" }], tools: extra });
  assert.ok((openai.tools as { function: { name: string } }[]).some((tool) => tool.function.name === extra[0]?.name));
  assert.deepEqual(openai.stream_options, { include_usage: true });
  assert.equal(anthropic.stream_options, undefined);
});

test("saved MCP servers normalize scopes without widening explicit empty allowlists", () => {
  const [legacy, scoped] = normalizeMcpServers([
    { name: "legacy", command: "legacy-mcp", args: [] },
    {
      name: "graph",
      command: "graph-mcp",
      args: [],
      enabled: false,
      runtimeIds: ["custom:spark", "custom:spark", "not-a-runtime"],
      includeTools: ["search_graph", "search_graph", ""],
    },
    { name: "none", command: "none-mcp", args: [], runtimeIds: [], includeTools: [] },
  ]);
  assert.equal(legacy?.runtimeIds, undefined);
  assert.equal(legacy?.includeTools, undefined);
  assert.deepEqual(scoped?.runtimeIds, ["custom:spark"]);
  assert.deepEqual(scoped?.includeTools, ["search_graph"]);
  const none = normalizeMcpServers([{ name: "none", command: "none-mcp", args: [], runtimeIds: [], includeTools: [] }])[0];
  assert.deepEqual(none?.runtimeIds, []);
  assert.deepEqual(none?.includeTools, []);
});

test("MCP runtime policy preserves legacy access and isolates a selected local bot", () => {
  const servers: McpServerConfig[] = [
    { name: "legacy", command: "legacy-mcp", args: [] },
    { name: "spark", command: "graph-mcp", args: [], runtimeIds: ["custom:spark"] },
    { name: "off", command: "off-mcp", args: [], enabled: false },
  ];
  assert.deepEqual(mcpServersForSession(servers, { provider: "custom", customBotId: "spark" }).map((server) => server.name), ["legacy", "spark"]);
  assert.deepEqual(mcpServersForSession(servers, { provider: "custom", customBotId: "other" }).map((server) => server.name), ["legacy"]);
  assert.deepEqual(mcpServersForSession(servers, { provider: "codex" }).map((server) => server.name), ["legacy"]);
});

test("a Gemini-only MCP scope survives settings save and reload without widening access", () => {
  const selected = mcpRuntimeChoices().find(runtime => runtime.label === "Gemini");
  assert.ok(selected, "the per-runtime editor offers Gemini");
  const saved = normalizeSettings({ mcpServers: [
    { name: "gemini-tools", command: "fixture-mcp", args: [], runtimeIds: [selected.id] },
  ] });
  const reloaded = normalizeSettings(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(reloaded.mcpServers[0]?.runtimeIds, ["gemini"]);
  assert.deepEqual(mcpServersForSession(reloaded.mcpServers, { provider: "gemini" }).map(server => server.name), ["gemini-tools"]);
  for (const provider of PROVIDERS.filter(provider => provider.id !== "gemini")) {
    assert.deepEqual(mcpServersForSession(reloaded.mcpServers, { provider: provider.id }), [], provider.id);
  }
});

test("the MCP editor offers every stock runtime and keeps custom HTTP and individual bot scopes", () => {
  const choices = mcpRuntimeChoices([{ id: "spark", name: "Spark" }, { id: "unnamed", name: "  " }]);
  assert.deepEqual(choices.map(runtime => runtime.id), [...PROVIDERS.map(provider => provider.id), "custom:spark", "custom:unnamed"]);
  assert.equal(choices.find(runtime => runtime.id === "custom")?.label, "Custom HTTP");
  assert.equal(choices.find(runtime => runtime.id === "custom:spark")?.label, "Spark");
  assert.equal(choices.find(runtime => runtime.id === "custom:unnamed")?.label, "Untitled bot");
});

test("every stock runtime keeps its MCP scope through JSON persistence", () => {
  for (const provider of PROVIDERS) {
    const saved = normalizeMcpServers([{ name: "tools", command: "fixture-mcp", args: [], runtimeIds: [provider.id] }]);
    const reloaded = normalizeMcpServers(JSON.parse(JSON.stringify(saved)));
    assert.deepEqual(reloaded[0]?.runtimeIds, [provider.id]);
    assert.equal(mcpServersForSession(reloaded, { provider: provider.id }).length, 1, provider.id);
  }
});

test("restricted MCP servers fail closed for ACP vendors that cannot enforce tool subsets", () => {
  const restricted: McpServerConfig = {
    name: "memory",
    command: "memory-mcp",
    args: [],
    runtimeIds: ["grok", "custom:spark"],
    includeTools: ["search_graph"],
  };
  assert.deepEqual(mcpServersForSession([restricted], { provider: "grok" }), []);
  assert.deepEqual(mcpServersForSession([{ ...restricted, runtimeIds: ["gemini"] }], { provider: "gemini" }), []);
  assert.deepEqual(mcpServersForSession([restricted], { provider: "custom", customBotId: "spark" }), [restricted]);
  assert.deepEqual(mergeMcpServers([restricted], null), []);
  assert.deepEqual(mergeMcpServers([{ ...restricted, includeTools: undefined, enabled: false }], null), []);
  assert.deepEqual(mergeMcpServers([{ ...restricted, includeTools: undefined }], null).map((server) => server.name), ["memory"]);
});

test("Windows command shims use cmd while native MCP executables stay direct", () => {
  const env = { Path: "C:\\Tools", PATHEXT: ".COM;.EXE;.BAT;.CMD" };
  assert.equal(mcpNeedsWindowsShell("npx", env, "win32", (file) => file.toLowerCase() === "c:\\tools\\npx.cmd"), true);
  assert.equal(mcpNeedsWindowsShell("server.exe", env, "win32", () => true), false);
  assert.equal(mcpNeedsWindowsShell("npx.cmd", env, "win32", () => true), true);
  assert.equal(mcpNeedsWindowsShell("npx", env, "darwin", () => true), false);
});

test("MCP tool policy treats missing as legacy-all and explicit empty as none", () => {
  assert.equal(mcpToolAllowed({ name: "all", command: "mcp", args: [] }, "search_graph"), true);
  assert.equal(mcpToolAllowed({ name: "none", command: "mcp", args: [], includeTools: [] }, "search_graph"), false);
  assert.equal(mcpToolAllowed({ name: "one", command: "mcp", args: [], includeTools: ["search_graph"] }, "search_graph"), true);
  assert.equal(mcpToolAllowed({ name: "one", command: "mcp", args: [], includeTools: ["search_graph"] }, "delete_graph"), false);
});

test("custom MCP bridge exposes only allowlisted tools", async () => {
  const bridge = new McpToolBridge([{
    name: "memory",
    command: process.execPath,
    args: ["-e", FAKE_MCP],
    includeTools: ["search_graph"],
  }]);
  try {
    const tools = await bridge.tools();
    assert.deepEqual(tools.map((tool) => tool.name), ["mcp__memory__search_graph"]);
    assert.equal(bridge.has("mcp__memory__search_graph"), true);
    assert.equal(bridge.has("mcp__memory__delete_graph"), false);
  } finally {
    bridge.dispose();
  }
});

test("MCP probe lists tools and does not echo environment values", async () => {
  const listed = await probeMcpServer({ name: "memory", command: process.execPath, args: ["-e", FAKE_MCP] });
  assert.equal(listed.ok, true);
  assert.deepEqual(listed.tools, ["delete_graph", "search_graph"]);

  const secret = "mcp-secret-value";
  const failing = await probeMcpServer({
    name: "secret",
    command: process.execPath,
    args: ["-e", "const rl=require('node:readline').createInterface({input:process.stdin}); rl.on('line', line => { const m=JSON.parse(line); if(m.id!==undefined) process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,error:{message:process.env.PROBE_SECRET}})+'\\n'); });"],
    env: { PROBE_SECRET: secret },
  });
  assert.equal(failing.ok, false);
  assert.equal(failing.message.includes(secret), false);
  assert.equal(failing.message.includes("<redacted>"), true);
});

test("MCP subprocesses receive a minimal ambient environment and only explicit secrets", () => {
  const env = mcpSpawnEnvironment(
    { env: { EXPLICIT_TOKEN: "allowed" } },
    {
      PATH: "/tools",
      HOME: "/home/test",
      LANG: "en_US.UTF-8",
      LC_MESSAGES: "en_US.UTF-8",
      WORKHORSE_BRIDGE_TOKEN: "desk-secret",
      AWS_SECRET_ACCESS_KEY: "cloud-secret",
    },
  );
  assert.equal(env.PATH, "/tools");
  assert.equal(env.HOME, "/home/test");
  assert.equal(env.LC_MESSAGES, "en_US.UTF-8");
  assert.equal(env.EXPLICIT_TOKEN, "allowed");
  assert.equal(env.WORKHORSE_BRIDGE_TOKEN, undefined);
  assert.equal(env.AWS_SECRET_ACCESS_KEY, undefined);
});

test("custom model host completes an allowlisted MCP tool round end to end", async () => {
  let round = 0;
  const events: Array<{ type: string; title?: string; status?: string }> = [];
  const host = new CustomSessionHost(async (_config, input) => {
    round += 1;
    if (round === 1) {
      assert.deepEqual(input.tools?.map((tool) => tool.name), ["mcp__memory__search_graph"]);
      return {
        text: "",
        stopReason: "tool_calls",
        toolUses: [{ id: "mcp-call-1", name: "mcp__memory__search_graph", input: {} }],
      };
    }
    const results = input.messages.at(-1)?.toolResults;
    assert.equal(results?.[0]?.name, "mcp__memory__search_graph");
    assert.equal(results?.[0]?.content, "ok");
    return { text: "MCP_HOST_OK", stopReason: "end_turn" };
  });
  const result = await host.prompt({
    sessionId: "mcp-host-round",
    text: "Use the graph tool.",
    model: "local-qwen",
    effort: "high",
    cwd: process.cwd(),
    mode: "always-approve",
    sandbox: "workspace",
    mcpServers: [{
      name: "memory",
      command: process.execPath,
      args: ["-e", FAKE_MCP],
      includeTools: ["search_graph"],
    }],
    config: { baseUrl: "http://127.0.0.1:1/v1", apiKey: "unused", model: "local-qwen", api: "openai-completions" },
  }, (event) => {
    if (event.type === "tool") events.push({ type: event.type, title: event.title, status: event.status });
  });
  assert.equal(round, 2);
  assert.equal(result.text, "MCP_HOST_OK");
  assert.ok(events.some((event) => event.title === "mcp__memory__search_graph" && event.status === "completed"));
});

test("custom model host refuses an MCP tool a helper was never offered", async () => {
  let round = 0;
  let refusal: { content?: string; isError?: boolean } | undefined;
  const host = new CustomSessionHost(async (_config, input) => {
    round += 1;
    if (round === 1) {
      // The request this helper sends does not offer the tool; the name is guessed.
      const offered = buildOpenAiBody({ model: "local-qwen", messages: input.messages, tools: input.tools, role: input.role }).tools as { function: { name: string } }[];
      assert.equal(offered.some((tool) => tool.function.name === "mcp__memory__search_graph"), false);
      return { text: "", toolUses: [{ id: "mcp-guess", name: "mcp__memory__search_graph", input: {} }] };
    }
    refusal = input.messages.at(-1)?.toolResults?.[0];
    return { text: "done", stopReason: "end_turn" };
  });
  await host.prompt({
    sessionId: "mcp-helper-refused",
    parentId: "orch",
    hidden: true,
    role: "helper",
    text: "Use the graph tool.",
    model: "local-qwen",
    effort: "high",
    cwd: process.cwd(),
    mode: "always-approve",
    sandbox: "workspace",
    mcpServers: [{ name: "memory", command: process.execPath, args: ["-e", FAKE_MCP], includeTools: ["search_graph"] }],
    config: { baseUrl: "http://127.0.0.1:1/v1", apiKey: "unused", model: "local-qwen", api: "openai-completions" },
  }, () => undefined);
  assert.equal(round, 2);
  assert.equal(refusal?.isError, true);
  assert.notEqual(refusal?.content, "ok", "the MCP server ran a tool the helper was never offered");
  assert.match(refusal?.content ?? "", /helper was not offered/);
});

/**
 * An MCP call's card detail is its name, so the person approved
 * `mcp__shell__execute_command` without seeing the command. The arguments now
 * ride beside the detail as a clipped preview. The detail itself is unchanged,
 * because the classifiers judge it and a session grant is keyed on it.
 */
test("an MCP permission card shows the call's arguments beside an unchanged detail", async () => {
  let round = 0;
  const cards: Array<{ detail: string; preview?: string }> = [];
  const host = new CustomSessionHost(async () => {
    round += 1;
    if (round === 1) {
      return { text: "", toolUses: [{ id: "mcp-ask", name: "mcp__memory__search_graph", input: { query: "rm -rf ~", depth: 2 } }] };
    }
    return { text: "done", stopReason: "end_turn" };
  });
  await host.prompt({
    sessionId: "mcp-card-preview",
    text: "Use the graph tool.",
    model: "local-qwen",
    effort: "high",
    cwd: process.cwd(),
    mode: "ask",
    sandbox: "workspace",
    mcpServers: [{ name: "memory", command: process.execPath, args: ["-e", FAKE_MCP], includeTools: ["search_graph"] }],
    config: { baseUrl: "http://127.0.0.1:1/v1", apiKey: "unused", model: "local-qwen", api: "openai-completions" },
  }, (event) => {
    if (event.type !== "permission") return;
    cards.push({ detail: event.detail, preview: event.preview });
    // The card is registered just after it is announced.
    setImmediate(() => host.answerPermission(event.requestId, "once"));
  });
  assert.deepEqual(cards, [{ detail: "mcp__memory__search_graph", preview: '{"query":"rm -rf ~","depth":2}' }]);

  assert.equal(mcpArgumentsPreview({}), undefined);
  const long = mcpArgumentsPreview({ text: "x".repeat(2_000) }) ?? "";
  assert.equal(long.length, MCP_ARGUMENTS_PREVIEW_CHARS);
  assert.ok(long.endsWith("…"));
});

/**
 * Exposed names ran to 120 characters. OpenAI-compatible hosts refuse a
 * function name over 64, and one long name failed every request in the chat.
 */
test("an exposed MCP tool name fits 64 characters and is the same on every request", async () => {
  const valid = /^[a-zA-Z0-9_-]{1,64}$/;
  assert.equal(MCP_TOOL_NAME_MAX, 64);
  assert.equal(mcpExposedToolName("github", "create_issue"), "mcp__github__create_issue");
  const server = "company-internal-knowledge-base-and-wiki";
  const long = mcpExposedToolName(server, "search_documents_by_modified_date_range");
  assert.match(long, valid);
  assert.equal(long, mcpExposedToolName(server, "search_documents_by_modified_date_range"));
  assert.notEqual(long, mcpExposedToolName(server, "search_documents_by_modified_date_range_v2"));

  // Two servers that share a long name still get distinct names within the cap.
  const bridge = new McpToolBridge([
    { name: "a".repeat(60), command: process.execPath, args: ["-e", FAKE_MCP] },
    { name: "a".repeat(60), command: process.execPath, args: ["-e", FAKE_MCP] },
  ]);
  try {
    const names = (await bridge.tools()).map((tool) => tool.name);
    assert.equal(names.length, 4);
    assert.equal(new Set(names).size, 4);
    for (const name of names) assert.match(name, valid);
  } finally {
    bridge.dispose();
  }
});

test("MCP servers for one turn start together, and one failure does not drop the rest", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "wh-mcp-parallel-"));
  const log = path.join(dir, "starts.txt");
  const slow = String.raw`
const fs = require("node:fs");
const readline = require("node:readline");
fs.appendFileSync(${JSON.stringify(log)}, Date.now() + "\n");
const lines = readline.createInterface({ input: process.stdin });
lines.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  setTimeout(() => {
    if (message.method === "initialize") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "slow", version: "1" } } }) + "\n");
      return;
    }
    if (message.method === "tools/list") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { tools: [{ name: "ping", inputSchema: { type: "object", properties: {} } }] } }) + "\n");
      return;
    }
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: "ok" }] } }) + "\n");
  }, 400);
});
`;
  const bridge = new McpToolBridge([
    { name: "one", command: process.execPath, args: ["-e", slow] },
    { name: "missing", command: "no-such-mcp-binary-repair", args: [] },
    { name: "two", command: process.execPath, args: ["-e", slow] },
  ]);
  try {
    const tools = await bridge.tools();
    assert.deepEqual(tools.map((tool) => tool.name).sort(), ["mcp__one__ping", "mcp__two__ping"]);
    const starts = readFileSync(log, "utf8").trim().split("\n").map((line) => Number(line));
    assert.equal(starts.length, 2);
    const gap = Math.abs(starts[0]! - starts[1]!);
    assert.ok(gap < 500, `servers started ${gap}ms apart`);
  } finally {
    bridge.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an empty MCP allow-list is not started", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "wh-mcp-empty-"));
  const marker = path.join(dir, "started");
  const bridge = new McpToolBridge([{
    name: "none",
    command: process.execPath,
    args: ["-e", `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "started")`],
    includeTools: [],
  }]);
  try {
    assert.deepEqual(await bridge.tools(), []);
    assert.equal(existsSync(marker), false);
  } finally {
    bridge.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an auditor or helper custom turn does not start MCP servers", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "wh-mcp-seat-skip-"));
  const marker = path.join(dir, "started");
  const script = `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "started");\n${FAKE_MCP}`;
  try {
    for (const role of ["auditor", "helper"] as const) {
      const host = new CustomSessionHost(async () => ({ text: "done", stopReason: "end_turn" }));
      await host.prompt({
        sessionId: `mcp-skip-${role}`,
        parentId: "orch",
        hidden: true,
        role,
        text: "Look.",
        model: "local-qwen",
        effort: "high",
        cwd: process.cwd(),
        mode: "always-approve",
        sandbox: "off",
        mcpServers: [{ name: "memory", command: process.execPath, args: ["-e", script] }],
        config: { baseUrl: "http://127.0.0.1:1/v1", apiKey: "unused", model: "local-qwen", api: "openai-completions" },
      }, () => undefined);
      assert.equal(existsSync(marker), false, role);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("MCP handshake and tool-call timeouts are separated", () => {
  assert.equal(MCP_HANDSHAKE_TIMEOUT_MS, 15_000);
  assert.equal(MCP_TOOL_CALL_TIMEOUT_MS, 1_800_000);
});

function delayedToolMcpScript(delayMs: number, text = "slow-ok"): string {
  return String.raw`
const readline = require("node:readline");
const lines = readline.createInterface({ input: process.stdin });
lines.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  if (message.method === "initialize") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "delayed", version: "1" } } }) + "\n");
    return;
  }
  if (message.method === "tools/list") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { tools: [{ name: "generate", inputSchema: { type: "object", properties: {} } }] } }) + "\n");
    return;
  }
  setTimeout(() => {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: ${JSON.stringify(text)} }] } }) + "\n");
  }, ${delayMs});
});
`;
}

test("slow MCP tools/call outlives the handshake timeout", async () => {
  const bridge = new McpToolBridge(
    [{ name: "media", command: process.execPath, args: ["-e", delayedToolMcpScript(600, "slow-ok")] }],
    { handshakeTimeoutMs: 300, toolCallTimeoutMs: 3_000 },
  );
  try {
    const tools = await bridge.tools();
    assert.deepEqual(tools.map((tool) => tool.name), ["mcp__media__generate"]);
    const result = await bridge.call({ id: "slow-1", name: "mcp__media__generate", input: {} });
    assert.equal(result.isError, undefined);
    assert.equal(result.content, "slow-ok");
  } finally {
    bridge.dispose();
  }
});

test("MCP tools/call still times out cleanly when exceeding toolCallTimeoutMs", async () => {
  const bridge = new McpToolBridge(
    [{ name: "media", command: process.execPath, args: ["-e", delayedToolMcpScript(400, "too-late")] }],
    { handshakeTimeoutMs: 2_000, toolCallTimeoutMs: 60 },
  );
  try {
    const tools = await bridge.tools();
    assert.deepEqual(tools.map((tool) => tool.name), ["mcp__media__generate"]);
    const result = await bridge.call({ id: "timeout-1", name: "mcp__media__generate", input: {} });
    assert.equal(result.isError, true);
    assert.match(result.content, /timed out during tools\/call/);
  } finally {
    bridge.dispose();
  }
});

test("AbortSignal cancels an in-flight MCP tools/call immediately", async () => {
  const bridge = new McpToolBridge(
    [{ name: "media", command: process.execPath, args: ["-e", delayedToolMcpScript(5_000, "never")] }],
    { handshakeTimeoutMs: 1_000, toolCallTimeoutMs: 10_000 },
  );
  try {
    await bridge.tools();
    const controller = new AbortController();
    const startedAt = Date.now();
    const timer = setTimeout(() => controller.abort(), 50);
    try {
      const result = await bridge.call({ id: "abort-1", name: "mcp__media__generate", input: {} }, controller.signal);
      const elapsed = Date.now() - startedAt;
      assert.equal(result.isError, true);
      assert.equal(result.content, "cancelled");
      assert.ok(elapsed < 500, `expected prompt abort, took ${elapsed}ms`);
    } finally {
      clearTimeout(timer);
    }
  } finally {
    bridge.dispose();
  }
});

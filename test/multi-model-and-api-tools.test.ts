import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { executeApiToolCall, testApiToolConfig } from "../electron/api-tools-host";
import {
  CredentialStore,
  hydrateStateCredentials,
  protectStateCredentials,
  protectStateCredentialsForSave,
} from "../electron/credential-store";
import { customHttpTools, customToolPolicy, normalizeCustomToolName, toolDetail } from "../electron/custom-tools";
import { isMcpToolAllowed } from "../electron/mcp-exposure";
import {
  API_TOOL_PRESETS,
  apiToolPresetDraft,
  normalizeApiTools,
  publicApiToolCatalog,
  redactApiToolSecrets,
  resolveApiToolUrl,
} from "../src/lib/api-tools";
import { reassignCandidates } from "../src/lib/orchestration-ui";
import { isQuietDeskTool, looksLikeWriteTool } from "../src/lib/permissions";
import { DEFAULT_SETTINGS, normalizeSettings } from "../src/lib/settings";
import { resolveSpawnSpec, WORKER_DESK_TOOLS, AUDITOR_DESK_TOOLS } from "../src/lib/subagents";
import type { ApiToolConfig } from "../src/lib/types";
import { deskCallRowForCatalogModel, type DeskCallRow, type WatchPlans } from "../src/lib/watch";

function memoryVault(dir: string): CredentialStore {
  return new CredentialStore(
    path.join(dir, "credentials.json"),
    {
      isEncryptionAvailable: () => true,
      encryptString: (text) => Buffer.from(`enc:${text}`, "utf8"),
      decryptString: (buf) => {
        const s = buf.toString("utf8");
        if (!s.startsWith("enc:")) throw new Error("bad cipher");
        return s.slice(4);
      },
    },
    false,
  );
}

test("Part A: resolveSpawnSpec supports approved secondary models on multi-model API keys", () => {
  const bots = [
    {
      id: "bot_openrouter",
      name: "OpenRouter",
      model: "anthropic/claude-opus-4",
      models: ["anthropic/claude-opus-4", "anthropic/claude-3.5-sonnet", "google/gemini-2.5-pro", "minimax/minimax-m2.5"],
      baseUrl: "https://openrouter.ai/api/v1",
    },
    {
      id: "bot_synthetic",
      name: "Synthetic",
      model: "hf:moonshotai/Kimi-K2.5",
      models: ["hf:moonshotai/Kimi-K2.5", "hf:zai-org/GLM-5.2"],
      baseUrl: "https://api.synthetic.new/openai/v1",
    },
  ];

  // Selecting OpenRouter with an approved secondary model resolves exact model + customBotId
  const sonnetSpawn = resolveSpawnSpec(
    { fromSessionId: "parent_1", prompt: "Review React form", chat: "OpenRouter", model: "anthropic/claude-3.5-sonnet" },
    [],
    null,
    bots,
  );
  assert.equal(sonnetSpawn.provider, "custom");
  assert.equal(sonnetSpawn.customBotId, "bot_openrouter");
  assert.equal(sonnetSpawn.model, "anthropic/claude-3.5-sonnet");

  // Direct mention by exact secondary model without repeating chat name
  const geminiSpawn = resolveSpawnSpec(
    { fromSessionId: "parent_1", prompt: "Summarize diff", model: "google/gemini-2.5-pro" },
    [],
    null,
    bots,
  );
  assert.equal(geminiSpawn.provider, "custom");
  assert.equal(geminiSpawn.customBotId, "bot_openrouter");
  assert.equal(geminiSpawn.model, "google/gemini-2.5-pro");

  // Synthetic approved secondary model
  const glmSpawn = resolveSpawnSpec(
    { fromSessionId: "parent_1", prompt: "Write tests", customBotId: "bot_synthetic", model: "hf:zai-org/GLM-5.2" },
    [],
    null,
    bots,
  );
  assert.equal(glmSpawn.provider, "custom");
  assert.equal(glmSpawn.customBotId, "bot_synthetic");
  assert.equal(glmSpawn.model, "hf:zai-org/GLM-5.2");

  // Unapproved model on explicit custom bot fails clearly naming approved models
  assert.throws(
    () => resolveSpawnSpec({ fromSessionId: "parent_1", prompt: "Do work", chat: "Synthetic", model: "openai/gpt-99" }, [], null, bots),
    /is not approved on Synthetic\. Approved models:/,
  );
});

test("Part A: deskCallRowForCatalogModel and reassignCandidates include secondary models on multi-model custom bots", () => {
  const rows: DeskCallRow[] = [
    {
      id: "bot:bot_or",
      kind: "custom",
      name: "OpenRouter",
      provider: "custom",
      model: "anthropic/claude-opus-4",
      models: [
        { id: "anthropic/claude-opus-4", name: "Opus 4" },
        { id: "anthropic/claude-3.5-sonnet", name: "Claude 3.5 Sonnet" },
        { id: "google/gemini-2.5-pro", name: "Gemini 2.5 Pro" },
      ],
      status: "ok",
      canCall: true,
    },
  ];
  const matched = deskCallRowForCatalogModel(rows, { provider: "custom", model: "google/gemini-2.5-pro" });
  assert.equal(matched?.id, "bot:bot_or");

  const emptyPlans: WatchPlans = {};
  const settings = {
    ...DEFAULT_SETTINGS,
    customBots: [
      {
        id: "bot_or",
        name: "OpenRouter",
        color: "#0ea5e9",
        baseUrl: "https://openrouter.ai/api/v1",
        api: "openai-completions" as const,
        contextWindow: 128_000,
        apiKey: "",
        credentialId: "custom-bot-bot_or",
        model: "anthropic/claude-opus-4",
        models: ["anthropic/claude-opus-4", "anthropic/claude-3.5-sonnet", "google/gemini-2.5-pro"],
        enabled: true,
        createdAt: 1,
      },
    ],
  };
  const candidates = reassignCandidates(
    { provider: "custom", customBotId: "bot_or", model: "anthropic/claude-opus-4" },
    settings,
    emptyPlans,
  );
  assert.deepEqual(
    candidates.map((c) => c.model),
    ["anthropic/claude-3.5-sonnet", "google/gemini-2.5-pro"],
  );
  assert.equal(candidates[0]?.label, "OpenRouter · anthropic/claude-3.5-sonnet");
});

test("Part B: API tool normalization, URL safety, presets, and encrypted CredentialStore storage", () => {
  assert.ok(API_TOOL_PRESETS.some((preset) => preset.id === "lovart"));
  assert.ok(API_TOOL_PRESETS.some((preset) => preset.id === "minimax-media"));

  const lovart = apiToolPresetDraft("lovart");
  lovart.baseUrl = "http://127.0.0.1:4100/v1";
  lovart.apiKey = "lc-live-secret-token";

  const badRemoteHttp: ApiToolConfig = {
    ...lovart,
    id: "bad-http",
    name: "Insecure",
    baseUrl: "http://example.com/v1",
  };
  const normalized = normalizeApiTools([lovart, badRemoteHttp]);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0]?.id, lovart.id);

  // URL template & security guards
  const expanded = resolveApiToolUrl(
    "https://api.lovart.ai/v1/sub",
    "/jobs/{jobId}",
    { jobId: "art 42" },
    { format: "png" },
  );
  assert.equal(expanded, "https://api.lovart.ai/v1/sub/jobs/art%2042?format=png");
  assert.throws(() => resolveApiToolUrl("https://api.lovart.ai/v1", "/../../etc/passwd"), /Invalid API tool action path/);
  assert.throws(() => resolveApiToolUrl("http://remote.example.com", "/gen"), /HTTPS or loopback HTTP/);

  // Secret encryption, redaction, hydration, pruning
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wh-apitool-vault-"));
  try {
    const vault = memoryVault(dir);
    const protectedState = protectStateCredentials(
      {
        settings: {
          ...normalizeSettings({}),
          apiTools: normalized,
        },
      },
      vault,
    );
    const storedTool = protectedState.settings.apiTools?.[0];
    assert.ok(storedTool?.credentialId?.startsWith("api-tool-"));
    assert.equal(storedTool?.apiKey, undefined);
    assert.equal(vault.get(storedTool?.credentialId), "lc-live-secret-token");

    const unavailableVault = new CredentialStore(
      path.join(dir, "locked.json"),
      {
        isEncryptionAvailable: () => false,
        encryptString: () => Buffer.from(""),
        decryptString: () => "",
      },
      false,
    );
    const redacted = protectStateCredentialsForSave({ settings: { apiTools: normalized } }, unavailableVault);
    assert.equal(redacted.settings.apiTools?.[0]?.apiKey, undefined);

    const hydrated = hydrateStateCredentials(protectedState, vault);
    assert.equal(hydrated.settings.apiTools?.[0]?.apiKey, "lc-live-secret-token");

    // Pruning removes orphan credential after tool deletion
    protectStateCredentials({ settings: { ...protectedState.settings, apiTools: [] } }, vault);
    assert.equal(vault.get(storedTool?.credentialId), "");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Part B: publicApiToolCatalog hides secrets and respects runtime scoping", () => {
  const toolA = {
    ...apiToolPresetDraft("lovart"),
    id: "lc_1",
    apiKey: "secret-key-a",
    runtimeIds: ["custom:bot_1" as const],
  };
  const toolB = {
    ...apiToolPresetDraft("fal"),
    id: "fal_1",
    credentialId: "api-tool-fal_1",
    enabled: false,
  };
  const forCustomBot = publicApiToolCatalog([toolA, toolB], "custom:bot_1");
  assert.equal(forCustomBot.length, 1);
  assert.equal(forCustomBot[0]?.name, "Lovart");
  assert.equal("apiKey" in forCustomBot[0]!, false);
  assert.equal("credentialId" in forCustomBot[0]!, false);

  const forGrok = publicApiToolCatalog([toolA, toolB], "grok");
  assert.equal(forGrok.length, 0);
});

test("Part B: executeApiToolCall & testApiToolConfig handle JSON, binary PNG saving, workspace boundaries, and secret redaction", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wh-apitool-exec-"));
  const workspace = path.join(dir, "workspace");
  fs.mkdirSync(workspace, { recursive: true });
  const vault = memoryVault(dir);
  const secret = "lc-super-secret-999";

  const seenAuth: string[] = [];
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const server = http.createServer((req, res) => {
    seenAuth.push(req.headers.authorization ?? "");
    if (req.headers.authorization !== `Bearer ${secret}`) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: `Invalid bearer ${secret}` }));
      return;
    }
    if (req.url === "/v1/health" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.url === "/v1/images/generations" && req.method === "POST") {
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end(pngBytes);
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ url: req.url, echoedToken: secret }));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const baseUrl = `http://127.0.0.1:${address.port}/v1`;

  try {
    const credId = vault.put(secret, "api-tool-lovart");
    const tool: ApiToolConfig = {
      ...apiToolPresetDraft("lovart"),
      id: "lovart",
      baseUrl,
      authScheme: "bearer",
      apiKey: "",
      credentialId: credId,
      actions: [
        { name: "health", description: "Check health", method: "GET", path: "/health" },
        { name: "generate_image", description: "Generate art", method: "POST", path: "/images/generations", saveBinaryOutput: true },
        { name: "metadata", description: "Fetch job json", method: "POST", path: "/jobs/{id}" },
      ],
    };

    // Test probe succeeds using vault credential
    const probe = await testApiToolConfig({ tool, vault });
    assert.equal(probe.ok, true);
    assert.match(probe.message, /reachable \(200\)/);

    // Binary image save stays inside workspace
    const imgRes = await executeApiToolCall({
      tools: [tool],
      vault,
      toolQuery: "Lovart",
      actionName: "generate_image",
      body: { prompt: "Eldritch lighthouse in ink" },
      cwd: workspace,
      saveTo: "art/lighthouse.png",
    });
    assert.equal(imgRes.ok, true);
    assert.equal(imgRes.bytes, pngBytes.length);
    assert.ok(imgRes.savedPath && imgRes.savedPath.startsWith(path.resolve(workspace)));
    assert.deepEqual(fs.readFileSync(imgRes.savedPath), pngBytes);

    // Workspace escape rejected
    const escapeRes = await executeApiToolCall({
      tools: [tool],
      vault,
      toolQuery: "Lovart",
      actionName: "generate_image",
      cwd: workspace,
      saveTo: "../../outside.png",
    });
    assert.equal(escapeRes.ok, false);
    assert.match(escapeRes.error ?? "", /inside the workspace/);

    // Secret redaction in response payload
    const jsonRes = await executeApiToolCall({
      tools: [tool],
      vault,
      toolQuery: "lovart",
      actionName: "metadata",
      pathParams: { id: "j-7" },
      cwd: workspace,
    });
    assert.equal(jsonRes.ok, true);
    const serialized = JSON.stringify(jsonRes.data);
    assert.doesNotMatch(serialized, new RegExp(secret));
    assert.match(serialized, /\[redacted-key\]/);
    assert.equal(redactApiToolSecrets(`Failed with ${secret}`, [secret]), "Failed with [redacted-key]");
    assert.ok(seenAuth.every((header) => header === `Bearer ${secret}`));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Part B: role allowlists, MCP exposure, and permission policies distinguish list vs call API tools", () => {
  assert.ok((WORKER_DESK_TOOLS as readonly string[]).includes("workhorse_list_api_tools"));
  assert.ok((WORKER_DESK_TOOLS as readonly string[]).includes("workhorse_call_api_tool"));
  assert.ok((AUDITOR_DESK_TOOLS as readonly string[]).includes("workhorse_list_api_tools"));
  assert.ok(!(AUDITOR_DESK_TOOLS as readonly string[]).includes("workhorse_call_api_tool"));

  assert.equal(isMcpToolAllowed("worker", "workhorse_list_api_tools"), true);
  assert.equal(isMcpToolAllowed("worker", "workhorse_call_api_tool"), true);
  assert.equal(isMcpToolAllowed("auditor", "workhorse_list_api_tools"), true);
  assert.equal(isMcpToolAllowed("auditor", "workhorse_call_api_tool"), false);
  assert.equal(isMcpToolAllowed("external-runtime", "workhorse_list_api_tools"), false);
  assert.equal(isMcpToolAllowed("external-runtime", "workhorse_call_api_tool"), false);

  assert.equal(normalizeCustomToolName("list_api_tools"), "workhorse_list_api_tools");
  assert.equal(normalizeCustomToolName("call_api_tool"), "workhorse_call_api_tool");
  assert.ok(customHttpTools([], { role: "orchestrator" }).some((tool) => tool.name === "workhorse_list_api_tools"));
  assert.ok(customHttpTools([], { role: "orchestrator" }).some((tool) => tool.name === "workhorse_call_api_tool"));
  assert.ok(!customHttpTools([], { role: "auditor" }).some((tool) => tool.name === "workhorse_call_api_tool"));

  assert.equal(isQuietDeskTool("workhorse_list_api_tools"), true);
  assert.equal(looksLikeWriteTool("workhorse_list_api_tools", "list"), false);
  assert.equal(looksLikeWriteTool("workhorse_call_api_tool", "Lovart:generate_image"), true);

  assert.equal(
    customToolPolicy({ id: "1", name: "workhorse_list_api_tools", input: {} }, { mode: "plan", sandbox: "read-only" }),
    "once",
  );
  assert.equal(
    customToolPolicy(
      { id: "2", name: "workhorse_call_api_tool", input: { tool: "Lovart", action: "generate_image" } },
      { mode: "ask", sandbox: "off" },
    ),
    "ask",
  );
  assert.equal(
    customToolPolicy(
      { id: "3", name: "workhorse_call_api_tool", input: { tool: "Lovart", action: "generate_image" } },
      { mode: "plan", sandbox: "read-only" },
    ),
    "deny",
  );
  assert.equal(
    customToolPolicy(
      { id: "4", name: "workhorse_call_api_tool", input: { tool: "Lovart", action: "generate_image" } },
      { mode: "always-approve", sandbox: "off" },
    ),
    "session",
  );
  assert.deepEqual(
    toolDetail({ id: "5", name: "workhorse_call_api_tool", input: { tool: "Lovart", action: "generate_image", saveTo: "out.png" } }),
    { detail: "Lovart:generate_image", path: "out.png" },
  );
});

test("Part B: lovart-hmac preset signs OpenAPI requests with AK/SK HMAC-SHA256 and redacts both keys", async () => {
  const preset = apiToolPresetDraft("lovart");
  assert.equal(preset.baseUrl, "https://lgw.lovart.ai");
  assert.equal(preset.authScheme, "lovart-hmac");
  assert.ok(preset.actions.some((a) => a.name === "query_mode" && a.path === "/v1/openapi/mode/query"));

  const accessKey = "ak_test_lovart_001";
  const secretKey = "sk_test_lovart_secret_999";
  const seenHeaders: Array<{ ak?: string; sig?: string; method?: string; path?: string; ts?: string; idem?: string }> = [];

  const server = http.createServer((req, res) => {
    const methodHdr = String(req.headers["x-signed-method"] ?? "");
    const pathHdr = String(req.headers["x-signed-path"] ?? "");
    const tsHdr = String(req.headers["x-timestamp"] ?? "");
    const sigHdr = String(req.headers["x-signature"] ?? "");
    const expectedSig = crypto
      .createHmac("sha256", secretKey)
      .update(`${req.method}\n${pathHdr}\n${tsHdr}`)
      .digest("hex");
    seenHeaders.push({
      ak: String(req.headers["x-access-key"] ?? ""),
      sig: sigHdr,
      method: methodHdr,
      path: pathHdr,
      ts: tsHdr,
      idem: typeof req.headers["idempotency-key"] === "string" ? req.headers["idempotency-key"] : undefined,
    });
    if (sigHdr !== expectedSig || req.headers["x-access-key"] !== accessKey) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code: 401, message: "bad hmac signature" }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ code: 0, data: { unlimited: true, echoedAk: accessKey, echoedSk: secretKey, url: req.url } }));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === "object");

  try {
    const tool: ApiToolConfig = {
      ...preset,
      id: "lovart_hmac_test",
      baseUrl: `http://127.0.0.1:${address.port}`,
      apiKey: `${accessKey}:${secretKey}`,
    };

    const probe = await testApiToolConfig({ tool });
    assert.equal(probe.ok, true);
    assert.match(probe.message, /reachable \(200\)/);
    assert.equal(seenHeaders[0]?.path, "/v1/openapi/mode/query");
    assert.equal(seenHeaders[0]?.method, "POST");
    assert.ok(seenHeaders[0]?.idem);

    const statusCall = await executeApiToolCall({
      tools: [tool],
      toolQuery: "Lovart",
      actionName: "status",
      query: { thread_id: "thr_42" },
    });
    assert.equal(statusCall.ok, true);
    // Signing path excludes query string while URL includes query string
    assert.equal(seenHeaders[1]?.path, "/v1/openapi/chat/status");
    assert.equal(seenHeaders[1]?.method, "GET");
    const serialized = JSON.stringify(statusCall.data);
    assert.doesNotMatch(serialized, new RegExp(accessKey));
    assert.doesNotMatch(serialized, new RegExp(secretKey));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

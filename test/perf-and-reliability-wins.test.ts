import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  isPrivateOrTailnetHost,
  probeCustomHttp,
  streamCustomHttp,
  testCustomModel,
} from "../electron/custom-http";
import { buildSessionPreface } from "../src/lib/context-preface";
import { sanitizeCustomHistoryMessages } from "../src/lib/custom-history";
import { draftFromProvider, findProvider, knownContextWindow } from "../src/lib/provider-catalog";
import { GrokAgent } from "../electron/grok-agent";
import type { GrokLaunchSpec } from "../electron/grok-launch";
import { watchPeerInbox, writeBridgeRecord } from "../electron/peer-inbox";
import { atomicWriteJson, atomicWriteTextAsync } from "../electron/state-persistence";
import { sweepStaleUserData } from "../electron/user-data-hygiene";
import { fakeAcpVendor, settle } from "./fake-acp-vendor";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readSource(...parts: string[]): string {
  return fs.readFileSync(path.join(ROOT, ...parts), "utf8");
}

function acpSpec(): GrokLaunchSpec {
  return {
    agentLabel: "Codex",
    command: "codex-acp",
    argv: [],
    cwd: "",
    model: "gpt-5.6-sol",
    effort: "medium",
    alwaysApprove: false,
    sandbox: "off",
    initializeParams: {
      protocolVersion: 1,
      clientInfo: { name: "test", title: "test", version: "0" },
      clientCapabilities: { sessionLoad: true, permissionPrompts: true },
    },
    sessionParams: { cwd: "", mcpServers: [] },
  };
}

const CUSTOM_CONFIG = {
  api: "openai-completions" as const,
  baseUrl: "http://127.0.0.1:9",
  apiKey: "test-key",
  model: "test-model",
};

test("P1: prompt send handoff, mcp:probe, apiTools:test, and diagnostics use cached desk state instead of readState()", () => {
  const main = readSource("electron", "main.ts");
  const handoffStart = main.indexOf("function withCursorMcpHandoff");
  const handoffEnd = main.indexOf("function readStateWithSource");
  assert.ok(handoffStart > 0 && handoffEnd > handoffStart);
  const handoff = main.slice(handoffStart, handoffEnd);
  assert.doesNotMatch(handoff, /\breadState\s*\(|\breadVersionedState\s*\(|\breadStateWithSource\s*\(/);
  assert.match(handoff, /\bcurrentSettings\s*\(/);

  const probeStart = main.indexOf('ipcMain.handle("mcp:probe"');
  const probeEnd = main.indexOf('ipcMain.handle("apiTools:test"');
  const testEnd = main.indexOf("const customBotCatalogs");
  assert.ok(probeStart > 0 && probeEnd > probeStart && testEnd > probeEnd);
  const probeHandler = main.slice(probeStart, probeEnd);
  const apiTestHandler = main.slice(probeEnd, testEnd);
  assert.doesNotMatch(probeHandler, /\breadState\s*\(|\breadVersionedState\s*\(|\breadStateWithSource\s*\(/);
  assert.doesNotMatch(apiTestHandler, /\breadState\s*\(|\breadVersionedState\s*\(|\breadStateWithSource\s*\(/);

  const diagStart = main.indexOf("const collectDiagnostics =");
  const diagEnd = main.indexOf('ipcMain.handle("diagnostics:collect"');
  assert.ok(diagStart > 0 && diagEnd > diagStart);
  const diagFn = main.slice(diagStart, diagEnd);
  assert.doesNotMatch(diagFn, /\breadState\s*\(|\breadVersionedState\s*\(|\breadStateWithSource\s*\(/);
  assert.match(diagFn, /\bcurrentDeskState\s*\(/);

  const stateLoadStart = main.indexOf('ipcMain.handle("state:load"');
  const stateLoadEnd = main.indexOf('ipcMain.handle("state:save"');
  assert.ok(stateLoadStart > 0 && stateLoadEnd > stateLoadStart);
  const stateLoad = main.slice(stateLoadStart, stateLoadEnd);
  assert.match(stateLoad, /residentDesk\s*=\s*loaded/);
  assert.match(stateLoad, /liveSettings\s*=\s*normalizeSettings\(loaded\.settings\)/);
  assert.match(stateLoad, /liveSettingsLoaded\s*=\s*true/);
});

test("P3: SessionPane lazy-loads ViewerPanel so three.js stays out of the main renderer bundle", () => {
  const pane = readSource("src", "ui", "SessionPane.tsx");
  assert.doesNotMatch(pane, /^import\s+\{\s*ViewerPanel\s*\}\s+from\s+["']\.\/ViewerPanel["']/m);
  assert.match(pane, /const\s+ViewerPanel\s*=\s*lazy\(\(\)\s*=>\s*\n?\s*import\(["']\.\/ViewerPanel["']\)/);
  assert.equal((pane.match(/<ViewerPanel\b/g) ?? []).length, 2);
  assert.ok((pane.match(/<Suspense\b/g) ?? []).length >= 3, "WorkshopPanel and both ViewerPanel slots sit inside Suspense");

  const assetsDir = path.join(ROOT, "dist", "assets");
  if (fs.existsSync(assetsDir)) {
    const files = fs.readdirSync(assetsDir);
    const indexChunk = files.find((name) => /^index-.*\.js$/.test(name));
    const viewerChunk = files.find((name) => /^ViewerPanel-.*\.js$/.test(name));
    assert.ok(indexChunk, "expected dist/assets/index-*.js");
    assert.ok(viewerChunk, "expected dist/assets/ViewerPanel-*.js split chunk");
    const indexJs = fs.readFileSync(path.join(assetsDir, indexChunk!), "utf8");
    assert.equal(indexJs.includes("WebGLRenderer"), false, "three.js WebGLRenderer must not be in index chunk");
  }
});

test("R1: probeCustomHttp and testCustomModel time out when the host hangs", async () => {
  const hangingFetch: typeof fetch = () => new Promise<Response>(() => {});

  const probe = await probeCustomHttp(CUSTOM_CONFIG, hangingFetch, { timeoutMs: 40 });
  assert.equal(probe.ok, false);
  assert.match(probe.message, /timed out/i);

  const tested = await testCustomModel(CUSTOM_CONFIG, hangingFetch, () => Date.now(), { timeoutMs: 40 });
  assert.equal(tested.ok, false);
  assert.match(tested.message, /timed out/i);
});

test("R1: streamCustomHttp times out on hanging headers and mid-stream stalls, but succeeds across active chunks", async () => {
  const hangingFetch: typeof fetch = () => new Promise<Response>(() => {});
  await assert.rejects(
    () =>
      streamCustomHttp(
        CUSTOM_CONFIG,
        { messages: [{ role: "user", text: "hi" }], idleTimeoutMs: 40 },
        {},
        hangingFetch,
      ),
    /timed out/i,
  );

  const stalledStreamFetch: typeof fetch = async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"hello"}}]}\n\n'));
        // Never closes and never sends another chunk.
      },
    });
    return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
  };

  await assert.rejects(
    () =>
      streamCustomHttp(
        CUSTOM_CONFIG,
        { messages: [{ role: "user", text: "hi" }], idleTimeoutMs: 40 },
        {},
        stalledStreamFetch,
      ),
    /timed out/i,
  );

  // Active stream whose total elapsed time (90ms) exceeds idleTimeoutMs (45ms),
  // while each inter-chunk gap (30ms) stays below it.
  const activeStreamFetch: typeof fetch = async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        setTimeout(() => {
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"a"}}]}\n\n'));
        }, 30);
        setTimeout(() => {
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"b"}}]}\n\n'));
        }, 60);
        setTimeout(() => {
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"c"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'));
          controller.close();
        }, 90);
      },
    });
    return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
  };

  const result = await streamCustomHttp(
    CUSTOM_CONFIG,
    { messages: [{ role: "user", text: "hi" }], idleTimeoutMs: 45 },
    {},
    activeStreamFetch,
  );
  assert.equal(result.text, "abc");
});

test("R2: GrokAgent times out wedged initialize and session/load handshakes and kills the child", async () => {
  let kills = 0;
  const hungInit = fakeAcpVendor((message) => message.method === "initialize");
  const origKill = hungInit.child.kill.bind(hungInit.child);
  hungInit.child.kill = (...args) => {
    kills += 1;
    return origKill(...args);
  };
  const initAgent = new GrokAgent(acpSpec(), () => hungInit.child);
  try {
    await assert.rejects(
      () => initAgent.start({ handshakeTimeoutMs: 40 }),
      /timed out during initialize/i,
    );
    assert.ok(kills >= 1, "timed-out handshake must dispose and kill the child");
  } finally {
    initAgent.dispose();
  }

  let loadKills = 0;
  const hungLoad = fakeAcpVendor((message) => message.method === "session/load");
  const origLoadKill = hungLoad.child.kill.bind(hungLoad.child);
  hungLoad.child.kill = (...args) => {
    loadKills += 1;
    return origLoadKill(...args);
  };
  const loadAgent = new GrokAgent(acpSpec(), () => hungLoad.child);
  try {
    await assert.rejects(
      () => loadAgent.start({ vendorSessionId: "prev-1", handshakeTimeoutMs: 40 }),
      /timed out during session\/load/i,
    );
    assert.equal(hungLoad.seen.some((m) => m.method === "session/new"), false, "session/load timeout must not fall back into another 30s session/new");
    assert.ok(loadKills >= 1, "timed-out session/load must dispose and kill the child");
  } finally {
    loadAgent.dispose();
  }
});

test("R2: child.stdin EPIPE errors fail pending requests cleanly without an uncaught exception", async () => {
  const vendor = fakeAcpVendor((message) => message.method === "session/prompt");
  const agent = new GrokAgent(acpSpec(), () => vendor.child);
  try {
    await agent.start();
    const pending = agent.prompt("run");
    await settle();
    const epipe = Object.assign(new Error("write EPIPE"), { code: "EPIPE" });
    vendor.child.stdin.emit("error", epipe);
    await assert.rejects(() => pending, /EPIPE/);
  } finally {
    agent.dispose();
  }

  const computerHost = readSource("electron", "computer-host.ts");
  const helperFn = computerHost.slice(computerHost.indexOf("function ensureMacHelper"), computerHost.indexOf("const MAC_HELPER_TIMEOUT_MS"));
  assert.match(helperFn, /child\.stdin\.on\("error"/);
});

test("R3: failed atomic writes unlink temp files and sweepStaleUserData removes aged *.json.tmp-* files", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "workhorse-atomic-clean-"));
  try {
    const syncFile = path.join(dir, "sync.json");
    const realWriteFileSync = fs.writeFileSync;
    (fs as { writeFileSync: typeof fs.writeFileSync }).writeFileSync = ((...args: Parameters<typeof fs.writeFileSync>) => {
      if (typeof args[0] === "number") {
        throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
      }
      return realWriteFileSync(...args);
    }) as typeof fs.writeFileSync;
    try {
      assert.throws(() => atomicWriteJson(syncFile, { ok: true }), /ENOSPC/);
    } finally {
      (fs as { writeFileSync: typeof fs.writeFileSync }).writeFileSync = realWriteFileSync;
    }
    assert.deepEqual(fs.readdirSync(dir).filter((name) => name.includes(".tmp-")), []);

    const asyncFile = path.join(dir, "async.json");
    const realOpen = fs.promises.open;
    (fs.promises as { open: typeof realOpen }).open = (async (...args: Parameters<typeof realOpen>) => {
      const handle = await realOpen(...args);
      handle.sync = async () => {
        throw Object.assign(new Error("EIO: i/o error"), { code: "EIO" });
      };
      return handle;
    }) as typeof realOpen;
    try {
      await assert.rejects(() => atomicWriteTextAsync(asyncFile, '{"ok":true}'), /EIO/);
    } finally {
      (fs.promises as { open: typeof realOpen }).open = realOpen;
    }
    assert.deepEqual(fs.readdirSync(dir).filter((name) => name.includes(".tmp-")), []);

    const now = Date.now();
    const oldTemp = path.join(dir, "workhorse-drafts.json.tmp-999-1");
    const freshTemp = path.join(dir, "workhorse-drafts.json.tmp-999-2");
    fs.writeFileSync(oldTemp, "stale", "utf8");
    fs.writeFileSync(freshTemp, "active", "utf8");
    const twoHoursAgo = new Date(now - 2 * 60 * 60 * 1000);
    fs.utimesSync(oldTemp, twoHoursAgo, twoHoursAgo);
    const swept = sweepStaleUserData(dir, { now });
    assert.ok(swept.removed.includes("workhorse-drafts.json.tmp-999-1"));
    assert.equal(fs.existsSync(oldTemp), false);
    assert.equal(fs.existsSync(freshTemp), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("R4: writeBridgeRecord writes atomically and watchPeerInbox prunes removed request names", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "workhorse-peer-clean-"));
  try {
    const stateFile = path.join(dir, "workhorse-state.json");
    const record = writeBridgeRecord(stateFile, { url: "http://127.0.0.1:8123", token: "tok" });
    assert.deepEqual(fs.readdirSync(dir).filter((name) => name.includes(".tmp-")), []);

    const reqFile = path.join(record.inbox, "ask-1.req.json");
    const resFile = path.join(record.inbox, "ask-1.res.json");
    let handled = 0;
    let triggerScan: (() => void) | undefined;
    const stop = watchPeerInbox(
      record.inbox,
      async (ask) => {
        handled += 1;
        return { text: `ok:${ask.message}:${handled}` };
      },
      {
        watch: () => ({ close: () => {}, on: () => {} }),
        schedule: (tick) => {
          triggerScan = tick;
          return () => {};
        },
      },
    );
    try {
      fs.writeFileSync(reqFile, JSON.stringify({ action: "ask", message: "first" }), "utf8");
      triggerScan?.();
      await settle();
      assert.equal(handled, 1);
      assert.match(fs.readFileSync(resFile, "utf8"), /ok:first:1/);

      // Re-scanning while the request file is still present must not double-handle it.
      triggerScan?.();
      await settle();
      assert.equal(handled, 1);

      // Removing the request file prunes it from `seen`; a fresh request with the same name runs again.
      fs.unlinkSync(reqFile);
      fs.unlinkSync(resFile);
      triggerScan?.();
      fs.writeFileSync(reqFile, JSON.stringify({ action: "ask", message: "second" }), "utf8");
      triggerScan?.();
      await settle();
      assert.equal(handled, 2);
      assert.match(fs.readFileSync(resFile, "utf8"), /ok:second:2/);
    } finally {
      stop();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("DGX Spark on-demand router support: keepalive comments, SSE error events, private timeouts, and catalog", async () => {
  assert.equal(isPrivateOrTailnetHost("https://go7-dgx-spark.taila81b51.ts.net/v1"), true);
  assert.equal(isPrivateOrTailnetHost("http://127.0.0.1:8788/v1"), true);
  assert.equal(isPrivateOrTailnetHost("http://192.168.1.205:8796/v1"), true);
  assert.equal(isPrivateOrTailnetHost("http://100.100.1.2/v1"), true);
  assert.equal(isPrivateOrTailnetHost("https://api.openai.com/v1"), false);
  assert.equal(isPrivateOrTailnetHost("https://openrouter.ai/api/v1"), false);
  assert.equal(isPrivateOrTailnetHost("not-a-url"), false);

  assert.equal(knownContextWindow("deepseek-v4-flash-0731"), 524_288);
  assert.equal(draftFromProvider(findProvider("dgx-spark")!).model, "qwen3.8-27b");

  // SSE comment keepalives keep a cold-swapping stream alive past idleTimeoutMs
  // without polluting the streamed reply.
  const keepaliveFetch: typeof fetch = async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        setTimeout(() => {
          controller.enqueue(encoder.encode(": loading deepseek-v4-flash-0731\n\n"));
        }, 25);
        setTimeout(() => {
          controller.enqueue(encoder.encode(": loading deepseek-v4-flash-0731\n\n"));
        }, 55);
        setTimeout(() => {
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Ready"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'));
          controller.close();
        }, 85);
      },
    });
    return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
  };
  const coldResult = await streamCustomHttp(
    CUSTOM_CONFIG,
    { messages: [{ role: "user", text: "hi" }], idleTimeoutMs: 50 },
    {},
    keepaliveFetch,
  );
  assert.equal(coldResult.text, "Ready");

  const sseErrorFetch: typeof fetch = async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(": loading deepseek-v4-flash-0731\n\n"));
        controller.enqueue(encoder.encode('data: {"error":{"type":"render_busy","message":"Spark is rendering."}}\n\n'));
        controller.close();
      },
    });
    return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
  };
  await assert.rejects(
    () => streamCustomHttp(CUSTOM_CONFIG, { messages: [{ role: "user", text: "hi" }], idleTimeoutMs: 200 }, {}, sseErrorFetch),
    /Spark is rendering/,
  );

  const imgAttachment = { id: "img1", name: "shot.png", mimeType: "image/png", data: "AAAA" };
  const sanitized = sanitizeCustomHistoryMessages([
    { role: "user", text: "old failed prompt", images: [imgAttachment] },
    {
      role: "assistant",
      text: 'Custom agent failed: Custom model HTTP 404: the model or the path was not found — {"error":{"type":"model_not_found"}}',
    },
    { role: "assistant", text: "Cursor agent failed: Authentication required" },
    { role: "user", text: "valid question", images: [imgAttachment] },
    { role: "assistant", text: "valid answer" },
    { role: "user", text: "unanswered failed prompt" },
    { role: "assistant", text: "Stopped." },
    { role: "user", text: "current live prompt" },
  ]);
  assert.deepEqual(sanitized, [
    { role: "user", text: "old failed prompt", images: [imgAttachment] },
    { role: "user", text: "valid question", images: [imgAttachment] },
    { role: "assistant", text: "valid answer" },
  ]);

  const httpPrefaceTurn1 = buildSessionPreface({
    sessionId: "sess_test",
    cwd: "",
    folders: [],
    references: [],
    surface: "http",
    mode: "always-approve",
    sandbox: "off",
    computer: "on",
    desk: {
      title: "Test Chat",
      sidebar: "DGX Spark · High",
      preview: "Custom agent failed: Custom model HTTP 404: model_not_found",
    },
  });
  const httpPrefaceTurn2 = buildSessionPreface({
    sessionId: "sess_test",
    cwd: "",
    folders: [],
    references: [],
    surface: "http",
    mode: "always-approve",
    sandbox: "off",
    computer: "on",
    desk: {
      title: "Test Chat",
      sidebar: "DGX Spark · High",
      preview: "Completely different follow-up reply text",
    },
  });
  assert.equal(httpPrefaceTurn1, httpPrefaceTurn2);
  assert.equal(httpPrefaceTurn1.includes("Custom agent failed"), false);

  const mcpPreface = buildSessionPreface({
    sessionId: "sess_test",
    cwd: "",
    folders: [],
    references: [],
    surface: "mcp",
    desk: {
      title: "Test Chat",
      sidebar: "Grok · High",
      preview: "Latest reply snippet",
    },
  });
  assert.match(mcpPreface, /Preview \(last message snippet\): Latest reply snippet/);
});

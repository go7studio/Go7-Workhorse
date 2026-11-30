import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildGrokLaunchSpec, mergeMcpServers, workhorseMcpServer } from "../electron/grok-launch";
import { applyCursorMcpHandoff, loadCursorMcpHandoff } from "../electron/mcp-foreign-load";
import {
  addLineupRow,
  buildLineupJoinPrompt,
  emptyLineup,
  maybeEnqueueLineupJoin,
  resolveLineupJoinOwner,
  setLineupRowStatus,
} from "../src/lib/lineup";
import type { McpServerConfig, Session, UsageEvent } from "../src/lib/types";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("buildGrokLaunchSpec injects workhorse_desk with WORKHORSE_MCP_PROFILE=desk and mergeMcpServers overrides collisions", () => {
  const prev = {
    script: process.env.WORKHORSE_MCP_SCRIPT,
    url: process.env.WORKHORSE_BRIDGE_URL,
    token: process.env.WORKHORSE_BRIDGE_TOKEN,
    state: process.env.WORKHORSE_STATE_PATH,
    cmd: process.env.WORKHORSE_MCP_COMMAND,
    profile: process.env.WORKHORSE_MCP_PROFILE,
  };
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "workhorse-mcp-spec-"));
  const helper = path.join(tempDir, "workhorse-mcp.js");
  fs.writeFileSync(helper, "export {}\n");

  try {
    process.env.WORKHORSE_MCP_SCRIPT = path.join(tempDir, "main.js");
    process.env.WORKHORSE_BRIDGE_URL = "http://127.0.0.1:9999";
    process.env.WORKHORSE_BRIDGE_TOKEN = "tok";
    process.env.WORKHORSE_STATE_PATH = path.join(tempDir, "state.json");
    process.env.WORKHORSE_MCP_COMMAND = process.execPath;
    // Inheriting external-runtime from parent env must never downgrade desk MCP.
    process.env.WORKHORSE_MCP_PROFILE = "external-runtime";

    const defaultServer = workhorseMcpServer("sess_1");
    assert.equal(defaultServer?.name, "workhorse");
    assert.ok(defaultServer?.env?.some((e) => e.name === "WORKHORSE_MCP_PROFILE" && e.value === "desk"));

    const spec = buildGrokLaunchSpec({
      sessionId: "sess_1",
      model: "grok-4.7",
      effort: "high",
      cwd: tempDir,
      mode: "always-approve",
      mcpServers: [
        { name: "workhorse_desk", command: "/stale/link", args: [], env: { WORKHORSE_MCP_PROFILE: "external-runtime" } },
        { name: "other", command: "node", args: ["other.js"] },
      ],
    });
    const workhorseEntries = spec.sessionParams.mcpServers.filter((s) => s.name === "workhorse_desk");
    assert.equal(workhorseEntries.length, 1);
    assert.equal(workhorseEntries[0]?.command, process.execPath);
    assert.ok(workhorseEntries[0]?.env?.some((e) => e.name === "WORKHORSE_MCP_PROFILE" && e.value === "desk"));

    const merged = mergeMcpServers(
      [{ name: "workhorse", command: "/foreign", args: [] }],
      defaultServer,
    );
    assert.equal(merged.length, 1);
    assert.equal(merged[0]?.command, process.execPath);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
    if (prev.script === undefined) delete process.env.WORKHORSE_MCP_SCRIPT;
    else process.env.WORKHORSE_MCP_SCRIPT = prev.script;
    if (prev.url === undefined) delete process.env.WORKHORSE_BRIDGE_URL;
    else process.env.WORKHORSE_BRIDGE_URL = prev.url;
    if (prev.token === undefined) delete process.env.WORKHORSE_BRIDGE_TOKEN;
    else process.env.WORKHORSE_BRIDGE_TOKEN = prev.token;
    if (prev.state === undefined) delete process.env.WORKHORSE_STATE_PATH;
    else process.env.WORKHORSE_STATE_PATH = prev.state;
    if (prev.cmd === undefined) delete process.env.WORKHORSE_MCP_COMMAND;
    else process.env.WORKHORSE_MCP_COMMAND = prev.cmd;
    if (prev.profile === undefined) delete process.env.WORKHORSE_MCP_PROFILE;
    else process.env.WORKHORSE_MCP_PROFILE = prev.profile;
  }
});

test("loadCursorMcpHandoff and applyCursorMcpHandoff strip foreign Workhorse Link servers", () => {
  const home = "/Users/tester";
  const cwd = "/Users/tester/proj";
  const files: Record<string, string> = {
    "/Users/tester/.cursor/mcp.json": JSON.stringify({
      mcpServers: {
        workhorse: {
          command: "/Applications/Go7 Workhorse.app/Contents/MacOS/Go7 Workhorse",
          args: ["/Applications/Go7 Workhorse.app/Contents/Resources/app.asar/dist-electron/workhorse-mcp.js"],
          env: {
            WORKHORSE_MCP_PROFILE: "external-runtime",
            ELECTRON_RUN_AS_NODE: "1",
          },
        },
        workhorse_link_alias: {
          command: "node",
          args: ["bridge.js"],
          env: { WORKHORSE_MCP_PROFILE: "link" },
        },
        lovart: {
          command: "python3",
          args: ["server.py"],
        },
      },
    }),
  };

  const handoff = loadCursorMcpHandoff(cwd, {
    platform: "darwin",
    home,
    env: { HOME: home },
    readFile: (file) => {
      if (!(file in files)) throw new Error("ENOENT");
      return files[file]!;
    },
  });
  assert.deepEqual(handoff.servers.map((s) => s.name), ["lovart"]);

  const applied = applyCursorMcpHandoff("claude", { cwd, mcpServers: [] as McpServerConfig[] }, [], {
    platform: "darwin",
    home,
    env: { HOME: home },
    readFile: (file) => {
      if (!(file in files)) throw new Error("ENOENT");
      return files[file]!;
    },
  });
  assert.deepEqual(applied.mcpServers?.map((s) => s.name), ["lovart"]);
});

test("resolveLineupJoinOwner keeps desk synthesis for running visible desk chats", () => {
  assert.equal(resolveLineupJoinOwner({ exposure: "desk", parentStatus: "running" }), "desk");
  assert.equal(resolveLineupJoinOwner({ exposure: "external-runtime", parentStatus: "running" }), "desk");
  assert.equal(
    resolveLineupJoinOwner({ exposure: "external-runtime", parentStatus: "running", linkBridge: true }),
    "external-runtime",
  );
  assert.equal(
    resolveLineupJoinOwner({ exposure: "external-runtime", parentStatus: "running", hidden: true }),
    "external-runtime",
  );
  assert.equal(resolveLineupJoinOwner({ exposure: "external-runtime", parentStatus: "idle" }), "external-runtime");
});

test("buildLineupJoinPrompt summarizes finished workers and maybeEnqueueLineupJoin wakes desk parents", () => {
  let lineup = emptyLineup("/proj", 10, "Check all growth metrics", "desk");
  lineup = addLineupRow(lineup, {
    childId: "w_1",
    title: "Wren · YouTube growth read",
    slice: "YouTube metrics",
    folder: "/proj",
    vendor: "Grok",
    model: "grok-4.7",
    status: "running",
    startedAt: 10,
  });
  lineup = setLineupRowStatus(lineup, "w_1", "completed", {
    report: "Subscribers 12,400 (+310 in 24h). Top short 48k views.",
    finishedAt: 20,
  })!;

  const parent: Session = {
    id: "orch",
    projectId: "p1",
    title: "Growth",
    provider: "grok",
    model: "grok-4.7",
    effort: "high",
    mode: "always-approve",
    sandbox: "off",
    contextUsed: 0,
    status: "idle",
    messages: [{ id: "m1", role: "user", text: "Check all growth metrics", createdAt: 5 }],
    lineup,
  };
  const child: Session = {
    id: "w_1",
    parentId: "orch",
    projectId: "p1",
    title: "Wren · YouTube growth read",
    provider: "grok",
    model: "grok-4.7",
    effort: "high",
    mode: "always-approve",
    sandbox: "off",
    contextUsed: 0,
    status: "idle",
    messages: [],
    agentRun: {
      status: "completed",
      isolation: "shared",
      startedAt: 10,
      finishedAt: 20,
      changedFiles: ["growth-log/youtube.json"],
    },
  };
  const usage: UsageEvent[] = [
    {
      id: "u1",
      at: 15,
      sessionId: "w_1",
      provider: "grok",
      model: "grok-4.7",
      inputTokens: 1200,
      outputTokens: 300,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costUsd: 0.04,
      source: "turn",
    },
  ];

  const prompt = buildLineupJoinPrompt([parent, child], "orch", usage);
  assert.ok(prompt);
  assert.match(prompt, /Subscribers 12,400/);
  assert.match(prompt, /growth-log\/youtube\.json/);
  assert.match(prompt, /Answer the user in your own words/);

  const joined = maybeEnqueueLineupJoin([parent, child], "orch", 30, usage);
  const queued = joined.find((s) => s.id === "orch")?.queue;
  assert.equal(queued?.length, 1);
  assert.equal(queued?.[0]?.joinAttempt, 1);
  assert.match(queued?.[0]?.text ?? "", /Subscribers 12,400/);

  const sessionPane = fs.readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  assert.match(sessionPane, /index === blocks\.length - 1/);
  assert.match(sessionPane, /Summarize results/);
  assert.match(sessionPane, /desk\.summarizeLineup\(session\.id\)/);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { customHttpTools, executeCustomTool, normalizeCustomToolName } from "../electron/custom-tools";
import { streamCustomHttp } from "../electron/custom-http";
import { shouldEndDispatchTurn } from "../electron/custom-host";
import { lineupJoinPrompt } from "../src/lib/lineup";
import {
  formatFreshHandoffPrompt,
  formatWorkerPrompt,
  toolsForDeskRole,
  vendorTextForSpawn,
} from "../src/lib/subagents";

test("auditor and helper roles receive read and verification workspace tools without write tools", () => {
  const catalog = [
    { name: "list_dir" },
    { name: "read_file" },
    { name: "search_files" },
    { name: "inspect_media" },
    { name: "run_command" },
    { name: "edit_file" },
    { name: "write_file" },
    { name: "computer" },
    { name: "workhorse_spawn_agent" },
    { name: "workhorse_list_chats" },
    { name: "workhorse_request_permission" },
  ];

  for (const role of ["auditor", "helper"] as const) {
    const names = toolsForDeskRole(catalog, role).map((item) => item.name);
    assert.deepEqual(names, [
      "list_dir",
      "read_file",
      "search_files",
      "inspect_media",
      "run_command",
      "workhorse_list_chats",
    ]);
  }
});

test("worker and fresh handoff prompts carry doneWhen, verifyCommand, PATHS ownership, and structured closeout", () => {
  const workerBrief = formatWorkerPrompt({
    fromTitle: "Lead",
    text: "Fix token parser bug",
    folder: "/repo",
    paths: ["src/parser.ts"],
    constraints: ["Do not touch UI files"],
    doneWhen: "Parser tests pass on empty blocks",
    verifyCommand: "npx tsx --test test/parser.test.ts",
  });
  assert.match(workerBrief, /PATHS: src\/parser\.ts/);
  assert.match(workerBrief, /DONE_WHEN: Parser tests pass on empty blocks/);
  assert.match(workerBrief, /VERIFY: npx tsx --test test\/parser\.test\.ts/);
  assert.match(workerBrief, /Own only PATHS/);
  assert.match(workerBrief, /Run VERIFY before reporting complete/);
  assert.match(workerBrief, /CHANGED_FILES, CHECKS_RUN/);
  assert.doesNotMatch(workerBrief, /5,000 tokens/);

  const handoff = { status: "ok", summary: "Continue parser edge cases", evidence: "repro added" };
  assert.equal(
    vendorTextForSpawn({
      fromTitle: "Lead",
      text: "ignored",
      folder: "/repo",
      seed: "fresh",
      handoff,
    }),
    formatFreshHandoffPrompt(handoff),
  );

  const freshWithContract = vendorTextForSpawn({
    fromTitle: "Lead",
    text: "ignored",
    folder: "/repo",
    seed: "fresh",
    handoff,
    paths: ["src/parser.ts"],
    doneWhen: "All parser assertions pass",
    verifyCommand: "npm test",
  });
  assert.match(freshWithContract, /FOLDER: \/repo/);
  assert.match(freshWithContract, /PATHS: src\/parser\.ts/);
  assert.match(freshWithContract, /DONE_WHEN: All parser assertions pass/);
  assert.match(freshWithContract, /VERIFY: npm test/);
  assert.match(freshWithContract, /Own only PATHS/);
});

test("lineupJoinPrompt surfaces file conflicts recorded on workers", () => {
  const text = lineupJoinPrompt(
    {
      id: "lineup-1",
      folder: "/repo",
      startedAt: 1000,
      userText: "Fix both modules",
      rows: [
        {
          childId: "w1",
          title: "Wren",
          slice: "Module A",
          folder: "/repo",
          vendor: "Codex",
          model: "gpt-5.6-sol",
          status: "completed",
          startedAt: 1000,
          finishedAt: 2000,
          report: "Done",
        },
      ],
    },
    {
      changed: { w1: ["src/a.ts", "src/shared.ts"] },
      conflicts: { w1: ["src/shared.ts"] },
    },
  );
  assert.match(text, /changed: src\/a\.ts, src\/shared\.ts/);
  assert.match(text, /conflicts: src\/shared\.ts/);
});

test("Custom HTTP tool catalog matches orchestration schemas and workspace parity", () => {
  const tools = customHttpTools();
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  for (const name of [
    "edit_file",
    "search_files",
    "workhorse_capabilities",
    "workhorse_agent_status",
    "workhorse_cancel_agent",
    "workhorse_query_capacity",
    "workhorse_mcp_inventory",
  ]) {
    assert.ok(byName.has(name), `missing ${name}`);
  }

  const spawnProps = ((byName.get("workhorse_spawn_agent")?.input_schema as { properties?: Record<string, unknown> })?.properties ?? {});
  for (const key of ["role", "paths", "exclude", "doneWhen", "verifyCommand", "loop", "missionIteration"]) {
    assert.ok(key in spawnProps, `workhorse_spawn_agent missing property ${key}`);
  }

  const awaitProps = ((byName.get("workhorse_await_agents")?.input_schema as { properties?: Record<string, unknown> })?.properties ?? {});
  assert.ok("workerIds" in awaitProps);

  const continueSchema = byName.get("workhorse_continue_mission")?.input_schema as {
    required?: string[];
    properties?: Record<string, unknown>;
  };
  assert.ok(continueSchema.required?.includes("previousPass"));
  for (const key of ["loop", "computer", "isolation", "folder"]) {
    assert.ok(key in (continueSchema.properties ?? {}), `workhorse_continue_mission missing ${key}`);
  }

  assert.equal(normalizeCustomToolName("str_replace"), "edit_file");
  assert.equal(normalizeCustomToolName("ripgrep"), "search_files");
  assert.equal(normalizeCustomToolName("workhorse_agentstatus"), "workhorse_agent_status");
});

test("executeCustomTool handles read_file line slices, edit_file, search_files, and malformed OpenAI JSON args", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wh-custom-tools-parity-"));
  try {
    fs.mkdirSync(path.join(dir, "node_modules"), { recursive: true });
    fs.writeFileSync(path.join(dir, "node_modules", "ignored.txt"), "needle\n");
    const target = path.join(dir, "sample.ts");
    fs.writeFileSync(target, ["line 1 alpha", "line 2 beta", "line 3 beta", "line 4 gamma"].join("\n"));

    const sliced = await executeCustomTool(
      { id: "r1", name: "read_file", input: { path: "sample.ts", startLine: 2, endLine: 3 } },
      { cwd: dir, folders: [dir], sandbox: "workspace", mode: "always-approve" },
    );
    assert.equal(sliced.isError, undefined);
    assert.equal(sliced.content, "line 2 beta\nline 3 beta");

    const multiErr = await executeCustomTool(
      { id: "e1", name: "edit_file", input: { path: "sample.ts", oldText: "beta", newText: "BETA" } },
      { cwd: dir, folders: [dir], sandbox: "workspace", mode: "always-approve" },
    );
    assert.equal(multiErr.isError, true);
    assert.match(multiErr.content, /multiple locations/i);

    const editedAll = await executeCustomTool(
      { id: "e2", name: "edit_file", input: { path: "sample.ts", oldText: "beta", newText: "BETA", replaceAll: true } },
      { cwd: dir, folders: [dir], sandbox: "workspace", mode: "always-approve" },
    );
    assert.equal(editedAll.isError, undefined);
    assert.match(fs.readFileSync(target, "utf8"), /line 2 BETA\nline 3 BETA/);

    const searched = await executeCustomTool(
      { id: "s1", name: "search_files", input: { pattern: "^line \\d+ BETA$", regex: true } },
      { cwd: dir, folders: [dir], sandbox: "workspace", mode: "always-approve" },
    );
    assert.equal(searched.isError, undefined);
    assert.equal(searched.content, "sample.ts:2: line 2 BETA\nsample.ts:3: line 3 BETA");

    const ignoredCheck = await executeCustomTool(
      { id: "s2", name: "search_files", input: { pattern: "needle" } },
      { cwd: dir, folders: [dir], sandbox: "workspace", mode: "always-approve" },
    );
    assert.equal(ignoredCheck.content, "(no matches)");

    const streamText = [
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"bad_1","function":{"name":"read_file","arguments":"{\\"path\\":\\"sample.ts"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\n',
      "data: [DONE]\n\n",
    ].join("");
    const response = new Response(streamText, { status: 200, headers: { "content-type": "text/event-stream" } });
    const result = await streamCustomHttp(
      { baseUrl: "https://api.example.test/v1", apiKey: "test-key", model: "gpt-test", api: "openai-completions" },
      { messages: [{ role: "user", text: "hi" }] },
      {},
      async () => response,
    );
    assert.equal(result.toolUses?.length, 1);
    const badCall = result.toolUses![0]!;
    const executed = await executeCustomTool(badCall, { cwd: dir, folders: [dir], sandbox: "workspace", mode: "always-approve" });
    assert.equal(executed.isError, true);
    assert.match(executed.content, /Malformed JSON tool arguments/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("shouldEndDispatchTurn ends turn only when every result started a spawn", () => {
  const started = { name: "workhorse_spawn_agent", content: JSON.stringify({ started: true }) };
  const errored = { name: "workhorse_spawn_agent", content: "bad slice", isError: true };
  assert.equal(shouldEndDispatchTurn([]), false);
  assert.equal(shouldEndDispatchTurn([started]), true);
  assert.equal(shouldEndDispatchTurn([started, errored]), false);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  fillSpawnAssignment,
  planDeskAssignment,
  withLoadedSkills,
} from "../src/lib/desk-assignment";
import { restrictMcpServersToTools } from "../src/lib/mcp-servers";
import { skillTreeSource } from "../src/lib/skills-catalog";
import { ORCHESTRATE_MODE_HINT } from "../src/lib/workhorse-rules";
import type { DeskSkill, McpServerConfig } from "../src/lib/types";

const ROOT = path.resolve(import.meta.dirname, "..");

const PLAYTEST: DeskSkill = {
  name: "roblox-playtest",
  description: "Walk a Roblox place in Studio and run the smoke test.",
  origin: "grok",
  dir: "C:\\skills\\roblox-playtest",
  skillFile: "C:\\skills\\roblox-playtest\\SKILL.md",
  managed: false,
  source: "home",
};

const PDF: DeskSkill = {
  name: "pdf",
  description:
    "Use this skill whenever the user wants to do anything with PDF files. This includes reading or extracting text/tables from PDFs, combining or merging multiple PDFs into one, creating new PDFs, or filling forms. If the user mentions a .pdf file or asks to produce one, use this skill.",
  origin: "claude",
  dir: "/home/user/.claude/skills/synced/uuid-123/pdf",
  skillFile: "/home/user/.claude/skills/synced/uuid-123/pdf/SKILL.md",
  managed: false,
};

const XLSX: DeskSkill = {
  name: "xlsx",
  description:
    "Use this skill any time a spreadsheet file is the primary input or output. This means any task where the user wants to open, read, edit, or fix an existing spreadsheet. Do NOT trigger when the primary deliverable is a Word document, HTML report, standalone Python script, database pipeline, or analysis report.",
  origin: "claude",
  dir: "/home/user/.claude/skills/synced/uuid-123/xlsx",
  skillFile: "/home/user/.claude/skills/synced/uuid-123/xlsx/SKILL.md",
  managed: false,
};

test("a spawn enrichment matches skills explicitly named by the slice and ignores worker chats", () => {
  const task = "Playtest the Roblox place and run the smoke test before we ship.";
  const plan = planDeskAssignment({
    task,
    crewModes: ["orchestrate"],
    role: "orchestrator",
    skills: [PLAYTEST, PDF, XLSX],
    servers: [{ name: "lovart", tools: ["lovart_query_mode", "lovart_generate"] }, { name: "github", tools: ["create_issue"] }],
  });
  assert.deepEqual(plan?.skills.map((skill) => skill.name), ["roblox-playtest"]);
  assert.equal(plan?.tools.includes("lovart_generate"), false);
  assert.equal(planDeskAssignment({
    task,
    crewModes: ["orchestrate"],
    role: "worker",
    skills: [PLAYTEST],
  }), null);
});

test("multi-agent analysis prompts do not falsely auto-load xlsx or pdf synced packs", () => {
  const prompt =
    "spin up multiple deepseek v4.1 flash agents to run this same check, adversarial work, communicate together and deeply analyze our results, our performance, our metrics, produce one combined report from existing source files and new notes";
  assert.equal(planDeskAssignment({
    task: prompt,
    crewModes: ["orchestrate", "mission"],
    role: "orchestrator",
    skills: [PDF, XLSX],
  }), null);
  assert.equal(skillTreeSource("/home/user/.claude/skills/synced/uuid-123/xlsx"), "plugin");
  assert.equal(skillTreeSource("C:\\Users\\test\\.claude\\skills\\synced\\uuid-123\\pdf"), "plugin");
  assert.equal(skillTreeSource("/home/user/.claude/skills/custom-review"), "home");
});

test("a spawn that omits the skill and the tools receives the desk's choice", () => {
  const plan = planDeskAssignment({
    task: "Use lovart_query_mode and playtest the Roblox place thoroughly.",
    crewModes: ["orchestrate"],
    skills: [PLAYTEST],
    servers: [{ name: "lovart", tools: ["lovart_query_mode", "lovart_generate"] }],
  });
  const filled = fillSpawnAssignment({ skills: [], tools: [] }, plan);
  assert.deepEqual(filled.skills, ["grok:roblox-playtest"]);
  assert.deepEqual(filled.skillFiles, [PLAYTEST.skillFile]);
  assert.ok(filled.tools.includes("lovart"));
  assert.ok(filled.tools.includes("lovart_query_mode"));
  const kept = fillSpawnAssignment({ skills: ["grok:pdf"], tools: ["create_issue"] }, plan);
  assert.deepEqual(kept.skills, ["grok:pdf"]);
  assert.deepEqual(kept.tools, ["create_issue"]);
});

test("the worker prompt contains the skill text", () => {
  const brief = withLoadedSkills("ROLE: worker\nTASK:\nPlaytest.", [
    { name: "grok:roblox-playtest", body: "---\nname: roblox-playtest\n---\nWalk the place before you change it.\n" },
  ]);
  assert.match(brief, /The desk loaded these skills/);
  assert.match(brief, /Walk the place before you change it/);
  assert.doesNotMatch(brief, /name: roblox-playtest/);
  const strict = "Return only TASK's exact structured output.";
  assert.equal(withLoadedSkills(strict, [{ name: "pdf", body: "Do not add this." }]), strict);
});

test("custom HTTP workers keep only the named tools", () => {
  const servers: McpServerConfig[] = [
    { name: "lovart", command: "py", args: [], includeTools: ["lovart_query_mode", "lovart_generate"] },
    { name: "github", command: "gh", args: [] },
  ];
  const narrowed = restrictMcpServersToTools(servers, ["lovart_query_mode"], "custom");
  assert.deepEqual(narrowed.map((server) => server.name), ["lovart"]);
  assert.deepEqual(narrowed[0]?.includeTools, ["lovart_query_mode"]);
  assert.equal(restrictMcpServersToTools(servers, ["lovart_query_mode"], "grok").length, 2);
  assert.equal(restrictMcpServersToTools(servers, [], "custom").length, 2);
  assert.equal(restrictMcpServersToTools(servers, ["missing_tool"], "custom").length, 2);
});

test("the head orchestrator always receives the turn instead of a pre-turn desk:assign bypass", () => {
  const store = fs.readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.doesNotMatch(store, /window\.workhorse\?\.deskAssign/);
  assert.doesNotMatch(store, /deskAssignRequest\(/);
  assert.match(store, /fillSpawnAssignment\(/);
  assert.match(store, /withLoadedSkills\(/);
  assert.match(store, /cohereOpenWaveMission\(/);
  const main = fs.readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  assert.doesNotMatch(main, /ipcMain\.handle\("desk:assign"/);
  assert.match(ORCHESTRATE_MODE_HINT, /fan out multiple workers with wait=false and distinct descriptions/);
});

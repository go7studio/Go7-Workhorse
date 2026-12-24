import type { CrewMode, DeskSkill } from "./types";
import { suggestDeskSkills } from "./skill-suggestions";
import { skillBodyFromMarkdown } from "./skills-catalog";
import type { DeskRole } from "./workhorse-rules";

/**
 * The desk's skill/tool enrichment for a spawned worker slice.
 *
 * The head orchestrator reads the user's request and calls
 * workhorse_spawn_agent itself. When a spawn omits skills or narrowed MCP
 * tools that the slice explicitly named, fillSpawnAssignment fills them in
 * from this record.
 */
export type DeskToolServer = {
  name: string;
  tools?: readonly string[];
};

export type AssignedSkill = {
  origin: DeskSkill["origin"];
  name: string;
  file: string;
};

export type DeskAssignment = {
  skills: AssignedSkill[];
  /** Tool names the slice named. Empty means the desk did not narrow tools. */
  tools: string[];
  /** Server names the slice named. */
  servers: string[];
};

const SKILL_BODY_CAP = 6_000;

export function toolsForSlice(
  task: string,
  skills: readonly Pick<DeskSkill, "name" | "description">[],
  servers: readonly DeskToolServer[] = [],
): { tools: string[]; servers: string[] } {
  const hay = `${task}\n${skills.map((skill) => `${skill.name} ${skill.description}`).join("\n")}`.toLowerCase();
  const tools: string[] = [];
  const named: string[] = [];
  for (const server of servers) {
    const name = server.name.trim();
    if (!name) continue;
    if (hay.includes(name.toLowerCase())) named.push(name);
    for (const tool of server.tools ?? []) {
      const trimmed = tool.trim();
      if (trimmed && hay.includes(trimmed.toLowerCase())) tools.push(trimmed);
    }
  }
  return { tools: [...new Set(tools)], servers: [...new Set(named)] };
}

export function planDeskAssignment(input: {
  task: string;
  crewModes?: CrewMode | CrewMode[] | readonly string[] | null;
  role?: DeskRole;
  skills?: readonly DeskSkill[];
  servers?: readonly DeskToolServer[];
  suggestFromWording?: boolean;
}): DeskAssignment | null {
  const task = input.task.trim();
  if (!task) return null;
  const role = input.role ?? "orchestrator";
  const blocked = role === "worker" || role === "auditor" || role === "helper";
  const catalog = input.suggestFromWording === false ? [] : [...(input.skills ?? [])];
  const matched = blocked ? [] : suggestDeskSkills(catalog, task, 2, { requireNameMatch: true });
  const slice = toolsForSlice(task, matched, input.servers ?? []);
  if (matched.length === 0 && slice.tools.length === 0 && slice.servers.length === 0) return null;
  return {
    skills: matched.map((skill) => ({ origin: skill.origin, name: skill.name, file: skill.skillFile })),
    tools: slice.tools,
    servers: slice.servers,
  };
}

/** A spawn that forgot the skill or the tool list still receives the desk's choice. */
export function fillSpawnAssignment(
  current: { skills: readonly string[]; tools: readonly string[] },
  plan: Pick<DeskAssignment, "skills" | "tools" | "servers"> | null,
): { skills: string[]; skillFiles: string[]; tools: string[] } {
  const namedSkills = current.skills.map((skill) => skill.trim()).filter(Boolean);
  const namedTools = current.tools.map((tool) => tool.trim()).filter(Boolean);
  if (!plan) return { skills: namedSkills, skillFiles: [], tools: namedTools };
  const skills = namedSkills.length > 0 ? namedSkills : plan.skills.map((skill) => `${skill.origin}:${skill.name}`);
  const skillFiles = namedSkills.length > 0 ? [] : plan.skills.map((skill) => skill.file);
  const tools = namedTools.length > 0 ? namedTools : [...new Set([...plan.servers, ...plan.tools])];
  return { skills, skillFiles, tools };
}

/** Put the skill text on the worker prompt so the worker does not have to go fetch it. */
export function withLoadedSkills(
  text: string,
  skills: readonly { name: string; body: string }[],
): string {
  if (/Return only (?:TASK's|the handoff's) exact structured output/.test(text)) return text;
  const blocks = skills
    .map((skill) => {
      const body = skillBodyFromMarkdown(skill.body).trim();
      if (!body) return "";
      const clipped = body.length > SKILL_BODY_CAP ? `${body.slice(0, SKILL_BODY_CAP)}\n…` : body;
      return `## ${skill.name}\n${clipped}`;
    })
    .filter(Boolean);
  if (blocks.length === 0) return text;
  return `${text}\n\nThe desk loaded these skills before this turn. Follow them. Do not skip this step.\n\n${blocks.join("\n\n")}`;
}

import { parseGoalInput } from "./goal";
import type { Command, DeskSkill, PermissionMode, ProviderId, SandboxProfile, SkillOrigin } from "./types";
import { capabilitiesFor } from "./provider-capabilities";

export const COMMANDS: Command[] = [
  { id: "new", name: "/new", hint: "Back to this project’s home", run: "new", aliases: ["/clear"] },
  { id: "project", name: "/project", hint: "Create a project", run: "project" },
  { id: "link", name: "/link", hint: "Link a folder to this project", run: "link" },
  { id: "providers", name: "/providers", hint: "Open vendor and model", run: "providers" },
  { id: "model", name: "/model", hint: "Switch model, e.g. /model grok-4.7", run: "model", aliases: ["/m"] },
  { id: "effort", name: "/effort", hint: "Brain level: low medium high extra", run: "effort" },
  { id: "compact", name: "/compact", hint: "Compress this chat’s context, optional keep-note", run: "compact", inputHint: "what to keep" },
  { id: "ask", name: "/ask", hint: "Ask before tools run", run: "mode:ask" },
  { id: "accept", name: "/accept-edits", hint: "Allow file edits without asking", run: "mode:accept-edits", aliases: ["/auto"] },
  { id: "always", name: "/always-approve", hint: "Skip ordinary permission prompts", run: "mode:always-approve" },
  { id: "plan", name: "/plan", hint: "Plan first — research only, then a reviewable plan", run: "mode:plan" },
  { id: "sandbox", name: "/sandbox", hint: "Sandbox: off, workspace, read-only, or strict", run: "sandbox", inputHint: "off | workspace | read-only | strict" },
  { id: "blender", name: "/blender", hint: "Optional. Hand Blender to the next turn. The 3D preview does not need it.", run: "blender", inputHint: "on | off | status" },
  { id: "demo", name: "/demo-permission", hint: "Show a permission prompt", run: "demo-permission" },
  { id: "theme", name: "/theme", hint: "Cycle light, dark, Workhorse, system", run: "theme", aliases: ["/t"] },
  { id: "settings", name: "/settings", hint: "Profile, connected LLMs, skills, workshop, bot knowledge, routing, learning, usage, watch", run: "settings", aliases: ["/config", "/preferences", "/prefs"] },
  { id: "rename", name: "/rename", hint: "Rename this chat", run: "rename", aliases: ["/title"], inputHint: "new title" },
  { id: "archive", name: "/archive", hint: "Archive this chat", run: "archive" },
  { id: "delete", name: "/delete", hint: "Delete this chat", run: "delete" },
  { id: "copy", name: "/copy", hint: "Copy the latest reply", run: "copy" },
  { id: "fork", name: "/fork", hint: "Branch this chat from the latest turn", run: "fork" },
  { id: "usage", name: "/usage", hint: "Token usage by vendor and model", run: "usage", aliases: ["/cost"] },
  { id: "watch", name: "/watch", hint: "Leftover, daily spend, and send holds", run: "watch" },
  { id: "schedule", name: "/schedule", hint: "Run later or repeat, e.g. /schedule every 30m check build", run: "schedule", inputHint: "[every] 30m prompt" },
  { id: "goal", name: "/goal", hint: "Set or manage a quiet Workhorse goal", run: "goal", inputHint: "objective | status | pause | resume | clear" },
  { id: "loop", name: "/loop", hint: "Run a bounded Workhorse goal loop", run: "goal", inputHint: "objective | status | pause | resume | clear" },
  { id: "quit", name: "/quit", hint: "Close Workhorse", run: "quit", aliases: ["/exit"] },
];

export const CODEX_SHELL_COMMANDS: Command[] = [
  { id: "codex-skills", name: "/skills", hint: "Ask Codex to use an installed skill", run: "vendor", source: "codex" },
  { id: "codex-review", name: "/review", hint: "Review the working tree", run: "vendor", source: "codex" },
];

export const CLAUDE_SHELL_COMMANDS: Command[] = [
  { id: "claude-skills", name: "/skills", hint: "Ask Claude to use an installed skill", run: "vendor", source: "claude" },
];

export function skillSlashName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, "-");
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

const WORKHORSE_PALETTE_NAMES = new Set(["desk", "setup", "workhorse-workshop-pack"]);

export function isWorkhorsePaletteSkill(skill: Pick<DeskSkill, "origin" | "name">): boolean {
  return skill.origin === "workhorse" && WORKHORSE_PALETTE_NAMES.has(skill.name.trim().toLowerCase());
}

export function commandsFromSkills(skills: DeskSkill[], run: Command["run"] = "skill"): Command[] {
  return skills.map((skill) => ({
    id: `skill-${skill.origin}-${skill.name}`,
    name: skillSlashName(skill.name),
    hint: skill.description || `${skill.origin} skill`,
    run,
    source: run === "grok" ? "grok" : "skill",
    skillOrigin: skill.origin,
    ...(skill.text?.trim() ? { skillBody: skill.text } : {}),
  }));
}

export function vendorSkillOrigin(provider?: ProviderId | string | null): SkillOrigin | undefined {
  if (provider === "grok" || provider === "codex" || provider === "claude" || provider === "cursor") return provider;
  if (provider === "custom") return "workhorse";
  return undefined;
}

export function invokeSkillPrompt(command: Command, typed: string): string {
  const rest = typed.replace(new RegExp(`^${command.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*`, "i"), "").trim();
  const name = command.name.replace(/^\//, "");
  return rest
    ? `Use the installed skill "${name}". Follow its SKILL.md exactly.\n\n${rest}`
    : `Use the installed skill "${name}". Follow its SKILL.md exactly.`;
}

export const GROK_SHELL_COMMANDS: Command[] = [
  { id: "grok-context", name: "/context", hint: "Show what is filling the context window", run: "grok", source: "grok" },
  { id: "grok-session-info", name: "/session-info", hint: "Session details, model, and context", run: "grok", source: "grok", aliases: ["/status", "/info"] },
  { id: "grok-rewind", name: "/rewind", hint: "Roll back to an earlier turn", run: "grok", source: "grok", aliases: ["/undo"] },
  { id: "grok-export", name: "/export", hint: "Export this conversation", run: "grok", source: "grok" },
  { id: "grok-view-plan", name: "/view-plan", hint: "Preview the current saved plan", run: "grok", source: "grok", aliases: ["/show-plan", "/plan-view"] },
  { id: "grok-memory", name: "/memory", hint: "Browse or toggle saved memories", run: "grok", source: "grok", aliases: ["/mem"] },
  { id: "grok-flush", name: "/flush", hint: "Save this session into memory now", run: "grok", source: "grok" },
  { id: "grok-dream", name: "/dream", hint: "Consolidate memories into topics", run: "grok", source: "grok" },
  { id: "grok-remember", name: "/remember", hint: "Save a note to memory", run: "grok", source: "grok", inputHint: "note" },
  { id: "grok-hooks", name: "/hooks", hint: "View and manage hooks", run: "grok", source: "grok" },
  { id: "grok-plugins", name: "/plugins", hint: "Install and manage plugins", run: "grok", source: "grok" },
  { id: "grok-marketplace", name: "/marketplace", hint: "Browse the plugin marketplace", run: "grok", source: "grok" },
  { id: "grok-goal", name: "/goal", hint: "Set or manage a Grok goal", run: "grok", source: "grok", inputHint: "objective [--budget tokens] | status | pause | resume | clear" },
  { id: "grok-skills", name: "/skills", hint: "View installed skills", run: "grok", source: "grok" },
  { id: "grok-create-workflow", name: "/create-workflow", hint: "Author a Grok workflow", run: "grok", source: "grok", inputHint: "name" },
  { id: "grok-imagine", name: "/imagine", hint: "Generate an image", run: "grok", source: "grok", inputHint: "description" },
  { id: "grok-imagine-video", name: "/imagine-video", hint: "Generate a video", run: "grok", source: "grok", inputHint: "description" },
  { id: "grok-loop", name: "/loop", hint: "Run a prompt on a schedule", run: "grok", source: "grok", inputHint: "30m check deploy status" },
  { id: "grok-deep-research", name: "/deep-research", hint: "Start a background research workflow", run: "grok", source: "grok", inputHint: "query" },
  { id: "grok-workflow", name: "/workflow", hint: "Launch or control a workflow", run: "grok", source: "grok", inputHint: "name" },
  { id: "grok-workflows", name: "/workflows", hint: "Open the live workflow run list", run: "grok", source: "grok" },
  { id: "grok-feedback", name: "/feedback", hint: "Send feedback to xAI", run: "grok", source: "grok", inputHint: "message" },
  { id: "grok-btw", name: "/btw", hint: "Ask a side question without breaking the turn", run: "grok", source: "grok", inputHint: "aside" },
  { id: "grok-mcps", name: "/mcps", hint: "Manage MCP servers", run: "grok", source: "grok" },
  { id: "grok-doctor", name: "/doctor", hint: "Check this session for setup issues", run: "grok", source: "grok" },
  { id: "grok-release-notes", name: "/release-notes", hint: "Show Grok release notes", run: "grok", source: "grok", aliases: ["/changelog"] },
  { id: "grok-docs", name: "/docs", hint: "Open Grok how-to guides", run: "grok", source: "grok", aliases: ["/howto", "/guides"] },
  { id: "grok-tutorial", name: "/tutorial", hint: "Open the Grok onboarding tutorial", run: "grok", source: "grok", aliases: ["/tour", "/onboarding"] },
  { id: "grok-import-claude", name: "/import-claude", hint: "Import Claude settings, MCP, and hooks", run: "grok", source: "grok" },
  { id: "grok-config-agents", name: "/config-agents", hint: "Manage agent definitions and personas", run: "grok", source: "grok", aliases: ["/agents"] },
  { id: "grok-personas", name: "/personas", hint: "Create and edit personas", run: "grok", source: "grok" },
  { id: "grok-login", name: "/login", hint: "Log in or re-authenticate Grok", run: "grok", source: "grok" },
  { id: "grok-logout", name: "/logout", hint: "Log out of Grok", run: "grok", source: "grok" },
  { id: "grok-privacy", name: "/privacy", hint: "Coding data, retention, and training", run: "grok", source: "grok" },
  { id: "grok-timestamps", name: "/timestamps", hint: "Toggle message timestamps", run: "grok", source: "grok" },
  { id: "grok-resume", name: "/resume", hint: "Reload a previous Grok session", run: "grok", source: "grok" },
];

function commandKeys(command: Command): string[] {
  return [command.name, ...(command.aliases ?? [])].map((name) => name.toLowerCase());
}

export function mergeCommands(primary: Command[], extra: Command[]): Command[] {
  const taken = new Set<string>();
  const rows: Command[] = [];
  for (const command of [...primary, ...extra]) {
    const keys = commandKeys(command);
    if (keys.some((key) => taken.has(key))) continue;
    for (const key of keys) taken.add(key);
    rows.push(command);
  }
  return rows;
}

export function commandsForSession(
  session?: { provider?: string; grokCommands?: Command[] } | null,
  skills: DeskSkill[] = [],
): Command[] {
  const origin = vendorSkillOrigin(session?.provider);
  const skillRun = session?.provider === "grok" ? "grok" : "skill";
  const shared = commandsFromSkills(skills.filter((skill) => isWorkhorsePaletteSkill(skill)), "skill");
  const own = origin
    ? commandsFromSkills(
        skills.filter((skill) => skill.origin === origin && !isWorkhorsePaletteSkill(skill)),
        skillRun,
      )
    : [];
  const skillCmds = mergeCommands(shared, own);
  const common = capabilitiesFor(session?.provider).conversation.compact === "unavailable"
    ? COMMANDS.filter((command) => command.id !== "compact")
    : COMMANDS;
  if (session?.provider === "grok") {
    const desk = common.filter((command) => command.id !== "goal" && command.id !== "loop");
    return mergeCommands(desk, [...GROK_SHELL_COMMANDS, ...(session.grokCommands ?? []), ...skillCmds]);
  }
  if (session?.provider === "codex") return mergeCommands(common, [...CODEX_SHELL_COMMANDS, ...skillCmds]);
  if (session?.provider === "claude") return mergeCommands(common, [...CLAUDE_SHELL_COMMANDS, ...skillCmds]);
  if (session?.provider === "cursor") return mergeCommands(common, skillCmds);
  if (session?.provider === "custom") return mergeCommands(common, skillCmds);
  return common;
}

export function filterPalette(query: string, palette: Command[]): Command[] {
  const q = query.replace(/^\//, "").trim().toLowerCase();
  if (!q) return palette;
  const ranked: { command: Command; rank: number }[] = [];
  for (const command of palette) {
    const names = [command.name, ...(command.aliases ?? [])].map((name) => name.toLowerCase());
    const prefixed = names.some((name) => name.startsWith(`/${q}`) || name.slice(1).startsWith(q));
    const named = names.some((name) => name.includes(q));
    const hay = [command.name, command.hint, command.id, ...(command.aliases ?? [])].join(" ").toLowerCase();
    if (!prefixed && !named && !hay.includes(q) && !command.id.startsWith(q)) continue;
    ranked.push({ command, rank: prefixed ? 0 : named ? 1 : 2 });
  }
  ranked.sort((left, right) => left.rank - right.rank);
  return ranked.map((row) => row.command);
}

/** A second Enter this soon after a queue steers that prompt instead of leaving it. */
export const DOUBLE_ENTER_MS = 600;

/**
 * Enter while a slash tail is still ghosted completes that command.
 * Enter while a turn is running queues. A second Enter before the window
 * closes steers the prompt that is sitting there. Alt+Enter steers immediately.
 */
export function composerEnterAction(input: {
  slashFill: boolean;
  running: boolean;
  alt: boolean;
  meta: boolean;
  draft: string;
  sinceQueueMs: number | null;
}): "fill" | "steer-queued" | "steer" | "queue" | "send" {
  if (input.slashFill) return "fill";
  const double =
    input.sinceQueueMs != null && input.sinceQueueMs >= 0 && input.sinceQueueMs < DOUBLE_ENTER_MS;
  if (input.running && !input.alt && !input.meta && !input.draft.trim() && double) return "steer-queued";
  if (input.running && (input.alt || input.meta)) return "steer";
  if (input.running) return "queue";
  return "send";
}

/** The row Enter should take. Arrow keys move `active`; a bad index stays on the top row. */
export function highlightedSlashCommand<T>(matches: T[], active: number): T | undefined {
  if (matches.length === 0) return undefined;
  const index = Number.isInteger(active) && active >= 0 && active < matches.length ? active : 0;
  return matches[index];
}

/** The untyped tail of the best prefix match, so `/workhorse-d` can show `ev`. */
export function slashFillSuffix(query: string, matches: { name: string }[]): string {
  const q = query.replace(/^\//, "").trim().toLowerCase();
  if (!q) return "";
  const hit = matches.find((command) => {
    const name = command.name.toLowerCase();
    return name.startsWith(`/${q}`) && name.length > q.length + 1;
  });
  return hit ? hit.name.slice(q.length + 1) : "";
}

export function filterCommands(query: string, extras: Command[] = []): Command[] {
  const q = query.replace(/^\//, "").trim().toLowerCase();
  if (!q && extras.length === 0) return COMMANDS;
  return filterPalette(query, mergeCommands(COMMANDS, extras));
}

export type SlashToken = {
  /** Index of the `/`. */
  start: number;
  /** Index just after the token, before the following whitespace. */
  end: number;
  /** Characters after the slash, with no leading slash. */
  query: string;
};

/**
 * The `/command` the caret is editing.
 * A slash counts only at the start of the draft or after whitespace, so paths and URLs stay text.
 * The caret has to sit inside the token. A caret on the following space means the name is finished.
 */
export function slashTokenAtCaret(value: string, caret: number): SlashToken | null {
  if (!value || caret <= 0 || caret > value.length) return null;
  if (/\s/.test(value[caret - 1] ?? "")) return null;
  if (caret < value.length && /\s/.test(value[caret] ?? "")) return null;
  let start = caret;
  while (start > 0 && !/\s/.test(value[start - 1] ?? "")) start -= 1;
  if (value[start] !== "/") return null;
  let end = start + 1;
  while (end < value.length && !/\s/.test(value[end] ?? "")) end += 1;
  if (caret < start || caret > end) return null;
  return { start, end, query: value.slice(start + 1, end) };
}

/** Replace the slash token with the full command and leave the caret after it. */
export function insertSlashCommand(
  value: string,
  token: SlashToken,
  commandName: string,
): { value: string; caret: number } {
  const name = commandName.startsWith("/") ? commandName : `/${commandName}`;
  const needsSpace = token.end >= value.length || !/\s/.test(value[token.end] ?? "");
  const insertion = needsSpace ? `${name} ` : name;
  return {
    value: value.slice(0, token.start) + insertion + value.slice(token.end),
    caret: token.start + insertion.length,
  };
}

export type SlashDraftPart = { text: string; command: boolean };

/** Split a draft so each `/command` token can be painted in the command color. */
export function slashDraftParts(value: string): SlashDraftPart[] {
  const parts: SlashDraftPart[] = [];
  const pattern = /(^|\s)(\/[^\s]*)/g;
  let last = 0;
  for (const match of value.matchAll(pattern)) {
    const boundary = match[1] ?? "";
    const token = match[2] ?? "";
    const start = (match.index ?? 0) + boundary.length;
    if (start > last) parts.push({ text: value.slice(last, start), command: false });
    parts.push({ text: token, command: true });
    last = start + token.length;
  }
  if (last < value.length) parts.push({ text: value.slice(last), command: false });
  if (parts.length === 0) parts.push({ text: value, command: false });
  return parts;
}

export type SlashBubble = {
  start: number;
  end: number;
  text: string;
  hint: string;
  label: string;
};

/** A typed token that is a whole command name or alias. A prefix is not one. */
export function slashBubbleCommand(token: string, commands: Command[]): Command | undefined {
  const key = token.toLowerCase();
  if (!key.startsWith("/") || key.length < 2) return undefined;
  return commands.find((command) =>
    [command.name, ...(command.aliases ?? [])].some((name) => name.toLowerCase() === key),
  );
}

/** Desk, vendor, and skill commands, so a `/name` in a transcript can wear the same pill. */
export function commandsForBubbles(skills: DeskSkill[] = []): Command[] {
  return mergeCommands(COMMANDS, [
    ...GROK_SHELL_COMMANDS,
    ...CODEX_SHELL_COMMANDS,
    ...CLAUDE_SHELL_COMMANDS,
    ...commandsFromSkills(skills),
  ]);
}

/** Finished `/command` tokens in a draft. The text the person typed stays the bubble label. */
export function slashBubbles(value: string, commands: Command[]): SlashBubble[] {
  const bubbles: SlashBubble[] = [];
  let cursor = 0;
  for (const part of slashDraftParts(value)) {
    const start = cursor;
    cursor += part.text.length;
    if (!part.command) continue;
    const command = slashBubbleCommand(part.text, commands);
    if (!command?.hint.trim()) continue;
    bubbles.push({
      start,
      end: cursor,
      text: part.text,
      hint: command.hint.trim(),
      label: `What is ${part.text}?`,
    });
  }
  return bubbles;
}

/** One wider space. It is one character, so the caret index does not move. */
export const SLASH_GAP = "\u2002";

/** Stands in for the leading slash inside a pill. Zero width, same index as `/`. */
export const SLASH_MARK = "\u200b";

/** The word shown in the pill. The stored draft still starts with `/`. */
export function slashBubbleLabel(token: string): string {
  return token.replace(/^\//, "");
}

export function plainSlashSpacing(value: string): string {
  return value.replaceAll(SLASH_GAP, " ");
}

/**
 * Widen only the spaces that touch a finished command.
 * Every other gap stays a normal space, and the string stays the same length.
 */
export function spaceAroundSlashBubbles(value: string, commands: Command[]): string {
  const plain = plainSlashSpacing(value);
  const parts = slashDraftParts(plain).map((part) => ({ ...part }));
  let out = "";
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if (!part.command || !slashBubbleCommand(part.text, commands)) {
      out += part.text;
      continue;
    }
    if (out.endsWith(" ")) out = `${out.slice(0, -1)}${SLASH_GAP}`;
    out += part.text;
    const next = parts[i + 1];
    if (next && next.text.startsWith(" ")) {
      out += SLASH_GAP;
      next.text = next.text.slice(1);
    }
  }
  return out;
}

/** Composer display. A real command's slash becomes a zero-width mark so the pill reads as the word. */
export function presentSlashDraft(value: string, commands: Command[]): string {
  const spaced = spaceAroundSlashBubbles(value, commands);
  let out = "";
  for (const part of slashDraftParts(spaced)) {
    if (part.command && slashBubbleCommand(part.text, commands)) out += SLASH_MARK + slashBubbleLabel(part.text);
    else out += part.text;
  }
  return out;
}

export function logicalSlashDraft(value: string): string {
  return plainSlashSpacing(value.replaceAll(SLASH_MARK, "/"));
}

/** Workhorse-handled runs return; these continue into the attached vendor prompt. */
export function commandContinuesToVendor(run?: string): boolean {
  return run === "vendor" || run === "grok" || run === "skill";
}

/** Split a /goal line so only the command token is styled. */
export function splitGoalCommand(text: string): { name: string; rest: string } | null {
  const value = text.trim();
  if (!parseGoalInput(value)) return null;
  const command = value.startsWith("/loop") ? "/loop" : value.startsWith("/goal") ? "/goal" : "";
  if (command) {
    return { name: command, rest: value.slice(command.length) };
  }
  return null;
}

function firstCommandMatch(text: string, commands: Command[]): Command | undefined {
  const hits: { command: Command; name: string }[] = [];
  for (const command of commands) {
    for (const name of [command.name, ...(command.aliases ?? [])]) {
      if (text === name || text.startsWith(`${name} `)) hits.push({ command, name });
    }
  }
  hits.sort((left, right) => right.name.length - left.name.length);
  return hits[0]?.command;
}

/** Prefer extras (session palette / Grok rows) so desk `/goal` cannot re-steal a Grok extras list. */
export function matchCommand(text: string, extras: Command[] = []): Command | undefined {
  return firstCommandMatch(text, extras) ?? firstCommandMatch(text, COMMANDS);
}

export function commandNeedsInput(command: Command, typed: string): boolean {
  if (!command.inputHint) return false;
  const names = [command.name, ...(command.aliases ?? [])];
  return names.some((name) => typed === name);
}

export function modeLabel(mode: PermissionMode): string {
  if (mode === "accept-edits") return "Accept edits";
  if (mode === "always-approve") return "Always approve";
  if (mode === "plan") return "Plan";
  return "Ask";
}

export function shortModeLabel(mode: PermissionMode): string {
  if (mode === "accept-edits") return "Accept edits";
  if (mode === "always-approve") return "Always";
  if (mode === "plan") return "Plan";
  return "Ask";
}

export function sandboxLabel(sandbox: SandboxProfile): string {
  if (sandbox === "workspace") return "Workspace";
  if (sandbox === "read-only") return "Read-only";
  if (sandbox === "strict") return "Strict";
  return "Off";
}

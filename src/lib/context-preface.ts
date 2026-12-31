import type { ComputerSeat } from "./computer-seat";
import { computerLine } from "./computer-seat";
import type { CrewMode, LinkedReference, PermissionMode, SandboxProfile, SessionEnvironment } from "./types";
import { collapsePreviewLabel } from "./session-bridge";
import { sessionEnvironmentKind } from "./session-environment";
import {
  AUDITOR_SESSION_RULES,
  CURSOR_SESSION_RULES,
  CUSTOM_HTTP_SESSION_RULES,
  CUSTOM_HTTP_WORKER_RULES,
  HELPER_SESSION_RULES,
  WORKHORSE_SESSION_RULES,
  WORKER_SESSION_RULES,
  type DeskRole,
  withCrewModeHint,
  withCrewStatusHint,
  withDeskBotHint,
  withHandoffHint,
  withLooseDeleteHint,
  withPermissionHint,
  withPreviewHint,
  withSpawnHint,
  withWriteLimitHint,
  writesAreBlocked,
} from "./workhorse-rules";

export type DeskContext = {
  title: string;
  projectName?: string;
  sidebar: string;
  preview: string;
  /** Active model ID serving this turn (authoritative when switching models mid-chat). */
  model?: string;
  /** This parent's named workers only. Omitted on a worker chat. */
  crew?: string;
};

export type PrefaceInput = {
  sessionId?: string;
  cwd: string;
  folders: string[];
  references: Array<Pick<LinkedReference, "kind" | "value" | "label">>;
  desk?: DeskContext;
  /** Active model ID serving this turn when `desk` is omitted (e.g., ask/spawn paths). */
  activeModel?: string;
  mode?: PermissionMode;
  sandbox?: SandboxProfile;
  computer?: ComputerSeat;
  /** mcp = Grok/Codex/Claude with Workhorse tools. http = custom HTTP. cursor = Cursor Agent ACP. */
  surface?: "mcp" | "http" | "cursor";
  role?: DeskRole;
  /** This chat's workspace. Subagents inherit it when isolation is omitted. */
  environment?: SessionEnvironment;
};

/** Workspace map for this turn: cwd, extra folders, and project references. */
export function buildVendorPreface(input: PrefaceInput): string {
  const cwd = input.cwd.trim();
  const extras = input.folders.map((folder) => folder.trim()).filter((folder) => folder && folder !== cwd);
  const refs = input.references.filter((item) => item.value.trim());
  const lines = ["This Workhorse workspace (this turn):"];
  if (cwd) {
    lines.push(`- Working directory: ${cwd}`);
    lines.push(
      "- list_dir with no path lists that working directory. Relative paths are from there. If the user means the Workhorse app folder and this path is it, use this path — do not search the home folder.",
    );
    if (sessionEnvironmentKind(input.environment) === "worktree") {
      lines.push(
        "- Workspace: isolated worktree. Subagents inherit this: omit isolation, or pass isolation=worktree / spawn_subagent isolation=worktree. Do not write to the project's local folder.",
      );
    } else {
      lines.push(
        "- Workspace: this chat's local folder. Subagents inherit this: omit isolation, or pass isolation=shared / spawn_subagent isolation=none. Do not create a worktree.",
      );
    }
  } else {
    lines.push("- No project folder is linked to this chat.");
    lines.push(
      "- This turn still runs from the desk base (empty bootstrap, not the project). Do not refuse because no folder is linked.",
    );
    lines.push(
      "- Search likely folders with absolute paths, then attach with workhorse_create_project using this chat’s project name and the found folder. If that project already exists, that call links the folder.",
    );
    lines.push(
      "- list_dir with no path lists the desk base. Sandbox Off can take any absolute path on the machine, subject to Permission.",
    );
    lines.push(
      "- Do not spawn workers until a real project folder is bound, unless you pass folder on spawn.",
    );
  }
  if (cwd && input.role !== "worker" && input.role !== "auditor" && input.role !== "helper") {
    lines.push(
      "- Reply contract on code or investigation turns: explain how you got there, not just the end state — include Root cause, Changes (exact file paths + key fixes or trade-offs hit along the way), Verification (exact commands + results, explicitly naming any skipped check like typecheck, full test suite, or live app — never hide gaps), and Repo/next state.",
    );
  }
  if (extras.length > 0) {
    lines.push("Additional linked folders (already on this project or chat — list_dir their absolute path):");
    for (const folder of extras) lines.push(`- ${folder}`);
  }
  if (refs.length > 0) {
    lines.push("Linked references:");
    for (const ref of refs) {
      const label = ref.label.trim() && ref.label !== ref.value ? ` (${ref.label.trim()})` : "";
      lines.push(`- ${ref.kind}: ${ref.value.trim()}${label}`);
    }
  }
  return lines.join("\n");
}

export function withVendorPreface(text: string, preface: string | undefined): string {
  const head = preface?.trim();
  if (!head) return text;
  return `${head}\n\n${text}`;
}

/**
 * Which shell the machine actually speaks. An ACP vendor learns this from its
 * own CLI; a custom HTTP bot has no CLI and guesses. Kimi guessed Windows on a
 * Mac and ran `dir D:/ harbour* 2>nul`, which failed, and the turn then had
 * nothing to report.
 */
export function machineLine(platform: string): string {
  if (platform === "win32") {
    return "- Machine: Windows. Shell commands are cmd/PowerShell — backslash paths, `dir`, `2>nul`. Never POSIX paths or `/dev/null`.";
  }
  const name = platform === "darwin" ? "macOS" : "Linux";
  return `- Machine: ${name}. Shell commands are POSIX — forward-slash paths, \`ls\`, \`2>/dev/null\`. Never a drive letter, \`dir\`, or \`2>nul\`.`;
}

export function buildPolicyContext(
  input: Pick<PrefaceInput, "mode" | "sandbox" | "computer"> & { platform?: string },
): string {
  const mode = input.mode ?? "ask";
  const sandbox = input.sandbox ?? "off";
  const permission =
    mode === "plan"
      ? "Plan — research and propose only. Project writes are blocked."
      : mode === "always-approve"
        ? "Always — tools run without asking."
        : mode === "accept-edits"
          ? "Accept edits — file edits run; shell still asks."
          : "Ask — changing tools wait for the user.";
  const box =
    sandbox === "read-only"
      ? "Read-only — writes, edits, creates, and deletes are blocked. A command that only reads still runs."
      : sandbox === "strict"
        ? "Strict — tightest box. Writes are blocked. A command that only reads still runs."
        : sandbox === "workspace"
          ? "Workspace — writes stay in the project folder."
          : "Off — full machine access, subject to Permission.";
  const lines = [
    "This chat’s live desk limits for THIS turn (already enforced — do not probe them). These override any earlier message in this chat about what you can do:",
    `- Permission: ${permission}`,
    `- Sandbox: ${box}`,
    `- Computer: ${computerLine(input.computer)}`,
  ];
  if (input.platform) lines.push(machineLine(input.platform));
  if (writesAreBlocked(mode, sandbox)) {
    lines.push(
      "You cannot write files this turn until the user elevates. Call workhorse_request_permission with sandbox=off or workspace and permission=ask (or accept-edits / always-approve), then continue. A card appears above the composer. Do not tell them to open Settings.",
    );
  } else {
    lines.push(
      "Writes are allowed this turn, subject to Permission. If an earlier turn said you cannot write, ignore that — the user changed This chat settings. Do not offer to lower Permission or Sandbox. Do not call workhorse_request_permission unless a write is actually blocked.",
    );
  }
  return lines.join("\n");
}

export function activeModelContextLine(model: string | undefined): string {
  const id = model?.trim() ?? "";
  if (!id || id.toLowerCase() === "auto") return "";
  return `Active model (this turn): ${id} (authoritative — overrides any earlier message in this chat about which model is serving).`;
}

export function buildDeskContext(desk: DeskContext, options?: { includePreview?: boolean }): string {
  const title = desk.title.trim() || "New chat";
  const includePreview = options?.includePreview !== false;
  const preview = collapsePreviewLabel(desk.preview) || "(empty)";
  const lines = ["This Workhorse chat:"];
  lines.push(`- Title: ${title}`);
  if (desk.projectName?.trim()) lines.push(`- Project: ${desk.projectName.trim()}`);
  lines.push(`- Sidebar subtitle (under the title): ${desk.sidebar.trim() || "(none)"}`);
  const activeModel = activeModelContextLine(desk.model);
  if (activeModel) lines.push(`- ${activeModel}`);
  if (includePreview) lines.push(`- Preview (last message snippet): ${preview}`);
  if (desk.crew?.trim()) lines.push(`- ${desk.crew.trim()}`);
  if (includePreview) lines.push("If the user asks what the preview says, quote Preview. The sidebar subtitle is not the preview.");
  return lines.join("\n");
}

export function capabilityFromPreface(preface: string | undefined): string {
  const text = preface?.trim() ?? "";
  if (!text) return "";
  const at = text.indexOf("This chat’s live desk limits");
  return at >= 0 ? text.slice(at).trim() : "";
}

/** Current workspace and desk facts, without opening rules or replay history. */
export function buildTurnContext(input: PrefaceInput): string {
  const desk = input.desk
    ? buildDeskContext(
        { ...input.desk, model: input.desk.model ?? input.activeModel },
        { includePreview: input.surface !== "http" },
      )
    : activeModelContextLine(input.activeModel);
  return [buildVendorPreface(input), desk]
    .filter((item) => item.trim())
    .join("\n\n");
}

/** First-prompt context: desk-slot rules, live limits, extra folders/refs and this-chat map. */
export function buildSessionPreface(input: PrefaceInput): string {
  const worker = input.role === "worker";
  const rules = input.role === "auditor"
    ? AUDITOR_SESSION_RULES
    : input.role === "helper"
    ? HELPER_SESSION_RULES
    : worker
    ? input.surface === "http"
      ? CUSTOM_HTTP_WORKER_RULES
      : WORKER_SESSION_RULES
    : input.surface === "http"
      ? CUSTOM_HTTP_SESSION_RULES
      : input.surface === "cursor"
        ? CURSOR_SESSION_RULES
        : WORKHORSE_SESSION_RULES;
  const parts = [
    input.sessionId
      ? `This chat's immutable Workhorse session ID is ${input.sessionId}. Use it exactly; never invent or alter a session ID.`
      : "",
    buildPolicyContext(input),
    buildTurnContext(input),
  ].filter((item) => item.trim());
  const extra = parts.join("\n\n");
  return extra ? `${rules}\n\n${extra}` : rules;
}

export function composeVendorPrompt(
  text: string,
  preface: string | undefined,
  opened: "session/new" | "session/load" | "session/continue",
  limits?: {
    mode?: PermissionMode;
    sandbox?: SandboxProfile;
    computer?: ComputerSeat;
    role?: DeskRole;
    crewMode?: CrewMode | CrewMode[];
    spawnNames?: string[];
    priorUserTexts?: readonly string[];
    planOpen?: boolean;
  },
  visibleText?: string,
  turnContext?: string,
): string {
  const roleHinted =
    withCrewStatusHint(
      withLooseDeleteHint(
        withCrewModeHint(
          withSpawnHint(withPermissionHint(withPreviewHint(withHandoffHint(withDeskBotHint(text))), limits?.role), limits?.role, limits?.priorUserTexts, limits?.planOpen),
          limits?.crewMode,
          limits?.role,
          limits?.spawnNames,
        ),
        limits?.role,
      ),
      limits?.role,
    );
  const hinted = limits?.role === "auditor" || limits?.role === "helper"
    ? roleHinted
    : withWriteLimitHint(roleHinted, limits?.mode, limits?.sandbox);
  const live = limits
    ? buildPolicyContext(limits)
    : capabilityFromPreface(preface);
  if (opened === "session/new") {
    const visible = visibleText?.trim() || text.trim();
    if (!visible) return withVendorPreface(hinted, preface);
    // Turn hints are prefixes, so the last occurrence is the real prompt when
    // the same words also happen to appear inside a Workhorse instruction.
    const at = hinted.lastIndexOf(visible);
    const privateTurnContext = at >= 0
      ? `${hinted.slice(0, at)}${hinted.slice(at + visible.length)}`.trim()
      : hinted.trim() === visible
        ? ""
        : hinted.trim();
    return [
      visible,
      "Workhorse private operating context follows. Do not use this section to name or title the chat; title it from the user request above.",
      preface?.trim() ?? "",
      privateTurnContext,
    ].filter((item) => item.trim()).join("\n\n");
  }
  if (opened === "session/continue") {
    // Older/direct callers may supply only a combined preface. Keep that
    // context rather than guessing which user-authored sections to remove.
    return [live, turnContext === undefined ? preface : turnContext, hinted]
      .filter((item) => item?.trim())
      .join("\n\n");
  }
  // A native resume restores the conversation. The current folder links,
  // references and desk controls can have changed while the CLI was cold.
  return [live, turnContext, hinted].filter(item => item?.trim()).join("\n\n");
}

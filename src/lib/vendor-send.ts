import { invokeSkillPrompt } from "./commands";
import { withLoadedSkills } from "./desk-assignment";
import { requiredSkillNotInstalled, skillBodyFromMarkdown } from "./skills-catalog";
import {
  applyGoalCommand,
  applyGrokGoalMirror,
  goalVendorPrompt,
  goalDisplay,
  isWorkhorseGoalControl,
  isWorkhorseGoalIntent,
  parseGoalInput,
  parseGrokGoalLine,
  type GoalState,
} from "./goal";
import { extractGoalBudget, settleBoundedGoal } from "./learning-goal";
import type { Command } from "./types";

export type VendorSendPrep = {
  vendorText: string;
  haltVendor: boolean;
  applyDeskGoal: boolean;
  skipVendor: boolean;
  localReply?: string;
  /** Set when the slash names a skill that is not installed. The send stops. */
  error?: string;
};

const ACP_SKILL_PROVIDERS = new Set(["grok", "codex", "claude", "cursor"]);

function acpSkillSend(input: {
  provider?: string | null;
  text: string;
  match?: Command | null;
}): VendorSendPrep | undefined {
  if (input.match?.run !== "skill") return undefined;
  if (!input.provider || !ACP_SKILL_PROVIDERS.has(input.provider)) return undefined;
  const name = input.match.name.replace(/^\//, "").trim() || input.match.name;
  const raw = input.match.skillBody ?? "";
  if (!skillBodyFromMarkdown(raw).trim()) {
    return {
      vendorText: input.text,
      haltVendor: false,
      applyDeskGoal: false,
      skipVendor: true,
      error: requiredSkillNotInstalled([name]),
    };
  }
  const label = input.match.skillOrigin ? `${input.match.skillOrigin}:${name}` : name;
  return {
    vendorText: withLoadedSkills(input.text, [{ name: label, body: raw }]),
    haltVendor: false,
    applyDeskGoal: false,
    skipVendor: false,
  };
}

export function prepareVendorSend(input: {
  provider?: string | null;
  text: string;
  goal?: GoalState;
  match?: Command | null;
}): VendorSendPrep {
  const text = input.text.trim();
  const skillSend = acpSkillSend({ provider: input.provider, text, match: input.match });
  if (skillSend) return skillSend;
  const workhorseGoal = isWorkhorseGoalIntent(text) || isWorkhorseGoalControl(text, input.goal);
  if (input.provider === "grok" && !workhorseGoal) {
    const grokGoal = parseGrokGoalLine(text);
    if (grokGoal) {
      const halt = grokGoal.action === "pause" || grokGoal.action === "clear";
      const apply =
        grokGoal.action === "set" ||
        grokGoal.action === "pause" ||
        grokGoal.action === "resume" ||
        grokGoal.action === "clear";
      return { vendorText: text, haltVendor: halt, applyDeskGoal: apply, skipVendor: false };
    }
    return { vendorText: text, haltVendor: false, applyDeskGoal: false, skipVendor: false };
  }

  const deskGoal = parseGoalInput(text);
  if (deskGoal) {
    if (deskGoal.action === "pause" || deskGoal.action === "clear") {
      return { vendorText: text, haltVendor: true, applyDeskGoal: true, skipVendor: true };
    }
    if (deskGoal.action === "view") {
      const view = goalDisplay(input.goal);
      const localReply = view
        ? [view.status === "active" ? view.title + " active" : view.title, view.objective].join(" · ")
        : "No Workhorse goal or loop is set.";
      return { vendorText: text, haltVendor: false, applyDeskGoal: false, skipVendor: true, localReply };
    }
    const nextGoal = applyGoalCommand(input.goal, text);
    if (!nextGoal || (deskGoal.action !== "set" && deskGoal.action !== "resume")) {
      return { vendorText: text, haltVendor: false, applyDeskGoal: false, skipVendor: true,
        localReply: "No Workhorse goal or loop is set." };
    }
    return {
      vendorText: goalVendorPrompt(nextGoal, deskGoal.action),
      haltVendor: false,
      applyDeskGoal: true,
      skipVendor: false,
    };
  }

  if (input.match?.run === "skill") {
    return {
      vendorText: invokeSkillPrompt(input.match, text),
      haltVendor: false,
      applyDeskGoal: false,
      skipVendor: false,
    };
  }

  return { vendorText: text, haltVendor: false, applyDeskGoal: false, skipVendor: false };
}

export function nextGoalForSend(
  provider: string | undefined,
  state: GoalState | undefined,
  text: string,
  applyDeskGoal: boolean,
  now = Date.now(),
): GoalState | undefined {
  if (!applyDeskGoal) return settleBoundedGoal(state, now);
  const workhorseGoal = isWorkhorseGoalIntent(text) || isWorkhorseGoalControl(text, state);
  const next = provider === "grok" && !workhorseGoal ? applyGrokGoalMirror(state, text) : applyGoalCommand(state, text);
  const budget = extractGoalBudget(text);
  if (next?.status === "active" && budget.budgetMs) {
    return settleBoundedGoal(
      {
        ...next,
        objective: budget.objective || next.objective,
        startedAt: next.startedAt ?? now,
        budgetMs: budget.budgetMs,
        deadlineAt: now + budget.budgetMs,
      },
      now,
    );
  }
  return settleBoundedGoal(next, now);
}

export type HaltForwardPlan = "send-now" | "defer-until-cancelled-done" | "desk-halt-only";

/** Grok pause/clear on a live turn must wait for the cancelled done before prompting the slash. */
export function planHaltForward(input: {
  haltVendor: boolean;
  skipVendor: boolean;
  sessionStatus?: string | null;
}): HaltForwardPlan {
  if (!input.haltVendor) return "send-now";
  if (input.skipVendor) return "desk-halt-only";
  if (input.sessionStatus === "running" || input.sessionStatus === "needs-input") {
    return "defer-until-cancelled-done";
  }
  return "send-now";
}

export type VendorTerminalAction = "ignore" | "consume-halt-then-forward" | "apply";

/** A redirected prompt may finish after its successor has started. Session-wide
 * events (background tasks, vendor identity and titles) have their own lifetime. */
export function stalePromptEvent(type: string, owner?: string, current?: string): boolean {
  if (!owner || !current || owner === current) return false;
  return type === "dispatch" || type === "context-ack" || type === "permission" ||
    type === "done" || type === "error" || type === "chunk" || type === "thought" ||
    type === "tool" || type === "usage" || type === "compact";
}

export function vendorTerminalAction(input: {
  halted: boolean;
  eventType: string;
  eventAssistantId?: string;
  liveAssistantId?: string;
}): VendorTerminalAction {
  const terminal = input.eventType === "done" || input.eventType === "error";
  if (!terminal) return input.halted ? "ignore" : "apply";
  if (input.halted) return "consume-halt-then-forward";
  if (input.eventAssistantId && input.liveAssistantId && input.eventAssistantId !== input.liveAssistantId) {
    return "ignore";
  }
  return "apply";
}

/**
 * Steer / rewind cancel the in-flight prompt so a new one can start. The vendor
 * reports `cancelled`; that is a handoff, not a user stop. Ignore that terminal
 * so the replacement turn is not painted Stopped / Worked.
 */
export function shouldIgnoreRedirectedCancel(input: {
  eventType: string;
  stopReason?: string;
  redirectedAssistantId?: string;
}): boolean {
  if (!input.redirectedAssistantId?.trim()) return false;
  if (input.eventType === "error") return true;
  if (input.eventType !== "done") return false;
  return input.stopReason === "cancelled" || input.stopReason === "safety_pause";
}

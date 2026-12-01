import { splitToolLine } from "./grok-events";
import { extractRawExecuteCommand, isEchoOnlyCommand, isExecuteToolTitle } from "./turn-receipt";
import type { AgentVerification, ChatMessage } from "./types";

const MAX_OUTPUT_CHARS = 600;

function collapseSpace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function clipOutputTail(value?: string): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return trimmed.length <= MAX_OUTPUT_CHARS ? trimmed : trimmed.slice(-MAX_OUTPUT_CHARS).trimStart();
}

function turnMessages(
  messages: ReadonlyArray<Pick<ChatMessage, "role" | "kind" | "text" | "toolStatus" | "toolDetail">>,
) {
  let asked = -1;
  for (let at = messages.length - 1; at >= 0; at -= 1) {
    if (messages[at]?.role === "user") {
      asked = at;
      break;
    }
  }
  return asked < 0 ? messages : messages.slice(asked + 1);
}

/**
 * Inspect tool records from the worker's current turn for an observed run of `verifyCommand`.
 * Returns `null` if no completed/failed matching tool run was observed.
 */
export function assessWorkerVerification(
  messages: ReadonlyArray<Pick<ChatMessage, "role" | "kind" | "text" | "toolStatus" | "toolDetail">>,
  verifyCommand: string,
  now = Date.now(),
): AgentVerification | null {
  const command = verifyCommand.trim();
  if (!command) return null;
  const target = collapseSpace(command);
  if (!target) return null;
  const turn = turnMessages(messages);
  let matchedStatus: "completed" | "failed" | "running" | null = null;
  let matchedOutput: string | undefined;
  for (const msg of turn) {
    if (msg.kind !== "tool") continue;
    const line = splitToolLine(msg.text);
    if (!isExecuteToolTitle(line.title)) continue;
    const rawCommand = extractRawExecuteCommand(line.title, line.status, line.detail, msg.toolDetail);
    if (isEchoOnlyCommand(rawCommand)) continue;
    const hay = collapseSpace(`${rawCommand} ${msg.toolDetail ?? ""} ${line.detail}`);
    if (!hay.includes(target)) continue;
    if (msg.toolStatus === "completed" || msg.toolStatus === "failed") {
      matchedStatus = msg.toolStatus;
      matchedOutput = clipOutputTail(msg.toolDetail ?? msg.text);
    } else {
      matchedStatus = "running";
      matchedOutput = undefined;
    }
  }
  if (!matchedStatus || matchedStatus === "running") return null;
  if (matchedStatus === "completed") {
    return {
      command,
      status: "passed",
      exitCode: 0,
      source: "worker-tool",
      checkedAt: now,
    };
  }
  return {
    command,
    status: "failed",
    ...(matchedOutput ? { output: matchedOutput } : {}),
    source: "worker-tool",
    checkedAt: now,
  };
}

export function verificationFromExec(
  command: string,
  result: { ok: boolean; exitCode: number | null; output?: string; timedOut?: boolean },
  now = Date.now(),
): AgentVerification {
  const passed = Boolean(result.ok && result.exitCode === 0 && !result.timedOut);
  const output = clipOutputTail(result.output);
  return {
    command: command.trim(),
    status: passed ? "passed" : "failed",
    exitCode: result.exitCode ?? (result.timedOut ? 124 : passed ? 0 : 1),
    ...(output ? { output } : {}),
    source: "harness",
    checkedAt: now,
  };
}

export function unverifiedResult(command: string, now = Date.now()): AgentVerification {
  return {
    command: command.trim(),
    status: "unverified",
    source: "missing",
    checkedAt: now,
  };
}

export function formatVerificationBadge(
  verification?: AgentVerification,
): { label: string; tone: "pass" | "fail" | "warn"; title: string } | null {
  if (!verification) return null;
  if (verification.status === "passed") {
    return {
      label: "Verified",
      tone: "pass",
      title: `Verified: ${verification.command} (${verification.source})`,
    };
  }
  if (verification.status === "failed") {
    const exitLabel = verification.exitCode != null ? `Verify failed (${verification.exitCode})` : "Verify failed";
    const tail = verification.output?.trim();
    return {
      label: exitLabel,
      tone: "fail",
      title: tail ? `${verification.command} — ${tail}` : verification.command,
    };
  }
  if (verification.status === "unverified") {
    return {
      label: "Unverified",
      tone: "warn",
      title: `Verify command not observed: ${verification.command}`,
    };
  }
  return null;
}

export function formatVerificationJoinLine(verification?: AgentVerification): string {
  if (!verification) return "";
  if (verification.status === "passed") {
    return `verify: PASSED (\`${verification.command}\`, via ${verification.source})`;
  }
  if (verification.status === "failed") {
    const tail = verification.output?.replace(/\s+/g, " ").trim().slice(-240);
    return `verify: FAILED exit=${verification.exitCode ?? "?"} (\`${verification.command}\`)${tail ? ` — ${tail}` : ""}`;
  }
  if (verification.status === "unverified") {
    return `verify: UNVERIFIED (\`${verification.command}\` was not observed running)`;
  }
  return "";
}

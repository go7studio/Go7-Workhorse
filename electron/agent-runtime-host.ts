import { execFile } from "node:child_process";
import { deskToolEnv } from "./desk-path";
import {
  detectAllRuntimes,
  detectAllRuntimesAsync,
  catalogFromStatuses,
  type CatalogPaths,
  type DetectIo,
  type DetectIoAsync,
} from "../src/lib/external-catalog";
import { startOpenClawTask, type OpenClawIo } from "./openclaw-adapter";
import { startHermesTask, type HermesIo } from "./hermes-adapter";
import type { RuntimeStartRequest } from "../src/lib/external-task";

export function runtimeTaskPrompt(request: Pick<RuntimeStartRequest, "prompt" | "taskId" | "envelope" | "parentSessionId">): string {
  const parent = request.parentSessionId ? ` Parent chat: ${request.parentSessionId}.` : "";
  return `Workhorse task ${request.taskId}. Trace: ${request.envelope.traceId}.${parent} Pass traceId and fromSessionId on Workhorse MCP calls.\n\n${request.prompt}`;
}

export function detectRuntimesOnHost(paths: CatalogPaths, io: DetectIo) {
  const statuses = detectAllRuntimes(paths, io);
  return { statuses, agents: catalogFromStatuses(statuses) };
}

function defaultRuntimeExecFile(
  file: string,
  args: string[],
): Promise<{ status: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { encoding: "utf8", timeout: 8_000, windowsHide: true, env: deskToolEnv() },
      (error, stdout, stderr) => {
        const code = (error as { code?: unknown } | null)?.code;
        resolve({
          status: error ? (typeof code === "number" ? code : 1) : 0,
          stdout: typeof stdout === "string" ? stdout : "",
          stderr: typeof stderr === "string" ? stderr : "",
        });
      },
    );
  });
}

export async function detectRuntimesOnHostAsync(paths: CatalogPaths, io: DetectIoAsync) {
  const statuses = await detectAllRuntimesAsync(paths, {
    ...io,
    execFile: io.execFile ?? defaultRuntimeExecFile,
  });
  return { statuses, agents: catalogFromStatuses(statuses) };
}

export async function startRuntimeTask(
  io: OpenClawIo & HermesIo,
  request: RuntimeStartRequest,
) {
  const correlated = { ...request, prompt: runtimeTaskPrompt(request) };
  return request.ref.runtimeId === "openclaw" ? startOpenClawTask(io, correlated) : startHermesTask(io, correlated);
}


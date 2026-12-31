import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import os from "node:os";
import { APP_VERSION } from "../src/lib/app-info";
import { withoutWorkhorsePrivateEnv } from "./desk-path";
import { createAcpStdout, pushAcpStdout } from "./grok-agent";
import { resolveGrokCliBinary, type GrokLoginDetectInput } from "./grok-login";
import { groupSpawnOptions, stopProcessGroup, trackProcessGroup } from "./process-registry";
import type { GrokPlanProduct, GrokPlanUsage } from "../src/lib/types";

export type { GrokPlanProduct, GrokPlanUsage };

export type GrokPlanFetchInput = GrokLoginDetectInput & {
  now?: number;
  timeoutMs?: number;
  spawn?: typeof spawn;
};

/** Absent is unknown. An explicit 0 is 0 — SuperGrok spent is 100 used / 0 left, not `…`. */
export function readPercent(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number.parseFloat(value.replace(/%/g, "").trim());
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  if (value && typeof value === "object") {
    const record = value as { val?: unknown; value?: unknown };
    if ("val" in record) return readPercent(record.val);
    if ("value" in record) return readPercent(record.value);
  }
  return undefined;
}

function numberVal(value: unknown): number {
  return readPercent(value) ?? 0;
}

function productLabel(product: string): string {
  if (product === "GrokBuild" || product === "PRODUCT_GROK_BUILD") return "Build";
  if (product === "GrokChat") return "Chat";
  if (product === "GrokImagine") return "Imagine";
  if (product === "GrokVoice") return "Voice";
  if (product === "GrokApi" || product === "API") return "API";
  return product.replace(/^Grok/, "") || product;
}

function usedFromRemaining(remaining: number | undefined): number | undefined {
  if (remaining === undefined) return undefined;
  return Math.min(100, Math.max(0, 100 - remaining));
}

function usedFromLegacyIncludedCredits(config: Record<string, unknown>): number | undefined {
  const used = readPercent(config.used);
  const limit = readPercent(config.monthlyLimit);
  // The CLI billing schema documents these as the older included-credit
  // counters. The separate on-demand cap and usage do not meter this pool.
  if (used === undefined || used < 0 || limit === undefined || limit <= 0) return undefined;
  return Math.min(100, (used / limit) * 100);
}

function productUsed(row: Record<string, unknown>): number | undefined {
  const used = readPercent(row.usagePercent ?? row.usedPercent ?? row.used_percent);
  if (used !== undefined) return used;
  return usedFromRemaining(
    readPercent(row.remainingPercent ?? row.remaining_percent ?? row.leftoverPercent ?? row.leftPercent),
  );
}

function billingConfig(raw: unknown): Record<string, unknown> {
  const root = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return root.config && typeof root.config === "object" ? (root.config as Record<string, unknown>) : root;
}

function billingReset(config: Record<string, unknown>): string | undefined {
  const period = config.currentPeriod as { end?: unknown } | undefined;
  if (typeof period?.end === "string") return period.end;
  return typeof config.billingPeriodEnd === "string" ? config.billingPeriodEnd : undefined;
}

export function parseGrokPlanUsage(raw: unknown): GrokPlanUsage | undefined {
  const config = billingConfig(raw);
  const periodRaw =
    config.currentPeriod && typeof config.currentPeriod === "object"
      ? (config.currentPeriod as Record<string, unknown>)
      : {};
  const products: GrokPlanProduct[] = [];
  let buildUsed: number | undefined;
  if (Array.isArray(config.productUsage)) {
    for (const item of config.productUsage) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const product = typeof row.product === "string" ? row.product : "";
      if (!product) continue;
      const usagePercent = productUsed(row);
      if (usagePercent === undefined) continue;
      if (product === "GrokBuild" || product === "PRODUCT_GROK_BUILD") buildUsed = usagePercent;
      products.push({
        product,
        label: productLabel(product),
        usagePercent,
      });
    }
  }
  const credited = readPercent(
    config.creditUsagePercent ?? config.usagePercent ?? config.usedPercent ?? config.used_percent,
  );
  const remaining = readPercent(
    config.creditRemainingPercent ??
      config.remainingPercent ??
      config.leftoverPercent ??
      config.leftPercent ??
      config.remaining_percent ??
      config.credit_remaining_percent,
  );
  // The CLI exposes creditUsagePercent as optional. A current period, even
  // directly after reset, neither supplies a percentage nor implies zero use.
  const usedPercent =
    credited ??
    usedFromRemaining(remaining) ??
    buildUsed ??
    usedFromLegacyIncludedCredits(config);
  if (usedPercent === undefined || !Number.isFinite(usedPercent) || usedPercent < 0) return undefined;
  const type = String(periodRaw.type ?? config.billingCycle ?? "");
  const period = /week/i.test(type) ? "weekly" : /month/i.test(type) ? "monthly" : "unknown";
  const resetsAt = billingReset(config);
  const clamped = Math.min(100, Math.max(0, usedPercent));
  return {
    usedPercent: clamped,
    leftPercent: Math.max(0, 100 - clamped),
    period,
    resetsAt,
    prepaidBalance: numberVal(config.prepaidBalance),
    products,
  };
}

/** Billing is CLI metadata. No session is created and no model prompt is sent. */
export async function fetchGrokPlanUsage(input: GrokPlanFetchInput = {}): Promise<GrokPlanUsage | null | undefined> {
  const env = withoutWorkhorsePrivateEnv(input.env ?? process.env);
  // Chat launch preserves API-key auth. Its pool cannot be described by the
  // cached subscription login, so leave that subscription meter unknown.
  if (env.GROK_API_KEY?.trim() || env.XAI_API_KEY?.trim()) return null;
  const binary = resolveGrokCliBinary(input);
  if (!binary) return undefined;
  env.GROK_CURSOR_MCPS_ENABLED = "0";
  env.GROK_DISABLE_AUTOUPDATER = "1";
  let child: ChildProcessWithoutNullStreams;
  try {
    child = (input.spawn ?? spawn)(binary, ["agent", "--no-leader", "stdio"], {
      cwd: input.homedir ?? os.homedir(),
      env,
      stdio: "pipe",
      ...groupSpawnOptions(input.platform),
    });
  } catch {
    return undefined;
  }
  // Give the short-lived meter the same ownership and quit handling as a chat.
  trackProcessGroup(child, "", Date.now, "group", "grok");
  return new Promise((resolve) => {
    const stdout = createAcpStdout();
    let settled = false;
    let expectedId = 1;
    const timer = setTimeout(() => finish(), input.timeoutMs ?? 15_000);
    function finish(raw?: unknown): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // On Windows the async tree stop checks descendants before closing stdin.
      // Synchronous taskkill here stalled the first seconds of every boot.
      if (process.platform !== "win32" || !child.pid) child.stdin.end();
      stopProcessGroup(child);
      const plan = parseGrokPlanUsage(raw);
      // A successful billing reply with a period but no usage is authoritative
      // about the missing meter. Clear a cached number, including a prior week.
      // Transport failures have no period and keep the last observation.
      const reset = billingReset(billingConfig(raw));
      resolve(plan ? { ...plan, observedAt: new Date(input.now ?? Date.now()).toISOString() }
        : reset && Number.isFinite(Date.parse(reset)) ? null : undefined);
    }
    function send(message: object): void {
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    }
    child.once("error", () => finish());
    child.once("exit", () => finish());
    child.stdin.on("error", () => finish());
    // Drain diagnostics without logging auth or account details.
    child.stderr.resume();
    child.stdout.on("data", (chunk: Buffer | string) => {
      for (const message of pushAcpStdout(stdout, chunk)) {
        if (settled) break;
        if (message.method && message.id !== undefined) {
          send({ id: message.id, error: { code: -32601, message: "Read-only billing query" } });
        } else if (message.id === expectedId) {
          if (message.error) finish();
          else if (message.id === 1) {
            expectedId = 2;
            send({ id: 2, method: "_x.ai/billing", params: {} });
          } else finish(message.result);
        }
      }
    });
    send({
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: 1,
        clientInfo: { name: "go7-workhorse", version: APP_VERSION },
        clientCapabilities: {},
      },
    });
  });
}

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  apiToolEnabledForRuntime,
  normalizeApiToolBaseUrl,
  redactApiToolSecrets,
  resolveApiToolUrl,
} from "../src/lib/api-tools";
import { customHttpIdentityHeaders } from "../src/lib/custom-http-identity";
import type { ApiToolAction, ApiToolConfig, McpRuntimeId } from "../src/lib/types";
import type { CredentialStore } from "./credential-store";

const MAX_BINARY_BYTES = 16 * 1024 * 1024;
const MAX_TEXT_CHARS = 32_768;

function resolveSecret(tool: ApiToolConfig, vault?: CredentialStore): string {
  const inline = tool.apiKey?.trim() ?? "";
  if (inline) return inline;
  return tool.credentialId ? vault?.get(tool.credentialId) ?? "" : "";
}

function parseLovartHmacSecret(raw: string): { accessKey: string; secretKey: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const kvAccess = trimmed.match(/LOVART_ACCESS_KEY\s*=\s*["']?([^\s"'\n]+)/i)?.[1]?.trim();
  const kvSecret = trimmed.match(/LOVART_SECRET_KEY\s*=\s*["']?([^\s"'\n]+)/i)?.[1]?.trim();
  if (kvAccess && kvSecret) return { accessKey: kvAccess, secretKey: kvSecret };
  const sep = trimmed.indexOf(":");
  if (sep > 0) {
    const accessKey = trimmed.slice(0, sep).trim();
    const secretKey = trimmed.slice(sep + 1).trim();
    if (accessKey && secretKey) return { accessKey, secretKey };
  }
  return null;
}

function lovartHmacHeaders(method: string, url: string, secret: string): Record<string, string> {
  const pair = parseLovartHmacSecret(secret);
  if (!pair) {
    throw new Error("Lovart HMAC credentials must include both Access Key and Secret Key (ACCESS_KEY:SECRET_KEY).");
  }
  const ts = String(Math.floor(Date.now() / 1000));
  const parsed = new URL(url);
  const signPath = parsed.pathname;
  const sig = crypto
    .createHmac("sha256", pair.secretKey)
    .update(`${method}\n${signPath}\n${ts}`)
    .digest("hex");
  const headers: Record<string, string> = {
    "X-Access-Key": pair.accessKey,
    "X-Timestamp": ts,
    "X-Signature": sig,
    "X-Signed-Method": method,
    "X-Signed-Path": signPath,
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) LovartAgentSkill/1.0",
  };
  if (method === "POST") {
    headers["Idempotency-Key"] = crypto.randomUUID().replace(/-/g, "");
  }
  return headers;
}

function secretsToRedact(tool: ApiToolConfig, secret: string): string[] {
  const out = [secret];
  if (tool.authScheme === "lovart-hmac") {
    const pair = parseLovartHmacSecret(secret);
    if (pair) out.push(pair.accessKey, pair.secretKey);
  }
  return out;
}

function authHeaders(tool: ApiToolConfig, secret: string, method: string, url: string): Record<string, string> {
  if (tool.authScheme === "lovart-hmac") {
    return lovartHmacHeaders(method, url, secret);
  }
  if (tool.authScheme === "x-api-key") {
    return { "x-api-key": secret };
  }
  if (tool.authScheme === "header") {
    const headerName = tool.authHeaderName?.trim() || "Authorization";
    if (headerName.toLowerCase() === "authorization" && !/^(?:bearer|key|basic|token)\s+/i.test(secret)) {
      return { Authorization: `Bearer ${secret}` };
    }
    return { [headerName]: secret };
  }
  return { Authorization: `Bearer ${secret}` };
}

function isBinaryContentType(contentType: string): boolean {
  const ct = contentType.toLowerCase();
  return (
    ct.startsWith("image/") ||
    ct.startsWith("audio/") ||
    ct.startsWith("video/") ||
    ct.includes("application/octet-stream")
  );
}

function extensionForContentType(contentType: string): string {
  const ct = contentType.toLowerCase();
  if (ct.includes("png")) return "png";
  if (ct.includes("jpeg") || ct.includes("jpg")) return "jpg";
  if (ct.includes("webp")) return "webp";
  if (ct.includes("svg")) return "svg";
  if (ct.includes("mpeg") || ct.includes("mp3")) return "mp3";
  if (ct.includes("wav")) return "wav";
  if (ct.includes("ogg")) return "ogg";
  if (ct.includes("mp4")) return "mp4";
  if (ct.includes("webm")) return "webm";
  return "bin";
}

function sanitizeSegment(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "output";
}

function resolveOutputPath(cwd: string, saveTo: string | undefined, tool: ApiToolConfig, action: ApiToolAction, contentType: string): string {
  const root = path.resolve(cwd);
  let candidate: string;
  if (saveTo?.trim()) {
    candidate = path.isAbsolute(saveTo.trim()) ? path.resolve(saveTo.trim()) : path.resolve(root, saveTo.trim());
  } else {
    const ext = extensionForContentType(contentType);
    const filename = `${sanitizeSegment(tool.name)}-${sanitizeSegment(action.name)}-${Date.now()}.${ext}`;
    candidate = path.resolve(root, ".workhorse-outputs", filename);
  }
  const rel = path.relative(root, candidate);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("saveTo path must stay inside the workspace folder.");
  }
  return candidate;
}

export async function executeApiToolCall(input: {
  tools: readonly ApiToolConfig[];
  vault?: CredentialStore;
  toolQuery: string;
  actionName: string;
  body?: Record<string, unknown>;
  query?: Record<string, string | number | boolean>;
  pathParams?: Record<string, string>;
  cwd?: string;
  saveTo?: string;
  runtimeId?: McpRuntimeId;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<{
  ok: boolean;
  status?: number;
  tool?: string;
  action?: string;
  contentType?: string;
  savedPath?: string;
  bytes?: number;
  data?: unknown;
  text?: string;
  error?: string;
}> {
  const toolNeedle = input.toolQuery.trim().toLowerCase();
  const actionNeedle = input.actionName.trim().toLowerCase();
  if (!toolNeedle || !actionNeedle) {
    return { ok: false, error: "Both tool and action are required." };
  }
  const tool = input.tools.find(
    (item) =>
      apiToolEnabledForRuntime(item, input.runtimeId) &&
      (item.id.toLowerCase() === toolNeedle || item.name.trim().toLowerCase() === toolNeedle),
  );
  if (!tool) {
    return { ok: false, error: `No enabled API tool matches "${input.toolQuery}" for this runtime.` };
  }
  const action = tool.actions.find((item) => item.name.trim().toLowerCase() === actionNeedle);
  if (!action) {
    return {
      ok: false,
      tool: tool.name,
      error: `Action "${input.actionName}" not found on ${tool.name}. Available: ${tool.actions.map((a) => a.name).join(", ")}.`,
    };
  }
  const secret = resolveSecret(tool, input.vault);
  if (!secret) {
    return { ok: false, tool: tool.name, action: action.name, error: `API key for ${tool.name} is missing.` };
  }

  let url: string;
  try {
    url = resolveApiToolUrl(tool.baseUrl, action.path, input.pathParams, input.query);
  } catch (err) {
    return {
      ok: false,
      tool: tool.name,
      action: action.name,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  const timeout = Math.max(2_000, Math.min(120_000, Math.round(input.timeoutMs ?? 60_000)));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const fetcher = input.fetchImpl ?? fetch;

  const redactList = secretsToRedact(tool, secret);
  let authHdrs: Record<string, string>;
  try {
    authHdrs = authHeaders(tool, secret, action.method, url);
  } catch (err) {
    return {
      ok: false,
      tool: tool.name,
      action: action.name,
      error: redactApiToolSecrets(err instanceof Error ? err.message : String(err), redactList),
    };
  }
  const headers: Record<string, string> = {
    Accept: "*/*",
    ...(tool.authScheme === "lovart-hmac" ? {} : customHttpIdentityHeaders(tool.baseUrl)),
    ...authHdrs,
  };

  let bodyStr: string | undefined;
  if (action.method !== "GET" && action.method !== "DELETE") {
    const merged = { ...(action.defaultBody ?? {}), ...(input.body ?? {}) };
    if (action.defaultBody !== undefined || Object.keys(merged).length > 0) {
      headers["Content-Type"] = "application/json";
      bodyStr = JSON.stringify(merged);
    }
  }

  try {
    const response = await fetcher(url, {
      method: action.method,
      headers,
      ...(bodyStr !== undefined ? { body: bodyStr } : {}),
      signal: controller.signal,
    });
    const contentType = (response.headers.get("content-type") ?? "").split(";")[0]?.trim() ?? "";

    if ((isBinaryContentType(contentType) || Boolean(input.saveTo?.trim())) && response.ok && !contentType.includes("json")) {
      const buf = Buffer.from(await response.arrayBuffer());
      if (buf.length > MAX_BINARY_BYTES) {
        return {
          ok: false,
          status: response.status,
          tool: tool.name,
          action: action.name,
          error: `Response binary payload (${buf.length} bytes) exceeds 16 MB cap.`,
        };
      }
      if (!input.cwd?.trim()) {
        return {
          ok: false,
          status: response.status,
          tool: tool.name,
          action: action.name,
          error: "A workspace folder (cwd) is required to save binary API output.",
        };
      }
      const savedPath = resolveOutputPath(input.cwd, input.saveTo, tool, action, contentType);
      fs.mkdirSync(path.dirname(savedPath), { recursive: true });
      fs.writeFileSync(savedPath, buf);
      return {
        ok: true,
        status: response.status,
        tool: tool.name,
        action: action.name,
        contentType: contentType || "application/octet-stream",
        savedPath,
        bytes: buf.length,
      };
    }

    const rawText = await response.text();
    const cleanText = redactApiToolSecrets(
      rawText.length <= MAX_TEXT_CHARS ? rawText : `${rawText.slice(0, MAX_TEXT_CHARS)}\n…(truncated)`,
      redactList,
    );
    let data: unknown = undefined;
    if (contentType.includes("json") || cleanText.startsWith("{") || cleanText.startsWith("[")) {
      try {
        data = JSON.parse(cleanText);
      } catch {
        // return raw bounded text
      }
    }
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        tool: tool.name,
        action: action.name,
        ...(contentType ? { contentType } : {}),
        ...(data !== undefined ? { data } : {}),
        error: `HTTP ${response.status}: ${cleanText.slice(0, 600)}`,
      };
    }
    return {
      ok: true,
      status: response.status,
      tool: tool.name,
      action: action.name,
      ...(contentType ? { contentType } : {}),
      ...(data !== undefined ? { data } : { text: cleanText }),
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      tool: tool.name,
      action: action.name,
      error: redactApiToolSecrets(rawMsg, redactList),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function testApiToolConfig(input: {
  tool: ApiToolConfig;
  vault?: CredentialStore;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; message: string }> {
  const safeBase = normalizeApiToolBaseUrl(input.tool.baseUrl);
  if (!safeBase) {
    return { ok: false, message: "Enter a valid HTTPS (or local loopback HTTP) base URL." };
  }
  const secret = resolveSecret(input.tool, input.vault);
  if (!secret) {
    return { ok: false, message: "Enter an API key first." };
  }
  if (!input.tool.actions.length) {
    return { ok: false, message: "Add at least one action endpoint." };
  }
  const redactList = secretsToRedact(input.tool, secret);
  const hmacProbe =
    input.tool.authScheme === "lovart-hmac"
      ? input.tool.actions.find(
          (action) => action.method === "POST" && /query_mode|mode\/query/i.test(`${action.name} ${action.path}`) && !/\{[^}]+\}/.test(action.path),
        )
      : undefined;
  const getProbe = input.tool.actions.find(
    (action) => action.method === "GET" && !/\{[^}]+\}/.test(action.path),
  );
  const probeAction = hmacProbe ?? getProbe;
  const method = probeAction ? probeAction.method : "OPTIONS";
  const targetUrl = probeAction ? resolveApiToolUrl(safeBase, probeAction.path) : safeBase;
  let authHdrs: Record<string, string>;
  try {
    authHdrs = authHeaders(input.tool, secret, method, targetUrl);
  } catch (err) {
    return { ok: false, message: redactApiToolSecrets(err instanceof Error ? err.message : String(err), redactList) };
  }
  const fetcher = input.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const headers: Record<string, string> = {
      ...(input.tool.authScheme === "lovart-hmac" ? {} : customHttpIdentityHeaders(safeBase)),
      ...authHdrs,
    };
    let body: string | undefined;
    if (probeAction && probeAction.method !== "GET" && probeAction.method !== "DELETE") {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(probeAction.defaultBody ?? {});
    }
    const response = await fetcher(targetUrl, {
      method,
      headers,
      ...(body !== undefined ? { body } : {}),
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 403) {
      return { ok: false, message: `${input.tool.name}: Authentication rejected (HTTP ${response.status}).` };
    }
    if (probeAction && !response.ok) {
      return { ok: false, message: `${input.tool.name}: Probe returned HTTP ${response.status}.` };
    }
    if (hmacProbe) {
      const txt = redactApiToolSecrets(await response.text(), redactList);
      try {
        const parsed = JSON.parse(txt) as { code?: unknown; message?: unknown };
        if (typeof parsed.code === "number" && parsed.code !== 0) {
          return { ok: false, message: `${input.tool.name}: ${String(parsed.message ?? `code ${parsed.code}`)}` };
        }
      } catch {
        // non-JSON ok response
      }
    }
    return {
      ok: true,
      message: `${input.tool.name} is reachable (${response.status}) with key saved and ${input.tool.actions.length} action${input.tool.actions.length === 1 ? "" : "s"} configured.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, message: redactApiToolSecrets(msg, redactList) };
  } finally {
    clearTimeout(timer);
  }
}

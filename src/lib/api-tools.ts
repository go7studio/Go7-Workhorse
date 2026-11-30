import { uid } from "./id";
import { isProviderId } from "./providers";
import type {
  ApiToolAction,
  ApiToolAuthScheme,
  ApiToolConfig,
  ApiToolMethod,
  McpRuntimeId,
} from "./types";

export type ApiToolPreset = {
  id: string;
  name: string;
  description: string;
  baseUrl: string;
  authScheme: ApiToolAuthScheme;
  authHeaderName?: string;
  hint: string;
  actions: ApiToolAction[];
};

export const API_TOOL_PRESETS: readonly ApiToolPreset[] = [
  {
    id: "lovart",
    name: "Lovart",
    description: "Lovart Agent OpenAPI (image, video, audio & 3D generation)",
    baseUrl: "https://lgw.lovart.ai",
    authScheme: "lovart-hmac",
    hint: "Lovart Access Key + Secret Key (HMAC-SHA256). Runs in Unlimited mode by default; never added to LLM pickers.",
    actions: [
      {
        name: "query_mode",
        description: "Query current billing mode (unlimited/fast) and available models.",
        method: "POST",
        path: "/v1/openapi/mode/query",
        defaultBody: {},
      },
      {
        name: "set_mode",
        description: "Set billing mode (unlimited=true for free queued, false for fast credits).",
        method: "POST",
        path: "/v1/openapi/mode/set",
        defaultBody: { unlimited: true },
      },
      {
        name: "create_project",
        description: "Create a Lovart project container and return its project_id.",
        method: "POST",
        path: "/v1/openapi/project/save",
        defaultBody: { project_id: "", canvas: "", project_cover_list: [], pic_count: 0, project_type: 3 },
      },
      {
        name: "chat",
        description: "Start or continue a Lovart generation thread (prompt, project_id, optional mode/tool_config).",
        method: "POST",
        path: "/v1/openapi/chat",
      },
      {
        name: "status",
        description: "Check generation thread status via query parameter thread_id.",
        method: "GET",
        path: "/v1/openapi/chat/status",
      },
      {
        name: "result",
        description: "Fetch completed Lovart thread items and artifact URLs via query parameter thread_id.",
        method: "GET",
        path: "/v1/openapi/chat/result",
      },
      {
        name: "validate_project",
        description: "Validate an existing Lovart project_id via query parameter project_id.",
        method: "GET",
        path: "/v1/openapi/project/validate",
      },
    ],
  },
  {
    id: "minimax-media",
    name: "MiniMax Media",
    description: "MiniMax image, speech (T2A), and Hailuo video generation APIs",
    baseUrl: "https://api.minimax.io/v1",
    authScheme: "bearer",
    hint: "Uses your MiniMax API key for image-01, speech-02-hd, and Hailuo video.",
    actions: [
      {
        name: "generate_image",
        description: "Generate an image with MiniMax image-01.",
        method: "POST",
        path: "/image_generation",
        defaultBody: { model: "image-01" },
        saveBinaryOutput: true,
      },
      {
        name: "text_to_speech",
        description: "Synthesize speech audio via MiniMax T2A v2.",
        method: "POST",
        path: "/t2a_v2",
        defaultBody: { model: "speech-02-hd" },
        saveBinaryOutput: true,
      },
      {
        name: "video_generate",
        description: "Start a MiniMax Hailuo video generation task.",
        method: "POST",
        path: "/video_generation",
        defaultBody: { model: "MiniMax-Hailuo-2.3" },
      },
    ],
  },
  {
    id: "openai-media",
    name: "OpenAI Media",
    description: "OpenAI image generation and TTS audio API",
    baseUrl: "https://api.openai.com/v1",
    authScheme: "bearer",
    hint: "Separate API key for gpt-image / TTS tool calls.",
    actions: [
      {
        name: "generate_image",
        description: "Generate an image from a prompt.",
        method: "POST",
        path: "/images/generations",
        defaultBody: { model: "gpt-image-1" },
        saveBinaryOutput: true,
      },
      {
        name: "text_to_speech",
        description: "Synthesize spoken audio into a local file.",
        method: "POST",
        path: "/audio/speech",
        defaultBody: { model: "gpt-4o-mini-tts", voice: "alloy" },
        saveBinaryOutput: true,
      },
    ],
  },
  {
    id: "fal",
    name: "Fal.ai",
    description: "Run hosted image, video, and audio models on fal.run",
    baseUrl: "https://fal.run",
    authScheme: "header",
    authHeaderName: "Authorization",
    hint: "Set key as `Key <your-fal-key>` (or paste key directly if prefixed).",
    actions: [
      {
        name: "run_model",
        description: "Invoke any fal.run model endpoint (pass `model` path param e.g. fal-ai/flux/dev).",
        method: "POST",
        path: "/{model}",
        saveBinaryOutput: true,
      },
    ],
  },
  {
    id: "elevenlabs",
    name: "ElevenLabs",
    description: "Voice synthesis & audio generation API",
    baseUrl: "https://api.elevenlabs.io/v1",
    authScheme: "header",
    authHeaderName: "xi-api-key",
    hint: "Uses xi-api-key header for speech generation.",
    actions: [
      {
        name: "text_to_speech",
        description: "Generate speech audio for a voice_id.",
        method: "POST",
        path: "/text-to-speech/{voice_id}",
        saveBinaryOutput: true,
      },
    ],
  },
  {
    id: "custom-rest",
    name: "Custom API Tool",
    description: "Custom REST endpoint tool connector",
    baseUrl: "",
    authScheme: "bearer",
    hint: "Any HTTPS or local loopback HTTP tool endpoint.",
    actions: [
      {
        name: "call",
        description: "Call the API endpoint.",
        method: "POST",
        path: "/",
      },
    ],
  },
];

export function apiToolPresetById(id: string): ApiToolPreset | undefined {
  return API_TOOL_PRESETS.find((preset) => preset.id === id);
}

export function apiToolPresetDraft(presetId: string): ApiToolConfig {
  const preset = apiToolPresetById(presetId) ?? API_TOOL_PRESETS[API_TOOL_PRESETS.length - 1]!;
  return {
    id: uid("apitool"),
    name: preset.id === "custom-rest" ? "" : preset.name,
    description: preset.description,
    baseUrl: preset.baseUrl,
    authScheme: preset.authScheme,
    ...(preset.authHeaderName ? { authHeaderName: preset.authHeaderName } : {}),
    apiKey: "",
    enabled: true,
    actions: preset.actions.map((action) => ({
      ...action,
      ...(action.defaultBody ? { defaultBody: { ...action.defaultBody } } : {}),
    })),
    createdAt: Date.now(),
  };
}

export function apiToolEnabled(tool: Pick<ApiToolConfig, "enabled"> | undefined): boolean {
  return tool?.enabled !== false;
}

export function apiToolAttached(tool: Pick<ApiToolConfig, "apiKey" | "credentialId" | "baseUrl"> | undefined): boolean {
  if (!tool?.baseUrl?.trim()) return false;
  return Boolean(tool.apiKey?.trim() || tool.credentialId?.trim());
}

function loopbackHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
}

export function normalizeApiToolBaseUrl(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return "";
    if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && loopbackHostname(parsed.hostname))) {
      return "";
    }
    return trimmed.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

function isRuntimeId(value: unknown): value is McpRuntimeId {
  if (typeof value !== "string") return false;
  if (value === "custom") return true;
  if (value.startsWith("custom:")) return value.slice(7).trim().length > 0;
  return isProviderId(value) && value !== "gemini";
}

function normalizeMethod(raw: unknown): ApiToolMethod {
  if (raw === "GET" || raw === "POST" || raw === "PUT" || raw === "DELETE") return raw;
  return "POST";
}

function normalizeAuthScheme(raw: unknown): ApiToolAuthScheme {
  if (raw === "bearer" || raw === "x-api-key" || raw === "header" || raw === "lovart-hmac") return raw;
  return "bearer";
}

function normalizeActionPath(raw: unknown): string {
  if (typeof raw !== "string") return "/";
  const trimmed = raw.trim();
  if (!trimmed) return "/";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function normalizeAction(raw: unknown): ApiToolAction | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const name = typeof row.name === "string" ? row.name.trim() : "";
  if (!name) return null;
  const description = typeof row.description === "string" ? row.description.trim() : "";
  const method = normalizeMethod(row.method);
  const path = normalizeActionPath(row.path);
  const defaultBody =
    row.defaultBody && typeof row.defaultBody === "object" && !Array.isArray(row.defaultBody)
      ? (row.defaultBody as Record<string, unknown>)
      : undefined;
  return {
    name,
    description,
    method,
    path,
    ...(defaultBody ? { defaultBody } : {}),
    ...(row.saveBinaryOutput === true ? { saveBinaryOutput: true } : {}),
  };
}

export function normalizeApiTool(raw: unknown): ApiToolConfig | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === "string" && row.id.trim() ? row.id.trim() : "";
  const name = typeof row.name === "string" ? row.name.trim() : "";
  const baseUrl = normalizeApiToolBaseUrl(row.baseUrl);
  if (!id || !name || !baseUrl) return null;
  const actions = Array.isArray(row.actions)
    ? row.actions.map(normalizeAction).filter((item): item is ApiToolAction => item !== null)
    : [];
  const runtimeIds = Array.isArray(row.runtimeIds)
    ? [...new Set(row.runtimeIds.filter(isRuntimeId))]
    : undefined;
  const authScheme = normalizeAuthScheme(row.authScheme);
  const authHeaderName =
    authScheme === "header" && typeof row.authHeaderName === "string" && row.authHeaderName.trim()
      ? row.authHeaderName.trim()
      : undefined;
  const apiKey = typeof row.apiKey === "string" ? row.apiKey.trim() : "";
  const credentialId =
    typeof row.credentialId === "string" && row.credentialId.trim() ? row.credentialId.trim() : undefined;
  return {
    id,
    name,
    description: typeof row.description === "string" ? row.description.trim() : "",
    baseUrl,
    authScheme,
    ...(authHeaderName ? { authHeaderName } : {}),
    apiKey,
    ...(credentialId ? { credentialId } : {}),
    ...(row.enabled === false ? { enabled: false } : { enabled: true }),
    ...(runtimeIds !== undefined ? { runtimeIds } : {}),
    actions: actions.length > 0 ? actions : [{ name: "call", description: "Call API endpoint.", method: "POST", path: "/" }],
    ...(typeof row.createdAt === "number" && Number.isFinite(row.createdAt) ? { createdAt: row.createdAt } : {}),
  };
}

export function normalizeApiTools(raw: unknown): ApiToolConfig[] {
  if (!Array.isArray(raw)) return [];
  const out: ApiToolConfig[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const tool = normalizeApiTool(item);
    if (!tool || seen.has(tool.id)) continue;
    seen.add(tool.id);
    out.push(tool);
  }
  return out;
}

export function apiToolEnabledForRuntime(tool: ApiToolConfig, runtimeId?: McpRuntimeId): boolean {
  if (!apiToolEnabled(tool)) return false;
  if (!runtimeId || tool.runtimeIds === undefined) return true;
  if (tool.runtimeIds.includes(runtimeId)) return true;
  return runtimeId.startsWith("custom:") && tool.runtimeIds.includes("custom");
}

export function apiToolsForRuntime(
  tools: readonly ApiToolConfig[] | undefined,
  runtimeId?: McpRuntimeId,
): ApiToolConfig[] {
  return (tools ?? []).filter((tool) => apiToolAttached(tool) && apiToolEnabledForRuntime(tool, runtimeId));
}

export function resolveApiToolUrl(
  baseUrl: string,
  actionPath: string,
  pathParams?: Record<string, string>,
  query?: Record<string, string | number | boolean>,
): string {
  const safeBase = normalizeApiToolBaseUrl(baseUrl);
  if (!safeBase) {
    throw new Error("API tool baseUrl must be HTTPS or loopback HTTP.");
  }
  const rawPath = actionPath.trim() || "/";
  if (/[\r\n\0]/.test(rawPath) || rawPath.includes("://") || /(^|\/)\.\.(\/|$)/.test(rawPath)) {
    throw new Error(`Invalid API tool action path: ${rawPath}`);
  }
  const substituted = rawPath.replace(/\{([A-Za-z0-9_.-]+)\}/g, (_match, key: string) => {
    const replacement = pathParams?.[key];
    if (typeof replacement !== "string" || !replacement.trim()) {
      throw new Error(`Missing required path parameter "${key}".`);
    }
    const clean = replacement.trim();
    if (clean.includes("://") || clean.includes("..")) {
      throw new Error(`Unsafe path parameter value for "${key}".`);
    }
    return clean
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
  });
  const baseObj = new URL(safeBase);
  const joinedPath = `${baseObj.pathname.replace(/\/+$/, "")}/${substituted.replace(/^\/+/, "")}`;
  const target = new URL(baseObj.origin);
  target.pathname = joinedPath.startsWith("/") ? joinedPath : `/${joinedPath}`;
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null) continue;
      target.searchParams.set(k, String(v));
    }
  }
  if (target.origin !== baseObj.origin) {
    throw new Error("Resolved API tool URL escaped configured base origin.");
  }
  return target.toString();
}

export type PublicApiToolDescriptor = {
  id: string;
  name: string;
  description: string;
  host: string;
  actions: Array<{
    name: string;
    description: string;
    method: ApiToolMethod;
    path: string;
    defaultBodyKeys?: string[];
    saveBinaryOutput?: boolean;
  }>;
};

export function publicApiToolCatalog(
  tools: readonly ApiToolConfig[] | undefined,
  runtimeId?: McpRuntimeId,
): PublicApiToolDescriptor[] {
  return apiToolsForRuntime(tools, runtimeId).map((tool) => {
    let host = tool.baseUrl;
    try {
      host = new URL(tool.baseUrl).host;
    } catch {
      // keep baseUrl string if somehow unparseable
    }
    return {
      id: tool.id,
      name: tool.name,
      description: tool.description,
      host,
      actions: tool.actions.map((action) => ({
        name: action.name,
        description: action.description,
        method: action.method,
        path: action.path,
        ...(action.defaultBody ? { defaultBodyKeys: Object.keys(action.defaultBody) } : {}),
        ...(action.saveBinaryOutput ? { saveBinaryOutput: true } : {}),
      })),
    };
  });
}

export function redactApiToolSecrets(text: string, secrets: ReadonlyArray<string | undefined>): string {
  let next = text;
  for (const raw of secrets) {
    const secret = raw?.trim();
    if (!secret || secret.length < 4) continue;
    next = next.split(secret).join("[redacted-key]");
  }
  return next;
}

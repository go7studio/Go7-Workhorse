export type CatalogApi = "openai-completions" | "anthropic-messages";

export type ProviderBillingKind = "subscription" | "gateway" | "direct" | "local";

export type CatalogModel = {
  id: string;
  name: string;
  contextWindow: number;
};

export type ProviderPreset = {
  id: string;
  name: string;
  hint: string;
  color: string;
  baseUrl: string;
  api: CatalogApi;
  billing: ProviderBillingKind;
  models: CatalogModel[];
  keyPrefixes: string[];
};

export const PROVIDER_BILLING_GROUPS: {
  id: ProviderBillingKind;
  label: string;
  copy: string;
}[] = [
  {
    id: "subscription",
    label: "Subscription plans",
    copy: "A membership or token plan on that host.",
  },
  {
    id: "gateway",
    label: "Gateway credits / BYOK",
    copy: "Prepaid gateway credits, or your own keys through that gateway.",
  },
  {
    id: "direct",
    label: "Direct API billing",
    copy: "Pay that host per token or from a prepaid balance.",
  },
  {
    id: "local",
    label: "On this Mac",
    copy: "A local OpenAI-compatible shim. Fail closed if it is down.",
  },
];

/** Documented baselines. No keys. Probe /v1/models when the host reports context. */
export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "minimax",
    name: "MiniMax",
    hint: "Token Plan keys start with sk-cp-. M4, M3, and DeepSeek V4.1 Flash are 1M context.",
    color: "#ff9f0a",
    baseUrl: "https://api.minimax.io/v1",
    api: "openai-completions",
    billing: "subscription",
    keyPrefixes: ["sk-cp-"],
    models: [
      { id: "MiniMax-M4", name: "MiniMax M4", contextWindow: 1_000_000 },
      { id: "DeepSeek-Flash", name: "DeepSeek V4.1 Flash", contextWindow: 1_000_000 },
      { id: "MiniMax-M3", name: "MiniMax M3", contextWindow: 1_000_000 },
      { id: "MiniMax-M2.7", name: "MiniMax M2.7", contextWindow: 204_800 },
      { id: "MiniMax-M2.5", name: "MiniMax M2.5", contextWindow: 204_800 },
    ],
  },
  {
    id: "synthetic",
    name: "Synthetic",
    hint: "Keys start with syn_. OpenAI-compatible.",
    color: "#bf5af2",
    baseUrl: "https://api.synthetic.new/openai/v1",
    api: "openai-completions",
    billing: "subscription",
    keyPrefixes: ["syn_"],
    models: [
      { id: "syn:large:text", name: "syn:large:text", contextWindow: 524_288 },
      { id: "syn:large:vision", name: "syn:large:vision", contextWindow: 524_288 },
      { id: "hf:zai-org/GLM-5.2", name: "GLM 5.2", contextWindow: 524_288 },
      { id: "hf:moonshotai/Kimi-K3Beta", name: "Kimi K3", contextWindow: 524_288 },
      { id: "hf:moonshotai/Kimi-K3", name: "Kimi K3 legacy", contextWindow: 524_288 },
    ],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    hint: "Keys start with sk-or-.",
    color: "#64d2ff",
    baseUrl: "https://openrouter.ai/api/v1",
    api: "openai-completions",
    billing: "gateway",
    keyPrefixes: ["sk-or-"],
    models: [{ id: "openrouter/auto", name: "OpenRouter Auto", contextWindow: 128_000 }],
  },
  {
    id: "groq",
    name: "Groq",
    hint: "Keys start with gsk_. Rate limits are in response headers; leftover stays unknown.",
    color: "#ff375f",
    baseUrl: "https://api.groq.com/openai/v1",
    api: "openai-completions",
    billing: "direct",
    keyPrefixes: ["gsk_"],
    models: [{ id: "llama-3.3-70b-versatile", name: "Llama 3.3 70B", contextWindow: 131_072 }],
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    hint: "OpenAI-compatible. Official balance ping fills prepaid, not a leftover ring.",
    color: "#0071e3",
    baseUrl: "https://api.deepseek.com",
    api: "openai-completions",
    billing: "direct",
    keyPrefixes: [],
    models: [
      { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro", contextWindow: 1_000_000 },
      { id: "deepseek-v4-flash", name: "DeepSeek V4 Flash", contextWindow: 1_000_000 },
    ],
  },
  {
    id: "together",
    name: "Together",
    hint: "OpenAI-compatible. Prepaid credits. Leftover stays unknown.",
    color: "#30d158",
    baseUrl: "https://api.together.ai/v1",
    api: "openai-completions",
    billing: "direct",
    keyPrefixes: [],
    models: [{ id: "meta-llama/Llama-3.3-70B-Instruct-Turbo", name: "Llama 3.3 70B Turbo", contextWindow: 131_072 }],
  },
  {
    id: "fireworks",
    name: "Fireworks",
    hint: "OpenAI-compatible. Quota list needs an account id, so leftover stays unknown.",
    color: "#ffd60a",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    api: "openai-completions",
    billing: "direct",
    keyPrefixes: [],
    models: [{ id: "accounts/fireworks/models/llama-v3p3-70b-instruct", name: "Llama 3.3 70B", contextWindow: 131_072 }],
  },
  {
    id: "huggingface",
    name: "Hugging Face",
    hint: "Keys start with hf_. Router leftover is dashboard-only.",
    color: "#ffb340",
    baseUrl: "https://router.huggingface.co/v1",
    api: "openai-completions",
    billing: "gateway",
    keyPrefixes: ["hf_"],
    models: [{ id: "meta-llama/Llama-3.3-70B-Instruct", name: "Llama 3.3 70B", contextWindow: 131_072 }],
  },
  {
    id: "novita",
    name: "Novita",
    hint: "OpenAI-compatible. Official balance ping fills prepaid, not a leftover ring.",
    color: "#5e5ce6",
    baseUrl: "https://api.novita.ai/openai",
    api: "openai-completions",
    billing: "direct",
    keyPrefixes: [],
    models: [{ id: "deepseek/deepseek-v3.1", name: "DeepSeek V3.1", contextWindow: 128_000 }],
  },
  {
    id: "cerebras",
    name: "Cerebras",
    hint: "OpenAI-compatible. Rate limits are in the console, leftover stays unknown.",
    color: "#7d7aff",
    baseUrl: "https://api.cerebras.ai/v1",
    api: "openai-completions",
    billing: "direct",
    keyPrefixes: [],
    models: [{ id: "llama-3.3-70b", name: "Llama 3.3 70B", contextWindow: 131_072 }],
  },
  {
    id: "aimlapi",
    name: "AI/ML API",
    hint: "OpenAI-compatible. Official billing ping fills prepaid, not a leftover ring.",
    color: "#ac8e68",
    baseUrl: "https://api.aimlapi.com/v1",
    api: "openai-completions",
    billing: "direct",
    keyPrefixes: [],
    models: [{ id: "meta-llama/Llama-3.3-70B-Instruct-Turbo", name: "Llama 3.3 70B", contextWindow: 131_072 }],
  },
  {
    id: "kimi",
    name: "Kimi Code",
    hint: "Kimi Code membership. Leftover stays unknown until the host publishes leftover JSON.",
    color: "#e85d04",
    baseUrl: "https://api.kimi.com/coding/v1",
    api: "openai-completions",
    billing: "subscription",
    keyPrefixes: [],
    models: [
      { id: "kimi-for-coding", name: "Kimi K2.7 Code", contextWindow: 256_000 },
      { id: "k3-256k", name: "Kimi K3 256K", contextWindow: 256_000 },
      { id: "k3", name: "Kimi K3", contextWindow: 1_000_000 },
      { id: "kimi-for-coding-highspeed", name: "Kimi K2.7 Code HighSpeed", contextWindow: 256_000 },
    ],
  },
  {
    id: "vercel",
    name: "Vercel AI Gateway",
    hint: "Gateway credits and BYOK. Official credits ping fills prepaid, not a leftover ring.",
    color: "#171717",
    baseUrl: "https://ai-gateway.vercel.sh/v1",
    api: "openai-completions",
    billing: "gateway",
    keyPrefixes: [],
    models: [
      { id: "poolside/laguna-s-2.1-free", name: "Laguna S 2.1 Free", contextWindow: 256_000 },
      { id: "alibaba/qwen3.7-flash", name: "Qwen 3.7 Flash", contextWindow: 991_000 },
    ],
  },
  {
    id: "gemini",
    name: "Gemini API",
    hint: "Gemini API pay-as-you-go. Leftover stays unknown until the host publishes leftover JSON.",
    color: "#4285f4",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    api: "openai-completions",
    billing: "direct",
    keyPrefixes: [],
    models: [{ id: "gemini-3.7-flash", name: "Gemini 3.7 Flash", contextWindow: 1_000_000 }],
  },
  {
    id: "anthropic",
    name: "Anthropic",
    hint: "Console keys start with sk-ant-api or sk-ant-usr. Max 20x includes $200 of Platform credit each month. This slot spends API credit. The balance is not published to the key, so the ring stays unread. The Claude login on the desk stays the Max plan.",
    color: "#d97757",
    baseUrl: "https://api.anthropic.com",
    api: "anthropic-messages",
    billing: "direct",
    keyPrefixes: ["sk-ant-api", "sk-ant-usr"],
    models: [
      { id: "claude-haiku-5-5", name: "Haiku 5.5", contextWindow: 1_000_000 },
      { id: "claude-sonnet-5-5", name: "Sonnet 5.5", contextWindow: 1_000_000 },
      { id: "claude-opus-5-5", name: "Opus 5.5", contextWindow: 1_000_000 },
      { id: "claude-fable-5-1", name: "Fable 5.1", contextWindow: 1_000_000 },
    ],
  },
  {
    id: "grok-bot",
    name: "Grok Bot",
    hint: "Local OpenAI-compatible shim on 127.0.0.1. Fail closed if it is down. Do not paste a pairing token.",
    color: "#64d2ff",
    baseUrl: "http://127.0.0.1:8787/v1",
    api: "openai-completions",
    billing: "local",
    keyPrefixes: [],
    models: [{ id: "grok-bot", name: "Grok Bot", contextWindow: 128_000 }],
  },
  {
    id: "dgx-spark",
    name: "DGX Spark",
    hint: "Qwen on the Spark gateway. NVIDIA Sync is SSH: local-forward 8788, then Test API collects /v1/models. Fail closed if the tunnel is down.",
    color: "#76b900",
    baseUrl: "http://127.0.0.1:8788/v1",
    api: "openai-completions",
    billing: "local",
    keyPrefixes: [],
    models: [
      { id: "qwen3.8-27b", name: "Qwen 3.8 27B", contextWindow: 262_144 },
      { id: "deepseek-v4-flash-0731", name: "DeepSeek V4 Flash (Abliterated)", contextWindow: 524_288 },
    ],
  },
];

export function providerPresetsByBilling(): {
  group: (typeof PROVIDER_BILLING_GROUPS)[number];
  presets: ProviderPreset[];
}[] {
  return PROVIDER_BILLING_GROUPS.map((group) => ({
    group,
    presets: PROVIDER_PRESETS.filter((item) => item.billing === group.id),
  })).filter((item) => item.presets.length > 0);
}

export function findProvider(id: string | undefined): ProviderPreset | undefined {
  if (!id) return undefined;
  return PROVIDER_PRESETS.find((item) => item.id === id);
}

export function detectProviderFromKey(apiKey: string): ProviderPreset | undefined {
  const key = apiKey.trim();
  if (!key) return undefined;
  const hits = PROVIDER_PRESETS.filter((item) =>
    item.keyPrefixes.some((prefix) => key.startsWith(prefix)),
  );
  return hits.length === 1 ? hits[0] : undefined;
}

export function detectProviderFromUrl(baseUrl: string): ProviderPreset | undefined {
  const url = baseUrl.trim().replace(/\/+$/, "").toLowerCase();
  if (!url) return undefined;
  return PROVIDER_PRESETS.find((item) => url.startsWith(item.baseUrl.toLowerCase().replace(/\/+$/, "")));
}

export function catalogModel(preset: ProviderPreset, modelId?: string): CatalogModel {
  const wanted = modelId?.trim();
  return preset.models.find((item) => item.id === wanted) ?? preset.models[0]!;
}

export function knownContextWindow(model: string): number | undefined {
  const key = model.trim().toLowerCase();
  if (!key) return undefined;
  for (const preset of PROVIDER_PRESETS) {
    for (const item of preset.models) {
      if (item.id.toLowerCase() === key) return item.contextWindow;
    }
  }
  return undefined;
}

export function contextFromModelList(payload: unknown, model: string): number | undefined {
  const want = model.trim().toLowerCase();
  const rows = Array.isArray((payload as { data?: unknown })?.data)
    ? ((payload as { data: unknown[] }).data)
    : Array.isArray(payload)
      ? payload
      : [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id : typeof rec.name === "string" ? rec.name : "";
    if (id.toLowerCase() !== want) continue;
    for (const field of ["context_length", "context_window", "contextWindow", "max_context_length", "max_input_tokens"]) {
      const value = rec[field];
      if (typeof value === "number" && value > 0) return Math.round(value);
    }
  }
  return undefined;
}

export function draftFromProvider(
  preset: ProviderPreset,
  modelId?: string,
): {
  name: string;
  color: string;
  baseUrl: string;
  model: string;
  api: CatalogApi;
  contextWindow: number;
} {
  const picked = catalogModel(preset, modelId);
  return {
    name: picked.name,
    color: preset.color,
    baseUrl: preset.baseUrl,
    model: picked.id,
    api: preset.api,
    contextWindow: picked.contextWindow,
  };
}

export function fillEmptyFromProvider<T extends Record<string, unknown>>(
  current: T,
  preset: ProviderPreset,
  modelId?: string,
): T & {
  name: string;
  color: string;
  baseUrl: string;
  model: string;
  api: CatalogApi;
  contextWindow: number;
} {
  const filled = draftFromProvider(preset, modelId);
  const name = typeof current.name === "string" ? current.name.trim() : "";
  const baseUrl = typeof current.baseUrl === "string" ? current.baseUrl.trim() : "";
  const model = typeof current.model === "string" ? current.model.trim() : "";
  const color = typeof current.color === "string" ? current.color.trim() : "";
  const context =
    typeof current.contextWindow === "number" && current.contextWindow > 0 && current.contextWindow !== 128_000
      ? current.contextWindow
      : filled.contextWindow;
  return {
    ...current,
    ...filled,
    name: name || filled.name,
    color: color || filled.color,
    baseUrl: baseUrl || filled.baseUrl,
    model: model || filled.model,
    contextWindow: context,
  };
}

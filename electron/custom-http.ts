import { peelAskMarkup, peelThinkTags } from "../src/lib/markdown";
import type { ChatImage, EffortLevel, ModelInputCapabilities } from "../src/lib/types";
import { grokBotSessionUser } from "../src/lib/grok-bot-shim";
import { readImagesForTextModel } from "./image-text";
import { discoverSenseModel, perceiveMedia } from "./media-sense";
import { attachmentTextForModel, isPicture } from "../src/lib/images";
import { inferCustomApi, type CustomApiKind } from "./custom-login";
import { contextFromModelList, knownContextWindow as catalogContextWindow } from "../src/lib/provider-catalog";
import fs from "node:fs";
import path from "node:path";
import { customHttpIdentityHeaders, grokBotShimDownMessage, isLocalCustomUrl, isPrivateOrTailnetHost } from "../src/lib/custom-http-identity";
export { isLocalCustomUrl, isPrivateOrTailnetHost };
import { grokBotLoopbackApiKey, grokBotShimSecretsPath, parseGrokBotShimSecrets, type GrokBotShimSecrets } from "../src/lib/grok-bot-shim";
import {
  customHttpTools,
  customHttpToolsOpenAi,
  parseAnthropicToolUseBlock,
  parseLeftoverToolCalls,
  parseOpenAiToolCall,
  type CustomToolResult,
  type CustomToolUse,
} from "./custom-tools";

export type { CustomToolResult, CustomToolUse };

/**
 * This install's shim row: its loopback token and the port it listens on. Both
 * answers come from the same file, so read it once and let the port travel with
 * the token — the token check and the late-answer lane have to agree on which
 * door is the shim.
 */
function grokBotDeskShim(): GrokBotShimSecrets | undefined {
  const userData = process.env.WORKHORSE_USER_DATA || (process.env.WORKHORSE_STATE_PATH ? path.dirname(process.env.WORKHORSE_STATE_PATH) : "");
  if (!userData) return undefined;
  try {
    const sep = userData.includes("\\") && !userData.includes("/") ? "\\" : "/";
    return parseGrokBotShimSecrets(JSON.parse(fs.readFileSync(grokBotShimSecretsPath(userData, sep), "utf8")));
  } catch {
    return undefined;
  }
}

function grokBotDeskApiKey(baseUrl: string, apiKey: string, shim = grokBotDeskShim()): string {
  return grokBotLoopbackApiKey(baseUrl, apiKey, shim);
}

export type CustomHttpConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
  api?: CustomApiKind;
  inputs?: Partial<ModelInputCapabilities>;
};

export type CustomHttpTool = { name: string; description: string; input_schema: Record<string, unknown> };

/** A thinking block exactly as an Anthropic-style host sent it. */
export type CustomThinkingBlock =
  | { type: "thinking"; thinking: string; signature?: string }
  | { type: "redacted_thinking"; data: string };

export type CustomChatMessage = {
  role: "user" | "assistant";
  text: string;
  images?: ChatImage[];
  toolUses?: CustomToolUse[];
  toolResults?: CustomToolResult[];
  /** Provider-required replay for a thinking assistant tool-call row. */
  reasoning?: string;
  /**
   * The thinking blocks that led to this row's tool calls. Anthropic-style
   * hosts (MiniMax among them) ask for them back unchanged on the next tool
   * round; without them the model starts each round without its own plan.
   */
  thinking?: CustomThinkingBlock[];
};

export type CustomHttpUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
};

export type CustomHttpHandlers = {
  onChunk?: (text: string) => void;
  onThought?: (text: string) => void;
  onUsage?: (usage: CustomHttpUsage) => void;
  onToolUse?: (tool: CustomToolUse) => void;
};

type OpenAiToolCallPart = { id?: string; name: string; argumentsJson: string };
export type OpenAiToolCallState = Map<number, OpenAiToolCallPart>;

function flushOpenAiToolCalls(
  pending: OpenAiToolCallState,
  handlers: CustomHttpHandlers,
): CustomToolUse[] {
  const tools: CustomToolUse[] = [];
  for (const [index, part] of [...pending.entries()].sort(([left], [right]) => left - right)) {
    if (!part.name) continue;
    pending.delete(index);
    let input: Record<string, unknown> = {};
    if (part.argumentsJson.trim()) {
      try {
        const parsed = JSON.parse(part.argumentsJson) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          input = { __toolArgsError: `Malformed tool arguments for ${part.name}: expected a JSON object.` };
        } else {
          input = parsed as Record<string, unknown>;
        }
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        input = { __toolArgsError: `Malformed JSON tool arguments for ${part.name}: ${detail}` };
      }
    }
    const tool = {
      id: part.id || `call_${index}_${part.name}`,
      name: parseOpenAiToolCall({ name: part.name })?.name ?? part.name,
      input,
    };
    tools.push(tool);
    handlers.onToolUse?.(tool);
  }
  pending.clear();
  return tools;
}

/** Streaming providers may repeat the same request totals across start/delta events. */
export function mergeCustomUsageSnapshot(
  base: CustomHttpUsage | undefined,
  next: CustomHttpUsage,
): CustomHttpUsage {
  if (!base) return next;
  return {
    inputTokens: next.inputTokens > 0 ? next.inputTokens : base.inputTokens,
    outputTokens: next.outputTokens > 0 ? next.outputTokens : base.outputTokens,
    cacheReadTokens: next.cacheReadTokens > 0 ? next.cacheReadTokens : base.cacheReadTokens,
    cacheWriteTokens: next.cacheWriteTokens > 0 ? next.cacheWriteTokens : base.cacheWriteTokens,
  };
}

export const CUSTOM_NOT_CONFIGURED = "Custom model is not configured. Add a base URL, model, and API key.";

/**
 * What a failed custom call actually means, in the words of the thing that
 * needs fixing.
 *
 * Every non-2xx used to be rethrown as one blob — the status number and
 * whatever the host put in the body. A plan-exhausted Grok answered with
 * "Internal error" and that is all anyone saw for a week, while the fix was to
 * top up an account. The status already says which door closed; this says it
 * out loud and keeps the host's own words after it, because the host is still
 * the authority on its own failure.
 */
/**
 * The shapes a credential takes when a host quotes the request back at you.
 *
 * Hosts do this. A 401 body often repeats the Authorization header it rejected,
 * and a gateway's validation error can name the field and its value. That text
 * is carried into an error message the renderer shows, so the key would leave
 * the main process by the one route that was never meant to carry it. Redaction
 * happens before the message is built, so no caller can forget.
 *
 * Chasing vendor prefixes does not end: `sk-`, then `hf_`, then a Google key
 * with no prefix at all, then the same key in a query string. So the last rule
 * is not a prefix at all, it is a shape — a long opaque run, whatever issued it.
 * The named rules above it stay because they catch shorter keys, and because a
 * `Bearer` or a `token=` says "secret" no matter how short the value is.
 *
 * What every rule has to leave alone is a model id. `hf:moonshotai/Kimi-K3` is
 * the same alphabet as a token, and a message that redacts the model it failed
 * on has stopped being a message.
 *
 * Two thresholds carry that line:
 *
 * - A vendor prefix counts only ahead of twelve unbroken characters. That
 *   clears `rate_limit`, which is ten, and no English phrase in an error body
 *   runs further before its first space.
 * - An unprefixed run counts at thirty-two characters, and only when twenty of
 *   them are unbroken letters and digits. A hex blob is thirty-two unbroken. A
 *   model name is words joined by hyphens, and the longest word in
 *   `hf:nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4` — thirty-nine
 *   characters, and a real row in Synthetic's catalog — is `Nemotron`, eight.
 */
const SECRET_SHAPES: [RegExp, string][] = [
  // A parameter that names a credential. The value is secret at any length.
  [/\b(?:api[_-]?key|access[_-]?token|authorization|token|key)=[^&\s"'#]+/gi, "[redacted]"],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [redacted]"],
  [/\bBasic\s+[A-Za-z0-9+/=_-]{16,}/gi, "Basic [redacted]"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "[redacted]"],
  [/\bAIza[0-9A-Za-z_-]{20,}/g, "[redacted]"],
  [/\b(?:sk|hf|syn|pk|xai|gsk|ghp|api)[-_][A-Za-z0-9_-]{12,}[A-Za-z0-9._~+/=-]*/gi, "[redacted]"],
  [/("(?:[a-z_-]*(?:api[_-]?key|authorization|token|secret)[a-z_-]*)"\s*:\s*")[^"]{8,}(")/gi, "$1[redacted]$2"],
];

/** A long run with no `:` or `/` in it, because those are what a model id has. */
const OPAQUE_RUN = /\b[A-Za-z0-9_-]{32,}\b/g;

/** Unbroken letters and digits inside that run. Not global: this one is only tested. */
const DENSE_RUN = /[A-Za-z0-9]{20,}/;

/** Strip anything key-shaped out of a host's own words. */
export function redactSecrets(text: string): string {
  let next = text;
  for (const [shape, mask] of SECRET_SHAPES) next = next.replace(shape, mask);
  return next.replace(OPAQUE_RUN, (run) => (DENSE_RUN.test(run) ? "[redacted]" : run));
}

/** llama.cpp says this when the loaded model has no vision projector. */
export function hostRefusedImages(detail: string): boolean {
  return /image input is not supported|mmproj/i.test(detail);
}

function payloadCarriesImage(payload: Record<string, unknown>): boolean {
  const raw = JSON.stringify(payload);
  return raw.includes("\"image_url\"") || raw.includes("\"type\":\"image\"");
}

export function customHttpErrorMessage(status: number, detail = ""): string {
  const said = redactSecrets(detail.trim().replace(/\s+/g, " ")).slice(0, 180);
  const cause =
    status === 401 || status === 403
      ? "the endpoint rejected the API key"
      : status === 404
        ? "the model or the path was not found"
        : status === 413
          ? "the request was too large"
          : status === 429
            ? "rate limited, and it was still limited after the retries"
            : status === 503 || status === 504
              ? "the endpoint is busy or gone"
              : "";
  const head = cause ? `Custom model HTTP ${status}: ${cause}` : `Custom model HTTP ${status}`;
  return said ? `${head} — ${said}` : head;
}

const KNOWN_WINDOWS: Record<string, number> = {
  "minimax-m2.1": 204_800,
};

export type CustomProbeResult = {
  ok: boolean;
  message: string;
  contextWindow?: number;
  model?: string;
  api?: CustomApiKind;
};

export function knownContextWindow(model: string): number | undefined {
  return catalogContextWindow(model) ?? KNOWN_WINDOWS[model.trim().toLowerCase()];
}

export function resolveCustomApi(config: CustomHttpConfig): CustomApiKind {
  return config.api ?? inferCustomApi(config.baseUrl);
}

export function customMessagesUrl(baseUrl: string, api: CustomApiKind): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (api === "openai-completions") {
    if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
    if (/\/(v1|openai)$/i.test(trimmed)) return `${trimmed}/chat/completions`;
    return `${trimmed}/v1/chat/completions`;
  }
  if (/\/v1\/messages$/i.test(trimmed)) return trimmed;
  if (/\/v1$/i.test(trimmed)) return `${trimmed}/messages`;
  return `${trimmed}/v1/messages`;
}

function minimaxBudget(effort?: EffortLevel | string | null): number | undefined {
  if (effort === "minimal") return 1024;
  if (effort === "low") return 2048;
  if (effort === "medium") return 4096;
  if (effort === "high") return 8192;
  if (effort === "xhigh" || effort === "max" || effort === "ultra" || effort === "adaptive") return 8192;
  return undefined;
}

export function customThinking(model: string, effort?: EffortLevel | string | null): Record<string, unknown> | undefined {
  const slug = model.trim().toLowerCase();
  if (!slug.includes("minimax") && slug !== "deepseek-flash") return undefined;
  // M4 thinking is always on. The dial changes the budget. Off is not a mode.
  if (effort === "off" && !slug.includes("minimax-m4")) return { type: "disabled" };
  const budget = minimaxBudget(effort);
  if (budget) return { type: "enabled", budget_tokens: budget };
  return { type: "enabled", budget_tokens: slug.includes("minimax-m4") ? 1024 : 4096 };
}

const REPLY_TOKENS = 4096;
const CLAUDE_DEFAULT_REPLY_TOKENS = 16_384;

/** Anthropic/MiniMax `max_tokens` must exceed thinking budget or the visible reply is empty. */
export function customMaxTokens(model: string, effort?: EffortLevel | string | null, override?: number): number {
  if (override && override > 0) return override;
  const thinking = customThinking(model, effort);
  const budget =
    thinking && thinking.type === "enabled" && typeof thinking.budget_tokens === "number" ? thinking.budget_tokens : 0;
  return budget + REPLY_TOKENS;
}

function isOfficialDeepSeekUrl(baseUrl?: string): boolean {
  const trimmed = baseUrl?.trim();
  if (!trimmed) return false;
  try {
    const host = new URL(/^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`).hostname.toLowerCase();
    return host === "api.deepseek.com" || host.endsWith(".api.deepseek.com");
  } catch {
    return false;
  }
}

/**
 * Let local/self-hosted and OpenAI-compatible servers use the full remaining
 * context window by omitting `max_tokens` unless the caller sets an explicit
 * ceiling or calls official DeepSeek (which defaults to 4K if omitted).
 */
export function openAiDefaultMaxTokens(
  model: string,
  effort?: EffortLevel | string | null,
  baseUrl?: string,
): number | undefined {
  if (isOfficialDeepSeekUrl(baseUrl)) {
    return Math.max(8192, customMaxTokens(model, effort));
  }
  return undefined;
}

function imageBlock(image: ChatImage): Record<string, unknown> {
  return {
    type: "image",
    source: {
      type: "base64",
      media_type: image.mimeType || "image/png",
      data: image.data,
    },
  };
}

function joinedRead(attachment: ChatImage, reads?: ReadonlyMap<string, string>): string | undefined {
  if (!reads) return undefined;
  const parts: string[] = [];
  const own = reads.get(attachment.id);
  if (own?.trim()) parts.push(own.trim());
  for (const frame of attachment.derivedImages ?? []) {
    const text = reads.get(frame.id)?.trim();
    if (text) parts.push(text);
  }
  return parts.join("\n");
}

export const MAX_INLINE_ATTACHMENT_CHARS = 64_000;

/**
 * Cap total inlined text across attachments on a single custom HTTP message so
 * multi-file folder drops do not blow the model context window. Overflow files
 * that already live on disk keep a `Linked file ...` path reference instead.
 */
export function boundInlineAttachments(
  images: readonly ChatImage[],
  maxInlineChars = MAX_INLINE_ATTACHMENT_CHARS,
): ChatImage[] {
  let remaining = Math.max(0, maxInlineChars);
  return images.map((attachment) => {
    if (!attachment.text || attachment.directory || attachment.text.startsWith("Direct attention:")) {
      return attachment;
    }
    if (attachment.text.length <= remaining) {
      remaining -= attachment.text.length;
      return attachment;
    }
    if (attachment.sourcePath) {
      return { ...attachment, kind: attachment.kind ?? "file", text: undefined };
    }
    if (remaining >= 2_000) {
      const kept = remaining;
      remaining = 0;
      return {
        ...attachment,
        text: `${attachment.text.slice(0, kept)}\n… [truncated ${attachment.text.length - kept} chars to fit model context]`,
      };
    }
    remaining = 0;
    return {
      ...attachment,
      text: `[omitted ${attachment.text.length} chars to fit model context]`,
    };
  });
}

function anthropicAttachmentBlocks(
  attachment: ChatImage,
  inputs?: Partial<ModelInputCapabilities>,
  reads?: ReadonlyMap<string, string>,
): Record<string, unknown>[] {
  const allowImages = inputs?.images !== false;
  if (isPicture(attachment) && attachment.data && allowImages) {
    if (attachment.text?.startsWith("Direct attention:")) {
      const frames = [attachment, ...(attachment.derivedImages ?? []).filter((frame) => frame.data)];
      return [{ type: "text", text: attachment.text }, ...frames.map(imageBlock)];
    }
    return [imageBlock(attachment)];
  }
  if (
    attachment.kind === "document" &&
    attachment.mimeType === "application/pdf" &&
    attachment.data &&
    inputs?.documents !== false
  ) {
    return [{
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: attachment.data },
      title: attachment.name,
    }];
  }
  return [
    { type: "text", text: attachmentTextForModel(attachment, allowImages, joinedRead(attachment, reads)) },
    ...(attachment.directory && attachment.text ? [{ type: "text", text: attachment.text }] : []),
    ...(allowImages ? (attachment.derivedImages ?? []).filter((frame) => frame.data).map(imageBlock) : []),
  ];
}

function openAiAttachmentBlocks(
  attachment: ChatImage,
  inputs?: Partial<ModelInputCapabilities>,
  reads?: ReadonlyMap<string, string>,
): Record<string, unknown>[] {
  const allowImages = inputs?.images !== false;
  if (isPicture(attachment) && attachment.data && allowImages) {
    if (attachment.text?.startsWith("Direct attention:")) {
      const frames = [attachment, ...(attachment.derivedImages ?? []).filter((frame) => frame.data)];
      return [
        { type: "text", text: attachment.text },
        ...frames.map((frame) => ({
          type: "image_url",
          image_url: { url: `data:${frame.mimeType || "image/jpeg"};base64,${frame.data}` },
        })),
      ];
    }
    return [{ type: "image_url", image_url: { url: `data:${attachment.mimeType || "image/png"};base64,${attachment.data}` } }];
  }
  if (attachment.kind === "audio" && attachment.data && inputs?.audio !== false) {
    const format = attachment.mimeType.includes("wav") ? "wav" : attachment.mimeType.includes("mpeg") ? "mp3" : "";
    if (format) return [{ type: "input_audio", input_audio: { data: attachment.data, format } }];
  }
  return [
    { type: "text", text: attachmentTextForModel(attachment, allowImages, joinedRead(attachment, reads)) },
    ...(attachment.directory && attachment.text ? [{ type: "text", text: attachment.text }] : []),
    ...(allowImages
      ? (attachment.derivedImages ?? []).filter((frame) => frame.data).map((frame) => ({
          type: "image_url",
          image_url: { url: `data:${frame.mimeType || "image/jpeg"};base64,${frame.data}` },
        }))
      : []),
  ];
}

const EPHEMERAL_CACHE = { type: "ephemeral" } as const;

/** Last tool is the first cache breakpoint, so the whole tool list is one prefix. */
function anthropicCachedTools(tools: CustomHttpTool[]): Array<CustomHttpTool | (CustomHttpTool & { cache_control: typeof EPHEMERAL_CACHE })> {
  if (tools.length === 0) return tools;
  return tools.map((tool, index) => (index === tools.length - 1 ? { ...tool, cache_control: EPHEMERAL_CACHE } : tool));
}

/** A plain string becomes a text block only when the mark needs a block to sit on. */
function attachCacheControl(message: { content: unknown }): void {
  if (typeof message.content === "string") {
    message.content = [{ type: "text", text: message.content, cache_control: EPHEMERAL_CACHE }];
    return;
  }
  if (!Array.isArray(message.content) || message.content.length === 0) return;
  const last = message.content[message.content.length - 1];
  if (!last || typeof last !== "object" || Array.isArray(last)) return;
  (last as Record<string, unknown>).cache_control = EPHEMERAL_CACHE;
}

/** Mark the message before the final user turn. Leave that turn, and tool pairing, as built. */
function markPriorTurnCache(messages: { role: string; content: unknown }[]): void {
  let lastUser = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === "user") {
      lastUser = index;
      break;
    }
  }
  if (lastUser <= 0) return;
  const prior = messages[lastUser - 1];
  if (!prior) return;
  attachCacheControl(prior);
}

export function buildAnthropicBody(input: {
  model: string;
  messages: CustomChatMessage[];
  preface?: string;
  effort?: EffortLevel | string | null;
  maxTokens?: number;
  tools?: CustomHttpTool[];
  role?: import("../src/lib/workhorse-rules").DeskRole;
  inputs?: Partial<ModelInputCapabilities>;
  reads?: ReadonlyMap<string, string>;
}): Record<string, unknown> {
  const messages: { role: "user" | "assistant"; content: unknown }[] = input.messages
    .filter((item) => item.role === "user" || item.role === "assistant")
    .map((item) => {
      if (item.role === "assistant") {
        if (item.toolUses?.length) {
          const content: Record<string, unknown>[] = [];
          // Thinking first and unchanged, as the host sent it.
          for (const block of item.thinking ?? []) content.push({ ...block });
          if (item.text.trim()) content.push({ type: "text", text: item.text });
          for (const tool of item.toolUses) {
            content.push({ type: "tool_use", id: tool.id, name: tool.name, input: tool.input ?? {} });
          }
          return { role: "assistant", content };
        }
        return { role: "assistant", content: item.text || "" };
      }
      if (item.toolResults?.length) {
        const allowImages = input.inputs?.images !== false;
        return {
          role: "user",
          content: item.toolResults.map((result) => {
            const imgs = allowImages ? (result.images ?? []).filter((img) => img.data) : [];
            return {
              type: "tool_result",
              tool_use_id: result.id,
              content: imgs.length > 0
                ? [{ type: "text", text: result.content }, ...imgs.map(imageBlock)]
                : result.content,
              is_error: result.isError === true,
            };
          }),
        };
      }
      const blocks: Record<string, unknown>[] = [];
      if (item.text.trim()) blocks.push({ type: "text", text: item.text });
      for (const image of boundInlineAttachments(item.images ?? [])) {
        blocks.push(...anthropicAttachmentBlocks(image, input.inputs, input.reads));
      }
      return { role: "user", content: blocks.length > 0 ? blocks : [{ type: "text", text: item.text || "" }] };
    });
  markPriorTurnCache(messages);
  const thinking = customThinking(input.model, input.effort);
  const baseMax = customMaxTokens(input.model, input.effort, input.maxTokens);
  const maxTokens = !input.maxTokens && !input.model.trim().toLowerCase().includes("minimax")
    ? Math.max(CLAUDE_DEFAULT_REPLY_TOKENS, baseMax)
    : baseMax;
  const body: Record<string, unknown> = {
    model: input.model,
    max_tokens: maxTokens,
    stream: true,
    messages,
    tools: anthropicCachedTools(customHttpTools(input.tools, { role: input.role })),
  };
  if (input.preface?.trim()) {
    /*
     * The system block is the same core on every request in a chat, and only
     * the messages after it move. Anthropic publishes caching on this block,
     * so it is marked in the shape they document: a text block carrying
     * cache_control. A host that does not honour it reads a plain text block
     * and loses nothing. Chat Completions has no such marker to send, so the
     * OpenAI body below keeps a plain system message.
     */
    body.system = [{ type: "text", text: input.preface.trim(), cache_control: { type: "ephemeral" } }];
  }
  if (thinking) body.thinking = thinking;
  return body;
}

export function buildOpenAiBody(input: {
  model: string;
  messages: CustomChatMessage[];
  preface?: string;
  effort?: EffortLevel | string | null;
  baseUrl?: string;
  maxTokens?: number;
  tools?: CustomHttpTool[];
  role?: import("../src/lib/workhorse-rules").DeskRole;
  inputs?: Partial<ModelInputCapabilities>;
  reads?: ReadonlyMap<string, string>;
  user?: string;
}): Record<string, unknown> {
  const messages: Record<string, unknown>[] = [];
  if (input.preface?.trim()) messages.push({ role: "system", content: input.preface.trim() });
  for (const item of input.messages) {
    if (item.role === "assistant") {
      const row: Record<string, unknown> = { role: "assistant", content: item.text || "" };
      if (item.toolUses?.length) {
        row.tool_calls = item.toolUses.map((tool) => ({
          id: tool.id,
          type: "function",
          function: { name: tool.name, arguments: JSON.stringify(tool.input ?? {}) },
        }));
      }
      if (item.reasoning?.trim()) row.reasoning_content = item.reasoning;
      messages.push(row);
      continue;
    }
    if (item.toolResults?.length) {
      const followUpImages: ChatImage[] = [];
      for (const result of item.toolResults) {
        const content = result.isError && !result.content.startsWith("[error]")
          ? `[error] ${result.content}`
          : result.content;
        messages.push({ role: "tool", tool_call_id: result.id, content });
        if (input.inputs?.images !== false && result.images?.length) {
          for (const img of result.images) {
            if (img.data) followUpImages.push(img);
          }
        }
      }
      if (followUpImages.length > 0) {
        messages.push({
          role: "user",
          content: [
            { type: "text", text: "Visual frames returned by the tool call above:" },
            ...followUpImages.map((img) => ({
              type: "image_url",
              image_url: { url: `data:${img.mimeType || "image/jpeg"};base64,${img.data}` },
            })),
          ],
        });
      }
      continue;
    }
    const parts: Record<string, unknown>[] = [];
    if (item.text.trim()) parts.push({ type: "text", text: item.text });
    for (const image of boundInlineAttachments(item.images ?? [])) {
      parts.push(...openAiAttachmentBlocks(image, input.inputs, input.reads));
    }
    messages.push({
      role: "user",
      content: parts.length > 1 || (item.images?.length ?? 0) > 0 ? parts : item.text || "",
    });
  }
  const maxTokens =
    input.maxTokens && input.maxTokens > 0
      ? input.maxTokens
      : openAiDefaultMaxTokens(input.model, input.effort, input.baseUrl);
  const body: Record<string, unknown> = {
    model: input.model,
    stream: true,
    stream_options: { include_usage: true },
    ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
    messages,
    tools: customHttpToolsOpenAi(input.tools, { role: input.role }),
  };
  const qwen38 = /qwen(?:[^a-z0-9]+)?3[._]8(?!\d)/i.test(input.model);
  if (qwen38) {
    const direct = input.effort === "off";
    body.temperature = direct ? 0.7 : 1.0;
    body.top_p = direct ? 0.8 : 0.95;
    body.presence_penalty = direct ? 1.5 : 0.0;
    body.repetition_penalty = 1.0;
    body.top_k = 20;
    body.min_p = 0.0;
    body.chat_template_kwargs = {
      enable_thinking: !direct,
      preserve_thinking: true,
    };
    if (!direct) {
      body.reasoning_effort = input.effort === "low" || input.effort === "medium" ? input.effort : "xhigh";
    }
  }
  const deepSeekOfficial = /(?:^|\.)api\.deepseek\.com(?=\/|$)/i.test(input.baseUrl ?? "");
  const deepSeek = deepSeekOfficial || /^deepseek-(?:v4-(?:pro|flash)|flash)$/i.test(input.model);
  const localDeepSeekV4 = !deepSeekOfficial && /^deepseek-v4-(?:pro|flash)-/i.test(input.model);
  if (deepSeek || localDeepSeekV4) {
    if (input.effort === "off") {
      body.thinking = { type: "disabled" };
    } else {
      body.thinking = { type: "enabled" };
      body.reasoning_effort = ["high", "xhigh", "max", "ultra", "adaptive"].includes(String(input.effort)) ? "max" : "high";
    }
  }
  if (/^minimax-m4(?:-highspeed)?$/i.test(input.model) && input.effort && input.effort !== "off") {
    const effortMap: Record<string, string> = {
      minimal: "low",
      low: "low",
      medium: "medium",
      high: "high",
      xhigh: "xhigh",
      max: "max",
      ultra: "max",
      adaptive: "high",
    };
    const mapped = effortMap[String(input.effort)];
    if (mapped) body.reasoning_effort = mapped;
  }
  if (localDeepSeekV4) {
    const direct = input.effort === "off";
    body.temperature = direct ? 0.6 : 0.8;
    body.top_p = 0.95;
    body.min_p = 0.05;
    body.presence_penalty = 0.15;
    body.chat_template_kwargs = {
      enable_thinking: !direct,
    };
  }
  if (input.user) body.user = input.user;
  return body;
}

/**
 * Read one HTTP response's usage as fresh input, cache read, cache write, out.
 *
 * The two dialects define the prompt figure in opposite ways, and the field
 * name says which one is speaking:
 *
 * - Anthropic `input_tokens` is fresh only; `cache_read_input_tokens` and
 *   `cache_creation_input_tokens` sit beside it. Take all three as they are.
 * - OpenAI `prompt_tokens` is fresh PLUS cached; the cached share is
 *   `prompt_tokens_details.cached_tokens`. Subtract it out, or every request in
 *   a tool loop bills the whole replayed conversation as new work. Kimi and
 *   MiniMax speak this dialect, and a 21-turn Kimi chat stored 3.59M "input"
 *   that way — more than the model can hold at all.
 *
 * `reasoning_tokens` are already inside `completion_tokens`, so they are not
 * added again.
 */
export function parseCustomUsage(raw: unknown): CustomHttpUsage | undefined {
  const root = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const usage = root.usage && typeof root.usage === "object" ? (root.usage as Record<string, unknown>) : root;
  const num = (value: unknown): number | undefined =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
  const details = (value: unknown): Record<string, unknown> =>
    value && typeof value === "object" ? (value as Record<string, unknown>) : {};

  const outputTokens = num(usage.output_tokens) ?? num(usage.completion_tokens) ?? num(usage.outputTokens) ?? 0;
  const anthropicInput = num(usage.input_tokens) ?? num(usage.inputTokens);
  const openaiPrompt = num(usage.prompt_tokens);
  const openaiCached = num(details(usage.prompt_tokens_details).cached_tokens) ?? num(usage.cached_tokens);
  const deepSeekCacheHit = num(usage.prompt_cache_hit_tokens);
  const deepSeekCacheMiss = num(usage.prompt_cache_miss_tokens);
  const explicitCacheRead = num(usage.cache_read_input_tokens) ?? num(usage.cache_read_tokens);
  const cacheWrite = num(usage.cache_creation_input_tokens) ?? num(usage.cache_write_tokens) ?? 0;

  let inputTokens: number;
  let cacheRead: number;
  if (deepSeekCacheHit !== undefined || deepSeekCacheMiss !== undefined) {
    inputTokens = deepSeekCacheMiss ?? 0;
    cacheRead = deepSeekCacheHit ?? 0;
  } else if (anthropicInput !== undefined) {
    inputTokens = anthropicInput;
    cacheRead = explicitCacheRead ?? 0;
  } else if (openaiPrompt !== undefined) {
    // Some OpenAI-compatible hosts send Anthropic-style cache fields beside
    // prompt_tokens; treat either as the cached share of the inclusive prompt.
    cacheRead = openaiCached ?? explicitCacheRead ?? 0;
    inputTokens = Math.max(0, openaiPrompt - cacheRead);
  } else {
    inputTokens = 0;
    cacheRead = explicitCacheRead ?? 0;
  }
  if (![inputTokens, outputTokens, cacheRead, cacheWrite].some((value) => value > 0)) {
    return undefined;
  }
  return {
    inputTokens: Math.round(inputTokens),
    outputTokens: Math.round(outputTokens),
    cacheReadTokens: Math.round(cacheRead),
    cacheWriteTokens: Math.round(cacheWrite),
  };
}

/** Drop leftover tool-call XML/JSON from the visible reply after tools were extracted for execute. */
export function sanitizeCustomReply(text: string): string {
  let next = peelThinkTags(text).body;
  next = peelAskMarkup(next);
  next = next.replace(/[\u200B-\u200D\uFEFF]/g, "");
  next = next.replace(/<tool[_-]?call\b[^>]*>[\s\S]*?<\/tool[_-]?call>/gi, "");
  next = next.replace(/<tool[_-]?call\b[^>]*>[\s\S]*$/gi, "");
  next = next.replace(/<｜DSML｜[^>]*>[\s\S]*?<\/｜DSML｜[^>]*>/gi, "");
  next = next.replace(/<｜DSML｜[\s\S]*$/gi, "");
  next = next.replace(/```(?:json|xml)?\s*\{[\s\S]*?"name"\s*:\s*"(?:workhorse|list_dir|read_file|write_file|run_command)[^"]*"[\s\S]*?\}\s*```/gi, "");
  next = next.replace(/\{[^{}]*"name"\s*:\s*"(?:workhorse|list_dir|read_file|write_file|run_command)[^"]*"[^{}]*\}/gi, "");
  return next.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

const PARTIAL_STREAM_TAGS = ["<think>", "</think>", "<tool_call>", "<tool-call>", "<ask>", "<｜dsml｜"];

function holdUnfinishedToolcall(text: string): string {
  let next = text;
  const tool = next.search(/<tool[_-]?call\b/i);
  if (tool >= 0 && !/<\/tool[_-]?call>/i.test(next.slice(tool))) next = next.slice(0, tool);
  const ask = next.search(/<ask\b/i);
  if (ask >= 0 && !/<\/ask>/i.test(next.slice(ask))) next = next.slice(0, ask);
  const dsml = next.search(/<｜DSML｜/i);
  if (dsml >= 0 && !/<\/｜DSML｜/i.test(next.slice(dsml))) next = next.slice(0, dsml);
  const lastOpen = next.lastIndexOf("<");
  if (lastOpen >= 0) {
    const tail = next.slice(lastOpen);
    if (!tail.includes(">") && !tail.includes("\n")) {
      const lower = tail.toLowerCase();
      if (PARTIAL_STREAM_TAGS.some((tag) => tag.startsWith(lower))) {
        next = next.slice(0, lastOpen);
      }
    }
  }
  return next;
}

function textFromBlocks(blocks: unknown): { text: string; thought: string } {
  if (!Array.isArray(blocks)) return { text: "", thought: "" };
  let text = "";
  let thought = "";
  for (const item of blocks) {
    if (!item || typeof item !== "object") continue;
    const block = item as Record<string, unknown>;
    if (block.type === "thinking" && typeof block.thinking === "string") thought += block.thinking;
    if (block.type === "text" && typeof block.text === "string") text += block.text;
  }
  return { text, thought };
}

export function customStreamError(payload: unknown): string | null {
  const root = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  if (!root) return null;
  const err = root.error;
  const typed = typeof root.type === "string" ? root.type : "";
  if (typed !== "error" && err == null) return null;
  if (typeof err === "string" && err.trim()) return err.trim();
  if (err && typeof err === "object") {
    const record = err as Record<string, unknown>;
    if (typeof record.message === "string" && record.message.trim()) return record.message.trim();
    if (typeof record.type === "string" && record.type.trim()) return record.type.trim();
  }
  if (typeof root.message === "string" && root.message.trim()) return root.message.trim();
  return typed === "error" ? "Custom model returned an error" : null;
}

/** Where applyAnthropicEvent keeps a tool call and the thinking blocks of one response as they stream in. */
export type AnthropicStreamState = {
  id?: string;
  name?: string;
  json: string;
  block?: string;
  /** The thinking block being streamed now. */
  open?: { thinking: string; signature?: string };
  /** Finished thinking blocks, in order. */
  blocks?: CustomThinkingBlock[];
};

function thinkingBlocksFrom(content: unknown): CustomThinkingBlock[] {
  if (!Array.isArray(content)) return [];
  const blocks: CustomThinkingBlock[] = [];
  for (const raw of content) {
    const block = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    if (block.type === "thinking" && typeof block.thinking === "string") {
      blocks.push({
        type: "thinking",
        thinking: block.thinking,
        ...(typeof block.signature === "string" && block.signature ? { signature: block.signature } : {}),
      });
    } else if (block.type === "redacted_thinking" && typeof block.data === "string") {
      blocks.push({ type: "redacted_thinking", data: block.data });
    }
  }
  return blocks;
}

export function applyAnthropicEvent(
  payload: unknown,
  handlers: CustomHttpHandlers,
  pending?: AnthropicStreamState,
): { text: string; thought: string; usage?: CustomHttpUsage; stop?: boolean; stopReason?: string; tool?: CustomToolUse } {
  const root = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const type = typeof root.type === "string" ? root.type : "";
  const delta = root.delta && typeof root.delta === "object" ? (root.delta as Record<string, unknown>) : {};
  let text = "";
  let thought = "";
  let tool: CustomToolUse | undefined;
  const inThought = pending?.block === "thinking" || pending?.block === "redacted_thinking";
  if (type === "content_block_delta") {
    if (delta.type === "thinking_delta" && typeof delta.thinking === "string") thought = delta.thinking;
    else if (typeof delta.thinking === "string") thought = delta.thinking;
    else if (delta.type === "signature_delta" && typeof delta.signature === "string" && pending?.open) {
      pending.open.signature = `${pending.open.signature ?? ""}${delta.signature}`;
    } else if (delta.type === "text_delta" && typeof delta.text === "string") {
      if (inThought) thought = delta.text;
      else text = delta.text;
    } else if (delta.type === "input_json_delta" && typeof delta.partial_json === "string" && pending) {
      pending.json += delta.partial_json;
    } else if (!delta.type && typeof delta.text === "string") {
      if (inThought) thought = delta.text;
      else text = delta.text;
    }
    if (thought && pending?.open) pending.open.thinking += thought;
  }
  if (type === "content_block_start") {
    const block = root.content_block && typeof root.content_block === "object" ? (root.content_block as Record<string, unknown>) : {};
    if (pending) pending.block = typeof block.type === "string" ? block.type : "";
    if (block.type === "text" && typeof block.text === "string") text = block.text;
    if ((block.type === "thinking" || block.type === "redacted_thinking") && typeof block.thinking === "string") {
      thought = block.thinking;
    }
    if (pending && block.type === "thinking") {
      pending.open = {
        thinking: typeof block.thinking === "string" ? block.thinking : "",
        ...(typeof block.signature === "string" && block.signature ? { signature: block.signature } : {}),
      };
    }
    if (pending && block.type === "redacted_thinking" && typeof block.data === "string") {
      (pending.blocks ??= []).push({ type: "redacted_thinking", data: block.data });
    }
    const started = parseAnthropicToolUseBlock(block);
    if (started && pending) {
      pending.id = started.id;
      pending.name = started.name;
      pending.json = started.input && Object.keys(started.input).length ? JSON.stringify(started.input) : "";
    } else if (started) {
      tool = started;
    }
  }
  if (type === "content_block_stop" && pending?.name) {
    let input: Record<string, unknown> = {};
    if (pending.json.trim()) {
      try {
        const parsed = JSON.parse(pending.json) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) input = parsed as Record<string, unknown>;
      } catch {
        input = {};
      }
    }
    tool = { id: pending.id || `tool_${pending.name}`, name: pending.name, input };
    pending.id = undefined;
    pending.name = undefined;
    pending.json = "";
    pending.block = undefined;
  } else if (type === "content_block_stop" && pending) {
    if (pending.block === "thinking" && pending.open) {
      (pending.blocks ??= []).push({
        type: "thinking",
        thinking: pending.open.thinking,
        ...(pending.open.signature ? { signature: pending.open.signature } : {}),
      });
      pending.open = undefined;
    }
    pending.block = undefined;
  }
  if (type === "message" || type === "message_delta") {
    const message = root.message && typeof root.message === "object" ? (root.message as Record<string, unknown>) : root;
    const fromBlocks = textFromBlocks(message.content);
    text = fromBlocks.text;
    thought = fromBlocks.thought;
    // A host that answers in one piece carries its thinking blocks here.
    if (pending && type === "message" && !pending.blocks?.length) {
      const blocks = thinkingBlocksFrom(message.content);
      if (blocks.length) pending.blocks = blocks;
    }
    if (Array.isArray(message.content)) {
      for (const block of message.content) {
        const parsed = parseAnthropicToolUseBlock(block);
        if (parsed) {
          tool = parsed;
          handlers.onToolUse?.(parsed);
        }
      }
    }
  }
  const usage = parseCustomUsage(root) ?? parseCustomUsage(root.message) ?? parseCustomUsage(root.usage);
  if (text) handlers.onChunk?.(text);
  if (thought) handlers.onThought?.(thought);
  if (usage) handlers.onUsage?.(usage);
  if (tool && type !== "message" && type !== "message_delta") handlers.onToolUse?.(tool);
  const stopReason =
    typeof delta.stop_reason === "string"
      ? delta.stop_reason
      : typeof root.stop_reason === "string"
        ? root.stop_reason
        : undefined;
  return { text, thought, usage, stop: type === "message_stop", stopReason, tool };
}

export function applyOpenAiChunk(
  payload: unknown,
  handlers: CustomHttpHandlers,
  pending?: OpenAiToolCallState,
): { text: string; thought: string; usage?: CustomHttpUsage; tool?: CustomToolUse; stopReason?: string } {
  const root = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const choices = Array.isArray(root.choices) ? root.choices : [];
  const first = choices[0] && typeof choices[0] === "object" ? (choices[0] as Record<string, unknown>) : {};
  const delta = first.delta && typeof first.delta === "object" ? (first.delta as Record<string, unknown>) : {};
  const text = typeof delta.content === "string" ? delta.content : "";
  const thought =
    typeof delta.reasoning === "string"
      ? delta.reasoning
      : typeof (delta.reasoning_content as string) === "string"
        ? String(delta.reasoning_content)
        : "";
  const usage = parseCustomUsage(root);
  let tool: CustomToolUse | undefined;
  const calls = Array.isArray(delta.tool_calls) ? delta.tool_calls : Array.isArray(first.tool_calls) ? first.tool_calls : [];
  for (const call of calls) {
    if (pending && call && typeof call === "object") {
      const record = call as Record<string, unknown>;
      const fn = record.function && typeof record.function === "object"
        ? (record.function as Record<string, unknown>)
        : record;
      const id = typeof record.id === "string" && record.id ? record.id : undefined;
      const declaredIndex = typeof record.index === "number" && Number.isInteger(record.index) ? record.index : undefined;
      const existingIndex = id
        ? [...pending.entries()].find(([, part]) => part.id === id)?.[0]
        : undefined;
      const index = declaredIndex ?? existingIndex ?? pending.size;
      const current = pending.get(index) ?? { name: "", argumentsJson: "" };
      if (id) current.id = id;
      if (typeof fn.name === "string") current.name += fn.name;
      if (typeof fn.arguments === "string") current.argumentsJson += fn.arguments;
      else if (fn.arguments && typeof fn.arguments === "object" && !Array.isArray(fn.arguments)) {
        current.argumentsJson += JSON.stringify(fn.arguments);
      }
      pending.set(index, current);
      continue;
    }
    const parsed = parseOpenAiToolCall(call);
    if (parsed) {
      tool = parsed;
      handlers.onToolUse?.(parsed);
    }
  }
  if (text) handlers.onChunk?.(text);
  if (thought) handlers.onThought?.(thought);
  if (usage) handlers.onUsage?.(usage);
  const stopReason = typeof first.finish_reason === "string" ? first.finish_reason : undefined;
  if (pending && stopReason) tool = flushOpenAiToolCalls(pending, handlers).at(-1);
  return { text, thought, usage, tool, stopReason };
}

export function decodeSse(buffer: string): { events: string[]; rest: string } {
  const parts = buffer.split(/\r?\n\r?\n/);
  const rest = parts.pop() ?? "";
  const events: string[] = [];
  for (const block of parts) {
    const lines = block.split(/\r?\n/).filter((line) => line.startsWith("data:"));
    const data = lines.map((line) => line.slice(5).trimStart()).join("\n").trim();
    if (data) events.push(data);
  }
  return { events, rest };
}

export const CUSTOM_PROBE_TIMEOUT_MS = 15_000;
export const CUSTOM_MODEL_TEST_TIMEOUT_MS = 30_000;
export const CUSTOM_STREAM_IDLE_TIMEOUT_MS = 120_000;
export const CUSTOM_LOCAL_STREAM_IDLE_TIMEOUT_MS = 300_000;
export const CUSTOM_LOCAL_LOAD_TIMEOUT_MS = 240_000;

export function defaultStreamIdleTimeoutMs(baseUrl: string): number {
  return isLocalCustomUrl(baseUrl)
    ? CUSTOM_LOCAL_STREAM_IDLE_TIMEOUT_MS
    : CUSTOM_STREAM_IDLE_TIMEOUT_MS;
}

function withTimeoutScope(
  timeoutMs: number,
  label: string,
  external?: AbortSignal,
): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController();
  const onExternal = () => controller.abort(external?.reason);
  if (external) {
    if (external.aborted) {
      controller.abort(external.reason);
      return { signal: controller.signal, dispose: () => {} };
    }
    external.addEventListener("abort", onExternal, { once: true });
  }
  const timer =
    timeoutMs > 0 && Number.isFinite(timeoutMs)
      ? setTimeout(() => {
          const err = new Error(`${label} timed out after ${formatTimeoutLabel(timeoutMs)}.`);
          err.name = "TimeoutError";
          controller.abort(err);
        }, timeoutMs)
      : undefined;
  return {
    signal: controller.signal,
    dispose: () => {
      if (timer !== undefined) clearTimeout(timer);
      if (external) external.removeEventListener("abort", onExternal);
    },
  };
}

function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error(String(signal.reason || "Aborted")));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(signal.reason instanceof Error ? signal.reason : new Error(String(signal.reason || "Aborted")));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function formatTimeoutLabel(ms: number): string {
  return ms >= 1000 ? `${Math.max(1, Math.round(ms / 1000))}s` : `${ms}ms`;
}

function isTimeoutError(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || /timed out/i.test(error.message));
}

/**
 * How long to wait after a socket dies before the same request is tried once.
 * A steer closes the live stream, and the Spark needs a moment to drop that
 * connection before the replacement call can connect.
 */
const DROPPED_SOCKET_RETRY_MS = 1_500;

function socketCauseText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const cause = error instanceof Error ? (error as { cause?: unknown }).cause : undefined;
  if (!cause || typeof cause !== "object") return message;
  const bits: string[] = [];
  const code = "code" in cause ? String((cause as { code?: unknown }).code ?? "") : "";
  if (code && code !== "undefined" && !message.includes(code)) bits.push(code);
  const causeMessage = cause instanceof Error ? cause.message : "";
  if (causeMessage && !message.includes(causeMessage)) bits.push(causeMessage);
  return bits.length > 0 ? `${message} (${bits.join(": ")})` : message;
}

/** A connect or reset before any HTTP status. An abort is not one of these. */
function droppedSocket(error: unknown): boolean {
  if (isTimeoutError(error)) return false;
  if (error instanceof Error && (error.name === "AbortError" || /cancelled/i.test(error.message))) return false;
  return /fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|UND_ERR|socket hang up|Connect Timeout|other side closed/i.test(
    socketCauseText(error),
  );
}

function withSocketCause(error: unknown): Error {
  if (!droppedSocket(error)) return error instanceof Error ? error : new Error(String(error));
  const detail = socketCauseText(error);
  if (error instanceof Error && error.message === detail) return error;
  return new Error(detail);
}

export async function streamCustomHttp(
  config: CustomHttpConfig,
  input: {
    messages: CustomChatMessage[];
    preface?: string;
    effort?: EffortLevel | string | null;
    maxTokens?: number;
    signal?: AbortSignal;
    idleTimeoutMs?: number;
    /** Comments and transport heartbeats do not extend this limit. Zero disables it. */
    progressTimeoutMs?: number;
    tools?: CustomHttpTool[];
    role?: import("../src/lib/workhorse-rules").DeskRole;
    sessionUser?: string;
  },
  handlers: CustomHttpHandlers = {},
  fetchImpl: typeof fetch = fetch,
): Promise<{ text: string; thought?: string; thinking?: CustomThinkingBlock[]; usage?: CustomHttpUsage; toolUses?: CustomToolUse[]; stopReason?: string }> {
  const model = config.model.trim();
  const baseUrl = config.baseUrl.trim();
  const shim = grokBotDeskShim();
  const apiKey = grokBotDeskApiKey(baseUrl, config.apiKey.trim(), shim);
  if (!apiKey || !model || !baseUrl) throw new Error(CUSTOM_NOT_CONFIGURED);
  const api = resolveCustomApi(config);
  const url = customMessagesUrl(baseUrl, api);
  const bodyFor = async (inputs: CustomHttpConfig["inputs"], enrichWithSense = true) => {
    const reads = await readImagesForTextModel(input.messages, inputs);
    if (enrichWithSense && inputs?.images === false && !/(?:^|\.)api\.deepseek\.com(?=\/|$)/i.test(baseUrl)) {
      const missing: ChatImage[] = [];
      const seenMissing = new Set<string>();
      for (const message of input.messages) {
        for (const img of message.images ?? []) {
          const candidates = isPicture(img) ? [img, ...(img.derivedImages ?? [])] : (img.derivedImages ?? []);
          for (const candidate of candidates) {
            if (missing.length >= 2) break;
            if (!candidate.id || !candidate.data || seenMissing.has(candidate.id)) continue;
            if ((reads.get(candidate.id) ?? "").trim()) continue;
            seenMissing.add(candidate.id);
            missing.push(candidate);
          }
        }
      }
      if (missing.length > 0) {
        const sense = await discoverSenseModel({ baseUrl, apiKey, signal: input.signal }, fetchImpl);
        if (sense) {
          for (const pic of missing) {
            const seen = await perceiveMedia(
              { baseUrl, apiKey, model: sense.model, signal: input.signal },
              { kind: "see", images: [pic] },
              fetchImpl,
            );
            if (seen.ok && seen.text.trim()) {
              reads.set(pic.id, seen.text.trim());
            }
          }
        }
      }
    }
    return api === "openai-completions"
      ? buildOpenAiBody({ model, messages: input.messages, preface: input.preface, effort: input.effort, baseUrl, maxTokens: input.maxTokens, tools: input.tools, role: input.role, inputs, reads, user: grokBotSessionUser(baseUrl, input.sessionUser, shim?.port) })
      : buildAnthropicBody({ model, messages: input.messages, preface: input.preface, effort: input.effort, maxTokens: input.maxTokens, tools: input.tools, role: input.role, inputs, reads });
  };
  const body = await bodyFor(config.inputs);

  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "text/event-stream",
    authorization: `Bearer ${apiKey}`,
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
    ...customHttpIdentityHeaders(baseUrl),
  };

  const idleTimeoutMs = input.idleTimeoutMs ?? defaultStreamIdleTimeoutMs(baseUrl);
  const progressTimeoutMs = input.progressTimeoutMs ?? (idleTimeoutMs > 0 ? Math.max(idleTimeoutMs, 180_000) : 0);

  const run = async (
    payload: Record<string, unknown>,
    attempt = 0,
    imagesStripped = false,
    socketRetries = 0,
  ): Promise<{ text: string; thought?: string; thinking?: CustomThinkingBlock[]; usage?: CustomHttpUsage; toolUses?: CustomToolUse[]; stopReason?: string }> => {
    const attemptController = new AbortController();
    let onCallerAbort: (() => void) | undefined;
    if (input.signal) {
      if (input.signal.aborted) {
        attemptController.abort(input.signal.reason);
      } else {
        onCallerAbort = () => attemptController.abort(input.signal?.reason);
        input.signal.addEventListener("abort", onCallerAbort, { once: true });
      }
    }
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    let activeReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    let progress: ReturnType<typeof setTimeout> | undefined;
    let received = false;
    const resetProgress = (meaningful: boolean) => {
      if (!(progressTimeoutMs > 0 && Number.isFinite(progressTimeoutMs))) return;
      received ||= meaningful;
      if (progress) { progress.refresh(); return; }
      progress = setTimeout(() => {
        const label = formatTimeoutLabel(progressTimeoutMs);
        const err = new Error(received
          ? `No new model output for ${label}. The connection was closed. Check any partial work before retrying.`
          : `No model output after ${label}. The connection was closed. Check the model server before retrying.`);
        err.name = "ProgressTimeoutError";
        attemptController.abort(err);
        void activeReader?.cancel().catch(() => undefined);
      }, progressTimeoutMs);
    };
    const clearIdle = () => {
      if (idleTimer !== undefined) {
        clearTimeout(idleTimer);
        idleTimer = undefined;
      }
    };
    const timeoutLabel = formatTimeoutLabel(idleTimeoutMs);
    const resetIdle = () => {
      clearIdle();
      if (idleTimeoutMs > 0 && Number.isFinite(idleTimeoutMs)) {
        idleTimer = setTimeout(() => {
          const err = new Error(`Custom model stream timed out after ${timeoutLabel} with no data.`);
          err.name = "TimeoutError";
          attemptController.abort(err);
          void activeReader?.cancel().catch(() => undefined);
        }, idleTimeoutMs);
      }
    };
    let failOnAbort: (() => void) | undefined;
    const abortedPromise = new Promise<never>((_resolve, reject) => {
      failOnAbort = () => {
        const reason = attemptController.signal.reason;
        reject(reason instanceof Error ? reason : new Error(String(reason || "Aborted")));
      };
      if (attemptController.signal.aborted) {
        failOnAbort();
        return;
      }
      attemptController.signal.addEventListener("abort", failOnAbort, { once: true });
    });
    abortedPromise.catch(() => undefined);

    try {
      resetIdle();
      let response: Response;
      try {
        response = await Promise.race([
          fetchWithinOrigin(fetchImpl, url, {
            method: "POST",
            headers,
            body: JSON.stringify(payload),
            signal: attemptController.signal,
          }),
          abortedPromise,
        ]);
      } catch (error) {
        // One retry, and only before a status comes back. A steer aborts the
        // live call; that abort is not retried. A dropped socket is, once.
        if (
          socketRetries < 1 &&
          droppedSocket(error) &&
          !input.signal?.aborted &&
          !attemptController.signal.aborted
        ) {
          clearIdle();
          await waitForCapacity(DROPPED_SOCKET_RETRY_MS, input.signal);
          return run(payload, attempt, imagesStripped, socketRetries + 1);
        }
        throw withSocketCause(error);
      }
      /*
       * A host that says "at capacity, try again shortly" is asking for a wait,
       * not reporting a failure. A self-hosted box has a fixed number of slots —
       * the DGX gateway holds a semaphore of eight — so a wave of workers landing
       * together makes the last of them collide with the first. Every one of
       * those became a dead worker, because any non-2xx was thrown.
       *
       * The host stays the authority on its own occupancy. Mirroring its count
       * here would be a second copy of a number that moves for reasons this
       * process cannot see: other people, other tools, a restart, a model being
       * swapped out. So this only waits when asked to, and only for a bounded
       * while. If the slots are still full after that, the message keeps its 429
       * so it reads as a rate limit rather than a fault.
       */
      if (response.status === 429 && attempt < BUSY_WAITS_MS.length) {
        clearIdle();
        await response.body?.cancel().catch(() => {});
        const asked = retryAfterMs(response.headers.get("retry-after"));
        await waitForCapacity(asked ?? BUSY_WAITS_MS[attempt], input.signal);
        return run(payload, attempt + 1);
      }
      if (!response.ok && response.status === 503 && socketRetries < 1 && !input.signal?.aborted) {
        clearIdle();
        await response.body?.cancel().catch(() => {});
        await waitForCapacity(DROPPED_SOCKET_RETRY_MS, input.signal);
        return run(payload, attempt, imagesStripped, socketRetries + 1);
      }
      if (!response.ok) {
        const detail = (await response.text().catch(() => "")).slice(0, 400);
        /*
         * A text checkpoint answers 500 "image input is not supported" (and
         * names mmproj) when the desk sent a picture. Drop the pixels and
         * ask once more, with a line that says they were not sent. A second
         * refusal is the host's real answer.
         */
        if (!imagesStripped && hostRefusedImages(detail) && payloadCarriesImage(payload)) {
          clearIdle();
          return run(await bodyFor({ ...config.inputs, images: false }, false), attempt, true);
        }
        throw new Error(customHttpErrorMessage(response.status, detail));
      }
      if (!response.body) throw new Error("Custom model returned no body");
      const reader = response.body.getReader();
      activeReader = reader;
      resetIdle();
      resetProgress(false);
      const decoder = new TextDecoder();
      let rest = "";
      let raw = "";
      let emitted = "";
      let emittedThought = "";
      let reasoning = "";
      let usage: CustomHttpUsage | undefined;
      const toolUses: CustomToolUse[] = [];
      let stopReason: string | undefined;
      const pending: AnthropicStreamState = { json: "" };
      const openAiPending: OpenAiToolCallState = new Map();
      const remember = (tool?: CustomToolUse) => {
        if (!tool) return;
        if (toolUses.some((item) => item.id === tool.id && item.name === tool.name)) return;
        toolUses.push(tool);
        resetProgress(true);
        handlers.onToolUse?.(tool);
      };
      const emitThought = (chunk: string) => {
        if (chunk) resetProgress(true);
        reasoning += chunk;
        handlers.onThought?.(chunk);
      };
      const sink: CustomHttpHandlers = {
        onChunk: (chunk) => {
          if (chunk) resetProgress(true);
          raw += chunk;
          const split = peelThinkTags(holdUnfinishedToolcall(raw));
          if (split.thought.startsWith(emittedThought)) {
            const add = split.thought.slice(emittedThought.length);
            if (add) emitThought(add);
            emittedThought = split.thought;
          } else if (split.thought) {
            emitThought(split.thought);
            emittedThought = split.thought;
          }
          const clean = sanitizeCustomReply(split.body);
          if (clean.startsWith(emitted)) {
            const delta = clean.slice(emitted.length);
            if (delta) handlers.onChunk?.(delta);
            emitted = clean;
          } else if (clean) {
            emitted = clean;
          }
        },
        onThought: emitThought,
        onUsage: (next) => {
          usage = mergeCustomUsageSnapshot(usage, next);
        },
        onToolUse: remember,
      };
      const ingest = (parsed: unknown): boolean => {
        const failed = customStreamError(parsed);
        // An error event mid-stream is the host's own words too, and it can quote
        // the key back just as a rejected body does.
        if (failed) throw new Error(redactSecrets(failed));
        const partialSize = () => {
          let size = pending.json.length;
          for (const call of openAiPending.values()) size += call.name.length + call.argumentsJson.length;
          return size;
        };
        const before = partialSize();
        const next =
          api === "openai-completions"
            ? applyOpenAiChunk(parsed, sink, openAiPending)
            : applyAnthropicEvent(parsed, sink, pending);
        if (partialSize() > before) resetProgress(true);
        if (next.usage) usage = mergeCustomUsageSnapshot(usage, next.usage);
        if (next.tool) remember(next.tool);
        if (next.stopReason) stopReason = next.stopReason;
        return api === "anthropic-messages" && "stop" in next && next.stop === true;
      };
      let streamComplete = false;
      readStream: while (true) {
        const { done, value } = await Promise.race([reader.read(), abortedPromise]);
        if (attemptController.signal.aborted) throw attemptController.signal.reason;
        if (done) break;
        resetIdle();
        rest += decoder.decode(value, { stream: true });
        const decoded = decodeSse(rest);
        rest = decoded.rest;
        for (const data of decoded.events) {
          if (data === "[DONE]") {
            streamComplete = true;
            break readStream;
          }
          try {
            if (ingest(JSON.parse(data))) {
              streamComplete = true;
              break readStream;
            }
          } catch (error) {
            if (error instanceof SyntaxError) continue;
            throw error;
          }
        }
      }
      if (streamComplete) await reader.cancel().catch(() => undefined);
      rest += decoder.decode();
      if (!streamComplete && rest.trim()) {
        const tail = decodeSse(rest.endsWith("\n\n") || rest.endsWith("\r\n\r\n") ? rest : `${rest}\n\n`);
        for (const data of tail.events) {
          if (data === "[DONE]") break;
          try {
            if (ingest(JSON.parse(data))) break;
          } catch (error) {
            if (error instanceof SyntaxError) continue;
            throw error;
          }
        }
      }
      if (openAiPending.size) {
        for (const tool of flushOpenAiToolCalls(openAiPending, sink)) remember(tool);
      }
      if (pending.name) {
        remember({
          id: pending.id || `tool_${pending.name}`,
          name: pending.name,
          input: (() => {
            try {
              const parsed = pending.json ? (JSON.parse(pending.json) as unknown) : {};
              return parsed && typeof parsed === "object" && !Array.isArray(parsed)
                ? (parsed as Record<string, unknown>)
                : {};
            } catch {
              return {};
            }
          })(),
        });
      }
      const leftover = parseLeftoverToolCalls(raw);
      for (const tool of leftover) remember(tool);
      const text = sanitizeCustomReply(raw);
      if (text.startsWith(emitted)) {
        const delta = text.slice(emitted.length);
        if (delta) handlers.onChunk?.(delta);
      }
      if (usage) handlers.onUsage?.(usage);
      return {
        text,
        ...(reasoning ? { thought: reasoning } : {}),
        ...(pending.blocks?.length ? { thinking: pending.blocks } : {}),
        usage,
        toolUses,
        stopReason,
      };
    } finally {
      clearIdle();
      clearTimeout(progress);
      // Do not retain an open socket after an in-band error or user cancellation.
      void activeReader?.cancel().catch(() => undefined);
      if (onCallerAbort && input.signal) input.signal.removeEventListener("abort", onCallerAbort);
      if (failOnAbort) attemptController.signal.removeEventListener("abort", failOnAbort);
    }
  };

  try {
    return await run(body);
  } catch (error) {
    const message = grokBotShimDownMessage(config.baseUrl, error);
    if (api === "anthropic-messages" && body.thinking && !isTimeoutError(error) && /thinking|400|invalid/i.test(message)) {
      const retry = { ...body };
      delete retry.thinking;
      return run(retry);
    }
    if (message !== (error instanceof Error ? error.message : String(error))) {
      throw new Error(message);
    }
    throw error;
  }
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_SAME_ORIGIN_REDIRECTS = 5;

/**
 * Follow a redirect only within the origin the person configured.
 *
 * Every request here carries the key twice, as Authorization and as
 * x-api-key. On a redirect to another host fetch drops Authorization and
 * forwards x-api-key, so a 307 from the configured endpoint handed the key to
 * whatever host it named. Redirects are followed here instead: within the
 * origin as fetch would, and one that leaves it fails naming where it went,
 * without sending anything there.
 */
export async function fetchWithinOrigin(fetchImpl: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  let current = new URL(url);
  let request: RequestInit = { ...init, redirect: "manual" };
  for (let hop = 0; ; hop += 1) {
    const response = await fetchImpl(current.toString(), request);
    const location = response.headers.get("location");
    if (!REDIRECT_STATUSES.has(response.status) || !location) return response;
    await response.body?.cancel().catch(() => undefined);
    const next = new URL(location, current);
    if (next.origin !== current.origin) {
      throw new Error(
        `Custom model endpoint redirected to ${next.origin}, so the API key was not sent there. If that host is right, use it as the base URL.`,
      );
    }
    if (hop >= MAX_SAME_ORIGIN_REDIRECTS) throw new Error("Custom model endpoint redirected too many times.");
    const method = (request.method ?? "GET").toUpperCase();
    // What fetch itself does: 303, and 301 or 302 after a POST, repeat as GET.
    if ((response.status === 303 && method !== "HEAD") || ((response.status === 301 || response.status === 302) && method === "POST")) {
      const headers = new Headers(request.headers);
      headers.delete("content-type");
      const { body: _body, ...rest } = request;
      request = { ...rest, method: "GET", headers };
    }
    current = next;
  }
}

/**
 * How long to sit out a busy host before trying again. Three waits, about
 * twenty-three seconds in total: long enough for a slice ahead of you to
 * finish and hand back its slot, short enough that a genuinely saturated box
 * still reports itself instead of hanging the worker.
 */
const BUSY_WAITS_MS = [2_000, 6_000, 15_000];

/** The longest a server may ask us to wait. Beyond this it is not a retry. */
const MAX_RETRY_AFTER_MS = 60_000;

/** Retry-After, in either of the two forms HTTP allows. Undefined when absent or unusable. */
export function retryAfterMs(header: string | null | undefined, now = Date.now()): number | undefined {
  const raw = header?.trim();
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) {
    if (seconds < 0) return undefined;
    return Math.min(seconds * 1_000, MAX_RETRY_AFTER_MS);
  }
  const at = Date.parse(raw);
  if (Number.isNaN(at)) return undefined;
  return Math.min(Math.max(at - now, 0), MAX_RETRY_AFTER_MS);
}

/** Sleep that a cancelled turn can cut short, so a stop does not wait out the backoff. */
function waitForCapacity(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (signal?.aborted) return Promise.reject(new Error("Custom model request was cancelled"));
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      done();
      reject(new Error("Custom model request was cancelled"));
    };
    const timer = setTimeout(() => {
      done();
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function modelsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (/\/models$/i.test(trimmed)) return trimmed;
  if (/\/(v1|openai)$/i.test(trimmed)) return `${trimmed}/models`;
  return `${trimmed}/v1/models`;
}

async function fetchListedContext(
  baseUrl: string,
  apiKey: string,
  model: string,
  fetchImpl: typeof fetch,
  timeoutMs = CUSTOM_PROBE_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<number | undefined> {
  const timeout = withTimeoutScope(timeoutMs, `Model list for ${model}`, signal);
  try {
    const response = await raceAbort(
      fetchWithinOrigin(fetchImpl, modelsUrl(baseUrl), {
        method: "GET",
        headers: {
          accept: "application/json",
          authorization: `Bearer ${apiKey}`,
          "x-api-key": apiKey,
          ...customHttpIdentityHeaders(baseUrl),
        },
        signal: timeout.signal,
      }),
      timeout.signal,
    );
    if (!response.ok) return undefined;
    const parsed: unknown = await raceAbort(response.json(), timeout.signal);
    return contextFromModelList(parsed, model);
  } catch {
    return undefined;
  } finally {
    timeout.dispose();
  }
}

/** What a per-model test asks for. Exact enough that a wrong model is obvious. */
export const CUSTOM_MODEL_TEST_PROMPT = "Reply with exactly: WORKHORSE-OK";

export type CustomModelTestResult = {
  ok: boolean;
  model: string;
  /** The host's own words on a failure; on success, what came back. */
  message: string;
  reply?: string;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
};

/** One non-streamed reply, in either dialect. Empty when the body carries none. */
export function replyTextFromBody(raw: unknown, api: CustomApiKind): string {
  const root = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (api !== "openai-completions") return textFromBlocks(root.content).text.trim();
  const choices = Array.isArray(root.choices) ? root.choices : [];
  const first = choices[0] && typeof choices[0] === "object" ? (choices[0] as Record<string, unknown>) : {};
  const message = first.message && typeof first.message === "object" ? (first.message as Record<string, unknown>) : {};
  const content = message.content ?? first.text;
  if (typeof content === "string") return content.trim();
  // Some OpenAI-compatible hosts answer with the parts array they accept.
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (part && typeof part === "object" ? (part as { text?: unknown }).text : part))
    .filter((text): text is string => typeof text === "string")
    .join("")
    .trim();
}

/**
 * Send one short completion through a bot at one named model.
 *
 * `probeCustomHttp` answers "is this connection alive" with a hand-written
 * body. That was right for a connection and wrong for a model: a key can reach
 * a host and still be unentitled to half of what the host lists, and the
 * hand-written body is not the body a chat sends, so a dialect fault could pass
 * here and fail in use. This goes through the same builder the chat path uses,
 * so the headers, the api kind and the per-model sampling profile under test
 * are the ones that will carry the real work.
 *
 * Two things are switched off for a one-word reply: the stream, because there
 * is no progress to show, and the desk toolset, because a model weighing thirty
 * tools before answering is a test of the tools.
 */
export async function testCustomModel(
  config: CustomHttpConfig,
  fetchImpl: typeof fetch = fetch,
  clock: () => number = () => Date.now(),
  options?: { timeoutMs?: number; signal?: AbortSignal },
): Promise<CustomModelTestResult> {
  const model = config.model.trim();
  const baseUrl = config.baseUrl.trim();
  const apiKey = grokBotDeskApiKey(baseUrl, config.apiKey.trim());
  if (!apiKey || !model || !baseUrl) {
    return { ok: false, model, message: CUSTOM_NOT_CONFIGURED, latencyMs: 0 };
  }
  const api = resolveCustomApi(config);
  const url = customMessagesUrl(baseUrl, api);
  const messages: CustomChatMessage[] = [{ role: "user", text: CUSTOM_MODEL_TEST_PROMPT }];
  const body =
    api === "openai-completions"
      ? buildOpenAiBody({ model, messages, baseUrl, inputs: config.inputs })
      : buildAnthropicBody({ model, messages, inputs: config.inputs });
  body.stream = false;
  delete body.stream_options;
  delete body.tools;
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json",
    authorization: `Bearer ${apiKey}`,
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
    ...customHttpIdentityHeaders(baseUrl),
  };
  const timeoutMs =
    options?.timeoutMs ?? (isPrivateOrTailnetHost(baseUrl) ? CUSTOM_LOCAL_LOAD_TIMEOUT_MS : CUSTOM_MODEL_TEST_TIMEOUT_MS);
  const timeout = withTimeoutScope(timeoutMs, `Testing ${model}`, options?.signal);
  const startedAt = clock();
  try {
    const response = await raceAbort(
      fetchWithinOrigin(fetchImpl, url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: timeout.signal,
      }),
      timeout.signal,
    );
    const text = await raceAbort(response.text(), timeout.signal);
    const latencyMs = Math.max(0, Math.round(clock() - startedAt));
    if (!response.ok) {
      return { ok: false, model, latencyMs, message: customHttpErrorMessage(response.status, text) };
    }
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    // A gateway that echoes the request into a 200 leaks by the same route a
    // 401 does, and the prompt here is one fixed line, so nothing legitimate in
    // this reply is ever key-shaped.
    const reply = redactSecrets(sanitizeCustomReply(replyTextFromBody(parsed, api)));
    const usage = parseCustomUsage(parsed);
    if (!reply) {
      return {
        ok: false,
        model,
        latencyMs,
        message: "The host answered without a reply.",
        ...(usage ? { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens } : {}),
      };
    }
    return {
      ok: true,
      model,
      latencyMs,
      reply,
      message: reply,
      ...(usage ? { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens } : {}),
    };
  } catch (error) {
    const latencyMs = Math.max(0, Math.round(clock() - startedAt));
    if (!options?.signal?.aborted && isTimeoutError(error)) {
      return {
        ok: false,
        model,
        latencyMs,
        message: `Timed out waiting for ${model} after ${formatTimeoutLabel(timeoutMs)}.`,
      };
    }
    return {
      ok: false,
      model,
      latencyMs,
      // A transport fault can name the URL it tried, and some hosts take the key
      // in a query string. Same rule as a rejected body: nothing key-shaped
      // leaves here.
      message: redactSecrets(grokBotShimDownMessage(baseUrl, error)).slice(0, 200),
    };
  } finally {
    timeout.dispose();
  }
}

export async function probeCustomHttp(
  config: CustomHttpConfig,
  fetchImpl: typeof fetch = fetch,
  options?: { timeoutMs?: number; signal?: AbortSignal },
): Promise<CustomProbeResult> {
  const model = config.model.trim();
  const baseUrl = config.baseUrl.trim();
  const apiKey = grokBotDeskApiKey(baseUrl, config.apiKey.trim());
  if (!apiKey || !model || !baseUrl) {
    return { ok: false, message: CUSTOM_NOT_CONFIGURED };
  }
  const api = resolveCustomApi(config);
  const url = customMessagesUrl(baseUrl, api);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json",
    authorization: `Bearer ${apiKey}`,
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
    ...customHttpIdentityHeaders(baseUrl),
  };
  const timeoutMs =
    options?.timeoutMs ?? (isPrivateOrTailnetHost(baseUrl) ? CUSTOM_LOCAL_LOAD_TIMEOUT_MS : CUSTOM_PROBE_TIMEOUT_MS);
  const timeout = withTimeoutScope(timeoutMs, `Probing ${model}`, options?.signal);
  try {
    const body =
      api === "openai-completions"
        ? {
            model,
            max_tokens: 8,
            stream: false,
            messages: [{ role: "user", content: "Reply with the single word pong." }],
          }
        : {
            model,
            max_tokens: 8,
            stream: false,
            messages: [{ role: "user", content: "Reply with the single word pong." }],
          };
    const response = await raceAbort(
      fetchWithinOrigin(fetchImpl, url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: timeout.signal,
      }),
      timeout.signal,
    );
    const text = await raceAbort(response.text(), timeout.signal);
    if (!response.ok) {
      // The probe is how a key is first tried, so a host that repeats the key
      // in its 401 does it here first — and a desk bot's setup hands this
      // message to the model that asked for it.
      return { ok: false, message: `HTTP ${response.status}${text ? `: ${redactSecrets(text).slice(0, 180)}` : ""}`, api, model };
    }
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    const root = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    const nested = root.model && typeof root.model === "object" ? (root.model as { context_window?: unknown }) : undefined;
    let listed =
      typeof root.context_window === "number" && root.context_window > 0
        ? root.context_window
        : typeof nested?.context_window === "number" && nested.context_window > 0
          ? nested.context_window
          : undefined;
    if (!listed) {
      listed = await fetchListedContext(baseUrl, apiKey, model, fetchImpl, timeoutMs, options?.signal);
    }
    const contextWindow = listed && listed > 0 ? Math.round(listed) : undefined;
    return {
      ok: true,
      message: contextWindow ? `Reached ${model}. Context ${contextWindow.toLocaleString()} tokens.` : `Reached ${model}.`,
      ...(contextWindow ? { contextWindow } : {}),
      model,
      api,
    };
  } catch (error) {
    if (!options?.signal?.aborted && isTimeoutError(error)) {
      return {
        ok: false,
        message: `Timed out reaching ${model} after ${formatTimeoutLabel(timeoutMs)}.`,
        api,
        model,
      };
    }
    return { ok: false, message: redactSecrets(grokBotShimDownMessage(baseUrl, error)), api, model };
  } finally {
    timeout.dispose();
  }
}

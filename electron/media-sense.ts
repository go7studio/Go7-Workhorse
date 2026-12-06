import type { ChatImage } from "../src/lib/types";
import { redactSecrets } from "./custom-http";

export type MediaSenseConfig = {
  baseUrl: string;
  apiKey: string;
  model?: string;
  signal?: AbortSignal;
};

export type MediaSenseKind = "see" | "ocr" | "listen" | "watch";

export type MediaSenseRequest = {
  kind: MediaSenseKind;
  question?: string;
  metadata?: string;
  images?: ChatImage[];
  audio?: { data: string; format: "wav" | "mp3" };
};

export type DiscoveredSenseModel = {
  model: string;
  capabilities: string[];
};

type CachedSense = {
  expiresAt: number;
  value: DiscoveredSenseModel | null;
};

const SENSE_CACHE_TTL_MS = 5 * 60 * 1000;
const SENSE_TIMEOUT_MS = 90_000;
const senseModelCache = new Map<string, CachedSense>();

/** Clear the per-endpoint perception model discovery cache (intended for tests). */
export function clearSenseModelCache(): void {
  senseModelCache.clear();
}

function normalizedV1Base(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
}

function isSenseCatalogEntry(entry: Record<string, unknown>): boolean {
  const id = typeof entry.id === "string" ? entry.id.trim() : "";
  if (!id) return false;
  if (entry.status === "offline") return false;
  if (entry.co_resident === true || entry.status === "co_resident") return true;
  if (Array.isArray(entry.capabilities)) {
    const caps = entry.capabilities.map((c) => String(c).toLowerCase());
    if (caps.includes("vision") || caps.includes("audio")) return true;
  }
  return /(?:^|[-_/])sense$/i.test(id) || /^gemma-4-e[24]b/i.test(id);
}

/**
 * Query `{baseUrl}/models` to find a co-resident multimodal perception sidecar
 * (`co_resident`, `vision`/`audio` capabilities, or `-sense` / `gemma-4-e2b|e4b`).
 */
export async function discoverSenseModel(
  config: Pick<MediaSenseConfig, "baseUrl" | "apiKey" | "signal">,
  fetchImpl: typeof fetch = fetch,
): Promise<DiscoveredSenseModel | null> {
  const v1 = normalizedV1Base(config.baseUrl);
  const apiKey = config.apiKey.trim();
  if (!v1 || !apiKey) return null;

  const cacheKey = `${v1}\n${apiKey.slice(0, 8)}`;
  const cached = senseModelCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("Sense discovery timed out")), 8_000);
  const onAbort = () => controller.abort(config.signal?.reason);
  if (config.signal) {
    if (config.signal.aborted) controller.abort(config.signal.reason);
    else config.signal.addEventListener("abort", onAbort, { once: true });
  }

  try {
    const response = await fetchImpl(`${v1}/models`, {
      method: "GET",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${apiKey}`,
        "x-api-key": apiKey,
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      senseModelCache.set(cacheKey, { expiresAt: Date.now() + 30_000, value: null });
      return null;
    }
    const payload = (await response.json()) as { data?: unknown };
    const rows = Array.isArray(payload?.data) ? payload.data : [];
    for (const rawRow of rows) {
      if (!rawRow || typeof rawRow !== "object") continue;
      const row = rawRow as Record<string, unknown>;
      if (!isSenseCatalogEntry(row)) continue;
      const id = String(row.id).trim();
      const caps = Array.isArray(row.capabilities) ? row.capabilities.map((c) => String(c)) : [];
      const found: DiscoveredSenseModel = { model: id, capabilities: caps };
      senseModelCache.set(cacheKey, { expiresAt: Date.now() + SENSE_CACHE_TTL_MS, value: found });
      return found;
    }
    senseModelCache.set(cacheKey, { expiresAt: Date.now() + SENSE_CACHE_TTL_MS, value: null });
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (config.signal && onAbort) config.signal.removeEventListener("abort", onAbort);
  }
}

function systemInstruction(kind: MediaSenseKind): string {
  switch (kind) {
    case "ocr":
      return [
        "You are a high-precision OCR reader.",
        "Transcribe ALL visible text, UI labels, numbers, identifiers, tables, error codes, and file paths verbatim.",
        "Preserve line structure and exact casing/punctuation. Do not paraphrase or invent unreadable characters.",
      ].join(" ");
    case "listen":
      return [
        "You are an auditory perception assistant with native audio understanding.",
        "Listen directly to the full waveform and report:",
        "1) Spoken content verbatim (with speaker changes or overlap if any), or state clearly if no speech is present.",
        "2) Vocal delivery and emotion (tone, pacing, hesitation, urgency, energy, naturalness vs synthetic).",
        "3) Non-speech soundscape (music, melody/notes, sound effects, ambience, background noise, pauses, silence, audio clipping/quality).",
        "4) A direct answer to the caller's question.",
      ].join("\n");
    case "watch":
      return [
        "You are an audiovisual perception assistant receiving both timestamped video frames and the matching audio track.",
        "Synthesize what happens visually across frames AND what is heard in the audio together (actions, UI/screen state, visible text, speech, tone, music, sound effects, and pacing).",
        "Answer the caller's question directly and cite frame timestamps or visual/auditory cues precisely.",
      ].join("\n");
    case "see":
    default:
      return [
        "You are a visual perception assistant.",
        "Describe what is visible in the image(s) accurately: layout, objects, colors, spatial relationships, UI state, anomalies, and any legible visible text or numbers.",
        "Answer the caller's question directly without guessing unseen details.",
      ].join(" ");
  }
}

function buildContentParts(req: MediaSenseRequest): Record<string, unknown>[] {
  const parts: Record<string, unknown>[] = [];
  const promptLines: string[] = [];
  if (req.metadata?.trim()) promptLines.push(`Media metadata:\n${req.metadata.trim()}`);
  if (req.question?.trim()) {
    promptLines.push(`Question / focus: ${req.question.trim()}`);
  } else if (req.kind === "ocr") {
    promptLines.push("Transcribe all legible text verbatim.");
  } else if (req.kind === "listen") {
    promptLines.push("Analyze speech, vocal tone/delivery, and all non-speech sounds/music in this audio.");
  } else if (req.kind === "watch") {
    promptLines.push("Describe what is shown in these video frames and heard in the accompanying audio.");
  } else {
    promptLines.push("Describe what is shown in the image(s), including layout, colors, objects, and any visible text.");
  }
  parts.push({ type: "text", text: promptLines.join("\n\n") });

  for (const image of req.images ?? []) {
    if (!image.data) continue;
    parts.push({
      type: "image_url",
      image_url: { url: `data:${image.mimeType || "image/jpeg"};base64,${image.data}` },
    });
  }
  if (req.audio?.data) {
    parts.push({
      type: "input_audio",
      input_audio: {
        data: req.audio.data,
        format: req.audio.format,
      },
    });
  }
  return parts;
}

/**
 * Send visual, OCR, native audio, or combined audiovisual media to a co-resident
 * OpenAI-compatible perception sidecar on the active endpoint.
 */
export async function perceiveMedia(
  config: MediaSenseConfig,
  req: MediaSenseRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; text: string; model: string } | { ok: false; error: string }> {
  const v1 = normalizedV1Base(config.baseUrl);
  const apiKey = config.apiKey.trim();
  if (!v1 || !apiKey) {
    return { ok: false, error: "Perception endpoint is not configured." };
  }

  const resolvedModel = config.model?.trim() || (await discoverSenseModel(config, fetchImpl))?.model;
  if (!resolvedModel) {
    return { ok: false, error: "No co-resident multimodal perception model was found on this endpoint." };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("Perception request timed out")), SENSE_TIMEOUT_MS);
  const onAbort = () => controller.abort(config.signal?.reason);
  if (config.signal) {
    if (config.signal.aborted) controller.abort(config.signal.reason);
    else config.signal.addEventListener("abort", onAbort, { once: true });
  }

  try {
    const body = {
      model: resolvedModel,
      stream: false,
      temperature: 0.2,
      max_tokens: 1536,
      chat_template_kwargs: { enable_thinking: false },
      messages: [
        { role: "system", content: systemInstruction(req.kind) },
        { role: "user", content: buildContentParts(req) },
      ],
    };

    const response = await fetchImpl(`${v1}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        authorization: `Bearer ${apiKey}`,
        "x-api-key": apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const raw = await response.text();
    if (!response.ok) {
      return { ok: false, error: `Perception HTTP ${response.status}: ${redactSecrets(raw.slice(0, 400))}` };
    }
    const parsed = JSON.parse(raw) as {
      choices?: Array<{ message?: { content?: unknown; reasoning_content?: unknown } }>;
      error?: { message?: unknown } | string;
    };
    const msg = parsed?.choices?.[0]?.message;
    const text =
      typeof msg?.content === "string" && msg.content.trim()
        ? msg.content.trim()
        : typeof msg?.reasoning_content === "string" && msg.reasoning_content.trim()
          ? msg.reasoning_content.trim()
          : "";
    if (!text) {
      return { ok: false, error: "Perception sidecar returned an empty response." };
    }
    return { ok: true, text, model: resolvedModel };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: redactSecrets(message || "Perception request failed.") };
  } finally {
    clearTimeout(timer);
    if (config.signal && onAbort) config.signal.removeEventListener("abort", onAbort);
  }
}

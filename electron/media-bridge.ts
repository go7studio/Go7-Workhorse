import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ChatImage } from "../src/lib/types";
import { resolveDeskBinary, withDeskToolEnv } from "./desk-path";
import { isNetworkPath } from "./media-src";
import { parseAudioTracks, trackLabel, type AudioTrack, type AudioWave } from "./media-probe";

const execFileAsync = promisify(execFile);

export type MediaProbeResult =
  | {
      ok: true;
      durationSec: number;
      width?: number;
      height?: number;
      fps?: number;
      videoCodec?: string;
      audioTracks: AudioTrack[];
    }
  | {
      ok: false;
      reason: "missing-ffprobe" | "network-path" | "missing-file" | "probe-failed";
      message: string;
    };

export type MediaBinaryOptions = {
  platform?: NodeJS.Platform;
  env?: NodeJS.Dict<string>;
  home?: string;
  existsSync?: (filePath: string) => boolean;
  readdirSync?: (dirPath: string) => string[];
};

const MAX_PROBE_CACHE = 128;
const probeCache = new Map<string, MediaProbeResult>();

function cacheProbe(key: string, value: MediaProbeResult): MediaProbeResult {
  if (probeCache.size >= MAX_PROBE_CACHE) {
    const oldest = probeCache.keys().next().value;
    if (oldest) probeCache.delete(oldest);
  }
  probeCache.set(key, value);
  return value;
}

function defaultListDir(dirPath: string): string[] {
  try {
    return fs.readdirSync(dirPath);
  } catch {
    return [];
  }
}

/**
 * Resolve `ffmpeg` or `ffprobe` across macOS Homebrew/system bins and Windows WinGet/Scoop/C:\ffmpeg.
 * Accepts injected fs helpers so tests never read the host machine's disk.
 */
export function resolveMediaBinary(
  name: "ffmpeg" | "ffprobe",
  options: MediaBinaryOptions = {},
): string | null {
  const platform = options.platform ?? process.platform;
  const pathApi = platform === "win32" ? path.win32 : path.posix;
  const env = options.env ?? withDeskToolEnv(process.env);
  const home = options.home ?? os.homedir();
  const existsSync = options.existsSync ?? ((filePath: string) => fs.existsSync(filePath));
  const readdirSync = options.readdirSync ?? defaultListDir;
  const candidates = platform === "win32" ? [`${name}.exe`, name] : [name];
  const extraDirs: string[] = [];
  if (platform === "darwin") {
    extraDirs.push("/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin");
  } else if (platform === "win32") {
    const local = env.LOCALAPPDATA?.trim() || pathApi.join(home, "AppData", "Local");
    const wingetLinks = pathApi.join(local, "Microsoft", "WinGet", "Links");
    const wingetPackages = pathApi.join(local, "Microsoft", "WinGet", "Packages");
    extraDirs.push(wingetLinks, "C:\\ffmpeg\\bin");
    for (const pkg of readdirSync(wingetPackages)) {
      if (!/ffmpeg/i.test(pkg)) continue;
      const pkgDir = pathApi.join(wingetPackages, pkg);
      extraDirs.push(pkgDir, pathApi.join(pkgDir, "bin"));
      for (const inner of readdirSync(pkgDir)) {
        extraDirs.push(pathApi.join(pkgDir, inner), pathApi.join(pkgDir, inner, "bin"));
      }
    }
  } else {
    extraDirs.push("/usr/local/bin", "/usr/bin");
  }
  const delim = platform === "win32" ? ";" : ":";
  const envPathDirs = [env.PATH ?? "", env.Path ?? ""]
    .filter(Boolean)
    .join(delim)
    .split(delim)
    .map((d) => d.trim())
    .filter(Boolean);
  for (const dir of [...extraDirs, ...envPathDirs]) {
    for (const bin of candidates) {
      const candidate = pathApi.join(dir, bin);
      if (existsSync(candidate)) return candidate;
    }
  }
  return platform === process.platform
    ? resolveDeskBinary(candidates, env, existsSync, extraDirs)
    : null;
}

function parseFrameRate(raw: unknown): number | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  const parts = raw.trim().split("/");
  if (parts.length === 1) {
    const n = Number(parts[0]);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : undefined;
  }
  const num = Number(parts[0]);
  const den = Number(parts[1]);
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return undefined;
  const fps = num / den;
  return fps > 0 ? Math.round(fps * 100) / 100 : undefined;
}

export function formatMediaClock(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const tenths = Math.round(safe * 10);
  const whole = Math.floor(tenths / 10);
  const frac = tenths % 10;
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${String(secs).padStart(2, "0")}.${frac}`;
}

export async function probeMediaFile(
  filePath: string,
  options: MediaBinaryOptions = {},
): Promise<MediaProbeResult> {
  const clean = filePath.trim();
  if (!clean) return { ok: false, reason: "missing-file", message: "No media path provided." };
  if (isNetworkPath(clean)) {
    return { ok: false, reason: "network-path", message: "Network/UNC media paths are blocked." };
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(clean);
    if (!stat.isFile()) return { ok: false, reason: "missing-file", message: `Not a file: ${clean}` };
  } catch {
    return { ok: false, reason: "missing-file", message: `File not found: ${clean}` };
  }
  const cacheKey = `${clean}:${stat.mtimeMs}:${stat.size}`;
  const cached = probeCache.get(cacheKey);
  if (cached) return cached;

  const ffprobe = resolveMediaBinary("ffprobe", options);
  if (!ffprobe) {
    return { ok: false, reason: "missing-ffprobe", message: "ffprobe was not found on PATH." };
  }
  try {
    const { stdout } = await execFileAsync(
      ffprobe,
      [
        "-v", "error",
        "-show_entries", "format=duration:stream=index,codec_type,codec_name,width,height,avg_frame_rate,channels:stream_tags=title",
        "-of", "json",
        clean,
      ],
      {
        encoding: "utf8",
        timeout: 15_000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
        env: options.env ? (options.env as NodeJS.ProcessEnv) : (withDeskToolEnv(process.env) as NodeJS.ProcessEnv),
      },
    );
    const parsed = JSON.parse(stdout || "{}") as {
      format?: { duration?: string | number };
      streams?: Array<{
        index?: number;
        codec_type?: string;
        codec_name?: string;
        width?: number;
        height?: number;
        avg_frame_rate?: string;
        channels?: number;
        tags?: { title?: string };
      }>;
    };
    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const videoStream = streams.find((s) => s.codec_type === "video");
    const audioStreams = streams.filter((s) => s.codec_type === "audio");
    const audioTracks = parseAudioTracks(JSON.stringify({ streams: audioStreams }));
    const rawDur = Number(parsed.format?.duration);
    const durationSec = Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur * 1000) / 1000 : 0;
    const result: MediaProbeResult = {
      ok: true,
      durationSec,
      ...(typeof videoStream?.width === "number" && videoStream.width > 0 ? { width: videoStream.width } : {}),
      ...(typeof videoStream?.height === "number" && videoStream.height > 0 ? { height: videoStream.height } : {}),
      ...(parseFrameRate(videoStream?.avg_frame_rate) ? { fps: parseFrameRate(videoStream?.avg_frame_rate) } : {}),
      ...(videoStream?.codec_name ? { videoCodec: videoStream.codec_name } : {}),
      audioTracks,
    };
    return cacheProbe(cacheKey, result);
  } catch (error) {
    return {
      ok: false,
      reason: "probe-failed",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

const MAX_WAVE_CACHE = 48;
const waveCache = new Map<string, AudioWave[]>();

/**
 * Streaming RMS waveform extraction — handles multi-hour videos without a 4 MB stdout buffer cap.
 */
export async function extractAudioWaveforms(
  filePath: string,
  options: MediaBinaryOptions & { durationSec?: number; tracks?: AudioTrack[] } = {},
): Promise<AudioWave[]> {
  const clean = filePath.trim();
  if (!clean || isNetworkPath(clean)) return [];
  let stat: fs.Stats;
  try {
    stat = fs.statSync(clean);
    if (!stat.isFile()) return [];
  } catch {
    return [];
  }
  const cacheKey = `${clean}:${stat.mtimeMs}:${stat.size}`;
  const cached = waveCache.get(cacheKey);
  if (cached) return cached;

  const ffmpeg = resolveMediaBinary("ffmpeg", options);
  if (!ffmpeg) return [];

  let tracks = options.tracks;
  let durationSec = options.durationSec ?? 0;
  if (!tracks) {
    const probed = await probeMediaFile(clean, options);
    if (!probed.ok) return [];
    tracks = probed.audioTracks;
    durationSec = durationSec || probed.durationSec;
  }
  if (!tracks.length) return [];

  const sampleRate = 4000;
  const bars = 140;
  const expectedSamples = durationSec > 0 ? Math.max(bars, Math.floor(durationSec * sampleRate)) : 0;
  const perBar = expectedSamples > 0 ? Math.max(1, Math.floor(expectedSamples / bars)) : 0;
  const env = (options.env ?? withDeskToolEnv(process.env)) as NodeJS.ProcessEnv;

  const readTrackPeaks = (trackIndex: number): Promise<number[]> =>
    new Promise((resolve) => {
      const child = spawn(
        ffmpeg,
        ["-v", "error", "-i", clean, "-map", `0:a:${trackIndex}`, "-ac", "1", "-ar", String(sampleRate), "-f", "s16le", "pipe:1"],
        { windowsHide: true, env, stdio: ["ignore", "pipe", "ignore"] },
      );
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          /* already exited */
        }
      }, 25_000);
      const sums = new Float64Array(bars);
      const counts = new Uint32Array(bars);
      const fallbackSamples: number[] = [];
      let samplePos = 0;
      let leftover: Buffer | null = null;
      let failed = false;

      child.stdout?.on("data", (chunk: Buffer) => {
        const buf = leftover ? Buffer.concat([leftover, chunk]) : chunk;
        const evenLen = buf.length - (buf.length % 2);
        leftover = buf.length > evenLen ? buf.subarray(evenLen) : null;
        for (let offset = 0; offset < evenLen; offset += 2) {
          const val = buf.readInt16LE(offset) / 32768;
          if (perBar > 0) {
            const bar = Math.min(bars - 1, Math.floor(samplePos / perBar));
            sums[bar] += val * val;
            counts[bar] += 1;
          } else {
            // Unknown duration fallback: downsample evenly into at most 140k samples in memory
            if (fallbackSamples.length < 140_000 || samplePos % 4 === 0) {
              fallbackSamples.push(val);
            }
          }
          samplePos += 1;
        }
      });

      child.on("error", () => {
        failed = true;
      });

      child.on("close", (code) => {
        clearTimeout(timer);
        if (failed || (code !== 0 && samplePos === 0)) {
          resolve([]);
          return;
        }
        if (perBar > 0) {
          const peaks: number[] = [];
          for (let i = 0; i < bars; i += 1) {
            const c = counts[i]!;
            peaks.push(c ? Math.round(Math.sqrt(sums[i]! / c) * 1000) / 1000 : 0);
          }
          resolve(peaks.some((p) => p > 0) || samplePos > 0 ? peaks : []);
          return;
        }
        if (fallbackSamples.length < 2) {
          resolve([]);
          return;
        }
        const stride = Math.max(1, Math.floor(fallbackSamples.length / bars));
        const peaks: number[] = [];
        for (let i = 0; i < bars; i += 1) {
          let sum = 0;
          let count = 0;
          const start = i * stride;
          for (let j = 0; j < stride && start + j < fallbackSamples.length; j += 1) {
            const v = fallbackSamples[start + j]!;
            sum += v * v;
            count += 1;
          }
          peaks.push(count ? Math.round(Math.sqrt(sum / count) * 1000) / 1000 : 0);
        }
        resolve(peaks);
      });
    });

  const rows: AudioWave[] = [];
  for (let i = 0; i < tracks.length; i += 1) {
    const peaks = await readTrackPeaks(i);
    if (peaks.length > 0) {
      rows.push({ label: trackLabel(tracks[i]?.label, i, tracks.length), peaks });
    }
  }
  if (rows.length > 0) {
    if (waveCache.size >= MAX_WAVE_CACHE) {
      const oldest = waveCache.keys().next().value;
      if (oldest) waveCache.delete(oldest);
    }
    waveCache.set(cacheKey, rows);
  }
  return rows;
}

export function pickFrameTimestamps(input: {
  durationSec: number;
  startSec?: number;
  endSec?: number;
  count?: number;
  focusRanges?: Array<{ start: number; end: number }>;
}): number[] {
  const duration = Math.max(0, Number.isFinite(input.durationSec) ? input.durationSec : 0);
  const count = Math.min(8, Math.max(1, Math.round(input.count ?? 6)));
  if (duration <= 0) return [0];

  const from = Math.max(0, Math.min(duration, input.startSec ?? 0));
  const to = Math.max(from, Math.min(duration, input.endSec ?? duration));
  const span = to - from;
  if (span <= 0.15) return [Math.round(from * 100) / 100];

  const times: number[] = [];
  const focus = (input.focusRanges ?? [])
    .map((r) => ({ start: Math.max(from, r.start), end: Math.min(to, Math.max(r.start, r.end)) }))
    .filter((r) => r.end >= r.start);

  if (focus.length > 0) {
    for (const range of focus) {
      if (times.length >= count) break;
      const mid = (range.start + range.end) / 2;
      times.push(Math.round(mid * 100) / 100);
    }
  }

  const remaining = count - times.length;
  if (remaining > 0) {
    for (let i = 0; i < remaining; i += 1) {
      const ratio = (i + 0.5) / remaining;
      // Avoid very start/end black frames when inspecting a full clip
      const clampedRatio = input.startSec === undefined && input.endSec === undefined
        ? 0.06 + ratio * 0.88
        : ratio;
      const t = Math.round((from + span * clampedRatio) * 100) / 100;
      if (!times.some((existing) => Math.abs(existing - t) < 0.2)) {
        times.push(t);
      }
    }
  }
  return times.sort((a, b) => a - b).slice(0, count);
}

export async function extractVideoFrames(
  filePath: string,
  options: MediaBinaryOptions & {
    startSec?: number;
    endSec?: number;
    count?: number;
    maxWidth?: number;
    maxTotalBytes?: number;
    focusRanges?: Array<{ start: number; end: number }>;
  } = {},
): Promise<{
  ok: boolean;
  probe?: Extract<MediaProbeResult, { ok: true }>;
  frames: ChatImage[];
  manifest: string;
  error?: string;
}> {
  const clean = filePath.trim();
  const probe = await probeMediaFile(clean, options);
  if (!probe.ok) {
    return {
      ok: false,
      frames: [],
      manifest: `Video probe unavailable (${probe.message}).`,
      error: probe.message,
    };
  }
  const ffmpeg = resolveMediaBinary("ffmpeg", options);
  if (!ffmpeg) {
    return {
      ok: false,
      probe,
      frames: [],
      manifest: formatMediaSummary(clean, probe, []),
      error: "ffmpeg was not found on PATH.",
    };
  }

  const maxWidth = Math.min(1280, Math.max(320, Math.round(options.maxWidth ?? 1024)));
  const maxTotalBytes = Math.max(250_000, options.maxTotalBytes ?? 2_400_000);
  const timestamps = pickFrameTimestamps({
    durationSec: probe.durationSec,
    startSec: options.startSec,
    endSec: options.endSec,
    count: options.count ?? 6,
    focusRanges: options.focusRanges,
  });

  const env = (options.env ?? withDeskToolEnv(process.env)) as NodeJS.ProcessEnv;
  const baseName = path.basename(clean) || "video";
  const frames: ChatImage[] = [];
  let totalBytes = 0;

  for (let i = 0; i < timestamps.length; i += 1) {
    const ts = timestamps[i]!;
    try {
      const { stdout } = await execFileAsync(
        ffmpeg,
        [
          "-v", "error",
          "-ss", String(ts),
          "-i", clean,
          "-frames:v", "1",
          "-vf", `scale='min(${maxWidth},iw)':-2`,
          "-q:v", "5",
          "-f", "image2pipe",
          "-vcodec", "mjpeg",
          "pipe:1",
        ],
        {
          encoding: "buffer",
          timeout: 12_000,
          maxBuffer: 2 * 1024 * 1024,
          windowsHide: true,
          env,
        },
      );
      if (!Buffer.isBuffer(stdout) || stdout.length === 0) continue;
      if (totalBytes + stdout.length > maxTotalBytes && frames.length > 0) break;
      totalBytes += stdout.length;
      const clock = formatMediaClock(ts);
      frames.push({
        id: `frame_${i}_${Math.round(ts * 1000)}`,
        name: `${baseName} @ ${clock}`,
        mimeType: "image/jpeg",
        data: stdout.toString("base64"),
        kind: "image",
        size: stdout.length,
        text: `Frame ${i + 1} at ${clock} (${ts}s)`,
      });
    } catch {
      /* skip single failed seek and keep remaining keyframes */
    }
  }

  return {
    ok: frames.length > 0,
    probe,
    frames,
    manifest: formatMediaSummary(clean, probe, frames),
  };
}

export function formatMediaSummary(
  filePath: string,
  probe: Extract<MediaProbeResult, { ok: true }>,
  frames: ChatImage[],
): string {
  const parts: string[] = [`Media file: ${path.basename(filePath)} (${filePath})`];
  const dims = probe.width && probe.height ? `${probe.width}x${probe.height}` : undefined;
  const dur = probe.durationSec > 0 ? `${probe.durationSec.toFixed(1)}s` : "unknown duration";
  const meta = [dur, dims, probe.fps ? `${probe.fps}fps` : undefined, probe.videoCodec].filter(Boolean).join(", ");
  parts.push(`Stream: ${meta}`);
  if (probe.audioTracks.length > 0) {
    parts.push(
      `Audio tracks (${probe.audioTracks.length}): ${probe.audioTracks.map((t) => `${t.label} (${t.codec}, ${t.channels}ch)`).join("; ")}`,
    );
  } else {
    parts.push("Audio tracks: none");
  }
  if (frames.length > 0) {
    parts.push(
      `Extracted ${frames.length} keyframes: ${frames.map((f, i) => `[${i + 1}] ${f.name}`).join(", ")}`,
    );
  }
  return parts.join("\n");
}

export type ExtractedAudioClip =
  | {
      ok: true;
      data: string;
      mimeType: "audio/wav" | "audio/mpeg";
      format: "wav" | "mp3";
      startSec: number;
      durationSec: number;
      size: number;
    }
  | { ok: false; error: string };

/**
 * Extract a bounded mono 16 kHz audio segment (default PCM16 WAV up to 90s)
 * from an audio or video file for native audio-hearing models.
 */
export async function extractAudioClip(
  filePath: string,
  options: MediaBinaryOptions & {
    startSec?: number;
    endSec?: number;
    maxDurationSec?: number;
    format?: "wav" | "mp3";
    maxBytes?: number;
  } = {},
): Promise<ExtractedAudioClip> {
  const clean = filePath.trim();
  if (!clean || isNetworkPath(clean)) return { ok: false, error: "Invalid or blocked audio path." };
  const ffmpeg = resolveMediaBinary("ffmpeg", options);
  if (!ffmpeg) return { ok: false, error: "ffmpeg was not found on PATH." };
  const format = options.format === "mp3" ? "mp3" : "wav";
  const maxDurationSec = Math.max(1, Math.min(180, options.maxDurationSec ?? 90));
  const startSec = typeof options.startSec === "number" && Number.isFinite(options.startSec) && options.startSec > 0 ? options.startSec : 0;
  const endSec = typeof options.endSec === "number" && Number.isFinite(options.endSec) ? options.endSec : undefined;
  const requestedDur = endSec !== undefined && endSec > startSec ? endSec - startSec : maxDurationSec;
  const durationSec = Math.max(0.5, Math.min(maxDurationSec, requestedDur));
  const maxBytes = options.maxBytes ?? 12 * 1024 * 1024;
  const env = (options.env ?? withDeskToolEnv(process.env)) as NodeJS.ProcessEnv;
  const args = [
    "-v",
    "error",
    ...(startSec > 0 ? ["-ss", String(startSec)] : []),
    "-i",
    clean,
    "-t",
    String(durationSec),
    "-vn",
    "-ac",
    "1",
    "-ar",
    "16000",
    ...(format === "mp3" ? ["-b:a", "48k", "-f", "mp3"] : ["-c:a", "pcm_s16le", "-f", "wav"]),
    "pipe:1",
  ];
  try {
    const { stdout } = await execFileAsync(ffmpeg, args, {
      encoding: "buffer",
      timeout: 30_000,
      maxBuffer: maxBytes,
      windowsHide: true,
      env,
    });
    if (!Buffer.isBuffer(stdout) || stdout.length === 0) {
      return { ok: false, error: "ffmpeg produced empty audio output." };
    }
    return {
      ok: true,
      data: stdout.toString("base64"),
      mimeType: format === "mp3" ? "audio/mpeg" : "audio/wav",
      format,
      startSec,
      durationSec,
      size: stdout.length,
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function transcodeAudioToMp3(
  filePath: string,
  options: MediaBinaryOptions & { maxBytes?: number } = {},
): Promise<{ ok: true; data: string; mimeType: "audio/mpeg"; size: number } | { ok: false; error: string }> {
  const clean = filePath.trim();
  if (!clean || isNetworkPath(clean)) return { ok: false, error: "Invalid or blocked audio path." };
  const ffmpeg = resolveMediaBinary("ffmpeg", options);
  if (!ffmpeg) return { ok: false, error: "ffmpeg was not found on PATH." };
  const maxBytes = options.maxBytes ?? 8 * 1024 * 1024;
  const env = (options.env ?? withDeskToolEnv(process.env)) as NodeJS.ProcessEnv;
  try {
    const { stdout } = await execFileAsync(
      ffmpeg,
      ["-v", "error", "-i", clean, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", "-f", "mp3", "pipe:1"],
      {
        encoding: "buffer",
        timeout: 20_000,
        maxBuffer: maxBytes,
        windowsHide: true,
        env,
      },
    );
    if (!Buffer.isBuffer(stdout) || stdout.length === 0) {
      return { ok: false, error: "ffmpeg produced empty audio output." };
    }
    return {
      ok: true,
      data: stdout.toString("base64"),
      mimeType: "audio/mpeg",
      size: stdout.length,
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function parseFocusRangesFromNotes(attachments: readonly ChatImage[]): Map<string, Array<{ start: number; end: number }>> {
  const map = new Map<string, Array<{ start: number; end: number }>>();
  for (const item of attachments) {
    if (!item.text?.startsWith("Direct attention:")) continue;
    const key = (item.mediaPath ?? item.sourcePath ?? "").trim();
    if (!key) continue;
    const ranges: Array<{ start: number; end: number }> = [];
    const dataLine = item.text.split("\n").find((line) => line.startsWith("NoteData: "));
    if (dataLine) {
      try {
        const parsed = JSON.parse(dataLine.slice("NoteData: ".length)) as Array<{ start?: unknown; end?: unknown }>;
        if (Array.isArray(parsed)) {
          for (const span of parsed) {
            if (typeof span.start === "number" && typeof span.end === "number") {
              ranges.push({ start: span.start, end: span.end });
            }
          }
        }
      } catch {
        /* ignore malformed note data */
      }
    }
    if (ranges.length > 0) map.set(key, ranges);
  }
  return map;
}

/**
 * Enrich video/audio attachments in Electron main before dispatching to ACP or Custom HTTP:
 * - Video without frames (e.g. + Attach, spawn files, non-Chromium codecs, MediaFocus video stub)
 *   gets probed metadata + bounded timestamped JPEG keyframes when `allowImages` is true.
 * - Audio gets probed metadata and (for OpenAI endpoints with `allowAudio`) bounded MP3 transcoding
 *   for non-wav/mp3 formats (.m4a, .ogg, .opus, .flac, .webm).
 */
export async function enrichAttachmentsForTurn(
  attachments: readonly ChatImage[] | undefined,
  options: MediaBinaryOptions & {
    allowImages?: boolean;
    allowAudio?: boolean;
    api?: "openai-completions" | "anthropic-messages" | "acp";
  } = {},
): Promise<ChatImage[]> {
  if (!attachments?.length) return [];
  const allowImages = options.allowImages !== false;
  const allowAudio = options.allowAudio === true;
  const focusByPath = parseFocusRangesFromNotes(attachments);
  const out: ChatImage[] = [];

  for (const item of attachments) {
    const source = item.sourcePath?.trim();
    if (item.kind === "video" && source) {
      const hasFrames = (item.derivedImages?.length ?? 0) > 0;
      const focusRanges = focusByPath.get(source);
      if (hasFrames && item.durationMs && !focusRanges) {
        out.push(item);
        continue;
      }
      if (!hasFrames && allowImages) {
        const extracted = await extractVideoFrames(source, { ...options, focusRanges, count: 6 });
        if (extracted.probe?.ok) {
          out.push({
            ...item,
            durationMs: item.durationMs ?? Math.round(extracted.probe.durationSec * 1000),
            text: item.text?.trim() ? `${item.text}\n${extracted.manifest}` : extracted.manifest,
            ...(extracted.frames.length > 0 ? { derivedImages: extracted.frames } : {}),
          });
          continue;
        }
      } else if (!item.durationMs) {
        const probe = await probeMediaFile(source, options);
        if (probe.ok) {
          const summary = formatMediaSummary(source, probe, []);
          out.push({
            ...item,
            durationMs: Math.round(probe.durationSec * 1000),
            text: item.text?.trim() ? `${item.text}\n${summary}` : summary,
          });
          continue;
        }
      }
      out.push(item);
      continue;
    }

    if (item.kind === "audio" && source) {
      const probe = await probeMediaFile(source, options);
      // A .webm attached via Attach dialog may actually contain a video stream.
      if (probe.ok && probe.width && probe.height && allowImages) {
        const extracted = await extractVideoFrames(source, { ...options, count: 6 });
        if (extracted.frames.length > 0) {
          out.push({
            ...item,
            kind: "video",
            durationMs: item.durationMs ?? Math.round(probe.durationSec * 1000),
            text: item.text?.trim() ? `${item.text}\n${extracted.manifest}` : extracted.manifest,
            derivedImages: extracted.frames,
          });
          continue;
        }
      }
      const nextDuration = probe.ok ? (item.durationMs ?? Math.round(probe.durationSec * 1000)) : item.durationMs;
      const isNativeOpenAiFormat = item.mimeType.includes("wav") || item.mimeType.includes("mpeg");
      if (allowAudio && options.api === "openai-completions" && !isNativeOpenAiFormat) {
        const mp3 = await transcodeAudioToMp3(source, options);
        if (mp3.ok) {
          out.push({
            ...item,
            ...(nextDuration ? { durationMs: nextDuration } : {}),
            mimeType: mp3.mimeType,
            data: mp3.data,
            size: mp3.size,
          });
          continue;
        }
      }
      if (probe.ok) {
        const meta = formatMediaSummary(source, probe, []);
        out.push({
          ...item,
          ...(nextDuration ? { durationMs: nextDuration } : {}),
          text: item.text?.trim() ? `${item.text}\n${meta}` : meta,
        });
        continue;
      }
    }

    out.push(item);
  }

  return out;
}

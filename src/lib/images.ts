import { uid } from "./id";
import { pathToMediaUrl } from "./media-display";
import type { AttachmentKind, ChatImage } from "./types";

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_FILE_BYTES = 256 * 1024;
export const MAX_DOCUMENT_BYTES = 12 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 60 * 1024 * 1024;
export const MAX_IMAGES = 24;
export const MAX_MODEL_IMAGE_PAYLOAD_BYTES = 5 * 1024 * 1024;

const SKIP_DROP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "dist-electron",
  "coverage",
  ".next",
  "out",
  "build",
  "__pycache__",
  ".turbo",
  ".cache",
  "vendor",
]);

export function shouldSkipDropDir(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  if (SKIP_DROP_DIRS.has(trimmed)) return true;
  return trimmed.startsWith(".") && trimmed !== ".";
}

const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
};

const ALLOWED = new Set(Object.values(MIME_BY_EXT));

const DOCUMENT_MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  rtf: "application/rtf",
  odt: "application/vnd.oasis.opendocument.text",
};

const AUDIO_MIME_BY_EXT: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  ogg: "audio/ogg",
  opus: "audio/opus",
  webm: "audio/webm",
};

const VIDEO_MIME_BY_EXT: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
  webm: "video/webm",
  avi: "video/x-msvideo",
  mkv: "video/x-matroska",
};

/**
 * A text file's real type, for the paths where nobody hands us one. A drop from
 * Finder carries File.type; a CLI attachment is just a path, and answering
 * text/plain for every one of them loses html and markdown for no reason.
 * Anything absent here is still text — it just falls back to text/plain.
 */
const BINARY_MIME_BY_EXT: Record<string, string> = {
  blend: "application/x-blender",
  blend1: "application/x-blender",
  blend2: "application/x-blender",
  fbx: "application/octet-stream",
  obj: "model/obj",
  gltf: "model/gltf+json",
  glb: "model/gltf-binary",
  usd: "model/vnd.usda",
  usda: "model/vnd.usda",
  usdc: "model/vnd.usdc",
  stl: "model/stl",
  ply: "application/octet-stream",
  dae: "model/vnd.collada+xml",
  zip: "application/zip",
  "7z": "application/x-7z-compressed",
  rar: "application/vnd.rar",
  tar: "application/x-tar",
  gz: "application/gzip",
};

const TEXT_MIME_BY_EXT: Record<string, string> = {
  md: "text/markdown",
  markdown: "text/markdown",
  html: "text/html",
  htm: "text/html",
  css: "text/css",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  json: "application/json",
  jsonc: "application/json",
  xml: "application/xml",
  svg: "image/svg+xml",
  yml: "application/yaml",
  yaml: "application/yaml",
};

const TEXT_EXT = new Set([
  "txt",
  "md",
  "markdown",
  "json",
  "jsonc",
  "csv",
  "tsv",
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "css",
  "scss",
  "less",
  "html",
  "htm",
  "xml",
  "svg",
  "py",
  "rs",
  "go",
  "java",
  "kt",
  "rb",
  "php",
  "c",
  "h",
  "cc",
  "cpp",
  "hpp",
  "cs",
  "yml",
  "yaml",
  "toml",
  "ini",
  "env",
  "sh",
  "bash",
  "zsh",
  "ps1",
  "bat",
  "cmd",
  "sql",
  "graphql",
  "rhai",
  "lua",
  "log",
  "diff",
  "patch",
  "gitignore",
  "dockerignore",
  "editorconfig",
  "lock",
]);

export type AcpContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; mimeType: string; data: string };

export function imageMime(file: { name?: string; type?: string }): string | null {
  const type = (file.type ?? "").toLowerCase();
  if (type === "image/jpg") return "image/jpeg";
  if (ALLOWED.has(type)) return type;
  const ext = file.name?.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXT[ext] ?? null;
}

function mappedMime(file: { name?: string; type?: string }, family: "document" | "audio" | "video"): string | null {
  const type = (file.type ?? "").toLowerCase();
  const ext = file.name?.split(".").pop()?.toLowerCase() ?? "";
  const map = family === "document" ? DOCUMENT_MIME_BY_EXT : family === "audio" ? AUDIO_MIME_BY_EXT : VIDEO_MIME_BY_EXT;
  if (type && (family === "document" ? Object.values(map).includes(type) : type.startsWith(`${family}/`))) return type;
  return map[ext] ?? null;
}

export function attachmentKind(file: { name?: string; type?: string }): AttachmentKind | null {
  if (imageMime(file)) return "image";
  if (isTextFile(file)) return "file";
  if (mappedMime(file, "document")) return "document";
  if (mappedMime(file, "audio")) return "audio";
  if (mappedMime(file, "video")) return "video";
  return file.name?.trim() ? "file" : null;
}

export function attachmentMime(file: { name?: string; type?: string }, kind = attachmentKind(file)): string {
  if (kind === "image") return imageMime(file) ?? "image/png";
  if (kind === "document" || kind === "audio" || kind === "video") return mappedMime(file, kind) ?? file.type ?? "application/octet-stream";
  const ext = file.name?.toLowerCase().split(".").pop() ?? "";
  if (isTextFile(file)) return file.type || TEXT_MIME_BY_EXT[ext] || "text/plain";
  return BINARY_MIME_BY_EXT[ext] || file.type || "application/octet-stream";
}

export function isPicture(item: Pick<ChatImage, "kind" | "mimeType" | "name">): boolean {
  return item.kind !== "file" && Boolean(imageMime({ type: item.mimeType, name: item.name }));
}

export function isTextFile(file: { name?: string; type?: string }): boolean {
  if (imageMime(file)) return false;
  const type = (file.type ?? "").toLowerCase();
  if (type.startsWith("text/")) return true;
  if (
    type === "application/json" ||
    type === "application/javascript" ||
    type === "application/typescript" ||
    type.includes("xml") ||
    type.includes("yaml")
  ) {
    return true;
  }
  const name = file.name?.toLowerCase() ?? "";
  const ext = name.includes(".") ? name.split(".").pop() ?? "" : "";
  return ext ? TEXT_EXT.has(ext) : false;
}

export function imageSrc(image: Pick<ChatImage, "mimeType" | "data" | "sourcePath">): string {
  const sourcePath = image.sourcePath?.trim();
  if (sourcePath) return pathToMediaUrl(sourcePath);
  return `data:${image.mimeType};base64,${image.data}`;
}

export function base64DecodedBytes(data: string): number {
  const value = data.replace(/^data:[^;]+;base64,/, "");
  if (!value) return 0;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((value.length * 3) / 4) - padding);
}

export function modelImagePayloadBytes(images: ChatImage[]): number {
  return images.reduce((total, image) => {
    if (image.kind === "image") {
      if (image.data) return total + base64DecodedBytes(image.data);
      if (typeof image.size === "number" && image.size >= 0) return total + image.size;
      return total;
    }
    return total + modelImagePayloadBytes(image.derivedImages ?? []);
  }, 0);
}

function loadImage(image: ChatImage): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const element = new Image();
    // An offloaded picture loads from workhorse-media:// on a file:// page.
    // Without this the load succeeds and the canvas is tainted, so
    // toDataURL throws SecurityError at export — the spawn still died, one
    // step later than before. Verified in the desk's own Electron wiring:
    // the same URL with crossOrigin set exports clean.
    element.crossOrigin = "anonymous";
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error(`Could not resize ${image.name}`));
    element.src = imageSrc(image);
  });
}

async function resizeModelImage(image: ChatImage, maxEdge: number, quality: number): Promise<ChatImage> {
  // An offloaded picture has empty data and a sourcePath; loadImage reads it
  // through imageSrc, which prefers the path. Bailing on empty data refused
  // every spawn whose attachments had been offloaded: resize never ran, the
  // payload never shrank, and two 3 MB screenshots that used to fit were
  // rejected with "Images are too large".
  if (image.kind !== "image" || (!image.data && !image.sourcePath)) return image;
  const element = await loadImage(image);
  const ratio = Math.min(1, maxEdge / Math.max(element.naturalWidth, element.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(element.naturalWidth * ratio));
  canvas.height = Math.max(1, Math.round(element.naturalHeight * ratio));
  const context = canvas.getContext("2d");
  if (!context) throw new Error(`Could not resize ${image.name}`);
  context.drawImage(element, 0, 0, canvas.width, canvas.height);
  const encoded = canvas.toDataURL("image/jpeg", quality);
  const data = encoded.slice(encoded.indexOf(",") + 1);
  const name = image.name.replace(/\.[^.]+$/, "") || "image";
  // The resized picture is a new, smaller image. Keeping the old sourcePath
  // would make the UI and any later hydrate prefer the full-size original on
  // disk over the bytes we just shrank.
  const { sourcePath: _dropped, ...rest } = image;
  return {
    ...rest,
    name: `${name}.jpg`,
    mimeType: "image/jpeg",
    data,
    size: base64DecodedBytes(data),
  };
}

export async function fitModelImages(
  attachments: ChatImage[],
  maxBytes = MAX_MODEL_IMAGE_PAYLOAD_BYTES,
): Promise<ChatImage[]> {
  if (modelImagePayloadBytes(attachments) <= maxBytes) return attachments;
  if (typeof document === "undefined" || typeof Image === "undefined") {
    throw new Error("Images are too large. Split them into smaller calls.");
  }
  let fitted = attachments;
  for (const [maxEdge, quality] of [[1600, 0.78], [1280, 0.68], [960, 0.58]] as const) {
    fitted = await Promise.all(fitted.map((image) => resizeModelImage(image, maxEdge, quality)));
    if (modelImagePayloadBytes(fitted) <= maxBytes) return fitted;
  }
  throw new Error("Images are too large. Split them into smaller calls.");
}

function looksLikeText(text: string): boolean {
  if (!text) return false;
  const sample = text.slice(0, 4000);
  let bad = 0;
  for (let index = 0; index < sample.length; index += 1) {
    const code = sample.charCodeAt(index);
    if (code === 0) return false;
    if (code < 9 || (code > 13 && code < 32)) bad += 1;
  }
  return bad / sample.length < 0.05;
}

export function normalizeImages(raw: unknown): ChatImage[] {
  if (!Array.isArray(raw)) return [];
  const images: ChatImage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Partial<ChatImage>;
    const name = typeof record.name === "string" && record.name.trim() ? record.name.trim() : "file";
    const mimeType = typeof record.mimeType === "string" ? record.mimeType : "";
    const text = typeof record.text === "string" ? record.text : "";
    const kind = record.kind ?? attachmentKind({ type: mimeType, name });
    const folder = typeof record.folder === "string" && record.folder.trim() ? record.folder.trim() : "";
    const folderPath = typeof record.folderPath === "string" && record.folderPath.trim() ? record.folderPath.trim() : "";
    const sourcePath = typeof record.sourcePath === "string" ? record.sourcePath.trim() : "";
    const mediaPath = typeof record.mediaPath === "string" ? record.mediaPath.trim() : "";
    if (record.directory === true && sourcePath) {
      images.push({
        id: typeof record.id === "string" && record.id ? record.id : uid("file"),
        name,
        mimeType: mimeType || "inode/directory",
        data: "",
        kind: "file",
        directory: true,
        sourcePath,
        folder: folder || name,
        folderPath: folderPath || sourcePath,
      });
    } else if (kind === "file" || (text && kind !== "image")) {
      if (!text && !sourcePath) continue;
      images.push({
        id: typeof record.id === "string" && record.id ? record.id : uid("file"),
        name,
        mimeType: mimeType || (text ? "text/plain" : "application/octet-stream"),
        data: "",
        kind: "file",
        ...(text ? { text } : {}),
        ...(folder ? { folder } : {}),
        ...(folderPath ? { folderPath } : {}),
        ...(sourcePath ? { sourcePath } : {}),
        ...(mediaPath ? { mediaPath } : {}),
        ...(typeof record.size === "number" && record.size >= 0 ? { size: record.size } : {}),
      });
    } else if (kind === "image") {
      const imageType = imageMime({ type: mimeType, name: record.name });
      const data = typeof record.data === "string" ? record.data.replace(/^data:[^;]+;base64,/, "") : "";
      if (!imageType || (!data && !sourcePath)) continue;
      images.push({
        id: typeof record.id === "string" && record.id ? record.id : uid("img"),
        name: name === "file" ? "image" : name,
        mimeType: imageType,
        data,
        kind: "image",
        ...(text.startsWith("Direct attention:") ? { text } : {}),
        ...(folder ? { folder } : {}),
        ...(folderPath ? { folderPath } : {}),
        ...(sourcePath ? { sourcePath } : {}),
        ...(mediaPath ? { mediaPath } : {}),
        ...(typeof record.size === "number" && record.size >= 0 ? { size: record.size } : {}),
        ...(Array.isArray(record.derivedImages) && record.derivedImages.length > 0
          ? { derivedImages: normalizeImages(record.derivedImages).filter((row) => row.kind === "image") }
          : {}),
      });
    } else if (kind === "document" || kind === "audio" || kind === "video") {
      const data = typeof record.data === "string" ? record.data.replace(/^data:[^;]+;base64,/, "") : "";
      const derivedImages = record.derivedImages
        ? normalizeImages(record.derivedImages).filter((row) => row.kind === "image")
        : [];
      if (!data && !sourcePath && derivedImages.length === 0) continue;
      images.push({
        id: typeof record.id === "string" && record.id ? record.id : uid(kind),
        name,
        mimeType: mimeType || attachmentMime({ name }, kind),
        data,
        kind,
        ...(sourcePath ? { sourcePath } : {}),
        ...(folder ? { folder } : {}),
        ...(folderPath ? { folderPath } : {}),
        ...(typeof record.size === "number" && record.size >= 0 ? { size: record.size } : {}),
        ...(typeof record.durationMs === "number" && record.durationMs >= 0 ? { durationMs: record.durationMs } : {}),
        ...(derivedImages.length > 0 ? { derivedImages } : {}),
      });
    }
    if (images.length >= MAX_IMAGES) break;
  }
  return images;
}

export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result ?? "");
      const comma = raw.indexOf(",");
      resolve(comma >= 0 ? raw.slice(comma + 1) : raw);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read image"));
    reader.readAsDataURL(file);
  });
}

function mediaEvent(target: HTMLMediaElement, event: string, timeout = 4_000): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (value: boolean) => {
      window.clearTimeout(timer);
      target.removeEventListener(event, ready);
      target.removeEventListener("error", failed);
      resolve(value);
    };
    const ready = () => done(true);
    const failed = () => done(false);
    const timer = window.setTimeout(() => done(false), timeout);
    target.addEventListener(event, ready, { once: true });
    target.addEventListener("error", failed, { once: true });
  });
}

async function inspectMedia(file: File, kind: "audio" | "video"): Promise<{ durationMs?: number; frames?: ChatImage[] }> {
  if (typeof document === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return {};
  const element = document.createElement(kind);
  element.preload = "metadata";
  element.muted = true;
  const href = URL.createObjectURL(file);
  element.src = href;
  try {
    if (!(await mediaEvent(element, "loadedmetadata"))) return {};
    const durationMs = Number.isFinite(element.duration) ? Math.round(element.duration * 1000) : undefined;
    if (kind !== "video" || !(element instanceof HTMLVideoElement) || !element.videoWidth || !element.videoHeight) {
      return { durationMs };
    }
    const frames: ChatImage[] = [];
    const canvas = document.createElement("canvas");
    const ratio = Math.min(1, 1280 / element.videoWidth);
    canvas.width = Math.max(1, Math.round(element.videoWidth * ratio));
    canvas.height = Math.max(1, Math.round(element.videoHeight * ratio));
    const context = canvas.getContext("2d");
    if (!context) return { durationMs };
    const duration = Number.isFinite(element.duration) ? element.duration : 0;
    const samples = duration > 0 ? [0.1, 0.35, 0.65, 0.9] : [0];
    for (let index = 0; index < samples.length; index += 1) {
      element.currentTime = Math.max(0, Math.min(duration || 0, duration * samples[index]));
      if (!(await mediaEvent(element, "seeked", 2_500)) && index > 0) continue;
      context.drawImage(element, 0, 0, canvas.width, canvas.height);
      const raw = canvas.toDataURL("image/jpeg", 0.78);
      const data = raw.slice(raw.indexOf(",") + 1);
      if (!data) continue;
      frames.push({
        id: uid("frame"),
        name: `${file.name || "video"} · frame ${index + 1}`,
        mimeType: "image/jpeg",
        data,
        kind: "image",
      });
    }
    return { durationMs, frames };
  } finally {
    element.removeAttribute("src");
    URL.revokeObjectURL(href);
  }
}

export async function readChatAttachment(file: File, sourcePath?: string): Promise<ChatImage | null> {
  if (file.size <= 0) return null;
  const kind = attachmentKind(file);
  const mimeType = attachmentMime(file, kind);
  const path = sourcePath?.trim() || "";
  if (kind === "image") {
    if (file.size > MAX_IMAGE_BYTES) return null;
    const data = await fileToBase64(file);
    if (!data) return null;
    return {
      id: uid("img"),
      name: file.name?.trim() || "image",
      mimeType,
      data,
      kind: "image",
      size: file.size,
      ...(path ? { sourcePath: path } : {}),
    };
  }
  if (kind === "document" || kind === "audio" || kind === "video") {
    const limit = kind === "document" ? MAX_DOCUMENT_BYTES : kind === "audio" ? MAX_AUDIO_BYTES : MAX_VIDEO_BYTES;
    if (file.size > limit) return null;
    const media = kind === "audio" || kind === "video" ? await inspectMedia(file, kind) : {};
    const data = kind === "video" ? "" : await fileToBase64(file);
    if (!data && !path && !media.frames?.length) return null;
    return {
      id: uid(kind),
      name: file.name?.trim() || kind,
      mimeType,
      data,
      kind,
      size: file.size,
      ...(path ? { sourcePath: path } : {}),
      ...(media.durationMs !== undefined ? { durationMs: media.durationMs } : {}),
      ...(media.frames?.length ? { derivedImages: media.frames } : {}),
    };
  }
  if (kind !== "file") return null;
  if (isTextFile(file) && file.size > 0 && file.size <= MAX_FILE_BYTES) {
    const text = await file.text();
    if (looksLikeText(text)) {
      return {
        id: uid("file"),
        name: file.name?.trim() || "file",
        mimeType: file.type || attachmentMime(file, "file"),
        data: "",
        kind: "file",
        text,
        size: file.size,
        ...(path ? { sourcePath: path } : {}),
      };
    }
  }
  if (!path) return null;
  return {
    id: uid("file"),
    name: file.name?.trim() || "file",
    mimeType: attachmentMime(file, "file"),
    data: "",
    kind: "file",
    size: file.size,
    sourcePath: path,
  };
}

type DropEntry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file: (ok: (file: File) => void, err?: (error: Error) => void) => void;
  createReader: () => {
    readEntries: (ok: (entries: DropEntry[]) => void, err?: (error: Error) => void) => void;
  };
};

function entryFromItem(item: DataTransferItem): DropEntry | null {
  const record = item as unknown as {
    webkitGetAsEntry?: () => DropEntry | null;
    getAsEntry?: () => DropEntry | null;
  };
  return record.webkitGetAsEntry?.() ?? record.getAsEntry?.() ?? null;
}

function entriesFromDataTransfer(transfer: DataTransfer): DropEntry[] {
  const entries: DropEntry[] = [];
  for (const item of transfer.items) {
    if (item.kind !== "file") continue;
    const entry = entryFromItem(item);
    if (entry) entries.push(entry);
  }
  return entries;
}

async function readDirectory(reader: ReturnType<DropEntry["createReader"]>): Promise<DropEntry[]> {
  const rows: DropEntry[] = [];
  for (;;) {
    const batch = await new Promise<DropEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (batch.length === 0) break;
    rows.push(...batch.slice(0, 512 - rows.length));
    if (rows.length >= 512) break;
  }
  return rows;
}

function fileWithName(file: File, name: string): File {
  if (file.name === name) return file;
  return new File([file], name, { type: file.type, lastModified: file.lastModified });
}

export type DroppedFile = {
  notice?: string;
  file?: File;
  attachment?: ChatImage;
  folder?: string;
  folderPath?: string;
  sourcePath?: string;
};

export type AttachmentGroup =
  | { type: "folder"; key: string; name: string; files: ChatImage[] }
  | { type: "file"; file: ChatImage };

export function folderNameFromPath(name: string): string | undefined {
  const parts = name.replaceAll("\\", "/").split("/").filter(Boolean);
  return parts.length > 1 ? parts[0] : undefined;
}

/** File picker and folder picker both land here. Folder picks carry webkitRelativePath. */
export function droppedFromPickerFile(file: File, sourcePath?: string): DroppedFile {
  const relative = typeof file.webkitRelativePath === "string" ? file.webkitRelativePath : "";
  return {
    file,
    sourcePath,
    folder: folderNameFromPath(relative || file.name),
  };
}

/** Disk paths from the Attach dialog. A folder root is walked and grouped. */
export async function droppedFromDiskPaths(paths: string[]): Promise<DroppedFile[]> {
  const clean = paths.map((item) => item.trim()).filter(Boolean);
  if (clean.length === 0 || !window.workhorse?.listDropFiles) return [];
  const batch = await window.workhorse.listDropFiles(clean);
  const items = filesFromListedDrop(batch.files);
  if (batch.notice) items.push({ notice: batch.notice });
  return items;
}

/** Keep explicit choices ahead of auto-included folder previews, even across picks. */
export function mergeAttachments(current: ChatImage[], added: ChatImage[]) {
  // Re-selecting the same disk file refreshes its preview instead of filling
  // another slot. A direct selection also promotes an existing folder preview.
  const all = [...current];
  const key = (item: ChatImage) => item.sourcePath && !item.text?.startsWith("Direct attention:")
    ? item.sourcePath : undefined;
  const at = new Map<string, number>();
  all.forEach((item, i) => { const path = key(item); if (path) at.set(path, i); });
  for (const item of added) {
    const path = key(item);
    const i = path ? at.get(path) : undefined;
    if (i !== undefined) {
      if (!item.folderPath || all[i].folderPath || item.directory) all[i] = item;
      continue;
    }
    if (path) at.set(path, all.length);
    all.push(item);
  }
  const preview = (item: ChatImage) => Boolean(item.folderPath && !item.directory);
  const limited = all.length > MAX_IMAGES;
  const items = limited
    ? [...all.filter(item => !preview(item)), ...all.filter(preview)].slice(0, MAX_IMAGES)
    : all;
  return { items, limited };
}

export function folderChipLabel(files: ChatImage[]): string {
  const nested = files.filter((item) => !item.directory);
  if (nested.length === 0) return "Folder";
  return `${nested.length} file${nested.length === 1 ? "" : "s"}`;
}

export function folderPathsFromAttachments(items: ChatImage[]): string[] {
  const paths: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const next = (item.directory ? item.sourcePath : item.folderPath)?.trim() || "";
    if (!next || seen.has(next)) continue;
    seen.add(next);
    paths.push(next);
  }
  return paths;
}

export function groupAttachments(items: ChatImage[]): AttachmentGroup[] {
  const folders = new Map<string, { type: "folder"; key: string; name: string; files: ChatImage[] }>();
  const loose: ChatImage[] = [];
  for (const item of items) {
    const folder = item.folder?.trim() || folderNameFromPath(item.name);
    if (folder) {
      const key = item.folderPath || (item.directory && item.sourcePath) || folder;
      const group = folders.get(key) ?? { type: "folder", key, name: folder, files: [] as ChatImage[] };
      group.files.push(item);
      folders.set(key, group);
      continue;
    }
    loose.push(item);
  }
  const groups = Array.from(folders.values());
  for (const group of groups) {
    // Show just enough of the path to disambiguate repeated names.
    const parts = group.key.split(/[\\/]/).filter(Boolean);
    for (let depth = 1; depth < parts.length; depth++) {
      if (!groups.some(other => other !== group &&
          other.key.split(/[\\/]/).filter(Boolean).slice(-depth).join("/") === parts.slice(-depth).join("/"))) break;
      group.name = parts.slice(-depth - 1).join("/");
    }
  }
  return [
    ...groups,
    ...loose.map((file) => ({ type: "file" as const, file })),
  ];
}

async function collectDropEntry(entry: DropEntry, prefix: string, folder: string | undefined, into: DroppedFile[]): Promise<void> {
  if (into.length >= MAX_IMAGES) return;
  if (prefix && shouldSkipDropDir(entry.name)) return;
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => {
      entry.file(resolve, reject);
    });
    into.push({
      file: fileWithName(file, prefix ? `${prefix}/${file.name}` : file.name),
      ...(folder ? { folder } : {}),
      ...(window.workhorse?.pathForFile(file) ? { sourcePath: window.workhorse.pathForFile(file) } : {}),
    });
    return;
  }
  if (!entry.isDirectory || shouldSkipDropDir(entry.name)) return;
  const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
  const nextFolder = folder ?? entry.name;
  const children = await readDirectory(entry.createReader());
  for (const child of children) {
    if (into.length >= MAX_IMAGES) break;
    await collectDropEntry(child, nextPrefix, nextFolder, into);
  }
  let sourcePath = "";
  try {
    const asFile = await new Promise<File>((resolve, reject) => {
      entry.file(resolve, reject);
    });
    sourcePath = window.workhorse?.pathForFile(asFile)?.trim() ?? "";
  } catch {
    /* some hosts refuse File from a directory entry */
  }
  if (folder || !sourcePath) return;
  if (sourcePath) {
    for (const item of into) {
      if (item.folder === nextFolder && !item.folderPath) item.folderPath = sourcePath;
    }
  }
  into.unshift({
    attachment: {
      id: uid("file"),
      name: entry.name,
      mimeType: "inode/directory",
      data: "",
      kind: "file",
      directory: true,
      folder: nextFolder,
      ...(sourcePath ? { sourcePath, folderPath: sourcePath } : {}),
    },
    folder: nextFolder,
    ...(sourcePath ? { sourcePath, folderPath: sourcePath } : {}),
  });
}

export function filesFromDataTransfer(transfer: DataTransfer | null): File[] {
  if (!transfer) return [];
  return [...transfer.files];
}

export function filesFromListedDrop(
  rows: {
    name: string;
    mimeType: string;
    kind: AttachmentKind;
    text?: string;
    data?: string;
    sourcePath?: string;
    size?: number;
    folder?: string;
    folderPath?: string;
    directory?: boolean;
  }[],
): DroppedFile[] {
  const files: DroppedFile[] = [];
  for (const row of rows) {
    const folder = row.folder?.trim() || folderNameFromPath(row.name);
    const folderPath = row.folderPath?.trim();
    if (row.directory && row.sourcePath) {
      files.push({
        attachment: {
          id: uid("file"),
          name: row.name,
          mimeType: row.mimeType || "inode/directory",
          data: "",
          kind: "file",
          directory: true,
          sourcePath: row.sourcePath,
          folder: folder || row.name,
          folderPath: folderPath || row.sourcePath,
        },
        folder: folder || row.name,
        folderPath: folderPath || row.sourcePath,
        sourcePath: row.sourcePath,
      });
      continue;
    }
    if (row.text) {
      files.push({
        file: new File([row.text], row.name, { type: row.mimeType || "text/plain" }),
        ...(folder ? { folder } : {}),
        ...(folderPath ? { folderPath } : {}),
        ...(row.sourcePath ? { sourcePath: row.sourcePath } : {}),
      });
    } else if (row.sourcePath || row.data) {
      files.push({
        attachment: {
          id: uid(row.kind),
          name: row.name,
          mimeType: row.mimeType,
          data: row.data ?? "",
          kind: row.kind,
          sourcePath: row.sourcePath,
          size: row.size,
          ...(folder ? { folder } : {}),
          ...(folderPath ? { folderPath } : {}),
        },
        ...(folder ? { folder } : {}),
        ...(folderPath ? { folderPath } : {}),
        sourcePath: row.sourcePath,
      });
    }
  }
  return files;
}

/** Read native paths during the event. Chromium can clear the file list on the first await. */
export async function collectDroppedFiles(transfer: DataTransfer | null): Promise<DroppedFile[]> {
  if (!transfer) return [];
  const listed = filesFromDataTransfer(transfer);
  const entries = entriesFromDataTransfer(transfer);
  const paths = listed.map(file => window.workhorse?.pathForFile?.(file) || "");
  const disk = paths.filter(Boolean);
  if (disk.length && window.workhorse?.listDropFiles) {
    const picked = await droppedFromDiskPaths(disk);
    // Keep the original File for browser media inspection and extracted frames.
    for (const row of picked) {
      if (row.attachment?.kind !== "video" && row.attachment?.kind !== "audio") continue;
      const index = paths.findIndex(path => path === row.sourcePath);
      if (index < 0 || !listed[index]?.size) continue;
      row.file = listed[index];
      delete row.attachment;
    }
    // A paste or mixed drag may include a generated picture without a disk path.
    listed.forEach((file, index) => { if (!paths[index]) picked.push(droppedFromPickerFile(file)); });
    return picked;
  }
  if (entries.length) {
    const collected: DroppedFile[] = [];
    for (const entry of entries) {
      if (collected.length >= MAX_IMAGES) break;
      try {
        await collectDropEntry(entry, "", undefined, collected);
      } catch {
        collected.push({ notice: "Could not read a dropped item. Try the attachment picker." });
      }
    }
    if (collected.length) return collected;
  }
  return listed.map((file, index) => droppedFromPickerFile(file, paths[index]));
}

export function dataTransferLooksLikeFiles(transfer: DataTransfer | null): boolean {
  if (!transfer) return false;
  if (transfer.files.length > 0) return true;
  const types = [...transfer.types];
  if (types.includes("Files") || types.includes("public.file-url")) return true;
  return [...transfer.items].some((item) => item.kind === "file");
}

export function filesFromClipboard(clipboard: DataTransfer | null): File[] {
  if (!clipboard) return [];
  const fromItems = [...clipboard.items]
    .filter((item) => item.kind === "file")
    .map((item) => item.getAsFile())
    .filter((file): file is File => Boolean(file));
  return fromItems.length > 0 ? fromItems : filesFromDataTransfer(clipboard);
}

export function filePromptBlock(file: ChatImage): string {
  const body = file.text ?? "";
  return `Attached file \`${file.name}\`:\n\n\`\`\`\n${body}\n\`\`\``;
}

function mediaLength(durationMs?: number): string {
  if (!durationMs || durationMs <= 0) return "";
  const seconds = Math.round(durationMs / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes}:${String(seconds % 60).padStart(2, "0")}` : `${seconds}s`;
}

export function attachmentLabel(file: ChatImage): string {
  if (file.directory) return "Folder";
  const kind = file.kind === "document" ? "Document" : file.kind === "audio" ? "Audio" : file.kind === "video" ? "Video" : "File";
  const length = mediaLength(file.durationMs);
  return length ? `${kind} · ${length}` : kind;
}

export function attachmentPromptBlock(file: ChatImage): string {
  if (file.directory) {
    const dest = file.sourcePath || file.folderPath || file.name;
    return `Linked folder \`${file.name}\` at \`${dest}\`. List and read files from that absolute path; do not assume the contents were inlined.`;
  }
  if (file.text) return filePromptBlock(file);
  if (file.kind === "file" && file.sourcePath) {
    return `Linked file \`${file.name}\` at \`${file.sourcePath}\`. Read it from that absolute path; the bytes were not inlined.`;
  }
  if (file.kind === "file") return filePromptBlock(file);
  const kind = file.kind ?? "attachment";
  const details = [file.mimeType, mediaLength(file.durationMs), file.size ? `${Math.ceil(file.size / 1024)} KB` : ""]
    .filter(Boolean)
    .join(" · ");
  const source = file.sourcePath ? `\nSource: \`${file.sourcePath}\`` : "";
  const frames = file.derivedImages?.length ? `\n${file.derivedImages.length} representative frames follow.` : "";
  return `Attached ${kind} \`${file.name}\`${details ? ` (${details})` : ""}.${source}${frames}`;
}

/** A text checkpoint must be told the pixels were held back, or it answers as if it saw them. */
export const UNSEEN_IMAGE_NOTE = "This model cannot see images, so the pixels were not sent.";

export const IMAGE_TEXT_HEADING = "Text read from the image:";

export const IMAGE_TEXT_EMPTY = "No text could be read from the image.";

/**
 * `read` omitted: the pixels were held back and nothing has looked at them yet.
 * A string, including empty: a reader already tried. Empty means the picture
 * had no letters the machine could read.
 */
export function imageReadNote(read?: string): string {
  if (read === undefined) return UNSEEN_IMAGE_NOTE;
  const body = read.trim();
  if (!body) return `${UNSEEN_IMAGE_NOTE}\n${IMAGE_TEXT_EMPTY}`;
  return `${UNSEEN_IMAGE_NOTE}\n${IMAGE_TEXT_HEADING}\n${body}`;
}

export function attachmentTextForModel(file: ChatImage, allowImages: boolean, read?: string): string {
  const base = attachmentPromptBlock(file);
  if (allowImages) return base;
  const mediaToolHint =
    file.sourcePath && (isPicture(file) || file.kind === "audio" || file.kind === "video")
      ? `\nYou can call \`inspect_media\` on \`${file.sourcePath}\` with mode "see", "ocr", "listen", or "watch" and a \`question\` for visual or audio inspection.`
      : "";
  const picture = isPicture(file) || (file.derivedImages ?? []).some((frame) => Boolean(frame.data));
  if (!picture || base.includes(UNSEEN_IMAGE_NOTE)) return `${base}${mediaToolHint}`;
  return `${base}\n${imageReadNote(read)}${mediaToolHint}`;
}

export function buildAcpPrompt(text: string, images: ChatImage[] = []): AcpContentBlock[] {
  const blocks: AcpContentBlock[] = [];
  if (text) blocks.push({ type: "text", text });
  for (const image of images) {
    if (image.directory) {
      blocks.push({ type: "text", text: attachmentPromptBlock(image) });
      continue;
    }
    if (image.kind === "file" || (image.text && !isPicture(image) && !image.derivedImages?.length && image.kind !== "video" && image.kind !== "audio")) {
      if (image.text) blocks.push({ type: "text", text: filePromptBlock(image) });
      else if (image.sourcePath) blocks.push({ type: "text", text: attachmentPromptBlock(image) });
      continue;
    }
    if (isPicture(image) && image.data && image.mimeType) {
      const note = image.text?.startsWith("Direct attention:") ? image.text : "";
      if (note) blocks.push({ type: "text", text: note });
      for (const sample of note ? [image, ...(image.derivedImages ?? [])] : [image]) {
        if (sample.data && sample.mimeType) blocks.push({ type: "image", mimeType: sample.mimeType, data: sample.data });
      }
      continue;
    }
    blocks.push({ type: "text", text: attachmentPromptBlock(image) });
    if (image.text) blocks.push({ type: "text", text: image.text });
    for (const frame of image.derivedImages ?? []) {
      if (frame.data && frame.mimeType) blocks.push({ type: "image", mimeType: frame.mimeType, data: frame.data });
    }
  }
  if (blocks.length === 0) blocks.push({ type: "text", text: "" });
  return blocks;
}

export function hasSendableAttachment(image: ChatImage): boolean {
  if (image.directory) return Boolean(image.sourcePath);
  if (image.kind === "file" || image.text) return Boolean(image.text || image.sourcePath);
  return Boolean((image.data && image.mimeType) || image.sourcePath || image.derivedImages?.length);
}

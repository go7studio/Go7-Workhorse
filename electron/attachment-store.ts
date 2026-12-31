import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { ChatImage } from "../src/lib/types";

const MIME_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/svg+xml": "svg",
  "application/pdf": "pdf",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/flac": "flac",
  "video/mp4": "mp4",
  "video/webm": "webm",
};

export function attachmentsDir(userData: string): string {
  return path.join(userData, "attachments");
}

function stripDataUrl(data: string): string {
  return data.replace(/^data:[^;]+;base64,/, "");
}

function insideDir(root: string, file: string): boolean {
  const parent = path.resolve(root);
  const target = path.resolve(file);
  const relative = path.relative(parent, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function extFor(image: Pick<ChatImage, "mimeType" | "name">, fallbackPath = ""): string {
  const mime = (image.mimeType || "").toLowerCase();
  if (MIME_EXT[mime]) return MIME_EXT[mime];
  const named = path.extname(image.name || fallbackPath).replace(/^\./, "").toLowerCase();
  return named || "bin";
}

/**
 * Base64 that decodes back to itself. Buffer.from does not throw on junk — it
 * drops what it cannot read — and a shape regex is not enough: a string whose
 * length is one past a whole group passes the character test and still loses a
 * byte. The only honest check is decode, re-encode, compare.
 */
function base64RoundTrips(raw: string): boolean {
  const packed = raw.replace(/\s+/g, "");
  if (!packed) return false;
  const bytes = Buffer.from(packed, "base64");
  return bytes.toString("base64").replace(/=+$/, "") === packed.replace(/=+$/, "");
}

/**
 * Is the blob on disk the blob we meant to write?
 *
 * The filename is the sha256 of the content, so this is checkable rather than
 * assumed. It matters twice: an existing file may be a truncated leftover from
 * a killed write, and a fresh write may not have landed whole.
 */
function blobMatches(dest: string, hash: string, size: number): boolean {
  try {
    if (fs.statSync(dest).size !== size) return false;
    return crypto.createHash("sha256").update(fs.readFileSync(dest)).digest("hex") === hash;
  } catch {
    return false;
  }
}

/**
 * Write bytes under their own hash, and return the path ONLY once the bytes are
 * verifiably there.
 *
 * The caller clears the inline copy on the strength of this answer, so a path
 * returned for a file that is short, wrong, or absent destroys the last copy of
 * someone's picture. There is no non-atomic fallback for that reason: if the
 * rename cannot be done, the honest answer is null and the bytes stay in state.
 */
function writeHashedBlob(userData: string, bytes: Buffer, ext: string): string | null {
  const hash = crypto.createHash("sha256").update(bytes).digest("hex");
  const dir = attachmentsDir(userData);
  const dest = path.join(dir, `${hash}.${ext}`);
  let temp = "";
  try {
    fs.mkdirSync(dir, { recursive: true });
    // An existing file is only good if it is actually this content.
    if (fs.existsSync(dest) && blobMatches(dest, hash, bytes.length)) return dest;
    temp = `${dest}.tmp-${process.pid}-${Date.now()}`;
    const fd = fs.openSync(temp, "w");
    try {
      fs.writeFileSync(fd, bytes);
      // Rename is atomic; it is not durable. Without this the directory entry
      // can outlive the contents across a crash and leave a zero-length blob.
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, dest);
    temp = "";
    // Defence in depth, by choice untestable: fs is not injected here, so no
    // test can make a confirmed fsync+rename produce wrong bytes. We keep the
    // check anyway because the cost is one read and the failure it guards is a
    // person's picture.
    if (!blobMatches(dest, hash, bytes.length)) return null;
    return dest;
  } catch {
    return null;
  } finally {
    if (temp) {
      try {
        fs.unlinkSync(temp);
      } catch {
        /* user-data-hygiene sweeps attachments/*.tmp-* older than a day */
      }
    }
  }
}

export function offloadChatImage(image: ChatImage, userData: string): ChatImage {
  // No store, no offload. Without this a caller with no user-data directory
  // writes an "attachments" folder into whatever the working directory happens
  // to be, and then clears the inline copy on the strength of it.
  if (!userData.trim()) return image;
  const derived = image.derivedImages?.map((row) => offloadChatImage(row, userData));
  const next: ChatImage = derived ? { ...image, derivedImages: derived } : { ...image };
  const raw = typeof next.data === "string" ? stripDataUrl(next.data) : "";
  if (raw) {
    // Anything that does not decode back to itself stays inline: offloading it
    // would store a mangled blob and then clear the only good copy.
    if (!base64RoundTrips(raw)) return next;
    const bytes = Buffer.from(raw.replace(/\s+/g, ""), "base64");
    if (!bytes.length) return next;
    const dest = writeHashedBlob(userData, bytes, extFor(next));
    if (!dest) return next;
    const isNoteForMedia =
      typeof next.text === "string" &&
      next.text.startsWith("Direct attention:") &&
      Boolean(next.sourcePath?.trim()) &&
      !insideDir(attachmentsDir(userData), next.sourcePath!.trim());
    return {
      ...next,
      data: "",
      sourcePath: dest,
      ...(isNoteForMedia ? { mediaPath: next.mediaPath ?? next.sourcePath!.trim() } : {}),
      size: next.size ?? bytes.length,
    };
  }
  // Videos can be up to 60 MB and are never shipped as raw base64 to models;
  // leave the user's disk path intact instead of copying 60 MB into attachments/.
  // Folder and file links are prompt metadata. A directory cannot be read as
  // a blob, and a path-only file may exceed the inline size limit.
  if (next.directory || next.kind === "file" || next.kind === "video") return next;
  const source = next.sourcePath?.trim();
  if (!source) return next;
  if (insideDir(attachmentsDir(userData), source)) return next;
  try {
    const bytes = fs.readFileSync(source);
    if (!bytes.length) return next;
    const dest = writeHashedBlob(userData, bytes, extFor(next, source));
    if (!dest) return next;
    return { ...next, data: "", sourcePath: dest, size: next.size ?? bytes.length };
  } catch {
    return next;
  }
}

function mapSessionImages(session: Record<string, unknown>, userData: string): Record<string, unknown> {
  const messages = Array.isArray(session.messages)
    ? session.messages.map((message) => {
        if (!message || typeof message !== "object" || Array.isArray(message)) return message;
        const row = message as Record<string, unknown>;
        if (!Array.isArray(row.images)) return row;
        return {
          ...row,
          images: row.images.map((image) =>
            image && typeof image === "object" ? offloadChatImage(image as ChatImage, userData) : image,
          ),
        };
      })
    : session.messages;
  const composerImages = Array.isArray(session.composerImages)
    ? session.composerImages.map((image) =>
        image && typeof image === "object" ? offloadChatImage(image as ChatImage, userData) : image,
      )
    : session.composerImages;
  return { ...session, messages, composerImages };
}

/** True when offload would copy bytes out and clear or retarget the row. */
function attachmentMightMove(image: unknown, userData: string): boolean {
  if (!image || typeof image !== "object") return false;
  const row = image as { kind?: unknown; data?: unknown; sourcePath?: unknown; derivedImages?: unknown };
  if (Array.isArray(row.derivedImages)) {
    for (const derived of row.derivedImages) {
      if (attachmentMightMove(derived, userData)) return true;
    }
  }
  if (typeof row.data === "string" && stripDataUrl(row.data).length > 0) return true;
  if (row.kind === "file" || row.kind === "video") return false;
  const source = typeof row.sourcePath === "string" ? row.sourcePath.trim() : "";
  return source.length > 0 && !insideDir(attachmentsDir(userData), source);
}

function snapshotMightOffloadAttachments(state: object, userData: string): boolean {
  if (!userData.trim()) return false;
  const sessions = (state as { sessions?: unknown }).sessions;
  if (!Array.isArray(sessions)) return false;
  for (const session of sessions) {
    if (!session || typeof session !== "object" || Array.isArray(session)) continue;
    const row = session as { messages?: unknown; composerImages?: unknown };
    if (Array.isArray(row.composerImages)) {
      for (const image of row.composerImages) {
        if (attachmentMightMove(image, userData)) return true;
      }
    }
    if (!Array.isArray(row.messages)) continue;
    for (const message of row.messages) {
      if (!message || typeof message !== "object" || Array.isArray(message)) continue;
      const images = (message as { images?: unknown }).images;
      if (!Array.isArray(images)) continue;
      for (const image of images) {
        if (attachmentMightMove(image, userData)) return true;
      }
    }
  }
  return false;
}

/**
 * Move inlined attachment bytes into userData/attachments. Fail closed: keep data if the write fails.
 *
 * The clone is the whole snapshot. A chat with thousands of messages and no
 * inline bytes was paying that copy on every save. When nothing would move,
 * the same object comes back.
 */
export function offloadStateAttachments<T>(state: T, userData: string): T {
  if (!state || typeof state !== "object") return state;
  if (!snapshotMightOffloadAttachments(state, userData)) return state;
  const next = structuredClone(state) as T & { sessions?: unknown };
  next.sessions = (next.sessions as unknown[]).map((session) =>
    session && typeof session === "object" && !Array.isArray(session)
      ? mapSessionImages(session as Record<string, unknown>, userData)
      : session,
  );
  return next;
}

/**
 * Put the bytes back for a turn that is about to be sent.
 *
 * A miss throws. It used to return the picture with empty data, and the vendor
 * path turns that into the words "Attached image …" — so the turn succeeded,
 * the person was billed for it, and the model never saw the picture. A turn
 * that fails is recoverable; one that quietly answers about nothing is not.
 */
export function hydrateChatImage(image: ChatImage): ChatImage {
  const derived = image.derivedImages?.map(hydrateChatImage);
  const next: ChatImage = derived ? { ...image, derivedImages: derived } : { ...image };
  const raw = typeof next.data === "string" ? stripDataUrl(next.data) : "";
  if (raw) return raw === next.data ? next : { ...next, data: raw };
  // Never slurp a 60 MB raw video into base64 RAM; derived keyframes carry the pixels.
  if (next.directory || next.kind === "file" || next.kind === "video") return next;
  const source = next.sourcePath?.trim();
  if (!source) return next;
  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(source);
  } catch {
    throw new Error(`Attachment is missing from disk: ${next.name || source}`);
  }
  if (!bytes.length) throw new Error(`Attachment is empty on disk: ${next.name || source}`);
  // Our own blobs are named for their content, so a short or swapped file is
  // catchable here rather than being sent as a corrupt image.
  const named = path.basename(source).split(".")[0];
  if (/^[0-9a-f]{64}$/.test(named)) {
    const actual = crypto.createHash("sha256").update(bytes).digest("hex");
    if (actual !== named) throw new Error(`Attachment does not match its checksum: ${next.name || source}`);
  }
  return { ...next, data: bytes.toString("base64"), size: bytes.length };
}

/**
 * Hydrate a PAST message's pictures, dropping the ones that will not load.
 *
 * The current turn throws on a miss — that turn can be retried. History is
 * different: it is replayed on every later turn, so one dead old blob would
 * end the chat rather than a turn, with no way out from the UI. The model
 * loses a picture it saw once before; the person keeps their chat.
 */
export function hydrateChatImagesForHistory(images: ChatImage[] | undefined): ChatImage[] {
  const out: ChatImage[] = [];
  for (const image of images ?? []) {
    try {
      out.push(hydrateChatImage(image));
    } catch {
      /* dropped: a history picture that no longer loads */
    }
  }
  return out;
}

/**
 * A history message, its pictures hydrated leniently, never left empty.
 *
 * Dropping a dead picture keeps the chat alive — but a message that was ONLY
 * pictures then goes to the vendor as empty user content, which some HTTP
 * APIs refuse with a 400. The words stand in for what was lost, in the same
 * voice the ACP manifest already uses for media it cannot send.
 */
export function hydrateHistoryMessage<T extends { text: string; images?: ChatImage[] }>(message: T): T {
  if (!message.images?.length) return message;
  const images = hydrateChatImagesForHistory(message.images);
  if (images.length === message.images.length) return { ...message, images };
  const text = message.text.trim() || (images.length === 0 ? "An attached image is no longer available." : message.text);
  return { ...message, text, images };
}

export function hydrateChatImages(images: ChatImage[] | undefined): ChatImage[] {
  return (images ?? []).map(hydrateChatImage);
}

import fs from "node:fs";
import path from "node:path";
import {
  imageMime,
  attachmentKind,
  attachmentMime,
  isTextFile,
  MAX_FILE_BYTES,
  MAX_IMAGE_BYTES,
  MAX_DOCUMENT_BYTES,
  MAX_AUDIO_BYTES,
  MAX_VIDEO_BYTES,
  MAX_IMAGES,
  MAX_MODEL_IMAGE_PAYLOAD_BYTES,
  shouldSkipDropDir,
} from "../src/lib/images";

export type ListedDropFile = {
  name: string;
  mimeType: string;
  kind: import("../src/lib/types").AttachmentKind;
  text?: string;
  data?: string;
  sourcePath?: string;
  size?: number;
  folder?: string;
  folderPath?: string;
  directory?: boolean;
};

// Process every explicit choice before spending attachment slots on a folder
// preview. Never descend into links, hidden trees or unbounded directory chains.
export function listDropBatch(roots: unknown) {
  const files: ListedDropFile[] = [];
  const directories: string[] = [];
  const seen = new Set<string>();
  let unavailable = 0;
  const skipped: string[] = [];
  const pathsOnly: string[] = [];
  const remember = (names: string[], name: string) => {
    if (names.length < 3) names.push(path.basename(name).replace(/[\r\n]/g, " ").slice(0, 60));
  };
  const details = (names: string[]) => names.length ? " (" + names.join(", ") + ")" : "";
  let linkedOnly = 0;
  let selectionFull = false;
  let previewLimited = false;
  let sampled = 0;
  let previewBytes = 0;
  function add(abs: string, name: string, folderPath?: string) {
    if (seen.has(abs)) return;
    seen.add(abs);
    try {
      const stat = fs.lstatSync(abs);
      if (stat.isSymbolicLink()) { unavailable++; remember(skipped, name); return; }
      if (stat.isDirectory()) {
        if (folderPath) return;
        const folder = name || abs;
        directories.push(abs);
        files.push({ name: folder, mimeType: "inode/directory", kind: "file", sourcePath: abs,
          directory: true, folder, folderPath: abs });
        return;
      }
      if (!stat.isFile()) { unavailable++; remember(skipped, name); return; }
      const base = { name, sourcePath: abs, size: stat.size,
        ...(folderPath ? { folderPath, folder: path.basename(folderPath) || folderPath } : {}) };
      const kind = attachmentKind({ name }) ?? "file";
      const type = imageMime({ name });
      const text = isTextFile({ name });
      const limit = type ? MAX_IMAGE_BYTES : text ? MAX_FILE_BYTES :
        kind === "document" ? MAX_DOCUMENT_BYTES : kind === "audio" ? MAX_AUDIO_BYTES :
        kind === "video" ? MAX_VIDEO_BYTES : undefined;
      const pathOnly = !stat.size || (limit !== undefined && stat.size > limit);
      // Excluded files must not consume the byte budget of later preview rows.
      if (folderPath && pathOnly) return;
      const counts = folderPath && (type || text || kind === "document" || kind === "audio");
      if (counts) {
        if (previewBytes + stat.size > MAX_MODEL_IMAGE_PAYLOAD_BYTES) { previewLimited = true; return; }
      }
      if (pathOnly) {
        files.push({ ...base, kind: "file", mimeType: "application/octet-stream" });
        linkedOnly++;
        remember(pathsOnly, name);
      } else if (type) {
        files.push({ ...base, mimeType: type, kind: "image", data: fs.readFileSync(abs).toString("base64") });
      } else if (text) {
        files.push({ ...base, mimeType: "text/plain", kind: "file", text: fs.readFileSync(abs, "utf8") });
      } else {
        files.push({ ...base, kind, mimeType: attachmentMime({ name }, kind) });
      }
      if (counts) previewBytes += stat.size;
    } catch { unavailable++; remember(skipped, name); }
  }

  for (const raw of Array.isArray(roots) ? roots : []) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const abs = path.resolve(raw);
    if (seen.has(abs)) continue;
    if (files.length >= MAX_IMAGES) { selectionFull = true; break; }
    add(abs, path.basename(abs));
  }
  // Read directory entries in bounded batches. A folder full of ignored or
  // empty files must not make the main process walk every descendant.
  const pending = directories.map(root => ({ root, dir: root, name: path.basename(root) || root }));
  for (let i = 0; i < pending.length; i++) {
    if (files.length >= MAX_IMAGES || sampled >= 512) { previewLimited = true; break; }
    const { root, dir, name } = pending[i]!;
    let stream: fs.Dir | undefined;
    try {
      stream = fs.opendirSync(dir);
      for (;;) {
        if (sampled >= 512) { previewLimited = true; break; }
        const item = stream.readSync();
        if (!item) break;
        sampled++;
        if (shouldSkipDropDir(item.name) || item.isSymbolicLink()) continue;
        if (files.length >= MAX_IMAGES) { previewLimited = true; break; }
        const abs = path.join(dir, item.name);
        const rel = name + "/" + item.name;
        if (item.isDirectory()) pending.push({ root, dir: abs, name: rel });
        else if (item.isFile()) add(abs, rel, root);
      }
    } catch { unavailable++; remember(skipped, name); } finally {
      try { stream?.closeSync(); } catch { unavailable++; remember(skipped, name); }
    }
  }
  const notice = [
    unavailable ? `Skipped ${unavailable} unavailable or unreadable ${unavailable === 1 ? "item" : "items"}${details(skipped)}. Check the path and permissions.` : "",
    linkedOnly ? `Linked ${linkedOnly} empty or oversized ${linkedOnly === 1 ? "file" : "files"} by path only${details(pathsOnly)}.` : "",
    selectionFull ? `The selection exceeds ${MAX_IMAGES} items. Attach the remaining files separately.` : "",
    previewLimited && !selectionFull ? "Folder preview limited. The folders are still linked. Add specific files to include them directly." : "",
  ].filter(Boolean).join(" ");
  return { files, notice };
}

export function listDropFiles(roots: unknown): ListedDropFile[] {
  return listDropBatch(roots).files;
}

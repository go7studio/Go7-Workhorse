import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { imageSrc } from "../lib/images";
import type { ChatImage } from "../lib/types";
import { isMediaNote, MediaFocus } from "./MediaFocus";

type OpenPhoto = (image: ChatImage, src: string) => void;

const PhotoEditContext = createContext<OpenPhoto>(() => undefined);

export function usePhotoEdit(): OpenPhoto {
  return useContext(PhotoEditContext);
}

function mimeFor(name: string): string {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (ext === "png") return "image/png";
  if (ext === "gif") return "image/gif";
  if (ext === "webp") return "image/webp";
  if (ext === "bmp") return "image/bmp";
  return "image/jpeg";
}

/** A local picture the desk can open in the photo editor. Video stays on the player. */
export function photoFromPath(filePath: string): { image: ChatImage; src: string } | null {
  const name = filePath.split(/[\\/]/).pop()?.trim() || "";
  if (!/\.(png|jpe?g|gif|webp|bmp)$/i.test(name)) return null;
  const image: ChatImage = {
    id: `photo_${name}`,
    name,
    mimeType: mimeFor(name),
    data: "",
    kind: "image",
    sourcePath: filePath,
  };
  const src = imageSrc(image);
  return src ? { image, src } : null;
}

export function chatPhoto(href: string, alt: string, src: string): ChatImage {
  const name = alt.trim() || href.split(/[\\/]/).filter(Boolean).pop() || "photo";
  const local = /^[a-zA-Z]:[\\/]/.test(href) || href.startsWith("\\\\") || href.startsWith("/");
  return {
    id: `md_${name}`,
    name,
    mimeType: mimeFor(name),
    data: src.startsWith("data:") ? (src.split(",")[1] ?? "") : "",
    kind: "image",
    ...(local ? { sourcePath: href } : {}),
  };
}

function clipMime(name: string): string {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (ext === "webm") return "video/webm";
  if (ext === "mov") return "video/quicktime";
  if (ext === "m4v") return "video/x-m4v";
  if (ext === "mkv") return "video/x-matroska";
  return "video/mp4";
}

/** A posted clip as the tile and editor in MediaFocus read it. */
export function chatClip(href: string, alt: string): ChatImage {
  const file = href.split(/[\\/]/).filter(Boolean).pop() || "clip";
  const name = alt.trim() || file;
  const local = /^[a-zA-Z]:[\\/]/.test(href) || href.startsWith("\\\\") || href.startsWith("/");
  return {
    id: `md_${name}`,
    name,
    mimeType: clipMime(file),
    data: "",
    kind: "video",
    ...(local ? { sourcePath: href } : {}),
  };
}

/** Put a note in the composer beside its video. A newer note on the same video replaces the older one. */
export function parkMediaNote(current: ChatImage[], note: ChatImage): ChatImage[] {
  const path = (note.mediaPath ?? note.sourcePath)?.trim();
  if (!path || !isMediaNote(note) || !/\.(mp4|webm|mov|m4v|mkv)$/i.test(path)) return [...current, note];
  const kept = current.filter((item) => !(isMediaNote(item) && (item.mediaPath ?? item.sourcePath)?.trim() === path));
  const parked = kept.some((item) => item.kind === "video" && item.sourcePath?.trim() === path);
  return parked ? [...kept, note] : [...kept, { ...chatClip(path, ""), id: `clip_${note.id}` }, note];
}

export function sendMediaNote(_text: string, frame?: ChatImage) {
  if (!frame) return;
  window.dispatchEvent(new CustomEvent("workhorse-media-note", { detail: frame }));
}

export function PhotoEditProvider({ children }: { children: ReactNode }) {
  const [edit, setEdit] = useState<{ image: ChatImage; src: string } | null>(null);
  const openPhoto: OpenPhoto = (image, src) => {
    if (!src) return;
    setEdit({ image, src });
  };
  useEffect(() => {
    return window.workhorse?.onMediaOpen?.((filePath) => {
      const photo = photoFromPath(filePath);
      const clip = photo ? null : chatClip(filePath, "");
      const next = photo ?? (clip?.sourcePath ? { image: clip, src: imageSrc(clip) } : null);
      if (next) setEdit(next);
    });
  }, []);
  return (
    <PhotoEditContext.Provider value={openPhoto}>
      {children}
      {edit ? (
        <MediaFocus
          image={edit.image}
          src={edit.src}
          hideTile
          initialOpen
          onClose={() => setEdit(null)}
          onDrop={sendMediaNote}
        />
      ) : null}
    </PhotoEditContext.Provider>
  );
}

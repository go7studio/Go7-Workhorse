import { looksLikeVideoHref } from "./markdown";

const PANE_IMAGE = /\.(gif|png|jpe?g|webp|bmp)(\?|#|$)/i;

/** A local path chip the browser pane can show. Web addresses stay links. */
export function paneMediaKind(value: string): "video" | "image" | null {
  const text = value.trim().replace(/^file:\/\//i, "").replace(/^[`'"]+|[`'"]+$/g, "");
  if (!text || /^(?:https?|mailto):/i.test(text)) return null;
  if (looksLikeVideoHref(text)) return "video";
  if (PANE_IMAGE.test(text)) return "image";
  return null;
}

export function looksLikePaneMedia(value: string): boolean {
  return paneMediaKind(value) != null;
}

export function paneMediaTitle(value: string): string {
  const text = value.trim().replace(/^file:\/\//i, "").replace(/^[`'"]+|[`'"]+$/g, "");
  return text.split(/[\\/]/).filter(Boolean).pop() || text;
}

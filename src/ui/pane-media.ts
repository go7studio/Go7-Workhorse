import { useSyncExternalStore } from "react";
import type { MediaDisplayContext } from "../lib/media-display";
import { looksLikePaneMedia, paneMediaKind, paneMediaTitle } from "../lib/pane-media";
import { openBrowserPage } from "./pane-browser";

export type OpenPaneMedia = {
  path: string;
  title: string;
  kind: "video" | "image";
  cwd?: string;
  vendorSessionId?: string;
};

let current: OpenPaneMedia | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function readPaneMedia(): OpenPaneMedia | null {
  return current;
}

/** Open a local picture or clip in the chat's browser pane. Same path the chip uses. */
export function openPaneMedia(raw: string, context: MediaDisplayContext = {}): OpenPaneMedia | null {
  const path = raw.trim();
  const kind = paneMediaKind(path);
  if (!kind || !looksLikePaneMedia(path)) return null;
  const title = paneMediaTitle(path);
  current = {
    path,
    title,
    kind,
    ...(context.cwd ? { cwd: context.cwd } : {}),
    ...(context.vendorSessionId ? { vendorSessionId: context.vendorSessionId } : {}),
  };
  emit();
  openBrowserPage({ id: "media", title });
  return current;
}

export function clearPaneMedia() {
  if (!current) return;
  current = null;
  emit();
}

export function usePaneMedia(): OpenPaneMedia | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    readPaneMedia,
    readPaneMedia,
  );
}

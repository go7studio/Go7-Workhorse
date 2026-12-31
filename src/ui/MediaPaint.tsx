import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createMediaPaintQueue, enqueueMediaPaint, resetMediaPaint } from "../lib/media-paint";

type MediaPaintApi = {
  enqueue: (allow: () => void) => () => void;
};

const MediaPaintContext = createContext<MediaPaintApi | null>(null);

export function MediaPaintProvider({ resetKey, children }: { resetKey: string; children: ReactNode }) {
  // Child effects can queue the first thumbnail before our effect runs.
  // Retire only the old queue, never the one children just subscribed to.
  const queue = useMemo(createMediaPaintQueue, [resetKey]);
  const api = useMemo<MediaPaintApi>(() => ({
    enqueue: allow => enqueueMediaPaint(queue, allow, requestAnimationFrame, cancelAnimationFrame),
  }), [queue]);
  useEffect(() => () => resetMediaPaint(queue, cancelAnimationFrame), [queue]);
  return <MediaPaintContext.Provider value={api}>{children}</MediaPaintContext.Provider>;
}

export function useMediaPaintReady(): boolean {
  const api = useContext(MediaPaintContext);
  const [ready, setReady] = useState(!api);
  useEffect(() => {
    if (!api || ready) return;
    return api.enqueue(() => setReady(true));
  }, [api, ready]);
  return ready;
}

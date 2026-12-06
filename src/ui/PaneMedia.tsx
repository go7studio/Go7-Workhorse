import { useEffect, useRef } from "react";
import { mdImageInitialSrc } from "../lib/media-display";
import { usePaneMedia } from "./pane-media";

/** The picture or clip the browser pane is showing. */
export function PaneMedia() {
  const media = usePaneMedia();
  const videoRef = useRef<HTMLVideoElement>(null);
  const src = media
    ? mdImageInitialSrc(media.path, { cwd: media.cwd, vendorSessionId: media.vendorSessionId })
    : "";
  useEffect(() => {
    const node = videoRef.current;
    if (!node || !src) return;
    void node.play().catch(() => undefined);
  }, [src]);
  if (!media || !src) return null;
  return (
    <section className="pane-media" aria-label={media.title}>
      <p className="pane-media-name">{media.title}</p>
      {media.kind === "video" ? (
        <video
          ref={videoRef}
          className="pane-media-player"
          src={src}
          controls
          autoPlay
          muted
          playsInline
          loop
          preload="auto"
        />
      ) : (
        <img className="pane-media-player" src={src} alt={media.title} />
      )}
    </section>
  );
}

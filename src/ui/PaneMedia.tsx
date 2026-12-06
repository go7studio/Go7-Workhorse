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
    if (!node || !src || media?.kind !== "video") return;
    void node.play().catch(() => undefined);
  }, [src, media?.kind]);
  if (!media || !src) return null;
  const video = media.kind === "video";
  return (
    <section className="pane-media" aria-label={media.title}>
      <div className="pane-media-stage">
        {video ? (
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
        <div className="pane-media-top">
          <span className="pane-media-kind">{video ? "Video" : "Image"}</span>
          <p className="pane-media-name">{media.title}</p>
        </div>
      </div>
    </section>
  );
}

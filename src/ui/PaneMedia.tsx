import { useEffect, useRef, useState, type MouseEvent } from "react";
import { mdImageInitialSrc } from "../lib/media-display";
import { zoomOriginPercent } from "./ImageZoom";
import { usePaneMedia } from "./pane-media";

/** The picture or clip the browser pane is showing. */
export function PaneMedia() {
  const media = usePaneMedia();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [scale, setScale] = useState(1);
  const [origin, setOrigin] = useState({ x: 50, y: 50 });
  const src = media
    ? mdImageInitialSrc(media.path, { cwd: media.cwd, vendorSessionId: media.vendorSessionId })
    : "";
  useEffect(() => {
    setScale(1);
    setOrigin({ x: 50, y: 50 });
  }, [src]);
  useEffect(() => {
    const node = videoRef.current;
    if (!node || !src || media?.kind !== "video") return;
    void node.play().catch(() => undefined);
  }, [src, media?.kind]);
  if (!media || !src) return null;
  const video = media.kind === "video";
  const zoomAt = (event: MouseEvent<HTMLImageElement>) => {
    event.stopPropagation();
    if (scale > 1) {
      setScale(1);
      return;
    }
    setOrigin(zoomOriginPercent(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY));
    setScale(2);
  };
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
          <img
            className={scale > 1 ? "pane-media-player is-zoomed" : "pane-media-player"}
            src={src}
            alt={media.title}
            style={{ transform: `scale(${scale})`, transformOrigin: `${origin.x}% ${origin.y}%` }}
            onClick={zoomAt}
          />
        )}
        <div className="pane-media-top">
          <span className="pane-media-kind">{video ? "Video" : "Image"}</span>
          <p className="pane-media-name">{media.title}</p>
        </div>
      </div>
    </section>
  );
}

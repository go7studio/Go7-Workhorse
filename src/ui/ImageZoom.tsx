import { useEffect, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";

type Box = { left: number; top: number; width: number; height: number };

/** Percent across the fitted picture. Scale from here and the clicked pixel stays. */
export function zoomOriginPercent(box: Box, cursorX: number, cursorY: number): { x: number; y: number } {
  const x = ((cursorX - box.left) / Math.max(1, box.width)) * 100;
  const y = ((cursorY - box.top) / Math.max(1, box.height)) * 100;
  return {
    x: Math.min(100, Math.max(0, x)),
    y: Math.min(100, Math.max(0, y)),
  };
}

function anchorFromClick(event: MouseEvent<HTMLImageElement>): { x: number; y: number } {
  return zoomOriginPercent(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);
}

export function ImageZoom({
  src,
  alt,
  className,
  decoding = "async",
  loading = "lazy",
  onError,
}: {
  src: string;
  alt: string;
  className?: string;
  decoding?: "async" | "auto" | "sync";
  loading?: "eager" | "lazy";
  onError?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [scale, setScale] = useState(1);
  const [origin, setOrigin] = useState({ x: 50, y: 50 });

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setScale((value) => Math.min(4, value + 0.5));
      }
      if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        setScale((value) => Math.max(1, value - 0.5));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const close = () => {
    setOpen(false);
    setScale(1);
    setOrigin({ x: 50, y: 50 });
  };

  const openAt = () => {
    setScale(1);
    setOrigin({ x: 50, y: 50 });
    setOpen(true);
  };

  const toggleZoom = (event: MouseEvent<HTMLImageElement>) => {
    event.stopPropagation();
    if (scale > 1) {
      setScale(1);
      return;
    }
    setOrigin(anchorFromClick(event));
    setScale(2);
  };

  return (
    <>
      <button className="image-zoom-open" type="button" aria-label={alt ? `Open ${alt}` : "Open image"} onClick={openAt}>
        <img className={className} src={src} alt={alt} decoding={decoding} loading={loading} onError={onError} />
      </button>
      {open ? (() => {
        const modal = (
          <div
            className="image-zoom"
            role="dialog"
            aria-modal="true"
            aria-label={alt || "Image"}
            onClick={close}
          >
            <button className="image-zoom-close" type="button" onClick={close} aria-label="Close image">
              Close
            </button>
            <img
              className={scale > 1 ? "zoomed" : ""}
              src={src}
              alt={alt}
              decoding={decoding}
              style={{ transform: `scale(${scale})`, transformOrigin: `${origin.x}% ${origin.y}%` }}
              onClick={toggleZoom}
            />
          </div>
        );
        return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
      })() : null}
    </>
  );
}

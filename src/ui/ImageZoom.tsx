import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";

type Box = { left: number; top: number; width: number; height: number };

/**
 * How far the zoom frame must scroll so the pixel under the cursor stays there.
 *
 * The fitted picture is centered. Growing it moves that pixel. A transform
 * origin then scales around the new place, so the zoom lands away from the
 * cursor. Scroll by the difference instead.
 */
export function zoomScrollDelta(input: {
  fitted: Box;
  zoomed: Box;
  cursorX: number;
  cursorY: number;
}): { left: number; top: number } {
  const rx = (input.cursorX - input.fitted.left) / Math.max(1, input.fitted.width);
  const ry = (input.cursorY - input.fitted.top) / Math.max(1, input.fitted.height);
  const pointX = input.zoomed.left + rx * input.zoomed.width;
  const pointY = input.zoomed.top + ry * input.zoomed.height;
  return { left: pointX - input.cursorX, top: pointY - input.cursorY };
}

type Anchor = { rx: number; ry: number; cursorX: number; cursorY: number };

function anchorFromClick(event: MouseEvent<HTMLImageElement>): Anchor {
  const box = event.currentTarget.getBoundingClientRect();
  const rx = Math.min(1, Math.max(0, (event.clientX - box.left) / Math.max(1, box.width)));
  const ry = Math.min(1, Math.max(0, (event.clientY - box.top) / Math.max(1, box.height)));
  return { rx, ry, cursorX: event.clientX, cursorY: event.clientY };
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
  const frameRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const fittedWidth = useRef(0);
  const [open, setOpen] = useState(false);
  const [scale, setScale] = useState(1);
  const [anchor, setAnchor] = useState<Anchor | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        zoomFromCenter((value) => Math.min(4, value + 0.5));
      }
      if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        zoomFromCenter((value) => Math.max(1, value - 0.5));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, scale]);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    const img = imgRef.current;
    if (!frame) return;
    if (scale <= 1 || !anchor || !img) {
      frame.scrollLeft = 0;
      frame.scrollTop = 0;
      return;
    }
    const box = img.getBoundingClientRect();
    const pointX = box.left + anchor.rx * box.width;
    const pointY = box.top + anchor.ry * box.height;
    frame.scrollLeft += pointX - anchor.cursorX;
    frame.scrollTop += pointY - anchor.cursorY;
  }, [scale, anchor]);

  const close = () => {
    setOpen(false);
    setScale(1);
    setAnchor(null);
    fittedWidth.current = 0;
  };

  const rememberFitted = () => {
    const img = imgRef.current;
    if (!img || fittedWidth.current > 0) return;
    fittedWidth.current = img.getBoundingClientRect().width;
  };

  const zoomFromCenter = (next: (value: number) => number) => {
    const img = imgRef.current;
    rememberFitted();
    if (img) {
      const box = img.getBoundingClientRect();
      setAnchor({
        rx: 0.5,
        ry: 0.5,
        cursorX: box.left + box.width / 2,
        cursorY: box.top + box.height / 2,
      });
    }
    setScale(next);
  };

  const openAt = () => {
    setScale(1);
    setAnchor(null);
    fittedWidth.current = 0;
    setOpen(true);
  };

  const toggleZoom = (event: MouseEvent<HTMLImageElement>) => {
    event.stopPropagation();
    if (scale > 1) {
      setScale(1);
      setAnchor(null);
      const frame = frameRef.current;
      if (frame) {
        frame.scrollLeft = 0;
        frame.scrollTop = 0;
      }
      return;
    }
    rememberFitted();
    setAnchor(anchorFromClick(event));
    setScale(2);
  };

  const zoomedWidth = scale > 1 && fittedWidth.current > 0 ? fittedWidth.current * scale : undefined;

  return (
    <>
      <button className="image-zoom-open" type="button" aria-label={alt ? `Open ${alt}` : "Open image"} onClick={openAt}>
        <img className={className} src={src} alt={alt} decoding={decoding} loading={loading} onError={onError} />
      </button>
      {open ? (() => {
        const modal = (
          <div
            ref={frameRef}
            className={scale > 1 ? "image-zoom is-zoomed" : "image-zoom"}
            role="dialog"
            aria-modal="true"
            aria-label={alt || "Image"}
            onClick={close}
          >
            <button className="image-zoom-close" type="button" onClick={close} aria-label="Close image">
              Close
            </button>
            <img
              ref={imgRef}
              className={scale > 1 ? "zoomed" : ""}
              src={src}
              alt={alt}
              decoding={decoding}
              style={zoomedWidth ? { width: zoomedWidth } : undefined}
              onClick={toggleZoom}
            />
          </div>
        );
        return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
      })() : null}
    </>
  );
}

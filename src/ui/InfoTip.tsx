import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const OPEN_EVENT = "workhorse-info-tip-open";

export function announceInfoTip(id: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: id }));
}

export function subscribeInfoTips(onOpen: (id: string) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onEvent = (event: Event) => onOpen(String((event as CustomEvent<string>).detail ?? ""));
  window.addEventListener(OPEN_EVENT, onEvent);
  return () => window.removeEventListener(OPEN_EVENT, onEvent);
}

export type InfoAnchor = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
};

/** The same card the `i` button opens, anchored to whatever is being explained. */
export function InfoPop({
  label,
  text,
  anchor,
  onPointerEnter,
  onPointerLeave,
}: {
  label: string;
  text: string;
  anchor: InfoAnchor | null;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}) {
  const popRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    if (!anchor || !text.trim()) return;
    const place = () => {
      const popBox = popRef.current?.getBoundingClientRect();
      setCoords(
        placeInfoPop({
          anchor,
          pop: { width: popBox?.width || 256, height: popBox?.height || 72 },
          viewport: { width: window.innerWidth, height: window.innerHeight },
        }),
      );
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor, text]);

  if (!anchor || !text.trim()) return null;
  const popover = (
    <div
      ref={popRef}
      role="tooltip"
      aria-label={label}
      className="info-tip-pop"
      style={coords ? { top: coords.top, left: coords.left } : { top: 0, left: 0 }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <p>{text}</p>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(popover, document.body) : popover;
}

export function placeInfoPop(input: {
  anchor: { left: number; top: number; right: number; bottom: number; width: number; height: number };
  pop: { width: number; height: number };
  viewport: { width: number; height: number };
  gap?: number;
  margin?: number;
}): { top: number; left: number } {
  const gap = input.gap ?? 6;
  const margin = input.margin ?? 12;
  const maxLeft = Math.max(margin, input.viewport.width - input.pop.width - margin);
  const centeredLeft = input.anchor.left + input.anchor.width / 2 - input.pop.width / 2;
  const left = Math.round(Math.min(maxLeft, Math.max(margin, centeredLeft)));

  const fitsAbove = input.anchor.top - gap - input.pop.height >= margin;
  const fitsBelow = input.anchor.bottom + gap + input.pop.height <= input.viewport.height - margin;
  const rawTop = fitsBelow || !fitsAbove ? input.anchor.bottom + gap : input.anchor.top - gap - input.pop.height;
  const maxTop = Math.max(margin, input.viewport.height - input.pop.height - margin);
  const top = Math.round(Math.min(maxTop, Math.max(margin, rawTop)));
  return { top, left };
}

/**
 * Quiet circular `i` button that opens an anchored "What is this?" explanation
 * only when asked, keeping forms scannable instead of printing walls of copy.
 */
export function InfoTip({
  label,
  title = "What is this?",
  text,
}: {
  label: string;
  title?: string;
  text: string;
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const [keepSetupOpen, setKeepSetupOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const tipId = useId();

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const btn = btnRef.current;
      if (!btn) return;
      setKeepSetupOpen(Boolean(btn.closest("[data-session-setup]")));
      const anchor = btn.getBoundingClientRect();
      const popBox = popRef.current?.getBoundingClientRect();
      setCoords(
        placeInfoPop({
          anchor,
          pop: { width: popBox?.width || 256, height: popBox?.height || 84 },
          viewport: { width: window.innerWidth, height: window.innerHeight },
        }),
      );
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, text]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && (btnRef.current?.contains(target) || popRef.current?.contains(target))) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
      btnRef.current?.focus();
    };
    const onOtherOpen = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== tipId) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener(OPEN_EVENT, onOtherOpen);
    return () => {
      document.removeEventListener("mousedown", onPointer, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener(OPEN_EVENT, onOtherOpen);
    };
  }, [open, tipId]);

  if (!text.trim()) return null;

  const popover = open ? (
    <div
      id={tipId}
      ref={popRef}
      role="dialog"
      aria-label={label}
      data-session-setup={keepSetupOpen ? "" : undefined}
      className="info-tip-pop"
      style={coords ? { top: coords.top, left: coords.left } : { top: 0, left: 0 }}
      onClick={(event) => event.stopPropagation()}
    >
      <p>{text}</p>
    </div>
  ) : null;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`info-tip-btn${open ? " on" : ""}`}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? tipId : undefined}
        title={title}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((was) => {
            const next = !was;
            if (next) announceInfoTip(tipId);
            return next;
          });
        }}
      >
        i
      </button>
      {popover ? (typeof document !== "undefined" ? createPortal(popover, document.body) : popover) : null}
    </>
  );
}

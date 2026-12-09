import { useEffect, useRef, useState } from "react";
import type { ProviderId } from "../lib/types";

export const FUEL_TWEEN_MS = 980;
export const FUEL_TARGET_EPS = 0.005;

/** Missing leftover stays `…`. Known-missing is Unknown, not an endless load. */
export function leftoverUnknownMark(known: boolean): { label: "…"; unknown: boolean; title: "Unknown" | "Loading leftover" } {
  return known
    ? { label: "…", unknown: true, title: "Unknown" }
    : { label: "…", unknown: false, title: "Loading leftover" };
}

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

/** Skip a second 0→value intro when a refresh restates the same leftover. */
export function sameFuelTarget(left: number | undefined, right: number | undefined): boolean {
  if (left === undefined || right === undefined) return left === right;
  return Math.abs(left - right) < FUEL_TARGET_EPS;
}

function useTween(target: number | undefined, delay = 0): number {
  const [shown, setShown] = useState(0);
  const shownRef = useRef(0);
  const lastTarget = useRef<number | undefined>(undefined);
  const introDone = useRef(false);
  const delayRef = useRef(delay);
  delayRef.current = delay;
  useEffect(() => {
    if (target === undefined) return;
    if (sameFuelTarget(lastTarget.current, target) && introDone.current) {
      shownRef.current = target;
      setShown(target);
      return;
    }
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      lastTarget.current = target;
      introDone.current = true;
      shownRef.current = target;
      setShown(target);
      return;
    }
    const from = shownRef.current;
    lastTarget.current = target;
    const wait = introDone.current ? 0 : delayRef.current;
    let frame = 0;
    const startAt = performance.now() + wait;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - startAt) / FUEL_TWEEN_MS));
      const next = from + (target - from) * easeOutCubic(t);
      shownRef.current = next;
      setShown(next);
      if (t < 1) frame = window.requestAnimationFrame(tick);
      else introDone.current = true;
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}

export function FuelRing({
  value,
  size,
  tone,
  label,
  color,
  delay = 0,
  over = 0,
  unknown = false,
  title,
  stroke: strokeProp,
}: {
  value?: number;
  size: number;
  tone: ProviderId;
  label: string;
  color?: string;
  delay?: number;
  over?: number;
  unknown?: boolean;
  title?: string;
  /** Ring thickness. Omit it and a 104px ring stays 8px, a 140px ring stays 10px. */
  stroke?: number;
}) {
  const stroke = strokeProp ?? (size >= 140 ? 10 : 8);
  // The glow is a round shadow. The svg box has to be bigger than the ring
  // or the shadow is clipped into a square.
  const glowPad = 22;
  const canvas = size + glowPad * 2;
  const radius = size / 2 - stroke;
  const length = 2 * Math.PI * radius;
  const leftover = value === undefined ? undefined : Math.max(0, Math.min(1, value));
  const overflow = Math.max(0, Math.min(1, over));
  const shown = useTween(leftover, delay);
  const overShown = useTween(value === undefined ? undefined : overflow, delay);
  const overDraw = Math.min(overShown, Math.max(0, 1 - shown));
  const percentLabel = /^(\d+)\s*%(.*)$/.exec(label);
  const hint = title ?? (unknown ? "Unknown" : undefined);
  const loading = value === undefined && !unknown;
  return (
    <div
      className={`fuel-ring ${tone}${overflow > 0 ? " has-over" : ""}${unknown ? " unknown" : ""}`}
      title={hint}
      aria-label={unknown ? "Unknown" : hint}
      aria-busy={loading || undefined}
      style={{
        width: size,
        height: size,
        animationDelay: `${delay}ms`,
        ...(color ? { ["--fuel" as string]: color } : {}),
      }}
    >
      <svg
        viewBox={`${-glowPad} ${-glowPad} ${canvas} ${canvas}`}
        aria-hidden="true"
        style={{ width: canvas, height: canvas, left: -glowPad, top: -glowPad, right: "auto", bottom: "auto", overflow: "visible" }}
      >
        <circle className="fuel-track" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} />
        {shown > 0 && (
          <circle
            className="fuel-fill"
            cx={size / 2}
            cy={size / 2}
            r={radius}
            strokeWidth={stroke}
            strokeDasharray={shown >= 0.995 ? undefined : `${shown * length} ${length}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
        {overDraw > 0 && (
          <circle
            className="fuel-over"
            cx={size / 2}
            cy={size / 2}
            r={radius}
            strokeWidth={stroke}
            strokeDasharray={`${overDraw * length} ${length}`}
            strokeDashoffset={-shown * length}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
      </svg>
      <strong>{percentLabel ? `${Math.round(shown * 100)}%${percentLabel[2]}` : label}</strong>
    </div>
  );
}

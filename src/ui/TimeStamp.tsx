import { useSyncExternalStore } from "react";
import { formatLastTalked, formatLastTalkedFull } from "../lib/chats";

const minuteListeners = new Set<() => void>();
let minuteTick = 0;
let minuteTimer: number | undefined;

function subscribeMinuteClock(listener: () => void): () => void {
  minuteListeners.add(listener);
  if (minuteTimer === undefined && typeof window !== "undefined") {
    minuteTimer = window.setInterval(() => {
      minuteTick += 1;
      for (const notify of minuteListeners) notify();
    }, 60_000);
  }
  return () => {
    minuteListeners.delete(listener);
    if (minuteListeners.size === 0 && minuteTimer !== undefined && typeof window !== "undefined") {
      window.clearInterval(minuteTimer);
      minuteTimer = undefined;
    }
  };
}

function readMinuteTick(): number {
  return minuteTick;
}

export function TimeStamp({
  at,
  className = "turn-stamp",
}: {
  at?: number;
  className?: string;
}) {
  useSyncExternalStore(subscribeMinuteClock, readMinuteTick, readMinuteTick);
  const visible = typeof at === "number" && at > 0;
  if (!visible) return null;
  const label = formatLastTalked(at);
  if (!label) return null;
  return (
    <time className={className} dateTime={new Date(at).toISOString()} title={formatLastTalkedFull(at)}>
      {label}
    </time>
  );
}

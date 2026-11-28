import { useEffect, useState } from "react";
import { formatLastTalked, formatLastTalkedFull } from "../lib/chats";

export function TimeStamp({
  at,
  className = "turn-stamp",
}: {
  at?: number;
  className?: string;
}) {
  const [, setTick] = useState(0);
  const visible = typeof at === "number" && at > 0;
  useEffect(() => {
    if (!visible) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 60_000);
    return () => window.clearInterval(id);
  }, [visible]);
  if (!visible) return null;
  const label = formatLastTalked(at);
  if (!label) return null;
  return (
    <time className={className} dateTime={new Date(at).toISOString()} title={formatLastTalkedFull(at)}>
      {label}
    </time>
  );
}

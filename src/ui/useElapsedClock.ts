import { useEffect, useState } from "react";
import { whileDeskVisible } from "../lib/desk-visibility";

/** Cosmetic elapsed time only. Vendor events and deadlines must keep running. */
export function useElapsedClock(active: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    return whileDeskVisible(document, () => {
      setNow(Date.now());
      const id = window.setInterval(() => setNow(Date.now()), 1000);
      return () => window.clearInterval(id);
    });
  }, [active]);
  return now;
}

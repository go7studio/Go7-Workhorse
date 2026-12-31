// Chromium can say "visible" after a capture even when Windows still reports
// a minimized window. Only decorative work should use this signal.
export function whileDeskVisible(
  page: Pick<Document, "hidden" | "addEventListener" | "removeEventListener"> & {
    documentElement: Pick<Element, "hasAttribute">;
  },
  start: () => () => void,
) {
  let stop: (() => void) | undefined;
  const sync = () => {
    if (page.hidden || page.documentElement.hasAttribute("data-desk-hidden")) {
      stop?.();
      stop = undefined;
    } else {
      stop ??= start();
    }
  };
  page.addEventListener("desk-visibility", sync);
  page.addEventListener("visibilitychange", sync);
  sync();
  return () => {
    page.removeEventListener("desk-visibility", sync);
    page.removeEventListener("visibilitychange", sync);
    stop?.();
    stop = undefined;
  };
}

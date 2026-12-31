import { flushSync } from "react-dom";
import { isEditableKeyTarget } from "./Composer";
import { browserDebugSnap, closeBrowserPage, isBrowserStart, openNewBrowserTab, selectBrowserPage } from "./pane-browser";

/** Dev bridge only. Exercise the same tab actions as the rail and inspect the committed DOM.
 * No arbitrary selectors, input dispatch, chat text, paths or web navigation. */
export function tabProbe(message: string, session: string | null | undefined, covered: boolean) {
  const before = browserDebugSnap();
  const busy = covered || before.workshop || before.pages.some((id) => !isBrowserStart(id));
  if (busy) return { ok: false, reason: "Close settings, sheets and other panes first." };
  const started = performance.now();
  const [action, target, ...extra] = message.split(" ");
  if (action === "open" && !target && before.pages.length < 32) {
    flushSync(() => openNewBrowserTab());
  } else if ((action === "select" || action === "close") && before.pages.includes(target) && !extra.length) {
    flushSync(() => action === "select" ? selectBrowserPage(target) : closeBrowserPage(target));
  } else if (message !== "read") {
    return { ok: false, reason: "Unknown tab action or missing start page." };
  }
  const snap = browserDebugSnap();
  const tabs = [...document.querySelectorAll('.pane-tabs button[role="tab"]')];
  const selected = tabs.flatMap((tab, index) => tab.getAttribute("aria-selected") === "true" ? [index] : []);
  const header = document.querySelector('.session-header button[title$="the browser"]');
  const active = document.querySelector(".pane-tabs .is-active");
  const viewport = active?.parentElement?.getBoundingClientRect();
  const rect = active?.getBoundingClientRect();
  const address = document.querySelector(".browser-start input[aria-label=Address]");
  return {
    ok: true, session, ...snap, rendered: tabs.length, selected,
    visibility: document.visibilityState, focused: document.hasFocus(),
    headerPressed: header?.getAttribute("aria-pressed") === "true",
    protectedKeys: tabs.every(tab => isEditableKeyTarget(tab)),
    activeVisible: Boolean(rect && viewport && rect.left >= viewport.left - 1 && rect.right <= viewport.right + 1),
    activeWidth: rect?.width ?? 0,
    viewportWidth: viewport?.width ?? 0,
    closeControls: document.querySelectorAll(".pane-tabs .pane-tab-close:enabled").length,
    addControls: document.querySelectorAll(".pane-tab-add:enabled").length,
    addressVisible: Boolean(address?.getClientRects().length),
    commitMs: performance.now() - started,
    nodes: document.getElementsByTagName("*").length,
  };
}

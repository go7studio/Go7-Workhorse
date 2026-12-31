import { useSyncExternalStore } from "react";
import { clearPanePage } from "../lib/browser-access";

/** One open page in the chat's right-hand pane. Workshop is a built-in tab; these are the rest. */
export type BrowserPage = { id: string; title: string };

type Snap = {
  pages: BrowserPage[];
  activeId: string;
  /** The live Workshop cards are a tab. Closing that tab hides them until opened again. */
  workshop: boolean;
  /** The rail is on screen and can show these pages. */
  host: boolean;
  slot: HTMLElement | null;
  /** Bumped when Workshop should open expanded, so a collapsed strip comes back as the tab. */
  expandTick: number;
};

let snap: Snap = { pages: [], activeId: "start", workshop: false, host: false, slot: null, expandTick: 0 };
const listeners = new Set<() => void>();
const closeListeners = new Set<(id: string) => void>();
const addListeners = new Set<(kind: BrowserAdd) => void>();

export type BrowserAdd = "review" | "terminal" | "preview" | "blender" | "workshop" | "visualize";

export function isBrowserStart(id: string): boolean {
  return id === "start" || id.startsWith("start:");
}

export function isBrowserWeb(id: string): boolean {
  return id === "web" || id.startsWith("web:");
}

let startSerial = 0;

/** Another New tab. The first one keeps the id "start"; later ones are start:1, start:2, … */
export function openNewBrowserTab() {
  const id = snap.pages.some((page) => isBrowserStart(page.id)) ? `start:${++startSerial}` : "start";
  openBrowserPage({ id, title: "New tab" });
}

function notifyClose(id: string) {
  // The web view unmounts when another tab is selected. Its snapshot lives longer.
  if (isBrowserWeb(id) && !snap.pages.some((page) => isBrowserWeb(page.id))) clearPanePage();
  for (const listener of closeListeners) listener(id);
}

function emit() {
  for (const listener of listeners) listener();
}

function replace(next: Snap) {
  snap = next;
  emit();
}

export function openBrowserPage(page: BrowserPage, focus = true) {
  const pages = snap.pages.some((item) => item.id === page.id)
    ? snap.pages.map((item) => (item.id === page.id ? page : item))
    : [...snap.pages, page];
  replace({ ...snap, pages, activeId: focus ? page.id : snap.activeId });
}

export function closeBrowserPages(prefix: string) {
  const ids = snap.pages.filter((page) => page.id.startsWith(prefix)).map((page) => page.id);
  if (ids.length === 0) return;
  const pages = snap.pages.filter((page) => !page.id.startsWith(prefix));
  const activeId = ids.includes(snap.activeId)
    ? (snap.workshop ? "workshop" : pages[0]?.id ?? "start")
    : snap.activeId;
  replace({ ...snap, pages, activeId });
  for (const id of ids) {
    notifyClose(id);
  }
}

/** The middle mouse button. A desktop browser closes the tab under it. */
export function middleButtonClosesTab(button: number): boolean {
  return button === 1;
}

export function closeBrowserPage(id: string) {
  if (id === "workshop") {
    const activeId = snap.activeId === "workshop" ? snap.pages[0]?.id ?? "workshop" : snap.activeId;
    replace({ ...snap, workshop: false, activeId });
    return;
  }
  if (!snap.pages.some((item) => item.id === id)) return;
  const index = snap.pages.findIndex((item) => item.id === id);
  const pages = snap.pages.filter((item) => item.id !== id);
  const neighbor = pages[index] ?? pages[index - 1];
  const activeId = snap.activeId === id
    ? neighbor?.id ?? (snap.workshop ? "workshop" : pages[0]?.id ?? "start")
    : snap.activeId;
  replace({ ...snap, pages, activeId });
  notifyClose(id);
}

export function closeBrowser() {
  const ids = snap.pages.map((page) => page.id);
  if (ids.length === 0 && !snap.workshop) return;
  replace({ ...snap, pages: [], workshop: false, activeId: "start" });
  for (const id of ids) {
    notifyClose(id);
  }
}

/** Header light: pages or Workshop are on screen. */
export function browserHeaderPressed(): boolean {
  return snap.pages.length > 0 || snap.workshop;
}

/** Lit header control. Same class the session header applies while the pane is open. */
export function browserHeaderClass(open: boolean): string {
  return `tiny${open ? " active-kind" : ""}`;
}

/**
 * Header Browser control.
 * The first call opens the New tab pane. The next call clears pages and Workshop.
 */
export function pressHeaderBrowser(): boolean {
  if (browserHeaderPressed()) {
    closeBrowser();
    return false;
  }
  openBrowserPage({ id: "start", title: "New tab" });
  return true;
}

export function selectBrowserPage(id: string) {
  if (id === "workshop") {
    replace({ ...snap, workshop: true, activeId: "workshop", expandTick: snap.expandTick + 1 });
    return;
  }
  replace({ ...snap, activeId: id });
}

export function setBrowserHost(host: boolean) {
  if (snap.host === host) return;
  replace({ ...snap, host });
}

export function setBrowserSlot(slot: HTMLElement | null) {
  if (snap.slot === slot) return;
  replace({ ...snap, slot });
}

const widthListeners = new Set<(width: number) => void>();
let requestedWidth: number | null = null;

/** Open the browser pane and set its width. A rail that is not mounted yet applies it on mount. */
export function requestBrowserWidth(width: number) {
  openBrowserPage({ id: "start", title: "New tab" });
  if (widthListeners.size === 0) {
    requestedWidth = width;
    return;
  }
  requestedWidth = null;
  for (const listener of widthListeners) listener(width);
}

export function subscribeBrowserWidth(listener: (width: number) => void) {
  widthListeners.add(listener);
  if (requestedWidth != null) {
    const width = requestedWidth;
    requestedWidth = null;
    listener(width);
  }
  return () => {
    widthListeners.delete(listener);
  };
}

export function requestBrowserAdd(kind: BrowserAdd) {
  for (const listener of addListeners) listener(kind);
}

/** What the bridge just opened, so a desk check can see the pane without a click. */
export function browserDebugSnap() {
  return {
    pages: snap.pages.map((page) => page.id),
    activeId: snap.activeId,
    host: snap.host,
    workshop: snap.workshop,
    listeners: addListeners.size,
  };
}

export function subscribeBrowserAdd(listener: (kind: BrowserAdd) => void) {
  addListeners.add(listener);
  return () => {
    addListeners.delete(listener);
  };
}

export function subscribeBrowserClose(listener: (id: string) => void) {
  closeListeners.add(listener);
  return () => {
    closeListeners.delete(listener);
  };
}

function getSnap() {
  return snap;
}

export function useBrowserSnap() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnap,
    getSnap,
  );
}

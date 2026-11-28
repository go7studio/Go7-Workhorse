import { useSyncExternalStore } from "react";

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

export type BrowserAdd = "review" | "terminal" | "preview" | "blender" | "workshop";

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
  const activeId = ids.includes(snap.activeId) ? "workshop" : snap.activeId;
  replace({ ...snap, pages, activeId });
  for (const id of ids) {
    for (const listener of closeListeners) listener(id);
  }
}

export function closeBrowserPage(id: string) {
  if (id === "workshop") {
    const activeId = snap.activeId === "workshop" ? snap.pages[0]?.id ?? "workshop" : snap.activeId;
    replace({ ...snap, workshop: false, activeId });
    return;
  }
  if (!snap.pages.some((item) => item.id === id)) return;
  const pages = snap.pages.filter((item) => item.id !== id);
  const activeId = snap.activeId === id ? "workshop" : snap.activeId;
  replace({ ...snap, pages, activeId });
  for (const listener of closeListeners) listener(id);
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

export function requestBrowserAdd(kind: BrowserAdd) {
  for (const listener of addListeners) listener(kind);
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

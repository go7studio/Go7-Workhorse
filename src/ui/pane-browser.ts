import { useSyncExternalStore } from "react";
import { clearPanePage } from "../lib/browser-access";

/** One open page in the chat's right-hand pane. Workshop is a built-in tab; these are the rest. */
export type BrowserPage = { id: string; title: string };

type Snap = {
  owner?: string;
  pages: BrowserPage[];
  activeId: string;
  workshop: boolean;
  hidden: boolean;
  menu: boolean;
  undoTitle?: string;
  /** The rail can host pages, including a terminal retained behind a hidden pane. */
  host: boolean;
  slot: HTMLElement | null;
  /** Bumped when Workshop should open expanded, so a collapsed strip comes back as the tab. */
  expandTick: number;
};

let snap: Snap = { pages: [], activeId: "start", workshop: false, hidden: false, menu: false, host: false, slot: null, expandTick: 0 };
const listeners = new Set<() => void>();
const closeListeners = new Set<(id: string, all: boolean) => void>();
const sessionListeners = new Set<() => void>();
const addListeners = new Set<(kind: BrowserAdd) => void>();

export type BrowserAdd = "review" | "terminal" | "preview" | "blender" | "workshop" | "visualize";

export function isBrowserStart(id: string): boolean {
  return id === "start" || id.startsWith("start:");
}

export function isBrowserWeb(id: string): boolean {
  return id === "web" || id.startsWith("web:");
}

// Keep draft addresses local to this renderer. Typing never publishes a store update.
const addresses = new Map<string, string>();
type Undo = { page: BrowserPage; index: number; address: string };
let undo: Undo | null = null;
let startSerial = 0;

export function readStartAddress(id: string) {
  return addresses.get(id) ?? "";
}

export function writeStartAddress(id: string, value: string) {
  if (!isBrowserStart(id) || !snap.pages.some(page => page.id === id)) return;
  if (value) addresses.set(id, value);
  else addresses.delete(id);
}

export function openNewBrowserTab() {
  // Keep numbers stable across holes. Reserve the last closed tab's name for Undo.
  if (!snap.pages.some(page => isBrowserStart(page.id))) startSerial = 0;
  let id: string;
  do {
    id = startSerial === 0 ? "start" : `start:${startSerial}`;
    startSerial++;
  } while (id === undo?.page.id || snap.pages.some(page => page.id === id));
  openBrowserPage({ id, title: startSerial === 1 ? "New tab" : `New tab ${startSerial}` });
}

function notifyClose(id: string, all = false) {
  if (isBrowserWeb(id) && !snap.pages.some(page => isBrowserWeb(page.id))) clearPanePage();
  for (const listener of closeListeners) listener(id, all);
}

function replace(next: Snap) {
  snap = next;
  const projected = sessionState();
  const changed = (Object.keys(projected) as (keyof typeof projected)[]).some(key => session[key] !== projected[key]);
  if (changed) session = projected;
  for (const listener of listeners) listener();
  if (changed) for (const listener of sessionListeners) listener();
}

/** Review may open hundreds of files. Publish the collection once, retaining unchanged rows. */
export function openBrowserPages(incoming: BrowserPage[], focus: boolean) {
  if (!incoming.length) return;
  const byId = new Map(snap.pages.map(page => [page.id, page]));
  let changed = false;
  for (const page of incoming) {
    if (byId.get(page.id)?.title === page.title) continue;
    byId.set(page.id, page);
    changed = true;
  }
  const activeId = focus || (!snap.workshop && !snap.pages.length) ? incoming[0].id : snap.activeId;
  if (!changed && activeId === snap.activeId && !(focus && (snap.hidden || snap.menu))) return;
  replace({ ...snap, pages: changed ? [...byId.values()] : snap.pages, activeId,
    hidden: !focus && snap.hidden, menu: !focus && snap.menu });
}

export function openBrowserPage(page: BrowserPage, focus = true) {
  const index = snap.pages.findIndex(item => item.id === page.id);
  if (index >= 0 && snap.pages[index].title === page.title) {
    if (focus) selectBrowserPage(page.id);
    return;
  }
  const pages = snap.pages.slice();
  pages[index === -1 ? pages.length : index] = page;
  const activeId = focus || (!snap.workshop && !snap.pages.length) ? page.id : snap.activeId;
  replace({ ...snap, pages, activeId, hidden: !focus && snap.hidden, menu: !focus && snap.menu });
}

export function closeBrowserPages(prefix: string) {
  const ids = snap.pages.filter(page => page.id.startsWith(prefix)).map(page => page.id);
  const forget = undo?.page.id.startsWith(prefix);
  if (!ids.length && !forget) return;
  if (forget) undo = null;
  const pages = snap.pages.filter(page => !page.id.startsWith(prefix));
  const activeId = ids.includes(snap.activeId)
    ? (snap.workshop ? "workshop" : pages[0]?.id ?? "start")
    : snap.activeId;
  for (const id of ids) addresses.delete(id);
  replace({ ...snap, pages, activeId, hidden: snap.hidden && (snap.workshop || pages.length > 0),
    menu: false, undoTitle: undo?.page.title });
  for (const id of ids) notifyClose(id);
}

/** Arrow navigation wraps within its own strip or overflow list. */
export function browserNavigationIndex(key: string, index: number, count: number, vertical = false) {
  if (!count || index < 0 || index >= count) return -1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === (vertical ? "ArrowDown" : "ArrowRight")) return (index + 1) % count;
  if (key === (vertical ? "ArrowUp" : "ArrowLeft")) return (index + count - 1) % count;
  return -1;
}

/** The middle mouse button. A desktop browser closes the tab under it. */
export function middleButtonClosesTab(button: number): boolean {
  return button === 1;
}

export function closeBrowserPage(id: string) {
  if (id === "workshop") {
    if (!snap.workshop) return;
    const activeId = snap.activeId === "workshop" ? snap.pages[0]?.id ?? "start" : snap.activeId;
    replace({ ...snap, workshop: false, activeId, menu: false, hidden: snap.hidden && snap.pages.length > 0 });
    return;
  }
  const index = snap.pages.findIndex(item => item.id === id);
  if (index < 0) return;
  const pages = snap.pages.slice();
  const [page] = pages.splice(index, 1);
  if (isBrowserStart(id)) undo = { page, index, address: readStartAddress(id) };
  addresses.delete(id);
  const neighbor = pages[index] ?? pages[index - 1];
  const activeId = snap.activeId === id ? neighbor?.id ?? (snap.workshop ? "workshop" : "start") : snap.activeId;
  replace({ ...snap, pages, activeId, menu: false, undoTitle: undo?.page.title,
    hidden: snap.hidden && (snap.workshop || pages.length > 0) });
  notifyClose(id);
}

/** Only a blank page and its address draft. Never replay a command, shell or network request. */
export function undoBrowserClose() {
  if (!undo || snap.pages.some(page => page.id === undo?.page.id)) return false;
  const { page, index, address } = undo;
  undo = null;
  const pages = snap.pages.slice();
  pages.splice(index, 0, page);
  if (address) addresses.set(page.id, address);
  replace({ ...snap, pages, activeId: page.id, hidden: false, menu: false, undoTitle: undefined });
  return true;
}

export function closeBrowser() {
  const ids = snap.pages.map(page => page.id);
  if (!ids.length && !snap.workshop && !undo) return;
  addresses.clear();
  undo = null;
  replace({ ...snap, pages: [], workshop: false, activeId: "start", hidden: false, menu: false, undoTitle: undefined });
  for (const id of ids) notifyClose(id, true);
}

// A chat switch releases heavy pages. Keep a small renderer-only list of
// inert tabs so returning to a draft never navigates or starts a process.
type StoredTabs = Pick<Snap, "pages" | "hidden" | "activeId"> & {
  drafts: Map<string, string>; undo: Undo | null; serial: number;
};
const savedTabs = new Map<string, StoredTabs>();

export function switchBrowserOwner(next: string | undefined) {
  if (next === snap.owner) return;
  if (snap.owner) {
    const pages = snap.pages.filter(page => isBrowserStart(page.id));
    savedTabs.delete(snap.owner);
    if (pages.length || undo) {
      savedTabs.set(snap.owner, {
        pages, hidden: snap.hidden || !isBrowserStart(snap.activeId),
        activeId: pages.some(page => page.id === snap.activeId) ? snap.activeId : pages[0]?.id ?? "start",
        drafts: new Map(addresses), undo, serial: startSerial,
      });
      if (savedTabs.size > 32) savedTabs.delete(savedTabs.keys().next().value!);
    }
  }
  closeBrowser();
  const saved = next ? savedTabs.get(next) : undefined;
  if (next) savedTabs.delete(next);
  for (const [id, value] of saved?.drafts ?? []) addresses.set(id, value);
  startSerial = saved?.serial ?? 0;
  undo = saved?.undo ?? null;
  replace({ ...snap, owner: next, pages: saved?.pages ?? [], activeId: saved?.activeId ?? "start",
    hidden: !!saved?.hidden && !!saved.pages.length, undoTitle: undo?.page.title, menu: false });
}

export function browserHeaderPressed(): boolean {
  return !snap.hidden && (snap.pages.length > 0 || snap.workshop);
}

export function browserHeaderClass(open: boolean): string {
  return `tiny${open ? " active-kind" : ""}`;
}

/** The header only changes visibility once the first page is open. */
export function pressHeaderBrowser(): boolean {
  if (!snap.pages.length && !snap.workshop) openNewBrowserTab();
  else replace({ ...snap, hidden: !snap.hidden, menu: false });
  return browserHeaderPressed();
}

export function setBrowserMenu(menu: boolean) {
  if (menu !== snap.menu && (!menu || browserHeaderPressed())) replace({ ...snap, menu });
}

export function selectBrowserPage(id: string) {
  if (id === "workshop") {
    replace({ ...snap, workshop: true, activeId: "workshop", expandTick: snap.expandTick + 1, hidden: false, menu: false });
    return;
  }
  if (!snap.pages.some(page => page.id === id)) return;
  if (snap.activeId !== id || snap.hidden || snap.menu) replace({ ...snap, activeId: id, hidden: false, menu: false });
}

export function setBrowserHost(host: boolean) {
  if (snap.host !== host) replace({ ...snap, host });
}

export function setBrowserSlot(slot: HTMLElement | null) {
  if (snap.slot !== slot) replace({ ...snap, slot });
}

const widthListeners = new Set<(width: number | null) => void>();
let requestedWidth: number | null | undefined;

/** Open the browser pane and set its width. A rail that is not mounted yet applies it on mount. */
export function requestBrowserWidth(width: number | null) {
  if (!browserHeaderPressed()) pressHeaderBrowser();
  if (widthListeners.size === 0) {
    requestedWidth = width;
    return;
  }
  requestedWidth = undefined;
  for (const listener of widthListeners) listener(width);
}

export function subscribeBrowserWidth(listener: (width: number | null) => void) {
  widthListeners.add(listener);
  if (requestedWidth !== undefined) {
    const width = requestedWidth;
    requestedWidth = undefined;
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
    pages: snap.pages.map(page => page.id),
    activeId: snap.activeId,
    host: snap.host,
    workshop: snap.workshop,
    hidden: snap.hidden,
    menu: snap.menu,
    canUndo: !!snap.undoTitle,
    listeners: addListeners.size,
  };
}

export function subscribeBrowserAdd(listener: (kind: BrowserAdd) => void) {
  addListeners.add(listener);
  return () => {
    addListeners.delete(listener);
  };
}

export function subscribeBrowserClose(listener: (id: string, all: boolean) => void) {
  closeListeners.add(listener);
  return () => {
    closeListeners.delete(listener);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnap() {
  return snap;
}

export function useBrowserSnap() {
  return useSyncExternalStore(subscribe, getSnap, getSnap);
}

// The transcript only needs its portal targets and header. Moving between blank pages,
// changing labels or opening overflow must not invalidate the whole chat.
function sessionState() {
  return {
    activeId: isBrowserStart(snap.activeId) ? "start" : snap.activeId,
    host: snap.host, slot: snap.slot, hidden: snap.hidden,
    open: browserHeaderPressed(),
    undoLast: !snap.workshop && !snap.pages.length && !!snap.undoTitle,
    terminal: snap.pages.some(page => page.id === "terminal"),
    preview: snap.pages.some(page => page.id === "preview"),
  };
}

let session = sessionState();
export function getSessionBrowserSnap() {
  return session;
}

function subscribeSession(listener: () => void) {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

export function useSessionBrowserSnap() {
  return useSyncExternalStore(subscribeSession, getSessionBrowserSnap, getSessionBrowserSnap);
}

import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type AnimationEvent, type KeyboardEvent, type MouseEvent, type RefObject } from "react";
import { WORKSHOP_UNKNOWN } from "../lib/workshop-pack";
import { feedAge, feedTone, primaryStatus, useWorkshopLive } from "./workshop-live";
import { Chip, Module, PaintWidget, PackCards } from "./workshop-paint";
import { MediaCreatePanel, packOffersCreate } from "./MediaCreatePanel";
import { WorkshopBlock } from "./WorkshopBlock";
import { BROWSER_PANE, clampPaneWidth, fitBrowserWidth } from "../lib/pane";
import { SplitHandle } from "./SplitHandle";
import { windowDragProps } from "./window-drag";
import { PaneAddress, PaneWebPage } from "./PaneWebPage";
import { browserNavigationIndex, closeBrowser, closeBrowserPage, pressHeaderBrowser, setBrowserMenu, undoBrowserClose, isBrowserStart, isBrowserWeb, middleButtonClosesTab, openNewBrowserTab, requestBrowserAdd, selectBrowserPage, setBrowserHost, setBrowserSlot, subscribeBrowserWidth, useBrowserSnap, type BrowserAdd, type BrowserPage } from "./pane-browser";

/** Rail view state is local to this window. It is never journaled with the desk. */
const VIEW_KEY = "workhorse.workshop-rail";
/** Same pixels as .workshop-rail.is-collapsed and .is-expanded. The open starts there. */
const COLLAPSED_RAIL = 76;
const EXPANDED_RAIL = 296;
type RailView = { expanded: boolean; folded: string[] };
type RailMotion = { phase: "open" | "shut"; width: number };

/** The ring and the mark are one drawing, so the hover disk sits on the glyph. */
function PaneMark({ kind }: { kind: "close" | "add" }) {
  return (
    <svg className="pane-tab-mark" viewBox="0 0 18 18" aria-hidden="true">
      <circle className="pane-tab-mark-ring" cx="9" cy="9" r="8" />
      <path d={kind === "close" ? "M5.7 5.7 L12.3 12.3 M12.3 5.7 L5.7 12.3" : "M9 5.7 V12.3 M5.7 9 H12.3"} />
    </svg>
  );
}

/** Middle-click closes the tab on the press, and blocks the autoscroll that button would start. */
function onTabMiddleClick(id: string, event: MouseEvent<HTMLElement>) {
  if (!middleButtonClosesTab(event.button)) return;
  event.preventDefault();
  event.stopPropagation();
  closeBrowserPage(id);
}

const PaneTab = memo(function PaneTab({ tab, active }: { tab: BrowserPage; active: boolean }) {
  return (
    <div
      className={`pane-tab${active ? " is-active" : ""}`}
      onMouseDown={(event) => onTabMiddleClick(tab.id, event)}
      onAuxClick={(event) => {
        if (!middleButtonClosesTab(event.button)) return;
        event.preventDefault();
      }}
    >
      <button type="button" role="tab" aria-selected={active} aria-controls="pane-panel" aria-keyshortcuts="Delete" tabIndex={active ? 0 : -1}
        title={tab.title} onClick={() => selectBrowserPage(tab.id)}>
        {tab.title}
      </button>
      <button
        type="button"
        className="pane-tab-close"
        tabIndex={active ? 0 : -1}
        aria-label={tab.id === "terminal" ? "Hide terminal tab" : `Close ${tab.title}`}
        title={tab.id === "terminal" ? "Hide terminal. The shell keeps running." : `Close ${tab.title}`}
        onClick={(event) => {
          event.stopPropagation();
          closeBrowserPage(tab.id);
        }}
      >
        <PaneMark kind="close" />
      </button>
    </div>
  );
});

function revealActive(bar: HTMLElement | null) {
  // Only move the strip. Scrolling an ancestor would also move the chat.
  const tab = bar?.querySelector(".is-active");
  if (!bar || !tab || !bar.clientWidth) return;
  const box = bar.getBoundingClientRect();
  const item = tab.getBoundingClientRect();
  if (item.left < box.left) bar.scrollLeft -= box.left - item.left;
  else if (item.right > box.right) bar.scrollLeft += item.right - box.right;
}

function focusBrowserButton() {
  document.querySelector<HTMLButtonElement>("[data-browser-toggle]")?.focus({ preventScroll: true });
}

const PaneTabBar = memo(function PaneTabBar({ tabs, active, menu, undoTitle }: {
  tabs: BrowserPage[]; active: string; menu: boolean; undoTitle?: string;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const focusSelection = useRef(false);
  useLayoutEffect(() => {
    const bar = strip.current;
    if (!bar) return;
    const observer = new ResizeObserver(() => revealActive(bar));
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    revealActive(strip.current);
    if (focusSelection.current) {
      focusSelection.current = false;
      strip.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
    }
  }, [active, tabs, menu]);
  useLayoutEffect(() => {
    if (!menu) return;
    // The list scrolls independently. Moving focus must never scroll the transcript.
    const row = list.current?.querySelector<HTMLButtonElement>('[aria-current="page"]');
    row?.focus({ preventScroll: true });
    if (row && list.current) list.current.scrollTop = row.offsetTop - list.current.clientHeight / 2;
    const dismiss = (event: Event) => {
      const target = event.target as Node;
      if (!list.current?.contains(target) && !opener.current?.contains(target)) setBrowserMenu(false);
    };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("focusin", dismiss, true);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("focusin", dismiss, true);
    };
  }, [menu]);

  const select = (id: string) => {
    focusSelection.current = true;
    selectBrowserPage(id);
  };
  const onTabKey = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const index = tabs.findIndex(tab => tab.id === active);
    const next = browserNavigationIndex(event.key, index, tabs.length);
    const closeButton = (event.target as Element).closest(".pane-tab-close");
    const activateClose = closeButton && (event.key === "Enter" || event.key === " ");
    if (next === -1 && event.key !== "Delete" && !activateClose) return;
    event.preventDefault();
    event.stopPropagation();
    if (next !== -1) {
      if (next !== index) select(tabs[next].id);
      return;
    }
    if (tabs.length === 1) focusBrowserButton();
    else focusSelection.current = true;
    closeBrowserPage(active);
  };
  const onListKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setBrowserMenu(false);
      opener.current?.focus({ preventScroll: true });
      return;
    }
    const rows = [...event.currentTarget.querySelectorAll("button")];
    const index = rows.indexOf(event.target as HTMLButtonElement);
    const next = browserNavigationIndex(event.key, index, rows.length, true);
    if (next === -1) return;
    event.preventDefault();
    event.stopPropagation();
    rows[next].focus();
  };
  return (
    <div className="pane-tabbar" data-keep-keys>
      <div ref={strip} className="pane-tabs" role="tablist" aria-label="Open panes" onKeyDown={onTabKey}>
        {tabs.map(tab => <PaneTab key={tab.id} tab={tab} active={active === tab.id} />)}
      </div>
      <button className="pane-tab-add" type="button" aria-label="New tab" title="New tab" onClick={openNewBrowserTab}>
        <PaneMark kind="add" />
      </button>
      <button ref={opener} className="pane-tab-list" type="button" aria-label="All tabs" title="All tabs"
        aria-expanded={menu} aria-controls={menu ? "pane-list" : undefined} onClick={() => setBrowserMenu(!menu)}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
      </button>
      {menu ? (
        <div ref={list} className="pane-list" id="pane-list" role="group" aria-label="All tabs" onKeyDown={onListKey}>
          {tabs.map(tab => (
            <button key={tab.id} type="button" data-tab-row aria-current={active === tab.id ? "page" : undefined}
              onClick={() => select(tab.id)}>{tab.title}</button>
          ))}
          <div className="pane-list-actions">
            {undoTitle ? (
              <button type="button" onClick={() => { focusSelection.current = true; undoBrowserClose(); }}>
                Undo close · {undoTitle}
              </button>
            ) : null}
            <button type="button" onClick={() => { focusBrowserButton(); pressHeaderBrowser(); }}>Hide pane</button>
            <button type="button" onClick={() => { focusBrowserButton(); closeBrowser(); }}>
              Close all tabs
              {tabs.some(tab => tab.id === "terminal") ? <small>The terminal keeps running</small> : null}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
});

function readView(): RailView {
  try {
    const raw = window.localStorage?.getItem(VIEW_KEY);
    if (!raw) return { expanded: false, folded: [] };
    const parsed = JSON.parse(raw) as Partial<RailView>;
    return {
      expanded: parsed.expanded === true,
      folded: Array.isArray(parsed.folded) ? parsed.folded.filter((id) => typeof id === "string") : [],
    };
  } catch {
    return { expanded: false, folded: [] };
  }
}

const WIDTH_KEY = "workhorse.browser.width";

export function readBrowserWidth() {
  try {
    const value = Number(window.sessionStorage?.getItem(WIDTH_KEY));
    if (Number.isFinite(value) && value > 0) return clampPaneWidth(value, BROWSER_PANE);
  } catch { /* optional when storage is unavailable */ }
  return null;
}

function browserRoom() {
  const workspace = document.querySelector(".workspace");
  if (!(workspace instanceof HTMLElement)) return 0;
  const sidebar = Number.parseFloat(getComputedStyle(workspace).getPropertyValue("--sidebar")) || 0;
  return workspace.clientWidth - sidebar;
}

function writeView(view: RailView) {
  try {
    window.localStorage?.setItem(VIEW_KEY, JSON.stringify(view));
  } catch {
    /* view state is a convenience; losing it costs one click */
  }
}

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true",
  );
}

function ManageSheet({
  open,
  onClose,
  availableFirst,
  openerRef,
}: {
  open: boolean;
  onClose: () => void;
  availableFirst: boolean;
  openerRef: RefObject<HTMLElement | null>;
}) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [catalogRefreshNonce, setCatalogRefreshNonce] = useState(0);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = (document.activeElement as HTMLElement | null) ?? openerRef.current;
    // Prefer Close as the initial focus so Tab lands in the sheet chrome, not deep in Available.
    requestAnimationFrame(() => {
      closeRef.current?.focus();
      // Non-blocking drawer: confirm focusables exist, but do not trap Tab away from chat.
      if (sheetRef.current) void focusables(sheetRef.current);
    });

    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      const restore = openerRef.current ?? previouslyFocused;
      if (restore && document.contains(restore)) {
        restore.focus();
      }
    };
  }, [open, onClose, openerRef]);

  if (!open) return null;

  return (
    <div className="workshop-manage-drawer">
      <div className="workshop-manage-rail-dim" aria-hidden="true" />
      <div
        ref={sheetRef}
        className="sheet workshop-manage-sheet"
        role="dialog"
        aria-modal="false"
        aria-label="Manage packs"
      >
        <div className="workshop-manage-sheet-head">
          <h3>Manage packs</h3>
          <div className="workshop-manage-sheet-head-actions">
            <button
              className="tiny"
              type="button"
              title="Refresh catalog"
              onClick={() => setCatalogRefreshNonce((n) => n + 1)}
            >
              Refresh
            </button>
            <button ref={closeRef} className="tiny" type="button" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
        <div className="workshop-manage-sheet-body">
          <WorkshopBlock
            surface="sheet"
            focusAvailable={availableFirst}
            catalogRefreshNonce={catalogRefreshNonce}
          />
        </div>
      </div>
    </div>
  );
}

const START_OPTIONS: { kind: BrowserAdd; label: string; detail: string }[] = [
  { kind: "review", label: "Review", detail: "Changed scripts" },
  { kind: "terminal", label: "Terminal", detail: "Shell for this chat" },
  { kind: "preview", label: "3D", detail: "A model preview" },
  { kind: "blender", label: "Blender", detail: "Configure for the next turn" },
  { kind: "workshop", label: "Workshop", detail: "Live cards for packs that are on" },
  { kind: "visualize", label: "Visualize", detail: "A diagram from this chat" },
];

const BrowserStart = memo(function BrowserStart({ id }: { id: string }) {
  return (
    <div className="browser-start">
      <PaneAddress key={id} draftId={id} />
      {START_OPTIONS.map((option) => (
        <button key={option.kind} className="browser-start-option" type="button" onClick={() => requestBrowserAdd(option.kind)}>
          <strong>{option.label}</strong>
          <span>{option.detail}</span>
        </button>
      ))}
    </div>
  );
});

function WorkshopEmpty({ onManage }: { onManage: () => void }) {
  return (
    <div className="browser-notice">
      <strong>Workshop</strong>
      <p>No packs are on.</p>
      <button className="tiny" type="button" onClick={onManage}>
        Manage
      </button>
    </div>
  );
}

function BrowserSlot({ hidden }: { hidden: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setBrowserSlot(ref.current);
    return () => setBrowserSlot(null);
  }, []);
  return <div className="pane-browser-slot" hidden={hidden} ref={ref} />;
}

function ManageButton({
  onClick,
  buttonRef,
}: {
  onClick: () => void;
  buttonRef?: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <button
      ref={buttonRef}
      className="tiny workshop-rail-manage"
      type="button"
      title="Manage packs"
      aria-label="Manage packs"
      onClick={onClick}
    >
      Manage
    </button>
  );
}

// ---------------------------------------------------------------------------------------------
// The rail

/**
 * Desk-attached Workshop rail: live watch when any pack is On. Hidden when none are.
 * Settings → Workshop installs and uninstalls. A chat's Workshop turns a pack on.
 * Manage opens a sheet hosting WorkshopBlock (same install/grant/catalog). Breakout
 * remains an optional Detach on the live rail. Collapsed: each pack's
 * strip (GPU% · watts · writer · models one-liner for Box monitor) with the feed age under the
 * first. Expanded: one module per pack, its cards in pack order.
 */
export function WorkshopRail() {
  const { packs } = useWorkshopLive();
  const [view, setView] = useState<RailView>(readView);
  const [motion, setMotion] = useState<RailMotion>({ phase: "shut", width: 0 });
  const [manageOpen, setManageOpen] = useState(false);
  const [availableFirst, setAvailableFirst] = useState(false);
  const manageOpenerRef = useRef<HTMLButtonElement | null>(null);
  const prevPhaseRef = useRef<RailMotion["phase"]>("shut");
  const animToken = useRef(0);
  const heldColumn = useRef<{ pages: BrowserPage[]; workshop: boolean; activeId: string } | null>(null);
  const closingRef = useRef(false);
  const columnOpenRef = useRef(false);
  const closeTimer = useRef(0);
  const closeToken = useRef(0);
  const [closeGen, setCloseGen] = useState(0);
  const openManage = useCallback((opts?: { availableFirst?: boolean }) => {
    setAvailableFirst(opts?.availableFirst === true);
    setManageOpen(true);
  }, []);
  const closeManage = useCallback(() => setManageOpen(false), []);
  const update = useCallback((next: Partial<RailView>) => {
    setView((prev) => {
      const merged = { ...prev, ...next };
      writeView(merged);
      return merged;
    });
  }, []);
  const [preferredWidth, setPreferredWidth] = useState(readBrowserWidth);
  const [room, setRoom] = useState(0);
  const resizeBrowser = useCallback((next: number | null) => {
    animToken.current += 1;
    const width = fitBrowserWidth(browserRoom(), next);
    setMotion({ phase: "open", width });
    setPreferredWidth(next == null ? null : clampPaneWidth(next, BROWSER_PANE));
  }, []);
  // Coalesce pointer movement. Only explicit resizing changes this window's preference.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (preferredWidth == null) window.sessionStorage.removeItem(WIDTH_KEY);
        else window.sessionStorage.setItem(WIDTH_KEY, String(preferredWidth));
      } catch { /* optional */ }
    }, 160);
    return () => window.clearTimeout(timer);
  }, [preferredWidth]);
  const live = useBrowserSnap();
  const on = packs.filter((pack) => pack.on);
  // The column width is the same kind of track as the sidebar. The aside fills it.
  const dragWidth = !live.hidden && (live.pages.length > 0 || (on.length === 0 && live.workshop));
  const reducedMotion = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (dragWidth) {
    heldColumn.current = { pages: live.pages, workshop: live.workshop, activeId: live.activeId };
  } else if (reducedMotion || live.hidden) {
    heldColumn.current = null;
  }
  const closing = !dragWidth && heldColumn.current != null;
  closingRef.current = closing;
  columnOpenRef.current = dragWidth;
  const held = heldColumn.current;
  // Pages stay on screen for the close. The live snap is already empty, so the header light is off.
  const browser = closing && held
    ? { ...live, pages: held.pages, workshop: held.workshop, activeId: held.activeId }
    : live;
  const releaseColumn = useCallback(() => {
    if (columnOpenRef.current) return;
    closeToken.current += 1;
    if (closeTimer.current) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = 0;
    }
    heldColumn.current = null;
    setCloseGen((n) => n + 1);
  }, []);
  const onColumnAnimationEnd = (event: AnimationEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget || event.animationName !== "browser-pane-out" || !closingRef.current) return;
    releaseColumn();
  };
  const phase = dragWidth ? "open" : "shut";
  const startWidth = phase === "open" && on.length > 0 ? (view.expanded ? EXPANDED_RAIL : COLLAPSED_RAIL) : 0;
  const liveWidth = motion.phase === phase ? motion.width : startWidth;
  useLayoutEffect(() => {
    const snapped = prevPhaseRef.current !== phase;
    prevPhaseRef.current = phase;
    if (snapped) setMotion({ phase, width: startWidth });
    const workspace = document.querySelector(".workspace");
    if (!(workspace instanceof HTMLElement)) return;
    if (!dragWidth) {
      // Activity keeps the drawer mounted and eases it shut. The track uses that same clock.
      if (closing) {
        workspace.classList.add("is-browser-open");
        workspace.classList.remove("is-browser-snap");
        workspace.style.setProperty("--browser-track", "0px");
        if (!closeTimer.current) {
          const token = closeToken.current;
          closeTimer.current = window.setTimeout(() => {
            closeTimer.current = 0;
            if (closeToken.current !== token || columnOpenRef.current) return;
            releaseColumn();
          }, 280);
        }
        return;
      }
      if (closeTimer.current) {
        window.clearTimeout(closeTimer.current);
        closeTimer.current = 0;
      }
      workspace.classList.remove("is-browser-open", "is-browser-snap");
      workspace.style.removeProperty("--browser");
      workspace.style.removeProperty("--browser-track");
      return;
    }
    if (closeTimer.current) {
      closeToken.current += 1;
      window.clearTimeout(closeTimer.current);
      closeTimer.current = 0;
    }
    workspace.classList.add("is-browser-open");
    if (snapped) workspace.classList.add("is-browser-snap");
    workspace.style.setProperty("--browser", `${liveWidth}px`);
    workspace.style.setProperty("--browser-track", `${liveWidth}px`);
    if (snapped) {
      void workspace.offsetWidth;
      workspace.classList.remove("is-browser-snap");
    }
  }, [closing, closeGen, dragWidth, liveWidth, phase, releaseColumn, startWidth]);
  useEffect(() => {
    if (!dragWidth) return;
    const workspace = document.querySelector(".workspace");
    if (!workspace) return;
    const measure = () => setRoom(browserRoom());
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(workspace);
    const sidebar = workspace.querySelector(".sidebar");
    if (sidebar) observer.observe(sidebar);
    return () => observer.disconnect();
  }, [dragWidth]);
  useEffect(() => {
    if (!dragWidth || room <= 0) return;
    const target = fitBrowserWidth(room, preferredWidth);
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (liveWidth === target) return;
    if (reduced || liveWidth > 0) {
      setMotion({ phase: "open", width: target });
      return;
    }
    const token = ++animToken.current;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        if (animToken.current !== token) return;
        setMotion({ phase: "open", width: target });
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [dragWidth, room, preferredWidth]);
  useEffect(() => subscribeBrowserWidth(resizeBrowser), [resizeBrowser]);
  useEffect(() => () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    const workspace = document.querySelector(".workspace");
    if (!(workspace instanceof HTMLElement)) return;
    workspace.classList.remove("is-browser-open", "is-browser-snap");
    workspace.style.removeProperty("--browser");
    workspace.style.removeProperty("--browser-track");
  }, []);

  useEffect(() => {
    setBrowserHost(on.length > 0 || browser.pages.length > 0 || browser.workshop);
  }, [on.length, browser.pages.length, browser.workshop]);
  useEffect(() => () => setBrowserHost(false), []);
  useEffect(() => {
    if (browser.expandTick === 0) return;
    update({ expanded: true });
  }, [browser.expandTick, update]);
  const sheet = (
    <ManageSheet open={manageOpen} onClose={closeManage} availableFirst={availableFirst} openerRef={manageOpenerRef} />
  );

  const tabs = useMemo(() => browser.workshop
    ? [{ id: "workshop", title: "Workshop" }, ...browser.pages]
    : browser.pages, [browser.pages, browser.workshop]);

  // A cold desk hides Workshop. The Browser button still opens its pages with no pack On.
  if (!browser.workshop && browser.pages.length === 0) return null;

  const now = Date.now();
  const first = on[0];
  const status = first ? primaryStatus(first) : undefined;
  const tone = feedTone(status);
  const age = feedAge(status, now);
  const ageLabel = `feed · ${age}`;
  const shortAge = status?.asOf ? age.replace(/ ago$/, "") : WORKSHOP_UNKNOWN;
  const toggleFold = (id: string) =>
    update({ folded: view.folded.includes(id) ? view.folded.filter((item) => item !== id) : [...view.folded, id] });

  const active = tabs.some((tab) => tab.id === browser.activeId) ? browser.activeId : tabs[0]?.id ?? "workshop";
  const showBrowser = tabs.length > 1 || (browser.pages.length > 0 && active !== "workshop");
  if (on.length > 0 && !view.expanded && !showBrowser) {
    const shown = on.slice(0, 2);
    const more = on.length - shown.length;
    return (
      <>
        <aside className="workshop-rail is-collapsed" hidden={live.hidden} aria-label="Workshop rail">
          <div className="workshop-rail-head" {...windowDragProps()}>
            <button
              className="tiny workshop-rail-head-expand"
              type="button"
              aria-expanded={false}
              title="Expand Workshop"
              onClick={() => update({ expanded: true })}
            >
              <span className="section-label">Workshop</span>
            </button>
            <ManageButton buttonRef={manageOpenerRef} onClick={() => openManage()} />
          </div>
          <button className="workshop-rail-strip" type="button" title={on.map((pack) => pack.name).join(" · ")} onClick={() => update({ expanded: true })}>
            {shown.map((pack, i) => (
              <Fragment key={pack.id}>
                <div className="workshop-pack-strip" aria-label={pack.name}>
                  {pack.strip.map((widget, j) => (
                    <PaintWidget key={j} widget={widget} documents={pack.documents} now={now} variant="strip" />
                  ))}
                </div>
                {i === 0 ? (
                  <span className={`row-meta workshop-rail-age workshop-tone-${tone}`} title={ageLabel}>
                    {shortAge}
                  </span>
                ) : null}
              </Fragment>
            ))}
            {more > 0 ? <span className="row-meta">+{more}</span> : null}
          </button>
        </aside>
        {sheet}
      </>
    );
  }

  const browserSized = on.length === 0 || showBrowser;
  const slotActive = active !== "workshop" && !isBrowserStart(active) && !isBrowserWeb(active);
  const keepTerminal = live.pages.some(page => page.id === "terminal");
  const maximumWidth = fitBrowserWidth(room, BROWSER_PANE.max);
  return (
    <>
      <aside
        className={`workshop-rail is-expanded${browserSized ? " is-browser" : ""}${closing ? " is-closing" : ""}`}
        aria-label={on.length ? "Workshop rail" : "Browser"}
        hidden={live.hidden}
        inert={closing || undefined}
        onAnimationEnd={onColumnAnimationEnd}
      >
        {browserSized ? (
          <SplitHandle
            value={fitBrowserWidth(room, liveWidth || preferredWidth)}
            keyboard
            onChange={resizeBrowser}
            min={BROWSER_PANE.min}
            max={maximumWidth}
            reset={BROWSER_PANE.fallback}
            invert
            label="Resize browser"
          />
        ) : null}
        <PaneTabBar tabs={tabs} active={active} menu={live.menu} undoTitle={live.undoTitle} />
        {on.length > 0 && active === "workshop" ? <div className="workshop-rail-head" {...windowDragProps()}>
          <span className="section-label">Workshop</span>
          <div className="workshop-rail-head-side">
            {active === "workshop" ? (
              <Chip tone={tone} title={status?.asOf ?? status?.reason}>
                {ageLabel}
              </Chip>
            ) : null}
            <ManageButton buttonRef={manageOpenerRef} onClick={() => openManage()} />
            {active === "workshop" && !showBrowser ? (
              <button
                className="tiny workshop-rail-toggle"
                type="button"
                aria-expanded={true}
                title="Collapse Workshop"
                onClick={() => update({ expanded: false })}
              >
                ›
              </button>
            ) : null}
          </div>
        </div> : null}

        <div className="workshop-rail-body" role="tabpanel" id="pane-panel" aria-label={tabs.find(tab => tab.id === active)?.title}>
          {active === "workshop" && on.length === 0 ? <WorkshopEmpty onManage={() => openManage()} /> : active === "workshop" ? (
            on.map((pack) => (
              <Module key={pack.id} pack={pack} folded={view.folded.includes(pack.id)} onFold={() => toggleFold(pack.id)}>
                <PackCards pack={pack} now={now} />
                {packOffersCreate(pack.documents) ? <MediaCreatePanel pack={pack} /> : null}
              </Module>
            ))
          ) : isBrowserStart(active) && !closing ? (
            <BrowserStart id={active} />
          ) : isBrowserWeb(active) && !live.hidden && !closing ? (
            <PaneWebPage />
          ) : null}
          {keepTerminal || slotActive ? <BrowserSlot hidden={!slotActive} /> : null}
        </div>

        {/* Hide Detach while Manage is open so foot chrome does not fight the sheet. */}
        {on.length > 0 && !manageOpen && active === "workshop" ? (
          <div className="workshop-rail-foot">
            <button className="tiny" type="button" onClick={() => void window.workhorse?.workshopOpenBreakout?.()}>
              Detach
            </button>
          </div>
        ) : null}
      </aside>
      {sheet}
    </>
  );
}

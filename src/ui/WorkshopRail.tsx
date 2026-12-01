import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { WORKSHOP_UNKNOWN } from "../lib/workshop-pack";
import { feedAge, feedTone, primaryStatus, useWorkshopLive } from "./workshop-live";
import { Chip, Module, PaintWidget, PackCards } from "./workshop-paint";
import { MediaCreatePanel, packOffersCreate } from "./MediaCreatePanel";
import { WorkshopBlock } from "./WorkshopBlock";
import { BROWSER_PANE, clampPaneWidth, evenPaneWidth } from "../lib/pane";
import { SplitHandle } from "./SplitHandle";
import { windowDragProps } from "./window-drag";
import { PaneAddress, PaneWebPage } from "./PaneWebPage";
import { closeBrowserPage, isBrowserStart, openNewBrowserTab, requestBrowserAdd, selectBrowserPage, setBrowserHost, setBrowserSlot, subscribeBrowserWidth, useBrowserSnap, type BrowserAdd } from "./pane-browser";

/** Rail view state is local to this window. It is never journaled with the desk. */
const VIEW_KEY = "workhorse.workshop-rail";
/** Same pixels as .workshop-rail.is-collapsed and .is-expanded. The open starts there. */
const COLLAPSED_RAIL = 76;
const EXPANDED_RAIL = 296;
type RailView = { expanded: boolean; folded: string[]; browserWidth: number };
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

function readView(): RailView {
  try {
    const raw = window.localStorage?.getItem(VIEW_KEY);
    if (!raw) return { expanded: false, folded: [], browserWidth: BROWSER_PANE.fallback };
    const parsed = JSON.parse(raw) as Partial<RailView>;
    return {
      expanded: parsed.expanded === true,
      folded: Array.isArray(parsed.folded) ? parsed.folded.filter((id) => typeof id === "string") : [],
      browserWidth: clampPaneWidth(parsed.browserWidth, BROWSER_PANE),
    };
  } catch {
    return { expanded: false, folded: [], browserWidth: BROWSER_PANE.fallback };
  }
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

    const onKey = (event: KeyboardEvent) => {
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
  { kind: "blender", label: "Blender", detail: "On for the next turn" },
  { kind: "workshop", label: "Workshop", detail: "Live cards for packs that are on" },
];

function isWebPane(id: string): boolean {
  return id === "web" || id.startsWith("web:");
}

function BrowserStart() {
  return (
    <div className="browser-start">
      <PaneAddress />
      {START_OPTIONS.map((option) => (
        <button key={option.kind} className="browser-start-option" type="button" onClick={() => requestBrowserAdd(option.kind)}>
          <strong>{option.label}</strong>
          <span>{option.detail}</span>
        </button>
      ))}
    </div>
  );
}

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

function BrowserSlot() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setBrowserSlot(ref.current);
    return () => setBrowserSlot(null);
  }, []);
  return <div className="pane-browser-slot" ref={ref} />;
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
  const snapTrack = useRef(false);
  const animToken = useRef(0);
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
  const resizeBrowser = useCallback((next: number) => {
    animToken.current += 1;
    const width = clampPaneWidth(next, BROWSER_PANE);
    setMotion({ phase: "open", width });
    update({ browserWidth: width });
  }, [update]);
  const browser = useBrowserSnap();
  const on = packs.filter((pack) => pack.on);
  // The column width is the same kind of track as the sidebar. The aside fills it.
  const dragWidth =
    (on.length === 0 && (browser.pages.length > 0 || browser.workshop)) ||
    (on.length > 0 && browser.pages.length > 0);
  const phase = dragWidth ? "open" : "shut";
  const startWidth = phase === "open" && on.length > 0 ? (view.expanded ? EXPANDED_RAIL : COLLAPSED_RAIL) : 0;
  if (motion.phase !== phase) {
    snapTrack.current = true;
    setMotion({ phase, width: startWidth });
  }
  const liveWidth = motion.phase === phase ? motion.width : startWidth;
  useLayoutEffect(() => {
    const workspace = document.querySelector(".workspace");
    if (!(workspace instanceof HTMLElement)) return;
    if (!dragWidth) {
      workspace.classList.remove("is-browser-open", "is-browser-snap");
      workspace.style.removeProperty("--browser");
      workspace.style.removeProperty("--browser-track");
      return;
    }
    workspace.classList.add("is-browser-open");
    if (snapTrack.current) workspace.classList.add("is-browser-snap");
    workspace.style.setProperty("--browser", `${liveWidth}px`);
    workspace.style.setProperty("--browser-track", `${liveWidth}px`);
    if (snapTrack.current) {
      void workspace.offsetWidth;
      workspace.classList.remove("is-browser-snap");
      snapTrack.current = false;
    }
  }, [dragWidth, liveWidth]);
  useEffect(() => {
    if (!dragWidth) return;
    const workspace = document.querySelector(".workspace");
    const sidebar = workspace instanceof HTMLElement
      ? Number.parseFloat(getComputedStyle(workspace).getPropertyValue("--sidebar")) || 0
      : 0;
    const room = workspace instanceof HTMLElement ? workspace.clientWidth - sidebar : 0;
    const target = evenPaneWidth(room);
    update({ browserWidth: target });
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || liveWidth >= target) {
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
  }, [dragWidth, update]);
  useEffect(() => subscribeBrowserWidth(resizeBrowser), [resizeBrowser]);
  useEffect(() => () => {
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

  // A cold desk hides Workshop. The Browser button still opens its pages with no pack On.
  if (on.length === 0 && browser.pages.length === 0 && !browser.workshop) return null;
  if (on.length === 0) {
    const tabs = [
      ...(browser.workshop ? [{ id: "workshop", title: "Workshop" }] : []),
      ...browser.pages,
    ];
    const active = tabs.some((tab) => tab.id === browser.activeId) ? browser.activeId : tabs[0]?.id ?? "start";
    return (
      <>
        <aside className="workshop-rail is-expanded is-browser" aria-label="Browser">
          <SplitHandle
            value={view.browserWidth}
            onChange={resizeBrowser}
            min={BROWSER_PANE.min}
            max={BROWSER_PANE.max}
            reset={BROWSER_PANE.fallback}
            invert
            label="Resize browser"
          />
          <div className="pane-tabbar">
            <div className="pane-tabs" role="tablist" aria-label="Open panes">
              {tabs.map((tab) => (
                <div key={tab.id} className={`pane-tab${tab.id === active ? " is-active" : ""}`}>
                  <button type="button" role="tab" aria-selected={tab.id === active} title={tab.title} onClick={() => selectBrowserPage(tab.id)}>
                    {tab.title}
                  </button>
                  <button
                    type="button"
                    className="pane-tab-close"
                    aria-label={`Close ${tab.title}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      closeBrowserPage(tab.id);
                    }}
                  >
                    <PaneMark kind="close" />
                  </button>
                </div>
              ))}
            </div>
            <button className="pane-tab-add" type="button" aria-label="New tab" onClick={() => openNewBrowserTab()}>
              <PaneMark kind="add" />
            </button>
          </div>
          <div className="workshop-rail-body">
            {active === "workshop" ? <WorkshopEmpty onManage={() => openManage()} /> : isBrowserStart(active) ? <BrowserStart /> : isWebPane(active) ? <PaneWebPage /> : <BrowserSlot />}
          </div>
        </aside>
        {sheet}
      </>
    );
  }
  if (!browser.workshop && browser.pages.length === 0) return null;

  const now = Date.now();
  const first = on[0];
  const status = primaryStatus(first);
  const tone = feedTone(status);
  const age = feedAge(status, now);
  const ageLabel = `feed · ${age}`;
  const shortAge = status?.asOf ? age.replace(/ ago$/, "") : WORKSHOP_UNKNOWN;
  const toggleFold = (id: string) =>
    update({ folded: view.folded.includes(id) ? view.folded.filter((item) => item !== id) : [...view.folded, id] });

  const tabs = [
    ...(browser.workshop ? [{ id: "workshop", title: "Workshop" }] : []),
    ...browser.pages,
  ];
  const active = tabs.some((tab) => tab.id === browser.activeId) ? browser.activeId : tabs[0]?.id ?? "workshop";
  const showBrowser = tabs.length > 1 || (browser.pages.length > 0 && active !== "workshop");
  if (!view.expanded && !showBrowser) {
    const shown = on.slice(0, 2);
    const more = on.length - shown.length;
    return (
      <>
        <aside className="workshop-rail is-collapsed" aria-label="Workshop rail">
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

  const browserSized = !(tabs.length <= 1 && active === "workshop");
  return (
    <>
      <aside
        className={`workshop-rail is-expanded${browserSized ? " is-browser" : ""}`}
        aria-label="Workshop rail"
      >
        {browserSized ? (
          <SplitHandle
            value={view.browserWidth}
            onChange={resizeBrowser}
            min={BROWSER_PANE.min}
            max={BROWSER_PANE.max}
            reset={BROWSER_PANE.fallback}
            invert
            label="Resize browser"
          />
        ) : null}
        <div className="pane-tabbar">
          <div className="pane-tabs" role="tablist" aria-label="Open panes">
            {tabs.map((tab) => (
              <div key={tab.id} className={`pane-tab${tab.id === active ? " is-active" : ""}`}>
                <button type="button" role="tab" aria-selected={tab.id === active} title={tab.title} onClick={() => selectBrowserPage(tab.id)}>
                  {tab.title}
                </button>
                <button
                  type="button"
                  className="pane-tab-close"
                  aria-label={`Close ${tab.title}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    closeBrowserPage(tab.id);
                  }}
                >
                  <PaneMark kind="close" />
                </button>
              </div>
            ))}
          </div>
          <button
            className="pane-tab-add"
            type="button"
            aria-label="New tab"
            onClick={() => openNewBrowserTab()}
          >
            <PaneMark kind="add" />
          </button>
        </div>
        {active === "workshop" ? <div className="workshop-rail-head" {...windowDragProps()}>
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

        <div className="workshop-rail-body">
          {active === "workshop" ? (
            on.map((pack) => (
              <Module key={pack.id} pack={pack} folded={view.folded.includes(pack.id)} onFold={() => toggleFold(pack.id)}>
                <PackCards pack={pack} now={now} />
                {packOffersCreate(pack.documents) ? <MediaCreatePanel pack={pack} /> : null}
              </Module>
            ))
          ) : isBrowserStart(active) ? (
            <BrowserStart />
          ) : isWebPane(active) ? (
            <PaneWebPage />
          ) : (
            <BrowserSlot />
          )}
        </div>

        {/* Hide Detach while Manage is open so foot chrome does not fight the sheet. */}
        {!manageOpen && active === "workshop" ? (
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

import { Fragment, useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { WORKSHOP_UNKNOWN } from "../lib/workshop-pack";
import { feedAge, feedTone, primaryStatus, useWorkshopLive } from "./workshop-live";
import { Chip, Module, PaintWidget, PackCards } from "./workshop-paint";
import { MediaCreatePanel, packOffersCreate } from "./MediaCreatePanel";
import { WorkshopBlock } from "./WorkshopBlock";
import { windowDragProps } from "./window-drag";
import { closeBrowserPage, requestBrowserAdd, selectBrowserPage, setBrowserHost, setBrowserSlot, useBrowserSnap } from "./pane-browser";

/** Rail view state is local to this window. It is never journaled with the desk. */
const VIEW_KEY = "workhorse.workshop-rail";
type RailView = { expanded: boolean; folded: string[] };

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
  const [manageOpen, setManageOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const addRef = useRef<HTMLDivElement>(null);
  const [availableFirst, setAvailableFirst] = useState(false);
  const manageOpenerRef = useRef<HTMLButtonElement | null>(null);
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

  const browser = useBrowserSnap();
  const on = packs.filter((pack) => pack.on);
  useEffect(() => {
    setBrowserHost(on.length > 0);
    return () => setBrowserHost(false);
  }, [on.length]);
  useEffect(() => {
    if (browser.expandTick === 0) return;
    update({ expanded: true });
  }, [browser.expandTick, update]);
  useEffect(() => {
    if (!addOpen) return;
    const onPointer = (event: PointerEvent) => {
      if (!addRef.current?.contains(event.target as Node)) setAddOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAddOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [addOpen]);
  const sheet = (
    <ManageSheet open={manageOpen} onClose={closeManage} availableFirst={availableFirst} openerRef={manageOpenerRef} />
  );

  // Live watch only. A cold or all-Off desk hides the rail — no stub Turn on.
  if (on.length === 0) return null;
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

  const paneWidth = tabs.length <= 1 && active === "workshop" ? undefined : Math.min(960, Math.max(520, 120 + tabs.length * 150));
  return (
    <>
      <aside
        className={`workshop-rail is-expanded${paneWidth ? " is-browser" : ""}`}
        style={paneWidth ? { width: paneWidth } : undefined}
        aria-label="Workshop rail"
      >
        <div className="pane-tabbar" ref={addRef}>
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
                  ×
                </button>
              </div>
            ))}
          </div>
          <button
            className="pane-tab-add"
            type="button"
            aria-expanded={addOpen}
            aria-label="New tab"
            onClick={() => setAddOpen((value) => !value)}
          >
            +
          </button>
          {addOpen ? (
            <div className="browser-menu-pop" role="menu">
              {([
                ["review", "Review"],
                ["terminal", "Terminal"],
                ["preview", "3D"],
                ["blender", "Blender"],
                ["workshop", "Workshop"],
              ] as const).map(([kind, label]) => (
                <button
                  key={kind}
                  className="tiny"
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAddOpen(false);
                    requestBrowserAdd(kind);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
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

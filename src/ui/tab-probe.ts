import { receipts } from "../lib/turn-receipts";
import { flushSync } from "react-dom";
import { keepsComposerKey } from "./Composer";
import { browserDebugSnap, closeBrowser, closeBrowserPage, isBrowserStart, openNewBrowserTab, pressHeaderBrowser,
  requestBrowserWidth, selectBrowserPage, setBrowserMenu, undoBrowserClose } from "./pane-browser";
import { readBrowserWidth } from "./WorkshopRail";

// A hidden window can retain detached elements even when the visible count
// has settled. Keep only weak samples from the Dev probes. A survivor may
// simply be waiting for the next collection, so this is a trend, not a leak verdict.
function elementSamples() {
  const seen = new WeakSet<Element>();
  const recent: WeakRef<Element>[] = [];
  return (element?: Element | null) => {
    if (element && !seen.has(element)) {
      seen.add(element);
      recent.push(new WeakRef(element));
      if (recent.length > 128) recent.shift();
    }
    return recent.filter(ref => ref.deref()?.isConnected === false).length;
  };
}

const tabSamples = elementSamples();
const settingsSamples = elementSamples();
const transcriptSamples = elementSamples();
const composerSamples = elementSamples();

export function sampleChatElements() {
  return {
    detachedThreads: transcriptSamples(document.querySelector(".transcript-stack")),
    detachedComposers: composerSamples(document.querySelector(".composer-wrap textarea")),
  };
}

/** Dev bridge only. Exercise the same tab actions as the rail and inspect the committed DOM.
 * No arbitrary selectors, input dispatch, chat text, paths or web navigation. */
export function tabProbe(message: string, session: string | null | undefined, covered: boolean) {
  const before = browserDebugSnap();
  const busy = covered || before.workshop || before.pages.some((id) => !isBrowserStart(id));
  if (busy) return { ok: false, reason: "Close settings, sheets and other panes first." };
  const started = performance.now();
  const [action, target, ...extra] = message.split(" ");
  if (message === "open" && before.pages.length < 32) {
    flushSync(() => openNewBrowserTab());
  } else if ((action === "select" || action === "close") && before.pages.includes(target) && !extra.length) {
    flushSync(() => action === "select" ? selectBrowserPage(target) : closeBrowserPage(target));
  } else if (before.pages.length && ((message === "hide" && !before.hidden) || (message === "show" && before.hidden))) {
    flushSync(() => pressHeaderBrowser());
  } else if (before.pages.length && !before.hidden && (message === "overflow" || message === "dismiss")) {
    flushSync(() => setBrowserMenu(message === "overflow"));
  } else if (message === "undo" && before.canUndo && before.pages.length < 32) {
    flushSync(() => undoBrowserClose());
  } else if (message === "close-all") {
    flushSync(() => closeBrowser());
  } else if (action === "width" && before.pages.length && !before.hidden && !extra.length &&
      (target === "auto" || (/^\d+$/.test(target) && Number(target) >= 360 && Number(target) <= 1100))) {
    flushSync(() => requestBrowserWidth(target === "auto" ? null : Number(target)));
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
  const menu = document.querySelector(".pane-list");
  const rows = [...(menu?.querySelectorAll("[data-tab-row]") ?? [])];
  const hit = (selector: string) => {
    const box = document.querySelector(selector)?.getBoundingClientRect();
    return box ? Math.min(box.width, box.height) : 0;
  };
  const pane = document.querySelector(".workshop-rail");
  return {
    ok: true, session, ...snap, rendered: tabs.length, selected,
    uniqueLabels: new Set(tabs.map(tab => tab.textContent)).size,
    tabStops: tabs.filter(tab => tab.getAttribute("tabindex") === "0").length,
    menuVisible: Boolean(menu?.getClientRects().length), menuRows: rows.length,
    menuSelection: rows.findIndex(row => row.getAttribute("aria-current") === "page"),
    menuFocused: Boolean(menu?.contains(document.activeElement)),
    paneWidth: pane?.getBoundingClientRect().width ?? 0, preferredWidth: readBrowserWidth(),
    closeSize: hit(".pane-tab-close"), addSize: hit(".pane-tab-add"), listSize: hit(".pane-tab-list"),
    visibility: document.visibilityState, focused: document.hasFocus(),
    nativeHidden: document.documentElement.hasAttribute("data-desk-hidden"),
    headerPressed: header?.getAttribute("aria-pressed") === "true",
    protectedKeys: tabs.every(tab => keepsComposerKey(tab, " ")),
    activeVisible: Boolean(rect?.width && viewport?.width && rect.left >= viewport.left - 1 && rect.right <= viewport.right + 1),
    activeWidth: rect?.width ?? 0,
    viewportWidth: viewport?.width ?? 0,
    closeControls: document.querySelectorAll(".pane-tabs .pane-tab-close:enabled").length,
    addControls: document.querySelectorAll(".pane-tab-add:enabled").length,
    addressVisible: Boolean(address?.getClientRects().length),
    commitMs: performance.now() - started,
    nodes: document.getElementsByTagName("*").length,
    detachedTabs: tabSamples(active), detachedSettings: settingsSamples(),
    ...sampleChatElements(),
    heapBytes: (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize,
    dpr: window.devicePixelRatio, width: window.innerWidth, height: window.innerHeight,
  };
}

// Only aggregate lengths and status. Prompt, reasoning and answer text stay on the desk.
export function streamProbe(chat?: import("../lib/types").Session) {
  if (!chat) return { ok: false };
  const reply = [...document.querySelectorAll(".transcript .turn.assistant.reply")].at(-1);
  const work = reply?.querySelector(".work-pop");
  const answer = reply?.querySelector(".say.final");
  const thought = reply?.querySelector(".thought-live[open]");
  const a = answer?.getBoundingClientRect();
  const expanded = [...(work?.querySelectorAll(".work-fold[open] .thought") ?? [])]
    .map(el => el.getBoundingClientRect()).filter(box => box.width > 0 && box.height > 0);
  const last = [...chat.messages].reverse().find(message => message.role === "assistant" && !message.kind);
  const thoughts = chat.messages.filter(message => message.kind === "thought");
  return {
    ok: true, session: chat.id, status: chat.status, model: chat.model, count: chat.messages.length,
    headline: document.querySelector("[data-turn-phase]")?.textContent,
    phase: receipts.read(chat.id).phase, ignored: receipts.ignored,
    dispatch: receipts.read(chat.id).dispatch?.model,
    servers: receipts.read(chat.id).dispatch?.servers,
    effort: receipts.read(chat.id).dispatch?.effort,
    sandbox: receipts.read(chat.id).dispatch?.sandbox,
    context: receipts.read(chat.id).window?.status,
    at: Date.now(), visible: document.visibilityState, stop: Boolean(document.querySelector(".send.stop")),
    live: Boolean(reply?.classList.contains("live")), state: work?.getAttribute("data-state"),
    working: work?.querySelector(".work-summary-text")?.textContent?.startsWith("Working") ?? false,
    waiting: Boolean(work?.querySelector(".work-summary-text")?.textContent?.includes("Waiting for response")),
    thinking: Boolean(thought || work?.querySelector(".tool-line.live .tool-name")?.textContent === "Thinking" ||
      work?.querySelector(".work-summary-text")?.textContent?.includes("Thinking")),
    answer: answer?.textContent?.length ?? 0, streamed: last?.text.length ?? 0,
    thoughts: thoughts.reduce((n, m) => n + m.text.length, last?.thought?.length ?? 0),
    complete: Boolean(answer?.textContent?.includes("BREAD-CHECK")),
    openThoughts: expanded.length,
    overlap: Boolean(a && a.height && a.width && expanded.some(b =>
      a.top < b.bottom && a.bottom > b.top && a.left < b.right && a.right > b.left)),
    renderedTools: [...(work?.querySelectorAll(".tool-line.done") ?? [])].filter(el => el.getClientRects().length).length,
    finishedTools: chat.messages.filter(m => m.kind === "tool" && m.toolStatus === "completed").length,
    tools: chat.messages.filter(m => m.kind === "tool").length, settled: last?.workedMs != null,
  };
}

/** Read visible outcomes without copying user content into verification logs. */
export function inspectDesk(state: import("../lib/types").AppState) {
  const chat = state.sessions.find(item => item.id === state.activeSessionId);
  const settings = document.querySelector(".settings-full");
  settingsSamples(settings);
  const transcript = document.querySelector(".transcript");
  const turns = [...document.querySelectorAll<HTMLElement>("[data-turn-id]")];
  const target = document.querySelector<HTMLElement>("[data-search-hit]");
  const top = transcript?.getBoundingClientRect().top ?? 0;
  const bottom = transcript?.getBoundingClientRect().bottom ?? 0;
  const current = turns.find(turn => turn.getBoundingClientRect().bottom > top + 2);
  const hit = target?.getBoundingClientRect();
  const search = document.querySelector(".global-results");
  const tabs = [...(settings?.querySelectorAll("[role=tablist][aria-label=Settings] [role=tab]") ?? [])];
  const chip = document.querySelector(".crew-mission");
  const field = document.querySelector<HTMLTextAreaElement>("[data-composer-field]");
  return {
    ok: true, session: chat?.id, panel: state.panel, section: state.settingsSection,
    search: search?.getAttribute("data-search"), results: search?.querySelectorAll("button[data-result]").length,
    turns: turns.length, visibleIndex: current ? chat?.messages.findIndex(m => m.id === current.dataset.turnId) : undefined,
    offset: current ? Math.round(current.getBoundingClientRect().top - top) : undefined,
    hit: Boolean(hit && hit.height && hit.top < bottom && hit.bottom > top),
    nestedHit: Boolean(target?.hasAttribute("data-step-id")),
    jump: Boolean(document.querySelector(".transcript-jump button")),
    following: transcript?.classList.contains("follow-latest"),
    selection: field ? [field.selectionStart, field.selectionEnd, field.selectionDirection] : undefined,
    context: document.querySelector("[data-context-state]")?.getAttribute("data-context-state"),
    contextPick: document.querySelector(".setup-context [aria-selected=true]")?.textContent,
    request: Boolean(document.querySelector("[data-request-model]")),
    runtimePanel: Boolean(document.querySelector("[data-runtime-panel]")),
    skillScan: settings?.querySelector(".skills-list")?.getAttribute("data-scan"),
    skillRows: settings?.querySelectorAll(".skills-list .skill-open").length,
    usageCards: settings?.querySelectorAll(".usage-brain").length,
    usageValues: [...(settings?.querySelectorAll(".usage-brain em") ?? [])].filter(el => el.textContent?.trim()).length,
    usageFacts: [...(settings?.querySelectorAll(".usage-fact strong") ?? [])].filter(el => el.textContent?.trim()).length,
    runtimeRows: document.querySelectorAll("[data-runtime-id]").length,
    folderLabelsDistinct: new Set([...document.querySelectorAll(".composer-thumb.folder .composer-file")].map(el => el.firstChild?.textContent)).size,
    tabs: tabs.length, selected: tabs.findIndex(el => el.getAttribute("aria-selected") === "true"),
    content: settings ? [...settings.children].filter(el => !el.classList.contains("settings-bar") &&
      el.getClientRects().length > 0).length : 0,
    back: Boolean([...(settings?.querySelectorAll("button") ?? [])].some(el => el.textContent?.trim() === "Back")),
    folders: chat?.folders?.length ?? 0,
    folderChips: document.querySelectorAll(".composer-thumb.folder").length,
    attachmentChips: document.querySelectorAll(".composer-thumb").length,
    attachmentNotice: Boolean(document.querySelector(".composer-attach-notice[role=status]")?.getClientRects().length),
    dismissNotice: Boolean(document.querySelector(".composer-attach-notice button:enabled")),
    draftLength: field?.value.length, mission: chat?.crewModes?.includes("mission") ?? false,
    cap: chat?.missionCaps?.maxTokens,
    chip: Boolean(document.querySelector(".composer-crew-chip[title='Clear Mission']")?.getClientRects().length),
    progress: chip ? [...chip.children].map(el => el.textContent).join(" · ") : undefined, progressVisible: Boolean(chip?.getClientRects().length),
    clipped: chip ? [...chip.children].some(el => el.scrollWidth > el.clientWidth + 1) : false,
    workers: state.sessions.filter(item => item.parentId === chat?.id && !!item.parentId).map(item =>
      ({ status: item.status, run: item.agentRun?.status, model: item.model })),
    iteration: chat?.lineup?.mission?.iteration, phase: chat?.lineup?.mission?.phase,
    rows: chat?.lineup?.rows.map(row => row.status),
    visibleTools: [...document.querySelectorAll(".work-pop[open] .tool-line")].filter(el => el.getClientRects().length).length,
  };
}

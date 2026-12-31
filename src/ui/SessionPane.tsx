import { useDeskCheck } from "../lib/desk-check";
import { stageForSession, type ComposerStage } from "../lib/composer-drive";
import { turnHeadline, useReceipt } from "../lib/turn-receipts";
import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { canPlaceInProject, omitQueuedUserMessages } from "../lib/chats";
import { mergeTranscriptRows, type TranscriptSidecar } from "../lib/transcript-sidecar";
import { primaryFolder } from "../lib/project";
import { editListKey, fileFolderFromPath, fileNameFromPath, holdEditStats, markStatsFetched, mergeEdits, projectEdits, projectWritesKey, sameEditPath, startEditStatsHarvest, type ProjectEdit } from "../lib/project-edits";
import { callerExecutionFolder } from "../lib/subagents";
import { peelPlanningPreamble, unsquashSentences } from "../lib/markdown";
import { nextPromptForReply } from "../lib/next-prompt";
import { brainCaption, messageBrain } from "../lib/session";
import { talkingToSummary } from "../lib/tool-labels";
import { vendorTurnWorking } from "../lib/crew-live";
import { LINEUP_FINISHED_NOTICE, lineupIsTerminal, lineupJoinHasActionableRow } from "../lib/lineup";
import {
  createTranscriptGrouper,
  crewNamesFromTitles,
  isDeskNotice,
  lastReplyIndex,
  recentTranscriptText,
  nextTranscriptPaintStart,
  TRANSCRIPT_LEAD_PX,
  TRANSCRIPT_LOOKAHEAD,
  TRANSCRIPT_PAINT_CHUNK,
  transcriptPaintStart,
  type TranscriptBlock,
} from "../lib/turns";
import { clampPaneWidth, ACTIVITY_PANE, FILE_PANE, WORKSHOP_PANE } from "../lib/pane";
import { useStoreSelector } from "../lib/store";
import { sameSessionPaneDesk, selectSessionPaneDesk } from "../lib/store-select";
import { ActivityHeaderButton, ActivityPanel, ChildNeedsPill, finishActivityHeaderClose, pressActivityHeader } from "./ActivityPanel";
import { Composer } from "./Composer";
import { GoalBar } from "./GoalBar";
import { CrewTray } from "./CrewTray";
import { ChatPresence } from "./TeamBlock";
import { WatchBanners } from "./WatchNotices";
import { BackgroundBrowserStrip } from "./BackgroundBrowserStrip";
import { VendorTasksStrip } from "./VendorTasksStrip";
import { ChatSpend } from "./ChatSpend";
import { ContextMeter } from "./ContextMeter";
import { EditedList } from "./EditedList";
import { FileOpenProvider } from "./FileOpen";
import { FileViewer } from "./FileViewer";
import { MediaPaintProvider } from "./MediaPaint";
import { PhotoEditProvider } from "./PhotoEdit";
import { MessageBody } from "./MessageBody";
import { PlaceInProject } from "./PlaceInProject";
import { SessionSetup } from "./SessionSetup";
import { SplitHandle } from "./SplitHandle";
import { copyText } from "../lib/copy-text";
import { TurnActions } from "./TurnActions";
import { UserTurn } from "./UserTurn";
import { WorkPopout } from "./WorkPopout";
import { rememberWorkedOpen } from "./worked-open";
import {
  markRead, readingPlace, readingWindow, resultStep, resultTurn, transcriptWindow, TRANSCRIPT_LIMIT, turnId,
  unreadTurns, windowAtTurn, type ReadingPlace,
} from "../lib/reading-place";
import { finishSearchLanding, searchLanding, subscribeSearchLanding } from "../lib/search-landing";
import { TerminalPane } from "./TerminalPane";
const WorkshopPanel = lazy(() =>
  import("./WorkshopPanel").then((mod) => ({ default: mod.WorkshopPanel })),
);
import { browserHeaderClass, switchBrowserOwner, closeBrowserPage, getSessionBrowserSnap, openBrowserPage, openBrowserPages, pressHeaderBrowser, selectBrowserPage, subscribeBrowserAdd, subscribeBrowserClose, undoBrowserClose, useSessionBrowserSnap, type BrowserAdd } from "./pane-browser";
import { visualChatExcerpt } from "../lib/visualize";
import { VisualizePane } from "./VisualizePane";
import { PaneMedia } from "./PaneMedia";
import { clearPaneMedia } from "./pane-media";
const ViewerPanel = lazy(() =>
  import("./ViewerPanel").then((mod) => ({ default: mod.ViewerPanel })),
);
import { TurnReceipt } from "./TurnReceipt";
import { pinNoticesDock } from "../lib/session-dock";
import { presetOn } from "../lib/environment-presets";
import { previewAsset, previewFileName, viewerWatchFolder, type ViewerAsset } from "../lib/viewer";
import { useSessionViewer } from "./useSessionViewer";
import {
  captureScrollAnchor,
  keepViewportOnAnchor,
  countTurnsAboveViewport,
  createPinScheduler,
  composerResizeShouldHold,
  followLatestTurn,
  pinnedToLatest,
  pinToLatest,
  shouldHoldPinForFold,
  shouldLoadEarlierWindow,
  shouldPinLatest,
  sizeTranscriptView,
  transcriptPaddingY,
} from "../lib/transcript-scroll";
import type { AppState, ChatMessage, ProviderId } from "../lib/types";

function mountedTurns(thread: HTMLElement): HTMLElement[] {
  const stack = thread.querySelector(":scope > .transcript-stack");
  return stack ? Array.from(stack.children).filter((child): child is HTMLElement =>
    child instanceof HTMLElement && child.dataset.turnId != null) : [];
}

function measureTurns(thread: HTMLElement) {
  const top = thread.getBoundingClientRect().top;
  return mountedTurns(thread).map(node => {
    const box = node.getBoundingClientRect();
    return { node, id: node.dataset.turnId!, top: box.top - top, bottom: box.bottom - top };
  });
}

function rememberAnchor(place: ReadingPlace, thread: HTMLElement, turns = measureTurns(thread)) {
  const anchor = captureScrollAnchor(turns, 0);
  if (!anchor) return;
  // The final answer can move inside its own turn when Work changes height.
  const body = turns.find(t => t.id === anchor.id)?.node.querySelector(":scope > .say.final");
  if (body) {
    const top = body.getBoundingClientRect().top - thread.getBoundingClientRect().top;
    if (top <= 0) {
      place.anchor = { id: anchor.id, body: true, top };
      return;
    }
  }
  place.anchor = anchor;
}

function settleAnchor(place: ReadingPlace, thread: HTMLElement) {
  const anchor = place.anchor;
  if (!anchor) return;
  const turn = mountedTurns(thread).find(node => node.dataset.turnId === anchor.id);
  if (!turn) {
    place.anchor = undefined;
    rememberAnchor(place, thread);
    return;
  }
  const step = anchor.step && Array.from(turn.querySelectorAll<HTMLElement>("[data-step-id]"))
    .find(row => row.dataset.stepId === anchor.step);
  if (step && turn.hasAttribute("data-search-hit")) {
    turn.removeAttribute("data-search-hit");
    step.setAttribute("data-search-hit", "");
  }
  const part = step || (anchor.body ? turn.querySelector(":scope > .say.final") ?? turn : turn);
  const top = part.getBoundingClientRect().top - thread.getBoundingClientRect().top;
  keepViewportOnAnchor(thread, [{ id: anchor.id, top }], anchor);
}

function samePreviewPath(left?: string, right?: string): boolean {
  if (!left || !right) return false;
  return left.replace(/\\/g, "/") === right.replace(/\\/g, "/");
}

function followLatestClass(el: HTMLElement, following: boolean) {
  el.classList.toggle("follow-latest", following);
}

function sizeThread(el: HTMLElement) {
  const view = sizeTranscriptView(el, transcriptPaddingY(getComputedStyle(el)));
  const stack = el.querySelector(":scope > .transcript-stack");
  if (!(stack instanceof HTMLElement)) return;
  const next = `${view}px`;
  if (stack.style.minHeight !== next) stack.style.minHeight = next;
}

/** Clean finish vs a wave that named failed/interrupted/cancelled workers. */
export function crewDoneKind(text: string): "ok" | "bad" | null {
  if (text === LINEUP_FINISHED_NOTICE) return "ok";
  if (/^(?:\d+ of \d+ workers finished|No worker finished) · /.test(text)) return "bad";
  return null;
}

const SystemTurn = memo(function SystemTurn({
  block,
  crewNames,
  historical,
  cwd,
  vendorSessionId,
  onSummarize,
}: {
  block: Extract<TranscriptBlock, { type: "system" }>;
  crewNames?: string;
  historical?: boolean;
  cwd?: string;
  vendorSessionId?: string;
  onSummarize?: () => void;
}) {
  if (isDeskNotice(block.message)) return null;
  const crew = crewDoneKind(block.message.text);
  if (crew) {
    const description = historical && crew === "ok" ? "Earlier workers finished." : block.message.text;
    return (
      <article
        className={`turn crew-done${crew === "bad" ? " failed" : ""}`}
        data-turn-id={block.message.id}
        aria-label={description}
      >
        <div className="crew-done-card">
          <strong>{description}</strong>
          {!historical && crewNames ? <span>{crewNames}</span> : null}
          {onSummarize ? (
            <button type="button" className="tiny crew-done-action" onClick={onSummarize}>
              Summarize results
            </button>
          ) : null}
        </div>
      </article>
    );
  }
  return (
    <article className="turn system chat" data-turn-id={block.message.id}>
      <div className="say"><MessageBody text={block.message.text} cwd={cwd} vendorSessionId={vendorSessionId} /></div>
    </article>
  );
});

const AssistantTurn = memo(function AssistantTurn({
  sessionId,
  search,
  block,
  live,
  provider,
  model,
  customBotId,
  settings,
  cwd,
  vendorSessionId,
  onFork,
  onOpenFile,
  onOpenThread,
  onRevealSpilled,
  onUsePrompt,
  recover,
}: {
  sessionId: string;
  search?: ReadingPlace["search"];
  block: Extract<TranscriptBlock, { type: "reply" }>;
  live: boolean;
  provider: ProviderId;
  model: string;
  customBotId?: string;
  settings: AppState["settings"];
  cwd: string;
  vendorSessionId?: string;
  onFork: (id: string) => void;
  onOpenFile: (filePath: string) => void;
  onOpenThread: (id: string) => void;
  onRevealSpilled: () => void;
  onUsePrompt?: (text: string) => void;
  recover?: () => void;
}) {
  const assistantText = block.assistant.text ?? "";
  const peeled = peelPlanningPreamble(assistantText, live);
  const reply = unsquashSentences(peeled.body);
  const diagram = block.assistant.diagram === true;
  const body = diagram && (live || /^\s*(```|\{)/.test(reply)) ? "Building the diagram…" : reply;
  const nextPrompt = !live && onUsePrompt ? nextPromptForReply(body) : undefined;
  const who = brainCaption(
    messageBrain(block.assistant, { provider, model, ...(customBotId ? { customBotId } : {}) }),
    settings.customBots,
    settings.llms,
  );
  return (
    <article className={`turn assistant reply${live ? " live" : ""}`} data-turn-id={block.assistant.id}>
      <div className="turn-who">
        <span className={`dot ${who.provider}`} style={who.color ? { background: who.color } : undefined} aria-hidden="true" />
        {who.name}
      </div>
      <WorkPopout
        sessionId={sessionId}
        search={search}
        block={block}
        peeled={peeled}
        startedAt={block.assistant.createdAt}
        workedMs={block.assistant.workedMs}
        live={live}
        onOpenThread={onOpenThread}
        onRevealSpilled={onRevealSpilled}
      />
      {block.assistant.turnFailed && !live && (
        <div className="row-meta" role="status">
          Incomplete reply. Check any partial work.{" "}
          {recover && <button type="button" className="tiny" onClick={recover}>Add prompt text to draft</button>}
        </div>
      )}
      {body ? (
        <div className={`say final${live ? " streaming" : ""}`}>
          <MessageBody text={body} cwd={cwd} vendorSessionId={vendorSessionId} />
          {!live ? (
            <TurnReceipt block={block} cwd={cwd} onOpenFile={onOpenFile} onOpenThread={onOpenThread} />
          ) : null}
          {!live ? (
            <TurnActions actions={[
              { id: "copy", label: "Copy", run: () => copyText(body) },
              { id: "fork", label: "Fork", run: () => onFork(block.assistant.id) },
            ]} />
          ) : null}
          {nextPrompt && onUsePrompt ? (
            <div className="next-prompt">
              <button type="button" onClick={() => onUsePrompt(nextPrompt)}>{nextPrompt}</button>
            </div>
          ) : null}
        </div>
      ) : !live ? (
        <TurnReceipt block={block} cwd={cwd} onOpenFile={onOpenFile} onOpenThread={onOpenThread} />
      ) : null}
    </article>
  );
});

const EMPTY_WORKSHOP_PACKS: string[] = [];

function filePageId(path: string) {
  return `file:${path}`;
}

/** Keep one shell view across tab switches. A newly linked folder in the background
 * must wait for the terminal to become visible before starting anything. */
function TerminalTab({ sessionId, cwd, visible }: { sessionId: string; cwd: string; visible: boolean }) {
  const [started, setStarted] = useState(visible);
  useEffect(() => {
    if (visible) setStarted(true);
  }, [visible]);
  if (!started && !visible) return null;
  return (
    <div className="pane-terminal" hidden={!visible}>
      <TerminalPane sessionId={sessionId} cwd={cwd} onClose={() => closeBrowserPage("terminal")} />
    </div>
  );
}

/** Tick only this label, and only while waiting for the first model output. */
function ResponseWait({ since }: { since: number }) {
  const elapsed = () => Math.max(0, Math.floor((Date.now() - since) / 1000));
  const [seconds, setSeconds] = useState(elapsed);
  useEffect(() => {
    const tick = window.setInterval(() => setSeconds(elapsed()), 1000);
    return () => window.clearInterval(tick);
  }, [since]);
  return seconds >= 5 ? <span aria-hidden="true"> · {seconds}s</span> : null;
}

export function SessionPane() {
  const desk = useStoreSelector(selectSessionPaneDesk, sameSessionPaneDesk);
  const session = desk.session;
  const sessionId = session?.id ?? "";
  const receipt = useReceipt(sessionId);
  const headline = session && turnHeadline(session, receipt);
  const [setupOpen, setSetupOpen] = useState(false);
  const [open, setOpen] = useState<ProjectEdit | null>(null);
  const [openFiles, setOpenFiles] = useState<ProjectEdit[]>([]);
  const browserAddRef = useRef<(kind: BrowserAdd) => void>(() => {});
  const previewSeen = useRef(false);
  const reviewRequest = useRef(0);
  const browserToggle = useRef<HTMLButtonElement>(null);
  const paneOwner = useRef(session?.id);
  const [fileOut, setFileOut] = useState(false);
  const [fileWidth, setFileWidth] = useState(() => FILE_PANE.fallback);
  const [extraEdits, setExtraEdits] = useState<ProjectEdit[]>([]);
  const [paneNote, setPaneNote] = useState("");
  const [workshopOpen, setWorkshopOpen] = useState(false);
  const [workshopOut, setWorkshopOut] = useState(false);
  const workshopToggle = useRef<HTMLButtonElement>(null);
  const [workshopWidth, setWorkshopWidth] = useState(() => WORKSHOP_PANE.fallback);
  const [activityOpen, setActivityOpen] = useState(false);
  const [activityOut, setActivityOut] = useState(false);
  const [activityWidth, setActivityWidth] = useState(() => ACTIVITY_PANE.fallback);
  const [chatStage, setChatStage] = useState<ComposerStage | null>(null);
  const stageSeq = useRef(0);

  const sendMarksToChat = useCallback((text: string) => {
    stageSeq.current += 1;
    setChatStage({ sessionId, id: stageSeq.current, text });
  }, [sessionId]);
  const attachFileToChat = useCallback((filePath: string) => {
    stageSeq.current += 1;
    setChatStage({ sessionId, id: stageSeq.current, attachPaths: [filePath] });
  }, [sessionId]);
  const [hiddenByChat, setHiddenByChat] = useState<Record<string, string[]>>({});
  const [stats, setStats] = useState<Record<string, { added: number; deleted: number }>>({});
  const fetchedStats = useRef<Record<string, string>>({});
  const [heldEdits, setHeldEdits] = useState<ProjectEdit[]>([]);
  const [editsBarOpen, setEditsBarOpen] = useState(false);
  const [editsIdle, setEditsIdle] = useState(false);
  const [, repaint] = useReducer((n: number) => n + 1, 0);
  const scroller = useRef<HTMLDivElement>(null);
  const stack = useRef<HTMLDivElement>(null);
  const followBottom = useRef(true);
  const userMoved = useRef(false);
  const landedAt = useRef(0);
  const scrollTop = useRef(0);
  const scrollTimer = useRef<number | undefined>(undefined);
  const filling = useRef(false);
  const pane = useRef<HTMLElement>(null);
  const editsBarExit = useRef<number | undefined>(undefined);
  const editsBarOpenRef = useRef(false);
  const heldEditsRef = useRef<ProjectEdit[]>([]);
  const transcriptGrouper = useRef(createTranscriptGrouper());
  const spillOwner = useMemo(() => ({
    id: sessionId, path: session?.transcriptSidecar, count: session?.transcriptOffloaded,
  }), [sessionId, session?.transcriptSidecar, session?.transcriptOffloaded]);
  const [spilled, setSpilled] = useState<{ owner: typeof spillOwner; sidecar: TranscriptSidecar } | null>(null);
  const inlineRef = useRef<ChatMessage[]>([]);
  const loading = useRef<typeof spillOwner | null>(null);
  useLayoutEffect(() => {
    setSpilled(previous => previous?.owner === spillOwner ? previous : null);
    return () => { loading.current = null; };
  }, [spillOwner]);
  const revealRef = useRef<() => void>(() => undefined);
  revealRef.current = () => {
    if (!spillOwner.path || !spillOwner.count || !window.workhorse?.loadTranscript) return;
    if (spilled?.owner === spillOwner || loading.current === spillOwner) return;
    loading.current = spillOwner;
    void window.workhorse.loadTranscript(spillOwner.id).then(sidecar => {
      if (loading.current !== spillOwner || !sidecar || sidecar.sessionId !== spillOwner.id) return;
      if (!mergeTranscriptRows(inlineRef.current, sidecar)) return;
      setSpilled({ owner: spillOwner, sidecar });
    }).catch(() => undefined).finally(() => {
      if (loading.current === spillOwner) loading.current = null;
    });
  };
  const revealSpilled = useCallback(() => revealRef.current(), []);
  const pinLatest = useMemo(
    () =>
      createPinScheduler(
        () => {
          const el = scroller.current;
          if (el && shouldPinLatest(followBottom.current, userMoved.current)) pinToLatest(el);
        },
        {
          frame: (run) => requestAnimationFrame(run),
          cancelFrame: (handle) => cancelAnimationFrame(handle),
        },
      ),
    [],
  );
  const toggleSetup = useCallback(() => setSetupOpen((value) => !value), []);
  const openSetup = useCallback(() => setSetupOpen(true), []);
  const working = session ? vendorTurnWorking(session) : false;
  const project = desk.projects.find((item) => item.id === session?.projectId);
  const localCwd = primaryFolder(project, desk.folderExists)?.path ?? "";
  const cwd = session ? callerExecutionFolder(session, localCwd) : localCwd;
  const roots = useMemo(() => (cwd ? [cwd] : []), [cwd]);
  const fileRoots = roots;
  const fileRootKey = cwd;
  const writesKey = useMemo(() => (session ? projectWritesKey([session]) : ""), [session?.messages]);
  const edits = useMemo(() => {
    if (!session || !editsIdle) return extraEdits;
    return mergeEdits(projectEdits([session], roots), extraEdits);
  }, [session?.id, writesKey, roots, extraEdits, editsIdle]);
  const viewer = useSessionViewer(sessionId, cwd, session?.previewUsed);
  const { open: viewerOpen, refreshViewer } = viewer;
  const previewPath = useRef<string | undefined>(undefined);
  const previewLoadedAt = useRef(0);
  previewPath.current = viewer.asset?.path;
  previewLoadedAt.current = viewer.asset?.loadedAt ?? 0;
  const [hiddenPreview, setHiddenPreview] = useState<{ path: string; loadedAt: number } | null>(null);
  useLayoutEffect(() => { setChatStage(null); }, [sessionId]);
  const blenderOn = presetOn(session?.presets, "blender");
  const previewWatch = (viewerOpen || blenderOn) && viewer.ready;

  useEffect(() => {
    if (!sessionId || !cwd || !previewWatch) return;
    const folder = viewerWatchFolder(cwd);
    void window.workhorse?.viewerWatchStart?.(sessionId, folder);
    return () => {
      void window.workhorse?.viewerWatchStop?.(sessionId);
    };
  }, [sessionId, previewWatch, cwd]);

  useEffect(() => {
    setHiddenPreview(null);
  }, [sessionId]);

  useEffect(() => {
    const off = window.workhorse?.onViewerFileChanged?.((event) => {
      if (event.sessionId !== sessionId) return;
      const fmt = event.format as ViewerAsset["format"];
      if (!["glb", "gltf", "png", "jpg"].includes(fmt)) return;
      // A delete must not open the path. If it was the open file, clear the preview.
      if (event.type === "removed") {
        if (samePreviewPath(previewPath.current, event.path)) {
          setHiddenPreview({ path: event.path, loadedAt: previewLoadedAt.current });
        }
        return;
      }
      refreshViewer({ ...previewAsset(event.path, fmt), loadedAt: Date.now(), scopeRoot: event.scopeRoot }, event.initial);
    });
    return () => off?.();
  }, [sessionId, cwd, refreshViewer]);

  const inlineMessages = useMemo(
    () => (session ? omitQueuedUserMessages(session.messages, session.queue) : []),
    [session?.messages, session?.queue],
  );
  inlineRef.current = inlineMessages;
  const transcriptMessages = useMemo(() => {
    if (!session || spilled?.owner !== spillOwner) return inlineMessages;
    return mergeTranscriptRows(inlineMessages, spilled.sidecar) ?? inlineMessages;
  }, [inlineMessages, session?.id, spillOwner, spilled]);
  const blocks = session ? transcriptGrouper.current.group(transcriptMessages) : [];
  const nearby = useMemo(
    () => recentTranscriptText(transcriptMessages),
    [transcriptMessages],
  );
  const place = useMemo(() => readingPlace(sessionId), [sessionId]);
  const landing = useSyncExternalStore(subscribeSearchLanding, () => searchLanding(sessionId), () => undefined);
  const target = useMemo(() => landing ? resultTurn(blocks, landing.messageId, transcriptMessages) : -1,
    [landing, blocks, transcriptMessages]);
  const [missingResult, setMissingResult] = useState(false);
  useEffect(() => {
    if (!landing || target >= 0) return;
    if (session?.transcriptOffloaded) revealSpilled();
    // An index can lead a pending load, or refer to an edit that has disappeared.
    const timeout = window.setTimeout(() => {
      if (searchLanding(sessionId) !== landing) return;
      finishSearchLanding(landing);
      setMissingResult(true);
    }, 5_000);
    return () => window.clearTimeout(timeout);
  }, [sessionId, session?.transcriptOffloaded, landing, target, revealSpilled]);
  useEffect(() => {
    if (!missingResult) return;
    const timeout = window.setTimeout(() => setMissingResult(false), 4_000);
    return () => window.clearTimeout(timeout);
  }, [missingResult]);
  useEffect(() => { setMissingResult(false); }, [sessionId]);
  useEffect(() => { if (landing) setMissingResult(false); }, [landing]);
  const range = target >= 0
    ? windowAtTurn(blocks.length, target)
    : readingWindow(blocks, place, transcriptPaintStart(blocks.length));
  const { from: paintFrom, to: paintTo } = range;
  const shownBlocks = blocks.slice(paintFrom, paintTo);
  const unread = unreadTurns(blocks, place.cursor);
  const pauseFollowing = (thread: HTMLElement, turns?: ReturnType<typeof measureTurns>) => {
    if (!followBottom.current) return;
    followBottom.current = false;
    followLatestClass(thread, false);
    place.range = range;
    place.cursor = markRead(blocks);
    rememberAnchor(place, thread, turns);
    repaint();
  };
  const resumeFollowing = () => {
    followBottom.current = true;
    userMoved.current = false;
    place.cursor = undefined;
    place.search = undefined;
    place.anchor = undefined;
    place.range = undefined;
    if (scroller.current) {
      followLatestClass(scroller.current, true);
      scroller.current.querySelector("[data-search-hit]")?.removeAttribute("data-search-hit");
    }
    pinLatest.request();
    repaint();
  };
  const firstTurn = (element: HTMLElement) => {
    pauseFollowing(element);
    place.range = windowAtTurn(blocks.length, 0);
    place.anchor = { id: turnId(blocks[0]), top: 28 };
    repaint();
  };
  useDeskCheck(command => {
    if (command === "setup-show" || command === "setup-hide") { setSetupOpen(command === "setup-show"); return true; }
    if (!scroller.current || !blocks.length) return false;
    if (command === "history-home") { firstTurn(scroller.current); return true; }
    if (command === "history-latest") { resumeFollowing(); return true; }
    return false;
  });
  const noteScrollIntent = () => {
    userMoved.current = true;
    window.clearTimeout(scrollTimer.current);
    // A wheel against the edge or on an inner code pane may produce no scroll.
    scrollTimer.current = window.setTimeout(() => {
      userMoved.current = false;
      if (followBottom.current) pinLatest.request();
    }, 160);
  };
  const onTranscriptScroll = (el: HTMLDivElement) => {
    const delta = el.scrollTop - scrollTop.current;
    scrollTop.current = el.scrollTop;
    if (filling.current || Math.abs(delta) < 0.5) return;
    const atBottom = paintTo === blocks.length && pinnedToLatest(el, 3);
    // Arrow keys, a dragged scrollbar and accessibility controls also scroll.
    const intentional = userMoved.current || (delta < 0 && !atBottom);
    if (!intentional && !followBottom.current && atBottom) return;
    if (userMoved.current) noteScrollIntent();
    const follow = followLatestTurn({ following: followBottom.current, atBottom, userInitiated: intentional });
    if (follow) {
      if (!followBottom.current) resumeFollowing();
      return;
    }
    const turns = measureTurns(el);
    if (followBottom.current) pauseFollowing(el, turns);
    else rememberAnchor(place, el, turns);
    const above = countTurnsAboveViewport(turns, 0);
    if (delta < 0 && shouldLoadEarlierWindow({
      hasEarlier: paintFrom > 0,
      loading: filling.current,
      atBottom,
      turnsAboveViewport: above,
      lookahead: TRANSCRIPT_LOOKAHEAD,
      scrollTop: el.scrollTop,
      leadPx: TRANSCRIPT_LEAD_PX,
    })) {
      const from = nextTranscriptPaintStart(paintFrom, TRANSCRIPT_PAINT_CHUNK);
      place.range = transcriptWindow(blocks.length, from, Math.min(paintTo, from + TRANSCRIPT_LIMIT));
    } else if (delta > 0 && paintTo < blocks.length && pinnedToLatest(el, TRANSCRIPT_LEAD_PX)) {
      place.range = transcriptWindow(blocks.length, paintFrom, paintTo + TRANSCRIPT_PAINT_CHUNK);
    } else {
      return;
    }
    filling.current = true;
    repaint();
  };
  const hiddenPaths = session ? hiddenByChat[session.id] : undefined;
  const visible = useMemo(
    () => edits.filter((item) => !(hiddenPaths ?? []).some((path) => sameEditPath(path, item.path))),
    [edits, hiddenPaths],
  );
  const displayEdits = visible.length > 0 ? visible : heldEdits;
  const editKey = editListKey(edits);
  const liveOpen = open
    ? (displayEdits.find((item) => sameEditPath(item.path, open.path)) ?? open)
    : null;
  editsBarOpenRef.current = editsBarOpen;
  heldEditsRef.current = heldEdits;

  useLayoutEffect(() => {
    paneOwner.current = session?.id;
    switchBrowserOwner(session?.id);
    setOpen(null);
    setOpenFiles([]);
    previewSeen.current = false;
    setFileOut(false);
    setExtraEdits([]);
    setWorkshopOpen(false);
    setWorkshopOut(false);
    setHeldEdits([]);
    setEditsBarOpen(false);
    setStats({});
    fetchedStats.current = {};
    setEditsIdle(false);
    const idle = requestAnimationFrame(() => setEditsIdle(true));
    return () => {
      reviewRequest.current++;
      cancelAnimationFrame(idle);
    };
  }, [session?.id]);

  useEffect(() => {
    if (!workshopOut) return;
    const exit = window.setTimeout(() => {
      setWorkshopOpen(false);
      setWorkshopOut(false);
    }, 240);
    return () => window.clearTimeout(exit);
  }, [workshopOut]);

  useEffect(() => {
    fetchedStats.current = {};
  }, [fileRootKey]);

  useEffect(() => {
    if (visible.length > 0) {
      if (editsBarExit.current) window.clearTimeout(editsBarExit.current);
      setHeldEdits(visible);
      if (editsBarOpenRef.current) return;
      const frame = requestAnimationFrame(() => setEditsBarOpen(true));
      return () => cancelAnimationFrame(frame);
    }
    const dismissed = edits.length > 0;
    if (!dismissed && heldEditsRef.current.length === 0) return;
    const hideAfter = dismissed ? 0 : 400;
    const start = window.setTimeout(() => {
      setEditsBarOpen(false);
      editsBarExit.current = window.setTimeout(() => setHeldEdits([]), 200);
    }, hideAfter);
    return () => {
      window.clearTimeout(start);
      window.clearTimeout(editsBarExit.current);
    };
  }, [visible, edits.length]);

  useEffect(() => {
    const api = window.workhorse;
    if (!api?.editStats || edits.length === 0) return;
    const paths = edits.map((item) => item.path);
    return startEditStatsHarvest({
      items: edits,
      getFetched: () => fetchedStats.current,
      rootKey: fileRootKey,
      roots: fileRoots,
      editStats: (files, folders, created) => api.editStats(files, folders, created),
      onChunk: (next, stale) => {
        fetchedStats.current = markStatsFetched(fetchedStats.current, stale, fileRootKey);
        setStats((previous) => holdEditStats(previous, next, paths));
      },
    });
  }, [editKey, fileRootKey, session?.id]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    userMoved.current = false;
    landedAt.current = performance.now();
    followBottom.current = !place.cursor;
    if (place.region === "transcript" && !document.querySelector("[aria-modal=true]")) {
      el.focus({ preventScroll: true });
    }
    return () => {
      window.clearTimeout(scrollTimer.current);
      pinLatest.stop();
    };
  }, [place, pinLatest]);

  // Paint the requested window and compensate for its measured heights before
  // showing it. A page trimmed from the opposite end must never change this Y.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const previous = el.style.scrollBehavior;
    el.style.scrollBehavior = "auto";
    sizeThread(el);
    filling.current = false;
    if (landing && target >= 0) {
      const block = blocks[target];
      const id = turnId(block);
      const turn = mountedTurns(el).find(node => node.dataset.turnId === id);
      if (turn) {
        followBottom.current = false;
        userMoved.current = false;
        place.cursor ??= markRead(blocks);
        place.range = range;
        const step = resultStep(block, landing.messageId);
        place.search = step ? { turn: id, step } : undefined;
        place.anchor = { id, top: 24, body: !step && block.type === "reply", step };
        if (step) rememberWorkedOpen(sessionId, id, true);
        settleAnchor(place, el);
        if (!step) rememberAnchor(place, el);
        el.querySelector("[data-search-hit]")?.removeAttribute("data-search-hit");
        turn.setAttribute("data-search-hit", "");
        el.focus({ preventScroll: true });
        finishSearchLanding(landing);
      }
    } else if (shouldPinLatest(followBottom.current, userMoved.current)) {
      pinToLatest(el);
    } else if (!followBottom.current) {
      place.range = range;
      settleAnchor(place, el);
    }
    // A short first page on a tall screen has no scrollbar to trigger paging.
    if (paintFrom > 0 && el.scrollHeight <= el.clientHeight + 1 && shownBlocks.length < TRANSCRIPT_LIMIT) {
      place.range = transcriptWindow(blocks.length, nextTranscriptPaintStart(paintFrom), paintTo);
      repaint();
    }
    followLatestClass(el, followBottom.current);
    if (!followBottom.current || !userMoved.current) scrollTop.current = el.scrollTop;
    el.style.scrollBehavior = previous;
  }, [place, paintFrom, paintTo, landing, target, editsBarOpen]);

  // A stream is many commits a frame. One pin per frame is enough, and it
  // keeps the forced layout off the token path.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    followLatestClass(el, followBottom.current);
    if (shouldPinLatest(followBottom.current, userMoved.current)) pinLatest.request();
  }, [session?.messages, session?.status, editsBarOpen, pinLatest]);

  useEffect(() => () => pinLatest.stop(), [pinLatest]);

  useLayoutEffect(() => {
    const thread = scroller.current;
    const content = stack.current;
    const wrap = pane.current?.querySelector(".composer-wrap");
    if (!thread || typeof ResizeObserver === "undefined") return;
    let skipPin = false;
    let skipClear = 0;
    const holdOffPin = () => {
      skipPin = true;
      if (skipClear) window.clearTimeout(skipClear);
      skipClear = window.setTimeout(() => {
        skipPin = false;
        skipClear = 0;
      }, 700);
    };
    const onToggle = (event: Event) => {
      const node = event.target;
      if (!(node instanceof HTMLElement)) return;
      if (!node.classList.contains("work-pop") && !node.classList.contains("work-fold")) return;
      if (node.dataset.autoOpen === "1") {
        delete node.dataset.autoOpen;
        if (shouldPinLatest(followBottom.current, userMoved.current)) pinToLatest(thread);
        return;
      }
      if (!shouldHoldPinForFold(performance.now() - landedAt.current)) return;
      holdOffPin();
    };
    const onOpenDetail = (event: Event) => {
      const node = event.target;
      if (!(node instanceof Element)) return;
      if (!node.closest(".tool-line-btn") && !node.closest(".work-pop") && !node.closest(".work-fold")) return;
      holdOffPin();
    };
    let seenWrap = 0;
    let seenClient = 0;
    let seenScroll = 0;
    let composerHold = false;
    let holdFrame = 0;
    const pin = () => {
      const wrapH = wrap instanceof HTMLElement ? wrap.offsetHeight : 0;
      const composerDelta = seenWrap === 0 ? 0 : wrapH - seenWrap;
      const contentDelta = seenScroll === 0 ? 0 : thread.scrollHeight - seenScroll;
      const viewportDelta = seenClient === 0 ? 0 : seenClient - thread.clientHeight;
      const hold = seenWrap !== 0 && composerResizeShouldHold({ composerDelta, contentDelta, viewportDelta });
      if (hold) {
        composerHold = true;
        if (holdFrame) window.cancelAnimationFrame(holdFrame);
        holdFrame = window.requestAnimationFrame(() => {
          composerHold = false;
          holdFrame = 0;
        });
      }
      // Resizing the draft must not restack the thread. sizeThread shrinks the
      // min-height, and a short message pinned to that bottom walks up with
      // every new line. A second observation in this frame has no composer
      // delta left, and pinning that pass is the snap back down.
      const typing = hold || (composerHold && contentDelta <= Math.max(0, viewportDelta) + 2);
      if (!typing) sizeThread(thread);
      seenWrap = wrapH;
      seenClient = thread.clientHeight;
      seenScroll = thread.scrollHeight;
      if (!followBottom.current) {
        if (userMoved.current && Math.abs(thread.scrollTop - scrollTop.current) >= 0.5) return;
        settleAnchor(place, thread);
        scrollTop.current = thread.scrollTop;
        return;
      }
      if (skipPin) return;
      if (typing) return;
      composerHold = false;
      if (shouldPinLatest(followBottom.current, userMoved.current)) pinLatest.request();
    };
    const observer = new ResizeObserver(pin);
    thread.addEventListener("toggle", onToggle, true);
    thread.addEventListener("click", onOpenDetail, true);
    observer.observe(thread);
    if (content) observer.observe(content);
    if (wrap instanceof HTMLElement) observer.observe(wrap);
    const settle = [0, 180, 420].map((ms) =>
      window.setTimeout(() => {
        if (shouldPinLatest(followBottom.current, userMoved.current)) pinToLatest(thread);
      }, ms),
    );
    return () => {
      observer.disconnect();
      thread.removeEventListener("toggle", onToggle, true);
      thread.removeEventListener("click", onOpenDetail, true);
      if (skipClear) window.clearTimeout(skipClear);
      if (holdFrame) window.cancelAnimationFrame(holdFrame);
      for (const timer of settle) window.clearTimeout(timer);
    };
  }, [session?.id]);

  useEffect(() => {
    const col = pane.current?.querySelector(".session-col");
    if (!(col instanceof HTMLElement)) return;
    const notices = col.querySelector(".session-notices");
    const pin = () => {
      pinNoticesDock(col, notices instanceof HTMLElement ? notices : null);
    };
    pin();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(pin);
    observer.observe(col);
    if (notices instanceof HTMLElement) observer.observe(notices);
    return () => observer.disconnect();
  }, [session?.id]);

  const browser = useSessionBrowserSnap();
  const ownsPane = paneOwner.current === session?.id;
  useEffect(() => {
    if (!ownsPane || !browser.host) return;
    openBrowserPages(openFiles.map(file => ({ id: filePageId(file.path), title: file.name })), false);
  }, [ownsPane, browser.host, openFiles]);
  useEffect(() => {
    if (!ownsPane || !viewerOpen) return;
    const focus = !previewSeen.current;
    previewSeen.current = true;
    openBrowserPage({ id: "preview", title: viewer.asset ? previewFileName(viewer.asset.path) : "3D" }, focus);
  }, [ownsPane, viewerOpen, viewer.asset]);
  useEffect(
    () =>
      subscribeBrowserClose((id, all) => {
        if (id.startsWith("file:")) {
          setOpenFiles((current) => all ? (current.length ? [] : current) : current.filter((file) => filePageId(file.path) !== id));
          setOpen((current) => (all || (current && filePageId(current.path) === id) ? null : current));
        }
        if (id === "preview") viewer.close();
        if (id === "review") reviewRequest.current++;
        if (id === "media") clearPaneMedia();
      }),
    [viewer],
  );
  useEffect(() => subscribeBrowserAdd((kind) => browserAddRef.current(kind)), []);

  if (!session) return null;
  function recoveryFor(id: string) {
    const messages = session?.messages;
    if (!messages) return;
    for (let i = messages.findIndex(row => row.id === id) - 1; i >= 0; i--) {
      const row = messages[i];
      if (row.role === "user") return row.text.trim() ? () => sendMarksToChat(row.text) : undefined;
      if (row.role === "assistant" && !row.kind) return;
    }
  }
  const crewNames = crewNamesFromTitles((session.lineup?.rows ?? []).map((row) => row.title));
  const previewInBrowser = browser.host && browser.preview;
  const terminalInBrowser = ownsPane && browser.host && browser.terminal;
  const activeFile = openFiles.find((file) => filePageId(file.path) === browser.activeId) ?? null;
  const liveActive = activeFile
    ? (displayEdits.find((item) => sameEditPath(item.path, activeFile.path)) ?? activeFile)
    : null;
  const rememberFile = (file: ProjectEdit) => {
    setOpenFiles((current) => {
      const known = current.find((item) => item.path === file.path);
      if (!known) return [...current, file];
      return current.map((item) => (item === known ? { ...item, ...file, kind: file.kind ?? item.kind } : item));
    });
  };
  const revealFile = (file: ProjectEdit) => {
    const id = filePageId(file.path);
    if (browser.open && browser.host && browser.activeId === id) {
      closeBrowserPage(id);
      return;
    }
    setActivityOpen(false);
    setActivityOut(false);
    setFileOut(false);
    setOpen(file);
    if (!browser.host) return;
    rememberFile(file);
    openBrowserPage({ id, title: file.name });
  };
  const openReceiptFile = (filePath: string) => {
    const existing = displayEdits.find((item) => sameEditPath(item.path, filePath));
    revealFile(
      existing ?? {
        path: filePath,
        name: fileNameFromPath(filePath),
        folder: fileFolderFromPath(filePath, roots),
        edits: 1,
        at: Date.now(),
        provider: session.provider,
        customBotId: session.customBotId,
      },
    );
  };
  const reviewChanges = () => {
    const request = ++reviewRequest.current;
    if (!cwd || !window.workhorse?.listGitChanges) {
      setPaneNote("This chat isn't in a project. Link a folder, then Review lists the changed files.");
      openBrowserPage({ id: "review", title: "Review" });
      return;
    }
    setPaneNote("Looking for changed files…");
    openBrowserPage({ id: "review", title: "Review" });
    void window.workhorse.listGitChanges(cwd).then((changes) => {
      // Another chat or Review, or the user closed the request while Git was working.
      if (request !== reviewRequest.current) return;
      const latest = getSessionBrowserSnap();
      const focus = latest.open && latest.activeId === "review";
      const found = changes.map<ProjectEdit>((change) => ({
        path: change.path,
        name: fileNameFromPath(change.path),
        folder: fileFolderFromPath(change.path, roots),
        edits: 1,
        at: Date.now(),
        provider: session.provider,
        customBotId: session.customBotId,
      }));
      setExtraEdits((current) => mergeEdits(current, found));
      if (found.length === 0) {
        setPaneNote("No changed files in this folder.");
        return;
      }
      openBrowserPages(found.map(file => ({ id: filePageId(file.path), title: file.name })), focus);
      closeBrowserPage("review");
      if (focus) {
        setFileOut(false);
        setOpen(found[0]);
      }
      setOpenFiles((current) => {
        // Tab identity is the exact path. Similar suffixes can belong to different files.
        const next = new Map(current.map(file => [file.path, file]));
        for (const file of found) next.set(file.path, { ...next.get(file.path), ...file });
        return [...next.values()];
      });
    }).catch(() => {
      if (request === reviewRequest.current) setPaneNote("Could not read the changed files. Check the folder and try Review again.");
    });
  };
  const openTerminalTab = () => openBrowserPage({ id: "terminal", title: "Terminal" });
  const openPreviewTab = () => {
    if (viewerOpen) {
      openBrowserPage({ id: "preview", title: viewer.asset ? previewFileName(viewer.asset.path) : "3D" });
      return;
    }
    desk.retainChatPreview(sessionId);
    viewer.show();
    openBrowserPage({ id: "preview", title: viewer.asset ? previewFileName(viewer.asset.path) : "3D" });
  };
  // Opening or closing a page must never reset a vendor session.
  const openBlenderTab = () => openBrowserPage({ id: "blender", title: "Blender" });
  const closeFilePane = () => {
    if (browser.host && browser.activeId.startsWith("file:")) {
      closeBrowserPage(browser.activeId);
      return;
    }
    if (!open || fileOut) return;
    if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setOpen(null);
      setFileOut(false);
      return;
    }
    setFileOut(true);
  };
  const closeWorkshopPane = () => {
    if (!workshopOpen || workshopOut) return;
    workshopToggle.current?.focus();
    if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setWorkshopOpen(false);
      setWorkshopOut(false);
      return;
    }
    setWorkshopOut(true);
  };
  const closeActivityPane = () => {
    if (!activityOpen || activityOut) return;
    if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setActivityOpen(false);
      setActivityOut(false);
      return;
    }
    setActivityOut(true);
  };
  const openActivity = () => {
    setWorkshopOpen(false);
    setWorkshopOut(false);
    setOpen(null);
    setFileOut(false);
    setActivityOut(false);
    setActivityOpen(true);
  };
  const toggleActivity = () => {
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = pressActivityHeader({ open: activityOpen, closing: activityOut }, reduced);
    if (next.open && !next.closing) {
      openActivity();
      return;
    }
    setActivityOpen(next.open);
    setActivityOut(next.closing);
  };
  const browserOpen = browser.open;
  const dismissFile = (file: ProjectEdit) => {
    setHiddenByChat((current) => {
      const existing = current[session.id] ?? [];
      if (existing.some((path) => sameEditPath(path, file.path))) return current;
      return { ...current, [session.id]: [...existing, file.path] };
    });
    if (open && sameEditPath(open.path, file.path)) closeFilePane();
  };
  browserAddRef.current = (kind) => {
    if (kind === "review") reviewChanges();
    else if (kind === "terminal") openTerminalTab();
    else if (kind === "preview") openPreviewTab();
    else if (kind === "blender") openBlenderTab();
    else if (kind === "visualize") openBrowserPage({ id: "visualize", title: "Visualize" });
    else selectBrowserPage("workshop");
  };
  const openFile = (file: ProjectEdit) => {
    if (!browser.host && open && sameEditPath(open.path, file.path)) {
      closeFilePane();
      return;
    }
    revealFile(file);
  };
  const liveIndex = working ? lastReplyIndex(blocks) : -1;
  const suggestIndex = working ? -1 : lastReplyIndex(blocks);
  const liveBlock = liveIndex >= 0 ? blocks[liveIndex] : undefined;
  const talking =
    liveBlock && liveBlock.type === "reply" ? talkingToSummary(liveBlock.tools) : "";

  return (
    <FileOpenProvider
      roots={fileRoots}
      provider={session.provider}
      nearby={nearby}
      onAttach={attachFileToChat}
      onOpen={(file) => {
        const known = edits.find((item) => sameEditPath(item.path, file.path));
        const next = known ? { ...file, kind: file.kind ?? known.kind } : file;
        if (!browser.host && open && sameEditPath(open.path, next.path)) {
          closeFilePane();
          return;
        }
        setWorkshopOpen(false);
        setWorkshopOut(false);
        revealFile(next);
      }}
    >
    <MediaPaintProvider resetKey={session.id}>
    <PhotoEditProvider>
    <section
      className={`session${open && !browser.host ? " has-file" : ""}${workshopOpen ? " has-workshop" : ""}${activityOpen ? " has-activity" : ""}${viewerOpen && !previewInBrowser ? " has-viewer" : ""}`}
      ref={pane}
      style={
        open || workshopOpen || activityOpen
          ? {
              ...(open ? { ["--file-pane" as string]: `${fileWidth}px` } : {}),
              ...(workshopOpen ? { ["--workshop-pane" as string]: `${workshopWidth}px` } : {}),
              ...(activityOpen ? { ["--activity-pane" as string]: `${activityWidth}px` } : {}),
            }
          : undefined
      }
    >
      <div className="session-col">
      <header className="session-header slim">
        <div className="session-header-left">
          <ChatSpend />
          <div className="session-status">
            {headline && <span className={session.status === "needs-input" ? "live-pill wait" : "live-pill"} data-turn-phase={receipt.phase} role="status">
              {headline}
              {receipt.requestedAt && headline === "Waiting for response" &&
                <ResponseWait key={receipt.requestedAt} since={receipt.requestedAt} />}
            </span>}
            <ChildNeedsPill onOpenActivity={openActivity} />
            {talking ? <span className="peer-live">{talking}</span> : null}
          </div>
        </div>
        <div className="session-header-tools">
          <ActivityHeaderButton open={activityOpen && !activityOut} onToggle={toggleActivity} />
          <button
            className={browserHeaderClass(browserOpen)}
            type="button"
            aria-pressed={browserOpen}
            data-browser-toggle
            ref={browserToggle}
            title={browserOpen ? "Hide the browser" : browser.hidden ? "Show the browser" : "Open the browser"}
            onClick={pressHeaderBrowser}
          >
            Browser
          </button>
          {browser.undoLast ? (
            <button className="tiny" type="button" title="Reopen the last closed New tab"
              onClick={() => { browserToggle.current?.focus({ preventScroll: true }); undoBrowserClose(); }}>
              Undo close
            </button>
          ) : null}
          <ContextMeter />
        </div>
      </header>
      <div
        className={`transcript${place.cursor ? "" : " follow-latest"}${editsBarOpen ? " has-changes" : ""}`}
        ref={scroller}
        role="region"
        aria-label="Conversation"
        tabIndex={0}
        onFocusCapture={() => { place.region = "transcript"; }}
        onWheel={event => { if (event.deltaY && !event.ctrlKey) noteScrollIntent(); }}
        onTouchMove={noteScrollIntent}
        onPointerDown={event => {
          if (event.target === event.currentTarget) noteScrollIntent();
        }}
        onKeyDown={event => {
          if (event.target === event.currentTarget && !event.shiftKey) {
            if (event.key === "End" && place.cursor) {
              event.preventDefault();
              resumeFollowing();
              return;
            }
            if (event.key === "Home" && paintFrom > 0) {
              event.preventDefault();
              firstTurn(event.currentTarget);
              return;
            }
          }
          if (["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "].includes(event.key)) {
            noteScrollIntent();
          }
        }}
        onClickCapture={event => {
          if (event.target instanceof Element && event.target.closest("summary, .tool-line-btn, .subagent-open")) {
            if (place.search) {
              place.search = undefined;
              rememberAnchor(place, event.currentTarget);
              repaint();
            }
            pauseFollowing(event.currentTarget);
          }
        }}
        onScroll={event => onTranscriptScroll(event.currentTarget)}
      >
        <div className="transcript-stack" ref={stack} key={session.id}>
        <div className="transcript-fill" aria-hidden="true" />
        {shownBlocks.map((block, offset) => {
          const index = paintFrom + offset;
          if (block.type === "user") {
            return (
              <UserTurn
                key={block.message.id}
                message={block.message}
                cwd={cwd}
                vendorSessionId={session.vendorSessionId}
              />
            );
          }
          if (block.type === "system") {
            const historical = Boolean(session.lineup && block.message.createdAt < session.lineup.startedAt);
            const canSummarize =
              !historical && index === blocks.length - 1 &&
              !working &&
              !(session.queue?.length) &&
              lineupIsTerminal(session.lineup) &&
              lineupJoinHasActionableRow(session.lineup);
            return (
              <SystemTurn
                key={block.message.id}
                block={block}
                crewNames={crewNames}
                historical={historical}
                cwd={cwd}
                vendorSessionId={session.vendorSessionId}
                onSummarize={canSummarize ? () => desk.summarizeLineup(session.id) : undefined}
              />
            );
          }
          const live = working && index === liveIndex;
          return (
            <AssistantTurn
              key={block.assistant.id}
              sessionId={session.id}
              search={place.search?.turn === block.assistant.id ? place.search : undefined}
              block={block}
              live={live}
              provider={session.provider}
              model={session.model}
              customBotId={session.customBotId}
              settings={desk.settings}
              cwd={cwd}
              vendorSessionId={session.vendorSessionId}
              onFork={desk.forkFrom}
              onOpenFile={openReceiptFile}
              onOpenThread={desk.selectSession}
              onRevealSpilled={revealSpilled}
              onUsePrompt={!block.assistant.turnFailed && index === suggestIndex ? sendMarksToChat : undefined}
              recover={block.assistant.turnFailed && !working ? recoveryFor(block.assistant.id) : undefined}
            />
          );
        })}
        </div>
      </div>
      {missingResult ? (
        <div className="transcript-jump">
          <span role="status">That search result is no longer visible.</span>
        </div>
      ) : place.cursor && (
        <div className="transcript-jump">
          <button type="button" onClick={() => {
            resumeFollowing();
            scroller.current?.focus({ preventScroll: true });
          }}>
            <span aria-hidden="true">↓</span> Jump to latest
            {unread > 0 && <span className="transcript-count">{unread} new</span>}
          </button>
        </div>
      )}
      <div className={`session-edits-slot${editsBarOpen ? " open" : ""}${setupOpen ? " away" : ""}`}>
        <div className="session-edits">
          {displayEdits.length > 0 ? (
            <EditedList
              compact
              label="Changes"
              edits={displayEdits}
              stats={stats}
              onOpen={openFile}
              onDismiss={dismissFile}
            />
          ) : null}
        </div>
      </div>
      {canPlaceInProject(session) && <PlaceInProject session={session} />}
      {(session.scheduledRuns ?? []).some((run) => run.status === "pending" || run.status === "queued" || run.status === "running") ? (
        <div className="session-schedules" aria-label="Scheduled runs">
          <span className="section-label">Background</span>
          {(session.scheduledRuns ?? [])
            .filter((run) => run.status === "pending" || run.status === "queued" || run.status === "running")
            .map((run) => (
              <span key={run.id} title={run.prompt}>
                {run.status === "pending" ? new Date(run.dueAt).toLocaleString() : run.status} · {run.prompt}
              </span>
            ))}
        </div>
      ) : null}
      <div className="session-notices">
        <VendorTasksStrip
          tasks={session.vendorTasks}
          onStop={session.status === "running" || session.status === "needs-input" ? (taskId) => desk.stopVendorTask(session.id, taskId) : undefined}
          onDismiss={(taskId) => desk.dismissVendorTask(session.id, taskId)}
        />
        <BackgroundBrowserStrip
          sessions={session.backgroundBrowsers}
          onStop={(id) => {
            void window.workhorse?.backgroundBrowserStop?.(id);
          }}
        />
        <ChatPresence session={session} />
        <CrewTray key={session.id} />
        <GoalBar />
        <WatchBanners onSwitchModel={openSetup} setupOpen={setupOpen} />
      </div>
      {setupOpen && <SessionSetup onClose={() => setSetupOpen(false)} />}
      <Composer
        key={session.id}
        dropRoot={pane}
        setupOpen={setupOpen}
        onToggleSetup={toggleSetup}
        stage={stageForSession(chatStage, session.id)}
      />
      </div>
      {open && !browser.host ? (
        <aside
          className={`session-file${fileOut ? " out" : ""}`}
          style={{ width: fileWidth }}
          aria-label="Open file"
          onAnimationEnd={(event) => {
            if (event.target !== event.currentTarget || !fileOut) return;
            setOpen(null);
            setFileOut(false);
          }}
        >
          <SplitHandle
            value={fileWidth}
            onChange={(next) => setFileWidth(clampPaneWidth(next, FILE_PANE))}
            min={FILE_PANE.min}
            max={FILE_PANE.max}
            reset={FILE_PANE.fallback}
            invert
            label="Resize file pane"
          />
          <FileViewer file={liveOpen ?? open} roots={fileRoots} onClose={closeFilePane} />
        </aside>
      ) : null}
      {workshopOpen ? (
        <aside
          className={`session-workshop${workshopOut ? " out" : ""}`}
          style={{ width: workshopWidth }}
          aria-label="Workshop"
          inert={workshopOut}
          onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); closeWorkshopPane(); } }}
          onAnimationEnd={(event) => {
            if (event.target !== event.currentTarget || event.animationName !== "workshop-pane-out" || !workshopOut) return;
            setWorkshopOpen(false);
            setWorkshopOut(false);
          }}
        >
          <SplitHandle
            value={workshopWidth}
            onChange={(next) => setWorkshopWidth(clampPaneWidth(next, WORKSHOP_PANE))}
            min={WORKSHOP_PANE.min}
            max={WORKSHOP_PANE.max}
            reset={WORKSHOP_PANE.fallback}
            invert
            label="Resize workshop pane"
          />
          <Suspense fallback={null}>
            <WorkshopPanel
              sessionId={session.id}
              enabledIds={session.workshopPacks ?? EMPTY_WORKSHOP_PACKS}
              onClose={closeWorkshopPane}
            />
          </Suspense>
        </aside>
      ) : null}
      {activityOpen ? (
        <aside
          className={`session-activity${activityOut ? " out" : ""}`}
          style={{ width: activityWidth }}
          aria-label="Activity"
          inert={activityOut}
          onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); closeActivityPane(); } }}
          onAnimationEnd={(event) => {
            if (event.target !== event.currentTarget || event.animationName !== "activity-pane-out" || !activityOut) return;
            const done = finishActivityHeaderClose({ open: activityOpen, closing: activityOut });
            setActivityOpen(done.open);
            setActivityOut(done.closing);
          }}
        >
          <SplitHandle
            value={activityWidth}
            onChange={(next) => setActivityWidth(clampPaneWidth(next, ACTIVITY_PANE))}
            min={ACTIVITY_PANE.min}
            max={ACTIVITY_PANE.max}
            reset={ACTIVITY_PANE.fallback}
            invert
            label="Resize activity pane"
          />
          <ActivityPanel
            edits={displayEdits}
            stats={stats}
            onOpenFile={(edit) => {
              closeActivityPane();
              openFile(edit);
            }}
            onClose={closeActivityPane}
          />
        </aside>
      ) : null}
      {terminalInBrowser && browser.slot && cwd
        ? createPortal(
            <TerminalTab key={JSON.stringify([session.id, cwd])} sessionId={session.id} cwd={cwd} visible={browser.open && browser.activeId === "terminal"} />,
            browser.slot,
          )
        : null}
      {browser.host && browser.activeId === "terminal" && browser.slot && !cwd
        ? createPortal(
            <section className="browser-notice" aria-label="Terminal">
              <strong>Terminal</strong>
              <p>This chat isn't in a project. Link a folder and the shell starts there.</p>
            </section>,
            browser.slot,
          )
        : null}
      {browser.host && browser.activeId === "review" && browser.slot
        ? createPortal(
            <section className="browser-notice" aria-label="Review">
              <strong>Review</strong>
              <p>{paneNote || "No changed files."}</p>
            </section>,
            browser.slot,
          )
        : null}
      {liveActive && browser.slot
        ? createPortal(
            <FileViewer key={liveActive.path} file={liveActive} roots={fileRoots} onClose={closeFilePane} />,
            browser.slot,
          )
        : null}
      {browser.host && browser.activeId === "blender" && browser.slot
        ? createPortal(
            <section className="blender-page" aria-label="Blender">
              <header>
                <strong>Blender</strong>
                <button className="tiny" type="button" disabled={session.status !== "idle"} onClick={() => desk.setChatPreset("blender", !blenderOn)}>
                  {blenderOn ? "Turn off" : "Turn on"}
                </button>
              </header>
              <p>Blender is {blenderOn ? "on" : "off"} for this chat. Closing the tab keeps this setting.</p>
              {session.status !== "idle" ? <p>Wait for the current turn to finish before changing Blender.</p> : null}
            </section>,
            browser.slot,
          )
        : null}
      {ownsPane && !browser.hidden && browser.host && browser.activeId === "media" && browser.slot
        ? createPortal(<PaneMedia />, browser.slot)
        : null}
      {ownsPane && !browser.hidden && browser.host && browser.activeId === "visualize" && browser.slot
        ? createPortal(
            <VisualizePane
              title={session.title}
              chatText={visualChatExcerpt(session.messages)}
              projects={desk.projects}
              files={displayEdits.slice(0, 40).map((file) => ({ path: file.path, name: file.name }))}
              roots={fileRoots}
              stored={session.visualize}
              status={session.status}
              lastAssistant={(() => {
                const message = [...session.messages].reverse().find((item) => item.role === "assistant" && item.text?.trim());
                return message ? { id: message.id, text: message.text } : null;
              })()}
              onStored={(next) => desk.setSessionVisual(session.id, next)}
              onDiagramSpoke={(messageId, text) => desk.noteDiagramReply(session.id, messageId, text)}
              onOpenChat={(chatId) => {
                desk.selectSession(chatId);
              }}
              onSendToChat={(chatId, text) => {
                desk.selectSession(chatId);
                desk.send(text, { sessionId: chatId });
              }}
              onSendToProject={(projectId, text) => {
                const chatId = desk.openProjectAgent(projectId);
                if (chatId) desk.send(text, { sessionId: chatId });
              }}
              onSend={(text, vendorText) => {
                desk.send(text, { sessionId: session.id, vendorText });
              }}
              onOpenSource={(path) => {
                const known = edits.find((item) => sameEditPath(item.path, path));
                revealFile(known ?? {
                  path,
                  name: path.split(/[\\/]/).pop() || path,
                  folder: "",
                  edits: 0,
                  at: Date.now(),
                  provider: session.provider,
                });
              }}
            />,
            browser.slot,
          )
        : null}
      {ownsPane && !browser.hidden && previewInBrowser && browser.activeId === "preview" && browser.slot
        ? createPortal(
            <Suspense fallback={null}>
              <ViewerPanel
                sessionId={session.id}
                asset={
                  viewer.asset &&
                  hiddenPreview &&
                  samePreviewPath(hiddenPreview.path, viewer.asset.path) &&
                  viewer.asset.loadedAt === hiddenPreview.loadedAt
                    ? null
                    : viewer.asset
                }
                annotations={viewer.annotations}
                onAnnotation={viewer.addAnnotation}
                onSendMarks={sendMarksToChat}
                onClearMarks={viewer.clearMarks}
                onOpenFile={() => { desk.retainChatPreview(sessionId); void viewer.openFile(); }}
                onClose={viewer.close}
                onStatus={viewer.onStatus}
                canMark={viewer.ready}
              />
            </Suspense>,
            browser.slot,
          )
        : null}
      {viewerOpen && !previewInBrowser ? (
        <aside className="session-viewer" aria-label="3D preview">
          <Suspense fallback={null}>
            <ViewerPanel
              sessionId={session.id}
              asset={
                viewer.asset &&
                hiddenPreview &&
                samePreviewPath(hiddenPreview.path, viewer.asset.path) &&
                viewer.asset.loadedAt === hiddenPreview.loadedAt
                  ? null
                  : viewer.asset
              }
              annotations={viewer.annotations}
              onAnnotation={viewer.addAnnotation}
              onSendMarks={sendMarksToChat}
              onClearMarks={viewer.clearMarks}
              onOpenFile={() => { desk.retainChatPreview(sessionId); void viewer.openFile(); }}
              onClose={viewer.close}
              onStatus={viewer.onStatus}
              canMark={viewer.ready}
            />
          </Suspense>
          {viewer.error ? <p role="alert">{viewer.error}</p> : null}
        </aside>
      ) : null}
    </section>
    </PhotoEditProvider>
    </MediaPaintProvider>
    </FileOpenProvider>
  );
}

import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
import { TerminalPane } from "./TerminalPane";
const WorkshopPanel = lazy(() =>
  import("./WorkshopPanel").then((mod) => ({ default: mod.WorkshopPanel })),
);
import { browserHeaderClass, closeBrowser, closeBrowserPage, closeBrowserPages, openBrowserPage, pressHeaderBrowser, selectBrowserPage, subscribeBrowserAdd, subscribeBrowserClose, useBrowserSnap, type BrowserAdd } from "./pane-browser";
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

const SCROLL_SLACK = 96;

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
}: {
  sessionId: string;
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
        block={block}
        peeled={peeled}
        startedAt={block.assistant.createdAt}
        workedMs={block.assistant.workedMs}
        live={live}
        onOpenThread={onOpenThread}
        onRevealSpilled={onRevealSpilled}
      />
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

export function SessionPane() {
  const desk = useStoreSelector(selectSessionPaneDesk, sameSessionPaneDesk);
  const session = desk.session;
  const [setupOpen, setSetupOpen] = useState(false);
  const [open, setOpen] = useState<ProjectEdit | null>(null);
  const [openFiles, setOpenFiles] = useState<ProjectEdit[]>([]);
  const browserAddRef = useRef<(kind: BrowserAdd) => void>(() => {});
  const previewSeen = useRef(false);
  const terminalSeen = useRef(false);
  const [fileOut, setFileOut] = useState(false);
  const [fileWidth, setFileWidth] = useState(() => FILE_PANE.fallback);
  const [extraEdits, setExtraEdits] = useState<ProjectEdit[]>([]);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [paneNote, setPaneNote] = useState("");
  const [workshopOpen, setWorkshopOpen] = useState(false);
  const [workshopOut, setWorkshopOut] = useState(false);
  const workshopToggle = useRef<HTMLButtonElement>(null);
  const [workshopWidth, setWorkshopWidth] = useState(() => WORKSHOP_PANE.fallback);
  const [activityOpen, setActivityOpen] = useState(false);
  const [activityOut, setActivityOut] = useState(false);
  const [activityWidth, setActivityWidth] = useState(() => ACTIVITY_PANE.fallback);
  const [chatStage, setChatStage] = useState<{ id: number; text?: string; attachPaths?: string[] } | null>(null);
  const stageSeq = useRef(0);

  const sendMarksToChat = useCallback((text: string) => {
    stageSeq.current += 1;
    setChatStage({ id: stageSeq.current, text });
  }, []);
  const attachFileToChat = useCallback((filePath: string) => {
    stageSeq.current += 1;
    setChatStage({ id: stageSeq.current, attachPaths: [filePath] });
  }, []);
  const [hiddenByChat, setHiddenByChat] = useState<Record<string, string[]>>({});
  const [stats, setStats] = useState<Record<string, { added: number; deleted: number }>>({});
  const fetchedStats = useRef<Record<string, string>>({});
  const [heldEdits, setHeldEdits] = useState<ProjectEdit[]>([]);
  const [editsBarOpen, setEditsBarOpen] = useState(false);
  const [editsIdle, setEditsIdle] = useState(false);
  const [paint, setPaint] = useState({ id: "", from: 0 });
  const scroller = useRef<HTMLDivElement>(null);
  const stack = useRef<HTMLDivElement>(null);
  const lastThreadSize = useRef<{ el: HTMLElement | null; height: number; editsOpen: boolean }>({
    el: null,
    height: -1,
    editsOpen: false,
  });
  const followBottom = useRef(true);
  const userMoved = useRef(false);
  const landedSession = useRef<string | undefined>(undefined);
  const landedAt = useRef(0);
  if (landedSession.current !== session?.id) {
    landedSession.current = session?.id;
    landedAt.current = performance.now();
    followBottom.current = true;
    userMoved.current = false;
  }
  const filling = useRef(false);
  const pane = useRef<HTMLElement>(null);
  const editsBarExit = useRef<number | undefined>(undefined);
  const editsBarOpenRef = useRef(false);
  const heldEditsRef = useRef<ProjectEdit[]>([]);
  const transcriptGrouper = useRef(createTranscriptGrouper());
  const [spilled, setSpilled] = useState<{ id: string; sidecar: TranscriptSidecar } | null>(null);
  const inlineRef = useRef<ChatMessage[]>([]);
  const spilledRef = useRef(spilled);
  spilledRef.current = spilled;
  const revealRef = useRef<() => void>(() => undefined);
  revealRef.current = () => {
    const current = session;
    if (!current?.transcriptSidecar || !current.transcriptOffloaded) return;
    if (spilledRef.current?.id === current.id) return;
    const sessionId = current.id;
    const inline = inlineRef.current;
    void window.workhorse?.loadTranscript?.(sessionId).then((sidecar) => {
      if (!sidecar || sidecar.sessionId !== sessionId) return;
      if (!mergeTranscriptRows(inline, sidecar)) return;
      setSpilled({ id: sessionId, sidecar });
    }).catch(() => undefined);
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
  const sessionId = session?.id ?? "";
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
    if (!session || spilled?.id !== session.id) return inlineMessages;
    return mergeTranscriptRows(inlineMessages, spilled.sidecar) ?? inlineMessages;
  }, [inlineMessages, session?.id, spilled]);
  const blocks = session ? transcriptGrouper.current.group(transcriptMessages) : [];
  const nearby = useMemo(
    () => recentTranscriptText(transcriptMessages),
    [transcriptMessages],
  );
  const paintFrom =
    paint.id === sessionId && paint.from < blocks.length
      ? paint.from
      : transcriptPaintStart(blocks.length);
  const shownBlocks = blocks.slice(paintFrom);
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

  useEffect(() => {
    setOpen(null);
    setOpenFiles([]);
    closeBrowserPages("file:");
    closeBrowserPage("terminal");
    closeBrowserPage("preview");
    closeBrowserPage("blender");
    closeBrowserPage("media");
    closeBrowserPages("start");
    closeBrowserPage("workshop");
    previewSeen.current = false;
    terminalSeen.current = false;
    setFileOut(false);
    setExtraEdits([]);
    setTerminalOpen(false);
    setWorkshopOpen(false);
    setWorkshopOut(false);
    setHeldEdits([]);
    setEditsBarOpen(false);
    setStats({});
    fetchedStats.current = {};
    setEditsIdle(false);
    const idle = requestAnimationFrame(() => setEditsIdle(true));
    return () => cancelAnimationFrame(idle);
  }, [session?.id]);

  useEffect(() => {
    filling.current = false;
    setPaint({ id: sessionId, from: transcriptPaintStart(blocks.length) });
  }, [sessionId]);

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

  useEffect(() => {
    followBottom.current = true;
    userMoved.current = false;
  }, [session?.id]);

  // Opening a chat and paging in an older window must land on this paint.
  // A session change pins before paint. scroll-behavior stays auto for that write so it cannot slide, then the previous value comes back.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (landedSession.current !== session?.id) {
      landedSession.current = session?.id;
      followBottom.current = true;
      userMoved.current = false;
    }
    followLatestClass(el, followBottom.current);
    const pin = shouldPinLatest(followBottom.current, userMoved.current);
    if (!pin) {
      sizeThread(el);
      lastThreadSize.current = { el, height: el.clientHeight, editsOpen: editsBarOpen };
      filling.current = false;
      return;
    }
    const previous = el.style.scrollBehavior;
    el.style.scrollBehavior = "auto";
    sizeThread(el);
    lastThreadSize.current = { el, height: el.clientHeight, editsOpen: editsBarOpen };
    el.scrollTop = el.scrollHeight;
    filling.current = false;
    const frame = requestAnimationFrame(() => {
      el.style.scrollBehavior = previous;
    });
    return () => {
      cancelAnimationFrame(frame);
      el.style.scrollBehavior = previous;
    };
  }, [session?.id, paintFrom]);

  // A stream is many commits a frame. One pin per frame is enough, and it
  // keeps the forced layout off the token path.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const height = el.clientHeight;
    if (
      lastThreadSize.current.el !== el ||
      lastThreadSize.current.height !== height ||
      lastThreadSize.current.editsOpen !== editsBarOpen
    ) {
      sizeThread(el);
      lastThreadSize.current = { el, height, editsOpen: editsBarOpen };
    }
    followLatestClass(el, followBottom.current);
    if (shouldPinLatest(followBottom.current, userMoved.current)) pinLatest.request();
  }, [session?.messages, session?.status, editsBarOpen, pinLatest]);

  useEffect(() => () => pinLatest.stop(), [pinLatest]);

  useEffect(() => {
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

  const browser = useBrowserSnap();
  useEffect(() => {
    if (!browser.host) return;
    for (const file of openFiles) openBrowserPage({ id: filePageId(file.path), title: file.name }, false);
  }, [browser.host, openFiles]);
  useEffect(() => {
    if (!viewerOpen) return;
    const focus = !previewSeen.current;
    previewSeen.current = true;
    openBrowserPage({ id: "preview", title: viewer.asset ? previewFileName(viewer.asset.path) : "3D" }, focus);
  }, [viewerOpen, viewer.asset]);
  useEffect(() => {
    if (!terminalOpen) return;
    const focus = !terminalSeen.current;
    terminalSeen.current = true;
    openBrowserPage({ id: "terminal", title: "Terminal" }, focus);
  }, [terminalOpen]);
  useEffect(
    () =>
      subscribeBrowserClose((id) => {
        if (id.startsWith("file:")) {
          setOpenFiles((current) => current.filter((file) => filePageId(file.path) !== id));
          setOpen((current) => (current && filePageId(current.path) === id ? null : current));
        }
        if (id === "preview") viewer.close();
        if (id === "terminal") setTerminalOpen(false);
        if (id === "blender") desk.setChatPreset("blender", false);
        if (id === "media") clearPaneMedia();
      }),
    [viewer, desk],
  );
  useEffect(() => subscribeBrowserAdd((kind) => browserAddRef.current(kind)), []);

  if (!session) return null;
  const crewNames = crewNamesFromTitles((session.lineup?.rows ?? []).map((row) => row.title));
  const previewInBrowser = browser.host && browser.pages.some((page) => page.id === "preview");
  const terminalInBrowser = browser.host && browser.pages.some((page) => page.id === "terminal");
  const activeFile = openFiles.find((file) => filePageId(file.path) === browser.activeId) ?? null;
  const liveActive = activeFile
    ? (displayEdits.find((item) => sameEditPath(item.path, activeFile.path)) ?? activeFile)
    : null;
  const rememberFile = (file: ProjectEdit) => {
    setOpenFiles((current) => {
      const known = current.find((item) => sameEditPath(item.path, file.path));
      if (!known) return [...current, file];
      return current.map((item) => (sameEditPath(item.path, file.path) ? { ...item, ...file, kind: file.kind ?? item.kind } : item));
    });
  };
  const revealFile = (file: ProjectEdit) => {
    const id = filePageId(file.path);
    if (browser.host && browser.activeId === id) {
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
    if (!cwd || !window.workhorse?.listGitChanges) {
      setPaneNote("This chat isn't in a project. Link a folder, then Review lists the changed files.");
      openBrowserPage({ id: "review", title: "Review" });
      return;
    }
    void window.workhorse.listGitChanges(cwd).then((changes) => {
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
        openBrowserPage({ id: "review", title: "Review" });
        return;
      }
      closeBrowserPage("review");
      setFileOut(false);
      setOpen(found[0]);
      setOpenFiles((current) => {
        const next = [...current];
        for (const file of found) {
          const index = next.findIndex((item) => sameEditPath(item.path, file.path));
          if (index === -1) next.push(file);
          else next[index] = { ...next[index], ...file };
        }
        return next;
      });
      found.forEach((file, index) => openBrowserPage({ id: filePageId(file.path), title: file.name }, index === 0));
    });
  };
  const openTerminalTab = () => {
    if (browser.host && browser.activeId === "terminal") {
      closeBrowserPage("terminal");
      return;
    }
    if (browser.host && terminalInBrowser) {
      selectBrowserPage("terminal");
      return;
    }
    if (!cwd) {
      openBrowserPage({ id: "terminal", title: "Terminal" });
      return;
    }
    setTerminalOpen(true);
  };
  const openPreviewTab = () => {
    if (browser.host && browser.activeId === "preview") {
      closeBrowserPage("preview");
      return;
    }
    if (viewerOpen) {
      selectBrowserPage("preview");
      openBrowserPage({ id: "preview", title: viewer.asset ? previewFileName(viewer.asset.path) : "3D" });
      return;
    }
    desk.retainChatPreview(sessionId);
    viewer.show();
    openBrowserPage({ id: "preview", title: viewer.asset ? previewFileName(viewer.asset.path) : "3D" });
  };
  const openBlenderTab = () => {
    if (browser.host && browser.activeId === "blender") {
      closeBrowserPage("blender");
      return;
    }
    if (!blenderOn) desk.setChatPreset("blender", true);
    openBrowserPage({ id: "blender", title: "Blender" });
  };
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
  const browserOpen = browser.pages.length > 0 || browser.workshop;
  const openBrowser = () => {
    pressHeaderBrowser();
  };
  const toggleBrowser = () => {
    if (browserOpen) closeBrowser();
    else openBrowser();
  };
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
            {session.status === "needs-input" && <span className="live-pill wait">Needs you</span>}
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
            title={browserOpen ? "Close the browser" : "Open the browser"}
            onClick={toggleBrowser}
          >
            Browser
          </button>
          <ContextMeter />
        </div>
      </header>
      <div
        className={`transcript follow-latest${editsBarOpen ? " has-changes" : ""}`}
        ref={scroller}
        onWheel={() => {
          userMoved.current = true;
        }}
        onTouchMove={() => {
          userMoved.current = true;
        }}
        onScroll={() => {
          const el = scroller.current;
          if (!el) return;
          const atBottom = pinnedToLatest(el, userMoved.current ? 8 : SCROLL_SLACK);
          followBottom.current = followLatestTurn({
            following: followBottom.current,
            atBottom,
            userInitiated: userMoved.current,
          });
          followLatestClass(el, followBottom.current);
          if (followBottom.current) {
            userMoved.current = false;
            return;
          }
          const from = paint.id === sessionId ? paint.from : 0;
          const content = stack.current;
          if (!content || filling.current || from <= 0) return;
          const above = countTurnsAboveViewport(
            Array.from(content.querySelectorAll(".turn"), (node) => ({
              bottom: node.getBoundingClientRect().bottom,
            })),
            el.getBoundingClientRect().top,
          );
          if (
            shouldLoadEarlierWindow({
              hasEarlier: true,
              loading: filling.current,
              atBottom,
              turnsAboveViewport: above,
              lookahead: TRANSCRIPT_LOOKAHEAD,
              scrollTop: el.scrollTop,
              leadPx: TRANSCRIPT_LEAD_PX,
            })
          ) {
            filling.current = true;
            setPaint({ id: sessionId, from: nextTranscriptPaintStart(from, TRANSCRIPT_PAINT_CHUNK) });
          }
        }}
      >
        <div className="transcript-stack" ref={stack}>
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
              onUsePrompt={index === suggestIndex ? sendMarksToChat : undefined}
            />
          );
        })}
        </div>
      </div>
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
          onStop={(taskId) => desk.stopVendorTask(session.id, taskId)}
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
        stage={chatStage}
      />
      {project && terminalOpen && cwd && !terminalInBrowser ? <TerminalPane sessionId={session.id} cwd={cwd} onClose={() => setTerminalOpen(false)} /> : null}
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
      {terminalInBrowser && browser.activeId === "terminal" && browser.slot && cwd
        ? createPortal(
            <TerminalPane sessionId={session.id} cwd={cwd} onClose={() => closeBrowserPage("terminal")} />,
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
                <button className="tiny" type="button" aria-pressed={blenderOn} onClick={() => desk.setChatPreset("blender", !blenderOn)}>
                  {blenderOn ? "On" : "Off"}
                </button>
              </header>
              <p>On hands Blender to the next turn. Off leaves it closed.</p>
            </section>,
            browser.slot,
          )
        : null}
      {browser.host && browser.activeId === "media" && browser.slot
        ? createPortal(<PaneMedia />, browser.slot)
        : null}
      {browser.host && browser.activeId === "visualize" && browser.slot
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
      {previewInBrowser && browser.activeId === "preview" && browser.slot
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

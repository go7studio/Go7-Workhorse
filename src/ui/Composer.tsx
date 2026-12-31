import { collectAudio, discardAudio, finishAudio, releaseTracks, restartDictation, stopRecognition } from "../lib/mic-session";
import { restorePrompt } from "../lib/send-ownership";
import { useDeskCheck } from "../lib/desk-check";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { commandsForSession, composerEnterAction, filterPalette, highlightedSlashCommand, insertSlashCommand, logicalSlashDraft, presentSlashDraft, SLASH_MARK, slashBubbleCommand, slashBubbleLabel, slashDraftParts, slashFillSuffix, slashTokenAtCaret, spaceAroundSlashBubbles } from "../lib/commands";
import { takeComposerDrive, subscribeComposerDrive, type ComposerStage } from "../lib/composer-drive";
import { applyPaste } from "../lib/edit-menu";
import { draftSelection, readingPlace } from "../lib/reading-place";
import {
  collectDroppedFiles,
  dataTransferLooksLikeFiles,
  droppedFromDiskPaths,
  droppedFromPickerFile,
  filesFromClipboard,
  folderChipLabel,
  folderPathsFromAttachments,
  groupAttachments,
  imageSrc,
  isPicture,
  attachmentLabel,
  MAX_IMAGES,
  mergeAttachments,
  readChatAttachment,
  type DroppedFile,
} from "../lib/images";
import { vendorTurnWorking } from "../lib/crew-live";
import { folderKey } from "../lib/project";
import { uid } from "../lib/id";
import { wrapMarkdown } from "../lib/markdown";
import { deskInk } from "../lib/settings";
import { formatChatSidebar } from "../lib/session";
import {
  spawnPickerRows,
  selectOnlySpawnAllowlistTarget,
  toggleSpawnAllowlistTarget,
  orchestrateChipLabel,
  spawnAllowlistActive,
  type SpawnPickerRow,
} from "../lib/spawn-allowlist";
import { vendorLeftoverBadge } from "../lib/orchestration-ui";
import { useStoreSelector, type Store } from "../lib/store";
import { sameComposerDesk, selectComposerDesk } from "../lib/store-select";
import type { ChatImage, CrewMode, Settings } from "../lib/types";
import { announceInfoTip, InfoPop, subscribeInfoTips, type InfoAnchor } from "./InfoTip";
import { SlashText } from "./SlashText";
import { isMediaNote, MediaFocus, MediaNoteCard, noteIsParked, videoNoteFor } from "./MediaFocus";
import { parkMediaNote, usePhotoEdit } from "./PhotoEdit";
import { crewModeLabel, hasCrewMode, orderedCrewModes, toggleCrewMode } from "../lib/workhorse-rules";
import {
  beginVoiceDraft,
  composerEscapeAction,
  composerFieldPlaceholder,
  joinVoiceDraft,
  listenBarScales,
  listeningDeviceLabel,
  mergeVoiceHypothesis,
  LOCAL_SPEECH_CAPABILITY,
  MAC_SPEECH_PRIVACY_URL,
  WINDOWS_SPEECH_PRIVACY_URL,
  osSpeechGaveUp,
  pickLocalSpeechHost,
  pickSpeechEngine,
  speechEngineAfterOsStartFailure,
} from "../../electron/mic-host";

const SLASH_TIP_ID = "composer-slash-bubble";

type SpeechRec = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: {
    resultIndex: number;
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
  }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
};

function speechRecognitionCtor(): (new () => SpeechRec) | null {
  const w = window as Window & {
    SpeechRecognition?: new () => SpeechRec;
    webkitSpeechRecognition?: new () => SpeechRec;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

export function keepsComposerKey(el: Pick<Element, "closest">, key: string): boolean {
  if (el.closest("input, textarea, select, [contenteditable='true'], [data-keep-keys], " +
    ".terminal-pane, [role='dialog'], [role='menu']")) return true;
  // Document capture runs first. Preserve Space activation and normal type-to-focus after chat selection.
  return key === " " && Boolean(el.closest("button, a[href], summary, [role='tab'], [role='button'], .transcript"));
}

export function isComposerTypeToFocus(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing?: boolean;
}): boolean {
  if (event.isComposing || event.key === "Dead") return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (event.key === " ") return true;
  return event.key.length === 1;
}

/** Half the session pane; empty or unknown height stays one line. */
export function composerMaxHeightPx(paneHeight: number): number {
  if (!Number.isFinite(paneHeight) || paneHeight <= 0) return 24;
  return Math.max(24, Math.round(paneHeight * 0.5));
}

/** Distance from the session column bottom to the top of the composer dock (queue, thumbs, field). */
export function pinComposerInput(col: { getBoundingClientRect: () => { bottom: number }; style: { setProperty: (name: string, value: string) => void } }, dock: { getBoundingClientRect: () => { top: number } }): number {
  const bottom = Math.max(0, Math.round(col.getBoundingClientRect().bottom - dock.getBoundingClientRect().top));
  col.style.setProperty("--composer-input", `${bottom}px`);
  return bottom;
}

export function fitComposerField(el: HTMLTextAreaElement, value: string, paneHeight?: number): void {
  if (!value) {
    el.style.height = "";
    el.style.overflowY = "";
    return;
  }
  const pane = paneHeight ?? (el.closest(".session-col") as HTMLElement | null)?.clientHeight ?? 0;
  const cap = composerMaxHeightPx(pane);
  // A scrollbar during the measure wraps an extra line, the next measure
  // drops it, and the field (and the transcript above it) bounce.
  el.style.overflowY = "hidden";
  el.style.height = "0px";
  const needed = el.scrollHeight;
  const next = Math.min(needed, cap);
  el.style.height = `${next}px`;
  el.style.overflowY = needed > cap ? "auto" : "hidden";
}

/** A blank field is no ceiling. Only a positive number caps a mission. */
export function missionCapValue(raw: string): number | undefined {
  const value = Number(raw.trim());
  if (!raw.trim() || !Number.isFinite(value) || value <= 0) return undefined;
  return value;
}

function CrewModeIcon({ mode, size = 12 }: { mode: CrewMode; size?: number }) {
  if (mode === "mission") {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none">
        <path d="M4.2 2.4v11.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M4.2 3.1h7.4L9.4 6.4l2.2 3.3H4.2z" fill="currentColor" />
      </svg>
    );
  }
  if (mode === "debug") {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none">
        <circle cx="6.7" cy="6.7" r="3.8" stroke="currentColor" strokeWidth="1.5" />
        <path d="m9.5 9.5 3.4 3.4M4.7 6.7h4M6.7 4.7v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="3.4" r="1.7" fill="currentColor" />
      <circle cx="3.4" cy="12.6" r="1.7" fill="currentColor" />
      <circle cx="12.6" cy="12.6" r="1.7" fill="currentColor" />
      <path
        d="M8 5.2v2.1M8 7.3 4.4 11.1M8 7.3l3.6 3.8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function selectSpawnPlans(store: Store) {
  return {
    grok: store.grokPlan,
    codex: store.codexPlan,
    claude: store.claudePlan,
    cursor: store.cursorPlan,
    gemini: store.geminiPlan,
    custom: store.customPlans,
  };
}

function sameSpawnPlans(a: ReturnType<typeof selectSpawnPlans>, b: ReturnType<typeof selectSpawnPlans>) {
  return a.grok === b.grok && a.codex === b.codex && a.claude === b.claude &&
    a.cursor === b.cursor && a.gemini === b.gemini && a.custom === b.custom;
}

function SpawnAllowlistMenu({
  settings,
  spawnRows,
  spawnFiltered,
  spawnAllowlist,
  setSpawnAllowlist,
}: {
  settings: Settings;
  spawnRows: SpawnPickerRow[];
  spawnFiltered: boolean;
  spawnAllowlist: string[] | undefined;
  setSpawnAllowlist: (ids: string[] | undefined) => void;
}) {
  const plans = useStoreSelector(selectSpawnPlans, sameSpawnPlans);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  return (
    <div className="composer-plus-menu composer-spawn-menu" role="menu">
      <button
        type="button"
        className="plus-row"
        role="menuitemcheckbox"
        aria-checked={!spawnFiltered}
        onClick={() => setSpawnAllowlist(undefined)}
      >
        <span className="spawn-check" aria-hidden="true">{!spawnFiltered ? "✓" : ""}</span>
        <span className="plus-copy">
          <strong>All bots</strong>
          <em>Default for a new chat</em>
        </span>
      </button>
      <hr />
      {spawnRows.length === 0 ? (
        <p className="composer-spawn-empty">Connect a vendor in Settings → LLMs.</p>
      ) : (
        spawnRows.map((row) => {
          const wholeChecked = !spawnFiltered || Boolean(spawnAllowlist?.includes(row.id));
          const childModels = row.models ?? [];
          const hasScopedSelection =
            spawnFiltered &&
            !wholeChecked &&
            Boolean(
              spawnAllowlist?.some((entry) =>
                childModels.some((m) => entry.toLowerCase() === m.id.toLowerCase()),
              ),
            );
          const checkedModelCount = childModels.filter(
            (m) =>
              !spawnFiltered ||
              Boolean(spawnAllowlist?.includes(row.id)) ||
              Boolean(
                spawnAllowlist?.some((entry) => entry.toLowerCase() === m.id.toLowerCase()),
              ),
          ).length;
          const isMixed = !wholeChecked && childModels.length > 0 && checkedModelCount > 0;
          const ariaChecked: boolean | "mixed" = wholeChecked ? true : isMixed ? "mixed" : false;
          const isOpen = childModels.length > 0 && (expanded[row.id] ?? hasScopedSelection);
          const leftover = vendorLeftoverBadge(row.id, plans, settings);
          return (
            <div key={row.id} className="spawn-group">
              <div className="spawn-row-wrap">
                <button
                  type="button"
                  className="plus-row"
                  role="menuitemcheckbox"
                  aria-checked={ariaChecked}
                  onClick={() =>
                    setSpawnAllowlist(toggleSpawnAllowlistTarget(spawnAllowlist, row.id, spawnRows))
                  }
                >
                  <span className="spawn-check" aria-hidden="true">
                    {wholeChecked ? "✓" : isMixed ? "–" : ""}
                  </span>
                  <span className="plus-copy">
                    <strong>{row.name}</strong>
                  </span>
                  {leftover ? <span className="spawn-leftover">{leftover}</span> : null}
                </button>
                {childModels.length > 0 ? (
                  <button
                    type="button"
                    className="spawn-expand-btn"
                    aria-label={isOpen ? `Hide ${row.name} models` : `Show ${row.name} models`}
                    aria-expanded={isOpen}
                    onClick={() =>
                      setExpanded((prev) => ({ ...prev, [row.id]: !isOpen }))
                    }
                  >
                    {isOpen ? "▾" : "▸"}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="spawn-only-btn"
                  title={`Use only ${row.name}`}
                  onClick={() =>
                    setSpawnAllowlist(selectOnlySpawnAllowlistTarget(row.id, spawnRows))
                  }
                >
                  Only
                </button>
              </div>
              {isOpen ? childModels.map((modelRow) => {
                const modelChecked =
                  !spawnFiltered ||
                  Boolean(spawnAllowlist?.includes(row.id)) ||
                  Boolean(
                    spawnAllowlist?.some((entry) => entry.toLowerCase() === modelRow.id.toLowerCase()),
                  );
                return (
                  <div key={modelRow.id} className="spawn-row-wrap">
                    <button
                      type="button"
                      className="plus-row spawn-model-row"
                      role="menuitemcheckbox"
                      aria-checked={modelChecked}
                      onClick={() =>
                        setSpawnAllowlist(
                          toggleSpawnAllowlistTarget(spawnAllowlist, modelRow.id, spawnRows),
                        )
                      }
                    >
                      <span className="spawn-check" aria-hidden="true">
                        {modelChecked ? "✓" : ""}
                      </span>
                      <span className="plus-copy">
                        <strong>{modelRow.name}</strong>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="spawn-only-btn"
                      title={`Use only ${modelRow.name}`}
                      onClick={() =>
                        setSpawnAllowlist(selectOnlySpawnAllowlistTarget(modelRow.id, spawnRows))
                      }
                    >
                      Only
                    </button>
                  </div>
                );
              }) : null}
            </div>
          );
        })
      )}
    </div>
  );
}

export const Composer = memo(function Composer({
  setupOpen,
  onToggleSetup,
  dropRoot,
  stage,
}: {
  setupOpen?: boolean;
  onToggleSetup?: () => void;
  dropRoot?: RefObject<HTMLElement | null>;
  stage?: ComposerStage | null;
}) {
  const {
    session,
    send,
    cancelRun,
    dropQueued,
    steerQueued,
    watchRestore,
    clearWatchRestore,
    settings,
    setComposerDraft,
    setCrewMode,
    setMissionCaps,
    setSpawnAllowlist,
    linkSessionFolder,
    unlinkSessionFolder,
    deskSkills,
  } = useStoreSelector(selectComposerDesk, sameComposerDesk);
  const ink = session ? deskInk(session, settings) : undefined;
  const running = session ? vendorTurnWorking(session) : false;
  const queue = session?.queue ?? [];
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const lastQueue = useRef<{ id: string; at: number } | null>(null);
  const pressEnterRef = useRef<(alt: boolean, meta: boolean, highlight?: number) => void>(() => {});
  const [value, setValue] = useState(() => session?.composerDraft ?? "");
  const place = useMemo(() => readingPlace(session?.id ?? ""), [session?.id]);
  const [caret, setCaret] = useState(() => draftSelection(place, value.length).start);
  const [images, setImages] = useState<ChatImage[]>(() => session?.composerImages ?? []);
  const [over, setOver] = useState(false);
  const [active, setActive] = useState(0);
  const [dismissedSlash, setDismissedSlash] = useState<string | null>(null);
  const [plusOpen, setPlusOpen] = useState(false);
  const [spawnOpen, setSpawnOpen] = useState(false);
  const [crewOpen, setCrewOpen] = useState(false);
  const [crewWidth, setCrewWidth] = useState(0);
  const [shownCrew, setShownCrew] = useState<CrewMode[]>([]);
  const [recording, setRecording] = useState(false);
  const [listenStatus, setListenStatus] = useState("");
  const [listenLevel, setListenLevel] = useState(0);
  const [micChanging, setMicChanging] = useState(false);
  const [micMenuOpen, setMicMenuOpen] = useState(false);
  const [micDevices, setMicDevices] = useState<Array<{ id: string; name: string; default?: boolean }>>([]);
  const [micDeviceName, setMicDeviceName] = useState("");
  const [micDeviceId, setMicDeviceId] = useState("");
  const [preserveVoiceDraft, setPreserveVoiceDraft] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const stagedId = useRef<number | null>(null);
  const recognitionRef = useRef<SpeechRec | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const finalSpeechRef = useRef("");
  const voiceLockRef = useRef(beginVoiceDraft(""));
  const voiceCaretMovedRef = useRef(false);
  const applyingVoiceRef = useRef(false);
  const recordingRef = useRef(false);
  const startingMicRef = useRef(false);
  const dictationRef = useRef(false);
  const micEpoch = useRef(0);
  const openPhoto = usePhotoEdit();
  const [videoEditorId, setVideoEditorId] = useState<string | null>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const crewInner = useRef<HTMLDivElement>(null);
  const sessionId = session?.id;
  const valueRef = useRef(value);
  const imagesRef = useRef(images);
  // A new visit gets a new owner, even when the person switches A → B → A.
  const intake = useMemo(() => ({ sessionId, count: 0 }), [sessionId]);
  const attachmentOwner = useRef(intake);
  attachmentOwner.current = intake;
  const [waitingFor, setWaitingFor] = useState<typeof intake>();
  const readingFiles = waitingFor === intake && intake.count > 0;
  const [attachNotice, setAttachNotice] = useState("");
  const appliedRestore = useRef<typeof watchRestore>(null);
  const caretRef = useRef(caret);
  const paintRef = useRef<HTMLDivElement>(null);
  const slashTipClose = useRef<number | null>(null);
  const [slashTip, setSlashTip] = useState<{ start: number; hint: string; label: string; anchor: InfoAnchor } | null>(null);
  const slashTipRef = useRef(slashTip);
  slashTipRef.current = slashTip;
  valueRef.current = value;
  imagesRef.current = images;

  const extras = useMemo(() => commandsForSession(session, deskSkills), [deskSkills, session]);
  // The exit animation retains the last visible modes. A fresh array on
  // every render would feed its own state update, even on a finished chat.
  const crewModes = useMemo(() => orderedCrewModes(session?.crewModes), [session?.crewModes]);
  const spawnRows = useMemo(() => spawnPickerRows(settings), [settings]);
  const spawnFiltered = spawnAllowlistActive(session?.spawnAllowlist);

  useEffect(() => {
    setCrewOpen(false);
    setCrewWidth(0);
    setShownCrew([]);
    setSlashTip(null);
  }, [sessionId]);

  useEffect(() => subscribeInfoTips((id) => {
    if (id !== SLASH_TIP_ID) setSlashTip(null);
  }), []);

  useEffect(() => {
    const apply = (drive: import("../lib/composer-drive").ComposerDrive) => {
      if (drive.sessionId !== sessionId || !takeComposerDrive(drive.id)) return;
      if (window.workhorse?.development && drive.attachPaths?.length) {
        void stageFiles(droppedFromDiskPaths(drive.attachPaths));
        return;
      }
      valueRef.current = drive.text;
      caretRef.current = drive.caret;
      setValue(drive.text);
      setCaret(drive.caret);
      setDismissedSlash(null);
      setSlashTip(null);
      if (typeof drive.highlight === "number") setActive(drive.highlight);
      window.requestAnimationFrame(() => {
        const el = field.current;
        if (!el) return;
        el.focus({ preventScroll: true });
        el.setSelectionRange(drive.caret, drive.caret);
        if (drive.enter) pressEnterRef.current(false, false, drive.highlight);
        if (!drive.tip) return;
        window.requestAnimationFrame(() => {
          const node = paintRef.current?.querySelector<HTMLElement>("[data-slash-hint]");
          const hint = node?.dataset.slashHint ?? "";
          const start = Number(node?.dataset.slashStart);
          if (!node || !hint || !Number.isFinite(start)) return;
          const box = node.getBoundingClientRect();
          announceInfoTip(SLASH_TIP_ID);
          setSlashTip({
            start,
            hint,
            label: node.dataset.slashLabel || "What is this?",
            anchor: { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height },
          });
        });
      });
    };
    return subscribeComposerDrive(apply);
  }, [sessionId]);

  useEffect(() => {
    if (crewModes.length < 2) setCrewOpen(false);
  }, [crewModes.length]);

  useEffect(() => {
    if (crewModes.length > 0) setShownCrew(crewModes);
  }, [crewModes, sessionId]);

  useEffect(() => {
    const el = crewInner.current;
    const next = crewModes.length === 0 ? 0 : el ? Math.ceil(el.scrollWidth) : 0;
    const frame = window.requestAnimationFrame(() => setCrewWidth(next));
    return () => window.cancelAnimationFrame(frame);
  }, [crewModes, crewOpen, shownCrew, spawnFiltered, session?.spawnAllowlist]);
  const displayCrew = crewModes.length > 0 ? crewModes : shownCrew;
  const crewStacked = displayCrew.length >= 2 && !crewOpen;
  const crewLeaving = crewModes.length === 0 && displayCrew.length > 0;
  const slash = slashTokenAtCaret(value, caret);
  const slashKey = slash ? `${slash.start}:${slash.query}` : "";
  const paletteQuery = slash && dismissedSlash !== slashKey ? slash.query : null;
  const matches = useMemo(
    () => (paletteQuery !== null ? filterPalette(paletteQuery, extras) : []),
    [extras, paletteQuery],
  );
  const open = matches.length > 0;
  const highlighted = highlightedSlashCommand(matches, active);
  const slashFill = slash && caret === slash.end && slash.end === value.length
    ? slashFillSuffix(slash.query, highlighted ? [highlighted] : [])
    : "";
  useDeskCheck(command => {
    const el = field.current;
    if (!el || images.length || readingFiles) return false;
    const sample = "Local draft selection";
    if (command === "history-draft" && (value === "" || value === sample)) { setValue(sample); return true; }
    if (value !== sample) return false;
    if (command === "history-clear") { setValue(""); return true; }
    if (command === "history-select") {
      el.focus({ preventScroll: true });
      el.setSelectionRange(6, 11, "backward");
      return true;
    }
    return false;
  });
  const canSend = !readingFiles && Boolean(value.trim() || images.length);
  const spaced = spaceAroundSlashBubbles(value, extras);
  const shown = presentSlashDraft(value, extras);

  useEffect(() => {
    setActive(0);
  }, [value, paletteQuery]);

  useEffect(() => {
    const dock = wrap.current;
    const col = dock?.closest(".session-col");
    const stack = dock?.querySelector(".composer-dock") ?? dock;
    if (!(col instanceof HTMLElement) || !(stack instanceof HTMLElement)) return;
    const pin = () => pinComposerInput(col, stack);
    pin();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(pin);
    observer.observe(stack);
    observer.observe(col);
    return () => observer.disconnect();
  }, [sessionId]);

  useLayoutEffect(() => {
    if (!sessionId || watchRestore?.sessionId !== sessionId || appliedRestore.current === watchRestore) return;
    appliedRestore.current = watchRestore;
    const next = restorePrompt({ sessionId, text: valueRef.current, images: imagesRef.current }, watchRestore);
    valueRef.current = next.text;
    imagesRef.current = next.images ?? [];
    setValue(next.text);
    setImages(imagesRef.current);
    setComposerDraft(sessionId, next.text, imagesRef.current, true);
    setAttachNotice("Returned an unsent prompt to this draft. Review it before sending.");
    clearWatchRestore();
  }, [watchRestore, clearWatchRestore, sessionId, setComposerDraft]);

  useEffect(() => {
    if (!stage || stage.sessionId !== sessionId || stagedId.current === stage.id) return;
    stagedId.current = stage.id;
    const stageText = stage.text;
    if (stageText) {
      setValue((current) => (current.trim() ? `${current.replace(/\s+$/, "")}\n\n${stageText}` : stageText));
      const el = field.current;
      el?.focus();
      queueMicrotask(() => {
        const node = field.current;
        if (!node) return;
        const end = node.value.length;
        node.setSelectionRange(end, end);
      });
    }
    const attachPaths = stage.attachPaths?.filter((item) => item.trim());
    if (attachPaths && attachPaths.length > 0) {
      void stageFiles(droppedFromDiskPaths(attachPaths));
    }
  }, [stage, sessionId]);

  useEffect(() => {
    const onNote = (event: Event) => {
      const frame = (event as CustomEvent<ChatImage>).detail;
      if (!frame || typeof frame.id !== "string" || typeof frame.data !== "string") return;
      if (!frame.data && !isMediaNote(frame)) return;
      setImages((current) => parkMediaNote(current, frame).slice(0, MAX_IMAGES));
    };
    window.addEventListener("workhorse-media-note", onNote);
    return () => window.removeEventListener("workhorse-media-note", onNote);
  }, []);

  // Update the lightweight sidecar before a second navigation event can
  // reuse this still-empty chat. The store debounces the actual disk write.
  useLayoutEffect(() => {
    if (sessionId) setComposerDraft(sessionId, value, images);
  }, [sessionId, value, images, setComposerDraft]);

  useEffect(() => {
    return () => {
      if (sessionId) setComposerDraft(sessionId, valueRef.current, imagesRef.current, true);
    };
  }, [sessionId, setComposerDraft]);

  // The composer is keyed by chat. Capture the DOM selection before the old
  // textarea disappears, even when focus already moved to the sidebar.
  useLayoutEffect(() => {
    const el = field.current;
    if (!sessionId || !el) return;
    const saved = draftSelection(place, valueRef.current.length);
    if (place.region === "draft" && !document.querySelector("[aria-modal=true]")) {
      el.focus({ preventScroll: true });
    }
    if (el.selectionStart !== saved.start || el.selectionEnd !== saved.end || el.selectionDirection !== saved.direction) {
      el.setSelectionRange(saved.start, saved.end, saved.direction);
    }
    if (el.scrollTop !== saved.scrollTop) el.scrollTop = saved.scrollTop;
    return () => {
      place.selection = {
        length: el.value.length,
        start: el.selectionStart,
        end: el.selectionEnd,
        direction: el.selectionDirection,
        scrollTop: el.scrollTop,
      };
    };
  }, [place, sessionId]);

  useLayoutEffect(() => {
    if (!sessionId) return;
    const onKey = (event: KeyboardEvent) => {
      if (!isComposerTypeToFocus(event) || event.defaultPrevented) return;
      if (event.target instanceof HTMLElement && event.target.isContentEditable) return;
      if (event.target instanceof Element && keepsComposerKey(event.target, event.key)) return;
      const el = field.current;
      if (!el || event.target === el) return;
      event.preventDefault();
      const next = applyPaste({
        value: valueRef.current,
        selectionStart: el.selectionStart,
        selectionEnd: el.selectionEnd,
      }, event.key);
      valueRef.current = next.value;
      caretRef.current = next.caret;
      setValue(next.value);
      setCaret(next.caret);
      el.focus({ preventScroll: true });
      queueMicrotask(() => {
        if (field.current === el && valueRef.current === next.value && caretRef.current === next.caret) {
          el.setSelectionRange(next.caret, next.caret);
        }
      });
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [sessionId]);

  useEffect(() => {
    document.querySelector(".palette button.active")?.scrollIntoView({ block: "nearest" });
  }, [active, matches]);

  useEffect(() => {
    const el = field.current;
    if (!el) return;
    fitComposerField(el, value);
  }, [value]);

  useEffect(() => {
    const el = field.current;
    if (!el) return;
    const pane = el.closest(".session-col");
    if (!(pane instanceof HTMLElement) || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (field.current) fitComposerField(field.current, valueRef.current);
    });
    observer.observe(pane);
    return () => observer.disconnect();
  }, [sessionId]);

  const stillHere = () => Boolean(field.current && attachmentOwner.current === intake);
  const stageFiles = async (files: Promise<Array<File | DroppedFile>> | File[]) => {
    intake.count++;
    setWaitingFor(intake);
    try {
      const rows = await files;
      if (stillHere()) await addFiles(rows);
    } catch { attachFailed(); }
    finally {
      if (--intake.count === 0 && stillHere()) setWaitingFor(undefined);
    }
  };
  const attachFailed = () => {
    if (stillHere()) setAttachNotice("Could not attach the selection. Check the path and permissions, then try again.");
  };

  const addFiles = async (files: Array<File | DroppedFile>) => {
    if (!stillHere()) return;
    const next: ChatImage[] = [];
    const issues = new Set<string>();
    const disk: string[] = [];
    const rows: DroppedFile[] = [];
    for (const item of files) {
      if (!(item instanceof File)) { rows.push(item); continue; }
      const path = window.workhorse?.pathForFile?.(item) || undefined;
      if (path && window.workhorse?.listDropFiles && !item.size) disk.push(path);
      else rows.push(droppedFromPickerFile(item, path));
    }
    if (disk.length) {
      try { rows.push(...await droppedFromDiskPaths(disk)); }
      catch { issues.add("Could not read the selected paths."); }
    }
    for (const dropped of rows) {
      if (!stillHere()) return;
      if (dropped.notice) { issues.add(dropped.notice); continue; }
      try {
        const image = dropped.attachment ?? (dropped.file ? await readChatAttachment(dropped.file, dropped.sourcePath) : null);
        if (!image) { issues.add("Some files were too large or unsupported."); continue; }
        next.push({
          ...image,
          ...(dropped.folder ? { folder: dropped.folder } : {}),
          ...(dropped.folderPath ? { folderPath: dropped.folderPath } : {}),
        });
      } catch { issues.add("Could not read one or more files. Check file permissions."); }
    }
    if (!stillHere()) return;
    const merged = mergeAttachments(imagesRef.current, next);
    if (merged.limited) issues.add(`Only ${MAX_IMAGES} items fit. Check the attached names.`);
    if (next.length) {
      for (const folderPath of folderPathsFromAttachments(merged.items.filter(item => next.includes(item)))) {
        linkSessionFolder(folderPath, sessionId);
      }
      imagesRef.current = merged.items;
      setImages(merged.items);
    } else if (!issues.size) { attachFailed(); return; }
    setAttachNotice([...issues].join(" "));
  };

  const pickCrewMode = (mode: CrewMode) => {
    if (!sessionId) return;
    setCrewMode(toggleCrewMode(session?.crewModes, mode));
  };

  const attachFromMenu = async () => {
    setPlusOpen(false);
    const pick = window.workhorse?.pickAttach;
    if (pick) {
      try {
        const paths = await pick();
        if (!paths.length || !stillHere()) return;
        await stageFiles(droppedFromDiskPaths(paths));
      } catch { attachFailed(); }
      return;
    }
    filePicker.current?.click();
  };

  const pauseDictation = () => {
    if (!dictationRef.current) return;
    dictationRef.current = false;
    void window.workhorse?.micDictateStop?.().catch(() => {});
  };

  const cancelMic = () => {
    micEpoch.current += 1;
    startingMicRef.current = false;
    recordingRef.current = false;
    pauseDictation();
    stopRecognition(recognitionRef.current);
    recognitionRef.current = null;
    discardAudio(recorderRef.current);
    recorderRef.current = null;
    chunksRef.current = [];
    releaseTracks(streamRef.current);
    streamRef.current = null;
  };

  // The next chat mounts with new refs. Release this chat's devices *before*
  // another composer can start using the same native dictation helper.
  useLayoutEffect(() => cancelMic, [sessionId]);

  const openSpawnPicker = () => {
    setPlusOpen(false);
    setSpawnOpen(true);
  };

  useEffect(() => {
    if (!plusOpen) return;
    const onDown = (event: PointerEvent) => {
      const dock = wrap.current;
      if (!(event.target instanceof Node) || !dock) {
        setPlusOpen(false);
        return;
      }
      const attach = dock.querySelector(".composer-attach");
      const menu = dock.querySelector(".composer-plus-menu");
      if (attach?.contains(event.target) || menu?.contains(event.target)) return;
      setPlusOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [plusOpen]);

  useEffect(() => {
    if (!spawnOpen) return;
    const onDown = (event: PointerEvent) => {
      const dock = wrap.current;
      if (!(event.target instanceof Node) || !dock) {
        setSpawnOpen(false);
        return;
      }
      const menu = dock.querySelector(".composer-spawn-menu");
      const gear = dock.querySelector(".composer-crew-gear");
      if (menu?.contains(event.target) || gear?.contains(event.target)) return;
      setSpawnOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [spawnOpen]);

  useEffect(() => {
    if (!micMenuOpen) return;
    const onDown = (event: PointerEvent) => {
      const dock = wrap.current;
      if (!(event.target instanceof Node) || !dock) {
        setMicMenuOpen(false);
        return;
      }
      const menu = dock.querySelector(".composer-mic-menu");
      const caret = dock.querySelector(".composer-mic-device");
      if (menu?.contains(event.target) || caret?.contains(event.target)) return;
      setMicMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [micMenuOpen]);

  useEffect(() => {
    const root = dropRoot?.current ?? wrap.current;
    if (!root) return;
    const hover = (on: boolean) => {
      setOver(on);
      root.classList.toggle("drop-over", on);
    };
    const onDragOver = (event: DragEvent) => {
      if (!dataTransferLooksLikeFiles(event.dataTransfer)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      hover(true);
    };
    const onDragLeave = (event: DragEvent) => {
      if (event.relatedTarget instanceof Node && root.contains(event.relatedTarget)) return;
      hover(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!dataTransferLooksLikeFiles(event.dataTransfer)) return;
      event.preventDefault();
      hover(false);
      void stageFiles(collectDroppedFiles(event.dataTransfer));
    };
    root.addEventListener("dragover", onDragOver);
    root.addEventListener("dragleave", onDragLeave);
    root.addEventListener("drop", onDrop);
    return () => {
      root.removeEventListener("dragover", onDragOver);
      root.removeEventListener("dragleave", onDragLeave);
      root.removeEventListener("drop", onDrop);
    };
  }, [dropRoot, sessionId]);

  const editQueuedPrompt = (id: string) => {
    if (!sessionId) return;
    if (valueRef.current || imagesRef.current.length || intake.count || recordingRef.current ||
        startingMicRef.current || dictationRef.current) {
      setAttachNotice("Finish or clear your draft before editing a queued prompt.");
      return;
    }
    const item = queue.find((row) => row.id === id);
    if (!item) return;
    const text = item.text;
    const nextImages = item.images ?? [];
    lastQueue.current = null;
    valueRef.current = text;
    imagesRef.current = nextImages;
    setAttachNotice("");
    setValue(text);
    setImages(nextImages);
    setComposerDraft(sessionId, text, nextImages, true);
    dropQueued(id);
    requestAnimationFrame(() => {
      const el = field.current;
      el?.focus();
      el?.setSelectionRange(el.value.length, el.value.length);
    });
  };

  const releaseMic = () => {
    releaseTracks(streamRef.current);
    streamRef.current = null;
  };

  const noteVoiceCaret = () => {
    if (applyingVoiceRef.current) return;
    if (!recordingRef.current && !dictationRef.current) return;
    const el = field.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? start;
    if (start !== end || start !== voiceLockRef.current.caret) voiceCaretMovedRef.current = true;
  };

  const applyVoiceHypothesis = (hypothesis: string) => {
    const el = field.current;
    const draft = el?.value ?? valueRef.current;
    const start = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? start;
    const merged = mergeVoiceHypothesis(voiceLockRef.current, {
      draft,
      caret: start === end ? start : draft.length,
      caretMoved: voiceCaretMovedRef.current || start !== end,
      hypothesis,
    });
    voiceLockRef.current = merged.lock;
    if (merged.lock.owned) voiceCaretMovedRef.current = true;
    valueRef.current = merged.draft;
    if (merged.draft !== draft) setValue(merged.draft);
    if (!merged.moveCaret) return;
    const place = () => {
      const node = field.current;
      if (!node) return;
      applyingVoiceRef.current = true;
      if (node.value !== merged.draft) node.value = merged.draft;
      node.setSelectionRange(merged.caret, merged.caret);
      applyingVoiceRef.current = false;
    };
    place();
  };

  const stopMic = async () => {
    if (!recordingRef.current && !dictationRef.current && !startingMicRef.current && !recognitionRef.current && !recorderRef.current) {
      return;
    }
    micEpoch.current += 1;
    const epoch = micEpoch.current;
    startingMicRef.current = false;
    recordingRef.current = false;
    pauseDictation();
    setRecording(false);
    setListenLevel(0);
    stopRecognition(recognitionRef.current);
    recognitionRef.current = null;
    const recorder = recorderRef.current;
    recorderRef.current = null;
    const chunks = chunksRef.current;
    chunksRef.current = [];
    if (finalSpeechRef.current.trim() || voiceLockRef.current.hypothesis.trim()) setPreserveVoiceDraft(true);
    const current = field.current?.value ?? valueRef.current;
    voiceLockRef.current = beginVoiceDraft(current, field.current?.selectionStart ?? current.length);
    voiceCaretMovedRef.current = false;
    finalSpeechRef.current = "";
    if (sessionId) setComposerDraft(sessionId, current, imagesRef.current, true);
    const finished = recorder ? finishAudio(recorder) : undefined;
    releaseMic();
    if (!recorder || !finished) return;
    const ok = await finished;
    if (epoch !== micEpoch.current) return;
    if (!ok) {
      setListenStatus("Recording did not finish. Try the microphone again.");
      return;
    }
    const transcribe = window.workhorse?.micTranscribeLocal;
    if (!chunks.length || !transcribe) return;
    try {
      const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (epoch !== micEpoch.current) return;
      const result = await transcribe({
        audioBase64: bytesToBase64(bytes),
        mimeType: blob.type,
      });
      if (epoch !== micEpoch.current) return;
      if (result.ok && result.text.trim()) {
        applyVoiceHypothesis(result.text);
        setPreserveVoiceDraft(true);
      } else {
        setListenStatus("No transcript returned. Try the microphone again.");
      }
    } catch {
      if (epoch === micEpoch.current) setListenStatus("Transcription failed. Try the microphone again.");
    }
  };

  const chooseMic = async (device: { id: string; name: string }) => {
    setMicMenuOpen(false);
    setMicChanging(true);
    const epoch = micEpoch.current;
    const listening = () => epoch === micEpoch.current && dictationRef.current && recordingRef.current;
    try {
      const saved = await window.workhorse?.micChooseDevice?.(device.id);
      if (!saved) {
        setListenStatus("Could not save the microphone choice.");
        return;
      }
      setMicDeviceId(device.id);
      setMicDeviceName(device.name);
      if (!listening()) return;
      const draft = field.current?.value ?? valueRef.current;
      valueRef.current = draft;
      voiceLockRef.current = beginVoiceDraft(draft, field.current?.selectionStart ?? draft.length);
      voiceCaretMovedRef.current = false;
      finalSpeechRef.current = "";
      const failure = await restartDictation(window.workhorse!, device.id, listening);
      if (failure && listening()) {
        await stopMic();
        setListenStatus(failure);
      }
    } catch {
      if (epoch !== micEpoch.current) return;
      if (listening()) await stopMic();
      setListenStatus("Could not switch microphones. Try again.");
    } finally {
      setMicChanging(false);
    }
  };

  const resolveGrantedLocalSpeechHost = async (): Promise<string | null> => {
    const hosts = settings.localCompute?.hosts ?? [];
    const granted = hosts.some(
      (row) =>
        row.enabled &&
        row.allowedCallerRoles.includes("desk") &&
        row.allowedCapabilities.includes(LOCAL_SPEECH_CAPABILITY),
    );
    if (!granted) return null;
    const probes = (await window.workhorse?.probeLocalCompute?.(hosts)) ?? [];
    return pickLocalSpeechHost(hosts, probes);
  };

  useEffect(() => {
    return window.workhorse?.onMicDictation?.((event) => {
      if (!dictationRef.current) return;
      if (event.type === "ready") {
        if (event.device) setMicDeviceName(event.device);
        if (event.deviceId) setMicDeviceId(event.deviceId);
        return;
      }
      if (event.type === "partial" || event.type === "final") {
        if (!event.text.trim()) return;
        finalSpeechRef.current = event.text;
        setListenStatus("");
        applyVoiceHypothesis(event.text);
        if (event.type === "final") setPreserveVoiceDraft(true);
        return;
      }
      if (event.type === "level") {
        setListenLevel(event.value);
        return;
      }
      if (event.type === "error") {
        cancelMic();
        setRecording(false);
        setListenLevel(0);
        setListenStatus(event.message);
        if (event.openSettings) {
          const fallback = /Win/.test(navigator.platform) ? WINDOWS_SPEECH_PRIVACY_URL : MAC_SPEECH_PRIVACY_URL;
          void window.workhorse?.openExternal?.(event.settingsUrl || fallback);
        }
      }
    });
  }, []);

  const startMic = async () => {
    if (recordingRef.current || startingMicRef.current) return;
    startingMicRef.current = true;
    micEpoch.current += 1;
    const epoch = micEpoch.current;
    try {
      const access = await window.workhorse?.micRequestAccess?.();
      if (epoch !== micEpoch.current) return;
      if (access && !access.granted) {
        setListenStatus(
          access.status === "denied" || access.status === "restricted"
            ? "Microphone access is turned off in system privacy settings."
            : "Microphone access was not granted.",
        );
        return;
      }
      const dictate = window.workhorse?.micDictateStart;
      if (dictate) {
        const draft = field.current?.value ?? valueRef.current;
        valueRef.current = draft;
        voiceLockRef.current = beginVoiceDraft(draft, field.current?.selectionStart ?? draft.length);
        voiceCaretMovedRef.current = false;
        finalSpeechRef.current = "";
        setListenStatus("");
        setListenLevel(0.08);
        dictationRef.current = true;
        const started = await dictate();
        if (epoch !== micEpoch.current) return;
        if (started.ok) {
          recordingRef.current = true;
          setRecording(true);
          return;
        }
        dictationRef.current = false;
        setListenLevel(0);
        setListenStatus(started.reason || "Speech recognition is not available on this PC.");
        if (/Win/.test(navigator.platform)) return;
      }
      const Ctor = speechRecognitionCtor();
      const localHostId = Ctor ? null : await resolveGrantedLocalSpeechHost();
      if (epoch !== micEpoch.current) return;
      if (pickSpeechEngine(Boolean(Ctor), localHostId) === "none") return;
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      } catch {
        return;
      }
      if (epoch !== micEpoch.current) {
        releaseTracks(stream);
        return;
      }
      streamRef.current = stream;
      const draft = field.current?.value ?? valueRef.current;
      valueRef.current = draft;
      voiceLockRef.current = beginVoiceDraft(draft, field.current?.selectionStart ?? draft.length);
      voiceCaretMovedRef.current = false;
      finalSpeechRef.current = "";
      recordingRef.current = true;
      setRecording(true);
      if (Ctor) {
        const rec = new Ctor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = navigator.language || "en-US";
        rec.onerror = (event) => {
          if (epoch !== micEpoch.current || !recordingRef.current || !osSpeechGaveUp(event.error)) return;
          const detail =
            event.error === "network"
              ? "The speech service did not answer."
              : event.error === "not-allowed" || event.error === "service-not-allowed"
                ? "Speech recognition is blocked."
                : event.error === "audio-capture"
                  ? "The microphone did not capture audio."
                  : "Speech recognition didn't return words.";
          setListenStatus(`${detail} Tap the mic to stop.`);
        };
        rec.onresult = (event) => {
          if (!recordingRef.current || epoch !== micEpoch.current) return;
          let interim = "";
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const piece = event.results[i]![0]?.transcript ?? "";
            if (event.results[i]!.isFinal) finalSpeechRef.current = joinVoiceDraft(finalSpeechRef.current, piece);
            else interim += piece;
          }
          setListenStatus("");
          applyVoiceHypothesis(joinVoiceDraft(finalSpeechRef.current, interim));
        };
        rec.onend = () => {
          if (!recordingRef.current || epoch !== micEpoch.current) return;
          try {
            rec.start();
          } catch {
            /* engine ended */
          }
        };
        recognitionRef.current = rec;
        const engine = await speechEngineAfterOsStartFailure(
          () => rec.start(),
          async () => {
            recognitionRef.current = null;
            stopRecognition(rec);
            return resolveGrantedLocalSpeechHost();
          },
        );
        if (epoch !== micEpoch.current || engine === "os") return;
        if (engine !== "local-compute") {
          recordingRef.current = false;
          setRecording(false);
          releaseMic();
          return;
        }
      }
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = collectAudio(recorder);
      recorder.start(250);
    } catch {
      if (epoch !== micEpoch.current) return;
      cancelMic();
      setRecording(false);
      setListenLevel(0);
      setListenStatus("Could not start recording. Check your microphone and try again.");
    } finally {
      if (epoch === micEpoch.current) startingMicRef.current = false;
    }
  };

  const submit = (text = value, mode?: "queue" | "steer", queueId?: string) => {
    if (intake.count) return;
    if (images.length > MAX_IMAGES) { setAttachNotice("Too many attachments. Remove some before sending."); return; }
    const spoken = recordingRef.current ? (field.current?.value ?? valueRef.current) : text;
    if (recordingRef.current || dictationRef.current || startingMicRef.current) void stopMic();
    if (!spoken.trim() && images.length === 0) return;
    let refused = false;
    send(spoken, {
      sessionId,
      onRefusal: message => { refused = true; setAttachNotice(message); },
      images,
      steer: running && mode === "steer",
      ...(mode === "queue" && queueId ? { queueId } : {}),
    });
    if (refused) return;
    valueRef.current = "";
    imagesRef.current = [];
    caretRef.current = 0;
    setValue("");
    setCaret(0);
    setImages([]);
    setAttachNotice("");
    setPreserveVoiceDraft(false);
    if (sessionId) setComposerDraft(sessionId, "", [], true);
  };

  pressEnterRef.current = (alt, meta, highlight) => {
    if (intake.count) return;
    const draft = valueRef.current;
    const caret = caretRef.current;
    const token = slashTokenAtCaret(draft, caret);
    const live = token ? filterPalette(token.query, extras) : [];
    const suffix = token && token.end === draft.length ? slashFillSuffix(token.query, live) : "";
    const action = composerEnterAction({
      slashFill: Boolean(suffix),
      running,
      alt,
      meta,
      draft,
      sinceQueueMs: lastQueue.current ? Date.now() - lastQueue.current.at : null,
    });
    const index = highlight ?? active;
    const chosen = highlightedSlashCommand(live, index);
    if (token && chosen && (action === "fill" || index > 0)) {
      pick(chosen);
      return;
    }
    if (action === "steer-queued") {
      const pending = lastQueue.current;
      lastQueue.current = null;
      const steerSitting = () => {
        if (!pending) return;
        const rows = queueRef.current;
        const item = rows.find((row) => row.id === pending.id);
        if (item) {
          const reason = steerQueued(item.id);
          if (reason) setAttachNotice(reason);
        }
      };
      if (pending && queueRef.current.some((row) => row.id === pending.id)) steerSitting();
      else requestAnimationFrame(steerSitting);
      return;
    }
    if (action === "queue" && draft.trim()) {
      const id = uid("q");
      lastQueue.current = { id, at: Date.now() };
      submit(draft, "queue", id);
      return;
    }
    if (action !== "queue") lastQueue.current = null;
    submit(draft, action === "steer" ? "steer" : undefined);
  };

  const cancelSlashTipClose = () => {
    if (slashTipClose.current == null) return;
    window.clearTimeout(slashTipClose.current);
    slashTipClose.current = null;
  };
  const scheduleSlashTipClose = () => {
    cancelSlashTipClose();
    slashTipClose.current = window.setTimeout(() => setSlashTip(null), 180);
  };
  const openSlashTip = (node: HTMLElement) => {
    const hint = node.dataset.slashHint ?? "";
    const start = Number(node.dataset.slashStart);
    if (!hint || !Number.isFinite(start)) return;
    const box = node.getBoundingClientRect();
    const anchor = { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
    const current = slashTipRef.current;
    if (
      current &&
      current.start === start &&
      current.hint === hint &&
      Math.abs(current.anchor.left - anchor.left) < 1 &&
      Math.abs(current.anchor.top - anchor.top) < 1
    ) {
      cancelSlashTipClose();
      return;
    }
    cancelSlashTipClose();
    announceInfoTip(SLASH_TIP_ID);
    setSlashTip({ start, hint, label: node.dataset.slashLabel || "What is this?", anchor });
  };
  const slashBubbleAt = (clientX: number, clientY: number): HTMLElement | null => {
    const nodes = paintRef.current?.querySelectorAll<HTMLElement>("[data-slash-hint]");
    if (!nodes) return null;
    for (const node of nodes) {
      const box = node.getBoundingClientRect();
      if (clientX < box.left - 4 || clientX > box.right + 4 || clientY < box.top - 4 || clientY > box.bottom + 4) continue;
      return node;
    }
    return null;
  };

  const pick = (command: (typeof matches)[number]) => {
    const current = slashTokenAtCaret(valueRef.current, caretRef.current);
    if (!current) return;
    const applied = insertSlashCommand(valueRef.current, current, command.name);
    valueRef.current = applied.value;
    caretRef.current = applied.caret;
    setValue(applied.value);
    setCaret(applied.caret);
    setDismissedSlash(null);
    requestAnimationFrame(() => {
      const el = field.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(applied.caret, applied.caret);
    });
  };

  const applyMark = (mark: string) => {
    const el = field.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = wrapMarkdown(value, start, end, mark);
    setValue(next.text);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(next.start, next.end);
    });
  };

  return (
    <div className={`composer-wrap${over ? " drop-over" : ""}`} ref={wrap}>
      <div className="composer-dock">
        {open && matches.length > 0 && (
          <div className="palette" role="listbox">
            {matches.map((command, index) => (
              <button
                key={command.id}
                className={index === active ? "active" : undefined}
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => pick(command)}
              >
                <code>{command.name}</code>
                <em>{command.hint}</em>
              </button>
            ))}
          </div>
        )}
        {queue.filter((item) => item.hideUser !== true).length > 0 && (
          <ul className="prompt-queue">
            {queue.filter((item) => item.hideUser !== true).map((item, index) => (
              <li key={item.id} className="prompt-queue-item">
                <span className="prompt-queue-when">{index === 0 ? "Next" : `Then ${index + 1}`}</span>
                <button
                  type="button"
                  className="prompt-queue-text"
                  title="Edit queued prompt"
                  onClick={() => editQueuedPrompt(item.id)}
                >
                  {item.text.trim() ? <SlashText text={item.text.trim()} /> : "(image)"}
                </button>
                <button
                  type="button"
                  className="prompt-queue-edit"
                  aria-label="Edit queued prompt"
                  onClick={() => editQueuedPrompt(item.id)}
                >
                  Edit
                </button>
                {running ? (
                  <button type="button" className="prompt-queue-steer" onClick={() => {
                    const reason = steerQueued(item.id);
                    if (reason) setAttachNotice(reason);
                  }}>
                    Steer
                  </button>
                ) : null}
                <button type="button" aria-label="Remove queued prompt" onClick={() => dropQueued(item.id)}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        {readingFiles && <div className="composer-attach-notice" role="status">Reading attachments… Your draft will stay here.</div>}
        {!readingFiles && attachNotice && (
          <div className="composer-attach-notice" role="status">
            <span>{attachNotice}</span>
            <button type="button" onClick={() => setAttachNotice("")}>Dismiss</button>
          </div>
        )}
        {(images.length > 0 || (session?.folders ?? []).length > 0) && (
          <ul className="composer-thumbs">
            {groupAttachments(images).map((group) => {
              if (group.type === "folder") {
                const folderPath =
                  group.files.find((item) => item.directory)?.sourcePath ||
                  group.files.find((item) => item.folderPath)?.folderPath;
                const linked = folderPath ? session?.folders?.find((folder) => folderKey(folder.path) === folderKey(folderPath)) : undefined;
                return (
                  <li key={`folder:${group.key}`} className="composer-thumb file folder">
                    <span className="composer-file" title={folderPath ? `${group.name} · ${folderPath}` : `${group.name} · ${folderChipLabel(group.files)}`}>
                      {group.name}
                      <em>{folderChipLabel(group.files)}</em>
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${group.name}`}
                      onClick={() => {
                        if (linked) unlinkSessionFolder(linked.id);
                        setImages((current) =>
                          current.filter((item) => !group.files.some((file) => file.id === item.id)),
                        );
                      }}
                    >
                      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                        <path
                          d="M3 3l6 6M9 3 3 9"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>
                  </li>
                );
              }
              const image = group.file;
              if (isMediaNote(image)) {
                if (noteIsParked(image, images)) return null;
                return (
                  <li key={image.id} className="composer-thumb media-note-slot">
                    <MediaNoteCard image={image} />
                    <button type="button" aria-label={`Remove ${image.name}`} onClick={() => setImages((current) => current.filter((item) => item.id !== image.id))}>
                      ×
                    </button>
                  </li>
                );
              }
              const videoNote = videoNoteFor(image, images);
              return (
                <li key={image.id} className={`composer-thumb${isPicture(image) ? "" : " file"}${image.kind === "video" ? " composer-video" : ""}${videoNote ? " is-modified" : ""}`}>
                  {isPicture(image) ? (
                    <button type="button" className="composer-photo" aria-label={`Edit photo ${image.name}`} onClick={() => openPhoto(image, imageSrc(image))}>
                      <img src={imageSrc(image)} alt="" />
                    </button>
                  ) : image.kind === "video" && image.sourcePath ? (
                    <button type="button" className="composer-file" title={videoNote ? "clip" : image.name} aria-label={videoNote ? "Edit clip" : `Open ${image.name}`} onClick={() => setVideoEditorId(image.id)}>
                      {videoNote ? "clip" : image.name}
                      <em>{videoNote ? "Modified" : attachmentLabel(image)}</em>
                    </button>
                  ) : (
                    <span className="composer-file" title={image.name}>
                      {image.name}
                      <em>{attachmentLabel(image)}</em>
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${image.name}`}
                    onClick={() => setImages((current) => current.filter((item) => {
                      if (item.id === image.id) return false;
                      if (image.kind === "video" && image.sourcePath && isMediaNote(item) && item.sourcePath === image.sourcePath) return false;
                      return true;
                    }))}
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                      <path
                        d="M3 3l6 6M9 3 3 9"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                </li>
              );
            })}
            {(session?.folders ?? [])
              .filter((folder) => !folderPathsFromAttachments(images).some(path => folderKey(path) === folderKey(folder.path)))
              .map((folder) => (
                <li key={`linked:${folder.id}`} className="composer-thumb file folder">
                  <span className="composer-file" title={folder.path}>
                    {folder.label}
                    <em>Folder</em>
                  </span>
                  <button type="button" aria-label={`Remove ${folder.label}`} onClick={() => unlinkSessionFolder(folder.id)}>
                    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                      <path
                        d="M3 3l6 6M9 3 3 9"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                </li>
              ))}
          </ul>
        )}
        <form
          className={`composer${recording ? " listening" : ""}`}
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
        <div className="composer-field">
        <div className="composer-paint" aria-hidden="true" ref={paintRef}>
          {(() => {
            let cursor = 0;
            return slashDraftParts(spaced).map((part, index) => {
              const start = cursor;
              cursor += part.text.length;
              const filling = Boolean(slashFill) && part.command && slash && start === slash.start && cursor === slash.end;
              const bubble = part.command && !filling ? slashBubbleCommand(part.text, extras) : undefined;
              const hint = bubble?.hint.trim() ?? "";
              if (!bubble && !filling) return <span key={index}>{part.text}</span>;
              return (
                <span
                  key={index}
                  className={bubble ? `composer-slash composer-slash-bubble${slashTip?.start === start ? " is-hot" : ""}` : "composer-slash"}
                  data-slash-start={bubble ? start : undefined}
                  data-slash-hint={hint || undefined}
                  data-slash-label={bubble ? `What is ${part.text}?` : undefined}
                >
                  {bubble ? (
                    <span className="composer-slash-letters">{`${SLASH_MARK}${slashBubbleLabel(part.text)}`}</span>
                  ) : (
                    part.text
                  )}
                  {filling ? <span className="composer-slash-fill">{slashFill}</span> : null}
                </span>
              );
            });
          })()}
          {shown.endsWith("\n") ? "\n" : null}
        </div>
        <textarea
          ref={field}
          data-composer-field="true"
          onFocus={() => { place.region = "draft"; }}
          rows={1}
          value={shown}
          placeholder={composerFieldPlaceholder({
            recording,
            dropping: over,
            running,
            status: listenStatus || (recording ? listeningDeviceLabel(micDeviceName) : ""),
          })}
          onPaste={(event) => {
            const files = filesFromClipboard(event.clipboardData);
            if (files.length === 0) return;
            const text = event.clipboardData?.getData("text/plain") ?? "";
            event.preventDefault();
            if (text) {
              const el = event.currentTarget;
              const start = el.selectionStart ?? valueRef.current.length;
              const end = el.selectionEnd ?? start;
              const next = applyPaste(
                { value: valueRef.current, selectionStart: start, selectionEnd: end },
                text,
              );
              valueRef.current = next.value;
              caretRef.current = next.caret;
              setValue(next.value);
              setCaret(next.caret);
              window.requestAnimationFrame(() => el.setSelectionRange(next.caret, next.caret));
            }
            void stageFiles(files);
          }}
          onScroll={(event) => {
            if (paintRef.current) paintRef.current.style.transform = `translateY(${-event.currentTarget.scrollTop}px)`;
            const tip = slashTipRef.current;
            if (!tip) return;
            const node = paintRef.current?.querySelector<HTMLElement>(`[data-slash-start="${tip.start}"]`);
            if (!node) return;
            const box = node.getBoundingClientRect();
            setSlashTip({
              ...tip,
              anchor: { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height },
            });
          }}
          onMouseMove={(event) => {
            const node = slashBubbleAt(event.clientX, event.clientY);
            event.currentTarget.style.cursor = node ? "help" : "";
            if (!node) {
              if (slashTipRef.current) scheduleSlashTipClose();
              return;
            }
            openSlashTip(node);
          }}
          onMouseLeave={() => {
            if (field.current) field.current.style.cursor = "";
            if (slashTipRef.current) scheduleSlashTipClose();
          }}
          onSelect={(event) => {
            const next = event.currentTarget.selectionStart ?? event.currentTarget.value.length;
            caretRef.current = next;
            setCaret(next);
          }}
          onMouseUp={noteVoiceCaret}
          onKeyUp={(event) => {
            noteVoiceCaret();
            const next = event.currentTarget.selectionStart ?? valueRef.current.length;
            if (next === caretRef.current) return;
            caretRef.current = next;
            setCaret(next);
          }}
          onCompositionStart={() => {
            if (recordingRef.current || dictationRef.current || startingMicRef.current) {
              void stopMic();
            }
          }}
          onChange={(event) => {
            const next = logicalSlashDraft(event.target.value);
            const nextCaret = event.target.selectionStart ?? next.length;
            valueRef.current = next;
            caretRef.current = nextCaret;
            setValue(next);
            setCaret(nextCaret);
            setSlashTip(null);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            if (open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
              event.preventDefault();
              const delta = event.key === "ArrowDown" ? 1 : -1;
              setActive((index) => (index + delta + matches.length) % Math.max(matches.length, 1));
            }
            if ((event.metaKey || event.ctrlKey) && !event.altKey) {
              if (event.key === "b") {
                event.preventDefault();
                applyMark("**");
                return;
              }
              if (event.key === "i") {
                event.preventDefault();
                applyMark("*");
                return;
              }
              if (event.key === "e") {
                event.preventDefault();
                applyMark("`");
                return;
              }
            }
            if (event.key === "Tab" && open) {
              const chosen = matches[active] ?? matches[0];
              if (chosen) {
                event.preventDefault();
                pick(chosen);
                return;
              }
            }
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (event.repeat) return;
              caretRef.current = event.currentTarget.selectionStart ?? caretRef.current;
              pressEnterRef.current(event.altKey, event.metaKey);
            }
            if (event.key === "Escape") {
              const action = composerEscapeAction({
                recording: recordingRef.current,
                plusOpen,
                micMenuOpen,
                preserveVoiceDraft,
              });
              if (action === "stop-recording") {
                event.preventDefault();
                void stopMic();
                return;
              }
              if (action === "close-menu") {
                event.preventDefault();
                setPlusOpen(false);
                setMicMenuOpen(false);
                return;
              }
              if (action === "keep-draft") {
                event.preventDefault();
                return;
              }
              if (open) {
                event.preventDefault();
                setDismissedSlash(slashKey);
                return;
              }
              event.preventDefault();
              if (sessionId) setComposerDraft(sessionId, valueRef.current, imagesRef.current, true);
              wrap.current?.closest(".session-col")?.querySelector<HTMLElement>(".transcript")?.focus({ preventScroll: true });
            }
          }}
        />
        </div>
        <input
          ref={filePicker}
          className="composer-file-input"
          type="file"
          multiple
          onChange={(event) => {
            void stageFiles([...event.target.files ?? []]);
            event.target.value = "";
          }}
        />
        {plusOpen && (
          <div className="composer-plus-menu" role="menu">
            <button
              type="button"
              className="plus-row orchestrate"
              role="menuitemcheckbox"
              aria-checked={hasCrewMode(session?.crewModes, "orchestrate")}
              onClick={() => pickCrewMode("orchestrate")}
            >
              <span className="plus-icon orchestrate" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <circle cx="8" cy="3.4" r="1.7" fill="currentColor" />
                  <circle cx="3.4" cy="12.6" r="1.7" fill="currentColor" />
                  <circle cx="12.6" cy="12.6" r="1.7" fill="currentColor" />
                  <path
                    d="M8 5.2v2.1M8 7.3 4.4 11.1M8 7.3l3.6 3.8"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
              <span className="plus-copy">
                <strong>Orchestrate</strong>
                <em>This chat spawns workers</em>
              </span>
            </button>
            <button
              type="button"
              className="plus-row mission"
              role="menuitemcheckbox"
              aria-checked={hasCrewMode(session?.crewModes, "mission")}
              onClick={() => pickCrewMode("mission")}
            >
              <span className="plus-icon mission" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M4.2 2.4v11.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  <path d="M4.2 3.1h7.4L9.4 6.4l2.2 3.3H4.2z" fill="currentColor" />
                </svg>
              </span>
              <span className="plus-copy">
                <strong>Mission</strong>
                <em>Adaptive waves until done</em>
              </span>
            </button>
            <button
              type="button"
              className="plus-row debug"
              role="menuitemcheckbox"
              aria-checked={hasCrewMode(session?.crewModes, "debug")}
              onClick={() => pickCrewMode("debug")}
            >
              <span className="plus-icon debug" aria-hidden="true">
                <CrewModeIcon mode="debug" size={16} />
              </span>
              <span className="plus-copy">
                <strong>Debug</strong>
                <em>Reproduce, isolate, verify</em>
              </span>
            </button>
            {hasCrewMode(session?.crewModes, "mission") ? (
              <div className="plus-caps">
                <label>
                  <span>Cost cap</span>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    inputMode="decimal"
                    placeholder="No cap"
                    aria-label="Mission cost cap in dollars"
                    value={session?.missionCaps?.maxCostUsd ?? ""}
                    onChange={(event) =>
                      setMissionCaps({
                        maxCostUsd: missionCapValue(event.target.value),
                        maxTokens: session?.missionCaps?.maxTokens,
                      })
                    }
                  />
                  <em>dollars</em>
                </label>
                <label>
                  <span>Token cap</span>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    inputMode="numeric"
                    placeholder="No cap"
                    aria-label="Mission token cap"
                    value={session?.missionCaps?.maxTokens ?? ""}
                    onChange={(event) =>
                      setMissionCaps({
                        maxCostUsd: session?.missionCaps?.maxCostUsd,
                        maxTokens: missionCapValue(event.target.value),
                      })
                    }
                  />
                  <em>tokens</em>
                </label>
                <p>The desk stops the mission between passes. It never stops a worker mid-turn.</p>
              </div>
            ) : null}
            <hr />
            <button type="button" className="plus-row attach" role="menuitem" onClick={() => void attachFromMenu()}>
              <span className="plus-icon attach" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path
                    d="M5.6 7.4 9.1 3.9a2.4 2.4 0 1 1 3.4 3.4l-4.8 4.8a3.2 3.2 0 0 1-4.5-4.5l4.4-4.4"
                    stroke="currentColor"
                    strokeWidth="1.55"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              <span className="plus-copy">
                <strong>Attach</strong>
                <em>Files or folders</em>
              </span>
            </button>
          </div>
        )}
        {spawnOpen && (
          <SpawnAllowlistMenu
            settings={settings}
            spawnRows={spawnRows}
            spawnFiltered={spawnFiltered}
            spawnAllowlist={session?.spawnAllowlist}
            setSpawnAllowlist={setSpawnAllowlist}
          />
        )}
        <div className="composer-tools">
        <button
          className={`composer-attach${plusOpen ? " on" : ""}`}
          type="button"
          aria-label="Attach or choose a mode"
          aria-haspopup="menu"
          aria-expanded={plusOpen}
          title="Attach or choose a mode"
          onClick={() => {
            setSpawnOpen(false);
            setPlusOpen((open) => !open);
          }}
        >
          +
        </button>
        {displayCrew.length > 0 || crewWidth > 0 ? (
          <div
            className={`composer-crew${crewLeaving ? " leaving" : ""}`}
            style={{ width: crewWidth }}
            onTransitionEnd={(event) => {
              if (event.propertyName !== "width") return;
              if (crewModes.length === 0) {
                setShownCrew([]);
                setCrewWidth(0);
              }
            }}
          >
            <div className="composer-crew-inner" ref={crewInner}>
              {crewStacked ? (
                <button
                  type="button"
                  className="composer-crew-chip more"
                  aria-label={`Show ${displayCrew.length} modes`}
                  title={displayCrew.map(crewModeLabel).join(", ")}
                  onClick={() => setCrewOpen(true)}
                  onContextMenu={(event) => {
                    if (!displayCrew.includes("orchestrate")) return;
                    event.preventDefault();
                    openSpawnPicker();
                  }}
                >
                  <span className="crew-more-stack" aria-hidden="true">
                    {displayCrew.map((mode) => (
                      <span key={mode} className={`plus-icon ${mode}`}>
                        <CrewModeIcon mode={mode} />
                      </span>
                    ))}
                  </span>
                  <span className="crew-more-count">+{displayCrew.length}</span>
                </button>
              ) : (
                displayCrew.map((mode) => (
                  <div key={mode} className="composer-crew-chip-group">
                    <button
                      type="button"
                      className="composer-crew-chip"
                      title={`Clear ${crewModeLabel(mode)}`}
                      onClick={() => setCrewMode(toggleCrewMode(session?.crewModes, mode))}
                      onContextMenu={(event) => {
                        if (mode !== "orchestrate") return;
                        event.preventDefault();
                        openSpawnPicker();
                      }}
                    >
                      <span className={`plus-icon ${mode}`} aria-hidden="true">
                        <CrewModeIcon mode={mode} />
                      </span>
                      <span className="crew-chip-name">
                        {mode === "orchestrate" ? orchestrateChipLabel(session?.spawnAllowlist) : crewModeLabel(mode)}
                      </span>
                      <span aria-hidden="true">×</span>
                    </button>
                    {mode === "orchestrate" ? (
                      <button
                        type="button"
                        className="composer-crew-gear"
                        aria-label="Choose bots for this chat"
                        title="Choose bots for this chat"
                        aria-haspopup="menu"
                        aria-expanded={spawnOpen}
                        onClick={(event) => {
                          event.stopPropagation();
                          openSpawnPicker();
                        }}
                      >
                        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                          <path
                            d="M6.4 1.6h3.2l.4 1.7a4.8 4.8 0 0 1 1.3.8l1.7-.5 1.6 2.8-1.3 1.2c.1.5.1.9 0 1.4l1.3 1.2-1.6 2.8-1.7-.5a4.8 4.8 0 0 1-1.3.8l-.4 1.7H6.4l-.4-1.7a4.8 4.8 0 0 1-1.3-.8l-1.7.5L1.4 9.9l1.3-1.2a4.8 4.8 0 0 1 0-1.4L1.4 6.1l1.6-2.8 1.7.5a4.8 4.8 0 0 1 1.3-.8l.4-1.4z"
                            stroke="currentColor"
                            strokeWidth="1.3"
                            strokeLinejoin="round"
                          />
                          <circle cx="8" cy="8" r="1.8" stroke="currentColor" strokeWidth="1.3" />
                        </svg>
                      </button>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </div>
        ) : null}
        {onToggleSetup && session && (
          <button
            className={`setup-trigger${setupOpen ? " on" : ""}`}
            type="button"
            data-session-setup
            aria-expanded={setupOpen}
            onClick={onToggleSetup}
          >
            {/* Same line as the sidebar: Auto omits the model name, and
                Always approve (the usual permission) stays off the chip. */}
            {session.routingMode === "auto" ? (
              <span className="dot auto" aria-hidden="true" />
            ) : (
              <span className={`dot ${session.provider}`} style={ink ? { background: ink } : undefined} />
            )}
            <span>
              {formatChatSidebar({
                provider: session.provider,
                model: session.model,
                effort: session.effort,
                fastMode: session.fastMode,
                mode: session.mode,
                routingMode: session.routingMode,
                worker: session.hidden === true,
              })}
            </span>
            <span className="caret" aria-hidden="true" />
          </button>
        )}
        <span className="composer-tools-spacer" aria-hidden="true" />
        <span className="composer-listen" aria-hidden="true">
          {listenBarScales(recording ? listenLevel : 0).map((scale, index) => (
            <span key={index} style={{ transform: `scaleY(${scale})` }} />
          ))}
        </span>
        {recording && micDeviceName ? (
          <span className="composer-mic-name" title={micDeviceName}>
            {micDeviceName}
          </span>
        ) : null}
        {/Win/.test(navigator.platform) ? (
          <button
            className="composer-mic-device"
            type="button"
            disabled={micChanging}
            aria-label="Choose microphone"
            aria-haspopup="menu"
            aria-expanded={micMenuOpen}
            title={micDeviceName ? `Microphone · ${micDeviceName}` : "Choose microphone"}
            onClick={(event) => {
              event.stopPropagation();
              if (micMenuOpen) {
                setMicMenuOpen(false);
                return;
              }
              setMicMenuOpen(true);
              void window.workhorse?.micListDevices?.().then((listed) => {
                if (!listed?.ok) {
                  setMicMenuOpen(false);
                  setListenStatus(listed?.reason || "Could not list microphones.");
                  return;
                }
                setMicDevices(listed.devices);
                const selected = listed.devices.find((device) => device.id === listed.selected);
                if (selected) {
                  setMicDeviceId(selected.id);
                  setMicDeviceName(selected.name);
                }
              }).catch(() => {
                setMicMenuOpen(false);
                setListenStatus("Could not list microphones.");
              });
            }}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path d="M2 3.5 5 6.5 8 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </button>
        ) : null}
        {micMenuOpen ? (
          <div className="composer-mic-menu" role="menu" aria-label="Microphones">
            <p>Recording from</p>
            {micDevices.length === 0 ? (
              <p className="composer-mic-empty">No microphone is connected.</p>
            ) : (
              micDevices.map((device) => (
                <button
                  key={device.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={micDeviceId ? device.id === micDeviceId : device.name === micDeviceName}
                  onClick={() => void chooseMic(device)}
                >
                  {device.name}
                </button>
              ))
            )}
          </div>
        ) : null}
        <button
          className={`composer-mic${recording ? " recording" : ""}`}
          type="button"
          disabled={micChanging && !recording}
          aria-label={recording ? "Stop listening" : "Listen"}
          aria-pressed={recording}
          title={recording ? "Stop listening" : "Listen"}
          onClick={() => {
            if (recordingRef.current || dictationRef.current || startingMicRef.current) void stopMic();
            else void startMic();
          }}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect x="5.5" y="2.2" width="5" height="7.6" rx="2.5" stroke="currentColor" strokeWidth="1.55" />
            <path
              d="M3.4 8.4a4.6 4.6 0 0 0 9.2 0M8 13v1.4"
              stroke="currentColor"
              strokeWidth="1.55"
              strokeLinecap="round"
            />
          </svg>
        </button>
        {running && canSend ? (
          <button
            className="send-steer"
            type="button"
            title="Steer this turn · Alt+Enter"
            onClick={() => submit(value, "steer")}
          >
            Steer
          </button>
        ) : null}
        {running && canSend ? (
          <button className="send" type="submit" aria-label="Queue for next turn" title="Queue for next turn">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M8 12.5V3.5M8 3.5 4.2 7.2M8 3.5l3.8 3.7"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        ) : null}
        {running ? (
          <button className="send stop" type="button" aria-label="Stop" title="Stop" onClick={() => cancelRun()}>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <rect x="3.4" y="3.4" width="7.2" height="7.2" rx="1.4" fill="currentColor" />
            </svg>
          </button>
        ) : (
          <button
            className="send"
            type="submit"
            aria-label="Send"
            title="Send"
            disabled={!canSend}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M8 12.5V3.5M8 3.5 4.2 7.2M8 3.5l3.8 3.7"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        )}
        </div>
        </form>
        {slashTip ? (
          <InfoPop
            label={slashTip.label}
            text={slashTip.hint}
            anchor={slashTip.anchor}
            onPointerEnter={cancelSlashTipClose}
            onPointerLeave={scheduleSlashTipClose}
          />
        ) : null}
      </div>
      {(() => {
        const video = images.find((item) => item.id === videoEditorId && item.kind === "video");
        const src = video ? imageSrc(video) : "";
        if (!video || !src) return null;
        return (
          <MediaFocus
            image={video}
            src={src}
            saved={videoNoteFor(video, images)}
            hideTile
            initialOpen
            onClose={() => setVideoEditorId(null)}
            onDrop={(_text, frame) => {
              if (!frame) return;
              setImages((current) => parkMediaNote(current, frame).slice(0, MAX_IMAGES));
            }}
          />
        );
      })()}
    </div>
  );
});

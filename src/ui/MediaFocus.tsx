import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { imageSrc } from "../lib/images";
import { pathToMediaUrl } from "../lib/media-display";
import { useStoreSelector } from "../lib/store";
import type { ChatImage, ChatMessage } from "../lib/types";

type ToolName = "box" | "circle" | "arrow" | "draw" | "text" | "delete";
type TextFont = "sans" | "serif" | "mono";
type Point = { x: number; y: number };
type Mark =
  | { tool: "circle" | "arrow" | "box"; color?: string; x: number; y: number; x2: number; y2: number }
  | { tool: "draw"; color?: string; points: Point[] }
  | { tool: "text"; color?: string; x: number; y: number; text: string; font: TextFont };

const TEXT_FONTS: { id: TextFont; label: string; family: string }[] = [
  { id: "sans", label: "Sans", family: "system-ui, \"Segoe UI\", sans-serif" },
  { id: "serif", label: "Serif", family: "Georgia, \"Times New Roman\", serif" },
  { id: "mono", label: "Mono", family: "ui-monospace, Consolas, monospace" },
];

const PREFIX_KINDS = ["box", "circle", "arrow", "draw", "text"] as const;
type PrefixKind = (typeof PREFIX_KINDS)[number];
type PrefixMap = Record<PrefixKind, string>;
const EMPTY_PREFIX: PrefixMap = { box: "", circle: "", arrow: "", draw: "", text: "" };
const PREFIX_KEY = "workhorse-media-prefixes";

function loadStoredPrefixes(): PrefixMap {
  const next = { ...EMPTY_PREFIX };
  try {
    const raw = localStorage.getItem(PREFIX_KEY);
    if (!raw) return next;
    const parsed = JSON.parse(raw) as Partial<PrefixMap>;
    for (const kind of PREFIX_KINDS) {
      if (typeof parsed[kind] === "string") next[kind] = parsed[kind];
    }
  } catch {
    return { ...EMPTY_PREFIX };
  }
  return next;
}

function prefixesChosen(stored: PrefixMap, fromNote: PrefixMap): PrefixMap {
  if (PREFIX_KINDS.some((kind) => stored[kind].trim())) return stored;
  if (PREFIX_KINDS.some((kind) => fromNote[kind].trim())) return fromNote;
  return stored;
}

const MARK_COLORS = [
  { name: "red", value: "#ff3b30" },
  { name: "orange", value: "#ff9f0a" },
  { name: "yellow", value: "#ffd60a" },
  { name: "green", value: "#30d158" },
  { name: "cyan", value: "#64d2ff" },
  { name: "blue", value: "#0a84ff" },
  { name: "purple", value: "#bf5af2" },
  { name: "white", value: "#f5f5f7" },
];

function markColorName(color?: string): string {
  return MARK_COLORS.find((item) => item.value === color)?.name ?? "red";
}

function waveShape(peaks: number[]): string {
  if (peaks.length < 2) return "";
  const smooth = peaks.map((peak, index) => {
    const prev = peaks[Math.max(0, index - 1)];
    const next = peaks[Math.min(peaks.length - 1, index + 1)];
    return prev * 0.25 + peak * 0.5 + next * 0.25;
  });
  const loud = Math.max(...smooth, 0.05);
  const width = 1000;
  const mid = 50;
  const xAt = (index: number) => (index / (smooth.length - 1)) * width;
  const yAt = (peak: number, sign: number) => mid + sign * (peak / loud) * 44;
  const top = smooth.map((peak, index) => `${index === 0 ? "M" : "L"}${xAt(index).toFixed(1)} ${yAt(peak, -1).toFixed(1)}`);
  const bottom = [...smooth].reverse().map((peak, index) => `L${xAt(smooth.length - 1 - index).toFixed(1)} ${yAt(peak, 1).toFixed(1)}`);
  return `${top.join(" ")}${bottom.join(" ")} Z`;
}

const TOOLS: ToolName[] = ["box", "circle", "arrow", "draw", "text", "delete"];

export function isMediaNote(image: ChatImage): boolean {
  return Boolean(image.text?.startsWith("Direct attention:"));
}

// Many tiles can share one long transcript. Cache only the notes by
// immutable message list, so closing a chat releases its index too.
const historyNotes = new WeakMap<ChatMessage[], Map<string, ChatImage>>();
export function latestMediaNote(image: ChatImage, messages: ChatMessage[], drafts: ChatImage[] = []) {
  const target = (image.mediaPath ?? image.sourcePath)?.trim();
  const key = target ? "path:" + target : "name:" + image.name;
  // The most recent unsent correction takes precedence over a sent note.
  for (let i = drafts.length - 1; i >= 0; i--) {
    const note = drafts[i]!;
    if (isMediaNote(note) && (target ? (note.mediaPath ?? note.sourcePath)?.trim() === target : note.name === image.name)) return note;
  }
  let index = historyNotes.get(messages);
  if (!index) {
    index = new Map();
    for (const message of messages) {
      if (!message.images) continue;
      for (const note of message.images) {
        if (!isMediaNote(note)) continue;
        index.set("name:" + note.name, note);
        const path = (note.mediaPath ?? note.sourcePath)?.trim();
        if (path) index.set("path:" + path, note);
      }
    }
    historyNotes.set(messages, index);
  }
  return index.get(key);
}

function waitForSeek(media: HTMLVideoElement, timeout: number): Promise<void> {
  return new Promise(resolve => {
    const done = () => {
      window.clearTimeout(timer);
      media.removeEventListener("seeked", done);
      resolve();
    };
    const timer = window.setTimeout(done, timeout);
    media.addEventListener("seeked", done, { once: true });
  });
}

/** Exact rendered box of an `object-fit: contain` media element inside its layout box. */
export function containedMediaRect(
  boxWidth: number,
  boxHeight: number,
  mediaWidth: number,
  mediaHeight: number,
): { left: number; top: number; width: number; height: number } {
  const bw = Math.max(1, boxWidth);
  const bh = Math.max(1, boxHeight);
  if (!(mediaWidth > 0 && mediaHeight > 0)) {
    return { left: 0, top: 0, width: bw, height: bh };
  }
  const scale = Math.min(bw / mediaWidth, bh / mediaHeight);
  const width = Math.max(1, mediaWidth * scale);
  const height = Math.max(1, mediaHeight * scale);
  return {
    left: (bw - width) / 2,
    top: (bh - height) / 2,
    width,
    height,
  };
}

/** The newest note written on this video, matched by its file on disk. */
export function videoNoteFor(file: ChatImage, images: ChatImage[] | undefined): ChatImage | undefined {
  const path = file.sourcePath?.trim();
  if (file.kind !== "video" || !path) return undefined;
  return [...(images ?? [])].reverse().find((item) => isMediaNote(item) && (item.mediaPath ?? item.sourcePath)?.trim() === path);
}

/** A note whose video sits beside it is drawn with that video, not on its own. */
export function noteIsParked(note: ChatImage, images: ChatImage[]): boolean {
  const path = (note.mediaPath ?? note.sourcePath)?.trim();
  if (!path || !isMediaNote(note)) return false;
  return images.some((item) => item.kind === "video" && item.sourcePath?.trim() === path);
}

/** Done always leaves the editor. Nothing written leaves the clip as it was. */
export function doneStep(written: number, captured: boolean): "close" | "send-frame" | "send-text" {
  if (written <= 0) return "close";
  return captured ? "send-frame" : "send-text";
}

const SPAN_COLORS = ["#8a4b00", "#6b3d86", "#1c6b34", "#7a6410", "#2a6488", "#8a3044"];

type NoteSpan = {
  id: string;
  text: string;
  start: number;
  end: number;
  color: string;
  marks: Mark[];
  heard?: number[];
};

function readPrefixes(lines: string[]): PrefixMap {
  const raw = lines.find((line) => line.startsWith("PrefixData: "))?.slice("PrefixData: ".length);
  const next = { ...EMPTY_PREFIX };
  if (!raw) return next;
  try {
    const parsed = JSON.parse(raw) as Partial<PrefixMap>;
    for (const kind of PREFIX_KINDS) {
      if (typeof parsed[kind] === "string") next[kind] = parsed[kind];
    }
  } catch {
    return next;
  }
  return next;
}

export function mediaNoteLines(image: ChatImage): { range: string; notes: string[]; marks: Mark[]; spans: NoteSpan[]; prefixes: PrefixMap } {
  const lines = (image.text ?? "").split("\n");
  const prefixes = readPrefixes(lines);
  const range = lines.find((line) => line.startsWith("Range: "))?.slice(7) ?? "";
  const start = lines.findIndex((line) => line === "Notes:");
  const notes = start >= 0
    ? lines.slice(start + 1).filter((line) => /^\d+\. /.test(line)).map((line) => line.replace(/^\d+\. /, ""))
    : [];
  const raw = lines.find((line) => line.startsWith("NoteData: "))?.slice("NoteData: ".length)
    ?? lines.find((line) => line.startsWith("MarkData: "))?.slice("MarkData: ".length);
  let spans: NoteSpan[] = [];
  let marks: Mark[] = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as NoteSpan[] | Mark[];
      if (Array.isArray(parsed) && parsed.length && "start" in parsed[0]) spans = parsed as NoteSpan[];
      else if (Array.isArray(parsed)) marks = parsed as Mark[];
    } catch {
      spans = [];
    }
  }
  if (!spans.length && notes.length) {
    spans = notes.map((text, index) => ({ id: `saved-${index}`, text, start: 0, end: 0, color: SPAN_COLORS[index % SPAN_COLORS.length], marks }));
  }
  return { range, notes: spans.map((span) => span.text), marks: spans.flatMap((span) => span.marks), spans, prefixes };
}

function distToSegment(point: Point, from: Point, to: Point): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = dx * dx + dy * dy;
  if (len === 0) return Math.hypot(point.x - from.x, point.y - from.y);
  const t = Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / len));
  return Math.hypot(point.x - (from.x + t * dx), point.y - (from.y + t * dy));
}

function hitMark(mark: Mark, at: Point): boolean {
  if (mark.tool === "draw") {
    return mark.points.some((point, index) => index > 0 && distToSegment(at, mark.points[index - 1], point) < 0.02);
  }
  if (mark.tool === "text") {
    const wide = Math.max(0.08, mark.text.length * 0.016);
    return at.x >= mark.x - 0.01 && at.x <= mark.x + wide && at.y >= mark.y - 0.01 && at.y <= mark.y + 0.07;
  }
  const left = Math.min(mark.x, mark.x2);
  const right = Math.max(mark.x, mark.x2);
  const top = Math.min(mark.y, mark.y2);
  const bottom = Math.max(mark.y, mark.y2);
  if (mark.tool === "circle") {
    const rx = Math.max((right - left) / 2, 0.01);
    const ry = Math.max((bottom - top) / 2, 0.01);
    const nx = (at.x - (left + right) / 2) / rx;
    const ny = (at.y - (top + bottom) / 2) / ry;
    return nx * nx + ny * ny <= 1.12;
  }
  if (mark.tool === "box") {
    return at.x >= left - 0.012 && at.x <= right + 0.012 && at.y >= top - 0.012 && at.y <= bottom + 0.012;
  }
  return distToSegment(at, { x: mark.x, y: mark.y }, { x: mark.x2, y: mark.y2 }) < 0.025;
}

function topMark(marks: Mark[], at: Point): number | null {
  for (let index = marks.length - 1; index >= 0; index -= 1) {
    if (hitMark(marks[index], at)) return index;
  }
  return null;
}

function markPhrase(mark: Mark, prefixes: PrefixMap): string {
  const color = markColorName(mark.color);
  const reason = prefixes[mark.tool]?.trim();
  const name = mark.tool === "text" ? `text "${mark.text}" in ${mark.font}` : mark.tool;
  return reason ? `${color} ${name}, predefined as ${reason}` : `${color} ${name}`;
}

function clockToSeconds(value: string): number {
  const [minutes, seconds] = value.split(":").map((part) => Number(part));
  return (minutes || 0) * 60 + (seconds || 0);
}

function preciseClock(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const whole = Math.floor(ms / 1000);
  const frac = String(ms % 1000).padStart(3, "0");
  const minutes = Math.floor(whole / 60);
  const sec = whole % 60;
  return `${minutes}:${String(sec).padStart(2, "0")}.${frac}`;
}

const FILM_FRAMES = 24;

function paintMarks(ctx: CanvasRenderingContext2D, marks: Mark[], width: number, height: number, hover: number | null = null) {
  ctx.clearRect(0, 0, width, height);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const stroke = Math.max(2.5, width / 260);
  marks.forEach((mark, index) => {
    const ink = mark.color || "#ff3b30";
    const dashed = index === hover;
    ctx.setLineDash(dashed ? [12, 8] : []);
    const outline = (trace: () => void) => {
      trace();
      ctx.strokeStyle = "rgba(0, 0, 0, 0.9)";
      ctx.lineWidth = stroke + 3;
      ctx.stroke();
      trace();
      ctx.strokeStyle = ink;
      ctx.lineWidth = stroke;
      ctx.stroke();
    };
    if (mark.tool === "text") {
      const family = TEXT_FONTS.find((item) => item.id === mark.font)?.family ?? TEXT_FONTS[0].family;
      const size = Math.max(18, width / 26);
      ctx.font = `600 ${size}px ${family}`;
      ctx.textBaseline = "top";
      const x = mark.x * width;
      const y = mark.y * height;
      ctx.lineWidth = Math.max(3, size / 8);
      ctx.strokeStyle = "rgba(0, 0, 0, 0.9)";
      ctx.strokeText(mark.text, x, y);
      ctx.fillStyle = ink;
      ctx.fillText(mark.text, x, y);
      ctx.setLineDash([]);
      return;
    }
    if (mark.tool === "draw") {
      if (mark.points.length < 2) return;
      outline(() => {
        ctx.beginPath();
        mark.points.forEach((point, pointIndex) => {
          const x = point.x * width;
          const y = point.y * height;
          if (pointIndex === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
      });
      ctx.setLineDash([]);
      return;
    }
    const x = mark.x * width;
    const y = mark.y * height;
    const x2 = mark.x2 * width;
    const y2 = mark.y2 * height;
    const left = Math.min(x, x2);
    const top = Math.min(y, y2);
    const wide = Math.max(Math.abs(x2 - x), 1);
    const tall = Math.max(Math.abs(y2 - y), 1);
    if (mark.tool === "box") {
      outline(() => {
        ctx.beginPath();
        ctx.rect(left, top, wide, tall);
      });
      ctx.setLineDash([]);
      return;
    }
    if (mark.tool === "circle") {
      outline(() => {
        ctx.beginPath();
        ctx.ellipse(left + wide / 2, top + tall / 2, wide / 2, tall / 2, 0, 0, Math.PI * 2);
      });
      ctx.setLineDash([]);
      return;
    }
    outline(() => {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x2, y2);
    });
    const angle = Math.atan2(y2 - y, x2 - x);
    const head = Math.max(14, width / 36);
    outline(() => {
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(angle - 0.42), y2 - head * Math.sin(angle - 0.42));
      ctx.lineTo(x2 - head * Math.cos(angle + 0.42), y2 - head * Math.sin(angle + 0.42));
      ctx.closePath();
    });
    if (!dashed) {
      ctx.fillStyle = ink;
      ctx.fill();
    }
    ctx.setLineDash([]);
  });
}

export function MediaNoteCard({ image }: { image: ChatImage }) {
  const [open, setOpen] = useState(false);
  const mediaSource = (image.mediaPath ?? image.sourcePath ?? "").trim();
  const videoFile = /\.(mp4|webm|mov|m4v|mkv)$/i.test(mediaSource || image.name);
  const src = mediaSource && videoFile
    ? pathToMediaUrl(mediaSource)
    : imageSrc(image);
  const still = image.kind === "image" ? imageSrc(image) : "";
  return (
    <>
      <button type="button" className="media-note-card" aria-label={`Open notes on ${image.name}`} onClick={() => setOpen(true)}>
        {still ? <img src={still} alt="" /> : null}
        <span>{image.name}</span>
      </button>
      {open ? (
        <MediaFocus
          image={{
            ...image,
            kind: videoFile ? "video" : image.kind,
            ...(mediaSource ? { sourcePath: mediaSource } : {}),
          }}
          src={src}
          saved={image}
          hideTile
          initialOpen
          onDrop={(_text, frame) => {
            if (frame) window.dispatchEvent(new CustomEvent("workhorse-media-note", { detail: frame }));
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function ToolIcon({ tool }: { tool: ToolName }) {
  if (tool === "circle") return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" /></svg>;
  if (tool === "box") return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="6" width="14" height="12" rx="1" /></svg>;
  if (tool === "arrow") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 17 17 7M17 7h-6M17 7v6" /></svg>;
  if (tool === "text") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6h14M12 6v12M8 18h8" /></svg>;
  if (tool === "delete") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 7h12M9 7V5h6v2M8 7l1 13h6l1-13" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16c2-5 4-8 12-10-1 4-3 7-8 9" /></svg>;
}

export function MediaFocus({
  image,
  src,
  onDrop,
  onError,
  saved,
  hideTile = false,
  initialOpen = false,
  onClose,
}: {
  image: ChatImage;
  src: string;
  onDrop?: (text: string, frame?: ChatImage) => void;
  onError?: () => void;
  saved?: ChatImage;
  hideTile?: boolean;
  initialOpen?: boolean;
  onClose?: () => void;
}) {
  const video = image.kind === "video";
  const remembered = useStoreSelector((store) => {
    if (saved) return saved;
    const session = store.sessions.find((item) => item.id === store.activeSessionId);
    if (!session) return undefined;
    return latestMediaNote(image, session.messages, session.composerImages);
  });
  const [open, setOpen] = useState(initialOpen);
  const [annotateOn, setAnnotateOn] = useState(false);
  const [audioOn, setAudioOn] = useState(false);
  const [prefixOn, setPrefixOn] = useState(false);
  const [tool, setTool] = useState<ToolName>("box");
  const [ink, setInk] = useState(MARK_COLORS[0].value);
  const [textFont, setTextFont] = useState<TextFont>("sans");
  const [marks, setMarks] = useState<Mark[]>([]);
  const [draft, setDraft] = useState<Mark | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [prefixes, setPrefixes] = useState<PrefixMap>(loadStoredPrefixes);
  const [sheetBox, setSheetBox] = useState<{ width: number; height: number } | null>(null);
  const [textPop, setTextPop] = useState<{ x: number; y: number; nx: number; ny: number; value: string } | null>(null);
  const [spans, setSpans] = useState<NoteSpan[]>([]);
  const [note, setNote] = useState("");
  const [duration, setDuration] = useState(0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [tracks, setTracks] = useState<Array<{ index: number; codec: string; channels: number; label: string }>>([]);
  const [wave, setWave] = useState<Array<{ label: string; peaks: number[] }>>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [heard, setHeard] = useState<number[]>([]);
  const [probed, setProbed] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const laneRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const stillRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const drag = useRef<"start" | "end" | "move" | "scrub" | null>(null);
  const stroke = useRef<Mark | null>(null);
  const [film, setFilm] = useState<string[]>([]);
  const grab = useRef({ x: 0, start: 0, end: 0 });

  const capture = useRef(0);
  const [finishing, setFinishing] = useState(false);
  useEffect(() => () => { capture.current++; }, [src]);
  const close = () => {
    capture.current++;
    setFinishing(false);
    setFilm([]);
    setOpen(false);
    onClose?.();
  };

  const reveal = () => {
    if (remembered) {
      const parsed = mediaNoteLines(remembered);
      setSpans(parsed.spans);
      setPrefixes(prefixesChosen(loadStoredPrefixes(), parsed.prefixes));
      setMarks([]);
    }
    setOpen(true);
  };

  useEffect(() => {
    if (!initialOpen || !remembered) return;
    const parsed = mediaNoteLines(remembered);
    setSpans(parsed.spans);
    setPrefixes(prefixesChosen(loadStoredPrefixes(), parsed.prefixes));
    setMarks([]);
  }, [initialOpen, remembered]);

  useEffect(() => {
    localStorage.setItem(PREFIX_KEY, JSON.stringify(prefixes));
  }, [prefixes]);

  const togglePrefix = () => {
    if (!prefixOn && sheetRef.current) {
      const box = sheetRef.current.getBoundingClientRect();
      setSheetBox({ width: Math.round(box.width), height: Math.round(box.height) });
    }
    setPrefixOn((current) => !current);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (event.target instanceof HTMLInputElement && event.target.value) return;
      event.preventDefault();
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!open || !video || !image.sourcePath) return;
    let cancel = false;
    void window.workhorse?.mediaTracks?.(image.sourcePath).then((rows) => {
      if (cancel || !rows) return;
      setTracks(rows);
      setHeard(rows.length > 1 ? rows.slice(1).map((row) => row.index) : rows.map((row) => row.index));
      setProbed(true);
    });
    void window.workhorse?.mediaWave?.(image.sourcePath).then((peaks) => {
      if (!cancel && peaks?.length) setWave(peaks);
    });
    return () => {
      cancel = true;
    };
  }, [open, video, image.sourcePath]);

  useEffect(() => {
    if (!open || !video) return;
    const node = document.createElement("video");
    node.crossOrigin = "anonymous";
    node.muted = true;
    node.preload = "auto";
    node.src = src;
    let cancel = false;
    const sample = async () => {
      const length = node.duration;
      if (!Number.isFinite(length) || length <= 0) return;
      const shot = document.createElement("canvas");
      shot.width = 96;
      shot.height = 54;
      const shotCtx = shot.getContext("2d");
      const urls: string[] = [];
      for (let index = 0; index < FILM_FRAMES; index += 1) {
        if (cancel) return;
        node.currentTime = (length * (index + 0.5)) / FILM_FRAMES;
        await waitForSeek(node, 250);
        if (cancel) return;
        if (!node.videoWidth || !shotCtx) continue;
        shotCtx.drawImage(node, 0, 0, 96, 54);
        try {
          urls.push(shot.toDataURL("image/jpeg", 0.7));
        } catch {
          return;
        }
      }
      if (!cancel && urls.length) setFilm(urls);
    };
    node.onloadedmetadata = () => void sample().catch(() => {});
    return () => {
      cancel = true;
      node.onloadedmetadata = null;
      node.removeAttribute("src");
      node.load();
    };
  }, [open, video, src]);

  const gif = image.mimeType === "image/gif" || /\.gif$/i.test(image.name);
  const timed = video || gif;
  useEffect(() => {
    if (!open || video || !gif) return;
    const Decoder = (window as Window & {
      ImageDecoder?: new (init: { data: BufferSource; type: string }) => {
        tracks: { ready: Promise<void>; selectedTrack?: { frameCount?: number } };
        decode: (opts: { frameIndex: number }) => Promise<{ image: CanvasImageSource & { timestamp?: number; duration?: number; close?: () => void } }>;
        close?: () => void;
      };
    }).ImageDecoder;
    if (!Decoder) return;
    let cancel = false;
    const request = new AbortController();
    const run = async () => {
      const response = await fetch(src, { signal: request.signal });
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (cancel) return;
      const decoder = new Decoder({ data: bytes, type: "image/gif" });
      try {
        await decoder.tracks.ready;
        const count = decoder.tracks.selectedTrack?.frameCount ?? 0;
        if (!count) return;
        const step = count > 32 ? Math.ceil(count / 32) : 1;
        const urls: string[] = [];
        let length = 0;
        for (let index = 0; index < count; index += step) {
          if (cancel) return;
          const decoded = await decoder.decode({ frameIndex: index });
          const frame = decoded.image;
          const stamp = typeof frame.timestamp === "number" ? frame.timestamp / 1_000_000 : index / 8;
          const span = typeof frame.duration === "number" ? frame.duration / 1_000_000 : 1 / 8;
          length = Math.max(length, stamp + span);
          const canvas = document.createElement("canvas");
          canvas.width = 96;
          canvas.height = 54;
          try {
            if (cancel) return;
            canvas.getContext("2d")?.drawImage(frame, 0, 0, 96, 54);
          } finally {
            frame.close?.();
          }
          urls.push(canvas.toDataURL("image/jpeg", 0.7));
        }
        if (cancel || !urls.length) return;
        setFilm(urls);
        setDuration(length || urls.length / 8);
        setEnd(Math.min(length || urls.length / 8, 1));
      } finally {
        decoder.close?.();
      }
    };
    void run().catch(() => {});
    return () => {
      cancel = true;
      request.abort();
    };
  }, [open, video, gif, src]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    const media = videoRef.current ?? stillRef.current;
    if (!open || !canvas || !stage || !media) return;
    const fit = () => {
      const box = media.getBoundingClientRect();
      const host = stage.getBoundingClientRect();
      const naturalW = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
      const naturalH = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
      const inner = containedMediaRect(box.width, box.height, naturalW, naturalH);
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      canvas.style.left = `${box.left - host.left + inner.left}px`;
      canvas.style.top = `${box.top - host.top + inner.top}px`;
      canvas.style.width = `${inner.width}px`;
      canvas.style.height = `${inner.height}px`;
      canvas.width = Math.max(1, Math.round(inner.width * dpr));
      canvas.height = Math.max(1, Math.round(inner.height * dpr));
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const shown = draft ? [...marks, draft] : marks;
      paintMarks(ctx, shown, inner.width, inner.height, hover);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(media);
    observer.observe(stage);
    media.addEventListener("loadedmetadata", fit);
    media.addEventListener("load", fit);
    return () => {
      observer.disconnect();
      media.removeEventListener("loadedmetadata", fit);
      media.removeEventListener("load", fit);
    };
  }, [marks, draft, hover, open, prefixOn, annotateOn, audioOn]);

  const point = (event: { clientX: number; clientY: number; currentTarget: HTMLCanvasElement }): Point => {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (event.clientX - box.left) / Math.max(1, box.width))),
      y: Math.min(1, Math.max(0, (event.clientY - box.top) / Math.max(1, box.height))),
    };
  };

  const seek = (seconds: number) => {
    const node = videoRef.current;
    if (!node) return;
    node.pause();
    const length = Number.isFinite(node.duration) ? node.duration : seconds;
    const next = Math.min(length, Math.max(0, seconds));
    if (Math.abs(node.currentTime - next) > 0.02) node.currentTime = next;
  };

  const place = (clientX: number) => {
    const lane = laneRef.current;
    if (!lane || duration <= 0) return 0;
    const box = lane.getBoundingClientRect();
    return Math.min(duration, Math.max(0, ((clientX - box.left) / Math.max(1, box.width)) * duration));
  };

  const onLaneDown = (kind: "start" | "end" | "move") => (event: ReactPointerEvent<HTMLElement>) => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = kind;
    grab.current = { x: event.clientX, start, end };
  };

  const onLaneMove = (event: ReactPointerEvent<HTMLElement>) => {
    const kind = drag.current;
    if (!kind || duration <= 0) return;
    const at = place(event.clientX);
    if (kind === "scrub") {
      seek(at);
      return;
    }
    if (kind === "move") {
      const delta = place(event.clientX) - place(grab.current.x);
      const span = grab.current.end - grab.current.start;
      const nextStart = Math.min(Math.max(0, grab.current.start + delta), duration - span);
      setStart(nextStart);
      setEnd(nextStart + span);
      seek(at);
      return;
    }
    if (kind === "start") {
      const next = Math.min(at, end - 0.15);
      setStart(Math.max(0, next));
      seek(Math.max(0, next));
      return;
    }
    const nextEnd = Math.max(start + 0.15, Math.min(duration, at));
    setEnd(nextEnd);
    seek(nextEnd);
  };

  const onLaneScrub = (event: ReactPointerEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest(".media-lane-handle, .media-lane-region, .media-wave-span")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = "scrub";
    seek(place(event.clientX));
  };

  const addNote = () => {
    const trimmed = note.trim();
    if (!trimmed || (video && end <= start)) return;
    if (editing) {
      setSpans((current) => current.map((item) => item.id === editing ? { ...item, text: trimmed, start, end, marks, heard: [...heard] } : item));
      setEditing(null);
      setNote("");
      setMarks([]);
      return;
    }
    const color = SPAN_COLORS[spans.length % SPAN_COLORS.length];
    const savedStart = start;
    const savedEnd = end;
    setSpans((current) => [...current, {
      id: `span_${Date.now().toString(36)}`,
      text: trimmed,
      start: savedStart,
      end: savedEnd,
      color,
      marks,
      heard: [...heard],
    }]);
    setMarks([]);
    setNote("");
    const width = Math.max(0.4, savedEnd - savedStart);
    let nextStart = savedEnd;
    if (nextStart + 0.3 >= duration) nextStart = 0;
    const nextEnd = Math.min(duration, nextStart + width);
    setStart(nextStart);
    setEnd(Math.max(nextStart + 0.3, nextEnd));
    seek(nextStart);
  };

  const commitText = () => {
    const pop = textPop;
    if (!pop) return;
    const value = pop.value.trim();
    setTextPop(null);
    if (!value) return;
    setMarks((current) => [...current, { tool: "text", color: ink, x: pop.nx, y: pop.ny, text: value, font: textFont }]);
  };

  const finish = async () => {
    if (finishing) return;
    const ticket = ++capture.current;
    setFinishing(true);
    const pending = note.trim();
    const live = (pending || marks.length) && (!video || end > start)
      ? [{ id: "pending", text: pending, start, end, color: SPAN_COLORS[spans.length % SPAN_COLORS.length], marks, heard: [...heard] }]
      : [];
    const written = editing
      ? spans.map(span => span.id === editing && live[0]
        ? { ...live[0], id: span.id, color: span.color } : span)
      : [...spans, ...live];
    const leave = () => {
      close();
      setEditing(null);
      setSpans([]);
      setNote("");
      setMarks([]);
    };
    if (doneStep(written.length, false) === "close") {
      leave();
      return;
    }
    const prefixLines = PREFIX_KINDS.flatMap((kind) => {
      const reason = prefixes[kind].trim();
      return reason ? [`${kind[0].toUpperCase()}${kind.slice(1)}: ${reason}`] : [];
    });
    const detail = [
      "Direct attention: read note 1 with picture 1, note 2 with picture 2, and so on. Each picture is that note's frame with only that note's marks drawn on it. The marks are the user's pointer, not part of the scene.",
      prefixLines.length
        ? `A prefix is the predefined meaning of that kind of mark. The note text overrides it whenever the two disagree.\n${prefixLines.join("\n")}`
        : "",
      timed
        ? "On video, the note covers its whole time range. The picture is one sample from inside that range."
        : "This is a still. The marks apply to this picture.",
      `File: ${image.name}`,
      `Notes:\n${written.map((span, index) => {
        const named = span.marks.map((mark) => markPhrase(mark, prefixes));
        const when = timed ? `${preciseClock(span.start)}–${preciseClock(span.end)} ` : "";
        const heardNames = video
          ? (span.heard ?? []).map((index) => tracks.find((row) => row.index === index)?.label).filter((label): label is string => Boolean(label))
          : [];
        const sound = video && tracks.length ? ` heard ${heardNames.join(", ") || "none"}` : "";
        const writtenNote = span.text.trim();
        const body = writtenNote
          ? `Note: ${writtenNote}`
          : (named.length ? "No note text, so the predefined prefix stands." : "");
        return `${index + 1}. ${when}${named.length ? `marks ${named.join("; ")}. ` : ""}${body}${sound}`;
      }).join("\n")}`,
      video && tracks.length > 1 && written.some((span) => span.heard?.includes(0) && (span.heard?.length ?? 0) > 1)
        ? "A note that hears the full mix and a later stem will play that sound twice."
        : "",
      `NoteData: ${JSON.stringify(written)}`,
      `PrefixData: ${JSON.stringify(prefixes)}`,
    ].join("\n");
    let frame: ChatImage | undefined;
    try {
      const media = videoRef.current ?? stillRef.current;
      const rawWidth = media instanceof HTMLVideoElement ? media.videoWidth : media?.naturalWidth ?? 0;
      const rawHeight = media instanceof HTMLVideoElement ? media.videoHeight : media?.naturalHeight ?? 0;
      if (media && rawWidth > 0 && rawHeight > 0) {
        const scale = Math.min(1, 1600 / Math.max(rawWidth, rawHeight));
        const width = Math.max(1, Math.round(rawWidth * scale));
        const height = Math.max(1, Math.round(rawHeight * scale));
        const shot = document.createElement("canvas");
        shot.width = width;
        shot.height = height;
        const ctx = shot.getContext("2d");
        const samples: string[] = [];
        if (ctx) {
          for (const span of written) {
            if (media instanceof HTMLVideoElement) {
              media.pause();
              if (Math.abs(media.currentTime - span.start) > 0.08) {
                media.currentTime = span.start;
                await waitForSeek(media, 500);
                if (ticket !== capture.current) return;
              }
            }
            ctx.drawImage(media, 0, 0, width, height);
            paintMarks(ctx, span.marks, width, height);
            const data = (shot.toDataURL("image/jpeg", 0.86).split(",")[1]) ?? "";
            if (data) samples.push(data);
          }
        }
        if (samples[0]) {
          const mediaSource = (image.mediaPath ?? image.sourcePath)?.trim();
          frame = {
            id: `mark_${Date.now().toString(36)}`,
            name: image.name,
            mimeType: "image/jpeg",
            data: samples[0],
            kind: "image",
            text: detail,
            ...(samples.length > 1 ? { derivedImages: samples.slice(1).map((data, index) => ({
              id: `mark_${index + 2}`,
              name: image.name,
              mimeType: "image/jpeg",
              data,
              kind: "image" as const,
            })) } : {}),
            ...(mediaSource ? { sourcePath: mediaSource } : {}),
          };
        }
      }
    } catch {
      frame = undefined;
    }
    if (ticket !== capture.current) return;
    const step = doneStep(written.length, Boolean(frame));
    if (step === "send-frame" && frame) onDrop?.("", frame);
    if (step === "send-text") {
      onDrop?.("", {
        id: `mark_${Date.now().toString(36)}`,
        name: image.name,
        mimeType: "text/plain",
        data: "",
        kind: "file",
        text: detail,
        ...(image.sourcePath ? { sourcePath: image.sourcePath } : {}),
      });
    }
    leave();
  };

  const region = duration > 0 ? { left: `${(start / duration) * 100}%`, width: `${((end - start) / duration) * 100}%` } : { left: "0%", width: "100%" };
  const gifStill = gif && film.length && duration > 0
    ? film[Math.min(film.length - 1, Math.max(0, Math.round((start / duration) * (film.length - 1))))]
    : "";
  const loadSpan = (span: NoteSpan) => {
    setEditing(span.id);
    setNote(span.text);
    setStart(span.start);
    setEnd(span.end);
    setMarks(span.marks);
    if (span.heard) setHeard(span.heard);
    seek(span.start);
  };

  return (
    <>
      {hideTile ? null : (
      <figure className={`tool-player-slot${video ? " is-video" : ""}`}>
        <button type="button" className="tool-player-hit" onClick={reveal} aria-label={`Open ${image.name}`}>
          {video ? (
            <video
              className="tool-player"
              src={src}
              muted
              playsInline
              preload="metadata"
              onError={onError}
              onLoadedData={(event) => {
                const node = event.currentTarget;
                if (node.dataset.held === "1") return;
                node.dataset.held = "1";
                void node.play().then(() => node.pause()).catch(() => undefined);
              }}
            />
          ) : (
            <img className="tool-player" src={src} alt="" onError={onError} />
          )}
        </button>
        <button type="button" className="tool-player-name" onClick={reveal}>
          {image.name}
        </button>
      </figure>
      )}
      {open ? (() => {
        const modal = (
          <div className="image-zoom media-focus" role="dialog" aria-modal="true" aria-label={image.name} onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
            <button className="image-zoom-close" type="button" onClick={close} aria-label="Close">
            Close
          </button>
          <div
            ref={sheetRef}
            className={`media-focus-sheet${prefixOn ? " is-prefix" : ""}`}
            style={prefixOn && sheetBox ? { width: sheetBox.width, height: sheetBox.height, boxSizing: "border-box" } : undefined}
          >
            <header className="media-focus-head">
              <strong>{image.name}</strong>
            </header>
            <div className="media-focus-body">
              <div className="media-toolbox" role="toolbar" aria-label="Tools">
                <button type="button" className={annotateOn ? "is-on" : ""} aria-pressed={annotateOn} onClick={() => { if (prefixOn) { setPrefixOn(false); setAnnotateOn(true); return; } setAnnotateOn((current) => !current); }}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19 15 5l4 4L9 23H5v-4z" /></svg>
                  <span>Annotate</span>
                </button>
                {video ? (
                  <button type="button" className={audioOn ? "is-on" : ""} aria-pressed={audioOn} onClick={() => { if (prefixOn) { setPrefixOn(false); setAudioOn(true); return; } setAudioOn((current) => !current); }}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6L8 10H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" /></svg>
                    <span>Audio</span>
                  </button>
                ) : null}
                <button type="button" className={`is-prefix-toggle${prefixOn ? " is-on" : ""}`} aria-pressed={prefixOn} onClick={togglePrefix}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6h12M6 12h12M6 18h8" /></svg>
                  <span>Prefix</span>
                </button>
              </div>
              <div className="media-stage-column">
                {annotateOn ? (
                  <div className="media-annotate" role="toolbar" aria-label="Annotate">
                    {TOOLS.map((kind) => (
                      <button key={kind} type="button" className={`${tool === kind ? "is-on" : ""}${kind === "delete" ? " is-erase" : ""}`} aria-pressed={tool === kind} aria-label={kind} onClick={() => { setTool(kind); setHover(null); }}>
                        <ToolIcon tool={kind} />
                        <span>{kind}</span>
                      </button>
                    ))}
                    {tool === "text" ? (
                      <div className="media-fonts" role="radiogroup" aria-label="Font">
                        {TEXT_FONTS.map((font) => (
                          <button
                            key={font.id}
                            type="button"
                            role="radio"
                            className={textFont === font.id ? "is-on" : ""}
                            aria-checked={textFont === font.id}
                            style={{ fontFamily: font.family }}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => setTextFont(font.id)}
                          >
                            {font.label}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <div className="media-ink" role="radiogroup" aria-label="Markup color">
                      {MARK_COLORS.map((color) => (
                        <button
                          key={color.name}
                          type="button"
                          role="radio"
                          className={ink === color.value ? "is-on" : ""}
                          aria-checked={ink === color.value}
                          aria-label={color.name}
                          style={{ background: color.value }}
                          onClick={() => setInk(color.value)}
                        />
                      ))}
                    </div>
                  </div>
                ) : null}
                {prefixOn ? (
                  <form className="media-prefix" aria-label="Prefixes" onSubmit={(event) => event.preventDefault()}>
                    {PREFIX_KINDS.map((kind) => (
                      <label key={kind}>
                        <span>{kind}</span>
                        <input
                          aria-label={`${kind} prefix`}
                          placeholder="Prefix"
                          value={prefixes[kind]}
                          onChange={(event) => setPrefixes((current) => ({ ...current, [kind]: event.target.value }))}
                        />
                      </label>
                    ))}
                  </form>
                ) : null}
                {video && audioOn && probed && tracks.length === 0 ? (
                  <div className="media-audio-pop is-warn" role="alert" aria-label="Audio tracks">
                    <p>No audio tracks</p>
                  </div>
                ) : null}
                <div className="media-focus-stage" ref={stageRef}>
                {video ? (
                  <video
                    ref={videoRef}
                    className="media-focus-player"
                    src={src}
                    crossOrigin="anonymous"
                    controls
                    muted={probed && tracks.length > 0 && heard.length === 0}
                    playsInline
                    preload="auto"
                    onError={onError}
                    onPlay={(event) => {
                      const node = event.currentTarget;
                      if (end > start && (node.currentTime < start || node.currentTime >= end)) node.currentTime = start;
                    }}
                    onTimeUpdate={(event) => {
                      const node = event.currentTarget;
                      if (!(end > start) || node.paused) return;
                      if (node.currentTime >= end - 0.04) node.currentTime = start;
                    }}
                    onLoadedMetadata={(event) => {
                      const length = event.currentTarget.duration;
                      if (!Number.isFinite(length)) return;
                      setDuration(length);
                      const range = remembered ? mediaNoteLines(remembered).range : "";
                      if (range.includes("–")) {
                        const [from, to] = range.split("–");
                        setStart(Math.min(length, clockToSeconds(from)));
                        setEnd(Math.min(length, Math.max(clockToSeconds(to), clockToSeconds(from) + 0.15)));
                        return;
                      }
                      setEnd((current) => (current > 0 ? current : Math.min(length, 4)));
                    }}
                  />
                ) : (
                  <img ref={stillRef} className="media-focus-player" src={gifStill || src} alt={image.name} crossOrigin="anonymous" />
                )}
                <canvas
                  ref={canvasRef}
                  className={`media-focus-draw${annotateOn ? " is-armed" : ""}${tool === "delete" ? " is-erase" : ""}`}
                  onPointerDown={(event) => {
                    if (!annotateOn || tool === "delete" || tool === "text") return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    const at = point(event);
                    const next: Mark = tool === "draw" ? { tool: "draw", points: [at], color: ink } : { tool, color: ink, ...at, x2: at.x, y2: at.y };
                    stroke.current = next;
                    setDraft(next);
                  }}
                  onPointerMove={(event) => {
                    const at = point(event);
                    if (tool === "delete") {
                      setHover(topMark(marks, at));
                      return;
                    }
                    const current = stroke.current;
                    if (!current || current.tool === "text") return;
                    if (current.tool === "draw") {
                      current.points.push(at);
                      setDraft({ tool: "draw", points: current.points.slice(), color: current.color });
                      return;
                    }
                    const next = { ...current, x2: at.x, y2: at.y };
                    stroke.current = next;
                    setDraft(next);
                  }}
                  onClick={(event) => {
                    if (!annotateOn) return;
                    const at = point(event);
                    if (tool === "delete") {
                      const index = topMark(marks, at);
                      if (index == null) return;
                      setMarks((current) => current.filter((_, item) => item !== index));
                      setHover(null);
                      return;
                    }
                    if (tool !== "text") return;
                    commitText();
                    const stage = stageRef.current?.getBoundingClientRect();
                    if (!stage) return;
                    setTextPop({ x: event.clientX - stage.left, y: event.clientY - stage.top, nx: at.x, ny: at.y, value: "" });
                  }}
                  onPointerUp={() => {
                    const done = stroke.current;
                    if (!done || done.tool === "text") return;
                    stroke.current = null;
                    const tiny = done.tool === "draw"
                      ? done.points.length < 2
                      : Math.abs(done.x2 - done.x) < 0.012 && Math.abs(done.y2 - done.y) < 0.012;
                    if (tiny) {
                      setDraft(null);
                      return;
                    }
                    setMarks((current) => [...current, done]);
                    setDraft(null);
                  }}
                  onPointerLeave={() => setHover(null)}
                />
                {textPop ? (
                  <form
                    className="media-text-pop"
                    style={{ left: textPop.x, top: textPop.y, color: ink, fontFamily: TEXT_FONTS.find((item) => item.id === textFont)?.family }}
                    onSubmit={(event) => {
                      event.preventDefault();
                      commitText();
                    }}
                  >
                    <input
                      aria-label="Annotation text"
                      autoFocus
                      placeholder="Text"
                      value={textPop.value}
                      onChange={(event) => setTextPop((current) => current ? { ...current, value: event.target.value } : current)}
                      onKeyDown={(event) => {
                        if (event.key !== "Escape") return;
                        event.preventDefault();
                        event.stopPropagation();
                        setTextPop(null);
                      }}
                    />
                  </form>
                ) : null}
              </div>
              </div>
              <aside className={`media-notes${spans.length === 0 ? " is-empty" : ""}`} aria-label="Notes">
                <h3>Notes</h3>
                {spans.length === 0 ? null : (
                <ol>
                  {spans.map((span, index) => (
                    <li key={span.id} className={editing === span.id ? "is-on" : ""}>
                      <i style={{ background: span.color }} />
                      <button type="button" className={`media-note-edit${editing === span.id ? " is-on" : ""}`} onClick={() => loadSpan(span)}>
                        {timed ? <em>{preciseClock(span.start)}–{preciseClock(span.end)}</em> : null}
                        <span>{span.text}</span>
                      </button>
                      <button type="button" aria-label={`Remove note ${index + 1}`} onClick={() => {
                        setSpans(current => current.filter(item => item.id !== span.id));
                        if (editing === span.id) {
                          setEditing(null);
                          setNote("");
                          setMarks([]);
                          setTextPop(null);
                        }
                      }}>×</button>
                    </li>
                  ))}
                </ol>
                )}
              </aside>
            </div>
            {video || gif ? (
              <div className="media-timeline">
              <div className="media-row">
              <span className="media-axis">Frames</span>
              <div className="media-lane" ref={laneRef} onPointerDown={onLaneScrub} onPointerMove={onLaneMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
                <div className="media-lane-film" aria-hidden="true">
                  {film.map((url, index) => <img key={index} src={url} alt="" />)}
                </div>
                {spans.map((span) => (
                  <button
                    key={span.id}
                    type="button"
                    className="media-lane-region is-saved"
                    style={duration > 0 ? { left: `${(span.start / duration) * 100}%`, width: `${((span.end - span.start) / duration) * 100}%`, ["--span" as string]: span.color } : { left: "0%", width: "0%", ["--span" as string]: span.color }}
                    aria-label={span.text}
                    onClick={() => loadSpan(span)}
                  />
                ))}
                <div className="media-lane-region" style={region} aria-label="Selected stretch" onPointerDown={onLaneDown("move")} onPointerMove={onLaneMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
                <span className="media-lane-readout" style={{ left: region.left }}>{preciseClock(start)}</span>
                <span className="media-lane-readout" style={{ left: `calc(${region.left} + ${region.width})` }}>{preciseClock(end)}</span>
                <button type="button" className="media-lane-handle" style={{ left: region.left }} aria-label="In point" onPointerDown={onLaneDown("start")} onPointerMove={onLaneMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
                <button type="button" className="media-lane-handle" style={{ left: `calc(${region.left} + ${region.width})` }} aria-label="Out point" onPointerDown={onLaneDown("end")} onPointerMove={onLaneMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
              </div>
              </div>
              {video && wave.length ? (
                <div className={`media-wave-slot${audioOn ? " is-open" : ""}`}>
                <div className="media-wave" aria-label="Audio">
                  <div className="media-wave-axes">
                    {wave.map((row) => (
                      <span key={row.label}>{row.label}</span>
                    ))}
                  </div>
                  <div className="media-wave-field" onPointerDown={onLaneScrub} onPointerMove={onLaneMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
                    {wave.map((row, rowIndex) => (
                      <div key={row.label} className={`media-wave-line${rowIndex === 0 ? " is-first" : ""}`}>
                        <svg className="media-wave-shape" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
                          <path d={waveShape(row.peaks)} />
                        </svg>
                      </div>
                    ))}
                    {spans.map((span) => (
                      <b
                        key={span.id}
                        className="media-wave-span"
                        style={duration > 0 ? { left: `${(span.start / duration) * 100}%`, width: `${((span.end - span.start) / duration) * 100}%`, ["--span" as string]: span.color } : { left: "0%", width: "0%", ["--span" as string]: span.color }}
                      />
                    ))}
                    <b className="media-wave-live" style={region} />
                  </div>
                </div>
                </div>
              ) : null}
              </div>
            ) : null}
            <form
              className="media-focus-compose"
              onSubmit={(event) => {
                event.preventDefault();
                addNote();
              }}
            >
              <input
                aria-label="Note for the chat"
                placeholder={timed ? "Add a note for this stretch" : "Add a note"}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
              <button type="submit" disabled={finishing || !note.trim() || (video && end <= start)}>{editing ? "Save" : "Add note"}</button>
              <button type="button" className="media-focus-done" disabled={finishing} onClick={() => void finish()}>{finishing ? "Saving…" : "Done"}</button>
            </form>
          </div>
        </div>
        );
        return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
      })() : null}
    </>
  );
}

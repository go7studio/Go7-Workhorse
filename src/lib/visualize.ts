/**
 * A diagram the desk can draw. Version 1 is read-only: boxes, arrows, and
 * sources. The model returns this JSON. Workhorse does not run HTML or script
 * from it.
 */
export const VISUALIZE_VERSION = 1;

export type VisualClaim = "verified" | "inferred" | "unknown";

export type VisualSource = {
  path: string;
  startLine?: number;
  endLine?: number;
};

export type VisualNode = {
  id: string;
  label: string;
  detail?: string;
  claim: VisualClaim;
  sources: VisualSource[];
};

export type VisualEdge = {
  id: string;
  from: string;
  to: string;
  label: string;
  detail?: string;
  claim: VisualClaim;
  sources: VisualSource[];
};

export type VisualView = {
  id: string;
  name: string;
  /** Same node ids as the graph. Missing means every node. */
  nodeIds?: string[];
};

export type VisualGraph = {
  version: 1;
  title: string;
  nodes: VisualNode[];
  edges: VisualEdge[];
  views?: VisualView[];
};

export type VisualPoint = { x: number; y: number };

export type StoredVisual = {
  graph: VisualGraph;
  layout: Record<string, VisualPoint>;
  viewId?: string;
  error?: string;
};

const CLAIMS = new Set<VisualClaim>(["verified", "inferred", "unknown"]);
const MAX_NODES = 40;
const MAX_EDGES = 80;

export type VisualContextInput = {
  includeChat: boolean;
  chatTitle?: string;
  chatText?: string;
  includeTab: boolean;
  tab?: { id: string; title: string; text?: string } | null;
  files: { path: string; text: string }[];
  /** Open tabs the person did not pick. Never copied into the prompt. */
  otherTabs?: { id: string; title: string; text?: string }[];
};

/**
 * The current chat is optional context for the diagram, not a dump of the desk.
 * Prior diagram instructions and "call this tool" lines are not part of the system
 * being drawn, so they stay out of the prompt.
 */
export function visualChatExcerpt(messages: { role?: string; kind?: string; text?: string; diagram?: boolean }[]): string {
  const kept: string[] = [];
  for (const message of messages) {
    if (message.role === "system" || message.kind === "tool" || message.kind === "thought") continue;
    const text = message.text?.trim() ?? "";
    if (!text) continue;
    if (text.startsWith("Reply with one JSON object")) continue;
    if (message.diagram && /"version"\s*:/.test(text)) continue;
    if (/^Call the tool\b/i.test(text)) continue;
    kept.push(text);
  }
  return kept.slice(-8).join("\n\n");
}

/** The sentence the chat shows after a diagram reply. The canvas holds the graph. */
export function diagramReplyNote(graph: { title?: string; nodes: { label?: string }[]; views?: { name?: string }[] }): string {
  const labels = graph.nodes.map((node) => node.label?.trim() ?? "").filter(Boolean);
  const head = labels.slice(0, 6).join(", ");
  const extra = labels.length > 6 ? `, and ${labels.length - 6} more` : "";
  const views = (graph.views ?? []).map((view) => view.name?.trim() ?? "").filter(Boolean);
  const viewLine = views.length > 0 ? ` Views: ${views.join(" and ")}.` : "";
  const title = graph.title?.trim() ? ` for ${graph.title.trim()}` : "";
  const count = graph.nodes.length;
  return `Built ${count} ${count === 1 ? "node" : "nodes"}${title}. ${head}${extra}.${viewLine}`.replace(/[ \t]+/g, " ").trim();
}

export function assembleVisualContext(input: VisualContextInput): { text: string; tabIds: string[]; paths: string[] } {
  const parts: string[] = [];
  const tabIds: string[] = [];
  const paths: string[] = [];
  if (input.includeChat && input.chatText?.trim()) {
    parts.push(`This chat${input.chatTitle ? ` (${input.chatTitle})` : ""}:\n${clip(input.chatText, 8_000)}`);
  }
  if (input.includeTab && input.tab) {
    tabIds.push(input.tab.id);
    const body = input.tab.text?.trim() ? `\n${clip(input.tab.text, 6_000)}` : "";
    parts.push(`Selected browser tab ${input.tab.title}:${body}`);
  }
  for (const file of input.files) {
    if (!file.path.trim()) continue;
    paths.push(file.path);
    parts.push(`File ${file.path}:\n${clip(file.text, 6_000)}`);
  }
  return { text: parts.join("\n\n") || "(No context selected.)", tabIds, paths };
}

export function visualizePrompt(request: string, context: string): string {
  return [
    "Reply with one JSON object and nothing else. Fence it as ```json.",
    "Do not return HTML or JavaScript. Do not create or edit files. The diagram is the whole reply.",
    "Use schema version 1:",
    '{ "version": 1, "title": "", "nodes": [{ "id": "", "label": "", "detail": "", "claim": "verified|inferred|unknown", "sources": [{ "path": "", "startLine": 1 }] }], "edges": [{ "id": "", "from": "", "to": "", "label": "", "detail": "", "claim": "verified|inferred|unknown", "sources": [{ "path": "" }] }], "views": [{ "id": "", "name": "", "nodeIds": [] }] }',
    "views is optional. Node ids stay stable across views.",
    "Do not invent a connection that is not in the context. If you are unsure, set claim to inferred or unknown.",
    "Do not include coordinates. The desk snaps every box onto a grid so boxes neither cover each other nor sit far apart.",
    "",
    `Request: ${request.trim()}`,
    "",
    "Context:",
    context,
  ].join("\n");
}

function clip(text: string, max: number): string {
  const value = text.trim();
  if (value.length <= max) return value;
  return `${value.slice(0, max)}\n…`;
}

function claimOf(value: unknown, hasSource: boolean): VisualClaim {
  const claim = typeof value === "string" && CLAIMS.has(value as VisualClaim) ? (value as VisualClaim) : "unknown";
  if (claim === "verified" && !hasSource) return "inferred";
  return claim;
}

function sourcesOf(value: unknown): VisualSource[] {
  if (!Array.isArray(value)) return [];
  const sources: VisualSource[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const path = typeof row.path === "string" ? row.path.trim() : "";
    if (!path || path.length > 500) continue;
    const startLine = lineOf(row.startLine);
    const endLine = lineOf(row.endLine);
    sources.push({
      path,
      ...(startLine ? { startLine } : {}),
      ...(endLine ? { endLine } : {}),
    });
  }
  return sources;
}

function lineOf(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : undefined;
}

export type VisualParse =
  | { ok: true; graph: VisualGraph; outside: string[] }
  | { ok: false; error: string };

/** Accept only the versioned object. HTML and script text is not a graph. */
export function parseVisualGraph(raw: unknown, allowedPaths?: readonly string[]): VisualParse {
  if (typeof raw === "string") {
    const extracted = extractVisualJson(raw);
    if (!extracted.ok) return extracted;
    return parseVisualGraph(extracted.value, allowedPaths);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "The reply is not a JSON object." };
  const record = raw as Record<string, unknown>;
  if (record.version !== VISUALIZE_VERSION) return { ok: false, error: "The graph version is not 1." };
  const title = typeof record.title === "string" ? record.title.trim() : "";
  if (!title) return { ok: false, error: "The graph needs a title." };
  if (!Array.isArray(record.nodes)) return { ok: false, error: "The graph needs a nodes list." };
  if (record.nodes.length > MAX_NODES) return { ok: false, error: "That graph has too many nodes." };
  if (record.edges !== undefined && !Array.isArray(record.edges)) return { ok: false, error: "Edges must be a list." };
  const edgeRows = Array.isArray(record.edges) ? record.edges : [];
  if (edgeRows.length > MAX_EDGES) return { ok: false, error: "That graph has too many arrows." };
  const allowed = allowedPaths ? new Set(allowedPaths) : undefined;
  const outside: string[] = [];
  const nodes: VisualNode[] = [];
  const ids = new Set<string>();
  for (const item of record.nodes) {
    if (!item || typeof item !== "object") return { ok: false, error: "A node is not an object." };
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const label = typeof row.label === "string" ? row.label.trim() : "";
    if (!id || !label) return { ok: false, error: "Each node needs an id and a label." };
    if (ids.has(id)) return { ok: false, error: `Node “${id}” is repeated.` };
    ids.add(id);
    const sources = sourcesOf(row.sources);
    for (const source of sources) {
      if (allowed && !allowed.has(source.path)) outside.push(source.path);
    }
    const detail = typeof row.detail === "string" ? row.detail.trim() : "";
    nodes.push({
      id,
      label,
      ...(detail ? { detail } : {}),
      claim: claimOf(row.claim, sources.length > 0 && sources.every((source) => !allowed || allowed.has(source.path))),
      sources,
    });
  }
  const edges: VisualEdge[] = [];
  const edgeIds = new Set<string>();
  for (const item of edgeRows) {
    if (!item || typeof item !== "object") return { ok: false, error: "An arrow is not an object." };
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const from = typeof row.from === "string" ? row.from.trim() : "";
    const to = typeof row.to === "string" ? row.to.trim() : "";
    const label = typeof row.label === "string" ? row.label.trim() : "";
    if (!id || !from || !to || !label) return { ok: false, error: "Each arrow needs an id, two ends, and a label." };
    if (!ids.has(from) || !ids.has(to)) return { ok: false, error: `Arrow “${id}” points at a missing node.` };
    if (edgeIds.has(id)) return { ok: false, error: `Arrow “${id}” is repeated.` };
    edgeIds.add(id);
    const sources = sourcesOf(row.sources);
    for (const source of sources) {
      if (allowed && !allowed.has(source.path)) outside.push(source.path);
    }
    const detail = typeof row.detail === "string" ? row.detail.trim() : "";
    const trusted = sources.length > 0 && sources.every((source) => !allowed || allowed.has(source.path));
    edges.push({
      id,
      from,
      to,
      label,
      ...(detail ? { detail } : {}),
      claim: claimOf(row.claim, trusted),
      sources,
    });
  }
  let views: VisualView[] | undefined;
  if (record.views !== undefined) {
    if (!Array.isArray(record.views)) return { ok: false, error: "Views must be a list." };
    views = [];
    for (const item of record.views) {
      if (!item || typeof item !== "object") return { ok: false, error: "A view is not an object." };
      const row = item as Record<string, unknown>;
      const id = typeof row.id === "string" ? row.id.trim() : "";
      const name = typeof row.name === "string" ? row.name.trim() : "";
      if (!id || !name) return { ok: false, error: "Each view needs an id and a name." };
      const nodeIds = Array.isArray(row.nodeIds)
        ? row.nodeIds.filter((nodeId): nodeId is string => typeof nodeId === "string" && ids.has(nodeId.trim())).map((nodeId) => nodeId.trim())
        : undefined;
      views.push({ id, name, ...(nodeIds ? { nodeIds } : {}) });
    }
  }
  return { ok: true, graph: { version: 1, title, nodes, edges, ...(views && views.length > 0 ? { views } : {}) }, outside };
}

export function extractVisualJson(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const fenced = /```json\s*([\s\S]*?)```/i.exec(text);
  const body = (fenced?.[1] ?? text).trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) return { ok: false, error: "No JSON object in the reply." };
  try {
    return { ok: true, value: JSON.parse(body.slice(start, end + 1)) as unknown };
  } catch {
    return { ok: false, error: "The JSON in the reply did not parse." };
  }
}

const ZOOM_MIN = 0.4;
const ZOOM_MAX = 2.6;

export const VISUAL_CLAIM_TEXT: Record<VisualClaim, string> = {
  verified: "Verified means this box or arrow cites a source. The link in the card is the file it comes from.",
  inferred: "Inferred means this is a reasonable reading, and nothing quotes it directly. An arrow marked verified with no source is shown as inferred.",
  unknown: "Unknown means the selected context never shows this. It stays on the diagram so a destination is not invented.",
};

export const VISUAL_BOX_W = 168;
export const VISUAL_BOX_H = 52;
/** Room between cards for a full relationship label. */
export const VISUAL_GRID_X = VISUAL_BOX_W + 128;
export const VISUAL_GRID_Y = VISUAL_BOX_H + 36;

/**
 * Wheel zoom that stays under the cursor.
 *
 * `pointerX/Y` are inside the stage viewport. A negative `deltaY` zooms in.
 * The world point under the pointer is the same viewport point after the zoom.
 */
export function zoomAtPoint(input: {
  scale: number;
  deltaY: number;
  pointerX: number;
  pointerY: number;
  scrollLeft: number;
  scrollTop: number;
}): { scale: number; scrollLeft: number; scrollTop: number } {
  const factor = input.deltaY < 0 ? 1.12 : 1 / 1.12;
  const scale = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, input.scale * factor));
  const worldX = (input.scrollLeft + input.pointerX) / input.scale;
  const worldY = (input.scrollTop + input.pointerY) / input.scale;
  return {
    scale,
    scrollLeft: worldX * scale - input.pointerX,
    scrollTop: worldY * scale - input.pointerY,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Keep a picture inside the view. A positive origin is an inset. A negative one is scrolled. */
export function clampPictureOrigin(input: {
  originX: number;
  originY: number;
  viewWidth: number;
  viewHeight: number;
  pictureWidth: number;
  pictureHeight: number;
}): { originX: number; originY: number } {
  const originX = input.pictureWidth <= input.viewWidth
    ? clamp(input.originX, 0, input.viewWidth - input.pictureWidth)
    : clamp(input.originX, input.viewWidth - input.pictureWidth, 0);
  const originY = input.pictureHeight <= input.viewHeight
    ? clamp(input.originY, 0, input.viewHeight - input.pictureHeight)
    : clamp(input.originY, input.viewHeight - input.pictureHeight, 0);
  return { originX, originY };
}

/** First look: the dotted card is centered in the pane, and a large one is centered by scrolling. */
export function fittedOrigin(input: {
  contentWidth: number;
  contentHeight: number;
  viewWidth: number;
  viewHeight: number;
}): { scale: number; originX: number; originY: number } {
  const framed = frameAll(input);
  const pictureWidth = input.contentWidth * framed.scale;
  const pictureHeight = input.contentHeight * framed.scale;
  const origin = clampPictureOrigin({
    originX: (input.viewWidth - pictureWidth) / 2,
    originY: (input.viewHeight - pictureHeight) / 2,
    viewWidth: input.viewWidth,
    viewHeight: input.viewHeight,
    pictureWidth,
    pictureHeight,
  });
  return { scale: framed.scale, ...origin };
}

/**
 * Wheel zoom that stays on the cursor and keeps the fitted card in the pane.
 * The picture grows or shrinks around the pointer. It does not jump to the corner.
 */
export function zoomInFrame(input: {
  scale: number;
  deltaY: number;
  pointerX: number;
  pointerY: number;
  originX: number;
  originY: number;
  viewWidth: number;
  viewHeight: number;
  contentWidth: number;
  contentHeight: number;
}): { scale: number; originX: number; originY: number } {
  const factor = input.deltaY < 0 ? 1.12 : 1 / 1.12;
  const scale = clamp(input.scale * factor, ZOOM_MIN, ZOOM_MAX);
  const worldX = (input.pointerX - input.originX) / input.scale;
  const worldY = (input.pointerY - input.originY) / input.scale;
  const pictureWidth = input.contentWidth * scale;
  const pictureHeight = input.contentHeight * scale;
  const origin = clampPictureOrigin({
    originX: input.pointerX - worldX * scale,
    originY: input.pointerY - worldY * scale,
    viewWidth: input.viewWidth,
    viewHeight: input.viewHeight,
    pictureWidth,
    pictureHeight,
  });
  return { scale, ...origin };
}

/** A hand twitch is still a click. Panning starts only after the pointer has actually moved. */
export const VISUAL_CLICK_SLOP = 14;

/**
 * A press on a box or label opens its description.
 * A few pixels of movement stay a click. A real drag pans and leaves the
 * open card alone. The click event after a press must not toggle that card.
 */
export function visualPressResult(input: {
  moved?: boolean;
  distance?: number;
  nodeId?: string | null;
  edgeId?: string | null;
}): { action: "select" | "pan" | "clear"; kind?: "node" | "edge"; id?: string; swallowClick: boolean } {
  const moved = typeof input.distance === "number" ? input.distance >= VISUAL_CLICK_SLOP : input.moved === true;
  if (moved) return { action: "pan", swallowClick: true };
  if (input.nodeId) return { action: "select", kind: "node", id: input.nodeId, swallowClick: true };
  if (input.edgeId) return { action: "select", kind: "edge", id: input.edgeId, swallowClick: true };
  return { action: "clear", swallowClick: false };
}

/**
 * A short description sits beside the clicked box or label, inside the pane.
 * It prefers the space under the element, then above, and stays on screen.
 */
export function placeDescription(input: {
  boxX: number;
  boxY: number;
  boxWidth: number;
  boxHeight: number;
  viewWidth: number;
  viewHeight: number;
  popupWidth?: number;
  popupHeight?: number;
}): { left: number; top: number } {
  const popupWidth = input.popupWidth ?? 240;
  const popupHeight = input.popupHeight ?? 120;
  const gap = 8;
  const margin = 8;
  let top = input.boxY + input.boxHeight + gap;
  if (top + popupHeight > input.viewHeight - margin) top = input.boxY - gap - popupHeight;
  if (top < margin) top = Math.max(margin, input.viewHeight - margin - popupHeight);
  let left = input.boxX;
  if (left + popupWidth > input.viewWidth - margin) left = input.viewWidth - margin - popupWidth;
  if (left < margin) left = margin;
  return { left, top };
}

/** Drag moves the card. The card stays in the pane while it still fits. */
export function panInFrame(input: {
  originX: number;
  originY: number;
  dx: number;
  dy: number;
  viewWidth: number;
  viewHeight: number;
  pictureWidth: number;
  pictureHeight: number;
}): { originX: number; originY: number } {
  return clampPictureOrigin({
    originX: input.originX + input.dx,
    originY: input.originY + input.dy,
    viewWidth: input.viewWidth,
    viewHeight: input.viewHeight,
    pictureWidth: input.pictureWidth,
    pictureHeight: input.pictureHeight,
  });
}

export type EdgeDraw = {
  id: string;
  d: string;
  labelX: number;
  labelY: number;
  labelW: number;
  labelH: number;
};

function labelSize(label: string): { w: number; h: number } {
  return { w: Math.max(56, 22 + label.length * 7.4), h: 26 };
}

function boxesOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function cubicAt(
  x1: number,
  y1: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  x2: number,
  y2: number,
  t: number,
): { x: number; y: number } {
  const u = 1 - t;
  return {
    x: u * u * u * x1 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x2,
    y: u * u * u * y1 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y2,
  };
}

/** A connector that passes through another card is not readable. Samples skip the endpoints. */
function curveHitsBox(
  x1: number,
  y1: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  x2: number,
  y2: number,
  boxes: { x: number; y: number; w: number; h: number }[],
): boolean {
  for (let step = 1; step < 10; step++) {
    const point = cubicAt(x1, y1, c1x, c1y, c2x, c2y, x2, y2, step / 10);
    for (const box of boxes) {
      if (point.x > box.x + 4 && point.x < box.x + box.w - 4 && point.y > box.y + 4 && point.y < box.y + box.h - 4) return true;
    }
  }
  return false;
}

/**
 * A smooth connector that leaves one card and arrives at the next, with the
 * relationship sitting in the open gap where it can be read.
 */
export function drawEdges(
  edges: { id: string; from: string; to: string; label: string }[],
  layout: Record<string, { x: number; y: number }>,
  frame: { x: number; y: number },
): EdgeDraw[] {
  const drawn: EdgeDraw[] = [];
  for (const edge of edges) {
    const from = layout[edge.from];
    const to = layout[edge.to];
    if (!from || !to) continue;
    const fx = from.x - frame.x;
    const fy = from.y - frame.y;
    const tx = to.x - frame.x;
    const ty = to.y - frame.y;
    const dx = tx + NODE_W / 2 - (fx + NODE_W / 2);
    const dy = ty + NODE_H / 2 - (fy + NODE_H / 2);
    const horizontal = Math.abs(dx) >= Math.abs(dy);
    const inset = 8;
    let x1: number;
    let y1: number;
    let x2: number;
    let y2: number;
    if (horizontal) {
      y1 = fy + NODE_H / 2;
      y2 = ty + NODE_H / 2;
      if (dx >= 0) {
        x1 = fx + NODE_W;
        x2 = tx - inset;
      } else {
        x1 = fx;
        x2 = tx + NODE_W + inset;
      }
    } else {
      x1 = fx + NODE_W / 2;
      x2 = tx + NODE_W / 2;
      if (dy >= 0) {
        y1 = fy + NODE_H;
        y2 = ty - inset;
      } else {
        y1 = fy;
        y2 = ty + NODE_H + inset;
      }
    }
    const span = horizontal ? x2 - x1 : y2 - y1;
    const pull = Math.min(56, Math.abs(span) * 0.42);
    const sign = span >= 0 ? 1 : -1;
    let c1x = horizontal ? x1 + sign * pull : x1;
    let c1y = horizontal ? y1 : y1 + sign * pull;
    let c2x = horizontal ? x2 - sign * pull : x2;
    let c2y = horizontal ? y2 : y2 - sign * pull;
    const others = Object.entries(layout)
      .filter(([id]) => id !== edge.from && id !== edge.to)
      .map(([, point]) => ({ x: point.x - frame.x, y: point.y - frame.y, w: NODE_W, h: NODE_H }));
    if (curveHitsBox(x1, y1, c1x, c1y, c2x, c2y, x2, y2, others)) {
      let cleared = false;
      for (const dir of [-1, 1]) {
        if (cleared) break;
        for (let step = 1; step <= 5; step++) {
          const bow = dir * step * 36;
          const nextC1x = horizontal ? c1x : c1x + bow;
          const nextC1y = horizontal ? c1y + bow : c1y;
          const nextC2x = horizontal ? c2x : c2x + bow;
          const nextC2y = horizontal ? c2y + bow : c2y;
          if (curveHitsBox(x1, y1, nextC1x, nextC1y, nextC2x, nextC2y, x2, y2, others)) continue;
          c1x = nextC1x;
          c1y = nextC1y;
          c2x = nextC2x;
          c2y = nextC2y;
          cleared = true;
          break;
        }
      }
    }
    const mid = cubicAt(x1, y1, c1x, c1y, c2x, c2y, x2, y2, 0.5);
    const size = labelSize(edge.label);
    drawn.push({
      id: edge.id,
      d: `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`,
      labelX: mid.x,
      labelY: mid.y,
      labelW: size.w,
      labelH: size.h,
    });
  }
  const placed = drawn.map((edge) => ({ ...edge }));
  for (let pass = 0; pass < 8; pass++) {
    let moved = false;
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const a = placed[i]!;
        const b = placed[j]!;
        const boxA = { x: a.labelX - a.labelW / 2, y: a.labelY - a.labelH / 2, w: a.labelW, h: a.labelH };
        const boxB = { x: b.labelX - b.labelW / 2, y: b.labelY - b.labelH / 2, w: b.labelW, h: b.labelH };
        if (!boxesOverlap(boxA, boxB)) continue;
        const nudge = (Math.min(boxA.h, boxB.h) + 6) / 2;
        if (a.labelY <= b.labelY) {
          a.labelY -= nudge;
          b.labelY += nudge;
        } else {
          a.labelY += nudge;
          b.labelY -= nudge;
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
  const nodeBoxes = Object.values(layout).map((point) => ({
    x: point.x - frame.x,
    y: point.y - frame.y,
    w: NODE_W,
    h: NODE_H,
  }));
  for (const edge of placed) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const box = { x: edge.labelX - edge.labelW / 2, y: edge.labelY - edge.labelH / 2, w: edge.labelW, h: edge.labelH };
      const hit = nodeBoxes.find((node) => boxesOverlap(box, node));
      if (!hit) break;
      const nodeMid = hit.y + hit.h / 2;
      edge.labelY += edge.labelY <= nodeMid ? -(edge.labelH / 2 + 8) : edge.labelH / 2 + 8;
    }
  }
  return placed.map(({ id, d, labelX, labelY, labelW, labelH }) => ({ id, d, labelX, labelY, labelW, labelH }));
}

const NODE_W = VISUAL_BOX_W;
const NODE_H = VISUAL_BOX_H;
const FRAME_PAD = 48;
const GRID_X = VISUAL_GRID_X;
const GRID_Y = VISUAL_GRID_Y;

function cellKey(col: number, row: number): string {
  return `${col},${row}`;
}

function packAxis(values: number[], maxGap: number): Map<number, number> {
  const unique = [...new Set(values)].sort((a, b) => a - b);
  const map = new Map<number, number>();
  for (let index = 0; index < unique.length; index++) {
    const value = unique[index]!;
    if (index === 0) {
      map.set(value, value);
      continue;
    }
    const previous = unique[index - 1]!;
    const gap = Math.min(Math.max(value - previous, 1), maxGap);
    map.set(value, (map.get(previous) ?? previous) + gap);
  }
  return map;
}

function nearestCell(desired: VisualPoint, taken: Set<string>): { col: number; row: number } {
  const exactCol = desired.x / GRID_X;
  const exactRow = desired.y / GRID_Y;
  const col = Math.round(exactCol);
  const row = Math.round(exactRow);
  let best: { col: number; row: number } | null = null;
  let bestDist = Infinity;
  for (let radius = 0; radius < 24; radius++) {
    for (let dc = -radius; dc <= radius; dc++) {
      for (let dr = -radius; dr <= radius; dr++) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) !== radius) continue;
        const nextCol = col + dc;
        const nextRow = row + dr;
        if (taken.has(cellKey(nextCol, nextRow))) continue;
        const dist = (nextCol - exactCol) ** 2 + (nextRow - exactRow) ** 2;
        if (dist < bestDist) {
          bestDist = dist;
          best = { col: nextCol, row: nextRow };
        }
      }
    }
    if (best) return best;
  }
  return { col, row: row + taken.size + 1 };
}

/**
 * Snap boxes onto the grid. A pile splits onto the next free cell, and any
 * empty cell between occupied ones closes. Node order is the order the keys were added.
 */
export function settleLayout(points: Record<string, VisualPoint>): Record<string, VisualPoint> {
  const ids = Object.keys(points);
  const taken = new Set<string>();
  const cells = new Map<string, { col: number; row: number }>();
  for (const id of ids) {
    const cell = nearestCell(points[id] ?? { x: 0, y: 0 }, taken);
    taken.add(cellKey(cell.col, cell.row));
    cells.set(id, cell);
  }
  const colMap = packAxis([...cells.values()].map((cell) => cell.col), 1);
  const rowMap = packAxis([...cells.values()].map((cell) => cell.row), 1);
  const cols: Record<string, { col: number; row: number }> = {};
  let minCol = 0;
  let minRow = 0;
  ids.forEach((id, index) => {
    const cell = cells.get(id)!;
    const col = colMap.get(cell.col) ?? cell.col;
    const row = rowMap.get(cell.row) ?? cell.row;
    if (index === 0 || col < minCol) minCol = col;
    if (index === 0 || row < minRow) minRow = row;
    cols[id] = { col, row };
  });
  const shiftCol = minCol < 0 ? -minCol : 0;
  const shiftRow = minRow < 0 ? -minRow : 0;
  const placed: Record<string, VisualPoint> = {};
  for (const id of ids) {
    const cell = cols[id]!;
    placed[id] = { x: (cell.col + shiftCol) * GRID_X, y: (cell.row + shiftRow) * GRID_Y };
  }
  return placed;
}

/**
 * One view is its own picture. Packing the full map's columns keeps a box
 * that belongs on another view sitting between an arrow's two ends, so the
 * line cuts through it. Rank only the boxes and arrows this view shows.
 */
export function layoutForView(graph: VisualGraph, visibleIds: readonly string[]): Record<string, VisualPoint> {
  const ids = new Set(visibleIds);
  return layoutVisual({
    version: 1,
    title: graph.title,
    nodes: graph.nodes.filter((node) => ids.has(node.id)),
    edges: graph.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to)),
  });
}

/** Edges and boxes you cross to reach this one. Side doors off that route stay dark. */
export function routeToNode(
  edges: readonly { id: string; from: string; to: string }[],
  targetId: string,
): { nodes: string[]; edges: string[] } {
  const incoming = new Map<string, { id: string; from: string }[]>();
  for (const edge of edges) {
    const list = incoming.get(edge.to) ?? [];
    list.push({ id: edge.id, from: edge.from });
    incoming.set(edge.to, list);
  }
  const nodes = new Set<string>([targetId]);
  const edgeIds = new Set<string>();
  const queue = [targetId];
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const edge of incoming.get(id) ?? []) {
      edgeIds.add(edge.id);
      if (nodes.has(edge.from)) continue;
      nodes.add(edge.from);
      queue.push(edge.from);
    }
  }
  return { nodes: [...nodes], edges: [...edgeIds] };
}

/** The canvas is the boxes, plus a small margin. Empty space outside them is not part of it. */
export function contentFrame(
  points: VisualPoint[],
  box: { width?: number; height?: number; pad?: number } = {},
): { x: number; y: number; width: number; height: number } {
  const width = box.width ?? NODE_W;
  const height = box.height ?? NODE_H;
  const pad = box.pad ?? FRAME_PAD;
  if (points.length === 0) return { x: 0, y: 0, width: width + pad * 2, height: height + pad * 2 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x + width);
    maxY = Math.max(maxY, point.y + height);
  }
  return {
    x: minX - pad,
    y: minY - pad,
    width: maxX - minX + pad * 2,
    height: maxY - minY + pad * 2,
  };
}

/**
 * First look at a diagram: fit every box in the pane, and do not enlarge a small one.
 * Scroll is the leftover when the fitted picture is still larger than the view.
 */
export function frameAll(input: {
  contentWidth: number;
  contentHeight: number;
  viewWidth: number;
  viewHeight: number;
}): { scale: number; scrollLeft: number; scrollTop: number } {
  const fit = Math.min(input.viewWidth / input.contentWidth, input.viewHeight / input.contentHeight);
  const scale = Number.isFinite(fit) && fit > 0 ? Math.min(1, fit) : 1;
  const scaledW = input.contentWidth * scale;
  const scaledH = input.contentHeight * scale;
  return {
    scale,
    scrollLeft: Math.max(0, (scaledW - input.viewWidth) / 2),
    scrollTop: Math.max(0, (scaledH - input.viewHeight) / 2),
  };
}

/**
 * The dotted stage on first look. It is the fitted picture, so a short
 * diagram does not sit in a field of empty canvas.
 */
export function fittedStage(input: {
  contentWidth: number;
  contentHeight: number;
  viewWidth: number;
  viewHeight: number;
}): { width: number; height: number; scale: number } {
  const framed = frameAll(input);
  return {
    scale: framed.scale,
    width: Math.max(1, Math.round(input.contentWidth * framed.scale)),
    height: Math.max(1, Math.round(input.contentHeight * framed.scale)),
  };
}

/** Hold the left button and move: the diagram follows the pointer. */
export function panByDrag(input: {
  startX: number;
  startY: number;
  x: number;
  y: number;
  scrollLeft: number;
  scrollTop: number;
}): { scrollLeft: number; scrollTop: number } {
  return {
    scrollLeft: input.scrollLeft - (input.x - input.startX),
    scrollTop: input.scrollTop - (input.y - input.startY),
  };
}

export function layoutVisual(
  graph: VisualGraph,
  previous?: Record<string, VisualPoint>,
): Record<string, VisualPoint> {
  if (graph.nodes.length === 0) return {};
  const anchor = graph.nodes[0]?.id;
  const placed = new Map<string, number>();
  const seeds = graph.nodes.map((node) => node.id);
  if (anchor) seeds.sort((a, b) => (a === anchor ? -1 : b === anchor ? 1 : 0));
  let origin = 0;
  for (const seed of seeds) {
    if (placed.has(seed)) continue;
    const local = new Map<string, number>();
    local.set(seed, 0);
    const queue = [seed];
    while (queue.length > 0) {
      const id = queue.shift()!;
      const here = local.get(id) ?? 0;
      for (const edge of graph.edges) {
        if (edge.from === id && !local.has(edge.to)) {
          local.set(edge.to, here + 1);
          queue.push(edge.to);
        } else if (edge.to === id && !local.has(edge.from)) {
          local.set(edge.from, here - 1);
          queue.push(edge.from);
        }
      }
    }
    let min = 0;
    let max = 0;
    for (const rank of local.values()) {
      if (rank < min) min = rank;
      if (rank > max) max = rank;
    }
    for (const [id, rank] of local) placed.set(id, origin + (rank - min));
    origin += max - min + 1;
  }
  const minRank = Math.min(...placed.values());
  const anchorCol = anchor ? (placed.get(anchor) ?? 0) - minRank : 0;
  const shiftCols = Math.max(0, 1 - anchorCol);
  const byRank = new Map<number, string[]>();
  for (const node of graph.nodes) {
    const column = placed.get(node.id) ?? 0;
    const list = byRank.get(column) ?? [];
    list.push(node.id);
    byRank.set(column, list);
  }
  const fresh: Record<string, VisualPoint> = {};
  for (const [column, ids] of byRank) {
    const startRow = Math.max(0, 2 - Math.floor((ids.length - 1) / 2));
    ids.forEach((id, index) => {
      fresh[id] = {
        x: (column - minRank + shiftCols) * GRID_X,
        y: (startRow + index) * GRID_Y,
      };
    });
  }
  const layout: Record<string, VisualPoint> = {};
  const keep = previous && previousAgrees(graph, previous, fresh) ? previous : undefined;
  for (const node of graph.nodes) layout[node.id] = keep?.[node.id] ?? fresh[node.id]!;
  return settleLayout(layout);
}

/** A saved picture that stacked a forward arrow is discarded. A real move that still points the right way is kept. */
function previousAgrees(
  graph: VisualGraph,
  previous: Record<string, VisualPoint>,
  fresh: Record<string, VisualPoint>,
): boolean {
  for (const edge of graph.edges) {
    const from = previous[edge.from];
    const to = previous[edge.to];
    const freshFrom = fresh[edge.from];
    const freshTo = fresh[edge.to];
    if (!from || !to || !freshFrom || !freshTo) continue;
    if (freshTo.x > freshFrom.x && to.x <= from.x) return false;
    if (freshTo.y > freshFrom.y && to.y <= from.y && to.x === from.x) return false;
  }
  return true;
}

export function applyVisualReply(
  previous: StoredVisual | null,
  reply: string,
  allowedPaths?: readonly string[],
): StoredVisual {
  const parsed = parseVisualGraph(reply, allowedPaths);
  if (!parsed.ok) {
    return previous
      ? { ...previous, error: parsed.error }
      : {
          graph: { version: 1, title: "No graph yet", nodes: [], edges: [] },
          layout: {},
          error: parsed.error,
        };
  }
  return {
    graph: parsed.graph,
    layout: layoutVisual(parsed.graph, previous?.layout),
    viewId: parsed.graph.views?.some((view) => view.id === previous?.viewId) ? previous?.viewId : parsed.graph.views?.[0]?.id,
  };
}

export function normalizeStoredVisual(raw: unknown): StoredVisual | undefined {
  const parsed = parseVisualGraph(raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as { graph?: unknown }).graph ?? raw : raw);
  if (!parsed.ok || parsed.graph.nodes.length === 0) return undefined;
  const record = raw && typeof raw === "object" ? (raw as { layout?: unknown; viewId?: unknown }) : {};
  const previous: Record<string, VisualPoint> = {};
  if (record.layout && typeof record.layout === "object" && !Array.isArray(record.layout)) {
    for (const [id, point] of Object.entries(record.layout as Record<string, unknown>)) {
      if (!point || typeof point !== "object") continue;
      const row = point as { x?: unknown; y?: unknown };
      if (typeof row.x === "number" && typeof row.y === "number") previous[id] = { x: row.x, y: row.y };
    }
  }
  const viewId = typeof record.viewId === "string" ? record.viewId : undefined;
  return {
    graph: parsed.graph,
    layout: layoutVisual(parsed.graph, previous),
    ...(viewId && parsed.graph.views?.some((view) => view.id === viewId) ? { viewId } : {}),
  };
}

/** The desk can open one box or arrow without a pointer. The pane reads this when it is on screen. */
let pendingVisualSelect: { kind: "node" | "edge"; id: string } | null = null;

export function requestVisualSelect(kind: "node" | "edge", id: string): void {
  const clean = id.trim();
  if (!clean) return;
  pendingVisualSelect = { kind, id: clean };
  if (typeof window !== "undefined") window.dispatchEvent(new Event("workhorse-visualize-select"));
}

export function peekVisualSelect(): { kind: "node" | "edge"; id: string } | null {
  return pendingVisualSelect;
}

export function clearVisualSelect(): void {
  pendingVisualSelect = null;
}

/** Switch the open diagram to one of its views without a pointer. */
let pendingVisualView: string | null = null;

export function requestVisualView(viewId: string): void {
  const clean = viewId.trim();
  if (!clean) return;
  pendingVisualView = clean;
  if (typeof window !== "undefined") window.dispatchEvent(new Event("workhorse-visualize-view"));
}

export function peekVisualView(): string | null {
  return pendingVisualView;
}

export function clearVisualView(): void {
  pendingVisualView = null;
}

/** Switch the diagram between this chat's nodes and the project list. */
let pendingVisualScope: "chats" | "projects" | null = null;

export function requestVisualScope(scope: string): void {
  if (scope !== "chats" && scope !== "projects") return;
  pendingVisualScope = scope;
  if (typeof window !== "undefined") window.dispatchEvent(new Event("workhorse-visualize-scope"));
}

export function peekVisualScope(): "chats" | "projects" | null {
  return pendingVisualScope;
}

export function clearVisualScope(): void {
  pendingVisualScope = null;
}

/** Submit the diagram's ask box. In Projects this goes to the picked project's chat. */
let pendingVisualMessage: string | null = null;

export function requestVisualMessage(text: string): void {
  const clean = text.trim();
  if (!clean) return;
  pendingVisualMessage = clean;
  if (typeof window !== "undefined") window.dispatchEvent(new Event("workhorse-visualize-message"));
}

export function peekVisualMessage(): string | null {
  return pendingVisualMessage;
}

export function clearVisualMessage(): void {
  pendingVisualMessage = null;
}

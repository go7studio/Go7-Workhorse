import { useEffect, useMemo, useRef, useState } from "react";
import { isDraftChat } from "../lib/chats";
import { useStoreSelector, type Store } from "../lib/store";
import { InfoTip } from "./InfoTip";
import {
  applyVisualReply,
  diagramReplyNote,
  assembleVisualContext,
  visualizePrompt,
  clearVisualSelect,
  clearVisualMessage,
  clearVisualScope,
  clearVisualView,
  contentFrame,
  drawEdges,
  fittedOrigin,
  layoutForView,
  panInFrame,
  peekVisualSelect,
  peekVisualMessage,
  peekVisualScope,
  peekVisualView,
  placeDescription,
  routeToNode,
  VISUAL_CLAIM_TEXT,
  VISUAL_CLICK_SLOP,
  visualPressResult,
  zoomInFrame,
  VISUAL_BOX_H,
  VISUAL_BOX_W,
  type StoredVisual,
  type VisualGraph,
} from "../lib/visualize";

/** Clearance under the fitted diagram so All / Crew / Fit sit on the canvas, not on the boxes. */
const VISUAL_TOOL_BAND = 52;

function visualViewHeight(stageHeight: number): number {
  return Math.max(160, stageHeight - VISUAL_TOOL_BAND);
}

type FileChoice = { path: string; name: string };
type VisualChat = { id: string; title: string; projectId: string; hasDiagram: boolean };

function selectVisualChats(store: Store): VisualChat[] {
  const rows: VisualChat[] = [];
  for (const session of store.sessions) {
    if (!session.projectId || session.parentId || session.hidden || session.archivedAt != null) continue;
    if (isDraftChat(session)) continue;
    const nodes = session.visualize?.graph?.nodes;
    rows.push({
      id: session.id,
      title: session.title || "New chat",
      projectId: session.projectId,
      hasDiagram: Array.isArray(nodes) && nodes.length > 0,
    });
  }
  return rows;
}

function sameVisualChats(left: VisualChat[], right: VisualChat[]): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every(
    (row, index) =>
      row.id === right[index]?.id &&
      row.title === right[index]?.title &&
      row.projectId === right[index]?.projectId &&
      row.hasDiagram === right[index]?.hasDiagram,
  );
}

const BOX_W = VISUAL_BOX_W;
const BOX_H = VISUAL_BOX_H;

export function VisualizePane({
  title,
  chatText,
  projects,
  files,
  roots,
  stored,
  status,
  lastAssistant,
  onStored,
  onDiagramSpoke,
  onSend,
  onOpenChat,
  onSendToChat,
  onSendToProject,
  onOpenSource,
  readFile,
}: {
  title: string;
  chatText: string;
  projects: { id: string; name: string; archivedAt?: number | null }[];
  files: FileChoice[];
  roots: string[];
  stored?: StoredVisual;
  status: string;
  lastAssistant?: { id: string; text: string } | null;
  onStored: (next: StoredVisual) => void;
  onDiagramSpoke?: (messageId: string, text: string) => void;
  onSend: (text: string, vendorText: string) => void;
  onOpenChat: (chatId: string) => void;
  onSendToChat: (chatId: string, text: string) => void;
  onSendToProject: (projectId: string, text: string) => void;
  onOpenSource: (path: string) => void;
  readFile?: (path: string, roots: string[]) => Promise<{ text?: string } | null>;
}) {
  const [scope, setScope] = useState<"chats" | "projects">("chats");
  const [projectFocus, setProjectFocus] = useState("");
  const visualChats = useStoreSelector(selectVisualChats, sameVisualChats);
  const [picked, setPicked] = useState<string[]>([]);
  const [request, setRequest] = useState(stored?.graph.title ? "" : "");
  const [viewId, setViewId] = useState(stored?.viewId ?? stored?.graph.views?.[0]?.id ?? "");
  const [selected, setSelected] = useState<{ kind: "node" | "edge"; id: string } | null>(null);
  const [frameView, setFrameView] = useState({ scale: 1, originX: 0, originY: 0 });
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const [fitTick, setFitTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; originX: number; originY: number; moved: boolean } | null>(null);
  const userMoved = useRef(false);
  const fittedSize = useRef("");
  const swallowClick = useRef(false);
  const pressTarget = useRef<EventTarget | null>(null);
  const viewRef = useRef(frameView);
  viewRef.current = frameView;
  const [panning, setPanning] = useState(false);
  const [settling, setSettling] = useState(false);
  const [note, setNote] = useState("");
  const awaiting = useRef<string | null>(null);
  const projectPick = useRef("");
  const stageRef = useRef<HTMLDivElement>(null);
  const chatGraph = stored && stored.graph.nodes.length > 0 ? stored.graph : null;
  const projectGraph = useMemo<VisualGraph>(() => {
    if (projectFocus) {
      const project = projects.find((item) => item.id === projectFocus);
      return {
        version: 1,
        title: project?.name || "Project",
        nodes: visualChats
          .filter((chat) => chat.projectId === projectFocus && chat.hasDiagram)
          .map((chat) => ({
            id: chat.id,
            label: chat.title,
            detail: "Shows this chat's diagram.",
            claim: "verified" as const,
            sources: [],
          })),
        edges: [],
      };
    }
    return {
      version: 1,
      title: "Project nodes",
      nodes: projects
        .filter((project) => project.archivedAt == null)
        .map((project) => ({
          id: project.id,
          label: project.name,
          detail: "Opens this project's nodes.",
          claim: "verified" as const,
          sources: [],
        })),
      edges: [],
    };
  }, [projectFocus, projects, visualChats]);
  const graph = scope === "projects" ? (projectGraph.nodes.length > 0 ? projectGraph : null) : chatGraph;
  const view = graph?.views?.find((item) => item.id === (viewId || stored?.viewId));
  const visibleIds = view?.nodeIds ? new Set(view.nodeIds) : null;
  const nodes = graph ? graph.nodes.filter((node) => !visibleIds || visibleIds.has(node.id)) : [];
  const edges = graph
    ? graph.edges.filter((edge) => nodes.some((node) => node.id === edge.from) && nodes.some((node) => node.id === edge.to))
    : [];
  const visibleKey = nodes.map((node) => node.id).join(",");
  const displayLayout = useMemo(
    () => (graph ? layoutForView(graph, visibleKey ? visibleKey.split(",") : []) : {}),
    [graph, visibleKey],
  );

  useEffect(() => {
    if (scope !== "chats") return;
    if (!awaiting.current || status === "running" || status === "needs-input" || !lastAssistant) return;
    if (lastAssistant.id === awaiting.current) return;
    const messageId = lastAssistant.id;
    const next = applyVisualReply(stored ?? null, lastAssistant.text, picked);
    awaiting.current = null;
    setBusy(false);
    onStored(next);
    onDiagramSpoke?.(messageId, next.error ? `The diagram did not update. ${next.error}` : diagramReplyNote(next.graph));
  }, [scope, status, lastAssistant, onStored, onDiagramSpoke, stored, picked]);

  const frame = useMemo(
    () => contentFrame(nodes.map((node) => displayLayout[node.id] ?? { x: 0, y: 0 }), { width: BOX_W, height: BOX_H }),
    [nodes, displayLayout],
  );
  const frameKey = `${graph?.title ?? ""}:${viewId}:${nodes.map((node) => node.id).join(",")}`;
  if (fittedSize.current && !fittedSize.current.startsWith(`${frameKey}:`)) {
    userMoved.current = false;
    fittedSize.current = "";
  }
  const picture = {
    width: Math.max(1, Math.round(frame.width * frameView.scale)),
    height: Math.max(1, Math.round(frame.height * frameView.scale)),
  };
  const metrics = useRef({ w: 0, h: 0, cw: 1, ch: 1 });
  metrics.current = { w: viewport.w, h: viewport.h, cw: frame.width, ch: frame.height };
  const arrows = useMemo(
    () => drawEdges(edges, displayLayout, frame),
    [edges, displayLayout, frame],
  );
  const selectionOnView =
    selected?.kind === "node"
      ? nodes.some((node) => node.id === selected.id)
      : selected?.kind === "edge"
        ? edges.some((edge) => edge.id === selected.id)
        : false;
  const route = selected?.kind === "node" && selectionOnView ? routeToNode(edges, selected.id) : null;
  const routeNodes = route ? new Set(route.nodes) : null;
  const routeEdges = route ? new Set(route.edges) : null;

  useEffect(() => {
    setSettling(true);
    const timer = window.setTimeout(() => setSettling(false), 360);
    return () => window.clearTimeout(timer);
  }, [viewId]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !graph) return;
    const measure = () => {
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      setViewport((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [graph]);

  useEffect(() => {
    if (!graph || userMoved.current || viewport.w < 40 || viewport.h < 40) return;
    const signature = `${frameKey}:${viewport.w}x${viewport.h}:${frame.width}x${frame.height}`;
    if (fittedSize.current === signature) return;
    fittedSize.current = signature;
    setFrameView(fittedOrigin({
      contentWidth: frame.width,
      contentHeight: frame.height,
      viewWidth: viewport.w,
      viewHeight: visualViewHeight(viewport.h),
    }));
  }, [frameKey, frame.width, frame.height, frame, graph, viewport, fitTick]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !graph) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      const current = viewRef.current;
      const box = metrics.current;
      if (box.w < 40 || box.h < 40) return;
      userMoved.current = true;
      setFrameView(zoomInFrame({
        scale: current.scale,
        deltaY: event.deltaY,
        pointerX: event.clientX - rect.left,
        pointerY: event.clientY - rect.top,
        originX: current.originX,
        originY: current.originY,
        viewWidth: box.w,
        viewHeight: visualViewHeight(box.h),
        contentWidth: box.cw,
        contentHeight: box.ch,
      }));
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [graph]);

  const send = async (text?: string) => {
    const ask = (text ?? request).trim();
    if (!ask) {
      setNote("Write what you want the diagram to show.");
      return;
    }
    setBusy(true);
    setNote("");
    if (scope === "projects") {
      const chatId = selected?.kind === "node" && visualChats.some((chat) => chat.id === selected.id) ? selected.id : "";
      if (chatId) {
        onSendToChat(chatId, ask);
        setBusy(false);
        setRequest("");
        return;
      }
      const projectId = projectFocus || projectPick.current;
      if (!projectId || !projects.some((project) => project.id === projectId && project.archivedAt == null)) {
        setNote("Pick a project.");
        setBusy(false);
        return;
      }
      onSendToProject(projectId, ask);
      setBusy(false);
      setRequest("");
      return;
    }
    const read = readFile ?? ((path: string, rootList: string[]) => window.workhorse?.readSourceFile?.(path, rootList) ?? Promise.resolve(null));
    const chosen = files.filter((file) => picked.includes(file.path));
    const loaded: { path: string; text: string }[] = [];
    for (const file of chosen) {
      const result = await read(file.path, roots);
      if (result?.text) loaded.push({ path: file.path, text: result.text });
    }
    const context = assembleVisualContext({
      includeChat: true,
      chatTitle: title,
      chatText,
      includeTab: false,
      files: loaded,
    });
    const before = lastAssistant?.id ?? "";
    awaiting.current = before;
    onSend(ask, visualizePrompt(ask, context.text));
  };

  const detail = selected?.kind === "node"
    ? nodes.find((node) => node.id === selected.id) ?? null
    : selected?.kind === "edge"
      ? edges.find((edge) => edge.id === selected.id) ?? null
      : null;
  const popup = useMemo(() => {
    if (!detail || !selected || viewport.w < 40 || viewport.h < 40) return null;
    const scale = frameView.scale;
    let boxX = 0;
    let boxY = 0;
    let boxWidth = BOX_W * scale;
    let boxHeight = BOX_H * scale;
    if (selected.kind === "node") {
      const point = displayLayout[selected.id];
      if (!point) return null;
      boxX = frameView.originX + (point.x - frame.x) * scale;
      boxY = frameView.originY + (point.y - frame.y) * scale;
    } else {
      const edge = arrows.find((item) => item.id === selected.id);
      if (!edge) return null;
      boxWidth = edge.labelW * scale;
      boxHeight = edge.labelH * scale;
      boxX = frameView.originX + (edge.labelX - edge.labelW / 2) * scale;
      boxY = frameView.originY + (edge.labelY - edge.labelH / 2) * scale;
    }
    return {
      item: detail,
      ...placeDescription({
        boxX,
        boxY,
        boxWidth,
        boxHeight,
        viewWidth: viewport.w,
        viewHeight: viewport.h,
      }),
    };
  }, [arrows, detail, displayLayout, frame.x, frame.y, frameView.originX, frameView.originY, frameView.scale, selected, viewport.h, viewport.w]);
  const showDiagram = (id: string) => {
    const chat = visualChats.find((row) => row.id === id);
    if (chat) projectPick.current = chat.projectId;
    setProjectFocus("");
    setSelected(null);
    setViewId("");
    userMoved.current = false;
    fittedSize.current = "";
    setScope("chats");
    onOpenChat(id);
  };
  const openProjectNode = (id: string) => {
    const chat = visualChats.find((row) => row.id === id);
    if (chat) {
      showDiagram(chat.id);
      return;
    }
    if (!projects.some((project) => project.id === id && project.archivedAt == null)) return;
    projectPick.current = id;
    const diagrams = visualChats.filter((row) => row.projectId === id && row.hasDiagram);
    if (diagrams.length === 1) {
      showDiagram(diagrams[0].id);
      return;
    }
    if (diagrams.length > 1) {
      setProjectFocus(id);
      setSelected(null);
      return;
    }
    const fallback = visualChats.find((row) => row.projectId === id);
    if (fallback) {
      showDiagram(fallback.id);
      return;
    }
    setProjectFocus("");
    setSelected(null);
    setScope("chats");
    setNote("This project has no diagram yet.");
  };
  const choose = (kind: "node" | "edge", id: string) => {
    if (swallowClick.current) return;
    if (scope === "projects" && kind === "node") {
      openProjectNode(id);
      return;
    }
    setSelected({ kind, id });
  };
  useEffect(() => {
    const apply = () => {
      const pick = peekVisualSelect();
      if (!pick) return;
      const known = pick.kind === "node"
        ? nodes.some((node) => node.id === pick.id)
        : edges.some((edge) => edge.id === pick.id);
      if (scope === "projects" && pick.kind === "node") {
        const chat = visualChats.find((row) => row.id === pick.id);
        const project = projects.find((item) => item.id === pick.id && item.archivedAt == null);
        if (!chat && !project && !known) return;
        clearVisualSelect();
        openProjectNode(pick.id);
        return;
      }
      if (!known) return;
      clearVisualSelect();
      setSelected({ kind: pick.kind, id: pick.id });
    };
    apply();
    window.addEventListener("workhorse-visualize-select", apply);
    return () => window.removeEventListener("workhorse-visualize-select", apply);
  }, [edges, nodes, onOpenChat, projects, scope, visualChats]);
  useEffect(() => {
    const apply = () => {
      const next = peekVisualView();
      if (!next || !graph?.views?.some((view) => view.id === next)) return;
      clearVisualView();
      setViewId(next);
    };
    apply();
    window.addEventListener("workhorse-visualize-view", apply);
    return () => window.removeEventListener("workhorse-visualize-view", apply);
  }, [graph]);
  useEffect(() => {
    const apply = () => {
      const next = peekVisualScope();
      if (!next) return;
      clearVisualScope();
      projectPick.current = "";
      setProjectFocus("");
      setScope(next);
      setSelected(null);
    };
    apply();
    window.addEventListener("workhorse-visualize-scope", apply);
    return () => window.removeEventListener("workhorse-visualize-scope", apply);
  }, []);
  const sendRef = useRef<(text?: string) => void>(() => {});
  sendRef.current = (text?: string) => {
    void send(text);
  };
  useEffect(() => {
    const apply = () => {
      const text = peekVisualMessage();
      if (!text) return;
      clearVisualMessage();
      sendRef.current(text);
    };
    apply();
    window.addEventListener("workhorse-visualize-message", apply);
    return () => window.removeEventListener("workhorse-visualize-message", apply);
  }, []);

  return (
    <section className="visualize" aria-label="Visualize">
      {stored?.error ? (
        <p className="visualize-error" role="alert">
          {stored.error} The last diagram is unchanged.
          <button type="button" className="tiny" onClick={() => onStored({ ...stored, error: undefined })}>Dismiss</button>
        </p>
      ) : null}
      {graph ? (
        <div className="visualize-board">
          <div
            className={`visualize-stage${panning ? " is-panning" : ""}${settling ? " is-settling" : ""}`}
            ref={stageRef}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              const target = event.target as HTMLElement;
              if (target.closest?.(".visualize-popup, .visualize-tools")) return;
              const stage = stageRef.current;
              if (!stage) return;
              swallowClick.current = false;
              pressTarget.current = event.target;
              const current = viewRef.current;
              drag.current = {
                id: event.pointerId,
                x: event.clientX,
                y: event.clientY,
                originX: current.originX,
                originY: current.originY,
                moved: false,
              };
            }}
            onPointerMove={(event) => {
              const active = drag.current;
              const stage = stageRef.current;
              if (!active || !stage || event.pointerId !== active.id) return;
              if (!active.moved && Math.hypot(event.clientX - active.x, event.clientY - active.y) < VISUAL_CLICK_SLOP) return;
              if (!active.moved) stage.setPointerCapture(event.pointerId);
              active.moved = true;
              if (!panning) setPanning(true);
              userMoved.current = true;
              const box = metrics.current;
              const scale = viewRef.current.scale;
              const next = panInFrame({
                originX: active.originX,
                originY: active.originY,
                dx: event.clientX - active.x,
                dy: event.clientY - active.y,
                viewWidth: box.w,
                viewHeight: visualViewHeight(box.h),
                pictureWidth: box.cw * scale,
                pictureHeight: box.ch * scale,
              });
              setFrameView((current) => ({ ...current, originX: next.originX, originY: next.originY }));
            }}
            onPointerUp={(event) => {
              const active = drag.current;
              if (!active || event.pointerId !== active.id) return;
              const target = pressTarget.current;
              const element = target instanceof Element ? target : null;
              const nodeId = element?.closest("[data-node]")?.getAttribute("data-node") ?? null;
              const edgeId = nodeId ? null : element?.closest("[data-edge]")?.getAttribute("data-edge") ?? null;
              const distance = Math.hypot(event.clientX - active.x, event.clientY - active.y);
              const result = visualPressResult({ distance, nodeId, edgeId });
              drag.current = null;
              pressTarget.current = null;
              setPanning(false);
              if (result.swallowClick) swallowClick.current = true;
              const kind = result.kind;
              const id = result.id;
              if (result.action === "select" && kind && id) {
                if (scope === "projects" && kind === "node") openProjectNode(id);
                else setSelected({ kind, id });
              }
            }}
            onPointerCancel={() => {
              drag.current = null;
              setPanning(false);
            }}
            onClickCapture={(event) => {
              if (!swallowClick.current) return;
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={(event) => {
              if (swallowClick.current) return;
              const target = event.target as HTMLElement;
              if (target.closest(".visualize-node, .visualize-edge, .visualize-popup, .visualize-arrows")) return;
              setSelected(null);
            }}
          >
            <div
              className="visualize-scaler"
              style={{
                width: picture.width,
                height: picture.height,
                transform: `translate(${frameView.originX}px, ${frameView.originY}px)`,
              }}
            >
              <div className="visualize-canvas" style={{ width: frame.width, height: frame.height, transform: `scale(${frameView.scale})` }}>
                <svg className="visualize-arrows" width={frame.width} height={frame.height}>
                  <defs>
                    <marker id="visualize-arrow" viewBox="0 0 14 14" markerWidth="11" markerHeight="11" refX="11" refY="7" orient="auto" markerUnits="userSpaceOnUse">
                      <path d="M2.2 2.2 L11 7 L2.2 11.8" fill="none" stroke="context-stroke" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                    </marker>
                  </defs>
                  {arrows.map((edge) => {
                    const selectedEdge = selected?.kind === "edge" && selected.id === edge.id;
                    const onRoute = routeEdges?.has(edge.id) === true;
                    return (
                      <path
                        key={edge.id}
                        data-edge={edge.id}
                        className={selectedEdge || onRoute ? "is-on" : routeEdges ? "is-dim" : ""}
                        d={edge.d}
                        markerEnd="url(#visualize-arrow)"
                        onClick={() => choose("edge", edge.id)}
                      />
                    );
                  })}
                </svg>
                {arrows.map((edge) => {
                  const source = edges.find((item) => item.id === edge.id);
                  if (!source) return null;
                  return (
                    <button
                      key={`${edge.id}-label`}
                      type="button"
                      data-edge={edge.id}
                      className={`visualize-edge${selected?.kind === "edge" && selected.id === edge.id ? " is-on" : ""}${routeEdges?.has(edge.id) ? " is-route" : ""}${routeEdges && !routeEdges.has(edge.id) ? " is-dim" : ""}`}
                      style={{ left: edge.labelX, top: edge.labelY }}
                      onClick={() => choose("edge", edge.id)}
                    >
                      {source.label}
                    </button>
                  );
                })}
                {nodes.map((node) => {
                  const point = displayLayout[node.id] ?? { x: 0, y: 0 };
                  const onRoute = routeNodes?.has(node.id) === true;
                  const pickedNode = selected?.kind === "node" && selected.id === node.id;
                  const projectNode = scope === "projects" && !projectFocus;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      data-node={node.id}
                      className={`visualize-node is-${node.claim}${pickedNode ? " is-on" : ""}${onRoute && !pickedNode ? " is-route" : ""}${routeNodes && !onRoute ? " is-dim" : ""}`}
                      style={{ left: point.x - frame.x, top: point.y - frame.y }}
                      onClick={() => choose("node", node.id)}
                    >
                      <strong>{node.label}</strong>
                      {projectNode ? null : <em>{node.claim}</em>}
                    </button>
                  );
                })}
              </div>
            </div>
            {popup ? (
              <div
                className="visualize-popup"
                role="dialog"
                aria-label={popup.item.label}
                style={{ left: popup.left, top: popup.top }}
                onPointerDown={(event) => {
                  swallowClick.current = false;
                  event.stopPropagation();
                }}
              >
                <strong>{popup.item.label}</strong>
                <p>{popup.item.detail || "No explanation yet."}</p>
                <span className="visualize-claim-row">
                  <em className={`visualize-claim is-${popup.item.claim}`}>{popup.item.claim}</em>
                  <InfoTip label={`What ${popup.item.claim} means`} text={VISUAL_CLAIM_TEXT[popup.item.claim]} />
                </span>
                {popup.item.sources.map((source) => (
                  <button
                    key={`${source.path}:${source.startLine ?? 0}`}
                    type="button"
                    className="visualize-source"
                    onClick={() => onOpenSource(source.path)}
                  >
                    {source.path}{source.startLine ? `:${source.startLine}` : ""}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="visualize-tools">
              {graph.views && graph.views.length > 0 ? (
                <div className="visualize-segment" role="group" aria-label="Graph view">
                  {graph.views.map((item) => {
                    const on = (viewId || graph.views?.[0]?.id) === item.id;
                    return (
                      <button key={item.id} type="button" className={on ? "on" : ""} aria-pressed={on} onClick={() => setViewId(item.id)}>
                        {item.name}
                      </button>
                    );
                  })}
                </div>
              ) : null}
              <button
                type="button"
                className="tiny"
                onClick={() => {
                  userMoved.current = false;
                  fittedSize.current = "";
                  setFitTick((tick) => tick + 1);
                }}
              >
                Fit
              </button>
            </div>
          </div>
        </div>
      ) : (
        <p className="visualize-empty row-meta">
          {scope === "projects" && projectFocus
            ? "This project has no diagram yet."
            : "Ask for a diagram. Boxes go left to right. Arrows name the relationship."}
        </p>
      )}
      <form
        className="visualize-ask"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        {scope === "chats" && files.length > 0 ? (
          <ul className="visualize-files">
            {files.slice(0, 40).map((file) => (
              <li key={file.path}>
                <label>
                  <input
                    type="checkbox"
                    checked={picked.includes(file.path)}
                    onChange={(event) =>
                      setPicked((current) =>
                        event.target.checked ? [...current, file.path] : current.filter((path) => path !== file.path),
                      )
                    }
                  />
                  {file.name}
                </label>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="visualize-ask-row">
          <div className="visualize-segment" role="group" aria-label="What to show">
            <button type="button" className={scope === "chats" ? "on" : ""} aria-pressed={scope === "chats"} onClick={() => setScope("chats")}>
              Chat
            </button>
            <button
              type="button"
              className={scope === "projects" ? "on" : ""}
              aria-pressed={scope === "projects"}
              onClick={() => {
                if (scope === "projects" && projectFocus) {
                  setProjectFocus("");
                  setSelected(null);
                  return;
                }
                setScope("projects");
              }}
            >
              Project nodes
            </button>
            {scope === "projects" && projectFocus ? (
              <button
                type="button"
                className="tiny"
                onClick={() => {
                  setProjectFocus("");
                  setSelected(null);
                }}
              >
                All projects
              </button>
            ) : null}
          </div>
          <textarea
            value={request}
            rows={1}
            aria-label="What should the diagram show"
            placeholder={
              scope === "projects"
                ? projectFocus
                  ? "Pick the chat whose diagram you want."
                  : "Pick a project to open its nodes."
                : "Show where the player can go and what code moves them there."
            }
            onChange={(event) => setRequest(event.target.value)}
          />
          <button className="visualize-send" type="submit" disabled={busy || status === "running"}>
            {busy || status === "running" ? "Asking…" : "Ask"}
          </button>
        </div>
        {note ? <p className="row-meta">{note}</p> : null}
      </form>
    </section>
  );
}


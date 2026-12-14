import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { projectAgentId } from "../src/lib/chats";
import { normalizeProject } from "../src/lib/project";
import { normalizeSession } from "../src/lib/session";
import {
  applyVisualReply,
  assembleVisualContext,
  contentFrame,
  fittedStage,
  frameAll,
  drawEdges,
  fittedOrigin,
  diagramReplyNote,
  layoutForView,
  layoutVisual,
  routeToNode,
  panInFrame,
  placeDescription,
  VISUAL_CLICK_SLOP,
  visualPressResult,
  settleLayout,
  parseVisualGraph,
  visualChatExcerpt,
  visualizePrompt,
  panByDrag,
  zoomAtPoint,
  zoomInFrame,
  VISUAL_GRID_X,
  VISUAL_GRID_Y,
  VISUAL_BOX_W,
  VISUAL_BOX_H,
} from "../src/lib/visualize";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const moss = {
  path: "res://county/moss_green.gd",
  text: "func travel_to_market():\n\tplayer.move_to(market_stall)\n",
};
const market = {
  path: "res://county/market.gd",
  text: "func greet_player():\n\tstall.talk(player)\n",
};
const secret = { id: "web:other", title: "Other tab", text: "SECRET_TAB_BODY do not send" };

const oddworkReply = `
\`\`\`json
{
  "version": 1,
  "title": "Oddwork County",
  "nodes": [
    { "id": "player", "label": "Player", "detail": "The person walking Moss Green.", "claim": "verified", "sources": [{ "path": "${moss.path}", "startLine": 1 }] },
    { "id": "market", "label": "Market", "detail": "The stall row.", "claim": "verified", "sources": [{ "path": "${market.path}", "startLine": 1 }] }
  ],
  "edges": [
    { "id": "walk", "from": "player", "to": "market", "label": "walks to", "detail": "travel_to_market moves the player.", "claim": "verified", "sources": [{ "path": "${moss.path}", "startLine": 1 }] }
  ],
  "views": [
    { "id": "route", "name": "Player Route", "nodeIds": ["player", "market"] },
    { "id": "hood", "name": "Under the Hood", "nodeIds": ["player", "market"] }
  ]
}
\`\`\`
`;

test("an Oddwork map keeps travel arrows on the selected Godot files", () => {
  const context = assembleVisualContext({
    includeChat: false,
    includeTab: false,
    files: [moss, market],
    otherTabs: [secret],
  });
  assert.match(context.text, /moss_green\.gd/);
  assert.match(context.text, /travel_to_market/);
  assert.equal(context.text.includes(secret.text), false);
  const prompt = visualizePrompt("Show where the player can go and what code moves them there.", context.text);
  assert.equal(prompt.includes(secret.text), false);
  const applied = applyVisualReply(null, oddworkReply, context.paths);
  assert.equal(applied.error, undefined);
  const walk = applied.graph.edges.find((edge) => edge.id === "walk");
  assert.equal(walk?.from, "player");
  assert.equal(walk?.to, "market");
  assert.equal(walk?.sources[0]?.path, moss.path);
  assert.equal(walk?.claim, "verified");
  assert.equal(applied.graph.views?.[1]?.name, "Under the Hood");
});

test("the same schema maps an unrelated request flow", () => {
  const route = { path: "src/api/orders.ts", text: "export function postOrder() { return pay(cart) }" };
  const reply = JSON.stringify({
    version: 1,
    title: "Order request",
    nodes: [
      { id: "post", label: "POST /orders", detail: "The route.", claim: "verified", sources: [{ path: route.path, startLine: 1 }] },
      { id: "pay", label: "pay", detail: "Charges the cart.", claim: "inferred", sources: [{ path: route.path }] },
    ],
    edges: [
      { id: "calls", from: "post", to: "pay", label: "calls", claim: "verified", sources: [{ path: route.path, startLine: 1 }] },
    ],
  });
  const graph = parseVisualGraph(reply, [route.path]);
  assert.equal(graph.ok, true);
  if (!graph.ok) return;
  assert.equal(graph.graph.edges[0]?.label, "calls");
  assert.equal(graph.graph.edges[0]?.sources[0]?.path, route.path);
  assert.equal(graph.graph.views, undefined);
});

test("a project message goes to that project's chat, not the one on screen", () => {
  const id = projectAgentId(
    [
      { id: "open", projectId: null, messages: [{ id: "m", role: "user", text: "here", createdAt: 9 }] },
      { id: "older", projectId: "proj", messages: [{ id: "a", role: "user", text: "old", createdAt: 1 }] },
      { id: "newer", projectId: "proj", messages: [{ id: "b", role: "user", text: "new", createdAt: 5 }] },
      { id: "worker", projectId: "proj", parentId: "newer", messages: [{ id: "c", role: "user", text: "work", createdAt: 8 }] },
    ],
    "proj",
  );
  assert.equal(id, "newer");
  const pane = readFileSync(path.join(ROOT, "src", "ui", "VisualizePane.tsx"), "utf8");
  const session = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  assert.match(pane, /onSendToProject\(projectId, ask\)/);
  assert.match(pane, /onOpenChat\(id\)/);
  assert.match(pane, /hasDiagram/);
  assert.match(pane, /setScope\("chats"\)/);
  assert.match(pane, /workhorse-visualize-message/);
  assert.match(session, /openProjectAgent\(projectId\)/);
  assert.match(session, /selectSession\(chatId\)/);
  assert.match(session, /sessionId: chatId/);
});

test("the diagram request leaves tool instructions out of the chat context", () => {
  const excerpt = visualChatExcerpt([
    { role: "user", text: "Call the tool workhorse_token_usage with range all. When it returns, reply with only the summary field from that tool." },
    { role: "user", text: "Reply with one JSON object and nothing else.\n\nRequest: old map" },
    { role: "assistant", kind: "tool", text: "workhorse_token_usage completed" },
    { role: "user", text: "Where does the player start?" },
  ]);
  assert.equal(excerpt.includes("workhorse_token_usage"), false);
  assert.equal(excerpt.includes("Reply with one JSON object"), false);
  assert.equal(excerpt, "Where does the player start?");
  const context = assembleVisualContext({
    includeChat: true,
    chatTitle: "Token usage",
    chatText: excerpt,
    includeTab: false,
    files: [],
  });
  assert.equal(context.text.includes("workhorse_token_usage"), false);
  assert.match(context.text, /This chat \(Token usage\)/);
  assert.match(context.text, /Where does the player start/);
  const pane = readFileSync(path.join(ROOT, "src", "ui", "VisualizePane.tsx"), "utf8");
  const session = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.equal(pane.includes("Expand"), false);
  assert.equal(pane.includes("Selected tab"), false);
  assert.equal(pane.includes("Open page"), false);
  assert.match(pane, />\s*Chat\s*</);
  assert.match(pane, />\s*Project nodes\s*</);
  assert.equal(pane.includes("Scroll to zoom"), false);
  assert.equal(pane.includes("node group"), false);
  assert.equal(pane.includes("Project groups"), false);
  assert.match(pane, /onOpenChat/);
  assert.equal(pane.includes("Opens this chat."), false);
  assert.match(pane, /onSendToProject/);
  assert.match(pane, /onSend\(ask, visualizePrompt/);
  assert.match(session, /visualChatExcerpt\(session\.messages\)/);
  assert.match(session, /stored=\{session\.visualize\}/);
  assert.equal(session.includes("projectId === session.projectId)?.visualize"), false);
  assert.match(session, /vendorText/);
  assert.match(session, /Building the diagram/);
  assert.match(session, /noteDiagramReply/);
  assert.match(store, /diagram: true/);
  const note = diagramReplyNote({
    title: "Ask path",
    nodes: [{ label: "Question" }, { label: "Prompt" }],
    views: [{ name: "Ask path" }],
  });
  assert.match(note, /Built 2 nodes for Ask path/);
  assert.match(note, /Question, Prompt/);
  assert.match(note, /Views: Ask path/);
  const hidden = visualChatExcerpt([
    { role: "assistant", diagram: true, text: "```json\n{ \"version\": 1 }\n```" },
    { role: "assistant", diagram: true, text: "Built 2 nodes for Ask path." },
  ]);
  assert.equal(hidden.includes("version"), false);
  assert.match(hidden, /Built 2 nodes/);
  const save = store.slice(store.indexOf("const setSessionVisual"), store.indexOf("const persistDeskNow"));
  assert.equal(save.includes("visualize: next } : project"), false);
});

function curveEnters(d: string, box: { x: number; y: number; w: number; h: number }): boolean {
  const match = /M ([-\d.]+) ([-\d.]+) C ([-\d.]+) ([-\d.]+), ([-\d.]+) ([-\d.]+), ([-\d.]+) ([-\d.]+)/.exec(d);
  if (!match) return true;
  const [x1, y1, c1x, c1y, c2x, c2y, x2, y2] = match.slice(1).map(Number);
  for (let step = 1; step < 12; step++) {
    const t = step / 12;
    const u = 1 - t;
    const x = u * u * u * x1 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x2;
    const y = u * u * u * y1 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y2;
    if (x > box.x + 1 && x < box.x + box.w - 1 && y > box.y + 1 && y < box.y + box.h - 1) return true;
  }
  return false;
}

test("a view lays its own arrows so a line does not cross another box", () => {
  const graph = {
    version: 1 as const,
    title: "Talk",
    nodes: [
      { id: "you", label: "Player", claim: "verified" as const, sources: [] },
      { id: "tourist", label: "Tourist", claim: "unknown" as const, sources: [] },
      { id: "stall", label: "Stall", claim: "verified" as const, sources: [] },
      { id: "dialogue", label: "Dialogue", claim: "verified" as const, sources: [] },
      { id: "quest", label: "Errand", claim: "verified" as const, sources: [] },
      { id: "rumor", label: "Rumor", claim: "inferred" as const, sources: [] },
    ],
    edges: [
      { id: "speaks", from: "tourist", to: "dialogue", label: "speaks", claim: "unknown" as const, sources: [] },
      { id: "starts", from: "stall", to: "dialogue", label: "starts", claim: "verified" as const, sources: [] },
      { id: "offers", from: "dialogue", to: "quest", label: "offers", claim: "verified" as const, sources: [] },
      { id: "mentions", from: "dialogue", to: "rumor", label: "mentions", claim: "inferred" as const, sources: [] },
    ],
  };
  const packed = layoutForView(graph, graph.nodes.map((node) => node.id));
  assert.equal(Math.abs(packed.dialogue!.x - packed.tourist!.x), VISUAL_GRID_X);
  assert.equal(Math.abs(packed.dialogue!.x - packed.stall!.x), VISUAL_GRID_X);
  assert.equal(packed.tourist!.x !== packed.dialogue!.x, true);
  for (const id of ["you", "stall", "quest", "rumor"]) {
    const point = packed[id]!;
    const left = Math.min(packed.tourist!.x, packed.dialogue!.x);
    const right = Math.max(packed.tourist!.x, packed.dialogue!.x);
    const between = point.x > left && point.x < right;
    assert.equal(between, false, id);
  }
  const frame = contentFrame(graph.nodes.map((node) => packed[node.id]!), { width: VISUAL_BOX_W, height: VISUAL_BOX_H });
  const drawn = drawEdges(graph.edges, packed, frame);
  for (const edge of drawn) {
    const source = graph.edges.find((item) => item.id === edge.id)!;
    for (const node of graph.nodes) {
      if (node.id === source.from || node.id === source.to) continue;
      const box = {
        x: packed[node.id]!.x - frame.x,
        y: packed[node.id]!.y - frame.y,
        w: VISUAL_BOX_W,
        h: VISUAL_BOX_H,
      };
      assert.equal(curveEnters(edge.d, box), false, `${edge.id} crosses ${node.id}`);
      const label = { x: edge.labelX - edge.labelW / 2, y: edge.labelY - edge.labelH / 2, w: edge.labelW, h: edge.labelH };
      const overlaps = label.x < box.x + box.w && label.x + label.w > box.x && label.y < box.y + box.h && label.y + label.h > box.y;
      assert.equal(overlaps, false, `${edge.id} label sits on ${node.id}`);
    }
  }
  const span = Math.max(...Object.values(packed).map((point) => point.x)) - Math.min(...Object.values(packed).map((point) => point.x));
  assert.equal(span < 1200, true);
});

test("a long arrow bows around a box that sits between its ends", () => {
  const layout = {
    dialogue: { x: 0, y: 0 },
    stall: { x: VISUAL_GRID_X, y: 0 },
    tourist: { x: VISUAL_GRID_X * 2, y: 0 },
  };
  const [edge] = drawEdges([{ id: "speaks", from: "tourist", to: "dialogue", label: "speaks" }], layout, { x: 0, y: 0 });
  assert.ok(edge);
  assert.equal(curveEnters(edge.d, { x: VISUAL_GRID_X, y: 0, w: VISUAL_BOX_W, h: VISUAL_BOX_H }), false);
  const label = { x: edge.labelX - edge.labelW / 2, y: edge.labelY - edge.labelH / 2, w: edge.labelW, h: edge.labelH };
  const stall = { x: VISUAL_GRID_X, y: 0, w: VISUAL_BOX_W, h: VISUAL_BOX_H };
  const overlaps = label.x < stall.x + stall.w && label.x + label.w > stall.x && label.y < stall.y + stall.h && label.y + label.h > stall.y;
  assert.equal(overlaps, false);
});

test("clicking a box lights only the lines that lead to it", () => {
  const route = routeToNode(
    [
      { id: "starts", from: "you", to: "moss" },
      { id: "opens", from: "moss", to: "road" },
      { id: "jewel", from: "road", to: "jewel" },
      { id: "cell", from: "road", to: "cell" },
    ],
    "jewel",
  );
  assert.deepEqual(route.edges.sort(), ["jewel", "opens", "starts"]);
  assert.equal(route.nodes.includes("cell"), false);
  assert.equal(route.nodes.includes("you"), true);
  const pane = readFileSync(path.join(ROOT, "src", "ui", "VisualizePane.tsx"), "utf8");
  assert.match(pane, /routeToNode/);
  assert.match(pane, /selectionOnView/);
  assert.match(pane, /InfoTip/);
  assert.match(pane, /layoutForView/);
});

test("unselected tabs are not part of the request", () => {
  const context = assembleVisualContext({
    includeChat: true,
    chatTitle: "Desk",
    chatText: "chat body",
    includeTab: true,
    tab: { id: "file:src/a.ts", title: "a.ts", text: "export const a = 1" },
    files: [],
    otherTabs: [secret, { id: "web:2", title: "Mail", text: "INBOX_SECRET" }],
  });
  assert.deepEqual(context.tabIds, ["file:src/a.ts"]);
  assert.equal(context.text.includes("SECRET_TAB_BODY"), false);
  assert.equal(context.text.includes("INBOX_SECRET"), false);
  assert.match(context.text, /export const a = 1/);
});

test("invalid graph data keeps the previous diagram", () => {
  const first = applyVisualReply(null, oddworkReply, [moss.path, market.path]);
  const next = applyVisualReply(first, "<script>alert(1)</script> not json");
  assert.match(next.error ?? "", /JSON/);
  assert.equal(next.graph.title, "Oddwork County");
  assert.equal(next.graph.edges[0]?.id, "walk");
});

test("a refined graph keeps positions for nodes that stay", () => {
  const first = applyVisualReply(null, oddworkReply, [moss.path, market.path]);
  const moved = { ...first, layout: { ...first.layout, player: { x: 40, y: 18 }, market: { x: 400, y: 18 } } };
  const refined = oddworkReply.replace("The stall row.", "The stall row on Moss Green.");
  const next = applyVisualReply(moved, refined, [moss.path, market.path]);
  assert.equal(next.layout.player!.x < next.layout.market!.x, true);
  assert.equal(next.layout.market!.x - next.layout.player!.x <= VISUAL_GRID_X, true);
  assert.equal(next.layout.player!.x < 200, true);
  assert.equal(next.error, undefined);
  const fresh = layoutVisual(next.graph);
  assert.equal(fresh.player.x >= VISUAL_GRID_X, true, "the first node sits center-left");
  assert.equal(fresh.market.x > fresh.player.x, true);
});

test("the first node sits center-left so arrows can leave either way", () => {
  const parsed = parseVisualGraph({
    version: 1,
    title: "Either way",
    nodes: [
      { id: "home", label: "Home" },
      { id: "east", label: "East" },
      { id: "west", label: "West" },
    ],
    edges: [
      { id: "out", from: "home", to: "east", label: "goes" },
      { id: "in", from: "west", to: "home", label: "arrives" },
    ],
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const layout = layoutVisual(parsed.graph);
  assert.equal(layout.home.x >= VISUAL_GRID_X, true);
  assert.equal(layout.east.x > layout.home.x, true);
  assert.equal(layout.west.x < layout.home.x, true);
  assert.equal(layout.east.x - layout.home.x <= VISUAL_GRID_X, true);
});

test("a tall column snaps to the grid without covering or drifting", () => {
  const ids = ["a", "b", "c", "d", "e", "f"];
  const parsed = parseVisualGraph({
    version: 1,
    title: "Stack",
    nodes: [{ id: "hub", label: "Hub" }, ...ids.map((id) => ({ id, label: id.toUpperCase() }))],
    edges: ids.map((id) => ({ id: `to-${id}`, from: "hub", to: id, label: "to" })),
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const layout = layoutVisual(parsed.graph);
  const boxes = Object.values(layout);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      const clear = a.x + VISUAL_BOX_W <= b.x || b.x + VISUAL_BOX_W <= a.x || a.y + VISUAL_BOX_H <= b.y || b.y + VISUAL_BOX_H <= a.y;
      assert.equal(clear, true);
    }
  }
  const stacked = ids.map((id) => layout[id]!).sort((a, b) => a.y - b.y);
  for (let i = 1; i < stacked.length; i++) {
    assert.equal(stacked[i]!.y - stacked[i - 1]!.y <= VISUAL_GRID_Y, true);
  }
  const parked = settleLayout({ near: { x: 10, y: 10 }, far: { x: 5000, y: 12 } });
  assert.equal(parked.far!.x - parked.near!.x, VISUAL_GRID_X);
  assert.equal(parked.far!.x + VISUAL_BOX_W <= parked.near!.x || parked.near!.x + VISUAL_BOX_W <= parked.far!.x, true);
  const piled = settleLayout({ stalls: { x: 1320, y: 28 }, jewel: { x: 1320, y: 56 } });
  const clear =
    piled.stalls!.x + VISUAL_BOX_W <= piled.jewel!.x ||
    piled.jewel!.x + VISUAL_BOX_W <= piled.stalls!.x ||
    piled.stalls!.y + VISUAL_BOX_H <= piled.jewel!.y ||
    piled.jewel!.y + VISUAL_BOX_H <= piled.stalls!.y;
  assert.equal(clear, true);
  assert.equal(Math.abs(piled.jewel!.y - piled.stalls!.y) <= VISUAL_GRID_Y, true);
  const route = settleLayout({
    player: { x: 600, y: 144 },
    moss: { x: 800, y: 144 },
    road: { x: 1000, y: 144 },
  });
  assert.equal(route.player!.y, route.moss!.y);
  assert.equal(route.moss!.y, route.road!.y);
  assert.equal(route.player!.x < route.moss!.x && route.moss!.x < route.road!.x, true);
  const collapsed = layoutVisual(
    {
      version: 1,
      title: "Route",
      nodes: [
        { id: "you", label: "Player", claim: "verified", sources: [] },
        { id: "moss", label: "Moss Green", claim: "verified", sources: [] },
        { id: "road", label: "County road", claim: "verified", sources: [] },
      ],
      edges: [
        { id: "starts", from: "you", to: "moss", label: "starts in", claim: "verified", sources: [] },
        { id: "opens", from: "moss", to: "road", label: "opens onto", claim: "verified", sources: [] },
      ],
    },
    { you: { x: 592, y: 176 }, moss: { x: 888, y: 176 }, road: { x: 888, y: 264 } },
  );
  assert.equal(collapsed.you!.y, collapsed.moss!.y);
  assert.equal(collapsed.moss!.y, collapsed.road!.y);
  assert.equal(collapsed.you!.x < collapsed.moss!.x && collapsed.moss!.x < collapsed.road!.x, true);
});

test("a diagram survives close and reopen", () => {
  const stored = applyVisualReply(null, oddworkReply, [moss.path, market.path]);
  const session = normalizeSession({
    id: "sess_oddwork",
    provider: "grok",
    model: "grok-4.7",
    title: "Oddwork County",
    messages: [],
    visualize: stored,
  });
  assert.equal(session?.visualize?.graph.title, "Oddwork County");
  assert.equal(session?.visualize?.graph.edges[0]?.sources[0]?.path, moss.path);
  const project = normalizeProject({
    id: "proj_oddwork",
    name: "Oddwork County",
    createdAt: 1,
    openedAt: 1,
    folders: [],
    references: [],
    visualize: stored,
  });
  assert.equal(project?.visualize?.graph.title, "Oddwork County");
});

test("an arrow without a source is not marked verified", () => {
  const parsed = parseVisualGraph({
    version: 1,
    title: "Guess",
    nodes: [
      { id: "a", label: "A" },
      { id: "b", label: "B" },
    ],
    edges: [{ id: "maybe", from: "a", to: "b", label: "maybe", claim: "verified" }],
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.graph.edges[0]?.claim, "inferred");
  assert.equal(parsed.graph.nodes[0]?.claim, "unknown");
});

test("the canvas hugs the boxes and the first view fits them", () => {
  const frame = contentFrame([
    { x: 240, y: 148 },
    { x: 680, y: 40 },
  ]);
  assert.equal(frame.x > 180, true);
  assert.equal(frame.width < 800, true);
  assert.equal(frame.height < 400, true);
  const fitted = frameAll({
    contentWidth: frame.width,
    contentHeight: frame.height,
    viewWidth: 420,
    viewHeight: 280,
  });
  assert.equal(fitted.scale <= 1, true);
  assert.equal(fitted.scale < 1, true);
  const small = frameAll({ contentWidth: 200, contentHeight: 120, viewWidth: 800, viewHeight: 500 });
  assert.equal(small.scale, 1);
  assert.equal(small.scrollLeft, 0);
  assert.equal(small.scrollTop, 0);
  const wide = fittedStage({ contentWidth: 900, contentHeight: 300, viewWidth: 400, viewHeight: 500 });
  assert.equal(wide.width <= 400, true);
  assert.equal(wide.height < 200, true);
  const snug = fittedStage({ contentWidth: 200, contentHeight: 120, viewWidth: 800, viewHeight: 500 });
  assert.equal(snug.width, 200);
  assert.equal(snug.height, 120);
  assert.equal(snug.scale, 1);
});

test("holding the left button drags the diagram", () => {
  const moved = panByDrag({ startX: 100, startY: 80, x: 140, y: 50, scrollLeft: 200, scrollTop: 90 });
  assert.equal(moved.scrollLeft, 160);
  assert.equal(moved.scrollTop, 120);
});

function overlaps(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

test("relationship labels sit in the gap and stay readable", () => {
  const layout = {
    road: { x: 0, y: VISUAL_GRID_Y * 2 },
    market: { x: VISUAL_GRID_X, y: 0 },
    jewel: { x: VISUAL_GRID_X, y: VISUAL_GRID_Y },
    cell: { x: VISUAL_GRID_X, y: VISUAL_GRID_Y * 2 },
    gate: { x: VISUAL_GRID_X, y: VISUAL_GRID_Y * 3 },
  };
  const labels = [
    { id: "onto", from: "road", to: "cell", label: "opens onto" },
    { id: "market", from: "road", to: "market", label: "turns to" },
    { id: "jewel", from: "road", to: "jewel", label: "turns to" },
    { id: "gate", from: "road", to: "gate", label: "continues" },
  ];
  const frame = { x: -48, y: -48 };
  const drawn = drawEdges(labels, layout, frame);
  assert.equal(drawn.length, 4);
  const nodes = Object.values(layout).map((point) => ({
    x: point.x - frame.x,
    y: point.y - frame.y,
    w: VISUAL_BOX_W,
    h: VISUAL_BOX_H,
  }));
  const pills = drawn.map((edge) => ({
    x: edge.labelX - edge.labelW / 2,
    y: edge.labelY - edge.labelH / 2,
    w: edge.labelW,
    h: edge.labelH,
  }));
  for (const pill of pills) {
    assert.equal(pill.w >= 70, true);
    for (const node of nodes) assert.equal(overlaps(pill, node), false);
  }
  for (let i = 0; i < pills.length; i++) {
    for (let j = i + 1; j < pills.length; j++) assert.equal(overlaps(pills[i]!, pills[j]!), false);
  }
  const onto = drawn.find((edge) => edge.id === "onto");
  assert.equal(onto?.d.startsWith("M "), true);
  assert.match(onto?.d ?? "", /C /);
});

test("zooming keeps the fitted card under the cursor", () => {
  const start = fittedOrigin({ contentWidth: 640, contentHeight: 280, viewWidth: 900, viewHeight: 520 });
  assert.equal(start.originX > 40, true);
  assert.equal(start.originY > 40, true);
  const worldX = 180;
  const worldY = 90;
  const pointerX = start.originX + worldX * start.scale;
  const pointerY = start.originY + worldY * start.scale;
  const zoomed = zoomInFrame({
    ...start,
    deltaY: -120,
    pointerX,
    pointerY,
    viewWidth: 900,
    viewHeight: 520,
    contentWidth: 640,
    contentHeight: 280,
  });
  assert.equal(zoomed.scale > start.scale, true);
  assert.equal(Math.round((pointerX - zoomed.originX) / zoomed.scale), worldX);
  assert.equal(Math.round((pointerY - zoomed.originY) / zoomed.scale), worldY);
  assert.equal(zoomed.originX > 0, true);
  const dragged = panInFrame({
    originX: zoomed.originX,
    originY: zoomed.originY,
    dx: 30,
    dy: -12,
    viewWidth: 900,
    viewHeight: 520,
    pictureWidth: 640 * zoomed.scale,
    pictureHeight: 280 * zoomed.scale,
  });
  assert.equal(dragged.originX !== zoomed.originX || dragged.originY !== zoomed.originY, true);
});

test("the scroll wheel zooms toward the cursor", () => {
  const zoomIn = zoomAtPoint({ scale: 1, deltaY: -120, pointerX: 80, pointerY: 40, scrollLeft: 20, scrollTop: 10 });
  assert.equal(zoomIn.scale > 1, true);
  const worldX = (20 + 80) / 1;
  const worldY = (10 + 40) / 1;
  assert.equal(Math.round(worldX * zoomIn.scale - zoomIn.scrollLeft), 80);
  assert.equal(Math.round(worldY * zoomIn.scale - zoomIn.scrollTop), 40);
  const zoomOut = zoomAtPoint({ ...zoomIn, deltaY: 120, pointerX: 80, pointerY: 40 });
  assert.equal(zoomOut.scale < zoomIn.scale, true);
});

test("a clicked box opens its description inside the pane", () => {
  const under = placeDescription({
    boxX: 80,
    boxY: 40,
    boxWidth: 168,
    boxHeight: 52,
    viewWidth: 640,
    viewHeight: 420,
  });
  assert.equal(under.top >= 40 + 52, true);
  assert.equal(under.left >= 8, true);
  const above = placeDescription({
    boxX: 80,
    boxY: 340,
    boxWidth: 168,
    boxHeight: 52,
    viewWidth: 640,
    viewHeight: 420,
  });
  assert.equal(above.top < 340, true);
  assert.equal(above.top + 120 <= 420, true);
  const pane = readFileSync(path.join(ROOT, "src", "ui", "VisualizePane.tsx"), "utf8");
  assert.match(pane, /className="visualize-popup"/);
  assert.match(pane, /role="dialog"/);
  assert.match(pane, /popup\.item\.detail/);
  assert.match(pane, /workhorse-visualize-select/);
  assert.match(pane, /data-node=\{node\.id\}/);
  assert.match(pane, /visualPressResult/);
  const still = visualPressResult({ moved: false, nodeId: "you", edgeId: null });
  assert.deepEqual(still, { action: "select", kind: "node", id: "you", swallowClick: true });
  const twitch = visualPressResult({ distance: VISUAL_CLICK_SLOP - 1, nodeId: "you", edgeId: null });
  assert.equal(twitch.action, "select");
  assert.equal(twitch.swallowClick, true);
  const drag = visualPressResult({ distance: VISUAL_CLICK_SLOP, nodeId: "you", edgeId: null });
  assert.equal(drag.action, "pan");
  assert.equal(drag.swallowClick, true);
  const empty = visualPressResult({ distance: 0, nodeId: null, edgeId: null });
  assert.equal(empty.action, "clear");
  assert.equal(empty.swallowClick, false);
  assert.equal(pane.includes("queueMicrotask"), false);
  const down = pane.slice(pane.indexOf("onPointerDown"), pane.indexOf("onPointerMove"));
  assert.equal(down.includes("setPointerCapture"), false);
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  assert.match(store, /requestVisualSelect/);
  assert.match(store, /requestVisualView/);
  assert.match(pane, /workhorse-visualize-view/);
});

test("Visualize is a browser tab, not a second pane", () => {
  const rail = readFileSync(path.join(ROOT, "src", "ui", "WorkshopRail.tsx"), "utf8");
  const browser = readFileSync(path.join(ROOT, "src", "ui", "pane-browser.ts"), "utf8");
  const pane = readFileSync(path.join(ROOT, "src", "ui", "SessionPane.tsx"), "utf8");
  assert.match(rail, /kind: "visualize", label: "Visualize"/);
  assert.match(browser, /"visualize"/);
  assert.match(pane, /id: "visualize", title: "Visualize"/);
  assert.match(pane, /<VisualizePane/);
});

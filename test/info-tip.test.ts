import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { placeInfoPop } from "../src/ui/InfoTip";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

test("placeInfoPop positions under or above anchor and stays inside viewport margins", () => {
  const below = placeInfoPop({
    anchor: { left: 200, top: 100, right: 216, bottom: 116, width: 16, height: 16 },
    pop: { width: 256, height: 80 },
    viewport: { width: 1200, height: 800 },
  });
  assert.equal(below.top, 122);
  assert.equal(below.left, 80);

  const clampedEdge = placeInfoPop({
    anchor: { left: 1180, top: 760, right: 1196, bottom: 776, width: 16, height: 16 },
    pop: { width: 256, height: 90 },
    viewport: { width: 1200, height: 800 },
  });
  assert.equal(clampedEdge.left, 932);
  assert.equal(clampedEdge.top, 664);

  const narrowLeft = placeInfoPop({
    anchor: { left: 4, top: 8, right: 20, bottom: 24, width: 16, height: 16 },
    pop: { width: 256, height: 80 },
    viewport: { width: 400, height: 300 },
  });
  assert.equal(narrowLeft.left, 12);
  assert.equal(narrowLeft.top, 30);
});

test("Chat settings and Routing move verbose walls of text behind What-is-this InfoTip buttons", () => {
  const tip = read("src/ui/InfoTip.tsx");
  assert.match(tip, /title = "What is this\?"/);
  assert.match(tip, /createPortal/);
  assert.match(tip, /data-session-setup/);
  assert.match(tip, /workhorse-info-tip-open/);

  const computer = read("src/ui/ComputerSeatCard.tsx");
  assert.match(computer, /<InfoTip label="What is Computer\?"/);
  assert.doesNotMatch(computer, /className="setup-lede"/);

  const setup = read("src/ui/SessionSetup.tsx");
  assert.match(setup, /<InfoTip\s+label="What is Workspace\?"/);
  assert.match(setup, /<InfoTip\s+label="What is Fast\?"/);
  assert.match(setup, /<InfoTip label="What is Context\?"/);
  assert.match(setup, /<InfoTip\s+label="What is File access\?"/);
  assert.match(setup, /<InfoTip\s+label="What is Blender\?"/);
  assert.match(setup, /<InfoTip\s+label="What is Approval behavior\?"/);
  assert.doesNotMatch(setup, /className="setup-lede"/);
  assert.doesNotMatch(setup, /<p className="row-meta">How much this chat can hold\.<\/p>/);

  const routing = read("src/ui/RoutingPane.tsx");
  assert.match(routing, /<InfoTip label=\{`What is \$\{label\}\?`\}/);
  assert.match(routing, /<InfoTip\s+label="What is Weekly reserve\?"/);
  assert.doesNotMatch(routing, /<p className="row-meta settings-note">/);

  const settings = read("src/ui/Settings.tsx");
  assert.match(settings, /<InfoTip\s+label="What is Crew\?"/);
  assert.match(settings, /<InfoTip\s+label="What is Finished work\?"/);
  assert.match(settings, /<InfoTip\s+label="What is Computer\?"/);
  assert.match(settings, /<InfoTip\s+label="What are Harnesses\?"/);
  assert.match(settings, /<InfoTip\s+label="What is Inbound parent\?"/);
  assert.match(settings, /<InfoTip\s+label="What is Offered models\?"/);
  assert.match(settings, /<InfoTip\s+label="What is Workhorse Link\?"/);
  assert.doesNotMatch(settings, /<span>Share projects through a folder you choose/);
  assert.doesNotMatch(settings, /<span>New chats start here/);
  assert.doesNotMatch(settings, /<span>Each button writes the same launch/);

  const addBot = read("src/ui/AddBot.tsx");
  assert.match(addBot, /<InfoTip\s+label="What is Grok Bot\?"/);
  assert.match(addBot, /<InfoTip\s+label="What is DGX Spark\?"/);
  assert.doesNotMatch(addBot, /className="lede"/);
  assert.doesNotMatch(addBot, /<h2 className="setup-label-row">/);
  const wake = read("src/ui/GrokBotWakeSetup.tsx");
  assert.match(wake, /<InfoTip\s+label="What are instant replies\?"/);
  assert.doesNotMatch(wake, /<span>\s*\{status\?\.ready/);
  assert.match(setup, /<InfoTip\s+label="What is Reasoning level\?"/);
  assert.doesNotMatch(setup, /<p className="row-meta">Picked with the model for each message/);
});

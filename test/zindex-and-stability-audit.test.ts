import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { detectClaudeLoginAsync } from "../electron/claude-login";
import { detectCursorLoginAsync } from "../electron/cursor-login";
import { readCursorStateAccessToken } from "../electron/cursor-plan";
import { detectRuntimesOnHostAsync } from "../electron/agent-runtime-host";
import { listVendorModelsAsync } from "../electron/vendor-models";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

test("CSS stacking ladder keeps compositor clean and popovers above Changes pill", () => {
  const sidebarCss = read("src/styles/sidebar.css");
  const sidebarRule = sidebarCss.match(/\.sidebar\s*\{[^}]+\}/)?.[0] ?? "";
  assert.ok(sidebarRule, ".sidebar rule exists");
  assert.doesNotMatch(sidebarRule, /backdrop-filter\s*:/);
  assert.doesNotMatch(sidebarRule, /translateZ\(0\)/);

  const chat2 = read("src/styles/chat.2.css");
  const headerRule = chat2.match(/\.session-header\s*\{[^}]+\}/)?.[0] ?? "";
  const editsSlotRule = chat2.match(/\.session-edits-slot\.open\s*\{[^}]+\}/)?.[0] ?? "";
  const composerWrapRule = chat2.match(/\.composer-wrap\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(headerRule, /z-index:\s*var\(--z-sticky\)/);
  assert.match(editsSlotRule, /z-index:\s*var\(--z-raised\)/);
  assert.match(composerWrapRule, /z-index:\s*var\(--z-sticky\)/);

  const composerCss = read("src/styles/composer.css");
  const micMenuRule = composerCss.match(/\.composer-mic-menu\s*\{[^}]+\}/)?.[0] ?? "";
  const plusMenuRule = composerCss.match(/\.composer-plus-menu\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(micMenuRule, /z-index:\s*var\(--z-popover\)/);
  assert.match(plusMenuRule, /z-index:\s*var\(--z-popover\)/);

  const chat3 = read("src/styles/chat.3.css");
  const setupRule = chat3.match(/\.session-setup\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(setupRule, /z-index:\s*var\(--z-sheet\)/);

  const workshopCss = read("src/styles/workshop.css");
  const drawerRule = workshopCss.match(/\.workshop-manage-drawer\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(drawerRule, /z-index:\s*var\(--z-sheet\)/);
});

test("fixed overlays inside .session-col portal to document.body and guard outside clicks", () => {
  for (const file of [
    "src/ui/ContextMeter.tsx",
    "src/ui/ChatSpend.tsx",
    "src/ui/ImageZoom.tsx",
    "src/ui/MediaFocus.tsx",
  ]) {
    const src = read(file);
    assert.match(src, /from "react-dom"/, `${file} imports react-dom`);
    assert.match(src, /createPortal\(/, `${file} portals fixed overlay out of .session-col`);
  }

  for (const file of ["src/ui/ContextMeter.tsx", "src/ui/ChatSpend.tsx"]) {
    const src = read(file);
    assert.match(src, /pop\.current\?\.contains/, `${file} keeps clicks inside portaled popover open`);
  }
});

test("main-process login probes and model listings have non-blocking async paths", async () => {
  const missingCursor = await detectCursorLoginAsync({
    platform: "darwin",
    homedir: path.join(ROOT, "nonexistent-home"),
    pathDirs: [],
    extraDirs: [],
    env: {},
    existsSync: () => false,
  });
  assert.equal(missingCursor.connected, false);
  assert.equal(missingCursor.launchable, false);

  const posixRoot = ROOT.replace(/\\/g, "/");
  const cursorBin = path.posix.join(posixRoot, "bin", "cursor-agent");
  const foundCursor = await detectCursorLoginAsync({
    platform: "darwin",
    homedir: path.posix.join(posixRoot, "nonexistent-home"),
    pathDirs: [path.posix.dirname(cursorBin)],
    extraDirs: [],
    env: {},
    existsSync: (file) => file === cursorBin,
    readFile: () => "",
    probeAuth: () => true,
  });
  assert.equal(foundCursor.connected, true);
  assert.equal(foundCursor.launchable, true);
  assert.equal(foundCursor.binary, cursorBin);

  const missingClaude = await detectClaudeLoginAsync({
    platform: "win32",
    homedir: path.join(ROOT, "nonexistent-home"),
    pathDirs: [],
    env: {},
    existsSync: () => false,
    storedToken: () => null,
    keychainHasLogin: () => false,
  });
  assert.equal(missingClaude.connected, false);

  const models = await listVendorModelsAsync({
    userData: path.join(ROOT, "nonexistent-userdata"),
    homedir: path.join(ROOT, "nonexistent-home"),
    env: {},
    existsSync: () => false,
    readFile: () => "",
    cursorModelsOutput: "composer-2.5 - Composer 2.5\n",
  });
  assert.ok(models.cursor.some((row) => row.id === "composer-2.5"));

  const mainSrc = read("electron/main.ts");
  assert.match(mainSrc, /ipcMain\.handle\("cursor:detect-login",\s*\(\)\s*=>\s*detectCursorLoginAsync\(\)\)/);
  assert.match(mainSrc, /ipcMain\.handle\("claude:detect-login"[\s\S]*?return detectClaudeLoginAsync\(\)/);
  assert.match(mainSrc, /ipcMain\.handle\("models:list",\s*async\s*\(\)\s*=>\s*\{[\s\S]*?await listVendorModelsAsync\(/);

  const peerAskSection = mainSrc.slice(
    mainSrc.indexOf("const handlePeerAsk"),
    mainSrc.indexOf("const id = `${Date.now()}"),
  );
  assert.doesNotMatch(peerAskSection, /\breadState\(\)/, "handlePeerAsk reads resident state instead of 28MB sync readState()");
  assert.match(peerAskSection, /\breadViewerState\(\)/);
});

test("renderer timers, ResizeObservers, and layout measurements avoid per-keystroke/per-render churn", () => {
  const timeStampSrc = read("src/ui/TimeStamp.tsx");
  assert.match(timeStampSrc, /useSyncExternalStore/);
  assert.match(timeStampSrc, /minuteListeners/);
  assert.doesNotMatch(timeStampSrc, /useEffect\(\(\)\s*=>\s*\{[\s\S]*?setInterval/);

  const composerSrc = read("src/ui/Composer.tsx");
  const resizeBlock = composerSrc.slice(
    composerSrc.indexOf("fitComposerField(el, value)"),
    composerSrc.indexOf("const addFiles"),
  );
  assert.match(resizeBlock, /\},\s*\[value\]\)/);
  assert.match(resizeBlock, /new ResizeObserver[\s\S]*?\},\s*\[sessionId\]\)/);

  const editedListSrc = read("src/ui/EditedList.tsx");
  const widthEffectMatch = editedListSrc.match(/pillWidth\.current\s*=\s*width;[\s\S]*?\}\s*,\s*\[[^\]]+\]\)/);
  assert.ok(widthEffectMatch, "EditedList pillWidth measurement useEffect has explicit dependency array");

  const popoutSrc = read("src/ui/WorkPopout.tsx");
  assert.match(popoutSrc, /setInterval\(\(\)\s*=>\s*setNow\(Date\.now\(\)\),\s*1_000\)/);
  assert.doesNotMatch(popoutSrc, /setInterval\([^)]*250\)/);

  const sessionPaneSrc = read("src/ui/SessionPane.tsx");
  assert.match(sessionPaneSrc, /if\s*\(stack\.style\.minHeight\s*!==\s*next\)\s*stack\.style\.minHeight\s*=\s*next/);
  const end = sessionPaneSrc.indexOf("useEffect(() => () => pinLatest.stop()");
  const follow = sessionPaneSrc.slice(sessionPaneSrc.lastIndexOf("useLayoutEffect(", end), end);
  assert.match(follow, /shouldPinLatest\(followBottom\.current, userMoved\.current\)\) pinLatest\.request\(\)/);
  assert.match(follow, /\[session\?\.messages, session\?\.status, editsBarOpen, pinLatest\]/);
  assert.doesNotMatch(follow, /scrollHeight|clientHeight|getBoundingClientRect/);

  const railSrc = read("src/ui/WorkshopRail.tsx");
  assert.doesNotMatch(railSrc, /if\s*\(motion\.phase\s*!==\s*phase\)\s*\{[\s\S]*?setMotion/);
});

test("agentRuntime:detect, Cursor state db fallback, and Claude keychain lookup stay non-blocking", async () => {
  const openclawBin = path.join(ROOT, ".local", "bin", "openclaw");
  const hermesBin = path.join(ROOT, ".local", "bin", "hermes");
  const seenCalls: string[] = [];
  const runtimes = await detectRuntimesOnHostAsync(
    { home: ROOT, pathEnv: path.dirname(openclawBin), platform: "darwin" },
    {
      existsSync: (target) => target === openclawBin || target === hermesBin,
      execFile: async (file, args) => {
        seenCalls.push(`${path.basename(file)}:${args.join(" ")}`);
        if (args[0] === "--version") return { status: 0, stdout: "1.2.3", stderr: "" };
        return { status: 0, stdout: "authenticated", stderr: "" };
      },
    },
  );
  assert.equal(runtimes.statuses.length, 2);
  assert.ok(runtimes.statuses.every((s) => s.reachable && s.authenticated));
  assert.equal(seenCalls.length, 4);

  const mainSrc = read("electron/main.ts");
  const detectSection = mainSrc.slice(
    mainSrc.indexOf("const detectAgentRuntimes"),
    mainSrc.indexOf('ipcMain.handle("agentRuntime:detect"'),
  );
  assert.match(detectSection, /detectRuntimesOnHostAsync/);
  assert.doesNotMatch(detectSection, /spawnSync/);

  let copied = 0;
  const unsignedToken = readCursorStateAccessToken(
    path.join(ROOT, "fake-state.vscdb"),
    () => {
      copied += 1;
    },
    () => undefined,
  );
  assert.equal(unsignedToken, undefined);
  assert.equal(copied, 0, "unlocked db returning undefined must not trigger multi-GB copyFile");

  const copiedPaths: string[] = [];
  const lockedToken = readCursorStateAccessToken(
    path.join(ROOT, "locked-state.vscdb"),
    (src) => {
      copiedPaths.push(path.basename(src));
    },
    (target) => {
      if (target.endsWith("locked-state.vscdb")) throw new Error("database is locked");
      return "tok-locked";
    },
  );
  assert.equal(lockedToken, "tok-locked");
  assert.ok(copiedPaths.includes("locked-state.vscdb"), "locked db still falls back to temp copy");
  assert.ok(copiedPaths.length >= 1);

  const claudePlanSrc = read("electron/claude-plan.ts");
  assert.match(claudePlanSrc, /defaultMacClaudeKeychainAsync/);
  assert.match(claudePlanSrc, /await defaultMacClaudeKeychainAsync\(env\)/);
});

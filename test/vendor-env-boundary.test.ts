import assert from "node:assert/strict";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { execFileSync } from "node:child_process";
import { ClaudeSessionHost, type ClaudePromptInput } from "../electron/claude-host";
import { decryptElectronV10, MAC_KEY_ROUNDS, readClaudeDesktopOauth } from "../electron/claude-desktop-auth";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildClaudeLaunchSpec, claudeSpawnArgs } from "../electron/claude-launch";
import { detectClaudeLogin, hasClaudeCliLoginArtifact, type ClaudeLoginDetectInput } from "../electron/claude-login";
import { claudeTokenProblem, clearClaudeCredentialRejection, markClaudeCredentialRejected, setClaudeRefusalStore, forgetClaudeRefusalWithoutToken, markClaudeTokenRejected, resetClaudeTokenRejection, setStoredClaudeTokenReader, storedClaudeToken } from "../electron/claude-stored-token";
import { clearClaudePlanCache, fetchClaudePlanUsage, judgeClaudeRingStatus } from "../electron/claude-plan";
import { llmCardHint, llmDetailCopy } from "../src/lib/llm-copy";
import { claudeAuthFailure } from "../src/lib/claude-auth-failure";
import { normalizeSettings, vendorLaunchGate } from "../src/lib/settings";
import { deskCallCatalog, formatDeskRoster, spawnIsNoGo } from "../src/lib/watch";
import { routingCandidatesForDesk } from "../src/lib/routing";
import { codexSpawnArgs } from "../electron/codex-launch";
import { cursorSpawnArgs } from "../electron/cursor-launch";
import { VENDOR_LOGIN_ENV_NAMES, withDeskToolEnv, withoutWorkhorsePrivateEnv } from "../electron/desk-path";
import type { CodexLaunchSpec } from "../electron/codex-launch";
import type { GrokLaunchSpec } from "../electron/grok-launch";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Not a real token. The law under test is that no vendor child may read
 * another vendor's login, so the value only has to be findable.
 */
const CLAUDE_TOKEN = "sk-ant-oat01-FAKE-FOR-TEST";
const BRIDGE_TOKEN = "bridge-fake-for-test";

const HOME = "/Users/someone";
const BIN = "/opt/homebrew/bin";
const ACP = `${BIN}/claude-agent-acp`;
const CLI = `${BIN}/claude`;

const onDisk = (...files: string[]) => (file: string) => files.includes(file.split(path.sep).join("/"));

const detect = {
  homedir: HOME,
  platform: "darwin" as NodeJS.Platform,
  env: { PATH: "/usr/bin:/bin", CLAUDE_ACP_BIN: ACP },
  existsSync: onDisk(ACP, CLI),
  readFile: () => "",
  keychainHasLogin: () => false,
};

function claudeSpec(storedToken: () => string | null) {
  return buildClaudeLaunchSpec({
    model: "claude-sonnet-5",
    effort: "medium",
    cwd: HOME,
    mode: "ask",
    detect,
    storedToken,
  });
}

/** Codex and Cursor read `spec.command`/`argv`/`cwd`/`env`; nothing else is needed to build their env. */
const plainSpec = { command: "codex", argv: ["acp"], cwd: HOME } as unknown as CodexLaunchSpec;
const cursorSpec = { command: "cursor-agent", argv: ["--acp"], cwd: HOME } as unknown as GrokLaunchSpec;

/**
 * The seam this covers: not a shared file and not a shared login directory, but
 * the desk's own `process.env`. Workhorse holds the user's Claude token in its
 * encrypted vault; it used to copy that token onto `process.env`, which every
 * vendor child inherits, so a Codex, Cursor or Grok chat could print it — and
 * so could every MCP server and shell those agents started. BIBLE.md:57,
 * "Logins, context, tools, and sandboxes never pool across vendors."
 */
test("a vendor login reaches its own vendor and no other", () => {
  const before = { oauth: process.env.CLAUDE_CODE_OAUTH_TOKEN, key: process.env.ANTHROPIC_API_KEY, bridge: process.env.WORKHORSE_BRIDGE_TOKEN };
  // A desk with the Claude token and the bridge credential on its environment,
  // which is the state the app used to run in for its whole life.
  process.env.CLAUDE_CODE_OAUTH_TOKEN = CLAUDE_TOKEN;
  process.env.ANTHROPIC_API_KEY = "sk-ant-api-FAKE-FOR-TEST";
  process.env.WORKHORSE_BRIDGE_TOKEN = BRIDGE_TOKEN;
  try {
    for (const [vendor, spawned] of [
      ["Codex", codexSpawnArgs(plainSpec)],
      ["Cursor", cursorSpawnArgs(cursorSpec)],
    ] as const) {
      for (const name of VENDOR_LOGIN_ENV_NAMES) {
        assert.equal(spawned.env[name], undefined, `${vendor} must not be handed ${name}`);
      }
      assert.equal(spawned.env.WORKHORSE_BRIDGE_TOKEN, undefined, `${vendor} must not be handed the desk bridge token`);
      assert.ok(spawned.env.PATH, `${vendor} still gets the desk PATH`);
    }

    // Grok builds the same env inline, so the filter is what to hold it to.
    const grokEnv = withDeskToolEnv(withoutWorkhorsePrivateEnv(process.env));
    assert.equal(grokEnv.CLAUDE_CODE_OAUTH_TOKEN, undefined);
    assert.equal(grokEnv.ANTHROPIC_API_KEY, undefined);
    assert.equal(grokEnv.WORKHORSE_BRIDGE_TOKEN, undefined);

    // Claude's own child is the one process that gets Claude's login.
    const claude = claudeSpawnArgs(claudeSpec(() => CLAUDE_TOKEN));
    assert.equal(claude.env.CLAUDE_CODE_OAUTH_TOKEN, CLAUDE_TOKEN, "Claude must still be able to sign in");
    assert.equal(claude.env.WORKHORSE_BRIDGE_TOKEN, undefined, "Claude is not handed the desk bridge token either");
  } finally {
    restore("CLAUDE_CODE_OAUTH_TOKEN", before.oauth);
    restore("ANTHROPIC_API_KEY", before.key);
    restore("WORKHORSE_BRIDGE_TOKEN", before.bridge);
  }
});

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

test("the vault token goes on the Claude spec, never on the shared environment", () => {
  const before = process.env.CLAUDE_CODE_OAUTH_TOKEN;
  delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
  try {
    const spec = claudeSpec(() => CLAUDE_TOKEN);
    assert.equal(spec.env?.CLAUDE_CODE_OAUTH_TOKEN, CLAUDE_TOKEN);
    assert.equal(process.env.CLAUDE_CODE_OAUTH_TOKEN, undefined, "building a launch must not write to the desk environment");

    // No vault token and nothing in the outer environment is no token at all,
    // rather than a stale one from another chat.
    const empty = claudeSpec(() => null);
    assert.equal(empty.env?.CLAUDE_CODE_OAUTH_TOKEN, undefined);
  } finally {
    restore("CLAUDE_CODE_OAUTH_TOKEN", before);
  }

  const main = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  assert.doesNotMatch(main, /process\.env\.CLAUDE_CODE_OAUTH_TOKEN\s*=/, "the desk must not carry a vendor login on process.env");
});

/** Sign-in on this desk still counts as a login once the environment stops carrying it. */
test("the desk's own stored token is a Claude login", () => {
  const signedOut = detectClaudeLogin({ ...detect, storedToken: () => null });
  assert.equal(signedOut.connected, false, "no artifact and no vault row is not a login");
  assert.equal(signedOut.needsAuth, true);

  const signedIn = detectClaudeLogin({ ...detect, storedToken: () => CLAUDE_TOKEN });
  assert.equal(signedIn.connected, true, "the token the user gave Workhorse is a login");
  assert.equal(signedIn.needsAuth, false);
});

test("the stored-token reader is registered, not read off the machine", () => {
  assert.equal(storedClaudeToken(), null, "no reader registered means no token");
  try {
    setStoredClaudeTokenReader(() => `  ${CLAUDE_TOKEN}  `);
    assert.equal(storedClaudeToken(), CLAUDE_TOKEN, "trimmed");
    setStoredClaudeTokenReader(() => "   ");
    assert.equal(storedClaudeToken(), null, "blank is no token");
    setStoredClaudeTokenReader(() => {
      throw new Error("vault locked");
    });
    assert.equal(storedClaudeToken(), null, "a locked vault is no login, not a crash");
  } finally {
    setStoredClaudeTokenReader(() => null);
  }
});

/**
 * The terminal was the one spawn on the desk that skipped the filter every
 * vendor launch uses, so `printenv WORKHORSE_BRIDGE_TOKEN` in the built-in
 * Terminal printed the credential that authenticates calls into Workhorse.
 */
test("no shell the desk starts for a person or an agent gets the desk's own environment", () => {
  // The terminal a person opens in a chat.
  const terminal = readFileSync(path.join(ROOT, "electron", "terminal-host.ts"), "utf8");
  assert.match(terminal, /env: withDeskToolEnv\(withoutWorkhorsePrivateEnv\(process\.env\)\)/);
  assert.doesNotMatch(terminal, /env: process\.env/, "the raw desk environment is what leaked the bridge token");

  // The shell a custom bot writes through run_command. It had no `env` at all,
  // so it inherited everything the desk holds.
  const tools = readFileSync(path.join(ROOT, "electron", "custom-tools.ts"), "utf8");
  assert.match(tools, /env: withDeskToolEnv\(withoutWorkhorsePrivateEnv\(process\.env\)\)/);

  const shellEnv = withDeskToolEnv(
    withoutWorkhorsePrivateEnv({
      PATH: "/usr/bin",
      HOME,
      WORKHORSE_BRIDGE_TOKEN: BRIDGE_TOKEN,
      WORKHORSE_BRIDGE_URL: "http://127.0.0.1:1",
      WORKHORSE_STATE_PATH: "/state",
      CLAUDE_CODE_OAUTH_TOKEN: CLAUDE_TOKEN,
    }),
  );
  assert.equal(shellEnv.WORKHORSE_BRIDGE_TOKEN, undefined);
  assert.equal(shellEnv.WORKHORSE_BRIDGE_URL, undefined);
  assert.equal(shellEnv.WORKHORSE_STATE_PATH, undefined);
  assert.equal(shellEnv.CLAUDE_CODE_OAUTH_TOKEN, undefined);
  assert.equal(shellEnv.HOME, HOME, "the person's own login environment stays");
});

/**
 * Seen 2026-09-07: the desk's own setup-token credential expired, every Claude
 * call failed with "OAuth session expired and could not be refreshed", and the
 * card still read On · Local login with the sign-in button hidden — detection
 * counted the dead token as a login and never asked whether it worked.
 */
test("a login the vendor refused is not a login until a different token is stored", async () => {
  const refused = "OAuth session expired and could not be refreshed";
  const dead = detectClaudeLogin({ ...detect, storedToken: () => CLAUDE_TOKEN, tokenProblem: refused });
  assert.equal(dead.connected, false, "a refused desk token with no CLI artifact is not a login");
  assert.equal(dead.needsAuth, true, "so the card offers Log in with Claude");
  assert.equal(dead.authProblem, refused);
  assert.equal(dead.launchable, true, "the binaries are still there; only the login is the problem");
  const fine = detectClaudeLogin({ ...detect, storedToken: () => CLAUDE_TOKEN, tokenProblem: null });
  assert.equal(fine.connected, true);
  assert.equal(fine.authProblem, undefined);

  // The memory is keyed to the token that was refused: a new token clears it
  // on its own, and no reader is touched on this machine.
  try {
    markClaudeTokenRejected(refused, "token-one");
    assert.equal(claudeTokenProblem("token-one"), refused);
    assert.equal(claudeTokenProblem("token-two"), null, "a different token is a fresh start");
    assert.equal(claudeTokenProblem(null), null);
    markClaudeTokenRejected("not logged in", null);
    assert.equal(claudeTokenProblem(null), "not logged in", "a refused CLI login with no desk token is remembered too");
    assert.equal(claudeTokenProblem("token-three"), null);
    markClaudeTokenRejected("   ", "token-one");
    assert.equal(claudeTokenProblem("token-one"), null, "a blank reason is no refusal");
  } finally {
    resetClaudeTokenRejection();
  }
  assert.equal(claudeTokenProblem("token-one"), null);

  // The classifier is narrow: only a refused login sends the person to sign in.
  const desk = new Error("Error invoking remote method 'claude:prompt': Error: Internal error: Failed to authenticate: OAuth session expired and could not be refreshed");
  assert.equal(claudeAuthFailure(desk), refused, "the reason is the vendor's own line, without the plumbing");
  assert.equal(claudeAuthFailure("Not logged in. Run claude login."), "Not logged in. Run claude login.");
  assert.equal(claudeAuthFailure(new Error("authentication_error: invalid x-api-key")), "authentication_error: invalid x-api-key");
  assert.equal(claudeAuthFailure(new Error("Rate limit reached for this hour")), null);
  assert.equal(claudeAuthFailure(new Error("Prompt is too long: 1,200,000 tokens > 1,000,000")), null);
  assert.equal(claudeAuthFailure(new Error("read ECONNRESET")), null);
  assert.equal(claudeAuthFailure(undefined), null);

  // The reason survives settings normalisation and reaches the card.
  const settings = normalizeSettings({ llms: { claude: { connected: true, needsAuth: true, authProblem: ` ${refused} ` } } });
  assert.equal(settings.llms.claude.authProblem, refused);
  assert.equal(normalizeSettings({ llms: { claude: { connected: true, authProblem: "   " } } }).llms.claude.authProblem, undefined);
  const { llmCardHint, llmDetailCopy } = await import("../src/lib/llm-copy");
  // On the desk the card stays connected (it exists); detection drops available and raises needsAuth.
  const link = { connected: true, enabled: true, available: false, needsAuth: true, authProblem: refused };
  assert.equal(llmCardHint("claude", link), "Sign in again");
  assert.match(llmDetailCopy("claude", link), /has no usable login: OAuth session expired and could not be refreshed\. Sign in, then Recheck\./);
  assert.equal(llmCardHint("claude", { connected: true, enabled: true, available: true }), "Local login", "a working login reads as before");

  // The refusal is remembered where it passes through main, and the renderer
  // re-detects the moment a call is refused, so no Recheck is needed.
  const main = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8").replace(/\r\n/g, "\n");
  const handler = main.slice(main.indexOf('ipcMain.handle("claude:prompt"'), main.indexOf('ipcMain.handle("claude:answer-permission"'));
  assert.doesNotMatch(handler, /markClaudeTokenRejected/, "main must not guess which credential the host used");
  const host = readFileSync(path.join(ROOT, "electron", "claude-host.ts"), "utf8");
  assert.match(host, /markClaudeCredentialRejected\(problem, spec\.credential\.fingerprint\)/, "the host records the launch identity");
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8").replace(/\r\n/g, "\n");
  assert.equal((store.match(/if \(claudeAuthFailure\(error\)\) refreshClaudeLogin\(\);/g) ?? []).length, 2, "both Claude prompt paths re-detect on a refusal");
  assert.match(store, /authProblem: \(detected as \{ authProblem\?: string \}\)\.authProblem,/, "the reason reaches settings.llms.claude");
});

/**
 * Gate findings on the first cut: the card said Sign in again while routing
 * and Link still offered the vendor, because the store never writes
 * `connected` from detection; and a refusal of the CLI login (no desk token)
 * stayed until a restart.
 */
test("a vendor with no usable login is not callable, and Recheck clears a refusal of the CLI login", async () => {
  const refused = "OAuth session expired and could not be refreshed";
  // No usable login is a launch gate, whatever binaries are on disk.
  assert.deepEqual(vendorLaunchGate({ launchable: true, needsAuth: true, authProblem: refused }), {
    launchable: false,
    launchBlocker: `The desk's login was refused: ${refused}. Sign in again`,
  });
  assert.deepEqual(vendorLaunchGate({ needsAuth: true }), { launchable: false, launchBlocker: "Not signed in. Sign in, then Recheck" });
  assert.deepEqual(vendorLaunchGate({ launchable: true, needsAuth: false }), { launchable: true, launchBlocker: undefined });
  assert.deepEqual(vendorLaunchGate({}), {}, "a detect that reports nothing still returns nothing");

  const settings = normalizeSettings({
    llms: {
      claude: { connected: true, enabled: true, available: false, needsAuth: true, authProblem: refused, launchable: false, launchBlocker: `The desk's login was refused: ${refused}. Sign in again` },
      codex: { connected: true, enabled: true, available: true, launchable: true },
    },
  });
  // The call catalog Link and canCall read says no, and why.
  const rows = deskCallCatalog({ settings, usage: [], plans: {}, permits: {} });
  const claude = rows.find((row) => row.provider === "claude");
  assert.equal(claude?.canCall, false, "a refused login is not a callable vendor");
  assert.equal(claude?.status, "cannot_start", "its own code: attached and on, but nothing can launch");
  assert.match(claude?.reason ?? "", /login was refused: OAuth session expired and could not be refreshed\. Sign in again/);
  const codex = rows.find((row) => row.provider === "codex");
  assert.notEqual(codex?.reason ?? "", claude?.reason, "the gate is per vendor");
  // The Link roster keeps the vendor and says why, instead of hiding it as unattached.
  const roster = formatDeskRoster(rows);
  assert.match(roster, /- Claude — .*login was refused: OAuth session expired and could not be refreshed\. Sign in again/);
  assert.doesNotMatch(roster.split("\n").find((line) => line.startsWith("- Claude")) ?? "", /you can call this/);
  // A refused spawn tells the harness to skip, not to ask for Allow.
  assert.match(spawnIsNoGo(claude) ?? "", /login was refused: .* Sign in again Skip it\. Do not ask the user to Allow\./);
  // The card copy for every unsigned state names the way in, and never says Install.
  const { llmDetailCopy } = await import("../src/lib/llm-copy");
  const unsigned = { connected: true, enabled: true, available: false, needsAuth: true, launchable: false, launchBlocker: "Not signed in. Sign in, then Recheck" };
  assert.equal(llmDetailCopy("claude", unsigned), "Not signed in. Log in with Claude mints a token for this desk.");
  assert.equal(llmDetailCopy("cursor", unsigned), "Sign in to Cursor Agent, then Recheck.");
  assert.equal(llmDetailCopy("codex", unsigned), "Not signed in. Sign in, then Recheck.");
  for (const id of ["claude", "cursor", "codex", "grok"] as const) assert.doesNotMatch(llmDetailCopy(id, unsigned), /Install/);
  assert.equal(llmDetailCopy("claude", { connected: true, enabled: true, available: true, launchable: false, launchBlocker: "claude-agent-acp is not on PATH" }), "claude-agent-acp is not on PATH. Install it, then Recheck.", "a missing binary still says Install");
  // Routing carries the gate on every Claude candidate, so Auto never picks it and the miss names it.
  const candidates = routingCandidatesForDesk(settings).filter((candidate) => candidate.provider === "claude");
  assert.ok(candidates.length > 0, "the vendor still appears, so the miss can name it");
  assert.ok(candidates.every((candidate) => candidate.launchable === false && /login was refused/.test(candidate.launchBlocker ?? "")));
  assert.ok(routingCandidatesForDesk(settings).filter((candidate) => candidate.provider === "codex").every((candidate) => candidate.launchable !== false));

  // Recheck clears a refusal of the CLI login (no desk token); one keyed to a
  // desk token stays until a different token is stored.
  try {
    markClaudeTokenRejected("not logged in", null);
    forgetClaudeRefusalWithoutToken();
    assert.equal(claudeTokenProblem(null), null, "Recheck after `claude login` is the person's word");
    markClaudeTokenRejected(refused, "token-one");
    forgetClaudeRefusalWithoutToken();
    assert.equal(claudeTokenProblem("token-one"), refused, "a refused desk token does not clear on Recheck");
  } finally {
    resetClaudeTokenRejection();
  }
  const main = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8").replace(/\r\n/g, "\n");
  const detectHandler = main.slice(main.indexOf('ipcMain.handle("claude:detect-login"'), main.indexOf('ipcMain.handle("claude:setup-token"'));
  assert.match(detectHandler, /input\.recheck === true\) forgetClaudeRefusalWithoutToken\(\);/, "only Recheck's word clears it, not the desk's own re-detect");
  const settingsUi = readFileSync(path.join(ROOT, "src", "ui", "Settings.tsx"), "utf8").replace(/\r\n/g, "\n");
  assert.match(settingsUi, /store\.refreshClaudeLogin\(\{ recheck: true \}\)/, "the Recheck button says so");
  const preload = readFileSync(path.join(ROOT, "electron", "preload.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.match(preload, /ipcRenderer\.invoke\("claude:detect-login", input \?\? \{\}\)/);
});

/** No real paths or credentials participate in these launch and roster checks. */
function claudeFixture(platform: NodeJS.Platform, cliLogin: boolean): ClaudeLoginDetectInput {
  const home = path.join(ROOT, "fixture");
  const acp = path.join(home, "claude-agent-acp");
  const cli = path.join(home, platform === "win32" ? "claude.exe" : "claude");
  const credentials = path.join(home, ".claude", ".credentials.json");
  return {
    homedir: home, platform, pathDirs: [], extraDirs: [], moduleDirs: [], listDir: () => [],
    env: { CLAUDE_ACP_BIN: acp, CLAUDE_CODE_EXECUTABLE: cli },
    existsSync: (file) => file === acp || file === cli || (cliLogin && file === credentials),
    readFile: (file) => file === credentials
      ? JSON.stringify({ claudeAiOauth: { accessToken: "fixture-cli-login", expiresAt: Date.now() + 60_000 } }) : "",
    keychainHasLogin: () => platform === "darwin" && cliLogin,
    storedToken: () => CLAUDE_TOKEN,
  };
}

function fixtureLaunch(input: ClaudeLoginDetectInput) {
  return buildClaudeLaunchSpec({ model: "claude-sonnet-5", effort: "medium", cwd: ROOT, mode: "ask", detect: input, storedToken: input.storedToken });
}

function fixtureRoster(input: ClaudeLoginDetectInput) {
  const detected = detectClaudeLogin(input);
  const link = { ...detected, ...vendorLaunchGate(detected), connected: true, enabled: true, available: detected.connected };
  const settings = normalizeSettings({ llms: { claude: link } });
  const row = deskCallCatalog({ settings, usage: [], plans: {}, permits: {} }).find((item) => item.provider === "claude");
  return { detected, link, row };
}

test("a refused desk token leaves a separate CLI login callable on each platform", () => {
  try {
    markClaudeTokenRejected("Desk token expired", CLAUDE_TOKEN);
    for (const platform of ["darwin", "win32", "linux"] as const) {
      const input = claudeFixture(platform, true);
      // Both outer credentials must stay behind too, or they shadow the CLI store.
      input.env = { ...input.env, CLAUDE_CODE_OAUTH_TOKEN: "fixture-outer-oauth", ANTHROPIC_API_KEY: "fixture-outer-key" };
      const { detected, link, row } = fixtureRoster(input);
      assert.equal(detected.connected, true, platform);
      assert.equal(detected.needsAuth, false, platform);
      assert.equal(link.launchable, true, platform);
      assert.equal(row?.canCall, true, platform);
      assert.equal(spawnIsNoGo(row), null, platform);
      assert.equal(llmCardHint("claude", link), "Local login", "a callable fallback does not demand sign-in");
      assert.match(llmDetailCopy("claude", link), /Claude can use another login.*Sign in/);
      const spec = fixtureLaunch(input);
      assert.equal(spec.env?.CLAUDE_CODE_OAUTH_TOKEN, undefined, platform);
      assert.equal(spec.env?.ANTHROPIC_API_KEY, undefined, platform);
    }
  } finally {
    resetClaudeTokenRejection();
  }
});

test("a healthy desk token wins, and outer credentials only fill in without a CLI login", () => {
  const input = claudeFixture("linux", true);
  input.env = { ...input.env, CLAUDE_CODE_OAUTH_TOKEN: "fixture-outer-oauth", ANTHROPIC_API_KEY: "fixture-outer-key" };
  assert.ok(fixtureLaunch(input).env?.CLAUDE_CODE_OAUTH_TOKEN === CLAUDE_TOKEN, "the desk keeps its independent login");
  try {
    markClaudeTokenRejected("Desk token expired", CLAUDE_TOKEN);
    const empty = claudeFixture("linux", false);
    assert.equal(fixtureLaunch(empty).env?.CLAUDE_CODE_OAUTH_TOKEN, undefined);
    empty.env = { ...empty.env, CLAUDE_CODE_OAUTH_TOKEN: "fixture-outer-oauth", ANTHROPIC_API_KEY: "fixture-outer-key" };
    assert.ok(fixtureLaunch(empty).env?.CLAUDE_CODE_OAUTH_TOKEN === "fixture-outer-oauth");
    delete empty.env.CLAUDE_CODE_OAUTH_TOKEN;
    assert.ok(fixtureLaunch(empty).env?.ANTHROPIC_API_KEY === "fixture-outer-key");
  } finally {
    resetClaudeTokenRejection();
  }
});

test("no usable credential keeps the card actionable and the roster blocked", () => {
  try {
    markClaudeTokenRejected("Desk token expired", CLAUDE_TOKEN);
    const { detected, link, row } = fixtureRoster(claudeFixture("linux", false));
    assert.equal(detected.connected, false);
    assert.equal(detected.needsAuth, true);
    assert.equal(link.launchable, false);
    assert.equal(row?.canCall, false);
    assert.equal(row?.status, "cannot_start");
    assert.equal(llmCardHint("claude", link), "Sign in again");
    assert.match(llmDetailCopy("claude", link), /Sign in, then Recheck/);
    const expired = claudeFixture("linux", true);
    expired.readFile = () => JSON.stringify({ claudeAiOauth: { accessToken: "fixture-expired-cli", expiresAt: 1 } });
    assert.equal(fixtureRoster(expired).row?.status, "cannot_start", "an expired CLI artifact cannot rescue a refused desk token");
  } finally {
    resetClaudeTokenRejection();
  }
});

test("a 401 or 403 usage response leaves the ring unknown and the vendor callable", async () => {
  try {
    for (const status of [401, 403]) {
      for (const transport of ["fetch", "node"] as const) {
        clearClaudePlanCache();
        const plan = await fetchClaudePlanUsage({
          token: CLAUDE_TOKEN, userAgent: "claude-code/test",
          ...(transport === "fetch"
            ? { fetchImpl: (async () => new Response("{}", { status })) as typeof fetch }
            : { nodeGet: async () => ({ status, json: {} }) }),
        });
        assert.equal(plan, undefined, "missing usage stays unknown");
        const input = claudeFixture("linux", false);
        const { detected, link, row } = fixtureRoster(input);
        assert.equal(claudeTokenProblem(CLAUDE_TOKEN), null, "meter permission does not prove inference permission");
        assert.equal(detected.needsAuth, false);
        assert.equal(link.launchable, true);
        assert.equal(row?.canCall, true);
        assert.ok(fixtureLaunch(input).env?.CLAUDE_CODE_OAUTH_TOKEN === CLAUDE_TOKEN);
        assert.equal(detected.authProblem, undefined, "meter suspicion does not become login copy");
        assert.equal(llmCardHint("claude", link), "Local login");
        assert.equal(llmDetailCopy("claude", link), "Local Claude ready.");
      }
    }
    markClaudeTokenRejected("Turn authentication failed", CLAUDE_TOKEN);
    judgeClaudeRingStatus(403, CLAUDE_TOKEN);
    assert.equal(claudeTokenProblem(CLAUDE_TOKEN), "Turn authentication failed", "meter suspicion cannot weaken an actual turn refusal");
    assert.equal(fixtureRoster(claudeFixture("linux", false)).row?.status, "cannot_start");
  } finally {
    resetClaudeTokenRejection();
    clearClaudePlanCache();
  }
});

/** All decrypted material below is generated in memory from invented fixtures. */
function desktopFixture(platform: "darwin" | "win32" = "darwin", stored?: string) {
  const input = claudeFixture(platform, true);
  const root = platform === "darwin"
    ? path.join(input.homedir!, "Library", "Application Support", "Claude")
    : path.join(input.homedir!, "AppData", "Local", "Packages", "Claude_fixture", "LocalCache", "Roaming", "Claude");
  const config = path.join(root, "config.json");
  const state = path.join(root, "Local State");
  const password = "invented-safe-storage-password";
  const token = "invented-desktop-oauth";
  const key = platform === "darwin" ? crypto.pbkdf2Sync(password, "saltysalt", MAC_KEY_ROUNDS, 16, "sha1") : Buffer.alloc(32, 7);
  const iv = platform === "darwin" ? Buffer.alloc(16, " ") : Buffer.alloc(12, 3);
  const clear = JSON.stringify({ "user:inference claude_code": { token, expiresAt: Date.now() + 60_000 } });
  let payload: Buffer;
  if (platform === "darwin") {
    const cipher = crypto.createCipheriv("aes-128-cbc", key, iv);
    payload = Buffer.concat([Buffer.from("v10"), cipher.update(clear), cipher.final()]);
  } else {
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    payload = Buffer.concat([Buffer.from("v10"), iv, cipher.update(clear), cipher.final(), cipher.getAuthTag()]);
  }
  const exists = input.existsSync!;
  const read = input.readFile!;
  input.existsSync = (file) => file === config || file === state || file.endsWith("Packages") || exists(file);
  input.listDir = () => ["Claude_fixture"];
  const cache = stored ?? payload.toString("base64");
  input.readFile = (file) => file === config ? JSON.stringify({ "oauth:tokenCacheV2": cache })
    : file === state ? JSON.stringify({ os_crypt: { encrypted_key: Buffer.from("DPAPI-fixture").toString("base64") } }) : read(file);
  let keyReads = 0;
  input.readSafeStoragePassword = () => { keyReads++; return password; };
  input.unprotect = () => { keyReads++; return key; };
  return { input, token, keyReads: () => keyReads };
}

test("a refused CLI artifact cannot keep the roster callable after a restart", () => {
  let saved: string | null = null;
  const io = { read: () => saved, write: (text: string | null) => { saved = text; } };
  try {
    setClaudeRefusalStore(io);
    const input = claudeFixture("darwin", true);
    input.readFile = () => JSON.stringify({ claudeAiOauth: { accessToken: "expired-fixture", expiresAt: 1 } });
    markClaudeTokenRejected("Desk token expired", CLAUDE_TOKEN);
    const cli = fixtureLaunch(input);
    assert.equal(cli.credential.source, "cli");
    assert.equal(cli.env?.CLAUDE_CODE_OAUTH_TOKEN, undefined);
    markClaudeCredentialRejected("OAuth session expired and could not be refreshed", cli.credential.fingerprint);
    setClaudeRefusalStore(io);
    assert.ok(claudeTokenProblem(CLAUDE_TOKEN), "the CLI refusal must not replace the desk refusal");
    assert.ok(claudeTokenProblem(null));
    assert.equal(hasClaudeCliLoginArtifact(input), false, "existence cannot override the vendor's refusal");
    const { detected, link, row } = fixtureRoster(input);
    assert.equal(detected.needsAuth, true);
    assert.equal(row?.canCall, false);
    assert.equal(llmCardHint("claude", link), "Sign in again");
    assert.equal(fixtureLaunch(input).credential.source, "none");
    forgetClaudeRefusalWithoutToken();
    assert.equal(fixtureLaunch(input).credential.source, "cli", "Recheck retries the CLI only");
    assert.ok(claudeTokenProblem(CLAUDE_TOKEN));
    markClaudeTokenRejected("CLI refused again", null);
    resetClaudeTokenRejection();
    input.storedToken = () => "fresh-desk-fixture";
    assert.equal(claudeTokenProblem(null), null, "storing a fresh desk token resets refusals");
    assert.equal(fixtureLaunch(input).credential.source, "desk");
  } finally {
    setClaudeRefusalStore(null);
  }
});

test("Desktop decrypts on macOS and Windows and stays last in the credential chain", () => {
  try {
    for (const platform of ["darwin", "win32"] as const) {
      resetClaudeTokenRejection();
      const fixture = desktopFixture(platform);
      assert.equal(fixtureLaunch(fixture.input).credential.source, "desk");
      assert.equal(fixture.keyReads(), 0);
      markClaudeTokenRejected("Desk token expired", CLAUDE_TOKEN);
      assert.equal(fixtureLaunch(fixture.input).credential.source, "cli");
      assert.equal(fixture.keyReads(), 0);
      markClaudeTokenRejected("CLI refused", null);
      fixture.input.env = { ...fixture.input.env, CLAUDE_CODE_OAUTH_TOKEN: "outer-fixture", ANTHROPIC_API_KEY: "key-fixture" };
      assert.equal(fixtureLaunch(fixture.input).credential.source, "environment");
      markClaudeTokenRejected("Outer refused", "outer-fixture");
      assert.ok(fixtureLaunch(fixture.input).env?.ANTHROPIC_API_KEY === "key-fixture");
      assert.equal(fixture.keyReads(), 0, "outer environment precedes Desktop too");
      markClaudeTokenRejected("Key refused", "key-fixture");
      const spec = fixtureLaunch(fixture.input);
      assert.equal(spec.credential.source, "desktop", platform);
      assert.ok(spec.env?.CLAUDE_CODE_OAUTH_TOKEN === fixture.token, "the fixture decrypts into the child env");
      assert.ok(fixture.keyReads() > 0);
      assert.equal(fixtureRoster(fixture.input).row?.canCall, true);
      markClaudeCredentialRejected("Desktop refused", spec.credential.fingerprint);
      assert.equal(fixtureLaunch(fixture.input).credential.source, "none");
      assert.equal(fixtureRoster(fixture.input).row?.canCall, false, "a decryptable but refused Desktop token is not callable");
    }
  } finally {
    resetClaudeTokenRejection();
  }
});

/**
 * Written once by Chromium's own recipe, then pasted here: salt "saltysalt",
 * 1003 rounds of PBKDF2-SHA1, a 128-bit key, AES-128-CBC and an IV of sixteen
 * spaces, over the password below. Nothing in the tree computes it, so a build
 * that derives its key any other way cannot read it.
 */
const MAC_PAYLOAD_FROM_CHROMIUM =
  "djEwoanjC8eHaXZQO9KN4Xe8deX329VA4ZmGluYX/XeijW0J12CqMdwxm0BPqqunC+LlvS2ciSjxRy2fxtFxAZrnQhuh11gn9As1u3hDlkr+CHg1t3aXAY6CzVnGh6lxaV95";

test("a Mac token written by Claude Desktop is read back", () => {
  const fixture = desktopFixture("darwin", MAC_PAYLOAD_FROM_CHROMIUM);
  const oauth = readClaudeDesktopOauth(fixture.input);
  assert.equal(oauth?.accessToken, "invented-desktop-oauth");
  assert.equal(oauth?.source, "desktop");
});

test("a Windows Electron v10 payload decrypts as AES-256-GCM", () => {
  const key = Buffer.alloc(32, 7);
  const nonce = Buffer.alloc(12, 3);
  const clear = JSON.stringify({ ok: true, token: "invented-desktop-oauth" });
  const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
  const payload = Buffer.concat([
    Buffer.from("v10"),
    nonce,
    cipher.update(clear),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64");
  assert.equal(decryptElectronV10(payload, key, "win32"), clear);
  assert.throws(() => decryptElectronV10(payload, key, "darwin"));
  assert.throws(() => decryptElectronV10(Buffer.from("nope").toString("base64"), key, "win32"));
});

test("Windows DPAPI decrypts the Local State key Claude Desktop stores", { skip: process.platform !== "win32" }, () => {
  // Tests used to inject unprotect, so a broken powershell DPAPI helper still
  // passed. Protect a known AES key the way Chromium does, then read it back
  // through the real helper.
  const key = Buffer.alloc(32, 7);
  const protect = [
    "Add-Type -AssemblyName System.Security",
    `$plain = [Convert]::FromBase64String('${key.toString("base64")}')`,
    "$enc = [System.Security.Cryptography.ProtectedData]::Protect($plain, $null, 'CurrentUser')",
    "[Convert]::ToBase64String($enc)",
  ].join("; ");
  const protectedB64 = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", protect], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 15_000,
  }).trim();
  assert.ok(protectedB64, "Protect must return a blob");
  const encryptedKey = Buffer.concat([Buffer.from("DPAPI"), Buffer.from(protectedB64, "base64")]).toString("base64");
  const fixture = desktopFixture("win32");
  delete fixture.input.unprotect;
  const prevRead = fixture.input.readFile!;
  fixture.input.readFile = (file) =>
    file.replace(/\\/g, "/").endsWith("Local State")
      ? JSON.stringify({ os_crypt: { encrypted_key: encryptedKey } })
      : prevRead(file);
  const oauth = readClaudeDesktopOauth(fixture.input);
  assert.equal(oauth?.accessToken, fixture.token);
  assert.equal(oauth?.source, "desktop");
});

test("a round thousand rounds cannot read what Chromium wrote", () => {
  const password = "invented-safe-storage-password";
  const short = crypto.pbkdf2Sync(password, "saltysalt", 1000, 16, "sha1");
  const body = Buffer.from(MAC_PAYLOAD_FROM_CHROMIUM, "base64").subarray(3);
  assert.throws(() => {
    const decipher = crypto.createDecipheriv("aes-128-cbc", short, Buffer.alloc(16, " "));
    Buffer.concat([decipher.update(body), decipher.final()]);
  }, "a round thousand rounds cannot read what Claude Desktop wrote");
});

test("a denied or throwing macOS keychain reader quietly leaves no fallback", () => {
  try {
    markClaudeTokenRejected("Desk refused", CLAUDE_TOKEN);
    markClaudeTokenRejected("CLI refused", null);
    for (const reader of [() => null, () => { throw new Error("keychain denied"); }]) {
      const { input } = desktopFixture();
      input.readSafeStoragePassword = reader;
      assert.equal(readClaudeDesktopOauth(input), null);
      assert.equal(fixtureLaunch(input).credential.source, "none", "the launch builder does not throw");
      assert.equal(fixtureRoster(input).row?.canCall, false);
    }
  } finally {
    resetClaudeTokenRejection();
  }
});

test("macOS Claude Desktop auth never invokes security for Claude Safe Storage", () => {
  const { input } = desktopFixture("darwin");
  delete input.readSafeStoragePassword;
  assert.equal(readClaudeDesktopOauth(input), null);
  const source = readFileSync(path.join(ROOT, "electron", "claude-desktop-auth.ts"), "utf8");
  assert.equal(source.includes("Claude Safe Storage"), false);
});

function fakeClaudeAcp(options: { fail?: "start" | "prompt"; activity?: boolean; onPrompt?: () => void }) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const child = Object.assign(new EventEmitter(), { stdin, stdout, stderr, kill() { child.emit("exit", 0, null); } }) as unknown as ChildProcessWithoutNullStreams;
  let buffer = "";
  stdin.on("data", (chunk) => {
    buffer += String(chunk);
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const message = JSON.parse(line);
      if (message.id === undefined) continue;
      if (message.method === "session/prompt") {
        options.onPrompt?.();
        if (options.activity) stdout.write(`${JSON.stringify({ jsonrpc: "2.0", method: "session/update", params: {
          sessionId: "fixture-session", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Already started" } },
        } })}\n`);
      }
      const fail = (options.fail === "start" && message.method === "session/new") || (options.fail === "prompt" && message.method === "session/prompt");
      const response = fail ? { error: { code: -32000, message: "Failed to authenticate: OAuth session expired and could not be refreshed" } }
        : { result: message.method === "session/new" ? { sessionId: "fixture-session" } : message.method === "session/prompt" ? { stopReason: "end_turn" } : {} };
      stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, ...response })}\n`);
    }
  });
  return child;
}

const promptFixture: ClaudePromptInput = {
  sessionId: "fixture-chat", projectId: "fixture-project", model: "claude-sonnet-5", effort: "medium", cwd: ROOT, mode: "ask", text: "fixture request",
};

test("the host retries a refused CLI once with Desktop during the same turn", async () => {
  for (const fail of ["start", "prompt"] as const) {
    const { input } = desktopFixture();
    const sources: string[] = [];
    const events: string[] = [];
    const host = new ClaudeSessionHost((spec) => {
      sources.push(spec.credential.source);
      return fakeClaudeAcp(spec.credential.source === "cli" ? { fail } : {});
    }, (launch) => buildClaudeLaunchSpec({ ...launch, detect: input }));
    try {
      markClaudeTokenRejected("Desk refused", CLAUDE_TOKEN);
      const result = await host.prompt(promptFixture, (event) => events.push(event.type));
      assert.equal(result.stopReason, "end_turn");
      assert.deepEqual(sources, ["cli", "desktop"]);
      assert.equal(events.filter((type) => type === "error").length, 0, "the first auth failure stays inside this turn");
      assert.equal(events.filter((type) => type === "done").length, 1);
      assert.ok(claudeTokenProblem(null), "the successful fallback does not forgive the CLI");
      assert.ok(claudeTokenProblem(CLAUDE_TOKEN), "nor the desk token");
    } finally {
      host.disposeAll();
      resetClaudeTokenRejection();
    }
  }
});

test("retry is capped at one and never repeats a turn after visible activity", async () => {
  for (const activity of [false, true]) {
    const { input } = desktopFixture();
    const sources: string[] = [];
    const errors: string[] = [];
    const host = new ClaudeSessionHost((spec) => {
      sources.push(spec.credential.source);
      return fakeClaudeAcp({ fail: "prompt", activity });
    }, (launch) => buildClaudeLaunchSpec({ ...launch, detect: input }));
    try {
      // Desk then CLI both fail. Desktop remains available for the next turn.
      await assert.rejects(host.prompt(promptFixture, (event) => { if (event.type === "error") errors.push(event.type); }), /OAuth session expired/);
      assert.deepEqual(sources, activity ? ["desk"] : ["desk", "cli"]);
      assert.equal(errors.length, 1);
      assert.ok(claudeTokenProblem(CLAUDE_TOKEN));
      if (!activity) assert.equal(fixtureLaunch(input).credential.source, "desktop");
    } finally {
      host.disposeAll();
      resetClaudeTokenRejection();
    }
  }
});

test("a successful turn clears only the credential that actually ran", async () => {
  const input = claudeFixture("darwin", true);
  let used = "";
  const host = new ClaudeSessionHost((spec) => {
    used = spec.credential.source;
    return fakeClaudeAcp({ onPrompt: () => markClaudeCredentialRejected("Concurrent refusal", spec.credential.fingerprint) });
  }, (launch) => buildClaudeLaunchSpec({ ...launch, detect: input }));
  try {
    markClaudeTokenRejected("Desk refused", CLAUDE_TOKEN);
    await host.prompt(promptFixture, () => undefined);
    assert.equal(used, "cli");
    assert.equal(claudeTokenProblem(null), null);
    assert.ok(claudeTokenProblem(CLAUDE_TOKEN));
    clearClaudeCredentialRejection("unrelated");
    assert.ok(claudeTokenProblem(CLAUDE_TOKEN));
  } finally {
    host.disposeAll();
    resetClaudeTokenRejection();
  }
});

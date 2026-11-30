import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readClaudeDesktopOauth, type ClaudeDesktopAuthInput } from "./claude-desktop-auth";
import { claudeCredentialProblem, claudeTokenFingerprint, claudeTokenProblem, storedClaudeToken } from "./claude-stored-token";
import { deskHelperEnv, extraDeskDirs, isInsideAsar, runningInElectron } from "./desk-path";
import { detectClaudeAccessDefaults } from "./vendor-access";
import type { BotAccessDefaults } from "../src/lib/types";

const PACKAGE_NAME = "@agentclientprotocol/claude-agent-acp";

export const CLAUDE_ACP_NOT_INSTALLED =
  "Claude ACP is not installed. Add @agentclientprotocol/claude-agent-acp or set CLAUDE_ACP_BIN to a real file.";

export const CLAUDE_CLI_NOT_INSTALLED =
  "Claude Code CLI not found. Install Claude Code, or set CLAUDE_CODE_EXECUTABLE to the claude binary.";

/** One line, for the vendor status row and the routing miss text. */
export const CLAUDE_CLI_NOT_ON_PATH = "Claude Code CLI not on the desk's PATH";
export const CLAUDE_ACP_NOT_ON_PATH = "Claude ACP not on the desk's PATH";

export type ClaudeLoginDetectInput = ClaudeDesktopAuthInput & {
  env?: NodeJS.Dict<string>;
  homedir?: string;
  platform?: NodeJS.Platform;
  existsSync?: (filePath: string) => boolean;
  listDir?: (dirPath: string) => string[];
  pathDirs?: string[];
  /** Where installers put binaries. Injected so tests never read this machine. */
  extraDirs?: string[];
  readFile?: (filePath: string) => string;
  moduleDirs?: string[];
  nodeBinary?: string;
  execPath?: string;
  electron?: boolean;
  /** Injectable so tests never depend on the machine's own keychain. */
  keychainHasLogin?: () => boolean;
  /** Workhorse's own Claude token. Injectable so tests never read the vault. */
  storedToken?: () => string | null;
  /** Why the current login was refused, if it was. Injectable; defaults to the desk's memory of the last refusal. */
  tokenProblem?: string | null;
};

export type ClaudeLoginDetectResult = {
  connected: boolean;
  /** ACP is installed but no usable login. A different problem from "not found". */
  needsAuth: boolean;
  /** The vendor refused the desk's login with this reason. Sign in again clears it. */
  authProblem?: string;
  /**
   * Connected says a login exists. Launchable says the desk can actually start
   * the vendor: the ACP server and the CLI it shells out to are both on disk
   * where this process can see them. Routing needs the second, not the first.
   */
  launchable: boolean;
  /** Why not, in one line. Empty when launchable. */
  launchBlocker?: string;
  binary: string | null;
  cliBinary: string | null;
  acpBinary: string | null;
  claudeHome: string;
  /** What the Claude app itself is set to. Read, never asked for. */
  accessDefaults?: BotAccessDefaults;
};

export type ClaudeAcpLaunch = {
  command: string;
  argv: string[];
  acpFile: string;
};

/**
 * Where installers put binaries. A desk launched from Finder or launchd
 * inherits PATH=/usr/bin:/bin:/usr/sbin:/sbin, so neither half of Claude —
 * the ACP server or the CLI it drives — is on it. One definition, so the two
 * lookups cannot drift apart again.
 */
function deskDirsFor(
  input: ClaudeLoginDetectInput,
  homedir: string,
  env: NodeJS.Dict<string>,
  platform: NodeJS.Platform,
): string[] {
  return input.extraDirs ?? extraDeskDirs(homedir, env, platform);
}

function listNames(dirPath: string, listDir?: (dirPath: string) => string[]): string[] {
  if (listDir) {
    try {
      return listDir(dirPath);
    } catch {
      return [];
    }
  }
  try {
    return fs.readdirSync(dirPath);
  } catch {
    return [];
  }
}

function lookOnPath(names: string[], pathDirs: string[], existsSync: (filePath: string) => boolean): string | null {
  for (const dir of pathDirs) {
    const cleaned = dir.replace(/^"+|"+$/g, "").trim();
    if (!cleaned) continue;
    for (const name of names) {
      const candidate = path.join(cleaned, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function isWindowsCmd(filePath: string): boolean {
  return /\.(cmd|bat)$/i.test(filePath);
}

function isJsEntry(filePath: string): boolean {
  return /\.(c?js|mjs)$/i.test(filePath);
}

function isElectronBinary(filePath: string): boolean {
  const name = path.basename(filePath).toLowerCase();
  return name === "electron" || name === "electron.exe";
}

function isNodeBinary(filePath: string): boolean {
  const name = path.basename(filePath).toLowerCase();
  return name === "node" || name === "node.exe";
}

function resolveNodeBinary(
  input: ClaudeLoginDetectInput,
  existsSync: (filePath: string) => boolean,
  pathDirs: string[],
  scriptPath?: string,
): string | null {
  const env = input.env ?? process.env;
  const execPath = input.execPath ?? process.execPath;
  const explicit = input.nodeBinary?.trim() || env.NODE_BINARY?.trim();
  if (explicit && existsSync(explicit)) return explicit;
  // A packaged script lives inside app.asar, which only Electron can read.
  // Prefer our own binary over any node on PATH, or the child dies with
  // MODULE_NOT_FOUND on a machine that happens to have node installed.
  if (scriptPath && isInsideAsar(scriptPath)) {
    const electron = input.electron ?? runningInElectron();
    if (electron && existsSync(execPath)) return execPath;
  }
  const names = (input.platform ?? process.platform) === "win32" ? ["node.exe", "node"] : ["node"];
  const onPath = lookOnPath(names, pathDirs, existsSync);
  if (onPath) return onPath;
  if (isNodeBinary(execPath) && existsSync(execPath)) return execPath;
  if (isElectronBinary(execPath) && existsSync(execPath)) return execPath;
  return null;
}

function readPackageBin(packageJson: string, readFile: (filePath: string) => string): string | null {
  try {
    const parsed = JSON.parse(readFile(packageJson)) as { bin?: unknown };
    const bin = parsed.bin;
    if (typeof bin === "string" && bin.trim()) return bin.trim();
    if (bin && typeof bin === "object") {
      const map = bin as Record<string, unknown>;
      const named = map["claude-agent-acp"];
      if (typeof named === "string" && named.trim()) return named.trim();
      const first = Object.values(map).find((value) => typeof value === "string" && value.trim());
      if (typeof first === "string") return first.trim();
    }
  } catch {
    return null;
  }
  return null;
}

function defaultModuleDirs(): string[] {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return [process.cwd(), path.resolve(here, ".."), path.resolve(here, "../..")];
}

function resolvePackageBinScript(input: ClaudeLoginDetectInput, existsSync: (filePath: string) => boolean): string | null {
  const readFile = input.readFile ?? ((filePath: string) => fs.readFileSync(filePath, "utf8"));
  const roots = input.moduleDirs ?? defaultModuleDirs();
  for (const root of roots) {
    const packageJson = path.join(root, "node_modules", ...PACKAGE_NAME.split("/"), "package.json");
    if (!existsSync(packageJson)) continue;
    const rel = readPackageBin(packageJson, readFile) ?? "dist/index.js";
    const script = path.resolve(path.dirname(packageJson), rel);
    if (existsSync(script)) return script;
  }
  return null;
}

function launchForFile(
  filePath: string,
  input: ClaudeLoginDetectInput,
  existsSync: (filePath: string) => boolean,
  pathDirs: string[],
): ClaudeAcpLaunch | null {
  if (!existsSync(filePath)) return null;
  if (isJsEntry(filePath)) {
    const node = resolveNodeBinary(input, existsSync, pathDirs, filePath);
    if (!node) return null;
    return { command: node, argv: [filePath], acpFile: filePath };
  }
  if (isWindowsCmd(filePath)) {
    const comspec = (input.env ?? process.env).ComSpec?.trim() || "C:\\Windows\\System32\\cmd.exe";
    if (!existsSync(comspec)) return null;
    return { command: comspec, argv: ["/d", "/s", "/c", `"${filePath}"`], acpFile: filePath };
  }
  return { command: filePath, argv: [], acpFile: filePath };
}

function resolveWindowsStoreClaude(
  localApp: string,
  existsSync: (filePath: string) => boolean,
  listDir?: (dirPath: string) => string[],
): string | null {
  const packages = path.join(localApp, "Packages");
  if (!existsSync(packages)) return null;
  const found: string[] = [];
  for (const name of listNames(packages, listDir)) {
    if (!/^Claude_/i.test(name)) continue;
    const codeRoot = path.join(packages, name, "LocalCache", "Roaming", "Claude", "claude-code");
    if (!existsSync(codeRoot)) continue;
    for (const ver of listNames(codeRoot, listDir)) {
      const exe = path.join(codeRoot, ver, "claude.exe");
      if (existsSync(exe)) found.push(exe);
    }
  }
  found.sort();
  return found.at(-1) ?? null;
}

/** Installed Claude Code CLI (inner harness). Pointed at via CLAUDE_CODE_EXECUTABLE. */
export function resolveClaudeCliBinary(input: ClaudeLoginDetectInput = {}): string | null {
  const env = input.env ?? process.env;
  const homedir = input.homedir ?? os.homedir();
  const platform = input.platform ?? process.platform;
  const existsSync = input.existsSync ?? ((filePath: string) => fs.existsSync(filePath));
  const pathDirs = input.pathDirs ?? (env.PATH ?? env.Path ?? "").split(path.delimiter);
  const override = env.CLAUDE_BIN?.trim() || env.CLAUDE_CODE_EXECUTABLE?.trim();
  if (override && existsSync(override)) return override;
  const exe = platform === "win32" ? "claude.exe" : "claude";
  const homeBin = path.join(homedir, ".claude", "bin", exe);
  if (existsSync(homeBin)) return homeBin;
  const onPath = lookOnPath(platform === "win32" ? ["claude.exe"] : ["claude"], pathDirs, existsSync);
  if (onPath) return onPath;
  // A desktop app launched from Finder gets /usr/bin:/bin:/usr/sbin:/sbin, so
  // the installer's own directory is not on PATH — the CLI is sitting in
  // ~/.local/bin and we would still report Claude as never installed.
  const installed = lookOnPath(
    platform === "win32" ? ["claude.exe", "claude.cmd", "claude"] : ["claude"],
    [path.join(homedir, ".claude", "local"), ...deskDirsFor(input, homedir, env, platform)],
    existsSync,
  );
  if (installed) return installed;
  if (platform === "win32") {
    const localApp = env.LOCALAPPDATA?.trim() || path.join(homedir, "AppData", "Local");
    const store = resolveWindowsStoreClaude(localApp, existsSync, input.listDir);
    if (store) return store;
    const cmd = lookOnPath(["claude.cmd", "claude"], pathDirs, existsSync);
    if (cmd) return cmd;
  }
  return null;
}

/** ACP stdio server: override, exe on disk, then node + package bin. Never a phantom name. */
export function resolveClaudeAcpLaunch(input: ClaudeLoginDetectInput = {}): ClaudeAcpLaunch | null {
  const env = input.env ?? process.env;
  const homedir = input.homedir ?? os.homedir();
  const platform = input.platform ?? process.platform;
  const existsSync = input.existsSync ?? ((filePath: string) => fs.existsSync(filePath));
  const pathDirs = input.pathDirs ?? (env.PATH ?? env.Path ?? "").split(path.delimiter);
  const override = env.CLAUDE_ACP_BIN?.trim();
  if (override) return launchForFile(override, input, existsSync, pathDirs);

  const exeNames = platform === "win32" ? ["claude-agent-acp.exe", "claude-acp.exe"] : ["claude-agent-acp", "claude-acp"];
  const onPath = lookOnPath(exeNames, pathDirs, existsSync);
  if (onPath) return launchForFile(onPath, input, existsSync, pathDirs);

  // The CLI lookup below has read these directories since a Finder-launched
  // desk reported Claude as never installed; the ACP server was left on the
  // bare PATH, so the same desk with claude-agent-acp under /opt/homebrew/bin
  // reported the server missing instead of the CLI. codex-login resolves both
  // halves this way.
  const onDesk = lookOnPath(exeNames, deskDirsFor(input, homedir, env, platform), existsSync);
  if (onDesk) return launchForFile(onDesk, input, existsSync, pathDirs);

  const script = resolvePackageBinScript(input, existsSync);
  if (script) return launchForFile(script, input, existsSync, pathDirs);
  return null;
}

function oauthLooksReal(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return ["accessToken", "refreshToken", "token"].some(
    (key) => typeof record[key] === "string" && record[key].trim().length > 8,
  );
}

/**
 * macOS keeps Claude Code credentials in the login keychain, so there is no
 * file to read and any ~/.claude/.credentials.json is a leftover. Ask whether
 * the item exists; never read the secret, which would need consent.
 */
export function macKeychainHasClaudeLogin(): boolean {
  try {
    execFileSync("security", ["find-generic-password", "-s", "Claude Code-credentials"], {
      stdio: ["ignore", "ignore", "ignore"],
      timeout: 3000,
      env: deskHelperEnv(),
    });
    return true;
  } catch {
    return false;
  }
}

export function macKeychainHasClaudeLoginAsync(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(
      "security",
      ["find-generic-password", "-s", "Claude Code-credentials"],
      { timeout: 3000, env: deskHelperEnv() },
      (error) => {
        resolve(!error);
      },
    );
  });
}

/** A credential past its expiry is not a login. Missing expiry means unknown, so allow it. */
export function oauthNotExpired(value: unknown, now: number): boolean {
  if (!value || typeof value !== "object") return false;
  const expiresAt = (value as { expiresAt?: unknown }).expiresAt;
  if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) return true;
  return expiresAt > now;
}

/** Only the CLI's own store counts here. Exported and Desktop tokens override it. */
export function hasClaudeCliLoginArtifact(input: ClaudeLoginDetectInput = {}, now = Date.now()): boolean {
  if (claudeTokenProblem(null)) return false;
  const env = input.env ?? process.env;
  const homedir = input.homedir ?? os.homedir();
  const platform = input.platform ?? process.platform;
  const existsSync = input.existsSync ?? fs.existsSync;
  const readFile = input.readFile ?? ((file: string) => fs.readFileSync(file, "utf8"));
  const keychainHasLogin = input.keychainHasLogin ?? macKeychainHasClaudeLogin;
  const claudeHome = env.CLAUDE_CONFIG_DIR?.trim() || env.CLAUDE_HOME?.trim() || path.join(homedir, ".claude");
  // Check the keychain before the file: on a Mac the file is often a stale
  // leftover from before the CLI moved its store, and reading it alone
  // reports a dead login for someone who is signed in.
  if (platform === "darwin" && keychainHasLogin()) return true;
  const credPath = path.join(claudeHome, ".credentials.json");
  if (existsSync(credPath)) {
    try {
      const raw = JSON.parse(readFile(credPath)) as { claudeAiOauth?: unknown };
      // An expired credential still looks real. Reporting it as a login is how
      // the desk claimed Claude was connected while every call returned 401.
      if (oauthLooksReal(raw.claudeAiOauth) && oauthNotExpired(raw.claudeAiOauth, now)) return true;
    } catch {
      /* ignore broken creds */
    }
  }
  return false;
}

export function hasClaudeLoginArtifact(
  claudeHome: string,
  homedir: string,
  existsSync: (filePath: string) => boolean,
  readFile: (filePath: string) => string,
  env: NodeJS.Dict<string>,
  platform: NodeJS.Platform = process.platform,
  now: number = Date.now(),
  keychainHasLogin: () => boolean = macKeychainHasClaudeLogin,
): boolean {
  return selectClaudeCredential({ homedir, env: { ...env, CLAUDE_CONFIG_DIR: claudeHome }, platform, existsSync, readFile, keychainHasLogin, storedToken: () => null }, now).source !== "none";
}

export type ClaudeCredential = {
  source: "desk" | "cli" | "environment" | "desktop" | "none";
  fingerprint: string;
  env: Record<string, string>;
};

/** Detection and launch walk the same chain and honor the same refusal records. */
export function selectClaudeCredential(input: ClaudeLoginDetectInput = {}, now = Date.now()): ClaudeCredential {
  const outer = input.env ?? process.env;
  const stored = (input.storedToken ?? storedClaudeToken)();
  const problem = input.tokenProblem === undefined ? claudeTokenProblem(stored) : input.tokenProblem;
  const credential = (source: ClaudeCredential["source"], token: string, name = "CLAUDE_CODE_OAUTH_TOKEN"): ClaudeCredential => ({
    source, fingerprint: claudeTokenFingerprint(token), env: { [name]: token },
  });
  if (stored && !problem) return credential("desk", stored);
  if (hasClaudeCliLoginArtifact(input, now)) return { source: "cli", fingerprint: claudeTokenFingerprint(null), env: {} };
  const ownOauth = outer.CLAUDE_CODE_OAUTH_TOKEN?.trim();
  const ownKey = outer.ANTHROPIC_API_KEY?.trim();
  if (ownOauth && !claudeTokenProblem(ownOauth)) return credential("environment", ownOauth);
  if (ownKey && !claudeTokenProblem(ownKey)) return credential("environment", ownKey, "ANTHROPIC_API_KEY");
  const desktop = readClaudeDesktopOauth(input);
  if (desktop && !claudeTokenProblem(desktop.accessToken)) return credential("desktop", desktop.accessToken);
  return { source: "none", fingerprint: "none", env: {} };
}

export function detectClaudeLogin(input: ClaudeLoginDetectInput = {}): ClaudeLoginDetectResult {
  const env = input.env ?? process.env;
  const homedir = input.homedir ?? os.homedir();
  const existsSync = input.existsSync ?? ((filePath: string) => fs.existsSync(filePath));
  const readFile = input.readFile ?? ((filePath: string) => fs.readFileSync(filePath, "utf8"));
  const pathDirs = input.pathDirs ?? (env.PATH ?? env.Path ?? "").split(path.delimiter);
  const platform = input.platform ?? process.platform;
  const claudeHome = (env.CLAUDE_CONFIG_DIR?.trim() || env.CLAUDE_HOME?.trim() || path.join(homedir, ".claude")).replace(
    /[\\/]+$/,
    "",
  );
  const launch = resolveClaudeAcpLaunch({ ...input, env, homedir, platform, existsSync, pathDirs });
  const acpBinary = launch?.acpFile ?? null;
  const cliBinary = resolveClaudeCliBinary({ ...input, env, homedir, platform, existsSync, pathDirs });
  // The desk's own token is a login. It used to be counted through the
  // environment, which is how it reached every other vendor's child; the vault
  // is where it lives now, and reading it here keeps sign-in on this desk
  // working without spreading the token to do it.
  const stored = (input.storedToken ?? storedClaudeToken)();
  const credential = selectClaudeCredential(input);
  const launchProblem = input.tokenProblem === undefined ? claudeTokenProblem(stored) : input.tokenProblem || null;
  const authProblem = launchProblem ?? claudeCredentialProblem("none");
  const loggedIn = credential.source !== "none";
  const connected = Boolean(acpBinary && loggedIn);
  // Same split as Codex: claude-launch.ts reads cliBinary as
  // CLAUDE_CODE_EXECUTABLE and throws CLAUDE_CLI_NOT_INSTALLED without it, so a
  // desk that found the ACP server and the login but not the CLI reported
  // Claude ready and then threw a second into the slice.
  const launchBlocker = !acpBinary ? CLAUDE_ACP_NOT_ON_PATH : !cliBinary ? CLAUDE_CLI_NOT_ON_PATH : undefined;
  const accessDefaults = detectClaudeAccessDefaults({ home: claudeHome, join: path.join, readFile, env });
  return {
    connected,
    needsAuth: Boolean(acpBinary) && !loggedIn,
    ...(authProblem ? { authProblem } : {}),
    launchable: !launchBlocker,
    ...(launchBlocker ? { launchBlocker } : {}),
    binary: acpBinary,
    cliBinary,
    acpBinary,
    claudeHome,
    ...(accessDefaults ? { accessDefaults } : {}),
  };
}

/** Non-blocking Claude login detection so macOS keychain checks never hold the main loop. */
export async function detectClaudeLoginAsync(input: ClaudeLoginDetectInput = {}): Promise<ClaudeLoginDetectResult> {
  const platform = input.platform ?? process.platform;
  if (input.keychainHasLogin || platform !== "darwin") return detectClaudeLogin(input);
  const stored = (input.storedToken ?? storedClaudeToken)();
  const problem = input.tokenProblem === undefined ? claudeTokenProblem(stored) : input.tokenProblem;
  const hasKeychain = stored && !problem ? false : await macKeychainHasClaudeLoginAsync();
  return detectClaudeLogin({ ...input, keychainHasLogin: () => hasKeychain });
}

export function isElectronAcpCommand(
  command: string,
  execPath: string = process.execPath,
  electron: boolean = runningInElectron(),
): boolean {
  if (isElectronBinary(command)) return true;
  // A packaged build renames the binary after the product, so compare paths.
  return electron && command === execPath;
}

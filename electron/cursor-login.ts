import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, spawnSync } from "node:child_process";
import { CURSOR_ACP_NOT_INSTALLED } from "../src/lib/cursor-lane";
import { deskToolEnv, extraDeskDirs } from "./desk-path";
import { detectCursorAccessDefaults } from "./vendor-access";
import type { BotAccessDefaults } from "../src/lib/types";

export { CURSOR_ACP_NOT_INSTALLED };

/** One line, for the vendor status row and the routing miss text. */
export const CURSOR_CLI_NOT_ON_PATH = "Cursor CLI not on the desk's PATH";

export type CursorLoginDetectInput = {
  /** Injected so a test never reads this machine's Cursor config. */
  readFile?: (filePath: string) => string;
  env?: NodeJS.Dict<string>;
  homedir?: string;
  platform?: NodeJS.Platform;
  existsSync?: (filePath: string) => boolean;
  readdir?: (dirPath: string) => string[];
  pathDirs?: string[];
  /** Where installers put binaries. Injected so tests never read this machine. */
  extraDirs?: string[];
  probeBinary?: (filePath: string, prefixArgs?: string[]) => boolean;
  probeAuth?: (filePath: string, prefixArgs?: string[]) => boolean | undefined;
};

export type CursorLoginDetectResult = {
  connected: boolean;
  /**
   * Connected says a login exists. Launchable says the desk can actually start
   * the vendor — the cursor-agent binary is on disk where this process can see
   * it. Routing needs the second, not the first.
   */
  launchable: boolean;
  /** Why not, in one line. Empty when launchable. */
  launchBlocker?: string;
  needsAuth: boolean;
  binary: string | null;
  prefixArgs: string[];
  cursorHome: string;
  /** What the Cursor app itself is set to. Read, never asked for. */
  accessDefaults?: BotAccessDefaults;
};

/** Official Windows CLI: %LOCALAPPDATA%\cursor-agent\versions\<date-hash>\ */
const WIN_VERSION_DIR = /^\d{4}\.\d{1,2}\.\d{1,2}(-\d{2}-\d{2}-\d{2})?-[a-f0-9]+$/i;

const AUTH_FILES = [
  "cli-config.json",
  "auth.json",
  "credentials.json",
  path.join("skills", ".auth.json"),
];

function pathMod(platform: NodeJS.Platform) {
  return platform === "win32" ? path.win32 : path.posix;
}

function lookOnPath(
  names: string[],
  pathDirs: string[],
  existsSync: (filePath: string) => boolean,
  join: (...parts: string[]) => string,
): string | null {
  for (const dir of pathDirs) {
    const cleaned = dir.replace(/^"+|"+$/g, "").trim();
    if (!cleaned) continue;
    for (const name of names) {
      const candidate = join(cleaned, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

/**
 * Both probes below start Cursor's own CLI, so they take the desk's PATH — the
 * Windows package is node plus a script and will not resolve without it — and
 * leave behind the desk's private names and any other vendor's login.
 */
export function cursorProbeEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return deskToolEnv(base);
}

/**
 * What each bare `agent` turned out to be. The answer does not change while the
 * desk runs, and the launch spec asks on every Cursor prompt, so a desk that
 * only had `agent` spent up to 3s of its main process on `--help` each time.
 */
const probedAgents = new Map<string, boolean>();

function execFileProbe(
  filePath: string,
  args: string[],
  timeout: number,
): Promise<{ stdout: string; stderr: string; error?: Error }> {
  return new Promise((resolve) => {
    execFile(
      filePath,
      args,
      { encoding: "utf8", timeout, windowsHide: true, env: cursorProbeEnv() },
      (error, stdout, stderr) => {
        resolve({
          stdout: typeof stdout === "string" ? stdout : "",
          stderr: typeof stderr === "string" ? stderr : "",
          ...(error ? { error } : {}),
        });
      },
    );
  });
}

function probeCursorBinary(filePath: string, prefixArgs: string[] = []): boolean {
  const key = [filePath, ...prefixArgs].join("\0");
  const known = probedAgents.get(key);
  if (known !== undefined) return known;
  const result = spawnSync(filePath, [...prefixArgs, "--help"], {
    encoding: "utf8",
    timeout: 3_000,
    windowsHide: true,
    env: cursorProbeEnv(),
  });
  const cursor = /Cursor Agent/i.test(`${result.stdout ?? ""}\n${result.stderr ?? ""}`);
  probedAgents.set(key, cursor);
  return cursor;
}

async function probeCursorBinaryAsync(filePath: string, prefixArgs: string[] = []): Promise<boolean> {
  const key = [filePath, ...prefixArgs].join("\0");
  const known = probedAgents.get(key);
  if (known !== undefined) return known;
  const result = await execFileProbe(filePath, [...prefixArgs, "--help"], 3_000);
  const cursor = /Cursor Agent/i.test(`${result.stdout}\n${result.stderr}`);
  probedAgents.set(key, cursor);
  return cursor;
}

export function cursorAboutLoggedIn(output: string): boolean | undefined {
  if (/User Email\s+Not logged in/i.test(output)) return false;
  if (/User Email[^\n]*\S+@\S+/i.test(output)) return true;
  return undefined;
}

function probeCursorAuth(filePath: string, prefixArgs: string[] = []): boolean | undefined {
  const result = spawnSync(filePath, [...prefixArgs, "about"], {
    encoding: "utf8",
    timeout: 8_000,
    windowsHide: true,
    env: cursorProbeEnv(),
  });
  if (result.error) return undefined;
  return cursorAboutLoggedIn(`${result.stdout ?? ""}\n${result.stderr ?? ""}`);
}

async function probeCursorAuthAsync(filePath: string, prefixArgs: string[] = []): Promise<boolean | undefined> {
  const result = await execFileProbe(filePath, [...prefixArgs, "about"], 8_000);
  if (result.error) return undefined;
  return cursorAboutLoggedIn(`${result.stdout}\n${result.stderr}`);
}

function winVersionRank(name: string): number {
  const datePart = name.split("-")[0] ?? "";
  const [year, month, day] = datePart.split(".");
  if (!year || !month || !day) return 0;
  return Number(`${year}${month.padStart(2, "0")}${day.padStart(2, "0")}`) || 0;
}

export function resolveCursorWindowsPackage(input: CursorLoginDetectInput = {}): { command: string; script: string } | null {
  const env = input.env ?? process.env;
  const platform = input.platform ?? process.platform;
  if (platform !== "win32") return null;
  const join = pathMod(platform).join;
  const existsSync = input.existsSync ?? ((filePath: string) => fs.existsSync(filePath));
  const readdir = input.readdir ?? ((dirPath: string) => fs.readdirSync(dirPath));
  const localAppData = env.LOCALAPPDATA?.trim();
  if (!localAppData) return null;
  const versionsDir = join(localAppData, "cursor-agent", "versions");
  let names: string[] = [];
  try {
    names = readdir(versionsDir);
  } catch {
    return null;
  }
  const latest = names
    .filter((name) => WIN_VERSION_DIR.test(name))
    .sort((a, b) => winVersionRank(b) - winVersionRank(a))[0];
  if (!latest) return null;
  const command = join(versionsDir, latest, "node.exe");
  const script = join(versionsDir, latest, "index.js");
  if (!existsSync(command) || !existsSync(script)) return null;
  return { command, script };
}

export function isCursorAppCommand(command: string): boolean {
  const name = path.basename(command).toLowerCase();
  return name === "cursor" || name === "cursor.exe" || name === "cursor.app" || /cursor\.app/i.test(command);
}

export function isGrokCommand(command: string): boolean {
  const name = path.basename(command).toLowerCase();
  return name === "grok" || name === "grok.exe";
}

function cursorBinaryCandidates(input: CursorLoginDetectInput = {}) {
  const env = input.env ?? process.env;
  const platform = input.platform ?? process.platform;
  const join = pathMod(platform).join;
  const existsSync = input.existsSync ?? ((filePath: string) => fs.existsSync(filePath));
  const homedir = input.homedir ?? os.homedir();
  const pathDirs = input.pathDirs ?? (env.PATH ?? "").split(platform === "win32" ? ";" : ":");
  const exe = platform === "win32" ? ".exe" : "";

  const override = env.CURSOR_ACP_BIN?.trim();
  if (override) return { direct: existsSync(override) ? override : null, ambiguousOnPath: null, homeCursorAgent: null, homeBin: null, fallback: null };

  const cursorAgent = `cursor-agent${exe}`;
  const ambiguousAgent = `agent${exe}`;
  const onPath = lookOnPath([cursorAgent], pathDirs, existsSync, join);
  if (onPath) return { direct: onPath, ambiguousOnPath: null, homeCursorAgent: null, homeBin: null, fallback: null };

  const ambiguousOnPath = lookOnPath([ambiguousAgent], pathDirs, existsSync, join);
  const homeCursorAgent = join(homedir, ".local", "bin", cursorAgent);
  const homeBin = join(homedir, ".local", "bin", ambiguousAgent);
  const onDesk = lookOnPath(
    [cursorAgent],
    input.extraDirs ?? extraDeskDirs(homedir, env, platform),
    existsSync,
    join,
  );
  const winPack = resolveCursorWindowsPackage({ ...input, env, platform, existsSync });
  const supportAgent = join(
    homedir,
    "Library",
    "Application Support",
    "Cursor",
    "User",
    "globalStorage",
    "anysphere.cursor-agent-worker",
    "agent-cli",
    ".local",
    "bin",
    "cursor-agent",
  );
  const fallback =
    onDesk ||
    winPack?.command ||
    (existsSync(supportAgent) ? supportAgent : null);

  return {
    direct: null,
    ambiguousOnPath,
    homeCursorAgent: existsSync(homeCursorAgent) ? homeCursorAgent : null,
    homeBin: existsSync(homeBin) ? homeBin : null,
    fallback,
  };
}

export function resolveCursorBinary(input: CursorLoginDetectInput = {}): string | null {
  const step = cursorBinaryCandidates(input);
  if (step.direct !== null) return step.direct;
  const probeBinary = input.probeBinary ?? probeCursorBinary;
  if (step.ambiguousOnPath && probeBinary(step.ambiguousOnPath)) return step.ambiguousOnPath;
  if (step.homeCursorAgent) return step.homeCursorAgent;
  if (step.homeBin && probeBinary(step.homeBin)) return step.homeBin;
  return step.fallback;
}

export async function resolveCursorBinaryAsync(input: CursorLoginDetectInput = {}): Promise<string | null> {
  const step = cursorBinaryCandidates(input);
  if (step.direct !== null) return step.direct;
  const probeBinary = input.probeBinary ?? probeCursorBinaryAsync;
  if (step.ambiguousOnPath && (await probeBinary(step.ambiguousOnPath))) return step.ambiguousOnPath;
  if (step.homeCursorAgent) return step.homeCursorAgent;
  if (step.homeBin && (await probeBinary(step.homeBin))) return step.homeBin;
  return step.fallback;
}

export function hasCursorLoginArtifact(
  cursorHome: string,
  existsSync: (filePath: string) => boolean,
  env: NodeJS.Dict<string>,
  join: (...parts: string[]) => string,
): boolean {
  if (env.CURSOR_API_KEY?.trim() || env.CURSOR_AUTH_TOKEN?.trim()) return true;
  for (const name of AUTH_FILES) {
    if (existsSync(join(cursorHome, name))) return true;
  }
  if (existsSync(join(cursorHome, "sdk", "auth.json"))) return true;
  return false;
}

export function resolveCursorPrefixArgs(
  input: CursorLoginDetectInput = {},
  binary: string | null = resolveCursorBinary(input),
): string[] {
  const winPack = resolveCursorWindowsPackage(input);
  if (binary && winPack && binary === winPack.command) return [winPack.script];
  return [];
}

function finalizeCursorDetect(
  input: CursorLoginDetectInput,
  ctx: { env: NodeJS.Dict<string>; join: (...parts: string[]) => string; existsSync: (filePath: string) => boolean; cursorHome: string },
  binary: string | null,
  prefixArgs: string[],
  envAuth: boolean,
  authProbe: boolean | undefined,
): CursorLoginDetectResult {
  if (!binary || isCursorAppCommand(binary) || isGrokCommand(binary)) {
    return {
      connected: false,
      launchable: false,
      launchBlocker: CURSOR_CLI_NOT_ON_PATH,
      needsAuth: false,
      binary: null,
      prefixArgs: [],
      cursorHome: ctx.cursorHome,
    };
  }
  const loggedIn =
    envAuth || authProbe === true || (authProbe === undefined && hasCursorLoginArtifact(ctx.cursorHome, ctx.existsSync, ctx.env, ctx.join));
  const readFile = input.readFile ?? ((filePath: string) => fs.readFileSync(filePath, "utf8"));
  const accessDefaults = detectCursorAccessDefaults({ home: ctx.cursorHome, join: ctx.join, readFile, env: ctx.env });
  return {
    connected: loggedIn,
    // The binary resolved and passed the app/grok rejection above, so a launch
    // has a command to spawn. Whether the login behind it is good is `connected`.
    launchable: true,
    needsAuth: !loggedIn,
    binary,
    prefixArgs,
    cursorHome: ctx.cursorHome,
    ...(accessDefaults ? { accessDefaults } : {}),
  };
}

export function detectCursorLogin(input: CursorLoginDetectInput = {}): CursorLoginDetectResult {
  const env = input.env ?? process.env;
  const platform = input.platform ?? process.platform;
  const join = pathMod(platform).join;
  const existsSync = input.existsSync ?? ((filePath: string) => fs.existsSync(filePath));
  const homedir = input.homedir ?? os.homedir();
  const cursorHome = (env.CURSOR_HOME?.trim() || join(homedir, ".cursor")).replace(/[\\/]+$/, "");
  const resolved = { ...input, env, homedir, platform, existsSync };
  const binary = resolveCursorBinary(resolved);
  const prefixArgs = resolveCursorPrefixArgs(resolved, binary);
  const envAuth = Boolean(env.CURSOR_API_KEY?.trim() || env.CURSOR_AUTH_TOKEN?.trim());
  const authProbe =
    !binary || isCursorAppCommand(binary) || isGrokCommand(binary) || envAuth
      ? envAuth
      : (input.probeAuth ?? ((file) => probeCursorAuth(file, prefixArgs)))(binary);
  return finalizeCursorDetect(input, { env, join, existsSync, cursorHome }, binary, prefixArgs, envAuth, authProbe);
}

/** Non-blocking Cursor login check for main-process IPC so subprocess probes do not stall frames. */
export async function detectCursorLoginAsync(input: CursorLoginDetectInput = {}): Promise<CursorLoginDetectResult> {
  const env = input.env ?? process.env;
  const platform = input.platform ?? process.platform;
  const join = pathMod(platform).join;
  const existsSync = input.existsSync ?? ((filePath: string) => fs.existsSync(filePath));
  const homedir = input.homedir ?? os.homedir();
  const cursorHome = (env.CURSOR_HOME?.trim() || join(homedir, ".cursor")).replace(/[\\/]+$/, "");
  const resolved = { ...input, env, homedir, platform, existsSync };
  const binary = await resolveCursorBinaryAsync(resolved);
  const prefixArgs = resolveCursorPrefixArgs(resolved, binary);
  const envAuth = Boolean(env.CURSOR_API_KEY?.trim() || env.CURSOR_AUTH_TOKEN?.trim());
  const authProbe =
    !binary || isCursorAppCommand(binary) || isGrokCommand(binary) || envAuth
      ? envAuth
      : input.probeAuth
        ? input.probeAuth(binary, prefixArgs)
        : await probeCursorAuthAsync(binary, prefixArgs);
  return finalizeCursorDetect(input, { env, join, existsSync, cursorHome }, binary, prefixArgs, envAuth, authProbe);
}

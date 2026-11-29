#!/usr/bin/env tsx
// Try desk: pack this tree as a development app and open it beside production.
//
//   npm run try:dry
//   npm run try
//
// Never writes /Applications/Go7 Workhorse.app. That path is ship only.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  WORKHORSE_APP_NAME,
  WORKHORSE_DEV_APP_ID,
  WORKHORSE_DEV_APP_NAME,
  WORKHORSE_DEV_USER_DATA_DIR,
  tryInstallWouldReplaceProduction,
  workhorseInstallTarget,
  type WorkhorseBuildChannel,
} from "../src/lib/app-identity";
import {
  devCodesignArgs,
  parseCodesignIdentities,
  selectDevMacSignIdentity,
  type CodesignIdentity,
} from "../src/lib/dev-sign";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHANNEL: WorkhorseBuildChannel = "development";

function say(line: string) {
  process.stdout.write(`${line}\n`);
}

function die(line: string): never {
  process.stderr.write(`error: ${line}\n`);
  process.exit(1);
}

function defaultApplicationsDir(): string {
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA?.trim();
    return local
      ? path.join(local, "Programs")
      : path.join(os.homedir(), "AppData", "Local", "Programs");
  }
  return "/Applications";
}

function parseArgs(argv: string[]) {
  const args = { dry: false, help: false, skipPack: false, applicationsDir: defaultApplicationsDir() };
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i] ?? "";
    if (item === "--dry") args.dry = true;
    else if (item === "--help" || item === "-h") args.help = true;
    else if (item === "--skip-pack") args.skipPack = true;
    else if (item === "--applications-dir") {
      const next = argv[i + 1];
      if (!next) die("--applications-dir needs a folder");
      args.applicationsDir = next;
      i += 1;
    } else die(`Unknown flag ${item}. Try --help.`);
  }
  return args;
}

function discoverMacCodesignIdentities(): CodesignIdentity[] {
  if (process.platform !== "darwin") return [];
  const res = spawnSync("/usr/bin/security", ["find-identity", "-v", "-p", "codesigning"], {
    encoding: "utf8",
    timeout: 5000,
  });
  return res.status === 0 ? parseCodesignIdentities(res.stdout ?? "") : [];
}

function planLines(applicationsDir: string): string[] {
  const target = workhorseInstallTarget({ channel: CHANNEL, applicationsDir });
  const lines = [
    `try desk → ${target.dest}`,
    `channel ${target.channel}`,
    `userData ${target.userDataDirectory}`,
    `does not replace ${target.productionApp}`,
  ];
  if (process.platform === "darwin") {
    lines.push(`sign ${selectDevMacSignIdentity(discoverMacCodesignIdentities(), process.env).label}`);
  }
  return lines;
}

function builtAppPath(arch: "arm64" | "x64"): string | null {
  const names = [`${WORKHORSE_APP_NAME}.app`, "Go7 Workhorse Dev.app"];
  // Only this Mac's own architecture: electron-builder writes an arm64 pack
  // to mac-arm64 and an x64 one to mac. Looking in mac-arm64 first made an
  // Intel Mac with a leftover pack:mac tree install that stale arm64 app.
  const dirs = arch === "arm64" ? ["mac-arm64"] : ["mac", "mac-x64"];
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(ROOT, "release", dir, name);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function builtWinDir(): string | null {
  const unpacked = path.join(ROOT, "release", "win-unpacked");
  const exe = path.join(unpacked, `${WORKHORSE_APP_NAME}.exe`);
  return fs.existsSync(exe) ? unpacked : null;
}

function macArch(): "arm64" | "x64" {
  const machine = os.machine();
  if (machine === "arm64") return "arm64";
  if (machine === "x86_64" || machine === "x64") return "x64";
  die(`Unknown Mac architecture ${machine}.`);
}

function developmentPackEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.WORKHORSE_RELEASE_BUILD;
  delete env.CSC_LINK;
  delete env.CSC_KEY_PASSWORD;
  delete env.CSC_NAME;
  env.CSC_IDENTITY_AUTO_DISCOVERY = "false";
  return env;
}

function installBackgroundChromium(env: NodeJS.ProcessEnv) {
  const dest = path.join(ROOT, "build", "ms-playwright");
  fs.mkdirSync(dest, { recursive: true });
  say("Installing the desk-owned Chromium for the background browser...");
  const install = spawnSync("npx", ["playwright", "install", "chromium"], {
    cwd: ROOT,
    env: { ...env, PLAYWRIGHT_BROWSERS_PATH: dest },
    stdio: "inherit",
    timeout: 300_000,
  });
  if (install.status !== 0) die("playwright chromium install failed.");
}

function packCurrentArch() {
  const arch = macArch();
  say(`Packing a development ${arch} dir (unsigned, this tree)...`);
  const env = developmentPackEnv();
  installBackgroundChromium(env);
  const build = spawnSync("npm", ["run", "build"], { cwd: ROOT, env, stdio: "inherit" });
  if (build.status !== 0) die("npm run build failed.");
  const pack = spawnSync(
    "npx",
    ["electron-builder", "--mac", "--dir", `--${arch}`, "--publish", "never"],
    { cwd: ROOT, env, stdio: "inherit" },
  );
  if (pack.status !== 0) die("electron-builder failed.");
}

function packWindowsDir() {
  say("Packing a development Windows dir (this tree)...");
  const env = developmentPackEnv();
  const build = spawnSync("npm", ["run", "build"], { cwd: ROOT, env, stdio: "inherit", shell: true });
  if (build.status !== 0) die("npm run build failed.");
  const pack = spawnSync("npx", ["electron-builder", "--win", "--dir", "--publish", "never"], {
    cwd: ROOT,
    env,
    stdio: "inherit",
    shell: true,
  });
  if (pack.status !== 0) die("electron-builder failed.");
}

function quitDevApp() {
  spawnSync("osascript", ["-e", `tell application id "${WORKHORSE_DEV_APP_ID}" to quit`], { stdio: "ignore" });
}

function stampDevBundle(dest: string) {
  const plist = path.join(dest, "Contents", "Info.plist");
  // Electron derives helper app names from CFBundleName. Keep that internal
  // value stable; the display name and bundle id are the public identity.
  const fields = [
    ["CFBundleIdentifier", WORKHORSE_DEV_APP_ID],
    ["CFBundleDisplayName", WORKHORSE_DEV_APP_NAME],
  ];
  for (const [key, value] of fields) {
    const changed = spawnSync("/usr/bin/plutil", ["-replace", key, "-string", value, plist], { stdio: "inherit" });
    if (changed.status !== 0) die(`Could not stamp ${key} on the development app.`);
  }
  const choice = selectDevMacSignIdentity(discoverMacCodesignIdentities(), process.env);
  const entitlements = path.join(ROOT, "build", "entitlements.mac.plist");
  const hasEntitlements = fs.existsSync(entitlements);
  const signBundle = (targetChoice: { identity: string; stable: boolean }) => {
    if (targetChoice.stable) {
      const helper = path.join(dest, "Contents", "Resources", "mac-dictation");
      if (fs.existsSync(helper)) {
        const helperSigned = spawnSync(
          "/usr/bin/codesign",
          devCodesignArgs(helper, targetChoice, hasEntitlements ? entitlements : undefined),
          { stdio: "inherit" },
        );
        if (helperSigned.status !== 0) return false;
      }
    }
    const appSigned = spawnSync(
      "/usr/bin/codesign",
      devCodesignArgs(dest, targetChoice, targetChoice.stable && hasEntitlements ? entitlements : undefined),
      { stdio: "inherit" },
    );
    return appSigned.status === 0;
  };

  say(`Signing development app (${choice.label})...`);
  if (!signBundle(choice)) {
    if (choice.stable && !choice.explicit) {
      process.stderr.write(`warning: stable dev sign (${choice.label}) failed; falling back to ad-hoc.\n`);
      if (signBundle({ identity: "-", stable: false })) return;
    }
    die("Could not sign the development app.");
  }
}

function quitWinDevApp(dest: string) {
  const exe = path.join(dest, `${WORKHORSE_APP_NAME}.exe`);
  const escaped = exe.replace(/'/g, "''");
  spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq '${escaped}' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
    ],
    { windowsHide: true, stdio: "ignore" },
  );
}

function installWinDevApp(src: string, dest: string) {
  if (tryInstallWouldReplaceProduction(dest, path.dirname(dest))) {
    die(`Refusing to install over ${dest}. That path is ship only.`);
  }
  say("Quitting Go7 Workhorse Dev if it is open...");
  quitWinDevApp(dest);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
  const marker = path.join(dest, "resources", "workhorse-build.json");
  fs.mkdirSync(path.dirname(marker), { recursive: true });
  fs.writeFileSync(marker, `${JSON.stringify({ channel: "development" })}\n`);
}

function openWinDevApp(dest: string) {
  const exe = path.join(dest, `${WORKHORSE_APP_NAME}.exe`);
  if (!fs.existsSync(exe)) die(`No ${WORKHORSE_APP_NAME}.exe in ${dest}.`);
  const roaming = process.env.APPDATA?.trim() || path.join(os.homedir(), "AppData", "Roaming");
  const userData = path.join(roaming, WORKHORSE_DEV_USER_DATA_DIR);
  fs.mkdirSync(userData, { recursive: true });
  const q = (value: string) => value.replace(/'/g, "''");
  // Put the desk path in env, not argv. A launch flag with a spaced Dev path
  // is split at the first space on Windows, and Electron then loads empty %APPDATA%\Go7.
  const launched = spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      [
        `$env:WORKHORSE_USER_DATA_PATH = '${q(userData)}'`,
        `$env:WORKHORSE_VOLATILE_CREDENTIALS = '1'`,
        `Start-Process -FilePath '${q(exe)}' -WorkingDirectory '${q(dest)}'`,
      ].join("; "),
    ],
    { windowsHide: true, encoding: "utf8" },
  );
  if (launched.status !== 0) die(`Could not open Dev desk: ${launched.stderr || launched.stdout || "Start-Process failed"}`);
}

function installDevApp(src: string, dest: string) {
  if (tryInstallWouldReplaceProduction(dest, path.dirname(dest))) {
    die(`Refusing to install over ${dest}. That path is ship only.`);
  }
  say(`Quitting Go7 Workhorse Dev if it is open...`);
  quitDevApp();
  fs.rmSync(dest, { recursive: true, force: true });
  const copied = spawnSync("/usr/bin/ditto", [src, dest], { stdio: "inherit" });
  if (copied.status !== 0) die("Could not copy the development app.");
  stampDevBundle(dest);
  try {
    spawnSync("xattr", ["-dr", "com.apple.quarantine", dest], { stdio: "ignore" });
  } catch {
    /* unsigned local pack */
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const target = workhorseInstallTarget({ channel: CHANNEL, applicationsDir: args.applicationsDir });
  if (tryInstallWouldReplaceProduction(target.dest, args.applicationsDir)) {
    die(`Development dest resolved to ${target.productionApp}. That is ship only.`);
  }
  if (args.help) {
    say("Usage: npm run try    # pack this tree and open the Dev app");
    say("       npm run try:dry");
    say("       tsx scripts/try-desk.ts --skip-pack");
    say("");
    for (const line of planLines(args.applicationsDir)) say(line);
    return;
  }
  if (args.dry) {
    for (const line of planLines(args.applicationsDir)) say(line);
    return;
  }
  if (process.platform === "win32") {
    if (!args.skipPack) packWindowsDir();
    const built = builtWinDir();
    if (!built) die("No packed win-unpacked desk under release/. Run without --skip-pack.");
    installWinDevApp(built, target.dest);
    say(`Opening ${target.dest}`);
    openWinDevApp(target.dest);
    return;
  }
  if (process.platform !== "darwin") {
    die("try-desk packs a Mac or Windows desk. Use --dry to print the dest on this machine.");
  }
  if (!args.skipPack) packCurrentArch();
  const built = builtAppPath(macArch());
  if (!built) die(`No packed ${macArch()} Go7 Workhorse.app under release/. Run without --skip-pack.`);
  installDevApp(built, target.dest);
  say(`Opening ${target.dest}`);
  const opened = spawnSync("open", ["-na", target.dest], { stdio: "inherit" });
  if (opened.status !== 0) die("open failed.");
}

main();

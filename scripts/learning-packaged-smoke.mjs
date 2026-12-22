#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const productName = packageJson.build?.productName ?? packageJson.productName ?? "Go7 Workhorse";
function appExecutableNames(targetPlatform, appName) {
  return Array.from(
    new Set(
      [
        packageJson.build?.executableName,
        targetPlatform === "mac" ? packageJson.build?.mac?.executableName : packageJson.build?.win?.executableName,
        appName?.endsWith(".app") ? path.basename(appName, ".app") : null,
        productName,
        "Workhorse",
      ].filter(Boolean),
    ),
  );
}
const platform = process.argv.includes("--platform")
  ? process.argv[process.argv.indexOf("--platform") + 1]
  : process.platform === "win32"
    ? "win"
    : process.platform === "darwin"
      ? "mac"
      : process.platform;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function countFiles(dir) {
  let count = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    count += 1;
    if (entry.isDirectory()) count += countFiles(full);
  }
  return count;
}

// Test the packed binary that this runner can actually execute. Both Mac
// architectures are packaged, but Intel runners cannot launch arm64 apps.
export function nativeMacArtifactDir(release, arch, exists = fs.existsSync) {
  const dirs = arch === "arm64" ? ["mac-arm64"] : arch === "x64" ? ["mac", "mac-x64"] : [];
  return dirs.map((name) => path.join(release, name)).find(exists) ?? null;
}

function locatePackedApp() {
  const release = path.join(root, "release");
  if (platform === "mac") {
    const macDir = nativeMacArtifactDir(release, process.arch);
    if (!macDir) return null;
    const app = fs.readdirSync(macDir).find((name) => name.endsWith(".app"));
    if (!app) return null;
    const appPath = path.join(macDir, app);
    const macOsDir = path.join(appPath, "Contents", "MacOS");
    const names = appExecutableNames("mac", app);
    const binaryName = names.find((name) => fs.existsSync(path.join(macOsDir, name)));
    const binary = path.join(macOsDir, binaryName ?? names[0]);
    return { artifactDir: macDir, binary, appPath };
  }
  if (platform === "win") {
    const winDir = ["win-unpacked", "win-arm64-unpacked"].map((name) => path.join(release, name)).find((dir) => fs.existsSync(dir));
    if (!winDir) return null;
    const exeNames = appExecutableNames("win").map((name) => `${name}.exe`);
    const exeName = exeNames.find((name) => fs.existsSync(path.join(winDir, name)));
    const exe = path.join(winDir, exeName ?? exeNames[0]);
    return { artifactDir: winDir, binary: exe, appPath: exe };
  }
  return null;
}

function runSmoke() {
  const packed = locatePackedApp();
  if (!packed) fail(`No packaged ${platform} artifact under release/. Run pack:win or pack:mac first.`);
  const files = countFiles(packed.artifactDir);
  if (files < 20) fail(`Packaged artifact looks hollow (${files} entries) at ${packed.artifactDir}`);
  if (!fs.existsSync(packed.binary)) fail(`Missing packaged binary ${packed.binary}`);
  // The skills that ship with the desk are copied from Resources on first run.
  // Nothing failed when they were missing: the desk just seeded none.
  const resources = platform === "mac" ? path.join(packed.appPath, "Contents", "Resources") : path.join(packed.artifactDir, "resources");
  for (const name of ["desk", "setup"]) {
    const skill = path.join(resources, "skills", name, "SKILL.md");
    if (!fs.existsSync(skill)) fail(`Missing shipped skill ${skill}`);
  }

  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "workhorse-learning-smoke-"));
  const smokeEnv = { ...process.env };
  delete smokeEnv.WORKHORSE_VOLATILE_CREDENTIALS;
  const result = spawnSync(packed.binary, ["--workhorse-learning-smoke", `--workhorse-user-data=${userData}`], {
    encoding: "utf8",
    timeout: 60_000,
    env: smokeEnv,
  });
  const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  const jsonLine = output
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .reverse()
    .find((line) => line.startsWith("{") && line.includes("probe"));
  if (!jsonLine) fail(`Packaged smoke produced no JSON report.\n${output}\nexit=${result.status}`);
  const report = JSON.parse(jsonLine);
  const required = ["ok", "inserted", "survivedRestart", "compiled", "retrieved", "exported", "purged"];
  for (const key of required) {
    if (!report[key]) fail(`Packaged smoke failed ${key}: ${jsonLine}`);
  }
  if (report.createdWorkhorseChat !== false || report.leftoverVendorThread !== false) {
    fail("Packaged smoke created chat pollution");
  }
  console.log(
    JSON.stringify(
      {
        ok: true,
        platform,
        artifactDir: packed.artifactDir,
        files,
        binary: packed.binary,
        report,
      },
      null,
      2,
    ),
  );
}

if (
  process.argv[1] &&
  fs.existsSync(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
) runSmoke();

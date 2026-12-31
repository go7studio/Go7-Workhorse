const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const BUILD_MARKER_FILE = "workhorse-build.json";

/** Ad-hoc only when no release identity will stamp the same Team ID again. */
function shouldAdHocSign(env = process.env) {
  if (env.CSC_IDENTITY_AUTO_DISCOVERY === "false") return true;
  if (String(env.CSC_LINK ?? "").trim() || String(env.CSC_NAME ?? "").trim()) return false;
  return true;
}

function requiresStableIdentity(env = process.env) {
  return String(env.WORKHORSE_RELEASE_BUILD ?? "").trim() === "1";
}

function assertStableReleaseIdentity(env = process.env) {
  if (requiresStableIdentity(env) && shouldAdHocSign(env)) {
    throw new Error(
      "macOS release builds require CSC_LINK or CSC_NAME so Keychain approval survives app updates.",
    );
  }
  // electron-builder picks the certificate type itself and rejects a CSC_NAME
  // that carries one: "Please remove prefix ... from the specified name". This
  // gate used to demand that prefix, so a signed release could never be built.
  // What the identity really is now gets checked against the signature the
  // build produced, in after-sign.cjs — the outcome, not an env string.
  const certificateName = String(env.CSC_NAME ?? "").trim();
  const typePrefix = certificateName.match(
    /^(Developer ID Application|Developer ID Installer|Apple Distribution|Apple Development|Mac Developer|3rd Party Mac Developer [A-Za-z]+):/,
  );
  if (requiresStableIdentity(env) && typePrefix) {
    throw new Error(
      `Remove "${typePrefix[1]}:" from CSC_NAME. electron-builder chooses the certificate type and rejects a name that names one; leave the common name only, such as "Example Studio LLC (TEAM123456)".`,
    );
  }
  const hasAppleIdCredentials = [env.APPLE_ID, env.APPLE_APP_SPECIFIC_PASSWORD, env.APPLE_TEAM_ID]
    .every((value) => String(value ?? "").trim());
  const hasApiCredentials = [env.APPLE_API_KEY, env.APPLE_API_KEY_ID, env.APPLE_API_ISSUER]
    .every((value) => String(value ?? "").trim());
  if (requiresStableIdentity(env) && !hasAppleIdCredentials && !hasApiCredentials) {
    throw new Error("macOS release builds require Apple notarization credentials.");
  }
}

function writeBuildMarker(appPath, env = process.env) {
  const marker = {
    channel: requiresStableIdentity(env) ? "release" : "development",
  };
  const markerPath = path.join(appPath, "Contents", "Resources", BUILD_MARKER_FILE);
  fs.mkdirSync(path.dirname(markerPath), { recursive: true });
  fs.writeFileSync(markerPath, `${JSON.stringify(marker)}\n`, { mode: 0o644 });
  return marker;
}

function writeWinBuildMarker(appOutDir, env = process.env) {
  const marker = {
    channel: requiresStableIdentity(env) ? "release" : "development",
  };
  const markerPath = path.join(appOutDir, "resources", BUILD_MARKER_FILE);
  fs.mkdirSync(path.dirname(markerPath), { recursive: true });
  fs.writeFileSync(markerPath, `${JSON.stringify(marker)}\n`, { mode: 0o644 });
  return marker;
}

function bundledBrowserSource(platform) {
  const source = path.join(__dirname, "..", "build", "ms-playwright");
  if (!fs.existsSync(source)) return null;
  const entries = fs.readdirSync(source);
  if (platform === "darwin") {
    return entries.some((name) => name.startsWith("chromium")) ? source : null;
  }
  if (platform === "win32") {
    const windowsBinary = entries.some((name) =>
      fs.existsSync(path.join(source, name, "chrome-win64", "chrome.exe")),
    );
    return windowsBinary ? source : null;
  }
  return null;
}

function copyBundledBrowsers(destDir, platform) {
  const source = bundledBrowserSource(platform);
  if (!source) return;
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.cpSync(source, destDir, { recursive: true });
}

async function afterPack(context) {
  if (context.electronPlatformName !== "darwin") {
    if (context.electronPlatformName === "win32") {
      copyBundledBrowsers(path.join(context.appOutDir, "resources", "ms-playwright"), "win32");
      const helper = path.join(context.appOutDir, "resources", "windows-dictation.exe");
      const built = path.join(__dirname, "..", "build", "windows-dictation.exe");
      // extraResources warns and skips a missing from-path instead of failing.
      if (!fs.existsSync(helper) && fs.existsSync(built)) {
        fs.mkdirSync(path.dirname(helper), { recursive: true });
        fs.copyFileSync(built, helper);
      }
      if (!fs.existsSync(helper)) {
        throw new Error(
          "The Windows dictation helper is missing from the packed app. Build build/windows-dictation.exe before packaging.",
        );
      }
      const sampler = path.join(context.appOutDir, "resources", "windows-process-sample.exe");
      if (!fs.existsSync(sampler) || fs.statSync(sampler).size < 1024) {
        throw new Error("The packed Windows process sampler is missing or incomplete.");
      }
      writeWinBuildMarker(context.appOutDir);
    }
    return;
  }
  assertStableReleaseIdentity();

  const appName = `${context.packager.appInfo.productFilename}.app`;
  const appPath = path.join(context.appOutDir, appName);
  copyBundledBrowsers(path.join(appPath, "Contents", "Resources", "ms-playwright"), "darwin");
  writeBuildMarker(appPath);
  if (!shouldAdHocSign()) return;

  // Complete local packages so they launch under the hardened runtime. They
  // are marked development above and therefore never open production Safe
  // Storage; a certificate-backed signing stage replaces this for releases.
  execFileSync("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", appPath], {
    stdio: "inherit",
  });
  signDictationHelper(appPath, "-");
}

function signDictationHelper(appPath, identity) {
  const helper = path.join(appPath, "Contents", "Resources", "mac-dictation");
  if (!fs.existsSync(helper)) return;
  execFileSync(
    "/usr/bin/codesign",
    ["--force", "--sign", identity, "--entitlements", path.join(__dirname, "..", "build", "entitlements.mac.plist"), helper],
    { stdio: "inherit" },
  );
}

module.exports = afterPack;
module.exports.shouldAdHocSign = shouldAdHocSign;
module.exports.requiresStableIdentity = requiresStableIdentity;
module.exports.assertStableReleaseIdentity = assertStableReleaseIdentity;
module.exports.BUILD_MARKER_FILE = BUILD_MARKER_FILE;
module.exports.writeBuildMarker = writeBuildMarker;
module.exports.writeWinBuildMarker = writeWinBuildMarker;
module.exports.afterPack = afterPack;

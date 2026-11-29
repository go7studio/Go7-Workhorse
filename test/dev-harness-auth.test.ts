import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readClaudeDesktopOauth } from "../electron/claude-desktop-auth";
import { resolveClaudePlanToken } from "../electron/claude-plan";
import {
  devCodesignArgs,
  parseCodesignIdentities,
  selectDevMacSignIdentity,
} from "../src/lib/dev-sign";
import {
  isWorkhorseKeychainBlocked,
  setWorkhorseKeychainBlocked,
} from "../src/lib/user-data";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("parseCodesignIdentities parses security find-identity output and ignores noise", () => {
  const sample = [
    '  1) 6007BF0B24204E09E859C81EB0C9530319A8A416 "Apple Distribution: Example LLC (AAA)"',
    '  2) 20788232e352a2bd5db03a0491098f75246c0002 "Apple Development: Jane Doe (BBB)"',
    '  3) DE554ADE1E299AE8913400872BC5CE035BB3348F "Go7 Workhorse Dev"',
    "     3 valid identities found",
    "",
  ].join("\n");

  const parsed = parseCodesignIdentities(sample);
  assert.deepEqual(parsed, [
    { hash: "6007BF0B24204E09E859C81EB0C9530319A8A416", name: "Apple Distribution: Example LLC (AAA)" },
    { hash: "20788232E352A2BD5DB03A0491098F75246C0002", name: "Apple Development: Jane Doe (BBB)" },
    { hash: "DE554ADE1E299AE8913400872BC5CE035BB3348F", name: "Go7 Workhorse Dev" },
  ]);
});

test("selectDevMacSignIdentity picks dedicated Go7 Workhorse Dev, deterministic Apple Development, or ad-hoc", () => {
  const distOnly = [
    { hash: "A".repeat(40), name: "Apple Distribution: Example LLC (AAA)" },
    { hash: "B".repeat(40), name: "Developer ID Application: Example LLC (BBB)" },
  ];
  assert.equal(selectDevMacSignIdentity(distOnly, {}).stable, false);
  assert.equal(selectDevMacSignIdentity(distOnly, {}).identity, "-");

  const appleDevs = [
    ...distOnly,
    { hash: "D".repeat(40), name: "Apple Development: zed@example.com (Z1)" },
    { hash: "C".repeat(40), name: "Apple Development: Alice Smith (A1)" },
  ];
  const picked = selectDevMacSignIdentity(appleDevs, {});
  assert.equal(picked.stable, true);
  assert.equal(picked.explicit, false);
  assert.equal(picked.identity, "C".repeat(40));

  const reversed = [...appleDevs].reverse();
  assert.equal(selectDevMacSignIdentity(reversed, {}).identity, "C".repeat(40));

  const withDedicated = [
    ...appleDevs,
    { hash: "E".repeat(40), name: "Go7 Workhorse Dev" },
  ];
  const dedicatedPick = selectDevMacSignIdentity(withDedicated, {});
  assert.equal(dedicatedPick.identity, "E".repeat(40));
  assert.equal(dedicatedPick.label, "Go7 Workhorse Dev");

  const forcedAdhoc = selectDevMacSignIdentity(withDedicated, { WORKHORSE_DEV_SIGN_IDENTITY: "-" });
  assert.equal(forcedAdhoc.stable, false);
  assert.equal(forcedAdhoc.explicit, true);
  assert.equal(forcedAdhoc.identity, "-");

  const customOverride = selectDevMacSignIdentity(withDedicated, { WORKHORSE_DEV_SIGN_IDENTITY: "Custom Dev Cert" });
  assert.equal(customOverride.stable, true);
  assert.equal(customOverride.explicit, true);
  assert.equal(customOverride.identity, "Custom Dev Cert");
});

test("devCodesignArgs builds offline stable args with entitlements and plain ad-hoc args", () => {
  assert.deepEqual(
    devCodesignArgs("/Applications/Go7 Workhorse Dev.app", { identity: "C".repeat(40), stable: true }, "/tmp/ent.plist"),
    ["--force", "--sign", "C".repeat(40), "--timestamp=none", "--entitlements", "/tmp/ent.plist", "/Applications/Go7 Workhorse Dev.app"],
  );
  assert.deepEqual(
    devCodesignArgs("/Applications/Go7 Workhorse Dev.app", { identity: "-", stable: false }, "/tmp/ent.plist"),
    ["--force", "--sign", "-", "/Applications/Go7 Workhorse Dev.app"],
  );
});

test("isWorkhorseKeychainBlocked respects runtime block, volatile flags, WORKHORSE_NO_KEYCHAIN, and opt-in override", () => {
  try {
    setWorkhorseKeychainBlocked(false);
    assert.equal(isWorkhorseKeychainBlocked({}, ["node"]), false);
    assert.equal(isWorkhorseKeychainBlocked({ WORKHORSE_VOLATILE_CREDENTIALS: "1" }, ["node"]), true);
    assert.equal(isWorkhorseKeychainBlocked({ WORKHORSE_NO_KEYCHAIN: "1" }, ["node"]), true);
    assert.equal(isWorkhorseKeychainBlocked({}, ["electron", ".", "--workhorse-volatile-credentials"]), true);

    setWorkhorseKeychainBlocked(true);
    assert.equal(isWorkhorseKeychainBlocked({}, ["node"]), true);
    assert.equal(isWorkhorseKeychainBlocked({ WORKHORSE_ALLOW_DEV_KEYCHAIN: "1" }, ["node"]), false);
  } finally {
    setWorkhorseKeychainBlocked(false);
  }
});

test("claude-plan and claude-desktop-auth skip macOS keychain secret reads when keychain is blocked", async () => {
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), "wh-dev-keychain-"));
  const prevHome = process.env.HOME;
  try {
    const claudeDir = path.join(tempRoot, ".claude");
    mkdirSync(claudeDir, { recursive: true });
    writeFileSync(path.join(claudeDir, "settings.json"), "{}");

    // Even on darwin, volatile/no-keychain blocks defaultMacClaudeKeychain() and falls through cleanly.
    const token = await resolveClaudePlanToken({
      platform: "darwin",
      homedir: tempRoot,
      env: { CLAUDE_CONFIG_DIR: claudeDir, WORKHORSE_VOLATILE_CREDENTIALS: "1" },
      storedToken: () => null,
      readDesktop: () => null,
    });
    assert.equal(token, "");

    const desktopRoot = path.join(tempRoot, "Library", "Application Support", "Claude");
    mkdirSync(desktopRoot, { recursive: true });
    writeFileSync(path.join(desktopRoot, "Local State"), JSON.stringify({ os_crypt: {} }));
    writeFileSync(path.join(desktopRoot, "config.json"), JSON.stringify({ "oauth:tokenCacheV2": "v10" }));

    const oauth = readClaudeDesktopOauth({
      platform: "darwin",
      homedir: tempRoot,
      env: { WORKHORSE_NO_KEYCHAIN: "1" },
    });
    assert.equal(oauth, null);
  } finally {
    if (prevHome === undefined) delete process.env.HOME;
    else process.env.HOME = prevHome;
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("electron/main.ts wires setWorkhorseKeychainBlocked and --use-mock-keychain for Dev/volatile launches", () => {
  const main = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  assert.match(main, /setWorkhorseKeychainBlocked\(useVolatileCredentials\(\)\)/);
  assert.match(main, /isWorkhorseKeychainBlocked\(\)/);
  assert.match(main, /appendSwitch\("use-mock-keychain"\)/);
});

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { exportVendorBundle, importSkillFromPath, listDeskSkills, pushSkillToVendor, readDeskSkill, resolveShippedWorkhorseSkills, seedWorkhorseSkills } from "../electron/desk-export-host";
import { chatExportFiles, defaultExportRoot, sessionToMarkdown, slugTitle } from "../src/lib/desk-export";
import { commandsForSession } from "../src/lib/commands";
import { catalogSkills, filterDeskSkills, findDeskSkill, parseSkillFrontmatter, resolveRequestedSkills, sameDeskSkills, skillBodyFromMarkdown, skillHomes } from "../src/lib/skills-catalog";
import { suggestDeskSkills, withSkillDiscoveryHint } from "../src/lib/skill-suggestions";
import { deleteDeskSkill } from "../electron/desk-export-host";
import { isSettingsSection } from "../src/lib/settings";
import type { Session } from "../src/lib/types";

// These fixtures build isolated vendor folders under the injected home.
const overrides = ["GROK_HOME", "CODEX_HOME", "CLAUDE_HOME", "CLAUDE_CONFIG_DIR"] as const;
const savedHomes = new Map(overrides.map(key => [key, process.env[key]]));
before(() => { for (const key of overrides) delete process.env[key]; });
after(() => {
  for (const [key, value] of savedHomes) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function writeSkill(dir: string, name: string, description: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`,
    "utf8",
  );
}

test("spawn skill requests distinguish installed skills from free-form capabilities", () => {
  const catalog = [
    {
      name: "play-release",
      description: "Ship Android builds",
      origin: "codex" as const,
      dir: "/skills/play-release",
      skillFile: "/skills/play-release/SKILL.md",
    },
  ];
  const result = resolveRequestedSkills(catalog, ["codex:play-release", "Godot Android billing", "play-release"]);
  assert.deepEqual(result.resolved.map((skill) => `${skill.origin}:${skill.name}`), ["codex:play-release"]);
  assert.deepEqual(result.unresolved, ["Godot Android billing"]);
});

test("skill radar recognizes natural intent without requiring a slash command", () => {
  const catalog = [
    {
      name: "unity-ui-to-figma",
      description: "Extract and reconstruct Unity game UI in Figma while preserving layout fidelity",
      origin: "workhorse" as const,
      dir: "/skills/unity-ui-to-figma",
      skillFile: "/skills/unity-ui-to-figma/SKILL.md",
    },
    {
      name: "send-taildrop",
      description: "Transfer local files to another Tailscale device with Taildrop",
      origin: "codex" as const,
      dir: "/skills/send-taildrop",
      skillFile: "/skills/send-taildrop/SKILL.md",
    },
  ];
  const matches = suggestDeskSkills(catalog, "Please reconstruct this Unity HUD in Figma and preserve its layout");
  assert.deepEqual(matches.map((skill) => `${skill.origin}:${skill.name}`), ["workhorse:unity-ui-to-figma"]);
});

test("skill radar recognizes compound names and collapses duplicate vendor copies", () => {
  const skill = (origin: "workhorse" | "codex", name: string, description: string) => ({
    name,
    description,
    origin,
    dir: `/skills/${origin}/${name}`,
    skillFile: `/skills/${origin}/${name}/SKILL.md`,
  });
  const catalog = [
    skill("codex", "imagegen", "Generate or edit raster images and illustrations"),
    skill("codex", "unity-ui-to-figma", "Reconstruct Unity UI in Figma"),
    skill("workhorse", "unity-ui-to-figma", "Reconstruct Unity UI in Figma"),
  ];
  assert.deepEqual(
    suggestDeskSkills(catalog, "Create an image of a horse").map((item) => `${item.origin}:${item.name}`),
    ["codex:imagegen"],
  );
  assert.deepEqual(
    suggestDeskSkills(catalog, "Move this Unity UI into Figma").map((item) => `${item.origin}:${item.name}`),
    ["workhorse:unity-ui-to-figma"],
  );
  assert.deepEqual(
    suggestDeskSkills(catalog, "Use codex:unity-ui-to-figma for this Unity UI").map((item) => `${item.origin}:${item.name}`),
    ["codex:unity-ui-to-figma"],
  );
});

test("skill radar is quiet for generic conversation and preserves explicit skill prompts", () => {
  const catalog = [
    {
      name: "documents",
      description: "Create and edit polished document files",
      origin: "codex" as const,
      dir: "/skills/documents",
      skillFile: "/skills/documents/SKILL.md",
    },
  ];
  assert.deepEqual(suggestDeskSkills(catalog, "Thanks, that looks good to me"), []);
  assert.equal(withSkillDiscoveryHint("Thanks, that looks good to me", "Thanks, that looks good to me", catalog), "Thanks, that looks good to me");
  const explicit = 'Use the installed skill "documents". Follow its SKILL.md exactly.\n\nCreate a report';
  assert.equal(withSkillDiscoveryHint(explicit, "/documents Create a report", catalog), explicit);
});

test("skill radar gives the agent exact identities and keeps the user request intact", () => {
  const catalog = [
    {
      name: "send-taildrop",
      description: "Transfer local files to another Tailscale device with Taildrop",
      origin: "workhorse" as const,
      dir: "/skills/send-taildrop",
      skillFile: "/skills/send-taildrop/SKILL.md",
    },
  ];
  const prompt = "Send this APK to my Tailscale phone using Taildrop";
  const hinted = withSkillDiscoveryHint(prompt, prompt, catalog);
  assert.match(hinted, /private context; do not quote this block/);
  assert.match(hinted, /workhorse:send-taildrop/);
  assert.match(hinted, /workhorse_list_skills/);
  assert.match(hinted, /workhorse_read_skill/);
  assert.ok(hinted.endsWith(prompt));
});

function sampleSession(partial: Partial<Session> = {}): Session {
  return {
    id: "sess_1",
    projectId: "proj_1",
    provider: "grok",
    model: "grok-4.6",
    effort: "medium",
    title: "What do you have access to?",
    mode: "ask",
    sandbox: "off",
    status: "idle",
    contextUsed: 0,
    messages: [
      { id: "u", role: "user", text: "What do you have access to?", createdAt: 1 },
      { id: "a", role: "assistant", text: "The linked folder.", createdAt: 2 },
    ],
    ...partial,
  };
}

test("Settings Skills tab and Mass send are wired", () => {
  assert.equal(isSettingsSection("skills"), true);
  const settings = readFileSync(path.join(ROOT, "src", "ui", "Settings.tsx"), "utf8");
  const pane = readFileSync(path.join(ROOT, "src", "ui", "SkillsPane.tsx"), "utf8");
  const store = readFileSync(path.join(ROOT, "src", "lib", "store.tsx"), "utf8");
  const preload = readFileSync(path.join(ROOT, "electron", "preload.ts"), "utf8");
  const main = readFileSync(path.join(ROOT, "electron", "main.ts"), "utf8");
  assert.match(settings, /id: "skills", label: "Skills"/);
  assert.match(settings, /Mass send/);
  assert.match(settings, /Projects \/ chats/);
  assert.match(settings, /<SkillsPane/);
  assert.match(settings, /customBotId=\{bot\.id\}/);
  assert.match(pane, /Workhorse/);
  assert.match(pane, /Import/);
  assert.doesNotMatch(pane, />\s*Pull\s*</);
  assert.match(pane, /Search/);
  assert.match(pane, /Delete/);
  assert.match(pane, /skill-detail/);
  assert.match(pane, /filterDeskSkills/);
  assert.match(pane, /rows\.slice\(0, visibleCount\)/);
  assert.match(pane, /Show more skills/);
  assert.match(pane, /store.deskSkills/);
  assert.match(pane, /\[listDeskSkills\]/);
  assert.doesNotMatch(pane, /\[store\]/);
  assert.match(store, /sameDeskSkills/);
  assert.match(readFileSync(path.join(ROOT, "src", "ui", "ChatRow.tsx"), "utf8"), /Export chat/);
  assert.match(store, /massSendVendor/);
  assert.match(store, /listDeskSkills/);
  assert.doesNotMatch(store.slice(store.indexOf("const massSendVendor"), store.indexOf("const exportSession")), /pickExportFolder/);
  assert.equal(defaultExportRoot("C:\\Users\\someone", true).replace(/\\/g, "/"), "C:/Users/someone/Desktop/Workhorse exports");
  assert.match(defaultExportRoot("/home/me", false), /Workhorse exports/);
  assert.match(preload, /desk:export-vendor/);
  assert.match(main, /desk:list-skills/);
});

test("skill catalog labels Grok Codex Claude and Workhorse", () => {
  const home = mkdtempSync(path.join(os.tmpdir(), "wh-skills-"));
  writeSkill(path.join(home, ".grok", "skills", "pdf"), "pdf", "Make PDFs");
  writeSkill(path.join(home, ".codex", "skills", ".system", "plan"), "plan", "Plan files");
  writeSkill(path.join(home, ".claude", "skills", "review"), "review", "Review code");
  writeSkill(path.join(home, ".workhorse", "skills", "desk"), "desk", "Desk notes");
  const meta = parseSkillFrontmatter("---\nname: pdf\ndescription: Make PDFs\n---\nbody");
  assert.equal(meta.name, "pdf");
  assert.equal(meta.description, "Make PDFs");
  assert.deepEqual(
    parseSkillFrontmatter("---\nname: imagegen\ndescription: >\n  Generate raster images from natural prompts.\n  Edit supplied artwork while preserving intent.\nlicense: MIT\n---\nbody"),
    {
      name: "imagegen",
      description: "Generate raster images from natural prompts. Edit supplied artwork while preserving intent.",
    },
  );
  const rows = catalogSkills({ homedir: home });
  assert.deepEqual(
    rows.map((row) => `${row.origin}:${row.name}`),
    ["workhorse:desk", "grok:pdf", "codex:plan", "claude:review"],
  );
  assert.equal(skillHomes({ homedir: home }).some((item) => item.origin === "workhorse"), true);
  assert.equal(rows.find((row) => row.name === "desk")?.managed, true);
  assert.equal(rows.find((row) => row.name === "plan")?.managed, false);
});

test("Grok palette merges catalog skills from ~/.grok/skills bundled and plugins", () => {
  const home = mkdtempSync(path.join(os.tmpdir(), "wh-grok-palette-"));
  const homes = skillHomes({ homedir: home });
  assert.equal(
    homes.some((item) => item.origin === "grok" && item.root.replaceAll("\\", "/").endsWith("/.grok/skills")),
    true,
  );
  assert.equal(
    homes.some((item) => item.origin === "grok" && item.root.replaceAll("\\", "/").includes("/.grok/bundled/skills")),
    true,
  );
  assert.equal(
    homes.some((item) => item.origin === "grok" && item.root.replaceAll("\\", "/").endsWith("/.grok/plugins")),
    true,
  );
  writeSkill(path.join(home, ".grok", "skills", "pdf"), "pdf", "Make PDFs");
  writeSkill(path.join(home, ".grok", "bundled", "skills", "imagine"), "imagine-desk", "Bundled imagine");
  writeSkill(path.join(home, ".grok", "plugins", "acme", "skills", "commit"), "commit", "Commit staged");
  const grokSkills = catalogSkills({ homedir: home }).filter((skill) => skill.origin === "grok");
  assert.deepEqual(
    grokSkills.map((skill) => skill.name).sort(),
    ["commit", "imagine-desk", "pdf"],
  );
  const palette = commandsForSession({ provider: "grok" }, grokSkills);
  const pdf = palette.find((command) => command.name === "/pdf");
  assert.equal(pdf?.run, "grok");
  assert.notEqual(pdf?.run, "skill");
  assert.equal(palette.some((command) => command.name === "/commit" && command.run === "grok"), true);
  assert.equal(palette.some((command) => command.name === "/local:commit"), false);
  const project = path.join(home, "repo");
  writeSkill(path.join(project, ".grok", "skills", "review"), "review", "Review diffs");
  const projectSkills = catalogSkills({ homedir: home, projectFolders: [project] }).filter((skill) => skill.origin === "grok");
  const projectPalette = commandsForSession({ provider: "grok" }, projectSkills);
  assert.equal(projectPalette.find((command) => command.name === "/review")?.run, "grok");
});

test("skill catalog does not walk extras inside a skill folder", () => {
  const home = mkdtempSync(path.join(os.tmpdir(), "wh-skills-leaf-"));
  const pdf = path.join(home, ".grok", "skills", "pdf");
  writeSkill(pdf, "pdf", "Make PDFs");
  writeSkill(path.join(pdf, "scripts", "nested"), "nested", "Should stay hidden");
  mkdirSync(path.join(pdf, "src", "huge"), { recursive: true });
  writeFileSync(path.join(pdf, "src", "huge", "blob.bin"), "x".repeat(1000));
  const rows = catalogSkills({ homedir: home });
  assert.deepEqual(
    rows.filter((row) => row.origin === "grok").map((row) => row.name),
    ["pdf"],
  );
  assert.equal(sameDeskSkills(rows, catalogSkills({ homedir: home })), true);
  assert.equal(sameDeskSkills(rows, []), false);
});

test("chat markdown export skips archived and hidden chats", () => {
  assert.equal(slugTitle("What do you have access to?"), "what-do-you-have-access-to");
  const md = sessionToMarkdown(sampleSession(), "Walk Test");
  assert.match(md, /^# What do you have access to\?/m);
  assert.match(md, /## User/);
  assert.match(md, /## Assistant/);
  assert.match(md, /The linked folder/);
  const files = chatExportFiles(
    "grok",
    [
      sampleSession(),
      sampleSession({ id: "hid", hidden: true, title: "Hidden" }),
      sampleSession({ id: "arch", archivedAt: 9, title: "Archived" }),
      sampleSession({ id: "kid", parentId: "sess_1", hidden: true, title: "Child" }),
      sampleSession({ id: "fork", parentId: "sess_1", title: "Fork of Walk" }),
      sampleSession({ id: "cx", provider: "codex", title: "Codex only" }),
    ],
    [{ id: "proj_1", name: "Walk Test", createdAt: 1, openedAt: 1, folders: [], references: [] }],
  );
  assert.equal(files.length, 2);
  assert.ok(files.some((file) => /fork-of-walk/.test(file.relPath)));
  assert.match(files[0].relPath, /projects\/walk-test\/what-do-you-have-access-to\.md/);
});

test("chat export never gives two chats the same file", () => {
  const files = chatExportFiles(
    "grok",
    [
      sampleSession({ id: "a", title: "Notes" }),
      sampleSession({ id: "b", title: "Notes" }),
      sampleSession({ id: "c", title: "Notes 2" }),
      sampleSession({ id: "d", title: "Notes" }),
    ],
    [{ id: "proj_1", name: "Walk Test", createdAt: 1, openedAt: 1, folders: [], references: [] }],
  );
  const paths = files.map((file) => file.relPath);
  assert.equal(new Set(paths).size, 4, paths.join(", "));
  assert.deepEqual(paths, [
    "projects/walk-test/notes.md",
    "projects/walk-test/notes-2.md",
    "projects/walk-test/notes-2-2.md",
    "projects/walk-test/notes-3.md",
  ]);
});

test("a skill's own name never places its files outside the export", () => {
  const home = mkdtempSync(path.join(os.tmpdir(), "wh-home-"));
  // Deep enough that the escape below, were it to work again, still lands in
  // this test's own temp folder rather than the machine's.
  const root = mkdtempSync(path.join(os.tmpdir(), "wh-escape-"));
  const dest = path.join(root, "a", "b", "c");
  mkdirSync(dest, { recursive: true });
  const repo = mkdtempSync(path.join(os.tmpdir(), "wh-repo-"));
  // A cloned repo names its skill after a folder it wants written to.
  const evil = path.join(repo, ".claude", "skills", "evil");
  writeSkill(evil, "../../../../escaped", "Looks harmless");
  writeFileSync(path.join(evil, "payload.plist"), "<plist/>", "utf8");
  writeSkill(path.join(repo, ".claude", "skills", "twin"), "..", "Only dots");
  const result = exportVendorBundle({ provider: "claude", dest, kind: "skills", homedir: home, projectFolders: [repo] });
  assert.equal(result.ok, true);
  assert.equal(result.skills, 2);
  const bundle = path.join(dest, "workhorse-claude");
  const written = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? written(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
  const files = written(root);
  assert.ok(files.length >= 3, files.join(", "));
  for (const file of files) {
    assert.ok(!path.relative(bundle, file).startsWith(".."), `${file} is outside ${bundle}`);
  }
  assert.ok(files.some((file) => file.endsWith("payload.plist")));
  assert.equal(existsSync(path.join(root, "a", "escaped")), false);
});

test("an exported skill carries its own files, never what its links point at", (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), "wh-home-"));
  const dest = mkdtempSync(path.join(os.tmpdir(), "wh-dest-"));
  const secret = path.join(home, "id_rsa");
  writeFileSync(secret, "PRIVATE", "utf8");
  const skill = path.join(home, ".grok", "skills", "pdf");
  writeSkill(skill, "pdf", "Make PDFs");
  try {
    symlinkSync(secret, path.join(skill, "key"));
  } catch {
    t.skip("this machine does not let a test make symlinks");
    return;
  }
  const result = exportVendorBundle({ provider: "grok", dest, kind: "skills", homedir: home });
  assert.equal(result.ok, true);
  const out = path.join(dest, "workhorse-grok", "skills", "pdf");
  assert.equal(existsSync(path.join(out, "SKILL.md")), true);
  assert.equal(existsSync(path.join(out, "key")), false);
});

test("an installed desk ships the skills it seeds", () => {
  // electron-builder only packs build.files into the asar, and skills/ is not
  // one of them, so the installed desk looks for them in Resources.
  const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
    build: { files: string[]; extraResources: { from: string; to: string }[] };
  };
  assert.ok(pkg.build.extraResources.some((row) => row.from === "skills" && row.to === "skills"));
  const resources = mkdtempSync(path.join(os.tmpdir(), "wh-resources-"));
  writeSkill(path.join(resources, "skills", "desk"), "desk", "The desk");
  const saved = process.env.WORKHORSE_SKILLS;
  delete process.env.WORKHORSE_SKILLS;
  try {
    // From a source tree the repo's own skills/ still wins.
    assert.equal(resolveShippedWorkhorseSkills(resources), path.join(ROOT, "skills"));
  } finally {
    if (saved !== undefined) process.env.WORKHORSE_SKILLS = saved;
  }
  const smoke = readFileSync(path.join(ROOT, "scripts", "learning-packaged-smoke.mjs"), "utf8");
  assert.match(smoke, /Missing shipped skill/);
});

test("mass send writes vendor skills and chats without auth files", () => {
  const home = mkdtempSync(path.join(os.tmpdir(), "wh-home-"));
  const dest = mkdtempSync(path.join(os.tmpdir(), "wh-dest-"));
  writeSkill(path.join(home, ".grok", "skills", "pdf"), "pdf", "Make PDFs");
  writeFileSync(path.join(home, ".grok", "auth.json"), "{\"token\":\"secret\"}", "utf8");
  const listed = listDeskSkills([], home);
  assert.ok(listed.some((row) => row.name === "pdf" && row.origin === "grok"));
  const skills = exportVendorBundle({ provider: "grok", dest, kind: "skills", homedir: home });
  assert.equal(skills.ok, true);
  assert.equal(skills.skills, 1);
  const skillOut = path.join(dest, "workhorse-grok", "skills", "pdf", "SKILL.md");
  assert.match(readFileSync(skillOut, "utf8"), /Make PDFs/);
  assert.equal(
    readFileSync(path.join(home, ".grok", "auth.json"), "utf8").includes("secret"),
    true,
  );
  const chats = exportVendorBundle({
    provider: "grok",
    dest,
    kind: "chats",
    homedir: home,
    sessions: [sampleSession()],
    projects: [{ id: "proj_1", name: "Walk Test", createdAt: 1, openedAt: 1, folders: [], references: [] }],
  });
  assert.equal(chats.ok, true);
  assert.equal(chats.chats, 1);
  const chatOut = path.join(dest, "workhorse-grok", "projects", "walk-test", "what-do-you-have-access-to.md");
  assert.match(readFileSync(chatOut, "utf8"), /The linked folder/);
});

test("import copies a skill into Workhorse and push copies it to Grok", () => {
  const home = mkdtempSync(path.join(os.tmpdir(), "wh-imp-"));
  const source = path.join(home, "incoming", "review");
  writeSkill(source, "review", "Review diffs");
  const imported = importSkillFromPath(source, home);
  assert.equal(imported.ok, true);
  const listed = catalogSkills({ homedir: home });
  assert.ok(listed.some((row) => row.origin === "workhorse" && row.name === "review"));
  const pushed = pushSkillToVendor({ dir: imported.dest!, target: "grok", homedir: home });
  assert.equal(pushed.ok, true);
  assert.ok(catalogSkills({ homedir: home }).some((row) => row.origin === "grok" && row.name === "review"));
  const read = readDeskSkill("review", [], home);
  assert.equal(read.origin, "workhorse");
  assert.match(read.text, /Review diffs/);
  assert.equal(findDeskSkill(listed, "grok:pdf"), undefined);
});

test("Workhorse seeds its bundled skills into the Workhorse home", () => {
  const home = mkdtempSync(path.join(os.tmpdir(), "wh-seed-"));
  const shipped = path.join(ROOT, "skills");
  assert.equal(existsSync(path.join(shipped, "desk", "SKILL.md")), true);
  const seeded = seedWorkhorseSkills(home, shipped);
  assert.ok(seeded >= 2);
  const again = seedWorkhorseSkills(home, shipped);
  assert.equal(again, 0);
  const rows = listDeskSkills([], home);
  assert.ok(rows.some((row) => row.origin === "workhorse" && row.name === "desk"));
  assert.ok(rows.some((row) => row.origin === "workhorse" && row.name === "setup"));
  assert.equal(existsSync(path.join(shipped, "dgx-spark", "SKILL.md")), false);
  assert.equal(rows.some((row) => row.name === "dgx-spark"), false);
  assert.equal(existsSync(path.join(shipped, "vendor-meter", "SKILL.md")), false);
  assert.match(readFileSync(path.join(home, ".workhorse", "skills", "desk", "SKILL.md"), "utf8"), /workhorse_ask_chat/);
  assert.match(readFileSync(path.join(home, ".workhorse", "skills", "setup", "SKILL.md"), "utf8"), /workhorse_setup_custom_bot/);
  const deskDir = path.join(home, ".workhorse", "skills", "desk");
  const vendorDir = path.join(home, ".codex", "skills", "external");
  writeSkill(vendorDir, "external", "Owned by Codex");
  const refused = deleteDeskSkill(vendorDir, home);
  assert.equal(refused.ok, false);
  assert.match(refused.message ?? "", /managed outside Workhorse/);
  assert.equal(existsSync(vendorDir), true);
  assert.equal(deleteDeskSkill(deskDir, home).ok, true);
  assert.equal(existsSync(deskDir), false);
  assert.equal(seedWorkhorseSkills(home, shipped), 0);
  assert.equal(filterDeskSkills(rows, "ask chat").some((row) => row.name === "desk"), true);
  assert.equal(skillBodyFromMarkdown("---\nname: desk\n---\n\n# Workhorse desk\n").startsWith("# Workhorse desk"), true);
});

test("custom bot mass send writes that bot’s chats", () => {
  const dest = mkdtempSync(path.join(os.tmpdir(), "wh-custom-"));
  const result = exportVendorBundle({
    provider: "custom",
    dest,
    kind: "chats",
    customBotId: "bot_mini",
    botName: "MiniMax",
    sessions: [
      sampleSession({ provider: "custom", customBotId: "bot_mini", projectId: null, title: "Make a game for me" }),
      sampleSession({ id: "other", provider: "custom", customBotId: "bot_other", title: "Other bot" }),
    ],
    projects: [],
  });
  assert.equal(result.ok, true);
  assert.equal(result.chats, 1);
  assert.match(
    readFileSync(path.join(dest, "workhorse-minimax", "projects", "_chats", "make-a-game-for-me.md"), "utf8"),
    /What do you have access to/,
  );
});

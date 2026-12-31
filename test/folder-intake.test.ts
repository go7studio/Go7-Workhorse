import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { listDropBatch, listDropFiles } from "../electron/drop-files";
import { hydrateChatImages, offloadChatImage } from "../electron/attachment-store";
import { buildVendorPreface } from "../src/lib/context-preface";
import { buildAcpPrompt, mergeAttachments, filesFromListedDrop, collectDroppedFiles, groupAttachments, MAX_FILE_BYTES, MAX_IMAGES, MAX_MODEL_IMAGE_PAYLOAD_BYTES, normalizeImages } from "../src/lib/images";
import { dropDrafts, listedChats } from "../src/lib/chats";
import { appendProjectFolder, chatContextFolders, projectFolderPaths, emptyProject, folderFromPath } from "../src/lib/project";
import { normalizeSession } from "../src/lib/session";
import type { ChatImage } from "../src/lib/types";

function fixture(t: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "wh-pick-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function marker(sourcePath: string): ChatImage {
  return { id: sourcePath, name: path.basename(sourcePath), sourcePath, folderPath: sourcePath,
    folder: path.basename(sourcePath), kind: "file", directory: true, mimeType: "inode/directory", data: "" };
}

test("folder roots survive the actual disk to ACP boundary, including an empty folder", (t) => {
  const root = fixture(t);
  const child = path.join(root, "folder with spaces 七");
  fs.mkdirSync(child);
  const stored = normalizeImages(listDropFiles([child]));
  const blocks = buildAcpPrompt("Read it", hydrateChatImages(stored));
  assert.equal(blocks.length, 2);
  assert.ok(blocks.some(b => b.type === "text" && b.text.includes(child) && b.text.includes("Linked folder")));
});

test("a large folder cannot hide another selected file and invalid rows cannot starve valid ones", (t) => {
  const root = fixture(t);
  const dir = path.join(root, "preview");
  fs.mkdirSync(dir);
  const explicit = path.join(root, "chosen.md");
  fs.writeFileSync(explicit, "the exact chosen value");
  for (let i = 0; i < 48; i++) fs.writeFileSync(path.join(dir, i + ".txt"), "child");
  const rows = listDropFiles([dir, path.join(root, "missing"), explicit]);
  assert.ok(rows.length <= MAX_IMAGES);
  assert.equal(rows.filter(row => row.directory).length, 1);
  assert.ok(rows.some(item => item.sourcePath === explicit && item.text === "the exact chosen value"));
});

test("same-name roots stay separate for display, removal and saved history", () => {
  const a = marker(path.join("one", "src"));
  const b = marker(path.join("two", "src"));
  const groups = groupAttachments(normalizeImages([a, b]));
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map(group => group.type === "folder" && group.name), ["one/src", "two/src"]);
  assert.deepEqual(groups.map(group => group.type === "folder" && group.files[0]?.sourcePath), [a.sourcePath, b.sourcePath]);
});

test("a folder-only chat survives navigation and reloading", () => {
  const folder = folderFromPath("chosen");
  const project = emptyProject("named");
  const session = normalizeSession({ id: "picked", projectId: project.id, messages: [], title: "New chat",
    provider: "grok", model: "grok-4.7", folders: [folder] })!;
  assert.equal(session.folders?.[0]?.path, folder.path);
  assert.equal(dropDrafts([session]).length, 1);
  assert.equal(listedChats([session]).length, 1);
});

test("empty and oversized selections stay path links without re-reading the content", (t) => {
  const root = fixture(t);
  const files = ["empty.md", "large.txt", "blank.bin"].map(name => path.join(root, name));
  for (const file of files) fs.writeFileSync(file, "");
  fs.truncateSync(files[1]!, MAX_FILE_BYTES + 1);
  const stored = normalizeImages(listDropFiles(files));
  assert.equal(stored.length, 3);
  const hydrated = hydrateChatImages(stored);
  assert.ok(hydrated.every(item => !item.data && !item.text && item.kind === "file"));
  const prompt = buildAcpPrompt("read", hydrated);
  assert.ok(files.every(file => prompt.some(b => b.type === "text" && b.text.includes(file))));
});

test("drag captures native paths while the browser still exposes them", async (t) => {
  const dir = fixture(t);
  const file = new File([], "folder");
  const list = [file];
  const entry = {
    isFile: false, isDirectory: true, name: file.name,
    createReader: () => ({ readEntries: (done: (entries: unknown[]) => void) => { list.length = 0; done([]); } }),
  };
  const transfer = { files: list, items: [{ kind: "file", webkitGetAsEntry: () => entry }] };
  const old = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { workhorse: {
    pathForFile: () => dir, listDropFiles: async (paths: string[]) => listDropBatch(paths),
  } } });
  try {
    const rows = await collectDroppedFiles(transfer as unknown as DataTransfer);
    assert.equal(rows[0]?.attachment?.sourcePath, dir);
    assert.equal(rows[0]?.attachment?.directory, true);
  } finally {
    if (old) Object.defineProperty(globalThis, "window", old);
    else Reflect.deleteProperty(globalThis, "window");
  }
});


test("a late explicit selection takes a preview slot, never another explicit slot", () => {
  const folder = marker("src");
  const preview = Array.from({ length: MAX_IMAGES - 1 }, (_, n) =>
    ({ ...folder, directory: false, id: String(n), name: "src/" + n, sourcePath: "src/" + n }));
  const chosen = marker("different");
  const merged = mergeAttachments([folder, ...preview], [chosen]);
  assert.equal(merged.limited, true);
  assert.equal(merged.items.length, MAX_IMAGES);
  assert.deepEqual(merged.items.slice(0, 2), [folder, chosen]);
  const explicit = Array.from({ length: MAX_IMAGES }, (_, n) => marker(String(n)));
  assert.deepEqual(mergeAttachments(explicit, [chosen]).items, explicit);
});

test("folder context stays on its chat and out of project roots and workers", () => {
  const project = emptyProject("desk", ["C:\\Base", "c:/BASE/"]);
  assert.equal(project.folders.length, 1);
  const extra = appendProjectFolder([], "D:\\Live", "keep");
  assert.equal(appendProjectFolder(extra, "d:/live/", "other"), extra);
  const chat = { folders: [...extra, folderFromPath("gone"), folderFromPath("/TMP/A"), folderFromPath("/tmp/a")] };
  const exists = (value: string) => value !== "gone";
  const paths = chatContextFolders(project, chat, exists);
  assert.deepEqual(paths, ["C:\\Base", "D:\\Live", "/TMP/A", "/tmp/a"]);
  assert.match(buildVendorPreface({ cwd: "C:\\Base", folders: paths, references: [] }), /D:\\Live/);
  assert.deepEqual(chatContextFolders(project, { ...chat, parentId: "other" }, exists), ["C:\\Base"]);
  assert.deepEqual(chatContextFolders(project, {}, exists), ["C:\\Base"]);
  assert.deepEqual(projectFolderPaths(project), ["C:\\Base"]);
});

test("a mixed selection reports missing paths, oversized links and limits", t => {
  const root = fixture(t);
  const files = Array.from({ length: MAX_IMAGES + 2 }, (_, i) => path.join(root, i + ".md"));
  files.forEach((file, i) => fs.writeFileSync(file, i ? String(i) : ""));
  const batch = listDropBatch([path.join(root, "gone"), files[0], ...files]);
  assert.equal(batch.files.length, MAX_IMAGES);
  assert.equal(new Set(batch.files.map(row => row.sourcePath)).size, MAX_IMAGES);
  assert.match(batch.notice, /unavailable/);
  assert.match(batch.notice, /path only/);
  assert.match(batch.notice, /24 items/);
  assert.match(batch.notice, /selection exceeds/i);
  assert.doesNotMatch(batch.notice, /folder preview/i);
});

test("a deep unicode tree keeps its link across repeated offload and prompt creation", t => {
  const root = fixture(t);
  const tree = path.join(root, "選択 folder");
  const nested = path.join(tree, ...Array.from({ length: 18 }, (_, i) => "nested name " + i));
  fs.mkdirSync(nested, { recursive: true });
  fs.writeFileSync(path.join(nested, "work.md"), "included");
  fs.writeFileSync(path.join(tree, ".hidden.md"), "hidden");
  fs.mkdirSync(path.join(tree, "node_modules"));
  fs.writeFileSync(path.join(tree, "node_modules", "other.txt"), "excluded");
  for (let i = 0; i < 30; i++) {
    const rows = normalizeImages(listDropFiles([tree, tree]));
    assert.equal(rows.length, 2);
    const saved = rows.map(item => offloadChatImage(item, root));
    const blocks = buildAcpPrompt("", hydrateChatImages(normalizeImages(saved)));
    assert.equal(blocks.length, 2);
    assert.ok(blocks.some(b => b.type === "text" && b.text.includes("included")));
    assert.ok(blocks.some(b => b.type === "text" && b.text.includes(tree)));
  }
  assert.equal(fs.existsSync(path.join(root, "attachments")), false);
});

test("a broken file read leaves other selected paths usable", t => {
  const root = fixture(t);
  const bad = path.join(root, "bad.txt");
  const ok = path.join(root, "ok.txt");
  fs.writeFileSync(bad, "no");
  fs.writeFileSync(ok, "yes");
  const read = fs.readFileSync;
  const mocked = t.mock.method(fs, "readFileSync", (file: string, encoding: "utf8") => {
    if (file === bad) throw new Error("read denied");
    return read(file, encoding);
  });
  const batch = listDropBatch([bad, ok]);
  mocked.mock.restore();
  assert.equal(batch.files.length, 1);
  assert.equal(batch.files[0]?.text, "yes");
  assert.match(batch.notice, /unreadable/);
});

test("automatic previews use a byte budget and keep already-encoded images", t => {
  const root = fixture(t);
  for (let i = 0; i < 3; ++i) fs.writeFileSync(path.join(root, i + ".png"), Buffer.alloc(3 * 1024 * 1024));
  const batch = listDropBatch([root]);
  assert.equal(batch.files.length, 2);
  assert.ok(batch.notice);
  const image = filesFromListedDrop(batch.files)[1]!;
  assert.equal(image.attachment?.kind, "image");
  assert.ok(image.attachment?.data);
  assert.equal(image.file, undefined);
});

test("mixed native drag preserves the original movie and a generated clipboard image", async t => {
  const root = fixture(t);
  const file = path.join(root, "demo.mp4");
  fs.writeFileSync(file, "fixture");
  const movie = new File(["fixture"], "demo.mp4", { type: "video/mp4" });
  const image = new File(["png"], "generated.png", { type: "image/png" });
  const old = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { workhorse: {
    pathForFile: (value: File) => value === movie ? file : "", listDropFiles: async (paths: string[]) => listDropBatch(paths),
  } } });
  try {
    const rows = await collectDroppedFiles({ files: [movie, image], items: [] } as unknown as DataTransfer);
    assert.equal(rows.length, 2);
    assert.equal(rows[0]?.file, movie);
    assert.equal(rows[0]?.sourcePath, file);
    assert.equal(rows[1]?.file, image);
  } finally {
    if (old) Object.defineProperty(globalThis, "window", old);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("a browser-only folder drop does not read hidden children", async () => {
  let called = false;
  let first = true;
  const children = [".env", "visible.md"].map(name => ({ name, isFile: true, file: (done: (file: File) => void) => {
    if (name === ".env") called = true;
    done(new File(["sample"], name));
  } }));
  const item = { kind: "file", webkitGetAsEntry: () => ({
    isDirectory: true, name: "workspace", createReader: () => ({
      readEntries: (done: (rows: unknown[]) => void) => { done(first ? children : []); first = false; },
    }),
  }) };
  const old = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {} });
  try {
    const rows = await collectDroppedFiles({ files: [], items: [item] } as unknown as DataTransfer);
    assert.equal(called, false);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.file?.name, "workspace/visible.md");
  } finally {
    if (old) Object.defineProperty(globalThis, "window", old);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("repeat picks update a preview once and cannot demote a direct choice or consume extra slots", () => {
  const root = marker(path.join("desk", "src"));
  const pick: ChatImage = { ...marker(path.join("desk", "src", "a.md")), directory: undefined, folderPath: undefined,
    folder: undefined, id: "a", text: "v2" };
  const preview = { ...pick, folder: "src", folderPath: root.sourcePath, text: "v1" };
  const note = { ...pick, id: "note", text: "Direct attention: frame 1" };
  const items = mergeAttachments([root, preview], [pick, note]).items;
  assert.deepEqual(items, [root, pick, note]);
  for (let i = 0; i < 100; i++) assert.deepEqual(mergeAttachments(items, [root, preview]).items, items);
});

test("mixed failed and path-only selections name the affected entries without exposing the parent", t => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, "empty.md"), "");
  const { notice } = listDropBatch(["missing.md", "empty.md"].map(file => path.join(root, file)));
  assert.match(notice, /missing.md/);
  assert.match(notice, /empty.md/);
  assert.match(notice, /1 unavailable or unreadable item \(/);
  assert.match(notice, /1 empty or oversized file by path only/);
  assert.equal(notice.includes(root), false);
});

test("a capped folder preview does not claim an explicit selection was lost", t => {
  const root = fixture(t);
  const chosen = path.join(root, "chosen.md");
  fs.writeFileSync(chosen, "chosen");
  for (let i = 0; i < MAX_IMAGES + 1; ++i) fs.writeFileSync(path.join(root, i + ".md"), "preview");
  const batch = listDropBatch([root, chosen]);
  assert.equal(batch.files.length, MAX_IMAGES);
  assert.equal(batch.files[0].directory, true);
  assert.equal(batch.files[1].sourcePath, chosen);
  assert.match(batch.notice, /folder preview/i);
  assert.doesNotMatch(batch.notice, /selection/i);
});

test("an oversized text file cannot exhaust the folder preview before a valid nested file", t => {
  const root = fixture(t);
  const large = path.join(root, "large.txt");
  fs.writeFileSync(large, "");
  fs.truncateSync(large, MAX_MODEL_IMAGE_PAYLOAD_BYTES);
  const nested = path.join(root, "nested");
  fs.mkdirSync(nested);
  const child = path.join(nested, "small.md");
  fs.writeFileSync(child, "available");
  const batch = listDropBatch([root]);
  assert.ok(batch.files.some(row => row.sourcePath === child && row.text === "available"));
  assert.ok(!batch.files.some(row => row.sourcePath === large));
});

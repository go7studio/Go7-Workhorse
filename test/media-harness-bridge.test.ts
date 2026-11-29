import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildAnthropicBody, buildOpenAiBody } from "../electron/custom-http";
import { hydrateChatImage, offloadChatImage } from "../electron/attachment-store";
import { executeCustomTool } from "../electron/custom-tools";
import { formatMediaClock, parseFocusRangesFromNotes, pickFrameTimestamps, resolveMediaBinary } from "../electron/media-bridge";
import { attachmentRequirements, routingProfileForModel } from "../src/lib/routing";
import { buildAcpPrompt } from "../src/lib/images";
import type { ChatImage } from "../src/lib/types";

test("resolveMediaBinary checks macOS Homebrew and Windows WinGet ffmpeg paths", () => {
  const macBin = resolveMediaBinary("ffmpeg", {
    platform: "darwin",
    env: { PATH: "/usr/bin:/bin" },
    existsSync: (p) => p === "/opt/homebrew/bin/ffmpeg",
    readdirSync: () => [],
  });
  assert.equal(macBin, "/opt/homebrew/bin/ffmpeg");

  const winExe = "C:\\Users\\test\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Gyan.FFmpeg_1\\ffmpeg-7.1\\bin\\ffprobe.exe";
  const winBin = resolveMediaBinary("ffprobe", {
    platform: "win32",
    home: "C:\\Users\\test",
    env: { LOCALAPPDATA: "C:\\Users\\test\\AppData\\Local", PATH: "C:\\Windows\\System32" },
    readdirSync: (dir) => {
      if (dir.endsWith("Packages")) return ["Gyan.FFmpeg_1"];
      if (dir.endsWith("Gyan.FFmpeg_1")) return ["ffmpeg-7.1"];
      return [];
    },
    existsSync: (p) => p === winExe,
  });
  assert.equal(winBin, winExe);
});

test("MediaFocus video notes emit Direct attention text and all frames on Anthropic and OpenAI", () => {
  const note: ChatImage = {
    id: "note_1",
    name: "clip.mp4 note",
    mimeType: "image/jpeg",
    kind: "image",
    data: "RkJB",
    text: "Direct attention: check jump cut\nRange: 0:02.000-0:04.000\nNotes:\n1. 0:02.000-0:04.000 jump cut",
    derivedImages: [
      { id: "note_2", name: "clip.mp4 note 2", mimeType: "image/jpeg", kind: "image", data: "RkJC" },
    ],
  };

  const anthropic = buildAnthropicBody({
    model: "claude-sonnet-5-5",
    messages: [{ role: "user", text: "Review marks", images: [note] }],
  });
  const anthropicBlocks = (anthropic.messages as Array<{ content: Array<{ type: string; text?: string }> }>)[0]!.content;
  assert.equal(anthropicBlocks.some((b) => b.type === "text" && b.text?.includes("Direct attention: check jump cut")), true);
  assert.equal(anthropicBlocks.filter((b) => b.type === "image").length, 2);

  const openai = buildOpenAiBody({
    model: "gpt-5.6-sol",
    messages: [{ role: "user", text: "Review marks", images: [note] }],
  });
  const openaiParts = (openai.messages as Array<{ content: Array<{ type: string; text?: string }> }>)[0]!.content;
  assert.equal(openaiParts.some((b) => b.type === "text" && b.text?.includes("Direct attention: check jump cut")), true);
  assert.equal(openaiParts.filter((b) => b.type === "image_url").length, 2);
});

test("derivedImages on video attachments obey inputs.images === false gating", () => {
  const video: ChatImage = {
    id: "vid_1",
    name: "clip.mp4",
    mimeType: "video/mp4",
    kind: "video",
    data: "",
    sourcePath: "/tmp/clip.mp4",
    derivedImages: [{ id: "f1", name: "clip.mp4 @ 0:01.0", mimeType: "image/jpeg", kind: "image", data: "RkJB" }],
  };
  const anthropicTextOnly = buildAnthropicBody({
    model: "glm-5.2",
    inputs: { images: false },
    messages: [{ role: "user", text: "Describe", images: [video] }],
  });
  assert.doesNotMatch(JSON.stringify(anthropicTextOnly), /"type":"image"/);

  const openAiTextOnly = buildOpenAiBody({
    model: "glm-5.2",
    inputs: { images: false },
    messages: [{ role: "user", text: "Describe", images: [video] }],
  });
  assert.doesNotMatch(JSON.stringify(openAiTextOnly), /image_url/);
});

test("buildAnthropicBody and buildOpenAiBody preserve multimodal tool_result images", () => {
  const frame: ChatImage = {
    id: "f1",
    name: "clip.mp4 @ 0:03.0",
    mimeType: "image/jpeg",
    kind: "image",
    data: "RkJB",
  };
  const anthropic = buildAnthropicBody({
    model: "claude-opus-5-5",
    messages: [
      { role: "user", text: "Inspect clip.mp4" },
      { role: "assistant", text: "", toolUses: [{ id: "t1", name: "inspect_media", input: { path: "clip.mp4" } }] },
      { role: "user", text: "", toolResults: [{ id: "t1", name: "inspect_media", content: "Extracted 1 keyframe", images: [frame] }] },
    ],
  });
  const anthropicMsgs = anthropic.messages as Array<{ role: string; content: Array<{ content: unknown }> }>;
  const toolResultContent = anthropicMsgs[2]!.content[0]!.content as Array<{ type: string }>;
  assert.equal(toolResultContent[0]?.type, "text");
  assert.equal(toolResultContent[1]?.type, "image");

  const openai = buildOpenAiBody({
    model: "gpt-5.6-sol",
    messages: [
      { role: "user", text: "Inspect clip.mp4" },
      { role: "assistant", text: "", toolUses: [{ id: "t1", name: "inspect_media", input: { path: "clip.mp4" } }] },
      { role: "user", text: "", toolResults: [{ id: "t1", name: "inspect_media", content: "Extracted 1 keyframe", images: [frame] }] },
    ],
  });
  const openaiMsgs = openai.messages as Array<{ role: string; content: unknown }>;
  assert.equal(openaiMsgs[2]?.role, "tool");
  assert.equal(openaiMsgs[3]?.role, "user");
  assert.match(JSON.stringify(openaiMsgs[3]?.content), /image_url/);
});

test("offloadChatImage preserves video path via mediaPath on MediaFocus notes and skips copying raw video bytes", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "workhorse-media-offload."));
  const videoPath = path.join(root, "take1.mp4");
  fs.writeFileSync(videoPath, Buffer.from("fake-mp4-bytes"));
  try {
    const note: ChatImage = {
      id: "note_1",
      name: "take1.mp4 note",
      mimeType: "image/jpeg",
      kind: "image",
      data: Buffer.from("jpeg-frame").toString("base64"),
      text: "Direct attention: check frame\nNoteData: [{\"start\":1.5,\"end\":3.5}]",
      sourcePath: videoPath,
    };
    const offloadedNote = offloadChatImage(note, root);
    assert.equal(offloadedNote.data, "");
    assert.match(offloadedNote.sourcePath ?? "", /attachments[/\\][0-9a-f]{64}\./);
    assert.equal(offloadedNote.mediaPath, videoPath);

    const videoStub: ChatImage = {
      id: "vid_1",
      name: "take1.mp4",
      mimeType: "video/mp4",
      kind: "video",
      data: "",
      sourcePath: videoPath,
      derivedImages: [{ id: "f1", name: "frame 1", mimeType: "image/jpeg", kind: "image", data: Buffer.from("f1").toString("base64") }],
    };
    const offloadedVideo = offloadChatImage(videoStub, root);
    assert.equal(offloadedVideo.sourcePath, videoPath);
    assert.match(offloadedVideo.derivedImages?.[0]?.sourcePath ?? "", /attachments[/\\][0-9a-f]{64}\./);

    const hydratedVideo = hydrateChatImage(offloadedVideo);
    assert.equal(hydratedVideo.data, "");
    assert.equal(Buffer.from(hydratedVideo.derivedImages?.[0]?.data ?? "", "base64").toString(), "f1");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("frame timestamp selection honors MediaFocus spans and routing bridges video to vision models", () => {
  const spans = parseFocusRangesFromNotes([
    {
      id: "n",
      name: "note",
      mimeType: "image/jpeg",
      data: "",
      kind: "image",
      mediaPath: "/tmp/demo.mp4",
      text: 'Direct attention: marks\nNoteData: [{"start":2,"end":4},{"start":12,"end":16}]',
    },
  ]);
  assert.deepEqual(spans.get("/tmp/demo.mp4"), [{ start: 2, end: 4 }, { start: 12, end: 16 }]);
  const times = pickFrameTimestamps({ durationSec: 20, count: 4, focusRanges: spans.get("/tmp/demo.mp4") });
  assert.equal(times.includes(3), true);
  assert.equal(times.includes(14), true);
  assert.equal(formatMediaClock(65.25), "1:05.3");

  const gemini = routingProfileForModel("custom", "gemini-3.7-flash");
  assert.equal(gemini.inputs.audio, true);
  assert.equal(gemini.inputs.video, true);

  const req = attachmentRequirements([{ id: "v", name: "a.mp4", mimeType: "video/mp4", data: "", kind: "video" }]);
  assert.equal(req.images, true);
});

test("inspect_media blocks UNC paths and stays scoped to workspace or attached media", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "workhorse-inspect-media."));
  try {
    const unc = await executeCustomTool(
      { id: "1", name: "inspect_media", input: { path: "\\\\server\\share\\clip.mp4", mode: "probe" } },
      { cwd: root, sandbox: "workspace", role: "orchestrator" },
    );
    assert.equal(unc.isError, true);

    const outside = await executeCustomTool(
      { id: "2", name: "inspect_media", input: { path: path.join(os.tmpdir(), "outside.mp4"), mode: "probe" } },
      { cwd: root, sandbox: "workspace", role: "orchestrator" },
    );
    assert.equal(outside.isError, true);
    assert.match(outside.content, /outside the workspace/i);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("buildAcpPrompt, buildAnthropicBody, and buildOpenAiBody preserve video frames alongside media summary text", () => {
  const enrichedVideo: ChatImage = {
    id: "v-summary",
    name: "clip.mp4",
    mimeType: "video/mp4",
    kind: "video",
    data: "",
    sourcePath: "/tmp/clip.mp4",
    text: "Media file: clip.mp4 (/tmp/clip.mp4)\nStream: 3.0s, 640x360\nExtracted 2 keyframes",
    derivedImages: [
      { id: "kf-1", name: "clip.mp4 @ 0:00.5", mimeType: "image/jpeg", kind: "image", data: Buffer.from("frame-1").toString("base64") },
      { id: "kf-2", name: "clip.mp4 @ 0:02.5", mimeType: "image/jpeg", kind: "image", data: Buffer.from("frame-2").toString("base64") },
    ],
  };

  const acp = buildAcpPrompt("Describe the clip", [enrichedVideo]);
  const acpImages = acp.filter((block) => block.type === "image");
  const acpText = acp.filter((block) => block.type === "text").map((block) => (block as { text: string }).text).join("\n");
  assert.equal(acpImages.length, 2, "ACP prompt must keep all video derived keyframes when text summary is set");
  assert.match(acpText, /Media file: clip\.mp4/);

  const anthropic = buildAnthropicBody({
    model: "claude-sonnet-4-6",
    messages: [{ role: "user", text: "Describe", images: [enrichedVideo] }],
  }) as { messages: Array<{ content: Array<{ type: string; text?: string }> }> };
  const anthBlocks = anthropic.messages[0]!.content;
  assert.equal(anthBlocks.filter((b) => b.type === "image").length, 2);
  assert.ok(anthBlocks.some((b) => b.type === "text" && b.text?.includes("Media file: clip.mp4")));

  const openai = buildOpenAiBody({
    model: "gpt-5.4",
    baseUrl: "https://api.example.test/v1",
    messages: [{ role: "user", text: "Describe", images: [enrichedVideo] }],
  }) as { messages: Array<{ content: Array<{ type: string; text?: string }> }> };
  const oaBlocks = openai.messages.at(-1)!.content;
  assert.equal(oaBlocks.filter((b) => b.type === "image_url").length, 2);
  assert.ok(oaBlocks.some((b) => b.type === "text" && b.text?.includes("Media file: clip.mp4")));
});

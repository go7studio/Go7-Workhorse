import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { buildOpenAiBody, streamCustomHttp } from "../electron/custom-http";
import { executeCustomTool } from "../electron/custom-tools";
import { readImageFileText, readRasterBatch } from "../electron/image-text";
import { clearSenseModelCache, discoverSenseModel, perceiveMedia } from "../electron/media-sense";

const execFileAsync = promisify(execFile);

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0XcAAAAASUVORK5CYII=",
  "base64",
);

test("discoverSenseModel detects co-resident, capability-tagged, and offline entries with caching", async () => {
  clearSenseModelCache();
  let calls = 0;
  const fetchMock: typeof fetch = async (input) => {
    calls += 1;
    assert.equal(String(input), "https://spark.example/v1/models");
    return new Response(
      JSON.stringify({
        data: [
          { id: "deepseek-v4-flash-0731", status: "resident", resident: true },
          {
            id: "gemma-4-e4b-sense",
            co_resident: true,
            status: "co_resident",
            capabilities: ["vision", "audio", "ocr", "video"],
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  const first = await discoverSenseModel({ baseUrl: "https://spark.example", apiKey: "sk-local-test" }, fetchMock);
  assert.deepEqual(first, { model: "gemma-4-e4b-sense", capabilities: ["vision", "audio", "ocr", "video"] });
  const second = await discoverSenseModel({ baseUrl: "https://spark.example/v1", apiKey: "sk-local-test" }, fetchMock);
  assert.deepEqual(second, first);
  assert.equal(calls, 1);

  clearSenseModelCache();
  const offline = await discoverSenseModel(
    { baseUrl: "https://spark.example/v1", apiKey: "sk-local-test" },
    async () =>
      new Response(
        JSON.stringify({ data: [{ id: "gemma-4-e4b-sense", co_resident: true, status: "offline" }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
  );
  assert.equal(offline, null);
});

test("perceiveMedia builds see, ocr, listen (WAV), and watch (frames + audio) payloads and redacts leaked keys", async () => {
  clearSenseModelCache();
  const bodies: Array<Record<string, any>> = [];
  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/models")) {
      return new Response(
        JSON.stringify({ data: [{ id: "gemma-4-e4b-sense", co_resident: true, capabilities: ["vision", "audio"] }] }),
        { status: 200 },
      );
    }
    bodies.push(JSON.parse(String(init?.body ?? "{}")));
    return new Response(
      JSON.stringify({ choices: [{ message: { content: "Verified perception response" } }] }),
      { status: 200 },
    );
  };

  const image = {
    id: "img1",
    name: "frame.png",
    mimeType: "image/png",
    data: TINY_PNG.toString("base64"),
    kind: "image" as const,
  };

  const see = await perceiveMedia(
    { baseUrl: "https://spark.example/v1", apiKey: "sk-secret" },
    { kind: "see", question: "What color is the pixel?", images: [image] },
    mockFetch,
  );
  assert.equal(see.ok, true);
  assert.equal(bodies[0]?.model, "gemma-4-e4b-sense");
  assert.deepEqual(bodies[0]?.chat_template_kwargs, { enable_thinking: false });
  assert.ok(bodies[0]?.messages[1]?.content.some((p: any) => p.type === "image_url"));

  const listen = await perceiveMedia(
    { baseUrl: "https://spark.example/v1", apiKey: "sk-secret", model: "gemma-4-e4b-sense" },
    { kind: "listen", question: "What tone plays?", audio: { data: "UklGRg==", format: "wav" } },
    mockFetch,
  );
  assert.equal(listen.ok, true);
  assert.match(bodies[1]?.messages[0]?.content, /Non-speech soundscape/i);
  assert.deepEqual(bodies[1]?.messages[1]?.content.find((p: any) => p.type === "input_audio"), {
    type: "input_audio",
    input_audio: { data: "UklGRg==", format: "wav" },
  });

  const watch = await perceiveMedia(
    { baseUrl: "https://spark.example/v1", apiKey: "sk-secret", model: "gemma-4-e4b-sense" },
    { kind: "watch", question: "Sync sight and sound", images: [image], audio: { data: "UklGRg==", format: "wav" } },
    mockFetch,
  );
  assert.equal(watch.ok, true);
  assert.ok(bodies[2]?.messages[1]?.content.some((p: any) => p.type === "image_url"));
  assert.ok(bodies[2]?.messages[1]?.content.some((p: any) => p.type === "input_audio"));

  const failed = await perceiveMedia(
    { baseUrl: "https://spark.example/v1", apiKey: "sk-secret", model: "gemma-4-e4b-sense" },
    { kind: "ocr", images: [image] },
    async () => new Response("rejected key sk-1234567890abcdef1234567890", { status: 401 }),
  );
  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.ok(!failed.error.includes("sk-1234567890abcdef1234567890"));
  }
});

test("inspect_media supports see and probe on images, keeps sandbox boundaries, and auto-enriches text-only attachments", async () => {
  clearSenseModelCache();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "workhorse-media-sense."));
  try {
    const imgPath = path.join(root, "panel.png");
    fs.writeFileSync(imgPath, TINY_PNG);

    const probe = await executeCustomTool(
      { id: "p1", name: "inspect_media", input: { path: "panel.png", mode: "probe" } },
      { cwd: root, sandbox: "workspace", role: "orchestrator" },
    );
    assert.equal(probe.isError, undefined);
    assert.match(probe.content, /Image panel\.png/);

    const seen = await executeCustomTool(
      { id: "s1", name: "inspect_media", input: { path: "panel.png", mode: "see", question: "Describe layout" } },
      {
        cwd: root,
        sandbox: "workspace",
        role: "orchestrator",
        mediaSense: {
          baseUrl: "https://spark.example/v1",
          apiKey: "sk-test",
          model: "gemma-4-e4b-sense",
          inputs: { images: false },
          fetchImpl: async () =>
            new Response(
              JSON.stringify({ choices: [{ message: { content: "White square panel with crisp borders." } }] }),
              { status: 200 },
            ),
        },
      },
    );
    assert.equal(seen.isError, undefined);
    assert.equal(seen.images, undefined);
    assert.match(seen.content, /Visual inspection \(gemma-4-e4b-sense\)/);
    assert.match(seen.content, /White square panel/);

    const unc = await executeCustomTool(
      { id: "u1", name: "inspect_media", input: { path: "\\\\server\\share\\panel.png", mode: "see" } },
      { cwd: root, sandbox: "workspace", role: "orchestrator" },
    );
    assert.equal(unc.isError, true);

    const openAiHint = buildOpenAiBody({
      model: "deepseek-v4-flash-0731",
      inputs: { images: false, audio: false },
      messages: [
        {
          role: "user",
          text: "Check clip",
          images: [{ id: "aud1", name: "take.wav", mimeType: "audio/wav", data: "", kind: "audio", sourcePath: "/tmp/take.wav" }],
        },
      ],
    });
    assert.match(JSON.stringify(openAiHint), /inspect_media/);
    assert.match(JSON.stringify(openAiHint), /listen/);

    // Verify streamCustomHttp auto-describes unreadable image for text-only models when sense sidecar exists
    let sawSidecarDescription = false;
    await streamCustomHttp(
      {
        baseUrl: "https://spark.example/v1",
        apiKey: "sk-test",
        model: "deepseek-v4-flash-0731",
        api: "openai-completions",
        inputs: { images: false },
      },
      {
        messages: [
          {
            role: "user",
            text: "What is in this screenshot?",
            images: [{ id: "tiny1", name: "tiny.png", mimeType: "image/png", data: TINY_PNG.toString("base64"), kind: "image" }],
          },
        ],
      },
      {},
      async (url, init) => {
        const target = String(url);
        if (target.endsWith("/models")) {
          return new Response(
            JSON.stringify({ data: [{ id: "gemma-4-e4b-sense", co_resident: true, capabilities: ["vision", "audio"] }] }),
            { status: 200 },
          );
        }
        const payload = JSON.parse(String(init?.body ?? "{}"));
        if (payload.model === "gemma-4-e4b-sense") {
          return new Response(
            JSON.stringify({ choices: [{ message: { content: "A blank 1x1 white PNG test pixel." } }] }),
            { status: 200 },
          );
        }
        sawSidecarDescription = JSON.stringify(payload).includes("blank 1x1 white PNG test pixel");
        return new Response('data: {"choices":[{"delta":{"content":"Done."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      },
    );
    assert.equal(sawSidecarDescription, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("readRasterBatch skips invalid bytes and macOS Vision OCR reads rendered PNG text", async () => {
  const invalid = await readRasterBatch([{ id: "bad", bytes: Buffer.from("not-an-image") }]);
  assert.equal(invalid.get("bad"), "");

  if (process.platform !== "darwin") return;
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "workhorse-mac-ocr."));
  try {
    const swiftGen = path.join(folder, "draw.swift");
    const pngPath = path.join(folder, "card.png");
    fs.writeFileSync(
      swiftGen,
      `
import AppKit
import Foundation
let size = NSSize(width: 900, height: 180)
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size.width), pixelsHigh: Int(size.height), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
NSColor.white.setFill()
NSRect(origin: .zero, size: size).fill()
let attrs: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 44, weight: .bold), .foregroundColor: NSColor.black]
NSString(string: "GATE 14 AUDIO VISION OK").draw(at: NSPoint(x: 40, y: 65), withAttributes: attrs)
NSGraphicsContext.restoreGraphicsState()
let data = rep.representation(using: .png, properties: [:])!
try data.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
`,
      "utf8",
    );
    await execFileAsync("/usr/bin/swift", [swiftGen, pngPath], { timeout: 30_000 });
    const text = await readImageFileText(pngPath);
    assert.match(text, /GATE 14/i);
    assert.match(text, /VISION OK/i);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

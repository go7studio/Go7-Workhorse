import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { chooseImageReads, type ImageLanguageRead } from "../src/lib/image-text";
import { isPicture } from "../src/lib/images";
import type { ChatImage } from "../src/lib/types";

const execFileAsync = promisify(execFile);

/** One turn should not sit in OCR for a gallery. */
const MAX_READS = 6;
const MAX_LOCAL_OCR_BYTES = 12 * 1024 * 1024;

/** The desktop process outlives chats. A gallery must not pin all its OCR
 * output until quit. Keep short, successful reads and retry failures. */
export function createImageTextCache(maxEntries = 128, maxChars = 1_048_576) {
  const rows = new Map<string, string>();
  let chars = 0;
  return {
    get(key: string) {
      const text = rows.get(key);
      if (text !== undefined) {
        rows.delete(key);
        rows.set(key, text);
      }
      return text;
    },
    set(key: string, text: string) {
      if (!text || maxEntries < 1 || text.length > maxChars) return;
      chars -= rows.get(key)?.length ?? 0;
      rows.delete(key);
      while (rows.size >= maxEntries || chars + text.length > maxChars) {
        const oldest = rows.keys().next().value;
        if (oldest === undefined) break;
        chars -= rows.get(oldest)!.length;
        rows.delete(oldest);
      }
      rows.set(key, text);
      chars += text.length;
    },
  };
}

const cache = createImageTextCache();

const DARWIN_VISION_SWIFT = `
import Foundation
import ImageIO
import Vision

let args = CommandLine.arguments
guard args.count >= 3 else {
  fputs("usage: read.swift <folder> <outPath>\\n", stderr)
  exit(1)
}
let folderUrl = URL(fileURLWithPath: args[1], isDirectory: true)
let outUrl = URL(fileURLWithPath: args[2])
let allowedExts = Set(["png", "jpg", "jpeg", "gif", "bmp", "webp"])
let files = ((try? FileManager.default.contentsOfDirectory(at: folderUrl, includingPropertiesForKeys: nil)) ?? [])
  .filter { allowedExts.contains($0.pathExtension.lowercased()) }
  .sorted { $0.lastPathComponent < $1.lastPathComponent }

struct ReadEntry: Encodable {
  let language: String
  let text: String
}
struct ImageRow: Encodable {
  let id: String
  let reads: [ReadEntry]
}
struct OutputPayload: Encodable {
  let images: [ImageRow]
}

var rows: [ImageRow] = []
for fileUrl in files {
  let baseId = fileUrl.deletingPathExtension().lastPathComponent
  var reads: [ReadEntry] = []
  if let source = CGImageSourceCreateWithURL(fileUrl as CFURL, nil),
     let cgImage = CGImageSourceCreateImageAtIndex(source, 0, nil) {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
    do {
      try handler.perform([request])
      let lines = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
      reads.append(ReadEntry(language: "auto", text: lines.joined(separator: "\\n")))
    } catch {
      reads.append(ReadEntry(language: "", text: ""))
    }
  } else {
    reads.append(ReadEntry(language: "", text: ""))
  }
  rows.append(ImageRow(id: baseId, reads: reads))
}

let data = try JSONEncoder().encode(OutputPayload(images: rows))
try data.write(to: outUrl, options: .atomic)
`;

const SCRIPT = `
param([string]$Folder, [string]$OutPath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Drawing
$null = [Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapPixelFormat,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapAlphaMode,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]
function Await-WinRt([object]$WinRtTask, [type]$ResultType) {
  $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
  $null = $netTask.Wait(-1)
  $netTask.Result
}
function Prepare-Bitmap([string]$Source) {
  $img = [System.Drawing.Image]::FromFile($Source)
  try {
    $cap = 2600
    $scale = 1.0
    $long = [Math]::Max($img.Width, $img.Height)
    if ($long -gt $cap) { $scale = $cap / $long }
    $nw = [Math]::Max(40, [int]($img.Width * $scale))
    $nh = [Math]::Max(40, [int]($img.Height * $scale))
    $bmp = New-Object System.Drawing.Bitmap $nw, $nh
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.Clear([System.Drawing.Color]::White)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.DrawImage($img, 0, 0, $nw, $nh)
    $g.Dispose()
    $dest = "$Source.norm.png"
    $bmp.Save($dest, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    return $dest
  } finally {
    $img.Dispose()
  }
}
function Read-Bitmap([string]$Source) {
  $file = Await-WinRt ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Source)) ([Windows.Storage.StorageFile])
  $stream = Await-WinRt ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  try {
    $decoder = Await-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await-WinRt ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    if ($bitmap.BitmapPixelFormat -ne [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8) {
      $bitmap = [Windows.Graphics.Imaging.SoftwareBitmap]::Convert(
        $bitmap,
        [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
        [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied
      )
    }
    return $bitmap
  } finally {
    $stream.Dispose()
  }
}
$langs = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages)
$images = @(Get-ChildItem -LiteralPath $Folder -File | Where-Object {
  $_.Extension -in '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp' -and $_.Name -notlike '*.norm.png'
})
$rows = New-Object System.Collections.Generic.List[object]
foreach ($image in $images) {
  $reads = New-Object System.Collections.Generic.List[object]
  $prepared = $null
  $bitmap = $null
  try {
    $prepared = Prepare-Bitmap $image.FullName
    $bitmap = Read-Bitmap $prepared
    foreach ($lang in $langs) {
      $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
      if (-not $engine) { continue }
      $recognized = Await-WinRt ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
      $reads.Add([pscustomobject]@{ language = [string]$lang.LanguageTag; text = [string]$recognized.Text })
    }
  } catch {
    $reads.Add([pscustomobject]@{ language = ""; text = "" })
  } finally {
    if ($bitmap) { $bitmap.Dispose() }
  }
  $rows.Add([pscustomobject]@{ id = [string]$image.BaseName; reads = $reads })
}
$json = @{ images = $rows } | ConvertTo-Json -Compress -Depth 6
[System.IO.File]::WriteAllText($OutPath, $json, (New-Object System.Text.UTF8Encoding $false))
`;

export function rasterExtension(bytes: Buffer): string | undefined {
  if (bytes.length < 12) return undefined;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return ".png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return ".jpg";
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return ".gif";
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return ".bmp";
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") return ".webp";
  return undefined;
}

function bytesOf(image: Pick<ChatImage, "data">): Buffer | undefined {
  const data = image.data?.trim();
  if (!data) return undefined;
  try {
    const bytes = Buffer.from(data, "base64");
    return rasterExtension(bytes) ? bytes : undefined;
  } catch {
    return undefined;
  }
}

type BatchRow = { id?: string; reads?: ImageLanguageRead[] };

let darwinBinPromise: Promise<string | null> | null = null;

async function resolveDarwinOcrBin(folder: string): Promise<string | null> {
  const hash = createHash("sha256").update(DARWIN_VISION_SWIFT).digest("hex").slice(0, 12);
  const cachedBin = path.join(os.tmpdir(), `workhorse-vision-ocr-${hash}`);
  try {
    const info = await stat(cachedBin);
    if (info.isFile() && info.size > 0) return cachedBin;
  } catch {
    /* compile on first run */
  }
  if (!darwinBinPromise) {
    darwinBinPromise = (async () => {
      const scriptPath = path.join(folder, "read.swift");
      const tmpBin = path.join(os.tmpdir(), `workhorse-vision-ocr-${hash}.tmp-${process.pid}`);
      try {
        await writeFile(scriptPath, DARWIN_VISION_SWIFT, "utf8");
        await execFileAsync("/usr/bin/swiftc", ["-O", scriptPath, "-o", tmpBin], { timeout: 45_000 });
        await writeFile(cachedBin, await readFile(tmpBin), { mode: 0o755 });
        return cachedBin;
      } catch {
        return null;
      } finally {
        await rm(tmpBin, { force: true }).catch(() => undefined);
      }
    })().finally(() => {
      darwinBinPromise = null;
    });
  }
  return darwinBinPromise;
}

function parseBatch(raw: string): Map<string, string> {
  const out = new Map<string, string>();
  const parsed = JSON.parse(raw) as { images?: BatchRow[] | BatchRow };
  const images = Array.isArray(parsed.images) ? parsed.images : parsed.images ? [parsed.images] : [];
  for (const image of images) {
    const id = image.id?.trim();
    if (!id) continue;
    const reads = Array.isArray(image.reads) ? image.reads : image.reads ? [image.reads] : [];
    out.set(id, chooseImageReads(reads.filter((row) => row && typeof row.text === "string")));
  }
  return out;
}

/** One local OS OCR pass (Windows WinRT OCR or macOS Apple Vision) for every picture that still needs a read. */
export async function readRasterBatch(items: ReadonlyArray<{ id: string; bytes: Buffer }>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const pending: Array<{ id: string; bytes: Buffer; key: string }> = [];
  for (const item of items) {
    if (!rasterExtension(item.bytes)) {
      out.set(item.id, "");
      continue;
    }
    const key = createHash("sha256").update(item.bytes).digest("hex");
    const hit = cache.get(key);
    if (hit !== undefined) {
      out.set(item.id, hit);
      continue;
    }
    pending.push({ id: item.id, bytes: item.bytes, key });
  }
  if (pending.length === 0 || (process.platform !== "win32" && process.platform !== "darwin")) {
    for (const item of pending) out.set(item.id, "");
    return out;
  }
  const folder = await mkdtemp(path.join(os.tmpdir(), "workhorse-image-text-"));
  const outPath = path.join(folder, "reads.json");
  try {
    for (let index = 0; index < pending.length; index += 1) {
      const item = pending[index]!;
      const ext = rasterExtension(item.bytes) ?? ".img";
      await writeFile(path.join(folder, `${index}${ext}`), item.bytes);
    }
    if (process.platform === "win32") {
      const scriptPath = path.join(folder, "read.ps1");
      await writeFile(scriptPath, SCRIPT, "utf8");
      await execFileAsync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath, folder, outPath],
        { windowsHide: true, timeout: 45_000, maxBuffer: 4 * 1024 * 1024 },
      );
    } else {
      const bin = await resolveDarwinOcrBin(folder);
      if (bin) {
        await execFileAsync(bin, [folder, outPath], { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 });
      } else {
        const scriptPath = path.join(folder, "read.swift");
        await writeFile(scriptPath, DARWIN_VISION_SWIFT, "utf8");
        await execFileAsync(
          "/usr/bin/swift",
          [scriptPath, folder, outPath],
          { timeout: 45_000, maxBuffer: 4 * 1024 * 1024 },
        );
      }
    }
    const fresh = parseBatch(await readFile(outPath, "utf8"));
    for (let index = 0; index < pending.length; index += 1) {
      const item = pending[index]!;
      const text = fresh.get(String(index)) ?? "";
      cache.set(item.key, text);
      out.set(item.id, text);
    }
  } catch {
    for (const item of pending) {
      out.set(item.id, "");
    }
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
  return out;
}

/** Read visible text from a local raster image file using native OS OCR. */
export async function readImageFileText(filePath: string): Promise<string> {
  const clean = filePath.trim();
  if (!clean) return "";
  try {
    const info = await stat(clean);
    if (!info.isFile() || info.size <= 0 || info.size > MAX_LOCAL_OCR_BYTES) return "";
    const bytes = await readFile(clean);
    if (!rasterExtension(bytes)) return "";
    const reads = await readRasterBatch([{ id: "image", bytes }]);
    return reads.get("image") ?? "";
  } catch {
    return "";
  }
}

function collectPictures(messages: readonly { images?: ChatImage[] }[]): ChatImage[] {
  const pictures: ChatImage[] = [];
  for (const message of messages) {
    for (const image of message.images ?? []) {
      if (isPicture(image) || (image.derivedImages ?? []).some((frame) => frame.data)) pictures.push(image);
      for (const frame of image.derivedImages ?? []) {
        if (frame.data) pictures.push(frame);
      }
    }
  }
  return pictures;
}

/** Reads for a text-only turn. Vision turns skip this and keep the pixels. */
export async function readImagesForTextModel(
  messages: readonly { images?: ChatImage[] }[],
  inputs?: { images?: boolean },
): Promise<Map<string, string>> {
  if (inputs?.images !== false) return new Map();
  const items: Array<{ id: string; bytes: Buffer }> = [];
  const seen = new Set<string>();
  for (const image of collectPictures(messages)) {
    if (items.length >= MAX_READS) break;
    if (!image.id || seen.has(image.id)) continue;
    const bytes = bytesOf(image);
    if (!bytes) continue;
    seen.add(image.id);
    items.push({ id: image.id, bytes });
  }
  if (items.length === 0) return new Map();
  return readRasterBatch(items);
}

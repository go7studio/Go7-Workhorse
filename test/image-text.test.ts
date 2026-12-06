import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { readRasterBatch } from "../electron/image-text";
import { chooseImageReads, normalizeImageRead } from "../src/lib/image-text";

const execFileAsync = promisify(execFile);

test("image reads keep each script and drop a second copy of the same line", () => {
  const merged = chooseImageReads([
    { language: "en-US", text: "The quick brown fox jumps" },
    { language: "en-US", text: "The quick brown fox jumps" },
    { language: "ru", text: "Быстрая бурая лиса" },
    { language: "es", text: "х" },
  ]);
  assert.match(merged, /quick brown fox/);
  assert.match(merged, /бурая лиса/);
  assert.equal(merged.match(/quick brown fox/g)?.length, 1);
});

test("image reads keep two Latin languages when the words do not overlap", () => {
  const merged = chooseImageReads([
    { language: "en-US", text: "The quick brown fox jumps" },
    { language: "es-ES", text: "El zorro marron salta lejos" },
  ]);
  assert.match(merged, /brown fox/);
  assert.match(merged, /zorro marron/);
});

test("image reads collapse blank lines and a repeated line", () => {
  assert.equal(normalizeImageRead("  Gate 14  \n\nGate 14\nFox\n"), "Gate 14\nFox");
});

const RENDER = `
param([string]$Folder)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$manifest = New-Object System.Collections.Generic.List[object]
function Draw-Card([string]$Id, [string]$FontName, [string[]]$Lines, [double]$Size, [bool]$Dark) {
  $family = $null
  try { $family = New-Object System.Drawing.FontFamily $FontName } catch { return }
  $font = $null
  $bmp = $null
  $g = $null
  try {
    $font = [System.Drawing.Font]::new($family, [single]$Size, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $bmp = New-Object System.Drawing.Bitmap 1280, ([int](80 + $Lines.Length * ($Size + 28)))
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAlias
    $bg = if ($Dark) { [System.Drawing.Color]::FromArgb(27, 16, 48) } else { [System.Drawing.Color]::White }
    $g.Clear($bg)
    $brush = if ($Dark) { [System.Drawing.Brushes]::White } else { [System.Drawing.Brushes]::Black }
    $y = 36
    foreach ($line in $Lines) {
      $g.DrawString($line, $font, $brush, 28, $y)
      $y += ($Size + 28)
    }
    $dest = Join-Path $Folder ($Id + '.png')
    $bmp.Save($dest, [System.Drawing.Imaging.ImageFormat]::Png)
    $hard = @('Impact', 'Segoe Script', 'Ink Free') -contains $FontName
    $manifest.Add([pscustomobject]@{ id = $Id; font = $FontName; dark = $Dark; hard = $hard; lines = $Lines })
  } finally {
    if ($g) { $g.Dispose() }
    if ($bmp) { $bmp.Dispose() }
    if ($font) { $font.Dispose() }
    if ($family) { $family.Dispose() }
  }
}
$en = @('Gate 14 The quick brown fox jumps')
$ruCodes = @(
  0x0411,0x044B,0x0441,0x0442,0x0440,0x0430,0x044F,0x0020,
  0x0431,0x0443,0x0440,0x0430,0x044F,0x0020,
  0x043B,0x0438,0x0441,0x0430
)
$ruLine = -join ($ruCodes | ForEach-Object { [char]$_ })
$ru = @($ruLine)
$body = @(
  'Segoe UI','Arial','Times New Roman','Calibri','Consolas','Georgia','Verdana','Tahoma','Cambria','Courier New'
)
$extra = @(
  'Comic Sans MS','Impact','Trebuchet MS','Candara','Constantia','Corbel','Palatino Linotype','Bahnschrift','Franklin Gothic Medium','Segoe Print','Segoe Script','Ink Free'
)
$n = 0
foreach ($name in $body) { Draw-Card ("b" + $n) $name $en 36 $false; $n += 1 }
foreach ($name in $extra) { Draw-Card ("x" + $n) $name $en 36 $false; $n += 1 }
Draw-Card 'dark' 'Segoe UI' $en 36 $true
Draw-Card 'small' 'Segoe UI' $en 16 $false
Draw-Card 'large' 'Segoe UI' $en 56 $false
foreach ($name in @('Segoe UI','Times New Roman','Arial','Calibri','Georgia')) {
  Draw-Card ("r" + $n) $name $ru 40 $false
  $n += 1
}
Draw-Card 'mix' 'Segoe UI' @($en[0], $ruLine) 36 $false
$languages = @()
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
  $languages = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { [string]$_.LanguageTag })
} catch {
  $languages = @()
}
$json = @{ cards = $manifest; languages = $languages } | ConvertTo-Json -Compress -Depth 4
[System.IO.File]::WriteAllText((Join-Path $Folder 'manifest.json'), $json, (New-Object System.Text.UTF8Encoding $false))
`;

test("Windows OCR reads body fonts, dark type, and installed languages", { skip: process.platform !== "win32" }, async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), "workhorse-ocr-cards-"));
  try {
    const script = path.join(folder, "draw.ps1");
    await writeFile(script, RENDER, "utf8");
    await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, folder], {
      windowsHide: true,
      timeout: 30_000,
    });
    const manifest = JSON.parse(await readFile(path.join(folder, "manifest.json"), "utf8")) as {
      cards?: Array<{ id: string; font: string; dark: boolean; hard?: boolean; lines: string[] }> | { id: string; font: string; dark: boolean; hard?: boolean; lines: string[] };
      languages?: string[] | string;
    };
    const cards = Array.isArray(manifest.cards) ? manifest.cards : manifest.cards ? [manifest.cards] : [];
    const languages = Array.isArray(manifest.languages)
      ? manifest.languages
      : manifest.languages
        ? [manifest.languages]
        : [];
    const russianInstalled = languages.some((tag) => /^ru(-|$)/i.test(String(tag)));
    assert.ok(cards.length >= 8, `expected the common fonts to be installed, drew ${cards.length}`);
    const items = [];
    for (const card of cards) {
      items.push({ id: card.id, bytes: await readFile(path.join(folder, `${card.id}.png`)) });
    }
    const reads = await readRasterBatch(items);
    const misses: string[] = [];
    const extras: string[] = [];
    for (const card of cards) {
      const text = reads.get(card.id) ?? "";
      const lines = Array.isArray(card.lines) ? card.lines : [String(card.lines ?? "")];
      const needFox = lines.some((line) => /fox/i.test(line));
      // A two-script card keeps the Latin line. The Russian cards cover Cyrillic.
      // On one bitmap the Russian recognizer often redraws that line as Latin lookalikes.
      const needRu = russianInstalled && card.id !== "mix" && lines.some((line) => /лиса/.test(line));
      const foxOk = !needFox || (/fox/i.test(text) && /jumps/i.test(text));
      const digitOk = !needFox || card.id.startsWith("x") || /14/.test(text);
      const ruOk = !needRu || /лис/.test(text);
      const detail = `${card.id} ${card.font}${card.dark ? " dark" : ""} -> ${text.replace(/\s+/g, " ").slice(0, 90)}`;
      if (card.hard) continue;
      if (card.id.startsWith("x")) {
        if (!foxOk) extras.push(detail);
        continue;
      }
      if (!foxOk || !digitOk || !ruOk) misses.push(detail);
    }
    assert.deepEqual(misses, [], `body fonts and languages missed:\n${misses.join("\n")}`);
    assert.ok(extras.length <= 2, `too many extra fonts missed:\n${extras.join("\n")}`);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

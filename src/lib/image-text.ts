/** How much of a picture's text is allowed into a prompt that cannot see pixels. */
export const IMAGE_TEXT_MAX_CHARS = 6000;

export type ImageLanguageRead = { language: string; text: string };

const SCRIPTS: ReadonlyArray<{ id: string; pattern: RegExp }> = [
  { id: "han", pattern: /\p{Script=Han}/u },
  { id: "hiragana", pattern: /\p{Script=Hiragana}/u },
  { id: "katakana", pattern: /\p{Script=Katakana}/u },
  { id: "hangul", pattern: /\p{Script=Hangul}/u },
  { id: "cyrillic", pattern: /\p{Script=Cyrillic}/u },
  { id: "arabic", pattern: /\p{Script=Arabic}/u },
  { id: "hebrew", pattern: /\p{Script=Hebrew}/u },
  { id: "thai", pattern: /\p{Script=Thai}/u },
  { id: "greek", pattern: /\p{Script=Greek}/u },
  { id: "latin", pattern: /\p{Script=Latin}/u },
];

/** Collapse a recognizer's lines. Duplicate lines and blank noise stay out. */
export function normalizeImageRead(raw: string): string {
  const seen = new Set<string>();
  const kept: string[] = [];
  let used = 0;
  for (const line of raw.replace(/\u0000/g, "").split(/\r?\n/)) {
    const clean = line.replace(/[ \t]+/g, " ").trim();
    if (!clean) continue;
    const key = clean.toLocaleLowerCase();
    if (seen.has(key)) continue;
    if (used + clean.length > IMAGE_TEXT_MAX_CHARS) break;
    seen.add(key);
    kept.push(clean);
    used += clean.length + 1;
  }
  return kept.join("\n");
}

function lettersOf(text: string, pattern: RegExp): number {
  return text.match(new RegExp(pattern.source, "gu"))?.length ?? 0;
}

function letterCount(text: string): number {
  return text.match(/\p{L}/gu)?.length ?? 0;
}

function wordsOf(text: string): Set<string> {
  return new Set(
    text
      .toLocaleLowerCase()
      .split(/\s+/)
      .map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
      .filter((word) => word.length >= 3),
  );
}

/** 1 when the shorter line is already inside the longer one. */
function sharedRatio(a: string, b: string): number {
  const left = wordsOf(a);
  const right = wordsOf(b);
  if (left.size === 0 || right.size === 0) return 1;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / Math.min(left.size, right.size);
}

/**
 * Each installed recognizer reads the same picture. Keep a read when it adds
 * a script or a language the stronger read does not already contain, so an
 * English line and a Russian line both survive.
 */
export function chooseImageReads(reads: readonly ImageLanguageRead[]): string {
  const rows = reads
    .map((row) => normalizeImageRead(row.text))
    .filter((text) => letterCount(text) >= 4);
  const byScript = new Map<string, string[]>();
  for (const text of rows) {
    const all = letterCount(text);
    let dominant: { id: string; letters: number } | undefined;
    for (const script of SCRIPTS) {
      const letters = lettersOf(text, script.pattern);
      // A mixed garbage read is not a second language. A real Russian or
      // English line is almost entirely its own script.
      if (letters < 4 || letters / all < 0.7) continue;
      if (!dominant || letters > dominant.letters) dominant = { id: script.id, letters };
    }
    if (!dominant) continue;
    const list = byScript.get(dominant.id) ?? [];
    list.push(text);
    byScript.set(dominant.id, list);
  }
  const chosen: string[] = [];
  for (const script of SCRIPTS) {
    const ranked = [...(byScript.get(script.id) ?? [])].sort((a, b) => letterCount(b) - letterCount(a));
    const kept: string[] = [];
    for (const text of ranked) {
      if (kept.some((prior) => sharedRatio(prior, text) >= 0.5)) continue;
      kept.push(text);
    }
    chosen.push(...kept);
  }
  return normalizeImageRead(chosen.join("\n"));
}

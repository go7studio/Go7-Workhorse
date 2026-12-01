import type { ChatImage, TaskDomain } from "./types";

/**
 * Does this prompt look like it is about code? One definition serves two
 * rules: the quick tier must not swallow a short-but-codey ask, and the
 * domain tie-break should send code work to models strong at it.
 */
export function looksCodey(text: string): boolean {
  return (
    /```/.test(text) ||
    /\b[\w./-]+\.(ts|tsx|js|jsx|mjs|py|go|rs|rb|java|cs|cpp|cc|h|swift|kt|gd|sql|sh|bash|yml|yaml|toml|json)\b/i.test(text) ||
    /\b(function|class|import|const|async|await|struct|enum|interface|typedef|regex|compile|typecheck|stack trace|traceback|segfault|null pointer|exception|unit test|test suite|lint|refactor|implement|component|api|endpoint|mutex|thread|queue|algorithm)\b/i.test(text) ||
    // A language, framework or engine named in the ask is code work even when no code word is.
    /\b(typescript|javascript|python|rust|golang|kotlin|react|vue|svelte|node\.?js|electron|gdscript|godot|css|html|frontend|backend|codebase|repo|repository)\b/i.test(text) ||
    /=>|::|\(\)|\{\}|\[\]/.test(text)
  );
}

/** Ask to *produce* an image from text. Conservative: generation verb + image noun. */
export function detectsImageGenerationIntent(prompt: string): boolean {
  const text = prompt.trim().toLowerCase();
  if (!text) return false;
  if (
    /\b(analy[sz]e|describe|explain|inspect|review|ocr|transcribe|caption|what(?:'s| is)|tell me about)\b/.test(text) &&
    /\b(image|picture|photo|screenshot|illustration|drawing)\b/.test(text)
  ) {
    return false;
  }
  const imageNoun = /\b(image|picture|illustration|photo|drawing|artwork)\b/.test(text);
  if (!imageNoun) return false;
  return (
    /\b(generate|create|draw|imagine|paint|render|sketch)\b/.test(text) ||
    /\bmake\b[\s\S]{0,40}\b(image|picture|illustration|photo|drawing|artwork)\b/.test(text)
  );
}

/**
 * The ask's deliverable is prose for people. A release note that names the
 * function it announces is still a release note: without this, one mention of
 * `src/stats.mjs` sent a writing slice to the coding ranking.
 */
export function asksForProse(text: string): boolean {
  if (/```/.test(text)) return false;
  if (/\b(implement|refactor|debug|fix the|fix a|unit tests?|test suite|compile|typecheck)\b/i.test(text)) return false;
  return /\b(release notes?|changelog entry|blog post|announcement|newsletter|press release|marketing copy|tagline|friendly tone|plain language|under \d+ words)\b/i.test(text);
}

/** What the prompt is mostly about. Explicit request fields win over inference. */
export function inferTaskDomain(prompt: string, attachments: ChatImage[] = []): TaskDomain {
  const text = prompt.trim();
  if (!text && attachments.length === 0) return "general";
  if (asksForProse(text)) return "writing";
  if (looksCodey(text)) return "coding";
  const lower = text.toLowerCase();
  if (detectsImageGenerationIntent(text)) return "image-generation";
  if (
    /\b(computer[- ]use|browser automation|desktop automation|open (?:chrome|safari|firefox|the browser|the app)|click (?:on|the)|fill out|submit (?:the )?form|navigate to|scroll down|take a screenshot and click|log ?in to)\b/.test(
      lower,
    )
  ) {
    return "computer-use";
  }
  if (/\b(csv|sql|spreadsheet|dataset|dashboard|pivot|rows|columns|chart|plot|histogram|median|regression|analy[sz]e the (data|numbers))\b/.test(lower)) {
    return "data";
  }
  if (
    /\b(research|investigate|compare (?:the |top |pricing|options|tools|vendors|models)|competitors?|market analysis|deep dive|fact[- ]check|look up|literature review|find sources|benchmark comparison)\b/.test(
      lower,
    )
  ) {
    return "research";
  }
  if (
    attachments.some((item) => item.kind === "image") ||
    /\b(screenshots?|mockups?|illustration|figma|visual|pixel|artwork|storyboard)\b/.test(lower)
  ) {
    return "visual";
  }
  if (/\b(write|draft|rewrite|blog|article|essay|email|newsletter|copy|caption|tagline|announcement|readme|docs?|documentation|prose|tone|headline|post)\b/.test(lower)) {
    return "writing";
  }
  return "general";
}

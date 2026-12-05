import { isCitedAbsolutePath, looksLikeSourceFile, stripPathSizeSuffix } from "./project-edits";

export type EditFieldState = {
  value: string;
  selectionStart: number;
  selectionEnd: number;
  disabled?: boolean;
  readOnly?: boolean;
};

export type EditMenuAction = "cut" | "copy" | "paste" | "selectAll";

export const EDIT_MENU_ITEMS: { id: EditMenuAction; label: string }[] = [
  { id: "copy", label: "Copy" },
  { id: "cut", label: "Cut" },
  { id: "paste", label: "Paste" },
  { id: "selectAll", label: "Select All" },
];

/** The menu shows the keys this computer actually uses. Ctrl+C is not Copy on a Mac. */
export function editMenuShortcut(id: EditMenuAction, mac: boolean): string {
  const key = id === "copy" ? "C" : id === "cut" ? "X" : id === "paste" ? "V" : "A";
  return mac ? `⌘${key}` : `Ctrl+${key}`;
}

export function editMenuIsMac(platform: string): boolean {
  return /Mac|iPhone|iPad/.test(platform);
}

export function selectedText(field: Pick<EditFieldState, "value" | "selectionStart" | "selectionEnd">): string {
  const start = Math.max(0, Math.min(field.selectionStart, field.selectionEnd));
  const end = Math.max(field.selectionStart, field.selectionEnd);
  return field.value.slice(start, end);
}

export function isFieldEditable(field: Pick<EditFieldState, "disabled" | "readOnly">): boolean {
  return !field.disabled && !field.readOnly;
}

export function canCut(field: EditFieldState): boolean {
  return isFieldEditable(field) && selectedText(field).length > 0;
}

export function canCopy(field: EditFieldState): boolean {
  return selectedText(field).length > 0;
}

export function canPaste(field: EditFieldState): boolean {
  return isFieldEditable(field);
}

export function canSelectAll(field: EditFieldState): boolean {
  return field.value.length > 0;
}

export function applyCut(field: EditFieldState): { value: string; caret: number; cut: string } {
  const start = Math.min(field.selectionStart, field.selectionEnd);
  const end = Math.max(field.selectionStart, field.selectionEnd);
  const cut = field.value.slice(start, end);
  return {
    value: field.value.slice(0, start) + field.value.slice(end),
    caret: start,
    cut,
  };
}

/** A denied clipboard read must not become an empty paste that deletes the selection. */
export async function readClipboardText(read: (() => Promise<string>) | undefined): Promise<string | null> {
  if (!read) return null;
  try {
    return await read();
  } catch {
    return null;
  }
}

/** Null or an empty read leaves the selection alone. */
export function clipboardInsert(text: string | null): string | null {
  if (text == null || text.length === 0) return null;
  return text;
}

export function applyPaste(field: EditFieldState, text: string): { value: string; caret: number } {
  const start = Math.min(field.selectionStart, field.selectionEnd);
  const end = Math.max(field.selectionStart, field.selectionEnd);
  return {
    value: field.value.slice(0, start) + text + field.value.slice(end),
    caret: start + text.length,
  };
}

export function applySelectAll(field: Pick<EditFieldState, "value">): { start: number; end: number } {
  return { start: 0, end: field.value.length };
}

export function clampMenuPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  viewportW: number,
  viewportH: number,
  pad = 8,
): { x: number; y: number } {
  const nextX = Math.min(Math.max(pad, x), Math.max(pad, viewportW - width - pad));
  const nextY = Math.min(Math.max(pad, y), Math.max(pad, viewportH - height - pad));
  return { x: nextX, y: nextY };
}

export function isTextEditElement(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) return true;
  if (!(el instanceof HTMLInputElement)) return false;
  const type = (el.type || "text").toLowerCase();
  return !["button", "submit", "reset", "checkbox", "radio", "file", "color", "range", "hidden", "image"].includes(type);
}

export type FileMenuAction = "attach" | "openWorkhorse" | "openDefault" | "reveal" | "copyPath" | "copySelection";

export type FileMenuItem = {
  id: FileMenuAction;
  label: string;
  shortcut?: string;
  separatorBefore?: boolean;
};

export type FileContextTarget = {
  rawPath: string;
  roots: string[];
  folder: string;
  openable: boolean;
  isHtml?: boolean;
  pageSelected: string;
  onOpen?: () => void;
  onAttach?: () => void;
};

export const FILE_CONTEXT_MENU_EVENT = "workhorse-file-context-menu";

export type FileContextMenuRequest = FileContextTarget & { x: number; y: number };

export function editMenuIsWindows(platform: string): boolean {
  return /^Win/i.test(platform);
}

export function revealInOsLabel(platform: string): string {
  if (editMenuIsMac(platform)) return "Show in Finder";
  if (editMenuIsWindows(platform)) return "Show in Explorer";
  return "Show in Files";
}

export function buildFileMenuItems(options: {
  canAttach: boolean;
  canOpenInWorkhorse: boolean;
  isHtml?: boolean;
  hasSelection: boolean;
  platform: string;
}): FileMenuItem[] {
  const items: FileMenuItem[] = [];
  if (options.canAttach) items.push({ id: "attach", label: "Attach as context" });
  if (options.canOpenInWorkhorse) items.push({ id: "openWorkhorse", label: "Open in Workhorse" });
  items.push({ id: "openDefault", label: options.isHtml ? "Open in browser" : "Open in default app" });
  items.push({ id: "reveal", label: revealInOsLabel(options.platform) });
  items.push({ id: "copyPath", label: "Copy path" });
  if (options.hasSelection) {
    items.push({
      id: "copySelection",
      label: "Copy",
      shortcut: editMenuShortcut("copy", editMenuIsMac(options.platform)),
      separatorBefore: true,
    });
  }
  return items;
}

const STANDALONE_FILE_EXT =
  /\.(db|sqlite|sqlite3|xlsx|xls|csv|tsv|pdf|docx|doc|pptx|ppt|zip|tar|gz|tgz|7z|rar|png|jpg|jpeg|webp|gif|svg|ico|mp4|mov|webm|mkv|mp3|wav|m4a|flac|ogg|glb|gltf|obj|fbx|blend|parquet|feather|arrow|pkl|pt|pth|onnx|safetensors|rtf|pages|numbers|key|psd|ai|fig|sketch|apk|ipa|wasm)$/i;

const SHELL_OPERATORS = /[|;&<>$()]/;

/** True for inline code or local links that name a file or folder path rather than an expression or URL. */
export function looksLikeInlineFilePath(value: string): boolean {
  const cleaned = stripPathSizeSuffix(value.trim().replace(/^[`'"]+|[`'"]+$/g, ""));
  if (!cleaned || /[\r\n]/.test(cleaned)) return false;
  if (/^(?:https?|mailto):/i.test(cleaned)) return false;
  const text = cleaned.replace(/^file:\/\//i, "");
  if (!text || SHELL_OPERATORS.test(text)) return false;
  const citedAbs = isCitedAbsolutePath(text);
  if (!citedAbs && /\s/.test(text)) return false;
  if (looksLikeSourceFile(text)) return true;
  if (citedAbs) return true;
  if ((text.includes("/") || text.includes("\\")) && /[A-Za-z]/.test(text)) {
    const parts = text.split(/[\\/]/).filter(Boolean);
    if (parts.length >= 2 || /[\\/]$/.test(text)) return true;
  }
  return STANDALONE_FILE_EXT.test(text);
}

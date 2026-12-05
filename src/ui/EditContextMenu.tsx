import { Fragment, useEffect, useRef, useState } from "react";
import { copyText } from "../lib/copy-text";
import {
  applyCut,
  applyPaste,
  applySelectAll,
  buildFileMenuItems,
  canCopy,
  canCut,
  canPaste,
  canSelectAll,
  clampMenuPosition,
  clipboardInsert,
  EDIT_MENU_ITEMS,
  editMenuIsMac,
  editMenuShortcut,
  FILE_CONTEXT_MENU_EVENT,
  isTextEditElement,
  readClipboardText,
  selectedText,
  type EditFieldState,
  type EditMenuAction,
  type FileContextMenuRequest,
  type FileContextTarget,
  type FileMenuAction,
  type FileMenuItem,
} from "../lib/edit-menu";
import { editSearchRoots } from "../lib/project-edits";

type EditMenuState = {
  kind: "edit";
  x: number;
  y: number;
  field: HTMLInputElement | HTMLTextAreaElement | null;
  start: number;
  end: number;
  snapshot: EditFieldState;
  pageSelected: string;
};

type FileMenuState = {
  kind: "file";
  x: number;
  y: number;
  target: FileContextTarget;
};

type MenuState = EditMenuState | FileMenuState;

function fieldState(el: HTMLInputElement | HTMLTextAreaElement): EditFieldState {
  return {
    value: el.value,
    selectionStart: el.selectionStart ?? el.value.length,
    selectionEnd: el.selectionEnd ?? el.value.length,
    disabled: el.disabled,
    readOnly: el.readOnly,
  };
}

function resolveField(target: EventTarget | null): HTMLInputElement | HTMLTextAreaElement | null {
  if (!(target instanceof Element)) return null;
  if (isTextEditElement(target)) return target;
  const composer = target.closest(".composer");
  const inComposer = composer?.querySelector("textarea");
  if (inComposer && isTextEditElement(inComposer)) return inComposer;
  const nested = target.closest("textarea, input");
  return isTextEditElement(nested) ? nested : null;
}

function writeField(el: HTMLInputElement | HTMLTextAreaElement, value: string, caret: number) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.focus();
  el.setSelectionRange(caret, caret);
}

export function EditContextMenu() {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const open = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      const field = resolveField(event.target);
      const pageSelected = window.getSelection()?.toString() ?? "";
      if (!field && !pageSelected) return;
      event.preventDefault();
      const snapshot = field
        ? fieldState(field)
        : { value: pageSelected, selectionStart: 0, selectionEnd: pageSelected.length };
      const nextMenu: EditMenuState = {
        kind: "edit",
        x: event.clientX,
        y: event.clientY,
        field,
        start: snapshot.selectionStart,
        end: snapshot.selectionEnd,
        snapshot,
        pageSelected: field ? selectedText(snapshot) : pageSelected,
      };
      setActive(0);
      setMenu(nextMenu);
    };
    const openFile = (event: Event) => {
      const detail = (event as CustomEvent<FileContextMenuRequest>).detail;
      if (!detail?.rawPath) return;
      setActive(0);
      setMenu({
        kind: "file",
        x: detail.x,
        y: detail.y,
        target: detail,
      });
    };
    document.addEventListener("contextmenu", open);
    window.addEventListener(FILE_CONTEXT_MENU_EVENT, openFile);
    return () => {
      document.removeEventListener("contextmenu", open);
      window.removeEventListener(FILE_CONTEXT_MENU_EVENT, openFile);
    };
  }, []);

  const resolveTargetPath = async (target: FileContextTarget): Promise<string> => {
    const resolver = window.workhorse?.resolveFile;
    if (!resolver) return target.rawPath;
    const resolved = await resolver(target.rawPath, editSearchRoots(target.roots, target.folder)).catch(() => null);
    return resolved || target.rawPath;
  };

  const runFileAction = async (action: FileMenuAction, target: FileContextTarget) => {
    setMenu(null);
    if (action === "attach") {
      target.onAttach?.();
      return;
    }
    if (action === "openWorkhorse") {
      target.onOpen?.();
      return;
    }
    if (action === "copySelection") {
      if (target.pageSelected) await copyText(target.pageSelected);
      return;
    }
    const resolved = await resolveTargetPath(target);
    if (action === "copyPath") {
      await copyText(resolved);
      return;
    }
    if (action === "reveal") {
      await window.workhorse?.deskRevealLocalPath?.(resolved);
      return;
    }
    if (action === "openDefault") {
      if (target.isHtml && window.workhorse?.openLocalHtml) {
        const opened = await window.workhorse.openLocalHtml(resolved);
        if (opened) return;
      }
      if (window.workhorse?.deskOpenLocalFile) {
        await window.workhorse.deskOpenLocalFile(resolved);
      } else {
        await window.workhorse?.deskRevealLocalPath?.(resolved);
      }
    }
  };

  const run = async (action: EditMenuAction, current: EditMenuState) => {
    const field = current.field;
    if (field && document.contains(field)) {
      field.focus();
      field.setSelectionRange(current.start, current.end);
      const live = { ...fieldState(field), selectionStart: current.start, selectionEnd: current.end };
      if (action === "cut" && canCut(live)) {
        const next = applyCut(live);
        await navigator.clipboard?.writeText(next.cut).catch(() => undefined);
        writeField(field, next.value, next.caret);
      } else if (action === "copy" && canCopy(live)) {
        await navigator.clipboard?.writeText(selectedText(live)).catch(() => undefined);
      } else if (action === "paste" && canPaste(live)) {
        const read = navigator.clipboard ? () => navigator.clipboard.readText() : undefined;
        const text = clipboardInsert(await readClipboardText(read));
        if (text !== null) {
          const next = applyPaste(live, text);
          writeField(field, next.value, next.caret);
        }
      } else if (action === "selectAll" && canSelectAll(live)) {
        const next = applySelectAll(live);
        field.focus();
        field.setSelectionRange(next.start, next.end);
      }
    } else if (action === "copy" && current.pageSelected) {
      await navigator.clipboard?.writeText(current.pageSelected).catch(() => undefined);
    }
    setMenu(null);
  };

  useEffect(() => {
    if (!menu) return;
    const frame = window.requestAnimationFrame(() => {
      const node = box.current;
      if (!node) return;
      const next = clampMenuPosition(
        menu.x,
        menu.y,
        node.offsetWidth,
        node.offsetHeight,
        window.innerWidth,
        window.innerHeight,
      );
      if (next.x !== menu.x || next.y !== menu.y) setMenu((current) => (current ? { ...current, ...next } : current));
    });
    const close = (event: Event) => {
      if (event instanceof MouseEvent && box.current?.contains(event.target as Node)) return;
      setMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMenu(null);
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const enabled = menu.kind === "file" ? fileMenuItems(menu.target) : visibleMenuItems(menu);
        if (enabled.length === 0) return;
        const delta = event.key === "ArrowDown" ? 1 : -1;
        setActive((active + delta + enabled.length) % enabled.length);
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        if (menu.kind === "file") {
          const item = fileMenuItems(menu.target)[active];
          if (item) void runFileAction(item.id, menu.target);
        } else {
          const item = visibleMenuItems(menu)[active];
          if (item) void run(item.id, menu);
        }
      }
    };
    window.addEventListener("mousedown", close, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("mousedown", close, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [menu, active]);

  if (!menu) return null;

  return (
    <div
      ref={box}
      className="edit-menu"
      role="menu"
      style={{ left: menu.x, top: menu.y }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {menu.kind === "file"
        ? fileMenuItems(menu.target).map((item, index) => (
            <Fragment key={item.id}>
              {item.separatorBefore ? <div className="edit-menu-sep" role="separator" /> : null}
              <button
                type="button"
                role="menuitem"
                className={index === active ? "active" : undefined}
                onMouseEnter={() => setActive(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void runFileAction(item.id, menu.target)}
              >
                <span>{item.label}</span>
                {item.shortcut ? <kbd>{item.shortcut}</kbd> : null}
              </button>
            </Fragment>
          ))
        : visibleMenuItems(menu).map((item, index) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className={index === active ? "active" : undefined}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void run(item.id, menu)}
            >
              <span>{item.label}</span>
              <kbd>{editMenuShortcut(item.id, editMenuIsMac(navigator.platform))}</kbd>
            </button>
          ))}
    </div>
  );
}

function fileMenuItems(target: FileContextTarget): FileMenuItem[] {
  return buildFileMenuItems({
    canAttach: Boolean(target.onAttach),
    canOpenInWorkhorse: Boolean(target.openable && target.onOpen),
    isHtml: target.isHtml,
    hasSelection: target.pageSelected.length > 0,
    platform: navigator.platform,
  });
}

function visibleMenuItems(menu: EditMenuState) {
  return EDIT_MENU_ITEMS.filter((item) => enabledAction(menu, item.id));
}

function enabledAction(menu: EditMenuState, action: EditMenuAction): boolean {
  if (menu.field) {
    const field = { ...menu.snapshot, selectionStart: menu.start, selectionEnd: menu.end };
    if (action === "cut") return canCut(field);
    if (action === "copy") return canCopy(field);
    if (action === "paste") return canPaste(field);
    return canSelectAll(field);
  }
  return action === "copy" && menu.pageSelected.length > 0;
}

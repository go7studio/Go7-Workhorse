import type { BrowserWindow } from "electron";
import { lstat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

type Target = Pick<BrowserWindow, "isMinimized" | "isFocused" | "getNativeWindowHandle" | "getTitle"> & {
  webContents: Pick<BrowserWindow["webContents"], "isDestroyed" | "getBackgroundThrottling" |
    "setBackgroundThrottling" | "invalidate" | "capturePage">;
};

// The caller checks both the executable and the install channel. No path or
// pixel data crosses the bridge. The local operator arms each frame separately.
export function devRecording(win: Target, directory?: string, leaseMs = 20_000) {
  const contents = win.webContents;
  let timer: NodeJS.Timeout | undefined;
  let restore = false;
  let busy = false;
  let generation = 0;

  function end() {
    generation++;
    clearTimeout(timer);
    timer = undefined;
    if (restore && !contents.isDestroyed()) contents.setBackgroundThrottling(true);
    restore = false;
  }

  function begin() {
    if (!timer) {
      restore = contents.getBackgroundThrottling();
      if (restore) contents.setBackgroundThrottling(false);
    }
    clearTimeout(timer);
    timer = setTimeout(end, leaseMs);
    timer.unref();
    contents.invalidate();
  }

  function inBackground() {
    return !contents.isDestroyed() && win.isMinimized() && !win.isFocused() && win.getTitle() === "Workhorse DEV";
  }

  async function frame() {
    if (busy || !timer || !directory || !path.isAbsolute(directory) || !inBackground()) {
      throw new Error("No background capture");
    }
    busy = true;
    const current = generation;
    try {
      const request = path.join(directory, "frame.request");
      const root = await lstat(directory);
      if (!root.isDirectory() || root.isSymbolicLink()) throw new Error("Invalid capture directory");
      const permit = await lstat(request);
      if (!permit.isFile() || permit.size || Math.abs(Date.now() - permit.mtimeMs) > 5000) {
        throw new Error("Expected a fresh local request");
      }
      await unlink(request);
      if (current !== generation || !inBackground()) throw new Error("Recording ended");
      begin();
      const handle = win.getNativeWindowHandle();
      const hwnd = handle.length === 8 ? handle.readBigUInt64LE().toString() : handle.readUInt32LE().toString();
      const image = await contents.capturePage(undefined, { stayHidden: true, stayAwake: false });
      if (current !== generation || !inBackground() || image.isEmpty()) throw new Error("No background frame");
      const { width, height } = image.getSize();
      if (width < 320 || height < 200) throw new Error("Incomplete frame");
      await writeFile(path.join(directory, "frame.png"), image.toPNG(), { flag: "wx", mode: 0o600 });
      return { pid: process.pid, hwnd, title: win.getTitle(), minimized: true, activated: false, width, height };
    } finally {
      busy = false;
    }
  }

  return { begin, end, frame };
}

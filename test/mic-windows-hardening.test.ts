import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { listWindowsMics, pauseMacDictation, startMacDictation, stopMacDictation } from "../electron/mac-dictation";
import { requestMicrophoneAccess } from "../electron/mic-host";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function fakeChildProcess() {
  const proc = new EventEmitter() as EventEmitter & {
    stdin: PassThrough;
    stdout: PassThrough;
    stderr: PassThrough;
    pid: number;
    exitCode: number | null;
    killed: boolean;
    kill: () => boolean;
  };
  proc.stdin = new PassThrough();
  proc.stdout = new PassThrough();
  proc.stderr = new PassThrough();
  proc.pid = 424242;
  proc.exitCode = null;
  proc.killed = false;
  proc.kill = () => {
    proc.killed = true;
    proc.exitCode = 0;
    proc.emit("close", 0, null);
    return true;
  };
  return proc;
}

test("windows-dictation.cs stays strict C# 5 compatible (.NET Framework 4.8 csc.exe)", () => {
  const cs = readFileSync(path.join(ROOT, "electron", "windows-dictation.cs"), "utf8");
  assert.doesNotMatch(cs, /\?\./, "C# 6 null-conditional operator ?. is unsupported");
  assert.doesNotMatch(cs, /\$"/, "C# 6 string interpolation is unsupported");
  assert.doesNotMatch(cs, /\bout\s+var\b/, "C# 7 inline out var is unsupported");
  assert.doesNotMatch(cs, /\bnameof\s*\(/, "C# 6 nameof() is unsupported");

  assert.match(cs, /0x80070005/);
  assert.match(cs, /0x8889000A/);
  assert.match(cs, /0x88890004/);
  assert.match(cs, /bits == 24/);
  assert.match(cs, /extra >= 22/);
  assert.match(cs, /sampleBuf = new byte\[4\]/);
  assert.match(cs, /var a = i0 < 0 \? \(hasPrevious \? previous : mono\[0\]\)/);
  assert.match(cs, /if \(msg\.message == WM_QUIT\)[\s\S]{0,60}Stop\(\);/);
  assert.match(cs, /WasapiMics\.Choose\(rows, openDeviceId \?\? ""\)/);
  assert.match(cs, /WasapiMics\.ReadVolume\(openDeviceId, out endpointVol, out endpointMuted\)/);
});

test("mac-dictation queues concurrent listWindowsMics callers and suppresses error when paused", async () => {
  const child = fakeChildProcess();
  let written = "";
  child.stdin.on("data", (chunk) => {
    written += chunk.toString("utf8");
    if (written.includes("devices\n")) {
      queueMicrotask(() => {
        child.stdout.write(
          `${JSON.stringify({
            type: "devices",
            selected: "mic-usb",
            devices: [
              { id: "mic-usb", name: "USB Mic", default: false },
              { id: "mic-built", name: "Array Mic", default: true },
            ],
          })}\n`,
        );
      });
    }
  });
  const errors: string[] = [];
  const start = startMacDictation({
    platform: "win32",
    resourcesPath: "/nonexistent",
    appPath: ROOT,
    existsSync: (file) => file.endsWith("windows-dictation.exe"),
    spawnImpl: (() => child) as never,
    onLine: (line) => {
      if (line.type === "error") errors.push(line.message);
    },
  });
  assert.equal(start.ok, true);

  const [first, second] = await Promise.all([
    listWindowsMics({ platform: "win32", resourcesPath: "/nonexistent", appPath: ROOT }),
    listWindowsMics({ platform: "win32", resourcesPath: "/nonexistent", appPath: ROOT }),
  ]);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  if (first.ok && second.ok) {
    assert.equal(first.selected, "mic-usb");
    assert.equal(second.selected, "mic-usb");
  }

  pauseMacDictation();
  child.exitCode = 0;
  child.emit("close", 0, null);
  assert.deepEqual(errors, []);
  stopMacDictation();
});

test("Windows microphone access re-checks live privacy status even when sessionGranted is true", async () => {
  const opened: string[] = [];
  const denied = await requestMicrophoneAccess({
    platform: "win32",
    existsSync: () => false,
    getMediaAccessStatus: () => "denied",
    askForMediaAccess: async () => true,
    openExternal: (url) => {
      opened.push(url);
    },
    sessionGranted: true,
  });
  assert.equal(denied.granted, false);
  assert.equal(denied.status, "denied");
  assert.deepEqual(opened, ["ms-settings:privacy-microphone"]);

  const composer = readFileSync(path.join(ROOT, "src", "ui", "Composer.tsx"), "utf8");
  assert.match(composer, /const \[micDeviceId, setMicDeviceId\] = useState\(""\)/);
  assert.match(composer, /startingMicRef\.current = true/);
  assert.match(composer, /Microphone access is turned off in system privacy settings/);
});

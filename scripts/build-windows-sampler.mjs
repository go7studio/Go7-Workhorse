import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "win32") process.exit(0);
const root = fileURLToPath(new URL("../", import.meta.url));
const source = path.join(root, "electron", "windows-process-sample.cs");
const output = path.join(root, "build", "windows-process-sample.exe");
if (fs.existsSync(output) && fs.statSync(output).mtimeMs >= fs.statSync(source).mtimeMs) process.exit(0);

const csc = path.join(process.env.WINDIR || "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
fs.mkdirSync(path.dirname(output), { recursive: true });
execFileSync(csc, [
  "/nologo", "/optimize+", "/target:exe", "/reference:System.Management.dll", `/out:${output}`, source,
], { stdio: "inherit", windowsHide: true });

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { withDeskToolEnv, withoutWorkhorsePrivateEnv } from "./desk-path";
import { groupSpawnOptions, retryProcessStop, stopOwnedProcess, trackProcessGroup } from "./process-registry";
import type { StopResult } from "./owned-process";

export type TerminalEvent =
  | { type: "output"; sessionId: string; data: string }
  | { type: "exit"; sessionId: string; code: number | null };

type TerminalSlot = {
  cwd: string;
  child: ChildProcessWithoutNullStreams;
  stopping?: Promise<StopResult>;
  failure?: string;
};

function validCwd(cwd: string): boolean {
  if (!path.isAbsolute(cwd) || !fs.existsSync(cwd)) return false;
  try {
    return fs.statSync(cwd).isDirectory();
  } catch {
    return false;
  }
}

export class TerminalHost {
  private slots = new Map<string, TerminalSlot>();

  constructor(private readonly spawnShell: typeof spawn = spawn) {}

  start(sessionId: string, cwd: string, emit: (event: TerminalEvent) => void): { ok: boolean; message?: string; retryStop?: boolean } {
    const id = sessionId.trim();
    if (!id) return { ok: false, message: "Terminal needs a chat." };
    if (!validCwd(cwd)) return { ok: false, message: "Terminal folder is not available." };
    const existing = this.slots.get(id);
    if (existing?.stopping || existing?.failure) return { ok: false, retryStop: true, message: existing.failure || "Terminal is stopping." };
    if (existing && path.resolve(existing.cwd) === path.resolve(cwd) && !existing.child.killed) return { ok: true };
    if (existing) void this.stop(id);

    const windows = process.platform === "win32";
    const command = windows ? process.env.ComSpec?.trim() || "C:\\Windows\\System32\\cmd.exe" : process.env.SHELL?.trim() || "/bin/sh";
    const args = windows ? ["/d", "/q", "/k"] : ["-i"];
    try {
      const child = this.spawnShell(command, args, {
        cwd,
        // The same environment every vendor launch gets: the person's normal
        // login and PATH, without the desk's own bridge token, state paths or
        // vault-held vendor login. This shell was the one spawn on the desk
        // that skipped the filter, so `printenv WORKHORSE_BRIDGE_TOKEN` in the
        // built-in Terminal printed the credential that authenticates calls
        // into Workhorse.
        env: withDeskToolEnv(withoutWorkhorsePrivateEnv(process.env)),
        stdio: ["pipe", "pipe", "pipe"],
        // An interactive shell is the shortest route to a runaway on this desk:
        // whatever the person types starts under it. It leads its own group.
        ...groupSpawnOptions(),
      });
      trackProcessGroup(child, id, Date.now, "tree", "terminal");
      this.slots.set(id, { cwd, child });
      const output = (data: Buffer | string) => {
        if (this.slots.get(id)?.child === child) emit({ type: "output", sessionId: id, data: data.toString() });
      };
      child.stdout.on("data", output);
      child.stderr.on("data", output);
      child.stdin.on?.("error", (error) => output(`${error.message}${os.EOL}`));
      child.once("error", (error) => {
        output(`${error.message}${os.EOL}`);
        if (!child.pid && this.slots.get(id)?.child === child) {
          this.slots.delete(id);
          emit({ type: "exit", sessionId: id, code: null });
        }
      });
      child.once("exit", (code) => {
        // A restart in another folder stops this shell and starts the next one
        // under the same chat id. This exit landed a second and a half later,
        // and the pane said "Shell exited." over the shell that was running.
        const slot = this.slots.get(id);
        if (slot?.child !== child || slot.stopping || slot.failure) return;
        this.slots.delete(id);
        emit({ type: "exit", sessionId: id, code });
      });
      return { ok: true };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  }

  write(sessionId: string, text: string): { ok: boolean; message?: string } {
    const slot = this.slots.get(sessionId);
    if (slot?.stopping || slot?.failure) return { ok: false, message: slot.failure || "Terminal is stopping." };
    const child = slot?.child;
    if (!child?.stdin.writable) return { ok: false, message: "Terminal is not running." };
    child.stdin.write(text.endsWith("\n") ? text : `${text}${os.EOL}`);
    return { ok: true };
  }

  stop(sessionId: string): Promise<StopResult> {
    const slot = this.slots.get(sessionId);
    if (!slot) return Promise.resolve({ ok: false, message: "Terminal is not running." });
    if (slot.stopping) return slot.stopping;
    slot.stopping = stopOwnedProcess(slot.child).then(result => {
      slot.stopping = undefined;
      // An exited root with no observable descendants cannot be retried.
      // Preserve the warning for the caller, never signal a reused PID.
      if (result.ok || result.unverifiedExit) {
        if (this.slots.get(sessionId) === slot) this.slots.delete(sessionId);
      } else {
        slot.failure = result.message;
      }
      return result;
    });
    return slot.stopping;
  }

  retryStop(id: string, sessionId: string, pid: number): Promise<StopResult> {
    const slot = this.slots.get(sessionId);
    // A replacement shell may already occupy this chat. Only the failed
    // launch is eligible and its late result must not remove the replacement.
    if (slot?.failure && slot.child.pid === pid) return this.stop(sessionId);
    return retryProcessStop(id);
  }

  disposeAll(): void {
    for (const id of [...this.slots.keys()]) void this.stop(id);
  }
}

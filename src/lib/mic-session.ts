/** Drop callbacks before stopping. A speech engine may fire end synchronously. */
export function stopRecognition(engine: {
  onend: unknown;
  onerror: unknown;
  onresult: unknown;
  stop(): void;
} | null): void {
  if (!engine) return;
  engine.onend = engine.onerror = engine.onresult = null;
  try { engine.stop(); } catch { /* already closed */ }
}

export function releaseTracks(stream: MediaStream | null): void {
  for (const track of stream?.getTracks() ?? []) {
    try { track.stop(); } catch { /* another track may still be live */ }
  }
}

/** The final data event belongs to this recording, even after Stop was pressed. */
export function collectAudio(recorder: MediaRecorder): Blob[] {
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  return chunks;
}

/** Unmount or failed startup. Never send a discarded recording for transcription. */
export function discardAudio(recorder: MediaRecorder | null): void {
  if (!recorder) return;
  recorder.ondataavailable = recorder.onstop = recorder.onerror = null;
  try {
    if (recorder.state !== "inactive") recorder.stop();
  } catch { /* device already gone */ }
}

/** Keep the final chunk, but never hold the physical microphone open awaiting an event. */
export function finishAudio(recorder: MediaRecorder, timeoutMs = 3000): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (ok: boolean) => {
      clearTimeout(timeout);
      recorder.onstop = recorder.onerror = recorder.ondataavailable = null;
      resolve(ok);
    };
    const timeout = setTimeout(() => finish(false), timeoutMs);
    recorder.onstop = () => finish(true);
    recorder.onerror = () => finish(false);
    try {
      if (recorder.state !== "inactive") recorder.stop();
    } catch { finish(false); }
  });
}

export async function restartDictation(
  bridge: {
    micDictateStop?: () => Promise<boolean>;
    micDictateStart?: (id: string) => Promise<{ ok: true } | { ok: false; reason: string }>;
  },
  id: string,
  stillListening: () => boolean,
): Promise<string | undefined> {
  if (!stillListening()) return;
  const stopped = await bridge.micDictateStop?.();
  if (!stillListening()) return;
  if (!stopped) return "Could not stop the previous microphone.";
  const started = await bridge.micDictateStart?.(id);
  if (stillListening() && !started?.ok) return started?.reason || "Could not start the selected microphone.";
}

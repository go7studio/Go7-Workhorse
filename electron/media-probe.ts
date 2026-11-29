/** Audio tracks and waveform bars for the video editor. Same readings as the comparison desk. */

export type AudioTrack = { index: number; codec: string; channels: number; label: string };
export type AudioWave = { label: string; peaks: number[] };

type ProbeStream = { codec_name?: string; channels?: number; tags?: { title?: string } };

export function trackLabel(title: string | undefined, index: number, count: number): string {
  const named = title?.trim();
  if (named) return named;
  if (count > 1 && index === 0) return "Track 1 · full mix";
  return `Track ${index + 1}`;
}

export function parseAudioTracks(stdout: string): AudioTrack[] {
  let streams: ProbeStream[] = [];
  try {
    streams = (JSON.parse(stdout) as { streams?: ProbeStream[] }).streams ?? [];
  } catch {
    return [];
  }
  return streams.map((stream, index) => ({
    index,
    codec: stream.codec_name || "audio",
    channels: stream.channels || 0,
    label: trackLabel(stream.tags?.title, index, streams.length),
  }));
}

/** 140 bars of loudness from signed 16-bit mono PCM. */
export function peaksFromPcm(raw: Buffer): number[] {
  if (raw.length < 4) return [];
  const samples = Math.floor(raw.length / 2);
  const bars = 140;
  const per = Math.max(1, Math.floor(samples / bars));
  const peaks: number[] = [];
  for (let index = 0; index < bars; index += 1) {
    let sum = 0;
    let count = 0;
    const from = index * per;
    for (let sample = 0; sample < per && from + sample < samples; sample += 1) {
      const value = raw.readInt16LE((from + sample) * 2) / 32768;
      sum += value * value;
      count += 1;
    }
    peaks.push(count ? Math.round(Math.sqrt(sum / count) * 1000) / 1000 : 0);
  }
  return peaks;
}

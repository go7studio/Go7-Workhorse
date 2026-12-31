import type { Profiler } from "node:inspector";

/** Group CPU samples by the closest frame in our main bundle. Never persist
 * a profile, paths, function names, script contents or arguments. */
export function startupHotspots(profile: Profiler.Profile, bundle: string) {
  const parents = new Map<number, number>();
  const own = new Map<number, string>();
  for (const node of profile.nodes) {
    for (const child of node.children ?? []) parents.set(child, node.id);
    const { url, lineNumber, columnNumber } = node.callFrame;
    if (url === bundle && lineNumber >= 0) own.set(node.id, (lineNumber + 1) + ":" + (columnNumber + 1));
  }
  const counts = new Map<string, number>();
  for (let frame of profile.samples ?? []) {
    while (parents.has(frame) && !own.has(frame)) frame = parents.get(frame)!;
    const location = own.get(frame);
    if (location) counts.set(location, (counts.get(location) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 12);
}

/** Opt-in on installed Dev only. connect() attaches in-process, without
 * opening a port. Sampling happens only for the first few seconds. */
export async function sampleStartup(bundle: string, report: (message: string) => void) {
  try {
    const { Session } = await import("node:inspector/promises");
    const session = new Session();
    session.connect();
    try {
      await session.post("Profiler.enable");
      await session.post("Profiler.setSamplingInterval", { interval: 2000 });
      await session.post("Profiler.start");
      await new Promise<void>(resolve => setTimeout(resolve, 6_000).unref());
      const { profile } = await session.post("Profiler.stop");
      const hotspots = startupHotspots(profile, bundle);
      report(hotspots.map(([location, count]) => location + "=" + count).join(" ") || "empty");
    } finally {
      session.disconnect();
    }
  } catch {
    report("unavailable");
  }
}

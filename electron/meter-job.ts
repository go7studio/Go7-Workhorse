import { parentPort, workerData } from "node:worker_threads";
import { fetchClaudePlanUsage } from "./claude-plan";
import { fetchCursorLedgerEvents, fetchCursorPlanUsage } from "./cursor-plan";
import type { MeterJob } from "./desk-jobs-host";

/** The existing provider readers own authentication. Only their parsed
 * readings cross the worker boundary. A missing reading remains unknown. */
async function read(job: MeterJob) {
  switch (job.type) {
    case "cursorPlan": return fetchCursorPlanUsage();
    case "cursorLedger": return fetchCursorLedgerEvents({ startDate: job.startDate, endDate: job.endDate });
    case "claudePlan": return fetchClaudePlanUsage();
  }
}

if (parentPort) {
  const port = parentPort;
  void read(workerData as MeterJob).then(value => port.postMessage(value ?? null), () => port.postMessage(null));
}

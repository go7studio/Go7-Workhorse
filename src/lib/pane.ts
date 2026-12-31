export const SIDEBAR_PANE = { min: 252, max: 420, fallback: 268 };
export const THREAD_PANE = { min: 260, max: 560, fallback: 360 };
export const FILE_PANE = { min: 280, max: 640, fallback: 400 };
export const WORKSHOP_PANE = { min: 300, max: 720, fallback: 420 };
export const ACTIVITY_PANE = { min: 280, max: 560, fallback: 340 };
export const BROWSER_PANE = { min: 360, max: 1100, fallback: 560 };

export function clampPaneWidth(
  value: unknown,
  limits: { min: number; max: number; fallback: number },
): number {
  const n = typeof value === "number" && Number.isFinite(value) ? value : limits.fallback;
  return Math.min(limits.max, Math.max(limits.min, Math.round(n)));
}

/** Half of the room beside the sidebar, so the chat and the browser settle even. */
export function evenPaneWidth(
  room: number,
  limits: { min: number; max: number; fallback: number } = BROWSER_PANE,
): number {
  if (!Number.isFinite(room) || room <= 0) return limits.fallback;
  return clampPaneWidth(room / 2, limits);
}

/** Keep at least one minimum pane for chat when the window has room for both. */
export function fitBrowserWidth(room: number, preferred: number | null): number {
  const desired = preferred ?? evenPaneWidth(room);
  const available = Number.isFinite(room) && room > 0 ? room - BROWSER_PANE.min : BROWSER_PANE.max;
  return clampPaneWidth(Math.min(desired, available), BROWSER_PANE);
}

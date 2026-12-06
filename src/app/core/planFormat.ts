export function formatMinutes(min: number): string {
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** UTC ISO → "HH:MM" in the browser's local zone. */
export function clock(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function elapsedMinutes(startIso: string, nowMs = Date.now()): number {
  return Math.max(0, Math.floor((nowMs - Date.parse(startIso)) / 60000));
}

export function todayInZone(tz: string, nowMs?: number): string {
  try {
    const d = new Date(nowMs ?? Date.now());
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return new Date(nowMs ?? Date.now()).toISOString().slice(0, 10);
  }
}

export async function userTZ(
  userId: string,
  sb: ReturnType<typeof import('./supabase.js').serviceSupabase>,
): Promise<string> {
  const { data } = await sb
    .from('user_prefs')
    .select('timezone')
    .eq('user_id', userId)
    .maybeSingle();
  return (data as { timezone?: string } | null)?.timezone ?? 'Asia/Kolkata';
}

/** Offset (ms) of `tz` from UTC at the given instant. */
export function tzOffsetMs(utcMs: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'));
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** Local wall-clock `date` (YYYY-MM-DD) + minutes-from-midnight in `tz` → UTC ISO string. */
export function zonedToUtcISO(date: string, minutes: number, tz: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  let ms = guess - tzOffsetMs(guess, tz);
  ms = guess - tzOffsetMs(ms, tz);
  return new Date(ms).toISOString();
}

/** UTC instant → { date: local YYYY-MM-DD, minutes: minutes from local midnight }. */
export function minutesInZone(iso: string | number | Date, tz: string): { date: string; minutes: number } {
  const ms = new Date(iso).getTime();
  const local = new Date(ms + tzOffsetMs(ms, tz));
  return {
    date: local.toISOString().slice(0, 10),
    minutes: local.getUTCHours() * 60 + local.getUTCMinutes(),
  };
}

/** "HH:MM" or "HH:MM:SS" → minutes from midnight. */
export function hhmmToMin(s: string): number {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + (m || 0);
}

export function minToHHMM(min: number): string {
  const c = Math.max(0, Math.min(1439, Math.round(min)));
  return `${String(Math.floor(c / 60)).padStart(2, '0')}:${String(c % 60).padStart(2, '0')}`;
}

export function addDaysISO(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

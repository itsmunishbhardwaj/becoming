// The daily check-in — the one question the coach's app asks each morning, and
// the numbers a coach's dashboard is built on.
//
// PRD §3B "Daily check-in and levers" and §3E "Coach KPIs". The question is the
// coach's own (migration 047: `coach_prompts`), chosen for the day by a stable
// rotation so every client in a program is asked the same thing on the same
// day and the choice does not move when the page is reloaded.
//
// Nothing here touches the network or a clock: the date key is passed in, so
// every rule below is testable without a database and without a timezone.

/** A local calendar day as `YYYY-MM-DD`. Never `toISOString()`, which is UTC. */
export function dayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Local midnight for a `YYYY-MM-DD` key. */
export function parseKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

/** A key moved by whole days, in local time, so DST cannot shift it. */
export function shift(key: string, days: number): string {
  const d = parseKey(key);
  d.setDate(d.getDate() + days);
  return dayKey(d);
}

/** Whole days from `a` to `b`; negative when `b` is earlier. */
export function daysBetween(a: string, b: string): number {
  const ms = parseKey(b).getTime() - parseKey(a).getTime();
  return Math.round(ms / 86_400_000);
}

/**
 * The question for one day, from the coach's own list.
 *
 * The rotation is by date, not by client and not at random: everyone in a
 * program gets the same question on the same day, and reopening the app shows
 * the question it showed this morning. An empty list means the coach has not
 * written one, and the caller keeps its own default.
 */
export function questionFor(prompts: string[], today: string): string {
  const list = prompts.map((p) => p.trim()).filter(Boolean);
  if (!list.length) return '';
  let h = 0;
  for (let i = 0; i < today.length; i++) h = (h * 31 + today.charCodeAt(i)) % 1_000_003;
  return list[h % list.length];
}

export interface CheckinStats {
  /** Days answered in the last seven. */
  done7: number;
  /** Days the client was actually on the program in the last seven. */
  expected7: number;
  /** 0 to 100, rounded. 0 when nothing was expected yet. */
  rate: number;
  /** Consecutive days answered, up to today (or yesterday, if today is open). */
  streak: number;
  /** The most recent day answered, or null. */
  last: string | null;
  /** Answered at least once in the last seven days. */
  activeThisWeek: boolean;
}

/**
 * One client's check-in numbers.
 *
 * A streak survives until the day ends: at 9am, with yesterday answered and
 * today not yet, the streak is still alive. It breaks the moment a whole day
 * has gone by unanswered.
 */
export function statsFor(dates: string[], today: string, joined: string): CheckinStats {
  const days = new Set(dates);
  const last = dates.length ? dates.slice().sort().at(-1) ?? null : null;

  let done7 = 0;
  for (let i = 0; i < 7; i++) if (days.has(shift(today, -i))) done7++;

  const onProgram = Math.max(0, daysBetween(joined, today)) + 1;
  const expected7 = Math.min(7, onProgram);

  let streak = 0;
  let cursor = days.has(today) ? today : shift(today, -1);
  while (days.has(cursor)) {
    streak++;
    cursor = shift(cursor, -1);
  }

  return {
    done7,
    expected7,
    rate: expected7 ? Math.round((done7 / expected7) * 100) : 0,
    streak,
    last,
    activeThisWeek: done7 > 0,
  };
}

export interface CheckinPerson {
  client_id: string;
  name: string;
  joined: string;
  dates: string[];
}

export interface CoachKpis {
  clients: number;
  /** Percent of clients who checked in at least once in the last seven days. */
  weeklyActive: number;
  /** Check-ins made against check-ins expected, across every client. */
  checkinRate: number;
  /** Clients with no check-in for three days or more. */
  quiet: number;
  /** The longest current streak on the program. */
  bestStreak: number;
}

/** The numbers on the coach's home, from the same rows the client pages use. */
export function coachKpis(people: CheckinPerson[], today: string): CoachKpis {
  if (!people.length) {
    return { clients: 0, weeklyActive: 0, checkinRate: 0, quiet: 0, bestStreak: 0 };
  }
  let active = 0;
  let done = 0;
  let expected = 0;
  let quiet = 0;
  let best = 0;

  for (const p of people) {
    const s = statsFor(p.dates, today, p.joined);
    if (s.activeThisWeek) active++;
    done += s.done7;
    expected += s.expected7;
    // Quiet means three days with nothing, and only for someone who has been
    // here long enough to have had three days.
    const onProgram = daysBetween(p.joined, today);
    const silentFor = s.last === null ? Infinity : daysBetween(s.last, today);
    if (onProgram >= 3 && silentFor >= 3) quiet++;
    if (s.streak > best) best = s.streak;
  }

  return {
    clients: people.length,
    weeklyActive: Math.round((active / people.length) * 100),
    checkinRate: expected ? Math.round((done / expected) * 100) : 0,
    quiet,
    bestStreak: best,
  };
}

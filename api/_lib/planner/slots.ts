// Pure scheduling logic: free-slot computation and greedy day packing.
// All times are minutes from local midnight on a single day.

export interface Interval { start: number; end: number }

export interface PlanItem {
  id: string;
  title: string;
  estimate_min: number;
  due_on: string | null;
  times_planned: number;
}

export interface ProposedBlock {
  item_id: string;
  title: string;
  start: number; // minutes
  end: number;
}

export interface Proposal {
  blocks: ProposedBlock[];
  unscheduled: Array<{ item_id: string; title: string; reason: 'capacity' | 'no_room' }>;
}

/** Merge overlapping or touching intervals. */
export function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = list.filter((i) => i.end > i.start).map((i) => ({ ...i })).sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const i of sorted) {
    const last = out[out.length - 1];
    if (last && i.start <= last.end) last.end = Math.max(last.end, i.end);
    else out.push(i);
  }
  return out;
}

/**
 * Free windows inside [dayStart, dayEnd] after removing busy intervals.
 * Each busy interval is padded by `buffer` on both sides. Windows shorter
 * than `minLen` are dropped. `notBefore` clips the start (e.g. "now").
 */
export function freeSlots(
  busy: Interval[], dayStart: number, dayEnd: number, buffer: number, minLen = 15, notBefore?: number,
): Interval[] {
  const start = Math.max(dayStart, notBefore ?? dayStart);
  const padded = mergeIntervals(busy.map((b) => ({ start: b.start - buffer, end: b.end + buffer })));
  const out: Interval[] = [];
  let cur = start;
  for (const b of padded) {
    if (b.end <= cur) continue;
    if (b.start >= dayEnd) break;
    if (b.start - cur >= minLen) out.push({ start: cur, end: Math.min(b.start, dayEnd) });
    cur = Math.max(cur, b.end);
  }
  if (dayEnd - cur >= minLen) out.push({ start: cur, end: dayEnd });
  return out;
}

/** Order: due soonest first (undated last), then repeatedly-deferred items, then shorter first. */
export function rankItems(items: PlanItem[]): PlanItem[] {
  return [...items].sort((a, b) => {
    const da = a.due_on ?? '9999-12-31';
    const db = b.due_on ?? '9999-12-31';
    if (da !== db) return da < db ? -1 : 1;
    if (a.times_planned !== b.times_planned) return b.times_planned - a.times_planned;
    return a.estimate_min - b.estimate_min;
  });
}

/**
 * Greedy first-fit packing. At most `capacity` blocks. Blocks inside one slot are
 * separated by `buffer` minutes. Items that do not fit are reported, not dropped silently.
 */
export function proposeBlocks(items: PlanItem[], slots: Interval[], capacity: number, buffer: number): Proposal {
  const free = slots.map((s) => ({ ...s }));
  const blocks: ProposedBlock[] = [];
  const unscheduled: Proposal['unscheduled'] = [];
  for (const item of rankItems(items)) {
    if (blocks.length >= capacity) {
      unscheduled.push({ item_id: item.id, title: item.title, reason: 'capacity' });
      continue;
    }
    const slot = free.find((s) => s.end - s.start >= item.estimate_min);
    if (!slot) {
      unscheduled.push({ item_id: item.id, title: item.title, reason: 'no_room' });
      continue;
    }
    blocks.push({ item_id: item.id, title: item.title, start: slot.start, end: slot.start + item.estimate_min });
    slot.start += item.estimate_min + buffer;
  }
  blocks.sort((a, b) => a.start - b.start);
  return { blocks, unscheduled };
}

export function overlaps(a: Interval, list: Interval[]): boolean {
  return list.some((b) => a.start < b.end && b.start < a.end);
}

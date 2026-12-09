// Planner service: the single implementation behind both Carter's tools and the
// /api/plan endpoint the Plan screen calls, so chat and UI stay in step.
import { serviceSupabase } from '../supabase.js';
import { calendarFreeBusy } from '../googleCalendar.js';
import { enqueueCalendarOp, drainOutbox } from '../gcalOutbox.js';
import { hhmmToMin, minToHHMM, minutesInZone, zonedToUtcISO, addDaysISO, todayInZone, userTZ } from '../time.js';
import { freeSlots, proposeBlocks, overlaps, type Interval, type PlanItem } from './slots.js';

type Sb = ReturnType<typeof serviceSupabase>;

export interface Prefs {
  timezone: string;
  day_start: string;
  day_end: string;
  daily_capacity: number;
  buffer_min: number;
  brief_at: string;
  close_at: string;
  brief_on: boolean;
  close_on: boolean;
  quiet_until: string | null;
  busy_calendar_ids: string[];
  pings_on: boolean;
}

export interface BlockRow {
  id: string; item_id: string | null; title: string; date: string;
  start_at: string; end_at: string; status: 'committed' | 'done' | 'skipped'; gcal_event_id: string | null;
}

const PREF_COLUMNS = 'timezone,day_start,day_end,daily_capacity,buffer_min,brief_at,close_at,brief_on,close_on,quiet_until,busy_calendar_ids,pings_on';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export class PlannerError extends Error {}

function assertDate(d: unknown, label = 'date'): string {
  if (typeof d !== 'string' || !DATE_RE.test(d)) throw new PlannerError(`${label} must be YYYY-MM-DD.`);
  return d;
}
function assertTime(t: unknown, label: string): string {
  if (typeof t !== 'string' || !TIME_RE.test(t)) throw new PlannerError(`${label} must be HH:MM (24h).`);
  return t.slice(0, 5);
}

// ── Prefs ───────────────────────────────────────────────────────────────────

export async function getPrefs(userId: string, sb: Sb = serviceSupabase()): Promise<Prefs> {
  const { data, error } = await sb.from('user_prefs').select(PREF_COLUMNS).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  const p = (data ?? {}) as Partial<Prefs>;
  return {
    timezone: p.timezone ?? 'Asia/Kolkata',
    day_start: (p.day_start ?? '08:00').slice(0, 5),
    day_end: (p.day_end ?? '22:00').slice(0, 5),
    daily_capacity: p.daily_capacity ?? 3,
    buffer_min: p.buffer_min ?? 15,
    brief_at: (p.brief_at ?? '07:30').slice(0, 5),
    close_at: (p.close_at ?? '21:30').slice(0, 5),
    brief_on: p.brief_on ?? true,
    close_on: p.close_on ?? true,
    quiet_until: p.quiet_until ?? null,
    busy_calendar_ids: p.busy_calendar_ids ?? ['primary'],
    pings_on: p.pings_on ?? false,
  };
}

export async function updatePrefs(userId: string, input: Record<string, unknown>, sb: Sb = serviceSupabase()): Promise<Prefs> {
  const patch: Record<string, unknown> = {};
  if (input['timezone'] !== undefined) {
    const tz = String(input['timezone']);
    try { new Intl.DateTimeFormat('en-CA', { timeZone: tz }); } catch { throw new PlannerError(`Unknown timezone ${tz}.`); }
    patch['timezone'] = tz;
  }
  for (const k of ['day_start', 'day_end', 'brief_at', 'close_at'] as const) {
    if (input[k] !== undefined) patch[k] = assertTime(input[k], k);
  }
  if (input['daily_capacity'] !== undefined) {
    const n = Number(input['daily_capacity']);
    if (!Number.isInteger(n) || n < 1 || n > 12) throw new PlannerError('daily_capacity must be a whole number 1 to 12.');
    patch['daily_capacity'] = n;
  }
  if (input['buffer_min'] !== undefined) {
    const n = Number(input['buffer_min']);
    if (!Number.isInteger(n) || n < 0 || n > 120) throw new PlannerError('buffer_min must be 0 to 120.');
    patch['buffer_min'] = n;
  }
  for (const k of ['brief_on', 'close_on', 'pings_on'] as const) {
    if (input[k] !== undefined) patch[k] = Boolean(input[k]);
  }
  if (input['quiet_until'] !== undefined) {
    patch['quiet_until'] = input['quiet_until'] === null || input['quiet_until'] === '' ? null : assertDate(input['quiet_until'], 'quiet_until');
  }
  if (input['busy_calendar_ids'] !== undefined) {
    const ids = input['busy_calendar_ids'];
    if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string' || !x)) throw new PlannerError('busy_calendar_ids must be a list of calendar ids.');
    patch['busy_calendar_ids'] = ids;
  }
  if (!Object.keys(patch).length) throw new PlannerError('No preference fields given.');
  const next = { ...(await getPrefs(userId, sb)), ...patch } as Prefs;
  if (hhmmToMin(next.day_end) <= hhmmToMin(next.day_start)) throw new PlannerError('day_end must be after day_start.');
  const { error } = await sb.from('user_prefs').upsert(
    { user_id: userId, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
  return getPrefs(userId, sb);
}

// ── Availability ────────────────────────────────────────────────────────────

export async function listBlocks(userId: string, date: string, sb: Sb = serviceSupabase()): Promise<BlockRow[]> {
  assertDate(date);
  const { data, error } = await sb.from('plan_blocks')
    .select('id,item_id,title,date,start_at,end_at,status,gcal_event_id')
    .eq('user_id', userId).eq('date', date).order('start_at');
  if (error) throw error;
  return (data ?? []) as BlockRow[];
}

export interface Availability {
  date: string;
  timezone: string;
  calendarConnected: boolean;
  busy: Array<{ start: string; end: string; source: 'calendar' | 'plan' }>;
  free: Array<{ start: string; end: string; minutes: number }>;
}

async function busyIntervals(userId: string, date: string, prefs: Prefs, sb: Sb, excludeBlockIds: string[] = []) {
  const tz = prefs.timezone;
  const timeMin = zonedToUtcISO(date, 0, tz);
  const timeMax = zonedToUtcISO(addDaysISO(date, 1), 0, tz);
  let calendarConnected = true;
  let cal: Array<{ start: string; end: string }> | null = null;
  try {
    cal = await calendarFreeBusy(userId, timeMin, timeMax, prefs.busy_calendar_ids);
  } catch (err) {
    console.error('[planner] freebusy failed', err instanceof Error ? err.message : err);
    cal = null;
  }
  if (cal === null) calendarConnected = false;
  const toInterval = (s: string, e: string): Interval => {
    const a = minutesInZone(s, tz);
    const b = minutesInZone(e, tz);
    return {
      start: a.date < date ? 0 : a.minutes,
      end: b.date > date ? 1440 : b.minutes,
    };
  };
  const out: Array<Interval & { source: 'calendar' | 'plan' }> = [];
  for (const b of cal ?? []) out.push({ ...toInterval(b.start, b.end), source: 'calendar' });
  for (const b of await listBlocks(userId, date, sb)) {
    if (b.status === 'skipped' || excludeBlockIds.includes(b.id)) continue;
    out.push({ ...toInterval(b.start_at, b.end_at), source: 'plan' });
  }
  return { busy: out, calendarConnected };
}

export async function getAvailability(userId: string, date: string, sb: Sb = serviceSupabase()): Promise<Availability> {
  assertDate(date);
  const prefs = await getPrefs(userId, sb);
  const { busy, calendarConnected } = await busyIntervals(userId, date, prefs, sb);
  const nowLocal = minutesInZone(Date.now(), prefs.timezone);
  const notBefore = nowLocal.date === date ? nowLocal.minutes : undefined;
  const free = freeSlots(busy, hhmmToMin(prefs.day_start), hhmmToMin(prefs.day_end), prefs.buffer_min, 15, notBefore);
  return {
    date, timezone: prefs.timezone, calendarConnected,
    busy: busy.map((b) => ({ start: minToHHMM(b.start), end: minToHHMM(b.end), source: b.source })),
    free: free.map((f) => ({ start: minToHHMM(f.start), end: minToHHMM(f.end), minutes: f.end - f.start })),
  };
}

// ── Proposals ───────────────────────────────────────────────────────────────

export interface Proposal {
  id: string;
  date: string;
  blocks: Array<{ item_id: string; title: string; start_at: string; end_at: string; start: string; end: string }>;
  unscheduled: Array<{ item_id: string; title: string; reason: string }>;
  calendarConnected: boolean;
}

export async function proposePlan(userId: string, date: string, opts: { item_ids?: string[]; sb?: Sb } = {}): Promise<Proposal> {
  const sb = opts.sb ?? serviceSupabase();
  assertDate(date);
  const prefs = await getPrefs(userId, sb);
  const tz = prefs.timezone;

  let q = sb.from('mind_items')
    .select('id,title,estimate_min,due_on,times_planned')
    .eq('user_id', userId).eq('status', 'ready').not('estimate_min', 'is', null);
  if (opts.item_ids?.length) q = q.in('id', opts.item_ids);
  const { data: rows, error } = await q;
  if (error) throw error;
  const items = ((rows ?? []) as Array<{ id: string; title: string; estimate_min: number; due_on: string | null; times_planned: number }>)
    .map((r): PlanItem => ({ ...r }));

  // Blocks already committed for the day count toward capacity.
  const existing = (await listBlocks(userId, date, sb)).filter((b) => b.status !== 'skipped');
  const capacity = Math.max(0, prefs.daily_capacity - existing.length);

  const { busy, calendarConnected } = await busyIntervals(userId, date, prefs, sb);
  const nowLocal = minutesInZone(Date.now(), tz);
  const notBefore = nowLocal.date === date ? Math.ceil(nowLocal.minutes / 5) * 5 : undefined;
  const slots = freeSlots(busy, hhmmToMin(prefs.day_start), hhmmToMin(prefs.day_end), prefs.buffer_min, 15, notBefore);
  const plan = proposeBlocks(items, slots, capacity, prefs.buffer_min);

  // Close any older open proposal for this date; only one is live.
  await sb.from('plan_proposals').update({ status: 'discarded' }).eq('user_id', userId).eq('date', date).eq('status', 'open');
  const blocks = plan.blocks.map((b) => ({
    item_id: b.item_id, title: b.title,
    start_at: zonedToUtcISO(date, b.start, tz), end_at: zonedToUtcISO(date, b.end, tz),
  }));
  const { data: row, error: insErr } = await sb.from('plan_proposals')
    .insert({ user_id: userId, date, blocks, unscheduled: plan.unscheduled })
    .select('id').single();
  if (insErr) throw insErr;
  return {
    id: (row as { id: string }).id, date,
    blocks: blocks.map((b, i) => ({ ...b, start: minToHHMM(plan.blocks[i].start), end: minToHHMM(plan.blocks[i].end) })),
    unscheduled: plan.unscheduled, calendarConnected,
  };
}

export async function getOpenProposal(userId: string, date: string, sb: Sb = serviceSupabase()): Promise<Proposal | null> {
  assertDate(date);
  const prefs = await getPrefs(userId, sb);
  const { data } = await sb.from('plan_proposals').select('id,date,blocks,unscheduled')
    .eq('user_id', userId).eq('date', date).eq('status', 'open').order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!data) return null;
  const r = data as { id: string; date: string; blocks: Array<{ item_id: string; title: string; start_at: string; end_at: string }>; unscheduled: Proposal['unscheduled'] };
  return {
    id: r.id, date: r.date, unscheduled: r.unscheduled, calendarConnected: true,
    blocks: r.blocks.map((b) => ({
      ...b,
      start: minToHHMM(minutesInZone(b.start_at, prefs.timezone).minutes),
      end: minToHHMM(minutesInZone(b.end_at, prefs.timezone).minutes),
    })),
  };
}

export async function discardProposal(userId: string, proposalId: string, sb: Sb = serviceSupabase()): Promise<{ discarded: boolean }> {
  const { data, error } = await sb.from('plan_proposals').update({ status: 'discarded' })
    .eq('user_id', userId).eq('id', proposalId).eq('status', 'open').select('id');
  if (error) throw error;
  return { discarded: (data ?? []).length > 0 };
}

// ── Undo log ────────────────────────────────────────────────────────────────

async function logEvent(sb: Sb, userId: string, kind: 'commit' | 'move' | 'skip' | 'complete', before: unknown) {
  await sb.from('plan_events').insert({ user_id: userId, kind, before });
}

async function enqueueBlockCreate(sb: Sb, userId: string, tz: string, b: { id: string; title: string; start_at: string; end_at: string }) {
  await enqueueCalendarOp({
    kind: 'block', userId,
    payload: { blockId: b.id, summary: b.title, startISO: b.start_at, endISO: b.end_at, timeZone: tz },
  }, sb);
}

async function safeDrain(userId: string, sb: Sb) {
  try { await drainOutbox(userId, sb); } catch (err) { console.error('[planner] drain failed', err instanceof Error ? err.message : err); }
}

// ── Commit ──────────────────────────────────────────────────────────────────

export async function commitPlan(userId: string, opts: { proposal_id?: string; date?: string; sb?: Sb } = {}): Promise<{ date: string; blocks: BlockRow[] }> {
  const sb = opts.sb ?? serviceSupabase();
  const prefs = await getPrefs(userId, sb);
  let q = sb.from('plan_proposals').select('id,date,blocks').eq('user_id', userId).eq('status', 'open');
  if (opts.proposal_id) q = q.eq('id', opts.proposal_id);
  else if (opts.date) q = q.eq('date', assertDate(opts.date));
  const { data } = await q.order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!data) throw new PlannerError('No open plan to commit. Ask for a plan first.');
  const prop = data as { id: string; date: string; blocks: Array<{ item_id: string; title: string; start_at: string; end_at: string }> };
  if (!prop.blocks.length) throw new PlannerError('That plan has no blocks.');

  // Claim the proposal first so a double-tap cannot commit twice.
  const { data: claimed } = await sb.from('plan_proposals').update({ status: 'committed' })
    .eq('id', prop.id).eq('status', 'open').select('id');
  if (!claimed?.length) throw new PlannerError('That plan was already committed or discarded.');

  const rows = prop.blocks.map((b) => ({
    user_id: userId, item_id: b.item_id, title: b.title, date: prop.date, start_at: b.start_at, end_at: b.end_at,
  }));
  const { data: inserted, error } = await sb.from('plan_blocks').insert(rows).select('id,item_id,title,date,start_at,end_at,status,gcal_event_id');
  if (error) {
    await sb.from('plan_proposals').update({ status: 'open' }).eq('id', prop.id);
    throw error;
  }
  const blocks = (inserted ?? []) as BlockRow[];

  const itemIds = blocks.map((b) => b.item_id).filter((x): x is string => !!x);
  const prior: Array<{ id: string; status: string; times_planned: number }> = [];
  if (itemIds.length) {
    const { data: items } = await sb.from('mind_items').select('id,status,times_planned').eq('user_id', userId).in('id', itemIds);
    for (const it of (items ?? []) as typeof prior) {
      prior.push(it);
      await sb.from('mind_items').update({
        status: 'planned', times_planned: it.times_planned + 1, due_on: prop.date, updated_at: new Date().toISOString(),
      }).eq('user_id', userId).eq('id', it.id);
    }
  }
  await logEvent(sb, userId, 'commit', { block_ids: blocks.map((b) => b.id), items: prior, proposal_id: prop.id });
  for (const b of blocks) await enqueueBlockCreate(sb, userId, prefs.timezone, b);
  await safeDrain(userId, sb);
  return { date: prop.date, blocks };
}

// ── Block edits ─────────────────────────────────────────────────────────────

async function getBlock(sb: Sb, userId: string, id: string): Promise<BlockRow> {
  const { data } = await sb.from('plan_blocks').select('id,item_id,title,date,start_at,end_at,status,gcal_event_id')
    .eq('user_id', userId).eq('id', id).maybeSingle();
  if (!data) throw new PlannerError('Block not found.');
  return data as BlockRow;
}

export async function moveBlock(userId: string, blockId: string, input: { start: string; date?: string }, sb: Sb = serviceSupabase()): Promise<BlockRow> {
  const prefs = await getPrefs(userId, sb);
  const tz = prefs.timezone;
  const block = await getBlock(sb, userId, blockId);
  if (block.status !== 'committed') throw new PlannerError(`Block is ${block.status}; only open blocks can move.`);
  const date = input.date ? assertDate(input.date) : block.date;
  const startMin = hhmmToMin(assertTime(input.start, 'start'));
  const duration = Math.round((Date.parse(block.end_at) - Date.parse(block.start_at)) / 60000);
  const endMin = startMin + duration;
  if (endMin > 1440) throw new PlannerError('That would run past midnight.');
  const { busy } = await busyIntervals(userId, date, prefs, sb, [blockId]);
  if (overlaps({ start: startMin, end: endMin }, busy)) {
    throw new PlannerError(`${input.start} overlaps something already on the calendar. Check availability for ${date}.`);
  }
  const start_at = zonedToUtcISO(date, startMin, tz);
  const end_at = zonedToUtcISO(date, endMin, tz);
  await logEvent(sb, userId, 'move', { block: block });
  const { data, error } = await sb.from('plan_blocks').update({ date, start_at, end_at, updated_at: new Date().toISOString() })
    .eq('user_id', userId).eq('id', blockId).select('id,item_id,title,date,start_at,end_at,status,gcal_event_id').single();
  if (error) throw error;
  if (block.gcal_event_id) {
    await enqueueCalendarOp({ kind: 'update-block', userId, payload: { eventId: block.gcal_event_id, startISO: start_at, endISO: end_at, timeZone: tz } }, sb);
    await safeDrain(userId, sb);
  }
  return data as BlockRow;
}

/** Add one planned block straight from the UI (no proposal flow). Undoable via undo_last. */
export async function addBlock(userId: string, input: { title: string; date?: string; start: string; duration_min?: number }, sb: Sb = serviceSupabase()): Promise<BlockRow> {
  const prefs = await getPrefs(userId, sb);
  const tz = prefs.timezone;
  const date = input.date ? assertDate(input.date) : todayInZone(tz);
  const title = (input.title ?? '').trim();
  if (!title) throw new PlannerError('title is required.');
  if (title.length > 120) throw new PlannerError('title is too long (120 chars).');
  const startMin = hhmmToMin(assertTime(input.start, 'start'));
  const dur = input.duration_min ?? 60;
  if (!Number.isInteger(dur) || dur < 5 || dur > 480) throw new PlannerError('duration_min must be a whole number 5 to 480.');
  const endMin = startMin + dur;
  if (endMin > 1440) throw new PlannerError('That would run past midnight.');
  const { busy } = await busyIntervals(userId, date, prefs, sb);
  if (overlaps({ start: startMin, end: endMin }, busy)) {
    throw new PlannerError(`${input.start} overlaps something already on the calendar. Check availability for ${date}.`);
  }
  const { data, error } = await sb.from('plan_blocks').insert({
    user_id: userId, item_id: null, title, date,
    start_at: zonedToUtcISO(date, startMin, tz), end_at: zonedToUtcISO(date, endMin, tz),
  }).select('id,item_id,title,date,start_at,end_at,status,gcal_event_id').single();
  if (error) throw error;
  const block = data as BlockRow;
  await logEvent(sb, userId, 'commit', { block_ids: [block.id], items: [] });
  await enqueueBlockCreate(sb, userId, tz, block);
  await safeDrain(userId, sb);
  return block;
}

// ── Actuals (finished time entries, logged by when they happened) ──────────

export interface ActualRow { id: string; block_id: string | null; item_id: string | null; label: string; started_at: string; ended_at: string | null }

function assertLabel(v: unknown): string {
  if (typeof v !== 'string' || !v.trim()) throw new PlannerError('label is required.');
  const label = v.trim();
  if (label.length > 120) throw new PlannerError('label is too long (120 chars).');
  return label;
}

export async function logActual(userId: string, input: { label: string; date?: string; start: string; end?: string }, sb: Sb = serviceSupabase()): Promise<ActualRow> {
  const prefs = await getPrefs(userId, sb);
  const tz = prefs.timezone;
  const date = input.date ? assertDate(input.date) : todayInZone(tz);
  const label = assertLabel(input.label);
  const startMin = hhmmToMin(assertTime(input.start, 'start'));
  const endMin = input.end ? hhmmToMin(assertTime(input.end, 'end')) : startMin + 30;
  if (endMin <= startMin) throw new PlannerError('end must be after start.');
  const { data, error } = await sb.from('time_entries').insert({
    user_id: userId, label,
    started_at: zonedToUtcISO(date, startMin, tz), ended_at: zonedToUtcISO(date, endMin, tz),
  }).select('id,block_id,item_id,label,started_at,ended_at').single();
  if (error) throw error;
  return data as ActualRow;
}

export async function updateActual(userId: string, entryId: string, input: { label?: string; start?: string; end?: string }, sb: Sb = serviceSupabase()): Promise<ActualRow> {
  const prefs = await getPrefs(userId, sb);
  const tz = prefs.timezone;
  const { data: cur } = await sb.from('time_entries').select('id,block_id,item_id,label,started_at,ended_at')
    .eq('user_id', userId).eq('id', entryId).maybeSingle();
  if (!cur) throw new PlannerError('Entry not found.');
  const entry = cur as ActualRow;
  if (!entry.ended_at) throw new PlannerError('That timer is still running; stop it first.');
  const curStart = minutesInZone(entry.started_at, tz);
  const startMin = input.start !== undefined ? hhmmToMin(assertTime(input.start, 'start')) : curStart.minutes;
  const endMin = input.end !== undefined ? hhmmToMin(assertTime(input.end, 'end')) : minutesInZone(entry.ended_at, tz).minutes;
  if (endMin <= startMin) throw new PlannerError('end must be after start.');
  const patch: Record<string, unknown> = {
    started_at: zonedToUtcISO(curStart.date, startMin, tz),
    ended_at: zonedToUtcISO(curStart.date, endMin, tz),
  };
  if (input.label !== undefined) patch['label'] = assertLabel(input.label);
  const { data, error } = await sb.from('time_entries').update(patch)
    .eq('user_id', userId).eq('id', entryId).select('id,block_id,item_id,label,started_at,ended_at').single();
  if (error) throw error;
  return data as ActualRow;
}

export async function deleteActual(userId: string, entryId: string, sb: Sb = serviceSupabase()): Promise<{ deleted: boolean }> {
  const { data, error } = await sb.from('time_entries').delete()
    .eq('user_id', userId).eq('id', entryId).not('ended_at', 'is', null).select('id');
  if (error) throw error;
  return { deleted: (data ?? []).length > 0 };
}

const PULLS = ['safety', 'comfort', 'approval', 'avoidance', 'certainty', 'familiarity'] as const;

export async function skipBlock(userId: string, blockId: string, sb: Sb = serviceSupabase(), reflection?: { pull: string; note?: string }): Promise<BlockRow> {
  const block = await getBlock(sb, userId, blockId);
  if (block.status !== 'committed') throw new PlannerError(`Block is already ${block.status}.`);
  type SkipItem = { id: string; status: string };
  let item = null as SkipItem | null;
  if (block.item_id) {
    const { data } = await sb.from('mind_items').select('id,status').eq('user_id', userId).eq('id', block.item_id).maybeSingle();
    item = (data as SkipItem | null) ?? null;
  }
  await logEvent(sb, userId, 'skip', { block, item });
  const { data, error } = await sb.from('plan_blocks').update({ status: 'skipped', updated_at: new Date().toISOString() })
    .eq('user_id', userId).eq('id', blockId).select('id,item_id,title,date,start_at,end_at,status,gcal_event_id').single();
  if (error) throw error;
  if (item && item.status === 'planned') {
    await sb.from('mind_items').update({ status: 'ready', updated_at: new Date().toISOString() }).eq('user_id', userId).eq('id', item.id);
  }
  if (block.gcal_event_id) {
    await enqueueCalendarOp({ kind: 'delete-block', userId, payload: { eventId: block.gcal_event_id } }, sb);
    await safeDrain(userId, sb);
  }
  if (reflection) {
    if (!(PULLS as readonly string[]).includes(reflection.pull)) {
      throw new PlannerError(`pull must be one of: ${PULLS.join(', ')}.`);
    }
    await sb.from('skip_reflections').insert({
      user_id: userId, block_id: blockId, title: block.title,
      pull: reflection.pull, note: reflection.note ?? null,
    });
  }
  // Guardrail flag: a released block is evidence against the identity. Best-effort —
  // a missing table (pre-migration) must never break the release itself.
  try {
    await sb.from('identity_evidence').insert({
      user_id: userId, kind: 'violation',
      body: `Released planned block: ${block.title}`, source: 'planner',
    });
  } catch { /* table not migrated yet */ }
  return data as BlockRow;
}

export async function completeBlock(userId: string, blockId: string, sb: Sb = serviceSupabase()): Promise<BlockRow> {
  const block = await getBlock(sb, userId, blockId);
  if (block.status !== 'committed') throw new PlannerError(`Block is already ${block.status}.`);
  type DoneItem = { id: string; status: string; closed_at: string | null };
  let item = null as DoneItem | null;
  if (block.item_id) {
    const { data } = await sb.from('mind_items').select('id,status,closed_at').eq('user_id', userId).eq('id', block.item_id).maybeSingle();
    item = (data as DoneItem | null) ?? null;
  }
  await logEvent(sb, userId, 'complete', { block, item });
  const now = new Date().toISOString();
  const { data, error } = await sb.from('plan_blocks').update({ status: 'done', updated_at: now })
    .eq('user_id', userId).eq('id', blockId).select('id,item_id,title,date,start_at,end_at,status,gcal_event_id').single();
  if (error) throw error;
  if (item) {
    await sb.from('mind_items').update({ status: 'done', closed_at: now, updated_at: now }).eq('user_id', userId).eq('id', item.id);
  }
  // Stop a running timer that belongs to this block.
  await sb.from('time_entries').update({ ended_at: now }).eq('user_id', userId).eq('block_id', blockId).is('ended_at', null);
  if (block.gcal_event_id) {
    await enqueueCalendarOp({ kind: 'update-block', userId, payload: { eventId: block.gcal_event_id, summary: `✓ ${block.title}` } }, sb);
    await safeDrain(userId, sb);
  }
  return data as BlockRow;
}

// ── Replan ──────────────────────────────────────────────────────────────────

/**
 * Release blocks that ended without being finished (no guilt: they go back to "ready")
 * and propose a fresh plan for the rest of the day.
 */
export async function replanDay(userId: string, date: string, sb: Sb = serviceSupabase()): Promise<{ released: string[]; proposal: Proposal }> {
  assertDate(date);
  const now = Date.now();
  const released: string[] = [];
  for (const b of await listBlocks(userId, date, sb)) {
    if (b.status === 'committed' && Date.parse(b.end_at) < now) {
      await skipBlock(userId, b.id, sb);
      released.push(b.title);
    }
  }
  const proposal = await proposePlan(userId, date, { sb });
  return { released, proposal };
}

// ── Item scheduling fields ──────────────────────────────────────────────────

export async function scheduleItem(userId: string, itemId: string, input: { due_on?: string | null; estimate_min?: number }, sb: Sb = serviceSupabase()) {
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.due_on !== undefined) patch['due_on'] = input.due_on === null || input.due_on === '' ? null : assertDate(input.due_on, 'due_on');
  if (input.estimate_min !== undefined) {
    const n = Number(input.estimate_min);
    if (!Number.isInteger(n) || n < 5 || n > 480) throw new PlannerError('estimate_min must be 5 to 480.');
    patch['estimate_min'] = n;
  }
  if (Object.keys(patch).length === 1) throw new PlannerError('Give due_on or estimate_min.');
  const { data, error } = await sb.from('mind_items').update(patch).eq('user_id', userId).eq('id', itemId)
    .select('id,title,estimate_min,due_on,status').maybeSingle();
  if (error) throw error;
  if (!data) throw new PlannerError('Item not found.');
  return data as { id: string; title: string; estimate_min: number | null; due_on: string | null; status: string };
}

export async function listReadyItems(userId: string, sb: Sb = serviceSupabase()) {
  const { data, error } = await sb.from('mind_items')
    .select('id,title,status,estimate_min,due_on,times_planned')
    .eq('user_id', userId).in('status', ['captured', 'ready', 'planned']).order('updated_at', { ascending: false }).limit(100);
  if (error) throw error;
  return data ?? [];
}

// ── Time tracking ───────────────────────────────────────────────────────────

export interface TimeEntry { id: string; block_id: string | null; item_id: string | null; label: string; started_at: string; ended_at: string | null }

export async function startTimer(userId: string, input: { block_id?: string; label?: string; item_id?: string }, sb: Sb = serviceSupabase()): Promise<{ started: TimeEntry; stopped: TimeEntry | null }> {
  let label = input.label?.trim() ?? '';
  let itemId = input.item_id ?? null;
  const blockId = input.block_id ?? null;
  if (blockId) {
    const b = await getBlock(sb, userId, blockId);
    label = label || b.title;
    itemId = itemId ?? b.item_id;
  }
  if (!label) throw new PlannerError('Give a block_id or a label for the timer.');
  const stopped = await stopTimer(userId, sb, true);
  const { data, error } = await sb.from('time_entries').insert({ user_id: userId, block_id: blockId, item_id: itemId, label })
    .select('id,block_id,item_id,label,started_at,ended_at').single();
  if (error) throw error;
  return { started: data as TimeEntry, stopped };
}

export async function stopTimer(userId: string, sb: Sb = serviceSupabase(), quiet = false): Promise<TimeEntry | null> {
  const { data, error } = await sb.from('time_entries').update({ ended_at: new Date().toISOString() })
    .eq('user_id', userId).is('ended_at', null).select('id,block_id,item_id,label,started_at,ended_at');
  if (error) throw error;
  const row = (data ?? [])[0] as TimeEntry | undefined;
  if (!row && !quiet) throw new PlannerError('No timer is running.');
  return row ?? null;
}

export async function runningTimer(userId: string, sb: Sb = serviceSupabase()): Promise<TimeEntry | null> {
  const { data } = await sb.from('time_entries').select('id,block_id,item_id,label,started_at,ended_at')
    .eq('user_id', userId).is('ended_at', null).maybeSingle();
  return (data as TimeEntry | null) ?? null;
}

export interface TimeSummary {
  days: number; total_min: number; by_day: Record<string, number>; by_label: Array<{ label: string; minutes: number }>; planned_min: number;
}

export async function timeSummary(userId: string, days = 7, sb: Sb = serviceSupabase()): Promise<TimeSummary> {
  const n = Math.max(1, Math.min(90, Math.floor(days)));
  const prefs = await getPrefs(userId, sb);
  const since = new Date(Date.now() - n * 86400000).toISOString();
  const { data, error } = await sb.from('time_entries').select('label,started_at,ended_at')
    .eq('user_id', userId).gte('started_at', since).not('ended_at', 'is', null);
  if (error) throw error;
  const by_day: Record<string, number> = {};
  const labels = new Map<string, number>();
  let total = 0;
  for (const r of (data ?? []) as Array<{ label: string; started_at: string; ended_at: string }>) {
    const m = Math.round((Date.parse(r.ended_at) - Date.parse(r.started_at)) / 60000);
    const d = minutesInZone(r.started_at, prefs.timezone).date;
    by_day[d] = (by_day[d] ?? 0) + m;
    labels.set(r.label, (labels.get(r.label) ?? 0) + m);
    total += m;
  }
  const { data: blocks } = await sb.from('plan_blocks').select('start_at,end_at,status').eq('user_id', userId).gte('start_at', since).neq('status', 'skipped');
  let planned = 0;
  for (const b of (blocks ?? []) as Array<{ start_at: string; end_at: string }>) planned += Math.round((Date.parse(b.end_at) - Date.parse(b.start_at)) / 60000);
  return {
    days: n, total_min: total, by_day,
    by_label: [...labels.entries()].map(([label, minutes]) => ({ label, minutes })).sort((a, b) => b.minutes - a.minutes),
    planned_min: planned,
  };
}

// ── Undo ────────────────────────────────────────────────────────────────────

export async function undoLast(userId: string, sb: Sb = serviceSupabase()): Promise<{ undone: string }> {
  const { data } = await sb.from('plan_events').select('id,kind,before').eq('user_id', userId).is('undone_at', null)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!data) throw new PlannerError('Nothing to undo.');
  const ev = data as { id: string; kind: string; before: Record<string, unknown> };
  const prefs = await getPrefs(userId, sb);
  const now = new Date().toISOString();

  if (ev.kind === 'commit') {
    const b = ev.before as { block_ids: string[]; items: Array<{ id: string; status: string; times_planned: number }> };
    const { data: blocks } = await sb.from('plan_blocks').select('id,gcal_event_id').eq('user_id', userId).in('id', b.block_ids);
    for (const r of (blocks ?? []) as Array<{ id: string; gcal_event_id: string | null }>) {
      if (r.gcal_event_id) await enqueueCalendarOp({ kind: 'delete-block', userId, payload: { eventId: r.gcal_event_id } }, sb);
    }
    await sb.from('plan_blocks').delete().eq('user_id', userId).in('id', b.block_ids);
    for (const it of b.items) {
      await sb.from('mind_items').update({ status: it.status, times_planned: it.times_planned, updated_at: now }).eq('user_id', userId).eq('id', it.id);
    }
    await sb.from('plan_events').update({ undone_at: now }).eq('id', ev.id);
    await safeDrain(userId, sb);
    return { undone: `Un-committed ${b.block_ids.length} block${b.block_ids.length === 1 ? '' : 's'}.` };
  }

  const before = ev.before as { block: BlockRow; item?: { id: string; status: string; closed_at?: string | null } | null };
  const blk = before.block;
  await sb.from('plan_blocks').update({
    status: blk.status, date: blk.date, start_at: blk.start_at, end_at: blk.end_at, updated_at: now,
  }).eq('user_id', userId).eq('id', blk.id);
  if (before.item) {
    await sb.from('mind_items').update({ status: before.item.status, closed_at: before.item.closed_at ?? null, updated_at: now })
      .eq('user_id', userId).eq('id', before.item.id);
  }
  if (blk.gcal_event_id) {
    if (ev.kind === 'skip') {
      // The event was deleted; recreate it and point the block at the new one.
      await sb.from('plan_blocks').update({ gcal_event_id: null }).eq('user_id', userId).eq('id', blk.id);
      await enqueueBlockCreate(sb, userId, prefs.timezone, blk);
    } else {
      await enqueueCalendarOp({ kind: 'update-block', userId, payload: {
        eventId: blk.gcal_event_id, summary: blk.title, startISO: blk.start_at, endISO: blk.end_at, timeZone: prefs.timezone,
      } }, sb);
    }
    await safeDrain(userId, sb);
  }
  await sb.from('plan_events').update({ undone_at: now }).eq('id', ev.id);
  return { undone: `Undid ${ev.kind} on "${blk.title}".` };
}

// ── Dispatcher (shared by Carter tools and /api/plan) ───────────────────────

export const PLAN_ACTIONS = [
  'get_prefs', 'update_prefs', 'get_availability', 'propose_plan', 'commit_plan', 'discard_plan',
  'list_blocks', 'move_block', 'skip_block', 'complete_block', 'replan_day',
  'start_timer', 'stop_timer', 'time_summary', 'undo_last', 'schedule_item',
  'add_block', 'log_actual', 'update_actual', 'delete_actual',
] as const;
export type PlanAction = typeof PLAN_ACTIONS[number];

export function isPlanAction(name: string): name is PlanAction {
  return (PLAN_ACTIONS as readonly string[]).includes(name);
}

export async function runPlanAction(action: PlanAction, input: Record<string, unknown>, userId: string): Promise<unknown> {
  const sb = serviceSupabase();
  const tz = await userTZ(userId, sb);
  const date = typeof input['date'] === 'string' ? input['date'] : todayInZone(tz);
  const str = (k: string): string => {
    const v = input[k];
    if (typeof v !== 'string' || !v) throw new PlannerError(`${k} is required.`);
    return v;
  };
  switch (action) {
    case 'get_prefs': return getPrefs(userId, sb);
    case 'update_prefs': return updatePrefs(userId, input, sb);
    case 'get_availability': return getAvailability(userId, date, sb);
    case 'propose_plan': return proposePlan(userId, date, { item_ids: input['item_ids'] as string[] | undefined, sb });
    case 'commit_plan': return commitPlan(userId, { proposal_id: input['proposal_id'] as string | undefined, date: input['date'] as string | undefined, sb });
    case 'discard_plan': return discardProposal(userId, str('proposal_id'), sb);
    case 'list_blocks': return listBlocks(userId, date, sb);
    case 'move_block': return moveBlock(userId, str('block_id'), { start: str('start'), date: input['date'] as string | undefined }, sb);
    case 'skip_block': {
      const pull = input['pull'] as string | undefined;
      return skipBlock(userId, str('block_id'), sb, pull ? { pull, note: input['note'] as string | undefined } : undefined);
    }
    case 'complete_block': return completeBlock(userId, str('block_id'), sb);
    case 'replan_day': return replanDay(userId, date, sb);
    case 'start_timer': return startTimer(userId, { block_id: input['block_id'] as string | undefined, label: input['label'] as string | undefined, item_id: input['item_id'] as string | undefined }, sb);
    case 'stop_timer': return stopTimer(userId, sb);
    case 'time_summary': return timeSummary(userId, Number(input['days'] ?? 7), sb);
    case 'undo_last': return undoLast(userId, sb);
    case 'schedule_item': return scheduleItem(userId, str('item_id'), { due_on: input['due_on'] as string | null | undefined, estimate_min: input['estimate_min'] as number | undefined }, sb);
    case 'add_block': return addBlock(userId, { title: str('title'), date: input['date'] as string | undefined, start: str('start'), duration_min: input['duration_min'] as number | undefined }, sb);
    case 'log_actual': return logActual(userId, { label: str('label'), date: input['date'] as string | undefined, start: str('start'), end: input['end'] as string | undefined }, sb);
    case 'update_actual': return updateActual(userId, str('entry_id'), { label: input['label'] as string | undefined, start: input['start'] as string | undefined, end: input['end'] as string | undefined }, sb);
    case 'delete_actual': return deleteActual(userId, str('entry_id'), sb);
  }
}

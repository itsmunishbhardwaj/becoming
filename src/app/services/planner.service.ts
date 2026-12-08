import { Injectable, inject, signal } from '@angular/core';
import { supabase } from '../core/supabase';
import { AuthService } from './auth.service';

export interface PlanPrefs {
  timezone: string; day_start: string; day_end: string; daily_capacity: number; buffer_min: number;
  brief_at: string; close_at: string; brief_on: boolean; close_on: boolean; pings_on: boolean; quiet_until: string | null;
  busy_calendar_ids: string[];
}
export interface PlanBlock {
  id: string; item_id: string | null; title: string; date: string;
  start_at: string; end_at: string; status: 'committed' | 'done' | 'skipped'; gcal_event_id: string | null;
}
export interface PlanProposalBlock { item_id: string; title: string; start_at: string; end_at: string; start: string; end: string }
export interface PlanProposal {
  id: string; date: string; blocks: PlanProposalBlock[];
  unscheduled: Array<{ item_id: string; title: string; reason: string }>; calendarConnected: boolean;
}
export interface Availability {
  date: string; timezone: string; calendarConnected: boolean;
  busy: Array<{ start: string; end: string; source: 'calendar' | 'plan' }>;
  free: Array<{ start: string; end: string; minutes: number }>;
}
export interface ReadyItem { id: string; title: string; status: string; estimate_min: number | null; due_on: string | null; times_planned: number }
export interface TimeEntry { id: string; block_id: string | null; item_id: string | null; label: string; started_at: string; ended_at: string | null }
export interface TimeSummary { days: number; total_min: number; by_day: Record<string, number>; by_label: Array<{ label: string; minutes: number }>; planned_min: number }

/** Thin client for /api/plan, the same actions Coach Carter's planning tools run. */
@Injectable({ providedIn: 'root' })
export class PlannerService {
  private auth = inject(AuthService);
  readonly error = signal<string | null>(null);

  async call<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
    const token = this.auth.session()?.access_token;
    if (!token) throw new Error('Not authenticated');
    const res = await fetch('/api/plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action, ...params }),
    });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; error?: string };
    if (!res.ok || !body.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
    return body.result as T;
  }

  getPrefs()                                   { return this.call<PlanPrefs>('get_prefs'); }
  updatePrefs(patch: Partial<PlanPrefs>)       { return this.call<PlanPrefs>('update_prefs', patch); }
  availability(date: string)                   { return this.call<Availability>('get_availability', { date }); }
  propose(date: string, itemIds?: string[])    { return this.call<PlanProposal>('propose_plan', { date, item_ids: itemIds }); }
  commit(proposalId: string)                   { return this.call<{ date: string; blocks: PlanBlock[] }>('commit_plan', { proposal_id: proposalId }); }
  discard(proposalId: string)                  { return this.call<{ discarded: boolean }>('discard_plan', { proposal_id: proposalId }); }
  blocks(date: string)                         { return this.call<PlanBlock[]>('list_blocks', { date }); }
  move(blockId: string, start: string, date?: string) { return this.call<PlanBlock>('move_block', { block_id: blockId, start, date }); }
  skip(blockId: string, pull?: string, note?: string) {
    return this.call<PlanBlock>('skip_block', { block_id: blockId, ...(pull ? { pull } : {}), ...(note ? { note } : {}) });
  }
  complete(blockId: string)                    { return this.call<PlanBlock>('complete_block', { block_id: blockId }); }
  replan(date: string)                         { return this.call<{ released: string[]; proposal: PlanProposal }>('replan_day', { date }); }
  startTimer(p: { block_id?: string; label?: string }) { return this.call<{ started: TimeEntry; stopped: TimeEntry | null }>('start_timer', p); }
  stopTimer()                                  { return this.call<TimeEntry>('stop_timer'); }
  summary(days = 7)                            { return this.call<TimeSummary>('time_summary', { days }); }
  undo()                                       { return this.call<{ undone: string }>('undo_last'); }
  scheduleItem(itemId: string, patch: { due_on?: string | null; estimate_min?: number }) {
    return this.call<ReadyItem>('schedule_item', { item_id: itemId, ...patch });
  }
  addBlock(p: { title: string; date?: string; start: string; duration_min?: number }) {
    return this.call<PlanBlock>('add_block', p);
  }
  logActual(p: { label: string; date?: string; start: string; end?: string }) {
    return this.call<TimeEntry>('log_actual', p);
  }
  updateActual(entryId: string, patch: { label?: string; start?: string; end?: string }) {
    return this.call<TimeEntry>('update_actual', { entry_id: entryId, ...patch });
  }
  deleteActual(entryId: string) {
    return this.call<{ deleted: boolean }>('delete_actual', { entry_id: entryId });
  }

  /** Finished time entries for one local day (RLS covers the read). */
  async actuals(date: string): Promise<TimeEntry[]> {
    const from = new Date(`${date}T00:00:00`);
    const to = new Date(from); to.setDate(to.getDate() + 1);
    const { data, error } = await supabase.from('time_entries')
      .select('id,block_id,item_id,label,started_at,ended_at')
      .gte('started_at', from.toISOString()).lt('started_at', to.toISOString())
      .not('ended_at', 'is', null)
      .order('started_at', { ascending: true });
    if (error) throw error;
    return (data ?? []) as TimeEntry[];
  }

  // Reads that RLS already covers go straight to Supabase.
  async items(): Promise<ReadyItem[]> {
    const { data, error } = await supabase.from('mind_items')
      .select('id,title,status,estimate_min,due_on,times_planned')
      .in('status', ['captured', 'ready', 'planned']).order('updated_at', { ascending: false }).limit(100);
    if (error) throw error;
    return (data ?? []) as ReadyItem[];
  }

  async runningTimer(): Promise<TimeEntry | null> {
    const { data, error } = await supabase.from('time_entries')
      .select('id,block_id,item_id,label,started_at,ended_at').is('ended_at', null).maybeSingle();
    if (error) throw error;
    return (data as TimeEntry | null) ?? null;
  }
}

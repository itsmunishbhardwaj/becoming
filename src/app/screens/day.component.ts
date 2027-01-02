import {
  Component, inject, signal, computed, OnInit, AfterViewInit,
  DestroyRef, ViewChild, ElementRef,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgStyle } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { StoreService } from '../services/store.service';
import { PlannerService, type PlanBlock, type TimeEntry } from '../services/planner.service';
import { CalUiService } from '../cal/cal-ui.service';
import { GcFrameComponent } from '../cal/gc-frame.component';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { SELF, type CoachingEvent } from '../core/coach';
import { DayPanelsComponent } from './day-panels.component';
import { todayLocalISO, addDaysLocalISO } from '../core/date';
import { classifySwipe } from '../core/swipe';
import { LogBlobComponent } from '../components/log-blob.component';
import { LogSheetComponent } from '../components/log-sheet.component';
import { goalColor } from '../core/goalColor';
import { textOn } from '../cal/color.util';
import type { Goal, Log, LogEvent, JournalEntry, DidEntry } from '../core/types';
import { DEMO_MODE, DEMO_DIDPROMPT } from '../cal/demo';

interface GoalSlot {
  goal: Goal;
  event: LogEvent | null;
  top: number;
  height: number;
}

const HHMM = /^([01]?\d|2[0-3]):[0-5]\d$/;
const DOW_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function isoToYMD(iso: string): { y: number; m: number; d: number } {
  const [y, mo, d] = iso.split('-').map(Number);
  return { y, m: mo - 1, d };
}

/**
 * Google-Calendar-style day view: one wide day column over a 24-hour grid,
 * an all-day strip for untimed goals, ghost slots for scheduled goals, and a
 * current-time line when viewing today. The sidebar carries the day's
 * Logged / Notes / Add panels.
 */
@Component({
  selector: 'app-day',
  standalone: true,
  imports: [GcFrameComponent, NgStyle, FormsModule, DayPanelsComponent, LogBlobComponent, LogSheetComponent, RouterLink, CoachIconComponent],
  templateUrl: './day.component.html',
  styleUrl: './day.component.scss',
})
export class DayComponent implements OnInit, AfterViewInit {
  private route   = inject(ActivatedRoute);
  private router  = inject(Router);
  private store   = inject(StoreService);
  readonly coach  = inject(CoachService);
  private readonly coachData = inject(CoachDataService);
  readonly self   = SELF;
  /** The coaching strip is a client's, or the demo's; not a plain account's. */
  readonly showCoachStrip = computed(() => this.coachData.demo() || this.coachData.isClient());
  private planner = inject(PlannerService);
  private destroy = inject(DestroyRef);
  readonly ui     = inject(CalUiService);

  readonly todayISO = todayLocalISO();

  // ── Route date ──────────────────────────────────────────────────────────
  readonly date = signal<string>(this.todayISO);

  readonly weekdayLabel = computed(() => {
    const { y, m, d } = isoToYMD(this.date());
    return DOW_LABELS[new Date(y, m, d).getDay()];
  });

  readonly dayNumber = computed(() => isoToYMD(this.date()).d);

  readonly isToday = computed(() => this.date() === this.todayISO);

  // ── Week strip (phones): the 7 days of this date's week, Sunday first ──
  readonly weekDays = computed(() => {
    const { y, m, d } = isoToYMD(this.date());
    const dow = new Date(y, m, d).getDay();
    const sunday = addDaysLocalISO(this.date(), -dow);
    const letters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    return Array.from({ length: 7 }, (_, i) => {
      const iso = addDaysLocalISO(sunday, i);
      return {
        iso,
        letter: letters[i],
        num: isoToYMD(iso).d,
        today: iso === this.todayISO,
        selected: iso === this.date(),
        dots: this.dotsByDate()[iso] ?? [],
      };
    });
  });

  private weekLogs = signal<Log[]>([]);

  /** Goal colors per date for the week strip dots (same rule as the year view). */
  readonly dotsByDate = computed<Record<string, string[]>>(() => {
    const out: Record<string, string[]> = {};
    for (const log of this.weekLogs()) {
      const colors: string[] = [];
      const seen = new Set<string>();
      for (const e of log.events) {
        if (seen.has(e.goalId)) continue;
        seen.add(e.goalId);
        if (!this.ui.isVisible(e.goalId)) continue;
        const goal = this.goals().find((g) => g.id === e.goalId);
        if (!goal) continue;
        colors.push(goalColor(goal));
      }
      if (colors.length > 0) out[log.date] = colors;
    }
    return out;
  });

  // ── Data ────────────────────────────────────────────────────────────────
  readonly goals       = this.store.goals;
  readonly goalsLoaded = this.store.goalsLoaded;

  readonly activeGoals = computed(() => this.goals().filter((g) => g.state === 'active'));

  private rawLog = signal<Log | null>(null);

  readonly events = computed<LogEvent[]>(() =>
    (this.rawLog()?.events ?? []).filter((e) => this.ui.isVisible(e.goalId)),
  );

  readonly notes = computed<Record<string, string>>(() => this.rawLog()?.notes ?? {});

  readonly journalEntries = signal<JournalEntry[]>([]);

  // ── Plan | Actual: planned blocks (planner API) + did entries (actual lane) ─
  readonly planBlocks = signal<PlanBlock[]>([]);
  readonly actuals = signal<TimeEntry[]>([]);
  readonly didEntries = signal<DidEntry[]>([]);

  readonly didTimed = computed(() => this.didEntries().filter((d) => d.startMin != null));
  readonly didUntimed = computed(() => this.didEntries().filter((d) => d.startMin == null));

  /** Timed log events render on the Actual lane at their real time. */
  readonly timedEvents = computed(() => this.events().filter((e) => !!e.time));

  // ── Discrepancy prompt (tap a planned block) ───────────────────────────
  readonly promptSlot = signal<GoalSlot | null>(null);
  readonly promptStep = signal<'choice' | 'else'>('choice');
  promptWhen = '';
  promptWhat = '';

  // ── Sidebar tabs ────────────────────────────────────────────────────────
  readonly activeTab = signal<'logged' | 'notes' | 'add'>('logged');

  // ── Time grid ───────────────────────────────────────────────────────────
  readonly HOURS = Array.from({ length: 24 }, (_, i) => i);
  readonly PX_PER_MIN = 1; // 60px per hour

  readonly scheduledGoals = computed(() =>
    this.activeGoals().filter((g) => !!g.goalTime && g.goalTime !== 'allday' && this.ui.isVisible(g.id)),
  );

  readonly allDayGoals = computed(() =>
    this.activeGoals().filter((g) => g.goalTime === 'allday' && this.ui.isVisible(g.id)),
  );

  readonly goalSlots = computed<GoalSlot[]>(() =>
    this.scheduledGoals().map((goal) => {
      const event = this.events().find((e) => e.goalId === goal.id) ?? null;
      const [h, m] = goal.goalTime!.split(':').map(Number);
      return {
        goal,
        event,
        top: (h * 60 + m) * this.PX_PER_MIN,
        height: Math.max(44, (event?.durationMin ?? 60) * this.PX_PER_MIN),
      };
    }),
  );

  private readonly scheduledGoalIds = computed(() =>
    new Set(this.scheduledGoals().map((g) => g.id)),
  );

  private readonly allDayGoalIds = computed(() =>
    new Set(this.allDayGoals().map((g) => g.id)),
  );

  readonly orphanTimedEvents = computed(() =>
    this.events().filter((e) => !!e.time && !this.scheduledGoalIds().has(e.goalId)),
  );

  readonly untimedEvents = computed(() =>
    this.events().filter(
      (e) => !e.time && !this.scheduledGoalIds().has(e.goalId) && !this.allDayGoalIds().has(e.goalId),
    ),
  );

  private readonly nowMinutes = signal(this.calcNowMinutes());
  readonly currentTimeTop = computed(() => this.nowMinutes() * this.PX_PER_MIN);

  @ViewChild('timeScroll') private timeScrollRef?: ElementRef<HTMLElement>;

  // ── Lifecycle ───────────────────────────────────────────────────────────

  async ngOnInit(): Promise<void> {
    if (!this.goalsLoaded()) await this.store.loadGoals();
    void this.coachData.ensureLoaded();

    const timer = setInterval(() => this.nowMinutes.set(this.calcNowMinutes()), 60_000);
    this.destroy.onDestroy(() => clearInterval(timer));

    this.route.params
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(async (params) => {
        const raw = params['date'] ?? '';
        this.date.set(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : this.todayISO);
        await this.refreshLog();
        setTimeout(() => this.scrollToNow());
      });
  }

  ngAfterViewInit(): void {
    this.scrollToNow();
  }

  private async refreshLog(): Promise<void> {
    const log = await this.store.readLog(this.date());
    this.rawLog.set(log);
    const { y, m, d } = isoToYMD(this.date());
    const sunday = addDaysLocalISO(this.date(), -new Date(y, m, d).getDay());
    try {
      this.weekLogs.set(await this.store.readLogsInRange({ from: sunday, to: addDaysLocalISO(sunday, 6) }));
    } catch {
      this.weekLogs.set([]);
    }
    try {
      this.journalEntries.set(await this.store.listJournal({ from: this.date(), to: this.date() }));
    } catch {
      this.journalEntries.set([]);
    }
    try {
      this.didEntries.set(await this.store.readDidEntries(this.date()));
    } catch {
      this.didEntries.set([]);
    }
    try {
      this.planBlocks.set(await this.planner.blocks(this.date()));
    } catch {
      this.planBlocks.set([]);
    }
    try {
      this.actuals.set(await this.planner.actuals(this.date()));
    } catch {
      this.actuals.set([]);
    }
    this.maybeOpenDemoPrompt();
    this.maybeOpenDemoAddPrompt();
  }

  /** Screenshot aid: ?demo=1&addprompt=plan (or =actual) opens the add prompt at 10:00 in that lane. */
  private maybeOpenDemoAddPrompt(): void {
    if (!DEMO_MODE) return;
    const v = new URLSearchParams(window.location.search).get('addprompt');
    if (!v) return;
    if (this.addPrompt()) return;
    this.openAddPrompt(v === 'actual' ? 'actual' : 'plan', 600);
  }

  /** Screenshot aid: ?demo=1&didprompt=1 opens the discrepancy prompt on the first missed slot. */
  private maybeOpenDemoPrompt(): void {
    if (!DEMO_MODE || !new URLSearchParams(window.location.search).has('didprompt')) return;
    const missed = this.goalSlots().find((s) => this.slotState(s) === 'missed');
    if (missed && !this.promptSlot()) this.openPrompt(missed);
  }

  // ── Helpers ─────────────────────────────────────────────────────────────

  goalColor(g: Goal | null | undefined): string { return goalColor(g); }

  openDay(iso: string): void {
    if (iso !== this.date()) this.router.navigate(['/day', iso]);
  }

  // ── Swipe to change day (phones) ────────────────────────────────────────
  private touchStart: { x: number; y: number; t: number } | null = null;

  onTouchStart(ev: TouchEvent): void {
    const t = ev.changedTouches[0];
    this.touchStart = { x: t.clientX, y: t.clientY, t: Date.now() };
  }

  onTouchEnd(ev: TouchEvent): void {
    if (!this.touchStart) return;
    const t = ev.changedTouches[0];
    const dir = classifySwipe({
      dx: t.clientX - this.touchStart.x,
      dy: t.clientY - this.touchStart.y,
      dtMs: Date.now() - this.touchStart.t,
    });
    this.touchStart = null;
    if (!dir) return;
    const next = addDaysLocalISO(this.date(), dir === 'next' ? 1 : -1);
    this.router.navigate(['/day', next]);
  }

  // ── Quick log FAB (same as Goals) ───────────────────────────────────────
  readonly logSheetOpen = signal(false);

  onLogged(): void {
    void this.refreshLog();
  }

  private calcNowMinutes(): number {
    const n = new Date();
    return n.getHours() * 60 + n.getMinutes();
  }

  private scrollToNow(): void {
    const el = this.timeScrollRef?.nativeElement;
    if (!el) return;
    const target = DEMO_DIDPROMPT
      ? 6 * 60
      : this.isToday()
        ? Math.max(0, this.currentTimeTop() - 90)
        : 7 * 60 - 30;
    el.scrollTop = target;
  }

  hourLabel(h: number): string {
    if (h === 0) return '';
    if (h === 12) return '12 PM';
    return h < 12 ? `${h} AM` : `${h - 12} PM`;
  }

  eventTop(e: LogEvent): number {
    if (!e.time) return 0;
    const [h, m] = e.time.split(':').map(Number);
    return (h * 60 + m) * this.PX_PER_MIN;
  }

  eventHeight(e: LogEvent): number {
    return Math.max(28, (e.durationMin ?? 60) * this.PX_PER_MIN);
  }

  eventTimeLabel(e: LogEvent): string {
    if (!e.time) return '';
    const [h, m] = e.time.split(':').map(Number);
    const start = h * 60 + m;
    const end = start + (e.durationMin ?? 60);
    const fmt = (min: number): string => {
      const hh = Math.floor(min / 60) % 24;
      const mm = min % 60;
      const ap = hh < 12 ? 'AM' : 'PM';
      const h12 = hh % 12 === 0 ? 12 : hh % 12;
      return `${h12}:${String(mm).padStart(2, '0')} ${ap}`;
    };
    return `${fmt(start)} – ${fmt(end)}`;
  }

  pillText(goal: Goal | null | undefined): string {
    return textOn(goalColor(goal));
  }

  /** done = logged; missed = its time passed with no log; planned = still ahead. */
  slotState(slot: GoalSlot): 'done' | 'missed' | 'planned' {
    if (slot.event) return 'done';
    const [h, m] = slot.goal.goalTime!.split(':').map(Number);
    const endMin = h * 60 + m + 60; // planned blocks default to 60m
    if (this.date() < this.todayISO) return 'missed';
    if (this.isToday() && endMin <= this.nowMinutes()) return 'missed';
    return 'planned';
  }

  slotStyles(slot: GoalSlot): Record<string, string> {
    const state = this.slotState(slot);
    if (state === 'done') {
      const color = goalColor(slot.goal);
      return { background: color, color: textOn(color) };
    }
    if (state === 'missed') {
      return {
        background: 'var(--surface-1, #FAFAFA)',
        color: 'var(--paper-faint, #9A9A9A)',
        border: '1.5px dashed #C9C9C9',
      };
    }
    const color = goalColor(slot.goal);
    return {
      background: 'var(--surface-1, #FAFAFA)',
      color: '#2B2B2B',
      'border-left': `3px solid ${color}`,
      'box-shadow': 'inset 0 0 0 1px var(--paper-line)',
    };
  }

  // ── Planned lane: planner blocks ───────────────────────────────────────

  private isoToMin(iso: string): number {
    const d = new Date(iso);
    return d.getHours() * 60 + d.getMinutes();
  }

  blockTop(b: PlanBlock): number { return this.isoToMin(b.start_at) * this.PX_PER_MIN; }

  blockHeight(b: PlanBlock): number {
    return Math.max(28, (this.isoToMin(b.end_at) - this.isoToMin(b.start_at)) * this.PX_PER_MIN);
  }

  blockTimeRange(b: PlanBlock): string {
    return `${this.fmtMin(this.isoToMin(b.start_at))} – ${this.fmtMin(this.isoToMin(b.end_at))}`;
  }

  // ── Actual lane: planner time entries (added by time) ──────────────────

  actualTop(e: TimeEntry): number { return this.isoToMin(e.started_at) * this.PX_PER_MIN; }

  actualHeight(e: TimeEntry): number {
    const dur = e.ended_at ? this.isoToMin(e.ended_at) - this.isoToMin(e.started_at) : 30;
    return Math.max(28, dur * this.PX_PER_MIN);
  }

  actualTimeRange(e: TimeEntry): string {
    return e.ended_at ? `${this.fmtMin(this.isoToMin(e.started_at))} – ${this.fmtMin(this.isoToMin(e.ended_at))}` : this.fmtMin(this.isoToMin(e.started_at));
  }

  // ── Empty-slot add prompt (Google Calendar style: tap a slot) ──────────

  readonly addPrompt = signal<{ lane: 'plan' | 'actual'; top: number; startMin: number } | null>(null);
  readonly addError = signal<string | null>(null);
  addTitle = '';
  addStart = '';
  addEnd = '';
  addDur = 60;

  openAddPrompt(lane: 'plan' | 'actual', startMin: number): void {
    this.closePrompt();
    this.closeEditActual();
    this.addPrompt.set({ lane, top: startMin * this.PX_PER_MIN, startMin });
    this.addError.set(null);
    this.addTitle = '';
    this.addStart = this.hhmm(startMin);
    this.addEnd = this.hhmm(Math.min(1439, startMin + 60));
    this.addDur = 60;
  }

  closeAddPrompt(): void { this.addPrompt.set(null); }

  private hhmm(min: number): string {
    return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
  }

  /**
   * Tap a time slot in a lane. The lane you tapped decides the type, the same
   * way Google Calendar creates an event in whichever column you tap; there is
   * no type switch inside the prompt. Tapping the open slot again closes it.
   */
  onLaneClick(lane: 'plan' | 'actual', ev: MouseEvent): void {
    ev.stopPropagation();
    const box = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const startMin = Math.max(0, Math.min(1410, Math.round(((ev.clientY - box.top) / this.PX_PER_MIN) / 30) * 30));
    const open = this.addPrompt();
    if (open && open.lane === lane && open.startMin === startMin) { this.closeAddPrompt(); return; }
    this.openAddPrompt(lane, startMin);
  }

  async saveAdd(): Promise<void> {
    const p = this.addPrompt();
    if (!p) return;
    const title = this.addTitle.trim();
    if (!title || !HHMM.test(this.addStart)) return;
    this.addError.set(null);
    try {
      if (p.lane === 'plan') {
        await this.planner.addBlock({ title, date: this.date(), start: this.addStart, duration_min: this.addDur });
      } else {
        if (!HHMM.test(this.addEnd)) return;
        await this.planner.logActual({ label: title, date: this.date(), start: this.addStart, end: this.addEnd });
      }
      this.addPrompt.set(null);
      await this.refreshLog();
    } catch (err) {
      this.addError.set(err instanceof Error ? err.message : 'Could not save.');
    }
  }

  // ── Edit an actual entry (when it happened) ─────────────────────────────

  readonly editingActual = signal<TimeEntry | null>(null);
  readonly actualError = signal<string | null>(null);
  editLabel = '';
  editStart = '';
  editEnd = '';

  onActualTap(e: TimeEntry): void {
    this.closeAddPrompt();
    this.closePrompt();
    this.editingActual.set(e);
    this.actualError.set(null);
    this.editLabel = e.label;
    this.editStart = this.hhmm(this.isoToMin(e.started_at));
    this.editEnd = e.ended_at ? this.hhmm(this.isoToMin(e.ended_at)) : '';
  }

  closeEditActual(): void { this.editingActual.set(null); }

  async saveActualEdit(): Promise<void> {
    const e = this.editingActual();
    if (!e) return;
    if (!this.editLabel.trim() || !HHMM.test(this.editStart) || !HHMM.test(this.editEnd)) return;
    this.actualError.set(null);
    try {
      await this.planner.updateActual(e.id, { label: this.editLabel.trim(), start: this.editStart, end: this.editEnd });
      this.editingActual.set(null);
      await this.refreshLog();
    } catch (err) {
      this.actualError.set(err instanceof Error ? err.message : 'Could not save.');
    }
  }

  async deleteActualEntry(): Promise<void> {
    const e = this.editingActual();
    if (!e) return;
    try {
      await this.planner.deleteActual(e.id);
    } finally {
      this.editingActual.set(null);
      await this.refreshLog();
    }
  }

  // ── Actual lane: did entries ───────────────────────────────────────────

  didTop(d: DidEntry): number { return (d.startMin ?? 0) * this.PX_PER_MIN; }

  didHeight(d: DidEntry): number {
    const dur = d.startMin != null && d.endMin != null ? d.endMin - d.startMin : 30;
    return Math.max(28, dur * this.PX_PER_MIN);
  }

  didStyles(d: DidEntry): Record<string, string> {
    if (d.goalId) {
      const color = goalColor(this.goalById(d.goalId));
      return { background: color, color: textOn(color) };
    }
    // Tasks and unlinked actuals: one neutral colour (user call, Dec 7), never a goal colour.
    return { background: '#696969', color: '#fff' };
  }

  private fmtMin(min: number): string {
    const h = Math.floor(min / 60) % 24;
    const m = min % 60;
    const ap = h < 12 ? 'AM' : 'PM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${String(m).padStart(2, '0')} ${ap}`;
  }

  didTimeRange(d: DidEntry): string {
    if (d.startMin == null) return '';
    return d.endMin != null ? `${this.fmtMin(d.startMin)} – ${this.fmtMin(d.endMin)}` : this.fmtMin(d.startMin);
  }

  // ── Discrepancy prompt actions ─────────────────────────────────────────

  openPrompt(slot: GoalSlot): void {
    this.promptSlot.set(slot);
    this.promptStep.set('choice');
    this.promptWhen = slot.goal.goalTime ?? '';
    this.promptWhat = '';
  }

  closePrompt(): void { this.promptSlot.set(null); }

  private promptWhenMin(): number | null {
    if (!HHMM.test(this.promptWhen)) return null;
    const [h, m] = this.promptWhen.split(':').map(Number);
    return h * 60 + m;
  }

  /** "Did it" — log the goal at the asked-for time (default: the planned time). */
  async didIt(): Promise<void> {
    const slot = this.promptSlot();
    if (!slot) return;
    const when = this.promptWhenMin();
    await this.store.appendLog(this.date(), {
      verb: 'done',
      goalId: slot.goal.id,
      time: when != null ? this.promptWhen : (slot.goal.goalTime ?? undefined),
      durationMin: 60,
    });
    this.closePrompt();
    await this.refreshLog();
  }

  /** "Did something else" — a did_entries row on the Actual lane; the plan stays dashed. */
  async didSomethingElse(): Promise<void> {
    const slot = this.promptSlot();
    const text = this.promptWhat.trim();
    if (!slot || !text) return;
    const startMin = this.promptWhenMin();
    await this.store.addDidEntry({
      date: this.date(),
      text,
      startMin,
      endMin: startMin != null ? startMin + 60 : null,
    });
    this.closePrompt();
    await this.refreshLog();
  }

  /** "Skipped" — nothing stored; a past unlogged slot already reads as missed. */
  skipped(): void { this.closePrompt(); }

  async onDidTap(d: DidEntry): Promise<void> {
    await this.store.deleteDidEntry(d.id);
    await this.refreshLog();
  }

  /** Remove a logged actual from the day, from the Logged panel. */
  async removeActual(a: TimeEntry): Promise<void> {
    try {
      await this.planner.deleteActual(a.id);
    } catch {
      this.addError.set('That entry could not be removed. Try again.');
    }
    await this.refreshLog();
  }

  /** Remove a logged did entry from the day, from the Logged panel. */
  async removeDid(d: DidEntry): Promise<void> {
    await this.store.deleteDidEntry(d.id);
    await this.refreshLog();
  }

  slotTimeRange(slot: GoalSlot): string {
    const [h, m] = slot.goal.goalTime!.split(':').map(Number);
    const endTotal = h * 60 + m + (slot.event?.durationMin ?? 60);
    const eh = Math.floor(endTotal / 60) % 24;
    const em = endTotal % 60;
    return `${slot.goal.goalTime} – ${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`;
  }

  goalById(id: string): Goal | undefined {
    return this.goals().find((g) => g.id === id);
  }

  noteForGoal(goalId: string): string {
    return this.notes()[goalId] ?? '';
  }

  eventLabel(e: LogEvent): string {
    const parts: string[] = [e.verb];
    if (e.time) parts.push(e.time);
    if (e.durationMin) parts.push(`${e.durationMin}m`);
    if (e.payload) parts.push(e.payload);
    return parts.join(' · ');
  }

  // ── Mutations ───────────────────────────────────────────────────────────

  async toggleAllDayGoal(goal: Goal): Promise<void> {
    const existing = this.events().find((e) => e.goalId === goal.id);
    if (existing) {
      await this.store.deleteLogEvent(this.date(), existing);
    } else {
      await this.store.appendLog(this.date(), { verb: 'done', goalId: goal.id });
    }
    await this.refreshLog();
  }

  async toggleSlot(slot: GoalSlot): Promise<void> {
    if (slot.event) {
      await this.store.deleteLogEvent(this.date(), slot.event);
      await this.refreshLog();
    } else {
      // Unlogged plan: ask what actually happened (did it / something else / skipped).
      this.openPrompt(slot);
    }
  }

  async deleteEvent(event: LogEvent): Promise<void> {
    await this.store.deleteLogEvent(this.date(), event);
    await this.refreshLog();
  }

  async addDefaultEvent(goal: Goal): Promise<void> {
    const baseline = goal.baseline as string | { intervalDays: number } | null;
    const event: LogEvent = typeof baseline === 'string'
      ? { verb: 'wake', time: '07:00', goalId: goal.id }
      : baseline?.intervalDays != null
        ? { verb: 'session', durationMin: 10, goalId: goal.id }
        : { verb: 'done', goalId: goal.id };
    await this.store.appendLog(this.date(), event);
    await this.refreshLog();
  }

  async saveNote(goalId: string, value: string): Promise<void> {
    if (value === this.noteForGoal(goalId)) return;
    await this.store.saveNote(this.date(), goalId, value);
    await this.refreshLog();
  }

  onNoteBlur(goalId: string, event: Event): void {
    const value = (event.target as HTMLTextAreaElement).value;
    this.saveNote(goalId, value);
  }

  // ── Coaching layer: what the coach put in this day ────────────────────────
  readonly coachEvents = computed<CoachingEvent[]>(() => {
    const iso = this.date();
    if (!iso) return [];
    if (!this.showCoachSample()) return [];
    const [y, m, d] = iso.split('-').map(Number);
    return this.coach.eventsForDow(new Date(y, m - 1, d).getDay());
  });

  /**
   * The sample week is demo material. A real account gets its own coach's
   * items or nothing, never a made-up practice session with a named role.
   */
  readonly showCoachSample = computed(() => this.coachData.ready() && !this.coachData.me());

  /** Nothing printed until the account is known, so no invented item flashes up. */
  readonly coachStripReady = computed(() => this.coachData.ready());

  coachTime(e: CoachingEvent): string {
    const h = Math.floor(e.start);
    const mins = Math.round((e.start - h) * 60);
    const suffix = h < 12 ? 'AM' : 'PM';
    const hour = h % 12 === 0 ? 12 : h % 12;
    return `${hour}:${String(mins).padStart(2, '0')} ${suffix}`;
  }
}

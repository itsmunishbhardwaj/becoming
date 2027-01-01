import {
  Component, inject, signal, computed, OnInit, AfterViewInit, DestroyRef,
  ViewChild, ElementRef,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgStyle } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { StoreService } from '../services/store.service';
import { CalUiService } from '../cal/cal-ui.service';
import { GcFrameComponent } from '../cal/gc-frame.component';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { SELF, type CoachingEvent } from '../core/coach';
import { todayLocalISO, addDaysLocalISO } from '../core/date';
import { goalColor } from '../core/goalColor';
import { textOn } from '../cal/color.util';
import type { Goal, Log, LogEvent } from '../core/types';

const DOW_3 = ['SUN','MON','TUE','WED','THU','FRI','SAT'];

interface WeekDay {
  iso: string;
  dow: string;
  num: number;
  isToday: boolean;
}

export interface WeekSlot {
  goal: Goal;
  event: LogEvent | null;
  top: number;
  height: number;
}

function sundayOf(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() - d.getDay());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function normalizeParam(raw: string): string | null {
  if (/^\d{8}$/.test(raw)) {
    return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return null;
}

/**
 * Google-Calendar-style week view: day columns over a 24-hour grid, an
 * all-day row for untimed goals, ghost slots for scheduled goals that fill
 * when logged, and a current-time line on today.
 */
@Component({
  selector: 'app-week',
  standalone: true,
  imports: [GcFrameComponent, NgStyle, CoachIconComponent],
  templateUrl: './week.component.html',
  styleUrl: './week.component.scss',
})
export class WeekComponent implements OnInit, AfterViewInit {
  private route   = inject(ActivatedRoute);
  private router  = inject(Router);
  private store   = inject(StoreService);
  readonly coach  = inject(CoachService);
  private coachData = inject(CoachDataService);
  readonly self   = SELF;
  private destroy = inject(DestroyRef);
  readonly ui     = inject(CalUiService);

  readonly todayISO = todayLocalISO();

  readonly anchorISO = signal<string>(this.todayISO);
  readonly goals       = this.store.goals;
  readonly goalsLoaded = this.store.goalsLoaded;
  private rawLogs = signal<Log[]>([]);

  readonly HOURS = Array.from({ length: 24 }, (_, i) => i);
  readonly PX_PER_MIN = 1;

  private readonly nowMinutes = signal(this.calcNowMinutes());
  readonly currentTimeTop = computed(() => this.nowMinutes() * this.PX_PER_MIN);

  @ViewChild('weekScroll') private scrollRef?: ElementRef<HTMLElement>;
  @ViewChild('weekX') private scrollXRef?: ElementRef<HTMLElement>;

  // Phone-only 3-day mode (GC's "3 days" view); toggle hidden on desktop.
  readonly threeDay = signal<boolean>(
    typeof localStorage !== 'undefined' && localStorage.getItem('becoming-week3d') === '1',
  );

  toggleThreeDay(): void {
    const v = !this.threeDay();
    this.threeDay.set(v);
    try { localStorage.setItem('becoming-week3d', v ? '1' : '0'); } catch { /* private mode */ }
  }

  readonly activeGoals = computed(() => this.goals().filter((g) => g.state === 'active'));

  readonly scheduledGoals = computed(() =>
    this.activeGoals().filter((g) => !!g.goalTime && g.goalTime !== 'allday' && this.ui.isVisible(g.id)),
  );

  readonly allDayGoals = computed(() =>
    this.activeGoals().filter((g) => g.goalTime === 'allday' && this.ui.isVisible(g.id)),
  );

  private readonly scheduledGoalIds = computed(() =>
    new Set(this.scheduledGoals().map((g) => g.id)),
  );

  private readonly allDayGoalIds = computed(() =>
    new Set(this.allDayGoals().map((g) => g.id)),
  );

  readonly days = computed<WeekDay[]>(() => {
    // Phone 3-day mode: the anchor day plus the next two.
    if (this.threeDay()) {
      const out: WeekDay[] = [];
      for (let i = 0; i < 3; i++) {
        const iso = addDaysLocalISO(this.anchorISO(), i);
        const d = new Date(iso + 'T00:00:00');
        out.push({ iso, dow: DOW_3[d.getDay()], num: d.getDate(), isToday: iso === this.todayISO });
      }
      return out;
    }
    const start = sundayOf(this.anchorISO());
    const out: WeekDay[] = [];
    for (let i = 0; i < 7; i++) {
      const iso = addDaysLocalISO(start, i);
      const d = new Date(iso + 'T00:00:00');
      out.push({
        iso,
        dow: DOW_3[d.getDay()],
        num: d.getDate(),
        isToday: iso === this.todayISO,
      });
    }
    return out;
  });

  private readonly logsByDate = computed<Record<string, Log>>(() =>
    Object.fromEntries(this.rawLogs().map((l) => [l.date, l])),
  );

  eventsFor(iso: string): LogEvent[] {
    return (this.logsByDate()[iso]?.events ?? [])
      .filter((e) => this.ui.isVisible(e.goalId));
  }

  slotsFor(iso: string): WeekSlot[] {
    const events = this.eventsFor(iso);
    return this.scheduledGoals().map((goal) => {
      const event = events.find((e) => e.goalId === goal.id) ?? null;
      const [h, m] = goal.goalTime!.split(':').map(Number);
      return {
        goal,
        event,
        top: (h * 60 + m) * this.PX_PER_MIN,
        height: Math.max(40, (event?.durationMin ?? 60) * this.PX_PER_MIN),
      };
    });
  }

  orphanTimedFor(iso: string): LogEvent[] {
    return this.eventsFor(iso).filter(
      (e) => !!e.time && !this.scheduledGoalIds().has(e.goalId),
    );
  }

  untimedFor(iso: string): LogEvent[] {
    return this.eventsFor(iso).filter(
      (e) => !e.time && !this.scheduledGoalIds().has(e.goalId) && !this.allDayGoalIds().has(e.goalId),
    );
  }

  hasAllDayContent = computed(() => {
    if (this.allDayGoals().length > 0) return true;
    return this.days().some((d) => this.untimedFor(d.iso).length > 0);
  });

  // ── Lifecycle ───────────────────────────────────────────────────────────

  async ngOnInit(): Promise<void> {
    if (!this.goalsLoaded()) await this.store.loadGoals();
    void this.coachData.ensureLoaded();
    const timer = setInterval(() => this.nowMinutes.set(this.calcNowMinutes()), 60_000);
    this.destroy.onDestroy(() => clearInterval(timer));

    this.route.params
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(async (params) => {
        const iso = normalizeParam(params['week'] ?? '') ?? this.todayISO;
        this.anchorISO.set(iso);
        if (this.route.snapshot.queryParamMap.get('3d') === '1' && !this.threeDay()) {
          this.toggleThreeDay();
        }
        const start = sundayOf(iso);
        // Cover the 3-day overflow past Saturday when the anchor is Fri/Sat.
        this.rawLogs.set(await this.store.readLogsInRange({
          from: start,
          to: addDaysLocalISO(start, 9),
        }));
        setTimeout(() => this.scrollToStart());
      });
  }

  ngAfterViewInit(): void {
    this.scrollToStart();
  }

  private scrollToStart(): void {
    const el = this.scrollRef?.nativeElement;
    if (!el) return;
    const todayCol = this.days().some((d) => d.isToday);
    el.scrollTop = todayCol
      ? Math.max(0, this.currentTimeTop() - 120)
      : 7 * 60 - 60;

    // On phones the grid is wider than the viewport: bring today's column
    // into view instead of leaving the user at the week's left edge.
    const x = this.scrollXRef?.nativeElement;
    if (x && x.scrollWidth > x.clientWidth) {
      const idx = this.days().findIndex((d) => d.isToday);
      if (idx >= 0) {
        const colW = (x.scrollWidth - 40) / 7;
        x.scrollLeft = Math.max(0, 40 + idx * colW - (x.clientWidth - colW) / 2);
      }
    }
  }

  private calcNowMinutes(): number {
    const n = new Date();
    return n.getHours() * 60 + n.getMinutes();
  }

  // ── Display helpers ─────────────────────────────────────────────────────

  goalColor(g: Goal | null | undefined): string { return goalColor(g); }

  goalById(id: string): Goal | undefined {
    return this.goals().find((g) => g.id === id);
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
    return Math.max(26, (e.durationMin ?? 60) * this.PX_PER_MIN);
  }

  pillText(goal: Goal | null | undefined): string {
    return textOn(goalColor(goal));
  }

  slotStyles(goal: Goal, logged: boolean): Record<string, string> {
    const color = goalColor(goal);
    return logged
      ? { background: color, color: textOn(color) }
      : {
          background: 'var(--surface-1, #FAFAFA)',
          color: '#2B2B2B',
          'border-left': `3px solid ${color}`,
          'box-shadow': 'inset 0 0 0 1px var(--paper-line)',
        };
  }

  slotTimeRange(slot: WeekSlot): string {
    const [h, m] = slot.goal.goalTime!.split(':').map(Number);
    const dur = slot.event?.durationMin ?? 60;
    const end = h * 60 + m + dur;
    const eh = Math.floor(end / 60) % 24;
    const em = end % 60;
    return `${slot.goal.goalTime} – ${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`;
  }

  // ── Navigation ──────────────────────────────────────────────────────────

  openDay(iso: string): void {
    this.router.navigate(['/day', iso]);
  }

  // ── Mutations ───────────────────────────────────────────────────────────

  private async refresh(): Promise<void> {
    const start = sundayOf(this.anchorISO());
    this.rawLogs.set(await this.store.readLogsInRange({
      from: start,
      to: addDaysLocalISO(start, 6),
    }));
  }

  async toggleSlot(iso: string, slot: WeekSlot): Promise<void> {
    if (slot.event) {
      await this.store.deleteLogEvent(iso, slot.event);
    } else {
      await this.store.appendLog(iso, {
        verb: 'done',
        goalId: slot.goal.id,
        time: slot.goal.goalTime ?? undefined,
        durationMin: 60,
      });
    }
    await this.refresh();
  }

  async toggleAllDayGoal(iso: string, goal: Goal): Promise<void> {
    const existing = this.eventsFor(iso).find((e) => e.goalId === goal.id);
    if (existing) {
      await this.store.deleteLogEvent(iso, existing);
    } else {
      await this.store.appendLog(iso, { verb: 'done', goalId: goal.id });
    }
    await this.refresh();
  }

  async deleteEvent(iso: string, event: LogEvent): Promise<void> {
    await this.store.deleteLogEvent(iso, event);
    await this.refresh();
  }

  // ── Coaching items in the grid ────────────────────────────────────────────
  /**
   * The sample week is demo material: a real account never sees a made-up
   * practice session in its grid, only its own coach's items.
   */
  readonly showCoachSample = computed(() => this.coachData.ready() && !this.coachData.live());

  /** The coaching items that belong to a column's weekday. */
  coachEventsFor(iso: string): CoachingEvent[] {
    if (!this.showCoachSample()) return [];
    const [y, m, d] = iso.split('-').map(Number);
    return this.coach.eventsForDow(new Date(y, m - 1, d).getDay());
  }

  coachTop(e: CoachingEvent): number {
    return e.start * 60;
  }

  coachHeight(e: CoachingEvent): number {
    return Math.max(20, e.hours * 60 - 3);
  }

  coachColor(e: CoachingEvent): string {
    return `var(--cat-${e.cat})`;
  }
}

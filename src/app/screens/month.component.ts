import {
  Component, inject, signal, computed, OnInit, DestroyRef,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { StoreService } from '../services/store.service';
import { CalUiService } from '../cal/cal-ui.service';
import { GcFrameComponent } from '../cal/gc-frame.component';
import { todayLocalISO } from '../core/date';
import { goalColor } from '../core/goalColor';
import { planDayTap } from '../core/dayTap';
import { textOn } from '../cal/color.util';
import type { Goal, Log, LogEvent } from '../core/types';

const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DOWS = ['SUN','MON','TUE','WED','THU','FRI','SAT'];

interface MonthCell {
  iso: string;
  label: string;
  inMonth: boolean;
}

export interface MonthChip {
  key: string;
  label: string;
  color: string;
  textColor: string;
}

function parseYYYYMM(raw: string): { year: string; monthIdx: number } | null {
  if (!raw) return null;
  const m = raw.match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const monthIdx = parseInt(m[2], 10) - 1;
  if (monthIdx < 0 || monthIdx > 11) return null;
  return { year: m[1], monthIdx };
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function dateToISO(dt: Date): string {
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

/**
 * Google-Calendar-style month grid: full-bleed weeks, day numbers (today
 * circled), and one colored chip per goal marked on a day. Clicking a day
 * with a goal selected in the sidebar toggles that goal's mark; clicking a
 * chip or a day without a selection opens the day.
 */
@Component({
  selector: 'app-month',
  standalone: true,
  imports: [GcFrameComponent],
  templateUrl: './month.component.html',
  styleUrl: './month.component.scss',
})
export class MonthComponent implements OnInit {
  private route   = inject(ActivatedRoute);
  private router  = inject(Router);
  private store   = inject(StoreService);
  private destroy = inject(DestroyRef);
  readonly ui     = inject(CalUiService);

  readonly todayISO = todayLocalISO();
  readonly dows = DOWS;

  // ── Parsed route param ─────────────────────────────────────────────────
  readonly year     = signal<string>(new Date().getFullYear().toString());
  readonly monthIdx = signal<number>(new Date().getMonth());

  // ── Data ───────────────────────────────────────────────────────────────
  readonly goals       = this.store.goals;
  readonly goalsLoaded = this.store.goalsLoaded;
  private rawLogs      = signal<Log[]>([]);

  readonly anchorISO = computed(() => `${this.year()}-${pad(this.monthIdx() + 1)}-01`);

  readonly pen = computed(() => {
    const id = this.ui.penId();
    return id ? (this.goals().find((g) => g.id === id) ?? null) : null;
  });

  // ── Grid (6 weeks, including adjacent-month days) ──────────────────────
  readonly cells = computed<MonthCell[]>(() => {
    const y = +this.year();
    const m = this.monthIdx();
    const firstDow = new Date(y, m, 1).getDay();
    const start = new Date(y, m, 1 - firstDow);
    const out: MonthCell[] = [];
    for (let i = 0; i < 42; i++) {
      const dt = new Date(start);
      dt.setDate(start.getDate() + i);
      const inMonth = dt.getMonth() === m;
      const day = dt.getDate();
      const label = day === 1 ? `${MONTHS_SHORT[dt.getMonth()]} 1` : String(day);
      out.push({ iso: dateToISO(dt), label, inMonth });
    }
    return out;
  });

  // ── Chips: one per goal per day, from logged events ────────────────────
  readonly chipsByDate = computed<Record<string, MonthChip[]>>(() => {
    const out: Record<string, MonthChip[]> = {};
    for (const log of this.rawLogs()) {
      const chips: MonthChip[] = [];
      const seen = new Set<string>();
      log.events.forEach((e: LogEvent, i: number) => {
        if (seen.has(e.goalId)) return;
        seen.add(e.goalId);
        if (!this.ui.isVisible(e.goalId)) return;
        const goal = this.goals().find((g) => g.id === e.goalId);
        if (!goal) return;
        const color = goalColor(goal);
        chips.push({
          key: `${log.date}-${e.goalId}-${i}`,
          label: goal.name,
          color,
          textColor: textOn(color),
        });
      });
      if (chips.length > 0) out[log.date] = chips;
    }
    return out;
  });

  chipsFor(iso: string): MonthChip[] {
    return this.chipsByDate()[iso] ?? [];
  }

  // The pen goal's own event on a date (for toggling off).
  private readonly penEventByDate = computed<Record<string, LogEvent>>(() => {
    const p = this.pen();
    if (!p) return {};
    const out: Record<string, LogEvent> = {};
    for (const l of this.rawLogs()) {
      const evt = l.events.find((e) => e.goalId === p.id);
      if (evt) out[l.date] = evt;
    }
    return out;
  });

  async ngOnInit(): Promise<void> {
    if (!this.goalsLoaded()) await this.store.loadGoals();

    this.route.params
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(async (params) => {
        const parsed = parseYYYYMM(params['month'] ?? '');
        if (parsed) {
          this.year.set(parsed.year);
          this.monthIdx.set(parsed.monthIdx);
        } else {
          const now = new Date();
          this.year.set(now.getFullYear().toString());
          this.monthIdx.set(now.getMonth());
        }
        const penQ = this.route.snapshot.queryParamMap.get('pen');
        if (penQ && !this.ui.penId()) this.ui.setPen(penQ);
        const selQ = this.route.snapshot.queryParamMap.get('sel');
        this.selectedISO.set(selQ && /^\d{4}-\d{2}-\d{2}$/.test(selQ) ? selQ : null);
        await this.refreshLogs();
      });
  }

  private async refreshLogs(): Promise<void> {
    const cells = this.cells();
    if (cells.length === 0) return;
    const ls = await this.store.readLogsInRange({
      from: cells[0].iso,
      to: cells[cells.length - 1].iso,
    });
    this.rawLogs.set(ls);
  }

  // ── Interactions ───────────────────────────────────────────────────────

  async onCellClick(cell: MonthCell): Promise<void> {
    const p = this.pen();
    if (!p) {
      // Phones: first tap selects the day and shows the agenda preview
      // under the grid; tapping the selected day again opens it.
      const phone = typeof window !== 'undefined' && window.innerWidth < 768;
      if (phone && this.selectedISO() !== cell.iso) {
        this.selectedISO.set(cell.iso);
        return;
      }
      this.openDay(cell.iso);
      return;
    }
    const plan = planDayTap({
      goal: p,
      dateISO: cell.iso,
      existingEvent: this.penEventByDate()[cell.iso] ?? null,
    });
    if (!plan) return;
    if (plan.type === 'delete') {
      await this.store.deleteLogEvent(cell.iso, plan.event);
    } else {
      await this.store.appendLog(cell.iso, plan.event);
    }
    await this.refreshLogs();
  }

  openDay(iso: string): void {
    this.router.navigate(['/day', iso]);
  }

  // ── Phone agenda preview: first tap selects, second tap opens ─────────
  readonly selectedISO = signal<string | null>(null);

  readonly selectedLabel = computed(() => {
    const iso = this.selectedISO();
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00');
    return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  });

  readonly selectedEvents = computed(() => {
    const iso = this.selectedISO();
    if (!iso) return [];
    const log = this.rawLogs().find((l) => l.date === iso);
    if (!log) return [];
    return log.events
      .filter((e) => this.ui.isVisible(e.goalId))
      .map((e) => {
        const goal = this.goals().find((g) => g.id === e.goalId) ?? null;
        return { event: e, name: goal?.name ?? e.verb, color: goalColor(goal) };
      })
      .slice(0, 5);
  });
}

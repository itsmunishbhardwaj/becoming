import {
  Component, inject, signal, computed, OnInit, DestroyRef,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { StoreService } from '../services/store.service';
import { CalUiService } from '../cal/cal-ui.service';
import { GcFrameComponent } from '../cal/gc-frame.component';
import { todayLocalISO } from '../core/date';
import { goalColor } from '../core/goalColor';
import { goalPlanYear, isPlanned, startMonthIndex, nextYearOf, PLAN_MONTHS } from '../core/planYear';
import type { Goal, Log } from '../core/types';

const MONTHS_FULL = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
];
const DOW_SHORT = ['S','M','T','W','T','F','S'];

interface YearCell {
  iso: string | null;
  day: number | null;
}

interface YearMonth {
  idx: number;
  name: string;
  cells: YearCell[];
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Google-Calendar-style year view: twelve mini month grids. Today is
 * circled, days with marks get small goal-colored dots, clicking a month
 * name opens the month and clicking a day opens the day.
 */
@Component({
  selector: 'app-calendar',
  standalone: true,
  imports: [GcFrameComponent, RouterLink],
  templateUrl: './calendar.component.html',
  styleUrl: './calendar.component.scss',
})
export class CalendarComponent implements OnInit {
  private route   = inject(ActivatedRoute);
  private router  = inject(Router);
  private store   = inject(StoreService);
  private destroy = inject(DestroyRef);
  readonly ui     = inject(CalUiService);

  readonly todayISO = todayLocalISO();
  readonly dowShort = DOW_SHORT;

  readonly year = signal<string>(new Date().getFullYear().toString());

  // Anchor the frame (and sidebar mini calendar) on today when viewing the
  // current year, on January otherwise.
  readonly anchorISO = computed(() =>
    this.year() === this.todayISO.slice(0, 4) ? this.todayISO : `${this.year()}-01-01`,
  );

  readonly goals       = this.store.goals;
  readonly goalsLoaded = this.store.goalsLoaded;
  private rawLogs = signal<Log[]>([]);

  readonly months = computed<YearMonth[]>(() => {
    const y = +this.year();
    return MONTHS_FULL.map((name, idx) => {
      const firstDow = new Date(y, idx, 1).getDay();
      const days = new Date(y, idx + 1, 0).getDate();
      const cells: YearCell[] = Array.from({ length: firstDow }, () => ({ iso: null, day: null }));
      for (let d = 1; d <= days; d++) {
        cells.push({ iso: `${y}-${pad(idx + 1)}-${pad(d)}`, day: d });
      }
      return { idx, name, cells };
    });
  });

  /** Goal colors per date, for the dots under marked days. */
  readonly dotsByDate = computed<Record<string, string[]>>(() => {
    const out: Record<string, string[]> = {};
    for (const log of this.rawLogs()) {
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

  dotsFor(iso: string | null): string[] {
    if (!iso) return [];
    return this.dotsByDate()[iso] ?? [];
  }

  async ngOnInit(): Promise<void> {
    if (!this.goalsLoaded()) await this.store.loadGoals();

    this.route.params
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(async (params) => {
        const raw = params['year'] ?? '';
        this.year.set(/^\d{4}$/.test(raw) ? raw : new Date().getFullYear().toString());
        await this.refreshLogs();
      });
  }

  private async refreshLogs(): Promise<void> {
    const y = this.year();
    this.rawLogs.set(await this.store.readLogsInRange({
      from: `${y}-01-01`,
      to: `${y}-12-31`,
    }));
  }

  // ── The plan for this year ─────────────────────────────────────────────
  readonly thisYear = Number(this.todayISO.slice(0, 4));

  /** Goals written down for the year on screen, none of which has started yet. */
  readonly plannedHere = computed<Goal[]>(() =>
    this.goals().filter((g) => goalPlanYear(g) === +this.year() && isPlanned(g, this.todayISO)),
  );

  /** Planned goals by the month they start in. */
  readonly plannedByMonth = computed<Record<number, Goal[]>>(() => {
    const out: Record<number, Goal[]> = {};
    for (const g of this.plannedHere()) {
      const m = startMonthIndex(g);
      (out[m] ??= []).push(g);
    }
    return out;
  });

  readonly nextYear = computed(() => +this.year() + 1);

  /** On the current year, point at next year before it is on the calendar. */
  readonly planPrompt = computed(() => {
    if (this.plannedHere().length > 0) return null;
    if (+this.year() !== this.thisYear) return null;
    return nextYearOf(this.todayISO);
  });

  monthLabel(monthIdx: number): string {
    const first = (this.plannedByMonth()[monthIdx] ?? [])[0];
    return first ? `${PLAN_MONTHS[monthIdx].slice(0, 3)} · ${first.name}` : '';
  }

  openMonth(monthIdx: number): void {
    this.router.navigate(['/month', `${this.year()}-${pad(monthIdx + 1)}`]);
  }

  openDay(cell: YearCell): void {
    if (!cell.iso) return;
    this.router.navigate(['/day', cell.iso]);
  }
}

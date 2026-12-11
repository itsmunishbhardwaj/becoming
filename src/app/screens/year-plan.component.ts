import {
  Component, inject, signal, computed, OnInit, DestroyRef,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { StoreService } from '../services/store.service';
import { CATS } from '../core/tokens';
import { goalColor } from '../core/goalColor';
import { todayLocalISO } from '../core/date';
import { buildRounds } from '../core/goalTypes/simple';
import {
  PLAN_MONTHS, goalStartsOn, goalPlanYear, isPlanned, daysBetween, startMonthIndex,
  withStartMonth, nextYearOf,
} from '../core/planYear';
import type { Goal, GoalLevel } from '../core/types';
import { DEMO_ADD_FORM } from '../cal/demo';
import { UiCardComponent } from '../ui/card.component';
import { UiButtonComponent } from '../ui/button.component';

const LADDER: { key: GoalLevel; label: string; hint: string }[] = [
  { key: 'vision',     label: 'Vision',           hint: 'Who you are becoming' },
  { key: 'year',       label: '1-Year Goals',     hint: 'What this year is for' },
  { key: 'month',      label: '1-Month Projects', hint: 'What you finish along the way' },
  { key: 'lever',      label: 'Daily Levers',     hint: 'What you do most days' },
  { key: 'constraint', label: 'Constraints',      hint: 'What you hold back from' },
];

const PARENT_RUNG: Record<GoalLevel, GoalLevel | null> = {
  vision: null,
  year: 'vision',
  month: 'year',
  lever: 'month',
  constraint: 'lever',
};

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function slugify(s: string): string {
  return s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'goal';
}

interface RungGoal {
  goal: Goal;
  planned: boolean;
  startMonth: string;
  parentName: string | null;
}

interface Rung {
  key: GoalLevel;
  label: string;
  hint: string;
  goals: RungGoal[];
}

/**
 * A year you are planning before it starts. Goals live on the same ladder as
 * the rest of Becoming; the difference is that a goal written here starts in
 * the future, so it asks nothing of you until its first day.
 */
@Component({
  selector: 'app-year-plan',
  standalone: true,
  imports: [RouterLink, FormsModule, UiCardComponent, UiButtonComponent],
  templateUrl: './year-plan.component.html',
  styleUrl: './year-plan.component.scss',
})
export class YearPlanComponent implements OnInit {
  private store   = inject(StoreService);
  private route   = inject(ActivatedRoute);
  private destroy = inject(DestroyRef);

  readonly today   = todayLocalISO();
  readonly months  = PLAN_MONTHS;
  readonly catKeys = Object.keys(CATS);
  readonly CATS    = CATS;

  readonly year = signal<number>(nextYearOf(todayLocalISO()));

  // One open add-form at a time.
  readonly openRung    = signal<GoalLevel | null>(null);
  readonly draftName   = signal('');
  readonly draftCat    = signal(Object.keys(CATS)[0]);
  readonly draftMonth  = signal(0);
  readonly draftParent = signal('');
  readonly error       = signal('');
  readonly saving      = signal(false);

  readonly goalsForYear = computed(() => this.store.goals().filter((g) => goalPlanYear(g) === this.year()));

  readonly ladder = computed<Rung[]>(() => {
    const all = this.goalsForYear();
    return LADDER.map((rung) => ({
      ...rung,
      goals: all
        .filter((g) => g.level === rung.key)
        .map((g): RungGoal => ({
          goal: g,
          planned: isPlanned(g, this.today),
          startMonth: PLAN_MONTHS[startMonthIndex(g)],
          parentName: all.find((p) => p.id === g.parentGoalId)?.name ?? null,
        }))
        .sort((a, b) => goalStartsOn(a.goal).localeCompare(goalStartsOn(b.goal))),
    }));
  });

  readonly rungGoalCount = computed(() => this.ladder().reduce((n, r) => n + r.goals.length, 0));

  /** Goals written for this year that are not on the ladder. */
  readonly offLadder = computed(() => this.goalsForYear().filter((g) => !g.level));

  readonly plannedCount = computed(() => this.goalsForYear().filter((g) => isPlanned(g, this.today)).length);

  /** The first thing that happens in this year. */
  readonly firstStart = computed(() => {
    const starts = this.goalsForYear().map(goalStartsOn).sort();
    return starts[0] ?? null;
  });

  readonly timingLine = computed(() => {
    const year = this.year();
    const first = this.firstStart();
    if (!first) return `Nothing written down for ${year} yet.`;
    const days = daysBetween(this.today, first);
    const month = PLAN_MONTHS[Number(first.slice(5, 7)) - 1];
    const day = Number(first.slice(8, 10));
    if (days > 1) return `First thing starts in ${days} days, on ${day} ${month} ${year}.`;
    if (days === 1) return `First thing starts tomorrow, on ${day} ${month} ${year}.`;
    if (days === 0) return `It starts today, ${day} ${month} ${year}.`;
    return `Started ${day} ${month} ${year}.`;
  });

  readonly isNextYear = computed(() => this.year() === nextYearOf(this.today));
  readonly isPast     = computed(() => this.year() < Number(this.today.slice(0, 4)));

  async ngOnInit(): Promise<void> {
    if (!this.store.goalsLoaded()) await this.store.loadGoals();

    this.route.params
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe((params) => {
        const raw = params['year'] ?? '';
        if (/^\d{4}$/.test(raw)) this.year.set(Number(raw));
        if (DEMO_ADD_FORM && this.openRung() === null) this.toggleAdd('year');
      });
  }

  // ── Add form ──────────────────────────────────────────────────────────────

  parentOptions(rung: GoalLevel): Goal[] {
    const parentRung = PARENT_RUNG[rung];
    if (!parentRung) return [];
    return this.goalsForYear().filter((g) => g.level === parentRung);
  }

  toggleAdd(rung: GoalLevel): void {
    if (this.openRung() === rung) {
      this.openRung.set(null);
      return;
    }
    this.openRung.set(rung);
    this.draftName.set('');
    this.draftCat.set(Object.keys(CATS)[0]);
    this.draftMonth.set(0);
    const parents = this.parentOptions(rung);
    this.draftParent.set(parents[0]?.id ?? '');
    this.error.set('');
  }

  private uniqueId(name: string): string {
    const taken = new Set(this.store.goals().map((g) => g.id));
    const base = slugify(name);
    if (!taken.has(base)) return base;
    const withYear = `${base}-${this.year()}`;
    if (!taken.has(withYear)) return withYear;
    let n = 2;
    while (taken.has(`${withYear}-${n}`)) n++;
    return `${withYear}-${n}`;
  }

  async add(rung: GoalLevel): Promise<void> {
    const name = this.draftName().trim();
    if (!name) {
      this.error.set('Give it a name first.');
      return;
    }
    this.error.set('');
    this.saving.set(true);
    const year = this.year();
    const start = `${year}-${pad(Number(this.draftMonth()) + 1)}-01`;
    const end = `${year}-12-31`;
    const goal: Goal = {
      id: this.uniqueId(name),
      name,
      cat: this.draftCat(),
      type: 'tracker',
      state: 'planned',
      baseline: null,
      target: null,
      endDate: end,
      currentRound: 1,
      createdAt: this.today,
      ambition: name,
      rounds: buildRounds(null, null, start, end),
      howWeGetThere: '',
      indicators: { right: [], wrong: [], stall: [] },
      goalTime: null,
      level: rung,
      parentGoalId: this.draftParent() || null,
    };
    try {
      await this.store.saveGoal(goal);
      this.openRung.set(null);
      this.draftName.set('');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not save that.');
    } finally {
      this.saving.set(false);
    }
  }

  async changeMonth(goal: Goal, monthIdx: number): Promise<void> {
    await this.store.saveGoal(withStartMonth(goal, this.year(), Number(monthIdx)));
  }

  async remove(goal: Goal): Promise<void> {
    await this.store.deleteGoal(goal.id);
  }

  colorOf(g: Goal): string { return goalColor(g); }

  monthValue(goal: Goal): number { return startMonthIndex(goal); }
}

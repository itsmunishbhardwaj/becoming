import { Component, inject, signal, computed, OnInit, effect } from '@angular/core';
import { RouterLink } from '@angular/router';
import { StoreService } from '../services/store.service';
import { CoachService } from '../services/coach.service';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { SELF, catColor, COACH_CATS, moduleStatus } from '../core/coach';
import { advanceGoal } from '../core/rounds';
import { getStreaks } from '../core/streaks';
import { momentum } from '../core/adherence';
import { generateInsights } from '../core/insights';
import { todayLocalISO } from '../core/date';
import { goalColor } from '../core/goalColor';
import { deadlineLine, pickFocus } from '../core/focus';
import { goalPlanYear, isPlanned, nextYearOf } from '../core/planYear';
import type { GoalLevel, InsightQuestion } from '../core/types';
import type { Log } from '../core/types';
import { GoalCardComponent, type EnrichedGoal } from '../components/goal-card.component';
import { InsightCardComponent } from '../components/insight-card.component';
import { LogBlobComponent } from '../components/log-blob.component';
import { LogSheetComponent } from '../components/log-sheet.component';
import { MiniYearGridComponent } from '../components/mini-year-grid.component';
import { UiCardComponent } from '../ui/card.component';
import { UiButtonComponent } from '../ui/button.component';
import { UiEmptyStateComponent } from '../ui/empty-state.component';

const YEAR = new Date().getFullYear();

@Component({
  selector: 'app-goals',
  standalone: true,
  imports: [RouterLink, GoalCardComponent, InsightCardComponent, LogBlobComponent, LogSheetComponent, MiniYearGridComponent, UiCardComponent, UiButtonComponent, UiEmptyStateComponent, CoachIconComponent],
  templateUrl: './goals.component.html',
  styleUrl: './goals.component.scss',
})
export class GoalsComponent implements OnInit {
  readonly store = inject(StoreService);
  readonly coach = inject(CoachService);
  readonly self = SELF;
  readonly catColor = catColor;
  readonly COACH_CATS = COACH_CATS;
  readonly moduleStatus = moduleStatus;

  readonly loaded       = this.store.goalsLoaded;
  readonly rawLogs      = signal<Log[]>([]);
  readonly sheetOpen    = signal(false);
  readonly dismissedIds = signal<Set<string>>(this.loadDismissed());

  readonly today = new Date().toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric',
  });
  readonly todayISO     = todayLocalISO();
  readonly yearFrom     = `${YEAR}-01-01`;
  readonly currentMonth = this.todayISO.slice(0, 7);

  /**
   * Does this person have any goal at all?
   *
   * `enriched` is deliberately only the running list: ladder goals and goals
   * planned for a later year are drawn elsewhere on the page. The empty state
   * was keyed to `enriched`, so someone whose only goal sits on the ladder was
   * told "No goals yet" directly above their goal.
   */
  readonly hasAnyGoal = computed(() => this.store.goals().length > 0);

  readonly enriched = computed<EnrichedGoal[]>(() => {
    const logs = this.rawLogs();
    // Ladder goals live in the ladder section, and goals written down for a
    // later date live on their year's plan, not in the running list.
    return this.store.goals().filter((g) => !g.level && !isPlanned(g, this.todayISO)).map((g) => ({
      ...g,
      momentum: momentum({ goal: g, logs, asOf: this.todayISO }),
      headline: {
        n: logs.filter((l) => l.events.some((e) => e.goalId === g.id)).length,
        unit: 'days marked',
      },
      streak: getStreaks(g.id, logs, this.todayISO).current,
    }));
  });

  // One thing at a time (the Ulysses contract): the running goal whose finish
  // line comes first is the focus, and the rest are parked on purpose. Same rule
  // the coach applies — see api/_lib/focus.ts.
  readonly focus = computed(() => pickFocus(this.enriched()));

  /** "25 days left", or '' when a goal has no date or its date has passed. */
  deadline(endDate: string | null | undefined): string {
    return deadlineLine(endDate, this.todayISO);
  }

  /**
   * One thing at a time, as something you see rather than a label you read.
   *
   * The focus stands alone and the rest clear away in front of you when the page
   * opens. They are not gone: the toggle brings the list back, so the year's goals
   * are still there to set, change and choose between. They are just not standing
   * there by default.
   */
  readonly showAll = signal(false);
  readonly restMounted = signal(true);
  readonly restOpen = signal(true);
  private clearedOnce = false;

  constructor() {
    effect(() => {
      const one = this.focus().focus;
      const parked = this.focus().parked.length;
      if (this.clearedOnce || !this.loaded() || !one || parked === 0) return;
      this.clearedOnce = true;
      const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) {
        this.restOpen.set(false);
        this.restMounted.set(false);
        return;
      }
      // Long enough to see what is there, then it goes. On a first visit the
      // intro curtain is still up, so the clear-away waits for it to lift.
      const hold = this.showIntro() ? 4000 : 900;
      setTimeout(() => this.restOpen.set(false), hold);
      setTimeout(() => this.restMounted.set(false), hold + 720);
    });
    if (this.showIntro()) {
      sessionStorage.setItem('becoming.introSeen', '1');
      setTimeout(() => this.showIntro.set(false), 3700);
    }
  }

  toggleRest(): void {
    const open = !this.showAll();
    this.showAll.set(open);
    if (open) {
      this.restMounted.set(true);
      // A frame later, so the transition has a start state to move from.
      setTimeout(() => this.restOpen.set(true), 16);
    } else {
      this.restOpen.set(false);
      setTimeout(() => this.restMounted.set(false), 660);
    }
  }

  /** The focus orb, drawn in the goal's own colour (same gradient as a goal card). */
  orbGradient(goal: EnrichedGoal): string {
    const c = goalColor(goal);
    return `radial-gradient(circle at 35% 30%, ${c}, ${c}99 80%)`;
  }

  // Ladder rungs in game order, top-down, named in the coach's own words
  // (Brand.words.rungs). Only rungs with goals render.
  readonly LADDER = computed<{ key: GoalLevel; label: string }[]>(() => [
    { key: 'vision',     label: this.coach.rungLabel('vision') },
    { key: 'year',       label: this.coach.rungLabel('year') },
    { key: 'month',      label: this.coach.rungLabel('month') },
    { key: 'lever',      label: this.coach.rungLabel('lever') },
    { key: 'constraint', label: this.coach.rungLabel('constraint') },
  ]);

  readonly ladder = computed(() => {
    const goals = this.store.goals();
    return this.LADDER()
      .map((rung) => ({
        ...rung,
        goals: goals
          .filter((g) => g.level === rung.key && !isPlanned(g, this.todayISO))
          .map((g) => ({ ...g, parentName: goals.find((p) => p.id === g.parentGoalId)?.name ?? null })),
      }))
      .filter((rung) => rung.goals.length > 0);
  });

  readonly hasLadder = computed(() => this.ladder().length > 0);

  /** Next year, whether or not anything is planned for it yet. */
  readonly nextYear = nextYearOf(this.todayISO);

  /** Goals written down for a year that has not started. */
  readonly plannedAhead = computed(() => this.store.goals()
    .filter((g) => isPlanned(g, this.todayISO))
    .sort((a, b) => goalPlanYear(a) - goalPlanYear(b)));

  readonly plannedYears = computed(() => {
    const years = new Set(this.plannedAhead().map((g) => goalPlanYear(g)));
    return [...years].sort();
  });

  readonly insights = computed<InsightQuestion[]>(() =>
    generateInsights({ goals: this.store.goals(), logs: this.rawLogs(), today: this.todayISO }),
  );

  readonly activeInsight = computed<InsightQuestion | null>(() =>
    this.insights().find((q) => !this.dismissedIds().has(q.id)) ?? null,
  );

  // The intro curtain plays once per tab session, not on every visit.
  readonly showIntro = signal(
    typeof window !== 'undefined'
      && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      && !sessionStorage.getItem('becoming.introSeen'),
  );

  async ngOnInit(): Promise<void> {
    if (!this.loaded()) await this.store.loadGoals();
    await this.advanceAndLoad();
  }

  private async advanceAndLoad(): Promise<void> {
    const today = this.todayISO;
    for (const g of this.store.goals()) {
      const { goal: next, changed } = advanceGoal(g, today);
      if (changed) this.store.saveGoal(next).catch(() => {});
    }
    const logs = await this.store.readLogsInRange({ from: this.yearFrom, to: today });
    this.rawLogs.set(logs);
  }

  async onDelete(id: string): Promise<void> {
    await this.store.deleteGoal(id);
  }

  async onSaved(): Promise<void> {
    const logs = await this.store.readLogsInRange({ from: this.yearFrom, to: this.todayISO });
    this.rawLogs.set(logs);
  }

  dismissInsight(id: string): void {
    this.dismissedIds.update((s) => {
      const next = new Set(s);
      next.add(id);
      try { localStorage.setItem('becoming.insights.seen', JSON.stringify([...next])); } catch {}
      return next;
    });
  }

  private loadDismissed(): Set<string> {
    try { return new Set(JSON.parse(localStorage.getItem('becoming.insights.seen') ?? '[]')); }
    catch { return new Set(); }
  }
}

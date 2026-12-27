import { Component, Input, inject, signal, computed, OnInit, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { UiCardComponent } from '../ui/card.component';
import { UiButtonComponent } from '../ui/button.component';
import { PlannerService, type PlanBlock, type PlanProposal, type Availability, type ReadyItem, type TimeEntry, type TimeSummary } from '../services/planner.service';
import { todayLocalISO, addDaysLocalISO } from '../core/date';
import { clock, elapsedMinutes, formatMinutes } from '../core/planFormat';
import { CoachService } from '../services/coach.service';

@Component({
  selector: 'app-plan',
  standalone: true,
  imports: [FormsModule, UiCardComponent, UiButtonComponent],
  templateUrl: './plan.component.html',
  styleUrl: './plan.component.scss',
})
export class PlanComponent implements OnInit, OnDestroy {
  private readonly planner = inject(PlannerService);
  readonly coach = inject(CoachService);
  /** True when shown inside the Coach Carter page (no page padding or full-height background). */
  @Input() embedded = false;

  readonly date = signal(todayLocalISO());
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);

  readonly blocks = signal<PlanBlock[]>([]);
  readonly proposal = signal<PlanProposal | null>(null);
  readonly released = signal<string[]>([]);
  readonly availability = signal<Availability | null>(null);
  readonly items = signal<ReadyItem[]>([]);
  readonly timer = signal<TimeEntry | null>(null);
  readonly summary = signal<TimeSummary | null>(null);
  readonly now = signal(Date.now());
  readonly moving = signal<string | null>(null);
  moveTime = '';

  readonly isToday = computed(() => this.date() === todayLocalISO());
  readonly dateLabel = computed(() => this.isToday()
    ? 'Today'
    : new Date(this.date() + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }));
  readonly openBlocks = computed(() => this.blocks().filter((b) => b.status !== 'skipped'));
  readonly needsEstimate = computed(() => this.items().filter((i) => i.status !== 'planned' && i.estimate_min == null));
  readonly readyItems = computed(() => this.items().filter((i) => i.status === 'ready' && i.estimate_min != null));
  readonly timerMinutes = computed(() => {
    const t = this.timer();
    return t ? elapsedMinutes(t.started_at, this.now()) : 0;
  });

  // Explainer card (dismissable, remembered)
  readonly explainerDismissed = signal<boolean>(
    typeof localStorage !== 'undefined' && localStorage.getItem('becoming-plan-intro') === '1',
  );

  dismissExplainer(): void {
    this.explainerDismissed.set(true);
    try { localStorage.setItem('becoming-plan-intro', '1'); } catch { /* private mode */ }
  }

  readonly freeMinutes = computed(() =>
    (this.availability()?.free ?? []).reduce((sum, w) => sum + w.minutes, 0),
  );

  readonly clock = clock;
  readonly formatMinutes = formatMinutes;
  private tick?: ReturnType<typeof setInterval>;

  ngOnInit(): void {
    this.tick = setInterval(() => this.now.set(Date.now()), 30000);
    void this.load();
  }
  ngOnDestroy(): void { if (this.tick) clearInterval(this.tick); }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [blocks, items, timer, summary] = await Promise.all([
        this.planner.blocks(this.date()), this.planner.items(), this.planner.runningTimer(), this.planner.summary(7),
      ]);
      this.blocks.set(blocks);
      this.items.set(items);
      this.timer.set(timer);
      this.summary.set(summary);
      this.availability.set(await this.planner.availability(this.date()));
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not load the plan.');
    } finally {
      this.loading.set(false);
    }
  }

  private async run(fn: () => Promise<void>, reload = true): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    this.notice.set(null);
    try {
      await fn();
      if (reload) await this.load();
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      this.busy.set(false);
    }
  }

  prevDay(): void { this.date.set(addDaysLocalISO(this.date(), -1)); this.proposal.set(null); void this.load(); }
  nextDay(): void { this.date.set(addDaysLocalISO(this.date(), 1)); this.proposal.set(null); void this.load(); }
  goToday(): void { this.date.set(todayLocalISO()); this.proposal.set(null); void this.load(); }

  propose(): Promise<void> {
    return this.run(async () => { this.released.set([]); this.proposal.set(await this.planner.propose(this.date())); }, false);
  }
  replan(): Promise<void> {
    return this.run(async () => {
      const r = await this.planner.replan(this.date());
      this.released.set(r.released);
      this.proposal.set(r.proposal);
      this.blocks.set(await this.planner.blocks(this.date()));
    }, false);
  }
  commit(): Promise<void> {
    const p = this.proposal();
    if (!p) return Promise.resolve();
    return this.run(async () => { await this.planner.commit(p.id); this.proposal.set(null); this.released.set([]); this.notice.set('Plan locked in and sent to your calendar.'); });
  }
  discard(): Promise<void> {
    const p = this.proposal();
    if (!p) return Promise.resolve();
    return this.run(async () => { await this.planner.discard(p.id); this.proposal.set(null); this.released.set([]); }, false);
  }
  complete(b: PlanBlock): Promise<void> { return this.run(async () => { await this.planner.complete(b.id); }); }
  // Skip-reflection: releasing asks what pulled him away, once, in one tap.
  readonly PULLS = [
    { key: 'safety',      label: 'Safety' },
    { key: 'comfort',     label: 'Comfort' },
    { key: 'approval',    label: 'Approval' },
    { key: 'avoidance',   label: 'Avoidance' },
    { key: 'certainty',   label: 'Certainty' },
    { key: 'familiarity', label: 'Familiarity' },
  ];
  readonly skipping = signal<PlanBlock | null>(null);

  skip(b: PlanBlock): void { this.skipping.set(b); }

  async confirmSkip(pull: string): Promise<void> {
    const b = this.skipping();
    if (!b) return;
    this.skipping.set(null);
    await this.run(async () => {
      await this.planner.skip(b.id, pull);
      this.notice.set('Released. Noted what pulled you away.');
    });
  }

  async skipWithoutReflection(): Promise<void> {
    const b = this.skipping();
    if (!b) return;
    this.skipping.set(null);
    await this.run(async () => { await this.planner.skip(b.id); this.notice.set('Released. The item is back in your ready list.'); });
  }
  startMove(b: PlanBlock): void { this.moving.set(b.id); this.moveTime = clock(b.start_at); }
  cancelMove(): void { this.moving.set(null); }
  confirmMove(b: PlanBlock): Promise<void> {
    return this.run(async () => { await this.planner.move(b.id, this.moveTime, this.date()); this.moving.set(null); });
  }
  startTimer(b: PlanBlock): Promise<void> { return this.run(async () => { await this.planner.startTimer({ block_id: b.id }); }); }
  stopTimer(): Promise<void> { return this.run(async () => { await this.planner.stopTimer(); }); }
  undo(): Promise<void> { return this.run(async () => { const r = await this.planner.undo(); this.notice.set(r.undone); }); }

  setEstimate(item: ReadyItem, value: string): Promise<void> {
    const n = Number(value);
    if (!Number.isInteger(n)) return Promise.resolve();
    return this.run(async () => { await this.planner.scheduleItem(item.id, { estimate_min: n }); });
  }
  setDue(item: ReadyItem, value: string): Promise<void> {
    return this.run(async () => { await this.planner.scheduleItem(item.id, { due_on: value || null }); });
  }

  summaryDays(): Array<[string, number]> {
    return Object.entries(this.summary()?.by_day ?? {}).sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }
}

import {
  Component, inject, signal, computed, OnInit, DestroyRef,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { StoreService } from '../services/store.service';
import { CalUiService } from './cal-ui.service';
import { GcFrameComponent } from './gc-frame.component';
import { todayLocalISO, addDaysLocalISO } from '../core/date';
import { goalColor } from '../core/goalColor';
import { textOn } from './color.util';
import type { Goal, Log, LogEvent } from '../core/types';

const MONTHS_FULL = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
];
const DOW_3 = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

interface SchedEvent {
  key: string;
  name: string;
  time: string | null;
  color: string;
  textColor: string;
}

interface SchedRow {
  iso: string;
  day: number;
  dow: string;
  rel: string | null;
  events: SchedEvent[];
}

function monthRange(year: number, monthIdx: number): { from: string; to: string } {
  const mm = String(monthIdx + 1).padStart(2, '0');
  const last = new Date(year, monthIdx + 1, 0).getDate();
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(last).padStart(2, '0')}` };
}

/** Google-Calendar-style Schedule (agenda) view: days with their marks. */
@Component({
  selector: 'app-schedule',
  standalone: true,
  imports: [GcFrameComponent],
  templateUrl: './schedule.component.html',
  styleUrl: './schedule.component.scss',
})
export class ScheduleComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private store = inject(StoreService);
  private destroy = inject(DestroyRef);
  readonly ui = inject(CalUiService);

  readonly todayISO = todayLocalISO();

  readonly anchor = signal<string>(this.todayISO);
  readonly goals = this.store.goals;
  readonly goalsLoaded = this.store.goalsLoaded;
  private rawLogs = signal<Log[]>([]);

  private readonly anchorParts = computed(() => {
    const [y, m] = this.anchor().split('-').map(Number);
    return { y, m: m - 1 };
  });

  readonly monthLabel = computed(() => {
    const { y, m } = this.anchorParts();
    return `${MONTHS_FULL[m]} ${y}`;
  });

  private goalById(id: string): Goal | undefined {
    return this.goals().find((g) => g.id === id);
  }

  readonly rows = computed<SchedRow[]>(() => {
    const out: SchedRow[] = [];
    for (const log of this.rawLogs()) {
      const events = log.events
        .filter((e) => this.ui.isVisible(e.goalId))
        .map((e: LogEvent, i: number): SchedEvent | null => {
          const goal = this.goalById(e.goalId);
          if (!goal) return null;
          const color = goalColor(goal);
          return {
            key: `${log.date}-${i}`,
            name: goal.name,
            time: e.time ?? null,
            color,
            textColor: textOn(color),
          };
        })
        .filter((e): e is SchedEvent => e !== null);
      if (events.length === 0) continue;
      const dt = new Date(log.date + 'T00:00:00');
      const rel = log.date === this.todayISO ? 'Today'
        : log.date === addDaysLocalISO(this.todayISO, 1) ? 'Tomorrow'
        : log.date === addDaysLocalISO(this.todayISO, -1) ? 'Yesterday'
        : null;
      out.push({
        iso: log.date,
        day: dt.getDate(),
        dow: DOW_3[dt.getDay()],
        rel,
        events,
      });
    }
    return out.sort((a, b) => a.iso.localeCompare(b.iso));
  });

  async ngOnInit(): Promise<void> {
    if (!this.goalsLoaded()) await this.store.loadGoals();
    this.route.params
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(async (params) => {
        const raw = params['date'] ?? '';
        this.anchor.set(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : this.todayISO);
        const { y, m } = this.anchorParts();
        const { from, to } = monthRange(y, m);
        this.rawLogs.set(await this.store.readLogsInRange({ from, to }));
      });
  }

  openDay(iso: string): void {
    this.router.navigate(['/day', iso]);
  }

  /** Iso of the first future row: the "Now" divider sits just above it. */
  readonly firstFutureIso = computed(() => {
    const { y, m } = this.anchorParts();
    const [ty, tm] = this.todayISO.split('-').map(Number);
    if (y !== ty || m !== tm - 1) return null; // only in the current month
    const future = this.rows().find((r) => r.iso > this.todayISO);
    return future?.iso ?? (this.rows().length > 0 ? 'END' : null);
  });
}

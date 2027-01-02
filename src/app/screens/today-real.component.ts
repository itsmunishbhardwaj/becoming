import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { StoreService } from '../services/store.service';
import { PlannerService, type PlanBlock } from '../services/planner.service';
import { listJournal, listTasks, readLog } from '../core/store';
import { todayLocalISO } from '../core/date';
import type { Goal, JournalEntry, Task } from '../core/types';

/**
 * Today for a real account.
 *
 * The coaching layer's Today is the client's home: a coach's question, their
 * program, their lesson. A person who has no coach has none of that, and used
 * to be shown the sample instead — someone else's name, someone else's meeting.
 * This screen is the same page for them, built from what they actually have:
 * the blocks planned for today, their to-do list, the levers they set, and
 * whether they have written anything yet. When a card has nothing behind it, it
 * says so.
 */
@Component({
  selector: 'app-today-real',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './today-real.component.html',
  styleUrl: './today-real.component.scss',
})
export class TodayRealComponent {
  private readonly auth = inject(AuthService);
  private readonly store = inject(StoreService);
  private readonly planner = inject(PlannerService);

  readonly todayISO = todayLocalISO();
  readonly date = new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  readonly loading = signal(true);
  readonly blocks = signal<PlanBlock[]>([]);
  readonly tasks = signal<Task[]>([]);
  readonly journal = signal<JournalEntry | null>(null);
  /** Goal ids marked today, so a lever shows its real state. */
  readonly marked = signal<Set<string>>(new Set());

  /** The first name the account carries, or nothing at all. */
  readonly name = computed(() => {
    const user = this.auth.session()?.user;
    const meta = (user?.user_metadata ?? {}) as Record<string, string>;
    const full = (meta['full_name'] || meta['name'] || '').trim();
    if (full) return full.split(' ')[0];
    const email = user?.email ?? '';
    return email ? email.split('@')[0] : '';
  });

  readonly greeting = computed(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  });

  /** The daily levers: active goals pinned at lever level. */
  readonly levers = computed<Goal[]>(() =>
    this.store.goals().filter((g) => g.state === 'active' && g.level === 'lever'),
  );

  readonly doneBlocks = computed(() => this.blocks().filter((b) => b.status === 'done').length);
  readonly openTasks = computed(() => this.tasks().filter((t) => !t.done).length);

  /** Nothing planned, nothing to do, nothing written: say so once. */
  readonly empty = computed(
    () => !this.loading() && !this.blocks().length && !this.tasks().length && !this.journal(),
  );

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      const [blocks, tasks, journal, log] = await Promise.all([
        this.planner.blocks(this.todayISO).catch(() => [] as PlanBlock[]),
        listTasks(this.todayISO).catch(() => [] as Task[]),
        listJournal({ from: this.todayISO, to: this.todayISO }).catch(() => [] as JournalEntry[]),
        readLog(this.todayISO).catch(() => null),
        this.store.loadGoals().catch(() => undefined),
      ]);
      this.blocks.set([...blocks].sort((a, b) => a.start_at.localeCompare(b.start_at)));
      this.tasks.set(tasks);
      this.journal.set(journal[0] ?? null);
      const ids = new Set<string>();
      for (const event of log?.events ?? []) {
        if (event.verb === 'done' || event.verb === 'tap') ids.add(event.goalId);
      }
      this.marked.set(ids);
    } finally {
      this.loading.set(false);
    }
  }

  /** "09:30" in the reader's own timezone. */
  when(iso: string): string {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  status(block: PlanBlock): string {
    if (block.status === 'done') return 'Done';
    if (block.status === 'skipped') return 'Skipped';
    return 'Planned';
  }

  markedToday(goalId: string): boolean {
    return this.marked().has(goalId);
  }
}

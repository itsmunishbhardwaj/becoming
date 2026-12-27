import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { WIN_QUESTION, WINS, catColor, COACH_CATS } from '../core/coach';
import * as api from '../core/coachApi';

/**
 * Wins — the optional group feed the coach can switch on or off (PRD §3B
 * "Cohort feed and wins wall", §3E "Community: one switch, kept simple").
 *
 * On a coach's program the feed is their real wall: wins posted by the clients,
 * the coach's own weekly prompt, and the cheers on each. With no tenant and no
 * coach it draws the sample wall, as every screen in this layer does.
 */
@Component({
  selector: 'app-wins',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CoachAvatarComponent],
  templateUrl: './wins.component.html',
  styleUrl: './wins.component.scss',
})
export class WinsComponent implements OnInit {
  readonly coach = inject(CoachService);
  readonly data = inject(CoachDataService);

  readonly question = WIN_QUESTION;
  readonly sample = WINS;
  readonly wins = signal<api.WinRow[]>([]);
  readonly draft = signal('');
  readonly busy = signal(false);
  readonly note = signal<string | null>(null);
  private readonly cheered = signal<string[]>([]);

  constructor() {
    void this.data.ensureLoaded();
  }

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  /** The coach whose wall this is: the tenant in coach mode, the coach in client mode. */
  readonly coachId = computed(() => this.data.activeTenant()?.id ?? null);
  readonly live = computed(() => !!this.coachId() && this.wins().length > 0);
  readonly isCoach = computed(() => this.data.isCoach());

  /** The coach's own weekly prompt, when they have posted one. */
  readonly prompt = computed(() => this.wins().find((w) => w.kind === 'prompt'));

  /** Everyone else's posts. */
  readonly posts = computed(() => this.wins().filter((w) => w.kind !== 'prompt'));

  async load(): Promise<void> {
    const coachId = this.coachId();
    if (!coachId) return;
    this.wins.set(await api.winsFeed(coachId));
  }

  colorFor(index: number): string {
    return catColor(COACH_CATS[index % COACH_CATS.length]);
  }

  initial(name: string): string {
    return (name || '?').charAt(0).toUpperCase();
  }

  /** The sample wall, which has no rows to write to: cheer it on this device. */
  cheerSample(id: string, _cheers: number): void {
    if (this.cheered().includes(id)) return;
    this.cheered.update((ids) => [...ids, id]);
  }

  async cheer(win: api.WinRow): Promise<void> {
    if (this.cheered().includes(win.id)) return;
    this.cheered.update((ids) => [...ids, win.id]);
    this.wins.update((list) =>
      list.map((w) => (w.id === win.id ? { ...w, cheers: w.cheers + 1, cheered: true } : w)),
    );
    const ok = await api.cheerWin(win.id, true);
    if (!ok) {
      this.cheered.update((ids) => ids.filter((id) => id !== win.id));
      this.wins.update((list) =>
        list.map((w) => (w.id === win.id ? { ...w, cheers: Math.max(0, w.cheers - 1), cheered: false } : w)),
      );
    }
  }

  /** A client posts a win; a coach posts the week's prompt. */
  async post(): Promise<void> {
    const coachId = this.coachId();
    const body = this.draft().trim();
    if (!coachId || !body || this.busy()) return;
    this.busy.set(true);
    this.note.set(null);
    try {
      const kind = this.isCoach() ? 'prompt' : 'win';
      const ok = await api.postWin({ coachId, body, kind, clientId: this.data.me() });
      if (!ok) {
        this.note.set('That did not post. Try again.');
        return;
      }
      this.draft.set('');
      await this.load();
    } finally {
      this.busy.set(false);
    }
  }
}

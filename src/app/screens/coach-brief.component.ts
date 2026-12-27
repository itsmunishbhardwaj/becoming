import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachFlowService } from '../services/coach-flow.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import type { ClientPage, HomeworkEntry } from '../core/coachClient';

/**
 * One client, before a session (PRD 3E admin screen 2, and the
 * "between-session brief").
 *
 * Real rows only: the modules they are working through and how far in they are,
 * every score they have, their homework with the thread on it — so the coach can
 * read a submission and answer it without leaving the page — and a link into the
 * thread for anything conversational.
 */
@Component({
  selector: 'app-coach-brief',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent, CoachIconComponent],
  templateUrl: './coach-brief.component.html',
  styleUrl: './coach-brief.component.scss',
})
export class CoachBriefComponent {
  readonly coach = inject(CoachService);
  readonly data = inject(CoachDataService);
  readonly flow = inject(CoachFlowService);

  readonly id = input<string>('');

  readonly page = signal<ClientPage | null>(null);
  readonly openHomework = signal<string | null>(null);
  readonly thread = signal<HomeworkEntry[]>([]);
  readonly reply = signal('');
  readonly saving = signal(false);

  constructor() {
    void this.flow.ensureLoaded().then(() => this.load());
  }

  async load(): Promise<void> {
    const clientId = this.id();
    if (!clientId) return;
    this.page.set(await this.flow.clientPage(clientId));
  }

  readonly person = computed(() => this.page()?.client ?? null);
  readonly initials = computed(() => this.flow.initial(this.person()?.name ?? '?'));
  readonly modules = computed(() => this.page()?.modules ?? []);
  readonly results = computed(() => this.page()?.results ?? []);
  readonly homework = computed(() => this.page()?.homework ?? []);

  readonly percent = computed(() => {
    const modules = this.modules();
    if (!modules.length) return 0;
    return Math.round(modules.reduce((n, m) => n + m.percent, 0) / modules.length);
  });

  readonly waiting = computed(() => this.homework().filter((h) => h.last_role === 'submission').length);

  async open(homeworkId: string): Promise<void> {
    const clientId = this.id();
    if (!clientId) return;
    if (this.openHomework() === homeworkId) {
      this.openHomework.set(null);
      this.thread.set([]);
      return;
    }
    this.openHomework.set(homeworkId);
    this.reply.set('');
    this.thread.set(await this.flow.loadHomeworkThread(homeworkId, clientId));
  }

  onReply(value: string): void {
    this.reply.set(value);
  }

  async send(): Promise<void> {
    const homeworkId = this.openHomework();
    const clientId = this.id();
    const body = this.reply().trim();
    if (!homeworkId || !clientId || !body || this.saving()) return;
    this.saving.set(true);
    try {
      const ok = await this.flow.feedback(homeworkId, clientId, body);
      if (ok) {
        this.reply.set('');
        this.thread.set(await this.flow.loadHomeworkThread(homeworkId, clientId));
        await this.load();
      }
    } finally {
      this.saving.set(false);
    }
  }

  isMine(entry: HomeworkEntry): boolean {
    return entry.role === 'feedback';
  }

  when(iso: string | null): string {
    return this.flow.when(iso);
  }

  quietLine(days: number): string {
    return this.flow.quietLine(days);
  }

  readonly personPulse = computed(() => this.flow.pulse().find((p) => p.client_id === this.id()) ?? null);
}

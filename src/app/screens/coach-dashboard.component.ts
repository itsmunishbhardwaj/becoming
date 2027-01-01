import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachFlowService } from '../services/coach-flow.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import type { Audience } from '../core/coachClient';

/**
 * The coach's home — the pulse (PRD 3E admin screen 1).
 *
 * One line per client, sorted by who needs the coach first: unread messages,
 * then homework waiting on a reply, then whoever has gone quiet. Everything is
 * a real row from `coach_pulse` (migration 040): progress, the module they are
 * on, their best score, and the days since anything happened.
 *
 * The invitation lives here too, because it is the first thing a coach does: a
 * name, an email, and a link that carries them into the program.
 */
@Component({
  selector: 'app-coach-dashboard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent, CoachIconComponent],
  templateUrl: './coach-dashboard.component.html',
  styleUrl: './coach-dashboard.component.scss',
})
export class CoachDashboardComponent {
  readonly coach = inject(CoachService);
  readonly data = inject(CoachDataService);
  readonly flow = inject(CoachFlowService);

  readonly inviteName = signal('');
  readonly inviteEmail = signal('');
  readonly invitedLink = signal<string | null>(null);
  readonly copied = signal(false);

  readonly message = signal('');
  readonly audience = signal<Audience>('all');
  readonly reach = signal<number | null>(null);
  readonly sentTo = signal<number | null>(null);

  constructor() {
    void this.flow.ensureLoaded().then(() => void this.refreshReach());
  }

  readonly live = computed(() => this.data.isCoach());
  readonly people = computed(() => this.flow.needsYou());
  readonly total = computed(() => this.people().length);
  readonly waiting = computed(() => this.people().filter((p) => p.unread_from_client > 0).length);
  readonly unmarked = computed(() => this.people().filter((p) => p.awaiting_feedback > 0).length);
  readonly quiet = computed(() => this.people().filter((p) => p.quiet_days >= 3).length);

  /** The numbers a coach opens the page for (PRD §3E "Coach KPIs"). */
  readonly kpis = this.flow.kpis;

  readonly stats = computed(() => {
    const k = this.kpis();
    return [
      { value: String(this.total()), label: 'clients on your program', tint: '#DCE6FB' },
      { value: `${k.weeklyActive}%`, label: 'checked in this week', tint: '#DCEAE2' },
      { value: `${k.checkinRate}%`, label: 'check-in rate, last 7 days', tint: '#F3E9D8' },
      { value: String(k.quiet), label: 'quiet 3 days or more', tint: '#EDE7F8' },
      { value: String(this.waiting()), label: 'have written to you', tint: '#E4EFF7' },
      { value: String(this.unmarked()), label: 'homework to mark', tint: '#F8E5D3' },
    ];
  });

  readonly openInvites = computed(() => this.flow.invites().filter((i) => !i.accepted_at));

  /** The code a client can type, and the link that carries it. */
  readonly code = computed(() => this.data.tenant()?.invite_code ?? this.coach.inviteCode());

  onName(value: string): void {
    this.inviteName.set(value);
  }

  onEmail(value: string): void {
    this.inviteEmail.set(value);
  }

  async invite(): Promise<void> {
    const name = this.inviteName().trim();
    const email = this.inviteEmail().trim();
    if (!name && !email) return;
    const out = await this.flow.invite(name, email);
    if (!out) return;
    this.invitedLink.set(this.flow.link(out.token));
    this.inviteName.set('');
    this.inviteEmail.set('');
    await this.flow.loadCoach();
  }

  async copy(text: string | null): Promise<void> {
    if (!text || typeof navigator === 'undefined' || !navigator.clipboard) return;
    await navigator.clipboard.writeText(text);
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1600);
  }

  onMessage(value: string): void {
    this.message.set(value);
  }

  async pickAudience(next: Audience): Promise<void> {
    this.audience.set(next);
    this.sentTo.set(null);
    await this.refreshReach();
  }

  private async refreshReach(): Promise<void> {
    this.reach.set(await this.flow.reach(this.audience()));
  }

  async send(): Promise<void> {
    const body = this.message().trim();
    if (!body) return;
    const n = await this.flow.broadcast(body, this.audience());
    if (n > 0) {
      this.sentTo.set(n);
      this.message.set('');
      await this.refreshReach();
    }
  }

  initial(name: string): string {
    return this.flow.initial(name);
  }

  quietLine(days: number): string {
    return this.flow.quietLine(days);
  }

  when(iso: string | null): string {
    return this.flow.when(iso);
  }

  /** How far through the program one client is. */
  percent(done: number, total: number): number {
    return total ? Math.round((done / total) * 100) : 0;
  }
}

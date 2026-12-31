import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import * as flowApi from '../core/coachClient';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { BADGES } from '../core/brand';
import { MODULES, PROGRAM, SELF } from '../core/coach';

interface Toggle {
  key: string;
  label: string;
  sub: string;
  on: boolean;
}

/**
 * Your profile (PRD 5: "Client profile (new)").
 *
 * Who the client is, how far through the program they are, the badges they have
 * earned, what the app may send them, and what their coach is allowed to see.
 * The journal is private until the client shares it, as the PRD asks.
 */
@Component({
  selector: 'app-profile',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent, CoachIconComponent],
  templateUrl: './profile.component.html',
  styleUrl: './profile.component.scss',
})
export class ProfileComponent {
  readonly coach = inject(CoachService);

  /**
   * The client's own details and what they share (PRD 5, Client profile).
   * Empty until they fill it in: no invented role, and notifications default to
   * email on, WhatsApp off, journal private.
   */
  readonly me = signal<flowApi.ClientProfile | null>(null);
  readonly savedNote = signal<string | null>(null);

  constructor() {
    void flowApi.myClientProfile().then((p) => this.me.set(p));
  }

  async saveProfile(patch: Partial<flowApi.ClientProfile>): Promise<void> {
    const row = await flowApi.saveClientProfile(patch);
    if (!row) {
      this.savedNote.set('That did not save.');
      return;
    }
    this.me.set(row);
    this.savedNote.set('Saved.');
  }

  togglePref(key: 'share_journal' | 'notify_email' | 'notify_whatsapp'): void {
    const now = this.me()?.[key] ?? false;
    void this.saveProfile({ [key]: !now } as Partial<flowApi.ClientProfile>);
  }
  readonly self = SELF;
  readonly badges = BADGES;
  readonly modules = MODULES;
  readonly program = PROGRAM;

  readonly percent = computed(() => {
    const total = PROGRAM.length;
    const done = PROGRAM.reduce((n, m) => n + m.percent, 0) / 100;
    return Math.round((done / total) * 100);
  });
  readonly earned = computed(() => BADGES.filter((b) => b.earned).length);

  readonly notices = signal<Toggle[]>([
    { key: 'morning', label: 'Morning message', sub: 'One question from your coach, with tap-to-reply answers.', on: true },
    { key: 'session', label: 'Session reminder', sub: 'The day before, and an hour before.', on: true },
    { key: 'notes',   label: 'Notes from your coach', sub: 'When they write to you between sessions.', on: true },
    { key: 'wins',    label: 'Wins feed', sub: 'When someone in the program posts a win.', on: false },
  ]);

  readonly privacy = signal<Toggle[]>([
    { key: 'checkins', label: 'Check-ins and levers', sub: 'How many you did, and the streak.', on: true },
    { key: 'progress', label: 'Lessons and quiz scores', sub: 'Where you are in the program.', on: true },
    { key: 'journal',  label: 'Journal entries', sub: 'Off by default. Turn it on to share what you write.', on: false },
    { key: 'chat',     label: 'Chat summaries', sub: 'A short summary of what you asked the AI coach.', on: false },
  ]);

  toggle(list: 'notices' | 'privacy', key: string): void {
    const target = list === 'notices' ? this.notices : this.privacy;
    target.update((items) => items.map((t) => (t.key === key ? { ...t, on: !t.on } : t)));
  }

  /** Download everything this device holds for the client (PRD: data export). */
  exportData(): void {
    const payload = {
      exportedAt: new Date().toISOString(),
      client: { name: this.self.name, role: this.self.role, week: this.self.week },
      coach: this.coach.profile(),
      brand: this.coach.brand(),
      notifications: this.notices(),
      privacy: this.privacy(),
      commitments: this.coach.commitments(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'becoming-export.json';
    a.click();
    URL.revokeObjectURL(url);
  }
}

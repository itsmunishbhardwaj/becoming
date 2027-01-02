import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { COACH_NOTES } from '../core/brand';
import { SELF } from '../core/coach';

interface Line {
  id: string;
  text: string;
  when: string;
  mine: boolean;
}

function when(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const today = new Date();
  const sameDay = at.toDateString() === today.toDateString();
  const time = at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return `Today, ${time}`;
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (at.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return at.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/**
 * Messages — the client's inbox (PRD 5: "Coach messages to clients").
 *
 * With a coach on the account this is the real thread: the coach's messages
 * come from `coach_messages`, a reply is written there, and the coach sees it
 * on their side. With no coach yet it stays the sample thread on this device.
 */
@Component({
  selector: 'app-inbox',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent],
  templateUrl: './inbox.component.html',
  styleUrl: './inbox.component.scss',
})
export class InboxComponent {
  readonly coach = inject(CoachService);
  readonly data = inject(CoachDataService);
  readonly self = SELF;
  readonly draft = signal('');
  readonly sending = signal(false);
  readonly sentNow = signal<string | null>(null);

  private readonly local = signal(COACH_NOTES.map((n) => ({ ...n, read: true })));

  constructor() {
    void this.data.ensureLoaded();
  }

  readonly live = computed(() => this.data.isClient() && this.data.messages().length > 0);
  /** The sample notes belong to the demo, never to a real account. */
  readonly demo = computed(() => this.data.demo());

  /**
   * True when there is a real coach on the account, so the thread is the real
   * one even before anybody has written. The sample notes used to stand in
   * until the first message arrived, which showed a real client two messages
   * their coach had never sent.
   */
  readonly hasCoach = computed(() => this.data.isClient());

  readonly lines = computed<Line[]>(() => {
    if (this.hasCoach()) {
      const me = this.data.me();
      return this.data.messages().map((m) => ({
        id: m.id,
        text: m.body,
        when: when(m.created_at),
        mine: m.sender_id === me,
      }));
    }
    if (!this.demo()) return [];
    const lines: Line[] = this.local().map((n) => ({
      id: n.id,
      text: n.text,
      when: n.when,
      mine: false,
    }));
    const sent = this.sentNow();
    if (sent) lines.push({ id: 'local-sent', text: sent, when: 'now', mine: true });
    return lines;
  });

  readonly unread = computed(() => {
    if (this.live()) return this.data.messages().filter((m) => !m.read_at && m.sender_id !== this.data.me()).length;
    if (!this.demo()) return 0;
    return this.local().filter((n) => !n.read).length;
  });

  onDraft(value: string): void {
    this.draft.set(value);
  }

  async send(): Promise<void> {
    const text = this.draft().trim();
    if (!text || this.sending()) return;
    this.sending.set(true);
    try {
      if (this.data.isClient()) {
        const ok = await this.data.sendToCoach(text);
        if (ok) this.draft.set('');
        return;
      }
      this.sentNow.set(text);
      this.draft.set('');
    } finally {
      this.sending.set(false);
    }
  }
}

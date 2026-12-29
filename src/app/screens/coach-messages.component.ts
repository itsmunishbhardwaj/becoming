import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { MESSAGE_GROUPS, SAVED_MESSAGES, type MessageGroup } from '../core/coach';

/**
 * Messages — the coach writes to one client, and the thread is the real one.
 *
 * With a tenant on the account, the people on the left are the coach's own
 * clients from `coach_clients`, and the conversation above the composer is
 * `coach_messages` for that client: what the coach sends lands in the client's
 * inbox, and what the client replies shows up here. Without a tenant the screen
 * keeps its sample groups on this device.
 */
@Component({
  selector: 'app-coach-messages',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CoachAvatarComponent, CoachIconComponent],
  templateUrl: './coach-messages.component.html',
  styleUrl: './coach-messages.component.scss',
})
export class CoachMessagesComponent {
  readonly coach = inject(CoachService);
  readonly data = inject(CoachDataService);
  readonly saved = SAVED_MESSAGES;

  readonly activeId = signal<string | null>(null);
  readonly scheduled = signal(false);
  readonly sending = signal(false);
  private readonly draftOverride = signal<string | null>(null);

  constructor() {
    void this.data.ensureLoaded().then(() => {
      const first = this.groups()[0];
      if (first && this.activeId() === null) void this.select(first.id);
    });
  }

  readonly live = computed(() => this.data.isCoach() && this.data.clients().length > 0);

  readonly groups = computed<MessageGroup[]>(() => {
    if (this.live()) {
      return this.data.clients().map((c) => ({
        id: c.client_id ?? c.id,
        label: c.name || c.email || 'Client',
        count: 1,
        who: c.status === 'active' ? 'In your program' : c.status === 'invited' ? 'Invite sent' : c.status,
        draft: '',
      }));
    }
    return MESSAGE_GROUPS.map((g) => ({ ...g }));
  });

  readonly active = computed(() => {
    const id = this.activeId();
    return this.groups().find((g) => g.id === id) ?? this.groups()[0];
  });

  readonly draft = computed(() => this.draftOverride() ?? '');

  readonly audience = computed(() => {
    const g = this.active();
    if (this.live()) return g ? `To ${g.label}, in the app` : 'Pick a client';
    return g ? `To ${g.count} ${g.count === 1 ? 'person' : 'people'}, in the app and by email` : '';
  });

  readonly messages = computed(() => (this.live() ? this.data.messages() : []));

  isMine(senderId: string): boolean {
    return senderId === this.data.me();
  }

  when(iso: string): string {
    const at = new Date(iso);
    if (Number.isNaN(at.getTime())) return '';
    const today = new Date();
    if (at.toDateString() === today.toDateString()) {
      return at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    }
    return at.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }

  async select(id: string): Promise<void> {
    this.draftOverride.set(null);
    this.scheduled.set(false);
    this.activeId.set(id);
    if (this.live()) await this.data.openThreadWith(id);
  }

  edit(value: string): void {
    this.draftOverride.set(value);
    this.scheduled.set(false);
  }

  async send(): Promise<void> {
    const text = this.draft().trim();
    if (!text || this.sending()) return;
    this.sending.set(true);
    try {
      if (this.live()) {
        const ok = await this.data.sendToOpenThread(text);
        if (ok) this.draftOverride.set(null);
        return;
      }
      this.scheduled.set(true);
    } finally {
      this.sending.set(false);
    }
  }

  schedule(): void {
    this.scheduled.set(true);
  }

  tryAnother(): void {
    this.draftOverride.set(null);
  }
}

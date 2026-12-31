import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import * as api from '../core/coachClient';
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

  /** When a scheduled message should go, as the datetime field gives it. */
  readonly sendAt = signal('');
  readonly templates = signal<api.TemplateRow[]>([]);
  readonly scheduledRows = signal<api.ScheduledRow[]>([]);
  readonly scheduledMsg = signal<string | null>(null);

  /**
   * The coach's saved messages: their own rows once they have a tenant, and the
   * sample lines before that (PRD 3E, admin screen 3: "Saved templates").
   */
  readonly savedList = computed(() => {
    if (this.live()) return this.templates();
    return SAVED_MESSAGES.map((body, i) => ({ id: `sample-${i}`, title: '', body, position: i }));
  });

  /** Messages waiting for their moment, soonest first. */
  readonly pending = computed(() =>
    this.scheduledRows()
      .filter((s) => !s.sent_at)
      .sort((a, b) => a.send_at.localeCompare(b.send_at)),
  );

  readonly activeId = signal<string | null>(null);
  readonly scheduled = signal(false);
  readonly sending = signal(false);
  private readonly draftOverride = signal<string | null>(null);

  constructor() {
    void this.data.ensureLoaded().then(() => {
      void this.loadMessages();
      return null;
    }).then(() => {
      const first = this.groups()[0];
      if (first && this.activeId() === null) void this.select(first.id);
    });
  }

  readonly live = computed(() => this.data.isCoach() && this.data.clients().length > 0);

  /**
   * Templates and scheduled sends are the coach's own rows (migration 048).
   * Anything that came due while they were away is sent before the lists are
   * read, so the screen shows what went out, not what was waiting.
   */
  async loadMessages(): Promise<void> {
    const coachId = this.data.activeTenant()?.id ?? null;
    if (!coachId || !this.data.isCoach()) return;
    await api.sendDue();
    const [templates, scheduled] = await Promise.all([
      api.listTemplates(coachId),
      api.scheduledList(coachId),
    ]);
    this.templates.set(templates);
    this.scheduledRows.set(scheduled);
  }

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

  /** A saved message fills the composer; the coach can change every word. */
  useTemplate(body: string): void {
    this.edit(body);
  }

  /** Keep the draft for next time, titled by its first few words. */
  async saveAsTemplate(): Promise<void> {
    const body = this.draft().trim();
    if (!body || !this.live()) return;
    const title = body.split('\n')[0].slice(0, 60);
    const row = await api.saveTemplate(title, body);
    if (row) this.templates.update((list) => [...list, row]);
  }

  async removeTemplate(id: string): Promise<void> {
    if (!this.live()) return;
    const ok = await api.deleteTemplate(id);
    if (ok) this.templates.update((list) => list.filter((t) => t.id !== id));
  }

  /** Leave this message for later instead of sending it now. */
  async scheduleLater(): Promise<void> {
    const body = this.draft().trim();
    const at = this.sendAt();
    if (!body || !at) return;
    const when = new Date(at);
    if (Number.isNaN(when.getTime())) {
      this.scheduledMsg.set('That date did not read back as a date.');
      return;
    }
    const row = await api.scheduleMessage(body, 'all', when.toISOString());
    this.scheduledMsg.set(row ? 'Scheduled for everyone on your program.' : 'That could not be scheduled.');
    if (row) {
      this.scheduledRows.update((list) => [row, ...list]);
      this.draftOverride.set(null);
      this.sendAt.set('');
    }
  }

  async cancel(id: string): Promise<void> {
    const ok = await api.cancelScheduled(id);
    if (ok) this.scheduledRows.update((list) => list.filter((s) => s.id !== id));
  }

  /** "Fri 2 Jan, 7:30" for a scheduled message. */
  dueLabel(iso: string): string {
    const at = new Date(iso);
    if (Number.isNaN(at.getTime())) return '';
    return at.toLocaleString(undefined, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
  }
}

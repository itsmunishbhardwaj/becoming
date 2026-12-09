import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';

export interface Reminder {
  id: string;
  title: string;
  notes: string | null;
  remind_at: string;
  goal_id: string | null;
  source: 'ui' | 'chat';
  status: 'pending' | 'sent' | 'done' | 'dismissed';
  sent_at: string | null;
  done_at: string | null;
}

export interface ReminderList {
  upcoming: Reminder[];
  recent: Reminder[];
}

/** Thin client for /api/agent/reminders, the same actions Coach Carter's tools run. */
@Injectable({ providedIn: 'root' })
export class RemindersService {
  private auth = inject(AuthService);

  private async call<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
    const token = this.auth.session()?.access_token;
    if (!token) throw new Error('Not authenticated');
    const res = await fetch('/api/agent/reminders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action, ...params }),
    });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; error?: string };
    if (!res.ok || !body.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
    return body.result as T;
  }

  list(days = 30) { return this.call<ReminderList>('list_reminders', { days }); }

  add(p: { title: string; date: string; time: string; notes?: string }) {
    return this.call<Reminder>('add_reminder', p);
  }

  update(id: string, p: { title?: string; date?: string; time?: string; notes?: string }) {
    return this.call<Reminder>('update_reminder', { reminder_id: id, ...p });
  }

  complete(id: string) { return this.call<Reminder>('complete_reminder', { reminder_id: id }); }

  snooze(id: string, minutes: number) {
    return this.call<Reminder>('snooze_reminder', { reminder_id: id, minutes });
  }

  remove(id: string) { return this.call<{ deleted: boolean }>('delete_reminder', { reminder_id: id }); }
}

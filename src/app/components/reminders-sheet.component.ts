import { Component, EventEmitter, Input, Output, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RemindersService, type Reminder } from '../services/reminders.service';
import { todayLocalISO, addDaysLocalISO } from '../core/date';
import { DEMO_MODE } from '../cal/demo';

/** Reminders sheet: what Carter sets from chat, in a list he can act on from the app. */
@Component({
  selector: 'app-reminders-sheet',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './reminders-sheet.component.html',
  styleUrl: './reminders-sheet.component.scss',
})
export class RemindersSheetComponent {
  private service = inject(RemindersService);

  @Input() set open(v: boolean) {
    this._open.set(v);
    if (v) this.refresh();
  }
  get open() { return this._open(); }

  @Output() close = new EventEmitter<void>();
  @Output() changed = new EventEmitter<void>();

  private _open = signal(false);
  readonly upcoming = signal<Reminder[]>([]);
  readonly recent = signal<Reminder[]>([]);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  title = '';
  date = todayLocalISO();
  time = '09:00';

  async refresh(): Promise<void> {
    if (DEMO_MODE) {
      this.upcoming.set(this.demoUpcoming());
      this.recent.set(this.demoRecent());
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    try {
      const { upcoming, recent } = await this.service.list();
      this.upcoming.set(upcoming);
      this.recent.set(recent);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Could not load reminders.');
    } finally {
      this.loading.set(false);
    }
  }

  /** Screenshot aid: local demo mode has no session, so show a realistic list. */
  private demoUpcoming(): Reminder[] {
    const at = (dayOffset: number, hh: number, mm: number): string => {
      const d = new Date();
      d.setDate(d.getDate() + dayOffset);
      d.setHours(hh, mm, 0, 0);
      return d.toISOString();
    };
    return [
      { id: 'demo-1', title: 'Call the bank about the card fee', notes: null, remind_at: at(0, new Date().getHours() - 1, 30), goal_id: null, source: 'chat', status: 'pending', sent_at: null, done_at: null },
      { id: 'demo-2', title: 'Send Ananya the deck', notes: 'Before her review', remind_at: at(0, 17, 0), goal_id: null, source: 'ui', status: 'pending', sent_at: null, done_at: null },
      { id: 'demo-3', title: 'Claude certification prep', notes: null, remind_at: at(1, 13, 0), goal_id: null, source: 'chat', status: 'pending', sent_at: null, done_at: null },
    ];
  }

  private demoRecent(): Reminder[] {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    d.setHours(9, 0, 0, 0);
    return [
      { id: 'demo-4', title: 'Morning walk', notes: null, remind_at: d.toISOString(), goal_id: null, source: 'ui', status: 'done', sent_at: d.toISOString(), done_at: d.toISOString() },
    ];
  }

  async save(): Promise<void> {
    const title = this.title.trim();
    if (!title || !this.date || !this.time) return;
    if (DEMO_MODE) {
      const [y, m, d] = this.date.split('-').map(Number);
      const [hh, mm] = this.time.split(':').map(Number);
      const at = new Date(y, m - 1, d, hh, mm, 0, 0).toISOString();
      const entry: Reminder = {
        id: `demo-${Date.now()}`, title, notes: null, remind_at: at, goal_id: null,
        source: 'ui', status: 'pending', sent_at: null, done_at: null,
      };
      this.upcoming.update((list) => [...list, entry].sort((a, b) => a.remind_at.localeCompare(b.remind_at)));
      this.title = '';
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    try {
      await this.service.add({ title, date: this.date, time: this.time });
      this.title = '';
      this.date = todayLocalISO();
      this.time = '09:00';
      await this.refresh();
      this.changed.emit();
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Could not save the reminder.');
    } finally {
      this.saving.set(false);
    }
  }

  async done(r: Reminder): Promise<void> {
    await this.act(() => this.service.complete(r.id));
  }

  async snooze(r: Reminder, minutes = 10): Promise<void> {
    await this.act(() => this.service.snooze(r.id, minutes));
  }

  async remove(r: Reminder): Promise<void> {
    await this.act(() => this.service.remove(r.id));
  }

  private async act(fn: () => Promise<unknown>): Promise<void> {
    this.error.set(null);
    try {
      await fn();
      await this.refresh();
      this.changed.emit();
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'That did not go through.');
    }
  }

  /** "Today 4:00 PM", "Tomorrow 9:00 AM", otherwise "Wed 12 Dec · 4:00 PM". */
  whenLabel(iso: string): string {
    const d = new Date(iso);
    const hh = d.getHours();
    const mm = d.getMinutes();
    const ap = hh < 12 ? 'AM' : 'PM';
    const h12 = hh % 12 === 0 ? 12 : hh % 12;
    const time = `${h12}:${String(mm).padStart(2, '0')} ${ap}`;
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const today = todayLocalISO();
    if (day === today) return `Today · ${time}`;
    if (day === addDaysLocalISO(today, 1)) return `Tomorrow · ${time}`;
    if (day === addDaysLocalISO(today, -1)) return `Yesterday · ${time}`;
    const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
    const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
    return `${weekday} ${d.getDate()} ${month} · ${time}`;
  }

  overdue(r: Reminder): boolean {
    return r.status === 'pending' && Date.parse(r.remind_at) <= Date.now();
  }
}

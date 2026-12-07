import { Component, inject, signal, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { UiCardComponent } from '../ui/card.component';
import { UiButtonComponent } from '../ui/button.component';
import { StoreService } from '../services/store.service';
import { supabase } from '../core/supabase';
import { todayLocalISO, addDaysLocalISO } from '../core/date';

export interface WeeklyReview {
  id: string;
  weekStart: string;
  moved: string;
  stalled: string;
  change: string;
  createdAt: string;
}

function mondayOf(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  return addDaysLocalISO(iso, -dow);
}

function weekLabel(weekStart: string): string {
  const start = new Date(weekStart + 'T00:00:00');
  const end = new Date(addDaysLocalISO(weekStart, 6) + 'T00:00:00');
  const fmt = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `${fmt(start)} – ${fmt(end)}`;
}

@Component({
  selector: 'app-review',
  standalone: true,
  imports: [FormsModule, RouterLink, UiCardComponent, UiButtonComponent],
  templateUrl: './review.component.html',
  styleUrl: './review.component.scss',
})
export class ReviewComponent implements OnInit {
  private store = inject(StoreService);

  readonly loaded    = signal(false);
  readonly saving    = signal(false);
  readonly error     = signal('');
  readonly reviews   = signal<WeeklyReview[]>([]);
  readonly daysMarked = signal(0);
  readonly topGoal   = signal('');

  moved = '';
  stalled = '';
  change = '';

  /** The week under review: last week if it is Monday, otherwise the current week so far. */
  readonly weekStart = mondayOf(todayLocalISO());
  readonly weekEnd   = addDaysLocalISO(this.weekStart, 6);
  readonly label     = weekLabel(this.weekStart);

  existingForThisWeek(): WeeklyReview | undefined {
    return this.reviews().find((r) => r.weekStart === this.weekStart);
  }

  weekLabelFor(r: WeeklyReview): string { return weekLabel(r.weekStart); }

  async ngOnInit(): Promise<void> {
    try {
      const logs = await this.store.readLogsInRange({ from: this.weekStart, to: this.weekEnd });
      this.daysMarked.set(logs.filter((l) => l.events.length > 0).length);
      const counts = new Map<string, number>();
      for (const l of logs) for (const e of l.events) counts.set(e.goalId, (counts.get(e.goalId) ?? 0) + 1);
      if (!this.store.goalsLoaded()) await this.store.loadGoals();
      const topId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      this.topGoal.set(this.store.goals().find((g) => g.id === topId)?.name ?? '');

      const { data } = await supabase.from('weekly_reviews')
        .select('id, week_start, moved, stalled, change, created_at')
        .order('week_start', { ascending: false }).limit(12);
      this.reviews.set((data ?? []).map((r) => ({
        id: r['id'] as string, weekStart: r['week_start'] as string,
        moved: r['moved'] as string, stalled: r['stalled'] as string, change: r['change'] as string,
        createdAt: r['created_at'] as string,
      })));
      const existing = this.existingForThisWeek();
      if (existing) { this.moved = existing.moved; this.stalled = existing.stalled; this.change = existing.change; }
    } finally {
      this.loaded.set(true);
    }
  }

  async save(): Promise<void> {
    this.saving.set(true);
    this.error.set('');
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not signed in.');
      const { error } = await supabase.from('weekly_reviews').upsert({
        user_id: user.id, week_start: this.weekStart,
        moved: this.moved.trim(), stalled: this.stalled.trim(), change: this.change.trim(),
      }, { onConflict: 'user_id,week_start' });
      if (error) throw error;
      await this.ngOnInit();
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Save failed.');
    } finally {
      this.saving.set(false);
    }
  }
}

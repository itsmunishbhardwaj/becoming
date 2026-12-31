import { Component, inject, signal, computed, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { UiCardComponent } from '../ui/card.component';
import { UiButtonComponent } from '../ui/button.component';
import { StoreService } from '../services/store.service';
import { CoachDataService } from '../services/coach-data.service';
import type { Goal, GoalLevel } from '../core/types';

interface Rung {
  key: string;
  label: string;
  /** Identity-doc body, or the goals on this rung. */
  text?: string | null;
  goals?: Goal[];
}

@Component({
  selector: 'app-game',
  standalone: true,
  imports: [RouterLink, UiCardComponent, UiButtonComponent],
  templateUrl: './game.component.html',
  styleUrl: './game.component.scss',
})
export class GameComponent implements OnInit {
  private readonly coachData = inject(CoachDataService);

  /**
   * On a coach's program this screen is the program map (PRD 5, Game board:
   * "Renamed 'Program map' with module states"); on your own it stays the game
   * board the base app has always called it.
   */
  readonly programView = computed(() => this.coachData.isClient() || this.coachData.isCoach());
  private store = inject(StoreService);

  readonly loaded  = signal(false);
  readonly docs    = signal<Record<string, string>>({});

  private readonly GOAL_RUNGS: { key: GoalLevel; label: string }[] = [
    { key: 'year',       label: '1-Year Goal' },
    { key: 'month',      label: '1-Month Project' },
    { key: 'lever',      label: 'Daily Levers' },
    { key: 'constraint', label: 'Constraints' },
  ];

  /** The whole ladder, top to bottom, in the article's order. */
  readonly rungs = computed<Rung[]>(() => {
    const d = this.docs();
    const goals = this.store.goals();
    return [
      { key: 'anti',   label: 'Anti-Vision', text: d['anti_vision'] ?? null },
      { key: 'vision', label: 'Vision',      text: d['vision_3y'] ?? null },
      ...this.GOAL_RUNGS.map((r) => ({
        key: r.key,
        label: r.label,
        goals: goals
          .filter((g) => g.level === r.key)
          .map((g) => g),
      })),
    ];
  });

  readonly filledCount = computed(() =>
    this.rungs().filter((r) => (r.text && r.text.trim()) || (r.goals && r.goals.length > 0)).length,
  );

  parentName(g: Goal): string | null {
    return this.store.goals().find((p) => p.id === g.parentGoalId)?.name ?? null;
  }

  async ngOnInit(): Promise<void> {
    if (!this.store.goalsLoaded()) await this.store.loadGoals();
    const docs = await this.store.listIdentityDocs();
    const map: Record<string, string> = {};
    for (const doc of docs) map[doc.kind] = doc.body;
    this.docs.set(map);
    this.loaded.set(true);
  }
}

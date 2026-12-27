import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { WIN_QUESTION, WINS, catColor, COACH_CATS, type Win } from '../core/coach';

/** Wins — the optional group feed the coach can switch on or off. */
@Component({
  selector: 'app-wins',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CoachAvatarComponent],
  templateUrl: './wins.component.html',
  styleUrl: './wins.component.scss',
})
export class WinsComponent {
  readonly coach = inject(CoachService);
  readonly question = WIN_QUESTION;
  readonly wins = signal<Win[]>(WINS.map((w) => ({ ...w })));
  private readonly cheered = signal<string[]>([]);

  colorFor(catIndex: number): string {
    return catColor(COACH_CATS[catIndex % COACH_CATS.length]);
  }

  initial(name: string): string {
    return name.charAt(0).toUpperCase();
  }

  cheer(id: string): void {
    if (this.cheered().includes(id)) return;
    this.cheered.update((ids) => [...ids, id]);
    this.wins.update((list) => list.map((w) => (w.id === id ? { ...w, cheers: w.cheers + 1 } : w)));
  }

  isCheered(id: string): boolean {
    return this.cheered().includes(id);
  }
}

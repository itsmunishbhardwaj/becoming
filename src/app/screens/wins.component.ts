import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { WIN_QUESTION, catColor, COACH_CATS } from '../core/coach';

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

  colorFor(catIndex: number): string {
    return catColor(COACH_CATS[catIndex % COACH_CATS.length]);
  }

  initial(name: string): string {
    return name.charAt(0).toUpperCase();
  }

  cheer(id: string): void {
    this.coach.cheer(id);
  }
}

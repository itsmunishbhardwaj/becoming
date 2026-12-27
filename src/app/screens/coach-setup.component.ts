import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { DEFAULT_COACH_NAME } from '../core/coach';

/**
 * Who is coaching you — the one screen that decides the coach's name.
 *
 * Nothing set means Carter, the app's own AI coach. Naming a human here changes
 * every screen that addresses the coach, and the name is kept as a setting.
 */
@Component({
  selector: 'app-coach-setup',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent],
  templateUrl: './coach-setup.component.html',
  styleUrl: './coach-setup.component.scss',
})
export class CoachSetupComponent {
  readonly coach = inject(CoachService);
  private readonly router = inject(Router);

  readonly defaultName = DEFAULT_COACH_NAME;
  readonly mode = signal<'ai' | 'human'>(this.coach.hasHumanCoach() ? 'human' : 'ai');
  readonly name = signal(this.coach.hasHumanCoach() ? this.coach.coachName() : '');

  choose(mode: 'ai' | 'human'): void {
    this.mode.set(mode);
  }

  onName(value: string): void {
    this.name.set(value);
  }

  save(): void {
    if (this.mode() === 'ai') {
      this.coach.clearCoach();
    } else {
      const name = this.name().trim();
      if (!name) return;
      this.coach.setCoachName(name);
    }
    this.router.navigateByUrl('/goals');
  }
}

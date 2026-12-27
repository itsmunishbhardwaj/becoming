import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { PRACTICE } from '../core/coach';
import { signal } from '@angular/core';

/** Practice — the client rehearses a hard conversation with the coach. */
@Component({
  selector: 'app-practice',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent, CoachIconComponent],
  templateUrl: './practice.component.html',
  styleUrl: './practice.component.scss',
})
export class PracticeComponent {
  readonly coach = inject(CoachService);
  readonly practice = PRACTICE;
  /** Bumping this replays the rehearsal. */
  readonly run = signal(0);

  runAgain(): void {
    this.run.update((n) => n + 1);
  }
}

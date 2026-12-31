import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';


/**
 * Meet your coach — the coach's own page (PRD 3C: coach profile).
 *
 * Photo, bio, credentials, what they coach on, when they are free, how to book
 * them, and the hand-off that sends a question to the person rather than the AI
 * (PRD 3A: guardrails and hand-off).
 */
@Component({
  selector: 'app-coach-profile',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent, CoachIconComponent],
  templateUrl: './coach-profile.component.html',
  styleUrl: './coach-profile.component.scss',
})
export class CoachProfileComponent {
  readonly coach = inject(CoachService);
  /** The coach's own claims, empty until they add them. */
  readonly credentials = this.coach.credentials;
  readonly testimonials = this.coach.testimonials;
}

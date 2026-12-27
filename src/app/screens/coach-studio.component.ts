import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { SELF } from '../core/coach';

/** Make it yours — the coach sets the name, colour and voice the client app picks up. */
@Component({
  selector: 'app-coach-studio',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CoachAvatarComponent, CoachIconComponent, RouterLink],
  templateUrl: './coach-studio.component.html',
  styleUrl: './coach-studio.component.scss',
})
export class CoachStudioComponent {
  readonly coach = inject(CoachService);
  readonly self = SELF;

  pick(color: string): void {
    this.coach.setColor(color);
  }

  setWarm(value: string): void {
    this.coach.setTone({ warm: Number(value) });
  }

  setPlayful(value: string): void {
    this.coach.setTone({ playful: Number(value) });
  }
}

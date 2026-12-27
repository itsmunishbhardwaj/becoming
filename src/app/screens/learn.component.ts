import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { LIBRARY } from '../core/brand';
import { LESSON, PROGRAM, SELF, moduleStatus } from '../core/coach';

/**
 * Learn — the content hub (PRD 5: "Content hub (new)").
 *
 * The program map with done, current and locked modules, the lessons inside the
 * module the client is on, and the library of worksheets, audio and links the
 * coach has shared. Drip is shown, not enforced: a locked module says which
 * week it opens.
 */
@Component({
  selector: 'app-learn',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachIconComponent],
  templateUrl: './learn.component.html',
  styleUrl: './learn.component.scss',
})
export class LearnComponent {
  readonly coach = inject(CoachService);
  readonly self = SELF;
  readonly lesson = LESSON;
  readonly program = PROGRAM;
  readonly library = LIBRARY;
  readonly moduleStatus = moduleStatus;

  readonly done = computed(() => PROGRAM.filter((m) => m.percent >= 100).length);
  readonly videos = computed(() =>
    PROGRAM.reduce((n, m) => n + m.courses.reduce((v, c) => v + c.videos, 0), 0),
  );
}

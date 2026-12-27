import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { LESSON } from '../core/coach';

/** Lesson — coach videos and worksheets inside a module. */
@Component({
  selector: 'app-lesson',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachIconComponent],
  templateUrl: './lesson.component.html',
  styleUrl: './lesson.component.scss',
})
export class LessonComponent {
  readonly coach = inject(CoachService);
  readonly lesson = LESSON;
}

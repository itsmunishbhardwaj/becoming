import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';

import { QUIZ } from '../core/coach';

const LETTERS = ['A', 'B', 'C', 'D'];

/** Quiz — five questions with feedback in the coach's own words. */
@Component({
  selector: 'app-quiz',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent, CoachIconComponent],
  templateUrl: './quiz.component.html',
  styleUrl: './quiz.component.scss',
})
export class QuizComponent {
  readonly coach = inject(CoachService);
  readonly letters = LETTERS;
  readonly q = QUIZ;
  readonly answer = signal<number | null>(null);
  readonly number = 3;
  readonly total = 5;

  pick(index: number): void {
    this.answer.set(index);
  }

  optionClass(index: number): string {
    const answer = this.answer();
    if (answer === null) return 'opt';
    if (index === this.q.correct) return 'opt opt--ok';
    if (index === answer) return 'opt opt--no';
    return 'opt';
  }

  get progressPercent(): number {
    return (this.number / this.total) * 100;
  }

  get feedbackTitle(): string {
    return this.answer() === this.q.correct ? this.q.right : this.q.close;
  }
}

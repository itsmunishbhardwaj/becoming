import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';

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

  get q() {
    return this.coach.quizQuestion;
  }

  pick(index: number): void {
    this.coach.answerQuiz(index);
  }

  optionClass(index: number): string {
    const answer = this.coach.quizAnswer();
    if (answer === null) return 'opt';
    if (index === this.q.correct) return 'opt opt--ok';
    if (index === answer) return 'opt opt--no';
    return 'opt';
  }

  get progressPercent(): number {
    return (this.coach.quizNumber() / this.coach.quizTotal()) * 100;
  }

  get feedbackTitle(): string {
    return this.coach.quizAnswer() === this.q.correct ? this.q.right : this.q.close;
  }
}

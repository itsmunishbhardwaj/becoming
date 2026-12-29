import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachFlowService } from '../services/coach-flow.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { QUIZ } from '../core/coach';
import { topicLine } from '../core/scoring';
import type { AssessmentRow, AttemptReview } from '../core/coachClient';

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

/**
 * Quiz — the questions the coach put on the end of a module (PRD 3B).
 *
 * The paper is the coach's own rows: `coach_assessments` where kind = 'quiz',
 * with its `coach_questions`. The client answers; the database marks it
 * (`coach_submit_attempt`, migration 038) and keeps the attempt, so the coach
 * sees the score on their side and the client keeps their best mark. The marked
 * paper comes back with what was wrong, the right answer and the topic to go
 * back to.
 *
 * Without a coach's quiz the screen keeps the sample paper, so the preview
 * still has something to draw.
 */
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
  readonly data = inject(CoachDataService);
  readonly flow = inject(CoachFlowService);
  readonly letters = LETTERS;
  readonly sample = QUIZ;

  /** The quiz the link names, when it names one. */
  readonly id = input<string>('');

  readonly answers = signal<(number | null)[]>([]);
  readonly marked = signal<AttemptReview | null>(null);
  readonly sending = signal(false);

  constructor() {
    void this.flow.ensureLoaded().then(() => this.reset());
  }

  /** The quiz to sit: the one in the link, else the first one the coach set. */
  readonly quiz = computed<AssessmentRow | null>(() => {
    const all = this.flow.quizzes();
    const named = this.id();
    if (named) {
      const found = all.find((q) => q.id === named);
      if (found) return found;
    }
    return all[0] ?? null;
  });

  readonly live = computed(() => Boolean(this.quiz()));
  readonly questions = computed(() => this.quiz()?.questions ?? []);
  readonly total = computed(() => this.questions().length);
  readonly answered = computed(() => this.answers().filter((a) => a !== null).length);
  readonly done = computed(() => Boolean(this.marked()));

  private reset(): void {
    this.marked.set(null);
    this.answers.set(this.questions().map(() => null));
  }

  pick(index: number, option: number): void {
    if (this.done()) return;
    this.answers.update((list) => list.map((a, i) => (i === index ? option : a)));
  }

  chosen(index: number): number | null {
    return this.answers()[index] ?? null;
  }

  async send(): Promise<void> {
    const quiz = this.quiz();
    if (!quiz || this.sending()) return;
    this.sending.set(true);
    try {
      const attempt = await this.flow.submitPaper(quiz.id, this.answers());
      if (!attempt) return;
      this.marked.set(await this.flow.review(attempt.attempt_id));
    } finally {
      this.sending.set(false);
    }
  }

  retake(): void {
    this.reset();
  }

  /** A question's right answer, once the paper is marked. */
  correct(index: number): number {
    return this.marked()?.questions[index]?.correct ?? -1;
  }

  optionClass(index: number, option: number): string {
    if (!this.done()) return this.chosen(index) === option ? 'opt opt--picked' : 'opt';
    if (option === this.correct(index)) return 'opt opt--ok';
    if (this.chosen(index) === option) return 'opt opt--no';
    return 'opt';
  }

  readonly score = computed(() => this.marked()?.percent ?? 0);
  readonly passed = computed(() => Boolean(this.marked()?.passed));
  readonly scoreLine = computed(() => {
    const review = this.marked();
    if (!review) return '';
    return `${review.percent}% · ${review.max_score} questions`;
  });

  get weakLine(): string {
    const review = this.marked();
    const wrong = (review?.questions ?? []).filter((q) => q.chosen !== q.correct).map((q) => q.topic);
    if (!wrong.length) return 'Every question right. Nothing to go back to.';
    return `Go back to ${topicLine(wrong)}.`;
  }
}

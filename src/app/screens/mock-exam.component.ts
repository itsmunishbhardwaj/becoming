import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { EXAM } from '../core/brand';

type Phase = 'intro' | 'exam' | 'done';

const LETTERS = ['A', 'B', 'C', 'D'];

/**
 * Mock exam (PRD 3B and 5: "Quizzes and mock exams").
 *
 * A timed, scored paper with retakes and the topics to review afterwards. The
 * clock runs in the component; nothing is submitted anywhere.
 */
@Component({
  selector: 'app-mock-exam',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent, CoachIconComponent],
  templateUrl: './mock-exam.component.html',
  styleUrl: './mock-exam.component.scss',
})
export class MockExamComponent {
  private readonly destroyRef = inject(DestroyRef);
  readonly coach = inject(CoachService);
  readonly exam = EXAM;
  readonly letters = LETTERS;

  readonly phase = signal<Phase>('intro');
  readonly answers = signal<(number | null)[]>(EXAM.questions.map(() => null));
  readonly seconds = signal(EXAM.minutes * 60);
  readonly best = signal<number | null>(null);
  private timer: ReturnType<typeof setInterval> | null = null;

  readonly answered = computed(() => this.answers().filter((a) => a !== null).length);
  readonly clock = computed(() => {
    const s = this.seconds();
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  });
  readonly score = computed(() => {
    const right = this.answers().filter((a, i) => a === EXAM.questions[i].correct).length;
    return Math.round((right / EXAM.questions.length) * 100);
  });
  readonly passed = computed(() => this.score() >= EXAM.passMark);
  readonly weak = computed(() =>
    EXAM.questions.filter((q, i) => this.answers()[i] !== q.correct).map((q) => q.topic),
  );

  constructor() {
    this.destroyRef.onDestroy(() => this.stop());
  }

  begin(): void {
    this.answers.set(EXAM.questions.map(() => null));
    this.seconds.set(EXAM.minutes * 60);
    this.phase.set('exam');
    this.stop();
    this.timer = setInterval(() => {
      const left = this.seconds() - 1;
      this.seconds.set(Math.max(0, left));
      if (left <= 0) this.finish();
    }, 1000);
  }

  pick(index: number, option: number): void {
    this.answers.update((list) => list.map((a, i) => (i === index ? option : a)));
  }

  finish(): void {
    this.stop();
    if (this.best() === null || this.score() > (this.best() ?? 0)) this.best.set(this.score());
    this.phase.set('done');
  }

  retake(): void {
    this.phase.set('intro');
    this.answers.set(EXAM.questions.map(() => null));
    this.seconds.set(EXAM.minutes * 60);
  }

  private stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

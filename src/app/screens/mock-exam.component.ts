import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachFlowService } from '../services/coach-flow.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { EXAM } from '../core/brand';

type Phase = 'intro' | 'exam' | 'done';

const LETTERS = ['A', 'B', 'C', 'D'];

/**
 * Mock exam (PRD 3B and 5: "Quizzes and mock exams").
 *
 * A timed, scored paper with retakes and the topics to review afterwards. When
 * the coach's program is live, the questions are theirs from the database and
 * the score is kept: the attempt is written to `coach_attempts`, so the client's
 * best mark and the coach's view of it survive a reload. Without a tenant the
 * screen runs on the sample paper and keeps the score on this device.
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
  readonly data = inject(CoachDataService);
  readonly flow = inject(CoachFlowService);
  readonly letters = LETTERS;

  /** The coach's exam from the database, or the sample paper. */
  readonly exam = computed(() => this.data.exam() ?? {
    id: '',
    title: EXAM.title,
    minutes: EXAM.minutes,
    passMark: EXAM.passMark,
    questions: EXAM.questions,
  });

  readonly phase = signal<Phase>('intro');
  readonly answers = signal<(number | null)[]>(EXAM.questions.map(() => null));
  readonly seconds = signal(EXAM.minutes * 60);
  readonly best = signal<number | null>(null);
  readonly saved = signal<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    void this.flow.ensureLoaded().then(() => {
      const best = this.data.best();
      if (best !== null) this.best.set(best);
      const questions = this.exam().questions;
      this.answers.set(questions.map(() => null));
      this.seconds.set(this.exam().minutes * 60);
    });
    this.destroyRef.onDestroy(() => this.stop());
  }

  readonly answered = computed(() => this.answers().filter((a) => a !== null).length);
  readonly clock = computed(() => {
    const s = this.seconds();
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  });
  readonly score = computed(() => {
    const questions = this.exam().questions;
    const right = this.answers().filter((a, i) => a === questions[i]?.correct).length;
    return questions.length ? Math.round((right / questions.length) * 100) : 0;
  });
  readonly passed = computed(() => this.score() >= this.exam().passMark);
  readonly weak = computed(() =>
    this.exam().questions.filter((q, i) => this.answers()[i] !== q.correct).map((q) => q.topic),
  );

  begin(): void {
    const questions = this.exam().questions;
    this.answers.set(questions.map(() => null));
    this.seconds.set(this.exam().minutes * 60);
    this.saved.set('idle');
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
    const score = this.score();
    if (this.best() === null || score > (this.best() ?? 0)) this.best.set(score);
    this.phase.set('done');
    void this.keepScore();
  }

  /**
   * The score is kept when there is a coach's exam and a signed-in client.
   *
   * The database marks the paper (`coach_submit_attempt`, migration 038) and
   * the score it returns is the one that is kept, so the number on the screen
   * and the number the coach sees are the same number.
   */
  private async keepScore(): Promise<void> {
    if (!this.exam().id) return;
    this.saved.set('saving');
    const attempt = await this.flow.submitPaper(this.exam().id, this.answers());
    if (attempt) {
      this.best.set(Math.max(this.best() ?? 0, attempt.score));
      this.saved.set('saved');
      return;
    }
    // No coach's exam behind it (the sample paper): keep it on this device.
    const ok = await this.data.recordAttempt(
      this.score(),
      this.exam().questions.length,
      this.passed(),
      this.answers(),
      this.weak(),
    );
    this.saved.set(ok ? 'saved' : 'failed');
  }

  retake(): void {
    this.phase.set('intro');
    this.answers.set(this.exam().questions.map(() => null));
    this.seconds.set(this.exam().minutes * 60);
    this.saved.set('idle');
  }

  private stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

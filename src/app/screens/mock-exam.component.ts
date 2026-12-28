import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachFlowService } from '../services/coach-flow.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { EXAM } from '../core/brand';
import type { AttemptReview } from '../core/coachClient';

type Phase = 'intro' | 'exam' | 'done';

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

/**
 * Mock exam (PRD 3B and 5: "Quizzes and mock exams").
 *
 * A timed, scored paper with retakes and the topics to review afterwards. When
 * the coach's program is live the questions are theirs from `my_assessments()`,
 * which never carries the answer key: the paper is marked in the database
 * (`coach_submit_attempt`, migration 038), the score it returns is the one kept,
 * and the marked paper comes back from `coach_attempt_review()`. So the client's
 * best mark and the coach's view of it survive a reload, and neither can be
 * faked from the browser.
 *
 * Without a coach's exam the screen runs on the sample paper and keeps the score
 * on this device.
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

  /**
   * The paper. A live exam's questions carry no answer key (correct = -1): the
   * database marks it, and the review fills in what was right afterwards.
   */
  readonly exam = computed(() => {
    const live = this.flow.exam();
    if (live) {
      return {
        id: live.id,
        title: live.title,
        minutes: live.minutes ?? 10,
        passMark: live.pass_mark,
        questions: live.questions.map((q) => ({
          question: q.prompt,
          options: q.options,
          correct: -1,
          topic: q.topic,
        })),
      };
    }
    return {
      id: '',
      title: EXAM.title,
      minutes: EXAM.minutes,
      passMark: EXAM.passMark,
      questions: EXAM.questions.map((q) => ({
        question: q.question,
        options: q.options,
        correct: q.correct,
        topic: q.topic,
      })),
    };
  });

  readonly phase = signal<Phase>('intro');
  readonly answers = signal<(number | null)[]>([]);
  readonly seconds = signal(EXAM.minutes * 60);
  readonly best = signal<number | null>(null);
  readonly marked = signal<AttemptReview | null>(null);
  readonly saved = signal<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    void this.flow.ensureLoaded().then(() => {
      const live = this.flow.exam();
      if (live?.best !== null && live?.best !== undefined) this.best.set(live.best);
      this.answers.set(this.exam().questions.map(() => null));
      this.seconds.set(this.exam().minutes * 60);
    });
    this.destroyRef.onDestroy(() => this.stop());
  }

  readonly answered = computed(() => this.answers().filter((a) => a !== null).length);
  readonly clock = computed(() => {
    const s = this.seconds();
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  });

  /** The score: the database's once it has marked the paper, else the local count. */
  readonly score = computed(() => {
    const marked = this.marked();
    if (marked?.percent !== null && marked?.percent !== undefined) return marked.percent;
    const questions = this.exam().questions;
    const right = this.answers().filter((a, i) => a !== null && a === questions[i]?.correct).length;
    return questions.length ? Math.round((right / questions.length) * 100) : 0;
  });

  readonly passed = computed(() => this.marked()?.passed ?? this.score() >= this.exam().passMark);

  readonly weak = computed(() => {
    const marked = this.marked();
    if (marked) {
      return marked.questions.filter((q) => q.chosen !== q.correct).map((q) => q.topic);
    }
    return this.exam()
      .questions.filter((q, i) => this.answers()[i] !== q.correct)
      .map((q) => q.topic);
  });

  /** Right or wrong on one question, once the paper is marked. */
  isRight(index: number): boolean {
    const marked = this.marked();
    if (marked) {
      const q = marked.questions[index];
      return Boolean(q) && q.chosen === q.correct;
    }
    return this.answers()[index] !== null && this.answers()[index] === this.exam().questions[index]?.correct;
  }

  begin(): void {
    const questions = this.exam().questions;
    this.answers.set(questions.map(() => null));
    this.seconds.set(this.exam().minutes * 60);
    this.saved.set('idle');
    this.marked.set(null);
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
    this.phase.set('done');
    void this.keepScore();
  }

  /**
   * The database marks the paper and keeps the score. The sample paper has no
   * database behind it, so it falls back to the device.
   */
  private async keepScore(): Promise<void> {
    this.saved.set('saving');
    const examId = this.exam().id;
    if (examId) {
      const attempt = await this.flow.submitPaper(examId, this.answers());
      if (attempt) {
        this.marked.set(await this.flow.review(attempt.attempt_id));
        this.best.set(Math.max(this.best() ?? 0, attempt.percent));
        this.saved.set('saved');
        return;
      }
      this.saved.set('failed');
      return;
    }
    if (this.best() === null || this.score() > (this.best() ?? 0)) this.best.set(this.score());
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
    this.marked.set(null);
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

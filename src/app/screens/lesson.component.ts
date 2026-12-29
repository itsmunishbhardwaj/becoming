import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { LESSON } from '../core/coach';
import * as api from '../core/coachApi';
import { formatSeconds, mediaKind, percentFrom, resumeAt, type MediaKind } from '../core/coachContent';

/**
 * Lesson — a real player (PRD 3B: "video lessons with progress").
 *
 * The lesson's own file comes from the coach's private bucket through a signed
 * link. The player starts where the client stopped, and writes the watched
 * percent and the playhead back to `coach_lesson_progress` as they watch, so
 * "resume where you left off" is a stored fact rather than a label.
 */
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
  readonly data = inject(CoachDataService);
  private readonly route = inject(ActivatedRoute);
  private readonly sanitizer = inject(DomSanitizer);

  readonly sample = LESSON;
  readonly live = signal<api.LessonRow | null>(null);
  readonly moduleName = signal('');
  readonly siblings = signal<api.LessonRow[]>([]);
  readonly src = signal<string | null>(null);
  readonly failed = signal(false);
  readonly saved = signal<string | null>(null);

  /** Local playhead, so the bar moves without waiting for a write. */
  readonly position = signal(0);
  readonly duration = signal(0);
  readonly watched = signal(0);

  private lastWritePct = -1;
  private lastWriteAt = 0;

  readonly kind = computed<MediaKind>(() => {
    const lesson = this.live();
    if (!lesson) return 'video';
    return mediaKind(lesson.mime_type ?? '', lesson.file_name ?? '');
  });

  readonly progress = computed(() => {
    const lesson = this.live();
    if (!lesson) return this.sample.progress;
    return Math.max(this.watched(), this.data.progress()[lesson.id] ?? 0);
  });

  readonly resumeLabel = computed(() => {
    const lesson = this.live();
    if (!lesson) return this.sample.resumeAt;
    const at = this.data.resume()[lesson.id] ?? 0;
    return at > 0 && (this.data.progress()[lesson.id] ?? 0) < 100 ? formatSeconds(at) : '';
  });

  readonly safeSrc = computed<SafeResourceUrl | null>(() => {
    const url = this.src();
    return url ? this.sanitizer.bypassSecurityTrustResourceUrl(url) : null;
  });

  readonly title = computed(() => this.live()?.title ?? this.sample.title);
  readonly meta = computed(() => {
    const lesson = this.live();
    if (!lesson) return this.sample.meta;
    const mins = lesson.duration_min ? `${lesson.duration_min} minutes. ` : '';
    const resume = this.resumeLabel();
    return `${mins}${resume ? `You left off at ${resume}.` : 'Watch it, then mark it done.'}`;
  });

  constructor() {
    this.route.paramMap.subscribe((params) => {
      void this.open(params.get('id'));
    });
  }

  private async open(id: string | null): Promise<void> {
    await this.data.ensureLoaded();
    this.failed.set(false);
    this.saved.set(null);
    this.src.set(null);

    let lesson: api.LessonRow | null = null;
    if (id) {
      lesson = this.data.lessons().find((l) => l.id === id) ?? null;
      if (!lesson) {
        const found = await api.loadLesson(id);
        lesson = found?.lesson ?? null;
        if (found) {
          this.moduleName.set(found.module.title);
          this.siblings.set([]);
        }
      }
    } else {
      lesson = this.data.currentModuleLessons()[0] ?? null;
    }

    if (!lesson) {
      this.live.set(null);
      return;
    }

    this.live.set(lesson);
    const module = this.data.modules().find((m) => m.id === lesson!.module_id);
    if (module) this.moduleName.set(module.title);
    this.siblings.set(
      this.data
        .lessons()
        .filter((l) => l.module_id === lesson!.module_id)
        .sort((a, b) => a.position - b.position),
    );

    this.watched.set(this.data.progress()[lesson.id] ?? 0);
    this.position.set(this.data.resume()[lesson.id] ?? 0);

    const path = lesson.storage_path || (lesson.video_url ? '' : '');
    if (path) {
      const url = await this.data.signedUrl(path);
      if (url) this.src.set(url);
      else this.failed.set(true);
    } else if (lesson.video_url) {
      this.src.set(lesson.video_url);
    }
  }

  /** Start at the stored playhead rather than at zero. */
  onLoaded(event: Event): void {
    const media = event.target as HTMLMediaElement;
    const lesson = this.live();
    this.duration.set(media.duration || 0);
    if (!lesson) return;
    const at = resumeAt(this.data.resume()[lesson.id] ?? 0, this.data.progress()[lesson.id] ?? 0);
    if (at > 0 && at < (media.duration || Infinity) - 2) media.currentTime = at;
  }

  /** While it plays: keep the bar honest, and write every ~10% or 15s. */
  onTime(event: Event): void {
    const media = event.target as HTMLMediaElement;
    const lesson = this.live();
    if (!lesson) return;
    const pct = percentFrom(media.currentTime, media.duration || this.duration());
    this.position.set(media.currentTime);
    this.watched.set(pct);
    const now = Date.now();
    if (pct >= this.lastWritePct + 10 || (pct > this.lastWritePct && now - this.lastWriteAt > 15000)) {
      this.lastWritePct = pct;
      this.lastWriteAt = now;
      void this.data.saveLessonProgress(lesson.id, pct, media.currentTime);
    }
  }

  /** Pausing is the moment a client leaves, so save there. */
  onPause(event: Event): void {
    const media = event.target as HTMLMediaElement;
    const lesson = this.live();
    if (!lesson) return;
    const pct = percentFrom(media.currentTime, media.duration || this.duration());
    this.watched.set(pct);
    this.lastWritePct = pct;
    this.lastWriteAt = Date.now();
    void this.data.saveLessonProgress(lesson.id, pct, media.currentTime);
  }

  async onEnded(): Promise<void> {
    const lesson = this.live();
    if (!lesson) return;
    this.watched.set(100);
    const ok = await this.data.saveLessonProgress(lesson.id, 100, 0);
    this.saved.set(ok ? 'Marked done.' : null);
  }

  async markDone(): Promise<void> {
    const lesson = this.live();
    if (!lesson) return;
    const ok = await this.data.saveLessonProgress(lesson.id, 100, 0);
    this.watched.set(100);
    this.saved.set(ok ? 'Marked done.' : 'Sign in to keep your progress.');
  }

  /** A reading lesson with no file: the client read it, so open it as done. */
  async openFile(): Promise<void> {
    const lesson = this.live();
    if (!lesson) return;
    const pct = Math.max(20, this.watched());
    this.watched.set(pct);
    await this.data.saveLessonProgress(lesson.id, pct, 0);
  }

  format(seconds: number): string {
    return formatSeconds(seconds);
  }

  trackLesson(_: number, row: api.LessonRow): string {
    return row.id;
  }
}

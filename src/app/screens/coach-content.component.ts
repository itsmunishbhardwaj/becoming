import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachIconComponent } from '../coach/coach-icon.component';
import * as api from '../core/coachApi';
import { dripLabel, fileSizeLabel, mediaKind } from '../core/coachContent';

/**
 * Program and content — the coach's admin screen 4 (PRD 3E).
 *
 * Everything here writes to the coach's own rows: modules and lessons in the
 * program, each lesson's video, audio or worksheet in the coach's storage
 * folder, its drip setting, and the library clients read. Nothing on this
 * screen is sample data: without a saved tenant it says so and links to setup.
 */
@Component({
  selector: 'app-coach-content',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachIconComponent],
  templateUrl: './coach-content.component.html',
  styleUrl: './coach-content.component.scss',
})
export class CoachContentComponent {
  readonly coach = inject(CoachService);
  readonly data = inject(CoachDataService);

  readonly selectedModule = signal<string | null>(null);
  readonly selectedLesson = signal<string | null>(null);
  readonly newModule = signal('');
  readonly newLesson = signal('');
  readonly uploadPct = signal<number | null>(null);
  readonly busy = signal(false);

  /** The lesson being edited, kept in local fields until Save. */
  readonly title = signal('');
  readonly body = signal('');
  readonly kind = signal<api.LessonRow['kind']>('reading');
  readonly minutes = signal('');
  readonly unlocksDay = signal('');
  readonly afterLesson = signal('');

  readonly libraryTitle = signal('');
  readonly libraryUrl = signal('');

  readonly isCoach = computed(() => this.data.isCoach());

  readonly modules = computed(() =>
    [...this.data.modules()].sort((a, b) => a.position - b.position || a.title.localeCompare(b.title)),
  );

  readonly lessons = computed(() => {
    const moduleId = this.selectedModule();
    if (!moduleId) return [];
    return this.data
      .lessons()
      .filter((l) => l.module_id === moduleId)
      .sort((a, b) => a.position - b.position);
  });

  readonly lesson = computed(() => this.data.lessons().find((l) => l.id === this.selectedLesson()) ?? null);

  /** Every lesson in the program, for "opens after this lesson". */
  readonly allLessons = computed(() =>
    [...this.data.lessons()].sort((a, b) => a.position - b.position),
  );

  readonly lessonTitles = computed(() => {
    const map: Record<string, string> = {};
    for (const l of this.data.lessons()) map[l.id] = l.title;
    return map;
  });

  readonly dripLine = computed(() => {
    const lesson = this.lesson();
    if (!lesson) return '';
    return dripLabel(
      { unlocks_day: lesson.unlocks_day ?? null, unlocks_after_lesson: lesson.unlocks_after_lesson ?? null },
      this.lessonTitles(),
    );
  });

  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    await this.data.ensureLoaded();
    if (!this.data.isCoach()) return;
    const first = this.modules()[0];
    if (first) this.selectModule(first.id);
  }

  selectModule(id: string): void {
    this.selectedModule.set(id);
    const first = this.lessons()[0];
    if (first) this.selectLesson(first.id);
    else this.selectedLesson.set(null);
  }

  selectLesson(id: string): void {
    const lesson = this.data.lessons().find((l) => l.id === id);
    if (!lesson) return;
    this.selectedLesson.set(id);
    this.title.set(lesson.title);
    this.body.set(lesson.body ?? '');
    this.kind.set(lesson.kind);
    this.minutes.set(lesson.duration_min ? String(lesson.duration_min) : '');
    this.unlocksDay.set(lesson.unlocks_day === null || lesson.unlocks_day === undefined ? '' : String(lesson.unlocks_day));
    this.afterLesson.set(lesson.unlocks_after_lesson ?? '');
  }

  // ── Modules ──────────────────────────────────────────────────────────────

  async addModule(): Promise<void> {
    const title = this.newModule().trim();
    if (!title) return;
    this.busy.set(true);
    const ok = await this.data.addModule(title);
    this.busy.set(false);
    if (ok) {
      this.newModule.set('');
      const last = this.modules()[this.modules().length - 1];
      if (last) this.selectModule(last.id);
    }
  }

  async renameModule(id: string, value: string): Promise<void> {
    await this.data.renameModule(id, value);
  }

  async removeModule(id: string): Promise<void> {
    this.busy.set(true);
    await this.data.removeModule(id);
    this.busy.set(false);
    const next = this.modules()[0];
    if (next) this.selectModule(next.id);
    else {
      this.selectedModule.set(null);
      this.selectedLesson.set(null);
    }
  }

  async moveModule(id: string, direction: -1 | 1): Promise<void> {
    await this.data.moveModule(id, direction);
  }

  // ── Lessons ──────────────────────────────────────────────────────────────

  async addLesson(): Promise<void> {
    const moduleId = this.selectedModule();
    const title = this.newLesson().trim();
    if (!moduleId || !title) return;
    this.busy.set(true);
    const row = await this.data.addLesson(moduleId, title);
    this.busy.set(false);
    if (row) {
      this.newLesson.set('');
      this.selectLesson(row.id);
    }
  }

  async saveLesson(): Promise<void> {
    const lesson = this.lesson();
    if (!lesson) return;
    this.busy.set(true);
    const day = this.unlocksDay().trim();
    const after = this.afterLesson();
    const minutes = this.minutes().trim();
    const ok = await this.data.saveLesson(lesson.id, {
      title: this.title().trim() || 'Untitled lesson',
      body: this.body(),
      kind: this.kind(),
      duration_min: minutes ? Number(minutes) : null,
      unlocks_day: after ? null : day === '' ? null : Math.max(0, Math.min(365, Number(day) || 0)),
      unlocks_after_lesson: after || null,
    });
    this.busy.set(false);
    if (ok) this.data.status.set('Lesson saved.');
  }

  async removeLesson(id: string): Promise<void> {
    this.busy.set(true);
    await this.data.removeLesson(id);
    this.busy.set(false);
    const next = this.lessons()[0];
    if (next) this.selectLesson(next.id);
    else this.selectedLesson.set(null);
  }

  async moveLesson(id: string, direction: -1 | 1): Promise<void> {
    await this.data.moveLesson(id, direction);
  }

  async onLessonFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    const lesson = this.lesson();
    input.value = '';
    if (!file || !lesson) return;
    this.uploadPct.set(0);
    const ok = await this.data.attachLessonFile(lesson.id, file, (pct) => this.uploadPct.set(pct));
    this.uploadPct.set(null);
    if (ok) this.data.status.set(`${file.name} is on the lesson.`);
  }

  async clearLessonFile(): Promise<void> {
    const lesson = this.lesson();
    if (!lesson) return;
    this.busy.set(true);
    await this.data.clearLessonFile(lesson.id);
    this.busy.set(false);
  }

  fileMeta(lesson: api.LessonRow): string {
    const kind = mediaKind(lesson.mime_type ?? '', lesson.file_name ?? '');
    const size = fileSizeLabel(lesson.size_bytes ?? 0);
    return [kind === 'other' ? 'file' : kind, size].filter(Boolean).join(' · ');
  }

  // ── The library ──────────────────────────────────────────────────────────

  async addLink(): Promise<void> {
    const title = this.libraryTitle().trim();
    const url = this.libraryUrl().trim();
    if (!title || !url) return;
    this.busy.set(true);
    const ok = await this.data.addLibraryLink(title, url);
    this.busy.set(false);
    if (ok) {
      this.libraryTitle.set('');
      this.libraryUrl.set('');
    }
  }

  async onLibraryFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    const title = this.libraryTitle().trim();
    input.value = '';
    if (!file) return;
    this.uploadPct.set(0);
    const ok = await this.data.addLibraryFile(title, file, (pct) => this.uploadPct.set(pct));
    this.uploadPct.set(null);
    if (ok) this.libraryTitle.set('');
  }

  async removeLibraryItem(row: api.LibraryRow): Promise<void> {
    this.busy.set(true);
    await this.data.removeLibraryItem(row);
    this.busy.set(false);
  }

  libraryMeta(row: api.LibraryRow): string {
    if (row.kind === 'link') return 'Link';
    const size = fileSizeLabel(row.size_bytes);
    return [row.kind, size].filter(Boolean).join(' · ');
  }

  countLessons(moduleId: string): number {
    return this.data.lessons().filter((l) => l.module_id === moduleId).length;
  }

  trackModule(_: number, row: api.ModuleRow): string {
    return row.id;
  }

  trackLesson(_: number, row: api.LessonRow): string {
    return row.id;
  }

  trackItem(_: number, row: api.LibraryRow): string {
    return row.id;
  }
}

import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { LIBRARY } from '../core/brand';
import * as api from '../core/coachApi';
import { fileSizeLabel } from '../core/coachContent';
import { LESSON, PROGRAM, SELF, moduleStatus, type Lesson, type ProgramModule } from '../core/coach';

/**
 * Learn — the content hub (PRD 5: "Content hub").
 *
 * The program map with done, current and locked modules, the lessons inside the
 * module the client is on, and the library of worksheets, audio and links the
 * coach has shared. When the coach's program is live the map and the lessons are
 * their rows from the database, and the client's progress is kept there; without
 * a tenant the screen draws the sample program.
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
  readonly data = inject(CoachDataService);
  readonly self = SELF;
  readonly library = LIBRARY;
  readonly moduleStatus = moduleStatus;

  constructor() {
    void this.data.ensureLoaded();
  }

  readonly live = computed(() => this.data.modules().length > 0);

  /** The coach's modules in the shape the map draws, or the sample program. */
  readonly program = computed<ProgramModule[]>(() => {
    const view = this.data.moduleView();
    if (!view.length) return PROGRAM;
    const lessons = this.data.lessons();
    return view.map((m, i) => {
      const sample = PROGRAM[i % PROGRAM.length];
      const count = lessons.filter((l) => l.module_id === m.key).length;
      return {
        key: m.key,
        name: m.name,
        blurb: m.blurb,
        weeks: m.weeks,
        percent: m.percent,
        cat: m.cat,
        tint: sample.tint,
        extras: count ? `${count} lessons` : '',
        courses: [{ title: m.name, videos: count }],
      };
    });
  });

  readonly lesson = computed<Lesson>(() => {
    const lessons = this.data.currentModuleLessons();
    if (!lessons.length) return LESSON;
    const progress = this.data.progress();
    const first = lessons[0];
    const module = this.program().find((m) => m.key === first.module_id)?.name ?? '';
    return {
      module,
      title: first.title,
      meta: `${first.duration_min ?? 5} minutes with your coach.`,
      progress: progress[first.id] ?? 0,
      resumeAt: '',
      items: lessons.map((l) => ({
        title: l.title,
        meta: l.kind,
        watched: (progress[l.id] ?? 0) >= 100,
        kind: 'video' as const,
      })),
    };
  });

  readonly currentLessonId = computed(() => this.data.currentModuleLessons()[0]?.id ?? null);

  /** The library as rows: the coach's real items, or the sample list. */
  readonly libraryItems = computed(() => {
    const rows = this.data.library();
    if (!rows.length) return LIBRARY.map((item) => ({ id: '', title: item.title, meta: item.meta, link: '' }));
    return rows.map((row: api.LibraryRow) => ({
      id: row.id,
      title: row.title,
      meta:
        row.kind === 'link'
          ? 'Link'
          : [row.kind, fileSizeLabel(row.size_bytes)].filter(Boolean).join(' · '),
      link: row.link_url,
    }));
  });

  /** Open a library item: an outside link, or a signed link to the file. */
  async openItem(item: { id: string; title: string; meta: string; link: string }): Promise<void> {
    if (item.link) {
      window.open(item.link, '_blank', 'noopener');
      return;
    }
    const row = this.data.library().find((r) => r.id === item.id);
    if (!row?.storage_path) return;
    const url = await this.data.signedUrl(row.storage_path);
    if (url) window.open(url, '_blank', 'noopener');
  }

  /** Open a lesson the client is part-way through, or the first one. */
  lessonLink(): string {
    const id = this.currentLessonId();
    return id ? `/lesson/${id}` : '/lesson';
  }

  async markDone(id?: string): Promise<void> {
    if (id) {
      await this.data.saveLessonProgress(id, 100, 0);
      return;
    }
    await this.markCurrentDone();
  }

  private async markCurrentDone(): Promise<void> {
    const id = this.currentLessonId();
    if (id) await this.data.saveLessonProgress(id, 100, 0);
  }

  readonly done = computed(() => this.program().filter((m) => m.percent >= 100).length);
  readonly videos = computed(() =>
    this.program().reduce((n, m) => n + m.courses.reduce((v, c) => v + c.videos, 0), 0),
  );
}

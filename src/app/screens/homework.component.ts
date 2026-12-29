import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachFlowService } from '../services/coach-flow.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import * as flow from '../core/coachClient';

/**
 * Homework (PRD 3B: "Homework with feedback — client submits text, file or
 * voice note; coach or AI replies").
 *
 * The list is the coach's own `coach_homework` rows for this client, with what
 * they have already sent and whether it has been answered. Opening one shows
 * the whole thread: the coach's brief, the client's turns and the coach's
 * replies, oldest first. A submission carries text, one file or a voice note.
 */
@Component({
  selector: 'app-homework',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent, CoachIconComponent],
  templateUrl: './homework.component.html',
  styleUrl: './homework.component.scss',
})
export class HomeworkComponent {
  readonly coach = inject(CoachService);
  readonly data = inject(CoachDataService);
  readonly flow = inject(CoachFlowService);

  readonly openId = signal<string | null>(null);
  readonly thread = signal<flow.HomeworkEntry[]>([]);
  readonly body = signal('');
  readonly file = signal<File | null>(null);
  readonly recording = signal(false);
  readonly sending = signal(false);
  readonly justSent = signal(false);
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;

  constructor() {
    void this.flow.ensureLoaded().then(() => {
      const first = this.list()[0];
      if (first) void this.open(first.id);
    });
  }

  readonly live = computed(() => this.data.isClient() && this.flow.myHomework().length > 0);

  readonly list = computed(() => {
    const rows = this.flow.myHomework();
    return [...rows].sort((a, b) => {
      const da = a.due_at ? new Date(a.due_at).getTime() : Number.MAX_SAFE_INTEGER;
      const db = b.due_at ? new Date(b.due_at).getTime() : Number.MAX_SAFE_INTEGER;
      return da - db;
    });
  });

  readonly current = computed(() => this.list().find((h) => h.id === this.openId()) ?? this.list()[0] ?? null);

  readonly waiting = computed(() => this.list().filter((h) => h.turns > 0 && !h.replied_at).length);
  readonly toDo = computed(() => this.list().filter((h) => h.turns === 0).length);

  /** What the open piece of homework lets the client send. */
  readonly allowsFile = computed(() => {
    const kind = this.current()?.kind ?? 'any';
    return kind === 'any' || kind === 'file';
  });
  readonly allowsVoice = computed(() => {
    const kind = this.current()?.kind ?? 'any';
    return kind === 'any' || kind === 'voice';
  });

  async open(id: string): Promise<void> {
    this.openId.set(id);
    this.body.set('');
    this.file.set(null);
    this.justSent.set(false);
    this.thread.set(await this.flow.myHomeworkThread(id));
  }

  onBody(value: string): void {
    this.body.set(value);
  }

  onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.file.set(input.files?.[0] ?? null);
  }

  clearFile(): void {
    this.file.set(null);
  }

  /** A voice note, recorded in the browser and uploaded with the submission. */
  async toggleRecording(): Promise<void> {
    if (this.recording()) {
      this.recorder?.stop();
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.flow.status.set('This browser cannot record a voice note. Send it as text or a file.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      this.chunks = [];
      this.startedAt = Date.now();
      rec.ondataavailable = (e) => {
        if (e.data.size) this.chunks.push(e.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        this.recording.set(false);
        const blob = new Blob(this.chunks, { type: this.chunks[0]?.type || 'audio/webm' });
        if (blob.size) this.voice.set({ blob, seconds: Math.round((Date.now() - this.startedAt) / 1000) });
      };
      this.recorder = rec;
      this.recording.set(true);
      rec.start();
    } catch {
      this.flow.status.set('The microphone was not allowed. Send it as text or a file.');
    }
  }

  readonly voice = signal<{ blob: Blob; seconds: number } | null>(null);

  clearVoice(): void {
    this.voice.set(null);
  }

  async send(): Promise<void> {
    const homework = this.current();
    if (!homework || this.sending()) return;
    const text = this.body().trim();
    const file = this.file();
    const voice = this.voice();
    if (!text && !file && !voice) return;
    this.sending.set(true);
    try {
      const ok = await this.flow.submit(homework.id, text, file, voice?.blob ?? null, voice?.seconds ?? null);
      if (ok) {
        this.body.set('');
        this.file.set(null);
        this.voice.set(null);
        this.justSent.set(true);
        this.thread.set(await this.flow.myHomeworkThread(homework.id));
      }
    } finally {
      this.sending.set(false);
    }
  }

  async fileUrl(path: string): Promise<string | null> {
    return flow.homeworkFileUrl(path);
  }

  async openFile(path: string): Promise<void> {
    const url = await this.fileUrl(path);
    if (url && typeof window !== 'undefined') window.open(url, '_blank', 'noopener');
  }

  isCoachTurn(entry: flow.HomeworkEntry): boolean {
    return entry.role === 'feedback';
  }

  when(iso: string): string {
    return this.flow.when(iso);
  }

  due(iso: string | null): string {
    if (!iso) return '';
    const at = new Date(iso);
    if (Number.isNaN(at.getTime())) return '';
    return `Due ${at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
  }

  get draftReady(): boolean {
    return Boolean(this.body().trim() || this.file() || this.voice());
  }
}

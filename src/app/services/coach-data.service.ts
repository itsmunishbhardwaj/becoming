import { Injectable, computed, inject, signal } from '@angular/core';
import { CoachService } from './coach.service';
import { supabase } from '../core/supabase';
import * as api from '../core/coachApi';
import * as flowApi from '../core/coachClient';
import { COACH_CATS, type CoachCat, type Module } from '../core/coach';
import type { Brand } from '../core/brand';
import { normaliseWords } from '../core/words';

export type CoachMode = 'sample' | 'coach' | 'client' | 'plain';

/**
 * The coaching layer against real data.
 *
 * Three modes:
 *  - `coach`  — the signed-in person owns a tenant: their brand, program,
 *               clients, threads and exam come from Supabase.
 *  - `client` — the signed-in person is on a coach's program: the coach's
 *               brand and program, their own progress, thread and scores.
 *  - `plain`  — a real account with no tenant and no coach. It is its own
 *               state: the coaching screens do not apply, and nothing on them
 *               draws the sample.
 *  - `sample` — the demo. Only a guest session (the "see the demo" entry on
 *               the sign-in screen) or a signed-out preview gets here, and the
 *               sample content exists for exactly this.
 *
 * The sample used to be the fallback for anyone without a coach, which meant a
 * real account opened on "Good morning, Maya" and a program its owner had never
 * bought. A real account never draws the sample now.
 */
@Injectable({ providedIn: 'root' })
export class CoachDataService {
  private readonly coach = inject(CoachService);

  readonly mode = signal<CoachMode>('sample');
  readonly ready = signal(false);
  readonly loading = signal(false);
  readonly me = signal<string | null>(null);

  /** The tenant this device owns (coach mode). */
  readonly tenant = signal<api.Tenant | null>(null);
  /** The coach whose program this device is on (client mode). */
  readonly coachTenant = signal<api.Tenant | null>(null);
  readonly membership = signal<api.ClientRow | null>(null);

  readonly clients = signal<api.ClientRow[]>([]);
  readonly program = signal<api.ProgramRow | null>(null);
  readonly modules = signal<api.ModuleRow[]>([]);
  readonly lessons = signal<api.LessonRow[]>([]);
  readonly progress = signal<Record<string, number>>({});
  /** Where each lesson's playhead stopped, so the player resumes there. */
  readonly resume = signal<Record<string, number>>({});
  /** The coach's shared library, and the material they gave the AI. */
  readonly library = signal<api.LibraryRow[]>([]);
  readonly knowledge = signal<api.LibraryRow[]>([]);
  readonly threads = signal<api.ThreadRow[]>([]);
  readonly threadId = signal<string | null>(null);
  readonly messages = signal<api.MessageRow[]>([]);
  readonly exam = signal<api.ExamView | null>(null);
  readonly best = signal<number | null>(null);

  /** A short line the setup studio and the messages screens show. */
  readonly status = signal<string | null>(null);
  readonly busy = signal(false);

  readonly isCoach = computed(() => this.mode() === 'coach');
  readonly isClient = computed(() => this.mode() === 'client');
  /** A real account with no coach on it: the coaching layer does not apply. */
  readonly isPlain = computed(() => this.mode() === 'plain');
  /** The sample is a demo, and only a demo. */
  readonly demo = computed(() => this.mode() === 'sample');
  readonly live = computed(() => this.isCoach() || this.isClient());
  readonly activeTenant = computed(() => this.tenant() ?? this.coachTenant());

  /** The coach's clients, ready for a list with names on it. */
  readonly clientNames = computed(() => {
    const names = new Map<string, string>();
    for (const c of this.clients()) if (c.client_id) names.set(c.client_id, c.name || c.email || 'Client');
    return names;
  });

  /** Program modules in the shape the Learn screen draws. */
  readonly moduleView = computed<Module[]>(() => {
    const modules = this.modules();
    const lessons = this.lessons();
    const progress = this.progress();
    if (!modules.length) return [];
    return modules.map((m, i) => {
      const own = lessons.filter((l) => l.module_id === m.id);
      const percent = own.length
        ? Math.round(own.reduce((n, l) => n + (progress[l.id] ?? 0), 0) / own.length)
        : 0;
      return {
        key: m.id,
        name: m.title,
        blurb: m.blurb,
        weeks: m.unlocks_week ? `Week ${m.unlocks_week}` : '',
        percent,
        cat: COACH_CATS[i % COACH_CATS.length] as CoachCat,
      };
    });
  });

  /** The lessons of the first module that is not finished. */
  readonly currentModuleLessons = computed<api.LessonRow[]>(() => {
    const view = this.moduleView();
    const current = view.find((m) => m.percent < 100) ?? view[0];
    if (!current) return [];
    return this.lessons().filter((l) => l.module_id === current.key);
  });

  async ensureLoaded(force = false): Promise<void> {
    if (this.ready() && !force) return;
    await this.load();
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    try {
      const me = await api.currentUserId();
      this.me.set(me);
      if (!me) {
        this.mode.set('sample');
        return;
      }

      const mine = await api.myTenant();
      if (mine) {
        this.mode.set('coach');
        this.tenant.set(mine);
        this.applyTenant(mine);
        await this.refreshCoachData(mine);
        return;
      }

      const membership = await api.myMembership();
      if (membership) {
        this.mode.set('client');
        this.coachTenant.set(membership.coach);
        this.membership.set(membership.row);
        this.applyTenant(membership.coach);
        await this.refreshClientData(membership.coach.id, me);
        return;
      }

      // A code typed on the sign-in screen before signing in is finished here,
      // once there is a session to finish it with. One attempt, then it is gone.
      const pending = api.takeJoinCode();
      if (pending) {
        const joined = await api.joinByInvite(pending);
        if (joined) {
          this.status.set('You are in. Your coach\'s program is on Learn.');
          await this.load();
          return;
        }
        this.status.set('That invite code did not match a program.');
      }

      // No tenant and no coach. A guest is here to see the demo; a real
      // account is not, so it gets its own screens with honest empty states.
      this.mode.set((await this.guestSession()) ? 'sample' : 'plain');
    } finally {
      this.loading.set(false);
      this.ready.set(true);
    }
  }

  /** True for an anonymous session: the "see the demo" guest sign-in. */
  private async guestSession(): Promise<boolean> {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      return session?.user?.is_anonymous === true;
    } catch {
      return false;
    }
  }

  private async refreshCoachData(tenant: api.Tenant): Promise<void> {
    const program = await api.loadProgram(tenant.id);
    this.program.set(program.program);
    this.modules.set(program.modules);
    this.lessons.set(program.lessons);
    this.library.set(await api.listLibrary(tenant.id, 'library'));
    this.knowledge.set(await api.listLibrary(tenant.id, 'knowledge'));
    // A coach previewing their own course watches it like a client does, so
    // their own progress and playhead come back too.
    await this.loadOwnProgress();
    this.coach.setTestimonials(await flowApi.listTestimonials(tenant.id));
    this.clients.set(await api.listClients(tenant.id));
    this.threads.set(await api.listThreads(tenant.id));
    this.exam.set(await api.loadExam(tenant.id));
    // A program seeded before there were per-module quizzes still has none, so
    // the client's Learn screen has no quiz to link. This writes the paper the
    // seed would have written, once: a module that has a quiz is left alone.
    await api.ensureModuleQuizzes(tenant.id);
  }

  private async refreshClientData(coachId: string, me: string): Promise<void> {
    const program = await api.loadProgram(coachId);
    this.program.set(program.program);
    this.modules.set(program.modules);
    this.lessons.set(program.lessons);
    await this.loadOwnProgress();
    this.library.set(await api.clientLibrary(coachId));
    const thread = await api.findThread(coachId, me);
    if (thread) {
      this.threadId.set(thread.id);
      this.messages.set(await api.listMessages(thread.id));
    }
    // The client's paper comes from CoachFlowService, through my_assessments(),
    // which never carries the answer key. Nothing here reads coach_questions.
  }

  private applyTenant(tenant: api.Tenant): void {
    const brand: Brand = tenant.brand;
    if (brand) {
      this.coach.setBrand({
        appName: brand.appName,
        monogram: brand.monogram,
        color: brand.color,
        font: brand.font,
        domain: brand.domain,
        senderName: brand.senderName,
        inviteCode: tenant.invite_code || brand.inviteCode,
        widgets: brand.widgets,
        words: normaliseWords(brand.words),
      });
    }
    if (tenant.name) this.coach.setCoachName(tenant.name);
    this.coach.setCredentials(tenant.credentials ?? []);
    if (tenant.program_name) this.coach.programName.set(tenant.program_name);
  }

  // ── The coach's own tenant ────────────────────────────────────────────────

  /** Save the studio as the coach's tenant, and seed their program once. */
  async saveTenant(): Promise<boolean> {
    this.busy.set(true);
    this.status.set(null);
    try {
      const brand = this.coach.brand();
      const profile = this.coach.profile();
      const tenant = await api.saveTenant({
        name: profile?.name ?? this.coach.coachName(),
        headline: profile?.title ?? '',
        bio: profile?.note ?? '',
        credentials: this.coach.credentials(),
        focus: profile?.focus ?? [],
        bookingUrl: profile?.bookingUrl ?? '',
        email: profile?.email ?? '',
        phone: profile?.phone ?? '',
        brand,
        programName: this.coach.programName(),
      });
      if (!tenant) {
        this.status.set('Could not save. Sign in with an account and try again.');
        return false;
      }
      this.mode.set('coach');
      this.tenant.set(tenant);
      this.applyTenant(tenant);
      await this.refreshCoachData(tenant);
      this.status.set('Saved to your coach account. Your program and exam are live data now.');
      return true;
    } finally {
      this.busy.set(false);
    }
  }

  async addClient(name: string, email: string): Promise<boolean> {
    const tenant = this.tenant();
    if (!tenant) return false;
    const row = await api.addClient(tenant.id, name, email);
    if (!row) return false;
    this.coach.setTestimonials(await flowApi.listTestimonials(tenant.id));
    this.clients.set(await api.listClients(tenant.id));
    return true;
  }

  // ── Messaging ─────────────────────────────────────────────────────────────

  /** Coach side: open (or start) the thread with one client. */
  async openThreadWith(clientId: string): Promise<void> {
    const tenant = this.tenant();
    if (!tenant) return;
    const thread = await api.openThread(tenant.id, clientId);
    if (!thread) {
      this.status.set('Could not open that conversation.');
      return;
    }
    this.threadId.set(thread.id);
    this.messages.set(await api.listMessages(thread.id));
    await api.markThreadRead(thread.id);
  }

  /** Coach side: send to the open thread. */
  async sendToOpenThread(body: string): Promise<boolean> {
    const threadId = this.threadId();
    if (!threadId) return false;
    const sent = await api.sendMessage(threadId, body);
    if (!sent) {
      this.status.set('Message did not send.');
      return false;
    }
    this.messages.update((list) => [...list, sent]);
    return true;
  }

  /** Client side: the thread with their coach, created on first reply. */
  async sendToCoach(body: string): Promise<boolean> {
    const coach = this.coachTenant();
    const me = this.me();
    if (!coach || !me) return false;
    const threadId = this.threadId() ?? (await api.openThread(coach.id, me))?.id ?? null;
    if (!threadId) {
      this.status.set('Message did not send.');
      return false;
    }
    this.threadId.set(threadId);
    const sent = await api.sendMessage(threadId, body);
    if (!sent) {
      this.status.set('Message did not send.');
      return false;
    }
    this.messages.update((list) => [...list, sent]);
    return true;
  }

  /** Client side: pull the thread again (after a reload or a coach reply). */
  async reloadMessages(): Promise<void> {
    const threadId = this.threadId();
    if (!threadId) return;
    this.messages.set(await api.listMessages(threadId));
  }

  // ── Progress and scores ───────────────────────────────────────────────────

  async markLessonDone(lessonId: string): Promise<boolean> {
    const me = this.me();
    if (!me) return false;
    const ok = await api.setLessonProgress(lessonId, me, 100);
    if (ok) this.progress.update((p) => ({ ...p, [lessonId]: 100 }));
    return ok;
  }

  async recordAttempt(
    score: number,
    maxScore: number,
    passed: boolean,
    answers: (number | null)[],
    weakTopics: string[],
  ): Promise<boolean> {
    const exam = this.exam();
    if (!exam) return false;
    const ok = await api.saveAttempt(exam.id, score, maxScore, passed, answers, weakTopics);
    if (ok) this.best.set(await api.bestScore(exam.id));
    return ok;
  }

  // ── Joining a coach ───────────────────────────────────────────────────────

  // ── The content hub: modules, lessons, files, the library ────────────────

  /** The tenant whose content this device is editing. */
  private contentTenantId(): string | null {
    return this.tenant()?.id ?? this.coachTenant()?.id ?? null;
  }

  /** This device's own progress, whether the person is a coach or a client. */
  private async loadOwnProgress(): Promise<void> {
    const me = this.me();
    if (!me) return;
    const detail = await api.myProgressDetail(me);
    const percents: Record<string, number> = {};
    const positions: Record<string, number> = {};
    for (const [id, row] of Object.entries(detail)) {
      percents[id] = row.percent;
      positions[id] = row.position;
    }
    this.progress.set(percents);
    this.resume.set(positions);
  }

  /** Read the program, lessons and library again after a change. */
  async reloadContent(): Promise<void> {
    const id = this.contentTenantId();
    if (!id) return;
    const program = await api.loadProgram(id);
    this.program.set(program.program);
    this.modules.set(program.modules);
    this.lessons.set(program.lessons);
    this.library.set(await api.listLibrary(id, 'library'));
    this.knowledge.set(await api.listLibrary(id, 'knowledge'));
  }

  private needProgram(): api.ProgramRow | null {
    const program = this.program();
    if (!program) {
      this.status.set('Save your setup first, then the program can hold lessons.');
      return null;
    }
    return program;
  }

  async addModule(title: string): Promise<boolean> {
    const program = this.needProgram();
    if (!program) return false;
    const row = await api.createModule(program.id, title, this.modules().length);
    if (!row) {
      this.status.set('That module did not save.');
      return false;
    }
    await this.reloadContent();
    return true;
  }

  async renameModule(id: string, title: string): Promise<boolean> {
    const ok = await api.updateModule(id, { title: title.trim() || 'Module' });
    if (ok) await this.reloadContent();
    return ok;
  }

  async removeModule(id: string): Promise<boolean> {
    const lessons = this.lessons().filter((l) => l.module_id === id);
    for (const lesson of lessons) if (lesson.storage_path) await api.deleteContent(lesson.storage_path);
    const ok = await api.deleteModule(id);
    if (ok) await this.reloadContent();
    return ok;
  }

  async moveModule(id: string, direction: -1 | 1): Promise<boolean> {
    const rows = this.modules();
    const index = rows.findIndex((m) => m.id === id);
    const swap = index + direction;
    if (index < 0 || swap < 0 || swap >= rows.length) return false;
    const order = rows.map((m, i) => ({ id: m.id, position: i }));
    [order[index], order[swap]] = [order[swap], order[index]];
    const ok = await api.reorderModules(order.map((row, i) => ({ id: row.id, position: i })));
    if (ok) await this.reloadContent();
    return ok;
  }

  async addLesson(moduleId: string, title: string): Promise<api.LessonRow | null> {
    const count = this.lessons().filter((l) => l.module_id === moduleId).length;
    const row = await api.createLesson({ module_id: moduleId, title, position: count });
    if (!row) {
      this.status.set('That lesson did not save.');
      return null;
    }
    await this.reloadContent();
    return row;
  }

  async saveLesson(id: string, patch: api.LessonPatch): Promise<boolean> {
    const ok = await api.updateLesson(id, patch);
    if (ok) await this.reloadContent();
    else this.status.set('That lesson did not save.');
    return ok;
  }

  async removeLesson(id: string): Promise<boolean> {
    const lesson = this.lessons().find((l) => l.id === id);
    if (lesson?.storage_path) await api.deleteContent(lesson.storage_path);
    const ok = await api.deleteLesson(id);
    if (ok) await this.reloadContent();
    return ok;
  }

  async moveLesson(id: string, direction: -1 | 1): Promise<boolean> {
    const lesson = this.lessons().find((l) => l.id === id);
    if (!lesson) return false;
    const siblings = this.lessons()
      .filter((l) => l.module_id === lesson.module_id)
      .sort((a, b) => a.position - b.position);
    const index = siblings.findIndex((l) => l.id === id);
    const swap = index + direction;
    if (index < 0 || swap < 0 || swap >= siblings.length) return false;
    const order = siblings.map((l, i) => ({ id: l.id, position: i }));
    [order[index], order[swap]] = [order[swap], order[index]];
    const ok = await api.reorderLessons(order.map((row, i) => ({ id: row.id, position: i })));
    if (ok) await this.reloadContent();
    return ok;
  }

  /** Put a lesson's video, audio or worksheet in the bucket and record it. */
  async attachLessonFile(
    lessonId: string,
    file: File,
    onProgress?: (percent: number) => void,
  ): Promise<boolean> {
    const coachId = this.tenant()?.id;
    if (!coachId) {
      this.status.set('Sign in as a coach to upload files.');
      return false;
    }
    const path = api.lessonContentPath(coachId, lessonId, file.name);
    const uploaded = await api.uploadContent(path, file, onProgress);
    if (!uploaded) {
      this.status.set('That file did not upload.');
      return false;
    }
    const ok = await api.updateLesson(lessonId, {
      storage_path: uploaded.path,
      file_name: uploaded.fileName,
      mime_type: uploaded.mimeType,
      size_bytes: uploaded.size,
      video_url: null,
    });
    if (ok) await this.reloadContent();
    return ok;
  }

  async clearLessonFile(lessonId: string): Promise<boolean> {
    const lesson = this.lessons().find((l) => l.id === lessonId);
    if (lesson?.storage_path) await api.deleteContent(lesson.storage_path);
    const ok = await api.updateLesson(lessonId, {
      storage_path: null,
      file_name: '',
      mime_type: '',
      size_bytes: 0,
    });
    if (ok) await this.reloadContent();
    return ok;
  }

  /** A link to a private file, valid for an hour. */
  async signedUrl(path: string): Promise<string | null> {
    return api.signedContentUrl(path);
  }

  // ── The library ──────────────────────────────────────────────────────────

  async addLibraryLink(title: string, url: string): Promise<boolean> {
    const coachId = this.tenant()?.id;
    if (!coachId) {
      this.status.set('Sign in as a coach to add library items.');
      return false;
    }
    const row = await api.addLibraryItem({
      coach_id: coachId,
      title,
      kind: 'link',
      area: 'library',
      link_url: url,
      position: this.library().length,
    });
    if (!row) {
      this.status.set('That link did not save.');
      return false;
    }
    await this.reloadContent();
    return true;
  }

  async addLibraryFile(
    title: string,
    file: File,
    onProgress?: (percent: number) => void,
  ): Promise<boolean> {
    const coachId = this.tenant()?.id;
    if (!coachId) {
      this.status.set('Sign in as a coach to upload files.');
      return false;
    }
    const id = api.newId();
    const path = api.libraryContentPath(coachId, id, file.name);
    const uploaded = await api.uploadContent(path, file, onProgress);
    if (!uploaded) {
      this.status.set('That file did not upload.');
      return false;
    }
    const row = await api.addLibraryItem({
      coach_id: coachId,
      title: title.trim() || file.name,
      kind: api.kindForFile(file),
      area: 'library',
      storage_path: uploaded.path,
      file_name: uploaded.fileName,
      mime_type: uploaded.mimeType,
      size_bytes: uploaded.size,
      position: this.library().length,
    });
    if (!row) {
      this.status.set('The file uploaded but the library row did not save.');
      return false;
    }
    await this.reloadContent();
    return true;
  }

  async removeLibraryItem(row: api.LibraryRow): Promise<boolean> {
    if (row.storage_path) await api.deleteContent(row.storage_path);
    const ok = await api.deleteLibraryItem(row.id);
    if (ok) await this.reloadContent();
    return ok;
  }

  // ── The material the AI teaches from (coach-only) ────────────────────────

  async addKnowledgeFile(
    file: File,
    onProgress?: (percent: number) => void,
  ): Promise<boolean> {
    const coachId = this.tenant()?.id;
    if (!coachId) {
      this.status.set('Sign in as a coach to upload material.');
      return false;
    }
    const path = api.knowledgeContentPath(coachId, file.name);
    const uploaded = await api.uploadContent(path, file, onProgress);
    if (!uploaded) {
      this.status.set('That file did not upload.');
      return false;
    }
    const row = await api.addLibraryItem({
      coach_id: coachId,
      title: file.name,
      kind: api.kindForFile(file),
      area: 'knowledge',
      storage_path: uploaded.path,
      file_name: uploaded.fileName,
      mime_type: uploaded.mimeType,
      size_bytes: uploaded.size,
      position: this.knowledge().length,
    });
    if (!row) {
      this.status.set('The file uploaded but the material row did not save.');
      return false;
    }
    await this.reloadContent();
    return true;
  }

  async removeKnowledge(row: api.LibraryRow): Promise<boolean> {
    if (row.storage_path) await api.deleteContent(row.storage_path);
    const ok = await api.deleteLibraryItem(row.id);
    if (ok) await this.reloadContent();
    return ok;
  }

  // ── Watching a lesson ────────────────────────────────────────────────────

  /** Save how far a client got, so the player can pick up from there. */
  async saveLessonProgress(lessonId: string, percent: number, positionSec: number): Promise<boolean> {
    const me = this.me();
    if (!me) return false;
    const clamped = Math.min(100, Math.max(0, Math.round(percent)));
    const ok = await api.setLessonProgress(lessonId, me, clamped, positionSec);
    if (ok) {
      this.progress.update((p) => ({ ...p, [lessonId]: clamped }));
      this.resume.update((r) => ({ ...r, [lessonId]: Math.max(0, Math.floor(positionSec)) }));
    }
    return ok;
  }

  async joinCoach(code: string): Promise<boolean> {
    const tenantId = await api.joinByInvite(code);
    if (!tenantId) {
      this.status.set('That invite code did not match a program.');
      return false;
    }
    await this.ensureLoaded(true);
    this.status.set(`You are in ${this.coachTenant()?.name ?? 'your coach'}'s program.`);
    return true;
  }
}

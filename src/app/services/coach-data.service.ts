import { Injectable, computed, inject, signal } from '@angular/core';
import { CoachService } from './coach.service';
import * as api from '../core/coachApi';
import { COACH_CATS, type CoachCat, type Module } from '../core/coach';
import type { Brand } from '../core/brand';

export type CoachMode = 'sample' | 'coach' | 'client';

/**
 * The coaching layer against real data.
 *
 * Three modes:
 *  - `coach`  — the signed-in person owns a tenant: their brand, program,
 *               clients, threads and exam come from Supabase.
 *  - `client` — the signed-in person is on a coach's program: the coach's
 *               brand and program, their own progress, thread and scores.
 *  - `sample` — no tenant and no coach (a guest, or someone who has not set
 *               one up yet). Every screen keeps drawing its sample state.
 *
 * Nothing here throws at a screen: a failed read leaves the sample state in
 * place, so the preview works with or without a session.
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
  readonly modules = signal<api.ModuleRow[]>([]);
  readonly lessons = signal<api.LessonRow[]>([]);
  readonly progress = signal<Record<string, number>>({});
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
  readonly live = computed(() => this.mode() !== 'sample');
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

      this.mode.set('sample');
    } finally {
      this.loading.set(false);
      this.ready.set(true);
    }
  }

  private async refreshCoachData(tenant: api.Tenant): Promise<void> {
    const program = await api.loadProgram(tenant.id);
    this.modules.set(program.modules);
    this.lessons.set(program.lessons);
    this.clients.set(await api.listClients(tenant.id));
    this.threads.set(await api.listThreads(tenant.id));
    this.exam.set(await api.loadExam(tenant.id));
  }

  private async refreshClientData(coachId: string, me: string): Promise<void> {
    const program = await api.loadProgram(coachId);
    this.modules.set(program.modules);
    this.lessons.set(program.lessons);
    this.progress.set(await api.myProgress(me));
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
        inviteCode: brand.inviteCode,
        widgets: brand.widgets,
      });
    }
    if (tenant.name) this.coach.setCoachName(tenant.name);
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
        credentials: [],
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

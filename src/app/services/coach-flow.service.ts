import { Injectable, computed, inject, signal } from '@angular/core';
import { CoachService } from './coach.service';
import { CoachDataService } from './coach-data.service';
import * as flow from '../core/coachClient';
import { lessonUnlock, moduleOpensAt, moduleUnlocked, opensLabel, programUnlock, type UnlockState } from '../core/drip';
import { markPaper, type Marked } from '../core/scoring';
import { coachKpis, dayKey, questionFor, statsFor, type CoachKpis, type CheckinStats } from '../core/checkin';

/**
 * The client-side half of the coaching layer, against real rows.
 *
 * Homework with feedback, drip unlocks, quizzes and the exam, the coach's home
 * pulse and one client's page, invitations, and a message to a group. It reads
 * through `coachClient.ts`, which owns the tables in migrations 036–041, and it
 * never throws at a screen: a failed read leaves an empty list, so the sample
 * screens around it keep drawing.
 */
@Injectable({ providedIn: 'root' })
export class CoachFlowService {
  private readonly data = inject(CoachDataService);
  readonly coach = inject(CoachService);

  readonly status = signal<string | null>(null);
  readonly busy = signal(false);

  // ── The coach's side ─────────────────────────────────────────────────────
  readonly pulse = signal<flow.PulseRow[]>([]);
  readonly homework = signal<flow.HomeworkRow[]>([]);
  readonly invites = signal<flow.InviteRow[]>([]);
  readonly unread = signal(0);
  readonly results = signal<flow.CoachResultRow[]>([]);

  // ── The client's side ────────────────────────────────────────────────────
  readonly myHomework = signal<flow.MyHomework[]>([]);
  readonly assessments = signal<flow.AssessmentRow[]>([]);
  readonly unlock = signal<Record<string, UnlockState>>({});
  readonly joinedAt = signal<Date | null>(null);

  // ── The daily check-in (migration 047) ───────────────────────────────────
  /** The coach's own questions, in their order. */
  readonly prompts = signal<flow.PromptRow[]>([]);
  /** The days this client has answered. */
  readonly myDates = signal<string[]>([]);
  /** Today's answer, once it is given. */
  readonly todayCheckin = signal<flow.CheckinRow | null>(null);
  /** Every client's answered days, as the coach. */
  readonly checkinPeople = signal<flow.CheckinPersonRow[]>([]);

  readonly tenantId = computed(() => this.data.activeTenant()?.id ?? null);
  readonly isCoach = computed(() => this.data.isCoach());
  readonly isClient = computed(() => this.data.isClient());

  /** The question the coach's app asks this client today. */
  readonly question = computed(() =>
    questionFor(this.prompts().map((p) => p.text), dayKey(new Date())),
  );

  /** This client's streak and rate, from the days they answered. */
  readonly myStats = computed<CheckinStats>(() =>
    statsFor(this.myDates(), dayKey(new Date()), this.joinedDay()),
  );

  /** The day this client joined, as a key the check-in maths understands. */
  joinedDay(): string {
    return dayKey(this.joinedAt() ?? new Date());
  }

  /**
   * Save today's answer and keep the local streak in step with it.
   *
   * The row is written by `coach_save_checkin`, which takes the coach from the
   * client's own membership, so a client can never write into another tenant.
   */
  async saveCheckin(answer: string, question: string, mood: number | null = null): Promise<boolean> {
    const clean = answer.trim();
    if (!clean) return false;
    const row = await flow.saveCheckin(question, clean, mood);
    if (!row) return false;
    const today = dayKey(new Date());
    this.todayCheckin.set(row);
    this.myDates.update((dates) => (dates.includes(today) ? dates : [today, ...dates]));
    return true;
  }

  /** The coach writes a question of their own. */
  async addPrompt(text: string): Promise<boolean> {
    const id = this.tenantId();
    if (!id) return false;
    const row = await flow.addPrompt(id, text);
    if (!row) return false;
    this.prompts.update((list) => [...list, row]);
    return true;
  }

  /** Take one out of the rotation, keeping the answers it already collected. */
  async removePrompt(id: string): Promise<boolean> {
    const ok = await flow.removePrompt(id);
    if (ok) this.prompts.update((list) => list.filter((p) => p.id !== id));
    return ok;
  }

  /** The coach's numbers, from the same rows the client pages use. */
  readonly kpis = computed<CoachKpis>(() =>
    coachKpis(
      this.checkinPeople().map((p) => ({
        client_id: p.client_id,
        name: p.name,
        joined: p.joined,
        dates: p.dates ?? [],
      })),
      dayKey(new Date()),
    ),
  );

  /** The client's quizzes, in program order. */
  readonly quizzes = computed(() => this.assessments().filter((a) => a.kind === 'quiz'));
  /** The timed mock exam, if the coach has one. */
  readonly exam = computed(() => this.assessments().find((a) => a.kind === 'exam') ?? null);

  /** A quiz set at the end of this module, if there is one. */
  quizForModule(moduleId: string): flow.AssessmentRow | null {
    return this.quizzes().find((a) => a.module_id === moduleId) ?? null;
  }

  // ── Loading ──────────────────────────────────────────────────────────────

  async ensureLoaded(force = false): Promise<void> {
    await this.data.ensureLoaded(force);
    if (this.isCoach()) await this.loadCoach();
    if (this.isClient()) await this.loadClient();
  }

  async loadCoach(): Promise<void> {
    const id = this.tenantId();
    if (!id) return;
    this.busy.set(true);
    try {
      const [pulse, homework, invites, unread, results, checkinPeople, prompts] = await Promise.all([
        flow.coachPulse(id),
        flow.listHomework(id),
        flow.invitesFor(id),
        flow.coachUnread(),
        flow.coachResults(id),
        flow.coachCheckinDays(id),
        flow.listPrompts(id),
      ]);
      this.pulse.set(pulse);
      this.homework.set(homework);
      this.invites.set(invites);
      this.unread.set(unread);
      this.results.set(results);
      this.checkinPeople.set(checkinPeople);
      this.prompts.set(prompts);
    } finally {
      this.busy.set(false);
    }
  }

  async loadClient(): Promise<void> {
    const coachId = this.tenantId();
    if (!coachId) return;
    this.busy.set(true);
    try {
      const [homework, assessments, joined, serverState, prompts, dates, today] = await Promise.all([
        flow.myHomework(),
        flow.myAssessments(),
        flow.myJoinedAt(),
        flow.programState(coachId),
        flow.promptsForClient(coachId),
        flow.myCheckinDays(),
        flow.myCheckin(),
      ]);
      this.myHomework.set(homework);
      this.assessments.set(assessments);
      this.joinedAt.set(joined);
      this.prompts.set(prompts);
      this.myDates.set(dates);
      this.todayCheckin.set(today);
      // The server's verdict is authoritative; the local calculation fills in
      // any lesson the function did not return.
      const local = programUnlock(
        this.data.lessons().map((l) => ({
          id: l.id,
          module_id: l.module_id,
          unlocks_day: (l as { unlocks_day?: number | null }).unlocks_day ?? null,
          unlocks_after_lesson: (l as { unlocks_after_lesson?: string | null }).unlocks_after_lesson ?? null,
        })),
        this.data.modules().map((m) => ({ id: m.id, unlocks_week: m.unlocks_week })),
        { joinedAt: joined, progress: this.data.progress(), isCoach: false },
      );
      this.unlock.set({ ...local, ...serverState });
    } finally {
      this.busy.set(false);
    }
  }

  /** Is this lesson open? Coaches always see their own program open. */
  lessonOpen(lessonId: string): boolean {
    if (this.isCoach()) return true;
    return this.unlock()[lessonId]?.unlocked ?? true;
  }

  /** Why a lesson is closed, in words a client can act on. */
  lockedLine(lessonId: string): string {
    const st = this.unlock()[lessonId];
    if (!st || st.unlocked) return '';
    const opens = { at: st.unlocksAt, afterLessonId: st.afterLessonId, days: st.daysToWait };
    const after = st.afterLessonId
      ? this.data.lessons().find((l) => l.id === st.afterLessonId)?.title ?? null
      : null;
    return opensLabel(opens, after);
  }

  /**
   * A module's state for the map: open, locked, and when it opens.
   *
   * With no answer for any of its lessons — the state has not arrived, or the
   * read failed — the module draws open. A screen must not invent a lock: the
   * database refuses progress on a lesson that is really shut, and a client who
   * has just joined has to be able to start.
   */
  moduleState(moduleId: string): { open: boolean; line: string; days: number | null } {
    if (this.isCoach()) return { open: true, line: '', days: null };
    const states = this.unlock();
    const lessons = this.data.lessons().map((l) => ({
      id: l.id,
      module_id: l.module_id,
      unlocks_day: (l as { unlocks_day?: number | null }).unlocks_day ?? null,
      unlocks_after_lesson: (l as { unlocks_after_lesson?: string | null }).unlocks_after_lesson ?? null,
    }));
    const own = lessons.filter((l) => l.module_id === moduleId);
    const answered = own.some((l) => Boolean(states[l.id]));
    if (!own.length || !answered) return { open: true, line: '', days: null };
    const open = moduleUnlocked(moduleId, states, lessons);
    if (open) return { open, line: '', days: null };
    const opens = moduleOpensAt(moduleId, states, lessons);
    const after = opens.afterLessonId
      ? this.data.lessons().find((l) => l.id === opens.afterLessonId)?.title ?? null
      : null;
    return { open, line: opensLabel(opens, after), days: opens.days };
  }

  /** The word on a module in the map: Done, Now, Open now, or Locked. */
  moduleLabel(moduleId: string, percent: number): string {
    if (percent >= 100) return 'Done';
    const st = this.moduleState(moduleId);
    if (!st.open) return 'Locked';
    return percent > 0 ? 'Now' : 'Open now';
  }

  // ── Homework ─────────────────────────────────────────────────────────────

  async loadHomeworkThread(homeworkId: string, clientId: string): Promise<flow.HomeworkEntry[]> {
    return flow.homeworkThread(homeworkId, clientId);
  }

  /** The client's own thread on one piece of homework. */
  async myHomeworkThread(homeworkId: string): Promise<flow.HomeworkEntry[]> {
    return flow.myHomeworkThread(homeworkId);
  }

  /** A client sends their work back, with a file or a voice note if they like. */
  async submit(
    homeworkId: string,
    body: string,
    file?: File | null,
    voice?: Blob | null,
    voiceSeconds: number | null = null,
  ): Promise<boolean> {
    const coachId = this.tenantId();
    const me = this.data.me();
    if (!coachId || !me) return false;
    this.busy.set(true);
    this.status.set(null);
    try {
      let uploaded: { path: string; name: string; type: string; bytes: number } | null = null;
      if (file) {
        uploaded = await flow.uploadHomeworkFile(coachId, me, file, file.name);
        if (!uploaded) {
          this.status.set('The file did not upload. Try a smaller one, or send it as text.');
          return false;
        }
      }
      let voicePath: string | null = null;
      if (voice) {
        const up = await flow.uploadHomeworkFile(coachId, me, voice, `voice-${Date.now()}.webm`);
        if (!up) {
          this.status.set('The voice note did not upload.');
          return false;
        }
        voicePath = up.path;
      }
      const entry = await flow.submitHomework({
        homeworkId,
        clientId: me,
        body,
        file: uploaded,
        voice: voicePath ? { path: voicePath, seconds: voiceSeconds } : null,
      });
      if (!entry) {
        this.status.set('That did not send. Try again in a moment.');
        return false;
      }
      this.myHomework.set(await flow.myHomework());
      return true;
    } finally {
      this.busy.set(false);
    }
  }

  /** The coach answers a submission. */
  async feedback(homeworkId: string, clientId: string, body: string): Promise<boolean> {
    this.busy.set(true);
    try {
      const entry = await flow.replyHomework(homeworkId, clientId, body);
      if (!entry) {
        this.status.set('The reply did not send.');
        return false;
      }
      const id = this.tenantId();
      if (id) this.pulse.set(await flow.coachPulse(id));
      return true;
    } finally {
      this.busy.set(false);
    }
  }

  async setHomework(input: {
    title: string;
    brief: string;
    kind: flow.HomeworkKind;
    moduleId: string | null;
    dueAt: string | null;
  }): Promise<boolean> {
    const id = this.tenantId();
    if (!id) return false;
    const row = await flow.setHomework(id, input);
    if (!row) {
      this.status.set('The homework did not save.');
      return false;
    }
    this.homework.set(await flow.listHomework(id));
    return true;
  }

  async removeHomework(id: string): Promise<void> {
    await flow.deleteHomework(id);
    const tenant = this.tenantId();
    if (tenant) this.homework.set(await flow.listHomework(tenant));
  }

  // ── Quizzes and the exam ─────────────────────────────────────────────────

  /** Mark the paper on screen while the client is still on it. */
  mark(assessment: flow.AssessmentRow, answers: (number | null)[]): Marked {
    return markPaper(
      assessment.questions.map((q) => ({
        position: q.position,
        prompt: q.prompt,
        options: q.options,
        correct: -1,
        topic: q.topic,
      })),
      answers,
      assessment.pass_mark,
    );
  }

  /** Send it: the database marks it and keeps the score. */
  async submitPaper(assessmentId: string, answers: (number | null)[]): Promise<flow.SubmittedAttempt | null> {
    this.busy.set(true);
    try {
      const paper = this.assessments().find((a) => a.id === assessmentId) ?? null;
      const positions = paper?.questions.map((q) => q.position) ?? null;
      const out = await flow.submitAttempt(assessmentId, answers, positions);
      if (!out) {
        this.status.set('The score did not save. Check your connection and send again.');
        return null;
      }
      this.assessments.set(await flow.myAssessments());
      return out;
    } finally {
      this.busy.set(false);
    }
  }

  async review(attemptId: string): Promise<flow.AttemptReview | null> {
    return flow.attemptReview(attemptId);
  }

  // ── The coach's people ───────────────────────────────────────────────────

  async clientPage(clientId: string): Promise<flow.ClientPage | null> {
    const id = this.tenantId();
    if (!id) return null;
    return flow.coachClientPage(id, clientId);
  }

  /** Who needs the coach first: unread, then unmarked homework, then quiet. */
  readonly needsYou = computed(() =>
    [...this.pulse()]
      .filter((p) => p.client_id)
      .sort((a, b) => this.weight(b) - this.weight(a)),
  );

  private weight(p: flow.PulseRow): number {
    return p.unread_from_client * 10 + p.awaiting_feedback * 6 + Math.min(p.quiet_days, 30);
  }

  // ── Invitations ──────────────────────────────────────────────────────────

  async invite(name: string, email: string, goal = ''): Promise<flow.NewInvite | null> {
    const out = await flow.newInvite(name, email, goal);
    if (!out) {
      this.status.set('That invitation did not save.');
      return null;
    }
    const id = this.tenantId();
    if (id) this.invites.set(await flow.invitesFor(id));
    return out;
  }

  link(token: string): string {
    return flow.inviteUrl(token);
  }

  async preview(token: string): Promise<flow.InvitePreview | null> {
    return flow.invitePreview(token);
  }

  async join(token: string): Promise<boolean> {
    const coachId = await flow.acceptInvite(token);
    if (!coachId) {
      this.status.set('That invitation has expired, or has already been used.');
      return false;
    }
    await this.data.ensureLoaded(true);
    await this.loadClient();
    this.status.set(`You are in ${this.data.coachTenant()?.name ?? 'your coach'}'s program.`);
    return true;
  }

  // ── Messages to a group ──────────────────────────────────────────────────

  async broadcast(body: string, audience: flow.Audience, ref: string | null = null): Promise<number> {
    const out = await flow.sendBroadcast(body, audience, ref);
    if (!out) {
      this.status.set('That message did not send.');
      return 0;
    }
    const id = this.tenantId();
    if (id) {
      this.pulse.set(await flow.coachPulse(id));
      this.unread.set(await flow.coachUnread());
    }
    return out.sent;
  }

  async reach(audience: flow.Audience, ref: string | null = null): Promise<number> {
    return flow.audienceSize(audience, ref);
  }

  // ── Small helpers the screens share ──────────────────────────────────────

  initial(name: string): string {
    return (name || '?').trim().charAt(0).toUpperCase();
  }

  when(iso: string | null): string {
    if (!iso) return '';
    const at = new Date(iso);
    if (Number.isNaN(at.getTime())) return '';
    const now = new Date();
    if (at.toDateString() === now.toDateString()) {
      return at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    }
    return at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }

  quietLine(days: number): string {
    if (days <= 0) return 'Active today';
    if (days === 1) return 'Last seen yesterday';
    return `Quiet ${days} days`;
  }

  /** A lesson's title, for the milestone line. */
  lessonTitle(id: string | null): string {
    if (!id) return '';
    return this.data.lessons().find((l) => l.id === id)?.title ?? '';
  }

  /** Is this lesson open, by the server's own answer? */
  serverUnlock(lessonId: string): UnlockState | null {
    return this.unlock()[lessonId] ?? null;
  }

  /** Recompute one lesson locally, for a screen that has no server answer. */
  localUnlock(lessonId: string): UnlockState | null {
    const lesson = this.data.lessons().find((l) => l.id === lessonId);
    if (!lesson) return null;
    const module = this.data.modules().find((m) => m.id === lesson.module_id) ?? null;
    return lessonUnlock(
      {
        id: lesson.id,
        module_id: lesson.module_id,
        unlocks_day: (lesson as { unlocks_day?: number | null }).unlocks_day ?? null,
        unlocks_after_lesson: (lesson as { unlocks_after_lesson?: string | null }).unlocks_after_lesson ?? null,
      },
      module ? { id: module.id, unlocks_week: module.unlocks_week } : null,
      { joinedAt: this.joinedAt(), progress: this.data.progress(), isCoach: this.isCoach() },
    );
  }
}

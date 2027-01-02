import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { AuthService } from '../services/auth.service';
import { CoachFlowService } from '../services/coach-flow.service';
import * as flowApi from '../core/coachClient';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { COACH_NOTES, MORNING, NEXT_SESSION, WIDGETS } from '../core/brand';
import { LESSON, MODULES, SELF, moduleStatus } from '../core/coach';

/**
 * Today — the client's home (PRD 5: "Today (new home)").
 *
 * The coach opens the day with one question and two or three tap-to-reply
 * answers, then the screen carries the day: the next session, today's lesson,
 * the daily levers, where the program is, and a card for every widget the coach
 * switched on.
 *
 * With a coach's program behind it, the lesson is the first one that is open
 * and not finished — so an invitation lands on real work rather than a sample —
 * and the program strip shows which modules are open and which are still to
 * come. Without one, the sample program draws.
 */
@Component({
  selector: 'app-today',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent, CoachIconComponent],
  templateUrl: './today.component.html',
  styleUrl: './today.component.scss',
})
export class TodayComponent {
  readonly coach = inject(CoachService);
  readonly data = inject(CoachDataService);
  private auth = inject(AuthService);
  readonly flow = inject(CoachFlowService);
  readonly self = SELF;

  /**
   * Whose morning it is.
   *
   * A guest who has just joined with a code has no name of their own, and the
   * screen was greeting them as the sample person ("Good morning, Maya"). With
   * a live membership the name comes from the coach's own row, and if that is
   * blank the greeting simply has no name in it.
   */
  readonly greetingName = computed(() => {
    if (this.data.live()) {
      const row = this.data.membership();
      const name = (row?.name || '').trim();
      if (name) return name;
    }
    // A signed-in account is greeted by its own name, never the sample person.
    const user = this.auth.session()?.user;
    const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
    const full = String(meta['full_name'] ?? meta['name'] ?? '').trim();
    if (full) return full.split(' ')[0];
    const email = String(user?.email ?? '').trim();
    if (email) {
      // No profile name: the address, spaced out rather than raw.
      return email
        .split('@')[0]
        .split(/[._-]+/)
        .filter(Boolean)
        .map((w) => w[0].toUpperCase() + w.slice(1))
        .join(' ');
    }
    return this.isDemo() ? this.self.name : '';
  });

  /**
   * Sample content is for the demo, and only for the demo: the guest session the
   * "See the demo" entry opens. A real account never draws it.
   */
  readonly isDemo = computed(() => this.data.ready() && this.data.demo());

  /** A real coach program behind this account: the only case that draws the program cards. */
  readonly hasProgram = computed(() => this.data.isClient() && this.data.modules().length > 0);

  /**
   * A signed-in account with no program behind it — his own account. The coach
   * program, the sample lesson and the Week 6 of 12 strip do not belong here.
   */
  readonly isOwnDay = computed(
    () => this.data.ready() && !this.isDemo() && !!this.data.me() && !this.hasProgram(),
  );
  readonly morning = MORNING;
  readonly sampleSession = NEXT_SESSION;

  /**
   * The next real session (migration 053). Until a coach schedules one, the
   * sample line stands, so the card is never empty.
   */
  readonly nextSession = signal<import('../core/coachClient').SessionRow | null>(null);

  readonly session = computed(() => {
    const s = this.nextSession();
    // No session booked is an honest empty state, not a made-up Thursday — except
    // in the demo, which draws the sample session so the card is part of the day.
    if (!s) return this.isDemo() ? this.sampleSession : null;
    const when = new Date(s.starts_at);
    const days = Math.max(0, Math.ceil((when.getTime() - Date.now()) / 86_400_000));
    return {
      when: when.toLocaleString(undefined, {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      }),
      inDays: days,
      label: days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `${days} days until your session`,
      brief: s.notes || 'Your coach reads a one-page brief before you meet.',
    };
  });

  /** The coach's question for today, or the app's own until they write one. */
  readonly question = computed(() => this.flow.question() || MORNING.text);
  /**
   * Whether that question is the coach's or the app's.
   *
   * The card used to sign every question with the coach's name, so a coach who
   * had written none still appeared to have asked the sample one.
   */
  readonly questionFromCoach = computed(() => !!this.flow.question());
  /**
   * The daily levers are the sample three until there is somewhere to store a
   * real one, so a real client is not shown them. A guest still sees the demo.
   */
  readonly showLevers = computed(() => !this.data.isClient());
  /** Today's answer, once it has been given — it survives a reload now. */
  readonly answered = computed(() => this.flow.todayCheckin());
  /** Days answered in a row, from the stored check-ins. */
  readonly streakDays = computed(() => this.flow.myStats().streak);
  readonly saving = signal(false);
  readonly reply = signal<string | null>(null);
  readonly widgetsOn = computed(() => WIDGETS.filter((w) => this.coach.widgetOn(w.key)));

  constructor() {
    void this.flow.ensureLoaded().then(() => this.loadSession());
  }

  async loadSession(): Promise<void> {
    if (!this.data.isClient()) return;
    this.nextSession.set(await flowApi.myNextSession());
  }

  readonly live = computed(() => this.data.modules().length > 0);

  /** Today's lesson: the first one open and not finished, else the first open one. */
  readonly today = computed(() => {
    const lessons = this.data.lessons();
    const progress = this.data.progress();
    const open = lessons.filter((l) => this.flow.lessonOpen(l.id));
    const next = open.find((l) => (progress[l.id] ?? 0) < 100) ?? open[0] ?? null;
    if (!next) return null;
    const module = this.data.modules().find((m) => m.id === next.module_id);
    return {
      id: next.id,
      title: next.title,
      module: module?.title ?? '',
      percent: progress[next.id] ?? 0,
      kind: next.kind,
      minutes: next.duration_min ?? 5,
    };
  });

  readonly lessonView = computed(() => {
    const mine = this.today();
    if (!mine) return LESSON;
    return {
      module: mine.module,
      title: mine.title,
      meta: `${mine.minutes} minutes with ${this.coach.coachName()}.`,
      progress: mine.percent,
      resumeAt: mine.percent > 0 ? `${mine.percent}% in` : 'the start',
      items: this.data
        .lessons()
        .filter((l) => l.module_id === this.data.modules().find((m) => m.title === mine.module)?.id)
        .map((l) => ({
          title: l.title,
          meta: l.kind,
          watched: (this.data.progress()[l.id] ?? 0) >= 100,
          kind: 'video' as const,
        })),
    };
  });

  readonly lessonHref = computed(() => {
    const mine = this.today();
    return mine ? `/lesson/${mine.id}` : '/lesson';
  });

  /** The program strip: real modules with their lock state. */
  readonly modules = computed(() => {
    const view = this.data.moduleView();
    if (!view.length) {
      return MODULES.map((m) => ({
        key: m.key,
        name: m.name,
        percent: m.percent,
        status: moduleStatus(m),
        open: true,
      }));
    }
    return view.map((m) => {
      const lock = this.flow.moduleState(m.key);
      return {
        key: m.key,
        name: m.name,
        percent: m.percent,
        status: lock.open ? (m.percent >= 100 ? 'Done' : m.percent > 0 ? 'In progress' : 'Open') : lock.line || 'Opens later',
        open: lock.open,
      };
    });
  });

  readonly homework = computed(() => this.flow.myHomework());
  readonly homeworkToSend = computed(() => this.homework().filter((h) => h.turns === 0).length);
  readonly homeworkWaiting = computed(() => this.homework().filter((h) => h.turns > 0 && !h.replied_at).length);

  readonly unread = computed(() => {
    if (this.data.isClient()) {
      const me = this.data.me();
      return this.data.messages().filter((m) => !m.read_at && m.sender_id !== me).length;
    }
    return COACH_NOTES.filter((n) => !n.read).length;
  });

  readonly week = computed(() => {
    const joined = this.flow.joinedAt();
    if (!joined) return this.self.week;
    const days = Math.floor((Date.now() - joined.getTime()) / 86_400_000);
    return Math.max(1, Math.floor(days / 7) + 1);
  });

  readonly date = new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  readonly leversDone = this.coach.commitmentsDone;

  /** A tap on a quick reply is an answer: it is saved, not just shown. */
  pick(chip: string): void {
    this.reply.set(chip);
    void this.save(chip);
  }

  /** A typed answer, saved the same way. */
  async save(text: string): Promise<void> {
    if (!text.trim() || this.saving()) return;
    this.saving.set(true);
    try {
      await this.flow.saveCheckin(text, this.question());
    } finally {
      this.saving.set(false);
    }
  }

  /** The coach's own name, or Carter when there is no human coach yet. */
  get coachName(): string {
    return this.coach.coachName();
  }
}

import { Injectable, computed, signal } from '@angular/core';
import {
  CAL_SOURCES,
  DEFAULT_COACH_NAME,
  COACH,
  COACHING_DAY,
  COACHING_WEEK,
  COMMITMENTS,
  COACH_COLORS,
  MESSAGE_GROUPS,
  MODULES,
  PROGRAM,
  PROGRAM_SWITCHES,
  QUIZ,
  WINS,
  type CalSource,
  type CalSourceKey,
  type CoachingEvent,
  type Commitment,
  type MessageGroup,
  type Module,
  type ProgramModule,
  type Win,
} from '../core/coach';

/**
 * In-memory state for the coaching layer.
 *
 * The coaching screens are a design layer over Becoming: they read sample data
 * and keep their own interaction state (calendar toggles, quiz answer, share
 * switch, coach colour). Nothing is persisted and nothing is written to
 * Supabase until the coach layer gets a schema of its own.
 */
@Injectable({ providedIn: 'root' })
export class CoachService {
  // ── The coach ────────────────────────────────────────────────────────────
  //
  // Who is coaching is a setting, not a constant: a client with a human coach
  // names them once, and every screen reads the name from here. With nothing
  // set, the coach is Carter, the app's own AI coach.
  private static readonly NAME_KEY = 'becoming.coach.name';

  readonly coachName = signal<string>(CoachService.readStoredName() ?? DEFAULT_COACH_NAME);
  readonly hasHumanCoach = signal<boolean>(CoachService.readStoredName() !== null);
  readonly programName = signal(COACH.program);
  readonly coachLabel = computed(() => `Coach ${this.coachName()}`);
  /** "your AI coach" until a human is named, then "your human coach". */
  readonly coachKind = computed(() => (this.hasHumanCoach() ? 'your human coach' : 'your AI coach'));
  readonly color = signal(COACH.color);

  private static readStoredName(): string | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(CoachService.NAME_KEY);
      const name = raw?.trim();
      return name ? name : null;
    } catch {
      return null;
    }
  }

  /** Name the coach. An empty name puts the app back on its own AI coach. */
  setCoachName(name: string): void {
    const clean = name.trim();
    if (!clean) {
      this.clearCoach();
      return;
    }
    this.coachName.set(clean);
    this.hasHumanCoach.set(true);
    this.persist(clean);
  }

  clearCoach(): void {
    this.coachName.set(DEFAULT_COACH_NAME);
    this.hasHumanCoach.set(false);
    this.persist(null);
  }

  private persist(name: string | null): void {
    if (typeof localStorage === 'undefined') return;
    try {
      if (name) localStorage.setItem(CoachService.NAME_KEY, name);
      else localStorage.removeItem(CoachService.NAME_KEY);
    } catch {
      /* storage is optional; the setting still holds for this session */
    }
  }
  readonly colors = COACH_COLORS;
  readonly tone = signal({ ...COACH.tone });
  readonly phrases = signal<string[]>([...COACH.phrases]);
  readonly learned = signal(COACH.learned.map((l) => ({ ...l })));

  readonly brandSoft = computed(() => `color-mix(in srgb, ${this.color()} 9%, #FAFAFA)`);

  setColor(value: string): void {
    this.color.set(value);
  }

  setTone(patch: Partial<{ warm: number; playful: number }>): void {
    this.tone.update((t) => ({ ...t, ...patch }));
  }

  // ── Calendars ────────────────────────────────────────────────────────────
  readonly sources = signal<CalSource[]>(CAL_SOURCES.map((s) => ({ ...s })));

  readonly shownSources = computed(() => this.sources().filter((s) => s.shown));
  readonly connectedSources = computed(() => this.sources().filter((s) => s.connected));

  isShown(key: CalSourceKey): boolean {
    return this.sources().some((s) => s.key === key && s.shown);
  }

  isConnected(key: CalSourceKey): boolean {
    return this.sources().some((s) => s.key === key && s.connected);
  }

  toggleSource(key: CalSourceKey): void {
    this.sources.update((list) =>
      list.map((s) => (s.key === key ? { ...s, shown: !s.shown } : s)),
    );
  }

  toggleConnection(key: CalSourceKey): void {
    this.sources.update((list) =>
      list.map((s) => (s.key === key ? { ...s, connected: !s.connected } : s)),
    );
  }

  /** Coaching items for a day-of-week, filtered by the calendars that are on. */
  eventsForDow(dow: number): CoachingEvent[] {
    const on = new Set(this.shownSources().map((s) => s.key));
    return COACHING_WEEK.filter((e) => e.dow === dow && on.has(e.source));
  }

  /** Tuesday: the day the coaching screens show. */
  readonly todayEvents = computed(() => {
    const on = new Set(this.shownSources().map((s) => s.key));
    return COACHING_DAY.filter((e) => on.has(e.source));
  });

  readonly weekEvents = computed(() => {
    const on = new Set(this.shownSources().map((s) => s.key));
    return COACHING_WEEK.filter((e) => on.has(e.source));
  });

  // ── Program ──────────────────────────────────────────────────────────────
  readonly modules = signal<Module[]>(MODULES.map((m) => ({ ...m })));
  readonly program = signal<ProgramModule[]>(PROGRAM.map((m) => ({ ...m })));
  readonly switches = signal(PROGRAM_SWITCHES.map((s) => ({ ...s })));

  readonly programVideoCount = computed(() =>
    this.program().reduce((sum, m) => sum + m.courses.reduce((n, c) => n + c.videos, 0), 0),
  );
  readonly programCourseCount = computed(() =>
    this.program().reduce((sum, m) => sum + m.courses.length, 0),
  );

  toggleSwitch(key: string): void {
    this.switches.update((list) =>
      list.map((s) => (s.key === key ? { ...s, on: !s.on } : s)),
    );
  }

  // ── Commitments ──────────────────────────────────────────────────────────
  readonly commitments = signal<Commitment[]>(COMMITMENTS.map((c) => ({ ...c })));

  toggleCommitment(id: string): void {
    this.commitments.update((list) =>
      list.map((c) => (c.id === id ? { ...c, done: !c.done } : c)),
    );
  }

  readonly commitmentsDone = computed(() => this.commitments().filter((c) => c.done).length);

  // ── Quiz ─────────────────────────────────────────────────────────────────
  readonly quizQuestion = QUIZ;
  readonly quizAnswer = signal<number | null>(null);
  readonly quizNumber = signal(3);
  readonly quizTotal = signal(5);

  answerQuiz(index: number): void {
    this.quizAnswer.set(index);
  }

  resetQuiz(): void {
    this.quizAnswer.set(null);
  }

  // ── Journal sharing ──────────────────────────────────────────────────────
  readonly sharedWithCoach = signal(false);

  toggleShare(): void {
    this.sharedWithCoach.update((v) => !v);
  }

  // ── Messages ─────────────────────────────────────────────────────────────
  readonly groups = signal<MessageGroup[]>(MESSAGE_GROUPS.map((g) => ({ ...g })));
  readonly activeGroupId = signal(MESSAGE_GROUPS[1].id);
  readonly activeGroup = computed(
    () => this.groups().find((g) => g.id === this.activeGroupId()) ?? this.groups()[0],
  );
  readonly scheduled = signal(false);

  selectGroup(id: string): void {
    this.activeGroupId.set(id);
    this.scheduled.set(false);
  }

  scheduleMessage(): void {
    this.scheduled.set(true);
  }

  // ── Wins ─────────────────────────────────────────────────────────────────
  readonly wins = signal<Win[]>(WINS.map((w) => ({ ...w })));
  readonly cheered = signal<string[]>([]);

  cheer(id: string): void {
    if (this.cheered().includes(id)) return;
    this.cheered.update((ids) => [...ids, id]);
    this.wins.update((list) =>
      list.map((w) => (w.id === id ? { ...w, cheers: w.cheers + 1 } : w)),
    );
  }

  isCheered(id: string): boolean {
    return this.cheered().includes(id);
  }
}

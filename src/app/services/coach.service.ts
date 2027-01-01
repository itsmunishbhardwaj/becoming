import { Injectable, computed, signal } from '@angular/core';
import {
  bookingHref,
  coachInviteUrl,
  coachMetaLine,
  hasContactWay,
  mailtoHref,
  normalizeCoach,
  whatsappHref,
  type HumanCoach,
} from '../core/humanCoach';
import {
  BRAND_COLORS,
  DEFAULT_BRAND,
  WIDGETS,
  type Brand,
  type WidgetKey,
} from '../core/brand';
import { normaliseWords, roundCount, type Words } from '../core/words';
import type { GoalLevel } from '../core/types';
import {
  CAL_SOURCES,
  DEFAULT_COACH_NAME,
  COACH,
  COACHING_DAY,
  COACHING_WEEK,
  COMMITMENTS,
  COACH_COLORS,
  MODULES,
  type CalSource,
  type CalSourceKey,
  type CoachingEvent,
  type Commitment,
  type Module,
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
  // adds them once, and every screen reads the name from here. With nothing
  // set, the coach is Carter, the app's own AI coach.
  //
  // The whole person is kept, not just the name: their title, what they coach
  // on, how to reach them and where to book them (see core/humanCoach.ts). It
  // lives on this device, and it reaches another device inside the coach's own
  // invite link, so the feature works without a schema of its own.
  private static readonly NAME_KEY = 'becoming.coach.name';
  private static readonly PROFILE_KEY = 'becoming.coach.profile';

  /** The human coach, or null when the app's own AI coach is coaching. */
  readonly profile = signal<HumanCoach | null>(CoachService.readStoredProfile());

  readonly coachName = computed(() => this.profile()?.name ?? DEFAULT_COACH_NAME);
  readonly hasHumanCoach = computed(() => this.profile() !== null);
  readonly programName = signal(COACH.program);
  readonly coachLabel = computed(() => `Coach ${this.coachName()}`);
  /** "your AI coach" until a human is added, then "your human coach". */
  readonly coachKind = computed(() => (this.hasHumanCoach() ? 'your human coach' : 'your AI coach'));
  readonly color = signal(COACH.color);

  /** The line under their name on their card. */
  readonly coachMeta = computed(() => coachMetaLine(this.profile()));
  readonly coachFocus = computed(() => this.profile()?.focus ?? []);
  readonly coachNote = computed(() => this.profile()?.note ?? '');
  readonly coachAvailability = computed(() => this.profile()?.availability ?? '');
  readonly hasContactWay = computed(() => hasContactWay(this.profile()));

  readonly bookingHref = computed(() => bookingHref(this.profile()));
  readonly emailHref = computed(() => mailtoHref(this.profile(), 'A question before our next session'));
  readonly whatsappHref = computed(() =>
    whatsappHref(this.profile(), `Hi ${this.profile()?.name ?? ''}, I have a question before our next session.`),
  );

  /** The link the coach hands a client so this coach arrives with their details. */
  readonly inviteLink = computed(() => {
    const coach = this.profile();
    if (!coach || typeof window === 'undefined') return '';
    return coachInviteUrl(window.location.origin, coach);
  });

  /**
   * What Carter is told about the human coach on every chat turn. Short on
   * purpose: the model's input budget is tight, and Carter needs the shape of
   * the relationship more than it needs the coach's phone number.
   */
  readonly aiCoachContext = computed(() => {
    const coach = this.profile();
    if (!coach) return null;
    return {
      name: coach.name,
      title: coach.title,
      focus: coach.focus,
      bookingUrl: coach.bookingUrl,
      email: coach.email,
      program: coach.program ?? this.programName(),
    };
  });

  private static readStoredProfile(): HumanCoach | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(CoachService.PROFILE_KEY);
      if (raw) {
        const parsed = normalizeCoach(JSON.parse(raw) as unknown);
        if (parsed) return parsed;
      }
      // A name saved before the profile existed still means a human coach.
      const legacy = localStorage.getItem(CoachService.NAME_KEY);
      const name = legacy?.trim();
      return name ? normalizeCoach({ name }) : null;
    } catch {
      return null;
    }
  }

  /** Add a human coach, or replace the one already there. */
  setHumanCoach(coach: HumanCoach): boolean {
    const clean = normalizeCoach(coach);
    if (!clean) return false;
    const withDate: HumanCoach = clean.addedAt ? clean : { ...clean, addedAt: new Date().toISOString() };
    this.profile.set(withDate);
    this.persist(withDate);
    return true;
  }

  /** Change one or two fields without losing the rest of the coach. */
  updateHumanCoach(patch: Partial<HumanCoach>): boolean {
    const current = this.profile();
    if (!current) return this.setHumanCoach(patch as HumanCoach);
    return this.setHumanCoach({ ...current, ...patch });
  }

  /** Name the coach. Kept for the screens that only ever set a name. */
  setCoachName(name: string): void {
    const clean = name.trim();
    if (!clean) {
      this.clearCoach();
      return;
    }
    const current = this.profile();
    this.setHumanCoach({ ...(current ?? { name: clean }), name: clean });
  }

  /** Back to Carter, the app's own AI coach. */
  clearCoach(): void {
    this.profile.set(null);
    this.persist(null);
  }

  private persist(coach: HumanCoach | null): void {
    if (typeof localStorage === 'undefined') return;
    try {
      if (coach) {
        localStorage.setItem(CoachService.PROFILE_KEY, JSON.stringify(coach));
        // Kept in step so an older build on this device still knows the name.
        localStorage.setItem(CoachService.NAME_KEY, coach.name);
      } else {
        localStorage.removeItem(CoachService.PROFILE_KEY);
        localStorage.removeItem(CoachService.NAME_KEY);
      }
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

  // ── The coach's brand (white-label) ──────────────────────────────────────
  //
  // A coach's program is white-label: the app name, the icon, the colour, the
  // font, the domain, the sender name, the invite code and the widget menu all
  // belong to them. Like the coach's own details, this lives on the device
  // until the tenant schema exists; nothing here is written to Supabase.
  private static readonly BRAND_KEY = 'becoming.coach.brand';

  readonly brand = signal<Brand>(CoachService.readStoredBrand());

  /**
   * What the coach claims about themselves: credentials on their page, and what
   * their clients say. Both are the coach's own rows (the tenant's credentials
   * column and coach_testimonials), empty until they fill them in, so a new
   * coach's page does not arrive with invented qualifications and quotes.
   */
  readonly credentials = signal<string[]>([]);
  readonly testimonials = signal<{ id: string; quote: string; who: string; position: number }[]>([]);

  setCredentials(list: string[]): void {
    this.credentials.set(list.map((c) => c.trim()).filter(Boolean).slice(0, 8));
  }

  setTestimonials(list: { id: string; quote: string; who: string; position: number }[]): void {
    this.testimonials.set(list);
  }

  readonly appName = computed(() => this.brand().appName.trim() || 'Becoming');
  readonly monogram = computed(() => {
    const mark = this.brand().monogram.trim();
    return (mark || this.appName().charAt(0) || 'B').charAt(0).toUpperCase();
  });
  readonly brandColor = computed(() => this.brand().color || this.color());
  readonly inviteCode = computed(() => this.brand().inviteCode.trim());

  /** The widget menu, with the coach's switches applied. */
  readonly widgets = computed(() => WIDGETS.map((w) => ({ ...w, on: this.brand().widgets[w.key] })));

  widgetOn(key: WidgetKey): boolean {
    return this.brand().widgets[key];
  }

  /** The coach's own vocabulary, with every field guaranteed to have a value. */
  readonly words = computed<Words>(() => normaliseWords(this.brand().words));

  /** What this coach calls a rung of the ladder. */
  rungLabel(level: GoalLevel): string {
    return this.words().rungs[level];
  }

  /** "3 Sprints" in the coach's word for a round. */
  roundCount(n: number): string {
    return roundCount(this.words(), n);
  }

  /** Save the coach's words. Anything blank falls back rather than blanking a screen. */
  setWords(patch: Partial<Words>): void {
    const next = normaliseWords({ ...this.words(), ...patch });
    this.setBrand({ words: next });
  }

  setBrand(patch: Partial<Brand>): void {
    const next: Brand = { ...this.brand(), ...patch };
    if (patch.widgets) next.widgets = { ...this.brand().widgets, ...patch.widgets };
    this.brand.set(next);
    CoachService.persistBrand(next);
    if (patch.color) this.setColor(patch.color);
  }

  toggleWidget(key: WidgetKey): void {
    this.setBrand({ widgets: { [key]: !this.widgetOn(key) } as Record<WidgetKey, boolean> });
  }

  private static readStoredBrand(): Brand {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_BRAND };
    try {
      const raw = localStorage.getItem(CoachService.BRAND_KEY);
      if (!raw) return { ...DEFAULT_BRAND };
      const parsed = JSON.parse(raw) as Partial<Brand>;
      return {
        ...DEFAULT_BRAND,
        ...parsed,
        color: parsed.color && BRAND_COLORS.concat('#06344F').includes(parsed.color) ? parsed.color : DEFAULT_BRAND.color,
        widgets: { ...DEFAULT_BRAND.widgets, ...(parsed.widgets ?? {}) },
      };
    } catch {
      return { ...DEFAULT_BRAND };
    }
  }

  private static persistBrand(brand: Brand): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(CoachService.BRAND_KEY, JSON.stringify(brand));
    } catch {
      /* storage is optional; the setting still holds for this session */
    }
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

  // ── The coach's framework ────────────────────────────────────────────────
  readonly modules = signal<Module[]>(MODULES.map((m) => ({ ...m })));

  // ── Commitments ──────────────────────────────────────────────────────────
  readonly commitments = signal<Commitment[]>(COMMITMENTS.map((c) => ({ ...c })));

  toggleCommitment(id: string): void {
    this.commitments.update((list) =>
      list.map((c) => (c.id === id ? { ...c, done: !c.done } : c)),
    );
  }

  readonly commitmentsDone = computed(() => this.commitments().filter((c) => c.done).length);

  // ── Journal sharing ──────────────────────────────────────────────────────
  readonly sharedWithCoach = signal(false);

  toggleShare(): void {
    this.sharedWithCoach.update((v) => !v);
  }
}

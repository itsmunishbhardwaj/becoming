import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { BRAND_COLORS, MORNING, WIDGETS, widgetCount } from '../core/brand';
import { PROGRAM, SELF } from '../core/coach';
import { DEFAULT_WORDS, RUNG_ORDER } from '../core/words';
import type { GoalLevel } from '../core/types';
import * as api from '../core/coachApi';
import * as flowApi from '../core/coachClient';
import { fileSizeLabel } from '../core/coachContent';
import { normalizeCoach, type HumanCoach } from '../core/humanCoach';

interface Step {
  key: string;
  label: string;
  hint: string;
}

const STEPS: Step[] = [
  { key: 'brand',     label: 'Brand kit',      hint: 'Name, icon, colour, font, domain' },
  { key: 'profile',   label: 'Your profile',   hint: 'Who you are, and how to book you' },
  { key: 'persona',   label: 'Your voice',     hint: 'Tone, phrases, what it never says' },
  { key: 'knowledge', label: 'Your material',  hint: 'What the AI is allowed to teach' },
  { key: 'program',   label: 'Your program',   hint: 'Modules, lessons and order' },
  { key: 'widgets',   label: 'Widgets',        hint: 'What your clients get' },
  { key: 'invite',    label: 'Invite clients', hint: 'The code and the link' },
  { key: 'money',     label: 'Payments and domain', hint: 'Your own Stripe, your own web address' },
];

interface DraftDetails {
  name: string;
  title: string;
  email: string;
  phone: string;
  bookingUrl: string;
  focus: string;
  availability: string;
  note: string;
}

interface Knowledge {
  label: string;
  meta: string;
}

/**
 * Setup studio — the coach builds their program (PRD 5: "Coach setup studio").
 *
 * Eight steps, each one thing, with the client app drawn beside them so the
 * coach sees the name, colour and icon land as they type. Everything is the
 * coach's own brand state on this device; the tenant schema is what turns it
 * into a real multi-tenant product.
 */
@Component({
  selector: 'app-coach-setup-studio',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent, CoachIconComponent],
  templateUrl: './coach-setup-studio.component.html',
  styleUrl: './coach-setup-studio.component.scss',
})
export class CoachSetupStudioComponent {
  readonly coach = inject(CoachService);
  readonly data = inject(CoachDataService);
  readonly steps = STEPS;

  /**
   * What the coach claims about themselves: credentials and client quotes.
   * Both are their own rows, so a new coach's page has none of either until
   * they add them (PRD 3C, Coach profile).
   */
  /**
   * The coach's own payments (migration 050). Nothing here needs an S3L
   * account: the coach pastes their own Stripe keys and takes the money
   * themselves. The secret is write-only, so this screen can only ever say
   * whether one is saved.
   */
  readonly payments = signal<flowApi.PaymentStatus | null>(null);
  readonly payPub = signal('');
  readonly paySecret = signal('');
  readonly payPrice = signal('');
  readonly payNote = signal<string | null>(null);

  readonly credentialsText = computed(() => this.coach.credentials().join(', '));
  readonly quoteDraft = signal('');
  readonly whoDraft = signal('');
  readonly quoteNote = signal<string | null>(null);

  setCredentials(value: string): void {
    this.coach.setCredentials(value.split(','));
  }

  async loadPayments(): Promise<void> {
    if (!this.data.activeTenant()?.id) return;
    const status = await flowApi.paymentStatus();
    this.payments.set(status);
    if (status) {
      this.payPub.set(status.publishable_key);
      this.payPrice.set(status.price_cents ? (status.price_cents / 100).toFixed(2) : '');
    }
  }

  async savePayments(): Promise<void> {
    if (!this.data.activeTenant()?.id) {
      this.payNote.set('Save your setup first, then connect payments.');
      return;
    }
    const cents = this.payPrice().trim() ? Math.round(Number(this.payPrice()) * 100) : null;
    if (cents !== null && (!Number.isFinite(cents) || cents < 0)) {
      this.payNote.set('That price did not read back as a number.');
      return;
    }
    const status = await flowApi.savePayments({
      publishable: this.payPub(),
      secret: this.paySecret(),
      priceCents: cents,
      priceLabel: this.payPrice(),
      currency: 'usd',
    });
    if (!status) {
      this.payNote.set('That did not save.');
      return;
    }
    this.payments.set(status);
    this.paySecret.set('');
    this.payNote.set('Saved. Payments go to your own Stripe account.');
  }

  async disconnectPayments(): Promise<void> {
    const ok = await flowApi.disconnectPayments();
    if (!ok) return;
    this.payNote.set('Disconnected. Your price is kept for next time.');
    await this.loadPayments();
  }

  async addQuote(): Promise<void> {
    const quote = this.quoteDraft().trim();
    if (!quote) return;
    if (!this.data.activeTenant()?.id) {
      this.quoteNote.set('Save your setup first, then add quotes.');
      return;
    }
    const row = await flowApi.addTestimonial(quote, this.whoDraft().trim());
    if (!row) {
      this.quoteNote.set('That did not save.');
      return;
    }
    this.coach.setTestimonials([...this.coach.testimonials(), row]);
    this.quoteDraft.set('');
    this.whoDraft.set('');
    this.quoteNote.set(null);
  }

  async removeQuote(id: string): Promise<void> {
    const ok = await flowApi.deleteTestimonial(id);
    if (ok) this.coach.setTestimonials(this.coach.testimonials().filter((t) => t.id !== id));
  }
  readonly colors = BRAND_COLORS;
  readonly widgetList = WIDGETS;
  readonly program = PROGRAM;
  readonly self = SELF;
  readonly morning = MORNING;

  readonly step = signal<string>('brand');
  readonly saved = signal(false);
  readonly copied = signal(false);

  constructor() {
    // A coach who already has a tenant sees their saved brand here, not the
    // sample one: the studio opens on what is actually in their account.
    void this.data.ensureLoaded().then(() => this.loadPayments());
  }

  /** Write the studio to the coach's tenant: brand, profile, program, exam. */
  async saveToAccount(): Promise<void> {
    if (!this.coach.profile()) this.saveDetails();
    await this.data.saveTenant();
  }

  readonly details = signal<DraftDetails>(this.toDraft(this.coach.profile()));
  readonly avoid = signal<string[]>(['medical advice', 'legal advice', 'promises about promotions']);
  readonly newPhrase = signal('');
  readonly newAvoid = signal('');
  readonly knowledge = signal<Knowledge[]>(
    this.coach.learned().map((l) => ({ label: l.label, meta: l.meta })),
  );
  /** 0–100 while a file is going up, null when nothing is uploading. */
  readonly uploadPct = signal<number | null>(null);

  readonly preview = computed<HumanCoach | null>(() => {
    const d = this.details();
    return normalizeCoach({ ...d, program: this.coach.programName() });
  });

  readonly widgetsOn = computed(() => widgetCount(this.coach.brand()));

  index(): number {
    return Math.max(0, STEPS.findIndex((s) => s.key === this.step()));
  }

  go(key: string): void {
    this.step.set(key);
    this.saved.set(false);
  }

  next(): void {
    const i = this.index();
    if (i < STEPS.length - 1) this.go(STEPS[i + 1].key);
  }

  back(): void {
    const i = this.index();
    if (i > 0) this.go(STEPS[i - 1].key);
  }

  // ── Brand ────────────────────────────────────────────────────────────────
  /**
   * The coach's own words (PRD 5: categories and rung names; Rounds: rename).
   *
   * These are written on blur rather than on every keystroke: the value shown is
   * the normalised one, so saving as you type would fight the person clearing
   * the field.
   */
  readonly rungs = RUNG_ORDER.map((key) => ({ key, fallback: DEFAULT_WORDS.rungs[key] }));
  readonly wordsCategories = computed(() => this.coach.words().categories.join(', '));

  setRound(value: string): void {
    if (!value.trim()) return;
    this.coach.setWords({ round: value });
  }

  setRoundPlural(value: string): void {
    if (!value.trim()) return;
    this.coach.setWords({ roundPlural: value });
  }

  setRung(key: GoalLevel, value: string): void {
    if (!value.trim()) return;
    this.coach.setWords({ rungs: { ...this.coach.words().rungs, [key]: value } });
  }

  setCategories(value: string): void {
    const list = value.split(',').map((c) => c.trim()).filter(Boolean);
    if (!list.length) return;
    this.coach.setWords({ categories: list });
  }

  setBrand(field: 'appName' | 'monogram' | 'domain' | 'senderName', value: string): void {
    this.coach.setBrand({ [field]: value });
    this.saved.set(false);
  }

  setFont(font: 'serif' | 'sans'): void {
    this.coach.setBrand({ font });
  }

  pickColor(color: string): void {
    this.coach.setBrand({ color });
  }

  // ── Profile ──────────────────────────────────────────────────────────────
  onField(field: keyof DraftDetails, value: string): void {
    this.details.update((d) => ({ ...d, [field]: value }));
    this.saved.set(false);
  }

  saveDetails(): void {
    const clean = normalizeCoach({ ...this.details(), program: this.coach.programName() });
    if (!clean) return;
    const existing = this.coach.profile();
    this.coach.setHumanCoach({ ...clean, addedAt: existing?.addedAt });
    this.details.set(this.toDraft(this.coach.profile()));
    this.saved.set(true);
  }

  // ── Voice ────────────────────────────────────────────────────────────────
  setWarm(value: string): void {
    this.coach.setTone({ warm: Number(value) });
  }

  setPlayful(value: string): void {
    this.coach.setTone({ playful: Number(value) });
  }

  addPhrase(): void {
    const text = this.newPhrase().trim();
    if (!text) return;
    this.coach.phrases.update((list) => [...list, text]);
    this.newPhrase.set('');
  }

  removePhrase(text: string): void {
    this.coach.phrases.update((list) => list.filter((p) => p !== text));
  }

  addAvoid(): void {
    const text = this.newAvoid().trim();
    if (!text) return;
    this.avoid.update((list) => [...list, text]);
    this.newAvoid.set('');
  }

  removeAvoid(text: string): void {
    this.avoid.update((list) => list.filter((p) => p !== text));
  }

  // ── Knowledge ────────────────────────────────────────────────────────────

  /**
   * The material step, for real: the file goes into the coach's own storage
   * folder and a row in coach_library keeps it, so it survives a reload and the
   * AI can be pointed at it. A coach who has not saved their tenant yet gets
   * one created first, because the file needs a folder to live in.
   */
  async onMaterialFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!this.data.isCoach()) {
      const saved = await this.data.saveTenant();
      if (!saved) return;
    }
    this.uploadPct.set(0);
    const ok = await this.data.addKnowledgeFile(file, (pct) => this.uploadPct.set(pct));
    this.uploadPct.set(null);
    if (ok) this.saved.set(true);
  }

  async removeMaterial(row: api.LibraryRow): Promise<void> {
    await this.data.removeKnowledge(row);
  }

  materialMeta(row: api.LibraryRow): string {
    return [row.kind, fileSizeLabel(row.size_bytes)].filter(Boolean).join(' · ');
  }

  addSource(name: string): void {
    const clean = name.trim();
    if (!clean) return;
    this.knowledge.update((list) => [{ label: clean, meta: 'Added just now' }, ...list]);
  }

  removeSource(label: string): void {
    this.knowledge.update((list) => list.filter((k) => k.label !== label));
  }

  // ── Widgets ──────────────────────────────────────────────────────────────
  toggleWidget(key: string): void {
    this.coach.toggleWidget(key as never);
  }

  // ── Invite ───────────────────────────────────────────────────────────────
  setCode(value: string): void {
    this.coach.setBrand({ inviteCode: value });
  }

  async copyInvite(): Promise<void> {
    if (!this.coach.profile()) this.saveDetails();
    const link = this.coach.inviteLink();
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      this.copied.set(true);
    } catch {
      this.copied.set(false);
    }
  }

  private toDraft(coach: HumanCoach | null): DraftDetails {
    return {
      name: coach?.name ?? '',
      title: coach?.title ?? '',
      email: coach?.email ?? '',
      phone: coach?.phone ?? '',
      bookingUrl: coach?.bookingUrl ?? '',
      focus: (coach?.focus ?? []).join(', '),
      availability: coach?.availability ?? '',
      note: coach?.note ?? '',
    };
  }
}

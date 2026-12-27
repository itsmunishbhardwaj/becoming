import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { HumanCoachCardComponent } from '../coach/human-coach-card.component';
import { DEFAULT_COACH_NAME } from '../core/coach';
import { decodeCoachInvite, normalizeCoach, type HumanCoach } from '../core/humanCoach';

interface DraftCoach {
  name: string;
  title: string;
  email: string;
  phone: string;
  bookingUrl: string;
  focus: string;
  availability: string;
  note: string;
}

const EMPTY_DRAFT: DraftCoach = {
  name: '',
  title: '',
  email: '',
  phone: '',
  bookingUrl: '',
  focus: '',
  availability: '',
  note: '',
};

/**
 * Who is coaching you.
 *
 * Nothing set means Carter, the app's own AI coach, and every screen keeps
 * working. A human coach arrives one of two ways: their invite link, which
 * carries everything they filled in on their own side of the app, or typed in
 * here, name first and the rest as far as it goes.
 */
@Component({
  selector: 'app-coach-setup',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent, HumanCoachCardComponent],
  templateUrl: './coach-setup.component.html',
  styleUrl: './coach-setup.component.scss',
})
export class CoachSetupComponent {
  readonly coach = inject(CoachService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly defaultName = DEFAULT_COACH_NAME;
  /** Opened from Settings, so leaving the screen goes back there. */
  readonly fromSettings = this.route.snapshot.queryParamMap.get('from') === 'settings';
  readonly backLabel = this.fromSettings ? 'Back to settings' : 'Not now';
  readonly mode = signal<'ai' | 'human'>(this.coach.hasHumanCoach() ? 'human' : 'ai');
  readonly way = signal<'link' | 'details'>('link');
  readonly editing = signal(false);

  readonly inviteText = signal('');
  readonly linkError = signal<string | null>(null);
  readonly form = signal<DraftCoach>({ ...EMPTY_DRAFT });

  /** What the form currently describes, or null while there is no name. */
  readonly draft = computed<HumanCoach | null>(() => {
    const f = this.form();
    return normalizeCoach({ ...f, focus: f.focus });
  });

  readonly current = computed(() => this.coach.profile());
  readonly showForm = computed(() => this.mode() === 'human' && (!this.current() || this.editing()));

  constructor() {
    const invited = this.route.snapshot.queryParamMap.get('c');
    const existing = this.current();
    if (invited) {
      this.mode.set('human');
      this.way.set('link');
      this.inviteText.set(invited);
    } else if (existing) {
      this.form.set(this.toDraft(existing));
    }
  }

  choose(mode: 'ai' | 'human'): void {
    this.mode.set(mode);
    if (mode === 'human' && !this.current()) this.way.set('link');
  }

  useWay(way: 'link' | 'details'): void {
    this.way.set(way);
    this.linkError.set(null);
  }

  onInvite(value: string): void {
    this.inviteText.set(value);
    this.linkError.set(null);
  }

  /** Take the coach straight out of the pasted link, before saving. */
  readInvite(): HumanCoach | null {
    const found = decodeCoachInvite(this.inviteText());
    if (!found) {
      this.linkError.set('That link does not carry a coach. Ask them to copy it again from their coach page.');
      return null;
    }
    this.linkError.set(null);
    return found;
  }

  onField(field: keyof DraftCoach, value: string): void {
    this.form.update((f) => ({ ...f, [field]: value }));
  }

  save(): void {
    if (this.mode() === 'ai') {
      this.coach.clearCoach();
      this.leave();
      return;
    }

    const current = this.current();
    if (current && !this.editing()) {
      this.leave();
      return;
    }

    if (!current && this.way() === 'link') {
      const found = this.readInvite();
      if (!found) return;
      this.coach.setHumanCoach(found);
      this.leave();
      return;
    }

    const draft = this.draft();
    if (!draft) return;
    this.coach.setHumanCoach(current ? { ...current, ...draft, addedAt: current.addedAt } : draft);
    this.leave();
  }

  /** Where the screen hands you back: Settings when it was opened from there. */
  private leave(): void {
    this.router.navigateByUrl(this.fromSettings ? '/settings' : '/goals');
  }

  /** The label on the one button at the bottom of the screen. */
  readonly saveLabel = computed(() => {
    if (this.mode() === 'ai') return 'Use the AI coach';
    if (this.current() && !this.editing()) return 'Done';
    if (!this.current() && this.way() === 'link') return 'Use this coach';
    return this.editing() ? 'Save changes' : 'Save coach';
  });

  readonly canSave = computed(() => {
    if (this.mode() === 'ai') return true;
    if (this.current() && !this.editing()) return true;
    if (!this.current() && this.way() === 'link') return this.inviteText().trim().length > 0;
    return this.draft() !== null;
  });

  startEditing(): void {
    const current = this.current();
    this.form.set(current ? this.toDraft(current) : { ...EMPTY_DRAFT });
    this.editing.set(true);
    this.way.set('details');
  }

  removeCoach(): void {
    this.coach.clearCoach();
    this.mode.set('ai');
    this.editing.set(false);
    this.form.set({ ...EMPTY_DRAFT });
  }

  private toDraft(coach: HumanCoach): DraftCoach {
    return {
      name: coach.name,
      title: coach.title ?? '',
      email: coach.email ?? '',
      phone: coach.phone ?? '',
      bookingUrl: coach.bookingUrl ?? '',
      focus: (coach.focus ?? []).join(', '),
      availability: coach.availability ?? '',
      note: coach.note ?? '',
    };
  }
}

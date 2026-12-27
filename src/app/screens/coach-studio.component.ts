import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { HumanCoachCardComponent } from '../coach/human-coach-card.component';
import { SELF } from '../core/coach';
import { normalizeCoach, type HumanCoach } from '../core/humanCoach';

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

/** Make it yours — the coach sets who they are, their colour and their voice. */
@Component({
  selector: 'app-coach-studio',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CoachAvatarComponent, CoachIconComponent, HumanCoachCardComponent, RouterLink],
  templateUrl: './coach-studio.component.html',
  styleUrl: './coach-studio.component.scss',
})
export class CoachStudioComponent {
  readonly coach = inject(CoachService);
  readonly self = SELF;

  readonly details = signal<DraftDetails>(this.toDraft(this.coach.profile()));
  readonly justSaved = signal(false);
  readonly copied = signal(false);
  readonly showLink = signal(false);

  /** What the client would see if they opened the invite link now. */
  readonly preview = computed<HumanCoach | null>(() => {
    const d = this.details();
    return normalizeCoach({ ...d, focus: d.focus, program: this.coach.programName() });
  });

  readonly inviteLink = this.coach.inviteLink;

  pick(color: string): void {
    this.coach.setColor(color);
  }

  setWarm(value: string): void {
    this.coach.setTone({ warm: Number(value) });
  }

  setPlayful(value: string): void {
    this.coach.setTone({ playful: Number(value) });
  }

  onField(field: keyof DraftDetails, value: string): void {
    this.details.update((d) => ({ ...d, [field]: value }));
    this.justSaved.set(false);
  }

  /** Save the coach's own details; they become the coach on this device too. */
  saveDetails(): void {
    const clean = normalizeCoach({ ...this.details(), program: this.coach.programName() });
    if (!clean) return;
    const existing = this.coach.profile();
    this.coach.setHumanCoach({ ...clean, addedAt: existing?.addedAt });
    this.details.set(this.toDraft(this.coach.profile()));
    this.justSaved.set(true);
    this.copied.set(false);
  }

  /** Copy the link that carries these details to a client. */
  async copyInvite(): Promise<void> {
    if (!this.coach.profile()) this.saveDetails();
    const link = this.inviteLink();
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      this.copied.set(true);
      this.showLink.set(false);
    } catch {
      // No clipboard permission: show the link so it can be copied by hand.
      this.showLink.set(true);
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

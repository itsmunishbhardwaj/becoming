import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachFlowService } from '../services/coach-flow.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { HumanCoachCardComponent } from '../coach/human-coach-card.component';
import { SELF } from '../core/coach';
import { normalizeCoach, type HumanCoach } from '../core/humanCoach';
import * as api from '../core/coachClient';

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
  readonly flow = inject(CoachFlowService);
  readonly self = SELF;

  /**
   * The coach's own questions, the ones the app asks a client each morning.
   *
   * PRD §3C "Journal prompts", used here for the daily check-in: a short list in
   * the coach's voice, one a day, in order. With none written the app asks its
   * own question, so a new coach is never left with an empty morning.
   */
  readonly questions = this.flow.prompts;
  readonly draftPrompt = signal('');
  readonly promptAdded = signal(false);

  constructor() {
    void this.flow.ensureLoaded();
    void this.loadJournalPrompts();
  }

  async addQuestion(): Promise<void> {
    const text = this.draftPrompt().trim();
    if (!text) return;
    const ok = await this.flow.addPrompt(text);
    if (!ok) return;
    this.draftPrompt.set('');
    this.promptAdded.set(true);
  }

  async removeQuestion(id: string): Promise<void> {
    await this.flow.removePrompt(id);
  }

  // ── The journal prompt (migrations 054 and 057) ───────────────────────────
  readonly journalPrompts = signal<api.JournalPromptRow[]>([]);
  readonly draftJournal = signal('');
  readonly journalMsg = signal('');

  async loadJournalPrompts(): Promise<void> {
    this.journalPrompts.set(await api.journalPrompts());
  }

  async addJournalPrompt(): Promise<void> {
    const text = this.draftJournal().trim();
    if (!text) return;
    const row = await api.saveJournalPrompt(text);
    if (!row) {
      this.journalMsg.set('That prompt did not save.');
      return;
    }
    this.draftJournal.set('');
    this.journalMsg.set('');
    await this.loadJournalPrompts();
  }

  async removeJournalPrompt(id: string): Promise<void> {
    await api.deleteJournalPrompt(id);
    await this.loadJournalPrompts();
  }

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

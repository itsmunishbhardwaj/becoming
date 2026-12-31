import { Component, inject, signal, computed, OnInit } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { UiCardComponent } from '../ui/card.component';
import { UiButtonComponent } from '../ui/button.component';
import { StoreService } from '../services/store.service';
import { todayLocalISO } from '../core/date';
import type { IdentityKind } from '../core/store';
import { CoachService } from '../services/coach.service';
import * as flowApi from '../core/coachClient';

interface ResetStep {
  id: string;
  prompt: string;
  hint: string;
  phase: 'morning' | 'day' | 'evening';
  /** When set, this answer also becomes an identity doc. */
  identityKind?: IdentityKind;
}

// Dan Koe's one-day reset, structured per the reference infographic.
const STEPS: ResetStep[] = [
  // Morning 7:00-12:00
  { id: 'stuck',      phase: 'morning', prompt: 'Why am I stuck?',                    hint: 'Name the loop you keep re-entering. Write it plainly.' },
  { id: 'want',       phase: 'morning', prompt: 'What do I want?',                    hint: 'Not what sounds good. What you actually want.' },
  { id: 'pretending', phase: 'morning', prompt: 'What am I pretending not to want?',  hint: 'The want you have been editing down to stay acceptable.' },
  { id: 'protecting', phase: 'morning', prompt: 'What am I protecting?',              hint: 'Every stuck pattern guards something: an identity, a comfort, an approval.' },
  { id: 'afraid',     phase: 'morning', prompt: 'Why am I afraid?',                   hint: 'What happens if you stop protecting it?' },
  { id: 'antivision', phase: 'morning', prompt: 'My anti-vision',                     hint: 'The life you refuse. Three years of this same loop: what does it look like?', identityKind: 'anti_vision' },
  { id: 'vision',     phase: 'morning', prompt: 'My three-year vision',               hint: 'What should my life look like? Concrete: mornings, work, body, people.', identityKind: 'vision_3y' },
  { id: 'identity',   phase: 'morning', prompt: 'Who I am becoming',                  hint: 'One identity statement. "I am the kind of person who…"', identityKind: 'identity_statement' },
  // Day 12:30-18:30
  { id: 'happened',   phase: 'day', prompt: 'What actually happened today?',          hint: 'Facts only. What did you do, hour by hour?' },
  { id: 'ego',        phase: 'day', prompt: 'What did I do to protect my ego?',       hint: 'Where did you choose looking good over moving forward?' },
  { id: 'unafraid',   phase: 'day', prompt: 'What would I do if I weren\'t afraid?',  hint: 'What actions move me there?' },
  // Evening 19:30-21:00
  { id: 'problem',    phase: 'evening', prompt: 'What\'s the actual problem?',        hint: 'Compress today into the one thing underneath it all.' },
  { id: 'compress',   phase: 'evening', prompt: 'Compress the vision',                hint: 'One sentence. What actions tomorrow move you there?' },
];

const PHASES = [
  { key: 'morning', label: 'Morning',  window: '7:00 – 12:00',  line: 'Dig out the truth. Write until it stings.' },
  { key: 'day',     label: 'Day',      window: '12:30 – 18:30', line: 'Watch yourself act. Catch the ego in real time.' },
  { key: 'evening', label: 'Evening',  window: '19:30 – 21:00', line: 'Compress it into a direction.' },
] as const;

@Component({
  selector: 'app-reset',
  standalone: true,
  imports: [FormsModule, RouterLink, UiCardComponent, UiButtonComponent],
  templateUrl: './reset.component.html',
  styleUrl: './reset.component.scss',
})
export class ResetComponent implements OnInit {
  private store = inject(StoreService);
  readonly coach = inject(CoachService);
  private route = inject(ActivatedRoute);

  readonly PHASES = PHASES;

  readonly stepIndex = signal(-1); // -1 = intro
  readonly answers   = signal<Record<string, string>>({});
  readonly saving    = signal(false);
  readonly saved     = signal(false);
  readonly error     = signal('');

  readonly currentStep = computed(() => (this.stepIndex() >= 0 ? STEPS[this.stepIndex()] : null));
  readonly isLast      = computed(() => this.stepIndex() === STEPS.length - 1);
  readonly progress    = computed(() => Math.round(((this.stepIndex() + 1) / STEPS.length) * 100));
  readonly phaseOf     = computed(() => {
    const s = this.currentStep();
    return s ? PHASES.find((p) => p.key === s.phase)! : null;
  });

  currentAnswer = '';

  /**
   * The coach's own signature exercise, in the slot the One-Day Reset uses
   * (PRD 5, Journal: "One-Day Reset becomes a coach 'signature exercise' slot").
   */
  readonly exercise = signal<{ title: string; intro: string } | null>(null);

  ngOnInit(): void {
    void flowApi.myResetExercise().then((ex) => this.exercise.set(ex));
    this.prefillIdentityDocs();
    // Demo/screenshot deep link: ?step=3 jumps straight into the flow.
    const step = Number(this.route.snapshot.queryParamMap.get('step'));
    if (this.route.snapshot.queryParamMap.has('demo') && Number.isInteger(step) && step >= 0 && step < 13) {
      this.stepIndex.set(step);
      this.currentAnswer = 'I keep planning a better week and then running the same one. The plan changes; the behavior does not.';
    }
  }

  private async prefillIdentityDocs(): Promise<void> {
    const docs = await this.store.listIdentityDocs();
    const pre: Record<string, string> = {};
    for (const step of STEPS) {
      if (!step.identityKind) continue;
      const doc = docs.find((d) => d.kind === step.identityKind);
      if (doc?.body) pre[step.id] = doc.body;
    }
    if (Object.keys(pre).length) this.answers.set(pre);
  }

  start(): void {
    this.stepIndex.set(0);
    this.currentAnswer = this.answers()[STEPS[0].id] ?? '';
  }

  next(): void {
    const step = this.currentStep();
    if (!step) return;
    this.answers.update((a) => ({ ...a, [step.id]: this.currentAnswer.trim() }));
    if (this.isLast()) { void this.save(); return; }
    this.stepIndex.update((i) => i + 1);
    this.currentAnswer = this.answers()[STEPS[this.stepIndex()].id] ?? '';
  }

  back(): void {
    if (this.stepIndex() <= 0) { this.stepIndex.set(-1); return; }
    this.answers.update((a) => ({ ...a, [STEPS[this.stepIndex()].id]: this.currentAnswer.trim() }));
    this.stepIndex.update((i) => i - 1);
    this.currentAnswer = this.answers()[STEPS[this.stepIndex()].id] ?? '';
  }

  answeredCount(): number {
    return Object.values(this.answers()).filter((v) => v && v.trim()).length;
  }

  async save(): Promise<void> {
    this.saving.set(true);
    this.error.set('');
    const today = todayLocalISO();
    try {
      for (const step of STEPS) {
        const text = (this.answers()[step.id] ?? '').trim();
        if (!text) continue;
        await this.store.saveJournal({ date: today, text, prompt: `Reset: ${step.prompt}`, goalIds: [] });
        if (step.identityKind) await this.store.saveIdentityDoc(step.identityKind, text);
      }
      this.saved.set(true);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Save failed.');
    } finally {
      this.saving.set(false);
    }
  }
}

import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import * as api from '../core/coachApi';

/**
 * Your voice, and your material (PRD §3A "Persona studio" and "Train it on the
 * coach's IP").
 *
 * The two things the AI twin is made of, in one screen because they are one
 * idea: who is speaking, and what they are allowed to teach. Both are rows in
 * the coach's tenant (migrations 030-033), so they follow the coach to every
 * device and every client.
 */
@Component({
  selector: 'app-coach-voice',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent],
  templateUrl: './coach-voice.component.html',
  styleUrl: './coach-voice.component.scss',
})
export class CoachVoiceComponent implements OnInit {
  readonly coach = inject(CoachService);
  readonly data = inject(CoachDataService);

  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly status = signal<string | null>(null);

  // ── The voice ────────────────────────────────────────────────────────────
  readonly name = signal('');
  readonly warm = signal(50);
  readonly playful = signal(40);
  readonly opening = signal('');
  readonly closing = signal('');
  readonly handoffLabel = signal('Ask your coach directly');
  readonly handoffUrl = signal('');
  readonly phrases = signal<string[]>([]);
  readonly avoid = signal<string[]>([]);
  readonly guardrails = signal<string[]>([]);
  readonly newPhrase = signal('');
  readonly newAvoid = signal('');
  readonly newGuardrail = signal('');

  // ── The material ─────────────────────────────────────────────────────────
  readonly sources = signal<api.KnowledgeSource[]>([]);
  readonly indexMode = signal('full-text');
  readonly adding = signal(false);
  readonly title = signal('');
  readonly link = signal('');
  readonly pasted = signal('');

  readonly ready = computed(() => this.sources().filter((s) => s.status === 'ready').length);
  readonly chunks = computed(() => this.sources().reduce((n, s) => n + (s.chunks ?? 0), 0));

  async ngOnInit(): Promise<void> {
    await this.data.ensureLoaded();
    const coachId = this.data.activeTenant()?.id;
    if (!coachId) {
      this.loading.set(false);
      return;
    }
    const [persona, knowledge] = await Promise.all([api.loadPersona(), api.listKnowledge()]);
    if (persona) {
      this.name.set(persona.display_name || '');
      this.warm.set(persona.tone_warm);
      this.playful.set(persona.tone_playful);
      this.opening.set(persona.opening);
      this.closing.set(persona.closing);
      this.handoffLabel.set(persona.handoff_label);
      this.handoffUrl.set(persona.handoff_url);
      this.phrases.set(persona.signature_phrases ?? []);
      this.avoid.set(persona.avoid_words ?? []);
      this.guardrails.set(persona.guardrails ?? []);
    } else {
      this.name.set(this.coach.coachName());
      this.guardrails.set([
        'no medical advice',
        'no legal advice',
        'no therapy or diagnosis',
        'no promises about promotions or pay',
      ]);
    }
    this.sources.set(knowledge.sources);
    this.indexMode.set(knowledge.indexMode);
    this.loading.set(false);
  }

  async save(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.status.set(null);
    try {
      const saved = await api.savePersona({
        display_name: this.name().trim(),
        tone_warm: this.warm(),
        tone_playful: this.playful(),
        opening: this.opening().trim(),
        closing: this.closing().trim(),
        handoff_label: this.handoffLabel().trim() || 'Ask your coach directly',
        handoff_url: this.handoffUrl().trim(),
        signature_phrases: this.phrases(),
        avoid_words: this.avoid(),
        guardrails: this.guardrails(),
      });
      this.status.set(saved ? 'Saved. Every client hears this voice now.' : 'Could not save. Sign in and try again.');
    } finally {
      this.saving.set(false);
    }
  }

  addPhrase(): void {
    const text = this.newPhrase().trim();
    if (!text) return;
    this.phrases.update((list) => [...list, text]);
    this.newPhrase.set('');
  }

  removePhrase(text: string): void {
    this.phrases.update((list) => list.filter((p) => p !== text));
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

  addGuardrail(): void {
    const text = this.newGuardrail().trim();
    if (!text) return;
    this.guardrails.update((list) => [...list, text]);
    this.newGuardrail.set('');
  }

  removeGuardrail(text: string): void {
    this.guardrails.update((list) => list.filter((p) => p !== text));
  }

  /** A link or a pasted document: the server reads it and stores the passages. */
  async addSource(): Promise<void> {
    const title = this.title().trim();
    const link = this.link().trim();
    const text = this.pasted().trim();
    if (this.adding() || !title || (!link && !text)) return;
    this.adding.set(true);
    this.status.set(null);
    try {
      const result = await api.addKnowledge({
        title,
        kind: link ? 'link' : 'note',
        url: link || undefined,
        text: text || undefined,
      });
      if (!result.ok) {
        this.status.set(result.error ?? result.source?.error ?? 'That did not go in.');
        if (result.source) this.sources.update((list) => [result.source!, ...list]);
        return;
      }
      this.title.set('');
      this.link.set('');
      this.pasted.set('');
      const knowledge = await api.listKnowledge();
      this.sources.set(knowledge.sources);
      this.indexMode.set(knowledge.indexMode);
      this.status.set('In. The AI can quote it from now on.');
    } finally {
      this.adding.set(false);
    }
  }

  async remove(id: string): Promise<void> {
    const ok = await api.removeKnowledge(id);
    if (ok) this.sources.update((list) => list.filter((s) => s.id !== id));
  }

  statusLine(source: api.KnowledgeSource): string {
    if (source.status === 'ready') return `${source.chunks} passages · ${Math.round(source.chars / 1000)}k characters`;
    if (source.status === 'failed') return source.error ?? 'Could not read it';
    return 'Reading…';
  }
}

import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { COACH_NOTES, type CoachNote } from '../core/brand';
import { SELF } from '../core/coach';

/**
 * Messages — the client's inbox (PRD 5: "Coach messages to clients (new)").
 *
 * The coach's notes land here; the client replies in the same thread. The reply
 * stays on this device until there is a message table behind it.
 */
@Component({
  selector: 'app-inbox',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent, CoachIconComponent],
  templateUrl: './inbox.component.html',
  styleUrl: './inbox.component.scss',
})
export class InboxComponent {
  readonly coach = inject(CoachService);
  readonly self = SELF;
  readonly notes = signal<CoachNote[]>(COACH_NOTES.map((n) => ({ ...n, read: true })));
  readonly draft = signal('');
  readonly sent = signal<string | null>(null);
  readonly unread = computed(() => COACH_NOTES.filter((n) => !n.read).length);

  onDraft(value: string): void {
    this.draft.set(value);
  }

  send(): void {
    const text = this.draft().trim();
    if (!text) return;
    this.sent.set(text);
    this.draft.set('');
  }
}

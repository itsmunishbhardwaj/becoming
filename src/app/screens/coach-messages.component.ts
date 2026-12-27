import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { SAVED_MESSAGES } from '../core/coach';

/** Messages — write one message and send it to the right people. */
@Component({
  selector: 'app-coach-messages',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CoachAvatarComponent, CoachIconComponent],
  templateUrl: './coach-messages.component.html',
  styleUrl: './coach-messages.component.scss',
})
export class CoachMessagesComponent {
  readonly coach = inject(CoachService);
  readonly saved = SAVED_MESSAGES;

  /** The draft the coach is editing, seeded from the selected group. */
  private readonly draftOverride = signal<string | null>(null);

  readonly draft = computed(() => this.draftOverride() ?? this.coach.activeGroup().draft);

  readonly audience = computed(() => {
    const g = this.coach.activeGroup();
    return `To ${g.count} ${g.count === 1 ? 'person' : 'people'}, in the app and by email`;
  });

  select(id: string): void {
    this.draftOverride.set(null);
    this.coach.selectGroup(id);
  }

  edit(value: string): void {
    this.draftOverride.set(value);
    this.coach.scheduled.set(false);
  }

  schedule(): void {
    this.coach.scheduleMessage();
  }

  tryAnother(): void {
    this.draftOverride.set(null);
  }
}

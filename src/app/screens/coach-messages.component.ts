import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { MESSAGE_GROUPS, SAVED_MESSAGES, type MessageGroup } from '../core/coach';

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
  readonly groups = signal<MessageGroup[]>(MESSAGE_GROUPS.map((g) => ({ ...g })));
  readonly activeId = signal(MESSAGE_GROUPS[1].id);
  readonly scheduled = signal(false);

  /** The draft the coach is editing, seeded from the selected group. */
  private readonly draftOverride = signal<string | null>(null);

  readonly active = computed(
    () => this.groups().find((g) => g.id === this.activeId()) ?? this.groups()[0],
  );

  readonly draft = computed(() => this.draftOverride() ?? this.active().draft);

  readonly audience = computed(() => {
    const g = this.active();
    return `To ${g.count} ${g.count === 1 ? 'person' : 'people'}, in the app and by email`;
  });

  select(id: string): void {
    this.draftOverride.set(null);
    this.scheduled.set(false);
    this.activeId.set(id);
  }

  edit(value: string): void {
    this.draftOverride.set(value);
    this.scheduled.set(false);
  }

  schedule(): void {
    this.scheduled.set(true);
  }

  tryAnother(): void {
    this.draftOverride.set(null);
  }
}

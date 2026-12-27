import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { COACH_NOTES, MORNING, NEXT_SESSION, WIDGETS } from '../core/brand';
import { LESSON, MODULES, SELF, moduleStatus } from '../core/coach';

/**
 * Today — the client's home (PRD 5: "Today (new home)").
 *
 * The coach opens the day with one question and two or three tap-to-reply
 * answers, then the screen carries the day: the next session, today's lesson,
 * the daily levers, where the program is, and a card for every widget the
 * coach switched on.
 */
@Component({
  selector: 'app-today',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent, CoachIconComponent],
  templateUrl: './today.component.html',
  styleUrl: './today.component.scss',
})
export class TodayComponent {
  readonly coach = inject(CoachService);
  readonly self = SELF;
  readonly morning = MORNING;
  readonly session = NEXT_SESSION;
  readonly lesson = LESSON;

  readonly reply = signal<string | null>(null);
  readonly modules = MODULES;
  readonly moduleStatus = moduleStatus;
  readonly unread = computed(() => COACH_NOTES.filter((n) => !n.read).length);
  readonly widgetsOn = computed(() => WIDGETS.filter((w) => this.coach.widgetOn(w.key)));

  readonly today = new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  readonly leversDone = this.coach.commitmentsDone;

  pick(chip: string): void {
    this.reply.set(chip);
  }
}

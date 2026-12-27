import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import type { CalSourceKey } from '../core/coach';

const CONNECTABLE: { key: CalSourceKey; label: string; hint: string; tint: string }[] = [
  { key: 'g', label: 'Google Calendar', hint: 'Work and family', tint: '#DCE6FB' },
  { key: 'o', label: 'Outlook', hint: 'Office calendar', tint: '#D5ECEA' },
  { key: 'a', label: 'Apple Calendar', hint: 'iPhone and Mac', tint: '#E6E6E6' },
  { key: 'i', label: 'Another calendar', hint: 'Paste a calendar link', tint: '#EEE5D6' },
];

/** Connect calendars — Outlook, Apple and any other calendar link, beside Google. */
@Component({
  selector: 'app-connect-calendars',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachIconComponent, CoachAvatarComponent],
  templateUrl: './connect-calendars.component.html',
  styleUrl: './connect-calendars.component.scss',
})
export class ConnectCalendarsComponent {
  readonly coach = inject(CoachService);
  readonly sources = CONNECTABLE;

  toggle(key: CalSourceKey): void {
    this.coach.toggleConnection(key);
  }
}

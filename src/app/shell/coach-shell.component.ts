import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';

const TABS = [
  { path: '/coach', label: 'Home', exact: true },
  { path: '/coach/clients/maya', label: 'Clients', exact: false },
  { path: '/coach/messages', label: 'Messages', exact: false },
  { path: '/coach/program', label: 'Program', exact: false },
  { path: '/coach/studio', label: 'Make it yours', exact: false },
  { path: '/coach/setup', label: 'Setup', exact: false },
];

/** The coach's own web shell: one header, five screens. */
@Component({
  selector: 'app-coach-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, RouterOutlet, CoachAvatarComponent],
  templateUrl: './coach-shell.component.html',
  styleUrl: './coach-shell.component.scss',
})
export class CoachShellComponent {
  readonly coach = inject(CoachService);
  readonly tabs = TABS;
}

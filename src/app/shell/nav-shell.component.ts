import { Component, inject, computed } from '@angular/core';
import { RouterOutlet, RouterLink, RouterLinkActive } from '@angular/router';
import { BreakpointObserver } from '@angular/cdk/layout';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';
import { AuthService } from '../services/auth.service';
import { CoachService } from '../services/coach.service';

interface NavTab {
  label: string;
  short: string;
  path: string;
  exact: boolean;
}

const TABS: NavTab[] = [
  { label: 'Today',        short: 'Today',   path: '/today',        exact: true },
  { label: 'Calendar',     short: 'Cal',     path: '/calendar',     exact: false },
  { label: 'Goals',        short: 'Goals',   path: '/goals',        exact: false },
  { label: 'Journal',      short: 'Journal', path: '/journal',      exact: false },
  { label: 'To-do',        short: 'To-do',   path: '/todo',         exact: false },
  { label: 'Insights',     short: 'Insights',path: '/insights',     exact: false },
];

@Component({
  selector: 'app-nav-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './nav-shell.component.html',
  styleUrl: './nav-shell.component.scss',
})
export class NavShellComponent {
  private bp = inject(BreakpointObserver);
  readonly auth = inject(AuthService);

  readonly coach = inject(CoachService);

  /** The chat tab carries the coach's name: Carter until a human is named. */
  readonly tabs = computed<NavTab[]>(() => [
    ...TABS,
    {
      label: this.coach.coachLabel(),
      short: this.coach.coachName(),
      path: '/coach-carter',
      exact: false,
    },
  ]);
  readonly desktop = toSignal(
    this.bp.observe('(min-width: 768px)').pipe(map((s) => s.matches)),
    { initialValue: typeof window !== 'undefined' && window.innerWidth >= 768 },
  );

  readonly userInitial = computed(() => {
    const user = this.auth.session()?.user;
    if (!user) return 'G';
    const email = user.email ?? '';
    // A guest has no email: the photo shows a G rather than a question mark.
    return email.charAt(0).toUpperCase() || 'G';
  });
}

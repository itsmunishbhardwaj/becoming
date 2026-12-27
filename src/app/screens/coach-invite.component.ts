import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { HumanCoachCardComponent } from '../coach/human-coach-card.component';
import { decodeCoachInvite, type HumanCoach } from '../core/humanCoach';

/**
 * The page a coach's invite link opens.
 *
 * The coach fills their details on their own side of the app and copies a link;
 * the link carries the details themselves, so this page can show exactly who is
 * inviting the client before anything is saved. Accepting makes them the coach
 * on this device. Nothing is fetched and nothing is stored on a server.
 */
@Component({
  selector: 'app-coach-invite',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, HumanCoachCardComponent],
  templateUrl: './coach-invite.component.html',
  styleUrl: './coach-invite.component.scss',
})
export class CoachInviteComponent {
  readonly coach = inject(CoachService);
  readonly data = inject(CoachDataService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly invited = signal<HumanCoach | null>(
    decodeCoachInvite(this.route.snapshot.queryParamMap.get('c') ?? ''),
  );

  readonly broken = computed(() => this.invited() === null);
  readonly replacing = computed(() => {
    const current = this.coach.profile();
    const next = this.invited();
    return Boolean(current && next && current.name !== next.name);
  });

  readonly code = signal('');
  readonly joining = signal(false);

  onCode(value: string): void {
    this.code.set(value);
  }

  /** Join a coach's program with the code they gave you: the real tenant. */
  async join(): Promise<void> {
    const code = this.code().trim();
    if (!code || this.joining()) return;
    this.joining.set(true);
    try {
      const ok = await this.data.joinCoach(code);
      if (ok) this.router.navigateByUrl('/today');
    } finally {
      this.joining.set(false);
    }
  }

  accept(): void {
    const invited = this.invited();
    if (!invited) return;
    this.coach.setHumanCoach(invited);
    this.router.navigateByUrl('/goals');
  }
}

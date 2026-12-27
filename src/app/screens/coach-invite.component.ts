import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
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

  accept(): void {
    const invited = this.invited();
    if (!invited) return;
    this.coach.setHumanCoach(invited);
    this.router.navigateByUrl('/goals');
  }
}

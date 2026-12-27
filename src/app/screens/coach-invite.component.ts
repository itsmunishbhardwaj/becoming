import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachFlowService } from '../services/coach-flow.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { AuthService } from '../services/auth.service';
import { HumanCoachCardComponent } from '../coach/human-coach-card.component';
import { decodeCoachInvite, type HumanCoach } from '../core/humanCoach';
import type { InvitePreview } from '../core/coachClient';

/**
 * The page a coach's invitation opens (PRD 5: "join by invite link or code").
 *
 * The link carries a token, and the token is the whole invitation: it names the
 * coach, the program and the person the coach typed in, before anything is
 * saved. Accepting attaches the signed-in person to the coach's own row
 * (`coach_accept_invite`, migration 039) and lands them on Today, which now
 * opens their first lesson. A code still works, for a coach who reads it out.
 */
@Component({
  selector: 'app-coach-invite',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent, HumanCoachCardComponent],
  templateUrl: './coach-invite.component.html',
  styleUrl: './coach-invite.component.scss',
})
export class CoachInviteComponent {
  readonly coach = inject(CoachService);
  readonly data = inject(CoachDataService);
  readonly flow = inject(CoachFlowService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);

  /** The token from /join/:token. */
  readonly token = input<string>('');

  /** The older link, which carried the coach's own details instead of a token. */
  readonly card = signal<HumanCoach | null>(
    decodeCoachInvite(this.route.snapshot.queryParamMap.get('c') ?? ''),
  );

  readonly preview = signal<InvitePreview | null>(null);
  readonly checking = signal(true);
  readonly joining = signal(false);
  readonly code = signal('');

  /**
   * The token arrives as a router-bound input, and a router input is still empty
   * in the constructor. Reading it there meant the preview was never asked for,
   * the page then saw a real token with no preview, and it said the invitation
   * had closed. An effect runs after the binding, and again if the route changes,
   * so a link opened cold and a link swapped in place both work.
   */
  private readonly watcher = effect(() => {
    const token = this.token();
    if (!token) {
      this.checking.set(false);
      return;
    }
    void this.look(token);
  });

  private async look(token: string): Promise<void> {
    this.checking.set(true);
    this.preview.set(await this.flow.preview(token));
    this.checking.set(false);
    // Back from signing in, having clicked "sign in to join": finish the join.
    if (this.signedIn() && this.pending() === token) {
      this.clearPending();
      await this.accept();
    }
  }

  /** Set when someone signed out clicked join, so sign-in can come back here. */
  private pending(): string {
    try {
      return sessionStorage.getItem('becoming.joinPending') ?? '';
    } catch {
      return '';
    }
  }

  private clearPending(): void {
    try {
      sessionStorage.removeItem('becoming.joinPending');
    } catch {
      // nothing to clear
    }
  }

  readonly valid = computed(() => Boolean(this.preview()?.valid));
  readonly coachName = computed(() => this.preview()?.coach_name ?? 'your coach');
  readonly programName = computed(() => this.preview()?.program_name ?? 'the program');

  /** The page is public: signed out, it still shows who is inviting you. */
  readonly signedIn = computed(() => this.auth.isAuthenticated());

  /** Take the invitation: join, then open the first lesson. */
  async accept(): Promise<void> {
    if (this.joining()) return;
    if (!this.signedIn()) {
      // Sign in, then come back here and finish: the page remembers the token,
      // and the sign-in screen sends them back to this address.
      try {
        sessionStorage.setItem('becoming.joinPending', this.token());
        sessionStorage.setItem('becoming.returnTo', `/join/${this.token()}`);
      } catch {
        // storage blocked: they can open the link again, it stays good for 30 days
      }
      this.router.navigateByUrl('/signin');
      return;
    }
    this.joining.set(true);
    try {
      const ok = await this.flow.join(this.token());
      if (ok) this.router.navigateByUrl('/today');
    } finally {
      this.joining.set(false);
    }
  }

  /** Use the coach carried inside an old-style link, on this device. */
  acceptCard(): void {
    const card = this.card();
    if (!card) return;
    this.coach.setHumanCoach(card);
    this.router.navigateByUrl('/goals');
  }

  onCode(value: string): void {
    this.code.set(value);
  }

  /** The code path, for a coach who reads it out instead of sending a link. */
  async joinByCode(): Promise<void> {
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
}

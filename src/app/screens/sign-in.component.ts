import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import * as api from '../core/coachApi';

@Component({
  selector: 'app-sign-in',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './sign-in.component.html',
  styleUrl: './sign-in.component.scss',
})
export class SignInComponent {
  private readonly auth   = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route  = inject(ActivatedRoute);
  private readonly data   = inject(CoachDataService);
  /** The coach's brand: a white-label app signs in under their name, not ours. */
  readonly coach = inject(CoachService);

  readonly mode     = signal<'signin' | 'signup'>('signin');
  readonly email    = signal('');
  readonly password = signal('');
  readonly loading  = signal(false);
  readonly err      = signal('');
  readonly confirm  = signal(false);
  readonly joinOpen = signal(false);
  readonly code     = signal('');
  readonly codeErr  = signal('');

  /**
   * Where to go once signed in.
   *
   * An invitation link has to come back to itself: the person clicked "sign in
   * to join", so signing in finishes the join. The join page leaves the address
   * in sessionStorage (and a `returnUrl` query parameter is honoured too), and
   * only a path on this app is accepted, so the parameter cannot send anyone to
   * another site.
   */
  private next(): string {
    const fromQuery = this.route.snapshot.queryParamMap.get('returnUrl') ?? '';
    let fromStore = '';
    try {
      fromStore = sessionStorage.getItem('becoming.returnTo') ?? '';
      sessionStorage.removeItem('becoming.returnTo');
    } catch {
      fromStore = '';
    }
    const wanted = fromQuery || fromStore;
    if (!wanted.startsWith('/') || wanted.startsWith('//')) return '/';
    return wanted;
  }

  /**
   * Join a coach's program with the code they handed out (PRD 5: Sign-in).
   *
   * A visitor with no session cannot check a code - `join_coach` runs as the
   * signed-in person - so this used to compare the code against the sample
   * brand's own code and refuse anything else. Now the code is kept, the person
   * is signed in as a guest, and the join is the server's answer: the same path
   * an invitation link takes.
   */
  async onJoin(): Promise<void> {
    const entered = this.code().trim().toUpperCase();
    if (!entered) {
      this.codeErr.set('Enter the code your coach gave you.');
      return;
    }
    this.codeErr.set('');
    this.loading.set(true);
    api.stashJoinCode(entered);
    try {
      await this.auth.signInAsGuest();
      const tenant = await api.joinByInvite(entered);
      if (!tenant) {
        this.codeErr.set('That invite code did not match a program. Ask your coach for theirs.');
        return;
      }
      api.takeJoinCode();
      await this.data.ensureLoaded(true);
      await this.router.navigateByUrl('/today');
    } catch (e: unknown) {
      this.codeErr.set(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      this.loading.set(false);
    }
  }

  toggleMode(): void {
    this.mode.update((m) => (m === 'signin' ? 'signup' : 'signin'));
    this.err.set('');
    this.confirm.set(false);
  }

  async onEmailSubmit(): Promise<void> {
    this.err.set('');
    this.loading.set(true);
    try {
      if (this.mode() === 'signup') {
        const signedIn = await this.auth.signUpWithEmail(this.email(), this.password());
        if (signedIn) {
          await this.router.navigateByUrl(this.next());
          return;
        }
        this.confirm.set(true);
      } else {
        await this.auth.signInWithEmail(this.email(), this.password());
        await this.router.navigateByUrl(this.next());
      }
    } catch (e: unknown) {
      this.err.set(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      this.loading.set(false);
    }
  }

  async onGoogle(): Promise<void> {
    this.err.set('');
    this.loading.set(true);
    try {
      await this.auth.signInWithGoogle();
      await this.router.navigateByUrl(this.next());
    } catch (e: unknown) {
      this.err.set(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      this.loading.set(false);
    }
  }

  async onGuest(): Promise<void> {
    this.err.set('');
    this.loading.set(true);
    try {
      await this.auth.signInAsGuest();
      await this.router.navigateByUrl(this.next());
    } catch (e: unknown) {
      this.err.set(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      this.loading.set(false);
    }
  }
}

import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { CoachService } from '../services/coach.service';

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

  /** Join a coach's program with the code they handed out (PRD 5: Sign-in). */
  async onJoin(): Promise<void> {
    const entered = this.code().trim().toUpperCase();
    const wanted = this.coach.inviteCode().toUpperCase();
    if (!entered || (wanted && entered !== wanted)) {
      this.codeErr.set('That code does not match a program. Ask your coach for theirs.');
      return;
    }
    this.codeErr.set('');
    await this.onGuest();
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
        await this.auth.signUpWithEmail(this.email(), this.password());
        this.confirm.set(true);
      } else {
        await this.auth.signInWithEmail(this.email(), this.password());
        await this.router.navigate(['/']);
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
      await this.router.navigate(['/']);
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
      await this.router.navigate(['/']);
    } catch (e: unknown) {
      this.err.set(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      this.loading.set(false);
    }
  }
}

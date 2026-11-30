import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

type State = 'loading' | 'success' | 'error' | 'expired' | 'needs-auth';

@Component({
  selector: 'app-wa-link',
  standalone: true,
  templateUrl: './wa-link.component.html',
  styleUrl: './wa-link.component.scss',
})
export class WaLinkComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);

  readonly state = signal<State>('loading');
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    const token = this.route.snapshot.queryParamMap.get('token');
    if (!token) { this.state.set('error'); return; }

    if (!this.auth.isAuthenticated()) {
      // Redirect to sign-in, preserve token in redirect
      void this.router.navigate(['/signin'], { queryParams: { next: `/link?token=${token}` } });
      return;
    }
    void this.confirm(token);
  }

  private async confirm(token: string): Promise<void> {
    this.state.set('loading');
    try {
      const accessToken = this.auth.session()?.access_token;
      const res = await fetch('/api/wa/link', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ token }),
      });
      if (res.status === 410) { this.state.set('expired'); return; }
      if (!res.ok) {
        const body = await res.json() as { error?: string };
        this.error.set(body.error ?? 'Something went wrong');
        this.state.set('error');
        return;
      }
      this.state.set('success');
    } catch {
      this.state.set('error');
    }
  }
}

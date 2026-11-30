import { Component, inject, OnInit, signal, computed } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { GoogleSyncService } from '../services/google-sync.service';

const CALLBACK_MESSAGES: Record<string, { tone: 'success' | 'error'; text: string }> = {
  connected: { tone: 'success', text: 'Google Calendar connected. A "Becoming" calendar is now in your Google account.' },
  denied: { tone: 'error', text: 'You denied the permission. Nothing was connected.' },
  invalid: { tone: 'error', text: 'Invalid callback. Try connecting again.' },
  expired: { tone: 'error', text: 'The connection link expired. Try again.' },
  no_refresh_token: { tone: 'error', text: 'Google did not return a refresh token. Revoke access at myaccount.google.com and reconnect.' },
  error: { tone: 'error', text: 'Something went wrong while connecting. Please try again.' },
};

@Component({
  selector: 'app-settings',
  standalone: true,
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.scss',
})
export class SettingsComponent implements OnInit {
  readonly sync = inject(GoogleSyncService);
  private readonly route = inject(ActivatedRoute);

  readonly callbackCode = signal<string | null>(null);
  readonly callbackMessage = computed(() => {
    const code = this.callbackCode();
    return code ? CALLBACK_MESSAGES[code] ?? null : null;
  });

  readonly connectedLabel = computed(() => {
    const at = this.sync.status().connectedAt;
    if (!at) return '';
    return `Connected ${new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
  });

  ngOnInit(): void {
    const code = this.route.snapshot.queryParamMap.get('google');
    if (code) this.callbackCode.set(code);
    void this.sync.refresh();
  }

  dismissCallback(): void {
    this.callbackCode.set(null);
  }
}

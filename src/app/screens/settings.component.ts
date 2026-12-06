import { Component, inject, OnInit, signal, computed } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { GoogleSyncService } from '../services/google-sync.service';
import { PlannerService, type PlanPrefs } from '../services/planner.service';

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
  imports: [FormsModule],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.scss',
})
export class SettingsComponent implements OnInit {
  readonly sync = inject(GoogleSyncService);
  private readonly route = inject(ActivatedRoute);
  private readonly planner = inject(PlannerService);

  readonly prefs = signal<PlanPrefs | null>(null);
  readonly prefsSaving = signal(false);
  readonly prefsMsg = signal<{ tone: 'success' | 'error'; text: string } | null>(null);
  form: Partial<PlanPrefs> = {};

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
    void this.loadPrefs();
  }

  async loadPrefs(): Promise<void> {
    try {
      const p = await this.planner.getPrefs();
      this.prefs.set(p);
      this.form = { ...p };
    } catch (e) {
      this.prefsMsg.set({ tone: 'error', text: e instanceof Error ? e.message : 'Could not load planning preferences.' });
    }
  }

  async savePrefs(): Promise<void> {
    this.prefsSaving.set(true);
    this.prefsMsg.set(null);
    try {
      const f = this.form;
      const p = await this.planner.updatePrefs({
        timezone: f.timezone, day_start: f.day_start, day_end: f.day_end,
        daily_capacity: Number(f.daily_capacity), buffer_min: Number(f.buffer_min),
        brief_at: f.brief_at, close_at: f.close_at, brief_on: !!f.brief_on, close_on: !!f.close_on,
        quiet_until: f.quiet_until || null,
      });
      this.prefs.set(p);
      this.form = { ...p };
      this.prefsMsg.set({ tone: 'success', text: 'Saved.' });
    } catch (e) {
      this.prefsMsg.set({ tone: 'error', text: e instanceof Error ? e.message : 'Could not save.' });
    } finally {
      this.prefsSaving.set(false);
    }
  }

  dismissCallback(): void {
    this.callbackCode.set(null);
  }
}

import { Component, inject, OnInit, signal, computed } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { UiCardComponent } from '../ui/card.component';
import { UiButtonComponent } from '../ui/button.component';
import { GoogleSyncService } from '../services/google-sync.service';
import { PlannerService, type PlanPrefs } from '../services/planner.service';
import { ApiKeysService, type ApiKeyRow, type CreatedApiKey } from '../services/api-keys.service';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';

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
  imports: [FormsModule, DatePipe, UiCardComponent, UiButtonComponent, RouterLink],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.scss',
})
export class SettingsComponent implements OnInit {
  readonly sync = inject(GoogleSyncService);
  readonly coach = inject(CoachService);
  private readonly coachData = inject(CoachDataService);

  /**
   * API keys are the owner's own door into the app, not a client's.
   *
   * PRD §5, Settings: "Hide API keys for clients". A client on a coach's
   * program has no use for a key that acts as them, and handing one out widens
   * what the coach's tenant has to defend.
   */
  readonly showsApiKeys = computed(() => !this.coachData.isClient());
  private readonly route = inject(ActivatedRoute);
  private readonly planner = inject(PlannerService);
  private readonly apiKeys = inject(ApiKeysService);

  readonly keys = signal<ApiKeyRow[] | null>(null);
  readonly keysMsg = signal<{ tone: 'success' | 'error'; text: string } | null>(null);
  readonly newKey = signal<CreatedApiKey | null>(null);
  readonly keysWorking = signal(false);
  readonly copied = signal(false);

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
    void this.loadKeys();
  }

  async loadKeys(): Promise<void> {
    try {
      this.keys.set(await this.apiKeys.list());
    } catch (e) {
      this.keysMsg.set({ tone: 'error', text: e instanceof Error ? e.message : 'Could not load API keys.' });
    }
  }

  async generateKey(): Promise<void> {
    this.keysWorking.set(true);
    this.keysMsg.set(null);
    this.copied.set(false);
    try {
      const created = await this.apiKeys.create();
      this.newKey.set(created);
      await this.loadKeys();
    } catch (e) {
      this.keysMsg.set({ tone: 'error', text: e instanceof Error ? e.message : 'Could not create a key.' });
    } finally {
      this.keysWorking.set(false);
    }
  }

  async copyNewKey(): Promise<void> {
    const k = this.newKey();
    if (!k) return;
    try {
      await navigator.clipboard.writeText(k.key);
      this.copied.set(true);
    } catch {
      this.keysMsg.set({ tone: 'error', text: 'Copy failed — select the key and copy it manually.' });
    }
  }

  dismissNewKey(): void {
    this.newKey.set(null);
    this.copied.set(false);
  }

  async revokeKey(id: string): Promise<void> {
    this.keysWorking.set(true);
    this.keysMsg.set(null);
    try {
      await this.apiKeys.revoke(id);
      await this.loadKeys();
      this.keysMsg.set({ tone: 'success', text: 'Key revoked.' });
    } catch (e) {
      this.keysMsg.set({ tone: 'error', text: e instanceof Error ? e.message : 'Could not revoke the key.' });
    } finally {
      this.keysWorking.set(false);
    }
  }

  activeKeys(): ApiKeyRow[] {
    return (this.keys() ?? []).filter((k) => !k.revoked_at);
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
        brief_at: f.brief_at, close_at: f.close_at, brief_on: !!f.brief_on, close_on: !!f.close_on, pings_on: !!f.pings_on,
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

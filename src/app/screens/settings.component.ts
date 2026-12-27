import { Component, inject, OnInit, signal, computed } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { UiCardComponent } from '../ui/card.component';
import { UiButtonComponent } from '../ui/button.component';
import { HumanCoachCardComponent } from '../coach/human-coach-card.component';
import { GoogleSyncService } from '../services/google-sync.service';
import { PlannerService, type PlanPrefs } from '../services/planner.service';
import { ApiKeysService, type ApiKeyRow, type CreatedApiKey } from '../services/api-keys.service';
import { CoachService } from '../services/coach.service';
import { AuthService } from '../services/auth.service';
import { UiPrefsService } from '../services/ui-prefs.service';
import type { CalSource, CalSourceKey } from '../core/coach';

const CALLBACK_MESSAGES: Record<string, { tone: 'success' | 'error'; text: string }> = {
  connected: { tone: 'success', text: 'Google Calendar connected. A "Becoming" calendar is now in your Google account.' },
  denied: { tone: 'error', text: 'You denied the permission. Nothing was connected.' },
  invalid: { tone: 'error', text: 'Invalid callback. Try connecting again.' },
  expired: { tone: 'error', text: 'The connection link expired. Try again.' },
  no_refresh_token: { tone: 'error', text: 'Google did not return a refresh token. Revoke access at myaccount.google.com and reconnect.' },
  error: { tone: 'error', text: 'Something went wrong while connecting. Please try again.' },
};

/**
 * Settings — the one page for everything that changes how Becoming behaves.
 *
 * It is reached from the profile photo, on desktop and on phone. A control
 * lives here once; screens keep the controls that belong to the work in front
 * of you (the calendar's view, a day's filters), not copies of these.
 */
@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [
    FormsModule,
    DatePipe,
    UiCardComponent,
    UiButtonComponent,
    HumanCoachCardComponent,
    RouterLink,
  ],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.scss',
})
export class SettingsComponent implements OnInit {
  readonly sync = inject(GoogleSyncService);
  readonly coach = inject(CoachService);
  readonly auth = inject(AuthService);
  readonly uiPrefs = inject(UiPrefsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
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

  // ── Account ─────────────────────────────────────────────────────────────
  readonly accountName = computed(() => this.auth.session()?.user?.email ?? 'Guest');
  readonly isGuest = computed(() => this.auth.session()?.user?.is_anonymous ?? false);

  // ── Other calendars (the coaching layer's sources, minus Google) ─────────
  readonly otherCalendars = computed<CalSource[]>(() =>
    this.coach.sources().filter((s) => s.connectable && s.key !== 'g'),
  );

  ngOnInit(): void {
    const code = this.route.snapshot.queryParamMap.get('google');
    if (code) this.callbackCode.set(code);
    void this.sync.refresh();
    void this.loadPrefs();
    void this.loadKeys();
  }

  async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigate(['/signin']);
  }

  isConnected(key: CalSourceKey): boolean {
    return this.coach.isConnected(key);
  }

  toggleCalendar(key: CalSourceKey): void {
    this.coach.toggleConnection(key);
  }

  // ── Planning, notifications, sharing ────────────────────────────────────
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

  // ── API keys ────────────────────────────────────────────────────────────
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

  dismissCallback(): void {
    this.callbackCode.set(null);
  }
}

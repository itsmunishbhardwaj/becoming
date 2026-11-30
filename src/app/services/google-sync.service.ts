import { Injectable, signal, inject } from '@angular/core';
import { supabase } from '../core/supabase';
import { AuthService } from './auth.service';

export interface GoogleConnectionStatus {
  connected: boolean;
  connectedAt: string | null;
}

@Injectable({ providedIn: 'root' })
export class GoogleSyncService {
  private auth = inject(AuthService);

  readonly status = signal<GoogleConnectionStatus>({ connected: false, connectedAt: null });
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  async refresh(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const { data, error } = await supabase.rpc('google_connection_status');
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      this.status.set({
        connected: Boolean(row?.connected),
        connectedAt: row?.connected_at ?? null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'failed to load status';
      this.error.set(message);
    } finally {
      this.loading.set(false);
    }
  }

  async connect(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const token = this.auth.session()?.access_token;
      if (!token) throw new Error('Not authenticated');
      const res = await fetch('/api/google/start', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`start failed (${res.status})`);
      const body = (await res.json()) as { url: string };
      window.location.href = body.url;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'connect failed';
      this.error.set(message);
      this.loading.set(false);
    }
  }

  async disconnect(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const token = this.auth.session()?.access_token;
      if (!token) throw new Error('Not authenticated');
      const res = await fetch('/api/google/disconnect', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`disconnect failed (${res.status})`);
      await this.refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'disconnect failed';
      this.error.set(message);
    } finally {
      this.loading.set(false);
    }
  }
}

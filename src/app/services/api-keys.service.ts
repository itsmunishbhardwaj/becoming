import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';

export interface ApiKeyRow {
  id: string; name: string; key_prefix: string;
  created_at: string; last_used_at: string | null; revoked_at: string | null;
}
export interface CreatedApiKey { id: string; key: string; key_prefix: string }

/** Thin client for /api/keys — manage the API keys that external LLM clients use with /api/tools. */
@Injectable({ providedIn: 'root' })
export class ApiKeysService {
  private auth = inject(AuthService);

  private async request<T>(method: string, body?: Record<string, unknown>): Promise<T> {
    const token = this.auth.session()?.access_token;
    if (!token) throw new Error('Not authenticated');
    const res = await fetch('/api/agent/keys', {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(payload.error ?? `Request failed (${res.status})`);
    return payload as T;
  }

  async list(): Promise<ApiKeyRow[]> {
    return (await this.request<{ keys: ApiKeyRow[] }>('GET')).keys;
  }

  create(name?: string) {
    return this.request<CreatedApiKey>('POST', name ? { name } : {});
  }

  revoke(id: string) {
    return this.request<{ ok: boolean }>('DELETE', { id });
  }
}

import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';

export interface ChatMessage { role: 'user' | 'assistant'; content: string; at?: string }

/** Client for /api/chat: the same Carter brain and tools that answer on Telegram. */
@Injectable({ providedIn: 'root' })
export class ChatService {
  private auth = inject(AuthService);

  private headers(): Record<string, string> {
    const token = this.auth.session()?.access_token;
    if (!token) throw new Error('Not authenticated');
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  }

  async history(): Promise<ChatMessage[]> {
    const res = await fetch('/api/chat', { headers: this.headers() });
    const body = (await res.json().catch(() => ({}))) as { messages?: ChatMessage[]; error?: string };
    if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
    return body.messages ?? [];
  }

  async send(message: string): Promise<string> {
    const res = await fetch('/api/chat', { method: 'POST', headers: this.headers(), body: JSON.stringify({ message }) });
    const body = (await res.json().catch(() => ({}))) as { reply?: string; error?: string };
    if (!res.ok || !body.reply) throw new Error(body.error ?? `Request failed (${res.status})`);
    return body.reply;
  }
}

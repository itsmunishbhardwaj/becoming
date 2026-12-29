import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  at?: string;
  /** The coach's own lessons or documents the answer was drawn from. */
  citations?: string[];
}

/**
 * The human coach, as the chat sends it. Carter is told who leads the client's
 * programme so it prepares them for that person instead of coaching in a
 * vacuum. It carries no contact details the client has not already saved.
 */
export interface CoachChatContext {
  name: string;
  title?: string;
  focus?: string[];
  bookingUrl?: string;
  email?: string;
  program?: string;
}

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

  async send(message: string, coach?: CoachChatContext | null): Promise<string> {
    return (await this.sendDetailed(message, coach)).reply;
  }

  /**
   * The same call, with the coach's own material the answer was drawn from.
   * The server names them; the page shows them under the bubble so a client can
   * see the lesson rather than take the AI's word for it.
   */
  async sendDetailed(
    message: string,
    coach?: CoachChatContext | null,
  ): Promise<{ reply: string; citations: string[] }> {
    const payload = coach ? { message, coach } : { message };
    const res = await fetch('/api/chat', { method: 'POST', headers: this.headers(), body: JSON.stringify(payload) });
    const body = (await res.json().catch(() => ({}))) as { reply?: string; citations?: string[]; error?: string };
    if (!res.ok || !body.reply) throw new Error(body.error ?? `Request failed (${res.status})`);
    return { reply: body.reply, citations: Array.isArray(body.citations) ? body.citations : [] };
  }
}

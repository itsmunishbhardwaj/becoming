import { google } from 'googleapis';
import type { OAuth2Client } from 'google-auth-library';
import { serviceSupabase } from './supabase';

interface GoogleTokenRow {
  refresh_token: string;
  access_token: string | null;
  access_token_expires_at: string | null;
  becoming_calendar_id: string | null;
  becoming_tasklist_id: string | null;
}

async function authedClient(userId: string): Promise<{ client: OAuth2Client; calendarId: string; tasklistId: string } | null> {
  const sb = serviceSupabase();
  const { data, error } = await sb
    .from('google_tokens')
    .select('refresh_token,access_token,access_token_expires_at,becoming_calendar_id,becoming_tasklist_id')
    .eq('user_id', userId)
    .is('disconnected_at', null)
    .single();

  if (error || !data) return null;
  const row = data as unknown as GoogleTokenRow;
  if (!row.becoming_calendar_id) return null;

  const clientId = process.env['GOOGLE_CLIENT_ID'];
  const clientSecret = process.env['GOOGLE_CLIENT_SECRET'];
  const redirectUri = process.env['GOOGLE_REDIRECT_URI'];
  if (!clientId || !clientSecret || !redirectUri) return null;

  const client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
  client.setCredentials({
    refresh_token: row.refresh_token,
    access_token: row.access_token ?? undefined,
    expiry_date: row.access_token_expires_at ? new Date(row.access_token_expires_at).getTime() : undefined,
  });

  // Persist refreshed tokens back to DB
  client.on('tokens', async (tokens) => {
    const patch: Record<string, unknown> = { last_refreshed_at: new Date().toISOString() };
    if (tokens.access_token) patch['access_token'] = tokens.access_token;
    if (tokens.expiry_date) patch['access_token_expires_at'] = new Date(tokens.expiry_date).toISOString();
    await sb.from('google_tokens').update(patch).eq('user_id', userId);
  });

  return { client, calendarId: row.becoming_calendar_id, tasklistId: row.becoming_tasklist_id ?? '' };
}

export async function calendarLogEvent(userId: string, opts: {
  summary: string;
  date: string;         // YYYY-MM-DD
  description?: string;
  colorId?: string;     // Google Calendar color id 1-11
}): Promise<void> {
  const ctx = await authedClient(userId);
  if (!ctx) return; // User hasn't connected Google — silent skip

  const cal = google.calendar({ version: 'v3', auth: ctx.client });
  await cal.events.insert({
    calendarId: ctx.calendarId,
    requestBody: {
      summary: opts.summary,
      description: opts.description ?? '',
      start: { date: opts.date },
      end: { date: opts.date },
      colorId: opts.colorId,
      extendedProperties: { private: { becoming: 'v1', kind: 'log' } },
    },
  });
}

export async function calendarAddTask(userId: string, opts: {
  title: string;
  date: string;         // YYYY-MM-DD
  tasklistId?: string;
}): Promise<void> {
  const ctx = await authedClient(userId);
  if (!ctx) return;

  const tasks = google.tasks({ version: 'v1', auth: ctx.client });
  const tl = opts.tasklistId ?? ctx.tasklistId;
  if (!tl) return;
  await tasks.tasks.insert({
    tasklist: tl,
    requestBody: {
      title: opts.title,
      due: `${opts.date}T00:00:00.000Z`,
      notes: 'Added via Becoming',
    },
  });
}

export async function calendarCompleteTask(_userId: string, _taskId: string): Promise<void> {
  // Google Tasks completion not implemented in Phase C
  // Task IDs in Supabase don't map to Google Task IDs without a sync table
}

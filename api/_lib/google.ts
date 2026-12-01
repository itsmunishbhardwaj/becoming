import { google } from 'googleapis';
import type { OAuth2Client } from 'google-auth-library';

export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/tasks',
  'openid',
  'email',
];

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var: ${name}`);
  return v;
}

export function oauthClient(): OAuth2Client {
  return new google.auth.OAuth2(
    env('GOOGLE_CLIENT_ID'),
    env('GOOGLE_CLIENT_SECRET'),
    env('GOOGLE_REDIRECT_URI'),
  );
}

export function authUrl(state: string): string {
  const client = oauthClient();
  return client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: true,
    scope: GOOGLE_SCOPES,
    state,
  });
}

export async function createBecomingCalendar(client: OAuth2Client, tz = 'Asia/Kolkata'): Promise<string> {
  const calendar = google.calendar({ version: 'v3', auth: client });
  const existing = await calendar.calendarList.list({ maxResults: 250 });
  const match = existing.data.items?.find((c) => c.summary === 'Becoming');
  if (match?.id) return match.id;

  const created = await calendar.calendars.insert({
    requestBody: {
      summary: 'Becoming',
      description: 'Habits, goals, and daily logs from the Becoming app.',
      timeZone: tz,
    },
  });
  if (!created.data.id) throw new Error('Calendar creation returned no id');
  return created.data.id;
}

export async function createBecomingTasklist(client: OAuth2Client): Promise<string> {
  const tasks = google.tasks({ version: 'v1', auth: client });
  const existing = await tasks.tasklists.list({ maxResults: 100 });
  const match = existing.data.items?.find((t) => t.title === 'Becoming');
  if (match?.id) return match.id;

  const created = await tasks.tasklists.insert({ requestBody: { title: 'Becoming' } });
  if (!created.data.id) throw new Error('Tasklist creation returned no id');
  return created.data.id;
}

export async function revokeToken(refreshToken: string): Promise<void> {
  const client = oauthClient();
  try {
    await client.revokeToken(refreshToken);
  } catch {
    // Non-fatal: token may already be invalid upstream.
  }
}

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

  client.on('tokens', async (tokens) => {
    const patch: Record<string, unknown> = { last_refreshed_at: new Date().toISOString() };
    if (tokens.access_token) patch['access_token'] = tokens.access_token;
    if (tokens.expiry_date) patch['access_token_expires_at'] = new Date(tokens.expiry_date).toISOString();
    await sb.from('google_tokens').update(patch).eq('user_id', userId);
  });

  return { client, calendarId: row.becoming_calendar_id, tasklistId: row.becoming_tasklist_id ?? '' };
}

// ── Calendar events ──────────────────────────────────────────────────────────

export async function calendarLogEvent(userId: string, opts: {
  summary: string;
  date: string;
  description?: string;
  colorId?: string;
  refId?: string;   // log_event UUID for extended properties + sync-back
}): Promise<string | null> {
  const ctx = await authedClient(userId);
  if (!ctx) return null;

  const cal = google.calendar({ version: 'v3', auth: ctx.client });
  const res = await cal.events.insert({
    calendarId: ctx.calendarId,
    requestBody: {
      summary: opts.summary,
      description: opts.description ?? '',
      start: { date: opts.date },
      end: { date: opts.date },
      colorId: opts.colorId,
      extendedProperties: {
        private: {
          becoming: 'v1',
          kind: 'log',
          ...(opts.refId ? { refId: opts.refId } : {}),
        },
      },
    },
  });
  return res.data.id ?? null;
}

export async function calendarUpdateEvent(userId: string, eventId: string, opts: {
  summary?: string;
  description?: string;
  date?: string;
}): Promise<void> {
  const ctx = await authedClient(userId);
  if (!ctx) return;

  const cal = google.calendar({ version: 'v3', auth: ctx.client });
  const patch: Record<string, unknown> = {};
  if (opts.summary !== undefined) patch['summary'] = opts.summary;
  if (opts.description !== undefined) patch['description'] = opts.description;
  if (opts.date !== undefined) {
    patch['start'] = { date: opts.date };
    patch['end'] = { date: opts.date };
  }
  await cal.events.patch({ calendarId: ctx.calendarId, eventId, requestBody: patch });
}

export async function calendarDeleteEvent(userId: string, eventId: string): Promise<void> {
  const ctx = await authedClient(userId);
  if (!ctx) return;

  const cal = google.calendar({ version: 'v3', auth: ctx.client });
  await cal.events.delete({ calendarId: ctx.calendarId, eventId }).catch((err) => {
    // 404 = already gone, 410 = permanently deleted — both are fine
    if (err?.code === 404 || err?.code === 410) return;
    throw err;
  });
}

// ── Timed plan blocks + availability ────────────────────────────────────────

export async function calendarFreeBusy(userId: string, timeMin: string, timeMax: string, calendarIds: string[]): Promise<Array<{ start: string; end: string }> | null> {
  const ctx = await authedClient(userId);
  if (!ctx) return null;
  const cal = google.calendar({ version: 'v3', auth: ctx.client });
  const ids = calendarIds.length ? calendarIds : ['primary'];
  const res = await cal.freebusy.query({
    requestBody: { timeMin, timeMax, items: ids.map((id) => ({ id })) },
  });
  const out: Array<{ start: string; end: string }> = [];
  for (const c of Object.values(res.data.calendars ?? {})) {
    for (const b of c.busy ?? []) if (b.start && b.end) out.push({ start: b.start, end: b.end });
  }
  return out;
}

export async function calendarCreateBlock(userId: string, opts: {
  summary: string; startISO: string; endISO: string; timeZone: string; refId?: string;
}): Promise<string | null> {
  const ctx = await authedClient(userId);
  if (!ctx) return null;
  const cal = google.calendar({ version: 'v3', auth: ctx.client });
  const res = await cal.events.insert({
    calendarId: ctx.calendarId,
    requestBody: {
      summary: opts.summary,
      start: { dateTime: opts.startISO, timeZone: opts.timeZone },
      end: { dateTime: opts.endISO, timeZone: opts.timeZone },
      extendedProperties: { private: { becoming: 'v1', kind: 'block', ...(opts.refId ? { refId: opts.refId } : {}) } },
    },
  });
  return res.data.id ?? null;
}

export async function calendarPatchBlock(userId: string, eventId: string, opts: {
  summary?: string; startISO?: string; endISO?: string; timeZone?: string;
}): Promise<void> {
  const ctx = await authedClient(userId);
  if (!ctx) return;
  const cal = google.calendar({ version: 'v3', auth: ctx.client });
  const patch: Record<string, unknown> = {};
  if (opts.summary !== undefined) patch['summary'] = opts.summary;
  if (opts.startISO && opts.endISO) {
    patch['start'] = { dateTime: opts.startISO, timeZone: opts.timeZone };
    patch['end'] = { dateTime: opts.endISO, timeZone: opts.timeZone };
  }
  await cal.events.patch({ calendarId: ctx.calendarId, eventId, requestBody: patch });
}

// ── Tasks ────────────────────────────────────────────────────────────────────

export async function calendarAddTask(userId: string, opts: {
  title: string;
  date: string;
  tasklistId?: string;
}): Promise<string | null> {
  const ctx = await authedClient(userId);
  if (!ctx) return null;

  const tasks = google.tasks({ version: 'v1', auth: ctx.client });
  const tl = opts.tasklistId ?? ctx.tasklistId;
  if (!tl) return null;
  const res = await tasks.tasks.insert({
    tasklist: tl,
    requestBody: {
      title: opts.title,
      due: `${opts.date}T00:00:00.000Z`,
      notes: 'Added via Becoming',
    },
  });
  return res.data.id ?? null;
}

export async function calendarCompleteTask(userId: string, taskId: string, done: boolean): Promise<void> {
  const ctx = await authedClient(userId);
  if (!ctx) return;

  const tasks = google.tasks({ version: 'v1', auth: ctx.client });
  const tl = ctx.tasklistId;
  if (!tl) return;
  await tasks.tasks.patch({
    tasklist: tl,
    task: taskId,
    requestBody: { status: done ? 'completed' : 'needsAction' },
  });
}

export async function calendarDeleteTask(userId: string, taskId: string): Promise<void> {
  const ctx = await authedClient(userId);
  if (!ctx) return;

  const tasks = google.tasks({ version: 'v1', auth: ctx.client });
  const tl = ctx.tasklistId;
  if (!tl) return;
  await tasks.tasks.delete({ tasklist: tl, task: taskId }).catch((err) => {
    if (err?.code === 404 || err?.code === 410) return;
    throw err;
  });
}

// ── Sync-back ────────────────────────────────────────────────────────────────

export interface SyncChange {
  eventId: string;
  status: 'confirmed' | 'cancelled';
  summary: string | null;
  date: string | null;        // YYYY-MM-DD for all-day events
  refId: string | null;       // becoming.refId extended property
  kind: string | null;        // becoming.kind extended property
}

export async function calendarSyncChanges(userId: string, syncToken?: string | null): Promise<{ changes: SyncChange[]; nextSyncToken: string | null }> {
  const ctx = await authedClient(userId);
  if (!ctx) return { changes: [], nextSyncToken: null };

  const sb = serviceSupabase();

  // Resolve token: caller may pass one (for recursive retry); otherwise load from DB
  let token = syncToken !== undefined ? syncToken : null;
  if (syncToken === undefined) {
    const { data: tokenRow } = await sb
      .from('google_sync_tokens')
      .select('sync_token')
      .eq('user_id', userId)
      .maybeSingle();
    token = tokenRow?.sync_token ?? null;
  }

  const cal = google.calendar({ version: 'v3', auth: ctx.client });

  try {
    // Google disallows combining syncToken with privateExtendedProperty.
    // Use TypeScript filtering after fetching all pages.
    const allItems: Array<Record<string, unknown>> = [];
    let pageToken: string | undefined;
    let nextSyncToken: string | null = null;

    do {
      const res = await cal.events.list({
        calendarId: ctx.calendarId,
        showDeleted: true,
        ...(token ? { syncToken: token } : {}),
        ...(pageToken ? { pageToken } : {}),
      });
      allItems.push(...(res.data.items ?? []) as Array<Record<string, unknown>>);
      pageToken = res.data.nextPageToken ?? undefined;
      if (!pageToken) nextSyncToken = res.data.nextSyncToken ?? null;
    } while (pageToken);

    // Filter in TypeScript — only Becoming-tagged events
    type EventLike = { extendedProperties?: { private?: Record<string, string> } | null; id?: string; status?: string; summary?: string | null; start?: { date?: string } };
    const becomingItems = (allItems as EventLike[]).filter(
      (e) => (e.extendedProperties?.private ?? {})['becoming'] === 'v1',
    );

    if (nextSyncToken) {
      await sb.from('google_sync_tokens').upsert({
        user_id: userId, sync_token: nextSyncToken, updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });
    }

    const changes: SyncChange[] = becomingItems.map((e) => {
      const priv = (e.extendedProperties?.private ?? {}) as Record<string, string>;
      const startDate = e.start?.date ?? null;
      return {
        eventId: e.id ?? '',
        status: (e.status === 'cancelled' ? 'cancelled' : 'confirmed') as SyncChange['status'],
        summary: e.summary ?? null,
        date: startDate,
        refId: priv['refId'] ?? null,
        kind: priv['kind'] ?? null,
      };
    });

    return { changes, nextSyncToken };
  } catch (e: unknown) {
    // 410 Gone = sync token expired — clear token and retry with a full sync
    if ((e as { code?: number }).code === 410) {
      await sb.from('google_sync_tokens').delete().eq('user_id', userId);
      if (token !== null) {
        return calendarSyncChanges(userId, null);
      }
    }
    return { changes: [], nextSyncToken: null };
  }
}

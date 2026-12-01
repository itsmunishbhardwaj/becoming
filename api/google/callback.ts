import type { VercelRequest, VercelResponse } from '@vercel/node';
import { serviceSupabase } from '../_lib/supabase';
import { verifyState } from '../_lib/oauthState';
import { oauthClient, createBecomingCalendar, createBecomingTasklist } from '../_lib/google';
import { userTZ } from '../_lib/time';

function appOrigin(req: VercelRequest): string {
  const configured = process.env['APP_ORIGIN'];
  if (configured) return configured;
  const host = req.headers.host ?? 'localhost:3000';
  const proto = (req.headers['x-forwarded-proto'] as string) ?? 'https';
  return `${proto}://${host}`;
}

function redirect(res: VercelResponse, url: string): void {
  res.setHeader('Location', url);
  res.status(302).end();
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const code = typeof req.query['code'] === 'string' ? req.query['code'] : null;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : null;
  const errorParam = typeof req.query['error'] === 'string' ? req.query['error'] : null;
  const origin = appOrigin(req);

  if (errorParam) {
    redirect(res, `${origin}/settings?google=denied`);
    return;
  }
  if (!code || !state) {
    redirect(res, `${origin}/settings?google=invalid`);
    return;
  }

  const payload = verifyState(state);
  if (!payload) {
    redirect(res, `${origin}/settings?google=expired`);
    return;
  }

  try {
    const client = oauthClient();
    const { tokens } = await client.getToken(code);
    if (!tokens.refresh_token) {
      // Happens when user already granted consent previously without revoking.
      // We force prompt=consent in auth flow to avoid this, but surface a clear error.
      redirect(res, `${origin}/settings?google=no_refresh_token`);
      return;
    }
    client.setCredentials(tokens);

    const tz = await userTZ(payload.userId, serviceSupabase());
    const [calendarId, tasklistId] = await Promise.all([
      createBecomingCalendar(client, tz),
      createBecomingTasklist(client),
    ]);

    const supabase = serviceSupabase();
    const { error } = await supabase.from('google_tokens').upsert(
      {
        user_id: payload.userId,
        refresh_token: tokens.refresh_token,
        access_token: tokens.access_token ?? null,
        access_token_expires_at: tokens.expiry_date
          ? new Date(tokens.expiry_date).toISOString()
          : null,
        scope: tokens.scope ?? null,
        becoming_calendar_id: calendarId,
        becoming_tasklist_id: tasklistId,
        connected_at: new Date().toISOString(),
        last_refreshed_at: new Date().toISOString(),
        disconnected_at: null,
      },
      { onConflict: 'user_id' },
    );
    if (error) throw new Error(`google_tokens upsert: ${error.message}`);

    redirect(res, `${origin}/settings?google=connected`);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'oauth callback failed';
    console.error('[google/callback]', message);
    redirect(res, `${origin}/settings?google=error`);
  }
}

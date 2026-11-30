# Google Calendar sync — setup

Phase 1 ships OAuth + bootstrap: users can connect their Google account, and Becoming creates a dedicated `Becoming` calendar and tasklist in their Google account. No data flows yet — that's Phase 2.

## Prerequisites

### 1. Google Cloud project

1. Visit https://console.cloud.google.com/ and create (or select) a project.
2. Enable these APIs:
   - Google Calendar API
   - Google Tasks API
3. **OAuth consent screen** → External. Add scopes:
   - `.../auth/calendar`
   - `.../auth/calendar.events`
   - `.../auth/tasks`
   - `openid`, `email`
4. **Credentials** → Create OAuth 2.0 Client ID → Web application.
   - Authorized redirect URIs:
     - `http://localhost:3000/api/google/callback` (local)
     - `https://<your-vercel-domain>/api/google/callback` (prod)
5. Copy the client ID and client secret.

### 2. Supabase migration

Run `supabase/migrations/004_google_sync.sql` in the Supabase SQL Editor.

### 3. Environment variables

Add these in Vercel → Project → Settings → Environment Variables (and your local `.env.local`):

| Var | Example |
|---|---|
| `GOOGLE_CLIENT_ID` | `123…apps.googleusercontent.com` |
| `GOOGLE_CLIENT_SECRET` | `GOCSPX-…` |
| `GOOGLE_REDIRECT_URI` | `https://<vercel-domain>/api/google/callback` |
| `SUPABASE_URL` | `https://<project>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | (from Supabase → API → service_role) |
| `OAUTH_STATE_SECRET` | 32+ random bytes, e.g. `openssl rand -hex 32` |
| `APP_ORIGIN` (optional) | `https://becoming.app` — explicit redirect origin |

The service role key is never sent to the browser. Only Vercel Functions use it.

## How Phase 1 works

1. User signs in to Becoming (Supabase auth).
2. Goes to Settings → "Connect Google Calendar".
3. Browser hits `GET /api/google/start` with the Supabase JWT in `Authorization: Bearer <token>`.
4. Function verifies JWT, signs an HMAC state blob containing the user id, returns the Google OAuth URL.
5. User consents at Google; Google redirects to `/api/google/callback?code=…&state=…`.
6. Function verifies state signature + TTL, exchanges the code for `refresh_token` + `access_token`, then:
   - Creates a `Becoming` calendar via Calendar API.
   - Creates a `Becoming` tasklist via Tasks API.
   - Upserts `google_tokens` row in Supabase (service role).
7. Redirects back to `/settings?google=connected`.

## Disconnect

User clicks Disconnect → `POST /api/google/disconnect` → Function revokes the refresh token at Google and clears the stored token (keeps the row for history: `disconnected_at`, empty refresh_token, nulled calendar id stays so we don't recreate on reconnect — but does not bootstrap).

## Security notes

- `google_tokens` has RLS enabled with **no policies** → authenticated clients cannot read it. Only service role (used by the Functions) can access it.
- Clients poll connection state via `google_connection_status()` RPC — a `SECURITY DEFINER` function that returns only a boolean + timestamp for the current user.
- OAuth state is HMAC-signed with `OAUTH_STATE_SECRET` and expires after 10 minutes.
- `prompt=consent` is forced so we always get a refresh token.

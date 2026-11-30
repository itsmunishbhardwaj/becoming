import { createClient, SupabaseClient } from '@supabase/supabase-js';

let serviceClient: SupabaseClient | null = null;

export function serviceSupabase(): SupabaseClient {
  if (serviceClient) return serviceClient;
  const url = process.env['SUPABASE_URL'];
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  if (!url || !key) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY env vars');
  }
  serviceClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return serviceClient;
}

/**
 * Verify a Supabase user JWT (from the Authorization: Bearer header).
 * Returns the user id on success, null on failure.
 */
export async function userIdFromAuthHeader(authHeader: string | undefined): Promise<string | null> {
  if (!authHeader) return null;
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  const { data, error } = await serviceSupabase().auth.getUser(token);
  if (error || !data.user) return null;
  return data.user.id;
}

import { createHash, randomBytes } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { serviceSupabase } from './supabase';

export const API_KEY_PREFIX = 'bcg_';

export interface GeneratedApiKey {
  key: string;      // full plaintext key — show once, never store
  prefix: string;   // display prefix stored on the row
  hash: string;     // sha256 hex stored on the row
}

export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

export function generateApiKey(): GeneratedApiKey {
  const key = API_KEY_PREFIX + randomBytes(20).toString('hex'); // bcg_ + 40 hex chars
  return { key, prefix: key.slice(0, 12), hash: hashApiKey(key) };
}

export interface ApiKeyIdentity {
  userId: string;
  keyId: string;
}

/**
 * Resolve an API key to its owning user. Returns null for unknown or revoked keys.
 * Touches last_used_at (fire-and-forget) on success.
 */
export async function userIdFromApiKey(key: string, sb?: SupabaseClient): Promise<ApiKeyIdentity | null> {
  if (!key.startsWith(API_KEY_PREFIX)) return null;
  const client = sb ?? serviceSupabase();
  const { data, error } = await client
    .from('api_keys')
    .select('id,user_id,revoked_at')
    .eq('key_hash', hashApiKey(key))
    .maybeSingle();
  if (error || !data || data.revoked_at) return null;
  void Promise.resolve(
    client.from('api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', data.id as string),
  ).catch(() => undefined);
  return { userId: data.user_id as string, keyId: data.id as string };
}

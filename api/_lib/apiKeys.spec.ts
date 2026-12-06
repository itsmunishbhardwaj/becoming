import { describe, it, expect } from 'vitest';
import { generateApiKey, hashApiKey, userIdFromApiKey, API_KEY_PREFIX } from './apiKeys.js';

describe('generateApiKey', () => {
  it('creates a bcg_ key with matching prefix and hash', () => {
    const { key, prefix, hash } = generateApiKey();
    expect(key.startsWith(API_KEY_PREFIX)).toBe(true);
    expect(key.length).toBe(API_KEY_PREFIX.length + 40);
    expect(/^[0-9a-f]+$/.test(key.slice(API_KEY_PREFIX.length))).toBe(true);
    expect(prefix).toBe(key.slice(0, 12));
    expect(hash).toBe(hashApiKey(key));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('never generates the same key twice', () => {
    expect(generateApiKey().key).not.toBe(generateApiKey().key);
  });
});

describe('hashApiKey', () => {
  it('is deterministic', () => {
    expect(hashApiKey('bcg_abc')).toBe(hashApiKey('bcg_abc'));
    expect(hashApiKey('bcg_abc')).not.toBe(hashApiKey('bcg_abd'));
  });
});

function fakeSb(row: { id: string; user_id: string; revoked_at: string | null } | null, error = false) {
  const updates: unknown[] = [];
  const chain = {
    select: () => chain,
    update: (v: unknown) => { updates.push(v); return chain; },
    eq: () => chain,
    maybeSingle: () => Promise.resolve({ data: error ? null : row, error: error ? { message: 'db down' } : null }),
  };
  return { client: { from: () => chain }, updates };
}

describe('userIdFromApiKey', () => {
  it('rejects keys without the bcg_ prefix before hitting the db', async () => {
    const { client } = fakeSb({ id: 'k1', user_id: 'u1', revoked_at: null });
    expect(await userIdFromApiKey('sk-whatever', client as never)).toBeNull();
  });

  it('resolves a live key to its user and touches last_used_at', async () => {
    const { client, updates } = fakeSb({ id: 'k1', user_id: 'u1', revoked_at: null });
    const id = await userIdFromApiKey('bcg_live', client as never);
    expect(id).toEqual({ userId: 'u1', keyId: 'k1' });
    expect(updates.length).toBe(1);
  });

  it('rejects a revoked key', async () => {
    const { client, updates } = fakeSb({ id: 'k1', user_id: 'u1', revoked_at: '2026-01-01T00:00:00Z' });
    expect(await userIdFromApiKey('bcg_dead', client as never)).toBeNull();
    expect(updates.length).toBe(0);
  });

  it('rejects an unknown key and db errors', async () => {
    const unknown = fakeSb(null);
    expect(await userIdFromApiKey('bcg_nope', unknown.client as never)).toBeNull();
    const broken = fakeSb(null, true);
    expect(await userIdFromApiKey('bcg_nope', broken.client as never)).toBeNull();
  });
});

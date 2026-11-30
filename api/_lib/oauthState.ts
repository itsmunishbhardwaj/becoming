import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const STATE_TTL_SECONDS = 10 * 60;

function secret(): string {
  const s = process.env['OAUTH_STATE_SECRET'];
  if (!s) throw new Error('Missing OAUTH_STATE_SECRET env var');
  return s;
}

function b64url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input) : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(input: string): Buffer {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  return Buffer.from(input.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

export interface StatePayload {
  userId: string;
  nonce: string;
  issuedAt: number;
}

export function signState(userId: string): string {
  const payload: StatePayload = {
    userId,
    nonce: randomBytes(12).toString('hex'),
    issuedAt: Math.floor(Date.now() / 1000),
  };
  const body = b64url(JSON.stringify(payload));
  const sig = b64url(createHmac('sha256', secret()).update(body).digest());
  return `${body}.${sig}`;
}

export function verifyState(state: string): StatePayload | null {
  const parts = state.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = createHmac('sha256', secret()).update(body).digest();
  const actual = fromB64url(sig);
  if (expected.length !== actual.length) return null;
  if (!timingSafeEqual(expected, actual)) return null;
  const payload = JSON.parse(fromB64url(body).toString('utf8')) as StatePayload;
  if (Math.floor(Date.now() / 1000) - payload.issuedAt > STATE_TTL_SECONDS) return null;
  return payload;
}

// The coach's own checkout and its webhook, and their own domain.
//
// These live in _lib and are reached through the existing /api/agent catch-all,
// because the Hobby plan allows twelve serverless functions and the repo
// already has twelve. Routes:
//
//   POST /api/agent/pay/checkout   { coachId, clientId? }  -> { url }
//   POST /api/agent/pay/webhook?c=<coachId>                -> { received: true }
//   POST /api/agent/pay/domain     { coachId, domain }     -> { attached, verified, instructions }
//
// The coach's Stripe secret is read from Vault by a service-role-only function;
// it never reaches a browser. The webhook is signed with the coach's own
// signing secret, which is why the coach id is in the URL.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { serviceSupabase } from './supabase';

const STRIPE = 'https://api.stripe.com/v1';

function form(body: Record<string, string | number | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(body)) {
    if (v !== undefined && v !== '') p.append(k, String(v));
  }
  return p.toString();
}

async function stripe(path: string, secret: string, body: Record<string, string | number | undefined>) {
  const res = await fetch(`${STRIPE}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form(body),
  });
  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    const err = json['error'] as { message?: string } | undefined;
    throw new Error(err?.message ?? `Stripe ${res.status}`);
  }
  return json;
}

/** Is this a path this module owns? */
export function ownsPaymentsPath(path: string[]): boolean {
  return path[0] === 'pay';
}

export async function handlePayments(
  req: VercelRequest,
  res: VercelResponse,
  path: string[],
): Promise<void> {
  const action = path[1];
  const sb = serviceSupabase();

  if (action === 'checkout' && req.method === 'POST') {
    const body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body) as {
      coachId?: string;
      clientId?: string;
      origin?: string;
    };
    const coachId = body.coachId;
    if (!coachId) {
      res.status(400).json({ error: 'coachId is required' });
      return;
    }

    const { data: secret } = await sb.rpc('coach_payment_secret', { c: coachId });
    if (!secret) {
      res.status(409).json({ error: 'This coach has not connected payments.' });
      return;
    }
    const { data: row } = await sb
      .from('coach_payments')
      .select('currency, price_cents, price_label')
      .eq('coach_id', coachId)
      .maybeSingle();
    const price = (row as { price_cents?: number | null } | null)?.price_cents ?? null;
    if (!price) {
      res.status(409).json({ error: 'This coach has not set a price.' });
      return;
    }

    const origin = body.origin ?? 'https://becoming-s3-l.vercel.app';
    try {
      const session = await stripe('/checkout/sessions', String(secret), {
        mode: 'subscription',
        'line_items[0][quantity]': 1,
        'line_items[0][price_data][currency]': (row as { currency?: string }).currency ?? 'usd',
        'line_items[0][price_data][unit_amount]': price,
        'line_items[0][price_data][recurring][interval]': 'month',
        'line_items[0][price_data][product_data][name]': 'Coaching program',
        'metadata[coach_id]': coachId,
        'metadata[client_id]': body.clientId ?? '',
        'subscription_data[metadata][coach_id]': coachId,
        'subscription_data[metadata][client_id]': body.clientId ?? '',
        success_url: `${origin}/today?paid=1`,
        cancel_url: `${origin}/today?paid=0`,
      });
      res.status(200).json({ url: session['url'] ?? null });
    } catch (e) {
      res.status(502).json({ error: String((e as Error).message) });
    }
    return;
  }

  if (action === 'webhook' && req.method === 'POST') {
    const coachId = String(req.query['c'] ?? '');
    if (!coachId) {
      res.status(400).json({ error: 'missing coach' });
      return;
    }
    const { data: whSecret } = await sb.rpc('coach_webhook_secret', { c: coachId });
    if (!whSecret) {
      res.status(409).json({ error: 'This coach has no webhook secret.' });
      return;
    }

    const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {});
    const header = String(req.headers['stripe-signature'] ?? '');
    const parts = new Map(header.split(',').map((kv) => kv.split('=') as [string, string]));
    const timestamp = parts.get('t');
    const signature = parts.get('v1');
    if (!timestamp || !signature) {
      res.status(400).json({ error: 'unsigned' });
      return;
    }
    const expected = createHmac('sha256', String(whSecret)).update(`${timestamp}.${raw}`).digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signature, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      res.status(400).json({ error: 'bad signature' });
      return;
    }

    const event = JSON.parse(raw) as {
      type?: string;
      data?: { object?: { id?: string; amount_total?: number; currency?: string; metadata?: Record<string, string> } };
    };
    if (event.type === 'checkout.session.completed') {
      const o = event.data?.object ?? {};
      await sb.rpc('coach_record_payment', {
        p_coach: coachId,
        p_client: o.metadata?.['client_id'] || null,
        p_amount: o.amount_total ?? 0,
        p_currency: o.currency ?? 'usd',
        p_session: o.id ?? null,
      });
    }
    res.status(200).json({ received: true });
    return;
  }

  if (action === 'domain' && req.method === 'POST') {
    const body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body) as {
      coachId?: string;
      domain?: string;
    };
    const domain = (body.domain ?? '').trim().toLowerCase();
    if (!body.coachId || !domain) {
      res.status(400).json({ error: 'coachId and domain are required' });
      return;
    }
    const token = process.env['VERCEL_TOKEN'];
    const project = process.env['VERCEL_PROJECT_ID'];
    if (!token || !project) {
      res.status(501).json({
        error: 'Custom domains need VERCEL_TOKEN and VERCEL_PROJECT_ID set for this deployment.',
        instructions: `Point a CNAME for ${domain} at cname.vercel-dns.com, then ask for the domain to be added to the project.`,
      });
      return;
    }
    try {
      const r = await fetch(`https://api.vercel.com/v10/projects/${project}/domains`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: domain }),
      });
      const json = (await r.json()) as Record<string, unknown>;
      if (!r.ok) {
        res.status(502).json({ error: String(json['error'] ?? `Vercel ${r.status}`) });
        return;
      }
      res.status(200).json({
        attached: true,
        verified: Boolean(json['verified']),
        instructions: `Point a CNAME for ${domain} at cname.vercel-dns.com if you have not already.`,
      });
    } catch (e) {
      res.status(502).json({ error: String((e as Error).message) });
    }
    return;
  }

  res.status(404).json({ error: 'not found' });
}

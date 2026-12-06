import type { VercelRequest, VercelResponse } from '@vercel/node';
import { userIdFromAuthHeader } from '../_lib/supabase';
import { isPlanAction, runPlanAction, PlannerError } from '../_lib/planner/index';

/**
 * POST /api/plan  { action, ...params }
 * Same implementation Carter's planning tools use. Auth: Supabase user JWT.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }
  const userId = await userIdFromAuthHeader(req.headers['authorization'] as string | undefined);
  if (!userId) { res.status(401).json({ error: 'Unauthorized' }); return; }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const action = body['action'];
  if (typeof action !== 'string' || !isPlanAction(action)) { res.status(400).json({ error: 'Unknown action' }); return; }
  try {
    const result = await runPlanAction(action, body, userId);
    res.status(200).json({ ok: true, result });
  } catch (err) {
    if (err instanceof PlannerError) { res.status(422).json({ ok: false, error: err.message }); return; }
    console.error('[plan]', action, err);
    res.status(500).json({ ok: false, error: 'Something went wrong.' });
  }
}

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleAgentApi } from '../_lib/agentApi';
import { handlePayments, ownsPaymentsPath } from '../_lib/payments';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const raw = req.query['path'];
  const path = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split('/') : [];
  if (ownsPaymentsPath(path)) {
    return handlePayments(req, res, path);
  }
  return handleAgentApi(req, res);
}

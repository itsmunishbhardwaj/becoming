import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleAgentApi } from '../_lib/agentApi';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  return handleAgentApi(req, res);
}

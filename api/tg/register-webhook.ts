import type { VercelRequest, VercelResponse } from '@vercel/node';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).end();
    return;
  }

  const secret = req.headers['x-cron-secret'];
  if (!secret || secret !== process.env['CRON_SECRET']) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const botToken = process.env['TELEGRAM_BOT_TOKEN'];
  const webhookSecret = process.env['TELEGRAM_WEBHOOK_SECRET'];
  const origin = process.env['APP_ORIGIN'] ?? 'https://becoming-virid.vercel.app';

  if (!botToken || !webhookSecret) {
    res.status(500).json({ error: 'TELEGRAM_BOT_TOKEN or TELEGRAM_WEBHOOK_SECRET not set' });
    return;
  }

  const webhookUrl = `${origin}/api/tg/webhook`;

  const response = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: webhookUrl, secret_token: webhookSecret }),
  });

  const data = await response.json();
  res.status(200).json({ webhookUrl, telegram: data });
}

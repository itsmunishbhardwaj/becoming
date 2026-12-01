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
  if (!botToken) {
    res.status(500).json({ error: 'TELEGRAM_BOT_TOKEN not set' });
    return;
  }

  const response = await fetch(`https://api.telegram.org/bot${botToken}/deleteWebhook`, {
    method: 'POST',
  });

  const data = await response.json();
  res.status(200).json({ telegram: data });
}

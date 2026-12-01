import OpenAI from 'openai';
import { serviceSupabase } from '../supabase.js';
import type { CaptureResult, Sb } from './types.js';

// Pure: split rawText into clauses, return those not covered by any span.
export function coverageCheck(rawText: string, spans: string[]): string[] {
  const clauses = rawText
    .split(/,|;|\n/)
    .map((c) => c.trim())
    .filter(Boolean);

  const lowerSpans = spans.map((s) => s.toLowerCase());

  return clauses.filter(
    (clause) => !lowerSpans.some((span) => clause.toLowerCase().includes(span)),
  );
}

export async function captureItems(
  userId: string,
  rawText: string,
  sb: Sb,
): Promise<CaptureResult> {
  const captureId = crypto.randomUUID();

  // Save-first: one unsorted item in case LLM fails
  const { data: fallbackRow, error: fallbackErr } = await sb
    .from('mind_items')
    .insert({
      user_id: userId,
      raw_text: rawText,
      title: rawText.slice(0, 120),
      kind: 'unsorted',
      status: 'captured',
      capture_id: captureId,
    })
    .select('id')
    .single();

  if (fallbackErr) throw fallbackErr;
  const fallbackId = (fallbackRow as { id: string }).id;

  // Try LLM split
  let splitItems: Array<{ title: string; span: string }>;
  try {
    const apiKey = process.env['CARTER_LLM_API_KEY'];
    if (!apiKey) throw new Error('CARTER_LLM_API_KEY not set');
    const baseURL = process.env['CARTER_LLM_BASE_URL'] ?? 'https://api.openai.com/v1';
    const model = process.env['CARTER_LLM_MODEL'] ?? 'openai/gpt-oss-120b';

    const client = new OpenAI({ apiKey, baseURL });
    const res = await client.chat.completions.create({
      model,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: 'Return JSON { "items": [{"title": "...", "span": "..."}] }. ' +
            'title: short, starts with an action verb. ' +
            'span: exact substring copied verbatim from the user text — copy-paste, do not paraphrase. ' +
            'One item per distinct thing to do or remember.',
        },
        { role: 'user', content: rawText },
      ],
    });

    const parsed = JSON.parse(res.choices[0]?.message?.content ?? '{}') as {
      items?: Array<{ title: string; span: string }>;
    };
    if (!Array.isArray(parsed.items) || parsed.items.length === 0) throw new Error('empty items');
    splitItems = parsed.items;
  } catch {
    // LLM down or parse failure — keep the fallback row
    return {
      items: [{ id: fallbackId, title: rawText.slice(0, 120), kind: 'unsorted' }],
      duplicates: [],
      llmDown: true,
    };
  }

  // Coverage check — add uncovered clauses
  const uncovered = coverageCheck(rawText, splitItems.map((i) => i.span));
  for (const clause of uncovered) {
    splitItems.push({ title: clause, span: clause });
  }

  // Delete fallback row then batch-insert all items atomically
  await sb.from('mind_items').delete().eq('id', fallbackId);

  const rows = splitItems.map((item) => ({
    user_id: userId,
    raw_text: rawText,
    title: item.title.slice(0, 120),
    kind: 'unsorted' as const,
    status: 'captured' as const,
    capture_id: captureId,
  }));

  const { data: batchRows, error: batchErr } = await sb
    .from('mind_items')
    .insert(rows)
    .select('id,title');
  if (batchErr) throw batchErr;

  const inserted = (batchRows ?? []).map((row) => ({
    id: (row as { id: string }).id,
    title: (row as { title: string }).title,
    kind: 'unsorted' as const,
  }));

  // Duplicate check via pg_trgm RPC — non-fatal if unavailable
  const duplicates: CaptureResult['duplicates'] = [];
  try {
    for (const item of inserted) {
      const { data: similar } = await sb.rpc('find_similar_items', {
        p_user_id: userId,
        p_title: item.title,
        p_threshold: 0.6,
      });
      for (const sim of (similar ?? []) as Array<{ id: string; title: string; similarity: number }>) {
        if (sim.id !== item.id) {
          duplicates.push({ title: item.title, existingId: sim.id, similarity: sim.similarity });
        }
      }
    }
  } catch {
    // pg_trgm unavailable or RPC error — skip dedup, items are saved
  }

  return { items: inserted, duplicates, llmDown: false };
}

import type { MindItem, Sb } from './types.js';

export interface RecallPage {
  ready: MindItem[];
  needsFinishLine: MindItem[];
  mightBeGoal: MindItem[];
  total: number;
  page: number;
}

export function groupItems(items: MindItem[]): Omit<RecallPage, 'total' | 'page'> {
  const active = items.filter(
    (i) => !['released', 'done', 'became_goal'].includes(i.status),
  );
  const ready = active.filter((i) => i.status === 'ready');
  const mightBeGoal = active.filter(
    (i) => i.status !== 'ready' && (i.kind === 'goal_seed' || i.kind === 'habit'),
  );
  const mightBeGoalIds = new Set(mightBeGoal.map((i) => i.id));
  const needsFinishLine = active.filter(
    (i) => i.status !== 'ready' && !mightBeGoalIds.has(i.id) && i.kind !== 'note',
  );
  return { ready, needsFinishLine, mightBeGoal };
}

export async function recallItems(
  userId: string,
  opts: { query?: string; page?: number },
  sb: Sb,
): Promise<RecallPage> {
  const page = opts.page ?? 1;
  const pageSize = 10;
  const offset = (page - 1) * pageSize;

  let query = sb
    .from('mind_items')
    .select('*', { count: 'exact' })
    .eq('user_id', userId)
    .not('status', 'in', '("released","done","became_goal")')
    .order('updated_at', { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (opts.query) {
    query = query.ilike('title', `%${opts.query}%`);
  }

  const { data, count } = await query;
  const items = (data ?? []) as MindItem[];
  const groups = groupItems(items);

  return { ...groups, total: count ?? 0, page };
}

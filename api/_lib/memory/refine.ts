import type { MindItem, MindItemKind, Sb } from './types.js';

export interface ValidationResult {
  ready: boolean;
  gap: string | null;
}

const VAGUE_PHRASES = [
  'work on', 'improve', 'better', 'make progress', 'try to',
  'look into', 'think about', 'figure out',
];

const ACTION_VERBS = new Set([
  'send', 'write', 'call', 'fix', 'build', 'create', 'complete', 'submit',
  'book', 'schedule', 'renew', 'read', 'review', 'buy', 'cancel', 'update',
  'deploy', 'merge', 'file', 'record', 'test', 'check', 'clean', 'finish',
  'pay', 'install', 'email', 'reply', 'draft', 'upload', 'download', 'delete',
  'add', 'remove', 'move', 'copy', 'print', 'sign', 'confirm', 'approve',
  'research', 'investigate', 'debug', 'refactor', 'migrate', 'backup',
  'register', 'apply', 'contact', 'visit', 'meet', 'attend', 'prepare',
  'list', 'publish', 'launch', 'ship', 'release', 'close', 'open', 'get',
  'set', 'change', 'edit', 'revise', 'return', 'pick', 'drop', 'collect',
]);

const REPEAT_PATTERN = /every\s+day|daily|each\s+morning|each\s+week|every\s+week|every\s+morning|regularly/i;
const GOAL_SEED_PATTERN = /^(become|be a\b|be an\b|want to be|i am a|i want to)/i;

export function classifyItem(
  title: string,
  doneWhen: string | null,
  estimateMin: number | null,
): MindItemKind {
  if (GOAL_SEED_PATTERN.test(title)) return 'goal_seed';
  if (REPEAT_PATTERN.test(title)) return 'habit';
  if (estimateMin !== null && estimateMin > 120) return 'project';
  if (doneWhen !== null && estimateMin !== null && estimateMin <= 120) return 'task';
  return 'unsorted';
}

export function validateReady(item: {
  title: string;
  done_when: string | null;
  estimate_min: number | null;
}): ValidationResult {
  if (!item.done_when) {
    return { ready: false, gap: 'What does done look like? Add a finish line a third person could check.' };
  }

  const doneWhenLower = item.done_when.toLowerCase();
  if (VAGUE_PHRASES.some((p) => doneWhenLower.includes(p))) {
    return { ready: false, gap: 'That finish line is vague. What specifically will exist or happen?' };
  }

  if (item.estimate_min === null) {
    return { ready: false, gap: 'How long will this take? Add an estimate (5–120 min).' };
  }

  if (item.estimate_min > 120) {
    return { ready: false, gap: "That's over 120 min — probably a project. Break it into steps." };
  }

  const firstWord = item.title.split(/\s+/)[0]?.toLowerCase() ?? '';
  if (!ACTION_VERBS.has(firstWord)) {
    return { ready: false, gap: 'Title should start with an action verb (e.g. "Send", "Fix", "Call").' };
  }

  return { ready: true, gap: null };
}

export async function refineItem(
  userId: string,
  itemId: string,
  patch: Partial<Pick<MindItem, 'kind' | 'done_when' | 'estimate_min' | 'title'>>,
  sb: Sb,
): Promise<MindItem> {
  const update: Record<string, unknown> = { ...patch, updated_at: new Date().toISOString() };

  // Auto-promote to ready if validation passes
  if (patch.done_when !== undefined || patch.estimate_min !== undefined || patch.title !== undefined) {
    // Fetch current row to merge
    const { data: current } = await sb
      .from('mind_items')
      .select('title,done_when,estimate_min')
      .eq('user_id', userId)
      .eq('id', itemId)
      .maybeSingle();
    if (current) {
      const currentItem = current as MindItem;
      const closedStatuses = ['released', 'done', 'became_goal'] as const;
      if (!closedStatuses.includes(currentItem.status as typeof closedStatuses[number])) {
        const merged = {
          title: (patch.title ?? currentItem.title) as string,
          done_when: patch.done_when !== undefined ? patch.done_when : currentItem.done_when,
          estimate_min: patch.estimate_min !== undefined ? patch.estimate_min : currentItem.estimate_min,
        };
        const result = validateReady(merged);
        if (result.ready) update['status'] = 'ready';
      }
    }
  }

  const { data, error } = await sb
    .from('mind_items')
    .update(update)
    .eq('user_id', userId)
    .eq('id', itemId)
    .select()
    .single();

  if (error) throw error;
  return data as MindItem;
}

export async function getOpenSession(
  userId: string,
  sb: Sb,
): Promise<{ id: string; kind: string; state: Record<string, unknown> } | null> {
  const { data } = await sb
    .from('carter_sessions')
    .select('id,kind,state')
    .eq('user_id', userId)
    .eq('status', 'open')
    .maybeSingle();
  if (!data) return null;
  return data as { id: string; kind: string; state: Record<string, unknown> };
}

export async function upsertSession(
  userId: string,
  kind: string,
  state: Record<string, unknown>,
  sb: Sb,
): Promise<void> {
  const existing = await getOpenSession(userId, sb);
  if (existing) {
    await sb
      .from('carter_sessions')
      .update({ kind, state, updated_at: new Date().toISOString() })
      .eq('id', existing.id);
    return;
  }
  const { error } = await sb
    .from('carter_sessions')
    .insert({ user_id: userId, kind, state, status: 'open' });
  if (error) {
    // 23505 = unique_violation — another session opened concurrently; update it
    if ((error as { code?: string }).code === '23505') {
      const race = await getOpenSession(userId, sb);
      if (race) {
        await sb
          .from('carter_sessions')
          .update({ kind, state, updated_at: new Date().toISOString() })
          .eq('id', race.id);
        return;
      }
    }
    throw error;
  }
}

export async function closeSession(userId: string, sb: Sb): Promise<void> {
  await sb
    .from('carter_sessions')
    .update({ status: 'done', updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('status', 'open');
}

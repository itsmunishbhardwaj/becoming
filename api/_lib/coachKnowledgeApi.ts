// The coach's half of the API: their material, their voice, and the brief.
//
// Three routes behind /api/agent (the Hobby plan's single catch-all function):
//   /api/agent/knowledge  the coach's sources: list, add, re-read, remove
//   /api/agent/persona    the coach's voice: read and save
//   /api/agent/brief      one client's between-session brief, facts and summary
//
// Auth is the signed-in user's Supabase JWT. The server holds the service role,
// which bypasses Row Level Security, so every handler checks ownership in code
// before it reads or writes anything: a coach may only touch their own tenant.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { serviceSupabase, userIdFromAuthHeader } from './supabase';
import { ingestSource, indexMode, type KnowledgeSourceRow } from './knowledge';
import { loadPersona, normalisePersonaInput } from './persona';
import { briefSummary, clientBrief } from './brief';

async function myCoachId(sb: any, userId: string): Promise<string | null> {
  const { data } = await sb.from('coaches').select('id').eq('owner_id', userId).maybeSingle();
  return (data as { id?: string } | null)?.id ?? null;
}

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

function fail(res: VercelResponse, status: number, error: string): void {
  res.status(status).json({ ok: false, error });
}

// ── /api/agent/knowledge ───────────────────────────────────────────────────

export async function handleKnowledge(req: VercelRequest, res: VercelResponse): Promise<void> {
  const userId = await userIdFromAuthHeader(req.headers['authorization'] as string | undefined);
  if (!userId) return fail(res, 401, 'Unauthorized');
  const sb = serviceSupabase();
  const coachId = await myCoachId(sb, userId);
  if (!coachId) return fail(res, 403, 'Only a coach can manage their material.');
  const q = req.query as Record<string, string | string[] | undefined>;

  if (req.method === 'GET') {
    const { data, error } = await sb
      .from('coach_knowledge_sources')
      .select('id,title,kind,status,error,chars,chunks,bytes,mime_type,storage_path,source_url,created_at,updated_at')
      .eq('coach_id', coachId)
      .order('created_at', { ascending: false });
    if (error) return fail(res, 500, error.message);
    res.status(200).json({ ok: true, sources: data ?? [], index_mode: indexMode() });
    return;
  }

  if (req.method === 'POST') {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const id = one(q['id']);

    // Re-read an existing source (after a file was replaced, or a link changed).
    if (id) {
      const row = await ingestSource(sb, coachId, id, { bucket: typeof body['bucket'] === 'string' ? body['bucket'] : undefined });
      if (!row) return fail(res, 404, 'No such source.');
      res.status(200).json({ ok: row.status !== 'failed', source: row, index_mode: indexMode() });
      return;
    }

    const title = typeof body['title'] === 'string' ? body['title'].trim().slice(0, 160) : '';
    const kindRaw = typeof body['kind'] === 'string' ? body['kind'] : 'document';
    const kind = ['document', 'link', 'note', 'lesson', 'transcript'].includes(kindRaw) ? kindRaw : 'document';
    const url = typeof body['url'] === 'string' ? body['url'].trim() : '';
    const storagePath = typeof body['storage_path'] === 'string' ? body['storage_path'].trim() : '';
    const text = typeof body['text'] === 'string' ? body['text'] : '';
    const mimeType = typeof body['mime_type'] === 'string' ? body['mime_type'] : null;
    const bucket = typeof body['bucket'] === 'string' ? body['bucket'] : undefined;

    if (!title) return fail(res, 400, 'A title is required.');
    if (!url && !storagePath && !text.trim()) return fail(res, 400, 'Add a file, a link or some text.');
    if (url && !/^https?:\/\//i.test(url)) return fail(res, 400, 'The link must start with http or https.');

    const { data: inserted, error } = await sb
      .from('coach_knowledge_sources')
      .insert({
        coach_id: coachId,
        title,
        kind: kind === 'document' && text.trim() && !url && !storagePath ? 'note' : kind,
        storage_path: storagePath || null,
        source_url: url || null,
        mime_type: mimeType,
        status: 'queued',
        meta: text.trim() ? { text: text.slice(0, 200_000), ...(bucket ? { bucket } : {}) } : bucket ? { bucket } : {},
      })
      .select('id')
      .maybeSingle();
    if (error || !inserted) return fail(res, 500, error?.message ?? 'Could not save the source.');

    const row = await ingestSource(sb, coachId, (inserted as { id: string }).id, { bucket });
    res.status(row && row.status !== 'failed' ? 201 : 200).json({
      ok: row?.status === 'ready',
      source: row,
      index_mode: indexMode(),
    });
    return;
  }

  if (req.method === 'DELETE') {
    const id = one(q['id']);
    if (!id) return fail(res, 400, 'Missing id');
    const { error } = await sb.from('coach_knowledge_sources').delete().eq('id', id).eq('coach_id', coachId);
    if (error) return fail(res, 500, error.message);
    res.status(200).json({ ok: true });
    return;
  }

  fail(res, 405, 'Method not allowed');
}

// ── /api/agent/persona ─────────────────────────────────────────────────────

export async function handlePersona(req: VercelRequest, res: VercelResponse): Promise<void> {
  const userId = await userIdFromAuthHeader(req.headers['authorization'] as string | undefined);
  if (!userId) return fail(res, 401, 'Unauthorized');
  const sb = serviceSupabase();
  const coachId = await myCoachId(sb, userId);
  if (!coachId) return fail(res, 403, 'Only a coach has a persona.');

  if (req.method === 'GET') {
    const persona = await loadPersona(sb, coachId);
    res.status(200).json({ ok: true, persona });
    return;
  }

  if (req.method === 'PUT' || req.method === 'POST') {
    const patch = normalisePersonaInput(req.body);
    const { data, error } = await sb
      .from('coach_personas')
      .upsert({ coach_id: coachId, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'coach_id' })
      .select('*')
      .maybeSingle();
    if (error) return fail(res, 500, error.message);
    res.status(200).json({ ok: true, persona: data });
    return;
  }

  fail(res, 405, 'Method not allowed');
}

// ── /api/agent/brief ───────────────────────────────────────────────────────

export async function handleBrief(req: VercelRequest, res: VercelResponse): Promise<void> {
  const userId = await userIdFromAuthHeader(req.headers['authorization'] as string | undefined);
  if (!userId) return fail(res, 401, 'Unauthorized');
  const sb = serviceSupabase();
  const coachId = await myCoachId(sb, userId);
  if (!coachId) return fail(res, 403, 'Only a coach sees a client brief.');
  const q = req.query as Record<string, string | string[] | undefined>;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const clientId = one(q['client_id']) || (typeof body['client_id'] === 'string' ? body['client_id'] : '');
  if (!clientId) return fail(res, 400, 'client_id is required');

  const facts = await clientBrief(sb, coachId, clientId);
  if (!facts) return fail(res, 404, 'That client is not on your program.');

  const force = req.method === 'POST' && body['regenerate'] === true;
  const { summary, source } = await briefSummary(sb, coachId, clientId, facts, { force });
  res.status(200).json({ ok: true, facts, summary, summary_source: source });
}

export type { KnowledgeSourceRow };

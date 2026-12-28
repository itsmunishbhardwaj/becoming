// Data access for the coaching layer — the tables in
// supabase/migrations/020–023. Every call returns null / [] rather than
// throwing, so a screen with no tenant and no network still draws its sample
// state instead of breaking.

import { supabase } from './supabase';
import { environment } from '../../environments/environment';
import { CONTENT_BUCKET, contentPath, libraryKind, type ContentFolder, type LibraryKind } from './coachContent';
import { DEFAULT_BRAND, EXAM, WIDGETS, type Brand, type WidgetKey } from './brand';
import { MODULES } from './coach';
import { moduleQuizPaper, moduleQuizQuestions } from './seedQuiz';

export interface Tenant {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  headline: string;
  bio: string;
  credentials: string[];
  focus: string[];
  booking_url: string;
  contact_email: string;
  contact_phone: string;
  brand: Brand;
  invite_code: string;
  program_name: string;
}

export interface ClientRow {
  id: string;
  coach_id: string;
  client_id: string | null;
  email: string | null;
  name: string;
  status: 'invited' | 'active' | 'paused' | 'ended';
  goal: string;
  invited_at: string;
  joined_at: string | null;
}

export interface ProgramRow {
  id: string;
  coach_id: string;
  name: string;
  blurb: string;
  weeks: number | null;
}

export interface ModuleRow {
  id: string;
  program_id: string;
  title: string;
  blurb: string;
  position: number;
  unlocks_week: number | null;
}

export interface LessonRow {
  id: string;
  module_id: string;
  title: string;
  kind: 'video' | 'reading' | 'practice' | 'worksheet';
  body: string;
  video_url: string | null;
  duration_min: number | null;
  position: number;
  /** The lesson's own file in the coach-content bucket (migration 026). */
  storage_path?: string | null;
  file_name?: string;
  mime_type?: string;
  size_bytes?: number;
  /** Drip: days after joining, or after another lesson is finished. */
  unlocks_day?: number | null;
  unlocks_after_lesson?: string | null;
}

export interface ThreadRow {
  id: string;
  coach_id: string;
  client_id: string;
  last_message_at: string;
}

export interface MessageRow {
  id: string;
  thread_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
}

export interface AssessmentRow {
  id: string;
  coach_id: string;
  program_id: string | null;
  module_id: string | null;
  kind: 'quiz' | 'exam';
  title: string;
  minutes: number | null;
  pass_mark: number;
}

export interface QuestionRow {
  id: string;
  assessment_id: string;
  position: number;
  prompt: string;
  options: string[];
  correct_index: number;
  topic: string;
  explanation: string;
}

export interface AttemptRow {
  id: string;
  assessment_id: string;
  client_id: string;
  score: number | null;
  max_score: number | null;
  passed: boolean | null;
  submitted_at: string | null;
}

/** The exam in the shape the screens already draw. */
export interface ExamView {
  id: string;
  title: string;
  minutes: number;
  passMark: number;
  questions: { question: string; options: string[]; correct: number; topic: string }[];
}

export async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || 'coach'}-${suffix}`;
}

export function brandFrom(raw: unknown): Brand {
  const stored = (raw ?? {}) as Partial<Brand>;
  return {
    ...DEFAULT_BRAND,
    ...stored,
    widgets: { ...DEFAULT_BRAND.widgets, ...(stored.widgets ?? {}) },
  };
}

// ── The coach's own tenant ─────────────────────────────────────────────────

export async function myTenant(): Promise<Tenant | null> {
  const me = await currentUserId();
  if (!me) return null;
  const { data, error } = await supabase
    .from('coaches')
    .select('*')
    .eq('owner_id', me)
    .maybeSingle();
  if (error || !data) return null;
  return { ...(data as Tenant), brand: brandFrom((data as Tenant).brand) };
}

export interface TenantInput {
  name: string;
  headline: string;
  bio: string;
  credentials: string[];
  focus: string[];
  bookingUrl: string;
  email: string;
  phone: string;
  brand: Brand;
  programName: string;
}

/** Create the coach's tenant, or update the one they already have. */
export async function saveTenant(input: TenantInput): Promise<Tenant | null> {
  const me = await currentUserId();
  if (!me) return null;

  const row = {
    owner_id: me,
    name: input.name || 'Your name',
    headline: input.headline,
    bio: input.bio,
    credentials: input.credentials,
    focus: input.focus,
    booking_url: input.bookingUrl,
    contact_email: input.email,
    contact_phone: input.phone,
    brand: input.brand,
    // A blank code is not a code: the database gives the tenant a generated one
    // (COACH-XXXXXX) rather than every new coach defaulting to the sample's.
    invite_code: (input.brand.inviteCode || '').trim().toUpperCase(),
    program_name: input.programName || input.brand.appName,
    updated_at: new Date().toISOString(),
  };

  const existing = await myTenant();
  if (existing) {
    const { data, error } = await supabase
      .from('coaches')
      .update(row)
      .eq('id', existing.id)
      .select('*')
      .single();
    if (error || !data) return null;
    const tenant = { ...(data as Tenant), brand: brandFrom((data as Tenant).brand) };
    // A program seeded before the module quizzes existed gets them here, once,
    // without touching a module that already has a paper.
    await ensureModuleQuizzes(tenant.id);
    return tenant;
  }

  const { data, error } = await supabase
    .from('coaches')
    .insert({ ...row, slug: slugify(input.name || input.brand.appName) })
    .select('*')
    .single();
  if (error || !data) return null;
  const tenant = { ...(data as Tenant), brand: brandFrom((data as Tenant).brand) };
  await seedProgram(tenant);
  return tenant;
}

// ── The program a coach hands their clients ────────────────────────────────

export async function loadProgram(coachId: string): Promise<{
  program: ProgramRow | null;
  modules: ModuleRow[];
  lessons: LessonRow[];
}> {
  const { data: programs, error } = await supabase
    .from('coach_programs')
    .select('*')
    .eq('coach_id', coachId)
    .order('created_at')
    .limit(1);
  if (error || !programs?.length) return { program: null, modules: [], lessons: [] };
  const program = programs[0] as ProgramRow;

  const { data: modules } = await supabase
    .from('coach_modules')
    .select('*')
    .eq('program_id', program.id)
    .order('position');
  const moduleRows = (modules ?? []) as ModuleRow[];
  if (!moduleRows.length) return { program, modules: [], lessons: [] };

  const { data: lessons } = await supabase
    .from('coach_lessons')
    .select('*')
    .in('module_id', moduleRows.map((m) => m.id))
    .order('position');
  return { program, modules: moduleRows, lessons: (lessons ?? []) as LessonRow[] };
}

/**
 * A new tenant starts with the PRD's own program and exam, as rows the coach
 * then edits. Only runs when the tenant has no program yet.
 */
export async function seedProgram(tenant: Tenant): Promise<boolean> {
  const existing = await loadProgram(tenant.id);
  if (existing.program) return false;

  const { data: program, error } = await supabase
    .from('coach_programs')
    .insert({
      coach_id: tenant.id,
      name: tenant.program_name || 'Your program',
      blurb: 'The program your clients work through, week by week.',
      weeks: 12,
    })
    .select('*')
    .single();
  if (error || !program) return false;

  const { data: modules } = await supabase
    .from('coach_modules')
    .insert(
      MODULES.map((m, i) => ({
        program_id: (program as ProgramRow).id,
        title: m.name,
        blurb: m.blurb,
        position: i,
        unlocks_week: i * 2 + 1,
      })),
    )
    .select('*');
  const moduleRows = (modules ?? []) as ModuleRow[];
  if (!moduleRows.length) return false;

  const lessonRows = moduleRows.flatMap((m, i) => [
    {
      module_id: m.id,
      title: `${m.title}: the one move`,
      kind: 'reading' as const,
      body: m.blurb,
      position: 0,
      duration_min: 6,
    },
    {
      module_id: m.id,
      title: `${m.title}: practice it this week`,
      kind: 'practice' as const,
      body: 'One conversation this week, then write down what you said.',
      position: 1,
      duration_min: 10 + i,
    },
  ]);
  await supabase.from('coach_lessons').insert(lessonRows);

  const { data: assessment } = await supabase
    .from('coach_assessments')
    .insert({
      coach_id: tenant.id,
      program_id: (program as ProgramRow).id,
      module_id: moduleRows[moduleRows.length - 1]?.id ?? null,
      kind: 'exam',
      title: EXAM.title,
      minutes: EXAM.minutes,
      pass_mark: EXAM.passMark,
    })
    .select('*')
    .single();
  if (assessment) {
    await supabase.from('coach_questions').insert(
      EXAM.questions.map((q, i) => ({
        assessment_id: (assessment as AssessmentRow).id,
        position: i,
        prompt: q.question,
        options: q.options,
        correct_index: q.correct,
        topic: q.topic,
      })),
    );
  }

  await ensureModuleQuizzes(tenant.id);
  return true;
}

/**
 * One quiz per module, from that module's own questions.
 *
 * The program map links a quiz on every module, so a module without a paper was
 * a link that opened "a quiz from your coach appears here once they set one".
 * This writes the paper the seed leaves behind, and it is safe to call on a
 * program that already has some: a module with a quiz of its own is left alone,
 * so a coach's edits are never overwritten and nothing is duplicated.
 */
export async function ensureModuleQuizzes(coachId: string): Promise<number> {
  const { program, modules } = await loadProgram(coachId);
  if (!program || !modules.length) return 0;

  const { data: existing } = await supabase
    .from('coach_assessments')
    .select('id,module_id,kind')
    .eq('coach_id', coachId)
    .eq('kind', 'quiz');
  const has = new Set(((existing ?? []) as { module_id: string | null }[]).map((a) => a.module_id));

  const bank = MODULES.map((m) => ({ name: m.name, blurb: m.blurb }));
  let made = 0;

  for (let i = 0; i < modules.length; i++) {
    const module = modules[i];
    if (has.has(module.id)) continue;
    const paper = moduleQuizPaper({ name: module.title, blurb: module.blurb });
    const { data: quiz, error } = await supabase
      .from('coach_assessments')
      .insert({
        coach_id: coachId,
        program_id: program.id,
        module_id: module.id,
        kind: 'quiz',
        title: paper.title,
        minutes: paper.minutes,
        pass_mark: paper.passMark,
      })
      .select('*')
      .single();
    if (error || !quiz) continue;

    const questions = moduleQuizQuestions(bank, i % Math.max(bank.length, 1));
    if (!questions.length) continue;
    const { error: qError } = await supabase.from('coach_questions').insert(
      questions.map((q, position) => ({
        assessment_id: (quiz as AssessmentRow).id,
        position,
        prompt: q.prompt,
        options: q.options,
        correct_index: q.correct,
        topic: q.topic,
        explanation: q.explanation,
      })),
    );
    if (!qError) made += 1;
  }
  return made;
}

// ── Clients ────────────────────────────────────────────────────────────────

export async function listClients(coachId: string): Promise<ClientRow[]> {
  const { data, error } = await supabase
    .from('coach_clients')
    .select('*')
    .eq('coach_id', coachId)
    .order('created_at');
  if (error) return [];
  return (data ?? []) as ClientRow[];
}

export async function addClient(
  coachId: string,
  name: string,
  email: string,
): Promise<ClientRow | null> {
  const { data, error } = await supabase
    .from('coach_clients')
    .insert({ coach_id: coachId, name, email: email || null, status: 'invited' })
    .select('*')
    .single();
  if (error || !data) return null;
  return data as ClientRow;
}

/** The coach a signed-in client belongs to, with their own membership row. */
export async function myMembership(): Promise<{ coach: Tenant; row: ClientRow } | null> {
  const me = await currentUserId();
  if (!me) return null;
  const { data, error } = await supabase
    .from('coach_clients')
    .select('*, coach:coaches(*)')
    .eq('client_id', me)
    .order('created_at')
    .limit(1);
  if (error || !data?.length) return null;
  const row = data[0] as ClientRow & { coach: Tenant | null };
  if (!row.coach) return null;
  return { coach: { ...row.coach, brand: brandFrom(row.coach.brand) }, row };
}

/** Join a coach's program with their invite code. Returns the tenant id. */
/**
 * A code typed on the sign-in screen before there is a session.
 *
 * `join_coach` runs as the signed-in person, so a visitor with no session cannot
 * join yet. The code is kept here and finished as soon as there is a session:
 * by the sign-in screen itself when it signs a guest in, and otherwise by the
 * coach data service on the first screen that loads.
 */
const JOIN_CODE_KEY = 'becoming.joinCode';

export function stashJoinCode(code: string): void {
  try {
    sessionStorage.setItem(JOIN_CODE_KEY, code.trim().toUpperCase());
  } catch {
    /* private mode: the join then has to be typed again, which is not an error */
  }
}

/** The code waiting to be used, once. */
export function takeJoinCode(): string | null {
  try {
    const code = sessionStorage.getItem(JOIN_CODE_KEY);
    if (code) sessionStorage.removeItem(JOIN_CODE_KEY);
    return code;
  } catch {
    return null;
  }
}

export async function joinByInvite(code: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('join_coach', { invite: code.trim() });
  if (error) return null;
  return (data as string | null) ?? null;
}

// ── Progress ───────────────────────────────────────────────────────────────

export async function myProgress(clientId: string): Promise<Record<string, number>> {
  const { data, error } = await supabase
    .from('coach_lesson_progress')
    .select('lesson_id, percent, status')
    .eq('client_id', clientId);
  if (error) return {};
  const out: Record<string, number> = {};
  for (const row of data ?? []) {
    const r = row as { lesson_id: string; percent: number; status: string };
    out[r.lesson_id] = r.status === 'done' ? 100 : r.percent;
  }
  return out;
}

export async function setLessonProgress(
  lessonId: string,
  clientId: string,
  percent: number,
  positionSec = 0,
): Promise<boolean> {
  const status = percent >= 100 ? 'done' : percent > 0 ? 'in_progress' : 'not_started';
  const now = new Date().toISOString();
  const { error } = await supabase.from('coach_lesson_progress').upsert(
    {
      lesson_id: lessonId,
      client_id: clientId,
      percent,
      position_sec: Math.max(0, Math.floor(positionSec)),
      status,
      updated_at: now,
      last_viewed_at: now,
      started_at: now,
      ...(status === 'done' ? { completed_at: now } : {}),
    },
    { onConflict: 'lesson_id,client_id' },
  );
  return !error;
}

/** How far each lesson is watched, and where the playhead stopped. */
export async function myProgressDetail(
  clientId: string,
): Promise<Record<string, { percent: number; position: number }>> {
  const { data, error } = await supabase
    .from('coach_lesson_progress')
    .select('lesson_id, percent, status, position_sec')
    .eq('client_id', clientId);
  if (error) return {};
  const out: Record<string, { percent: number; position: number }> = {};
  for (const row of data ?? []) {
    const r = row as { lesson_id: string; percent: number; status: string; position_sec?: number };
    out[r.lesson_id] = {
      percent: r.status === 'done' ? 100 : r.percent,
      position: r.position_sec ?? 0,
    };
  }
  return out;
}

// ── Messaging ──────────────────────────────────────────────────────────────

export async function listThreads(coachId: string): Promise<ThreadRow[]> {
  const { data, error } = await supabase
    .from('coach_threads')
    .select('*')
    .eq('coach_id', coachId)
    .order('last_message_at', { ascending: false });
  if (error) return [];
  return (data ?? []) as ThreadRow[];
}

export async function findThread(coachId: string, clientId: string): Promise<ThreadRow | null> {
  const { data, error } = await supabase
    .from('coach_threads')
    .select('*')
    .eq('coach_id', coachId)
    .eq('client_id', clientId)
    .maybeSingle();
  if (error || !data) return null;
  return data as ThreadRow;
}

export async function openThread(coachId: string, clientId: string): Promise<ThreadRow | null> {
  const existing = await findThread(coachId, clientId);
  if (existing) return existing;
  const { data, error } = await supabase
    .from('coach_threads')
    .insert({ coach_id: coachId, client_id: clientId })
    .select('*')
    .single();
  if (error || !data) return null;
  return data as ThreadRow;
}

export async function listMessages(threadId: string): Promise<MessageRow[]> {
  const { data, error } = await supabase
    .from('coach_messages')
    .select('*')
    .eq('thread_id', threadId)
    .order('created_at');
  if (error) return [];
  return (data ?? []) as MessageRow[];
}

export async function sendMessage(threadId: string, body: string): Promise<MessageRow | null> {
  const me = await currentUserId();
  if (!me) return null;
  const { data, error } = await supabase
    .from('coach_messages')
    .insert({ thread_id: threadId, sender_id: me, body: body.trim() })
    .select('*')
    .single();
  if (error || !data) return null;
  return data as MessageRow;
}

export async function markThreadRead(threadId: string): Promise<void> {
  const me = await currentUserId();
  if (!me) return;
  await supabase
    .from('coach_messages')
    .update({ read_at: new Date().toISOString() })
    .eq('thread_id', threadId)
    .is('read_at', null)
    .neq('sender_id', me);
}

// ── Quizzes, exams and the scores clients keep ─────────────────────────────

export async function loadExam(coachId: string): Promise<ExamView | null> {
  const { data, error } = await supabase
    .from('coach_assessments')
    .select('*')
    .eq('coach_id', coachId)
    .eq('kind', 'exam')
    .order('created_at')
    .limit(1);
  if (error || !data?.length) return null;
  const assessment = data[0] as AssessmentRow;

  const { data: questions } = await supabase
    .from('coach_questions')
    .select('*')
    .eq('assessment_id', assessment.id)
    .order('position');
  const rows = (questions ?? []) as QuestionRow[];
  if (!rows.length) return null;

  return {
    id: assessment.id,
    title: assessment.title,
    minutes: assessment.minutes ?? 10,
    passMark: assessment.pass_mark,
    questions: rows.map((q) => ({
      question: q.prompt,
      options: Array.isArray(q.options) ? q.options : [],
      correct: q.correct_index,
      topic: q.topic,
    })),
  };
}

export async function saveAttempt(
  assessmentId: string,
  score: number,
  maxScore: number,
  passed: boolean,
  answers: (number | null)[],
  weakTopics: string[],
): Promise<boolean> {
  const me = await currentUserId();
  if (!me) return false;
  const { error } = await supabase.from('coach_attempts').insert({
    assessment_id: assessmentId,
    client_id: me,
    submitted_at: new Date().toISOString(),
    score,
    max_score: maxScore,
    passed,
    answers,
    weak_topics: weakTopics,
  });
  return !error;
}

export async function bestScore(assessmentId: string): Promise<number | null> {
  const me = await currentUserId();
  if (!me) return null;
  const { data, error } = await supabase
    .from('coach_attempts')
    .select('percent')
    .eq('assessment_id', assessmentId)
    .eq('client_id', me)
    .order('percent', { ascending: false })
    .limit(1);
  if (error || !data?.length) return null;
  const percent = (data[0] as { percent: number | null }).percent;
  return percent ?? null;
}

export async function attemptsFor(assessmentId: string): Promise<AttemptRow[]> {
  const { data, error } = await supabase
    .from('coach_attempts')
    .select('*')
    .eq('assessment_id', assessmentId)
    .order('submitted_at', { ascending: false })
    .limit(20);
  if (error) return [];
  return (data ?? []) as AttemptRow[];
}

export const ALL_WIDGETS: WidgetKey[] = WIDGETS.map((w) => w.key);

// ── The coach's material, voice and brief (migrations 030–035) ─────────────
//
// The AI twin's own data: what the coach uploaded and what came out of it
// (030–033), the voice (032), the wins wall (034) and the between-session
// brief (035). Reads and writes that only a coach may make go through the
// server (/api/agent/…), because the browser holds no service key; the wins
// wall is written straight to Supabase, where the row-level policies decide.

export interface KnowledgeSource {
  id: string;
  title: string;
  kind: 'document' | 'link' | 'note' | 'lesson' | 'transcript';
  status: 'queued' | 'extracting' | 'ready' | 'failed';
  error: string | null;
  chars: number;
  chunks: number;
  bytes: number | null;
  mime_type: string | null;
  created_at: string;
}

export interface PersonaRow {
  coach_id: string;
  display_name: string;
  photo_url: string;
  short_bio: string;
  tone_warm: number;
  tone_playful: number;
  signature_phrases: string[];
  avoid_words: string[];
  opening: string;
  closing: string;
  guardrails: string[];
  handoff_label: string;
  handoff_url: string;
  voice_consent: boolean;
}

export interface WinRow {
  id: string;
  client_id: string | null;
  name: string;
  kind: 'win' | 'question' | 'prompt';
  body: string;
  pinned: boolean;
  cheers: number;
  cheered: boolean;
  created_at: string;
}

export interface BriefPayload {
  facts: {
    client: { id: string; name: string; email: string; status: string; goal: string; days_in_program: number | null };
    program: { name: string; modules: number };
    modules: { title: string; lessons: number; done: number; percent: number }[];
    lessons: { total: number; done: number; in_progress: number; percent: number };
    activity: { days: string[]; last_active_at: string | null; quiet_days: number | null; at_risk: boolean };
    attempts: { title: string; score: number | null; max_score: number | null; passed: boolean | null; at: string }[];
    weak_topics: string[];
    messages: { from_client: number; from_coach: number; last_at: string | null; last_from_client: string };
    wins: { count: number; latest: string; latest_at: string | null };
    notes: { body: string; at: string }[];
    lines: { label: string; text: string }[];
    question: string;
  };
  summary: string;
  summary_source: 'model' | 'facts' | 'cache';
}

async function authHeaders(): Promise<Record<string, string> | null> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } : null;
}

async function apiJson<T>(path: string, init?: RequestInit): Promise<T | null> {
  const headers = await authHeaders();
  if (!headers) return null;
  try {
    const res = await fetch(path, { ...init, headers });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function listKnowledge(): Promise<{ sources: KnowledgeSource[]; indexMode: string }> {
  const body = await apiJson<{ sources: KnowledgeSource[]; index_mode: string }>('/api/agent/knowledge');
  return { sources: body?.sources ?? [], indexMode: body?.index_mode ?? 'full-text' };
}

export async function addKnowledge(input: {
  title: string;
  kind?: 'document' | 'link' | 'note' | 'lesson' | 'transcript';
  url?: string;
  storage_path?: string;
  mime_type?: string;
  text?: string;
}): Promise<{ ok: boolean; source: KnowledgeSource | null; error: string | null }> {
  const headers = await authHeaders();
  if (!headers) return { ok: false, source: null, error: 'Sign in first.' };
  try {
    const res = await fetch('/api/agent/knowledge', { method: 'POST', headers, body: JSON.stringify(input) });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; source?: KnowledgeSource; error?: string };
    return { ok: !!body.ok, source: body.source ?? null, error: body.error ?? null };
  } catch {
    return { ok: false, source: null, error: 'Could not reach the server.' };
  }
}

export async function removeKnowledge(id: string): Promise<boolean> {
  const headers = await authHeaders();
  if (!headers) return false;
  try {
    const res = await fetch(`/api/agent/knowledge?id=${encodeURIComponent(id)}`, { method: 'DELETE', headers });
    return res.ok;
  } catch {
    return false;
  }
}

export async function loadPersona(): Promise<PersonaRow | null> {
  const body = await apiJson<{ persona: PersonaRow | null }>('/api/agent/persona');
  return body?.persona ?? null;
}

export async function savePersona(patch: Partial<PersonaRow>): Promise<PersonaRow | null> {
  const body = await apiJson<{ persona: PersonaRow | null }>('/api/agent/persona', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
  return body?.persona ?? null;
}

export async function winsFeed(coachId: string): Promise<WinRow[]> {
  const { data, error } = await supabase.rpc('coach_wins_feed', { p_coach: coachId, p_limit: 40 });
  if (error || !data) return [];
  return (data as WinRow[]).map((w) => ({ ...w, cheers: Number(w.cheers ?? 0) }));
}

export async function postWin(input: {
  coachId: string;
  body: string;
  kind?: 'win' | 'question' | 'prompt';
  clientId?: string | null;
}): Promise<boolean> {
  const { error } = await supabase.from('coach_wins').insert({
    coach_id: input.coachId,
    client_id: input.kind === 'prompt' ? null : (input.clientId ?? null),
    kind: input.kind ?? 'win',
    body: input.body.trim(),
  });
  return !error;
}

export async function cheerWin(winId: string, on: boolean): Promise<boolean> {
  const me = await currentUserId();
  if (!me) return false;
  if (!on) {
    const { error } = await supabase.from('coach_win_cheers').delete().eq('win_id', winId).eq('client_id', me);
    return !error;
  }
  const { error } = await supabase.from('coach_win_cheers').insert({ win_id: winId, client_id: me });
  return !error;
}

export async function loadBrief(clientId: string): Promise<BriefPayload | null> {
  return apiJson<BriefPayload>(`/api/agent/brief?client_id=${encodeURIComponent(clientId)}`);
}

/** Ask for a fresh paragraph: the model writes it again and the cache is replaced. */
export async function regenerateBrief(clientId: string): Promise<BriefPayload | null> {
  return apiJson<BriefPayload>('/api/agent/brief', {
    method: 'POST',
    body: JSON.stringify({ client_id: clientId, regenerate: true }),
  });
}

// ── The content hub: files, modules, lessons and the library ───────────────
// Migrations 024–027. A file lives in the private `coach-content` bucket under
// the coach's own folder, and is served through a short-lived signed URL.

export interface LibraryRow {
  id: string;
  coach_id: string;
  title: string;
  kind: LibraryKind;
  area: 'library' | 'knowledge';
  description: string;
  link_url: string;
  storage_path: string | null;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  position: number;
  created_at: string;
}

export interface UploadResult {
  path: string;
  fileName: string;
  mimeType: string;
  size: number;
}

export function lessonContentPath(coachId: string, lessonId: string, fileName: string): string {
  return contentPath(coachId, 'lessons', lessonId, fileName);
}

export function libraryContentPath(coachId: string, itemId: string, fileName: string): string {
  return contentPath(coachId, 'library', itemId, fileName);
}

export function knowledgeContentPath(coachId: string, fileName: string): string {
  return contentPath(coachId, 'knowledge', 'docs', fileName);
}

export function homeworkContentPath(coachId: string, clientId: string, fileName: string): string {
  return contentPath(coachId, 'homework', clientId, fileName);
}

/** A new id for a row we are about to create, so its file has a folder. */
export function newId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Put a file in the coach's bucket, with progress. Uses the signed-in session,
 * so the storage policies decide what is allowed; a failed upload resolves to
 * null and the screen says so instead of pretending it worked.
 */
export async function uploadContent(
  path: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<UploadResult | null> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return null;

  return new Promise<UploadResult | null>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${environment.supabaseUrl}/storage/v1/object/${CONTENT_BUCKET}/${path}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('x-upsert', 'true');
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve({ path, fileName: file.name, mimeType: file.type || '', size: file.size });
      } else {
        resolve(null);
      }
    };
    xhr.onerror = () => resolve(null);
    xhr.onabort = () => resolve(null);
    xhr.send(file);
  });
}

/** A short-lived link to a private file. Anyone without it sees nothing. */
export async function signedContentUrl(path: string, seconds = 3600): Promise<string | null> {
  const { data, error } = await supabase.storage.from(CONTENT_BUCKET).createSignedUrl(path, seconds);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export async function deleteContent(path: string): Promise<boolean> {
  const { error } = await supabase.storage.from(CONTENT_BUCKET).remove([path]);
  return !error;
}

// ── Modules ────────────────────────────────────────────────────────────────

export async function createModule(programId: string, title: string, position: number): Promise<ModuleRow | null> {
  const { data, error } = await supabase
    .from('coach_modules')
    .insert({ program_id: programId, title: title.trim() || 'New module', position })
    .select('*')
    .single();
  if (error || !data) return null;
  return data as ModuleRow;
}

export async function updateModule(
  id: string,
  patch: Partial<Pick<ModuleRow, 'title' | 'blurb' | 'position' | 'unlocks_week'>>,
): Promise<boolean> {
  const { error } = await supabase.from('coach_modules').update(patch).eq('id', id);
  return !error;
}

export async function deleteModule(id: string): Promise<boolean> {
  const { error } = await supabase.from('coach_modules').delete().eq('id', id);
  return !error;
}

/** Save a whole new order in one go: [{ id, position }, …]. */
export async function reorderModules(rows: { id: string; position: number }[]): Promise<boolean> {
  for (const row of rows) {
    const { error } = await supabase.from('coach_modules').update({ position: row.position }).eq('id', row.id);
    if (error) return false;
  }
  return true;
}

// ── Lessons ────────────────────────────────────────────────────────────────

export interface LessonInput {
  module_id: string;
  title: string;
  kind?: LessonRow['kind'];
  body?: string;
  duration_min?: number | null;
  position?: number;
}

export async function loadLesson(
  id: string,
): Promise<{ lesson: LessonRow; module: ModuleRow; program: ProgramRow } | null> {
  const { data, error } = await supabase.from('coach_lessons').select('*').eq('id', id).maybeSingle();
  if (error || !data) return null;
  const lesson = data as LessonRow;
  const { data: moduleRow } = await supabase
    .from('coach_modules')
    .select('*')
    .eq('id', lesson.module_id)
    .maybeSingle();
  if (!moduleRow) return null;
  const { data: programRow } = await supabase
    .from('coach_programs')
    .select('*')
    .eq('id', (moduleRow as ModuleRow).program_id)
    .maybeSingle();
  if (!programRow) return null;
  return { lesson, module: moduleRow as ModuleRow, program: programRow as ProgramRow };
}

export async function createLesson(input: LessonInput): Promise<LessonRow | null> {
  const { data, error } = await supabase
    .from('coach_lessons')
    .insert({
      module_id: input.module_id,
      title: input.title.trim() || 'New lesson',
      kind: input.kind ?? 'reading',
      body: input.body ?? '',
      duration_min: input.duration_min ?? null,
      position: input.position ?? 0,
    })
    .select('*')
    .single();
  if (error || !data) return null;
  return data as LessonRow;
}

export type LessonPatch = Partial<
  Pick<
    LessonRow,
    | 'title'
    | 'kind'
    | 'body'
    | 'duration_min'
    | 'position'
    | 'video_url'
    | 'storage_path'
    | 'file_name'
    | 'mime_type'
    | 'size_bytes'
    | 'unlocks_day'
    | 'unlocks_after_lesson'
  >
>;

export async function updateLesson(id: string, patch: LessonPatch): Promise<boolean> {
  const { error } = await supabase
    .from('coach_lessons')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id);
  return !error;
}

export async function deleteLesson(id: string): Promise<boolean> {
  const { error } = await supabase.from('coach_lessons').delete().eq('id', id);
  return !error;
}

export async function reorderLessons(rows: { id: string; position: number }[]): Promise<boolean> {
  for (const row of rows) {
    const { error } = await supabase.from('coach_lessons').update({ position: row.position }).eq('id', row.id);
    if (error) return false;
  }
  return true;
}

// ── The library ────────────────────────────────────────────────────────────

export async function listLibrary(coachId: string, area: 'library' | 'knowledge' = 'library'): Promise<LibraryRow[]> {
  const { data, error } = await supabase
    .from('coach_library')
    .select('*')
    .eq('coach_id', coachId)
    .eq('area', area)
    .order('position')
    .order('created_at');
  if (error) return [];
  return (data ?? []) as LibraryRow[];
}

export interface LibraryInput {
  coach_id: string;
  title: string;
  kind?: LibraryKind;
  area?: 'library' | 'knowledge';
  description?: string;
  link_url?: string;
  storage_path?: string | null;
  file_name?: string;
  mime_type?: string;
  size_bytes?: number;
  position?: number;
}

export async function addLibraryItem(input: LibraryInput): Promise<LibraryRow | null> {
  const { data, error } = await supabase
    .from('coach_library')
    .insert({
      coach_id: input.coach_id,
      title: input.title.trim() || 'Untitled',
      kind: input.kind ?? 'document',
      area: input.area ?? 'library',
      description: input.description ?? '',
      link_url: input.link_url ?? '',
      storage_path: input.storage_path ?? null,
      file_name: input.file_name ?? '',
      mime_type: input.mime_type ?? '',
      size_bytes: input.size_bytes ?? 0,
      position: input.position ?? 0,
    })
    .select('*')
    .single();
  if (error || !data) return null;
  return data as LibraryRow;
}

export async function updateLibraryItem(
  id: string,
  patch: Partial<Pick<LibraryRow, 'title' | 'kind' | 'description' | 'link_url' | 'position'>>,
): Promise<boolean> {
  const { error } = await supabase
    .from('coach_library')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id);
  return !error;
}

export async function deleteLibraryItem(id: string): Promise<boolean> {
  const { error } = await supabase.from('coach_library').delete().eq('id', id);
  return !error;
}

/** The library as the client sees it: the coach's shared items only. */
export async function clientLibrary(coachId: string): Promise<LibraryRow[]> {
  return listLibrary(coachId, 'library');
}

/** What kind of library row a picked file becomes. */
export function kindForFile(file: File): LibraryKind {
  return libraryKind(file.type, file.name);
}

/** Used by the setup studio and the lesson editor to place a file. */
export function folderPath(folder: ContentFolder, coachId: string, key: string, fileName: string): string {
  return contentPath(coachId, folder, key, fileName);
}

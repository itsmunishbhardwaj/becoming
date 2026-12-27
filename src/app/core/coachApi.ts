// Data access for the coaching layer — the tables in
// supabase/migrations/020–023. Every call returns null / [] rather than
// throwing, so a screen with no tenant and no network still draws its sample
// state instead of breaking.

import { supabase } from './supabase';
import { DEFAULT_BRAND, EXAM, WIDGETS, type Brand, type WidgetKey } from './brand';
import { MODULES } from './coach';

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
    invite_code: (input.brand.inviteCode || 'PROGRAM').toUpperCase(),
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
    return { ...(data as Tenant), brand: brandFrom((data as Tenant).brand) };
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
  return true;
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
): Promise<boolean> {
  const status = percent >= 100 ? 'done' : percent > 0 ? 'in_progress' : 'not_started';
  const { error } = await supabase.from('coach_lesson_progress').upsert(
    { lesson_id: lessonId, client_id: clientId, percent, status, updated_at: new Date().toISOString() },
    { onConflict: 'lesson_id,client_id' },
  );
  return !error;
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
    .select('score')
    .eq('assessment_id', assessmentId)
    .eq('client_id', me)
    .order('score', { ascending: false })
    .limit(1);
  if (error || !data?.length) return null;
  const score = (data[0] as { score: number | null }).score;
  return score ?? null;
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

// Data access for the client-side half of the coaching layer — the tables and
// functions in supabase/migrations/036–041. Kept apart from coachApi.ts so the
// two halves of the coaches build can land without fighting over one file.
//
// Every call returns null / [] rather than throwing, the same as coachApi: a
// screen with no tenant, no network or an older database still draws.

import { supabase } from './supabase';
import type { UnlockState } from './drip';

/**
 * Write a row, then read it back in a second statement.
 *
 * `insert(...).select()` asks Postgres to check the table's SELECT policy
 * against the row it is writing, using the snapshot the statement started with.
 * The homework policies go through reads_homework(), a STABLE function, which
 * cannot see that row yet - so the insert came back as
 * "new row violates row-level security policy for table coach_homework" even
 * though the INSERT policy allowed it. Writing a known id and reading it in a
 * new statement is the same write, and the read does see the row.
 */
function newId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  const part = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${part()}${part()}-${part()}-4${part().slice(1)}-8${part().slice(1)}-${part()}${part()}${part()}`;
}

export type HomeworkKind = 'any' | 'text' | 'file' | 'voice';

export interface HomeworkRow {
  id: string;
  coach_id: string;
  module_id: string | null;
  lesson_id: string | null;
  title: string;
  brief: string;
  kind: HomeworkKind;
  due_at: string | null;
  position: number;
}

export interface HomeworkEntry {
  id: string;
  homework_id: string;
  client_id: string;
  author_id: string;
  role: 'submission' | 'feedback';
  body: string;
  file_path: string | null;
  file_name: string | null;
  file_type: string | null;
  file_bytes: number | null;
  voice_path: string | null;
  voice_seconds: number | null;
  created_at: string;
}

/** One piece of homework as the client's own screen sees it. */
export interface MyHomework extends Omit<HomeworkRow, 'coach_id' | 'position'> {
  turns: number;
  submitted_at: string | null;
  replied_at: string | null;
}

export interface AssessmentRow {
  id: string;
  kind: 'quiz' | 'exam';
  title: string;
  minutes: number | null;
  pass_mark: number;
  module_id: string | null;
  questions: { id: string; position: number; prompt: string; options: string[]; topic: string }[];
  best: number | null;
  attempts: number;
}

/**
 * What marking a paper returns. `score` is the number of questions answered
 * right, `max_score` how many the paper had, and `percent` what a screen shows.
 */
export interface SubmittedAttempt {
  attempt_id: string;
  score: number;
  right: number;
  max_score: number;
  percent: number;
  pass_mark: number;
  passed: boolean;
  weak_topics: string[];
}

export interface ReviewedQuestion {
  position: number;
  prompt: string;
  options: string[];
  correct: number;
  chosen: number | null;
  topic: string;
  explanation: string;
}

export interface AttemptReview {
  attempt_id: string;
  /** Questions answered right. */
  score: number | null;
  /** Questions on the paper. */
  max_score: number | null;
  /** The percentage, which is what a screen shows. */
  percent: number | null;
  passed: boolean | null;
  submitted_at: string | null;
  questions: ReviewedQuestion[];
}

export interface PulseRow {
  client_id: string | null;
  row_id: string;
  name: string;
  email: string | null;
  status: 'invited' | 'active' | 'paused' | 'ended';
  goal: string;
  since: string;
  lessons_done: number;
  lessons_total: number;
  module: string | null;
  last_seen: string | null;
  unread_from_client: number;
  awaiting_feedback: number;
  best_score: number | null;
  quiet_days: number;
}

export interface ClientPage {
  client: { name: string; email: string | null; status: string; goal: string; since: string } | null;
  modules: { id: string; title: string; position: number; percent: number; lessons: number; done: number }[];
  homework: {
    id: string;
    title: string;
    brief: string;
    kind: HomeworkKind;
    due_at: string | null;
    turns: number;
    last_role: 'submission' | 'feedback' | null;
  }[];
  results: {
    assessment_id: string;
    title: string;
    kind: string;
    attempts: number;
    best: number | null;
    last: number | null;
    weak_topics: string[] | null;
    at: string | null;
  }[];
  messages: number;
  unread: number;
}

export interface InviteRow {
  id: string;
  token: string;
  name: string;
  email: string | null;
  created_at: string;
  expires_at: string | null;
  accepted_at: string | null;
}

export interface InvitePreview {
  valid: boolean;
  name: string;
  email: string | null;
  note: string;
  coach_name: string;
  headline: string;
  program_name: string;
  brand: Record<string, unknown> | null;
  already_member: boolean;
}

export interface NewInvite {
  token: string;
  client_row: string;
  coach_id: string;
}

/** The bucket the content hub owns; homework lives under its own prefix. */
export const HOMEWORK_BUCKET = 'coach-content';

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T | null> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) return null;
  return (data as T) ?? null;
}

// ── Homework ───────────────────────────────────────────────────────────────

/** The homework a coach has set, in the order they laid it out. */
export async function listHomework(coachId: string): Promise<HomeworkRow[]> {
  const { data, error } = await supabase
    .from('coach_homework')
    .select('*')
    .eq('coach_id', coachId)
    .order('position');
  if (error) return [];
  return (data ?? []) as HomeworkRow[];
}

/** The client's own homework, with what they sent and whether it was answered. */
export async function myHomework(): Promise<MyHomework[]> {
  const rows = await rpc<MyHomework[]>('my_homework', {});
  return rows ?? [];
}

/** The whole thread for one piece of homework and one client, oldest first. */
export async function homeworkThread(homeworkId: string, clientId: string): Promise<HomeworkEntry[]> {
  const { data, error } = await supabase
    .from('coach_homework_entries')
    .select('*')
    .eq('homework_id', homeworkId)
    .eq('client_id', clientId)
    .order('created_at');
  if (error) return [];
  return (data ?? []) as HomeworkEntry[];
}

/** Every turn on one piece of homework, for the client's own screen. */
export async function myHomeworkThread(homeworkId: string): Promise<HomeworkEntry[]> {
  const me = await currentUserId();
  if (!me) return [];
  return homeworkThread(homeworkId, me);
}

/**
 * Upload a file or a voice note for homework.
 *
 * The path is the wall: <coach_id>/homework/<client_id>/<file>. The bucket's
 * policies let the client write only under their own client id (036).
 */
export async function uploadHomeworkFile(
  coachId: string,
  clientId: string,
  file: File | Blob,
  name: string,
): Promise<{ path: string; name: string; type: string; bytes: number } | null> {
  const safe = name.replace(/[^\w.\-]+/g, '-').slice(-80);
  const path = `${coachId}/homework/${clientId}/${Date.now()}-${safe}`;
  const { error } = await supabase.storage.from(HOMEWORK_BUCKET).upload(path, file, {
    upsert: false,
    contentType: (file as File).type || 'application/octet-stream',
  });
  if (error) return null;
  return {
    path,
    name,
    type: (file as File).type || 'application/octet-stream',
    bytes: file.size,
  };
}

/** A link to a file the reader is allowed to see, good for an hour. */
export async function homeworkFileUrl(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(HOMEWORK_BUCKET).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export interface SubmissionInput {
  homeworkId: string;
  clientId: string;
  body: string;
  file?: { path: string; name: string; type: string; bytes: number } | null;
  voice?: { path: string; seconds: number | null } | null;
}

/** The client sends their work back. */
export async function submitHomework(input: SubmissionInput): Promise<HomeworkEntry | null> {
  const me = await currentUserId();
  if (!me) return null;
  const body = input.body.trim();
  if (!body && !input.file && !input.voice) return null;
  const id = newId();
  const { error } = await supabase.from('coach_homework_entries').insert({
    id,
    homework_id: input.homeworkId,
    client_id: input.clientId,
    author_id: me,
    role: 'submission',
    body,
    file_path: input.file?.path ?? null,
    file_name: input.file?.name ?? null,
    file_type: input.file?.type ?? null,
    file_bytes: input.file?.bytes ?? null,
    voice_path: input.voice?.path ?? null,
    voice_seconds: input.voice?.seconds ?? null,
  });
  if (error) return null;
  const { data } = await supabase.from('coach_homework_entries').select('*').eq('id', id).single();
  return (data as HomeworkEntry) ?? null;
}

/** The coach answers in the same thread. */
export async function replyHomework(
  homeworkId: string,
  clientId: string,
  body: string,
): Promise<HomeworkEntry | null> {
  const me = await currentUserId();
  if (!me || !body.trim()) return null;
  const id = newId();
  const { error } = await supabase.from('coach_homework_entries').insert({
    id,
    homework_id: homeworkId,
    client_id: clientId,
    author_id: me,
    role: 'feedback',
    body: body.trim(),
  });
  if (error) return null;
  const { data } = await supabase.from('coach_homework_entries').select('*').eq('id', id).single();
  return (data as HomeworkEntry) ?? null;
}

/** The coach sets homework. */
export async function setHomework(
  coachId: string,
  input: { title: string; brief: string; kind: HomeworkKind; moduleId: string | null; dueAt: string | null },
): Promise<HomeworkRow | null> {
  const id = newId();
  const { error } = await supabase.from('coach_homework').insert({
    id,
    coach_id: coachId,
    title: input.title.trim(),
    brief: input.brief.trim(),
    kind: input.kind,
    module_id: input.moduleId,
    due_at: input.dueAt,
  });
  if (error) return null;
  const { data } = await supabase.from('coach_homework').select('*').eq('id', id).single();
  return (data as HomeworkRow) ?? null;
}

export async function deleteHomework(id: string): Promise<boolean> {
  const { error } = await supabase.from('coach_homework').delete().eq('id', id);
  return !error;
}

// ── Drip ───────────────────────────────────────────────────────────────────

/** The server's own verdict on every lesson, keyed by lesson id. */
export async function programState(coachId: string): Promise<Record<string, UnlockState>> {
  const rows = await rpc<
    Record<string, Partial<UnlockState> & { unlocks_at?: string; after_lesson?: string | null; unlocks_day?: number | null }>
  >('my_program_state', { c: coachId });
  if (!rows) return {};
  const out: Record<string, UnlockState> = {};
  for (const [id, raw] of Object.entries(rows)) {
    out[id] = {
      unlocked: Boolean(raw.unlocked),
      reason: (raw.reason ?? 'open') as UnlockState['reason'],
      unlocksAt: raw.unlocks_at ? new Date(raw.unlocks_at) : raw.unlocksAt ?? null,
      afterLessonId: raw.afterLessonId ?? raw.after_lesson ?? null,
      daysToWait: raw.daysToWait ?? raw.unlocks_day ?? null,
    };
  }
  return out;
}

/** The day this client joined, which day- and week-drip count from. */
export async function myJoinedAt(): Promise<Date | null> {
  const me = await currentUserId();
  if (!me) return null;
  const { data, error } = await supabase
    .from('coach_clients')
    .select('joined_at, invited_at, created_at')
    .eq('client_id', me)
    .order('created_at')
    .limit(1);
  if (error || !data?.length) return null;
  const row = data[0] as { joined_at: string | null; invited_at: string | null; created_at: string | null };
  const iso = row.joined_at ?? row.invited_at ?? row.created_at;
  return iso ? new Date(iso) : null;
}

// ── Quizzes and the exam ───────────────────────────────────────────────────

/** What this client has to sit, without the answer key. */
export async function myAssessments(): Promise<AssessmentRow[]> {
  const rows = await rpc<AssessmentRow[]>('my_assessments', {});
  return rows ?? [];
}

/** Submit a paper. The score comes back from the database, not the browser. */
export async function submitAttempt(
  assessmentId: string,
  answers: (number | null)[],
  /** Each question's own position, in the order the answers are in. */
  positions?: number[] | null,
): Promise<SubmittedAttempt | null> {
  // The database marks by question position, so the answers have to be keyed by
  // it: a paper whose positions are not 0, 1, 2 (a question deleted, say) would
  // otherwise have its answers land on the wrong questions.
  const keyed: Record<string, number | null> = {};
  answers.forEach((a, i) => {
    keyed[String(positions?.[i] ?? i)] = a;
  });
  return rpc<SubmittedAttempt>('coach_submit_attempt', { a: assessmentId, answers: keyed });
}

/** The marked paper: what was right, what was wrong, and why. */
export async function attemptReview(attemptId: string): Promise<AttemptReview | null> {
  return rpc<AttemptReview>('coach_attempt_review', { t: attemptId });
}

export interface CoachResultRow {
  client_id: string;
  assessment_id: string;
  title: string;
  kind: string;
  attempts: number;
  /** Percentages. */
  best: number | null;
  last: number | null;
  /** The most questions answered right, and how many the paper had. */
  best_right?: number | null;
  questions?: number | null;
  weak_topics: string[] | null;
  at: string | null;
}

/** Every client's scores, for the coach's side. */
export async function coachResults(coachId: string): Promise<CoachResultRow[]> {
  const rows = await rpc<CoachResultRow[]>('coach_results', { c: coachId });
  return rows ?? [];
}

// ── The coach's home and one client's page ─────────────────────────────────

export async function coachPulse(coachId: string): Promise<PulseRow[]> {
  const rows = await rpc<PulseRow[]>('coach_pulse', { c: coachId });
  return rows ?? [];
}

export async function coachClientPage(coachId: string, clientId: string): Promise<ClientPage | null> {
  return rpc<ClientPage>('coach_client_page', { c: coachId, client: clientId });
}

// ── Invitations ────────────────────────────────────────────────────────────

/** The coach makes a link for one person, and the row they will fill in. */
export async function newInvite(name: string, email: string, goal = ''): Promise<NewInvite | null> {
  return rpc<NewInvite>('coach_new_invite', { p_name: name, p_email: email, p_goal: goal });
}

export async function invitePreview(token: string): Promise<InvitePreview | null> {
  return rpc<InvitePreview>('coach_invite_preview', { p_token: token });
}

/** Accept an invitation. Returns the coach's tenant id, or null. */
export async function acceptInvite(token: string): Promise<string | null> {
  return rpc<string>('coach_accept_invite', { p_token: token });
}

export async function invitesFor(coachId: string): Promise<InviteRow[]> {
  const rows = await rpc<InviteRow[]>('coach_invites_for', { c: coachId });
  return rows ?? [];
}

/** The link a client opens. The token is the whole invitation. */
export function inviteUrl(token: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/join/${token}`;
}

// ── Messaging to a group ───────────────────────────────────────────────────

export type Audience = 'all' | 'invited' | 'module' | 'behind';

export async function sendBroadcast(
  body: string,
  audience: Audience,
  ref: string | null = null,
): Promise<{ broadcast_id: string; sent: number; to: string[] } | null> {
  return rpc('coach_send', { p_body: body, p_audience: audience, p_ref: ref });
}

export async function audienceSize(audience: Audience, ref: string | null = null): Promise<number> {
  const n = await rpc<number>('coach_audience_size', { p_audience: audience, p_ref: ref });
  return typeof n === 'number' ? n : 0;
}

export async function coachUnread(): Promise<number> {
  const n = await rpc<number>('coach_unread', {});
  return typeof n === 'number' ? n : 0;
}

export async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

// ── The daily check-in (migration 047) ─────────────────────────────────────
//
// The coach writes the questions, the client answers one a day, and the coach's
// home reads the days back. The question of the day is chosen in
// src/app/core/checkin.ts; it is passed to the database so the rule lives once.

export interface CheckinRow {
  on_date: string;
  question: string;
  answer: string;
  mood: number | null;
}

export interface CheckinPersonRow {
  client_id: string;
  name: string;
  joined: string;
  dates: string[];
}

export interface PromptRow {
  id: string;
  coach_id: string;
  text: string;
  position: number;
  active: boolean;
}

/** Today's answer, if it has been given. */
export async function myCheckin(onDate?: string): Promise<CheckinRow | null> {
  return rpc<CheckinRow>('my_checkin', { p_on: onDate ?? null });
}

/** Save (or change) one day's answer. */
export async function saveCheckin(
  question: string,
  answer: string,
  mood: number | null = null,
  onDate?: string,
): Promise<CheckinRow | null> {
  return rpc<CheckinRow>('coach_save_checkin', {
    p_question: question,
    p_answer: answer,
    p_mood: mood,
    p_on: onDate ?? null,
  });
}

/** The days this client has answered, newest first. */
export async function myCheckinDays(): Promise<string[]> {
  const days = await rpc<string[]>('my_checkin_days', {});
  return Array.isArray(days) ? days : [];
}

/** Every client's answered days, for the coach's numbers. */
export async function coachCheckinDays(coachId: string): Promise<CheckinPersonRow[]> {
  const rows = await rpc<CheckinPersonRow[]>('coach_checkin_days', { c: coachId });
  return rows ?? [];
}

/** The coach's own questions, in their order. */
export async function listPrompts(coachId: string): Promise<PromptRow[]> {
  const { data, error } = await supabase
    .from('coach_prompts')
    .select('*')
    .eq('coach_id', coachId)
    .eq('active', true)
    .order('position');
  if (error) return [];
  return (data ?? []) as PromptRow[];
}

/** A client reads the questions of the coach they belong to. */
export async function promptsForClient(coachId: string): Promise<PromptRow[]> {
  return listPrompts(coachId);
}

export async function addPrompt(coachId: string, text: string): Promise<PromptRow | null> {
  const clean = text.trim();
  if (!clean) return null;
  const { data, error } = await supabase
    .from('coach_prompts')
    .insert({ coach_id: coachId, text: clean, position: Date.now() % 100000 })
    .select('*')
    .single();
  if (error) return null;
  return data as PromptRow;
}

export async function removePrompt(id: string): Promise<boolean> {
  const { error } = await supabase.from('coach_prompts').update({ active: false }).eq('id', id);
  return !error;
}

// ── Message templates and scheduled sends (migration 048) ──────────────────

export interface TemplateRow {
  id: string;
  title: string;
  body: string;
  position: number;
}

export interface ScheduledRow {
  id: string;
  body: string;
  audience: Audience;
  send_at: string;
  sent_at: string | null;
  sent_count: number | null;
}

/** The coach's saved messages, in their order. */
export async function listTemplates(coachId: string): Promise<TemplateRow[]> {
  const { data, error } = await supabase
    .from('coach_templates')
    .select('*')
    .eq('coach_id', coachId)
    .order('position');
  if (error) return [];
  return (data ?? []) as TemplateRow[];
}

export async function saveTemplate(title: string, body: string): Promise<TemplateRow | null> {
  return rpc<TemplateRow>('coach_save_template', { p_title: title, p_body: body });
}

export async function deleteTemplate(id: string): Promise<boolean> {
  const ok = await rpc<boolean>('coach_delete_template', { p_id: id });
  return ok === true;
}

/** Leave a message for later; the audience works the same as sending now. */
export async function scheduleMessage(
  body: string,
  audience: Audience,
  sendAt: string,
  ref: string | null = null,
): Promise<ScheduledRow | null> {
  return rpc<ScheduledRow>('coach_schedule', {
    p_body: body,
    p_audience: audience,
    p_ref: ref,
    p_send_at: sendAt,
  });
}

export async function cancelScheduled(id: string): Promise<boolean> {
  const ok = await rpc<boolean>('coach_cancel_scheduled', { p_id: id });
  return ok === true;
}

export async function scheduledList(coachId: string): Promise<ScheduledRow[]> {
  const rows = await rpc<ScheduledRow[]>('coach_scheduled_list', { c: coachId });
  return rows ?? [];
}

/** Send anything that has come due. Returns how many went. */
export async function sendDue(): Promise<number> {
  const n = await rpc<number>('coach_send_due', {});
  return typeof n === 'number' ? n : 0;
}

// ── What clients say (migration 049) ───────────────────────────────────────

export interface TestimonialRow {
  id: string;
  quote: string;
  who: string;
  position: number;
}

/** The coach's testimonials, in their order. Empty for a new coach. */
export async function listTestimonials(coachId: string): Promise<TestimonialRow[]> {
  const { data, error } = await supabase
    .from('coach_testimonials')
    .select('*')
    .eq('coach_id', coachId)
    .order('position');
  if (error) return [];
  return (data ?? []) as TestimonialRow[];
}

export async function addTestimonial(quote: string, who: string): Promise<TestimonialRow | null> {
  return rpc<TestimonialRow>('coach_add_testimonial', { p_quote: quote, p_who: who });
}

export async function deleteTestimonial(id: string): Promise<boolean> {
  const ok = await rpc<boolean>('coach_delete_testimonial', { p_id: id });
  return ok === true;
}

// ── The coach's own payments (migration 050) ───────────────────────────────
//
// The secret key is write-only: it goes up through coach_save_payments and
// never comes back. The screen only ever learns whether one is set.

export interface PaymentStatus {
  publishable_key: string;
  has_secret: boolean;
  currency: string;
  price_cents: number | null;
  price_label: string;
  connected_at: string | null;
}

export async function paymentStatus(): Promise<PaymentStatus | null> {
  return rpc<PaymentStatus>('coach_payment_status', {});
}

export async function savePayments(input: {
  publishable: string;
  secret?: string;
  priceCents?: number | null;
  priceLabel?: string;
  currency?: string;
}): Promise<PaymentStatus | null> {
  return rpc<PaymentStatus>('coach_save_payments', {
    p_publishable: input.publishable,
    p_secret: input.secret ?? null,
    p_price_cents: input.priceCents ?? null,
    p_price_label: input.priceLabel ?? '',
    p_currency: input.currency ?? 'usd',
  });
}

export async function disconnectPayments(): Promise<boolean> {
  const ok = await rpc<boolean>('coach_disconnect_payments', {});

  return ok === true;
}

// ── Contracts the coach co-signs (migration 052) ───────────────────────────

export interface ContractRow {
  id: string;
  goal_id: string;
  change: string;
  terms: string;
  signed_at: string | null;
  coach_signed_at: string | null;
  coach_signature: string | null;
}

/** One client's signed commitments, with whether the coach has co-signed. */
export async function clientContracts(coachId: string, clientId: string): Promise<ContractRow[]> {
  const rows = await rpc<ContractRow[]>('coach_client_contracts', { c: coachId, client: clientId });
  return rows ?? [];
}

export async function signContract(contractId: string, signature: string | null = null) {
  return rpc<{ contract_id: string; signed_at: string }>('coach_sign_contract', {
    p_contract: contractId,
    p_signature: signature,
  });
}

export async function saveContractTemplate(title: string, body: string) {
  return rpc<{ id: string; title: string; body: string }>('coach_save_contract_template', {
    p_title: title,
    p_body: body,
  });
}

/** The coach's own contract text, for the client's promise screen. */
export async function contractTemplate() {
  return rpc<{ id: string; title: string; body: string }>('coach_contract_template', {});
}

/** Send one client a contract to sign (migration 056). */
export async function sendContract(clientId: string, title: string, body: string) {
  return rpc<{ id: string; title: string; body: string; created_at: string }>('coach_send_contract', {
    p_client: clientId,
    p_title: title,
    p_body: body,
  });
}

/** A contract on the client's own account, as the promise screen shows it. */
export interface ClientContract {
  id: string;
  title: string;
  body: string;
  signed_at: string | null;
  signature: string | null;
  created_at: string;
  coach_name: string | null;
  coach_signed_at: string | null;
}

/** Everything the client has signed or been sent, newest first (migration 056). */
export async function myContracts(): Promise<ClientContract[]> {
  const rows = await rpc<ClientContract[]>('my_contracts', {});
  return rows ?? [];
}

/** The client signs the contract their coach sent. */
export async function signMyContract(contractId: string, signature: string) {
  return rpc<{ id: string; signed_at: string }>('my_sign_contract', {
    p_contract: contractId,
    p_signature: signature,
  });
}

// ── Sessions (migration 053) ───────────────────────────────────────────────

export interface SessionRow {
  id: string;
  starts_at: string;
  minutes: number;
  notes: string;
  actions: string[];
  replay_url: string;
}

/** The client's own next session, with the coach's notes for it. */
export async function myNextSession(): Promise<SessionRow | null> {
  return rpc<SessionRow>('my_next_session', {});
}

export async function nextSessionFor(coachId: string, clientId: string): Promise<SessionRow | null> {
  return rpc<SessionRow>('coach_next_session', { c: coachId, client: clientId });
}

export async function saveSession(input: {
  clientId: string;
  startsAt: string;
  minutes?: number;
  notes?: string;
  actions?: string[];
  replay?: string;
}): Promise<{ id: string; starts_at: string } | null> {
  return rpc('coach_save_session', {
    p_client: input.clientId,
    p_starts: input.startsAt,
    p_minutes: input.minutes ?? 60,
    p_notes: input.notes ?? '',
    p_actions: input.actions ?? [],
    p_replay: input.replay ?? '',
  });
}

// ── The coach's journal prompts (migrations 054 and 057) ──────────────────

export interface JournalPromptRow {
  id: string;
  text: string;
  weekday: number | null;
  position: number;
}

/** What the coach has written for their clients' journal. */
export async function journalPrompts(): Promise<JournalPromptRow[]> {
  const rows = await rpc<JournalPromptRow[]>('coach_journal_prompts', {});
  return rows ?? [];
}

/** Write one prompt; `weekday` pins it to a day, null puts it in the rotation. */
export async function saveJournalPrompt(text: string, weekday: number | null = null) {
  return rpc<JournalPromptRow>('coach_save_journal_prompt', { p_text: text, p_weekday: weekday });
}

export async function deleteJournalPrompt(id: string): Promise<boolean> {
  const ok = await rpc<boolean>('coach_delete_journal_prompt', { p_id: id });
  return ok === true;
}

// ── The coach's journal prompt and signature exercise (migration 054) ──────

export interface JournalPrompt {
  id: string;
  text: string;
}

/** Today's prompt from the client's coach, or null when they wrote none. */
export async function myJournalPrompt(): Promise<JournalPrompt | null> {
  return rpc<JournalPrompt>('my_journal_prompt', {});
}

export async function myResetExercise(): Promise<{ title: string; intro: string } | null> {
  return rpc<{ title: string; intro: string }>('my_reset_exercise', {});
}

export async function saveResetExercise(title: string, intro: string) {
  return rpc<{ title: string; intro: string }>('coach_save_reset_exercise', {
    p_title: title,
    p_intro: intro,
  });
}

// ── The client's own profile (migration 055) ───────────────────────────────

export interface ClientProfile {
  role: string;
  photo_url: string;
  share_journal: boolean;
  notify_email: boolean;
  notify_whatsapp: boolean;
}

export async function myClientProfile(): Promise<ClientProfile | null> {
  return rpc<ClientProfile>('my_client_profile', {});
}

export async function saveClientProfile(patch: Partial<ClientProfile>): Promise<ClientProfile | null> {
  return rpc<ClientProfile>('save_client_profile', {
    p_role: patch.role ?? null,
    p_photo: patch.photo_url ?? null,
    p_share_journal: patch.share_journal ?? null,
    p_notify_email: patch.notify_email ?? null,
    p_notify_whatsapp: patch.notify_whatsapp ?? null,
  });
}

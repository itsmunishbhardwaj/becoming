// The between-session brief, from the client's real rows.
//
// PRD §3D "Coach dashboard with a between-session brief: a one-page summary per
// client before each session, plus at-risk flags when a client goes quiet" and
// §3E admin screen 2 ("Client page … and the between-session brief").
//
// Everything here is computed from rows that already exist — coach_clients,
// the program, coach_lesson_progress, coach_attempts, coach_messages,
// coach_wins and coach_client_notes (035). The one written sentence comes from
// the model when a key is configured, and is cached against a hash of the facts
// it was written from, so opening the same brief twice costs one call at most.

import { createHash } from 'node:crypto';

export interface BriefModule {
  title: string;
  lessons: number;
  done: number;
  percent: number;
}

export interface BriefFacts {
  client: {
    id: string;
    name: string;
    email: string;
    status: string;
    goal: string;
    joined_at: string | null;
    days_in_program: number | null;
  };
  program: { name: string; modules: number };
  modules: BriefModule[];
  lessons: { total: number; done: number; in_progress: number; percent: number };
  activity: {
    /** Days in the last 14 with any progress, attempt or message from the client. */
    days: string[];
    last_active_at: string | null;
    quiet_days: number | null;
    at_risk: boolean;
  };
  attempts: { title: string; score: number | null; max_score: number | null; passed: boolean | null; at: string }[];
  weak_topics: string[];
  messages: { from_client: number; from_coach: number; last_at: string | null; last_from_client: string };
  wins: { count: number; latest: string; latest_at: string | null };
  notes: { body: string; at: string }[];
  /** Deterministic lines the page can show with or without the model. */
  lines: { label: string; text: string }[];
  question: string;
}

const DAY = 86_400_000;

function isoDay(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function daysBetween(from: string | null, to: Date): number | null {
  if (!from) return null;
  const start = new Date(from).getTime();
  if (Number.isNaN(start)) return null;
  return Math.max(0, Math.floor((to.getTime() - start) / DAY));
}

/** Assemble the facts for one client. Returns null when they are not this coach's. */
export async function clientBrief(sb: any, coachId: string, clientId: string): Promise<BriefFacts | null> {
  const { data: clientRow } = await sb
    .from('coach_clients')
    .select('id,coach_id,client_id,name,email,status,goal,joined_at,created_at')
    .eq('coach_id', coachId)
    .eq('client_id', clientId)
    .maybeSingle();
  if (!clientRow) return null;
  const client = clientRow as Record<string, any>;

  const { data: programRow } = await sb
    .from('coach_programs')
    .select('id,name')
    .eq('coach_id', coachId)
    .eq('is_active', true)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  const programId = (programRow as { id?: string } | null)?.id ?? null;

  let modules: { id: string; title: string; position: number }[] = [];
  let lessons: { id: string; module_id: string; title: string }[] = [];
  if (programId) {
    const { data: moduleRows } = await sb
      .from('coach_modules')
      .select('id,title,position')
      .eq('program_id', programId)
      .order('position', { ascending: true });
    modules = (moduleRows ?? []) as typeof modules;
    if (modules.length) {
      const { data: lessonRows } = await sb
        .from('coach_lessons')
        .select('id,module_id,title')
        .in('module_id', modules.map((m) => m.id))
        .order('position', { ascending: true });
      lessons = (lessonRows ?? []) as typeof lessons;
    }
  }

  const { data: progressRows } = await sb
    .from('coach_lesson_progress')
    .select('lesson_id,status,percent,updated_at')
    .eq('client_id', clientId);
  const progress = (progressRows ?? []) as { lesson_id: string; status: string; percent: number; updated_at: string }[];
  const progressByLesson = new Map(progress.map((p) => [p.lesson_id, p]));

  const lessonIds = new Set(lessons.map((l) => l.id));
  const done = progress.filter((p) => lessonIds.has(p.lesson_id) && (p.status === 'done' || p.percent >= 100)).length;
  const inProgress = progress.filter((p) => lessonIds.has(p.lesson_id) && p.status === 'in_progress' && p.percent < 100).length;

  const briefModules: BriefModule[] = modules.map((m) => {
    const own = lessons.filter((l) => l.module_id === m.id);
    const ownDone = own.filter((l) => {
      const p = progressByLesson.get(l.id);
      return !!p && (p.status === 'done' || p.percent >= 100);
    }).length;
    return {
      title: m.title,
      lessons: own.length,
      done: ownDone,
      percent: own.length ? Math.round((ownDone / own.length) * 100) : 0,
    };
  });

  const { data: attemptRows } = await sb
    .from('coach_attempts')
    .select('assessment_id,score,max_score,passed,submitted_at,weak_topics,started_at')
    .eq('client_id', clientId)
    .order('started_at', { ascending: false })
    .limit(10);
  const rawAttempts = (attemptRows ?? []) as Record<string, any>[];
  const assessmentIds = [...new Set(rawAttempts.map((a) => String(a['assessment_id'])))];
  const titles = new Map<string, string>();
  if (assessmentIds.length) {
    const { data: assessmentRows } = await sb
      .from('coach_assessments')
      .select('id,title,coach_id')
      .in('id', assessmentIds);
    for (const a of (assessmentRows ?? []) as { id: string; title: string; coach_id: string }[]) {
      if (a.coach_id === coachId) titles.set(a.id, a.title);
    }
  }
  const attempts = rawAttempts
    .filter((a) => titles.has(String(a['assessment_id'])))
    .map((a) => ({
      title: titles.get(String(a['assessment_id'])) ?? '',
      score: a['score'] as number | null,
      max_score: a['max_score'] as number | null,
      passed: a['passed'] as boolean | null,
      at: String(a['submitted_at'] ?? a['started_at'] ?? ''),
    }));
  const weakTopics = [...new Set(rawAttempts.flatMap((a) => (Array.isArray(a['weak_topics']) ? (a['weak_topics'] as string[]) : [])))];

  const { data: threadRow } = await sb
    .from('coach_threads')
    .select('id,last_message_at')
    .eq('coach_id', coachId)
    .eq('client_id', clientId)
    .maybeSingle();
  const threadId = (threadRow as { id?: string } | null)?.id ?? null;
  let messages = { from_client: 0, from_coach: 0, last_at: null as string | null, last_from_client: '' };
  let messageDays: string[] = [];
  if (threadId) {
    const { data: messageRows } = await sb
      .from('coach_messages')
      .select('sender_id,body,created_at')
      .eq('thread_id', threadId)
      .order('created_at', { ascending: false })
      .limit(200);
    const rows = (messageRows ?? []) as { sender_id: string; body: string; created_at: string }[];
    const fromClient = rows.filter((r) => r.sender_id === clientId);
    messages = {
      from_client: fromClient.length,
      from_coach: rows.length - fromClient.length,
      last_at: rows[0]?.created_at ?? null,
      last_from_client: fromClient[0]?.body?.slice(0, 200) ?? '',
    };
    messageDays = fromClient.map((r) => isoDay(r.created_at)).filter((d): d is string => !!d);
  }

  // Check-ins (047) are the coach's own daily question answered by the client.
  // They are read here because the "Check-ins" line used to be built out of
  // lesson, quiz, message and win days, which meant a client who only checked
  // in read as "0 active days" on the coach's page.
  const { data: checkinRows } = await sb
    .from('coach_checkins')
    .select('on_date,created_at')
    .eq('coach_id', coachId)
    .eq('client_id', clientId)
    .order('on_date', { ascending: false })
    .limit(120);
  const checkinDays = ((checkinRows ?? []) as { on_date: string | null; created_at: string }[])
    .map((k) => (k.on_date ? String(k.on_date).slice(0, 10) : isoDay(k.created_at)))
    .filter((d): d is string => !!d);

  const { data: winRows } = await sb
    .from('coach_wins')
    .select('body,created_at')
    .eq('coach_id', coachId)
    .eq('client_id', clientId)
    .eq('hidden', false)
    .order('created_at', { ascending: false })
    .limit(20);
  const wins = (winRows ?? []) as { body: string; created_at: string }[];

  const { data: noteRows } = await sb
    .from('coach_client_notes')
    .select('body,created_at')
    .eq('coach_id', coachId)
    .eq('client_id', clientId)
    .order('created_at', { ascending: false })
    .limit(5);
  const notes = ((noteRows ?? []) as { body: string; created_at: string }[]).map((n) => ({ body: n.body, at: n.created_at }));

  const now = new Date();
  const activityDays = [
    ...progress.map((p) => isoDay(p.updated_at)),
    ...attempts.map((a) => isoDay(a.at)),
    ...messageDays,
    ...checkinDays,
    ...wins.map((w) => isoDay(w.created_at)),
  ].filter((d): d is string => !!d);
  // The line is labelled "Check-ins", so it counts check-ins and nothing else.
  const checkinLast14 = new Set(checkinDays.filter((d) => (now.getTime() - new Date(d).getTime()) / DAY < 14));
  const last14 = new Set(activityDays.filter((d) => (now.getTime() - new Date(d).getTime()) / DAY < 14));
  const lastActive = activityDays.sort().at(-1) ?? null;
  const quietDays = daysBetween(lastActive, now);

  const joined = (client['joined_at'] as string | null) ?? (client['created_at'] as string | null) ?? null;
  const name = String(client['name'] || client['email'] || 'This client');
  const weakest = briefModules.slice().sort((a, b) => a.percent - b.percent).find((m) => m.lessons > 0);

  const lines: { label: string; text: string }[] = [
    {
      label: 'Lessons',
      text: `${done} of ${lessons.length} finished${inProgress ? `, ${inProgress} in progress` : ''}.`,
    },
    {
      label: 'Last active',
      text: quietDays === null ? 'No activity yet.' : quietDays === 0 ? 'Today.' : `${quietDays} day${quietDays === 1 ? '' : 's'} ago.`,
    },
    {
      label: 'Check-ins',
      text: `${checkinLast14.size} active day${checkinLast14.size === 1 ? '' : 's'} in the last two weeks.`,
    },
    {
      label: 'Messages',
      text: messages.from_client
        ? `${messages.from_client} from them, ${messages.from_coach} from you.`
        : 'Nothing from them yet.',
    },
    {
      label: 'Scores',
      text: attempts.length
        ? `${attempts[0].title}: ${attempts[0].score ?? '—'}/${attempts[0].max_score ?? '—'}${attempts[0].passed === false ? ', not passed' : attempts[0].passed ? ', passed' : ''}.`
        : 'No quiz or exam attempt yet.',
    },
    {
      label: 'Wins',
      text: wins.length ? `${wins.length} posted. Latest: ${wins[0].body.slice(0, 120)}` : 'None posted yet.',
    },
  ];

  const question = weakTopics.length
    ? `Their weak areas are ${weakTopics.slice(0, 3).join(', ')}. Start there.`
    : weakest && weakest.percent < 100
      ? `${weakest.title} is at ${weakest.percent}%. Start with the lesson they stopped in.`
      : messages.last_from_client
        ? `Their last message: "${messages.last_from_client.slice(0, 120)}"`
        : 'Ask what changed since the last session.';

  return {
    client: {
      id: clientId,
      name,
      email: String(client['email'] ?? ''),
      status: String(client['status'] ?? ''),
      goal: String(client['goal'] ?? ''),
      joined_at: joined,
      days_in_program: daysBetween(joined, now),
    },
    program: { name: (programRow as { name?: string } | null)?.name ?? '', modules: modules.length },
    modules: briefModules,
    lessons: {
      total: lessons.length,
      done,
      in_progress: inProgress,
      percent: lessons.length ? Math.round((done / lessons.length) * 100) : 0,
    },
    activity: {
      days: [...checkinLast14].sort(),
      last_active_at: lastActive,
      quiet_days: quietDays,
      at_risk: quietDays !== null && quietDays >= 3,
    },
    attempts,
    weak_topics: weakTopics.slice(0, 6),
    messages,
    wins: {
      count: wins.length,
      latest: wins[0]?.body.slice(0, 200) ?? '',
      latest_at: wins[0]?.created_at ?? null,
    },
    notes,
    lines,
    question,
  };
}

export function factsHash(facts: BriefFacts): string {
  return createHash('sha256').update(JSON.stringify(facts)).digest('hex').slice(0, 32);
}

/**
 * The one written paragraph: what changed, what to raise, what to celebrate.
 * Cached against the facts hash, so it is rewritten only when the data moves.
 */
export async function briefSummary(
  sb: any,
  coachId: string,
  clientId: string,
  facts: BriefFacts,
  opts: { force?: boolean } = {},
): Promise<{ summary: string; source: 'model' | 'facts' | 'cache' }> {
  const hash = factsHash(facts);
  if (!opts.force) {
    const { data } = await sb
      .from('coach_brief_summaries')
      .select('facts_hash,summary')
      .eq('coach_id', coachId)
      .eq('client_id', clientId)
      .maybeSingle();
    const cached = data as { facts_hash?: string; summary?: string } | null;
    if (cached?.summary && cached.facts_hash === hash) return { summary: cached.summary, source: 'cache' };
  }

  const fallback = facts.lines.map((l) => `${l.label}: ${l.text}`).join(' ') + ` ${facts.question}`;
  const key = process.env['CARTER_LLM_API_KEY'];
  if (!key) return { summary: fallback, source: 'facts' };

  const baseURL = process.env['CARTER_LLM_BASE_URL'] ?? 'https://api.openai.com/v1';
  const model = process.env['CARTER_LLM_MODEL'] ?? 'openai/gpt-oss-120b';
  const prompt = [
    'You write a coach\'s between-session brief. Three short sentences, plain English, no headings, no bullet points.',
    'First: what changed since the last session. Second: the one thing to raise with them. Third: what to celebrate, if anything.',
    'Use only the facts given. Never invent a number, a lesson name or a quote. No praise of the coach. No "as an AI".',
    `Facts: ${JSON.stringify({
      name: facts.client.name,
      status: facts.client.status,
      goal: facts.client.goal,
      days_in_program: facts.client.days_in_program,
      lessons: facts.lessons,
      modules: facts.modules,
      activity: facts.activity,
      attempts: facts.attempts,
      weak_topics: facts.weak_topics,
      messages: facts.messages,
      wins: facts.wins,
      notes: facts.notes.map((n) => n.body),
    })}`,
  ].join('\n');

  try {
    const res = await fetch(`${baseURL.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], temperature: 0.3, max_tokens: 220 }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`model answered ${res.status}`);
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = json.choices?.[0]?.message?.content?.trim() ?? '';
    if (!text) throw new Error('empty');
    const summary = text.replace(/\s+/g, ' ').slice(0, 700);
    await sb.from('coach_brief_summaries').upsert(
      { coach_id: coachId, client_id: clientId, facts_hash: hash, summary, model, created_at: new Date().toISOString() },
      { onConflict: 'coach_id,client_id' },
    );
    return { summary, source: 'model' };
  } catch (err) {
    console.error('[brief:summary]', err);
    return { summary: fallback, source: 'facts' };
  }
}

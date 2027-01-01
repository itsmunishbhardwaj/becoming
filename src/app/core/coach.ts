// Coaching layer data — the "Becoming for Coaches" design layer (v2).
//
// Everything here is client-side sample data for the coaching surfaces: the
// coach's profile, the client's program, the coaching items that sit inside the
// calendar, and the coach-side web screens. Nothing here touches Supabase.

export type CoachCat = 'ai' | 'career' | 'relationships' | 'health' | 'reading';

/** Category colours in the order the coaching screens use them. */
export const COACH_CATS: CoachCat[] = ['ai', 'career', 'relationships', 'health', 'reading'];

export function catColor(cat: CoachCat): string {
  return `var(--cat-${cat})`;
}

// ── The coach ───────────────────────────────────────────────────────────────

/** The name the app ships with when no human coach has been set. */
export const DEFAULT_COACH_NAME = 'Carter';

export interface CoachProfile {
  name: string;
  program: string;
  color: string;
  tone: { warm: number; playful: number };
  phrases: string[];
  learned: { label: string; meta: string }[];
}

export const COACH_COLORS = ['#06344F', '#0A6FA8', '#2E6B4F', '#8A2F4B', '#5B4A9C'];

export const COACH: CoachProfile = {
  name: DEFAULT_COACH_NAME,
  program: 'EPICC',
  color: '#06344F',
  tone: { warm: 62, playful: 38 },
  phrases: [
    'Early and short beats late and perfect',
    'Bring me the story',
    'What would being seen look like?',
  ],
  learned: [
    { label: 'EPICC framework and worksheets', meta: '14 files' },
    { label: 'Program videos', meta: '85 transcripts' },
  ],
};

// ── The client (the person using the app) ───────────────────────────────────

export interface Module {
  key: string;
  name: string;
  blurb: string;
  weeks: string;
  percent: number;
  cat: CoachCat;
}

export const MODULES: Module[] = [
  { key: 'exposure',      name: 'Exposure',      blurb: 'Get in the room and be heard',      weeks: 'Weeks 1 to 2',  percent: 100, cat: 'ai' },
  { key: 'performance',   name: 'Performance',   blurb: 'Show the results that matter',      weeks: 'Weeks 3 to 5',  percent: 100, cat: 'career' },
  { key: 'image',         name: 'Image',         blurb: 'Decide how people see you',         weeks: 'Weeks 6 to 8',  percent: 40,  cat: 'relationships' },
  { key: 'communication', name: 'Communication', blurb: 'Say it so it lands',                weeks: 'Weeks 9 to 10', percent: 0,   cat: 'health' },
  { key: 'change',        name: 'Change',        blurb: 'Believe you are a leader',          weeks: 'Weeks 11 to 12', percent: 0,  cat: 'reading' },
];

export function moduleStatus(m: Module): string {
  if (m.percent >= 100) return 'Done';
  if (m.percent > 0) return 'Now';
  return 'Opens later';
}

export interface ClientSelf {
  name: string;
  initial: string;
  week: number;
  ofWeeks: number;
  role: string;
  streak: number;
  /** The commitment the coach set for today. */
  todayLine: string;
}

export const SELF: ClientSelf = {
  name: 'Maya',
  initial: 'M',
  week: 6,
  ofWeeks: 12,
  role: 'director at a technology company',
  streak: 9,
  todayLine: 'Speak first today.',
};

// ── Commitments ─────────────────────────────────────────────────────────────

export interface Commitment {
  id: string;
  text: string;
  done: boolean;
}

export const COMMITMENTS: Commitment[] = [
  { id: 'c1', text: 'Speak first in one meeting', done: true },
  { id: 'c2', text: 'Send the one-line summary after it', done: false },
  { id: 'c3', text: 'Note one moment you felt seen', done: false },
];

// ── Connected calendars ─────────────────────────────────────────────────────

export type CalSourceKey = 's' | 'g' | 'o' | 'a' | 'i';

export interface CalSource {
  key: CalSourceKey;
  label: string;
  color: string;
  /** Shown as a toggle on the Connect calendars screen. */
  connectable: boolean;
  /** Extra line under the label on the connect screen. */
  hint: string;
  connected: boolean;
  shown: boolean;
}

export const CAL_SOURCES: CalSource[] = [
  { key: 's', label: 'Coaching', color: 'var(--coach-brand)', connectable: false, hint: 'Sessions, lessons and commitments', connected: true,  shown: true },
  { key: 'g', label: 'Google Calendar',       color: '#5B8DEF',           connectable: true,  hint: 'Work and family',                 connected: true,  shown: true },
  { key: 'o', label: 'Outlook',               color: '#3BA7A0',           connectable: true,  hint: 'Office calendar',                 connected: true,  shown: true },
  { key: 'a', label: 'Apple Calendar',        color: '#8B8B8B',           connectable: true,  hint: 'iPhone and Mac',                  connected: true,  shown: true },
  { key: 'i', label: 'Another calendar',      color: '#A89070',           connectable: true,  hint: 'Paste a calendar link',           connected: false, shown: true },
];

// ── The coaching items that sit in the calendar ─────────────────────────────

export interface CoachingEvent {
  id: string;
  source: CalSourceKey;
  /** 24h decimal hour, e.g. 7.5 = 07:30. */
  start: number;
  hours: number;
  title: string;
  detail: string;
  cat: CoachCat;
  /** 0 = Sunday, matching the week grid. */
  dow: number;
}

export const COACHING_WEEK: CoachingEvent[] = [
  { id: 'e1',  source: 's', start: 7.5,  hours: 0.7,  title: 'Check-in',        detail: '',                cat: 'relationships', dow: 1 },
  { id: 'e2',  source: 'g', start: 9,    hours: 1,    title: 'Planning',        detail: '',                cat: 'ai',            dow: 1 },
  { id: 'e3',  source: 's', start: 12,   hours: 0.7,  title: 'Lesson',          detail: 'Speaking so people remember', cat: 'ai', dow: 1 },
  { id: 'e4',  source: 'o', start: 13,   hours: 1.5,  title: 'Budget review',   detail: '',                cat: 'career',        dow: 1 },
  { id: 'e5',  source: 's', start: 7.5,  hours: 0.7,  title: 'Check-in',        detail: '',                cat: 'relationships', dow: 2 },
  { id: 'e6',  source: 'g', start: 8.75, hours: 0.75, title: 'Team standup',    detail: '',                cat: 'ai',            dow: 2 },
  { id: 'e7',  source: 'o', start: 10,   hours: 1,    title: 'Leadership meeting', detail: 'Your coach: speak first', cat: 'career',  dow: 2 },
  { id: 'e8',  source: 's', start: 12,   hours: 0.7,  title: 'Lesson',          detail: 'Speaking so people remember', cat: 'ai', dow: 2 },
  { id: 'e9',  source: 'g', start: 14,   hours: 1,    title: 'Sam, 1 on 1',     detail: '',                cat: 'ai',            dow: 2 },
  { id: 'e10', source: 's', start: 16,   hours: 0.7,  title: 'Send summary',    detail: 'Commitment 2 of 3', cat: 'health',      dow: 2 },
  { id: 'e11', source: 'a', start: 17.2, hours: 0.8,  title: 'Yoga',            detail: '',                cat: 'health',        dow: 2 },
  { id: 'e12', source: 's', start: 7.5,  hours: 0.7,  title: 'Check-in',        detail: '',                cat: 'relationships', dow: 3 },
  { id: 'e13', source: 'o', start: 9.5,  hours: 2,    title: 'Product review',  detail: '',                cat: 'career',        dow: 3 },
  { id: 'e14', source: 's', start: 12,   hours: 0.7,  title: 'Quiz',            detail: 'Image, 5 questions', cat: 'ai',         dow: 3 },
  { id: 'e15', source: 'g', start: 15,   hours: 1,    title: 'Interview',       detail: '',                cat: 'ai',            dow: 3 },
  { id: 'e16', source: 's', start: 7.5,  hours: 0.7,  title: 'Check-in',        detail: '',                cat: 'relationships', dow: 4 },
  { id: 'e17', source: 'g', start: 9,    hours: 1,    title: 'Design sync',     detail: '',                cat: 'ai',            dow: 4 },
  { id: 'e18', source: 's', start: 14,   hours: 1,    title: 'Session',         detail: 'with your coach',    cat: 'career',        dow: 4 },
  { id: 'e19', source: 'o', start: 16,   hours: 1,    title: 'Town hall',       detail: '',                cat: 'career',        dow: 4 },
  { id: 'e20', source: 's', start: 7.5,  hours: 0.7,  title: 'Check-in',        detail: '',                cat: 'relationships', dow: 5 },
  { id: 'e21', source: 'g', start: 10,   hours: 1.5,  title: 'Roadmap',         detail: '',                cat: 'ai',            dow: 5 },
  { id: 'e22', source: 's', start: 12,   hours: 0.7,  title: 'Practice',        detail: 'Asking for the VP role', cat: 'ai',   dow: 5 },
  { id: 'e23', source: 's', start: 16,   hours: 0.7,  title: 'Journal',         detail: '',                cat: 'reading',       dow: 5 },
  { id: 'e24', source: 'a', start: 9,    hours: 1.5,  title: 'Hike with Priti', detail: '',                cat: 'health',        dow: 6 },
  { id: 'e25', source: 's', start: 18,   hours: 0.7,  title: 'Plan my week',    detail: '',                cat: 'health',        dow: 0 },
];

/** Tuesday's day view — the client's real day, coaching mixed in. */
export const COACHING_DAY: CoachingEvent[] = COACHING_WEEK.filter((e) => e.dow === 2);

// ── Lesson, quiz, practice ──────────────────────────────────────────────────

export interface LessonItem {
  title: string;
  meta: string;
  watched: boolean;
  kind: 'video' | 'pdf' | 'quiz';
}

export interface Lesson {
  module: string;
  title: string;
  meta: string;
  progress: number;
  resumeAt: string;
  items: LessonItem[];
}

export const LESSON: Lesson = {
  module: 'Image',
  title: 'Speaking so people remember',
  meta: '4 minutes with your coach. You left off at 1:32.',
  progress: 38,
  resumeAt: '1:32',
  items: [
    { title: 'What people notice first',              meta: 'Watched',      watched: true,  kind: 'video' },
    { title: 'Your two-minute introduction',          meta: 'Watched',      watched: true,  kind: 'video' },
    { title: 'Speaking so people remember',           meta: '4 min',        watched: false, kind: 'video' },
    { title: 'Worksheet: how I want to be seen',      meta: 'PDF',          watched: false, kind: 'pdf' },
    { title: 'Practice quiz',                         meta: '5 questions',  watched: false, kind: 'quiz' },
  ],
};

export interface QuizQuestion {
  question: string;
  options: string[];
  correct: number;
  right: string;
  close: string;
  explain: string;
}

export const QUIZ: QuizQuestion = {
  question: 'You are new to the leadership meeting. What helps people remember you?',
  options: [
    'Wait until someone asks for my view',
    'Share one clear point in the first two minutes',
    'Send my thoughts by email later',
  ],
  correct: 1,
  right: 'Exactly.',
  close: 'Close. Here is what I teach.',
  explain: 'Early and short beats late and perfect. We covered this in Exposure, lesson 2.',
};

export interface PracticeScore {
  label: string;
  verdict: string;
  percent: number;
}

export const PRACTICE = {
  title: 'Asking for the VP role',
  chips: ['I\u2019ll play your boss', '5 minutes'],
  lines: [
    { who: 'coach' as const, text: '\u201cMaya, you wanted to talk about your next step?\u201d' },
    { who: 'me' as const,    text: 'Yes. I want to lead the platform group. Here\u2019s what changed this year.' },
    { who: 'coach' as const, text: '\u201cGo on. What changed?\u201d' },
  ],
  scores: [
    { label: 'Clear ask',     verdict: 'Strong',   percent: 90 },
    { label: 'Results first', verdict: 'Strong',   percent: 80 },
    { label: 'Calm pace',     verdict: 'Try again', percent: 45 },
  ] as PracticeScore[],
  feedback: 'You said it in one sentence',
};

// ── Wins ────────────────────────────────────────────────────────────────────

export interface Win {
  id: string;
  name: string;
  catIndex: number;
  text: string;
  cheers: number;
}

export const WINS: Win[] = [
  { id: 'w1', name: 'Grace', catIndex: 3, text: 'Told my boss I want the regional role. My hands shook. I said it anyway.', cheers: 9 },
  { id: 'w2', name: 'Tom',   catIndex: 4, text: 'Cut my update from ten slides to two. The CFO said thank you.',           cheers: 7 },
  { id: 'w3', name: 'Maya',  catIndex: 2, text: 'Spoke first in the leadership meeting. Again.',                               cheers: 11 },
];

export const WIN_QUESTION = 'What did you say this week that you used to keep to yourself?';

// ── The coach's clients ─────────────────────────────────────────────────────

export interface Person {
  id: string;
  name: string;
  catIndex: number;
  /** One line on what is going on. */
  note: string;
  statusLabel: string;
  needsYou: boolean;
  lastSeen: string;
  module: string;
  checkins: string;
}

export const PEOPLE: Person[] = [
  { id: 'priya',  name: 'Priya',  catIndex: 0, note: 'No check-in for 4 days. Last wrote about a hard week at work.', statusLabel: 'Reach out', needsYou: true,  lastSeen: '4 days ago', module: 'Performance',   checkins: '2 of 5' },
  { id: 'marcus', name: 'Marcus', catIndex: 1, note: 'Skipped the Image lesson twice. Check-ins are steady.',        statusLabel: 'Reach out', needsYou: true,  lastSeen: 'Today',      module: 'Image',         checkins: '4 of 5' },
  { id: 'maya',   name: 'Maya',   catIndex: 2, note: 'Big meeting today. Spoke first in three meetings.',            statusLabel: 'On track',  needsYou: false, lastSeen: 'Today',      module: 'Image',         checkins: '5 of 5' },
  { id: 'grace',  name: 'Grace',  catIndex: 3, note: 'Nine days in a row. Ready for Communication.',                 statusLabel: 'On track',  needsYou: false, lastSeen: 'Today',      module: 'Image',         checkins: '5 of 5' },
  { id: 'tom',    name: 'Tom',    catIndex: 4, note: 'Finished module 3 and passed the quiz.',                        statusLabel: 'On track',  needsYou: false, lastSeen: 'Yesterday',  module: 'Communication', checkins: '4 of 5' },
];

export const CLIENT_TOTAL = 12;

/** The coach dashboard's "who needs you first" list. */
export const NEEDS_YOU = [
  { id: 'priya',  action: 'Reach out',  why: 'No check-in for 4 days' },
  { id: 'marcus', action: 'Reach out',  why: 'Skipped the Image lesson twice' },
  { id: 'maya',   action: 'Cheer on',   why: 'Big meeting today' },
  { id: 'grace',  action: 'Celebrate',  why: 'Nine days in a row' },
];

export const TODAY_SESSIONS = [
  { time: '11:00', who: 'Grace',            meta: 'Brief ready' },
  { time: '2:00',  who: 'Tom',              meta: 'Brief ready' },
  { time: '4:30',  who: 'New client call',  meta: 'Discovery' },
];

export const WHERE_PEOPLE_ARE = [
  { module: 'Exposure',      count: 2, catIndex: 0 },
  { module: 'Performance',   count: 3, catIndex: 1 },
  { module: 'Image',         count: 4, catIndex: 2 },
  { module: 'Communication', count: 2, catIndex: 3 },
  { module: 'Change',        count: 1, catIndex: 4 },
];

export const HEARD_THIS_WEEK = [
  { who: 'Five people',   what: 'asked how to speak up with senior leaders', action: 'Record a 3-minute lesson', tint: '#DCE6FB' },
  { who: 'Three people',  what: 'said they are saying yes to too much',      action: 'Add a prompt for Friday',  tint: '#F8E5D3' },
  { who: 'Two questions', what: 'were sent to you directly',                 action: 'Reply now',                tint: '#DCEAE2' },
];

/** Average check-in days per client, week 1 to 6. */
export const CHECKIN_TREND = [3.1, 3.4, 3.3, 3.8, 4.0, 4.2];
export const CHECKIN_GOAL = 4;

// ── Client brief ────────────────────────────────────────────────────────────

export const BRIEF = {
  name: 'Maya',
  when: 'before Thursday at 2:00 PM',
  week: 'Week 6 of 12',
  role: 'director at a technology company',
  rows: [
    { label: 'Did',            text: '9 of 12 daily commitments. Spoke first in three meetings.' },
    { label: 'Skipped',        text: 'The quiz in the Image module' },
    { label: 'Chose to share', text: 'Felt invisible in two staff meetings' },
    { label: 'Promised',       text: 'To present at two leadership meetings this quarter. One is done.' },
  ],
  question: 'What would being seen have looked like in Tuesday\u2019s meeting?',
  /** Two weeks of check-ins, oldest first. */
  checkins: [1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1],
  privacy: 'Maya chooses what you see. Her journal is private unless she shares it.',
};

// ── Messages ────────────────────────────────────────────────────────────────

export interface MessageGroup {
  id: string;
  label: string;
  count: number;
  who: string;
  draft: string;
}

export const MESSAGE_GROUPS: MessageGroup[] = [
  {
    id: 'lapsed',
    label: 'Haven\u2019t checked in lately',
    count: 1,
    who: 'Priya',
    draft: 'Hi Priya, no lesson today. I read what you shared about your week. What would make tomorrow ten percent lighter?',
  },
  {
    id: 'image',
    label: 'Not finished with Image',
    count: 4,
    who: 'Marcus, Maya, Grace and 1 more',
    draft: 'Hi {first name}, this week\u2019s lesson is four minutes long. Watch it before your next meeting, then tell me the one thing you tried.',
  },
  {
    id: 'all',
    label: 'Everyone in EPICC',
    count: 12,
    who: 'The whole program',
    draft: 'Hi {first name}, we\u2019re halfway. Write down one thing people now know about you that they didn\u2019t six weeks ago. Bring it Thursday.',
  },
];

export const SAVED_MESSAGES = ['Week 6 nudge', 'Before a big meeting', 'Well done'];

// ── Program builder ─────────────────────────────────────────────────────────

export interface Course {
  title: string;
  videos: number;
}

export interface ProgramModule extends Module {
  courses: Course[];
  extras: string;
  tint: string;
}

export const PROGRAM: ProgramModule[] = [
  {
    key: 'exposure', name: 'Exposure', blurb: 'Get in the room and be heard', weeks: 'Weeks 1 to 2', percent: 100, cat: 'ai',
    tint: '#E4EBFA', extras: '2 worksheets, 1 daily habit',
    courses: [
      { title: 'Get in the room', videos: 5 },
      { title: 'Meet the people who matter', videos: 4 },
      { title: 'Speak first', videos: 3 },
      { title: 'Build your circle', videos: 4 },
    ],
  },
  {
    key: 'performance', name: 'Performance', blurb: 'Show the results that matter', weeks: 'Weeks 3 to 5', percent: 100, cat: 'career',
    tint: '#FAE6EC', extras: '3 worksheets, 1 quiz',
    courses: [
      { title: 'Pick the results that count', videos: 6 },
      { title: 'Tell the story behind the numbers', videos: 4 },
      { title: 'Lead beyond your team', videos: 5 },
      { title: 'Make your wins visible', videos: 3 },
    ],
  },
  {
    key: 'image', name: 'Image', blurb: 'Decide how people see you', weeks: 'Weeks 6 to 8', percent: 40, cat: 'relationships',
    tint: '#FAEBDD', extras: '2 worksheets, 1 quiz, 1 practice',
    courses: [
      { title: 'How people see you now', videos: 5 },
      { title: 'Executive presence', videos: 4 },
      { title: 'Own the room', videos: 3 },
      { title: 'Your story in two minutes', videos: 4 },
    ],
  },
  {
    key: 'communication', name: 'Communication', blurb: 'Say it so it lands', weeks: 'Weeks 9 to 10', percent: 0, cat: 'health',
    tint: '#E0EFE6', extras: '1 worksheet, 2 practices',
    courses: [
      { title: 'Say it so it lands', videos: 5 },
      { title: 'Push back with care', videos: 4 },
      { title: 'Cut it to one slide', videos: 3 },
      { title: 'Hard conversations', videos: 5 },
    ],
  },
  {
    key: 'change', name: 'Change', blurb: 'Believe you are a leader', weeks: 'Weeks 11 to 12', percent: 0, cat: 'reading',
    tint: '#ECE6F8', extras: '1 self-assessment, 3 journal prompts',
    courses: [
      { title: 'See yourself as a leader', videos: 5 },
      { title: 'Know yourself first', videos: 4 },
      { title: 'Lead with emotional intelligence', videos: 5 },
      { title: 'Confidence that lasts', videos: 4 },
    ],
  },
];

export const PROGRAM_SWITCHES = [
  // Off by default: PRD §5 lists community as "off by default", and a coach
  // who wants a group feed switches it on.
  { key: 'wins',         label: 'Wins feed',  on: false },
  { key: 'quizzes',      label: 'Quizzes',    on: true },
  { key: 'practice',     label: 'Practice',   on: true },
  { key: 'certificates', label: 'Certificates', on: true },
  { key: 'voice',        label: 'Voice notes', on: false },
];

// ── The promise (contract the coach also signs) ─────────────────────────────

export const PROMISE = {
  text: 'I will present at two leadership meetings this quarter.',
  steps: [
    { label: 'January 8', done: true },
    { label: 'Still to do', done: false },
  ],
  signatures: [
    { who: 'client' as const, role: 'You' },
    { who: 'coach' as const, role: 'Your coach' },
  ],
  note: 'One down, one to go. Pick the February meeting and let\u2019s plan your opening line.',
};

// ── Journal ─────────────────────────────────────────────────────────────────

export const JOURNAL_PROMPT = 'Where did you feel seen today?';

export const INSIGHT_NOTE =
  'You spoke first in three meetings since we last met. That\u2019s new for you. Bring that story on Thursday.';

export const SINCE_LAST_SESSION = [
  { label: 'Daily commitments', value: '9 of 12', percent: 75 },
  { label: 'Lessons in Image',  value: '2 of 5',  percent: 40 },
];

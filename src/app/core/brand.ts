import { DEFAULT_WORDS, normaliseWords, type Words } from './words';

// White-label coaching data — the "Becoming for Coaches" layer.
//
// Every coach is a tenant: their own app name, colour, font, domain, sender
// name, invite code and a menu of widgets they switch on. Everything here is
// sample data for the UI. Nothing is persisted to Supabase and nothing reads a
// real tenant yet; the brand lives on this device (see CoachService).

export type WidgetKey =
  | 'lessons'
  | 'library'
  | 'quizzes'
  | 'exam'
  | 'practice'
  | 'wins'
  | 'messages'
  | 'certificates';

export interface Widget {
  key: WidgetKey;
  label: string;
  blurb: string;
  /** Off unless the coach turns it on. */
  defaultOn: boolean;
}

/** The widget menu the coach switches on for their program (PRD 3B). */
export const WIDGETS: Widget[] = [
  { key: 'lessons',      label: 'Lessons with progress',  blurb: 'Modules and videos, resume where you left off', defaultOn: true },
  { key: 'library',      label: 'Content library',        blurb: 'Worksheets, PDFs, links and templates',         defaultOn: true },
  { key: 'quizzes',      label: 'Quizzes',                blurb: 'Five questions at the end of a lesson',         defaultOn: true },
  { key: 'exam',         label: 'Mock exams',             blurb: 'Timed and scored, with retakes',                defaultOn: true },
  { key: 'practice',     label: 'Practice',               blurb: 'Rehearse a hard conversation with the coach',   defaultOn: true },
  { key: 'wins',         label: 'Community wins',         blurb: 'One shared feed: wins, questions, prompts',     defaultOn: true },
  { key: 'messages',     label: 'Messages from you',      blurb: 'Your notes land in your clients\' inbox',       defaultOn: true },
  { key: 'certificates', label: 'Milestones and badges',  blurb: 'Badges at milestones, a certificate at the end', defaultOn: false },
];

export interface Brand {
  appName: string;
  /** The letters on the app icon and the sign-in mark. */
  monogram: string;
  color: string;
  font: 'serif' | 'sans';
  /** The coach's own domain, shown on the sign-in and setup screens. */
  domain: string;
  /** The name a message from the app is sent under. */
  senderName: string;
  /** What a client types to join the program. */
  inviteCode: string;
  widgets: Record<WidgetKey, boolean>;
  /** The coach's own words: their round, their rungs, their framework. */
  words: Words;
}

export const BRAND_COLORS = ['#06344F', '#0A6FA8', '#2E6B4F', '#8A2F4B', '#5B4A9C'];

export const DEFAULT_BRAND: Brand = {
  appName: 'Becoming',
  monogram: 'B',
  color: '#06344F',
  font: 'serif',
  domain: '',
  senderName: '',
  inviteCode: '',
  words: DEFAULT_WORDS,
  widgets: {
    lessons: true,
    library: true,
    quizzes: true,
    exam: true,
    practice: true,
    wins: true,
    messages: true,
    certificates: false,
  },
};

/** True when every widget in the menu is on — used for the "all on" line. */
export function widgetCount(brand: Brand): number {
  return WIDGETS.filter((w) => brand.widgets[w.key]).length;
}

// ── The client's day (PRD 3F: Today screen) ────────────────────────────────

export const MORNING = {
  time: '7:30',
  text: 'Big meeting at 10. What is the one point you want the ELT to remember?',
  chips: ['That we shipped', 'Ask for the hire', 'Help me find it'],
  reply: 'Good. Say it first, in one sentence, before the deck goes up. I will ask you how it landed.',
};

export const NEXT_SESSION = {
  when: 'Thursday, 2:00 PM',
  inDays: 3,
  label: '3 days until your session',
  brief: 'Your coach reads a one-page brief before you meet.',
};

// ── The content library (PRD 3B) ───────────────────────────────────────────

export interface LibraryItem {
  title: string;
  meta: string;
  kind: 'pdf' | 'audio' | 'link' | 'template';
}

export const LIBRARY: LibraryItem[] = [
  { title: 'EPICC worksheet: how I want to be seen', meta: 'PDF · 2 pages',  kind: 'pdf' },
  { title: 'Your two-minute introduction',           meta: 'Worksheet · 1 page', kind: 'template' },
  { title: 'Prompt library for hard conversations',  meta: '12 prompts',     kind: 'template' },
  { title: 'Module 3 audio: executive presence',     meta: 'Audio · 11 min', kind: 'audio' },
  { title: 'The skip-level prep checklist',          meta: 'Link',           kind: 'link' },
];

// ── Badges and the certificate (PRD 3B) ────────────────────────────────────

export interface Badge {
  label: string;
  meta: string;
  earned: boolean;
}

export const BADGES: Badge[] = [
  { label: 'First week',      meta: 'Seven days of check-ins', earned: true },
  { label: 'Spoke first',     meta: 'Five meetings in a row',  earned: true },
  { label: 'Exposure done',   meta: 'Module 1 complete',       earned: true },
  { label: 'Halfway',         meta: 'Week 6 of 12',            earned: true },
  { label: 'Quiz streak',     meta: 'Three quizzes passed',    earned: false },
  { label: 'EPICC graduate',  meta: 'Week 12',                 earned: false },
];

// ── Mock exam (PRD 3B: quizzes and mock exams) ─────────────────────────────

export interface ExamQuestion {
  question: string;
  options: string[];
  correct: number;
  topic: string;
}

export const EXAM = {
  title: 'EPICC practice exam',
  minutes: 10,
  passMark: 60,
  questions: [
    {
      question: 'You are new to the leadership meeting. What helps people remember you?',
      options: ['Wait until someone asks for my view', 'Share one clear point in the first two minutes', 'Send my thoughts by email later'],
      correct: 1,
      topic: 'Exposure',
    },
    {
      question: 'A peer takes credit for your work in a review. What is the first move?',
      options: ['Correct it in the room, calmly, with the fact', 'Say nothing and raise it later with your manager', 'Email the group afterwards'],
      correct: 0,
      topic: 'Communication',
    },
    {
      question: 'What makes an update land with a senior audience?',
      options: ['Every detail, so nothing is missed', 'One point, the number behind it, and the ask', 'A long deck they can read later'],
      correct: 1,
      topic: 'Performance',
    },
    {
      question: 'You feel invisible in staff meetings. What does the program ask first?',
      options: ['Speak in every meeting', 'Decide how you want to be seen, then pick one room', 'Ask your manager to introduce you'],
      correct: 1,
      topic: 'Image',
    },
    {
      question: 'A commitment you made to your coach slips twice. What now?',
      options: ['Drop it quietly', 'Make it smaller and say so', 'Double the commitment'],
      correct: 1,
      topic: 'Change',
    },
  ],
};

// ── Assessment (PRD 3B: before and after, per pillar) ──────────────────────

export const ASSESSMENT = {
  before: 42,
  now: 63,
  pillars: [
    { label: 'Exposure',      before: 35, now: 70 },
    { label: 'Performance',   before: 50, now: 65 },
    { label: 'Image',         before: 40, now: 55 },
    { label: 'Communication', before: 45, now: 60 },
    { label: 'Change',        before: 40, now: 65 },
  ],
};

// ── The coach's messages to a client (PRD: coach messages) ─────────────────

export interface CoachNote {
  id: string;
  when: string;
  text: string;
  read: boolean;
}

export const COACH_NOTES: CoachNote[] = [
  { id: 'n1', when: 'Today, 8:05',   text: 'I read what you wrote about Tuesday. You spoke first and it landed. Bring the story on Thursday.', read: false },
  { id: 'n2', when: 'Yesterday',     text: 'Module 3 quiz is open when you have four minutes. No pressure, it is five questions.', read: false },
  { id: 'n3', when: 'Friday',        text: 'Halfway. Write down one thing people now know about you that they did not six weeks ago.', read: true },
];

// ── Testimonials on the coach profile (PRD 3C) ─────────────────────────────

export const TESTIMONIALS = [
  { who: 'Director, fintech', text: 'I stopped rehearsing for weeks and started saying the thing in the room.' },
  { who: 'VP, retail',        text: 'The brief before each session meant we never spent the hour catching up.' },
];

export const COACH_CREDENTIALS = ['ICF PCC', 'EPICC certified', '12 years in leadership development'];

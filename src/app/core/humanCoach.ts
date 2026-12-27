// A human coach, as the client app stores them.
//
// The coaching layer's coach is a setting, and until now that setting was a
// name. This is the rest of the person: what they coach on, how to reach them,
// where to book them, and when they are free. It is kept on the device (the
// same way the name was) and it travels to another device inside the coach's
// own invite link, so no database is involved.
//
// Everything a person can type is normalised here, not in the screens: one
// definition of a valid name, URL, email and phone, used by the setup form, the
// invite link and the coach's own side of the app.

export interface HumanCoach {
  /** Their name, without the "Coach" the app puts in front. */
  name: string;
  /** What they are: "Leadership coach", "EPICC-certified coach". */
  title?: string;
  email?: string;
  /** Kept as typed (with or without a country code); the WhatsApp link strips it. */
  phone?: string;
  /** Where a client books a session. */
  bookingUrl?: string;
  /** What they coach on, in their words. */
  focus?: string[];
  /** "Tue and Thu afternoons, IST" — a sentence, not a schedule. */
  availability?: string;
  /** One line in their voice, shown on their card. */
  note?: string;
  /** The programme they run, when it is not the default. */
  program?: string;
  /** Their colour, so their card matches the coaching screens. */
  color?: string;
  /** When the client connected them, ISO date. */
  addedAt?: string;
}

export const COACH_NAME_MAX = 40;
export const COACH_LINE_MAX = 120;
export const COACH_NOTE_MAX = 160;
export const COACH_FOCUS_MAX = 6;
export const COACH_INVITE_MAX = 4000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Trim, collapse runs of whitespace, drop control characters, cap the length. */
export function cleanLine(value: unknown, max = COACH_LINE_MAX): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** A link we are willing to put in an href: http(s) only, scheme optional. */
export function normalizeUrl(value: unknown): string | undefined {
  const raw = cleanLine(value, 300);
  if (!raw) return undefined;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    if (!url.hostname.includes('.')) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

export function normalizeEmail(value: unknown): string | undefined {
  const raw = cleanLine(value, 160).toLowerCase();
  return EMAIL_RE.test(raw) ? raw : undefined;
}

/** Digits only for dialling, keeping a leading + so the number stays readable. */
export function normalizePhone(value: unknown): string | undefined {
  const raw = cleanLine(value, 40);
  if (!raw) return undefined;
  const plus = raw.trim().startsWith('+');
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return undefined;
  return plus ? `+${digits}` : digits;
}

function normalizeFocus(value: unknown): string[] | undefined {
  const list = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const line = cleanLine(item, 40);
    const key = line.toLowerCase();
    if (!line || seen.has(key)) continue;
    seen.add(key);
    out.push(line);
    if (out.length === COACH_FOCUS_MAX) break;
  }
  return out.length ? out : undefined;
}

function normalizeColor(value: unknown): string | undefined {
  const raw = cleanLine(value, 9);
  return /^#[0-9a-f]{6}$/i.test(raw) ? raw : undefined;
}

/**
 * Turn whatever was typed or decoded into a coach, or null when there is no
 * usable coach in it. A name is the only required field: everything else is
 * optional, because a coach with just a name is still better than no coach.
 */
export function normalizeCoach(raw: unknown): HumanCoach | null {
  if (!raw || typeof raw !== 'object') return null;
  const input = raw as Record<string, unknown>;
  const name = cleanLine(input['name'], COACH_NAME_MAX);
  if (!name) return null;

  const coach: HumanCoach = { name };
  const title = cleanLine(input['title'], 80);
  if (title) coach.title = title;
  const email = normalizeEmail(input['email']);
  if (email) coach.email = email;
  const phone = normalizePhone(input['phone']);
  if (phone) coach.phone = phone;
  const bookingUrl = normalizeUrl(input['bookingUrl']);
  if (bookingUrl) coach.bookingUrl = bookingUrl;
  const focus = normalizeFocus(input['focus']);
  if (focus) coach.focus = focus;
  const availability = cleanLine(input['availability'], 80);
  if (availability) coach.availability = availability;
  const note = cleanLine(input['note'], COACH_NOTE_MAX);
  if (note) coach.note = note;
  const program = cleanLine(input['program'], 30);
  if (program) coach.program = program;
  const color = normalizeColor(input['color']);
  if (color) coach.color = color;
  const addedAt = cleanLine(input['addedAt'], 40);
  if (addedAt) coach.addedAt = addedAt;
  return coach;
}

// ── The invite link ────────────────────────────────────────────────────────
//
// The coach fills their own details on their side of the app and copies a link.
// The client opens it and their app takes the details from the link itself, so
// nothing has to be stored on a server for one person to hand another their
// card. It is a link, not a secret: it carries only what the coach chose to
// publish on their card.

const INVITE_VERSION = 1;

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(token: string): string | null {
  try {
    const padded = token.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

/** The payload that goes inside an invite link, for a coach worth inviting. */
export function encodeCoachInvite(coach: HumanCoach): string {
  const normalized = normalizeCoach(coach);
  if (!normalized) return '';
  const payload = { v: INVITE_VERSION, ...normalized };
  return toBase64Url(JSON.stringify(payload));
}

/** Read a coach back out of a token, a full invite URL, or a pasted message. */
export function decodeCoachInvite(input: string): HumanCoach | null {
  const raw = (input ?? '').trim();
  if (!raw || raw.length > COACH_INVITE_MAX) return null;

  // Accept the whole link (or a message containing it): the token is the `c`
  // query value, and it is also the only long base64url run in the text.
  let token = '';
  const match = /[?&]c=([A-Za-z0-9_-]+)/.exec(raw);
  if (match) token = match[1];
  else if (/^[A-Za-z0-9_-]+$/.test(raw)) token = raw;
  else {
    const runs = raw.match(/[A-Za-z0-9_-]{24,}/g);
    token = runs?.sort((a, b) => b.length - a.length)[0] ?? '';
  }
  if (!token) return null;

  const json = fromBase64Url(token);
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>;
    if (parsed['v'] !== INVITE_VERSION) return null;
    return normalizeCoach(parsed);
  } catch {
    return null;
  }
}

export function coachInviteUrl(origin: string, coach: HumanCoach): string {
  const token = encodeCoachInvite(coach);
  if (!token) return '';
  const base = (origin || '').replace(/\/+$/, '');
  return `${base}/coach-invite?c=${token}`;
}

// ── Links on the coach's card ──────────────────────────────────────────────

export function bookingHref(coach: HumanCoach | null): string | null {
  return coach ? normalizeUrl(coach.bookingUrl) ?? null : null;
}

export function mailtoHref(coach: HumanCoach | null, subject?: string): string | null {
  if (!coach?.email) return null;
  const query = subject ? `?subject=${encodeURIComponent(subject)}` : '';
  return `mailto:${coach.email}${query}`;
}

export function whatsappHref(coach: HumanCoach | null, text?: string): string | null {
  if (!coach?.phone) return null;
  const digits = coach.phone.replace(/\D/g, '');
  if (!digits) return null;
  const query = text ? `?text=${encodeURIComponent(text)}` : '';
  return `https://wa.me/${digits}${query}`;
}

/** The line under their name: what they are, or what they coach on. */
export function coachMetaLine(coach: HumanCoach | null): string {
  if (!coach) return '';
  if (coach.title) return coach.title;
  if (coach.focus?.length) return coach.focus.join(' · ');
  return '';
}

/** True when the client has any way at all to reach this coach. */
export function hasContactWay(coach: HumanCoach | null): boolean {
  if (!coach) return false;
  return Boolean(coach.bookingUrl || coach.email || coach.phone);
}

// The human coach, as Carter is told about them.
//
// The client app sends the coach's card along with a chat message; this turns
// it into a short block added to Carter's system prompt. Three rules shape it:
// it stays small (the model's input budget is the tightest constraint in this
// app), it never lets Carter speak as the coach, and it refuses anything that
// is not a plain line of text.

export interface CoachContextInput {
  name?: unknown;
  title?: unknown;
  focus?: unknown;
  bookingUrl?: unknown;
  email?: unknown;
  program?: unknown;
}

const NOTE_MAX = 360;

function line(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function focusList(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  const out: string[] = [];
  for (const item of list) {
    const clean = line(item, 40);
    if (!clean) continue;
    if (out.some((x) => x.toLowerCase() === clean.toLowerCase())) continue;
    out.push(clean);
    if (out.length === 3) break;
  }
  return out;
}

function webLink(value: unknown): string {
  const raw = line(value, 200);
  if (!raw) return '';
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}

function mailLink(value: unknown): string {
  const raw = line(value, 160).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw) ? raw : '';
}

/**
 * The prompt block for a client whose coach is a person, or '' when there is no
 * usable coach (which is every client on the default AI coach).
 */
export function humanCoachNote(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return '';
  const input = raw as CoachContextInput;
  const name = line(input.name, 40);
  if (!name) return '';

  const title = line(input.title, 80);
  const focus = focusList(input.focus);
  const program = line(input.program, 30);
  const booking = webLink(input.bookingUrl);
  const email = mailLink(input.email);

  const who = title ? `${name} (${title})` : name;
  const target = booking ? `booking at ${booking}` : email ? `emailing ${email}` : name;
  const parts: string[] = [
    `Human coach: ${who}.`,
    "You are Carter, the app's AI coach: never speak as them or invent what they said.",
  ];
  if (program) parts.push(`Programme ${program}.`);
  if (focus.length) parts.push(`They coach on ${focus.join(', ')}.`);
  parts.push(`Prepare the client for ${name}; send them to ${target} when they need the person.`);

  const note = parts.join(' ').replace(/\s+/g, ' ').trim();
  return note.length > NOTE_MAX ? `${note.slice(0, NOTE_MAX - 1).trimEnd()}…` : note;
}

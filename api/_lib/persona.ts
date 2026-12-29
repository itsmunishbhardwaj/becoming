// The coach's voice, as the AI is told about it.
//
// PRD §3A "Persona studio": name, photo, short bio, tone sliders (warm to
// direct, playful to serious), signature phrases, words to avoid, how they open
// and close a check-in, and the guardrails ("no medical, legal or therapy
// advice; no promises about promotions").
//
// The persona is a row per coach (migration 032). This module turns that row
// into the short block that goes into the system prompt, and refuses to let it
// grow: the model's input budget is the tightest constraint in this app.

export interface CoachPersona {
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

const PERSONA_MAX = 700;

/** 0 = direct, 100 = warm. */
export function warmthWord(warm: number): string {
  if (warm <= 25) return 'direct and unsentimental';
  if (warm <= 60) return 'warm but not gushing';
  return 'warm and encouraging';
}

/** 0 = serious, 100 = playful. */
export function playfulnessWord(playful: number): string {
  if (playful <= 25) return 'serious, no jokes';
  if (playful <= 60) return 'dry humour, used rarely';
  return 'light and playful';
}

function line(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function list(value: unknown, maxItems: number, maxEach = 40): string[] {
  const raw = Array.isArray(value) ? value : [];
  const out: string[] = [];
  for (const item of raw) {
    const clean = line(item, maxEach);
    if (!clean) continue;
    if (out.some((x) => x.toLowerCase() === clean.toLowerCase())) continue;
    out.push(clean);
    if (out.length === maxItems) break;
  }
  return out;
}

/** Read the persona row for a coach; null when they have not set one. */
export async function loadPersona(sb: any, coachId: string): Promise<CoachPersona | null> {
  const { data, error } = await sb.from('coach_personas').select('*').eq('coach_id', coachId).maybeSingle();
  if (error || !data) return null;
  const row = data as Record<string, unknown>;
  return {
    coach_id: String(row['coach_id']),
    display_name: line(row['display_name'], 60),
    photo_url: line(row['photo_url'], 300),
    short_bio: line(row['short_bio'], 400),
    tone_warm: clamp(row['tone_warm'], 50),
    tone_playful: clamp(row['tone_playful'], 40),
    signature_phrases: list(row['signature_phrases'], 4, 60),
    avoid_words: list(row['avoid_words'], 6, 30),
    opening: line(row['opening'], 200),
    closing: line(row['closing'], 200),
    guardrails: list(row['guardrails'], 6, 60),
    handoff_label: line(row['handoff_label'], 40) || 'Ask your coach directly',
    handoff_url: line(row['handoff_url'], 300),
    voice_consent: row['voice_consent'] === true,
  };
}

function clamp(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export const DEFAULT_GUARDRAILS = [
  'no medical advice',
  'no legal advice',
  'no therapy or diagnosis',
  'no promises about promotions or pay',
];

/**
 * The persona as one paragraph of instructions, or '' when there is no persona.
 * `coachName` is the tenant's name, used when the persona has no display name.
 */
export function personaBlock(
  persona: CoachPersona | null,
  opts: { coachName?: string; program?: string } = {},
): string {
  if (!persona) return '';
  const name = persona.display_name || opts.coachName || '';
  if (!name) return '';

  const parts: string[] = [
    `You are ${name}'s AI twin, not a generic assistant: you teach ${name}'s own method${opts.program ? ` for ${opts.program}` : ''}, in their voice.`,
    // Early, because the block is truncated at the end: the one thing that must
    // never be lost is that this is not the coach themselves.
    `You are not ${name} and never pretend to be; when the client needs the person, offer "${persona.handoff_label}".`,
    `Voice: ${warmthWord(persona.tone_warm)}, ${playfulnessWord(persona.tone_playful)}.`,
  ];
  if (persona.signature_phrases.length) parts.push(`Phrases they use: ${persona.signature_phrases.join('; ')}.`);
  if (persona.avoid_words.length) parts.push(`Never use these words: ${persona.avoid_words.join(', ')}.`);
  if (persona.opening) parts.push(`Open a check-in like: "${persona.opening}"`);
  if (persona.closing) parts.push(`Close like: "${persona.closing}"`);

  const guardrails = persona.guardrails.length ? persona.guardrails : DEFAULT_GUARDRAILS;
  parts.push(
    `Guardrails — never do these: ${guardrails.join('; ')}. For anything clinical, legal or financial, say plainly that it needs a professional and stop.`,
  );
  const block = parts.join(' ').replace(/\s+/g, ' ').trim();
  return block.length > PERSONA_MAX ? `${block.slice(0, PERSONA_MAX - 1).trimEnd()}…` : block;
}

/** The row shape the studio saves. Unknown fields are dropped, not trusted. */
export function normalisePersonaInput(raw: unknown): Partial<CoachPersona> {
  if (!raw || typeof raw !== 'object') return {};
  const input = raw as Record<string, unknown>;
  const out: Partial<CoachPersona> = {};
  if ('display_name' in input) out.display_name = line(input['display_name'], 60);
  if ('photo_url' in input) out.photo_url = line(input['photo_url'], 300);
  if ('short_bio' in input) out.short_bio = line(input['short_bio'], 400);
  if ('tone_warm' in input) out.tone_warm = clamp(input['tone_warm'], 50);
  if ('tone_playful' in input) out.tone_playful = clamp(input['tone_playful'], 40);
  if ('signature_phrases' in input) out.signature_phrases = list(input['signature_phrases'], 4, 60);
  if ('avoid_words' in input) out.avoid_words = list(input['avoid_words'], 6, 30);
  if ('opening' in input) out.opening = line(input['opening'], 200);
  if ('closing' in input) out.closing = line(input['closing'], 200);
  if ('guardrails' in input) out.guardrails = list(input['guardrails'], 6, 60);
  if ('handoff_label' in input) out.handoff_label = line(input['handoff_label'], 40);
  if ('handoff_url' in input) out.handoff_url = line(input['handoff_url'], 300);
  if ('voice_consent' in input) out.voice_consent = input['voice_consent'] === true;
  return out;
}

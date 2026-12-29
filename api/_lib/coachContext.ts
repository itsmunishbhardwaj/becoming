// What the AI is told before a client's message: whose program this is, in
// whose voice, and which of the coach's own passages answer the question.
//
// This is the join between three tables — the tenant (coaches), the voice
// (coach_personas, 032) and the material (coach_knowledge_chunks, 031/033) —
// and the one place that decides how much of it reaches the model. Every read
// is best effort: a project without the new migrations, a coach with no persona
// or no material, all leave the chat working exactly as it does today.

import { loadPersona, personaBlock, type CoachPersona } from './persona.js';
import { indexMode, knowledgeBlock, searchCoachKnowledge, citationOf, type KnowledgeHit } from './knowledge.js';

export interface CoachTenant {
  id: string;
  name: string;
  program_name: string;
  booking_url: string;
  contact_email: string;
  focus: string[];
}

export interface CoachAiContext {
  /** The coach whose program the asking user is on, or null for the app's own coach. */
  tenant: CoachTenant | null;
  persona: CoachPersona | null;
  /** Passages that answer this message, best first. */
  hits: KnowledgeHit[];
  /** What to add to the system prompt: persona + material + the citation rule. */
  note: string;
  /** Names for the screen to show under the answer. */
  citations: string[];
  indexMode: 'vector' | 'full-text';
}

const NO_CONTEXT: CoachAiContext = {
  tenant: null,
  persona: null,
  hits: [],
  note: '',
  citations: [],
  indexMode: 'full-text',
};

/** The coach whose program this user is on (client side), if any. */
export async function coachTenantForUser(sb: any, userId: string): Promise<CoachTenant | null> {
  try {
    const { data, error } = await sb
      .from('coach_clients')
      .select('coach_id, coaches:coach_id (id,name,program_name,booking_url,contact_email,focus)')
      .eq('client_id', userId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    const row = data as Record<string, unknown>;
    const raw = (row['coaches'] ?? null) as Record<string, unknown> | null;
    const coachId = String(row['coach_id'] ?? raw?.['id'] ?? '');
    if (!coachId) return null;
    if (!raw) return { id: coachId, name: '', program_name: '', booking_url: '', contact_email: '', focus: [] };
    return {
      id: coachId,
      name: String(raw['name'] ?? ''),
      program_name: String(raw['program_name'] ?? ''),
      booking_url: String(raw['booking_url'] ?? ''),
      contact_email: String(raw['contact_email'] ?? ''),
      focus: Array.isArray(raw['focus']) ? (raw['focus'] as string[]) : [],
    };
  } catch {
    return null;
  }
}

/**
 * Everything the AI needs about the coach for one message.
 *
 * The note is capped by the two blocks it is built from (persona 620 chars,
 * material 1200), because Groq's on-demand tier rejects a request over roughly
 * 7k input tokens and the tool schemas already take most of it.
 */
export async function coachAiContext(
  sb: any,
  userId: string,
  message: string,
): Promise<CoachAiContext> {
  try {
    const tenant = await coachTenantForUser(sb, userId);
    if (!tenant) return NO_CONTEXT;

    const persona = await loadPersona(sb, tenant.id);
    const hits = await searchCoachKnowledge(sb, tenant.id, message, 4);
    const mode = indexMode();

    const parts: string[] = [];
    const personaText = personaBlock(persona, { coachName: tenant.name, program: tenant.program_name });
    if (personaText) parts.push(personaText);

    const material = knowledgeBlock(hits, 1200);
    if (material) {
      parts.push(
        `Here are passages from ${tenant.name || 'the coach'}'s own material. Teach from them and name the one you used, in the form "This is the Image pillar we covered in Module 3". If they do not answer the question, say what you do know from the program and offer to ask the coach:\n\n${material}`,
      );
    } else {
      parts.push(
        `${tenant.name || 'The coach'} has not loaded material that answers this yet. Answer from the program's shape and do not invent a lesson, a worksheet or a quote.`,
      );
    }

    return {
      tenant,
      persona,
      hits,
      note: parts.join('\n\n'),
      citations: hits.slice(0, 3).map((h) => citationOf(h)),
      indexMode: mode,
    };
  } catch (err) {
    console.error('[coach-context]', err);
    return NO_CONTEXT;
  }
}

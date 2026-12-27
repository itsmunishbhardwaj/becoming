import { describe, it, expect } from 'vitest';
import { personaBlock, normalisePersonaInput, warmthWord, playfulnessWord, DEFAULT_GUARDRAILS } from './persona.js';

const persona = {
  coach_id: 'c1',
  display_name: 'Shefali',
  photo_url: '',
  short_bio: 'Leadership coach',
  tone_warm: 70,
  tone_playful: 20,
  signature_phrases: ['Name the thing', 'Say it early'],
  avoid_words: ['journey'],
  opening: 'What did you say this week that you used to keep to yourself?',
  closing: 'One small thing before Friday.',
  guardrails: DEFAULT_GUARDRAILS,
  handoff_label: 'Ask Shefali directly',
  handoff_url: 'https://calendly.com/shefali',
  voice_consent: false,
};

describe('personaBlock', () => {
  it('says nothing when there is no persona or no name', () => {
    expect(personaBlock(null)).toBe('');
    expect(personaBlock({ ...persona, display_name: '' }, {})).toBe('');
  });

  it('speaks in the coach\'s voice, keeps the AI in its own lane, and names the hand-off', () => {
    const block = personaBlock(persona, { coachName: 'Shefali', program: 'EPICC' });
    expect(block).toContain("Shefali's AI twin");
    expect(block).toContain('EPICC');
    expect(block).toContain('warm and encouraging');
    expect(block).toContain('serious, no jokes');
    expect(block).toContain('Say it early');
    expect(block).toContain('Never use these words: journey');
    expect(block).toContain('never pretend to be');
    expect(block).toContain('Ask Shefali directly');
  });

  it('carries the guardrails the PRD asks for', () => {
    const block = personaBlock(persona, { coachName: 'Shefali' });
    expect(block).toContain('no medical advice');
    expect(block).toContain('no promises about promotions or pay');
    expect(block).toContain('needs a professional');
  });

  it('falls back to the default guardrails when the coach cleared them', () => {
    const block = personaBlock({ ...persona, guardrails: [] }, { coachName: 'Shefali' });
    expect(block).toContain('no therapy or diagnosis');
  });

  it('stays inside the model\'s input budget', () => {
    const huge = { ...persona, signature_phrases: ['x'.repeat(200)], opening: 'y'.repeat(500) };
    expect(personaBlock(huge, { coachName: 'Shefali' }).length).toBeLessThanOrEqual(620);
  });
});

describe('tone words', () => {
  it('maps the sliders to what they mean', () => {
    expect(warmthWord(0)).toBe('direct and unsentimental');
    expect(warmthWord(50)).toBe('warm but not gushing');
    expect(playfulnessWord(100)).toBe('light and playful');
  });
});

describe('normalisePersonaInput', () => {
  it('keeps the fields it knows and clamps the sliders', () => {
    const out = normalisePersonaInput({ display_name: '  Shefali ', tone_warm: 400, tone_playful: -3, junk: 'drop me' });
    expect(out.display_name).toBe('Shefali');
    expect(out.tone_warm).toBe(100);
    expect(out.tone_playful).toBe(0);
    expect('junk' in out).toBe(false);
  });

  it('ignores anything that is not an object', () => {
    expect(normalisePersonaInput('Shefali')).toEqual({});
    expect(normalisePersonaInput(null)).toEqual({});
  });

  it('caps lists so a long paste cannot flood the prompt', () => {
    const out = normalisePersonaInput({ signature_phrases: Array.from({ length: 40 }, (_, i) => `phrase ${i}`) });
    expect(out.signature_phrases).toHaveLength(4);
  });
});

import { describe, it, expect } from 'vitest';
import {
  bookingHref,
  coachInviteUrl,
  coachMetaLine,
  decodeCoachInvite,
  encodeCoachInvite,
  hasContactWay,
  mailtoHref,
  normalizeCoach,
  normalizePhone,
  normalizeUrl,
  whatsappHref,
  COACH_FOCUS_MAX,
} from './humanCoach';

describe('normalizeCoach', () => {
  it('needs a name and nothing else', () => {
    expect(normalizeCoach({})).toBeNull();
    expect(normalizeCoach({ name: '   ' })).toBeNull();
    expect(normalizeCoach('Shefali')).toBeNull();
    expect(normalizeCoach({ name: ' Shefali ' })).toEqual({ name: 'Shefali' });
  });

  it('keeps the details a client typed and drops the ones that are not usable', () => {
    const coach = normalizeCoach({
      name: 'Shefali',
      title: 'Leadership coach',
      email: ' SHEFALI@Example.com ',
      phone: '+91 98330 12345',
      bookingUrl: 'calendly.com/shefali/session',
      focus: 'Leadership presence, Public speaking, leadership presence',
      availability: 'Tue and Thu afternoons, IST',
      note: 'Bring me the story',
      color: '#0A6FA8',
      bogus: 'ignored',
    });
    expect(coach).toEqual({
      name: 'Shefali',
      title: 'Leadership coach',
      email: 'shefali@example.com',
      phone: '+919833012345',
      bookingUrl: 'https://calendly.com/shefali/session',
      focus: ['Leadership presence', 'Public speaking'],
      availability: 'Tue and Thu afternoons, IST',
      note: 'Bring me the story',
      color: '#0A6FA8',
    });
  });

  it('refuses a link that is not http(s)', () => {
    expect(normalizeUrl('javascript:alert(1)')).toBeUndefined();
    expect(normalizeUrl('data:text/html,hi')).toBeUndefined();
    expect(normalizeUrl('https://cal.com/shefali')).toBe('https://cal.com/shefali');
  });

  it('refuses an email or phone that cannot be used', () => {
    expect(normalizeCoach({ name: 'S', email: 'not-an-email' })?.email).toBeUndefined();
    expect(normalizePhone('123')).toBeUndefined();
    expect(normalizePhone('+91 (98330) 12345')).toBe('+919833012345');
  });

  it('caps the focus list', () => {
    const focus = Array.from({ length: 10 }, (_, i) => `area ${i}`);
    expect(normalizeCoach({ name: 'S', focus })?.focus).toHaveLength(COACH_FOCUS_MAX);
  });
});

describe('the invite link', () => {
  const coach = normalizeCoach({
    name: 'Shefali',
    title: 'Leadership coach',
    bookingUrl: 'https://cal.com/shefali',
    focus: ['Presence'],
    availability: 'Tue and Thu, IST',
  })!;

  it('carries the coach to another device and back', () => {
    const token = encodeCoachInvite(coach);
    expect(decodeCoachInvite(token)).toEqual(coach);
  });

  it('reads the coach out of a whole link, and out of a message with the link in it', () => {
    const url = coachInviteUrl('https://becoming.example', coach);
    expect(url.startsWith('https://becoming.example/coach-invite?c=')).toBe(true);
    expect(decodeCoachInvite(url)).toEqual(coach);
    expect(decodeCoachInvite(`Here you go: ${url} see you Thursday`)).toEqual(coach);
  });

  it('survives a name that is not plain ASCII', () => {
    const indian = normalizeCoach({ name: 'शेफाली', focus: ['Presence'] })!;
    expect(decodeCoachInvite(encodeCoachInvite(indian))).toEqual(indian);
  });

  it('gives nothing back for junk', () => {
    expect(decodeCoachInvite('')).toBeNull();
    expect(decodeCoachInvite('https://becoming.example/coach-invite?c=%%%%')).toBeNull();
    expect(decodeCoachInvite('aGVsbG8gd29ybGQgdGhpcyBpcyBub3QgYSBjb2FjaA')).toBeNull();
  });

  it('does not build a link for a coach with no name', () => {
    expect(encodeCoachInvite({ name: '  ' })).toBe('');
    expect(coachInviteUrl('https://becoming.example', { name: '' })).toBe('');
  });
});

describe('the coach card links', () => {
  const coach = normalizeCoach({
    name: 'Shefali',
    email: 'shefali@example.com',
    phone: '+91 98330 12345',
    bookingUrl: 'cal.com/shefali',
    title: 'Leadership coach',
  })!;

  it('builds book, email and WhatsApp links', () => {
    expect(bookingHref(coach)).toBe('https://cal.com/shefali');
    expect(mailtoHref(coach)).toBe('mailto:shefali@example.com');
    expect(mailtoHref(coach, 'Before Thursday')).toBe('mailto:shefali@example.com?subject=Before%20Thursday');
    expect(whatsappHref(coach)).toBe('https://wa.me/919833012345');
  });

  it('has nothing to offer without a coach, or without a way to reach one', () => {
    expect(bookingHref(null)).toBeNull();
    expect(hasContactWay(null)).toBe(false);
    expect(hasContactWay({ name: 'Shefali' })).toBe(false);
    expect(hasContactWay(coach)).toBe(true);
  });

  it('falls back from title to focus for the line under the name', () => {
    expect(coachMetaLine(coach)).toBe('Leadership coach');
    expect(coachMetaLine({ name: 'S', focus: ['Presence', 'Story'] })).toBe('Presence · Story');
    expect(coachMetaLine(null)).toBe('');
  });
});

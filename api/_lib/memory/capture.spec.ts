import { describe, it, expect } from 'vitest';
import { coverageCheck } from './capture.js';

describe('coverageCheck', () => {
  it('returns empty array when all clauses are covered', () => {
    expect(coverageCheck('visa renewal, s3 invoice', ['visa renewal', 's3 invoice'])).toEqual([]);
  });

  it('returns uncovered clause when span is missing', () => {
    const uncovered = coverageCheck('visa renewal, s3 invoice, call mom', ['visa renewal', 's3 invoice']);
    expect(uncovered).toHaveLength(1);
    expect(uncovered[0]).toContain('call mom');
  });

  it('single clause with no spans returns that clause', () => {
    expect(coverageCheck('renew passport', [])).toEqual(['renew passport']);
  });

  it('is case-insensitive on span matching', () => {
    expect(coverageCheck('Visa Renewal', ['visa renewal'])).toEqual([]);
  });
});

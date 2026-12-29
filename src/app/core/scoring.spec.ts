import { describe, it, expect } from 'vitest';
import { markPaper, answersForRpc, topicLine } from './scoring';

const questions = [
  { position: 0, prompt: 'Q1', options: ['a', 'b'], correct: 1, topic: 'Exposure' },
  { position: 1, prompt: 'Q2', options: ['a', 'b'], correct: 0, topic: 'Image' },
  { position: 2, prompt: 'Q3', options: ['a', 'b'], correct: 1, topic: 'Exposure' },
  { position: 3, prompt: 'Q4', options: ['a', 'b'], correct: 0, topic: 'Communication' },
];

describe('markPaper', () => {
  it('marks a full paper', () => {
    const marked = markPaper(questions, [1, 0, 1, 0], 60);
    expect(marked.right).toBe(4);
    expect(marked.percent).toBe(100);
    expect(marked.passed).toBe(true);
    expect(marked.weakTopics).toEqual([]);
  });

  it('counts a missing answer as wrong', () => {
    const marked = markPaper(questions, [1, null, 1, null], 60);
    expect(marked.right).toBe(2);
    expect(marked.percent).toBe(50);
    expect(marked.passed).toBe(false);
  });

  it('names each topic that was wrong once, in order', () => {
    const marked = markPaper(questions, [0, 1, 1, null], 60);
    expect(marked.weakTopics).toEqual(['Exposure', 'Image', 'Communication']);
  });

  it('follows the coach pass mark', () => {
    expect(markPaper(questions, [1, 0, 1, 0], 90).passed).toBe(true);
    expect(markPaper(questions, [1, 1, 1, 0], 90).passed).toBe(false);
  });

  it('handles an empty paper without dividing by zero', () => {
    const marked = markPaper([], [], 60);
    expect(marked.percent).toBe(0);
    expect(marked.total).toBe(0);
  });

  it('keys answers the way the database reads them', () => {
    expect(answersForRpc([1, null, 0])).toEqual({ '0': 1, '1': null, '2': 0 });
  });
});

describe('topicLine', () => {
  it('reads as one line', () => {
    expect(topicLine(['Image'])).toBe('Image');
    expect(topicLine(['Image', 'Exposure'])).toBe('Image and Exposure');
    expect(topicLine(['A', 'B', 'C'])).toBe('A, B and C');
    expect(topicLine([])).toBe('');
  });
});

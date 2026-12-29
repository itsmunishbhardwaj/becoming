import { describe, it, expect } from 'vitest';
import { moduleQuizQuestions, moduleQuizPaper } from './seedQuiz';

const MODULES = [
  { name: 'Exposure', blurb: 'Get in the room and be heard' },
  { name: 'Performance', blurb: 'Show the results that matter' },
  { name: 'Image', blurb: 'Decide how people see you' },
];

describe('moduleQuizQuestions', () => {
  it('gives every module three questions', () => {
    expect(moduleQuizQuestions(MODULES, 0)).toHaveLength(3);
  });

  it('points every question at an option that exists', () => {
    for (let i = 0; i < MODULES.length; i++) {
      for (const q of moduleQuizQuestions(MODULES, i)) {
        expect(q.correct).toBeGreaterThanOrEqual(0);
        expect(q.correct).toBeLessThan(q.options.length);
        expect(q.options[q.correct]).toBeTruthy();
      }
    }
  });

  it('asks about the module it was given', () => {
    const questions = moduleQuizQuestions(MODULES, 1);
    expect(questions[0].prompt).toContain('Performance');
    expect(questions[0].options[questions[0].correct]).toBe('Show the results that matter');
  });

  it('names the topic as the module, so a wrong answer points at it', () => {
    expect(moduleQuizQuestions(MODULES, 2).every((q) => q.topic === 'Image')).toBe(true);
  });

  it('keeps options distinct, so one answer is not two identical lines', () => {
    for (const q of moduleQuizQuestions(MODULES, 0)) {
      expect(new Set(q.options).size).toBe(q.options.length);
    }
  });

  it('returns nothing for a module that is not there', () => {
    expect(moduleQuizQuestions(MODULES, 9)).toEqual([]);
  });
});

describe('moduleQuizPaper', () => {
  it('titles the paper after the module', () => {
    expect(moduleQuizPaper({ name: 'Image', blurb: '' }).title).toBe('Image check');
    expect(moduleQuizPaper({ name: 'Image', blurb: '' }).passMark).toBe(60);
  });
});

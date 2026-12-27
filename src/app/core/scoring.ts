/**
 * Marking a quiz or the mock exam.
 *
 * The database marks the paper too (migration 038: `coach_submit_attempt`), and
 * its score is the one that is kept. This module is what the screen shows while
 * the client is working through the questions, and it follows the same rules:
 * a missing or null answer is wrong, and every wrong answer names its topic so
 * the review can say what to go back to.
 */

export interface MarkableQuestion {
  /** Position in the paper, which is how an answer is keyed. */
  position?: number;
  prompt: string;
  options: string[];
  correct: number;
  topic: string;
  explanation?: string;
}

export interface MarkedQuestion {
  position: number;
  prompt: string;
  options: string[];
  correct: number;
  chosen: number | null;
  right: boolean;
  topic: string;
  explanation: string;
}

export interface Marked {
  right: number;
  total: number;
  percent: number;
  passed: boolean;
  weakTopics: string[];
  questions: MarkedQuestion[];
}

/** Mark a paper. `answers` is keyed by position; a shorter list is fine. */
export function markPaper(questions: MarkableQuestion[], answers: (number | null)[], passMark = 60): Marked {
  const marked: MarkedQuestion[] = questions.map((q, i) => {
    const position = q.position ?? i;
    const chosen = answers[position] ?? null;
    const right = chosen !== null && chosen === q.correct;
    return {
      position,
      prompt: q.prompt,
      options: q.options,
      correct: q.correct,
      chosen,
      right,
      topic: q.topic,
      explanation: q.explanation ?? '',
    };
  });

  const total = marked.length;
  const right = marked.filter((m) => m.right).length;
  const percent = total ? Math.round((right / total) * 100) : 0;
  const weak = marked.filter((m) => !m.right).map((m) => (m.topic || 'general').trim() || 'general');

  return {
    right,
    total,
    percent,
    passed: percent >= passMark,
    weakTopics: unique(weak),
    questions: marked,
  };
}

/** The answers in the shape the database reads: index = question position. */
export function answersForRpc(answers: (number | null)[]): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  answers.forEach((a, i) => {
    out[String(i)] = a;
  });
  return out;
}

/** "Image, Communication" for the review line. */
export function topicLine(topics: string[]): string {
  const clean = unique(topics.map((t) => t.trim()).filter(Boolean));
  if (!clean.length) return '';
  if (clean.length === 1) return clean[0];
  if (clean.length === 2) return `${clean[0]} and ${clean[1]}`;
  return `${clean.slice(0, -1).join(', ')} and ${clean[clean.length - 1]}`;
}

function unique(list: string[]): string[] {
  return [...new Set(list)];
}

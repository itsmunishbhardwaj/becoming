/**
 * The questions a new program starts with, one paper per module.
 *
 * The seed already writes the program's modules and lessons, and the mock exam
 * at the end. It did not write a quiz for each module, so the quiz link on Learn
 * pointed at nothing and the client's quiz screen had to say "a quiz from your
 * coach appears here once they set one". These are the questions that paper
 * starts with: built from the module's own name, blurb and lessons, so every
 * answer is something the module actually says, and the coach edits them like
 * any other row.
 */

export interface SeedQuestion {
  prompt: string;
  options: string[];
  correct: number;
  topic: string;
  explanation: string;
}

export interface SeedModule {
  name: string;
  blurb: string;
}

/** Three questions on one module: what it is, which lesson is its, what to do. */
export function moduleQuizQuestions(all: SeedModule[], index: number): SeedQuestion[] {
  const mine = all[index];
  if (!mine) return [];
  const other = all[(index + 1) % all.length] ?? { name: 'the next module', blurb: 'the module after this one' };

  const blurbs = [mine.blurb, other.blurb, 'Getting the admin right', 'Building a personal brand online'];
  const uniqueBlurbs = [...new Set(blurbs)];

  return [
    {
      prompt: `What is ${mine.name} about?`,
      options: uniqueBlurbs,
      correct: uniqueBlurbs.indexOf(mine.blurb),
      topic: mine.name,
      explanation: `${mine.name} is ${mine.blurb.toLowerCase()}.`,
    },
    {
      prompt: `Which lesson belongs to ${mine.name}?`,
      options: [
        `${mine.name}: the one move`,
        `${other.name}: the one move`,
        `${mine.name}: a reading list`,
        `${other.name}: practice it this week`,
      ],
      correct: 0,
      topic: mine.name,
      explanation: `The module opens with "${mine.name}: the one move".`,
    },
    {
      prompt: `What does the ${mine.name} practice ask for this week?`,
      options: [
        'One conversation this week, then write down what you said.',
        'Read the module twice and tick it off.',
        'Watch the video without taking notes.',
        'Skip it if the week is busy.',
      ],
      correct: 0,
      topic: mine.name,
      explanation: 'The practice is one real conversation, then what you noticed.',
    },
  ];
}

/** A paper's title and settings, so a module's quiz reads like the rest. */
export function moduleQuizPaper(module: SeedModule): { title: string; minutes: number; passMark: number } {
  return { title: `${module.name} check`, minutes: 5, passMark: 60 };
}

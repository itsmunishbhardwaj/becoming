import { describe, it, expect } from 'vitest';
import {
  contentPath,
  dripLabel,
  fileSizeLabel,
  formatSeconds,
  libraryKind,
  mediaKind,
  percentFrom,
  resumeAt,
  safeFileName,
} from './coachContent';

describe('safeFileName', () => {
  it('keeps the name and the extension, and drops anything a path could use', () => {
    expect(safeFileName('Week 3 worksheet.pdf')).toBe('Week-3-worksheet.pdf');
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('a/b/c video.mp4')).toBe('c-video.mp4');
    expect(safeFileName('   ')).toBe('file');
    expect(safeFileName('')).toBe('file');
  });
});

describe('contentPath', () => {
  it('puts the coach id first, so the storage policies can read it', () => {
    expect(contentPath('coach-1', 'lessons', 'lesson-9', 'Intro.mp4')).toBe('coach-1/lessons/lesson-9/Intro.mp4');
    expect(contentPath('coach-1', 'library', 'item-2', 'a/b.pdf')).toBe('coach-1/library/item-2/b.pdf');
  });

  it('cleans a key that is not path safe', () => {
    expect(contentPath('c', 'knowledge', 'docs/x', 'f.pdf')).toBe('c/knowledge/docs-x/f.pdf');
  });
});

describe('mediaKind', () => {
  it('reads the mime type first and the extension when there is none', () => {
    expect(mediaKind('video/mp4')).toBe('video');
    expect(mediaKind('', 'lesson.mov')).toBe('video');
    expect(mediaKind('audio/mpeg')).toBe('audio');
    expect(mediaKind('', 'note.m4a')).toBe('audio');
    expect(mediaKind('application/pdf')).toBe('pdf');
    expect(mediaKind('', 'sheet.pdf')).toBe('pdf');
    expect(mediaKind('image/png')).toBe('image');
    expect(mediaKind('text/plain')).toBe('text');
    expect(mediaKind('application/zip')).toBe('other');
  });
});

describe('libraryKind', () => {
  it('labels a file the way the library shows it', () => {
    expect(libraryKind('video/mp4')).toBe('video');
    expect(libraryKind('audio/mpeg')).toBe('audio');
    expect(libraryKind('application/pdf')).toBe('pdf');
    expect(libraryKind('text/markdown')).toBe('worksheet');
    expect(libraryKind('image/jpeg')).toBe('image');
    expect(libraryKind('application/zip')).toBe('document');
  });
});

describe('percentFrom and resumeAt', () => {
  it('never divides by a duration it does not have', () => {
    expect(percentFrom(30, 0)).toBe(0);
    expect(percentFrom(30, 120)).toBe(25);
    expect(percentFrom(500, 120)).toBe(100);
  });

  it('does not resume a lesson that is already done', () => {
    expect(resumeAt(45, 30)).toBe(45);
    expect(resumeAt(45, 100)).toBe(0);
    expect(resumeAt(-5, 10)).toBe(0);
  });
});

describe('dripLabel', () => {
  const titles = { 'l-1': 'Speak first' };

  it('says what opens a lesson', () => {
    expect(dripLabel({})).toBe('Open with its module');
    expect(dripLabel({ unlocks_day: 0 })).toBe('Open day one');
    expect(dripLabel({ unlocks_day: 14 })).toBe('Opens on day 14');
    expect(dripLabel({ unlocks_after_lesson: 'l-1' }, titles)).toBe('Opens after "Speak first"');
    expect(dripLabel({ unlocks_after_lesson: 'gone' })).toBe('Opens after an earlier lesson');
  });

  it('prefers the day gate when both are set', () => {
    expect(dripLabel({ unlocks_day: 7, unlocks_after_lesson: 'l-1' }, titles)).toBe('Opens on day 7');
  });
});

describe('labels', () => {
  it('shows sizes and times the way a person reads them', () => {
    expect(fileSizeLabel(0)).toBe('');
    expect(fileSizeLabel(900)).toBe('900 B');
    expect(fileSizeLabel(2048)).toBe('2 KB');
    expect(fileSizeLabel(4.5 * 1024 * 1024)).toBe('4.5 MB');
    expect(formatSeconds(92)).toBe('1:32');
    expect(formatSeconds(600)).toBe('10:00');
  });
});

import { Injectable, signal } from '@angular/core';

const WEEK_THREE_DAY_KEY = 'becoming-week3d';

function readFlag(key: string): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    /* storage is optional; the choice still holds for this session */
  }
}

/**
 * Look-and-feel choices that are not tied to one screen.
 *
 * They live here rather than in the screen that draws them so Settings can
 * change them and the screen picks the change up: one setting, one place to
 * set it.
 */
@Injectable({ providedIn: 'root' })
export class UiPrefsService {
  /** Phone week view: three days at a time, or the full seven. */
  readonly weekThreeDay = signal(readFlag(WEEK_THREE_DAY_KEY));

  setWeekThreeDay(value: boolean): void {
    this.weekThreeDay.set(value);
    writeFlag(WEEK_THREE_DAY_KEY, value);
  }
}

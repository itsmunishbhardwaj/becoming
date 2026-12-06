import { Injectable, signal } from '@angular/core';

const HIDDEN_KEY = 'becoming.cal.hiddenGoals';
const PEN_KEY = 'becoming.cal.pen';

function readStored<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStored(key: string, value: unknown): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage unavailable; ignore
  }
}

/**
 * Shared UI state for the Google-Calendar-style calendar frame:
 * which goals are visible (sidebar checkboxes), which goal is the active
 * "pen" for marking days, and whether the sidebar drawer is open.
 */
@Injectable({ providedIn: 'root' })
export class CalUiService {
  readonly hiddenGoalIds = signal<Set<string>>(
    new Set(readStored<string[]>(HIDDEN_KEY, [])),
  );
  readonly penId = signal<string | null>(readStored<string | null>(PEN_KEY, null));
  readonly sidebarOpen = signal(true);

  isVisible(id: string): boolean {
    return !this.hiddenGoalIds().has(id);
  }

  toggleHidden(id: string): void {
    const next = new Set(this.hiddenGoalIds());
    if (next.has(id)) next.delete(id); else next.add(id);
    this.hiddenGoalIds.set(next);
    writeStored(HIDDEN_KEY, [...next]);
  }

  setPen(id: string | null): void {
    this.penId.set(id);
    writeStored(PEN_KEY, id);
  }

  toggleSidebar(): void {
    this.sidebarOpen.update((v) => !v);
  }
}

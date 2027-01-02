import { Component, Input, Output, EventEmitter, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { goalColor } from '../core/goalColor';
import type { Goal, LogEvent, JournalEntry, DidEntry } from '../core/types';
import type { TimeEntry } from '../services/planner.service';

/**
 * The day's Logged / Notes / Add / Journal panels. Used in the calendar
 * sidebar on desktop and inline below the time grid on mobile, so the
 * features stay reachable when the sidebar becomes an overlay.
 */
@Component({
  selector: 'app-day-panels',
  standalone: true,
  imports: [RouterLink],
  styles: [`
    :host { display: block; font-family: var(--font-sans); }

    .tab-bar { display: flex; gap: 2px; padding: 0 4px; }

    .tab-btn {
      flex: 1;
      border: none;
      background: transparent;
      padding: 7px 0;
      font-family: var(--font-sans);
      font-size: 12.5px;
      color: var(--paper-faint);
      cursor: pointer;
      border-radius: 6px;

      &:hover { background: var(--paper-panel); }

      &--active {
        color: var(--paper-ink);
        font-weight: 600;
        background: var(--paper-panel);
      }
    }

    .tab-content { padding: 8px 4px 0; }

    .tab-empty { font-size: 12.5px; color: var(--paper-faint); padding: 4px 6px; }

    .logged-row {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 5px 6px;
      border-radius: 6px;

      &:hover { background: var(--paper-panel); }
    }

    .logged-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }

    .logged-body { flex: 1; min-width: 0; display: flex; flex-direction: column; }

    .logged-summary {
      font-size: 12.5px;
      color: var(--paper-ink);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .logged-time { font-size: 11px; color: var(--paper-faint); }

    .delete-btn {
      border: none;
      background: transparent;
      color: var(--paper-faint);
      cursor: pointer;
      font-size: 11px;
      padding: 2px 4px;

      &:hover { color: var(--paper-ink); }
    }

    .notes-block { margin-bottom: 10px; }

    .notes-goal-label {
      display: block;
      font-size: 11px;
      font-weight: 600;
      margin-bottom: 4px;
      padding: 0 6px;
    }

    .notes-textarea {
      width: 100%;
      box-sizing: border-box;
      border: 1px solid var(--paper-line);
      border-radius: 8px;
      background: var(--paper-card);
      padding: 8px;
      font-family: var(--font-sans);
      font-size: 12.5px;
      color: var(--paper-ink);
      resize: vertical;

      &:focus { outline: none; border-color: var(--paper-faint); }
    }

    .add-goal-btn {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      border: none;
      background: transparent;
      padding: 8px 6px;
      border-radius: 6px;
      font-family: var(--font-sans);
      font-size: 12.5px;
      color: var(--paper-ink);
      cursor: pointer;
      text-align: left;

      &:hover { background: var(--paper-panel); }
    }

    .add-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }

    .journal-row {
      padding: 8px 6px;
      border-bottom: 1px solid var(--paper-line);
      font-size: 12.5px;

      &:last-child { border-bottom: 0; }
    }

    .journal-prompt {
      font-size: 10px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--paper-faint);
      font-weight: 600;
      margin-bottom: 3px;
    }

    .journal-text {
      color: var(--paper-ink);
      line-height: 1.5;
      display: -webkit-box;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .journal-link {
      display: inline-block;
      margin: 8px 6px 2px;
      font-size: 12.5px;
      color: var(--paper-dim);
    }
  `],
  template: `
    <div class="tab-bar">
      <button type="button" class="tab-btn" [class.tab-btn--active]="tab() === 'logged'"  (click)="tab.set('logged')">Logged</button>
      <button type="button" class="tab-btn" [class.tab-btn--active]="tab() === 'notes'"   (click)="tab.set('notes')">Notes</button>
      <button type="button" class="tab-btn" [class.tab-btn--active]="tab() === 'add'"     (click)="tab.set('add')">Add</button>
      <button type="button" class="tab-btn" [class.tab-btn--active]="tab() === 'journal'" (click)="tab.set('journal')">Journal</button>
    </div>

    <div class="tab-content">
      @if (tab() === 'logged') {
        @if (events.length === 0 && actuals.length === 0 && didEntries.length === 0) {
          <p class="tab-empty">Nothing logged yet.</p>
        }
        @for (evt of events; track $index) {
          <div class="logged-row">
            <span class="logged-dot" [style.background]="colorOf(evt.goalId)"></span>
            <span class="logged-summary">{{ eventLabel(evt) }}</span>
            <button type="button" class="delete-btn" (click)="remove.emit(evt)" aria-label="Delete event">✕</button>
          </div>
        }
        @for (d of didEntries; track d.id) {
          <div class="logged-row">
            <span class="logged-dot" [style.background]="d.goalId ? colorOf(d.goalId) : 'var(--paper-dim)'"></span>
            <span class="logged-body">
              <span class="logged-summary">{{ d.text }}</span>
              @if (didTime(d)) { <span class="logged-time">{{ didTime(d) }}</span> }
            </span>
            <button type="button" class="delete-btn" (click)="removeDid.emit(d)" aria-label="Delete logged entry">✕</button>
          </div>
        }
        @for (a of actuals; track a.id) {
          <div class="logged-row">
            <span class="logged-dot" [style.background]="'var(--paper-dim)'"></span>
            <span class="logged-body">
              <span class="logged-summary">{{ a.label }}</span>
              @if (actualTime(a)) { <span class="logged-time">{{ actualTime(a) }}</span> }
            </span>
            <button type="button" class="delete-btn" (click)="removeActual.emit(a)" aria-label="Delete logged entry">✕</button>
          </div>
        }
      }

      @if (tab() === 'notes') {
        @for (g of goals; track g.id) {
          <div class="notes-block">
            <label class="notes-goal-label" [style.color]="goalColor(g)">{{ g.name }}</label>
            <textarea
              class="notes-textarea"
              [value]="notes[g.id] ?? ''"
              (blur)="noteBlur(g.id, $event)"
              placeholder="Notes for today…"
              rows="3"
            ></textarea>
          </div>
        }
        @if (goals.length === 0) {
          <p class="tab-empty">No active goals.</p>
        }
      }

      @if (tab() === 'add') {
        @for (g of goals; track g.id) {
          <button type="button" class="add-goal-btn" (click)="add.emit(g)">
            <span class="add-dot" [style.background]="goalColor(g)"></span>
            <span>{{ g.name }}</span>
          </button>
        }
        @if (goals.length === 0) {
          <p class="tab-empty">No active goals.</p>
        }
      }

      @if (tab() === 'journal') {
        @if (journalEntries.length === 0) {
          <p class="tab-empty">No journal entries for this day.</p>
        }
        @for (entry of journalEntries; track entry.id) {
          <div class="journal-row">
            @if (entry.prompt) {
              <div class="journal-prompt">{{ entry.prompt }}</div>
            }
            <div class="journal-text">{{ entry.text }}</div>
          </div>
        }
        <a routerLink="/journal" class="journal-link">Open journal →</a>
      }
    </div>
  `,
})
export class DayPanelsComponent {
  @Input() goals: Goal[] = [];
  @Input() events: LogEvent[] = [];
  @Input() actuals: TimeEntry[] = [];
  @Input() didEntries: DidEntry[] = [];
  @Input() notes: Record<string, string> = {};
  @Input() journalEntries: JournalEntry[] = [];

  @Output() remove = new EventEmitter<LogEvent>();
  @Output() removeActual = new EventEmitter<TimeEntry>();
  @Output() removeDid = new EventEmitter<DidEntry>();
  @Output() add = new EventEmitter<Goal>();
  @Output() noteSave = new EventEmitter<{ goalId: string; value: string }>();

  readonly tab = signal<'logged' | 'notes' | 'add' | 'journal'>('logged');

  goalColor(g: Goal | null | undefined): string { return goalColor(g); }

  colorOf(goalId: string): string {
    return goalColor(this.goals.find((g) => g.id === goalId));
  }

  eventLabel(e: LogEvent): string {
    const parts: string[] = [e.verb];
    if (e.time) parts.push(e.time);
    if (e.durationMin) parts.push(`${e.durationMin}m`);
    if (e.payload) parts.push(e.payload);
    return parts.join(' · ');
  }

  /** The time a logged actual ran, in the same clock the lane shows. */
  actualTime(e: TimeEntry): string {
    const start = this.hhmm(new Date(e.started_at));
    return e.ended_at ? `${start} – ${this.hhmm(new Date(e.ended_at))}` : start;
  }

  /** The time a did entry ran, from its minutes past local midnight. */
  didTime(d: DidEntry): string {
    if (d.startMin == null) return '';
    return d.endMin != null ? `${this.fmtMin(d.startMin)} – ${this.fmtMin(d.endMin)}` : this.fmtMin(d.startMin);
  }

  private hhmm(d: Date): string {
    return this.fmtMin(d.getHours() * 60 + d.getMinutes());
  }

  private fmtMin(min: number): string {
    const h = Math.floor(min / 60) % 24;
    const m = Math.round(min % 60);
    const suffix = h < 12 ? 'AM' : 'PM';
    const hour = h % 12 === 0 ? 12 : h % 12;
    return `${hour}:${String(m).padStart(2, '0')} ${suffix}`;
  }

  noteBlur(goalId: string, event: Event): void {
    const value = (event.target as HTMLTextAreaElement).value;
    if (value === (this.notes[goalId] ?? '')) return;
    this.noteSave.emit({ goalId, value });
  }
}

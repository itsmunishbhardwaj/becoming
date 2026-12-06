import { Component, Input } from '@angular/core';

/** Shared empty state: kicker, message, optional action slot. */
@Component({
  selector: 'app-ui-empty-state',
  standalone: true,
  styles: [`
    :host { display: block; }
    .empty {
      display: flex; flex-direction: column; align-items: center; text-align: center;
      padding: var(--sp-6) var(--sp-4); font-family: var(--font-sans);
    }
    .kicker {
      font-size: 11px; letter-spacing: 1.6px; text-transform: uppercase;
      color: var(--paper-faint); font-weight: 500; margin-bottom: var(--sp-2);
    }
    .msg { font-size: 14px; color: var(--paper-dim); line-height: 1.6; max-width: 280px; margin-bottom: var(--sp-3); }
  `],
  template: `
    <div class="empty">
      <div class="kicker">{{ kicker }}</div>
      <div class="msg">{{ message }}</div>
      <ng-content/>
    </div>
  `,
})
export class UiEmptyStateComponent {
  @Input() kicker = 'Nothing here yet';
  @Input() message = '';
}

import { Component, Input } from '@angular/core';

/** Shared chip/tag. Optional category color dot. */
@Component({
  selector: 'app-ui-chip',
  standalone: true,
  styles: [`
    :host { display: inline-block; }
    .chip {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 5px 12px; border-radius: 999px;
      border: 1px solid var(--paper-line); background: var(--surface-1);
      font-family: var(--font-sans); font-size: 12.5px; color: var(--paper-ink);
    }
    .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
  `],
  template: `
    <span class="chip">
      @if (color) { <span class="dot" [style.background]="color"></span> }
      <ng-content/>
    </span>
  `,
})
export class UiChipComponent {
  @Input() color: string | null = null;
}

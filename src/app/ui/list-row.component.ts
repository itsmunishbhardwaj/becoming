import { Component, Input } from '@angular/core';

/** Shared list row: optional leading dot/icon, title, optional meta, optional trailing slot. */
@Component({
  selector: 'app-ui-list-row',
  standalone: true,
  styles: [`
    :host { display: block; }
    .row {
      display: flex; align-items: center; gap: var(--sp-3);
      padding: 12px var(--sp-3); border-bottom: 1px solid var(--paper-line);
      font-family: var(--font-sans);
      transition: background var(--dur-fast) var(--ease-standard);
    }
    :host:last-child .row { border-bottom: 0; }
    .interactive { cursor: pointer; }
    @media (hover: hover) { .interactive:hover { background: var(--paper-trough); } }
    .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
    .body { flex: 1; min-width: 0; }
    .title { font-size: 14px; color: var(--paper-ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .meta { font-size: 12.5px; color: var(--paper-dim); margin-top: 2px; }
    .trail { flex: none; color: var(--paper-faint); }
  `],
  template: `
    <div class="row" [class.interactive]="interactive">
      @if (color) { <span class="dot" [style.background]="color"></span> }
      <div class="body">
        <div class="title">{{ title }}</div>
        @if (meta) { <div class="meta">{{ meta }}</div> }
      </div>
      <span class="trail"><ng-content/></span>
    </div>
  `,
})
export class UiListRowComponent {
  @Input() title = '';
  @Input() meta: string | null = null;
  @Input() color: string | null = null;
  @Input() interactive = false;
}

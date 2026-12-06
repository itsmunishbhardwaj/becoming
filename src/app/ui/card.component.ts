import { Component, Input } from '@angular/core';

/** Shared surface card. level 1 = resting card, level 2 = raised (sheets, menus). */
@Component({
  selector: 'app-ui-card',
  standalone: true,
  styles: [`
    :host { display: block; }
    .card {
      border-radius: var(--radius-card, 16px);
      border: 1px solid var(--paper-line);
      background: var(--surface-1);
      padding: var(--sp-3);
    }
    .flush { padding: 0; overflow: hidden;
      transition: box-shadow var(--dur-med) var(--ease-standard),
                  transform var(--dur-med) var(--ease-standard);
    }
    .l2 { background: var(--surface-2); box-shadow: var(--elev-2); border-color: transparent; }
    .interactive { cursor: pointer; }
    @media (hover: hover) {
      .interactive:hover { box-shadow: var(--elev-2); transform: translateY(-1px); }
    }
  `],
  template: `<div class="card" [class.l2]="level === 2" [class.interactive]="interactive" [class.flush]="!pad"><ng-content/></div>`,
})
export class UiCardComponent {
  @Input() level: 1 | 2 = 1;
  @Input() interactive = false;
  @Input() pad = true;
}

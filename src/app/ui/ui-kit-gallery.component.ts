import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { DEMO_MODE } from '../cal/demo';
import { UiButtonComponent } from './button.component';
import { UiCardComponent } from './card.component';
import { UiChipComponent } from './chip.component';
import { UiListRowComponent } from './list-row.component';
import { UiEmptyStateComponent } from './empty-state.component';

/**
 * Component-kit gallery. Localhost demo only (?demo=1); any other visit
 * redirects to the calendar. Exists so kit changes can be eyeballed and
 * screenshotted without signing in.
 */
@Component({
  selector: 'app-ui-kit-gallery',
  standalone: true,
  imports: [UiButtonComponent, UiCardComponent, UiChipComponent, UiListRowComponent, UiEmptyStateComponent],
  styles: [`
    :host { display: block; background: var(--surface-0); min-height: 100vh; padding: var(--sp-4); font-family: var(--font-sans); }
    h1 { font-family: var(--font-serif); font-weight: 500; font-size: 24px; color: var(--paper-ink); margin: 0 0 var(--sp-2); }
    h2 { font-size: 11px; letter-spacing: 1.6px; text-transform: uppercase; color: var(--paper-faint); font-weight: 500; margin: var(--sp-5) 0 var(--sp-2); }
    .row { display: flex; gap: var(--sp-2); flex-wrap: wrap; align-items: center; }
    .swatches { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: var(--sp-2); }
    .sw { border-radius: 12px; border: 1px solid var(--paper-line); padding: var(--sp-2); font-size: 11.5px; color: var(--paper-dim); }
    .sw b { display: block; color: var(--paper-ink); font-weight: 500; margin-bottom: 4px; }
    .bar { height: 28px; border-radius: 8px; margin-bottom: 6px; }
    .list-demo { background: var(--surface-1); border: 1px solid var(--paper-line); border-radius: 16px; overflow: hidden; max-width: 420px; }
    .card-demo { max-width: 420px; }
    .space-demo div { background: var(--paper-panel); border-radius: 4px; margin-bottom: 6px; }
    .space-demo span { font-size: 11px; color: var(--paper-faint); margin-left: 8px; }
  `],
  template: `
    <h1>UI kit</h1>
    <h2>Surfaces &amp; elevation</h2>
    <div class="swatches">
      <div class="sw"><div class="bar" style="background:var(--surface-0);border:1px solid var(--paper-line)"></div><b>surface-0</b>app canvas</div>
      <div class="sw"><div class="bar" style="background:var(--surface-1);border:1px solid var(--paper-line)"></div><b>surface-1</b>cards, rails</div>
      <div class="sw"><div class="bar" style="background:var(--surface-2);box-shadow:var(--elev-2)"></div><b>surface-2 + elev-2</b>sheets, menus</div>
      <div class="sw"><div class="bar" style="background:var(--surface-2);box-shadow:var(--elev-3)"></div><b>elev-3</b>dialogs</div>
    </div>
    <h2>Spacing (8px base)</h2>
    <div class="space-demo">
      @for (s of spaces; track s.n) {
        <div [style.height.px]="s.px" [style.width.px]="s.px * 6"></div><span>sp-{{ s.n }} · {{ s.px }}px</span>
      }
    </div>
    <h2>Buttons</h2>
    <div class="row">
      <app-ui-button>Log it</app-ui-button>
      <app-ui-button variant="ghost">Edit</app-ui-button>
      <app-ui-button variant="quiet">Skip</app-ui-button>
      <app-ui-button size="sm">Small</app-ui-button>
      <app-ui-button [disabled]="true">Disabled</app-ui-button>
    </div>
    <h2>Cards</h2>
    <app-ui-card class="card-demo">Resting card (surface-1)</app-ui-card>
    <div style="height:12px"></div>
    <app-ui-card [level]="2" class="card-demo">Raised card (surface-2 + elev-2)</app-ui-card>
    <div style="height:12px"></div>
    <app-ui-card [interactive]="true" class="card-demo">Interactive card — hover lifts</app-ui-card>
    <h2>Chips</h2>
    <div class="row">
      <app-ui-chip color="var(--cat-health)">Health</app-ui-chip>
      <app-ui-chip color="var(--cat-career)">Career</app-ui-chip>
      <app-ui-chip color="var(--cat-reading)">Reading</app-ui-chip>
      <app-ui-chip>Plain</app-ui-chip>
    </div>
    <h2>List rows</h2>
    <div class="list-demo">
      <app-ui-list-row title="Gym" meta="7:00 AM · every day" color="var(--cat-health)" [interactive]="true">✓</app-ui-list-row>
      <app-ui-list-row title="Deep work" meta="9:30 AM · weekdays" color="var(--cat-career)" [interactive]="true">→</app-ui-list-row>
      <app-ui-list-row title="Read 20 pages" color="var(--cat-reading)" [interactive]="true">→</app-ui-list-row>
    </div>
    <h2>Empty state</h2>
    <div class="list-demo">
      <app-ui-empty-state kicker="No logs yet" message="When you log this goal, your streak and history will show up here.">
        <app-ui-button size="sm">Log it now</app-ui-button>
      </app-ui-empty-state>
    </div>
  `,
})
export class UiKitGalleryComponent {
  spaces = [
    { n: 1, px: 4 }, { n: 2, px: 8 }, { n: 3, px: 16 },
    { n: 4, px: 24 }, { n: 5, px: 32 }, { n: 6, px: 48 },
  ];
  constructor(router: Router) {
    if (!DEMO_MODE) router.navigateByUrl('/calendar');
  }
}

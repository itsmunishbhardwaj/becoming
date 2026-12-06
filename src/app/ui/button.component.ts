import { Component, Input } from '@angular/core';

/** Shared button. Variants: primary (ink fill), ghost (outline), quiet (text). */
@Component({
  selector: 'app-ui-button',
  standalone: true,
  styles: [`
    :host { display: inline-block; }
    button {
      display: inline-flex; align-items: center; justify-content: center; gap: var(--sp-2);
      font-family: var(--font-sans); font-size: 14px; font-weight: 500;
      border-radius: var(--radius-pill, 999px); cursor: pointer;
      padding: 10px 20px; border: 1px solid transparent;
      transition: background var(--dur-fast) var(--ease-standard),
                  color var(--dur-fast) var(--ease-standard),
                  border-color var(--dur-fast) var(--ease-standard),
                  transform var(--dur-fast) var(--ease-standard);
    }
    button:active { transform: scale(0.97); }
    button:disabled { opacity: 0.45; cursor: default; transform: none; }
    .primary { background: var(--paper-ink); color: var(--paper-card); }
    @media (hover: hover) { .primary:hover:not(:disabled) { background: #1F1F1F; } }
    .ghost { background: transparent; color: var(--paper-ink); border-color: var(--paper-line); }
    @media (hover: hover) { .ghost:hover:not(:disabled) { border-color: var(--paper-faint); background: var(--surface-1); } }
    .quiet { background: transparent; color: var(--paper-dim); }
    @media (hover: hover) { .quiet:hover:not(:disabled) { color: var(--paper-ink); background: var(--paper-trough); } }
    .sm { padding: 6px 14px; font-size: 12.5px; }
  `],
  template: `
    <button [class]="variant" [class.sm]="size === 'sm'" [disabled]="disabled" [attr.type]="type">
      <ng-content/>
    </button>
  `,
})
export class UiButtonComponent {
  @Input() variant: 'primary' | 'ghost' | 'quiet' = 'primary';
  @Input() size: 'md' | 'sm' = 'md';
  @Input() disabled = false;
  @Input() type = 'button';
}

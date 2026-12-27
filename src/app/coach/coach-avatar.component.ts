import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * The coach's face in the coaching screens. The design uses a photograph; the
 * app draws the coach's initial on their own colour until a photo is uploaded
 * on the "Make it yours" screen.
 */
@Component({
  selector: 'app-coach-avatar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span
      class="av"
      [style.width.px]="size()"
      [style.height.px]="size()"
      [style.font-size.px]="size() * 0.38"
      [style.background]="background()"
      [attr.aria-label]="label()"
      role="img"
    >{{ initial() }}</span>
  `,
  styles: [
    `
      .av {
        border-radius: 50%;
        display: grid;
        place-items: center;
        flex: none;
        color: #fafafa;
        font-weight: 600;
        font-family: var(--font-sans, 'Instrument Sans', system-ui, sans-serif);
        letter-spacing: 0.02em;
      }
    `,
  ],
})
export class CoachAvatarComponent {
  readonly name = input('Shefali');
  readonly size = input(42);
  readonly color = input<string | null>(null);

  readonly initial = computed(() => this.name().trim().charAt(0).toUpperCase() || 'S');
  readonly label = computed(() => `Coach ${this.name()}`);
  readonly background = computed(() => this.color() ?? 'var(--coach-brand)');
}

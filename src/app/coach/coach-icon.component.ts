import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** The small line-icon set the coaching screens use. */
export const COACH_ICONS: Record<string, string> = {
  cal: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4',
  goal: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 16.500a4.500 4.500 0 100-9 4.500 4.500 0 000 9zM12 12.500v-.500',
  book: 'M6 3h13v18H6a2 2 0 01-2-2V5a2 2 0 012-2zM4 18h15',
  todo: 'M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1zM8 12l3 3 5-6',
  ins: 'M4 3v17h17M8 15l4-5 3 3 5-7',
  chat: 'M12 4c5 0 9 3 9 7.500S17 19 12 19c-1 0-2 0-3-.500L4 20l1.500-3.500C4 15 3 13.500 3 11.500 3 7 7 4 12 4z',
  doc: 'M6 3h8l4 4v14H6zM9 12h6M9 16h6',
  gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2 2M16.400 16.400l2 2M18.400 5.600l-2 2M7.600 16.400l-2 2',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12l5 5 9-10',
  play: 'M8 5l11 7-11 7z',
  up: 'M12 19V5M6 11l6-6 6 6',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
};

@Component({
  selector: 'app-coach-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      [attr.width]="size()"
      [attr.height]="size()"
      viewBox="0 0 24 24"
      [attr.fill]="filled() ? 'currentColor' : 'none'"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path [attr.d]="path()" />
    </svg>
  `,
  styles: [':host { display: inline-flex; line-height: 0; }'],
})
export class CoachIconComponent {
  readonly name = input.required<string>();
  readonly size = input(22);
  readonly filled = input(false);

  readonly path = computed(() => COACH_ICONS[this.name()] ?? COACH_ICONS['cal']);
}

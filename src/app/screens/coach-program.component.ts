import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { CoachService } from '../services/coach.service';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { PROGRAM, PROGRAM_SWITCHES, catColor, COACH_CATS, SELF, type ProgramModule } from '../core/coach';

/** Program builder — the coach lays out courses and videos. */
@Component({
  selector: 'app-coach-program',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CoachIconComponent],
  templateUrl: './coach-program.component.html',
  styleUrl: './coach-program.component.scss',
})
export class CoachProgramComponent {
  readonly coach = inject(CoachService);
  readonly self = SELF;
  readonly program = PROGRAM;
  readonly switches = signal(PROGRAM_SWITCHES.map((s) => ({ ...s })));

  readonly videoCount = PROGRAM.reduce((n, m) => n + this.videos(m), 0);
  readonly courseCount = PROGRAM.reduce((n, m) => n + m.courses.length, 0);

  toggleSwitch(key: string): void {
    this.switches.update((list) => list.map((s) => (s.key === key ? { ...s, on: !s.on } : s)));
  }

  videos(m: ProgramModule): number {
    return m.courses.reduce((n, c) => n + c.videos, 0);
  }

  colorFor(index: number): string {
    return catColor(COACH_CATS[index % COACH_CATS.length]);
  }
}

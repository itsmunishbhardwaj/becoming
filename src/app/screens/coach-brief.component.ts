import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { BRIEF, MODULES, PEOPLE, catColor, COACH_CATS } from '../core/coach';

/** Client brief — one page before each session, showing only what the client shared. */
@Component({
  selector: 'app-coach-brief',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachIconComponent],
  templateUrl: './coach-brief.component.html',
  styleUrl: './coach-brief.component.scss',
})
export class CoachBriefComponent {
  readonly coach = inject(CoachService);
  readonly id = input<string>('maya');

  readonly brief = BRIEF;
  readonly modules = MODULES;

  readonly person = computed(() => PEOPLE.find((p) => p.id === this.id()) ?? PEOPLE[2]);

  readonly initials = computed(() => this.person().name.charAt(0).toUpperCase());

  readonly color = computed(() => catColor(COACH_CATS[this.person().catIndex % COACH_CATS.length]));

  readonly moduleColor = (index: number) => catColor(COACH_CATS[index % COACH_CATS.length]);
}

import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { BRIEF, MODULES, PEOPLE, catColor, COACH_CATS } from '../core/coach';
import * as api from '../core/coachApi';

/**
 * Client brief — one page before each session (PRD §3D, §3E admin screen 2).
 *
 * On a coach's program this is their client's real page: lessons finished per
 * module, the days they were active in the last two weeks, their messages,
 * scores and weak topics, and one written paragraph on what changed. Without a
 * tenant it draws the sample brief, as every screen in this layer does.
 */
@Component({
  selector: 'app-coach-brief',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachIconComponent],
  templateUrl: './coach-brief.component.html',
  styleUrl: './coach-brief.component.scss',
})
export class CoachBriefComponent implements OnInit {
  readonly coach = inject(CoachService);
  readonly data = inject(CoachDataService);
  readonly id = input<string>('maya');

  readonly sample = BRIEF;
  readonly modules = MODULES;
  readonly brief = signal<api.BriefPayload | null>(null);
  readonly loading = signal(false);

  constructor() {
    void this.data.ensureLoaded();
  }

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  /** A real client is one the signed-in coach actually has. */
  readonly client = computed(() => this.data.clients().find((c) => c.client_id === this.id()) ?? null);
  readonly live = computed(() => this.data.isCoach() && !!this.client() && !!this.brief());

  async load(): Promise<void> {
    if (!this.data.isCoach()) return;
    const client = this.data.clients().find((c) => c.client_id === this.id());
    if (!client?.client_id) return;
    this.loading.set(true);
    try {
      this.brief.set(await api.loadBrief(client.client_id));
    } finally {
      this.loading.set(false);
    }
  }

  readonly person = computed(() => PEOPLE.find((p) => p.id === this.id()) ?? PEOPLE[2]);

  readonly name = computed(() => this.brief()?.facts.client.name || this.person().name);
  readonly initials = computed(() => this.name().charAt(0).toUpperCase());
  readonly color = computed(() => catColor(COACH_CATS[this.person().catIndex % COACH_CATS.length]));

  readonly when = computed(() => this.brief()?.facts.client.goal || this.sample.when);
  readonly week = computed(() => {
    const facts = this.brief()?.facts;
    if (!facts) return this.sample.week;
    const days = facts.client.days_in_program;
    return days === null ? this.sample.week : `Day ${days} of the program`;
  });
  readonly role = computed(() => this.brief()?.facts.client.status || this.sample.role);

  /** The facts as the page's rows: the real lines, or the sample ones. */
  readonly rows = computed(() => (this.brief() ? this.brief()!.facts.lines : this.sample.rows));

  readonly question = computed(() => this.brief()?.facts.question || this.sample.question);
  readonly summary = computed(() => this.brief()?.summary ?? '');
  readonly atRisk = computed(() => this.brief()?.facts.activity.at_risk ?? false);

  /** The one line the at-risk flag leans on. */
  readonly quietLine = computed(() => {
    const facts = this.brief()?.facts;
    if (!facts) return '';
    const quiet = facts.activity.quiet_days;
    return quiet === null ? 'no activity yet.' : quiet === 0 ? 'they were here today.' : `no activity for ${quiet} day${quiet === 1 ? '' : 's'}.`;
  });

  /** Two weeks of activity, oldest first: 1 = a day they showed up. */
  readonly checkins = computed(() => {
    const facts = this.brief()?.facts;
    if (!facts) return this.sample.checkins;
    const days = new Set(facts.activity.days);
    const out: number[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
      out.push(days.has(d) ? 1 : 0);
    }
    return out;
  });

  readonly programModules = computed(() =>
    this.brief()
      ? this.brief()!.facts.modules.map((m) => ({ name: m.title, percent: m.percent }))
      : this.modules.map((m) => ({ name: m.name, percent: m.percent })),
  );

  readonly privacy = computed(() =>
    this.brief()
      ? `${this.name()} chooses what you see. Their journal stays private unless they share it.`
      : this.sample.privacy,
  );

  readonly moduleColor = (index: number) => catColor(COACH_CATS[index % COACH_CATS.length]);

  /** Ask the model for a fresh paragraph when the coach wants one. */
  async regenerate(): Promise<void> {
    const client = this.client();
    if (!client?.client_id) return;
    this.loading.set(true);
    try {
      const payload = await api.regenerateBrief(client.client_id);
      this.brief.set(payload);
    } finally {
      this.loading.set(false);
    }
  }
}

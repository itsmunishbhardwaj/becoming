import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import {
  CHECKIN_GOAL,
  CHECKIN_TREND,
  CLIENT_TOTAL,
  HEARD_THIS_WEEK,
  NEEDS_YOU,
  PEOPLE,
  TODAY_SESSIONS,
  WHERE_PEOPLE_ARE,
  catColor,
  COACH_CATS,
} from '../core/coach';

const W = 530;
const H = 262;
const X0 = 34;
const DX = 92;
const BASE_Y = 215;
const PER_DAY = 98;
const MID = 2.5;

const x = (i: number) => X0 + i * DX;
const y = (n: number) => BASE_Y - (n - MID) * PER_DAY;

/** Coach dashboard — who to call, today's sessions, how the group is doing. */
@Component({
  selector: 'app-coach-dashboard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachAvatarComponent],
  templateUrl: './coach-dashboard.component.html',
  styleUrl: './coach-dashboard.component.scss',
})
export class CoachDashboardComponent {
  readonly coach = inject(CoachService);
  readonly data = inject(CoachDataService);
  readonly needsYou = NEEDS_YOU;
  readonly sessions = TODAY_SESSIONS;
  readonly where = WHERE_PEOPLE_ARE;
  readonly heard = HEARD_THIS_WEEK;
  constructor() {
    void this.data.ensureLoaded();
  }

  /** The coach's own clients once their tenant exists; the sample count until then. */
  readonly live = computed(() => this.data.isCoach() && this.data.clients().length > 0);
  readonly clients = computed(() => this.data.clients());
  readonly total = computed(() => (this.live() ? this.data.clients().length : CLIENT_TOTAL));

  readonly stats = computed(() => [
    { value: String(this.total()), label: this.live() ? 'clients on your program' : 'active clients', tint: '#DCE6FB' },
    { value: CHECKIN_TREND[CHECKIN_TREND.length - 1].toFixed(1), label: 'check-in days a week, average', tint: '#DCEAE2' },
    { value: String(this.live() ? this.data.clients().filter((c) => c.status === 'invited').length : 2), label: 'need you this week', tint: '#F8E5D3' },
    { value: '86%', label: 'of lessons finished on time', tint: '#EDE7F8' },
  ]);

  readonly trend = CHECKIN_TREND;
  readonly goal = CHECKIN_GOAL;
  readonly viewBox = `0 0 ${W} ${H}`;

  person(id: string) {
    return PEOPLE.find((p) => p.id === id);
  }

  colorFor(catIndex: number): string {
    return catColor(COACH_CATS[catIndex % COACH_CATS.length]);
  }

  initial(name: string): string {
    return name.charAt(0).toUpperCase();
  }

  get linePath(): string {
    return this.trend.map((n, i) => `${x(i)} ${y(n)}`).join('L');
  }

  get areaPath(): string {
    const last = this.trend.length - 1;
    return `M${this.linePath}L${x(last)} ${BASE_Y + 11}L${X0} ${BASE_Y + 11}Z`;
  }

  get goalY(): number {
    return y(this.goal);
  }

  get baseY(): number {
    return BASE_Y + 11;
  }

  pointX(i: number): number {
    return x(i);
  }

  pointY(n: number): number {
    return y(n);
  }

  labelY(n: number): number {
    return y(n) - 12;
  }

  axisY(n: number): number {
    return y(n) - 14;
  }

  get weekLabelY(): number {
    return BASE_Y + 33;
  }
}

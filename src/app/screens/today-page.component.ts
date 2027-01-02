import { Component, inject } from '@angular/core';
import { CoachDataService } from '../services/coach-data.service';
import { TodayComponent } from './today.component';
import { TodayRealComponent } from './today-real.component';

/**
 * `/today`, chosen by who is looking.
 *
 * A client on a coach's program gets the coaching layer's Today; so does the
 * demo guest, whose whole point is to see it. A real account with no coach gets
 * its own day. The choice waits for the membership read, so a real account is
 * never shown the sample for a moment first.
 */
@Component({
  selector: 'app-today-page',
  standalone: true,
  imports: [TodayComponent, TodayRealComponent],
  template: `
    @if (!data.ready()) {
      <div class="today-loading"><p class="sm dim">Loading your day…</p></div>
    } @else if (data.isPlain()) {
      <app-today-real />
    } @else {
      <app-today />
    }
  `,
  styles: [`
    .today-loading {
      max-width: 640px;
      margin: 0 auto;
      padding: 24px 16px;
    }
  `],
})
export class TodayPageComponent {
  readonly data = inject(CoachDataService);

  constructor() {
    void this.data.ensureLoaded();
  }
}

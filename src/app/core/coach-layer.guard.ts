import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { CoachDataService } from '../services/coach-data.service';

/**
 * The coaching screens belong to a client on a coach's program, or to the demo.
 *
 * They draw the sample when there is no program behind them, which on a real
 * account meant someone else's coach, someone else's lesson and someone else's
 * messages. A real account that is not on a program is sent back to its own
 * Today instead.
 */
export const coachLayerGuard = async () => {
  const data = inject(CoachDataService);
  const router = inject(Router);
  await data.ensureLoaded();
  if (data.isClient() || data.demo()) return true;
  return router.createUrlTree(['/today']);
};

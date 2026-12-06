import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { toObservable } from '@angular/core/rxjs-interop';
import { filter, map, take } from 'rxjs/operators';
import { AuthService } from '../services/auth.service';
import { DEMO_MODE } from '../cal/demo';

export const authGuard = () => {
  // Dev-only local preview bypass (`?demo=1` on ng serve); always false in
  // production builds.
  if (DEMO_MODE) return true;

  const auth = inject(AuthService);
  const router = inject(Router);

  if (auth.initialized()) {
    return auth.isAuthenticated() ? true : router.createUrlTree(['/signin']);
  }

  return toObservable(auth.initialized).pipe(
    filter(Boolean),
    take(1),
    map(() => auth.isAuthenticated() ? true : router.createUrlTree(['/signin'])),
  );
};

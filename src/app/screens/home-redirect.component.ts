import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';

/**
 * Landing route: the coaching layer opens on Today, the client's home — the
 * coach's morning message, the next session, today's lesson and the levers.
 * Redirects with replaceUrl so Back never lands here again.
 */
@Component({
  selector: 'app-home-redirect',
  standalone: true,
  template: '',
})
export class HomeRedirectComponent {
  private router = inject(Router);

  ngOnInit(): void {
    this.router.navigate(['/today'], { replaceUrl: true });
  }
}

import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { todayLocalISO } from '../core/date';

/**
 * Landing route: phones start on Day (the daily log/check loop), larger
 * screens keep the Year overview. Redirects with replaceUrl so Back never
 * lands here again.
 */
@Component({
  selector: 'app-home-redirect',
  standalone: true,
  template: '',
})
export class HomeRedirectComponent {
  private router = inject(Router);

  ngOnInit(): void {
    const phone = typeof window !== 'undefined' && window.innerWidth < 768;
    const target = phone ? ['/day', todayLocalISO()] : ['/calendar'];
    this.router.navigate(target, { replaceUrl: true });
  }
}

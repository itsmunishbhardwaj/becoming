import {
  Component, inject, input, signal, computed, effect, untracked, HostListener, OnInit,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { BreakpointObserver } from '@angular/cdk/layout';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';
import { CalUiService } from './cal-ui.service';
import { addDaysLocalISO, todayLocalISO } from '../core/date';
import { goalColor } from '../core/goalColor';
import type { Goal } from '../core/types';
import { CoachService } from '../services/coach.service';
import { CoachIconComponent } from '../coach/coach-icon.component';

export type CalView = 'day' | 'week' | 'month' | 'year' | 'schedule';

const MONTHS_FULL = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
];
const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DOW_SHORT = ['S','M','T','W','T','F','S'];

const VIEW_ITEMS: { key: CalView; label: string; hint: string }[] = [
  { key: 'day',      label: 'Day',      hint: 'D' },
  { key: 'week',     label: 'Week',     hint: 'W' },
  { key: 'month',    label: 'Month',    hint: 'M' },
  { key: 'year',     label: 'Year',     hint: 'Y' },
  { key: 'schedule', label: 'Schedule', hint: 'A' },
];

function isoParts(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m: m - 1, d };
}

function toISO(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function sundayOf(iso: string): string {
  const { y, m, d } = isoParts(iso);
  const dt = new Date(y, m, d);
  dt.setDate(dt.getDate() - dt.getDay());
  return toISO(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

/**
 * Google-Calendar-style frame shared by every calendar view: toolbar with
 * Today / prev / next / period label / view switcher, and a sidebar with a
 * create button, a mini month calendar and the "My goals" list.
 */
@Component({
  selector: 'app-gc-frame',
  standalone: true,
  imports: [RouterLink, CoachIconComponent],
  templateUrl: './gc-frame.component.html',
  styleUrl: './gc-frame.component.scss',
})
export class GcFrameComponent implements OnInit {
  private router = inject(Router);
  private bp = inject(BreakpointObserver);
  readonly ui = inject(CalUiService);
  readonly coach = inject(CoachService);

  readonly view = input.required<CalView>();
  readonly anchorISO = input.required<string>();
  readonly goals = input<Goal[]>([]);

  readonly todayISO = todayLocalISO();
  readonly views = VIEW_ITEMS;
  readonly dowShort = DOW_SHORT;

  readonly viewMenuOpen = signal(false);

  readonly mobile = toSignal(
    this.bp.observe('(max-width: 767px)').pipe(map((s) => s.matches)),
    { initialValue: typeof window !== 'undefined' && window.innerWidth < 768 },
  );

  // ── Period label ────────────────────────────────────────────────────────
  readonly label = computed(() => {
    const iso = this.anchorISO();
    const { y, m, d } = isoParts(iso);
    const thisYear = new Date().getFullYear();
    const compact = this.mobile();
    switch (this.view()) {
      case 'day':
        // Phones: drop the year when it's the current one so the date fits.
        if (compact && y === thisYear) return `${MONTHS_FULL[m]} ${d}`;
        return `${MONTHS_FULL[m]} ${d}, ${y}`;
      case 'week': {
        const start = sundayOf(iso);
        const end = addDaysLocalISO(start, 6);
        const s = isoParts(start);
        const e = isoParts(end);
        if (compact && s.y === thisYear && e.y === thisYear) {
          if (s.m === e.m) return `${MONTHS_SHORT[s.m]} ${s.d} – ${e.d}`;
          return `${MONTHS_SHORT[s.m]} ${s.d} – ${MONTHS_SHORT[e.m]} ${e.d}`;
        }
        if (s.y === e.y && s.m === e.m) {
          return `${MONTHS_FULL[s.m]} ${s.d} – ${e.d}, ${s.y}`;
        }
        if (s.y === e.y) {
          return `${MONTHS_SHORT[s.m]} ${s.d} – ${MONTHS_SHORT[e.m]} ${e.d}, ${s.y}`;
        }
        return `${MONTHS_SHORT[s.m]} ${s.d}, ${s.y} – ${MONTHS_SHORT[e.m]} ${e.d}, ${e.y}`;
      }
      case 'month':
        if (compact && y === thisYear) return MONTHS_FULL[m];
        return `${MONTHS_FULL[m]} ${y}`;
      case 'year':
        return `${y}`;
      case 'schedule':
        if (compact && y === thisYear) return MONTHS_FULL[m];
        return `${MONTHS_FULL[m]} ${y}`;
    }
  });

  readonly viewName = computed(
    () => VIEW_ITEMS.find((v) => v.key === this.view())?.label ?? 'Month',
  );

  // ── Mini month calendar ─────────────────────────────────────────────────
  readonly miniMonth = signal<{ y: number; m: number }>({ y: 0, m: 0 });

  readonly miniLabel = computed(() => {
    const { y, m } = this.miniMonth();
    return `${MONTHS_FULL[m]} ${y}`;
  });

  readonly miniGrid = computed<(string | null)[]>(() => {
    const { y, m } = this.miniMonth();
    const firstDow = new Date(y, m, 1).getDay();
    const days = new Date(y, m + 1, 0).getDate();
    const cells: (string | null)[] = Array(firstDow).fill(null);
    for (let d = 1; d <= days; d++) cells.push(toISO(y, m, d));
    return cells;
  });

  constructor() {
    // Keep the mini calendar in sync with the viewed period (manual mini-cal
    // paging survives until the main view next navigates, like Google Calendar).
    effect(() => {
      const { y, m } = isoParts(this.anchorISO());
      untracked(() => {
        const cur = this.miniMonth();
        if (cur.y === 0 || cur.y !== y || cur.m !== m) this.miniMonth.set({ y, m });
      });
    });
    // Drop the pen when its goal disappears.
    effect(() => {
      const id = this.ui.penId();
      if (id && !this.goals().some((g) => g.id === id)) this.ui.setPen(null);
    });
  }

  ngOnInit(): void {
    if (this.mobile()) this.ui.sidebarOpen.set(false);
  }

  // ── Navigation ──────────────────────────────────────────────────────────

  urlFor(view: CalView, iso: string): unknown[] {
    const { y, m } = isoParts(iso);
    switch (view) {
      case 'day':      return ['/day', iso];
      case 'week':     return ['/week', iso.replaceAll('-', '')];
      case 'month':    return ['/month', `${y}-${String(m + 1).padStart(2, '0')}`];
      case 'year':     return ['/calendar', `${y}`];
      case 'schedule': return ['/schedule', iso];
    }
  }

  goToView(view: CalView): void {
    this.viewMenuOpen.set(false);
    this.router.navigate(this.urlFor(view, this.anchorISO()) as string[]);
  }

  goToday(): void {
    this.router.navigate(this.urlFor(this.view(), this.todayISO) as string[]);
  }

  step(dir: -1 | 1): void {
    const iso = this.anchorISO();
    const { y, m } = isoParts(iso);
    let next: string;
    switch (this.view()) {
      case 'day':
        next = addDaysLocalISO(iso, dir);
        break;
      case 'week':
        next = addDaysLocalISO(iso, dir * 7);
        break;
      case 'month':
      case 'schedule': {
        const dt = new Date(y, m + dir, 1);
        next = toISO(dt.getFullYear(), dt.getMonth(), 1);
        break;
      }
      case 'year':
        next = toISO(y + dir, 0, 1);
        break;
    }
    this.router.navigate(this.urlFor(this.view(), next) as string[]);
  }

  openDay(iso: string | null): void {
    if (!iso) return;
    this.router.navigate(['/day', iso]);
    if (this.mobile()) this.ui.sidebarOpen.set(false);
  }

  // ── Mini month ──────────────────────────────────────────────────────────

  miniStep(dir: -1 | 1): void {
    const { y, m } = this.miniMonth();
    const dt = new Date(y, m + dir, 1);
    this.miniMonth.set({ y: dt.getFullYear(), m: dt.getMonth() });
  }

  miniIsToday(iso: string | null): boolean {
    return iso !== null && iso === this.todayISO;
  }

  miniIsSelected(iso: string | null): boolean {
    return iso !== null && iso === this.anchorISO();
  }

  // ── Goals list ──────────────────────────────────────────────────────────

  goalColor(g: Goal): string { return goalColor(g); }

  toggleVisible(g: Goal): void {
    this.ui.toggleHidden(g.id);
  }

  pickPen(g: Goal): void {
    this.ui.setPen(this.ui.penId() === g.id ? null : g.id);
  }

  penGoal = computed(() => {
    const id = this.ui.penId();
    return id ? (this.goals().find((g) => g.id === id) ?? null) : null;
  });

  // ── Menus ───────────────────────────────────────────────────────────────

  toggleViewMenu(e: Event): void {
    e.stopPropagation();
    this.viewMenuOpen.update((v) => !v);
  }

  closeMenus(): void {
    if (this.viewMenuOpen()) this.viewMenuOpen.set(false);
  }

  onBurger(e: Event): void {
    e.stopPropagation();
    this.ui.toggleSidebar();
  }

  // ── Keyboard shortcuts (like Google Calendar: T, D, W, M, Y, A, ← →) ──

  @HostListener('document:keydown', ['$event'])
  onKeydown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    switch (e.key.toLowerCase()) {
      case 't': this.goToday(); break;
      case 'd': this.goToView('day'); break;
      case 'w': this.goToView('week'); break;
      case 'm': this.goToView('month'); break;
      case 'y': this.goToView('year'); break;
      case 'a': this.goToView('schedule'); break;
      case 'arrowleft': this.step(-1); break;
      case 'arrowright': this.step(1); break;
      default: return;
    }
    e.preventDefault();
  }
}

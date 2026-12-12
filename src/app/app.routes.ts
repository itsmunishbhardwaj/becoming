import { Routes } from '@angular/router';
import { authGuard } from './core/auth.guard';
import { NavShellComponent }    from './shell/nav-shell.component';
import { CalendarComponent }    from './screens/calendar.component';
import { GoalsComponent }       from './screens/goals.component';
import { GoalComponent }        from './screens/goal.component';
import { QuickCreateComponent } from './screens/quick-create.component';
import { DayComponent }         from './screens/day.component';
import { MonthComponent }       from './screens/month.component';
import { WeekComponent }        from './screens/week.component';
import { ResetComponent } from './screens/reset.component';
import { GameComponent } from './screens/game.component';
import { JournalComponent }     from './screens/journal.component';
import { TodoComponent }        from './screens/todo.component';
import { ReviewComponent } from './screens/review.component';
import { InsightsComponent }    from './screens/insights.component';
import { CoachCarterComponent } from './screens/coach-carter.component';
import { OnboardComponent }     from './screens/onboard.component';
import { SettingsComponent }    from './screens/settings.component';
import { WaLinkComponent }      from './screens/wa-link.component';
import { SignInComponent }      from './screens/sign-in.component';
import { ScheduleComponent }    from './cal/schedule.component';
import { UiKitGalleryComponent } from './ui/ui-kit-gallery.component';
import { HomeRedirectComponent } from './screens/home-redirect.component';

export const routes: Routes = [
  { path: 'signin',  component: SignInComponent },
  { path: 'ui-kit',  component: UiKitGalleryComponent },
  { path: 'link',    component: WaLinkComponent },
  {
    path: '',
    component: NavShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '',               component: HomeRedirectComponent, pathMatch: 'full' },
      { path: 'year',           redirectTo: 'calendar' },
      { path: 'calendar',       component: CalendarComponent },
      { path: 'calendar/:year', component: CalendarComponent },
      // Lazy: the planning screen is not on any hot path and the initial bundle is tight.
      { path: 'planning/:year', loadComponent: () => import('./screens/year-plan.component').then((m) => m.YearPlanComponent) },
      { path: 'schedule',       component: ScheduleComponent },
      { path: 'schedule/:date', component: ScheduleComponent },
      { path: 'day/:date',      component: DayComponent },
      { path: 'month/:month',   component: MonthComponent },
      { path: 'week/:week',     component: WeekComponent },
      { path: 'goals',          component: GoalsComponent },
      { path: 'goal/:id',       component: GoalComponent },
      { path: 'create',         component: QuickCreateComponent },
      { path: 'journal',        component: JournalComponent },
      { path: 'reset',          component: ResetComponent },
      { path: 'game',           component: GameComponent },
      { path: 'journal/:id',    component: JournalComponent },
      { path: 'todo',           component: TodoComponent },
      { path: 'todo/:date',     component: TodoComponent },
      { path: 'plan',           redirectTo: 'coach-carter', pathMatch: 'full' },
      { path: 'insights',       component: InsightsComponent },
      { path: 'review',         component: ReviewComponent },
      { path: 'coach-carter',   component: CoachCarterComponent },
      { path: 'onboard',        component: OnboardComponent },
      { path: 'settings',       component: SettingsComponent },
      { path: '**',             redirectTo: 'calendar' },
    ],
  },
];

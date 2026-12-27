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
// Coaching layer (v2)
import { CoachShellComponent }        from './shell/coach-shell.component';
import { CoachDashboardComponent }    from './screens/coach-dashboard.component';
import { CoachBriefComponent }        from './screens/coach-brief.component';
import { CoachMessagesComponent }     from './screens/coach-messages.component';
import { CoachProgramComponent }      from './screens/coach-program.component';
import { CoachStudioComponent }       from './screens/coach-studio.component';
import { WelcomeComponent }           from './screens/welcome.component';
import { ConnectCalendarsComponent }  from './screens/connect-calendars.component';
import { LessonComponent }            from './screens/lesson.component';
import { QuizComponent }              from './screens/quiz.component';
import { PracticeComponent }          from './screens/practice.component';
import { WinsComponent }              from './screens/wins.component';
import { PromiseComponent }           from './screens/promise.component';
import { CoachSetupComponent }        from './screens/coach-setup.component';

export const routes: Routes = [
  { path: 'signin',  component: SignInComponent },
  { path: 'ui-kit',  component: UiKitGalleryComponent },
  { path: 'link',    component: WaLinkComponent },
  // Client onboarding from the coach: a welcome, then connecting calendars.
  { path: 'start',   component: WelcomeComponent, canActivate: [authGuard] },
  // The coach's own web app: home, clients, messages, program, make it yours.
  {
    path: 'coach',
    component: CoachShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '',               component: CoachDashboardComponent, pathMatch: 'full' },
      { path: 'clients/:id',    component: CoachBriefComponent },
      { path: 'messages',       component: CoachMessagesComponent },
      { path: 'program',        component: CoachProgramComponent },
      { path: 'studio',         component: CoachStudioComponent },
    ],
  },
  {
    path: '',
    component: NavShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '',               component: HomeRedirectComponent, pathMatch: 'full' },
      { path: 'year',           redirectTo: 'calendar' },
      { path: 'calendar',       component: CalendarComponent },
      { path: 'calendar/:year', component: CalendarComponent },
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
      // Coaching layer screens the client reaches from inside the app.
      { path: 'connect',        component: ConnectCalendarsComponent },
      { path: 'lesson',         component: LessonComponent },
      { path: 'lesson/:id',     component: LessonComponent },
      { path: 'quiz',           component: QuizComponent },
      { path: 'practice',       component: PracticeComponent },
      { path: 'wins',           component: WinsComponent },
      { path: 'promise',        component: PromiseComponent },
      { path: 'coach-setup',    component: CoachSetupComponent },
      { path: 'onboard',        component: OnboardComponent },
      { path: 'settings',       component: SettingsComponent },
      { path: '**',             redirectTo: 'calendar' },
    ],
  },
];

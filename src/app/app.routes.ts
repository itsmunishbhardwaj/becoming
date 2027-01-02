import { Routes } from '@angular/router';
import { authGuard } from './core/auth.guard';
import { coachLayerGuard } from './core/coach-layer.guard';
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

export const routes: Routes = [
  { path: 'signin',  component: SignInComponent },
  { path: 'ui-kit',  component: UiKitGalleryComponent },
  { path: 'link',    component: WaLinkComponent },
  // An invitation link is opened by someone who has no account yet, so this page
  // is public: it shows who is inviting them before anything is asked for.
  {
    path: 'join/:token',
    loadComponent: () => import('./screens/coach-invite.component').then((m) => m.CoachInviteComponent),
  },
  // Client onboarding from the coach: a welcome, then connecting calendars.
  {
    path: 'start',
    canActivate: [authGuard],
    loadComponent: () => import('./screens/welcome.component').then((m) => m.WelcomeComponent),
  },
  // The coach's own web app: home, clients, messages, program, make it yours.
  {
    path: 'coach',
    canActivate: [authGuard],
    loadComponent: () => import('./shell/coach-shell.component').then((m) => m.CoachShellComponent),
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () => import('./screens/coach-dashboard.component').then((m) => m.CoachDashboardComponent),
      },
      {
        path: 'clients/:id',
        loadComponent: () => import('./screens/coach-brief.component').then((m) => m.CoachBriefComponent),
      },
      {
        path: 'messages',
        loadComponent: () => import('./screens/coach-messages.component').then((m) => m.CoachMessagesComponent),
      },
      {
        path: 'program',
        loadComponent: () => import('./screens/coach-content.component').then((m) => m.CoachContentComponent),
      },
      {
        path: 'studio',
        loadComponent: () => import('./screens/coach-studio.component').then((m) => m.CoachStudioComponent),
      },
      {
        path: 'setup',
        loadComponent: () =>
          import('./screens/coach-setup-studio.component').then((m) => m.CoachSetupStudioComponent),
      },
      {
        path: 'voice',
        loadComponent: () => import('./screens/coach-voice.component').then((m) => m.CoachVoiceComponent),
      },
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
      // The client's own screens from the Becoming for Coaches PRD: Today is the
      // home, Learn is the content hub, Messages is the coach's inbox on the
      // client's side, and the rest hang off them.
      {
        path: 'today',
        loadComponent: () => import('./screens/today-page.component').then((m) => m.TodayPageComponent),
      },
      // The coaching layer: a coach's client, or the demo. A real account with
      // no coach is sent back to its own Today rather than shown the sample.
      {
        path: 'learn',
        canActivate: [coachLayerGuard],
        loadComponent: () => import('./screens/learn.component').then((m) => m.LearnComponent),
      },
      {
        path: 'messages',
        canActivate: [coachLayerGuard],
        loadComponent: () => import('./screens/inbox.component').then((m) => m.InboxComponent),
      },
      {
        path: 'profile',
        canActivate: [coachLayerGuard],
        loadComponent: () => import('./screens/profile.component').then((m) => m.ProfileComponent),
      },
      {
        path: 'coach-profile',
        canActivate: [coachLayerGuard],
        loadComponent: () => import('./screens/coach-profile.component').then((m) => m.CoachProfileComponent),
      },
      {
        path: 'homework',
        canActivate: [coachLayerGuard],
        loadComponent: () => import('./screens/homework.component').then((m) => m.HomeworkComponent),
      },
      {
        path: 'homework/:id',
        canActivate: [coachLayerGuard],
        loadComponent: () => import('./screens/homework.component').then((m) => m.HomeworkComponent),
      },
      {
        path: 'exam',
        canActivate: [coachLayerGuard],
        loadComponent: () => import('./screens/mock-exam.component').then((m) => m.MockExamComponent),
      },
      // Coaching layer screens the client reaches from inside the app.
      {
        path: 'connect',
        canActivate: [coachLayerGuard],
        loadComponent: () => import('./screens/connect-calendars.component').then((m) => m.ConnectCalendarsComponent),
      },
      {
        path: 'lesson',
        canActivate: [coachLayerGuard],
        loadComponent: () => import('./screens/lesson.component').then((m) => m.LessonComponent),
      },
      {
        path: 'lesson/:id',
        canActivate: [coachLayerGuard],
        loadComponent: () => import('./screens/lesson.component').then((m) => m.LessonComponent),
      },
      {
        path: 'quiz/:id',
        canActivate: [coachLayerGuard],
        loadComponent: () => import('./screens/quiz.component').then((m) => m.QuizComponent),
      },
      {
        path: 'quiz',
        canActivate: [coachLayerGuard],
        loadComponent: () => import('./screens/quiz.component').then((m) => m.QuizComponent),
      },
      {
        path: 'practice',
        canActivate: [coachLayerGuard],
        loadComponent: () => import('./screens/practice.component').then((m) => m.PracticeComponent),
      },
      {
        path: 'wins',
        canActivate: [coachLayerGuard],
        loadComponent: () => import('./screens/wins.component').then((m) => m.WinsComponent),
      },
      {
        path: 'promise',
        canActivate: [coachLayerGuard],
        loadComponent: () => import('./screens/promise.component').then((m) => m.PromiseComponent),
      },
      {
        path: 'coach-setup',
        loadComponent: () => import('./screens/coach-setup.component').then((m) => m.CoachSetupComponent),
      },
      // The page a coach's invite link opens: their details arrive inside the link.
      {
        path: 'coach-invite',
        loadComponent: () => import('./screens/coach-invite.component').then((m) => m.CoachInviteComponent),
      },
      { path: 'onboard',        component: OnboardComponent },
      { path: 'settings',       component: SettingsComponent },
      { path: '**',             redirectTo: 'calendar' },
    ],
  },
];

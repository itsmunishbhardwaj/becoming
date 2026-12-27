import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CoachService } from '../services/coach.service';
import { CoachAvatarComponent } from './coach-avatar.component';
import { CoachIconComponent } from './coach-icon.component';
import {
  bookingHref,
  coachMetaLine,
  hasContactWay,
  mailtoHref,
  whatsappHref,
  type HumanCoach,
} from '../core/humanCoach';

/**
 * A human coach's card: who they are, what they coach on, when they are free,
 * and the three ways a client reaches them.
 *
 * It reads the coach from the service by default, and draws a passed-in one
 * when a screen is still editing them (the setup form's preview). It draws
 * nothing at all when the coach is Carter, the app's own AI coach, so a client
 * with no human coach never sees an empty shell of one.
 */
@Component({
  selector: 'app-human-coach-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CoachAvatarComponent, CoachIconComponent],
  template: `
    @if (person(); as c) {
      <div class="hc" [class.hc--compact]="compact()">
        <div class="row who">
          <app-coach-avatar [name]="c.name" [size]="compact() ? 40 : 52" [color]="c.color ?? null" />
          <div class="who-text">
            <div class="b name">Coach {{ c.name }}</div>
            @if (meta()) {
              <div class="sm dim meta">{{ meta() }}</div>
            }
          </div>
          @if (compact() && hasWay()) {
            <div class="row quick">
              @if (book(); as link) {
                <a class="mini" [href]="link" target="_blank" rel="noopener noreferrer">Book</a>
              }
              @if (wa(); as link) {
                <a class="mini" [href]="link" target="_blank" rel="noopener noreferrer">Message</a>
              } @else if (mail(); as link) {
                <a class="mini" [href]="link">Email</a>
              }
            </div>
          }
        </div>

        @if (!compact()) {
          @if (c.note) {
            <p class="note">&ldquo;{{ c.note }}&rdquo;</p>
          }

          @if (c.focus?.length) {
            <div class="chips">
              @for (f of (c.focus ?? []); track f) {
                <span class="chip">{{ f }}</span>
              }
            </div>
          }

          @if (c.availability) {
            <div class="row when">
              <app-coach-icon name="cal" [size]="16" />
              <span class="sm">{{ c.availability }}</span>
            </div>
          }

          @if (hasWay()) {
            <div class="row actions">
              @if (book(); as link) {
                <a class="act act--solid" [href]="link" target="_blank" rel="noopener noreferrer">Book a session</a>
              }
              @if (wa(); as link) {
                <a class="act" [href]="link" target="_blank" rel="noopener noreferrer">WhatsApp</a>
              }
              @if (mail(); as link) {
                <a class="act" [href]="link">Email</a>
              }
            </div>
          } @else {
            <p class="sm dim add">No way to reach {{ c.name }} yet. Add their link or number on the coach setup screen.</p>
          }
        }
      </div>
    }
  `,
  styles: [
    `
      :host { display: block; }
      .hc {
        background: var(--paper-card);
        border: 1px solid var(--paper-line);
        border-radius: 18px;
        padding: 16px 18px;
      }
      .hc--compact { padding: 10px 12px; border-radius: 14px; }
      .row { display: flex; align-items: center; gap: 10px; }
      .who { gap: 14px; }
      .who-text { flex: 1; min-width: 0; }
      .name { font-size: 17px; }
      .hc--compact .name { font-size: 15px; }
      .meta { margin-top: 1px; }
      .quick { gap: 6px; }
      .mini {
        font-size: 12.5px;
        padding: 5px 10px;
        border-radius: 999px;
        border: 1px solid var(--coach-brand, #06344F);
        color: var(--coach-brand, #06344F);
        text-decoration: none;
        white-space: nowrap;
      }
      .note {
        font-family: var(--font-serif, Georgia, serif);
        font-style: italic;
        font-size: 15px;
        margin: 12px 0 0;
        color: var(--paper-ink);
      }
      .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
      .chip {
        font-size: 12.5px;
        padding: 4px 10px;
        border-radius: 999px;
        background: var(--coach-brand-soft, #F3F5F7);
        color: var(--paper-ink);
      }
      .when { margin-top: 12px; color: var(--paper-dim); gap: 7px; }
      .actions { gap: 8px; margin-top: 14px; flex-wrap: wrap; }
      .act {
        font-size: 14px;
        padding: 9px 14px;
        border-radius: 999px;
        border: 1px solid var(--paper-line);
        color: var(--paper-ink);
        text-decoration: none;
        background: #fff;
      }
      .act--solid {
        background: var(--coach-brand, #06344F);
        border-color: var(--coach-brand, #06344F);
        color: #FAFAFA;
      }
      .add { margin: 12px 0 0; }
      .sm { font-size: 13px; }
      .dim { color: var(--paper-dim); }
      .b { font-weight: 600; }
    `,
  ],
})
export class HumanCoachCardComponent {
  private readonly service = inject(CoachService);

  /** A coach to draw instead of the stored one, while a screen edits them. */
  readonly preview = input<HumanCoach | null>(null);
  readonly compact = input(false);

  readonly person = computed(() => this.preview() ?? this.service.profile());
  readonly meta = computed(() => coachMetaLine(this.person()));
  readonly hasWay = computed(() => hasContactWay(this.person()));
  readonly book = computed(() => bookingHref(this.person()));
  readonly mail = computed(() => mailtoHref(this.person(), 'A question before our next session'));
  readonly wa = computed(() =>
    whatsappHref(this.person(), `Hi ${this.person()?.name ?? ''}, I have a question before our next session.`),
  );
}

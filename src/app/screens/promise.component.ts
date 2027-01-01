import { ChangeDetectionStrategy, Component, OnInit, inject, signal, computed } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachAvatarComponent } from '../coach/coach-avatar.component';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { PROMISE, SELF } from '../core/coach';
import * as flow from '../core/coachClient';

/**
 * Promise — the contract the coach signs too.
 *
 * With a coach on the account this is the real thing: the contract they sent
 * sits here until the client signs it, and the coach co-signs from their side.
 * Without one it stays the sample on this device, as the rest of the demo does.
 */
@Component({
  selector: 'app-promise',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, FormsModule, CoachAvatarComponent, CoachIconComponent],
  templateUrl: './promise.component.html',
  styleUrl: './promise.component.scss',
})
export class PromiseComponent implements OnInit {
  readonly coach = inject(CoachService);
  readonly data = inject(CoachDataService);
  readonly promise = PROMISE;
  readonly self = SELF;

  /** The contracts on this account (migration 056). */
  readonly contracts = signal<flow.ClientContract[]>([]);
  readonly loading = signal(true);
  readonly signing = signal<string | null>(null);
  readonly signName = signal('');
  readonly message = signal('');
  /** The contract the message belongs to, so it is not printed on the others. */
  readonly lastSigned = signal<string | null>(null);

  /** The client's own name, from their membership rather than the sample. */
  readonly myName = computed(() => {
    const row = this.data.membership();
    return (row?.name || row?.email || 'You').trim();
  });

  /** True when a real coach sent something, so the sample is not drawn. */
  readonly live = computed(() => this.data.isClient() && this.contracts().length > 0);
  readonly hasCoach = computed(() => this.data.isClient());

  async ngOnInit(): Promise<void> {
    // The membership is what says there is a coach; without waiting for it the
    // screen drew the sample for a moment and, on a cold load, kept it.
    await this.data.ensureLoaded();
    if (!this.data.isClient()) {
      this.loading.set(false);
      return;
    }
    try {
      this.contracts.set(await flow.myContracts());
    } finally {
      this.loading.set(false);
    }
  }

  signedOn(iso: string | null): string {
    if (!iso) return '';
    return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  /** Type your name, and the contract is signed on your own row. */
  async sign(contractId: string): Promise<void> {
    const name = this.signName().trim();
    if (!name || this.signing()) return;
    this.signing.set(contractId);
    this.message.set('');
    try {
      const done = await flow.signMyContract(contractId, name);
      if (!done) {
        this.message.set('That signature did not save. Try again.');
        return;
      }
      this.contracts.set(await flow.myContracts());
      this.signName.set('');
      this.lastSigned.set(contractId);
      this.message.set('Signed. Your coach co-signs it next.');
    } finally {
      this.signing.set(null);
    }
  }
}

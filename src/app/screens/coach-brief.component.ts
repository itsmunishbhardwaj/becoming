import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CoachService } from '../services/coach.service';
import { CoachDataService } from '../services/coach-data.service';
import { CoachFlowService } from '../services/coach-flow.service';
import { CoachIconComponent } from '../coach/coach-icon.component';
import { BRIEF, MODULES, PEOPLE, catColor, COACH_CATS } from '../core/coach';
import * as api from '../core/coachApi';
import type { ClientPage, ContractRow, HomeworkEntry } from '../core/coachClient';
import * as flow from '../core/coachClient';

/**
 * Client brief — one page before each session (PRD §3D, §3E admin screen 2).
 *
 * On a coach's program this is their client's real page: the facts and the one
 * written paragraph from the brief endpoint, the days they were active in the
 * last two weeks, lessons finished per module, their scores and weak topics —
 * and their homework, with the thread on it, so a submission can be read and
 * answered without leaving the page. Without a tenant it draws the sample
 * brief, as every screen in this layer does.
 */
@Component({
  selector: 'app-coach-brief',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CoachIconComponent],
  templateUrl: './coach-brief.component.html',
  styleUrl: './coach-brief.component.scss',
})
export class CoachBriefComponent implements OnInit {
  readonly coach = inject(CoachService);
  readonly data = inject(CoachDataService);
  readonly flow = inject(CoachFlowService);
  readonly id = input<string>('');

  readonly sample = BRIEF;
  readonly modules = MODULES;
  readonly brief = signal<api.BriefPayload | null>(null);
  readonly loading = signal(false);
  /** True once the read for this client has finished, whatever it returned. */
  readonly tried = signal(false);

  /** The homework side of the page, from coach_client_page and its threads. */
  readonly page = signal<ClientPage | null>(null);
  readonly openHomework = signal<string | null>(null);
  readonly thread = signal<HomeworkEntry[]>([]);
  readonly reply = signal('');
  readonly saving = signal(false);

  /**
   * The client's commitments and whether this coach has co-signed them
   * (PRD 5, Contracts: coach co-signature). Read for one client only.
   */
  readonly contracts = signal<ContractRow[]>([]);
  readonly signing = signal<string | null>(null);

  /** The next session with this client, and what it is about (migration 053). */
  readonly nextSession = signal<flow.SessionRow | null>(null);
  readonly sessionAt = signal('');
  readonly sessionNotes = signal('');
  readonly sessionNote = signal<string | null>(null);

  /** "Fri 2 Jan, 3:00 PM" for a session time. */
  whenLabel(iso: string): string {
    const at = new Date(iso);
    if (Number.isNaN(at.getTime())) return '';
    return at.toLocaleString(undefined, {
      weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
    });
  }

  async loadSession(): Promise<void> {
    const coachId = this.data.activeTenant()?.id ?? null;
    const clientId = this.id();
    if (!coachId || !clientId) return;
    const s = await flow.nextSessionFor(coachId, clientId);
    this.nextSession.set(s);
    if (s) {
      this.sessionAt.set(s.starts_at.slice(0, 16));
      // Only fill the box from the read. Writing the empty string back used to
      // wipe what the coach had just typed and saved.
      if (s.notes) this.sessionNotes.set(s.notes);
    }
  }

  async saveSession(): Promise<void> {
    const clientId = this.id();
    const at = this.sessionAt();
    if (!clientId || !at) {
      this.sessionNote.set('Pick a date and time first.');
      return;
    }
    const when = new Date(at);
    if (Number.isNaN(when.getTime())) {
      this.sessionNote.set('That date did not read back as a date.');
      return;
    }
    const row = await flow.saveSession({
      clientId,
      startsAt: when.toISOString(),
      notes: this.sessionNotes(),
    });
    this.sessionNote.set(row ? 'Saved. It is on their Today screen.' : 'That did not save.');
    if (row) await this.loadSession();
  }

  /** How many of this client's contracts are fully signed. */
  readonly signedCount = computed(() => this.contracts().filter((k) => !!k.coach_signed_at).length);

  async loadContracts(): Promise<void> {
    const coachId = this.data.activeTenant()?.id ?? null;
    const clientId = this.id();
    if (!coachId || !clientId) return;
    this.contracts.set(await flow.clientContracts(coachId, clientId));
  }

  // ── Writing and sending a contract (migration 056) ───────────────────────
  readonly contractForm = signal(false);
  readonly contractTitle = signal('');
  readonly contractBody = signal('');
  readonly contractMsg = signal('');
  readonly contractBusy = signal(false);

  /** Open the form, prefilled with the coach's own template if they have one. */
  async openContractForm(): Promise<void> {
    this.contractMsg.set('');
    this.contractForm.set(true);
    if (this.contractBody().trim()) return;
    const t = await flow.contractTemplate();
    if (t) {
      this.contractTitle.set(t.title || '');
      this.contractBody.set(t.body || '');
    }
  }

  async saveTemplate(): Promise<void> {
    const body = this.contractBody().trim();
    if (!body || this.contractBusy()) return;
    this.contractBusy.set(true);
    try {
      const saved = await flow.saveContractTemplate(this.contractTitle().trim(), body);
      this.contractMsg.set(saved ? 'Saved as your template.' : 'That template did not save.');
    } finally {
      this.contractBusy.set(false);
    }
  }

  /** Send it to this client: it lands on their promise screen to sign. */
  async sendTheContract(): Promise<void> {
    const clientId = this.id();
    const body = this.contractBody().trim();
    if (!clientId || !body || this.contractBusy()) return;
    this.contractBusy.set(true);
    try {
      const sent = await flow.sendContract(clientId, this.contractTitle().trim(), body);
      if (!sent) {
        this.contractMsg.set('That did not send.');
        return;
      }
      this.contractMsg.set('Sent. It is on their promise screen, waiting for their signature.');
      this.contractForm.set(false);
      await this.loadContracts();
    } finally {
      this.contractBusy.set(false);
    }
  }

  async coSign(contractId: string): Promise<void> {
    this.signing.set(contractId);
    try {
      const ok = await flow.signContract(contractId);
      if (ok) await this.loadContracts();
    } finally {
      this.signing.set(null);
    }
  }

  async ngOnInit(): Promise<void> {
    // The id arrives with the route, so the read happens here and once: the
    // constructor used to fire a second copy of the same ten-second request.
    await this.flow.ensureLoaded();
    await this.load();
    await this.loadContracts();
    await this.loadSession();
  }

  /** A real client is one the signed-in coach actually has. */
  readonly client = computed(() => this.data.clients().find((c) => c.client_id === this.id()) ?? null);

  /**
   * The sample brief belongs to the preview only.
   *
   * With a client id on the route the page shows that client or it shows
   * nothing: it never draws Maya's name over a real client's id. The read takes
   * a few seconds, so before it lands the page says it is reading, and if it
   * fails it says so instead of falling back to the sample.
   */
  readonly preview = computed(() => !this.id());
  readonly live = computed(() => this.data.isCoach() && !!this.client() && !!this.brief());
  readonly failed = computed(() => !!this.id() && this.tried() && !this.brief());

  async load(): Promise<void> {
    const id = this.id();
    if (!id) return;
    if (!this.data.isCoach()) {
      this.tried.set(true);
      return;
    }
    const client = this.data.clients().find((c) => c.client_id === id);
    if (!client?.client_id) {
      this.tried.set(true);
      return;
    }
    this.loading.set(true);
    try {
      this.brief.set(await api.loadBrief(id));
      this.page.set(await this.flow.clientPage(id));
    } finally {
      this.loading.set(false);
      this.tried.set(true);
    }
  }

  /** Try the read again after it failed. */
  async retry(): Promise<void> {
    this.tried.set(false);
    await this.load();
    await this.loadContracts();
    await this.loadSession();
  }

  readonly person = computed(() => PEOPLE.find((p) => p.id === this.id()) ?? PEOPLE[2]);

  readonly name = computed(
    () =>
      this.brief()?.facts.client.name ||
      this.client()?.name ||
      this.client()?.email ||
      (this.preview() ? this.person().name : 'This client'),
  );
  readonly initials = computed(() => this.name().charAt(0).toUpperCase());
  readonly color = computed(() => catColor(COACH_CATS[this.person().catIndex % COACH_CATS.length]));

  readonly when = computed(() => this.brief()?.facts.client.goal || (this.preview() ? this.sample.when : ''));
  readonly week = computed(() => {
    const facts = this.brief()?.facts;
    if (!facts) return this.preview() ? this.sample.week : '';
    const days = facts.client.days_in_program;
    return days === null ? '' : `Day ${days} of the program`;
  });
  readonly role = computed(() => this.brief()?.facts.client.status || (this.preview() ? this.sample.role : ''));
  /** The line under the name: the week they are in, and their status. */
  readonly subtitle = computed(() => [this.week(), this.role()].filter((s) => !!s).join(', '));

  /** The facts as the page's rows: the real lines, the sample ones, or none. */
  readonly rows = computed(() => (this.brief() ? this.brief()!.facts.lines : this.preview() ? this.sample.rows : []));

  readonly question = computed(() => this.brief()?.facts.question || (this.preview() ? this.sample.question : ''));
  readonly summary = computed(() => this.brief()?.summary ?? '');
  readonly atRisk = computed(() => this.brief()?.facts.activity.at_risk ?? false);

  /** The one line the at-risk flag leans on. */
  readonly quietLine = computed(() => {
    const facts = this.brief()?.facts;
    if (!facts) return '';
    const quiet = facts.activity.quiet_days;
    return quiet === null ? 'no activity yet.' : quiet === 0 ? 'they were here today.' : `no activity for ${quiet} day${quiet === 1 ? '' : 's'}.`;
  });

  /** Two weeks of activity, oldest first: 1 = a day they showed up. */
  readonly checkins = computed(() => {
    const facts = this.brief()?.facts;
    if (!facts) return this.preview() ? this.sample.checkins : [];
    const days = new Set(facts.activity.days);
    const out: number[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
      out.push(days.has(d) ? 1 : 0);
    }
    return out;
  });

  readonly programModules = computed(() =>
    this.brief()
      ? this.brief()!.facts.modules.map((m) => ({ name: m.title, percent: m.percent }))
      : this.preview()
        ? this.modules.map((m) => ({ name: m.name, percent: m.percent }))
        : [],
  );

  readonly privacy = computed(() => {
    if (this.brief()) return `${this.name()} chooses what you see. Their journal stays private unless they share it.`;
    return this.preview() ? this.sample.privacy : '';
  });

  readonly moduleColor = (index: number) => catColor(COACH_CATS[index % COACH_CATS.length]);

  /** Ask the model for a fresh paragraph when the coach wants one. */
  async regenerate(): Promise<void> {
    const client = this.client();
    if (!client?.client_id) return;
    this.loading.set(true);
    try {
      const payload = await api.regenerateBrief(client.client_id);
      this.brief.set(payload);
    } finally {
      this.loading.set(false);
    }
  }

  // ── Homework, with the thread on it ──────────────────────────────────────

  readonly homework = computed(() => this.page()?.homework ?? []);

  // ── Setting homework ─────────────────────────────────────────────────────
  readonly hwTitle = signal('');
  readonly hwBrief = signal('');
  readonly hwModule = signal('');
  readonly hwDue = signal('');
  readonly hwSaved = signal(false);
  readonly hwBusy = signal(false);

  /** The modules the coach can tie a piece of homework to. */
  readonly moduleOptions = computed(() => this.data.modules());

  onTitle(value: string): void {
    this.hwTitle.set(value);
    this.hwSaved.set(false);
  }

  onBrief(value: string): void {
    this.hwBrief.set(value);
  }

  onModule(value: string): void {
    this.hwModule.set(value);
  }

  onDue(value: string): void {
    this.hwDue.set(value);
  }

  /** Write a piece of homework: it lands on this client's Homework screen. */
  async setHomework(): Promise<void> {
    const title = this.hwTitle().trim();
    const clientId = this.id();
    if (!title || !clientId || this.hwBusy()) return;
    this.hwBusy.set(true);
    try {
      const due = this.hwDue().trim();
      const ok = await this.flow.setHomework({
        title,
        brief: this.hwBrief().trim(),
        kind: 'any',
        moduleId: this.hwModule() || null,
        dueAt: due ? new Date(`${due}T09:00:00`).toISOString() : null,
      });
      if (ok) {
        this.hwSaved.set(true);
        this.hwTitle.set('');
        this.hwBrief.set('');
        this.hwDue.set('');
        // Read the client's page back at once. `load()` also asks for the
        // written brief, which takes several seconds, and waiting behind it
        // meant the homework you had just set was not in the list yet.
        this.page.set(await this.flow.clientPage(clientId));
      }
    } finally {
      this.hwBusy.set(false);
    }
  }
  readonly waiting = computed(() => this.homework().filter((h) => h.last_role === 'submission').length);

  async open(homeworkId: string): Promise<void> {
    const clientId = this.id();
    if (!clientId) return;
    if (this.openHomework() === homeworkId) {
      this.openHomework.set(null);
      this.thread.set([]);
      return;
    }
    this.openHomework.set(homeworkId);
    this.reply.set('');
    this.thread.set(await this.flow.loadHomeworkThread(homeworkId, clientId));
  }

  onReply(value: string): void {
    this.reply.set(value);
  }

  async send(): Promise<void> {
    const homeworkId = this.openHomework();
    const clientId = this.id();
    const body = this.reply().trim();
    if (!homeworkId || !clientId || !body || this.saving()) return;
    this.saving.set(true);
    try {
      const ok = await this.flow.feedback(homeworkId, clientId, body);
      if (ok) {
        this.reply.set('');
        this.thread.set(await this.flow.loadHomeworkThread(homeworkId, clientId));
        this.page.set(await this.flow.clientPage(clientId));
      }
    } finally {
      this.saving.set(false);
    }
  }

  isMine(entry: HomeworkEntry): boolean {
    return entry.role === 'feedback';
  }

  /** A timestamp for a homework turn. */
  whenText(iso: string | null): string {
    return this.flow.when(iso);
  }
}

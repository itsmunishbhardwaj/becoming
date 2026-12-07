import { Injectable, signal } from '@angular/core';
import type { Goal, Log, LogEvent, JournalEntry, Task, Contract, DidEntry } from '../core/types';
import {
  listGoals, getGoal, saveGoal, deleteGoal,
  readLog, readLogsInRange, appendLog, deleteLogEvent, saveNote,
  listJournal, saveJournal, deleteJournal,
  listIdentityDocs, saveIdentityDoc,
  listEvidence, logEvidence,
  listTasks, addTask, setTaskDone, reorderTasks, carryTask, listTaskLog,
  listContracts, saveContract, retireContract,
  readDidEntries, addDidEntry, deleteDidEntry,
} from '../core/store';
import {
  DEMO_MODE, DEMO_GOALS,
  demoReadLog, demoReadLogsInRange, demoAppendLog, demoDeleteLogEvent, demoSaveNote,
  demoListJournal, demoReadDidEntries, demoAddDidEntry, demoDeleteDidEntry,
} from '../cal/demo';

@Injectable({ providedIn: 'root' })
export class StoreService {
  readonly goals = signal<Goal[]>([]);
  readonly goalsLoaded = signal(false);

  async loadGoals(): Promise<void> {
    if (DEMO_MODE) {
      this.goals.set(DEMO_GOALS);
      this.goalsLoaded.set(true);
      return;
    }
    const list = await listGoals();
    this.goals.set(list);
    this.goalsLoaded.set(true);
  }

  async saveGoal(goal: Goal): Promise<void> {
    await saveGoal(goal);
    this.goals.update((gs) => {
      const idx = gs.findIndex((g) => g.id === goal.id);
      return idx >= 0 ? gs.map((g) => (g.id === goal.id ? goal : g)) : [...gs, goal];
    });
  }

  async deleteGoal(id: string): Promise<void> {
    await deleteGoal(id);
    this.goals.update((gs) => gs.filter((g) => g.id !== id));
  }

  getGoal = getGoal;

  readLog(date: string): Promise<Log | null> {
    return DEMO_MODE ? Promise.resolve(demoReadLog(date)) : readLog(date);
  }

  readLogsInRange(range: { from: string; to: string }): Promise<Log[]> {
    return DEMO_MODE
      ? Promise.resolve(demoReadLogsInRange(range.from, range.to))
      : readLogsInRange(range);
  }

  async appendLog(date: string, event: LogEvent): Promise<void> {
    if (DEMO_MODE) { demoAppendLog(date, event); return; }
    await appendLog(date, event);
  }

  async deleteLogEvent(date: string, event: LogEvent): Promise<void> {
    if (DEMO_MODE) { demoDeleteLogEvent(date, event); return; }
    await deleteLogEvent(date, event);
  }

  async saveNote(date: string, goalId: string, value: string): Promise<void> {
    if (DEMO_MODE) { demoSaveNote(date, goalId, value); return; }
    await saveNote(date, goalId, value);
  }
  listJournal(range: { from?: string; to?: string; goalId?: string; prompt?: string } = {}): Promise<import('../core/types').JournalEntry[]> {
    return DEMO_MODE ? Promise.resolve(demoListJournal(range.from, range.to)) : listJournal(range);
  }
  saveJournal = saveJournal;
  listIdentityDocs(): Promise<import('../core/store').IdentityDoc[]> {
    if (DEMO_MODE) {
      const now = new Date().toISOString();
      return Promise.resolve([
        { kind: 'anti_vision', body: 'Same job, same loop, three years older. Evenings gone to the phone, the project still "next month", the gym a membership I pay for but never visit.', updatedAt: now },
        { kind: 'vision_3y', body: 'Work for myself on something people pay for. Strong enough to play with my kids without getting winded. Dinner with the family most nights, phone in a drawer.', updatedAt: now },
      ]);
    }
    return listIdentityDocs();
  }
  saveIdentityDoc(kind: import('../core/store').IdentityKind, body: string): Promise<void> {
    return DEMO_MODE ? Promise.resolve() : saveIdentityDoc(kind, body);
  }
  deleteJournal = deleteJournal;
  listEvidence(limit = 10): Promise<import('../core/store').EvidenceItem[]> {
    if (DEMO_MODE) {
      const now = new Date().toISOString();
      return Promise.resolve([
        { id: 'e1', kind: 'proof', body: 'Two hours of deep work before checking the phone.', createdAt: now },
        { id: 'e2', kind: 'proof', body: 'Gym at 7am, third day in a row.', createdAt: now },
        { id: 'e3', kind: 'violation', body: 'Released planned block: Ship landing page draft', createdAt: now },
      ]);
    }
    return listEvidence(limit);
  }
  logEvidence(kind: 'proof' | 'violation', body: string): Promise<void> {
    return DEMO_MODE ? Promise.resolve() : logEvidence(kind, body);
  }
  readDidEntries(date: string): Promise<DidEntry[]> {
    return DEMO_MODE ? Promise.resolve(demoReadDidEntries(date)) : readDidEntries(date);
  }

  async addDidEntry(entry: Parameters<typeof addDidEntry>[0]): Promise<DidEntry> {
    if (DEMO_MODE) return demoAddDidEntry(entry);
    return addDidEntry(entry);
  }

  async deleteDidEntry(id: string): Promise<void> {
    if (DEMO_MODE) { demoDeleteDidEntry(id); return; }
    await deleteDidEntry(id);
  }

  listTasks = listTasks;
  addTask = addTask;
  setTaskDone = setTaskDone;
  reorderTasks = reorderTasks;
  carryTask = carryTask;
  listTaskLog = listTaskLog;
  listContracts = listContracts;
  saveContract = saveContract;
  retireContract = retireContract;
}

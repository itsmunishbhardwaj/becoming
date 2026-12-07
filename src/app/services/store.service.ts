import { Injectable, signal } from '@angular/core';
import type { Goal, Log, LogEvent, JournalEntry, Task, Contract } from '../core/types';
import {
  listGoals, getGoal, saveGoal, deleteGoal,
  readLog, readLogsInRange, appendLog, deleteLogEvent, saveNote,
  listJournal, saveJournal, deleteJournal,
  listIdentityDocs, saveIdentityDoc,
  listTasks, addTask, setTaskDone, reorderTasks, carryTask, listTaskLog,
  listContracts, saveContract, retireContract,
} from '../core/store';
import {
  DEMO_MODE, DEMO_GOALS,
  demoReadLog, demoReadLogsInRange, demoAppendLog, demoDeleteLogEvent, demoSaveNote,
  demoListJournal,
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
    return DEMO_MODE ? Promise.resolve([]) : listIdentityDocs();
  }
  saveIdentityDoc(kind: import('../core/store').IdentityKind, body: string): Promise<void> {
    return DEMO_MODE ? Promise.resolve() : saveIdentityDoc(kind, body);
  }
  deleteJournal = deleteJournal;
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

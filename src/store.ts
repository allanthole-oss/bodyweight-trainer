// Local-first persistence: everything lives in this browser's localStorage, plus JSON export/import.
// No server, no account. The export file is the backup.

import { initialState } from './engine/state';
import type { EngineState, Level, Schedule, SessionLog, SessionPlan, Side, Weekday } from './engine/types';

export const STORAGE_KEY = 'bwt.data.v1';

export interface HistoryEntry {
  log: SessionLog;
  plan: SessionPlan;
  changes: string[];
}

export interface InProgress {
  plan: SessionPlan;
  log: SessionLog;
  stepIdx: number;
  startedAt: number;
}

export interface AppData {
  version: 1;
  createdAt: string;
  injuredSide: Side;
  schedules: Schedule[]; // history; last one is current
  engine: EngineState;
  history: HistoryEntry[];
  inProgress: InProgress | null;
  rehabSnacks: string[]; // dates of standalone shoulder-rehab sessions
}

export interface SetupAnswers {
  days: Weekday[];
  /** Recovering collarbone/shoulder injury, and which side; null = none. */
  injury: Side | null;
  /** Strict push-ups possible before the injury (sets the remembered best). */
  pushupsBefore: number | null;
  doorAnchor: boolean;
}

/** Map pre-injury max push-ups to a remembered working level on the push ladder. */
export function pushBestFrom(maxPushups: number | null): Level | null {
  if (maxPushups === null || maxPushups < 10) return null;
  if (maxPushups >= 25) return { rung: 5, target: 12 }; // parallette push-up, floor depth, 3×12
  if (maxPushups >= 15) return { rung: 4, target: 10 }; // floor push-up 3×10
  return { rung: 4, target: 6 };
}

export function newData(today: string, a: SetupAnswers): AppData {
  return {
    version: 1,
    createdAt: today,
    injuredSide: a.injury ?? 'L',
    schedules: [{ days: a.days, effectiveFrom: today }],
    engine: initialState(today, { injuredSide: a.injury ?? 'L', shoulderActive: a.injury !== null, pushBest: pushBestFrom(a.pushupsBefore), doorAnchor: a.doorAnchor }),
    history: [],
    inProgress: null,
    rehabSnacks: [],
  };
}

export function load(): AppData | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as AppData;
    return migrate(d);
  } catch {
    return null;
  }
}

export function save(d: AppData): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(d));
    return true;
  } catch {
    return false;
  }
}

/** Fill fields added after a data file was created. */
export function migrate(d: AppData): AppData {
  const e = d.engine as EngineState & Partial<Pick<EngineState, 'deloadCooldown' | 'deloadCount' | 'lastDeloadEndedRecently' | 'equipment' | 'swaps'>>;
  e.deloadCooldown ??= 0;
  e.deloadCount ??= 0;
  e.lastDeloadEndedRecently ??= false;
  e.equipment ??= { doorAnchor: false };
  e.swaps ??= {};
  e.conditioning.formatIdx ??= 0;
  e.conditioning.benchmarks ??= [];
  d.rehabSnacks ??= [];
  return d;
}

export function currentSchedule(d: AppData): Schedule {
  return d.schedules[d.schedules.length - 1];
}

export function exportFile(d: AppData): void {
  const blob = new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `bodyweight-trainer-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseImport(text: string): AppData {
  const d = JSON.parse(text) as AppData;
  if (d.version !== 1 || !d.engine || !Array.isArray(d.history)) throw new Error('Not a Bodyweight Trainer backup file.');
  return migrate(d);
}

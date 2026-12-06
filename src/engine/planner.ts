// Weekly volume planner. Pure and independent of progression state: it only decides
// which session kind falls on which chosen day and how many sets each pattern gets.
// Changing the schedule therefore cannot touch progression (reps per set, rung, tier).

import type { Pattern, Weekday } from './types';
import { MAIN_PATTERNS, WEEKDAYS } from './types';

export const BUDGET: Record<Pattern, number> = { push: 8, pull: 9, squat: 8, hinge: 7, core: 5, power: 4 };
export const MIN_SETS = 2;
export const MAX_SETS = 4;
export const SESSION_CAP_MIN = 45;
export const EXPRESS_CAP_MIN = 15;

/** Minutes per hard set, including (shared) rest. */
export const SET_COST: Record<Pattern, number> = { push: 1.4, pull: 1.4, squat: 1.8, hinge: 1.8, core: 1.2, power: 1.0 };
/** Warm-up (4) + shoulder rehab block (5). */
export const STRENGTH_FIXED_MIN = 9;
export const MOBILITY_MIN = 10;

/** Trim order when a session would exceed the cap: lowest priority first. */
export const TRIM_ORDER: Pattern[] = ['core', 'power', 'hinge', 'push', 'pull', 'squat'];

export type StrengthType = 'FULL' | 'UPPER' | 'LOWER';
export type DayKind = StrengthType | 'CONDITIONING' | 'MOBILITY';

export const TYPE_PATTERNS: Record<StrengthType, Pattern[]> = {
  FULL: ['push', 'pull', 'squat', 'hinge', 'core', 'power'],
  UPPER: ['push', 'pull', 'core'],
  LOWER: ['squat', 'hinge', 'power', 'core'],
};

export interface DayPlan {
  day: Weekday;
  kind: DayKind;
  alloc: Record<Pattern, number>;
  finisherMin: number;
  estimatedMin: number;
}

export interface WeekPlan {
  days: DayPlan[]; // in Mon..Sun order
  totals: Record<Pattern, number>;
  volumeShare: number; // main patterns delivered / budgeted
  violations: number; // same pattern on strength days < 48 h apart
}

const zero = (): Record<Pattern, number> => ({ push: 0, pull: 0, squat: 0, hinge: 0, core: 0, power: 0 });

export function strengthMinutes(alloc: Record<Pattern, number>, finisherMin = 0): number {
  let m = STRENGTH_FIXED_MIN + finisherMin;
  for (const p of Object.keys(alloc) as Pattern[]) m += alloc[p] * SET_COST[p];
  return m;
}

export function conditioningMinutes(blocks: number, blockSec: number, restSec: number, finisher = false): number {
  const work = (blocks * blockSec + Math.max(0, blocks - 1) * restSec) / 60;
  return finisher ? work + 1 : 5 + 2 + work + 2; // warm-up, rehab essentials, main, walk-down
}

const dayIdx = (d: Weekday) => WEEKDAYS.indexOf(d);
function cyclicGap(a: Weekday, b: Weekday): number {
  const d = Math.abs(dayIdx(a) - dayIdx(b));
  return Math.min(d, 7 - d);
}

function allocate(strengthDays: Weekday[], types: StrengthType[]): Record<Pattern, number>[] {
  const allocs = strengthDays.map(() => zero());
  for (const p of Object.keys(BUDGET) as Pattern[]) {
    const idxs = types.map((t, i) => (TYPE_PATTERNS[t].includes(p) ? i : -1)).filter((i) => i >= 0);
    const nActive = Math.min(idxs.length, Math.floor(BUDGET[p] / MIN_SETS));
    if (nActive === 0) continue;
    const base = Math.floor(BUDGET[p] / nActive);
    const rem = BUDGET[p] % nActive;
    idxs.slice(0, nActive).forEach((di, k) => {
      allocs[di][p] = Math.min(MAX_SETS, base + (k < rem ? 1 : 0));
    });
  }
  return allocs;
}

function trimToCap(alloc: Record<Pattern, number>, finisherMin: number): void {
  let guard = 0;
  while (strengthMinutes(alloc, finisherMin) > SESSION_CAP_MIN && guard++ < 100) {
    const p = TRIM_ORDER.find((q) => alloc[q] > 0);
    if (!p) break;
    alloc[p] = alloc[p] > MIN_SETS ? alloc[p] - 1 : 0;
  }
}

interface Candidate {
  plan: WeekPlan;
  score: number[];
}

function* combos<T>(arr: T[], k: number, start = 0, acc: T[] = []): Generator<T[]> {
  if (acc.length === k) {
    yield acc.slice();
    return;
  }
  for (let i = start; i < arr.length; i++) {
    acc.push(arr[i]);
    yield* combos(arr, k, i + 1, acc);
    acc.pop();
  }
}

function* typeAssignments(n: number): Generator<StrengthType[]> {
  const opts: StrengthType[] = ['FULL', 'UPPER', 'LOWER'];
  const total = 3 ** n;
  for (let x = 0; x < total; x++) {
    const out: StrengthType[] = [];
    let y = x;
    for (let i = 0; i < n; i++) {
      out.push(opts[y % 3]);
      y = Math.floor(y / 3);
    }
    yield out;
  }
}

function evaluate(training: Weekday[], cond: Weekday | null, mobility: Weekday[], strength: Weekday[], types: StrengthType[], finisherMin: number): Candidate {
  const allocs = allocate(strength, types);
  const finisherIdx = finisherMin > 0 ? strength.length - 1 : -1;
  allocs.forEach((a, i) => trimToCap(a, i === finisherIdx ? finisherMin : 0));

  const totals = zero();
  allocs.forEach((a) => (Object.keys(a) as Pattern[]).forEach((p) => (totals[p] += a[p])));
  const budgetMain = MAIN_PATTERNS.reduce((s, p) => s + BUDGET[p], 0);
  const share = MAIN_PATTERNS.reduce((s, p) => s + Math.min(totals[p], BUDGET[p]), 0) / budgetMain;

  // 48 h rule: same pattern (core exempt) on strength days one day apart.
  let violations = 0;
  for (const p of ['push', 'pull', 'squat', 'hinge', 'power'] as Pattern[]) {
    const ds = strength.filter((_, i) => allocs[i][p] > 0);
    for (let i = 0; i < ds.length; i++) for (let j = i + 1; j < ds.length; j++) if (cyclicGap(ds[i], ds[j]) < 2) violations++;
  }

  // Conditioning the day before a leg-heavy strength day.
  let condPenalty = 0;
  if (cond) {
    const next = WEEKDAYS[(dayIdx(cond) + 1) % 7];
    const si = strength.indexOf(next);
    if (si >= 0 && (allocs[si].squat > 0 || allocs[si].hinge > 0)) condPenalty = 1;
  }

  const days: DayPlan[] = [];
  strength.forEach((d, i) =>
    days.push({ day: d, kind: types[i], alloc: allocs[i], finisherMin: i === finisherIdx ? finisherMin : 0, estimatedMin: strengthMinutes(allocs[i], i === finisherIdx ? finisherMin : 0) }),
  );
  if (cond) days.push({ day: cond, kind: 'CONDITIONING', alloc: zero(), finisherMin: 0, estimatedMin: conditioningMinutes(4, 120, 75) });
  mobility.forEach((d) => days.push({ day: d, kind: 'MOBILITY', alloc: zero(), finisherMin: 0, estimatedMin: MOBILITY_MIN }));
  days.sort((a, b) => dayIdx(a.day) - dayIdx(b.day));

  const maxMin = Math.max(...days.map((d) => d.estimatedMin));
  let minGap = 7;
  for (let i = 0; i < strength.length; i++) for (let j = i + 1; j < strength.length; j++) minGap = Math.min(minGap, cyclicGap(strength[i], strength[j]));
  const fullCount = types.filter((t) => t === 'FULL').length;
  void training;

  return {
    plan: { days, totals, volumeShare: share, violations },
    // Lexicographic, higher is better.
    // Volume ≥ 95% counts as "full" so that shorter, more focused sessions win on high-frequency weeks.
    score: [-violations, Math.round(Math.min(share, 0.95) * 100), -condPenalty, -Math.round(maxMin), minGap, strength.length <= 3 ? fullCount : -fullCount],
  };
}

function better(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

export function planWeek(chosen: Weekday[]): WeekPlan {
  const days = WEEKDAYS.filter((d) => chosen.includes(d));
  if (days.length === 0) return { days: [], totals: zero(), volumeShare: 0, violations: 0 };

  let best: Candidate | null = null;
  const trainingSets = days.length > 5 ? [...combos(days, 5)] : [days];
  for (const training of trainingSets) {
    const mobility = days.filter((d) => !training.includes(d));
    const condOptions: (Weekday | null)[] = training.length >= 3 ? training : [null];
    for (const cond of condOptions) {
      const strength = training.filter((d) => d !== cond);
      const finisherMin = training.length === 1 ? 8 : training.length === 2 ? 10 : 0;
      for (const types of typeAssignments(strength.length)) {
        const c = evaluate(training, cond, mobility, strength, types, finisherMin);
        if (!best || better(c.score, best.score)) best = c;
      }
    }
  }
  return best!.plan;
}

/** Express (running-late) session estimate: 2 warm-up + 2 rehab + 3 rounds of a tri-set. */
export function expressMinutes(rehab: boolean, legUnilateral: boolean): number {
  const perRound = 0.75 /* push */ + 0.75 /* pull */ + (legUnilateral ? 1.25 : 0.75) + 0.75; /* 45 s round rest */
  return 2 + (rehab ? 2 : 0) + 3 * perRound;
}

export function expressConditioningMinutes(): number {
  return 2 + (3 * 120 + 2 * 60) / 60 + 2;
}

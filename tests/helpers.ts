import { applySession } from '../src/engine/apply';
import type { DayPlan } from '../src/engine/planner';
import { buildSession } from '../src/engine/session';
import { initialState } from '../src/engine/state';
import type { EngineState, ExerciseLog, ExercisePrescription, PainBin, Pattern, SessionLog, SessionPlan, SlotId } from '../src/engine/types';

export const ALLOC_FULL: Record<Pattern, number> = { push: 3, pull: 3, squat: 3, hinge: 3, core: 2, power: 2 };

export function day(kind: DayPlan['kind'] = 'FULL', alloc: Partial<Record<Pattern, number>> = ALLOC_FULL, finisherMin = 0): DayPlan {
  return { day: 'Mon', kind, alloc: { push: 0, pull: 0, squat: 0, hinge: 0, core: 0, power: 0, ...alloc }, finisherMin, estimatedMin: 0 };
}

/** A state where every slot is already calibrated at a known level. */
export function startedState(today = '2026-01-05', overrides: Partial<Record<SlotId, { rung: number; target: number }>> = {}): EngineState {
  const s = initialState(today, { injuredSide: 'L', shoulderActive: true });
  for (const id of Object.keys(s.slots) as SlotId[]) {
    s.slots[id].started = true;
    if (overrides[id]) s.slots[id].level = { ...overrides[id]! };
  }
  s.slots.push.level = overrides.push ?? { rung: 4, target: 8 }; // floor push-up 3×8
  s.slots.push.returnTo = null;
  return s;
}

export interface Resp {
  done?: (p: ExercisePrescription, setIdx: number) => number;
  rir?: number | null;
  during?: PainBin | null;
  pain?: boolean;
}

export function makeLog(plan: SessionPlan, resp: Partial<Record<SlotId, Resp>> | ((p: ExercisePrescription) => Resp), rating = 3, id = 'x'): SessionLog {
  const exercises: ExerciseLog[] = plan.exercises.map((p) => {
    const r: Resp = typeof resp === 'function' ? resp(p) : resp[p.slot] ?? {};
    const sets = [];
    if (p.sideTargets) {
      for (let i = 0; i < p.sets; i++)
        for (const side of ['L', 'R'] as const) {
          const t = p.sideTargets[side];
          sets.push({ target: t, done: r.done ? Math.min(t, r.done(p, i)) : t, side });
        }
    } else
      for (let i = 0; i < p.sets; i++) {
        const t = p.isProbe ? 0 : p.target;
        sets.push({ target: t, done: r.done ? r.done(p, i) : t });
      }
    return { slot: p.slot, sets, lastSetRIR: r.rir === undefined ? 2 : r.rir, shoulderDuring: r.during === undefined ? (p.slot === 'push' || p.slot === 'pull' || p.slot === 'vpush' || p.slot === 'vpull' ? 0 : null) : r.during, pain: !!r.pain };
  });
  return { id, date: plan.date, kind: plan.kind, express: plan.express, roughDay: plan.roughDay, exercises, overallRating: rating, rehabDone: true };
}

export function run(state: EngineState, date: string, resp: Parameters<typeof makeLog>[1] = {}, opts: { dayPlan?: DayPlan; express?: boolean; roughDay?: boolean; rating?: number } = {}) {
  const plan = buildSession(state, opts.dayPlan ?? day(), date, { express: opts.express, roughDay: opts.roughDay });
  const log = makeLog(plan, resp, opts.rating ?? 3);
  const res = applySession(state, plan, log);
  return { ...res, plan, log };
}

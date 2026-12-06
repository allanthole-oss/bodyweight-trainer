// Builds a concrete SessionPlan for a given day from the engine state + week plan.
// Pure: does not mutate state. Gap re-entry, rough-day, deload and tier clamps are applied here
// as *prescriptions*; applySession() persists their consequences.

import { BENCHMARK, COND_FORMATS, SLOTS, chosenVariant, clampRung, ladder, prevAllowedRung } from './content';
import { daysBetween } from './dates';
import type { DayPlan } from './planner';
import { expressMinutes, conditioningMinutes, expressConditioningMinutes, strengthMinutes } from './planner';
import type { CondFormat, EngineState, ExercisePrescription, Level, Pattern, SessionKind, SessionPlan, SlotId, Tier } from './types';
import { TIER_ORDER, tierIndex } from './types';

export const GAP = { minor: 10, mid: 28, major: 56 };
export const UPPER_GAP_TIER_DROP_DAYS = 14;

export interface BuildOptions {
  express?: boolean;
  roughDay?: boolean;
}

/** Effective upper tier today (drops one tier if the upper body has had ≥ 14 days off while the shoulder track is active). */
export function effectiveTier(state: EngineState, date: string): { tier: Tier; dropped: boolean } {
  const sh = state.shoulder;
  if (!sh.active) return { tier: 'T3', dropped: false };
  if (sh.lastUpperAt && daysBetween(sh.lastUpperAt, date) >= UPPER_GAP_TIER_DROP_DAYS && sh.tier !== 'T1') {
    return { tier: TIER_ORDER[tierIndex(sh.tier) - 1], dropped: true };
  }
  return { tier: sh.tier, dropped: false };
}

function pickUpperSlots(state: EngineState, tier: Tier): { push: SlotId; pull: SlotId } {
  const vertical = state.nextTemplate === 'B' && tierIndex(tier) >= 1;
  return { push: vertical ? 'vpush' : 'push', pull: vertical ? 'vpull' : 'pull' };
}

export function prescribe(state: EngineState, slotId: SlotId, sets: number, date: string, tier: Tier, opts: { roughDay: boolean; deload: boolean; express: boolean }): ExercisePrescription {
  const s = state.slots[slotId];
  const spec = SLOTS[slotId];
  const active = state.shoulder.active;
  const [lo, hi] = spec.range;
  const notes: string[] = [];
  let level: Level = { ...s.level };
  let n = sets;
  let gapAdjusted = false;
  let preGapLevel: Level | undefined;
  let noDemote = false;
  let noPromote = false;

  // Tier / fall-risk clamp.
  const clamped = clampRung(slotId, level.rung, tier, active);
  if (clamped !== level.rung) {
    level = { rung: clamped, target: Math.max(lo, hi - 2) };
    notes.push('Held at an easier variant for the current shoulder level.');
  }

  // Gap re-entry (only once the slot has history).
  if (s.lastTrainedAt && s.started) {
    const gap = daysBetween(s.lastTrainedAt, date);
    if (gap > GAP.minor) {
      gapAdjusted = true;
      preGapLevel = { ...level };
      noDemote = true;
      if (gap <= GAP.mid) {
        n = Math.max(1, n - 1);
        level.target = Math.max(lo, Math.floor(level.target * 0.8));
        notes.push(`Welcome back: a lighter first session (${gap} days since last time). You'll ramp back quickly.`);
      } else {
        const prev = prevAllowedRung(slotId, level.rung, tier, active);
        if (prev >= 0 && s.bandStep === 0) level.rung = prev;
        level.target = gap <= GAP.major ? Math.round((lo + hi) / 2) : lo;
        n = Math.min(n, 2);
        notes.push(`Welcome back: one step easier to start (${gap} days off). Expect to climb back within a few sessions.`);
      }
    }
  }

  if (opts.roughDay) {
    n = Math.max(1, n - 1);
    level.target = Math.max(lo, Math.floor(level.target * 0.8));
    noDemote = true;
    notes.push('Rough day: one fewer set and lighter targets. This session cannot count against you.');
  }
  if (opts.deload && !opts.express) {
    n = Math.max(1, n - 1);
    noPromote = true;
    notes.push('Recovery week: one fewer set, same difficulty.');
  }
  const rebaseline = s.lastSets > 0 && n > s.lastSets && !gapAdjusted;
  if (rebaseline) noDemote = true;

  const rung = ladder(slotId)[level.rung];
  const isProbe = !s.started;
  if (isProbe) {
    n = 1;
    notes.push(
      spec.track === 'upper'
        ? 'Probe set: do reps until you have about 3–4 left in the tank, or the shoulder says stop. This sets your starting point.'
        : 'Probe set: do reps until you have about 2 left in the tank. This sets your starting point.',
    );
  } else if (s.isProbe) {
    notes.push('First session on a new variant.');
  }
  if (s.mode === 'MAINTAIN') notes.push('Maintaining: holding steady here is the goal.');

  const v = chosenVariant(rung, !!state.equipment?.doorAnchor, state.swaps);
  if (v.noAnchor) notes.push('No door anchor: using the anchor-free version.');
  const pres: ExercisePrescription = {
    slot: slotId,
    rungId: rung.id,
    rungName: v.name,
    cue: v.cue,
    unit: rung.unit,
    sets: n,
    target: isProbe ? 0 : level.target,
    bandStep: rung.band ? s.bandStep : undefined,
    isProbe,
    notes,
    noDemote,
    noPromote,
    gapAdjusted,
    preGapLevel,
    rebaseline,
  };
  if (rung.unilateral && spec.track === 'upper' && !isProbe) {
    const sl = s.sideLevels ?? { L: level.target, R: level.target };
    const f = (x: number) => (level.target === s.level.target ? x : Math.min(x, level.target));
    pres.sideTargets = { L: f(sl.L), R: f(sl.R) };
  }
  return pres;
}

const PAT_TO_SLOT = (p: Pattern, up: { push: SlotId; pull: SlotId }): SlotId => (p === 'push' ? up.push : p === 'pull' ? up.pull : (p as SlotId));

export function buildSession(state: EngineState, day: DayPlan, date: string, opts: BuildOptions = {}): SessionPlan {
  const { tier } = effectiveTier(state, date);
  const deload = state.deloadRemaining > 0;
  const roughDay = !!opts.roughDay;
  const rehab = true; // rehab block while active; permanent shoulder-health block after resolution
  const base = { date, roughDay, deload, rehab };

  if (day.kind === 'MOBILITY') {
    return { ...base, kind: 'MOBILITY', template: null, express: false, exercises: [], pairs: [], estimatedMin: 10 };
  }

  if (day.kind === 'CONDITIONING') {
    const c = state.conditioning;
    const lastMorning = state.shoulder.log.length ? state.shoulder.log[state.shoulder.log.length - 1].nextMorning : null;
    const arms: 'none' | 'step_back' | 'full' = !state.shoulder.active
      ? 'full'
      : lastMorning === 'worse' || tier === 'T1'
        ? 'none'
        : tier === 'T2'
          ? 'step_back'
          : 'full';
    const blocks = opts.express ? 3 : roughDay ? Math.max(2, c.blocks - 1) : c.blocks;
    const blockSec = opts.express ? 120 : c.blockSec;
    const restSec = opts.express ? 60 : c.restSec;
    const format = conditioningFormat(state, date, { express: !!opts.express, roughDay, deload });
    const shape = formatShape(format, blocks, blockSec, restSec);
    return {
      ...base,
      kind: 'CONDITIONING',
      template: null,
      express: !!opts.express,
      exercises: [],
      pairs: [],
      conditioning: { ...shape, finisher: false, armMovesAllowed: arms, format },
      estimatedMin: opts.express ? expressConditioningMinutes() : conditioningMinutes(shape.blocks, shape.blockSec, shape.restSec),
    };
  }

  const up = pickUpperSlots(state, tier);
  const flags = { roughDay, deload, express: !!opts.express };

  if (opts.express) {
    const leg: SlotId = state.lastExpressLeg === 'squat' ? 'hinge' : 'squat';
    const ex = [prescribe(state, leg, 3, date, tier, flags), prescribe(state, 'push', 3, date, tier, flags), prescribe(state, 'pull', 3, date, tier, flags)];
    const legRung = ladder(leg)[state.slots[leg].level.rung];
    return {
      ...base,
      kind: day.kind as SessionKind,
      template: null,
      express: true,
      exercises: ex,
      pairs: [[0, 1, 2]],
      estimatedMin: expressMinutes(state.shoulder.active, !!legRung.unilateral),
    };
  }

  const order: Pattern[] = ['power', 'push', 'pull', 'squat', 'hinge', 'core'];
  const exercises: ExercisePrescription[] = [];
  for (const p of order) {
    const sets = day.alloc[p];
    if (sets > 0) exercises.push(prescribe(state, PAT_TO_SLOT(p, up), sets, date, tier, flags));
  }
  const idx = (slot: SlotId) => exercises.findIndex((e) => e.slot === slot);
  const pairs: number[][] = [];
  const pu = [idx(up.push), idx(up.pull)].filter((i) => i >= 0);
  const lg = [idx('squat'), idx('hinge')].filter((i) => i >= 0);
  if (pu.length) pairs.push(pu);
  if (lg.length) pairs.push(lg);
  for (const p of ['power', 'core'] as SlotId[]) if (idx(p) >= 0) pairs.push([idx(p)]);
  // Order: power first (after warm-up/rehab), then upper pair, legs, core.
  pairs.sort((a, b) => rank(exercises[a[0]].slot) - rank(exercises[b[0]].slot));

  const alloc = { ...day.alloc };
  const est = strengthMinutes(alloc, day.finisherMin);
  return {
    ...base,
    kind: day.kind as SessionKind,
    template: day.kind === 'FULL' || day.kind === 'UPPER' ? state.nextTemplate : null,
    express: false,
    exercises,
    pairs,
    conditioning:
      day.finisherMin > 0
        ? { blocks: Math.max(2, Math.floor((day.finisherMin * 60) / 150)), blockSec: 120, restSec: 30, finisher: true, armMovesAllowed: state.shoulder.active ? 'none' : 'full' }
        : undefined,
    estimatedMin: est,
  };
}

/** Benchmark due: after the first conditioning session, then every 6 weeks. Never on express/rough/deload days. */
export function benchmarkDue(state: EngineState, date: string): boolean {
  const c = state.conditioning;
  const last = c.benchmarks?.[c.benchmarks.length - 1];
  if (!last) return c.lastAt !== null;
  return daysBetween(last.date, date) >= BENCHMARK.everyDays;
}

export function conditioningFormat(state: EngineState, date: string, o: { express: boolean; roughDay: boolean; deload: boolean }): CondFormat {
  if (o.express) return 'intervals';
  if (!o.roughDay && !o.deload && benchmarkDue(state, date)) return 'benchmark';
  return COND_FORMATS[(state.conditioning.formatIdx ?? 0) % COND_FORMATS.length];
}

/**
 * Same work budget, different shape. Intervals: the progression as-is. EMOM: whole minutes for the same total time.
 * AMRAP: two parts holding the same work time, 2 min easy between. Benchmark: one fixed 10-minute part.
 */
export function formatShape(format: CondFormat, blocks: number, blockSec: number, restSec: number): { blocks: number; blockSec: number; restSec: number } {
  const total = blocks * blockSec + Math.max(0, blocks - 1) * restSec;
  if (format === 'emom') return { blocks: Math.max(8, Math.round(total / 60)), blockSec: 60, restSec: 0 };
  if (format === 'amrap') return { blocks: 2, blockSec: Math.round((blocks * blockSec) / 2 / 30) * 30, restSec: 120 };
  if (format === 'benchmark') return { blocks: 1, blockSec: BENCHMARK.seconds, restSec: 0 };
  return { blocks, blockSec, restSec };
}

function rank(s: SlotId): number {
  return { power: 0, push: 1, vpush: 1, pull: 1, vpull: 1, squat: 2, hinge: 2, core: 3 }[s];
}

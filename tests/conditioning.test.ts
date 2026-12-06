import { describe, expect, it } from 'vitest';
import { applySession } from '../src/engine/apply';
import { BENCHMARK, SLOTS, chosenVariant, variantsFor } from '../src/engine/content';
import { addDays } from '../src/engine/dates';
import { buildSession, formatShape, prescribe } from '../src/engine/session';
import { buildSteps, type Step } from '../src/engine/steps';
import type { EngineState, SessionLog, SessionPlan } from '../src/engine/types';
import { day, startedState } from './helpers';

const D = '2026-01-05';

function condLog(plan: SessionPlan, rating = 3, extra: Partial<NonNullable<SessionLog['conditioning']>> = {}): SessionLog {
  const c = plan.conditioning!;
  return {
    id: 'c', date: plan.date, kind: 'CONDITIONING', express: plan.express, roughDay: plan.roughDay, exercises: [], overallRating: rating, rehabDone: true,
    conditioning: { blocksDone: c.blocks, blocksPlanned: c.blocks, rating, ...extra },
  };
}

/** Run N weekly conditioning sessions, returning the formats seen. */
function weeks(e: EngineState, n: number, start = D): { formats: string[]; state: EngineState } {
  const formats: string[] = [];
  let s = e;
  for (let i = 0; i < n; i++) {
    const date = addDays(start, i * 7);
    const plan = buildSession(s, day('CONDITIONING', {}), date);
    formats.push(plan.conditioning!.format!);
    s = applySession(s, plan, condLog(plan, 3, { rounds: 6 + i, reps: 10 })).state;
  }
  return { formats, state: s };
}

describe('conditioning formats', () => {
  it('first session is intervals, the second is the baseline benchmark, then the formats rotate', () => {
    const { formats } = weeks(startedState(D), 6);
    expect(formats).toEqual(['intervals', 'benchmark', 'emom', 'amrap', 'intervals', 'emom']);
  });

  it('benchmark comes back about every 6 weeks and records a comparable score', () => {
    const { formats, state } = weeks(startedState(D), 14);
    const idx = formats.map((f, i) => (f === 'benchmark' ? i : -1)).filter((i) => i >= 0);
    expect(idx[0]).toBe(1);
    expect(idx[1] - idx[0]).toBe(6);
    expect(state.conditioning.benchmarks.length).toBe(idx.length);
  });

  it('benchmark never on an express or rough day, and does not move the interval progression', () => {
    const e = startedState(D);
    e.conditioning.lastAt = addDays(D, -7);
    expect(buildSession(e, day('CONDITIONING', {}), D, { express: true }).conditioning!.format).toBe('intervals');
    expect(buildSession(e, day('CONDITIONING', {}), D, { roughDay: true }).conditioning!.format).not.toBe('benchmark');
    const plan = buildSession(e, day('CONDITIONING', {}), D);
    expect(plan.conditioning!.format).toBe('benchmark');
    const before = { ...e.conditioning };
    const after = applySession(e, plan, condLog(plan, 2, { rounds: 7, reps: 12 })).state.conditioning;
    expect([after.blocks, after.blockSec, after.formatIdx]).toEqual([before.blocks, before.blockSec, before.formatIdx]);
    expect(after.benchmarks).toEqual([{ date: D, rounds: 7, reps: 12 }]);
  });

  it('EMOM and AMRAP keep roughly the same session length as intervals', () => {
    for (const [b, s, r] of [[4, 120, 75], [6, 240, 75]]) {
      const total = b * s + (b - 1) * r;
      const emom = formatShape('emom', b, s, r);
      const amrap = formatShape('amrap', b, s, r);
      expect(Math.abs(emom.blocks * 60 - total)).toBeLessThanOrEqual(60);
      expect(amrap.blocks * amrap.blockSec + amrap.restSec).toBeLessThanOrEqual(total);
      expect(amrap.blocks * amrap.blockSec).toBeGreaterThanOrEqual(b * s - 60);
    }
  });

  it('EMOM/AMRAP/benchmark steps stay leg-dominant at shoulder Level 1', () => {
    const e = startedState(D);
    for (const idx of [1, 2]) {
      e.conditioning.formatIdx = idx;
      const steps = buildSteps(buildSession(e, day('CONDITIONING', {}), D), e);
      const moves = steps.flatMap((s: Step) => (s.type === 'emom' || s.type === 'amrap' ? s.moves : []));
      expect(moves.length).toBeGreaterThan(0);
      for (const m of moves) expect(['none', 'incline']).toContain(m.arms);
      expect(steps[steps.length - 1].group).toBe('Walk down');
    }
    expect(BENCHMARK.moves.every((m) => m.arms === 'none')).toBe(true);
  });

  it('EMOM moves all have per-minute rep targets', () => {
    const e = startedState(D);
    e.shoulder.active = false;
    e.conditioning.formatIdx = 1;
    const steps = buildSteps(buildSession(e, day('CONDITIONING', {}), D), e);
    const emom = steps.find((s) => s.type === 'emom') as Extract<Step, { type: 'emom' }>;
    for (const m of emom.moves) expect(m.emom).toBeTruthy();
  });
});

describe('exercise swaps', () => {
  it('a swap changes the name and cue but not the rung or target', () => {
    const e = startedState(D);
    const base = prescribe(e, 'squat', 3, D, 'T1', { roughDay: false, deload: false, express: false });
    const rung = SLOTS.squat.ladder[e.slots.squat.level.rung];
    const alt = variantsFor(rung, false)[1];
    e.swaps = { [rung.id]: alt.name };
    const swapped = prescribe(e, 'squat', 3, D, 'T1', { roughDay: false, deload: false, express: false });
    expect(swapped.rungName).toBe(alt.name);
    expect([swapped.rungId, swapped.target, swapped.sets]).toEqual([base.rungId, base.target, base.sets]);
  });

  it('an unknown or stale swap falls back to the default', () => {
    const rung = SLOTS.push.ladder[4];
    expect(chosenVariant(rung, false, { [rung.id]: 'Something removed' }).name).toBe(rung.name);
  });

  it('band row offers the seated row as an anchor-free option; no duplicate pull-apart', () => {
    const faceVs = variantsFor(SLOTS.pull.ladder[1], false).map((v) => v.name);
    expect(new Set(faceVs).size).toBe(faceVs.length);
    expect(variantsFor(SLOTS.pull.ladder[0], false).map((v) => v.name)).toContain('Seated band row');
  });
});

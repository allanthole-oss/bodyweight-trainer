import { describe, expect, it } from 'vitest';
import { applySession } from '../src/engine/apply';
import { addDays } from '../src/engine/dates';
import { planWeek } from '../src/engine/planner';
import { buildSession } from '../src/engine/session';
import { initialState } from '../src/engine/state';
import { buildSteps, type Step } from '../src/engine/steps';
import { initLog } from '../src/ui/Runner';
import { day, startedState } from './helpers';

const D = '2026-12-07';
const sets = (s: Step[]) => s.filter((x): x is Extract<Step, { type: 'set' }> => x.type === 'set');

describe('session runner steps', () => {
  it('full-body session: warm-up → prescribed shoulder rehab (left side) → power → push/pull alternating → legs → core', () => {
    const e = startedState(D);
    const plan = buildSession(e, day(), D);
    const steps = buildSteps(plan, e);
    expect(steps[0].group).toBe('Warm-up');
    const rehab = steps.filter((s) => s.group === 'Shoulder rehab');
    expect(rehab.length).toBeGreaterThan(5);
    expect(JSON.stringify(rehab)).toMatch(/left/);
    const ss = sets(steps);
    expect(ss.length).toBe(plan.exercises.reduce((a, x) => a + x.sets, 0));
    const order = ss.map((s) => plan.exercises[s.ex].slot);
    expect(order[0]).toBe('power');
    const firstUpper = order.indexOf('push');
    expect(order[firstUpper + 1]).toBe('pull'); // alternating within the pair
    expect(order[firstUpper + 2]).toBe('push');
    expect(order[order.length - 1]).toBe('core');
    expect(ss[ss.length - 1].restAfter).toBe(0);
    expect(ss.filter((s) => s.lastOfExercise).length).toBe(plan.exercises.length);
  });

  it('express: tri-set of leg/push/pull × 3 rounds, short switches, 45 s between rounds, < 15 min estimate', () => {
    const e = startedState(D);
    const plan = buildSession(e, day(), D, { express: true });
    expect(plan.estimatedMin).toBeLessThan(15);
    const ss = sets(buildSteps(plan, e));
    expect(ss.length).toBe(9);
    expect(ss.map((s) => s.restAfter)).toEqual([15, 15, 45, 15, 15, 45, 15, 15, 0]);
    expect(plan.exercises.map((x) => x.slot)).toEqual(['squat', 'push', 'pull']);
    expect(plan.exercises.every((x) => x.target === e.slots[x.slot].level.target)).toBe(true); // intensity kept
  });

  it('conditioning: honesty card first, leg-dominant blocks, no arm-loaded moves at Level 1, walk-down last', () => {
    const e = startedState(D);
    const plan = buildSession(e, day('CONDITIONING', {}), D);
    const steps = buildSteps(plan, e);
    expect(steps[0].type).toBe('info');
    expect(JSON.stringify(steps[0])).toMatch(/two brisk 30-minute walks/);
    const blocks = steps.filter((s) => s.type === 'block') as Extract<Step, { type: 'block' }>[];
    expect(blocks.length).toBe(4);
    for (const b of blocks) for (const m of b.moves) expect(['none', 'incline']).toContain(m.arms);
    expect(steps[steps.length - 1].group).toBe('Walk down');
  });

  it('two-day week: the finisher appears at the end of the strength session', () => {
    const w = planWeek(['Tue', 'Fri']);
    const fin = w.days.find((d) => d.finisherMin > 0)!;
    const e = startedState(D);
    const steps = buildSteps(buildSession(e, fin, D), e);
    expect(steps[steps.length - 1].group).toBe('Finisher');
  });

  it('a unilateral upper exercise shows left and right in one set step', () => {
    const e = startedState(D);
    e.shoulder.tier = 'T2';
    e.slots.pull.level = { rung: 2, target: 10 };
    e.slots.pull.sideLevels = { L: 9, R: 11 };
    const plan = buildSession(e, day(), D);
    const pull = plan.exercises.find((x) => x.slot === 'pull')!;
    expect(pull.sideTargets).toEqual({ L: 9, R: 11 });
    expect(sets(buildSteps(plan, e)).find((s) => plan.exercises[s.ex].slot === 'pull')!.sides).toEqual(['L', 'R']);
  });

  it('after the shoulder track resolves, rehab becomes the 2-minute shoulder-health block', () => {
    const e = startedState(D);
    e.shoulder.active = false;
    const steps = buildSteps(buildSession(e, day(), D), e);
    expect(steps.filter((s) => s.group === 'Shoulder rehab' && s.type === 'item').length).toBe(3);
  });
});

describe('end-to-end: a fresh user completes real sessions through initLog → applySession', () => {
  it('first week from a brand-new state: probes calibrate, then normal prescriptions appear', () => {
    let e = initialState(D, { injuredSide: 'L', shoulderActive: true });
    const w = planWeek(['Mon', 'Wed', 'Fri']);
    let date = D;
    const allChanges: string[] = [];
    for (let i = 0; i < 6; i++) {
      const dp = w.days[i % w.days.length];
      const plan = buildSession(e, dp, date);
      const log = initLog(plan, `t${i}`); // runner defaults: probes 10 reps / 30 s, targets met
      log.overallRating = 3;
      log.exercises.forEach((x) => (x.lastSetRIR = 2));
      if (log.conditioning) log.conditioning.blocksDone = log.conditioning.blocksPlanned;
      const r = applySession(e, plan, log);
      e = r.state;
      allChanges.push(...r.changes);
      date = addDays(date, 2);
    }
    expect(e.slots.push.started).toBe(true);
    expect(e.slots.squat.started).toBe(true);
    expect(allChanges.some((c) => c.startsWith('Push: starting at'))).toBe(true);
    expect(allChanges.some((c) => c.startsWith('Conditioning'))).toBe(true);
    console.log(allChanges.join('\n'));
  });
});

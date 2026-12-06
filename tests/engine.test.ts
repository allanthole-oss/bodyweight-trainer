import { describe, expect, it } from 'vitest';
import { classify, recordMorning, recordRom, acceptTierOffer, setMode } from '../src/engine/apply';
import { ladder } from '../src/engine/content';
import { addDays } from '../src/engine/dates';
import { planWeek } from '../src/engine/planner';
import { buildSession } from '../src/engine/session';
import { initialState } from '../src/engine/state';
import { day, run, startedState } from './helpers';

const D0 = '2026-01-05';
const rungName = (slot: Parameters<typeof ladder>[0], i: number) => ladder(slot)[i].id;

describe('classification', () => {
  it('maps completion and RIR to outcomes', () => {
    expect(classify(1, 4, false)).toBe('EASY');
    expect(classify(1, 3, false)).toBe('ON');
    expect(classify(1, 2, false)).toBe('ON');
    expect(classify(1, 1, false)).toBe('HARD');
    expect(classify(0.9, 3, false)).toBe('HARD');
    expect(classify(0.84, 3, false)).toBe('FAIL');
    expect(classify(1, 4, true)).toBe('PAIN');
    expect(classify(1, null, false)).toBe('ON');
  });
});

describe('lower-body build engine', () => {
  const S = () => startedState(D0, { squat: { rung: 2, target: 8 } }); // Bulgarian 3×8
  it('ON → +1, EASY → +2, HARD → hold', () => {
    expect(run(S(), D0, { squat: { rir: 2 } }).state.slots.squat.level.target).toBe(9);
    expect(run(S(), D0, { squat: { rir: 4 } }).state.slots.squat.level.target).toBe(10);
    expect(run(S(), D0, { squat: { rir: 1 } }).state.slots.squat.level.target).toBe(8);
  });
  it('one FAIL holds; a second FAIL within three sessions steps down; C < 0.6 steps down 2 at once', () => {
    const fail = { squat: { done: () => 6 } }; // 18/24 = 0.75
    const a = run(S(), D0, fail);
    expect(a.state.slots.squat.level.target).toBe(8);
    const b = run(a.state, addDays(D0, 2), fail);
    expect(b.state.slots.squat.level.target).toBe(7);
    const severe = run(S(), D0, { squat: { done: () => 4 } }); // 0.5
    expect(severe.state.slots.squat.level.target).toBe(6);
  });
  it('top of range → next rung at the bottom (probe), and fall-risk rungs are skipped while the shoulder is at Level 1', () => {
    const s = startedState(D0, { squat: { rung: 4, target: 12 } }); // deficit Bulgarian at 12
    const r = run(s, D0, { squat: { rir: 2 } });
    expect(rungName('squat', r.state.slots.squat.level.rung)).toBe('assisted-pistol'); // skater (fall risk) skipped
    expect(r.state.slots.squat.isProbe).toBe(true);
    const s2 = startedState(D0, { squat: { rung: 4, target: 12 } });
    s2.shoulder.tier = 'T2';
    expect(rungName('squat', run(s2, D0, { squat: { rir: 2 } }).state.slots.squat.level.rung)).toBe('skater-squat');
  });
  it('rough day: lighter prescription, never demotes', () => {
    const r = run(S(), D0, { squat: { done: () => 3 } }, { roughDay: true });
    expect(r.plan.exercises.find((e) => e.slot === 'squat')!.sets).toBe(2);
    expect(r.state.slots.squat.level.target).toBe(8);
  });
  it("express: promotes on target, doesn't demote unless C < 0.6", () => {
    const s = S();
    s.lastExpressLeg = 'hinge';
    expect(run(s, D0, { squat: { rir: 2 } }, { express: true }).state.slots.squat.level.target).toBe(9);
    const s2 = S();
    s2.slots.squat.recentOutcomes = ['FAIL'];
    s2.lastExpressLeg = 'hinge';
    expect(run(s2, D0, { squat: { done: () => 6 } }, { express: true }).state.slots.squat.level.target).toBe(8);
  });
  it('session rated 5 cancels increases', () => {
    expect(run(S(), D0, { squat: { rir: 4 } }, { rating: 5 }).state.slots.squat.level.target).toBe(8);
  });
  it('reactive deload after 4 sessions averaging ≥ 4.0, for 3 sessions, one set fewer, no promotions', () => {
    let s = S();
    for (let i = 0; i < 4; i++) s = run(s, addDays(D0, i * 2), {}, { rating: 4 }).state;
    expect(s.deloadRemaining).toBe(3);
    const r = run(s, addDays(D0, 10), { squat: { rir: 4 } });
    expect(r.plan.exercises.find((e) => e.slot === 'squat')!.sets).toBe(2);
    expect(r.state.slots.squat.level.target).toBe(s.slots.squat.level.target);
    expect(r.state.deloadRemaining).toBe(2);
  });
});

describe('shoulder track (injured side)', () => {
  it('quiet shoulder: accelerated ramp, +2 on target, +3 when easy', () => {
    expect(run(startedState(), D0, { push: { rir: 2, during: 0 } }).state.slots.push.level.target).toBe(10);
    expect(run(startedState(), D0, { push: { rir: 4, during: 1 } }).state.slots.push.level.target).toBe(11);
  });
  it('3–4/10 during → hold; 5+/10 → easier variant', () => {
    expect(run(startedState(), D0, { push: { rir: 4, during: 2 } }).state.slots.push.level).toEqual({ rung: 4, target: 8 });
    const r = run(startedState(), D0, { push: { rir: 4, during: 3 } });
    expect(rungName('push', r.state.slots.push.level.rung)).toBe('parallette-incline');
  });
  it('one sore morning: −2 reps now and no increases for 2 sessions, then progression resumes', () => {
    let s = run(startedState(), D0, { push: { rir: 2 } }).state; // 8 → 10
    expect(s.slots.push.level.target).toBe(10);
    s = recordMorning(s, 'worse').state;
    expect(s.slots.push.level.target).toBe(8);
    expect(s.shoulder.holdSessions).toBe(2);
    s = run(s, addDays(D0, 2), { push: { rir: 4 } }).state;
    expect(s.slots.push.level.target).toBe(8);
    s = recordMorning(s, 'same').state;
    s = run(s, addDays(D0, 4), { push: { rir: 4 } }).state;
    expect(s.slots.push.level.target).toBe(8);
    s = recordMorning(s, 'same').state;
    s = run(s, addDays(D0, 6), { push: { rir: 2 } }).state;
    expect(s.slots.push.level.target).toBe(10);
  });
  it('two sore mornings in three sessions: drops a level (from Level 2 to Level 1) and clamps upper exercises', () => {
    let s = startedState();
    s.shoulder.tier = 'T2';
    s.slots.push.level = { rung: 6, target: 8 }; // deep parallette (T2)
    s = run(s, D0).state;
    s = recordMorning(s, 'worse').state;
    s = run(s, addDays(D0, 2)).state;
    s = recordMorning(s, 'same').state;
    s = run(s, addDays(D0, 4)).state;
    const r = recordMorning(s, 'worse');
    expect(r.state.shoulder.tier).toBe('T1');
    expect(rungName('push', r.state.slots.push.level.rung)).toBe('parallette-pushup');
    expect(r.changes.join(' ')).toMatch(/back to T1/);
  });
  it('two sore mornings at Level 1: holds longer instead', () => {
    let s = run(startedState(), D0).state;
    s = recordMorning(s, 'worse').state;
    s = run(s, addDays(D0, 2)).state;
    s = recordMorning(s, 'worse').state;
    expect(s.shoulder.tier).toBe('T1');
    expect(s.shoulder.holdSessions).toBe(3);
  });
  it('Level 1 → 2 is offered only with ≥3 quiet sessions, good push/pull outcomes and an overhead range check', () => {
    let s = startedState();
    for (let i = 0; i < 3; i++) {
      s = run(s, addDays(D0, i * 2), { push: { rir: 2 }, pull: { rir: 2 } }).state;
      s = recordMorning(s, 'same').state;
    }
    expect(s.shoulder.pendingOffer).toBeNull(); // no range check yet
    s = recordRom(s, addDays(D0, 6), 'clearly_less', 'clearly_less', 'slightly_less').state;
    expect(s.shoulder.pendingOffer).toBeNull(); // overhead still clearly less
    s = recordRom(s, addDays(D0, 6), 'slightly_less', 'clearly_less', 'slightly_less').state;
    expect(s.shoulder.pendingOffer).toBe('T2');
    s = acceptTierOffer(s, addDays(D0, 7)).state;
    expect(s.shoulder.tier).toBe('T2');
    // Template B now uses the overhead slots.
    s.nextTemplate = 'B';
    const plan = buildSession(s, day(), addDays(D0, 8));
    expect(plan.exercises.map((e) => e.slot)).toContain('vpush');
    expect(plan.exercises.map((e) => e.slot)).toContain('vpull');
  });
  it('a pain-noticed session blocks the Level 2 offer', () => {
    let s = startedState();
    s = recordRom(s, D0, 'same', 'same', 'same').state;
    for (let i = 0; i < 3; i++) {
      s = run(s, addDays(D0, i * 2), { push: { rir: 2, during: i === 1 ? 2 : 0 }, pull: { rir: 2 } }).state;
      s = recordMorning(s, 'same').state;
    }
    expect(s.shoulder.pendingOffer).toBeNull();
  });
  it('Level 2 → 3 needs symmetric range and push-ups past 3×12 floor; Level 3 + 4 quiet sessions resolves the track', () => {
    let s = startedState(D0, { push: { rung: 5, target: 8 } });
    s.shoulder.tier = 'T2';
    s.shoulder.tierEnteredAt = D0;
    s = recordRom(s, D0, 'same', 'same', 'slightly_less').state;
    for (let i = 0; i < 4; i++) {
      s = run(s, addDays(D0, i * 2), { push: { rir: 2 }, vpush: { rir: 2 } }).state;
      s = recordMorning(s, 'better').state;
    }
    expect(s.shoulder.pendingOffer).toBeNull(); // ER not yet symmetrical
    s = recordRom(s, addDays(D0, 8), 'same', 'same', 'same').state;
    expect(s.shoulder.pendingOffer).toBe('T3');
    s = acceptTierOffer(s, addDays(D0, 9)).state;
    for (let i = 0; i < 4; i++) {
      s = run(s, addDays(D0, 10 + i * 2)).state;
      s = recordMorning(s, 'same').state;
    }
    expect(s.shoulder.active).toBe(false);
    expect(s.shoulder.resolvedAt).not.toBeNull();
  });
  it('unilateral upper exercise: the left (injured) side is gated separately from the right', () => {
    const s = startedState();
    s.shoulder.tier = 'T2';
    s.slots.pull.level = { rung: 2, target: 10 }; // single-arm band row
    s.slots.pull.sideLevels = { L: 10, R: 10 };
    const r = run(s, D0, { pull: { rir: 2, during: 2 } }); // shoulder 3–4 during
    expect(r.plan.exercises.find((e) => e.slot === 'pull')!.sideTargets).toEqual({ L: 10, R: 10 });
    expect(r.state.slots.pull.sideLevels).toEqual({ L: 10, R: 11 }); // left held, right +1 (normal pace)
  });
  it('conditioning: no arm-loaded moves at Level 1 or after a sore morning; step-back moves at Level 2', () => {
    const s = startedState();
    expect(buildSession(s, day('CONDITIONING', {}), D0).conditioning!.armMovesAllowed).toBe('none');
    s.shoulder.tier = 'T2';
    expect(buildSession(s, day('CONDITIONING', {}), D0).conditioning!.armMovesAllowed).toBe('step_back');
    s.shoulder.log.push({ date: D0, duringMax: 0, nextMorning: 'worse' });
    expect(buildSession(s, day('CONDITIONING', {}), D0).conditioning!.armMovesAllowed).toBe('none');
  });
  it('locked rungs are not prescribed even if stored (e.g. Level 2 push after stepping back)', () => {
    const s = startedState(D0, { push: { rung: 7, target: 8 } }); // decline (T3)
    const plan = buildSession(s, day(), D0);
    expect(plan.exercises.find((e) => e.slot === 'push')!.rungId).toBe('parallette-pushup');
  });
});

describe('probes (first sessions)', () => {
  it('upper probe: worktop push-ups easy → jumps up two rungs; then sets 60% of probe reps', () => {
    let s = initialState(D0, { injuredSide: 'L', shoulderActive: true });
    let r = run(s, D0, { push: { done: () => 20, rir: 4, during: 0 } });
    expect(r.state.slots.push.started).toBe(false);
    expect(rungName('push', r.state.slots.push.level.rung)).toBe('parallette-incline');
    r = run(r.state, addDays(D0, 2), { push: { done: () => 14, rir: 3, during: 0 } });
    expect(r.state.slots.push.started).toBe(true);
    expect(r.state.slots.push.level.target).toBe(8); // round(14 × 0.6)
    // Pre-injury best is remembered as the ramp target.
    expect(r.state.slots.push.returnTo).toEqual({ rung: 5, target: 12 });
    void s;
  });
  it('lower probe uses 70%', () => {
    const r = run(initialState(D0, { injuredSide: 'L', shoulderActive: true }), D0, { squat: { done: () => 15, rir: 2 } });
    expect(r.state.slots.squat.level.target).toBe(11);
  });
});

describe('returning after a gap', () => {
  const S = () => {
    const s = startedState(D0, { squat: { rung: 2, target: 10 } });
    s.slots.squat.lastTrainedAt = D0;
    s.slots.push.lastTrainedAt = D0;
    s.slots.pull.lastTrainedAt = D0;
    s.shoulder.lastUpperAt = D0;
    return s;
  };
  it('≤ 10 days: no change', () => {
    const p = buildSession(S(), day(), addDays(D0, 9)).exercises.find((e) => e.slot === 'squat')!;
    expect(p.gapAdjusted).toBe(false);
    expect(p.target).toBe(10);
  });
  it('11–28 days: one set fewer, −20%, cannot demote, then ramps back to the previous level within 3 sessions', () => {
    let s = S();
    let date = addDays(D0, 21);
    const r = run(s, date, { squat: { rir: 2 } });
    const p = r.plan.exercises.find((e) => e.slot === 'squat')!;
    expect(p.sets).toBe(2);
    expect(p.target).toBe(8);
    expect(p.preGapLevel).toEqual({ rung: 2, target: 10 });
    expect(p.noDemote).toBe(true);
    s = r.state;
    let sessions = 1;
    while (s.slots.squat.level.target < 10 && sessions < 5) {
      date = addDays(date, 2);
      s = run(s, date, { squat: { rir: 2 } }).state;
      sessions++;
    }
    expect(sessions).toBeLessThanOrEqual(3);
    expect(s.slots.squat.returnTo).toBeNull();
  });
  it('a bad re-entry session does not demote', () => {
    const r = run(S(), addDays(D0, 21), { squat: { done: () => 4 } });
    expect(r.state.slots.squat.level.target).toBeGreaterThanOrEqual(8);
  });
  it('29–56 days: one rung easier at mid-range', () => {
    const p = buildSession(S(), day(), addDays(D0, 40)).exercises.find((e) => e.slot === 'squat')!;
    expect(p.rungId).toBe('split-squat');
    expect(p.target).toBe(9);
    expect(p.sets).toBe(2);
  });
  it('> 56 days: one rung easier at the bottom of the range', () => {
    const p = buildSession(S(), day(), addDays(D0, 70)).exercises.find((e) => e.slot === 'squat')!;
    expect(p.rungId).toBe('split-squat');
    expect(p.target).toBe(5);
  });
  it('shoulder track: ≥ 14 days without upper work drops a level, persisted on the next session', () => {
    const s = S();
    s.shoulder.tier = 'T2';
    const r = run(s, addDays(D0, 15));
    expect(r.state.shoulder.tier).toBe('T1');
    expect(r.changes.join(' ')).toMatch(/two-week break/);
  });
});

describe('schedule changes never reset progression', () => {
  it('switching from 3 to 5 days keeps every level; the first session with more sets per exercise cannot demote', () => {
    let s = startedState(D0, { squat: { rung: 2, target: 9 } });
    const three = planWeek(['Mon', 'Wed', 'Fri']);
    const five = planWeek(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    const d3 = three.days.find((d) => d.kind === 'FULL')!;
    const plan3 = buildSession(s, d3, D0);
    s = run(s, D0, { squat: { rir: 2 } }, { dayPlan: { ...d3, alloc: { ...d3.alloc, squat: 3 } } }).state;
    const before = JSON.stringify(s.slots);
    const lower = five.days.find((d) => d.kind === 'LOWER')!;
    const plan5 = buildSession(s, lower, addDays(D0, 2));
    expect(JSON.stringify(s.slots)).toBe(before); // planning never mutates
    const sq = plan5.exercises.find((e) => e.slot === 'squat')!;
    expect(sq.target).toBe(s.slots.squat.level.target);
    expect(sq.sets).toBe(4);
    expect(sq.rebaseline).toBe(true);
    expect(sq.noDemote).toBe(true);
    void plan3;
  });
});

describe('maintain mode', () => {
  it('after 8 stalled sessions without failing, Maintain is offered; in Maintain nothing increases; easy twice ⇒ build offered', () => {
    let s = startedState(D0, { squat: { rung: 2, target: 10 } });
    for (let i = 0; i < 8; i++) s = run(s, addDays(D0, i * 2), { squat: { rir: 1 } }).state; // HARD every time
    expect(s.slots.squat.maintainOffered).toBe(true);
    s = setMode(s, 'squat', 'MAINTAIN', addDays(D0, 16));
    s = run(s, addDays(D0, 18), { squat: { rir: 4 } }).state;
    expect(s.slots.squat.level.target).toBe(10);
    s = run(s, addDays(D0, 20), { squat: { rir: 4 } }).state;
    expect(s.slots.squat.buildOffered).toBe(true);
  });
});

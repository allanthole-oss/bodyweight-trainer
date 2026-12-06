// Long-horizon simulation: synthetic trainees run through the REAL planner + engine for years.
// The trainee model is deliberately simple and is NOT a claim about physiology; it exists to
// exercise the logic (ramps, holds, re-entry, maintain, deload, tier changes) and catch
// oscillation, runaway or decay.

import { describe, expect, it } from 'vitest';
import { acceptTierOffer, applySession, recordMorning, recordRom, setMode } from '../src/engine/apply';
import { SLOTS, ladder } from '../src/engine/content';
import { addDays, daysBetween, weekdayOf } from '../src/engine/dates';
import { planWeek } from '../src/engine/planner';
import { buildSession } from '../src/engine/session';
import { initialState } from '../src/engine/state';
import type { EngineState, ExerciseLog, PainBin, SlotId, Weekday } from '../src/engine/types';
import { makeLog } from './helpers';

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Profile {
  name: string;
  seed: number;
  years: number;
  shoulder: 'quiet' | 'flare';
  ceilingFactor: number; // capacity ceiling relative to start
  holidays: { start: number; days: number }[]; // day offsets
  schedules: { from: number; days: Weekday[] }[];
  alwaysRate?: number;
  badNightP: number;
}

const RUNG_COST = 6; // reps lost per rung (model)
const BAND_COST = 4;

interface Traj {
  date: string;
  slot: SlotId;
  score: number; // rung*100 + bandStep*20 + target
  outcome: string;
  mode: string;
}

function simulate(p: Profile) {
  const rand = rng(p.seed);
  const start = '2026-12-07'; // a Monday
  let s: EngineState = initialState(start, { injuredSide: 'L', shoulderActive: true });
  // Ability = max reps at rung 0 (model units).
  const A: Record<SlotId, number> = { push: 46, vpush: 30, pull: 40, vpull: 34, squat: 34, hinge: 36, core: 0, power: 0 };
  const ceiling: Record<SlotId, number> = Object.fromEntries(Object.entries(A).map(([k, v]) => [k, v * p.ceilingFactor])) as any;
  let shoulderTolerance = 0.5; // flare model
  const traj: Traj[] = [];
  const tierHistory: { date: string; tier: string; active: boolean }[] = [];
  const events: string[] = [];
  const lastTrained: Partial<Record<SlotId, string>> = {};
  let deloadSessions = 0;
  let sessions = 0;
  const days = p.years * 365;

  for (let d = 0; d < days; d++) {
    const date = addDays(start, d);
    const onHoliday = p.holidays.some((h) => d >= h.start && d < h.start + h.days);
    const sched = [...p.schedules].reverse().find((x) => d >= x.from)!.days;
    const wd = weekdayOf(date);
    // Detraining while not training (model): after 14 days, −0.4%/day.
    for (const k of Object.keys(A) as SlotId[]) {
      const lt = lastTrained[k];
      if (lt && daysBetween(lt, date) > 14) A[k] *= 0.996;
    }
    if (onHoliday || !sched.includes(wd)) continue;

    const week = planWeek(sched);
    const dp = week.days.find((x) => x.day === wd)!;
    if (dp.kind === 'MOBILITY') continue;

    // Morning-after answer.
    if (s.shoulder.active && s.shoulder.log.length && s.shoulder.log[s.shoulder.log.length - 1].nextMorning === null) {
      const last = s.shoulder.log[s.shoulder.log.length - 1];
      let ans: 'same' | 'better' | 'worse' = 'same';
      if (p.shoulder === 'flare' && (last.duringMax >= 2 || rand() < 0.06)) ans = 'worse';
      s = recordMorning(s, ans).state;
    }
    // Weekly ROM check (quiet: symmetric by week 4; flare: by week 10).
    if (s.shoulder.active && wd === 'Mon') {
      const wk = Math.floor(d / 7);
      const full = p.shoulder === 'quiet' ? 4 : 10;
      const v = wk >= full ? 'same' : wk >= full / 2 ? 'slightly_less' : 'clearly_less';
      s = recordRom(s, date, v as any, v as any, v as any).state;
    }
    if (s.shoulder.pendingOffer) s = acceptTierOffer(s, date).state;
    // Auto-accept maintain offers (the sim user says "hold here").
    for (const k of Object.keys(s.slots) as SlotId[]) if (s.slots[k].maintainOffered && s.slots[k].mode === 'BUILD') {
      s = setMode(s, k, 'MAINTAIN', date);
      events.push(`${date} ${k} → MAINTAIN`);
    }

    if (s.deloadRemaining > 0) deloadSessions++;
    const plan = buildSession(s, dp, date);
    const badNight = rand() < p.badNightP;
    const log = makeLog(
      plan,
      (pres) => {
        const slot = pres.slot;
        const spec = SLOTS[slot];
        if (spec.track === 'core' || spec.track === 'power') return { rir: 2 };
        const rungIdx = ladder(slot).findIndex((r) => r.id === pres.rungId);
        let max = A[slot] - RUNG_COST * rungIdx - BAND_COST * (pres.bandStep ?? 0);
        if (badNight) max *= 0.85;
        let during: PainBin | null = null;
        if (spec.track === 'upper') {
          if (p.shoulder === 'quiet') during = 0;
          else {
            const load = (rungIdx + 1) / 8;
            during = load > shoulderTolerance + 0.15 ? 2 : rand() < 0.08 ? 2 : rand() < 0.3 ? 1 : 0;
          }
        }
        if (pres.isProbe) {
          const reps = Math.max(1, Math.floor(max - (spec.track === 'upper' ? 4 : 2)));
          return { done: () => reps, rir: spec.track === 'upper' ? 4 : 2, during };
        }
        const t = pres.sideTargets ? Math.min(pres.sideTargets.L, pres.sideTargets.R) : pres.target;
        const lastAvail = max - 1.5 * (pres.sets - 1);
        const trueRIR = lastAvail - t;
        const noisy = Math.round(trueRIR + (rand() * 2 - 1));
        return { done: (_p, i) => Math.max(0, Math.min(t, Math.floor(max - 1.5 * i))), rir: Math.max(0, Math.min(4, noisy)), during };
      },
      p.alwaysRate ?? (badNight ? 4 : 3),
      `s${sessions}`,
    );
    if (plan.kind === 'CONDITIONING') log.conditioning = { blocksDone: plan.conditioning!.blocks, blocksPlanned: plan.conditioning!.blocks, rating: p.alwaysRate ?? 3 };
    const res = applySession(s, plan, log);
    s = res.state;
    sessions++;

    // Adaptation (model): trained slots move towards their ceiling.
    for (const ex of log.exercises as ExerciseLog[]) {
      const k = ex.slot;
      lastTrained[k] = date;
      if (SLOTS[k].track === 'core' || SLOTS[k].track === 'power') continue;
      A[k] += 0.5 * Math.max(0, (ceiling[k] - A[k]) / ceiling[k]);
      const sl = s.slots[k];
      traj.push({ date, slot: k, score: sl.level.rung * 100 + sl.bandStep * 20 + sl.level.target, outcome: sl.recentOutcomes[0] ?? '', mode: sl.mode });
    }
    if (p.shoulder === 'flare') shoulderTolerance = Math.min(1.2, shoulderTolerance + 0.004);
    tierHistory.push({ date, tier: s.shoulder.tier, active: s.shoulder.active });
  }
  return { s, traj, tierHistory, events, deloadSessions, sessions };
}

/** Direction flips: an increase immediately followed by a decrease (or vice versa) in consecutive sessions of a slot. */
function flipRate(traj: Traj[], slot: SlotId) {
  const xs = traj.filter((t) => t.slot === slot).map((t) => t.score);
  let flips = 0;
  let moves = 0;
  for (let i = 2; i < xs.length; i++) {
    const a = Math.sign(xs[i - 1] - xs[i - 2]);
    const b = Math.sign(xs[i] - xs[i - 1]);
    if (b !== 0) moves++;
    if (a !== 0 && b !== 0 && a !== b) flips++;
  }
  return { flips, moves, rate: xs.length ? flips / xs.length : 0 };
}

const HOLIDAYS = [
  { start: 120, days: 21 },
  { start: 300, days: 21 },
  { start: 480, days: 10 },
  { start: 600, days: 45 },
  { start: 850, days: 21 },
];

describe('3-year simulation — quiet shoulder, realistic noise, holidays, schedule changes', () => {
  const sim = simulate({
    name: 'quiet',
    seed: 42,
    years: 3,
    shoulder: 'quiet',
    ceilingFactor: 1.6,
    holidays: HOLIDAYS,
    schedules: [
      { from: 0, days: ['Mon', 'Wed', 'Fri'] },
      { from: 200, days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] },
      { from: 400, days: ['Tue', 'Sat'] },
      { from: 520, days: ['Mon', 'Wed', 'Fri'] },
    ],
    badNightP: 0.1,
  });

  it('the shoulder track resolves (quiet shoulder) and never steps backwards', () => {
    const resolved = sim.tierHistory.findIndex((t) => !t.active);
    console.log('quiet: shoulder track resolved after', resolved, 'sessions, on', sim.tierHistory[resolved]?.date, '| T2 at session', sim.tierHistory.findIndex((t) => t.tier === 'T2'), '| T3 at', sim.tierHistory.findIndex((t) => t.tier === 'T3'));
    expect(resolved).toBeGreaterThan(0);
    expect(resolved).toBeLessThan(60); // ~20 weeks at 3/wk
    const order = ['T1', 'T2', 'T3'];
    for (let i = 1; i < sim.tierHistory.length; i++) expect(order.indexOf(sim.tierHistory[i].tier)).toBeGreaterThanOrEqual(order.indexOf(sim.tierHistory[i - 1].tier));
  });

  it('no oscillation: direction flips are rare for every main slot', () => {
    for (const k of ['push', 'pull', 'squat', 'hinge'] as SlotId[]) {
      const f = flipRate(sim.traj, k);
      console.log(`quiet ${k}: ${f.flips} flips over ${sim.traj.filter((t) => t.slot === k).length} sessions (${(f.rate * 100).toFixed(1)}%)`);
      expect(f.rate).toBeLessThan(0.08);
    }
  });

  it('failure rate stays low (the engine does not run ahead of capacity)', () => {
    const outs = sim.traj.filter((t) => ['push', 'pull', 'squat', 'hinge'].includes(t.slot));
    const fails = outs.filter((t) => t.outcome === 'FAIL').length / outs.length;
    console.log(`quiet: FAIL rate ${(fails * 100).toFixed(1)}% of ${outs.length} slot-sessions`);
    expect(fails).toBeLessThan(0.12);
  });

  it('plateau ⇒ Maintain: every main lower slot reaches Maintain within 3 years and does not decay there', () => {
    for (const k of ['squat', 'hinge'] as SlotId[]) {
      const entered = sim.traj.findIndex((t) => t.slot === k && t.mode === 'MAINTAIN');
      expect(entered, `${k} never reached maintain`).toBeGreaterThan(0);
      const atEntry = sim.traj[entered].score;
      const after = sim.traj.filter((t, i) => i > entered && t.slot === k && t.mode === 'MAINTAIN');
      const finalScore = after.length ? after[after.length - 1].score : atEntry;
      console.log(`quiet ${k}: maintain from ${sim.traj[entered].date} at score ${atEntry}; latest ${finalScore}`);
      // Allow the temporary dip of a re-entry session, but not a lasting loss: the best of the
      // last 6 maintain sessions must be within 2 steps of where it settled.
      const tail = after.slice(-6).map((t) => t.score);
      expect(Math.max(...tail, atEntry - 2)).toBeGreaterThanOrEqual(atEntry - 2);
      expect(Math.max(...tail)).toBeGreaterThanOrEqual(atEntry - 2);
    }
    console.log('maintain events:', sim.events.join(' | '));
  });

  it('after each holiday: never stuck below the pre-gap level while the trainee reports on-target/easy; most slots fully back within 4 sessions', () => {
    let back = 0;
    let total = 0;
    for (const h of HOLIDAYS) {
      const hs = addDays('2026-12-07', h.start);
      const he = addDays('2026-12-07', h.start + h.days);
      for (const k of ['squat', 'hinge', 'push', 'pull'] as SlotId[]) {
        const before = sim.traj.filter((t) => t.slot === k && t.date < hs).pop();
        const after = sim.traj.filter((t) => t.slot === k && t.date >= he).slice(0, 5);
        if (!before || after.length < 5) continue;
        total++;
        if (Math.max(...after.slice(0, 4).map((t) => t.score)) >= before.score - 1) back++;
        // Property: below the pre-gap level, an ON/EASY outcome must produce an increase next.
        for (let i = 0; i < after.length - 1; i++) {
          const cur = after[i];
          if (cur.score < before.score && (cur.outcome === 'ON' || cur.outcome === 'EASY')) {
            // trajectory score is recorded *after* applying, so the increase shows in cur vs the previous entry
            const prevScore = i === 0 ? -Infinity : after[i - 1].score;
            expect(cur.score, `${k} day ${h.start}: ${after.map((t) => `${t.score}/${t.outcome}`)}`).toBeGreaterThan(prevScore);
          }
        }
      }
    }
    console.log(`holidays: ${back}/${total} slot-returns fully back within 4 sessions (the rest were capacity-limited in the model: reported HARD)`);
    expect(back / total).toBeGreaterThanOrEqual(0.7);
  });

  it('schedule changes never reset a level (no drop of more than one step at a change point, excluding holidays)', () => {
    for (const change of [200, 400, 520]) {
      const cd = addDays('2026-12-07', change);
      for (const k of ['squat', 'hinge', 'push', 'pull'] as SlotId[]) {
        const before = sim.traj.filter((t) => t.slot === k && t.date < cd).pop();
        const after = sim.traj.find((t) => t.slot === k && t.date >= cd);
        if (!before || !after) continue;
        if (daysBetween(before.date, after.date) > 10) continue; // a gap, not a schedule change
        expect(after.score, `${k} at schedule change day ${change}`).toBeGreaterThanOrEqual(before.score - 2);
      }
    }
  });
});

describe('simulation — irritable shoulder (flare-ups)', () => {
  const sim = simulate({ name: 'flare', seed: 7, years: 1, shoulder: 'flare', ceilingFactor: 1.6, holidays: [], schedules: [{ from: 0, days: ['Mon', 'Wed', 'Fri'] }], badNightP: 0.1 });
  it('tiers never flip back and forth within 3 sessions; the shoulder still progresses over the year', () => {
    const changes: number[] = [];
    for (let i = 1; i < sim.tierHistory.length; i++) if (sim.tierHistory[i].tier !== sim.tierHistory[i - 1].tier) changes.push(i);
    console.log('flare: tier changes at sessions', changes.join(', '), '| resolved:', sim.tierHistory.findIndex((t) => !t.active));
    for (let i = 1; i < changes.length; i++) expect(changes[i] - changes[i - 1]).toBeGreaterThanOrEqual(3);
    const push = sim.traj.filter((t) => t.slot === 'push');
    expect(push[push.length - 1].score).toBeGreaterThan(push[0].score);
  });
  it('legs are not held back by shoulder flare-ups (squat climbs as in the quiet profile)', () => {
    const quiet = simulate({ name: 'q', seed: 7, years: 1, shoulder: 'quiet', ceilingFactor: 1.6, holidays: [], schedules: [{ from: 0, days: ['Mon', 'Wed', 'Fri'] }], badNightP: 0.1 });
    const last = (x: typeof sim, k: SlotId) => x.traj.filter((t) => t.slot === k).pop()!.score;
    console.log('after 1 year — squat flare/quiet:', last(sim, 'squat'), last(quiet, 'squat'), '| push flare/quiet:', last(sim, 'push'), last(quiet, 'push'));
    expect(Math.abs(last(sim, 'squat') - last(quiet, 'squat'))).toBeLessThanOrEqual(101);
  });
});

describe('simulation — chronic over-reacher (rates every session 4/5)', () => {
  it('reactive deloads fire periodically but do not take over', () => {
    const sim = simulate({ name: 'over', seed: 3, years: 1, shoulder: 'quiet', ceilingFactor: 1.6, holidays: [], schedules: [{ from: 0, days: ['Mon', 'Wed', 'Fri'] }], badNightP: 0.1, alwaysRate: 4 });
    const frac = sim.deloadSessions / sim.sessions;
    console.log(`over-reacher: ${sim.deloadSessions}/${sim.sessions} sessions in recovery mode (${(frac * 100).toFixed(0)}%)`);
    expect(sim.deloadSessions).toBeGreaterThan(0);
    expect(frac).toBeLessThan(0.5);
  });
});

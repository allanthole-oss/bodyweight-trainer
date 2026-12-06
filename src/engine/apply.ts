// The feedback engine: nextState = applySession(state, plan, log).
// Pure. Every decision appends a human-readable reason to `changes` so the app can show
// "what changes next time and why".

import { BENCHMARK, COND_FORMATS, SLOTS, UPPER_SLOTS, clampRung, ladder, nextAllowedRung, prevAllowedRung } from './content';
import { effectiveTier } from './session';
import { cmpLevel } from './state';
import type { EngineState, ExerciseLog, ExercisePrescription, Level, MorningAnswer, Outcome, PainBin, SessionLog, SessionPlan, Side, SlotId, SlotState, Sym, Tier } from './types';
import { TIER_ORDER, tierIndex } from './types';

export const PARAMS = {
  failThreshold: 0.85,
  severeFail: 0.6,
  maintainAfter: 8,
  deloadMean: 4.0,
  deloadWindow: 4,
  deloadFails: 3,
  deloadSessions: 3,
  deloadCooldown: 9, // ~3 weeks before another recovery week can trigger
  probeUpperFactor: 0.6,
  probeLowerFactor: 0.7,
  worseHoldSessions: 2,
};

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

// ---------- Classification ----------

export function completion(log: ExerciseLog, side?: Side): number {
  const sets = side ? log.sets.filter((s) => s.side === side) : log.sets;
  const t = sets.reduce((a, s) => a + s.target, 0);
  const d = sets.reduce((a, s) => a + Math.min(s.done, s.target), 0);
  return t === 0 ? 1 : d / t;
}

export function classify(c: number, rir: number | null, pain: boolean): Outcome {
  if (pain) return 'PAIN';
  if (c < PARAMS.failThreshold) return 'FAIL';
  if (c < 1 || (rir !== null && rir <= 1)) return 'HARD';
  if (rir !== null && rir >= 4) return 'EASY';
  return 'ON';
}

// ---------- Steps ----------

interface StepCtx {
  outcome: Outcome;
  c: number;
  recent: Outcome[]; // including this one, newest first
  accelerated: boolean;
  probeRung: boolean;
  pres: ExercisePrescription;
  express: boolean;
  roughDay: boolean;
  noPromote: boolean;
  shoulderGate: 'none' | 'hold' | 'down';
  maintain: boolean;
}

export function stepFor(x: StepCtx): number {
  let step = 0;
  switch (x.outcome) {
    case 'EASY':
      step = x.accelerated ? 3 : 2;
      break;
    case 'ON':
      step = x.accelerated ? 2 : 1;
      break;
    case 'HARD':
    case 'PAIN':
      step = 0;
      break;
    case 'FAIL': {
      const fails = x.recent.slice(0, 3).filter((o) => o === 'FAIL').length;
      step = x.c < PARAMS.severeFail ? -2 : fails >= 2 ? -1 : 0;
      break;
    }
  }
  if (x.probeRung) step = x.outcome === 'EASY' ? 3 : Math.max(-1, Math.min(1, step));
  if (x.roughDay) step = x.outcome === 'EASY' ? 1 : Math.max(0, step);
  if (x.express && step < 0 && x.c >= PARAMS.severeFail) step = 0;
  if (x.pres.noDemote) step = Math.max(0, step);
  if (x.noPromote || x.pres.noPromote) step = Math.min(0, step);
  if (x.shoulderGate === 'hold') step = Math.min(0, step);
  if (x.maintain) step = Math.min(0, step);
  return step;
}

/** Move a level by `step` units within the slot's range, changing rung / band tension at the edges. */
export function moveLevel(slot: SlotState, from: Level, step: number, tier: Tier, active: boolean): { level: Level; bandStep: number; newRung: boolean } {
  const spec = SLOTS[slot.id];
  const [lo, hi] = spec.range;
  let level = { ...from };
  let bandStep = slot.bandStep;
  let newRung = false;
  level.target += step * spec.step;
  const rung = ladder(slot.id)[level.rung];
  if (level.target > hi) {
    if (rung.band) {
      bandStep += 1;
      level.target = lo;
    } else {
      const n = nextAllowedRung(slot.id, level.rung, tier, active);
      if (n >= 0) {
        level = { rung: n, target: spec.track === 'core' ? lo : lo + 1 };
        newRung = true;
      } else level.target = hi;
    }
  } else if (level.target < lo) {
    if (rung.band && bandStep > 0) {
      bandStep -= 1;
      level.target = hi - 2 * spec.step;
    } else {
      const p = prevAllowedRung(slot.id, level.rung, tier, active);
      if (p >= 0) {
        level = { rung: p, target: hi - 2 * spec.step };
        newRung = true;
      } else level.target = lo;
    }
  }
  return { level, bandStep, newRung };
}

function push<T>(arr: T[], x: T, max = 6): T[] {
  return [x, ...arr].slice(0, max);
}

// ---------- Main apply ----------

export interface ApplyResult {
  state: EngineState;
  changes: string[];
}

export function applySession(prev: EngineState, plan: SessionPlan, log: SessionLog): ApplyResult {
  const state = clone(prev);
  const changes: string[] = [];
  const date = log.date;
  const { tier, dropped } = effectiveTier(prev, date);
  const sh = state.shoulder;

  if (dropped) {
    sh.tier = tier;
    sh.sessionsAtTier = 0;
    sh.tierEnteredAt = date;
    changes.push(`Shoulder: back to ${tier} after a two-week break from upper-body work.`);
  }

  const rating5 = log.overallRating === 5;
  const deloadActive = prev.deloadRemaining > 0;
  let failCount = 0;
  let upperTouched = false;
  let duringMax: PainBin = 0;

  for (const ex of log.exercises) {
    const pres = plan.exercises.find((p) => p.slot === ex.slot);
    if (!pres) continue;
    const slot = state.slots[ex.slot];
    const spec = SLOTS[ex.slot];
    const isUpper = spec.track === 'upper';
    if (isUpper) {
      upperTouched = true;
      if (ex.shoulderDuring !== null && ex.shoulderDuring > duringMax) duringMax = ex.shoulderDuring;
    }
    slot.lastTrainedAt = date;
    slot.lastSets = pres.sets;

    // --- Probe: set the starting level from the probe set.
    if (pres.isProbe) {
      const done = ex.sets[0]?.done ?? 0;
      const factor = isUpper ? PARAMS.probeUpperFactor : PARAMS.probeLowerFactor;
      const [lo, hi] = spec.range;
      const quiet = !isUpper || (ex.shoulderDuring ?? 0) <= 1;
      const easyProbe = (ex.lastSetRIR ?? 0) >= 4;
      const rungIdx = clampRung(ex.slot, slot.level.rung, tier, sh.active);
      if (done > (isUpper ? 15 : 20) && quiet && easyProbe) {
        const n1 = nextAllowedRung(ex.slot, rungIdx, tier, sh.active);
        const n2 = n1 >= 0 ? nextAllowedRung(ex.slot, n1, tier, sh.active) : -1;
        const jump = isUpper && done >= 20 && n2 >= 0 ? n2 : n1;
        if (jump >= 0) {
          slot.level = { rung: jump, target: lo };
          changes.push(`${spec.label}: probe was easy — next time, probe ${ladder(ex.slot)[jump].name}.`);
          continue; // stays unstarted: probe again on the harder rung
        }
      }
      if (done < spec.range[0] && !(spec.track === 'core')) {
        const p = prevAllowedRung(ex.slot, rungIdx, tier, sh.active);
        if (p >= 0) {
          slot.level = { rung: p, target: lo };
          changes.push(`${spec.label}: probe was tough — next time, probe ${ladder(ex.slot)[p].name}.`);
          continue;
        }
      }
      const target = Math.max(lo, Math.min(hi, Math.round(done * factor / spec.step) * spec.step));
      slot.level = { rung: rungIdx, target };
      slot.started = true;
      slot.isProbe = false;
      changes.push(`${spec.label}: starting at ${ladder(ex.slot)[rungIdx].name}, ${target}${spec.ladder[rungIdx].unit === 'seconds' ? ' s' : ''} per set.`);
      if (isUpper && (ex.shoulderDuring ?? 0) >= 2) {
        sh.holdSessions = Math.max(sh.holdSessions, 1);
        changes.push('Shoulder noticed during the probe — holding upper-body increases for a session.');
      }
      continue;
    }

    // --- Gap: re-baseline to the prescribed (lighter) level and remember where we were.
    // Base level the step applies to: the stored level, unless the prescription itself re-baselined it
    // (gap re-entry or a tier clamp). Rough-day / deload reductions are temporary and never stored.
    const presRung = ladder(ex.slot).findIndex((r) => r.id === pres.rungId);
    const clampedRung = presRung !== slot.level.rung;
    const useStored = !pres.gapAdjusted && !clampedRung;
    const base: Level = useStored ? { ...slot.level } : { rung: presRung, target: pres.target };
    if (pres.gapAdjusted && pres.preGapLevel) {
      if (!slot.returnTo || cmpLevel(pres.preGapLevel, slot.returnTo) > 0) slot.returnTo = { ...pres.preGapLevel };
    }

    // --- Shoulder gate (upper only, while active).
    let gate: 'none' | 'hold' | 'down' = 'none';
    if (isUpper && sh.active) {
      if (ex.shoulderDuring === 3) gate = 'down';
      else if (ex.shoulderDuring === 2 || sh.holdSessions > 0) gate = 'hold';
    }

    const below = slot.returnTo && cmpLevel(base, slot.returnTo) < 0;
    const accelerated = !!below || (isUpper && sh.active);

    const doSide = (side: Side | undefined, from: Level, gateForSide: typeof gate): { level: Level; outcome: Outcome; bandStep: number; newRung: boolean; c: number } => {
      const c = completion(ex, side);
      const outcome = classify(c, ex.lastSetRIR, ex.pain);
      const step =
        gateForSide === 'down'
          ? 0
          : stepFor({
              outcome,
              c,
              recent: [outcome, ...slot.recentOutcomes],
              accelerated: side === undefined ? accelerated : side === sh.injuredSide ? accelerated : !!below,
              probeRung: slot.isProbe,
              pres,
              express: plan.express,
              roughDay: plan.roughDay,
              noPromote: rating5 || deloadActive,
              shoulderGate: gateForSide,
              // Maintain holds the level, but never blocks the climb back to a pre-gap level.
              maintain: slot.mode === 'MAINTAIN' && !below,
            });
      if (gateForSide === 'down') {
        const p = prevAllowedRung(ex.slot, from.rung, tier, sh.active);
        const [lo, hi] = spec.range;
        return p >= 0
          ? { level: { rung: p, target: hi - 2 }, outcome, bandStep: slot.bandStep, newRung: true, c }
          : { level: { rung: from.rung, target: lo }, outcome, bandStep: slot.bandStep, newRung: false, c };
      }
      const m = moveLevel(slot, from, step, tier, sh.active);
      return { ...m, outcome, c };
    };

    let outcome: Outcome;
    const before = { ...slot.level };
    const rung = ladder(ex.slot)[base.rung];
    if (rung.unilateral && isUpper && pres.sideTargets) {
      // Sides progress separately: the injured side carries the shoulder gate; the other side does not.
      const sl = slot.sideLevels ?? { L: base.target, R: base.target };
      const from = useStored ? sl : pres.sideTargets;
      const res: Record<Side, ReturnType<typeof doSide>> = {
        L: doSide('L', { rung: base.rung, target: from.L }, sh.injuredSide === 'L' ? gate : 'none'),
        R: doSide('R', { rung: base.rung, target: from.R }, sh.injuredSide === 'R' ? gate : 'none'),
      };
      const inj = res[sh.injuredSide];
      outcome = inj.outcome;
      // Rung changes only when both sides agree (both moved up, or the injured side moved down).
      if (inj.newRung && inj.level.rung < base.rung) {
        slot.level = inj.level;
        slot.sideLevels = undefined;
      } else if (res.L.newRung && res.R.newRung && res.L.level.rung > base.rung && res.R.level.rung > base.rung) {
        slot.level = res.L.level;
        slot.sideLevels = undefined;
        slot.isProbe = true;
      } else {
        const hi = spec.range[1];
        const capSide = (r: ReturnType<typeof doSide>, prevT: number) => (r.level.rung === base.rung ? r.level.target : r.level.rung > base.rung ? hi : prevT);
        const L = capSide(res.L, sl.L);
        const R = capSide(res.R, sl.R);
        slot.sideLevels = { L, R };
        slot.level = { rung: base.rung, target: Math.min(L, R) };
      }
      changes.push(`${spec.label} (${rung.name}): left ${pres.sideTargets.L}→${slot.sideLevels?.L ?? slot.level.target}, right ${pres.sideTargets.R}→${slot.sideLevels?.R ?? slot.level.target}.`);
    } else {
      const res = doSide(undefined, base, gate);
      outcome = res.outcome;
      slot.level = res.level;
      slot.bandStep = res.bandStep;
      if (res.newRung) {
        slot.isProbe = res.level.rung > base.rung;
        slot.sideLevels = undefined;
      } else slot.isProbe = false;
    }

    if (outcome === 'FAIL') failCount++;
    slot.recentOutcomes = push(slot.recentOutcomes, outcome);
    slot.recentRIR = push(slot.recentRIR, ex.lastSetRIR);

    const progressed = cmpLevel(slot.level, before) > 0 || slot.bandStep > prev.slots[ex.slot].bandStep;
    slot.sessionsSinceProgress = progressed ? 0 : slot.sessionsSinceProgress + 1;
    if (slot.returnTo && cmpLevel(slot.level, slot.returnTo) >= 0) {
      slot.returnTo = null;
      changes.push(`${spec.label}: back to your previous level.`);
    }

    // --- Build → Maintain offer; Maintain → Build offer.
    if (slot.mode === 'BUILD' && !slot.maintainOffered && slot.sessionsSinceProgress >= PARAMS.maintainAfter && !slot.recentOutcomes.includes('FAIL') && !slot.returnTo) {
      slot.maintainOffered = true;
      changes.push(`${spec.label} has held steady for ${slot.sessionsSinceProgress} sessions. That's a solid level — you can keep building or hold here.`);
    }
    if (slot.mode === 'MAINTAIN' && slot.recentRIR.length >= 2 && (slot.recentRIR[0] ?? 0) >= 4 && (slot.recentRIR[1] ?? 0) >= 4 && !slot.buildOffered) {
      slot.buildOffered = true;
      changes.push(`${spec.label} is feeling easy while maintaining. Want to start building again?`);
    }

    // Human-readable change.
    if (!(rung.unilateral && isUpper && pres.sideTargets)) {
      const desc = (l: Level, b: number) => `${ladder(ex.slot)[l.rung].name} ${l.target}${ladder(ex.slot)[l.rung].unit === 'seconds' ? ' s' : ''}${ladder(ex.slot)[l.rung].band ? ` (tension ${b})` : ''}`;
      const why =
        gate === 'down'
          ? 'shoulder hit 5+/10 — easier variant'
          : gate === 'hold'
            ? 'shoulder 3–4/10 or holding after a sore morning'
            : rating5
              ? "session rated 'couldn't finish' — no increases"
              : deloadActive
                ? 'recovery week'
                : outcome === 'EASY'
                  ? 'felt easy'
                  : outcome === 'ON'
                    ? 'on target'
                    : outcome === 'HARD'
                      ? 'hard — repeat it'
                      : outcome === 'FAIL'
                        ? 'missed reps'
                        : 'pain flagged — no progression';
      const was = `${pres.rungName} ${pres.target}`;
      const now = desc(slot.level, slot.bandStep);
      changes.push(`${spec.label}: ${was === now ? 'hold' : `${was} → ${now}`} (${why}).`);
    }
  }

  // --- Shoulder log + hold countdown.
  if (upperTouched) {
    sh.log.push({ date, duringMax, nextMorning: null });
    sh.sessionsAtTier += 1;
    sh.lastUpperAt = date;
    if (sh.holdSessions > 0) sh.holdSessions -= 1;
  }

  // --- Conditioning progression.
  if (log.conditioning && (plan.kind === 'CONDITIONING' || plan.conditioning?.finisher)) {
    const c = state.conditioning;
    const r = log.conditioning.rating;
    c.lastAt = date;
    const format = plan.conditioning?.format ?? 'intervals';
    if (format === 'benchmark') {
      const rounds = log.conditioning.rounds ?? 0;
      const reps = log.conditioning.reps ?? 0;
      const prev = [...(c.benchmarks ?? [])];
      c.benchmarks = [...prev, { date, rounds, reps }];
      const score = (x: { rounds: number; reps: number }) => x.rounds * BENCHMARK.repsPerRound + x.reps;
      const best = prev.length ? prev.reduce((m, x) => (score(x) > score(m) ? x : m)) : null;
      const last = prev[prev.length - 1];
      changes.push(
        `Benchmark: ${rounds} rounds + ${reps} reps.` +
          (last ? ` Last time ${last.rounds} + ${last.reps}${best && score({ rounds, reps }) > score(best) ? ' — a new best.' : '.'}` : ' This is your baseline; retest in 6 weeks.'),
      );
      // A benchmark doesn't move the interval progression and doesn't use up a format turn.
    } else if (plan.express || plan.conditioning?.finisher) {
      // express/finisher: logged, does not move progression
    } else if (r >= 5 || log.conditioning.blocksDone < log.conditioning.blocksPlanned) {
      c.blocks = Math.max(3, c.blocks - 1);
      changes.push(`Conditioning: one block fewer next time (${c.blocks}).`);
      c.recentRatings = [];
    } else {
      c.recentRatings = push(c.recentRatings, r, 4);
      if (r <= 3 && c.recentRatings.length >= 2 && c.recentRatings[1] <= 3) {
        if (c.nextIncrease === 'block' && c.blocks < 6) {
          c.blocks += 1;
          c.nextIncrease = 'time';
          changes.push(`Conditioning: +1 block next time (${c.blocks}).`);
        } else if (c.blockSec < 240) {
          c.blockSec += 30;
          c.nextIncrease = 'block';
          changes.push(`Conditioning: blocks +30 s next time (${c.blockSec / 60} min).`);
        } else if (c.blocks < 6) {
          c.blocks += 1;
          changes.push(`Conditioning: +1 block next time (${c.blocks}).`);
        } else changes.push('Conditioning: at the top of the progression (6 × 4 min). Holding.');
        c.recentRatings = [];
      } else changes.push('Conditioning: hold.');
    }
    if (format !== 'benchmark' && !plan.express && !plan.conditioning?.finisher) c.formatIdx = ((c.formatIdx ?? 0) + 1) % COND_FORMATS.length;
  }

  // --- Deload trigger.
  if (log.overallRating !== null) state.recentRatings = push(state.recentRatings, log.overallRating, 8);
  if (plan.kind !== 'CONDITIONING' && plan.kind !== 'MOBILITY') state.recentFailCounts = push(state.recentFailCounts, failCount, 4);
  if (state.deloadRemaining > 0) {
    state.deloadRemaining -= 1;
    if (state.deloadRemaining === 0) state.deloadCooldown = PARAMS.deloadCooldown;
  } else if (state.deloadCooldown > 0) {
    state.deloadCooldown -= 1;
  } else {
    const last = state.recentRatings.slice(0, PARAMS.deloadWindow);
    const mean = last.length >= PARAMS.deloadWindow ? last.reduce((a, b) => a + b, 0) / last.length : 0;
    const fails = state.recentFailCounts.slice(0, 2).reduce((a, b) => a + b, 0);
    if (mean >= PARAMS.deloadMean || fails >= PARAMS.deloadFails) {
      state.deloadCount = (state.deloadCount ?? 0) + 1;
      state.deloadRemaining = PARAMS.deloadSessions;
      state.recentRatings = [];
      state.recentFailCounts = [];
      changes.push('Recovery week: the next 3 sessions drop one set per exercise. Fatigue has been building.');
      if (prev.lastDeloadEndedRecently) {
        changes.push(
          "Sessions keep feeling very hard even after recovery weeks. That usually points outside the programme — sleep, stress, illness — or too many days a week. Consider dropping a training day for a while.",
        );
      }
    }
  }
  state.lastDeloadEndedRecently = state.deloadCooldown > 0 || state.deloadRemaining > 0;

  // --- Template rotation and express leg alternation.
  if (plan.express) {
    const leg = plan.exercises[0]?.slot;
    if (leg === 'squat' || leg === 'hinge') state.lastExpressLeg = leg;
  } else if (plan.template) state.nextTemplate = plan.template === 'A' ? 'B' : 'A';

  return { state, changes };
}

// ---------- Shoulder: morning answer, ROM checks, tier offers ----------

const quiet = (entries: EngineState['shoulder']['log']) => entries.every((e) => e.duringMax <= 1 && (e.nextMorning === 'same' || e.nextMorning === 'better'));

function clampUpper(state: EngineState): void {
  for (const id of UPPER_SLOTS) {
    const s = state.slots[id];
    const c = clampRung(id, s.level.rung, state.shoulder.tier, state.shoulder.active);
    if (c !== s.level.rung) {
      const [, hi] = SLOTS[id].range;
      s.level = { rung: c, target: hi - 2 };
      s.sideLevels = undefined;
    }
  }
}

/** Record the "morning after last session" answer. Call at the start of the next session. */
export function recordMorning(prev: EngineState, answer: MorningAnswer): ApplyResult {
  const state = clone(prev);
  const sh = state.shoulder;
  const changes: string[] = [];
  const last = sh.log[sh.log.length - 1];
  if (!sh.active || !last || last.nextMorning !== null) return { state, changes };
  last.nextMorning = answer;

  if (answer === 'worse') {
    for (const id of UPPER_SLOTS) {
      const s = state.slots[id];
      if (!s.started) continue;
      const m = moveLevel(s, s.level, -2, sh.tier, true);
      s.level = m.level;
      s.bandStep = m.bandStep;
      if (s.sideLevels) {
        const inj = sh.injuredSide;
        s.sideLevels[inj] = Math.max(SLOTS[id].range[0], s.sideLevels[inj] - 2);
      }
    }
    sh.holdSessions = PARAMS.worseHoldSessions;
    sh.pendingOffer = null;
    changes.push('Shoulder worse the morning after: upper-body targets −2 reps and holding for 2 sessions.');
    const worse = sh.log.slice(-3).filter((e) => e.nextMorning === 'worse').length;
    if (worse >= 2) {
      if (sh.tier !== 'T1') {
        sh.tier = TIER_ORDER[tierIndex(sh.tier) - 1];
        sh.tierEnteredAt = sh.log[sh.log.length - 1].date;
        sh.sessionsAtTier = 0;
        clampUpper(state);
        changes.push(`Two sore mornings in three sessions: back to ${sh.tier} for now.`);
      } else {
        sh.holdSessions = 3;
        changes.push('Two sore mornings in three sessions: holding Level 1 a little longer.');
      }
    }
    return { state, changes };
  }
  evaluateTier(state, changes);
  return { state, changes };
}

export function recordRom(prev: EngineState, date: string, overhead: Sym, behindBack: Sym, erAtSide: Sym): ApplyResult {
  const state = clone(prev);
  state.shoulder.romChecks.push({ date, overhead, behindBack, erAtSide });
  const changes: string[] = [];
  evaluateTier(state, changes);
  return { state, changes };
}

function evaluateTier(state: EngineState, changes: string[]): void {
  const sh = state.shoulder;
  if (!sh.active || sh.pendingOffer) return;
  const rom = sh.romChecks[sh.romChecks.length - 1];
  const answered = sh.log.filter((e) => e.nextMorning !== null);
  const sinceTier = answered.filter((e) => e.date >= sh.tierEnteredAt);
  const lastN = (n: number) => (sinceTier.length >= n ? sinceTier.slice(-n) : null);
  const good = (id: SlotId) => state.slots[id].recentOutcomes.slice(0, 2).length === 2 && state.slots[id].recentOutcomes.slice(0, 2).every((o) => o === 'ON' || o === 'EASY');

  if (sh.tier === 'T1') {
    const l3 = lastN(3);
    if (sh.sessionsAtTier >= 3 && l3 && quiet(l3) && good('push') && good('pull') && rom && rom.overhead !== 'clearly_less') {
      sh.pendingOffer = 'T2';
      changes.push('Shoulder has been quiet. Ready to unlock Level 2 (overhead work, hand planks, deeper push-ups)?');
    }
  } else if (sh.tier === 'T2') {
    const l4 = lastN(4);
    const pushLevel = state.slots.push.level;
    if (sh.sessionsAtTier >= 4 && l4 && quiet(l4) && rom && rom.overhead === 'same' && rom.behindBack === 'same' && rom.erAtSide === 'same' && cmpLevel(pushLevel, { rung: 5, target: 0 }) >= 0) {
      sh.pendingOffer = 'T3';
      changes.push('Shoulder quiet and range symmetrical. Ready to unlock Level 3 (everything)?');
    }
  } else {
    const l4 = lastN(4);
    if (sh.sessionsAtTier >= 4 && l4 && quiet(l4)) {
      sh.active = false;
      sh.resolvedAt = l4[l4.length - 1].date;
      changes.push('Shoulder track complete: no more shoulder questions. The rehab block becomes a 2-minute shoulder-health routine.');
    }
  }
}

export function acceptTierOffer(prev: EngineState, date: string): ApplyResult {
  const state = clone(prev);
  const sh = state.shoulder;
  if (!sh.pendingOffer) return { state, changes: [] };
  sh.tier = sh.pendingOffer;
  sh.pendingOffer = null;
  sh.tierEnteredAt = date;
  sh.sessionsAtTier = 0;
  return { state, changes: [`Shoulder: ${sh.tier} unlocked.`] };
}

export function declineTierOffer(prev: EngineState): ApplyResult {
  const state = clone(prev);
  state.shoulder.pendingOffer = null;
  state.shoulder.sessionsAtTier = Math.max(0, state.shoulder.sessionsAtTier - 2); // ask again in ~2 sessions
  return { state, changes: [] };
}

export function setMode(prev: EngineState, slot: SlotId, mode: 'BUILD' | 'MAINTAIN', date: string): EngineState {
  const state = clone(prev);
  const s = state.slots[slot];
  s.mode = mode;
  s.maintainOffered = false;
  s.buildOffered = false;
  s.sessionsSinceProgress = 0;
  s.maintainSince = mode === 'MAINTAIN' ? date : null;
  return state;
}

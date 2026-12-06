// Turns a SessionPlan into the linear list of steps the runner walks through. Pure.

import {
  BENCHMARK,
  CONDITIONING_HONESTY,
  FORMAT_INFO,
  REHAB_RULE,
  SHOULDER_HEALTH,
  WARMUP_GENERAL,
  condMovesFor,
  rehabBlock,
  rehabEssentials,
  warmupDynamic,
  type CondMove,
  type TimedItem,
} from './content';
import type { EngineState, SessionPlan, Side } from './types';

export type Step =
  | { type: 'info'; group: string; title: string; lines: string[] }
  | { type: 'item'; group: string; item: TimedItem }
  | { type: 'set'; group: string; ex: number; set: number; sides?: Side[]; lastOfExercise: boolean; restAfter: number }
  | { type: 'block'; group: string; block: number; of: number; moves: CondMove[]; workSec: number; restSec: number; blockName: string }
  | { type: 'emom'; group: string; minutes: number; moves: CondMove[] }
  | { type: 'amrap'; group: string; part: number; of: number; seconds: number; restSec: number; moves: CondMove[]; benchmark: boolean };

const REST = { pairSet: 75, single: 90, power: 60, core: 45, expressSwitch: 15, expressRound: 45 };

export function buildSteps(plan: SessionPlan, engine: EngineState): Step[] {
  const steps: Step[] = [];
  const sh = engine.shoulder;
  const tier = sh.active ? sh.tier : 'T3';
  const rehabItems = (): TimedItem[] => (sh.active ? rehabBlock(sh.tier, sh.injuredSide) : SHOULDER_HEALTH);

  if (plan.kind === 'MOBILITY') {
    steps.push({ type: 'info', group: 'Shoulder & mobility', title: 'Shoulder rehab + mobility', lines: [REHAB_RULE] });
    rehabItems().forEach((item) => steps.push({ type: 'item', group: 'Shoulder rehab', item }));
    warmupDynamic(tier, sh.active, sh.injuredSide).forEach((item) => steps.push({ type: 'item', group: 'Mobility', item }));
    return steps;
  }

  const format = plan.conditioning?.format ?? 'intervals';
  if (plan.kind === 'CONDITIONING') {
    const info = FORMAT_INFO[format];
    steps.push({ type: 'info', group: 'Conditioning', title: `Today: ${info.title}`, lines: [info.how, ...(format === 'benchmark' ? [] : CONDITIONING_HONESTY)] });
  }

  // Warm-up.
  const general = plan.express ? WARMUP_GENERAL.slice(0, 2).map((i) => ({ ...i, seconds: 45 })) : WARMUP_GENERAL;
  general.forEach((item) => steps.push({ type: 'item', group: 'Warm-up', item }));
  if (!plan.express) warmupDynamic(tier, sh.active, sh.injuredSide).forEach((item) => steps.push({ type: 'item', group: 'Warm-up', item }));

  // Shoulder rehab (prescribed) or shoulder-health block.
  const rehab = plan.express || plan.kind === 'CONDITIONING' ? (sh.active ? rehabEssentials(sh.tier, sh.injuredSide) : []) : rehabItems();
  if (rehab.length) {
    steps.push({ type: 'info', group: 'Shoulder rehab', title: sh.active ? 'Shoulder rehab (prescribed)' : 'Shoulder health', lines: sh.active ? [REHAB_RULE] : ['Two minutes of insurance for a lifetime of push-ups.'] });
    rehab.forEach((item) => steps.push({ type: 'item', group: 'Shoulder rehab', item }));
  }

  // Conditioning blocks (session or finisher).
  const addBlocks = (c: NonNullable<SessionPlan['conditioning']>) => {
    for (let b = 0; b < c.blocks; b++) {
      const blockIdx = c.armMovesAllowed === 'none' && b % 3 === 1 ? 2 : b % 3; // keep whole-body blocks out while arms are restricted
      steps.push({
        type: 'block',
        group: c.finisher ? 'Finisher' : 'Conditioning',
        block: b + 1,
        of: c.blocks,
        moves: condMovesFor(blockIdx, c.armMovesAllowed),
        workSec: c.blockSec,
        restSec: b < c.blocks - 1 ? c.restSec : 0,
        blockName: ['Legs / engine', 'Whole body', 'Low impact'][blockIdx],
      });
    }
  };

  if (plan.kind === 'CONDITIONING') {
    const c = plan.conditioning!;
    const arms = c.armMovesAllowed;
    const dedupe = (ms: CondMove[]) => ms.filter((m, i) => ms.findIndex((x) => x.name === m.name) === i);
    if (format === 'emom') {
      const moves = dedupe([...condMovesFor(0, arms), ...condMovesFor(arms === 'none' ? 2 : 1, arms)]);
      steps.push({ type: 'emom', group: 'Conditioning', minutes: c.blocks, moves });
    } else if (format === 'amrap' || format === 'benchmark') {
      for (let k = 0; k < c.blocks; k++) {
        const moves = format === 'benchmark' ? BENCHMARK.moves : condMovesFor(k === 0 ? 0 : arms === 'none' ? 2 : 1, arms);
        steps.push({ type: 'amrap', group: 'Conditioning', part: k + 1, of: c.blocks, seconds: c.blockSec, restSec: k < c.blocks - 1 ? c.restSec : 0, moves, benchmark: format === 'benchmark' });
      }
    } else addBlocks(c);
    steps.push({ type: 'item', group: 'Walk down', item: { name: 'Walk it down', cue: 'Easy walking, breathe.', seconds: 120 } });
    return steps;
  }

  // Strength: pairs in order. Alternate sets within a pair.
  for (const pair of plan.pairs) {
    const maxSets = Math.max(...pair.map((i) => plan.exercises[i].sets));
    const group = pair.map((i) => plan.exercises[i].rungName).join(' + ');
    for (let s = 0; s < maxSets; s++) {
      pair.forEach((ei, k) => {
        const ex = plan.exercises[ei];
        if (s >= ex.sets) return;
        const lastOfExercise = s === ex.sets - 1;
        const isLastInRound = k === pair.length - 1 || pair.slice(k + 1).every((j) => s >= plan.exercises[j].sets);
        let restAfter: number;
        if (plan.express) restAfter = isLastInRound ? REST.expressRound : REST.expressSwitch;
        else if (ex.slot === 'power') restAfter = REST.power;
        else if (ex.slot === 'core') restAfter = REST.core;
        else restAfter = pair.length > 1 ? REST.pairSet : REST.single;
        steps.push({ type: 'set', group, ex: ei, set: s, sides: ex.sideTargets ? ['L', 'R'] : undefined, lastOfExercise, restAfter });
      });
    }
  }
  // No rest after the final set of the session.
  const lastSet = [...steps].reverse().find((x) => x.type === 'set') as Extract<Step, { type: 'set' }> | undefined;
  if (lastSet) lastSet.restAfter = 0;

  if (plan.conditioning?.finisher) addBlocks(plan.conditioning);
  return steps;
}

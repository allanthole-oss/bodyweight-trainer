import { SLOTS } from './content';
import type { EngineState, Level, Side, SlotId, SlotState } from './types';

export interface InitOptions {
  injuredSide: Side;
  shoulderActive: boolean;
  /** Remembered pre-injury push level (≈30 push-ups ⇒ parallette push-up, floor depth, 3×12). */
  pushBest?: Level | null;
  doorAnchor?: boolean;
}

/** Starting rung for each slot's first probe. Chosen for a strong trainee easing back in. */
const START_RUNG: Record<SlotId, number> = {
  push: 1, // worktop incline — shoulder tolerance probe starts low
  vpush: 0,
  pull: 0,
  vpull: 0,
  squat: 1, // split squat
  hinge: 1, // single-leg bridge
  core: 2, // forearm plank
  power: 0,
};

function slot(id: SlotId, best: Level | null): SlotState {
  const spec = SLOTS[id];
  const isPower = id === 'power';
  return {
    id,
    track: spec.track,
    level: { rung: START_RUNG[id], target: isPower ? 6 : spec.range[0] },
    bandStep: 0,
    mode: 'BUILD',
    maintainOffered: false,
    buildOffered: false,
    maintainSince: null,
    lastRotationAt: null,
    returnTo: best,
    isProbe: false,
    lastTrainedAt: null,
    lastSets: 0,
    recentOutcomes: [],
    recentRIR: [],
    sessionsSinceProgress: 0,
    recalibrate: false,
    started: isPower, // power needs no probe
  };
}

export const DEFAULT_PUSH_BEST: Level = { rung: 5, target: 12 };

export function initialState(today: string, opts: InitOptions): EngineState {
  const best = opts.pushBest === undefined ? DEFAULT_PUSH_BEST : opts.pushBest;
  const ids: SlotId[] = ['push', 'vpush', 'pull', 'vpull', 'squat', 'hinge', 'core', 'power'];
  const slots = Object.fromEntries(ids.map((id) => [id, slot(id, id === 'push' ? best : null)])) as Record<SlotId, SlotState>;
  return {
    equipment: { doorAnchor: !!opts.doorAnchor },
    swaps: {},
    slots,
    shoulder: {
      active: opts.shoulderActive,
      injuredSide: opts.injuredSide,
      tier: 'T1',
      tierEnteredAt: today,
      sessionsAtTier: 0,
      log: [],
      romChecks: [],
      holdSessions: 0,
      pendingOffer: null,
      resolvedAt: null,
      lastUpperAt: null,
    },
    conditioning: { blocks: 4, blockSec: 120, restSec: 75, recentRatings: [], nextIncrease: 'block', lastAt: null, formatIdx: 0, benchmarks: [] },
    deloadRemaining: 0,
    deloadCooldown: 0,
    deloadCount: 0,
    lastDeloadEndedRecently: false,
    recentRatings: [],
    recentFailCounts: [],
    nextTemplate: 'A',
    lastExpressLeg: 'hinge',
  };
}

export function cmpLevel(a: Level, b: Level): number {
  return a.rung !== b.rung ? a.rung - b.rung : a.target - b.target;
}

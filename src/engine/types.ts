// Core types for the training engine. The engine is pure: no DOM, no storage, no clock.
// Dates are ISO yyyy-mm-dd strings; "today" is always passed in.

export type Weekday = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
export const WEEKDAYS: Weekday[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export type Tier = 'T1' | 'T2' | 'T3';
export const TIER_ORDER: Tier[] = ['T1', 'T2', 'T3'];
export const tierIndex = (t: Tier) => TIER_ORDER.indexOf(t);

export type Side = 'L' | 'R';
export type Track = 'upper' | 'lower' | 'core' | 'power';

/** Budget patterns used by the planner. */
export type Pattern = 'push' | 'pull' | 'squat' | 'hinge' | 'core' | 'power';
export const MAIN_PATTERNS: Pattern[] = ['push', 'pull', 'squat', 'hinge'];

/** Progression slots. vpush/vpull share the push/pull budget once tier >= T2. */
export type SlotId = 'push' | 'vpush' | 'pull' | 'vpull' | 'squat' | 'hinge' | 'core' | 'power';

export type Unit = 'reps' | 'seconds';

export interface Rung {
  id: string;
  name: string;
  cue: string;
  unit: Unit;
  /** Upper-body tier required (upper slots only). */
  minTier?: Tier;
  /** Landing/fall risk: locked until shoulder tier >= T2 while the shoulder track is active. */
  fallRisk?: boolean;
  /** One arm/leg at a time. For upper slots, sides are progressed separately. */
  unilateral?: boolean;
  /** Band exercise: progression past top of range = more tension, not a new rung. */
  band?: boolean;
  /** Anchor-free substitute shown when there's no door anchor. */
  noAnchor?: { name: string; cue: string };
  /** Equivalent-difficulty alternatives the user can swap in. Progression is unaffected. */
  alts?: { name: string; cue: string }[];
}

export type Outcome = 'EASY' | 'ON' | 'HARD' | 'FAIL' | 'PAIN';

/** Shoulder "during" bins: 0 => 0/10, 1 => 1–2, 2 => 3–4, 3 => 5+ */
export type PainBin = 0 | 1 | 2 | 3;
export type MorningAnswer = 'better' | 'same' | 'worse';
export type Sym = 'same' | 'slightly_less' | 'clearly_less';

export interface Level {
  rung: number; // index into the slot's ladder
  target: number; // reps (or seconds) per set
}

export interface SlotState {
  id: SlotId;
  track: Track;
  level: Level;
  /** Per-side levels for unilateral upper rungs (the injured side lags). */
  sideLevels?: { L: number; R: number };
  /** Band tension step (0 = starting band/anchor). Only for band slots. */
  bandStep: number;
  mode: 'BUILD' | 'MAINTAIN';
  maintainOffered: boolean;
  buildOffered: boolean;
  maintainSince: string | null;
  lastRotationAt: string | null;
  /** Accelerated ramp target: pre-gap level or remembered pre-injury best. */
  returnTo: Level | null;
  isProbe: boolean;
  lastTrainedAt: string | null;
  lastSets: number;
  recentOutcomes: Outcome[]; // newest first, max 6
  recentRIR: (number | null)[]; // newest first, max 6
  sessionsSinceProgress: number;
  /** Next session's first set prescription must be recalibrated (long gap). */
  recalibrate: boolean;
  started: boolean; // calibrated / probed at least once
}

export interface ShoulderState {
  active: boolean;
  injuredSide: Side;
  tier: Tier;
  tierEnteredAt: string;
  sessionsAtTier: number;
  /** Per upper session: worst "during" bin and the morning-after answer (filled next session). */
  log: { date: string; duringMax: PainBin; nextMorning: MorningAnswer | null }[];
  romChecks: { date: string; overhead: Sym; behindBack: Sym; erAtSide: Sym }[];
  holdSessions: number; // no upper increases while > 0
  pendingOffer: Tier | null;
  resolvedAt: string | null;
  lastUpperAt: string | null;
}

export interface ConditioningState {
  blocks: number;
  blockSec: number;
  restSec: number;
  recentRatings: number[]; // newest first
  nextIncrease: 'block' | 'time';
  lastAt: string | null;
  /** Rotates the session format: intervals → EMOM → AMRAP. */
  formatIdx: number;
  /** Benchmark results (same fixed workout every time). */
  benchmarks: { date: string; rounds: number; reps: number }[];
}

export type CondFormat = 'intervals' | 'emom' | 'amrap' | 'benchmark';

export interface Schedule {
  days: Weekday[];
  effectiveFrom: string;
}

export interface EngineState {
  equipment: { doorAnchor: boolean };
  /** Chosen variant per rung id (variant name). Missing = the default. */
  swaps: Record<string, string>;
  slots: Record<SlotId, SlotState>;
  shoulder: ShoulderState;
  conditioning: ConditioningState;
  deloadRemaining: number;
  deloadCooldown: number;
  deloadCount: number;
  lastDeloadEndedRecently: boolean;
  recentRatings: number[]; // overall session ratings newest first
  recentFailCounts: number[]; // FAIL count per session newest first
  nextTemplate: 'A' | 'B';
  lastExpressLeg: 'squat' | 'hinge';
}

// ---------- Session plans and logs ----------

export type SessionKind = 'FULL' | 'UPPER' | 'LOWER' | 'CONDITIONING' | 'MOBILITY';

export interface ExercisePrescription {
  slot: SlotId;
  rungId: string;
  rungName: string;
  cue: string;
  unit: Unit;
  sets: number;
  target: number;
  /** For unilateral upper rungs: per-side targets. */
  sideTargets?: { L: number; R: number };
  bandStep?: number;
  isProbe: boolean;
  /** Notes explaining adjustments (re-entry, rough day, deload…). */
  notes: string[];
  /** Flags that constrain how the outcome may be applied. */
  noDemote: boolean;
  noPromote: boolean;
  gapAdjusted: boolean;
  preGapLevel?: Level;
  rebaseline: boolean;
}

export interface SessionPlan {
  date: string;
  kind: SessionKind;
  template: 'A' | 'B' | null;
  express: boolean;
  roughDay: boolean;
  deload: boolean;
  exercises: ExercisePrescription[];
  /** Paired exercise groups (indices into exercises) for alternating sets. */
  pairs: number[][];
  /** blocks/blockSec/restSec mean: intervals → blocks of work; emom → minutes (blockSec 60); amrap → parts; benchmark → one part. */
  conditioning?: { blocks: number; blockSec: number; restSec: number; finisher: boolean; armMovesAllowed: 'none' | 'step_back' | 'full'; format?: CondFormat };
  estimatedMin: number;
  rehab: boolean;
}

export interface SetLog {
  target: number;
  done: number;
  side?: Side;
}

export interface ExerciseLog {
  slot: SlotId;
  sets: SetLog[];
  lastSetRIR: number | null; // 0..4 (4 = 4+)
  shoulderDuring: PainBin | null;
  pain: boolean;
  stoppedEarly?: boolean;
}

export interface SessionLog {
  id: string;
  date: string;
  kind: SessionKind;
  express: boolean;
  roughDay: boolean;
  exercises: ExerciseLog[];
  conditioning?: { blocksDone: number; blocksPlanned: number; rating: number; rounds?: number; reps?: number };
  overallRating: number | null; // 1..5
  rehabDone: boolean;
}

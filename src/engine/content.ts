import type { CondFormat, Rung, SlotId, Tier, Track, Unit } from './types';

/** Rep (or seconds) range and step per slot. */
export interface SlotSpec {
  id: SlotId;
  track: Track;
  label: string;
  range: [number, number];
  step: number; // 1 rep or 5 seconds
  ladder: Rung[];
}

const r = (id: string, name: string, cue: string, extra: Partial<Rung> = {}, unit: Unit = 'reps'): Rung => ({
  id,
  name,
  cue,
  unit,
  ...extra,
});

export const SLOTS: Record<SlotId, SlotSpec> = {
  push: {
    id: 'push',
    track: 'upper',
    label: 'Push',
    range: [5, 12],
    step: 1,
    ladder: [
      r('wall-pushup', 'Wall push-up', 'Body straight, chest to the wall, elbows ~45° from the body.', { minTier: 'T1' }),
      r('worktop-pushup', 'Worktop incline push-up', 'Hands on the kitchen worktop. Squeeze glutes, lower chest to the edge.', { minTier: 'T1' }),
      r('chair-pushup', 'Chair incline push-up', 'Hands on a sturdy chair seat against a wall. Full range, controlled.', { minTier: 'T1' }),
      r('parallette-incline', 'Parallette incline push-up', 'Parallettes on a step or low box. Neutral wrists, elbows tucked.', { minTier: 'T1' }),
      r('floor-pushup', 'Push-up (shoulder-width)', 'Hands under shoulders, not wide. Chest to a fist-height off the floor.', { minTier: 'T1' }),
      r('parallette-pushup', 'Parallette push-up (floor depth)', 'On parallettes but stop at the depth of a floor push-up.', { minTier: 'T1' }),
      r('deep-parallette', 'Deep parallette push-up', 'Lower below hand height. Slow at the bottom.', { minTier: 'T2' }),
      r('decline-pushup', 'Decline push-up', 'Feet on a chair. Body straight.', { minTier: 'T3' }),
      r('archer-pushup', 'Archer push-up', 'Shift to one arm, other arm straight out as a helper.', { minTier: 'T3', unilateral: true }),
      r('explosive-pushup', 'Explosive push-up', 'Push hard enough that the hands leave the floor. Land soft.', { minTier: 'T3' }),
    ],
  },
  vpush: {
    id: 'vpush',
    track: 'upper',
    label: 'Overhead push',
    range: [5, 12],
    step: 1,
    ladder: [
      r('band-ohp', 'Band overhead press', 'Stand on the band, press straight up, ribs down.', { minTier: 'T2', band: true }),
      r('pike-pushup', 'Pike push-up', 'Hips high, head moves forward of the hands.', { minTier: 'T2' }),
      r('elevated-pike', 'Elevated pike push-up', 'Feet on a chair, hips over shoulders.', { minTier: 'T3' }),
      r('wall-hspu', 'Wall handstand push-up', 'Partial range first. Kick up only if you are confident.', { minTier: 'T3', fallRisk: true }),
    ],
  },
  pull: {
    id: 'pull',
    track: 'upper',
    label: 'Pull',
    range: [8, 15],
    step: 1,
    ladder: [
      r('band-row', 'Band row (elbows tucked)', 'Anchor at chest height. Pull elbows back past the ribs, squeeze shoulder blades.', {
        minTier: 'T1',
        band: true,
        noAnchor: { name: 'Bent-over band row', cue: 'Stand on the band, hinge forward with a flat back, pull elbows back past the ribs.' },
      }),
      r('face-pull', 'Band face pull (to shoulder height)', 'Pull towards the face, elbows no higher than the shoulders.', {
        minTier: 'T1',
        band: true,
        noAnchor: { name: 'Band pull-apart', cue: 'Arms straight in front at chest height, pull the band apart until it touches the chest. Squeeze shoulder blades.' },
      }),
      r('single-arm-row', 'Single-arm band row', 'One arm at a time, no twisting.', {
        minTier: 'T2',
        band: true,
        unilateral: true,
        noAnchor: { name: 'Single-arm bent-over band row', cue: 'Stand on the band, one hand on your knee, row with the other. No twisting.' },
      }),
    ],
  },
  vpull: {
    id: 'vpull',
    track: 'upper',
    label: 'Overhead pull',
    range: [8, 15],
    step: 1,
    ladder: [
      r('band-pulldown', 'Band lat pulldown', 'Anchor high (door top). Kneel, pull elbows down to the ribs.', {
        minTier: 'T2',
        band: true,
        noAnchor: { name: 'Overhead band pull-apart (W pull-down)', cue: 'Band overhead, arms straight; pull it apart and down behind the head into a W. A weaker substitute until you have a door anchor.' },
      }),
      r('single-arm-pulldown', 'Single-arm band pulldown', 'One arm, full stretch at the top.', {
        minTier: 'T2',
        band: true,
        unilateral: true,
        noAnchor: { name: 'Overhead band pull-apart (W pull-down)', cue: 'Band overhead, arms straight; pull it apart and down into a W. A weaker substitute until you have a door anchor.' },
      }),
    ],
  },
  squat: {
    id: 'squat',
    track: 'lower',
    label: 'Squat',
    range: [5, 12],
    step: 1,
    ladder: [
      r('bw-squat', 'Bodyweight squat', 'Sit between the heels, chest up, full depth you own.'),
      r('split-squat', 'Split squat', 'Reps per leg. Back knee to just above the floor.', { unilateral: true }),
      r('bulgarian', 'Bulgarian split squat', 'Rear foot on a chair. Hand near a wall for balance. Reps per leg.', { unilateral: true }),
      r('bulgarian-tempo', 'Bulgarian split squat, 3-s lowering', 'Three seconds down, normal up. Reps per leg.', { unilateral: true }),
      r('deficit-bulgarian', 'Deficit Bulgarian split squat', 'Front foot on a book or step. Reps per leg.', { unilateral: true }),
      r('skater-squat', 'Skater squat', 'Rear knee to a cushion, no hands. Reps per leg.', { unilateral: true, fallRisk: true }),
      r('assisted-pistol', 'Assisted pistol squat', 'Hold a door frame. Reps per leg.', { unilateral: true }),
      r('pistol', 'Pistol squat', 'Full single-leg squat, free-standing. Reps per leg.', { unilateral: true, fallRisk: true }),
    ],
  },
  hinge: {
    id: 'hinge',
    track: 'lower',
    label: 'Hinge',
    range: [5, 12],
    step: 1,
    ladder: [
      r('glute-bridge', 'Glute bridge', 'Drive through heels, ribs down, squeeze at the top.'),
      r('sl-bridge', 'Single-leg glute bridge', 'Reps per leg.', { unilateral: true }),
      r('hip-thrust', 'Shoulder-elevated hip thrust', 'Upper back on the sofa edge, chin tucked.'),
      r('sl-hip-thrust', 'Single-leg hip thrust', 'Reps per leg.', { unilateral: true }),
      r('band-sl-hip-thrust', 'Band-resisted single-leg hip thrust', 'Band across the hips, anchored under the sofa. Reps per leg.', { unilateral: true }),
      r('sliding-curl', 'Sliding leg curl', 'Heels on a towel on a hard floor, hips up, curl in.'),
      r('sl-sliding-curl', 'Single-leg sliding curl', 'Reps per leg.', { unilateral: true }),
      r('nordic-negative', 'Nordic curl negative', 'Feet anchored, lower as slowly as you can. Catch with hands.', { fallRisk: true }),
    ],
  },
  core: {
    id: 'core',
    track: 'core',
    label: 'Core',
    range: [20, 60],
    step: 5,
    ladder: [
      r('dead-bug', 'Dead bug (seconds)', 'Low back pressed down, slow alternating limbs.', {}, 'seconds'),
      r('hollow-hold', 'Hollow hold, arms by sides', 'Low back flat, legs low as you can hold.', {}, 'seconds'),
      r('forearm-plank', 'Forearm plank', 'Elbows under shoulders, glutes squeezed.', { minTier: 'T1' }, 'seconds'),
      r('hand-plank', 'Hand plank', 'Hands under shoulders, push the floor away.', { minTier: 'T2' }, 'seconds'),
      r('hollow-rocks', 'Hollow rocks', 'Rock as one piece, no folding.', { minTier: 'T2' }, 'seconds'),
      r('l-sit', 'L-sit on parallettes (tuck first)', 'Shoulders down, legs tucked or straight.', { minTier: 'T3' }, 'seconds'),
    ],
  },
  power: {
    id: 'power',
    track: 'power',
    label: 'Power',
    range: [5, 8],
    step: 1,
    ladder: [
      r('pogo', 'Pogo hops', 'Small, stiff-ankled bounces. Quiet landings.'),
      r('squat-jump', 'Squat jump (low)', 'Quarter squat, jump, land softly back into the squat.'),
      r('broad-jump', 'Broad jump', 'Jump forward, stick the landing.', { fallRisk: true }),
      r('lateral-bound', 'Lateral bound', 'Side to side, land on one leg. Reps per side.', { fallRisk: true, unilateral: true }),
    ],
  },
};

// Equivalent-difficulty swaps. Same rung, same progression; just a different exercise for the same job.
const ALTS: Record<string, { name: string; cue: string }[]> = {
  'worktop-pushup': [{ name: 'Stair incline push-up (4th step)', cue: 'Hands on the 4th stair. Body straight, chest to the step edge.' }],
  'chair-pushup': [{ name: 'Stair incline push-up (2nd step)', cue: 'Hands on the 2nd stair. Body straight, full range.' }],
  'parallette-incline': [{ name: 'Low incline push-up (hands on a step)', cue: 'Hands on the bottom stair or a low box. Elbows tucked.' }],
  'floor-pushup': [{ name: 'Fist push-up', cue: 'On your fists (on a mat), wrists straight. Same depth as a floor push-up.' }],
  'parallette-pushup': [{ name: 'Paused push-up', cue: 'Floor push-up with a 2-second pause just above the floor.' }],
  'deep-parallette': [{ name: 'Deficit push-up on books', cue: 'Hands on two stacks of books, chest below hand height. Slow at the bottom.' }],
  'band-ohp': [{ name: 'Seated band overhead press', cue: 'Sit on the band, press straight up, ribs down.' }],
  'band-row': [{ name: 'Seated band row', cue: 'Sit with legs out, band around your feet. Pull elbows back past the ribs.' }],
  'face-pull': [
    { name: 'Band pull-apart', cue: 'Arms straight at chest height, pull the band apart to the chest. Squeeze shoulder blades.' },
    { name: 'Bent-over band reverse fly', cue: 'Stand on the band, hinge forward, raise straight-ish arms out to the sides.' },
  ],
  'single-arm-row': [{ name: 'Single-arm seated band row', cue: 'Sit, band around your feet, row one arm at a time. No twisting.' }],
  'bw-squat': [{ name: 'Box squat to a chair', cue: 'Sit back to just touch a chair, stand without rocking.' }],
  'split-squat': [
    { name: 'Reverse lunge', cue: 'Step back, back knee to just above the floor, drive up through the front foot. Reps per leg.' },
    { name: 'Step-up (knee height)', cue: 'Whole foot on the step, drive up without pushing off the back leg. Reps per leg.' },
  ],
  bulgarian: [{ name: 'Front-foot-elevated reverse lunge', cue: 'Front foot on a step, step back deep. Reps per leg.' }],
  'bulgarian-tempo': [{ name: 'Bulgarian split squat, 2-s pause', cue: 'Pause 2 seconds at the bottom. Reps per leg.' }],
  'assisted-pistol': [{ name: 'Pistol to a chair', cue: 'Single-leg sit down to a chair, stand back up. Reps per leg.' }],
  'glute-bridge': [{ name: 'Frog pump', cue: 'Soles of the feet together, knees out, drive hips up.' }],
  'sl-bridge': [{ name: 'Marching glute bridge', cue: 'Hold the bridge, lift one foot at a time without the hips dropping. Reps per leg.' }],
  'hip-thrust': [{ name: 'Glute bridge, 3-s hold', cue: 'Squeeze 3 seconds at the top of every rep.' }],
  'sl-hip-thrust': [{ name: 'Single-leg Romanian deadlift (slow)', cue: 'Hinge on one leg, back flat, reach towards the floor. Hand near a wall if needed. Reps per leg.' }],
  'sliding-curl': [{ name: 'Bridge walk-out', cue: 'From a bridge, walk the heels out a few steps and back. Hips stay up.' }],
  'dead-bug': [{ name: 'Bird dog (slow)', cue: 'On all fours, reach opposite arm and leg, no rocking. Alternate for the time.' }],
  'forearm-plank': [{ name: 'Bear hold', cue: 'On hands and toes, knees hovering an inch off the floor, back flat.' }],
  'hand-plank': [{ name: 'Side plank (alternate sides each set)', cue: 'Elbow under shoulder, body in a straight line.' }],
  'l-sit': [{ name: 'Tuck sit on the floor (hands on books)', cue: 'Press down through the hands, lift the hips and feet.' }],
  pogo: [{ name: 'Line hops (side to side)', cue: 'Quick, small hops over a line. Quiet landings.' }],
  'squat-jump': [{ name: 'Split jump (low)', cue: 'From a split stance, jump and switch legs. Land soft.' }],
  'lateral-bound': [{ name: 'Skater hops (stick each landing)', cue: 'Hop side to side, hold each landing for a second. Reps per side.' }],
};
for (const spec of Object.values(SLOTS)) for (const rung of spec.ladder) if (ALTS[rung.id]) rung.alts = ALTS[rung.id];

export interface Variant {
  name: string;
  cue: string;
  /** This is the anchor-free fallback for a door-anchor exercise. */
  noAnchor?: boolean;
}

/** The ways to do a rung: the default (or its anchor-free version), then equivalent swaps. */
export function variantsFor(rung: Rung, doorAnchor: boolean): Variant[] {
  const base: Variant = rung.noAnchor && !doorAnchor ? { ...rung.noAnchor, noAnchor: true } : { name: rung.name, cue: rung.cue };
  return [base, ...(rung.alts ?? []).filter((a) => a.name !== base.name)];
}

export function chosenVariant(rung: Rung, doorAnchor: boolean, swaps: Record<string, string> | undefined): Variant {
  const vs = variantsFor(rung, doorAnchor);
  return vs.find((v) => v.name === swaps?.[rung.id]) ?? vs[0];
}

export const UPPER_SLOTS: SlotId[] = ['push', 'vpush', 'pull', 'vpull'];

export function ladder(slot: SlotId): Rung[] {
  return SLOTS[slot].ladder;
}

/** Is this rung currently allowed given the shoulder tier and whether the shoulder track is active? */
export function rungAllowed(rung: Rung, tier: Tier, shoulderActive: boolean): boolean {
  const order: Tier[] = ['T1', 'T2', 'T3'];
  const t = shoulderActive ? tier : 'T3';
  if (rung.minTier && order.indexOf(rung.minTier) > order.indexOf(t)) return false;
  if (rung.fallRisk && order.indexOf(t) < 1) return false; // landings/falls from T2
  return true;
}

/** Highest allowed rung index at or below `idx` (falls back to 0). */
export function clampRung(slot: SlotId, idx: number, tier: Tier, shoulderActive: boolean): number {
  const lad = ladder(slot);
  for (let i = Math.min(idx, lad.length - 1); i >= 0; i--) {
    if (rungAllowed(lad[i], tier, shoulderActive)) return i;
  }
  return 0;
}

/** Next allowed rung above idx, or -1. Skips locked rungs (e.g. fall-risk ones) so legs keep progressing. */
export function nextAllowedRung(slot: SlotId, idx: number, tier: Tier, shoulderActive: boolean): number {
  const lad = ladder(slot);
  for (let i = idx + 1; i < lad.length; i++) {
    if (rungAllowed(lad[i], tier, shoulderActive)) return i;
  }
  return -1;
}

export function prevAllowedRung(slot: SlotId, idx: number, tier: Tier, shoulderActive: boolean): number {
  for (let i = idx - 1; i >= 0; i--) {
    if (rungAllowed(ladder(slot)[i], tier, shoulderActive)) return i;
  }
  return -1;
}

// ---------- Warm-up, rehab, conditioning content ----------

export interface TimedItem {
  name: string;
  cue: string;
  seconds?: number; // timed item
  reps?: string; // rep-based item, free text e.g. "8 each side"
  perSide?: boolean;
}

export const WARMUP_GENERAL: TimedItem[] = [
  { name: 'March / jog on the spot', cue: 'Easy, getting warm.', seconds: 45 },
  { name: 'Jumping jacks (or step jacks)', cue: 'Step them if landing feels off.', seconds: 40 },
  { name: 'Skips on the spot', cue: 'Light and springy.', seconds: 35 },
];

export function warmupDynamic(tier: Tier, shoulderActive: boolean, injured: 'L' | 'R' = 'L'): TimedItem[] {
  const items: TimedItem[] = [
    { name: 'Leg swings, front-back and side', cue: 'Hold something for balance.', reps: '8 each way, each leg' },
    { name: "World's greatest stretch", cue: 'Lunge, elbow to instep, rotate open.', reps: '4 each side' },
    { name: 'Hip circles', cue: 'Big slow circles.', reps: '6 each way' },
    { name: 'Supported single-leg stand', cue: 'Hand hovering near a wall. Doubles as balance work.', seconds: 60, perSide: true },
  ];
  const high = !shoulderActive || tier !== 'T1';
  items.splice(3, 0, {
    name: high ? 'Arm circles' : 'Arm circles, below shoulder height',
    cue: high ? 'Small to big.' : `Keep the ${injured === 'L' ? 'left' : 'right'} arm below shoulder height for now.`,
    reps: '10 each way',
  });
  return items;
}

/** Shoulder rehab block (~5 min). Wording names the injured side. */
export function rehabBlock(tier: Tier, injured: 'L' | 'R'): TimedItem[] {
  const side = injured === 'L' ? 'left' : 'right';
  const other = injured === 'L' ? 'right' : 'left';
  const t1 = tier === 'T1';
  return [
    {
      name: 'Wall slides (flexion)',
      cue: t1
        ? `Forearms on the wall, slide up slowly to a mild stretch only. Watch the ${side} arm keeps pace.`
        : 'Slide to full overhead, ribs down.',
      reps: '8–10 slow',
    },
    {
      name: 'Broomstick flexion + external rotation',
      cue: t1
        ? `Lying down, the ${other} arm helps the ${side} arm overhead with a stick; then elbows tucked, push the ${side} hand outwards.`
        : `Same, and progress external rotation with the ${side} elbow out at 45°.`,
      reps: '8 each',
    },
    {
      name: 'Band external rotation',
      cue: t1
        ? 'Band between both hands, elbows tucked to your sides (towel under the arm), rotate the forearms outwards. No anchor needed.'
        : 'Same with a heavier band; or anchored at 90° elbow height if comfortable.',
      reps: '2 × 12–15 each arm',
      perSide: true,
    },
    {
      name: t1 ? 'Scapular retraction + depression hold' : 'Prone Y / T / W raises',
      cue: t1 ? 'Shoulder blades back and down, hold 5 s.' : 'Face down on the floor, thumbs up, lift arms into Y, then T, then W.',
      reps: t1 ? '5 × 5 s' : '6 each',
    },
    {
      name: 'Push-up plus',
      cue: t1 ? 'Against the wall: at the end of the push, spread shoulder blades apart.' : 'Incline or floor, push-up plus.',
      reps: '10',
    },
    {
      name: 'Thoracic open book',
      cue: 'Side-lying, knees bent, rotate the top arm open.',
      reps: '6 each side',
    },
    {
      name: 'Doorway pec stretch',
      cue: t1 ? 'Arms LOW (below 60°), gentle, mild stretch only.' : 'Elbows at shoulder height, gentle.',
      seconds: 60,
    },
    ...(t1
      ? []
      : [
          {
            name: 'Towel internal rotation (hand behind back)',
            cue: `${other[0].toUpperCase() + other.slice(1)} hand pulls a towel up, drawing the ${side} hand up the back. Mild stretch.`,
            seconds: 60,
          },
        ]),
  ];
}

export const REHAB_RULE = 'Mild stretch only. Never more than 2–3/10 discomfort, and it must settle within minutes.';

/** Express rehab essentials (~2 min). */
export function rehabEssentials(tier: Tier, injured: 'L' | 'R'): TimedItem[] {
  return rehabBlock(tier, injured).filter((i) => i.name.startsWith('Wall slides') || i.name.startsWith('Band external'));
}

/** Permanent shoulder-health block after resolution (~2 min). */
export const SHOULDER_HEALTH: TimedItem[] = [
  { name: 'Band external rotation', cue: 'Band between both hands, elbows at your sides, rotate out. Controlled.', reps: '12' },
  { name: 'Band pull-aparts', cue: 'Straight arms, squeeze shoulder blades.', reps: '15' },
  { name: 'Prone Y / T raises', cue: 'Thumbs up, slow.', reps: '6 each' },
];

export interface CondMove {
  name: string;
  target: string;
  /** Reps for one EMOM minute (about 35–40 s of work). */
  emom?: string;
  arms: 'none' | 'incline' | 'step_back' | 'full';
  impact: boolean;
}

export const COND_BLOCKS: { name: string; moves: CondMove[] }[] = [
  {
    name: 'Legs / engine',
    moves: [
      { name: 'Low squat jumps', target: '20', emom: '12', arms: 'none', impact: true },
      { name: 'Alternating reverse lunges', target: '20', emom: '16', arms: 'none', impact: false },
      { name: 'High knees', target: '30', emom: '40', arms: 'none', impact: true },
      { name: 'Step-ups (fast)', target: '20', emom: '16', arms: 'none', impact: false },
    ],
  },
  {
    name: 'Whole body',
    moves: [
      { name: 'Step-back burpees (no drop to the floor)', target: '10', emom: '8', arms: 'step_back', impact: false },
      { name: 'Skater hops', target: '20', emom: '16', arms: 'none', impact: true },
      { name: 'Parallette incline push-ups', target: '≤ half your strength target', emom: '≤ half your strength target', arms: 'incline', impact: false },
      { name: 'Mountain climbers', target: '20', emom: '30', arms: 'step_back', impact: false },
    ],
  },
  {
    name: 'Low impact',
    moves: [
      { name: 'Squat to calf raise', target: '20', emom: '15', arms: 'none', impact: false },
      { name: 'Lateral lunges', target: '20', emom: '14', arms: 'none', impact: false },
      { name: 'Fast step-ups', target: '30', emom: '20', arms: 'none', impact: false },
      { name: 'Fast feet', target: '30 s', emom: '30 s', arms: 'none', impact: false },
    ],
  },
];

/** Moves allowed in conditioning given the shoulder state. Replacements keep blocks leg-dominant. */
export function condMovesFor(blockIdx: number, armsAllowed: 'none' | 'step_back' | 'full'): CondMove[] {
  const block = COND_BLOCKS[blockIdx % COND_BLOCKS.length];
  return block.moves.map((m) => {
    if (m.arms === 'none' || m.arms === 'incline') return m;
    if (m.arms === 'step_back' && armsAllowed !== 'none') return m;
    return { name: 'Bodyweight squats (fast)', target: '20', emom: '15', arms: 'none', impact: false };
  });
}

export const COND_FORMATS: Exclude<CondFormat, 'benchmark'>[] = ['intervals', 'emom', 'amrap'];

export const FORMAT_INFO: Record<CondFormat, { title: string; how: string }> = {
  intervals: { title: 'Intervals', how: 'Blocks of hard work with easy recovery between. Cycle through the moves for the whole block.' },
  emom: { title: 'EMOM: every minute on the minute', how: 'At the start of each minute, do the reps shown, then rest for what is left of the minute. If you can no longer finish with about 15 s to spare, drop the reps.' },
  amrap: { title: 'AMRAP: as many rounds as possible', how: 'Work through the circuit at a hard but steady pace until the clock stops. Count your full rounds.' },
  benchmark: { title: 'Benchmark: 10-minute AMRAP', how: 'The same workout every 6 weeks, so you can see your fitness change. Hard but steady: you should be able to keep moving the whole 10 minutes. Count rounds plus extra reps.' },
};

/** The benchmark is legs-only so it stays identical whatever the shoulder is doing. */
export const BENCHMARK = {
  seconds: 600,
  everyDays: 42,
  moves: [
    { name: 'Low squat jumps', target: '10', arms: 'none', impact: true },
    { name: 'Alternating reverse lunges', target: '10', arms: 'none', impact: false },
    { name: 'Step-ups (fast)', target: '10', arms: 'none', impact: false },
    { name: 'High knees', target: '20', arms: 'none', impact: true },
  ] as CondMove[],
  repsPerRound: 50,
};

export const CONDITIONING_HONESTY = [
  'What this session does: hard intervals of 2+ minutes improve aerobic fitness, and circuit training raises VO2max by about 6% on average in studies.',
  "What it doesn't do: once a week is the thin end of the evidence. It should hold and modestly improve your fitness, but it isn't dedicated cardio training.",
  'The single biggest longevity upgrade outside this app: two brisk 30-minute walks or bike rides a week. Cardio fitness is the strongest predictor of how long people live.',
];

export const STOP_SIGNS =
  'Stop upper-body work and see your doctor if you notice: sharp pain at the fracture site, a new click/grind/step there, new swelling or bruising, pins and needles down the arm, or pain at rest or at night.';

export function tierLabel(t: Tier): string {
  return t === 'T1' ? 'Level 1 · mid-range' : t === 'T2' ? 'Level 2 · full range' : 'Level 3 · unrestricted';
}

export const TIER_ADDS: Record<Tier, string> = {
  T1: 'Push-ups to floor depth, band rows and face pulls to shoulder height, forearm plank.',
  T2: 'Adds overhead work (pike push-up, band press, band pulldown), hand plank, step-back burpees, deep parallette push-ups, broad jumps and unsupported balance.',
  T3: 'Adds decline/archer/explosive push-ups, handstand work, dips (last, optional), L-sit and full burpees.',
};

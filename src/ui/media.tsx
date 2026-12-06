// Exercise demos. Photos: free-exercise-db (public domain, Unlicense), github.com/yuhonas/free-exercise-db,
// bundled under public/ex/<id>/{0,1}.jpg and alternated as a two-frame animation. Only mapped where the
// photo genuinely shows our movement; everything gets a "watch a demo" search link.

import { useEffect, useState } from 'preact/hooks';

const MEDIA: Record<string, string> = {
  'Worktop incline push-up': 'Incline_Push-Up',
  'Chair incline push-up': 'Incline_Push-Up',
  'Parallette incline push-up': 'Incline_Push-Up',
  'Stair incline push-up (4th step)': 'Incline_Push-Up',
  'Stair incline push-up (2nd step)': 'Incline_Push-Up',
  'Low incline push-up (hands on a step)': 'Incline_Push-Up',
  'Parallette incline push-ups': 'Incline_Push-Up',
  'Push-up (shoulder-width)': 'Pushups',
  'Parallette push-up (floor depth)': 'Pushups',
  'Paused push-up': 'Pushups',
  'Fist push-up': 'Pushups',
  'Decline push-up': 'Decline_Push-Up',
  'Explosive push-up': 'Plyo_Push-up',
  'Wall handstand push-up': 'Handstand_Push-Ups',
  'Band overhead press': 'Shoulder_Press_-_With_Bands',
  'Band pull-apart': 'Band_Pull_Apart',
  'Band pull-aparts': 'Band_Pull_Apart',
  'Bent-over band reverse fly': 'Back_Flyes_-_With_Bands',
  'Bodyweight squat': 'Bodyweight_Squat',
  'Bodyweight squats (fast)': 'Bodyweight_Squat',
  'Split squat': 'Split_Squats',
  'Reverse lunge': 'Bodyweight_Walking_Lunge',
  'Alternating reverse lunges': 'Bodyweight_Walking_Lunge',
  'Glute bridge': 'Butt_Lift_Bridge',
  'Glute bridge, 3-s hold': 'Butt_Lift_Bridge',
  'Single-leg glute bridge': 'Single_Leg_Glute_Bridge',
  'Nordic curl negative': 'Natural_Glute_Ham_Raise',
  'Dead bug (seconds)': 'Dead_Bug',
  'Forearm plank': 'Plank',
  'Side plank (alternate sides each set)': 'Side_Bridge',
  'Squat jump (low)': 'Freehand_Jump_Squat',
  'Low squat jumps': 'Freehand_Jump_Squat',
  'Lateral bound': 'Lateral_Bound',
  'Skips on the spot': 'Fast_Skipping',
  "World's greatest stretch": 'Worlds_Greatest_Stretch',
  'Hip circles': 'Standing_Hip_Circles',
  'Arm circles': 'Arm_Circles',
  'Arm circles, below shoulder height': 'Arm_Circles',
  'Band external rotation': 'External_Rotation_with_Band',
  'Mountain climbers': 'Mountain_Climbers',
  'Step-ups (fast)': 'Step-up_with_Knee_Raise',
  'Fast step-ups': 'Step-up_with_Knee_Raise',
  'Step-up (knee height)': 'Step-up_with_Knee_Raise',
};

export const mediaFor = (name: string): string | undefined => MEDIA[name];

export function demoSearchUrl(name: string): string {
  const q = name.replace(/\(.*?\)/g, '').replace(/[,·]/g, ' ').trim();
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${q} exercise`)}`;
}

/** Two-frame animation (if we have photos) + a link to video demos. */
export function Demo({ name }: { name: string }) {
  const id = mediaFor(name);
  const [frame, setFrame] = useState(0);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (!id || !open) return;
    const t = setInterval(() => setFrame((f) => 1 - f), 1100);
    return () => clearInterval(t);
  }, [id, open]);
  return (
    <div class="demo">
      {id && open && <img src={`./ex/${id}/${frame}.jpg`} alt={`${name} demonstration`} onClick={() => setOpen(false)} />}
      <div class="row gap small">
        {id && (
          <button class="link" onClick={() => setOpen(!open)}>
            {open ? 'Hide picture' : 'Show picture'}
          </button>
        )}
        <a href={demoSearchUrl(name)} target="_blank" rel="noopener noreferrer">
          Watch a demo ↗
        </a>
      </div>
    </div>
  );
}

/** Preload both frames of everything a session will show, so pictures work offline mid-workout. */
export function preloadDemos(names: string[]): void {
  for (const n of new Set(names)) {
    const id = MEDIA[n];
    if (id) for (const f of [0, 1]) new Image().src = `./ex/${id}/${f}.jpg`;
  }
}

import { useMemo, useState } from 'preact/hooks';
import { SLOTS, STOP_SIGNS, CONDITIONING_HONESTY } from '../engine/content';
import { buildSteps, type Step } from '../engine/steps';
import type { EngineState, ExerciseLog, PainBin, SessionLog, SessionPlan } from '../engine/types';
import type { InProgress } from '../store';
import { buzz, fmt, unlockAudio, useCountdown, useWakeLock } from './device';

export function initLog(plan: SessionPlan, id: string): SessionLog {
  return {
    id,
    date: plan.date,
    kind: plan.kind,
    express: plan.express,
    roughDay: plan.roughDay,
    rehabDone: false,
    overallRating: null,
    exercises: plan.exercises.map<ExerciseLog>((p) => ({
      slot: p.slot,
      lastSetRIR: null,
      shoulderDuring: null,
      pain: false,
      sets: Array.from({ length: p.sets }).flatMap((_, i) =>
        p.sideTargets
          ? (['L', 'R'] as const).map((side) => ({ target: p.sideTargets![side], done: p.sideTargets![side], side, idx: i }))
          : [{ target: p.isProbe ? 0 : p.target, done: p.isProbe ? (p.unit === 'seconds' ? 30 : 10) : p.target, idx: i }],
      ) as any,
    })),
    conditioning: plan.conditioning ? { blocksDone: 0, blocksPlanned: plan.conditioning.blocks, rating: 3 } : undefined,
  };
}

interface Props {
  ip: InProgress;
  engine: EngineState;
  onChange: (ip: InProgress) => void;
  onFinish: (log: SessionLog) => void;
  onAbandon: () => void;
}

export function Runner({ ip, engine, onChange, onFinish, onAbandon }: Props) {
  const steps = useMemo(() => buildSteps(ip.plan, engine), [ip.plan]);
  const [restEnd, setRestEnd] = useState<number | null>(null);
  useWakeLock(true);
  const idx = ip.stepIdx;
  const done = idx >= steps.length;

  const setLog = (log: SessionLog) => onChange({ ...ip, log });
  const go = (n: number) => {
    // skip set steps for exercises stopped early
    let k = n;
    while (k < steps.length) {
      const st = steps[k];
      if (st.type === 'set' && ip.log.exercises[st.ex].stoppedEarly) k++;
      else break;
    }
    onChange({ ...ip, stepIdx: k, log: { ...ip.log, rehabDone: ip.log.rehabDone || steps.slice(0, k).some((s) => s.group === 'Shoulder rehab') } });
  };

  const progress = Math.round((Math.min(idx, steps.length) / steps.length) * 100);

  return (
    <div class="runner">
      <div class="runner-top">
        <button class="ghost" onClick={() => (confirm('Leave this session? Progress so far is kept until you start a new one.') ? onAbandon() : null)}>
          ✕
        </button>
        <div class="bar">
          <div style={{ width: `${progress}%` }} />
        </div>
        <span class="muted small">{done ? 'Finish' : steps[idx].group}</span>
      </div>
      {restEnd !== null && <RestBanner endAt={restEnd} onDone={() => setRestEnd(null)} onSkip={() => setRestEnd(null)} />}
      {done ? (
        <EndForm plan={ip.plan} log={ip.log} engine={engine} onSave={onFinish} onBack={() => go(steps.length - 1)} />
      ) : (
        <StepView
          key={idx}
          step={steps[idx]}
          plan={ip.plan}
          log={ip.log}
          engine={engine}
          setLog={setLog}
          onNext={(rest?: number) => {
            if (rest && rest > 0) setRestEnd(Date.now() + rest * 1000);
            go(idx + 1);
          }}
          onPrev={idx > 0 ? () => go(idx - 1) : undefined}
        />
      )}
    </div>
  );
}

function RestBanner({ endAt, onDone, onSkip }: { endAt: number; onDone: () => void; onSkip: () => void }) {
  const left = useCountdown(endAt, onDone);
  return (
    <div class="rest">
      <span>Rest</span>
      <strong class="big-num">{fmt(left)}</strong>
      <button class="ghost" onClick={onSkip}>
        Skip
      </button>
    </div>
  );
}

function Timer({ seconds, label = 'Start', onDone }: { seconds: number; label?: string; onDone?: () => void }) {
  const [end, setEnd] = useState<number | null>(null);
  const left = useCountdown(end, onDone);
  return (
    <div class="timer">
      <div class="big-num">{fmt(end === null ? seconds : left)}</div>
      {end === null ? (
        <button
          class="primary"
          onClick={() => {
            unlockAudio();
            setEnd(Date.now() + seconds * 1000);
          }}
        >
          {label}
        </button>
      ) : (
        <button class="ghost" onClick={() => setEnd(null)}>
          Reset
        </button>
      )}
    </div>
  );
}

interface StepProps {
  step: Step;
  plan: SessionPlan;
  log: SessionLog;
  engine: EngineState;
  setLog: (l: SessionLog) => void;
  onNext: (rest?: number) => void;
  onPrev?: () => void;
}

function StepView(p: StepProps) {
  const { step } = p;
  const nav = (
    <div class="row gap">
      {p.onPrev && (
        <button class="ghost" onClick={p.onPrev}>
          Back
        </button>
      )}
    </div>
  );
  if (step.type === 'info')
    return (
      <div class="card">
        <h2>{step.title}</h2>
        {step.lines.map((l) => (
          <p>{l}</p>
        ))}
        <button class="primary wide" onClick={() => (unlockAudio(), p.onNext())}>
          Continue
        </button>
        {nav}
      </div>
    );
  if (step.type === 'item') {
    const it = step.item;
    return (
      <div class="card">
        <p class="muted small">{step.group}</p>
        <h2>{it.name}</h2>
        <p>{it.cue}</p>
        {it.reps && <p class="target">{it.reps}</p>}
        {it.seconds && <Timer seconds={it.seconds} onDone={() => buzz(100)} />}
        <button class="primary wide" onClick={() => (unlockAudio(), p.onNext())}>
          Done
        </button>
        {nav}
      </div>
    );
  }
  if (step.type === 'block') return <BlockView {...p} step={step} />;
  return <SetView {...p} step={step} />;
}

function BlockView(p: StepProps & { step: Extract<Step, { type: 'block' }> }) {
  const { step } = p;
  const [phase, setPhase] = useState<'ready' | 'work' | 'rest'>('ready');
  const [end, setEnd] = useState<number | null>(null);
  const left = useCountdown(end, () => {
    if (phase === 'work') {
      const c = p.log.conditioning!;
      p.setLog({ ...p.log, conditioning: { ...c, blocksDone: Math.max(c.blocksDone, step.block) } });
      if (step.restSec > 0) {
        setPhase('rest');
        setEnd(Date.now() + step.restSec * 1000);
      } else p.onNext();
    } else if (phase === 'rest') p.onNext();
  });
  return (
    <div class="card">
      <p class="muted small">
        {step.group} · block {step.block} of {step.of} · {step.blockName}
      </p>
      <h2>{phase === 'rest' ? 'Easy — recover' : `${fmt(step.workSec)} hard`}</h2>
      <p class="muted">Cycle through these for the whole block. Hard: about 8/10 breathing — a few words, not a sentence.</p>
      <ul class="moves">
        {step.moves.map((m) => (
          <li>
            <strong>{m.name}</strong> <span class="muted">× {m.target}</span>
          </li>
        ))}
      </ul>
      <p class="small note">If a rep gets ugly, switch to squats or step-ups for the rest of the block. That still counts.</p>
      <div class="big-num">{fmt(end === null ? step.workSec : left)}</div>
      {phase === 'ready' ? (
        <button
          class="primary wide"
          onClick={() => {
            unlockAudio();
            setPhase('work');
            setEnd(Date.now() + step.workSec * 1000);
          }}
        >
          Start block
        </button>
      ) : (
        <button class="ghost wide" onClick={() => p.onNext()}>
          Skip ahead
        </button>
      )}
      {p.onPrev && phase === 'ready' && (
        <button class="ghost" onClick={p.onPrev}>
          Back
        </button>
      )}
    </div>
  );
}

const RIR_LABELS = ['0', '1', '2', '3', '4+'];
const PAIN_LABELS: [PainBin, string][] = [
  [0, '0'],
  [1, '1–2'],
  [2, '3–4'],
  [3, '5+'],
];

function SetView(p: StepProps & { step: Extract<Step, { type: 'set' }> }) {
  const { step, plan, log, engine } = p;
  const pres = plan.exercises[step.ex];
  const exLog = log.exercises[step.ex];
  const spec = SLOTS[pres.slot];
  const upperActive = spec.track === 'upper' && engine.shoulder.active;
  const [asked, setAsked] = useState(false);
  const entries = (exLog.sets as any[]).map((s, i) => ({ s, i })).filter(({ s }) => s.idx === step.set);
  const unit = pres.unit === 'seconds' ? 's' : 'reps';
  const injured = engine.shoulder.injuredSide;

  const setDone = (i: number, v: number) => {
    const sets = (exLog.sets as any[]).map((s, j) => (j === i ? { ...s, done: Math.max(0, v) } : s));
    const exercises = log.exercises.map((e, j) => (j === step.ex ? { ...e, sets } : e));
    p.setLog({ ...log, exercises });
  };
  const setEx = (patch: Partial<ExerciseLog>) => p.setLog({ ...log, exercises: log.exercises.map((e, j) => (j === step.ex ? { ...e, ...patch } : e)) });

  const finish = () => {
    if (step.lastOfExercise && !asked) {
      setAsked(true);
      return;
    }
    p.onNext(step.restAfter);
  };
  const stopForToday = () => {
    const sets = (exLog.sets as any[]).filter((s) => s.idx <= step.set);
    setEx({ shoulderDuring: 3, stoppedEarly: true, sets });
  };

  return (
    <div class="card">
      <p class="muted small">
        {spec.label} · {pres.isProbe ? 'probe set' : `set ${step.set + 1} of ${pres.sets}`}
        {pres.bandStep !== undefined ? ` · band tension ${pres.bandStep}` : ''}
      </p>
      <h2>{pres.rungName}</h2>
      <p>{pres.cue}</p>
      {pres.notes.map((n) => (
        <p class="note small">{n}</p>
      ))}
      {entries.map(({ s, i }) => (
        <div class="setrow">
          <div>
            {s.side && <span class={`side ${s.side === injured ? 'injured' : ''}`}>{s.side === 'L' ? 'Left' : 'Right'}{s.side === injured ? ' (injured side)' : ''}</span>}
            {!pres.isProbe && (
              <div class="muted small">
                target {s.target} {unit}
              </div>
            )}
          </div>
          <div class="stepper">
            <button onClick={() => setDone(i, s.done - (pres.unit === 'seconds' ? 5 : 1))}>−</button>
            <span class="big-num small-num">{s.done}</span>
            <button onClick={() => setDone(i, s.done + (pres.unit === 'seconds' ? 5 : 1))}>+</button>
          </div>
        </div>
      ))}
      {pres.unit === 'seconds' && !asked && <Timer seconds={pres.isProbe ? 60 : pres.target} label="Start hold" />}

      {asked && (
        <div class="questions">
          <p>
            <strong>How many more could you have done?</strong>
          </p>
          <div class="chips">
            {RIR_LABELS.map((l, r) => (
              <button class={exLog.lastSetRIR === r ? 'chip on' : 'chip'} onClick={() => setEx({ lastSetRIR: r })}>
                {l}
              </button>
            ))}
          </div>
          {upperActive && (
            <>
              <p>
                <strong>Shoulder during that (out of 10)?</strong>
              </p>
              <div class="chips">
                {PAIN_LABELS.map(([b, l]) => (
                  <button class={exLog.shoulderDuring === b ? 'chip on' : 'chip'} onClick={() => (b === 3 ? stopForToday() : setEx({ shoulderDuring: b }))}>
                    {l}
                  </button>
                ))}
              </div>
              {exLog.shoulderDuring === 3 && <p class="warn">Stop this exercise for today. It'll be one step easier next time. {STOP_SIGNS}</p>}
            </>
          )}
        </div>
      )}
      <button class="primary wide" onClick={finish}>
        {step.lastOfExercise && !asked ? 'Done' : step.restAfter ? `Next · rest ${step.restAfter}s` : 'Next'}
      </button>
      {p.onPrev && (
        <button class="ghost" onClick={p.onPrev}>
          Back
        </button>
      )}
    </div>
  );
}

function EndForm({ plan, log, onSave, onBack }: { plan: SessionPlan; log: SessionLog; engine: EngineState; onSave: (l: SessionLog) => void; onBack: () => void }) {
  const [rating, setRating] = useState<number | null>(log.overallRating);
  const [hurt, setHurt] = useState<boolean | null>(null);
  const [painSlots, setPainSlots] = useState<string[]>([]);
  const ratings = ['Easy', 'Comfortable', 'Hard — about right', 'Very hard', "Couldn't finish"];
  const save = () => {
    const exercises = log.exercises.map((e) => ({ ...e, pain: painSlots.includes(e.slot) }));
    const cond = log.conditioning ? { ...log.conditioning, rating: rating ?? 3 } : undefined;
    onSave({ ...log, overallRating: rating, exercises, conditioning: cond });
  };
  return (
    <div class="card">
      <h2>Overall, how hard was that?</h2>
      <div class="stack">
        {ratings.map((l, i) => (
          <button class={rating === i + 1 ? 'chip on wide' : 'chip wide'} onClick={() => setRating(i + 1)}>
            {i + 1} · {l}
          </button>
        ))}
      </div>
      {plan.exercises.length > 0 && (
        <>
          <h3>Did anything hurt — not just effort?</h3>
          <div class="chips">
            <button class={hurt === false ? 'chip on' : 'chip'} onClick={() => (setHurt(false), setPainSlots([]))}>
              No
            </button>
            <button class={hurt ? 'chip on' : 'chip'} onClick={() => setHurt(true)}>
              Yes
            </button>
          </div>
          {hurt && (
            <div class="chips">
              {plan.exercises.map((e) => (
                <button class={painSlots.includes(e.slot) ? 'chip on' : 'chip'} onClick={() => setPainSlots((x) => (x.includes(e.slot) ? x.filter((y) => y !== e.slot) : [...x, e.slot]))}>
                  {e.rungName}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {plan.kind === 'CONDITIONING' && <p class="note small">{CONDITIONING_HONESTY[2]}</p>}
      <button class="primary wide" disabled={rating === null} onClick={save}>
        Save session
      </button>
      <button class="ghost" onClick={onBack}>
        Back
      </button>
    </div>
  );
}

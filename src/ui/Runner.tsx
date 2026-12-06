import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { BENCHMARK, SLOTS, STOP_SIGNS, CONDITIONING_HONESTY, ladder, variantsFor, type CondMove } from '../engine/content';
import { buildSteps, type Step } from '../engine/steps';
import type { EngineState, ExerciseLog, PainBin, SessionLog, SessionPlan } from '../engine/types';
import type { InProgress } from '../store';
import { buzz, fmt, say, unlockAudio, useCountdown, useLeadIn, useWakeLock } from './device';
import { Demo, demoSearchUrl, preloadDemos } from './media';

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
  /** Swap exercise `ex` to the named variant (remembered for next time). */
  onSwap: (ex: number, variant: string) => void;
}

export function Runner({ ip, engine, onChange, onFinish, onAbandon, onSwap }: Props) {
  const steps = useMemo(() => buildSteps(ip.plan, engine), [ip.plan]);
  useEffect(() => {
    const names: string[] = [];
    for (const st of steps) {
      if (st.type === 'item') names.push(st.item.name);
      else if (st.type === 'set') names.push(ip.plan.exercises[st.ex].rungName);
      else if (st.type !== 'info') st.moves.forEach((m) => names.push(m.name));
    }
    preloadDemos(names);
  }, [steps]);
  const [restEnd, setRestEnd] = useState<number | null>(null);
  useWakeLock(true);
  const idx = ip.stepIdx;
  const done = idx >= steps.length;

  // Several updates can happen in one tap (save a score, then move on). Compose them on the latest
  // state rather than on this render's `ip`, or the second update silently drops the first.
  const latest = useRef(ip);
  latest.current = ip;
  const commit = (next: InProgress) => {
    latest.current = next;
    onChange(next);
  };
  const setLog = (log: SessionLog) => commit({ ...latest.current, log });
  const go = (n: number) => {
    const ip = latest.current;
    // skip set steps for exercises stopped early
    let k = n;
    while (k < steps.length) {
      const st = steps[k];
      if (st.type === 'set' && ip.log.exercises[st.ex].stoppedEarly) k++;
      else break;
    }
    commit({ ...ip, stepIdx: k, log: { ...ip.log, rehabDone: ip.log.rehabDone || steps.slice(0, k).some((s) => s.group === 'Shoulder rehab') } });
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
          onSwap={onSwap}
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
  const left = useCountdown(endAt, onDone, { count: 5, endWord: 'Go' });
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
  const left = useCountdown(end, onDone, { count: seconds >= 15 ? 5 : 3, endWord: 'Done' });
  const lead = useLeadIn((t) => setEnd(t + seconds * 1000));
  return (
    <div class="timer">
      <div class={lead.leading ? 'big-num lead' : 'big-num'}>{lead.leading ? lead.leadLeft : fmt(end === null ? seconds : left)}</div>
      {end === null && !lead.leading ? (
        <button class="primary" onClick={lead.begin}>
          {label}
        </button>
      ) : (
        <button class="ghost" onClick={() => (lead.cancel(), setEnd(null))}>
          Reset
        </button>
      )}
    </div>
  );
}

/** Move list for conditioning, each with a demo link. */
function MoveList({ moves, emom = false, current = -1 }: { moves: CondMove[]; emom?: boolean; current?: number }) {
  return (
    <ul class="moves">
      {moves.map((m, i) => (
        <li class={i === current ? 'current' : ''}>
          <strong>{m.name}</strong> <span class="muted">× {emom ? m.emom ?? m.target : m.target}</span>{' '}
          <a class="small" href={demoSearchUrl(m.name)} target="_blank" rel="noopener noreferrer">
            demo ↗
          </a>
        </li>
      ))}
    </ul>
  );
}

interface StepProps {
  step: Step;
  plan: SessionPlan;
  log: SessionLog;
  engine: EngineState;
  setLog: (l: SessionLog) => void;
  onSwap: (ex: number, variant: string) => void;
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
        <Demo name={it.name} />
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
  if (step.type === 'emom') return <EmomView {...p} step={step} />;
  if (step.type === 'amrap') return <AmrapView {...p} step={step} />;
  return <SetView {...p} step={step} />;
}

function BlockView(p: StepProps & { step: Extract<Step, { type: 'block' }> }) {
  const { step } = p;
  const [phase, setPhase] = useState<'ready' | 'work' | 'rest'>('ready');
  const [end, setEnd] = useState<number | null>(null);
  const lead = useLeadIn((t) => {
    setPhase('work');
    setEnd(t + step.workSec * 1000);
  });
  const endWord = phase === 'work' ? (step.restSec > 0 ? 'Rest' : 'Done') : 'Go';
  const left = useCountdown(end, () => {
    if (phase === 'work') {
      const c = p.log.conditioning!;
      p.setLog({ ...p.log, conditioning: { ...c, blocksDone: Math.max(c.blocksDone, step.block) } });
      if (step.restSec > 0) {
        setPhase('rest');
        setEnd(Date.now() + step.restSec * 1000);
      } else p.onNext();
    } else if (phase === 'rest') p.onNext();
  }, { count: 5, endWord });
  return (
    <div class="card">
      <p class="muted small">
        {step.group} · block {step.block} of {step.of} · {step.blockName}
      </p>
      <h2>{phase === 'rest' ? 'Easy — recover' : `${fmt(step.workSec)} hard`}</h2>
      <p class="muted">Cycle through these for the whole block. Hard: about 8/10 breathing — a few words, not a sentence.</p>
      <MoveList moves={step.moves} />
      <p class="small note">If a rep gets ugly, switch to squats or step-ups for the rest of the block. That still counts.</p>
      <div class={lead.leading ? 'big-num lead' : 'big-num'}>{lead.leading ? lead.leadLeft : fmt(end === null ? step.workSec : left)}</div>
      {phase === 'ready' ? (
        <button class="primary wide" disabled={lead.leading} onClick={lead.begin}>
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

function EmomView(p: StepProps & { step: Extract<Step, { type: 'emom' }> }) {
  const { step } = p;
  const [minute, setMinute] = useState(-1); // -1 = not started
  const [end, setEnd] = useState<number | null>(null);
  const move = (k: number) => step.moves[k % step.moves.length];
  const finishedMinute = (k: number) => {
    const c = p.log.conditioning!;
    p.setLog({ ...p.log, conditioning: { ...c, blocksDone: Math.max(c.blocksDone, k + 1) } });
  };
  const lead = useLeadIn((t) => {
    setMinute(0);
    setEnd(t + 60000);
    setTimeout(() => say(move(0).name), 700); // after "Go" has been spoken
  });
  const last = minute === step.minutes - 1;
  const left = useCountdown(
    end,
    () => {
      finishedMinute(minute);
      if (last) {
        setEnd(null);
        p.onNext();
        return;
      }
      setMinute(minute + 1);
      setEnd((end ?? Date.now()) + 60000); // stay locked to the wall clock
      setTimeout(() => say(move(minute + 1).name), 400);
    },
    { count: last ? 5 : 3, endWord: last ? 'Done' : undefined, buzzEnd: true },
  );
  const m = minute >= 0 ? move(minute) : move(0);
  return (
    <div class="card">
      <p class="muted small">
        {step.group} · EMOM · {minute >= 0 ? `minute ${minute + 1} of ${step.minutes}` : `${step.minutes} minutes`}
      </p>
      <h2>
        {m.name} <span class="muted">× {m.emom ?? m.target}</span>
      </h2>
      <Demo name={m.name} />
      <p class="muted small">Then rest until the minute is up.</p>
      <div class={lead.leading ? 'big-num lead' : 'big-num'}>{lead.leading ? lead.leadLeft : fmt(minute >= 0 ? left : 60)}</div>
      <MoveList moves={step.moves} emom current={minute >= 0 ? minute % step.moves.length : -1} />
      {minute < 0 ? (
        <button class="primary wide" disabled={lead.leading} onClick={lead.begin}>
          Start EMOM
        </button>
      ) : (
        <button class="ghost wide" onClick={() => p.onNext()}>
          Stop here
        </button>
      )}
      {p.onPrev && minute < 0 && (
        <button class="ghost" onClick={p.onPrev}>
          Back
        </button>
      )}
    </div>
  );
}

function AmrapView(p: StepProps & { step: Extract<Step, { type: 'amrap' }> }) {
  const { step } = p;
  const [phase, setPhase] = useState<'ready' | 'work' | 'score'>('ready');
  const [end, setEnd] = useState<number | null>(null);
  const [rounds, setRounds] = useState(0);
  const [reps, setReps] = useState(0);
  const lead = useLeadIn((t) => {
    setPhase('work');
    setEnd(t + step.seconds * 1000);
  });
  const left = useCountdown(
    end,
    () => {
      setPhase('score');
      setEnd(null);
    },
    { count: 5, endWord: 'Stop' },
  );
  const save = () => {
    const c = p.log.conditioning!;
    p.setLog({
      ...p.log,
      conditioning: { ...c, blocksDone: Math.max(c.blocksDone, step.part), rounds: (c.rounds ?? 0) + rounds, reps: step.benchmark ? reps : c.reps },
    });
    p.onNext(step.restSec);
  };
  return (
    <div class="card">
      <p class="muted small">
        {step.group} · {step.benchmark ? 'Benchmark' : `AMRAP part ${step.part} of ${step.of}`} · {fmt(step.seconds)}
      </p>
      <h2>{phase === 'score' ? 'Time. How many rounds?' : 'As many rounds as possible'}</h2>
      <MoveList moves={step.moves} />
      {phase !== 'score' && (
        <>
          <p class="small note">{step.benchmark ? `Same workout every time. Each full round is ${BENCHMARK.repsPerRound} reps.` : 'Hard but steady: a pace you can hold to the end.'}</p>
          <div class={lead.leading ? 'big-num lead' : 'big-num'}>{lead.leading ? lead.leadLeft : fmt(end === null ? step.seconds : left)}</div>
          <div class="setrow">
            <span>Rounds so far</span>
            <div class="stepper">
              <button onClick={() => setRounds(Math.max(0, rounds - 1))}>−</button>
              <span class="big-num small-num">{rounds}</span>
              <button onClick={() => setRounds(rounds + 1)}>+</button>
            </div>
          </div>
        </>
      )}
      {phase === 'ready' && (
        <button class="primary wide" disabled={lead.leading} onClick={lead.begin}>
          Start
        </button>
      )}
      {phase === 'work' && (
        <button class="ghost wide" onClick={() => (setEnd(null), setPhase('score'))}>
          Stop early
        </button>
      )}
      {phase === 'score' && (
        <>
          <div class="setrow">
            <span>Full rounds</span>
            <div class="stepper">
              <button onClick={() => setRounds(Math.max(0, rounds - 1))}>−</button>
              <span class="big-num small-num">{rounds}</span>
              <button onClick={() => setRounds(rounds + 1)}>+</button>
            </div>
          </div>
          {step.benchmark && (
            <div class="setrow">
              <span>Extra reps into the next round</span>
              <div class="stepper">
                <button onClick={() => setReps(Math.max(0, reps - 1))}>−</button>
                <span class="big-num small-num">{reps}</span>
                <button onClick={() => setReps(Math.min(BENCHMARK.repsPerRound - 1, reps + 1))}>+</button>
              </div>
            </div>
          )}
          <button class="primary wide" onClick={save}>
            {step.restSec ? `Save · rest ${fmt(step.restSec)}` : 'Save'}
          </button>
        </>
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
  const [swapping, setSwapping] = useState(false);
  const variants = variantsFor(ladder(pres.slot).find((r) => r.id === pres.rungId)!, !!engine.equipment?.doorAnchor);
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
      <Demo name={pres.rungName} />
      <p>{pres.cue}</p>
      {variants.length > 1 && step.set === 0 && !asked && (
        <div>
          <button class="link small" onClick={() => setSwapping(!swapping)}>
            {swapping ? 'Keep this exercise' : 'Swap exercise'}
          </button>
          {swapping && (
            <div class="stack">
              <p class="small muted">Same difficulty, same progression. Your choice is remembered.</p>
              {variants.map((v) => (
                <button
                  class={v.name === pres.rungName ? 'chip on wide' : 'chip wide'}
                  onClick={() => {
                    p.onSwap(step.ex, v.name);
                    setSwapping(false);
                  }}
                >
                  {v.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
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

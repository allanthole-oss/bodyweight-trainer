import { useEffect, useState } from 'preact/hooks';
import { acceptTierOffer, applySession, declineTierOffer, recordMorning, recordRom, setMode } from '../engine/apply';
import { CONDITIONING_HONESTY, SLOTS, STOP_SIGNS, TIER_ADDS, tierLabel } from '../engine/content';
import { daysBetween, localToday } from '../engine/dates';
import { planWeek, type DayPlan } from '../engine/planner';
import { buildSession } from '../engine/session';
import { WEEKDAYS, type MorningAnswer, type Side, type SlotId, type Sym, type Weekday } from '../engine/types';
import { type AppData, currentSchedule, exportFile, load, newData, parseImport, save } from '../store';
import { KIND_LABEL, today as todayFor } from '../today';
import { Runner, initLog } from './Runner';

type View = 'home' | 'schedule' | 'shoulder' | 'history' | 'settings' | 'summary';

export function App() {
  const [data, setData] = useState<AppData | null>(() => load());
  const [view, setView] = useState<View>('home');
  const [summary, setSummary] = useState<string[]>([]);
  const [saveOk, setSaveOk] = useState(true);
  const date = localToday();

  const update = (d: AppData) => {
    setData(d);
    setSaveOk(save(d));
  };

  if (!data) return <Onboarding onDone={(d) => update(d)} />;

  if (data.inProgress)
    return (
      <Runner
        ip={data.inProgress}
        engine={data.engine}
        onChange={(ip) => update({ ...data, inProgress: ip })}
        onAbandon={() => update({ ...data, inProgress: null })}
        onFinish={(log) => {
          const { state, changes } = applySession(data.engine, data.inProgress!.plan, log);
          update({ ...data, engine: state, inProgress: null, history: [...data.history, { log, plan: data.inProgress!.plan, changes }] });
          setSummary(changes.length ? changes : ['Logged.']);
          setView('summary');
        }}
      />
    );

  const start = (dp: DayPlan, opts: { express?: boolean; roughDay?: boolean }) => {
    const plan = buildSession(data.engine, dp, date, opts);
    update({ ...data, inProgress: { plan, log: initLog(plan, `${date}-${Date.now()}`), stepIdx: 0, startedAt: Date.now() } });
  };

  return (
    <div class="app">
      {!saveOk && <p class="warn">Couldn't save to this browser's storage (private mode?). Export a backup from Settings.</p>}
      {view === 'home' && <Home data={data} date={date} update={update} start={start} go={setView} />}
      {view === 'summary' && (
        <Screen title="Next time" back={() => setView('home')}>
          <ul class="changes">
            {summary.map((c) => (
              <li>{c}</li>
            ))}
          </ul>
          <button class="primary wide" onClick={() => setView('home')}>
            Done
          </button>
        </Screen>
      )}
      {view === 'schedule' && <ScheduleView data={data} date={date} update={update} back={() => setView('home')} />}
      {view === 'shoulder' && <ShoulderView data={data} date={date} update={update} back={() => setView('home')} start={start} />}
      {view === 'history' && <HistoryView data={data} back={() => setView('home')} />}
      {view === 'settings' && <SettingsView data={data} update={update} back={() => setView('home')} />}
      {view !== 'summary' && (
        <nav class="tabs">
          {(['home', 'schedule', 'shoulder', 'history', 'settings'] as View[]).map((v) => (
            <button class={view === v ? 'on' : ''} onClick={() => setView(v)}>
              {v === 'home' ? 'Today' : v[0].toUpperCase() + v.slice(1)}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

function Screen({ title, back, children }: { title: string; back?: () => void; children: any }) {
  return (
    <section>
      <header class="row between">
        <h1>{title}</h1>
        {back && (
          <button class="ghost" onClick={back}>
            Close
          </button>
        )}
      </header>
      {children}
    </section>
  );
}

function Onboarding({ onDone }: { onDone: (d: AppData) => void }) {
  const [days, setDays] = useState<Weekday[]>(['Mon', 'Wed', 'Fri']);
  const [injury, setInjury] = useState<Side | null>(null);
  const [pushups, setPushups] = useState('');
  const [anchor, setAnchor] = useState(false);
  const [text, setText] = useState('');
  const opt = (on: boolean, label: string, click: () => void) => (
    <button class={on ? 'chip on' : 'chip'} onClick={click}>
      {label}
    </button>
  );
  return (
    <div class="app">
      <Screen title="Bodyweight Trainer">
        <div class="card">
          <p>Strength and longevity with bodyweight, resistance bands and parallettes.</p>
          <p class="small muted">Your training history stays in this browser. Export a backup from Settings now and then.</p>
          <h3>Which days do you want to train?</h3>
          <DayPicker days={days} setDays={setDays} />
          <h3>Coming back from a collarbone or shoulder injury?</h3>
          <p class="small muted">Only if a clinician has cleared you to load it. The upper body then starts gently and progresses through shoulder levels.</p>
          <div class="chips">
            {opt(injury === null, 'No', () => setInjury(null))}
            {opt(injury === 'L', 'Yes, left', () => setInjury('L'))}
            {opt(injury === 'R', 'Yes, right', () => setInjury('R'))}
          </div>
          {injury && (
            <label class="small">
              Strict push-ups you could do before the injury (optional):{' '}
              <input type="number" inputMode="numeric" min="0" max="200" value={pushups} onInput={(e: any) => setPushups(e.target.value)} style="width:5em" />
            </label>
          )}
          <h3>Do you have a door anchor for your bands?</h3>
          <div class="chips">
            {opt(anchor, 'Yes', () => setAnchor(true))}
            {opt(!anchor, 'No', () => setAnchor(false))}
          </div>
          <button
            class="primary wide"
            disabled={!days.length}
            onClick={() => onDone(newData(localToday(), { days, injury, pushupsBefore: injury && pushups.trim() ? Math.max(0, parseInt(pushups, 10) || 0) : null, doorAnchor: anchor }))}
          >
            Start
          </button>
        </div>
        <details class="card">
          <summary>Restore from a backup file</summary>
          <input
            type="file"
            accept="application/json"
            onChange={async (e: any) => {
              try {
                onDone(parseImport(await e.target.files[0].text()));
              } catch (err: any) {
                setText(err.message);
              }
            }}
          />
          {text && <p class="warn">{text}</p>}
        </details>
      </Screen>
    </div>
  );
}

function DayPicker({ days, setDays }: { days: Weekday[]; setDays: (d: Weekday[]) => void }) {
  return (
    <div class="days">
      {WEEKDAYS.map((d) => (
        <button class={days.includes(d) ? 'chip on' : 'chip'} onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : WEEKDAYS.filter((x) => x === d || days.includes(x)))}>
          {d}
        </button>
      ))}
    </div>
  );
}

function Home({ data, date, update, start, go }: { data: AppData; date: string; update: (d: AppData) => void; start: (dp: DayPlan, o: { express?: boolean; roughDay?: boolean }) => void; go: (v: View) => void }) {
  const sched = currentSchedule(data);
  const t = todayFor(sched.days, date);
  const [rough, setRough] = useState(false);
  const [anyway, setAnyway] = useState(false);
  const e = data.engine;
  const sh = e.shoulder;
  const lastEntry = sh.log[sh.log.length - 1];
  const morningPending = sh.active && lastEntry && lastEntry.nextMorning === null && lastEntry.date < date;
  const lastRom = sh.romChecks[sh.romChecks.length - 1];
  const romDue = sh.active && (!lastRom || daysBetween(lastRom.date, date) >= 7);
  const doneToday = data.history.filter((h) => h.log.date === date);
  const dp = t.scheduled ?? (anyway ? t.next?.plan ?? null : null);
  const offers = (Object.keys(e.slots) as SlotId[]).filter((k) => e.slots[k].maintainOffered || e.slots[k].buildOffered);

  const answerMorning = (a: MorningAnswer) => {
    const r = recordMorning(e, a);
    update({ ...data, engine: r.state });
  };

  const preview = dp ? buildSession(e, dp, date, { roughDay: rough }) : null;

  return (
    <Screen title="Today">
      {morningPending && (
        <div class="card accent">
          <h3>How was your shoulder the morning after last session?</h3>
          <div class="chips">
            {(['better', 'same', 'worse'] as MorningAnswer[]).map((a) => (
              <button class="chip" onClick={() => answerMorning(a)}>
                {a[0].toUpperCase() + a.slice(1)}
              </button>
            ))}
          </div>
        </div>
      )}
      {sh.pendingOffer && (
        <div class="card accent">
          <h3>Shoulder: ready for {tierLabel(sh.pendingOffer)}?</h3>
          <p>{TIER_ADDS[sh.pendingOffer]}</p>
          <div class="row gap">
            <button class="primary" onClick={() => update({ ...data, engine: acceptTierOffer(e, date).state })}>
              Unlock
            </button>
            <button class="ghost" onClick={() => update({ ...data, engine: declineTierOffer(e).state })}>
              Not yet
            </button>
          </div>
        </div>
      )}
      {romDue && !morningPending && (
        <div class="card">
          <p>Weekly 1-minute shoulder range check is due.</p>
          <button class="ghost" onClick={() => go('shoulder')}>
            Do it
          </button>
        </div>
      )}
      {offers.map((k) => {
        const s = e.slots[k];
        return (
          <div class="card">
            {s.maintainOffered ? (
              <>
                <p>
                  <strong>{SLOTS[k].label}</strong> has held steady for a while. That's a solid level — holding here is a win, not a plateau.
                </p>
                <div class="row gap">
                  <button class="primary" onClick={() => update({ ...data, engine: setMode(e, k, 'MAINTAIN', date) })}>
                    Hold here
                  </button>
                  <button class="ghost" onClick={() => update({ ...data, engine: { ...setMode(e, k, 'BUILD', date) } })}>
                    Keep building
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>
                  <strong>{SLOTS[k].label}</strong> feels easy while maintaining. Start building again?
                </p>
                <div class="row gap">
                  <button class="primary" onClick={() => update({ ...data, engine: setMode(e, k, 'BUILD', date) })}>
                    Build
                  </button>
                  <button class="ghost" onClick={() => update({ ...data, engine: setMode(e, k, 'MAINTAIN', date) })}>
                    Keep holding
                  </button>
                </div>
              </>
            )}
          </div>
        );
      })}

      {doneToday.length > 0 && <p class="muted">Done today: {doneToday.map((h) => KIND_LABEL[h.log.kind]).join(', ')}.</p>}

      {dp && preview ? (
        <div class="card">
          <p class="muted small">{anyway && !t.scheduled ? `Extra session (normally ${t.next?.date})` : sched.days.join(' · ')}</p>
          <h2>{KIND_LABEL[dp.kind]}</h2>
          <p class="muted">~{Math.round(preview.estimatedMin)} min{e.deloadRemaining > 0 ? ' · recovery week' : ''}</p>
          {preview.exercises.length > 0 && (
            <ul class="preview">
              {preview.exercises.map((x) => (
                <li>
                  {x.rungName} — {x.isProbe ? 'probe set' : `${x.sets} × ${x.sideTargets ? `L${x.sideTargets.L}/R${x.sideTargets.R}` : x.target}${x.unit === 'seconds' ? ' s' : ''}`}
                </li>
              ))}
            </ul>
          )}
          {preview.conditioning && (
            <p class="small">
              {preview.conditioning.finisher ? 'Finisher: ' : ''}
              {preview.conditioning.blocks} × {preview.conditioning.blockSec / 60} min hard blocks
            </p>
          )}
          {dp.kind !== 'MOBILITY' && (
            <label class="toggle">
              <input type="checkbox" checked={rough} onChange={(ev: any) => setRough(ev.target.checked)} /> Rough day (bad sleep, ill, sore) — lighter, can't count against you
            </label>
          )}
          <button class="primary wide" onClick={() => start(dp, { roughDay: rough })}>
            Start
          </button>
          {dp.kind !== 'MOBILITY' && (
            <button class="ghost wide" onClick={() => start(dp, { express: true })}>
              Running late · under 15 min
            </button>
          )}
        </div>
      ) : (
        <div class="card">
          <h2>Rest day</h2>
          <p class="muted">Next: {t.next ? `${KIND_LABEL[t.next.plan.kind]} on ${t.next.date}` : '—'}</p>
          <div class="row gap">
            <button class="ghost" onClick={() => setAnyway(true)}>
              Train anyway
            </button>
            {sh.active && (
              <button class="ghost" onClick={() => start({ day: 'Mon', kind: 'MOBILITY', alloc: { push: 0, pull: 0, squat: 0, hinge: 0, core: 0, power: 0 }, finisherMin: 0, estimatedMin: 10 }, {})}>
                5-min shoulder rehab
              </button>
            )}
          </div>
        </div>
      )}

      <div class="card subtle">
        <p class="small">
          <strong>Biggest longevity upgrade outside this app:</strong> two brisk 30-minute walks or bike rides a week. Cardio fitness is the strongest predictor of how long people live — the weekly conditioning session helps, but it isn't a substitute.
        </p>
      </div>
    </Screen>
  );
}

function ScheduleView({ data, date, update, back }: { data: AppData; date: string; update: (d: AppData) => void; back: () => void }) {
  const cur = currentSchedule(data);
  const [days, setDays] = useState<Weekday[]>(cur.days);
  const w = planWeek(days);
  const changed = days.join() !== cur.days.join();
  return (
    <Screen title="Schedule" back={back}>
      <div class="card">
        <p class="small muted">Pick any days. Weekly volume is spread across them; sessions never exceed 45 minutes. Changing days never resets your progress.</p>
        <DayPicker days={days} setDays={setDays} />
      </div>
      {days.length > 0 && (
        <div class="card">
          <table class="week">
            {w.days.map((d) => (
              <tr>
                <td>{d.day}</td>
                <td>{KIND_LABEL[d.kind]}{d.finisherMin ? ` + ${d.finisherMin}-min finisher` : ''}</td>
                <td class="num">~{Math.round(d.estimatedMin)} min</td>
              </tr>
            ))}
          </table>
          <p class="small">
            Weekly strength volume: <strong>{Math.round(w.volumeShare * 100)}%</strong> of target
            {w.volumeShare < 0.85 && days.length >= 2 ? ' — back-to-back days force an upper/lower split, so each muscle gets one session a week.' : ''}
            {days.length === 1 ? ' — a maintenance week.' : ''}
            {days.length > 5 ? ' Days beyond five are short mobility sessions; more strength volume would be junk.' : ''}
          </p>
        </div>
      )}
      <button class="primary wide" disabled={!changed || !days.length} onClick={() => (update({ ...data, schedules: [...data.schedules, { days, effectiveFrom: date }] }), back())}>
        Save schedule
      </button>
    </Screen>
  );
}

function ShoulderView({ data, date, update, back, start }: { data: AppData; date: string; update: (d: AppData) => void; back: () => void; start: (dp: DayPlan, o: {}) => void }) {
  const sh = data.engine.shoulder;
  const [rom, setRom] = useState<{ overhead: Sym | null; behindBack: Sym | null; erAtSide: Sym | null }>({ overhead: null, behindBack: null, erAtSide: null });
  const [msg, setMsg] = useState<string[]>([]);
  const injured = sh.injuredSide === 'L' ? 'left' : 'right';
  const other = sh.injuredSide === 'L' ? 'right' : 'left';
  const opts: [Sym, string][] = [
    ['same', 'Same'],
    ['slightly_less', 'Slightly less'],
    ['clearly_less', 'Clearly less'],
  ];
  const checks: [keyof typeof rom, string][] = [
    ['overhead', `Lying on your back, arms overhead towards the floor: does the ${injured} arm get as far as the ${other}?`],
    ['behindBack', `Hand behind your back: does the ${injured} thumb reach as high up the spine as the ${other}?`],
    ['erAtSide', `Elbow tucked at your side, rotate the forearm outwards: does the ${injured} go as far as the ${other}?`],
  ];
  useEffect(() => setMsg([]), []);
  return (
    <Screen title="Shoulder" back={back}>
      <div class="card">
        {sh.active ? (
          <>
            <h2>{tierLabel(sh.tier)}</h2>
            <p class="small">{sh.injuredSide === 'L' ? 'Left' : 'Right'} side · {sh.sessionsAtTier} upper-body sessions at this level</p>
            <p class="small">Allowed now: {TIER_ADDS.T1}{sh.tier !== 'T1' ? ' ' + TIER_ADDS.T2 : ''}{sh.tier === 'T3' ? ' ' + TIER_ADDS.T3 : ''}</p>
            {sh.tier !== 'T3' && <p class="small muted">Held back until the next level: {sh.tier === 'T1' ? TIER_ADDS.T2 : TIER_ADDS.T3}</p>}
            {sh.holdSessions > 0 && <p class="note small">Holding upper-body increases for {sh.holdSessions} more session(s).</p>}
          </>
        ) : (
          <>
            <h2>Shoulder track complete</h2>
            <p class="small">Resolved {sh.resolvedAt}. A 2-minute shoulder-health block stays in every strength session.</p>
          </>
        )}
      </div>
      {sh.active && (
        <div class="card">
          <h3>Weekly range check (compared with your {other} arm)</h3>
          {checks.map(([k, q]) => (
            <div class="q">
              <p class="small">{q}</p>
              <div class="chips">
                {opts.map(([v, l]) => (
                  <button class={rom[k] === v ? 'chip on' : 'chip'} onClick={() => setRom({ ...rom, [k]: v })}>
                    {l}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <button
            class="primary wide"
            disabled={!rom.overhead || !rom.behindBack || !rom.erAtSide}
            onClick={() => {
              const r = recordRom(data.engine, date, rom.overhead!, rom.behindBack!, rom.erAtSide!);
              update({ ...data, engine: r.state });
              setMsg(r.changes.length ? r.changes : ['Saved.']);
            }}
          >
            Save check
          </button>
          {msg.map((m) => (
            <p class="note small">{m}</p>
          ))}
        </div>
      )}
      {sh.active && (
        <button class="ghost wide" onClick={() => start({ day: 'Mon', kind: 'MOBILITY', alloc: { push: 0, pull: 0, squat: 0, hinge: 0, core: 0, power: 0 }, finisherMin: 0, estimatedMin: 10 }, {})}>
          Do the shoulder rehab block now
        </button>
      )}
      <div class="card">
        <h3>Recent</h3>
        <table class="week">
          {sh.log.slice(-10).reverse().map((l) => (
            <tr>
              <td>{l.date}</td>
              <td>during {['0', '1–2', '3–4', '5+'][l.duringMax]}</td>
              <td>next morning: {l.nextMorning ?? '—'}</td>
            </tr>
          ))}
        </table>
      </div>
      <p class="warn small">{STOP_SIGNS}</p>
    </Screen>
  );
}

function HistoryView({ data, back }: { data: AppData; back: () => void }) {
  return (
    <Screen title="History" back={back}>
      {data.history.length === 0 && <p class="muted">No sessions yet.</p>}
      {[...data.history].reverse().map((h) => (
        <details class="card">
          <summary>
            {h.log.date} · {KIND_LABEL[h.log.kind]}
            {h.log.express ? ' (express)' : ''} · rated {h.log.overallRating ?? '—'}
          </summary>
          <ul class="changes">
            {h.changes.map((c) => (
              <li>{c}</li>
            ))}
          </ul>
        </details>
      ))}
    </Screen>
  );
}

function SettingsView({ data, update, back }: { data: AppData; update: (d: AppData) => void; back: () => void }) {
  const [err, setErr] = useState('');
  return (
    <Screen title="Settings" back={back}>
      <div class="card">
        <h3>Your data</h3>
        <p class="small">Everything is stored only in this browser on this device. Export a backup regularly — and before clearing browser data or switching phones.</p>
        <button class="primary wide" onClick={() => exportFile(data)}>
          Export backup (.json)
        </button>
        <label class="small">
          Restore from backup:{' '}
          <input
            type="file"
            accept="application/json"
            onChange={async (e: any) => {
              try {
                const d = parseImport(await e.target.files[0].text());
                if (confirm('Replace everything on this device with the backup?')) update(d);
              } catch (x: any) {
                setErr(x.message);
              }
            }}
          />
        </label>
        {err && <p class="warn">{err}</p>}
      </div>
      <div class="card">
        <h3>Equipment</h3>
        <label class="row">
          <input
            type="checkbox"
            checked={!!data.engine.equipment?.doorAnchor}
            onChange={(e: any) => update({ ...data, engine: { ...data.engine, equipment: { doorAnchor: e.target.checked } } })}
          />{' '}
          I have a door anchor for my bands
        </label>
        <p class="small muted">Without one, rows use a bent-over band row and pull-downs use an overhead band pull-apart. The pull-apart is a weaker substitute for pull-downs; an anchor costs a few pounds.</p>
      </div>
      <div class="card">
        <h3>About the conditioning session</h3>
        {CONDITIONING_HONESTY.map((l) => (
          <p class="small">{l}</p>
        ))}
      </div>
      <div class="card subtle">
        <p class="small">A self-directed training tool, not medical advice. Your doctor's guidance overrides anything here.</p>
      </div>
    </Screen>
  );
}

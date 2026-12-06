import { describe, expect, it } from 'vitest';
import {
  BUDGET,
  EXPRESS_CAP_MIN,
  MAX_SETS,
  MIN_SETS,
  SESSION_CAP_MIN,
  conditioningMinutes,
  expressConditioningMinutes,
  expressMinutes,
  planWeek,
} from '../src/engine/planner';
import { WEEKDAYS, type Pattern, type Weekday } from '../src/engine/types';

function allCombos(): Weekday[][] {
  const out: Weekday[][] = [];
  for (let mask = 1; mask < 128; mask++) out.push(WEEKDAYS.filter((_, i) => mask & (1 << i)));
  return out;
}

const combos = allCombos();

describe('volume planner — exhaustive over all 127 non-empty day combinations', () => {
  it('there are 127 combinations', () => expect(combos.length).toBe(127));

  it('every session is ≤ 45 min', () => {
    for (const c of combos) for (const d of planWeek(c).days) expect(d.estimatedMin, `${c.join(',')} ${d.day}`).toBeLessThanOrEqual(SESSION_CAP_MIN);
  });

  it('every pattern in every session gets 0 or 2–4 sets', () => {
    for (const c of combos)
      for (const d of planWeek(c).days)
        for (const p of Object.keys(d.alloc) as Pattern[]) {
          const s = d.alloc[p];
          expect(s === 0 || (s >= MIN_SETS && s <= MAX_SETS), `${c.join(',')} ${d.day} ${p}=${s}`).toBe(true);
        }
  });

  it('weekly sets never exceed the budget (no junk volume), whatever the cadence', () => {
    for (const c of combos) {
      const w = planWeek(c);
      for (const p of Object.keys(BUDGET) as Pattern[]) expect(w.totals[p], `${c.join(',')} ${p}`).toBeLessThanOrEqual(BUDGET[p]);
    }
  });

  it('no pattern is trained on strength days less than 48 h apart (all combos)', () => {
    for (const c of combos) expect(planWeek(c).violations, c.join(',')).toBe(0);
  });

  it('volume share by cadence: 3–5 days ≥ 90%; 2 non-adjacent days ≥ 85%; 1 day is a maintenance floor', () => {
    const report: Record<number, number[]> = {};
    for (const c of combos) {
      const w = planWeek(c);
      (report[c.length] ??= []).push(w.volumeShare);
      if (c.length >= 3) expect(w.volumeShare, c.join(',')).toBeGreaterThanOrEqual(0.9);
      if (c.length === 1) expect(w.volumeShare).toBeGreaterThanOrEqual(0.45);
    }
    // 2-day: adjacent pairs (incl. Sun–Mon) force an upper/lower split, which halves weekly volume; others ≥ 85%.
    for (const c of combos.filter((x) => x.length === 2)) {
      const i = WEEKDAYS.indexOf(c[0]);
      const j = WEEKDAYS.indexOf(c[1]);
      const adjacent = Math.min(Math.abs(i - j), 7 - Math.abs(i - j)) === 1;
      const share = planWeek(c).volumeShare;
      if (!adjacent) expect(share, c.join(',')).toBeGreaterThanOrEqual(0.85);
    }
    const summary = Object.fromEntries(Object.entries(report).map(([n, xs]) => [n, { min: Math.min(...xs).toFixed(2), max: Math.max(...xs).toFixed(2) }]));
    console.log('volume share by number of days:', JSON.stringify(summary));
  });

  it('exactly one conditioning session when ≥ 3 days; finisher instead when ≤ 2', () => {
    for (const c of combos) {
      const w = planWeek(c);
      const cond = w.days.filter((d) => d.kind === 'CONDITIONING').length;
      const fin = w.days.filter((d) => d.finisherMin > 0).length;
      if (c.length >= 3) {
        expect(cond).toBe(1);
        expect(fin).toBe(0);
      } else {
        expect(cond).toBe(0);
        expect(fin).toBe(1);
      }
    }
  });

  it('more than 5 days adds mobility days, never extra strength volume', () => {
    const five = planWeek(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    for (const c of combos.filter((x) => x.length > 5)) {
      const w = planWeek(c);
      expect(w.days.filter((d) => d.kind === 'MOBILITY').length).toBe(c.length - 5);
      const sum = (x: typeof w) => Object.values(x.totals).reduce((a, b) => a + b, 0);
      expect(sum(w)).toBeLessThanOrEqual(sum(five));
    }
  });

  it('more days ⇒ shorter longest session (on average)', () => {
    const avgMax = (n: number) => {
      const xs = combos.filter((c) => c.length === n).map((c) => Math.max(...planWeek(c).days.filter((d) => d.kind !== 'CONDITIONING' && d.kind !== 'MOBILITY').map((d) => d.estimatedMin)));
      return xs.reduce((a, b) => a + b, 0) / xs.length;
    };
    expect(avgMax(5)).toBeLessThan(avgMax(3));
    expect(avgMax(4)).toBeLessThan(avgMax(3));
  });
});

describe('reference weeks from the design', () => {
  it('Mon/Wed/Fri ⇒ Strength / Conditioning / Strength', () => {
    const w = planWeek(['Mon', 'Wed', 'Fri']);
    expect(w.days.map((d) => d.kind)).toEqual(['FULL', 'CONDITIONING', 'FULL']);
    console.log('Mon/Wed/Fri', w.days.map((d) => `${d.day} ${d.kind} ${d.estimatedMin.toFixed(1)}min`).join(' | '), 'share', w.volumeShare.toFixed(2));
  });
  it('Mon–Fri ⇒ upper/lower split + conditioning', () => {
    const w = planWeek(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    console.log('Mon–Fri detail', JSON.stringify(w.days.map((d) => [d.day, d.kind, d.alloc, d.estimatedMin.toFixed(1)])));
    const kinds = w.days.map((d) => d.kind);
    expect(kinds.filter((k) => k === 'CONDITIONING').length).toBe(1);
    expect(kinds.filter((k) => k === 'UPPER').length).toBe(2);
    expect(kinds.filter((k) => k === 'LOWER').length).toBe(2);
    console.log('Mon–Fri', w.days.map((d) => `${d.day} ${d.kind} ${d.estimatedMin.toFixed(1)}min`).join(' | '), 'share', w.volumeShare.toFixed(2));
  });
  it('prints the other reference cadences', () => {
    for (const c of [['Sat'], ['Tue', 'Fri'], ['Sat', 'Sun'], ['Mon', 'Tue', 'Thu', 'Sat']] as Weekday[][]) {
      const w = planWeek(c);
      console.log(c.join('/'), w.days.map((d) => `${d.day} ${d.kind} ${d.estimatedMin.toFixed(1)}min`).join(' | '), 'share', w.volumeShare.toFixed(2));
    }
  });
});

describe('other caps', () => {
  it('express sessions are under 15 min', () => {
    for (const rehab of [true, false]) for (const uni of [true, false]) expect(expressMinutes(rehab, uni)).toBeLessThan(EXPRESS_CAP_MIN);
    expect(expressConditioningMinutes()).toBeLessThan(EXPRESS_CAP_MIN);
  });
  it('conditioning at maximum progression (6 × 4 min) stays ≤ 45 min', () => {
    expect(conditioningMinutes(6, 240, 90)).toBeLessThanOrEqual(SESSION_CAP_MIN);
  });
});

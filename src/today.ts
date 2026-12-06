import { addDays, weekdayOf } from './engine/dates';
import { planWeek, type DayPlan, type WeekPlan } from './engine/planner';
import type { Weekday } from './engine/types';

export interface Today {
  week: WeekPlan;
  scheduled: DayPlan | null;
  /** If today isn't a training day: the next scheduled session (for "train anyway"). */
  next: { date: string; plan: DayPlan } | null;
}

export function today(days: Weekday[], date: string): Today {
  const week = planWeek(days);
  const wd = weekdayOf(date);
  const scheduled = week.days.find((d) => d.day === wd) ?? null;
  let next: Today['next'] = null;
  for (let i = 1; i <= 7 && !next; i++) {
    const d = addDays(date, i);
    const p = week.days.find((x) => x.day === weekdayOf(d));
    if (p) next = { date: d, plan: p };
  }
  return { week, scheduled, next };
}

export const KIND_LABEL: Record<string, string> = {
  FULL: 'Strength · full body',
  UPPER: 'Strength · upper body',
  LOWER: 'Strength · lower body',
  CONDITIONING: 'Conditioning',
  MOBILITY: 'Shoulder & mobility',
};

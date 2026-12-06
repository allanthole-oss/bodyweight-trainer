import type { Weekday } from './types';
import { WEEKDAYS } from './types';

const MS_DAY = 86_400_000;

function parse(d: string): number {
  const [y, m, day] = d.split('-').map(Number);
  return Date.UTC(y, m - 1, day);
}

export function toISO(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parse(to) - parse(from)) / MS_DAY);
}

export function addDays(d: string, n: number): string {
  return toISO(parse(d) + n * MS_DAY);
}

export function weekdayOf(d: string): Weekday {
  // getUTCDay: 0 = Sunday
  const js = new Date(parse(d)).getUTCDay();
  return WEEKDAYS[(js + 6) % 7];
}

/** Monday of the week containing d. */
export function weekStart(d: string): string {
  return addDays(d, -WEEKDAYS.indexOf(weekdayOf(d)));
}

export function localToday(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

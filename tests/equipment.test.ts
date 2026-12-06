import { describe, expect, it } from 'vitest';
import { prescribe } from '../src/engine/session';
import { initialState } from '../src/engine/state';
import { migrate, newData, pushBestFrom } from '../src/store';

const D = '2026-01-05';

describe('equipment: door anchor', () => {
  it('uses the anchor-free row without an anchor, the anchored one with', () => {
    const without = prescribe(initialState(D, { injuredSide: 'L', shoulderActive: true }), 'pull', 3, D, 'T1', { roughDay: false, deload: false, express: false });
    const withA = prescribe(initialState(D, { injuredSide: 'L', shoulderActive: true, doorAnchor: true }), 'pull', 3, D, 'T1', { roughDay: false, deload: false, express: false });
    expect(without.rungName).not.toBe(withA.rungName);
    expect(without.notes.some((n) => n.includes('No door anchor'))).toBe(true);
    expect(withA.notes.some((n) => n.includes('No door anchor'))).toBe(false);
    expect(without.rungId).toBe(withA.rungId); // same progression slot/rung either way
  });
  it('migrates old data to no anchor', () => {
    const d = newData(D, { days: ['Mon'], injury: 'L', pushupsBefore: 30, doorAnchor: true });
    delete (d.engine as any).equipment;
    expect(migrate(d).engine.equipment).toEqual({ doorAnchor: false });
  });
});

describe('setup answers', () => {
  it('no injury switches the shoulder track off', () => {
    const d = newData(D, { days: ['Mon', 'Thu'], injury: null, pushupsBefore: null, doorAnchor: false });
    expect(d.engine.shoulder.active).toBe(false);
  });
  it('maps pre-injury push-ups to a remembered level', () => {
    expect(pushBestFrom(null)).toBeNull();
    expect(pushBestFrom(5)).toBeNull();
    expect(pushBestFrom(30)).toEqual({ rung: 5, target: 12 });
    expect(pushBestFrom(18)!.rung).toBe(4);
  });
  it('right-side injury is recorded', () => {
    expect(newData(D, { days: ['Mon'], injury: 'R', pushupsBefore: null, doorAnchor: false }).engine.shoulder.injuredSide).toBe('R');
  });
});

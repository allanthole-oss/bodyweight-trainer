// Phone-friendly timer plumbing:
// - countdowns are computed from wall-clock end times, so a throttled/paused tab never drifts;
// - the screen wake lock is (re)requested while a session runs;
// - audio is unlocked on the first user tap (browsers block it otherwise).

import { useEffect, useState } from 'preact/hooks';

let ctx: AudioContext | null = null;

export function unlockAudio(): void {
  try {
    if (!ctx) ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    /* no audio available */
  }
}

export function beep(freq = 880, ms = 120): void {
  try {
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + ms / 1000);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + ms / 1000 + 0.02);
  } catch {
    /* ignore */
  }
}

export function buzz(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* ignore */
  }
}

let lock: any = null;
export async function keepAwake(on: boolean): Promise<void> {
  try {
    if (on) {
      if (!lock && 'wakeLock' in navigator) lock = await (navigator as any).wakeLock.request('screen');
      lock?.addEventListener?.('release', () => (lock = null));
    } else {
      await lock?.release?.();
      lock = null;
    }
  } catch {
    lock = null;
  }
}

export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    void keepAwake(true);
    const onVis = () => document.visibilityState === 'visible' && void keepAwake(true);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      void keepAwake(false);
    };
  }, [active]);
}

/** Countdown to a wall-clock end time. Fires cues at 3-2-1 and on finish exactly once each. */
export function useCountdown(endAt: number | null, onDone?: () => void): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (endAt === null) return;
    let cued = new Set<number>();
    let finished = false;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      const left = Math.ceil((endAt - t) / 1000);
      if (left <= 3 && left > 0 && !cued.has(left)) {
        cued.add(left);
        beep(660, 90);
      }
      if (left <= 0 && !finished) {
        finished = true;
        beep(990, 300);
        buzz([200, 100, 200]);
        onDone?.();
      }
    };
    tick();
    const id = setInterval(tick, 250);
    const onVis = () => tick();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
      cued = new Set();
    };
  }, [endAt]);
  return endAt === null ? 0 : Math.max(0, Math.ceil((endAt - now) / 1000));
}

export function fmt(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

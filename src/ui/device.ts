// Phone-friendly timer plumbing:
// - countdowns are computed from wall-clock end times, so a throttled/paused tab never drifts;
// - the screen wake lock is (re)requested while a session runs;
// - audio is unlocked on the first user tap (browsers block it otherwise).

import { useEffect, useState } from 'preact/hooks';

let ctx: AudioContext | null = null;

export function unlockAudio(): void {
  unlockSpeech();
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

// ---------- Spoken cues (Web Speech API; uses the phone's built-in voices) ----------

const VOICE_KEY = 'bwt.voice.v1';
export interface VoicePref {
  on: boolean;
  voiceURI: string | null;
}
export function voicePref(): VoicePref {
  try {
    return { on: true, voiceURI: null, ...JSON.parse(localStorage.getItem(VOICE_KEY) || '{}') };
  } catch {
    return { on: true, voiceURI: null };
  }
}
export function setVoicePref(p: VoicePref): void {
  try {
    localStorage.setItem(VOICE_KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}
const synth = (): SpeechSynthesis | null => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null);
export const speechAvailable = (): boolean => synth() !== null;

const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox)\b/;

/** English voices, best first (enhanced/premium, then the phone's locale). */
export function englishVoices(): SpeechSynthesisVoice[] {
  const s = synth();
  if (!s) return [];
  const lang = navigator.language || 'en-GB';
  const score = (v: SpeechSynthesisVoice) => (/enhanced|premium/i.test(v.name) ? 0 : 2) + (v.lang === lang ? 0 : 1);
  return s
    .getVoices()
    .filter((v) => v.lang.startsWith('en') && !NOVELTY.test(v.name))
    .sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name));
}

let spokeOnce = false;
/** Speak now, cutting off anything still queued so counts stay on time. */
export function say(text: string, force = false): void {
  const s = synth();
  const pref = voicePref();
  if (!s || (!pref.on && !force)) return;
  try {
    s.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = englishVoices().find((x) => x.voiceURI === pref.voiceURI) ?? englishVoices()[0];
    if (v) {
      u.voice = v;
      u.lang = v.lang;
    }
    u.rate = 1.05;
    s.speak(u);
    spokeOnce = true;
  } catch {
    /* ignore */
  }
}

/** iOS only allows speech after a tap; call from a tap handler. */
export function unlockSpeech(): void {
  const s = synth();
  if (!s || spokeOnce || !voicePref().on) return;
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    s.speak(u);
    spokeOnce = true;
  } catch {
    /* ignore */
  }
}

const voiceOn = () => speechAvailable() && voicePref().on;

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

export interface CueOpts {
  /** Count the last N seconds aloud (beeps for the last 3 if voice is off). Default 3. */
  count?: number;
  /** Word spoken at zero, e.g. "Go", "Rest", "Done". */
  endWord?: string;
  /** Vibrate at zero. Default true. */
  buzzEnd?: boolean;
}

/** Countdown to a wall-clock end time. Fires count cues and the finish cue exactly once each. */
export function useCountdown(endAt: number | null, onDone?: () => void, opts: CueOpts = {}): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (endAt === null) return;
    let cued = new Set<number>();
    let finished = false;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      const left = Math.ceil((endAt - t) / 1000);
      const voice = voiceOn();
      const count = opts.count ?? 3;
      if (left > 0 && left <= (voice ? count : 3) && !cued.has(left)) {
        cued.add(left);
        if (voice) say(String(left));
        else beep(660, 90);
      }
      if (left <= 0 && !finished) {
        finished = true;
        if (voice && opts.endWord) say(opts.endWord);
        beep(990, opts.endWord === 'Go' ? 150 : 300);
        if (opts.buzzEnd !== false) buzz([200, 100, 200]);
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

/** "3, 2, 1, Go" lead-in before a timed effort. begin() must be called from a tap. */
export function useLeadIn(onGo: (startAt: number) => void): { leading: boolean; leadLeft: number; begin: () => void; cancel: () => void } {
  const [lead, setLead] = useState<number | null>(null);
  const leadLeft = useCountdown(
    lead,
    () => {
      setLead(null);
      onGo(Date.now());
    },
    { count: 3, endWord: 'Go', buzzEnd: false },
  );
  return {
    leading: lead !== null,
    leadLeft,
    begin: () => {
      unlockAudio();
      setLead(Date.now() + 3000);
    },
    cancel: () => setLead(null),
  };
}

export function fmt(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

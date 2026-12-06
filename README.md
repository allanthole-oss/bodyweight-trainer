# Bodyweight Trainer

A local-first training app: bodyweight + resistance bands + parallettes, aimed at strength and longevity, with an optional feedback-driven return-to-loading track for a healed collarbone/shoulder injury.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173 on this Mac
npm test           # 59 tests: planner (all 127 day combinations), engine, shoulder, gaps, 3-year simulations
npm run build      # static site in dist/
```

### On a phone
Timers keep the screen awake and the app works offline only over **HTTPS** (browsers restrict wake lock and service workers to secure origins), so the phone needs a hosted copy. `dist/` is a plain static site with no server code, so any static host works: GitHub Pages, Netlify, Cloudflare Pages. **Training data never leaves the phone**: it lives in the browser's local storage. Hosting only serves the app's code.

Quick test on the same Wi-Fi (no wake lock, no offline): `npm run dev -- --host`, then open the printed network address on the phone.

On iPhone: open the hosted URL in Safari → Share → **Add to Home Screen**. Home-screen apps are far less likely to have their storage cleared by iOS than a Safari tab. **Export a backup** from Settings now and then anyway.

## Layout
- `src/engine/`: pure logic, no DOM. `planner.ts` (weekly volume across chosen days, 45-min cap), `session.ts` (today's prescriptions: re-entry, rough day, tier clamps), `apply.ts` (feedback engine, shoulder tiers, Maintain, deload), `steps.ts` (session → runner steps), `content.ts` (ladders, rehab drills, conditioning, honesty text).
- `src/ui/`: Preact screens; `device.ts` has the wall-clock timers, wake lock and audio cues.
- `src/store.ts`: localStorage + JSON export/import.
- `tests/`: Vitest suites, including the long-horizon simulator (`simulation.test.ts`).

## Credits

Exercise photos are from [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (public domain, Unlicense), bundled in `public/ex/`. Exercises without a matching photo link to a video search instead.

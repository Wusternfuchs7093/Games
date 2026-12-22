# «Родословная»: project memory

Mobile evolution game. The full design is in `SPEC.md` (Russian). Work goes stage by stage (section 13 of the spec);
after every stage stop, report and wait for the user's answer. Talk to the user in Russian, write code and comments in
English. All texts of the game are in `src/ui/strings.ts`.

## Commands
- `npm install`, `npm run dev` (Vite), `npm run build` (type check + `dist/`)
- `npm run build:single` packs everything into one `dist-single/index.html`
- `npm test` unit tests (Vitest, `tests/unit`)
- `npm run e2e` touch tests in Chromium on 667x375, 844x390 and 932x430 (Playwright, `tests/e2e`); it builds first.
  `@playwright/test` is pinned to 1.63.0 to match the browser of the cloud container.

## Architecture
- `config/` all balance numbers and the list of body parts. `core/` seeded random, noise, math helpers.
- `genome/` plain data and rules: genome, limits, prices, stats, random bodies. No Three.js and no DOM here.
- `body/` genome to body. `shape.ts` is the smooth skin surface, `stance.ts` decides how a body stands on land,
  `clay.ts` + `sculpt.ts` build one mesh with a fixed bone layout, `motion.ts` holds `SwimRig` and `WalkRig`,
  `drive.ts` turns the stick into movement.
- `render/` Three.js: `creature.ts` (skinned mesh, near and far version, clay shader), `stage.ts` (light, scenery,
  day and night), `parade.ts` (50 random creatures), `thumbs.ts` (icons of parts).
- `editor/` `session.ts` is the pure logic (undo, prices, limits), `app.ts` the screen, gestures and modes.
- `ui/`, `input/`, `save/` (IndexedDB, versioned, always passed through `sanitizeGenome`).

## Facts worth knowing
- Creature space: nose along +Z, Y up. On a body `t` goes 0 (nose) to 1 (tail), angle `a` 0 (back) to PI (belly).
- The same genome is built for `water` (fins) or `land` (legs). Leg length follows from the body, so any body can stand.
  0 pairs crawl, 1 front pair drags the tail, 1 rear pair balances.
- Bones are independent (no hierarchy); a rig writes positions and rotations of all of them in creature space.
- `sculpt` lowers detail by itself until the triangle budget fits (6000 near, 800 far).
- Buttons use the `onpress` prop, not `onclick`: Chrome sometimes drops the click of a quick tap after a drag.
- Level prices: level 2 costs 1.8 and level 3 costs 3 times the base price in total; an upgrade pays the difference.
- Creatures without the "big eyes" part get small free eyes.

## Status
- Stage 1 (body and editor) done, waiting for the user's opinion. DNA in the editor is a stub: 400 per generation.
- Instinct bonuses are not applied yet (stage 3). Part effects without a stat are only text for now.
- Not checked on a real phone: frame rate and feel of the gestures.
- Next: stage 2, the base of the ocean stage.

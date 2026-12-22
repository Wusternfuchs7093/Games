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
- `main.ts` owns the one WebGL renderer and the save and switches between the nest (`EditorApp`, built anew for every visit)
  and the ocean (`OceanApp`, sleeps while the nest is open).
- `config/` all balance numbers and the list of body parts. `core/` seeded random, noise, springs, math helpers.
- `genome/` plain data and rules: genome, limits, prices, stats, random bodies. No Three.js and no DOM here.
- `body/` genome to body. `shape.ts` is the smooth skin surface, `stance.ts` decides how a body stands on land,
  `clay.ts` + `sculpt.ts` build one mesh with a fixed bone layout, `motion.ts` holds `SwimRig` and `WalkRig`,
  `face.ts` is the acting (eyes, lids, mouth, swallowing), `drive.ts` turns the stick into movement.
- `stages/stage.ts` common interface of a stage. `stages/ocean/` rules without Three.js or DOM: `terrain.ts` (height, rocks,
  kelp, distance to solids), `currents.ts`, `food.ts`, `predator.ts`, `camera.ts`, `sim.ts` (player, pressure, bites, events).
- `render/` Three.js: `creature.ts` (skinned mesh, near and far version, clay shader), `stage.ts` (scenery of the nest),
  `parade.ts`, `thumbs.ts`; `render/ocean/` draws the simulation: `chunks.ts` (cells of 40 m), `water.ts`, `particles.ts`,
  `food.ts`, `view.ts` (light, camera, cartoon reactions to events).
- `editor/` `session.ts` is the pure logic (undo, prices, limits), `app.ts` the screen. `ocean/app.ts` is the ocean screen.
- `ui/`, `input/`, `save/` (IndexedDB, version 2, always passed through `sanitizeSave`).

## Facts worth knowing
- Creature space: nose along +Z, Y up. On a body `t` goes 0 (nose) to 1 (tail), angle `a` 0 (back) to PI (belly).
- The same genome is built for `water` (fins) or `land` (legs). Leg length follows from the body, so any body can stand.
  0 pairs crawl, 1 front pair drags the tail, 1 rear pair balances.
- Bones are independent (no hierarchy); a rig writes positions and rotations of all of them in creature space.
- `sculpt` lowers detail by itself until the triangle budget fits (6000 near, 800 far).
- Buttons use the `onpress` prop, not `onclick`: Chrome sometimes drops the click of a quick tap after a drag.
- Level prices: level 2 costs 1.8 and level 3 costs 3 times the base price in total; an upgrade pays the difference.
- Creatures without the "big eyes" part get small free eyes.
- The map is a function of coordinates (`floorAt`, `rocksOf`, `foodOf`), nothing is stored. South is shallow, north is deep.
- Rock meshes are dented only inwards of their collision shape, so a camera that keeps clear of `solidAt` never cuts stone.
- The simulation reports with `events`; the view and the screen react to them and never change the simulation.
- `Creature.stretch` is a spring: kick it for squash and stretch. Moods of the face are in `config/face.ts`.
- In CDP touch tests `touchEnd` lists the fingers that are lifted, not the ones that stay (see `tests/e2e/fingers.ts`).

## Status
- Stage 1 (body and editor) and stage 2 (base of the ocean) done, waiting for the user's opinion: is swimming pleasant?
- The user asked for cartoon animation like in a video they sent (big expressive eyes, bubbles, bright water, a scary hunter).
  Only the manner was taken, all bodies and names are our own.
- New game starts in the nest with 120 DNA; food gives 1-18. A perfect bot earns about 90 DNA a minute.
- Instinct bonuses are not applied yet (stage 3). Signal and ability buttons, tide and species come in stage 4. No sound yet.
- Not checked on a real phone: frame rate and feel of the controls. The pause menu shows the measured frame rate;
  the picture gets softer by itself when frames are slow.
- Next: stage 3, instincts and parts.

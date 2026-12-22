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
- `main.ts` (`Game`) owns the one WebGL renderer and the three save slots and switches between the menu, the stages and the
  editor. Path of a new game: title, choice of a path, meteorite scene, cell stage, editor with fins, ocean.
- `config/` all balance numbers and the list of body parts. `core/` seeded random, noise, springs, math helpers.
- `genome/` plain data and rules, no Three.js and no DOM. `start.ts`: first cell, cell to fish, unlocking of parts, `resampleSpine`.
- `body/` genome to body. `shape.ts` is the smooth skin surface, `stance.ts` decides how a body stands on land,
  `clay.ts` + `sculpt.ts` build one mesh with a fixed bone layout, `motion.ts` holds `SwimRig` and `WalkRig`,
  `face.ts` is the acting, `drive.ts` turns the stick into movement.
- `stages/` pure simulations. `stage.ts` is the common interface and `Lineage` (what passes between stages).
  `cell/`: `sim`, `species` (14 neighbours), `arms` (weapons read from any body, the same for player and neighbours), `algae`; `ocean/`: `terrain`, `currents`, `food`, `predator`, `camera`, `sim`.
- `render/` Three.js: `creature.ts`, `stage.ts` (scenery of the editor), `planet.ts` (title and meteorite), `thumbs.ts` (part
  icons and portraits), `parade.ts`; `render/cell/` and `render/ocean/` draw the simulations.
- Screens: `menu/app.ts`, `cell/app.ts`, `ocean/app.ts`, `editor/app.ts` (gestures) with `editor/session.ts` (pure logic: undo,
  prices, stretch, bend) and `ui/panel.ts` (bottom tray: body, parts with category tabs, upgrade, paint). `ui/emblems.ts` are
  the badges of the three ways of life. `ui/hud.ts` is shared by the stages: loop, pause, messages, autosave.
- `dev/panel.ts` developer panel, on by default (`localStorage`); jumps to every place, cheats, speed of time.
- `save/db.ts` IndexedDB, version 3, always through `sanitizeSave`; `save/cloud.ts` second copy in the claude.ai account of the
  player (`data/users/<id>/slotN`), compared once at the start, never waited for.

## Facts worth knowing
- Parts have a category (mouth, move, attack, defence, senses) and `cell: true` if they exist in the cell stage. The level
  belongs to the kind, not to one copy (`EditorSession.setLevel(kind, level)`); `fixed` parts have no levels.
- Cell fight: hunters circle, show a red wedge (`windup`, aim fixed for the last 0.24 s), lunge, and are `dazed` after a miss.
  Bites are stronger from behind or at a dazed one, and in a row. A meal takes time and falls out after a blow. Dash and energy
  exist only with the `jet` part, the discharge button only with `electro`.
- New parts in the cell stage come from beaten neighbours (`part` they carry, luck grows), from leaders with a golden ring
  (always), from buds in algae (plant eaters), from remains, and from two late meteorites (`CELL_WORLD.meteors`).
- There are no tutorial texts except one line before the first touch; the rules are in pause, "Как играть" (`CELL_TEXT.help`).
- Editor gestures: two fingers zoom and pan, a chosen part has a red scale handle, the body size is a slider.
- In the ocean ramHead, inkSac, voiceSac, crest, whiskers and bigEyes do nothing yet.
- Creature space: nose along +Z, Y up. On a body `t` goes 0 (nose) to 1 (tail), angle `a` 0 (back) to PI (belly).
- The same genome is built for `water` (fins) or `land` (legs). Leg length follows from the body, so any body can stand.
  0 pairs crawl, 1 front pair drags the tail, 1 rear pair balances.
- Bones are independent (no hierarchy); a rig writes positions and rotations of all of them in creature space.
- `sculpt` lowers detail by itself until the triangle budget fits (6000 near, 800 far).
- Buttons use the `onpress` prop: it acts on `pointerup` and ignores mouse clicks, because a late click of a tap would land on
  the button of the next screen (only keyboard clicks pass).
- Level prices: level 2 costs 1.8 and level 3 costs 3 times the base price in total; an upgrade pays the difference.
- Creatures without the "big eyes" part get small free eyes.
- The map is a function of coordinates (`floorAt`, `rocksOf`, `foodOf`), nothing is stored. South is shallow, north is deep.
- Rock meshes are dented only inwards of their collision shape, so a camera that keeps clear of `solidAt` never cuts stone.
- The simulation reports with `events`; the view and the screen react to them and never change the simulation.
- `Creature.stretch` is a spring: kick it for squash and stretch. Moods of the face are in `config/face.ts`.
- In CDP touch tests `touchEnd` lists the fingers that are lifted, not the ones that stay (see `tests/e2e/fingers.ts`).

## Status
- Spec stage 1 (body), stage 2 (ocean) and, at the user's request, a new beginning are done: title with a planet, 3 slots, choice of
  plant eater / hunter / both, meteorite, cell stage, editor rebuilt (the old one with a side panel was "inconvenient").
- The user then asked to go stage by stage and reviewed the cell stage; done: badges, chewing, new fight, no bubble around the
  cell, algae molecules, less food, parts from enemies, new neighbours and parts (jet, electric organ, poison, sucker,
  camouflage, shell), zoom, categories and an upgrade screen, no tutorial. Waiting for the next opinion on the cell stage.
- The user dislikes: easy fights, tutorials that distract, panels that overlap, unclear upgrades, too much food around.
- The user plays on a phone between lessons: short sessions, so the game pauses and saves by itself. They want mechanics very
  close to Spore; mechanics may be taken, names, creatures, texts and look must stay our own (spec section 0).
- Cartoon animation is wanted (big expressive eyes, bubbles, bright water).
- Cell stage: a perfect bot needs about 3-4 minutes and never dies; how long a person needs is not measured. Growth is in `CELL_FOOD`.
- In the ocean crystals and a beaten predator unlock parts. The ocean has no end yet.
- Instinct bonuses are not applied yet (stage 3). Signal and ability buttons, tide and species come in stage 4. No sound yet.
- Not checked on a real phone: frame rate, feel of the controls, saves behind the artifact link.
- Next: feedback of the user, then spec stage 3, instincts and parts.

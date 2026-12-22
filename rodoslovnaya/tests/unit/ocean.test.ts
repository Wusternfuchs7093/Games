import { beforeEach, describe, expect, it } from 'vitest';
import { FOOD, OCEAN, PREDATOR, PRESSURE, SWIMMER } from '../../src/config/ocean';
import { Rng } from '../../src/core/rng';
import { defaultGenome, makePart } from '../../src/genome/genome';
import { newLineage } from '../../src/genome/start';
import { FollowCamera } from '../../src/stages/ocean/camera';
import { flowAt, STREAMS } from '../../src/stages/ocean/currents';
import { foodAround } from '../../src/stages/ocean/food';
import { OceanSim } from '../../src/stages/ocean/sim';
import { coverAt, floorAt, kelpAt, solidAt } from '../../src/stages/ocean/terrain';

const STEP = 1 / 60;
let sim: OceanSim;
const start = (genome = defaultGenome()) => {
  sim = new OceanSim();
  sim.init({ ...newLineage(), genome, dna: 100 });
};
beforeEach(() => start());
const run = (seconds: number, each?: () => void) => {
  for (let t = 0; t < seconds; t += STEP) {
    each?.();
    sim.update(STEP);
  }
};
const kinds = () => sim.events.map((e) => e.kind);
/** Open water far away from the predator. */
const place = (x: number, y: number, z: number) => Object.assign(sim.player, { x, y, z, speed: 0, vy: 0 });
const openSpot = (depth: number) => {
  for (let z = -200; z < 260; z += 7) for (let x = -200; x < 200; x += 7) {
    if (Math.hypot(x - PREDATOR.home.x, z - PREDATOR.home.z) < 130 || Math.hypot(x - OCEAN.nest.x, z - OCEAN.nest.z) < 60) continue;
    if (floorAt(x, z) < -depth - 8 && kelpAt(x, z) === 0 && solidAt(x, -depth, z) > 5 && flowAt(x, -depth, z).power === 0) return { x, z };
  }
  throw new Error('no open water');
};

describe('map', () => {
  it('has all three layers inside 120 m and closed shores', () => {
    let deep = 0, light = 0, middle = 0;
    for (let x = -290; x <= 290; x += 10) for (let z = -290; z <= 290; z += 10) {
      const d = -floorAt(x, z);
      expect(d).toBeLessThanOrEqual(OCEAN.maxDepth);
      if (d > 70) deep++; else if (d > 30) middle++; else light++;
    }
    for (const n of [deep, light, middle]) expect(n).toBeGreaterThan(400);
    for (let q = -298; q <= 298; q += 20) for (const [x, z] of [[q, 298], [q, -298], [298, q], [-298, q]] as const) expect(floorAt(x, z)).toBeGreaterThan(0);
  });

  it('keeps the nest free and safe', () => {
    const { x, z } = OCEAN.nest, y = floorAt(x, z);
    expect(-y).toBeLessThan(PRESSURE.startLimit - PRESSURE.band);
    for (let a = 0; a < 6; a += 0.5) expect(solidAt(x + Math.sin(a) * 5, y + 3, z + Math.cos(a) * 5)).toBeGreaterThan(1);
  });

  it('streams stay in the water above the sea bed', () => {
    for (const s of STREAMS) for (const p of s.points) {
      expect(p.y).toBeLessThan(-3);
      expect(p.y).toBeGreaterThan(floorAt(p.x, p.z) + 1);
    }
  });

  it('has kelp to hide in and every kind of food', () => {
    let kelp = 0;
    const found = new Set<string>();
    for (let x = -260; x < 260; x += 40) for (let z = -260; z < 260; z += 40) {
      if (kelpAt(x, z) > 0.3) { kelp++; expect(coverAt(x, floorAt(x, z) + 2, z)).toBeGreaterThan(0.5); }
      for (const f of foodAround(x, z, 1)) { found.add(f.kind); expect(f.y).toBeLessThan(0); expect(solidAt(f.x, f.y, f.z)).toBeGreaterThan(0); }
    }
    expect(kelp).toBeGreaterThan(5);
    expect([...found].sort()).toEqual(Object.keys(FOOD).sort());
  });
});

describe('camera', () => {
  it('never enters a rock or the sea bed, wherever the fish swims and looks', () => {
    const r = new Rng(3), cam = new FollowCamera();
    let blocked = 0, frames = 0, worst = 9;
    for (let i = 0; i < 60; i++) {
      const x = r.range(-250, 250), z = r.range(-250, 250);
      place(x, floorAt(x, z) + r.range(0.6, 9), z);
      if (sim.player.y > -2) continue;
      sim.health = 60;
      sim.update(STEP);
      cam.snap(sim.player);
      cam.yaw = r.range(0, 6.28);
      const move = { x: r.range(-1, 1), y: 1 }, lift = r.range(-1, 0.4);
      for (let k = 0; k < 150; k++) {
        cam.rotate(r.range(-14, 20), r.range(-14, 14));
        Object.assign(sim.input, { move, lift, heading: cam.heading, pitch: cam.pitch, dash: k === 40 });
        sim.health = 60;
        sim.update(STEP);
        cam.update(STEP, sim.player, 2.2, true);
        const d = solidAt(cam.position.x, cam.position.y, cam.position.z);
        worst = Math.min(worst, d);
        frames++;
        if (cam.distance < 5) blocked++;
      }
    }
    console.log('camera: closest to a rock', worst.toFixed(2), 'm, pulled in', blocked, 'of', frames);
    expect(worst).toBeGreaterThan(0.12);
    expect(blocked).toBeGreaterThan(200);
  });
});

describe('swimming', () => {
  it('goes where the camera looks and levels out when the fingers are lifted', () => {
    const o = openSpot(15);
    place(o.x, -15, o.z);
    sim.input.heading = 1;
    sim.input.move = { x: 0, y: 1 };
    sim.input.lift = 1;
    run(1.5);
    expect(sim.player.heading).toBeCloseTo(1, 1);
    expect(sim.player.y).toBeGreaterThan(-15);
    expect(sim.player.pitch).toBeGreaterThan(0.3);
    sim.input.move = { x: 0, y: 0 };
    sim.input.lift = 0;
    run(2.5);
    expect(Math.abs(sim.player.pitch)).toBeLessThan(0.03);
    expect(sim.player.speed).toBeLessThan(0.05);
  });

  it('dashes for stamina and gets tired', () => {
    const o = openSpot(15);
    place(o.x, -15, o.z);
    sim.input.move = { x: 0, y: 1 };
    run(1);
    const calm = sim.player.speed;
    sim.input.dash = true;
    run(0.3);
    expect(sim.player.speed).toBeGreaterThan(calm * 1.6);
    expect(sim.stamina).toBeLessThan(80);
    for (let i = 0; i < 6; i++) { sim.input.dash = true; run(0.55); }
    expect(kinds()).toContain('tired');
    run(8);
    expect(sim.stamina).toBe(SWIMMER.stamina);
  });

  it('jumps out of the water in a dash and falls back', () => {
    const o = openSpot(3);
    place(o.x, -3, o.z);
    sim.input.lift = 1;
    let top = -9;
    sim.input.dash = true;
    run(3, () => { top = Math.max(top, sim.player.y); if (sim.player.y > 0) sim.input.lift = 0; });
    expect(top).toBeGreaterThan(0.5);
    expect(sim.player.y).toBeLessThanOrEqual(0);
    expect(kinds()).toContain('splash');
  });

  it('is carried by a stream', () => {
    const s = STREAMS[0]!.points, p = s[Math.floor(s.length / 4)]!, q = s[Math.floor(s.length / 4) + 1]!;
    place(p.x, p.y, p.z);
    run(1);
    const go = (sim.player.x - p.x) * (q.x - p.x) + (sim.player.z - p.z) * (q.z - p.z);
    expect(go).toBeGreaterThan(0);
    expect(Math.hypot(sim.player.x - p.x, sim.player.z - p.z)).toBeGreaterThan(3);
  });
});

describe('pressure', () => {
  it('hurts 3 per second below the limit only', () => {
    const o = openSpot(45);
    place(o.x, -28, o.z);
    run(3);
    expect(sim.health).toBe(sim.stats.health);
    place(o.x, -45, o.z);
    run(5);
    expect(sim.stats.health - sim.health).toBeCloseTo(15, 0);
  });

  it('a generation that lived near the limit gives 20 m more', () => {
    const o = openSpot(26);
    place(o.x, -26, o.z);
    run(PRESSURE.adaptTime - 2);
    sim.evolve(sim.lineage.genome, sim.lineage.dna);
    expect(sim.limit).toBe(30);
    place(o.x, -26, o.z);
    run(PRESSURE.adaptTime + 1);
    sim.evolve(sim.lineage.genome, sim.lineage.dna);
    expect(sim.limit).toBe(50);
    expect(sim.near).toBe(0);
    expect(sim.lineage.generation).toBe(3);
  });

  it('death returns to the nest and takes a tenth of the DNA', () => {
    const o = openSpot(60);
    place(o.x, -60, o.z);
    sim.health = 1;
    run(1);
    expect(kinds()).toContain('death');
    expect(sim.atNest).toBe(true);
    expect(sim.lineage.dna).toBe(90);
    expect(sim.health).toBe(sim.stats.health);
  });
});

describe('food', () => {
  const eatOne = (kind: string) => {
    for (let x = -240; x < 240; x += 40) for (let z = -240; z < 60; z += 40) {
      const f = foodAround(x, z, 1).find((q) => q.kind === kind && -q.y < 28 && Math.hypot(q.x - PREDATOR.home.x, q.z - PREDATOR.home.z) > 90);
      if (!f) continue;
      place(f.x, f.y, f.z - 0.6);
      sim.player.heading = 0;
      sim.food = [f];
      const before = sim.lineage.dna;
      sim.update(STEP);
      const eaten = sim.events.find((e) => e.kind === 'eat');
      if (eaten) return { gain: sim.lineage.dna - before, id: f.id };
    }
    throw new Error(`nothing eaten: ${kind}`);
  };

  it('is eaten by touching it and comes back later', () => {
    const { gain, id } = eatOne('berry');
    expect(gain).toBeGreaterThanOrEqual(2);
    expect(sim.serialize().eaten.some(([k]) => k === id)).toBe(true);
    sim.time += FOOD.berry.respawn + 1;
    expect(sim.serialize().eaten.some(([k]) => k === id)).toBe(false);
  });

  it('gives more to the right mouth', () => {
    const g = defaultGenome();
    g.parts = g.parts.filter((p) => p.kind !== 'simpleMouth');
    g.parts.push(makePart(g, 'herbivoreMouth'));
    start(g);
    const plant = eatOne('berry').gain;
    const h = defaultGenome();
    h.parts = h.parts.filter((p) => p.kind !== 'simpleMouth');
    h.parts.push(makePart(h, 'predatorJaw'));
    start(h);
    expect(plant).toBeGreaterThan(eatOne('berry').gain);
  });
});

describe('predator', () => {
  /** Both in the open, the predator looks at the player. */
  const meet = (gap: number, depth = 20) => {
    const o = openSpot(depth);
    place(o.x, -depth, o.z);
    Object.assign(sim.predator, { x: o.x, y: -depth, z: o.z - gap, heading: 0, pitch: 0 });
  };

  it('warns 0.6 s before every strike, then bites', () => {
    meet(9);
    let warned = -1, hurt = -1;
    run(12, () => {
      if (warned < 0 && kinds().includes('warn')) warned = sim.time;
      if (hurt < 0 && kinds().includes('hurt')) hurt = sim.time;
    });
    expect(kinds()).toContain('noticed');
    expect(warned).toBeGreaterThan(0);
    expect(hurt - warned).toBeGreaterThan(PREDATOR.warn - 0.03);
  });

  it('is fooled by distance and does not follow into the nest', () => {
    meet(40);
    run(3);
    expect(sim.predator.state).toBe('roam');
    const { x, z } = OCEAN.nest;
    place(x, floorAt(x, z) + 3, z);
    Object.assign(sim.predator, { x, y: floorAt(x, z) + 6, z: z - 20, heading: 0 });
    run(5);
    expect(sim.health).toBe(sim.stats.health);
  });

  it('flees when it is bitten enough and pays once', () => {
    meet(2);
    const dna = sim.lineage.dna;
    for (let i = 0; i < 40 && sim.predator.state !== 'flee'; i++) {
      sim.health = 60;
      const p = sim.player, q = sim.predator;
      Object.assign(q, { x: p.x, y: p.y, z: p.z + 2.4 });
      p.heading = 0;
      sim.pick({ kind: 'predator' });
      sim.input.bite = true;
      run(0.6);
    }
    expect(sim.predator.state).toBe('flee');
    run(1);
    expect(kinds().filter((k) => k === 'beaten')).toHaveLength(1);
    expect(sim.lineage.dna).toBeGreaterThanOrEqual(dna + PREDATOR.reward);
  });
});

it('a save brings everything back', () => {
  run(2, () => { sim.input.move = { x: 0.3, y: 1 }; });
  sim.limit = 50;
  sim.near = 12;
  const saved = JSON.parse(JSON.stringify(sim.serialize()));
  const again = new OceanSim();
  again.init(sim.lineage, saved);
  expect(again.serialize()).toEqual(saved);
});

import { beforeEach, describe, expect, it } from 'vitest';
import { CELL, CELL_FIGHT, CELL_FOOD, CELL_WORLD } from '../../src/config/cell';
import { PARTS } from '../../src/config/parts';
import { complexity, makePart } from '../../src/genome/genome';
import { cellGenome, dietOf, newLineage, toFish } from '../../src/genome/start';
import { sanitizeSave } from '../../src/save/db';
import { armsOf, spikesAt } from '../../src/stages/cell/arms';
import { CellSim, type Neighbour } from '../../src/stages/cell/sim';
import { ownerOf } from '../../src/stages/cell/species';
import type { PartKind } from '../../src/config/parts';
import type { Diet } from '../../src/stages/stage';

const STEP = 1 / 60;
let sim: CellSim;
const open = (diet: Diet = 'both', seed = 5) => { sim = new CellSim(); sim.init(newLineage(diet), undefined, seed); };
beforeEach(() => open());
const run = (seconds: number, each?: () => void) => { for (let t = 0; t < seconds; t += STEP) { each?.(); sim.update(STEP); } };
const kinds = () => sim.events.map((e) => e.kind);

describe('cell stage', () => {
  it('starts calm: nobody can hurt a newborn at once', () => {
    for (let seed = 1; seed < 9; seed++) {
      open('plant', seed);
      run(4);
      expect(sim.health).toBe(sim.stats.health);
    }
  });

  it('swims to the finger and stops there', () => {
    const to = { x: sim.player.x + 2, z: sim.player.z - 1 };
    sim.immortal = true;
    sim.input.to = to;
    run(6);
    expect(Math.hypot(sim.player.x - to.x, sim.player.z - to.z)).toBeLessThan(0.6);
  });

  it('grows five times and then may leave', () => {
    sim.immortal = true;
    for (let i = 1; i <= 5; i++) sim.setProgress(i / CELL.sizes);
    expect(kinds().filter((k) => k === 'grow').length).toBe(CELL.sizes - 1);
    expect(kinds()).toContain('grown');
  });

  it('a pair comes when called and the offspring keeps the progress', () => {
    sim.immortal = true;
    sim.setProgress(0.35);
    sim.callMate();
    run(25);
    expect(kinds()).toContain('met');
    sim.evolve(cellGenome('plant'), 7);
    expect(sim.lineage).toMatchObject({ generation: 2, dna: 7 });
    expect(sim.progress).toBeGreaterThanOrEqual(0.35);
    expect(sim.mate).toBeNull();
  });

  it('keeps its state in a save', () => {
    sim.setProgress(0.5);
    run(2);
    const s = sim.serialize(), again = new CellSim();
    again.init(sim.lineage, s);
    expect(again.progress).toBeCloseTo(0.5, 1);
    expect(again.size).toBe(sim.size);
  });

  it('stays finite and cheap for ten minutes of wandering', () => {
    sim.immortal = true;
    run(600, () => { sim.input.move = { x: Math.sin(sim.time * 0.3), y: Math.cos(sim.time * 0.2) }; sim.events.length = 0; });
    expect(Number.isFinite(sim.player.x + sim.player.z + sim.health)).toBe(true);
    expect(sim.cells.length + sim.bits.length + sim.toxins.length).toBeLessThan(90);
  });
});

/** Empties the water, so that a test sees only what it puts there. */
const lonely = () => {
  (sim as unknown as { populate(): void }).populate = () => {};
  sim.bits = []; sim.algae = []; sim.cells = []; sim.toxins = []; sim.murk = []; sim.events = [];
};
/** Puts one neighbour of this kind in front of the nose, `gap` away. */
const put = (id: string, size: number, gap: number, heading: number, more: Partial<Neighbour> = {}): Neighbour => {
  const maker = sim as unknown as { spawnCell(first: boolean): void };
  for (let i = 0; i < 4000; i++) {
    maker.spawnCell(true);
    const c = sim.cells.pop()!;
    if (c.species.id !== id) continue;
    const p = sim.player;
    Object.assign(c, { x: p.x + Math.sin(p.heading) * gap, z: p.z + Math.cos(p.heading) * gap, heading, size, full: 36, health: 36, timer: 99, leader: false, ...more });
    sim.cells.push(c);
    return c;
  }
  throw new Error(`${id} never appears`);
};
const wear = (...list: PartKind[]) => {
  const g = structuredClone(sim.lineage.genome);
  for (const k of list) g.parts.push(makePart(g, k));
  sim.evolve(g, 0);
};

describe('food of a cell', () => {
  it('takes time, slows down and falls out after a blow', () => {
    open('meat');
    lonely();
    const drop = () => sim.bits.push({ id: 1, kind: 'meat', ...sim.mouth(), vx: 0, vz: 0, size: 0.3, phase: 0 });
    drop();
    run(0.1);
    expect(sim.meal).not.toBeNull();
    expect(sim.progress).toBe(0);
    run(CELL_FOOD.meat.chew);
    expect(kinds().filter((k) => k === 'chew').length).toBe(CELL_FOOD.meat.bites);
    expect(kinds()).toContain('eat');
    expect(sim.progress).toBeGreaterThan(0);
    drop();
    run(0.1);
    put('burr', 1, 0.5, 0);
    run(0.2);
    expect(kinds()).toContain('hurt');
    expect(kinds()).toContain('drop');
  });

  it('grows on algae only for those who eat plants', () => {
    for (const diet of ['plant', 'meat'] as const) {
      open(diet);
      const a = sim.algae[0]!, node = a.nodes[0]!;
      lonely();
      sim.algae = [a];
      Object.assign(sim.player, { x: node.x, z: node.z - 0.6, heading: 0 });
      run(0.7);
      expect(kinds().includes('eat'), diet).toBe(diet === 'plant');
      expect(kinds().includes('refuse'), diet).toBe(diet === 'meat');
    }
  });
});

describe('fight of cells', () => {
  it('a hunter shows its jump, misses who moved away and gets dizzy', () => {
    open('meat');
    lonely();
    const c = put('snap', 1, 2.2, Math.PI, { mood: 'stalk', timer: 5 });
    run(6);
    expect(kinds()).toContain('windup');
    expect(kinds()).toContain('hurt');

    open('meat');
    lonely();
    const d = put('snap', 1, 2.2, Math.PI, { mood: 'windup', timer: CELL_FIGHT.windup });
    run(CELL_FIGHT.windup - CELL_FIGHT.locked + 0.02);
    sim.player.x += 1.6;
    run(CELL_FIGHT.locked + CELL_FIGHT.lunge + 0.1);
    expect(kinds()).not.toContain('hurt');
    expect(d.mood).toBe('dazed');
    expect(c).toBeDefined();
  });

  it('a bite from behind is stronger than head against head, and bites in a row grow', () => {
    const first = (heading: number, mood: Neighbour['mood']) => {
      open('meat');
      lonely();
      put('snap', 1, 1.05, heading, { mood });
      run(0.05);
      const hit = sim.events.find((e) => e.kind === 'hit');
      return hit?.kind === 'hit' ? hit : null;
    };
    const back = first(0, 'stalk')!, front = first(Math.PI, 'stalk')!;
    expect(back.crit).toBe(true);
    expect(front.crit).toBe(false);
    expect(back.damage).toBeGreaterThan(front.damage * 2);
    expect(kinds()).toContain('clash');
    expect(CELL_FIGHT.combo).toEqual([...CELL_FIGHT.combo].sort());
  });

  it('a shell stops teeth from the back, not from the head', () => {
    const bite = (heading: number) => { open('meat'); lonely(); sim.setProgress(0.45); sim.cells = []; sim.events = []; const u = sim.unit; put('chest', u, 1.1 * u, heading); run(0.05); return kinds(); };
    expect(bite(0)).toContain('block');
    expect(bite(Math.PI)).not.toContain('block');
  });

  it('spikes guard only the side on which they grow', () => {
    const g = cellGenome('meat'), p = makePart(g, 'spikes', 0.5, 1.45);
    g.parts.push(p);
    const a = armsOf(g);
    expect(spikesAt(a, Math.PI / 2)).toBeGreaterThan(0);
    expect(spikesAt(a, -Math.PI / 2)).toBeGreaterThan(0);
    expect(spikesAt(a, 0)).toBe(0);
  });

  it('gives a dash only to the owner of a jet and a discharge only to the owner of the organ', () => {
    open('meat');
    lonely();
    sim.input.dash = sim.input.zap = true;
    run(0.05);
    expect(kinds()).not.toContain('dash');
    expect(kinds()).not.toContain('zap');
    wear('jet', 'electro');
    const c = put('bun', 1, 1.8, 0);
    sim.input.dash = sim.input.zap = true;
    run(0.05);
    expect(kinds()).toEqual(expect.arrayContaining(['dash', 'zap']));
    expect(sim.stamina).toBeLessThan(CELL.stamina);
    expect(sim.charge).toBeLessThan(0.1);
    expect(c.mood).toBe('dazed');
  });
});

describe('body parts of a cell', () => {
  it('every one has a neighbour that wears it', () => {
    for (const k of Object.keys(PARTS) as PartKind[]) if (PARTS[k].cell) expect(ownerOf(k), k).toBeDefined();
  });

  it('a leader surely drops its part and picking it up unlocks it', () => {
    open('meat');
    lonely();
    sim.setProgress(0.25);
    put('spark', sim.unit, 1.05 * sim.unit, 0, { leader: true, health: 1 });
    run(0.05);
    expect(sim.shards.map((s) => s.part)).toEqual(['electro']);
    Object.assign(sim.shards[0]!, { x: sim.player.x, z: sim.player.z });
    run(1);
    expect(sim.lineage.unlocked).toContain('electro');
    expect(kinds()).toContain('part');
  });

  it('a meteorite falls only in the second half of the stage', () => {
    open('both');
    sim.immortal = true;
    sim.setProgress(CELL_WORLD.meteors[0] - 0.02);
    run(3);
    expect(kinds()).not.toContain('meteor');
    sim.setProgress(CELL_WORLD.meteors[0]);
    run(3);
    expect(kinds().filter((k) => k === 'meteor').length).toBe(1);
    expect(sim.shards.some((s) => s.from === 'stone')).toBe(true);
  });
});

describe('from cell to fish', () => {
  it('keeps mouth and colours, swaps the flagellum for fins', () => {
    for (const diet of ['meat', 'plant', 'both'] as const) {
      const cell = cellGenome(diet), fish = toFish(cell);
      expect(dietOf(cell)).toBe(diet);
      expect(dietOf(fish)).toBe(diet);
      expect(fish.skin).toEqual(cell.skin);
      expect(fish.parts.map((p) => p.kind)).toEqual(expect.arrayContaining(['fins', 'tailFin']));
      expect(cell.parts.every((p) => PARTS[p.kind].cell)).toBe(true);
      expect(complexity(fish)).toBeLessThanOrEqual(24);
    }
  });
});

describe('saves', () => {
  it('move the single save of old versions into the ocean stage with all parts', () => {
    const s = sanitizeSave({ version: 2, place: 'ocean', lineage: { genome: null, generation: 4, dna: 77 }, ocean: { x: 1, y: -9, z: 2, limit: 50 }, visit: null })!;
    expect(s).toMatchObject({ stage: 'ocean', place: 'stage', lineage: { generation: 4, dna: 77 }, ocean: { limit: 50 } });
    expect(s.lineage.unlocked.length).toBe(Object.keys(PARTS).length);
    expect(sanitizeSave({ version: 1, genome: {} })!.place).toBe('editor');
  });

  it('survive a round trip and damage', () => {
    const s = sanitizeSave({ version: 3, updated: 5, stage: 'cell', place: 'stage', lineage: newLineage('meat', 'Род'), cell: { progress: 0.4, x: NaN }, starts: {} })!;
    expect(sanitizeSave(structuredClone(s))).toEqual(s);
    expect(s.cell).toMatchObject({ progress: 0.4, x: 0 });
    for (const bad of [null, 5, {}, { version: 0, updated: 1 }, { version: 9 }]) expect(sanitizeSave(bad)).toBeNull();
  });
});

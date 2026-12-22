import { beforeEach, describe, expect, it } from 'vitest';
import { CELL } from '../../src/config/cell';
import { PARTS } from '../../src/config/parts';
import { complexity } from '../../src/genome/genome';
import { cellGenome, dietOf, newLineage, toFish } from '../../src/genome/start';
import { sanitizeSave } from '../../src/save/db';
import { CellSim } from '../../src/stages/cell/sim';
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

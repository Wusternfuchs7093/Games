import { describe, expect, it } from 'vitest';
import { BODY } from '../../src/config/body';
import { PART_LIST, PART_RULES, PARTS } from '../../src/config/parts';
import { partPrice, visitCost } from '../../src/genome/economy';
import { canCarry, cloneGenome, complexity, defaultGenome, isPaired, makePart, sanitizeGenome } from '../../src/genome/genome';
import { randomGenome } from '../../src/genome/random';
import { computeStats } from '../../src/genome/stats';

const seeds = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);

describe('genome', () => {
  it('gives the same random body for the same seed', () => {
    expect(randomGenome(42)).toEqual(randomGenome(42));
    expect(randomGenome(42)).not.toEqual(randomGenome(43));
  });

  it('keeps every random body within limits', () => {
    for (const s of seeds) {
      const g = randomGenome(s);
      expect(g.spine.length).toBeGreaterThanOrEqual(BODY.minVertebrae);
      expect(g.spine.length).toBeLessThanOrEqual(BODY.maxVertebrae);
      for (let i = 1; i < g.spine.length; i++) {
        const gap = g.spine[i - 1]!.z - g.spine[i]!.z;
        expect(gap).toBeGreaterThanOrEqual(BODY.minGap - 1e-9);
        expect(gap).toBeLessThanOrEqual(BODY.maxGap + 1e-9);
      }
      expect(complexity(g)).toBeLessThanOrEqual(PART_RULES.complexityLimit);
      for (const p of g.parts) {
        const d = PARTS[p.kind];
        expect(g.parts.filter((q) => q.kind === p.kind).length).toBeLessThanOrEqual(d.max);
        expect(p.t).toBeGreaterThanOrEqual(d.range[0]);
        expect(p.t).toBeLessThanOrEqual(d.range[1]);
      }
      expect(sanitizeGenome(structuredClone(g))).toEqual(g);
    }
  });

  it('respects the budget of a random body', () => {
    for (const s of seeds) {
      const g = randomGenome(s, 120);
      expect(g.parts.reduce((a, p) => a + partPrice(p), 0)).toBeLessThanOrEqual(120);
    }
  });

  it('repairs damaged data', () => {
    const junk = [null, 5, {}, { spine: [{ z: NaN }], parts: 'x' }, {
      spine: Array.from({ length: 30 }, () => ({ z: Infinity, y: 99, r: -4, flat: NaN })),
      parts: [{ kind: 'nope' }, { kind: 'toString' }, { kind: 'fins', t: 9, level: 77, uid: 1 }, { kind: 'fins', uid: 1 }, null],
    }];
    for (const j of junk) {
      const g = sanitizeGenome(j);
      expect(JSON.stringify(g)).not.toContain('null');
      expect(new Set(g.parts.map((p) => p.uid)).size).toBe(g.parts.length);
      expect(computeStats(g, 'land').speed).toBeGreaterThan(0);
    }
  });

  it('limits complexity, counts and slots', () => {
    const g = defaultGenome();
    expect(canCarry(g, 'predatorJaw')).toBe(false);
    for (let i = 0; i < 9; i++) if (canCarry(g, 'fins')) g.parts.push(makePart(g, 'fins'));
    expect(g.parts.filter((p) => p.kind === 'fins').length).toBe(3);
    for (const d of PART_LIST) while (canCarry(g, d.kind)) g.parts.push(makePart(g, d.kind));
    expect(complexity(g)).toBeLessThanOrEqual(24);
  });

  it('makes parts on the middle line single', () => {
    const g = defaultGenome();
    expect(isPaired(makePart(g, 'spikes', 0.5, 0.1))).toBe(false);
    expect(isPaired(makePart(g, 'spikes', 0.5, 1))).toBe(true);
    expect(isPaired(makePart(g, 'fins', 0.5, 0))).toBe(true);
  });
});

describe('prices', () => {
  it('charges levels by the table', () => {
    expect([1, 2, 3].map((level) => partPrice({ kind: 'predatorJaw', level: level as 1 }))).toEqual([30, 54, 90]);
  });

  it('returns everything within a visit and half later', () => {
    const start = defaultGenome();
    const now = cloneGenome(start);
    const spikes = makePart(now, 'spikes');
    now.parts.push(spikes);
    expect(visitCost(start, now)).toBe(35);
    spikes.level = 2;
    expect(visitCost(start, now)).toBe(63);
    now.parts.pop();
    expect(visitCost(start, now)).toBe(0);
    now.parts = now.parts.filter((p) => p.kind !== 'fins');
    expect(visitCost(start, now)).toBe(-10);
  });

  it('charges only the difference for a better level of an old part', () => {
    const start = defaultGenome();
    const now = cloneGenome(start);
    now.parts.find((p) => p.kind === 'fins')!.level = 2;
    expect(visitCost(start, now)).toBe(16);
    expect(visitCost(now, start)).toBe(-8);
  });
});

describe('stats', () => {
  it('lets narrow fins make quicker legs', () => {
    const slim = defaultGenome(), wide = defaultGenome();
    slim.parts.find((p) => p.kind === 'fins')!.width = 0.6;
    wide.parts.find((p) => p.kind === 'fins')!.width = 1.6;
    expect(computeStats(slim, 'land').speed).toBeGreaterThan(computeStats(wide, 'land').speed);
    expect(computeStats(wide, 'land').bite).toBeGreaterThan(computeStats(slim, 'land').bite);
  });

  it('makes a body without fins slower and harder to notice on land', () => {
    const g = defaultGenome(), worm = defaultGenome();
    worm.parts = worm.parts.filter((p) => p.kind !== 'fins');
    expect(computeStats(worm, 'land').speed).toBeLessThan(computeStats(g, 'land').speed);
    expect(computeStats(worm, 'land').visibility).toBeCloseTo(0.8);
  });
});

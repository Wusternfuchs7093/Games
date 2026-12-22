import { describe, expect, it } from 'vitest';
import { EDITOR } from '../../src/config/editor';
import { EditorSession } from '../../src/editor/session';
import { defaultGenome } from '../../src/genome/genome';

const open = (dna = 400) => new EditorSession(defaultGenome(), dna);

describe('editor session', () => {
  it('undoes and redoes exactly 30 steps', () => {
    const s = open();
    const start = structuredClone(s.genome);
    for (let i = 0; i < EDITOR.undoSteps; i++) s.paint({ glowPower: i / 100 });
    const end = structuredClone(s.genome);
    let n = 0;
    while (s.canUndo) { s.undo(); n++; }
    expect(n).toBe(30);
    expect(s.genome).toEqual(start);
    while (s.canRedo) s.redo();
    expect(s.genome).toEqual(end);
    for (let i = 0; i < 10; i++) s.paint({ glowPower: 0.5 + i / 100 });
    n = 0;
    while (s.canUndo) { s.undo(); n++; }
    expect(n).toBe(30);
  });

  it('makes one undo step of a long gesture', () => {
    const s = open();
    const before = s.genome.spine[2]!.r;
    s.begin();
    for (let i = 0; i < 20; i++) s.shapeVertebra(2, { r: before + i * 0.005 });
    s.commit();
    s.undo();
    expect(s.genome.spine[2]!.r).toBe(before);
    expect(s.canUndo).toBe(false);
  });

  it('refuses what is too expensive or too complex and changes nothing', () => {
    const s = open(40);
    expect(s.add('shell')).toEqual({ ok: false, why: 'dna' });
    expect(s.genome).toEqual(defaultGenome());
    const rich = open(9999);
    for (const k of ['shell', 'ramHead', 'strongTail', 'crest', 'sail', 'chameleon', 'healingSlime'] as const) expect(rich.add(k).ok).toBe(true);
    expect(rich.complexity).toBe(23);
    expect(rich.add('inkSac')).toEqual({ ok: false, why: 'complexity' });
  });

  it('replaces the mouth and takes full price back in the same visit', () => {
    const s = open();
    s.add('predatorJaw');
    expect(s.genome.parts.filter((p) => /Mouth|Jaw/.test(p.kind)).length).toBe(1);
    // 30 for the jaw, half of 10 for the old mouth.
    expect(s.dna).toBe(400 - 30 + 5);
    s.add('simpleMouth');
    expect(s.dna).toBe(400 - 10 + 5);
    s.undo();
    s.undo();
    expect(s.dna).toBe(400);
  });

  it('cancels a gesture completely', () => {
    const s = open();
    s.begin();
    const r = s.add('spikes', 0.5, 1);
    expect(s.part(r.uid!)).toBeDefined();
    s.cancel();
    expect(s.genome).toEqual(defaultGenome());
    expect(s.canUndo).toBe(false);
  });

  it('always affords a random body', () => {
    for (let i = 0; i < 60; i++) {
      const s = open(i * 5);
      s.randomize(i * 31 + 7);
      expect(s.dna).toBeGreaterThanOrEqual(0);
    }
  });

  it('keeps 4 to 8 vertebrae', () => {
    const s = open();
    for (let i = 0; i < 9; i++) s.addVertebra(1);
    expect(s.genome.spine.length).toBe(8);
    for (let i = 0; i < 9; i++) s.removeVertebra(1);
    expect(s.genome.spine.length).toBe(4);
  });
});

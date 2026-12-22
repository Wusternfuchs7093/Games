import { BODY } from '../config/body';
import { EDITOR } from '../config/editor';
import { PARTS, PART_LIST, PART_RULES, type PartKind } from '../config/parts';
import { clamp } from '../core/math';
import { visitCost } from '../genome/economy';
import { canCarry, centreSpine, cloneGenome, complexity, makePart, placePart, relaxSpine } from '../genome/genome';
import { randomGenome } from '../genome/random';
import { resampleSpine } from '../genome/start';
import type { Genome, Level, PartGene, Skin } from '../genome/types';

export type Refusal = 'dna' | 'complexity' | 'count';
export interface Rules {
  /** Parts the kin has found. */
  allowed: ReadonlySet<PartKind>;
  /** Cells stay short and round. */
  cell: boolean;
}
const FREE: Rules = { allowed: new Set(PART_LIST.map((p) => p.kind)), cell: false };
export type Outcome = { ok: true } | { ok: false; why: Refusal };
const OK: Outcome = { ok: true };
const no = (why: Refusal): Outcome => ({ ok: false, why });

/** One visit to the nest: the body being edited, its price and the undo history. Knows nothing about the screen. */
export class EditorSession {
  genome: Genome;
  /** The body that entered the editor. */
  baseline: Genome;
  private past: Genome[] = [];
  private future: Genome[] = [];
  private held: Genome | null = null;

  constructor(genome: Genome, readonly purse: number, baseline: Genome = genome, readonly rules: Rules = FREE) {
    this.genome = cloneGenome(genome);
    this.baseline = cloneGenome(baseline);
  }

  get dna(): number { return this.purse - visitCost(this.baseline, this.genome); }
  get complexity(): number { return complexity(this.genome); }
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }
  get dragging(): boolean { return this.held !== null; }
  part(uid: number | null): PartGene | undefined { return this.genome.parts.find((p) => p.uid === uid); }

  private remember(before: Genome): void {
    this.past.push(before);
    if (this.past.length > EDITOR.undoSteps) this.past.shift();
    this.future = [];
  }

  /** One finished change, one undo step. A change that costs too much is taken back. */
  apply(change: (g: Genome) => Outcome | void): Outcome {
    const before = cloneGenome(this.genome);
    const res = change(this.genome) ?? OK;
    if (!res.ok || this.dna < 0) {
      this.genome = before;
      return res.ok ? no('dna') : res;
    }
    if (JSON.stringify(before) !== JSON.stringify(this.genome)) this.remember(before);
    return OK;
  }

  /** A long gesture: any number of changes between begin and commit make one undo step. */
  begin(): void { this.held ??= cloneGenome(this.genome); }

  commit(): void {
    const before = this.held;
    this.held = null;
    if (before && JSON.stringify(before) !== JSON.stringify(this.genome)) this.remember(before);
  }

  cancel(): void {
    if (this.held) this.genome = this.held;
    this.held = null;
  }

  /** Back to the start of the gesture without ending it. */
  restart(): void {
    if (this.held) this.genome = cloneGenome(this.held);
  }

  undo(): void { this.step(this.past, this.future); }
  redo(): void { this.step(this.future, this.past); }

  private step(from: Genome[], to: Genome[]): void {
    this.cancel();
    const g = from.pop();
    if (!g) return;
    to.push(this.genome);
    this.genome = g;
  }

  /** Says whether the part can be added now, taking into account the one it would replace. */
  check(kind: PartKind): Outcome {
    const g = cloneGenome(this.genome);
    const res = insert(g, kind);
    if (!res.ok) return res;
    return this.purse - visitCost(this.baseline, g) < 0 ? no('dna') : OK;
  }

  /** Adds a part and returns its id. Works inside a gesture too. */
  add(kind: PartKind, t?: number, a?: number): Outcome & { uid?: number } {
    let uid = 0;
    const change = (g: Genome): Outcome => {
      const res = insert(g, kind, t, a);
      uid = g.parts[g.parts.length - 1]?.uid ?? 0;
      return res;
    };
    if (this.held) {
      const can = this.check(kind);
      if (!can.ok) return can;
      change(this.genome);
      return { ok: true, uid };
    }
    const res = this.apply(change);
    return res.ok ? { ok: true, uid } : res;
  }

  remove(uid: number): void {
    const cut = (g: Genome) => { g.parts = g.parts.filter((p) => p.uid !== uid); };
    if (this.held) cut(this.genome);
    else this.apply(cut);
  }

  /** Level of a kind of part. All parts of one kind share it. */
  levelOf(kind: PartKind): Level { return levelIn(this.genome, kind); }

  setLevel(kind: PartKind, level: Level): Outcome {
    return this.apply((g) => { for (const p of g.parts) if (p.kind === kind) p.level = level; });
  }

  /** Price of moving all parts of one kind to another level. */
  levelCost(kind: PartKind, level: Level): number {
    const g = cloneGenome(this.genome);
    for (const p of g.parts) if (p.kind === kind) p.level = level;
    return visitCost(this.baseline, g) - visitCost(this.baseline, this.genome);
  }

  /** Shape of a part is free. Call inside a gesture. */
  shapePart(uid: number, patch: Partial<Pick<PartGene, 't' | 'a' | 'size' | 'tilt' | 'width'>>): void {
    const p = this.part(uid);
    if (p) placePart(Object.assign(p, patch));
  }

  /** Length and number of vertebrae that this stage allows. */
  private get room(): { min: number; max: number; bones: number } {
    return this.rules.cell ? { min: 0.66, max: 1.5, bones: 5 } : { min: 1, max: (BODY.maxVertebrae - 1) * 0.62, bones: BODY.maxVertebrae };
  }

  /** Pulls the nose or the tail to a new place. Vertebrae appear and vanish by themselves. Call inside a gesture. */
  stretch(end: 'nose' | 'tail', z: number, y: number): void {
    this.restart();
    const s = this.genome.spine, last = s.length - 1, stay = (end === 'nose' ? s[last]! : s[0]!).z, { min, max, bones } = this.room;
    const length = clamp(end === 'nose' ? z - stay : stay - z, min, max), gap = length / last;
    const n = gap < 0.28 || gap > 0.56 ? clamp(Math.round(length / 0.42) + 1, BODY.minVertebrae, bones) : s.length;
    const next = resampleSpine(s, n, length), tip = end === 'nose' ? 0 : n - 1, shift = stay - next[n - 1 - tip]!.z;
    const dy = y - next[tip]!.y;
    next.forEach((v, i) => {
      v.z += shift;
      v.y += dy * [1, 0.45, 0.12][Math.abs(i - tip)]! || 0;
    });
    relaxSpine(next, n - 1 - tip);
    this.genome.spine = next;
  }

  /** Lifts one place of the back; the neighbours follow a little. Call inside a gesture. */
  bend(i: number, dy: number): void {
    this.restart();
    const { spine } = this.genome;
    spine.forEach((v, k) => { v.y += dy * ([1, 0.4][Math.abs(k - i)] ?? 0); });
    relaxSpine(spine, i);
  }

  /** Length of the body and what this stage allows. */
  get length(): number { const s = this.genome.spine; return s[0]!.z - s[s.length - 1]!.z; }
  get lengths(): { min: number; max: number } { return this.room; }

  /** Makes the whole body bigger or smaller and keeps its proportions. Call inside a gesture. */
  resize(length: number): void {
    this.restart();
    const { min, max } = this.room, k = clamp(length, min, max) / this.length;
    for (const v of this.genome.spine) { v.z *= k; v.y *= k; v.r *= k; }
    relaxSpine(this.genome.spine);
  }

  /** Sets thickness or width of one place, or of the whole body when `i` is null. Call inside a gesture. */
  shapeBody(i: number | null, field: 'r' | 'flat', value: number): void {
    this.restart();
    const { spine } = this.genome;
    if (i !== null && spine[i]) spine[i][field] = value;
    else {
      const k = value / this.average(field);
      for (const v of spine) v[field] *= k;
    }
    relaxSpine(spine);
  }

  average(field: 'r' | 'flat'): number { return this.genome.spine.reduce((s, v) => s + v[field], 0) / this.genome.spine.length; }

  centre(): void { centreSpine(this.genome.spine); }

  paint(patch: Partial<Skin>): void {
    if (this.held) Object.assign(this.genome.skin, patch);
    else this.apply((g) => { Object.assign(g.skin, patch); });
  }

  /** A random body that the player can afford. */
  randomize(seed: number): void {
    this.apply((g) => {
      for (let budget = this.purse; ; budget = Math.floor(budget * 0.8)) {
        const r = randomGenome(seed, budget, this.rules);
        // New ids, so that parts of the old body count as removed.
        const top = Math.max(0, ...g.parts.map((p) => p.uid), ...this.baseline.parts.map((p) => p.uid));
        r.parts.forEach((p, k) => { p.uid = top + 1 + k; });
        if (visitCost(this.baseline, r) <= this.purse) {
          Object.assign(g, r);
          return;
        }
      }
    });
  }
}

const levelIn = (g: Genome, kind: PartKind): Level => g.parts.reduce<Level>((m, p) => (p.kind === kind && p.level > m ? p.level : m), 1);

function insert(g: Genome, kind: PartKind, t?: number, a?: number): Outcome {
  const d = PARTS[kind], level = levelIn(g, kind);
  if (d.slot) g.parts = g.parts.filter((p) => PARTS[p.kind].slot !== d.slot);
  if (g.parts.filter((p) => p.kind === kind).length >= d.max) return no('count');
  if (complexity(g) + d.complexity > PART_RULES.complexityLimit) return no('complexity');
  if (!canCarry(g, kind)) return no('count');
  const spot = t ?? freeSpot(g, kind);
  const part = makePart(g, kind, spot, a);
  part.level = level;
  g.parts.push(part);
  return OK;
}

/** Default place along the body that is not taken by the same kind of part. */
function freeSpot(g: Genome, kind: PartKind): number {
  const d = PARTS[kind];
  const taken = g.parts.filter((p) => p.kind === kind).map((p) => p.t);
  const spots = [d.t, d.t + 0.3, d.t - 0.2, d.t + 0.15, d.t + 0.45, d.t - 0.1].filter((t) => t >= d.range[0] && t <= d.range[1]);
  return spots.find((t) => taken.every((q) => Math.abs(q - t) > 0.1)) ?? d.t;
}

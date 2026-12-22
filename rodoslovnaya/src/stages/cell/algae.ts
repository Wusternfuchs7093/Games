import type { PartKind } from '../../config/parts';
import type { Rng } from '../../core/rng';

export interface AlgaNode { x: number; z: number; size: number; eaten: boolean }

/** A cluster of algae: green balls held together by stems, like a model of a molecule. */
export class Alga {
  readonly nodes: AlgaNode[];
  turn: number;
  constructor(
    readonly id: number, public x: number, public z: number,
    /** Length unit of the size class in which it has grown. */
    readonly u: number,
    private readonly shape: readonly (readonly [number, number])[],
    /** Stems between the balls. */
    readonly links: readonly (readonly [number, number])[],
    /** A body part that ripens inside. */
    public bud: PartKind | null, private readonly phase: number, sizes: readonly number[],
  ) {
    this.turn = phase;
    this.nodes = shape.map((_, i) => ({ x: 0, z: 0, size: sizes[i]! * u, eaten: false }));
    this.place();
  }

  private place(): void {
    const c = Math.cos(this.turn), s = Math.sin(this.turn);
    this.shape.forEach(([x, z], i) => { const n = this.nodes[i]!; n.x = this.x + (x * c - z * s) * this.u; n.z = this.z + (x * s + z * c) * this.u; });
  }

  drift(dt: number, time: number): void {
    this.x += Math.sin(time * 0.3 + this.phase) * 0.1 * this.u * dt;
    this.z += Math.cos(time * 0.26 + this.phase) * 0.1 * this.u * dt;
    this.turn += 0.09 * Math.sin(this.phase * 5 + 1) * dt;
    this.place();
  }
}

type Shape = { at: [number, number][]; links: [number, number][] };
const round = (n: number, r: number, shift = 0): [number, number][] => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * 6.2832 + shift) * r, Math.sin((i / n) * 6.2832 + shift) * r]);

const SHAPES: readonly ((r: Rng) => Shape)[] = [
  // A ring of six with side balls.
  (r) => {
    const at = round(6, 0.68), links: [number, number][] = at.map((_, i) => [i, (i + 1) % 6]);
    for (const i of [r.int(0, 1), r.int(2, 3), 5]) { const [x, z] = at[i]!; at.push([x * 1.95, z * 1.95]); links.push([i, at.length - 1]); }
    return { at, links };
  },
  // A bent chain.
  (r) => {
    const n = r.int(5, 7);
    return { at: Array.from({ length: n }, (_, i) => [(i - (n - 1) / 2) * 0.62, (i % 2 ? 0.27 : -0.27) + 0.12 * Math.sin(i)]), links: Array.from({ length: n - 1 }, (_, i) => [i, i + 1]) };
  },
  // A star with branches.
  () => ({ at: [[0, 0], ...round(3, 0.72), ...round(3, 1.38, 0.24)], links: [[0, 1], [0, 2], [0, 3], [1, 4], [2, 5], [3, 6]] }),
];

export function growAlga(id: number, r: Rng, x: number, z: number, u: number, bud: PartKind | null): Alga {
  const { at, links } = r.pick(SHAPES)(r);
  return new Alga(id, x, z, u, at, links, bud, r.range(0, 6.28), at.map((_, i) => (i === 0 ? 0.36 : r.range(0.26, 0.34))));
}

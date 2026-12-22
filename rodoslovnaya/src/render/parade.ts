import type { PerspectiveCamera, Scene } from 'three';
import { advance } from '../body/drive';
import { Rng } from '../core/rng';
import { randomGenome } from '../genome/random';
import { computeStats } from '../genome/stats';
import type { Form } from '../genome/types';
import { Creature } from './creature';

const RINGS = [{ r: 3.6, n: 7 }, { r: 6.8, n: 13 }, { r: 10.2, n: 30 }];
const FAR = 12.5;

/** A crowd of random creatures moving in circles: a check of the body generator, animation and speed. */
export class Parade {
  private readonly list: { c: Creature; r: number; speed: number; skip: number }[] = [];
  private next = 0;
  private tick = 0;
  private readonly rng = new Rng(Math.floor(Math.random() * 2 ** 31));

  constructor(private readonly scene: Scene, private readonly form: Form, private readonly count: number) {}

  /** Bodies appear a few at a time so that the frame does not freeze. */
  private spawn(): void {
    let i = this.next++, ring = RINGS[0]!;
    for (const q of RINGS) {
      ring = q;
      if (i < q.n) break;
      i -= q.n;
    }
    const g = randomGenome(this.rng.int(1, 2 ** 31));
    const c = new Creature(g, this.form, { lod: true });
    const a = (i / ring.n) * Math.PI * 2;
    const m = c.motion;
    m.x = Math.sin(a) * ring.r;
    m.z = Math.cos(a) * ring.r;
    m.heading = a + Math.PI / 2;
    if (this.form === 'water') m.y = this.rng.range(-0.7, 1.4);
    this.scene.add(c.root);
    this.list.push({ c, r: ring.r, speed: Math.min(1.7, computeStats(g, this.form).speed * 0.7), skip: 0 });
  }

  update(dt: number, camera: PerspectiveCamera): void {
    for (let k = 0; k < 2 && this.next < this.count; k++) this.spawn();
    this.tick++;
    this.list.forEach((q, i) => {
      const { c } = q, m = c.motion;
      const far = Math.hypot(m.x - camera.position.x, m.z - camera.position.z) > FAR;
      c.setFar(far);
      q.skip += dt;
      // Distant creatures move their bones every third frame.
      if (far && (this.tick + i) % 3 !== 0) return;
      const step = q.skip;
      q.skip = 0;
      // Keep to the circle.
      const off = Math.hypot(m.x, m.z) - q.r;
      const along = Math.atan2(m.x, m.z) + Math.PI / 2;
      const err = Math.atan2(Math.sin(along - m.heading), Math.cos(along - m.heading));
      advance(m, q.speed, q.speed / q.r + err * 1.5 + off * 0.6, step);
      c.update(step);
    });
  }

  dispose(): void {
    for (const { c } of this.list) c.dispose();
    this.list.length = 0;
  }
}

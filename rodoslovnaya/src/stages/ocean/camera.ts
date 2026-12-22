import { CAMERA as C } from '../../config/ocean';
import { angleDelta, clamp, damp } from '../../core/math';
import { freeWay, solidAt, type Point } from './terrain';

/** Camera behind the fish. Moves closer when a rock or the sea bed is in the way. */
export class FollowCamera {
  yaw = Math.PI;
  pitch: number = C.neutralPitch;
  readonly position: Point = { x: 0, y: 0, z: 0 };
  readonly look: Point = { x: 0, y: 0, z: 0 };
  private far: number = C.distance;
  private hold = 0;

  /** Direction of view on the horizontal plane. */
  get heading(): number { return this.yaw + Math.PI; }

  rotate(dx: number, dy: number): void {
    this.yaw -= dx * 0.0075;
    this.pitch = clamp(this.pitch + dy * 0.006, -1.1, 1.25);
    this.hold = 1.6;
  }

  snap(p: Point & { heading: number }): void {
    this.yaw = p.heading + Math.PI;
    this.pitch = C.neutralPitch;
    Object.assign(this.look, { x: p.x, y: p.y, z: p.z });
    this.far = C.distance;
    this.hold = 0;
  }

  /** `size` is the length of the body, `turning` says that the stick is pushed. */
  update(dt: number, p: Point & { heading: number; pitch: number }, size: number, turning: boolean): void {
    this.hold = Math.max(0, this.hold - dt);
    if (this.hold === 0 && turning) {
      // Slowly returns behind the tail, except when the fish swims towards the viewer.
      const off = angleDelta(this.yaw, p.heading + Math.PI);
      if (Math.abs(off) < 2.4) this.yaw += off * Math.min(1, dt * 0.9);
      this.pitch = damp(this.pitch, C.neutralPitch - p.pitch * 0.45, 0.9, dt);
    }
    const k = dt === 0 ? 1 : 1 - Math.exp(-11 * dt);
    this.look.x += (p.x - this.look.x) * k;
    this.look.y += (p.y - this.look.y) * k;
    this.look.z += (p.z - this.look.z) * k;

    // The view point rises above the body as far as rocks allow.
    const up = freeWay(p, 0, 1, 0, C.height, Math.min(C.margin, Math.max(0.05, solidAt(p.x, p.y, p.z) - 0.05)));
    const from = { x: this.look.x, y: this.look.y + up, z: this.look.z };
    if (solidAt(from.x, from.y, from.z) < 0.3) Object.assign(from, { x: p.x, y: p.y, z: p.z });
    const c = Math.cos(this.pitch), dx = Math.sin(this.yaw) * c, dy = Math.sin(this.pitch), dz = Math.cos(this.yaw) * c;
    const want = Math.max(C.distance, size * 2.1);
    const margin = Math.min(C.margin, Math.max(0.1, solidAt(from.x, from.y, from.z) - 0.06));
    const free = Math.max(0, freeWay(from, dx, dy, dz, want, margin));
    // Closer at once, back smoothly.
    this.far = free < this.far ? free : Math.min(free, damp(this.far, free, 2.5, dt));
    this.position.x = from.x + dx * this.far;
    this.position.y = from.y + dy * this.far;
    this.position.z = from.z + dz * this.far;
    this.aim.x = from.x;
    this.aim.y = from.y;
    this.aim.z = from.z;
  }

  /** Point in the middle of the screen. */
  readonly aim: Point = { x: 0, y: 0, z: 0 };
  /** Distance to the fish now. */
  get distance(): number { return this.far; }
}

import type { PerspectiveCamera } from 'three';
import { Vector3 } from 'three';
import { clamp, damp } from '../core/math';

/** Camera that circles around a point. */
export class Orbit {
  yaw = 0.95;
  pitch = 0.24;
  distance = 5.2;
  readonly target = new Vector3();
  private readonly shown = new Vector3();
  private near = 5.2;

  rotate(dx: number, dy: number): void {
    this.yaw -= dx * 0.0085;
    this.pitch = clamp(this.pitch + dy * 0.0065, -0.25, 1.35);
  }

  zoom(k: number): void {
    this.distance = clamp(this.distance * k, 2.2, 13);
  }

  apply(cam: PerspectiveCamera, dt: number, floor: number): void {
    const f = dt === 0 ? 1 : dt;
    this.shown.lerp(this.target, dt === 0 ? 1 : 1 - Math.exp(-9 * f));
    this.near = dt === 0 ? this.distance : damp(this.near, this.distance, 10, dt);
    // Narrow screens need more distance to fit the same width.
    const d = this.near * Math.max(1, 1.25 / cam.aspect);
    const c = Math.cos(this.pitch);
    cam.position.set(
      this.shown.x + Math.sin(this.yaw) * c * d,
      Math.max(floor + 0.15, this.shown.y + Math.sin(this.pitch) * d),
      this.shown.z + Math.cos(this.yaw) * c * d,
    );
    cam.lookAt(this.shown);
    cam.updateMatrixWorld();
  }
}

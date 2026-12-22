import { angleDelta, clamp, damp } from '../core/math';
import type { Stats } from '../genome/stats';
import type { Motion } from './motion';

/** Turns a stick into movement relative to the camera. */
export function steer(m: Motion, stick: { x: number; y: number }, cameraHeading: number, stats: Stats, dt: number): void {
  const push = Math.min(1, Math.hypot(stick.x, stick.y));
  let turn = 0;
  let speed = 0;
  if (push > 0.12) {
    const want = cameraHeading + Math.atan2(-stick.x, stick.y);
    const off = angleDelta(m.heading, want);
    turn = clamp(off * 4, -stats.turn, stats.turn);
    // Slow down for sharp turns.
    speed = stats.speed * push * clamp(1.15 - Math.abs(off) / 2.2, 0.15, 1);
  }
  advance(m, speed, turn, dt);
}

export function advance(m: Motion, speed: number, turn: number, dt: number): void {
  m.turn = damp(m.turn, turn, 9, dt);
  m.speed = damp(m.speed, speed, 4, dt);
  if (Math.abs(m.speed) < 0.01) m.speed = 0;
  if (Math.abs(m.turn) < 0.005) m.turn = 0;
  m.heading += m.turn * dt;
  m.x += Math.sin(m.heading) * m.speed * dt;
  m.z += Math.cos(m.heading) * m.speed * dt;
}

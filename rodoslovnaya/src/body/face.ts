import { Quaternion, Vector3 } from 'three';
import { ACTING, MOODS, type Mood } from '../config/face';
import { clamp } from '../core/math';
import { Rng } from '../core/rng';
import { Spring } from '../core/spring';
import { BONES, eyeBone, type BodyData } from './sculpt';
import { follow, type Pose } from './motion';

const RAD = Math.PI / 180;
const q0 = new Quaternion(), q1 = new Quaternion(), q2 = new Quaternion();
const v0 = new Vector3(), v1 = new Vector3(), v2 = new Vector3();
const spring = (v: number, [k, d]: readonly [number, number]) => new Spring(v, k, d);

/** Acting of a creature: eyes, lids, mouth and swallowing. Runs after the body has been posed. */
export class Face {
  mood: Mood = 'calm';
  /** Direction to look at in creature space; null lets the eyes wander. */
  look: Vector3 | null = null;
  /** 0 closed, 1 wide open. */
  mouth = 0;
  private readonly upper = spring(MOODS.calm.upper, ACTING.lidSpring);
  private readonly lower = spring(MOODS.calm.lower, ACTING.lidSpring);
  private readonly frown = spring(0, ACTING.lidSpring);
  private readonly pupil = spring(1, ACTING.lidSpring);
  private readonly jaw = spring(0, ACTING.mouthSpring);
  private readonly gaze = new Vector3(0, 0, 1);
  private readonly glance = new Vector3(0, 0, 1);
  private readonly rng: Rng;
  private nextBlink = 1;
  private blink = 1;
  private nextGlance = 0.5;
  private readonly lumps: number[] = [];

  constructor(private readonly body: BodyData, seed: number) {
    this.rng = new Rng(seed + 501);
    this.nextBlink = this.rng.range(0.4, ACTING.blinkEvery[1]);
  }

  /** A lump of food travels down the body. */
  gulp(): void {
    if (this.lumps.length < 4) this.lumps.push(0);
    this.jaw.kick(-9);
  }

  /** Sudden wide eyes or a flinch. */
  startle(): void {
    this.upper.kick(500);
    this.lower.kick(-400);
  }

  update(dt: number, pose: Pose): void {
    const m = MOODS[this.mood];
    this.upper.target = m.upper;
    this.lower.target = m.lower;
    this.frown.target = m.frown;
    this.pupil.target = m.pupil;
    this.jaw.target = clamp(this.mouth, 0, 1);
    for (const s of [this.upper, this.lower, this.frown, this.pupil, this.jaw]) s.update(dt);

    this.nextBlink -= dt;
    if (this.nextBlink < 0) {
      this.blink = 0;
      this.nextBlink = this.rng.chance(0.18) ? 0.28 : this.rng.range(...ACTING.blinkEvery);
    }
    this.blink = Math.min(1, this.blink + dt / ACTING.blinkTime);
    const shut = Math.sin(this.blink * Math.PI);

    this.nextGlance -= dt;
    if (this.nextGlance < 0) {
      this.nextGlance = this.rng.range(...ACTING.glanceEvery);
      this.glance.set(this.rng.range(-0.9, 0.9), this.rng.range(-0.45, 0.5), this.rng.range(0.4, 1)).normalize();
    }
    // Eyes jump to a new point quickly instead of drifting.
    this.gaze.lerp(this.look ?? this.glance, 1 - Math.exp(-16 * dt)).normalize();

    this.poseEyes(pose, shut);
    this.poseMouth(pose);
    this.poseLumps(dt, pose);
  }

  private poseEyes(pose: Pose, shut: number): void {
    for (const e of this.body.eyes) {
      const ball = eyeBone(e.index, 0);
      const centre = pose.pos[ball]!;
      follow(this.body, pose, e.t, e.c, centre, q0);
      const look = v0.set(...e.look), side = v1.set(...e.x), up = v2.set(...e.y);

      // Direction of the gaze seen from this eye.
      const d = goal.copy(this.gaze).applyQuaternion(q1.copy(q0).invert());
      const ahead = d.dot(look);
      let yaw = Math.atan2(d.dot(side), Math.max(0.25, ahead)), pitch = Math.asin(clamp(d.dot(up), -1, 1));
      if (ahead < -0.3) yaw = pitch = 0;
      yaw = clamp(yaw, -ACTING.eyeTurn, ACTING.eyeTurn);
      pitch = clamp(pitch, -ACTING.eyeTurn * 0.75, ACTING.eyeTurn * 0.75);
      goal.copy(look).addScaledVector(side, Math.tan(yaw)).addScaledVector(up, Math.tan(pitch)).normalize();
      const turn = q1.setFromUnitVectors(look, goal);

      pose.rot[ball]!.copy(q0).multiply(turn);
      const pupil = eyeBone(e.index, 1);
      pose.rot[pupil]!.copy(pose.rot[ball]!);
      // A wide pupil sinks a little, otherwise its edge would come through the lids.
      const wide = clamp(this.pupil.value, 0.35, 1.3);
      pose.pos[pupil]!.copy(look).multiplyScalar(e.r * (PUPIL_OUT - 0.6 * Math.max(0, wide - 0.95))).applyQuaternion(pose.rot[pupil]!).add(centre);
      pose.scale[pupil]!.setScalar(wide);

      const u = Math.max(-6, this.upper.value) * (1 - shut) - 6 * shut;
      const l = Math.min(6, this.lower.value) * (1 - shut) - 6 * shut;
      const lid = (joint: number, angle: number, tilt: number) => {
        const b = eyeBone(e.index, joint);
        pose.pos[b]!.copy(centre);
        pose.rot[b]!.copy(q0)
          .multiply(q2.setFromAxisAngle(look, tilt * e.side))
          .multiply(q2.setFromAxisAngle(side, angle * RAD));
      };
      lid(2, clamp(u, -8, 95) - ACTING.restEdge, this.frown.value);
      lid(3, clamp(l, -95, 8) + ACTING.restEdge, -0.3 * this.frown.value);
    }
  }

  private poseMouth(pose: Pose): void {
    const m = this.body.mouth;
    if (!m) return;
    const o = clamp(this.jaw.value, -0.25, 1.3);
    follow(this.body, pose, m.t, m.p, pose.pos[BONES.mouth]!, pose.rot[BONES.mouth]!);
    pose.scale[BONES.mouth]!.set(1 + 0.18 * o, 1 + 0.95 * o, 1 + 0.3 * o);
    m.jaws.forEach((hinge, i) => {
      const b = BONES.mouth + 1 + i;
      follow(this.body, pose, m.t, hinge, pose.pos[b]!, pose.rot[b]!);
      pose.rot[b]!.multiply(q2.setFromAxisAngle(v0.set(...m.up), (i === 0 ? 1 : -1) * 0.75 * o * m.sign));
    });
  }

  private poseLumps(dt: number, pose: Pose): void {
    const n = BONES.tail;
    for (let i = 0; i < n; i++) pose.scale[i]!.set(1, 1, 1);
    for (let k = this.lumps.length - 1; k >= 0; k--) {
      const p = (this.lumps[k]! += dt / ACTING.gulpTime);
      if (p >= 1) {
        this.lumps.splice(k, 1);
        continue;
      }
      const at = p * 0.75, size = ACTING.gulpSize * Math.sin(p * Math.PI);
      for (let i = 0; i < n; i++) {
        const w = 1 + size * Math.exp(-(((i / (n - 1) - at) / 0.13) ** 2));
        pose.scale[i]!.x *= w;
        pose.scale[i]!.y *= w;
      }
    }
  }
}

/** How far the pupil sits from the centre of the eye, in radii. */
export const PUPIL_OUT = 0.98;
const goal = new Vector3();

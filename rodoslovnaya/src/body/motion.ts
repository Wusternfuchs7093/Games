import { Quaternion, Vector3, Matrix4 } from 'three';
import { MESH, SWIM, WALK } from '../config/body';
import { angleDelta, clamp, damp, lerp, smooth } from '../core/math';
import { BONES, limbBone, type BodyData } from './sculpt';
import type { LegPlan } from './stance';

/** What the creature is doing right now. Position is on the ground on land and at the body centre in water. */
export interface Motion {
  x: number;
  y: number;
  z: number;
  /** 0 looks along +Z, grows towards +X. */
  heading: number;
  /** Forward speed, metres per second. */
  speed: number;
  /** Radians per second. */
  turn: number;
  /** Speed of tilting up or down, radians per second. */
  tilt?: number;
}

/** Position and rotation of every bone in creature space. */
export interface Pose {
  pos: Vector3[];
  rot: Quaternion[];
  scale: Vector3[];
}

const N = MESH.spineBones;
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0);

/** Bends the chain of spine and tail bones. Segment lengths never change. */
class Chain {
  private readonly len: number[] = [];
  private readonly restPitch: number[] = [];
  readonly yaw: number[];
  readonly pitch: number[];
  readonly count: number;

  constructor(private readonly body: BodyData) {
    this.count = N + MESH.tailBones;
    for (let i = 0; i < this.count - 1; i++) {
      const a = body.rest[i]!, b = body.rest[i + 1]!;
      const l = Math.hypot(a[1] - b[1], a[2] - b[2]);
      this.len.push(l);
      // Pitch of the direction towards the nose.
      this.restPitch.push(l > 1e-6 ? Math.asin(clamp((a[1] - b[1]) / l, -1, 1)) : this.restPitch[i - 1] ?? 0);
    }
    this.yaw = this.len.map(() => 0);
    this.pitch = [...this.restPitch];
  }

  restore(): void {
    for (let i = 0; i < this.pitch.length; i++) {
      this.yaw[i] = 0;
      this.pitch[i] = this.restPitch[i]!;
    }
  }

  /** Slope that brings the chain to the given heights. */
  setHeights(y: number[]): void {
    for (let i = 0; i < y.length - 1; i++) {
      this.pitch[i] = Math.asin(clamp((y[i]! - y[i + 1]!) / (this.len[i]! || 1), -0.95, 0.95));
    }
  }

  length(i: number): number {
    return this.len[i]!;
  }

  solve(pose: Pose, anchor: number, y: number, x = 0): void {
    const p = pose.pos;
    p[anchor]!.set(x, y, this.body.rest[anchor]![2]);
    const dir = (i: number, out: Vector3) => {
      const c = Math.cos(this.pitch[i]!);
      return out.set(Math.sin(this.yaw[i]!) * c, Math.sin(this.pitch[i]!), Math.cos(this.yaw[i]!) * c);
    };
    const d = new Vector3();
    for (let i = anchor - 1; i >= 0; i--) p[i]!.copy(p[i + 1]!).addScaledVector(dir(i, d), this.len[i]!);
    for (let i = anchor; i < this.count - 1; i++) p[i + 1]!.copy(p[i]!).addScaledVector(dir(i, d), -this.len[i]!);
    for (let i = 0; i < this.count; i++) {
      const a = Math.max(0, i - 1), b = Math.min(this.count - 2, i);
      const yaw = (this.yaw[a]! + this.yaw[b]!) / 2;
      const pitch = (this.pitch[a]! + this.pitch[b]! - this.restPitch[a]! - this.restPitch[b]!) / 2;
      pose.rot[i]!.setFromAxisAngle(Y, yaw).multiply(tmpQ.setFromAxisAngle(X, -pitch));
    }
  }
}

const tmpQ = new Quaternion(), tmpV = new Vector3(), tmpW = new Vector3(), tmpM = new Matrix4();

/** Moves a rest point together with the spine at `t`. */
export function follow(body: BodyData, pose: Pose, t: number, rest: readonly number[], outP: Vector3, outQ: Quaternion): void {
  const f = clamp(t, 0, 1) * (N - 1), i = Math.min(N - 2, Math.floor(f)), k = f - i;
  const move = (b: number, out: Vector3) => {
    const r = body.rest[b]!;
    return out.set(rest[0]! - r[0], rest[1]! - r[1], rest[2]! - r[2]).applyQuaternion(pose.rot[b]!).add(pose.pos[b]!);
  };
  move(i, outP);
  move(i + 1, tmpW);
  outP.lerp(tmpW, k);
  outQ.copy(pose.rot[i]!).slerp(pose.rot[i + 1]!, k);
}

export interface Rig {
  readonly pose: Pose;
  update(dt: number, m: Motion): void;
}

const emptyPose = (body: BodyData): Pose => ({
  pos: Array.from({ length: BONES.count }, (_, i) => new Vector3(...body.rest[i]!)),
  rot: Array.from({ length: BONES.count }, () => new Quaternion()),
  scale: Array.from({ length: BONES.count }, () => new Vector3(1, 1, 1)),
});

/** Swimming: a wave runs along the whole spine and grows towards the tail. */
export class SwimRig implements Rig {
  readonly pose: Pose;
  private readonly chain: Chain;
  private phase = 0;
  private amp: number = SWIM.idleAmplitude;
  private bend = 0;
  private arch = 0;
  private speed = 0;

  constructor(private readonly body: BodyData) {
    this.pose = emptyPose(body);
    this.chain = new Chain(body);
  }

  update(dt: number, m: Motion): void {
    const L = this.body.shape.length;
    this.speed = damp(this.speed, m.speed, 6, dt);
    const drive = clamp(this.speed / 3, 0, 1);
    this.amp = damp(this.amp, lerp(SWIM.idleAmplitude, SWIM.amplitude, smooth(0, 0.7, drive)), 5, dt);
    this.bend = damp(this.bend, clamp(m.turn / 2, -1, 1), 5, dt);
    this.arch = damp(this.arch, clamp((m.tilt ?? 0) / 2, -1, 1), 5, dt);
    const f = Math.min(SWIM.maxFrequency, SWIM.idleFrequency + (SWIM.frequencyPerSpeed * this.speed) / L);
    this.phase = (this.phase + f * dt * Math.PI * 2) % (Math.PI * 2000);

    const c = this.chain;
    c.restore();
    const segs = c.yaw.length;
    for (let i = 0; i < segs; i++) {
      const t = i / (N - 2);
      const env = 0.14 + 0.86 * Math.min(1.25, t) ** 1.6;
      // The tail trails behind the turn, the head leads it.
      c.yaw[i] = this.amp * env * Math.sin(this.phase - SWIM.phaseSpan * t) * (i >= N - 1 ? 1.25 : 1)
        - this.bend * SWIM.turnBend * (Math.min(t, 1.2) - 0.3);
      c.pitch[i]! -= this.arch * 0.8 * (Math.min(t, 1.2) - 0.3);
    }
    const bob = 0.035 * Math.sin(this.phase * 0.31);
    c.solve(this.pose, 3, this.body.rest[3]![1] + bob);

    for (const fin of this.body.fins) {
      const root = limbBone(fin.pair, fin.side, 0), tip = root + 1;
      const q = this.pose.rot[root]!;
      follow(this.body, this.pose, fin.t, fin.root, this.pose.pos[root]!, q);
      const w = this.phase * 0.5 - fin.pair * 1.1;
      const reach = 0.5 - 0.24 * drive;
      // Around the long axis: up and down strokes. Around the side axis: feathering.
      const flap = reach * Math.sin(w) + 0.18 * this.bend * fin.side;
      const sweep = 0.2 * Math.cos(w) + 0.35 * drive;
      q.multiply(tmpQ.setFromAxisAngle(tmpV.set(0, 0, 1), flap * fin.side));
      q.multiply(tmpQ.setFromAxisAngle(Y, sweep * fin.side));
      tmpV.set(fin.tip[0] - fin.root[0], fin.tip[1] - fin.root[1], fin.tip[2] - fin.root[2]);
      this.pose.pos[tip]!.copy(tmpV).applyQuaternion(q).add(this.pose.pos[root]!);
      this.pose.rot[tip]!.copy(q).multiply(tmpQ.setFromAxisAngle(tmpV.set(0, 0, 1), reach * 0.9 * Math.sin(w - 0.9) * fin.side));
    }
  }
}

interface Foot {
  leg: LegPlan;
  /** Sole position and direction in the world. */
  x: number;
  y: number;
  z: number;
  yaw: number;
  fromX: number;
  fromZ: number;
  fromYaw: number;
  swinging: boolean;
  /** Progress of the current swing. */
  k: number;
  lift: number;
}

/** Walking with planted feet, and crawling for bodies without limbs. */
export class WalkRig implements Rig {
  readonly pose: Pose;
  readonly feet: Foot[];
  private readonly chain: Chain;
  private cycle = 0;
  private wave = 0;
  private bend = 0;
  private crawl = 0;
  private sink = 0;
  private placed = false;
  private moving = false;

  constructor(private readonly body: BodyData, private readonly ground: (x: number, z: number) => number = () => 0) {
    this.pose = emptyPose(body);
    this.chain = new Chain(body);
    this.feet = body.stance.legs.map((leg) => ({
      leg, x: 0, y: 0, z: 0, yaw: 0, fromX: 0, fromZ: 0, fromYaw: 0, swinging: false, k: 0, lift: 0,
    }));
  }

  private home(leg: LegPlan, m: Motion, ahead: number): [number, number, number] {
    // Where the resting place of the foot will be after `ahead` seconds.
    const h = m.heading + m.turn * ahead;
    const mid = m.heading + (m.turn * ahead) / 2;
    const s = Math.sin(h), c = Math.cos(h);
    return [
      m.x + Math.sin(mid) * m.speed * ahead + leg.homeX * c + leg.homeZ * s,
      m.z + Math.cos(mid) * m.speed * ahead - leg.homeX * s + leg.homeZ * c,
      h,
    ];
  }

  update(dt: number, m: Motion): void {
    const { stance, shape } = this.body;
    this.bend = damp(this.bend, clamp(m.turn / 2.2, -1, 1), 5, dt);
    if (stance.mode === 'crawl') this.updateCrawl(dt, m);
    else this.updateFeet(dt, m);

    const c = this.chain;
    const ys = stance.spineY.slice();
    c.restore();
    const legs = stance.mode !== 'crawl';
    const sway = legs ? 0.055 * Math.sin(this.cycle * Math.PI * 2) * (this.moving ? 1 : 0) : 0;
    const bob = legs && this.moving ? 0.03 * stance.stride * Math.cos(this.cycle * Math.PI * 4) : 0;
    const breath = 0.006 * Math.sin(this.wave * 1.7);
    this.wave += dt;
    for (let i = 0; i < N; i++) ys[i]! += legs ? bob * (stance.mode === 'drag' ? 1 - i / N : 1) + breath - this.sink : 0;
    if (!legs) for (let i = 0; i < 3; i++) ys[i]! += 0.02 * Math.sin(this.wave * 1.3) * (1 - i / 3);
    c.setHeights(ys);

    const segs = c.yaw.length;
    const ground = 0.02 + shape.axis(0.93).h * 0.6;
    let y = ys[N - 1]!;
    for (let i = 0; i < segs; i++) {
      const t = i / (N - 2);
      let yaw = -this.bend * 0.8 * (Math.min(1.15, t) - 0.3) + sway * (1 - 2 * Math.min(1, t));
      if (!legs) yaw += this.crawl * (0.35 + 0.65 * Math.min(1, t)) * Math.sin(this.cycle * Math.PI * 2 - t * 6);
      if (i >= N - 1) {
        // The tail hangs down and rests on the ground when it is long enough.
        const l = c.length(i), k = i - (N - 1);
        const goal = Math.max(ground * (1 - 0.25 * k), y - l * (0.12 + 0.18 * k));
        c.pitch[i] = Math.asin(clamp((y - goal) / (l || 1), -0.8, 0.8));
        y -= Math.sin(c.pitch[i]!) * l;
        yaw += 0.16 * Math.sin((legs ? this.cycle * Math.PI * 2 : 0) + this.wave * 0.9 - k * 0.8);
      }
      c.yaw[i] = yaw;
    }
    c.solve(this.pose, 4, ys[4]!);
    if (legs) this.poseLegs(dt, m);
  }

  private updateCrawl(dt: number, m: Motion): void {
    const L = this.body.shape.length;
    const effort = clamp((Math.abs(m.speed) + Math.abs(m.turn) * 0.4) / 0.8, 0, 1);
    this.crawl = damp(this.crawl, WALK.crawlAmplitude * effort + 0.03, 5, dt);
    this.cycle += dt * (0.12 + (WALK.crawlFrequency * (Math.abs(m.speed) + Math.abs(m.turn) * 0.4) * 2) / L);
  }

  private updateFeet(dt: number, m: Motion): void {
    const { stride, legs } = this.body.stance;
    if (!this.placed) {
      this.placed = true;
      for (const f of this.feet) {
        [f.x, f.z, f.yaw] = this.home(f.leg, m, 0);
        f.y = this.ground(f.x, f.z);
      }
    }
    const reach = Math.max(...legs.map((l) => Math.hypot(l.homeX, l.homeZ)));
    const pace = Math.abs(m.speed) + Math.abs(m.turn) * reach;
    const unsettled = this.feet.some((f) => {
      const [x, z] = this.home(f.leg, m, 0);
      return f.swinging || Math.hypot(f.x - x, f.z - z) > WALK.settleDistance;
    });
    this.moving = pace > 0.03 || unsettled;
    if (!this.moving) return;

    const duty = WALK.dutyFactor;
    const freq = Math.max(WALK.minFrequency, (pace * duty) / (2 * stride));
    this.cycle += dt * freq;
    for (const f of this.feet) {
      const ph = (((this.cycle + f.leg.phase) % 1) + 1) % 1;
      if (ph < duty) {
        if (f.swinging) this.plant(f, m, duty / freq);
        continue;
      }
      const k = (ph - duty) / (1 - duty);
      if (!f.swinging) {
        f.swinging = true;
        f.fromX = f.x;
        f.fromZ = f.z;
        f.fromYaw = f.yaw;
      }
      f.k = k;
      // Land half a stance ahead of home, so that the foot passes under the hip in the middle of the step.
      const left = ((1 - k) * (1 - duty)) / freq + (duty / freq) / 2;
      const [tx, tz, tyaw] = this.home(f.leg, m, left);
      const e = k * k * (3 - 2 * k);
      f.x = lerp(f.fromX, tx, e);
      f.z = lerp(f.fromZ, tz, e);
      f.yaw = f.fromYaw + angleDelta(f.fromYaw, tyaw) * e;
      f.y = this.ground(f.x, f.z);
      f.lift = Math.sin(k * Math.PI) * WALK.lift * (f.leg.thigh + f.leg.shin) * clamp(0.35 + pace * 0.5, 0, 1);
    }
  }

  private plant(f: Foot, m: Motion, stanceTime: number): void {
    const [x, z, yaw] = this.home(f.leg, m, stanceTime / 2);
    f.x = x;
    f.z = z;
    f.yaw = yaw;
    f.y = this.ground(x, z);
    f.swinging = false;
    f.lift = 0;
    f.k = 0;
  }

  private poseLegs(dt: number, m: Motion): void {
    const s = Math.sin(m.heading), c = Math.cos(m.heading);
    // Crouch when a planted foot is about to lose the ground, then rise slowly.
    let drop = 0;
    for (const f of this.feet) {
      const { leg } = f;
      const hip = this.pose.pos[limbBone(leg.pair, leg.side, 0)]!;
      follow(this.body, this.pose, leg.t, leg.hip, hip, tmpQ2);
      if (f.swinging) continue;
      const dx = f.x - m.x, dz = f.z - m.z;
      const flat = Math.hypot(dx * c - dz * s - hip.x, dx * s + dz * c - hip.z);
      const full = (leg.thigh + leg.shin) * 0.995;
      const top = f.y - m.y + leg.ankle + Math.sqrt(Math.max(0, full * full - flat * flat));
      drop = Math.max(drop, Math.min(hip.y - top, leg.thigh * 0.6));
    }
    if (drop > 0) for (const p of this.pose.pos) p.y -= drop;
    this.sink = drop > 0 ? this.sink + drop : damp(this.sink, 0, 2.5, dt);

    for (const f of this.feet) {
      const { leg } = f;
      const b0 = limbBone(leg.pair, leg.side, 0);
      const hip = this.pose.pos[b0]!;
      const dx = f.x - m.x, dz = f.z - m.z;
      const ankle = tmpA.set(dx * c - dz * s, f.y - m.y + f.lift + leg.ankle, dx * s + dz * c);

      const to = tmpB.copy(ankle).sub(hip);
      const full = (leg.thigh + leg.shin) * 0.998;
      const d0 = to.length();
      if (d0 > full) {
        to.multiplyScalar(full / d0);
        ankle.copy(hip).add(to);
      }
      const d = Math.max(1e-4, Math.min(d0, full));
      const cosHip = clamp((leg.thigh ** 2 + d * d - leg.shin ** 2) / (2 * leg.thigh * d), -1, 1);
      const dir = to.multiplyScalar(1 / Math.max(1e-6, to.length()));
      // Knees point forward or back and a little outwards.
      const pole = tmpC.set(leg.side * 0.35, 0, leg.knee);
      pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      const knee = this.pose.pos[b0 + 1]!.copy(hip)
        .addScaledVector(dir, leg.thigh * cosHip)
        .addScaledVector(pole, leg.thigh * Math.sqrt(1 - cosHip * cosHip));
      this.pose.pos[b0 + 2]!.copy(ankle);
      aim(this.pose.rot[b0]!, hip, knee, pole);
      aim(this.pose.rot[b0 + 1]!, knee, ankle, pole);
      const tip = f.swinging ? 0.55 * Math.sin(f.k * Math.PI * 2) * clamp(m.speed, 0, 1) : 0;
      this.pose.rot[b0 + 2]!.setFromAxisAngle(Y, angleDelta(m.heading, f.yaw)).multiply(tmpQ.setFromAxisAngle(X, tip));
    }
  }
}

const tmpQ2 = new Quaternion(), tmpA = new Vector3(), tmpB = new Vector3(), tmpC = new Vector3();
const ax = new Vector3(), ay = new Vector3(), az = new Vector3();

/** Rotates a limb that hangs down at rest so that it points from `a` to `b`. */
function aim(out: Quaternion, a: Vector3, b: Vector3, pole: Vector3): void {
  ay.copy(a).sub(b).normalize();
  az.copy(pole);
  // Keep the front of the limb on the front side whichever way the knee bends.
  if (az.z < 0) az.negate();
  az.addScaledVector(ay, -az.dot(ay)).normalize();
  ax.crossVectors(ay, az);
  out.setFromRotationMatrix(tmpM.makeBasis(ax, ay, az));
}

export const makeRig = (body: BodyData, ground?: (x: number, z: number) => number): Rig =>
  body.form === 'land' ? new WalkRig(body, ground) : new SwimRig(body);

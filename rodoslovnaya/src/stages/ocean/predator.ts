import { OCEAN, PREDATOR as P } from '../../config/ocean';
import { angleDelta, clamp, damp } from '../../core/math';
import { Rng } from '../../core/rng';
import { floorAt, freeWay, pushOut, type Point } from './terrain';

export type PredatorState = 'roam' | 'alert' | 'chase' | 'warn' | 'strike' | 'rest' | 'flee';

/** What the predator can know about the player. */
export interface Prey extends Point {
  /** Multiplier of the distance at which the player is noticed. */
  visibility: number;
  /** The nest is out of bounds for the predator. */
  safe: boolean;
}

const SPEED: Record<PredatorState, number> = {
  roam: P.speed, alert: 0.6, chase: P.chaseSpeed, warn: 0.3, strike: P.strikeSpeed, rest: 1.2, flee: P.chaseSpeed * 1.1,
};

/** The first hunter of the ocean. Decides, moves and tells when its bite lands. */
export class Predator {
  x: number = P.home.x;
  y = floorAt(P.home.x, P.home.z) + 9;
  z: number = P.home.z;
  heading = 0;
  pitch = 0;
  speed = 0;
  turn = 0;
  tilt = 0;
  health: number = P.health;
  state: PredatorState = 'roam';
  /** Seconds in the current state. */
  time = 0;
  /** Set once per defeat so that the reward is paid once. */
  beaten = false;
  private hunt = 0;
  private bitten = false;
  private goal: Point = { x: this.x, y: this.y, z: this.z };
  private readonly rng = new Rng(P.seed);

  go(state: PredatorState): void {
    this.state = state;
    this.time = 0;
    this.bitten = false;
  }

  sees(prey: Prey): boolean {
    if (prey.safe) return false;
    const dx = prey.x - this.x, dy = prey.y - this.y, dz = prey.z - this.z, d = Math.hypot(dx, dy, dz);
    let far = P.notice * prey.visibility;
    // Prey behind the back is harder to notice.
    if (Math.abs(angleDelta(this.heading, Math.atan2(dx, dz))) > 1.9) far *= 0.45;
    if (this.state !== 'roam') far *= 1.35;
    return d < far && (d < 2 || freeWay(this, dx / d, dy / d, dz / d, d, 0) > d - 1.5);
  }

  hurt(amount: number): void {
    this.health = Math.max(0, this.health - amount);
    if (this.state === 'flee') return;
    if (this.health <= P.health * P.fleeAt) {
      this.go('flee');
      this.beaten = true;
    } else if (this.state === 'roam' || this.state === 'alert') {
      this.hunt = 0;
      this.go('chase');
    }
  }

  /** Returns the damage dealt to the prey in this step. */
  update(dt: number, prey: Prey): number {
    this.time += dt;
    const dx = prey.x - this.x, dy = prey.y - this.y, dz = prey.z - this.z, d = Math.hypot(dx, dy, dz) || 1;
    let damage = 0, target: Point = prey, turnRate: number = P.turn;

    switch (this.state) {
      case 'roam':
        this.health = Math.min(P.health, this.health + P.regen * dt);
        if (Math.hypot(this.goal.x - this.x, this.goal.z - this.z) < 6 || this.time > 18) this.wander();
        target = this.goal;
        if (this.sees(prey)) this.go('alert');
        break;
      case 'alert':
        if (!this.sees(prey)) { if (this.time > 2) this.go('roam'); }
        else if (this.time > P.alertTime) { this.hunt = 0; this.go('chase'); }
        break;
      case 'chase':
        this.hunt += dt;
        if (prey.safe || d > P.giveUp || this.hunt > P.chaseTime || (this.time > 4 && !this.sees(prey))) this.giveUp();
        else if (d < P.strikeRange && Math.abs(angleDelta(this.heading, Math.atan2(dx, dz))) < 0.5) this.go('warn');
        break;
      case 'warn':
        // Still turns a little, so a dash at the last moment is the way out.
        turnRate = P.turn * 0.8;
        this.hunt += dt;
        if (this.time > P.warn) this.go('strike');
        break;
      case 'strike':
        turnRate = 0.25;
        if (!this.bitten && !prey.safe && this.jawTo(prey) < P.biteRange) {
          this.bitten = true;
          damage = P.damage;
        }
        if (this.time > P.strikeTime) this.go('rest');
        break;
      case 'rest':
        this.hunt += dt;
        if (this.time > P.rest) this.go('chase');
        break;
      case 'flee':
        target = { x: this.x - dx, y: this.y - dy * 0.3, z: this.z - dz };
        if (this.time > P.fleeTime) this.giveUp();
        break;
    }
    this.steer(target, turnRate, dt);
    return damage;
  }

  /** Distance from the jaws to the prey. */
  jawTo(p: Point): number {
    const c = Math.cos(this.pitch) * P.size * 0.7;
    return Math.hypot(p.x - this.x - Math.sin(this.heading) * c, p.y - this.y - Math.sin(this.pitch) * P.size * 0.7, p.z - this.z - Math.cos(this.heading) * c);
  }

  private giveUp(): void {
    this.goal = { x: P.home.x, y: floorAt(P.home.x, P.home.z) + 9, z: P.home.z };
    this.go('roam');
  }

  private wander(): void {
    const a = this.rng.range(0, Math.PI * 2), r = this.rng.range(8, P.roam);
    const x = P.home.x + Math.sin(a) * r, z = P.home.z + Math.cos(a) * r;
    this.goal = { x, y: Math.min(-4, floorAt(x, z) + this.rng.range(5, 13)), z };
    this.time = 0;
  }

  private steer(to: Point, rate: number, dt: number): void {
    const dx = to.x - this.x, dy = to.y - this.y, dz = to.z - this.z;
    let want = Math.atan2(dx, dz);
    let wantPitch = clamp(Math.atan2(dy, Math.hypot(dx, dz)), -0.9, 0.9);
    // Looks ahead and swims around rocks.
    if (this.state !== 'strike') {
      const look = 7, side = (a: number, p: number) =>
        freeWay(this, Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p), look, 1.1);
      if (side(this.heading, this.pitch) < look * 0.8) {
        const l = side(this.heading + 0.7, this.pitch), r = side(this.heading - 0.7, this.pitch), u = side(this.heading, this.pitch + 0.7);
        if (u >= l && u >= r) wantPitch = 0.8;
        else want = this.heading + (l > r ? 0.9 : -0.9);
      }
    }
    const turn = clamp(angleDelta(this.heading, want) * 3, -rate, rate);
    this.turn = damp(this.turn, turn, 8, dt);
    this.heading += this.turn * dt;
    const tilt = clamp((wantPitch - this.pitch) * 3, -rate, rate);
    this.tilt = damp(this.tilt, tilt, 8, dt);
    this.pitch = clamp(this.pitch + this.tilt * dt, -1, 1);
    this.speed = damp(this.speed, SPEED[this.state], this.state === 'strike' ? 14 : 3, dt);
    const c = Math.cos(this.pitch) * this.speed * dt;
    this.x += Math.sin(this.heading) * c;
    this.y += Math.sin(this.pitch) * this.speed * dt;
    this.z += Math.cos(this.heading) * c;
    pushOut(this, 1.1);
    this.y = clamp(this.y, -OCEAN.maxDepth, -1.8);
  }
}

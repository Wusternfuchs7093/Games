import { steer } from '../../body/drive';
import { DIET, FOOD, OCEAN, PREDATOR, PRESSURE, SWIMMER as S, type FoodKind } from '../../config/ocean';
import { EFFECTS } from '../../config/parts';
import { angleDelta, clamp, damp } from '../../core/math';
import { computeStats, mouthPower, power, type Stats } from '../../genome/stats';
import type { Genome } from '../../genome/types';
import type { Lineage, StageModule, StageResult } from '../stage';
import { armsOf, type Arms } from '../cell/arms';
import { flowAt } from './currents';
import { foodAround, type Food } from './food';
import { Predator } from './predator';
import { coverAt, floorAt, pushOut } from './terrain';

export interface OceanInput {
  /** Stick: x to the right, y forward, length up to 1. */
  move: { x: number; y: number };
  /** Rise and dive slider, -1..1. */
  lift: number;
  /** Direction in which the camera looks. */
  heading: number;
  pitch: number;
  dash: boolean;
  bite: boolean;
}

export type OceanEvent =
  | { kind: 'eat'; food: FoodKind; dna: number; x: number; y: number; z: number }
  | { kind: 'bite'; hit: boolean }
  | { kind: 'dash' | 'tired' | 'death' | 'adapted' | 'noticed' | 'escaped' | 'beaten' | 'warn' }
  | { kind: 'hurt'; amount: number }
  | { kind: 'splash'; x: number; z: number; power: number };

export interface OceanSave {
  x: number; y: number; z: number; heading: number;
  health: number;
  limit: number;
  /** Seconds spent near the limit in this generation. */
  near: number;
  time: number;
  /** Eaten food and the time when it comes back. */
  eaten: [string, number][];
  predator: { x: number; y: number; z: number; health: number };
}

export type Target = { kind: 'food'; food: Food } | { kind: 'predator' };

/** Rules of the ocean. No Three.js, no page: the view reads the fields and the list of events. */
export class OceanSim implements StageModule<OceanSave> {
  lineage!: Lineage;
  stats!: Stats;
  arms!: Arms;
  readonly player = { x: 0, y: 0, z: 0, heading: 0, speed: 0, turn: 0, vy: 0, pitch: 0, tilt: 0 };
  readonly input: OceanInput = { move: { x: 0, y: 0 }, lift: 0, heading: 0, pitch: 0, dash: false, bite: false };
  predator = new Predator();
  health = 1;
  stamina: number = S.stamina;
  limit: number = PRESSURE.startLimit;
  /** For checks: nothing hurts. */
  immortal = false;
  near = 0;
  time = 0;
  /** Seconds of the current dash left. */
  dash = 0;
  /** 0..1, power of the stream around the player. */
  flow = 0;
  /** 0..1, how deep the player hides in the kelp. */
  cover = 0;
  target: Target | null = null;
  /** Food around the player that can be seen and eaten now. */
  food: Food[] = [];
  events: OceanEvent[] = [];
  private readonly eaten = new Map<string, number>();
  private staminaWait = 0;
  private hurtAgo = 99;
  private biteWait = 0;
  private foodCheck = 0;
  private airborne = false;
  private picked: Target | null = null;

  init(lineage: Lineage, saved?: OceanSave): void {
    this.lineage = lineage;
    this.stats = computeStats(lineage.genome, 'water');
    this.arms = armsOf(lineage.genome);
    this.health = this.stats.health;
    this.toNest();
    if (saved) {
      Object.assign(this.player, { x: saved.x, y: saved.y, z: saved.z, heading: saved.heading });
      pushOut(this.player, S.radius);
      this.health = clamp(saved.health, 1, this.stats.health);
      this.limit = saved.limit;
      this.near = saved.near;
      this.time = saved.time;
      for (const [id, t] of saved.eaten) this.eaten.set(id, t);
      Object.assign(this.predator, saved.predator);
    }
    this.refreshFood();
  }

  serialize(): OceanSave {
    const { x, y, z, heading } = this.player, q = this.predator;
    return {
      x, y: Math.min(y, -1), z, heading, health: this.health, limit: this.limit, near: this.near, time: this.time,
      eaten: [...this.eaten].filter(([, t]) => t > this.time),
      predator: { x: q.x, y: q.y, z: q.z, health: q.health },
    };
  }

  finish(): StageResult { return { lineage: this.lineage }; }

  dispose(): void {
    this.events = [];
    this.food = [];
    this.eaten.clear();
  }

  get depth(): number { return Math.max(0, -this.player.y); }
  get layer(): number { return OCEAN.layers.reduce((n, l, i) => (this.depth >= l.from ? i : n), 0); }
  get nestDistance(): number {
    const { x, z } = OCEAN.nest;
    return Math.hypot(this.player.x - x, this.player.y - floorAt(x, z) - 1.5, this.player.z - z);
  }
  get atNest(): boolean { return this.nestDistance < OCEAN.nestRadius; }
  /** The predator is busy with the player. */
  get hunted(): boolean { return ['chase', 'warn', 'strike', 'rest'].includes(this.predator.state); }
  get adaptation(): number { return Math.min(1, this.near / PRESSURE.adaptTime); }

  /** A new generation leaves the nest. */
  evolve(genome: Genome, dna: number): void {
    this.lineage.genome = genome;
    this.lineage.dna = dna;
    this.lineage.generation++;
    this.stats = computeStats(genome, 'water');
    this.arms = armsOf(genome);
    if (this.near >= PRESSURE.adaptTime && this.limit < OCEAN.maxDepth) {
      this.limit = Math.min(OCEAN.maxDepth, this.limit + PRESSURE.step);
      this.events.push({ kind: 'adapted' });
    }
    this.near = 0;
    this.health = this.stats.health;
    this.stamina = S.stamina;
    this.toNest();
  }

  /** The player taps a thing to make it the target. */
  pick(t: Target | null): void { this.picked = t; }

  private toNest(): void {
    const { x, z } = OCEAN.nest;
    Object.assign(this.player, { x, y: floorAt(x, z) + 2.6, z, heading: 0, speed: 0, turn: 0, vy: 0, pitch: 0, tilt: 0 });
    this.dash = 0;
    this.airborne = false;
  }

  update(dt: number): void {
    this.time += dt;
    this.move(dt);
    this.breathe(dt);
    this.eat(dt);
    this.fight(dt);
    if (this.health <= 0) this.die();
    this.input.dash = this.input.bite = false;
  }

  // ---- Movement ---------------------------------------------------------------------------------

  private move(dt: number): void {
    const p = this.player, { stats, input } = this;
    const push = Math.min(1, Math.hypot(input.move.x, input.move.y));
    this.dash = Math.max(0, this.dash - dt);
    this.staminaWait -= dt;
    if (this.staminaWait < 0) this.stamina = Math.min(S.stamina, this.stamina + S.staminaRegen * dt);
    if (input.dash && this.dash === 0 && !this.airborne) {
      const cost = S.dashCost * (1 - EFFECTS.jetSaving * 0.7 * this.arms.jet);
      if (this.stamina >= cost) {
        this.stamina -= cost;
        this.staminaWait = S.staminaDelay;
        this.dash = S.dashTime;
        this.events.push({ kind: 'dash' });
      } else this.events.push({ kind: 'tired' });
    }

    const above = p.y > 0;
    if (above) {
      // In the air only the fall is left.
      this.airborne = true;
      p.vy -= S.gravity * dt;
      p.x += Math.sin(p.heading) * p.speed * dt;
      p.z += Math.cos(p.heading) * p.speed * dt;
    } else {
      if (this.airborne) {
        this.airborne = false;
        this.events.push({ kind: 'splash', x: p.x, z: p.z, power: Math.min(1, Math.abs(p.vy) / 9) });
      }
      const boost = this.dash > 0 ? S.dashSpeed : 1;
      const speed = this.dash > 0 ? Math.max(push, 0.999) : push;
      // A dash without the stick goes straight ahead.
      const stick = push > 0.12 ? { x: (input.move.x / push) * speed, y: (input.move.y / push) * speed } : { x: 0, y: 0 };
      const before = p.speed;
      steer(p, stick, input.heading, { ...stats, speed: stats.speed * boost }, dt);
      if (this.dash > 0) {
        const goal = push > 0.12 ? p.speed : stats.speed * boost;
        const next = damp(Math.max(before, p.speed), goal, S.acceleration * 4, dt);
        const more = (Math.max(next, stats.speed * boost * 0.8) - p.speed) * dt;
        p.x += Math.sin(p.heading) * more;
        p.z += Math.cos(p.heading) * more;
        p.speed = Math.max(next, stats.speed * boost * 0.8);
      }
      // Forward along the view: looking up or down past the usual angle also changes depth.
      const view = input.move.y > 0 ? -Math.sign(input.pitch) * Math.max(0, Math.abs(input.pitch) - 0.22) * input.move.y * 0.9 : 0;
      const lift = clamp(input.lift + clamp(view, -0.9, 0.9), -1, 1);
      const goal = lift * stats.speed * S.climb * boost;
      p.vy = damp(p.vy, goal, S.verticalAcceleration * (this.dash > 0 ? 2.4 : 1), dt);
      const w = flowAt(p.x, p.y, p.z);
      this.flow = w.power;
      p.x += w.x * dt;
      p.y += w.y * dt;
      p.z += w.z * dt;
    }
    const y = p.y;
    p.y += p.vy * dt;
    // Leaving the water takes speed; a slow fish stays just under the surface.
    if (y <= 0 && p.y > 0) {
      if (p.vy > stats.speed) {
        p.vy = Math.min(8.5, p.vy * 1.25);
        this.events.push({ kind: 'splash', x: p.x, z: p.z, power: 0.7 });
      } else {
        p.y = 0;
        p.vy = Math.min(0, p.vy);
      }
    }
    if (pushOut(p, S.radius)) p.vy *= 0.8;
    // The body points where it goes and becomes level when the fingers are lifted.
    const want = clamp(Math.atan2(p.vy, Math.max(p.speed, 1.1)), -1.25, 1.25);
    const old = p.pitch;
    p.pitch = damp(p.pitch, want, above ? 7 : 4.5, dt);
    p.tilt = dt > 0 ? (p.pitch - old) / dt : 0;
  }

  // ---- Pressure, health and hiding --------------------------------------------------------------

  private breathe(dt: number): void {
    const p = this.player;
    this.hurtAgo += dt;
    if (this.depth > this.limit - PRESSURE.band) this.near = Math.min(PRESSURE.adaptTime, this.near + dt);
    if (this.depth > this.limit) {
      if (!this.immortal) this.health -= PRESSURE.damage * dt;
      this.hurtAgo = Math.min(this.hurtAgo, S.regenDelay - 1);
    } else if (this.hurtAgo > S.regenDelay) {
      const slime = this.lineage.genome.parts.filter((q) => q.kind === 'healingSlime').reduce((s, q) => s + power(q), 0);
      this.health = Math.min(this.stats.health, this.health + (S.regen + slime * EFFECTS.healPerSecond + (this.atNest ? 12 : 0)) * dt);
    }
    this.cover = damp(this.cover, coverAt(p.x, p.y, p.z), 4, dt);
  }

  /** How noticeable the player is right now. */
  get visibility(): number {
    const { speed } = this.player;
    const moving = this.dash > 0 ? 1.4 : speed > this.stats.speed * 0.5 ? 1 : 0.6;
    const dark = 1 - 0.35 * clamp((this.depth - 25) / 50, 0, 1);
    return this.stats.visibility * moving * dark * (1 - 0.6 * this.cover);
  }

  // ---- Food -------------------------------------------------------------------------------------

  private refreshFood(): void {
    this.food = foodAround(this.player.x, this.player.z, 46).filter((f) => (this.eaten.get(f.id) ?? 0) <= this.time);
  }

  /** Middle of the mouth. */
  mouth(): { x: number; y: number; z: number } {
    const { spine } = this.lineage.genome, p = this.player, l = spine[0]!.z + 0.1;
    return { x: p.x + Math.sin(p.heading) * Math.cos(p.pitch) * l, y: p.y + Math.sin(p.pitch) * l, z: p.z + Math.cos(p.heading) * Math.cos(p.pitch) * l };
  }

  private eat(dt: number): void {
    this.foodCheck -= dt;
    if (this.foodCheck < 0) {
      this.foodCheck = 0.5;
      this.refreshFood();
    }
    const p = this.player, m = this.mouth();
    let gone = false;
    for (const f of this.food) {
      const d = Math.hypot(f.x - m.x, f.y - m.y, f.z - m.z);
      if (f.kind === 'fish') this.swimFish(f, d, dt);
      else if (f.kind === 'plankton') {
        f.x = f.hx + Math.sin(this.time * 0.5 + f.phase) * 0.6;
        f.y = f.hy + Math.sin(this.time * 0.37 + f.phase * 2) * 0.4;
        f.z = f.hz + Math.cos(this.time * 0.43 + f.phase) * 0.6;
      }
      if (d < S.suction && f.kind !== 'fish') {
        // Berries and crystals keep the shift, plankton is carried from its drifting place.
        f.pull += dt * S.suctionSpeed;
        const k = Math.min(1, f.pull / Math.max(0.1, d + f.pull));
        f.x += (m.x - f.x) * k;
        f.y += (m.y - f.y) * k;
        f.z += (m.z - f.z) * k;
      } else if (f.pull > 0) {
        f.pull = 0;
        Object.assign(f, { x: f.hx, y: f.hy, z: f.hz });
      }
      if (Math.hypot(f.x - m.x, f.y - m.y, f.z - m.z) < S.mouthReach && p.y <= 0) {
        this.swallow(f);
        gone = true;
      }
    }
    if (gone) this.food = this.food.filter((f) => (this.eaten.get(f.id) ?? 0) <= this.time);
  }

  private swallow(f: Food): void {
    const def = FOOD[f.kind];
    const mouth = this.lineage.genome.parts.find((q) => q.kind === 'simpleMouth' || q.kind === 'herbivoreMouth' || q.kind === 'predatorJaw')?.kind;
    const diet = DIET[(mouth ?? 'none') as keyof typeof DIET];
    const dna = f.kind === 'crystal' ? def.dna : Math.max(1, Math.round(def.dna * (def.meat ? diet.meat : diet.plant) * mouthPower(this.lineage.genome)));
    this.lineage.dna += dna;
    this.health = Math.min(this.stats.health, this.health + def.heal);
    this.eaten.set(f.id, this.time + def.respawn);
    this.events.push({ kind: 'eat', food: f.kind, dna, x: f.x, y: f.y, z: f.z });
    // Comes back at home, not where it was caught.
    Object.assign(f, { x: f.hx, y: f.hy, z: f.hz, fear: 0, pull: 0 });
  }

  private swimFish(f: Food, d: number, dt: number): void {
    const p = this.player, scared = d < 3.4 + p.speed * 0.45 ? 1 : 0;
    f.fear = damp(f.fear, scared, scared ? 9 : 0.8, dt);
    const a = this.time * 0.35 + f.phase * 0.06;
    let gx = f.hx + Math.sin(a) * 4 - f.x, gy = f.hy + Math.sin(a * 1.7 + f.phase) * 0.8 - f.y, gz = f.hz + Math.cos(a) * 4 - f.z;
    if (f.fear > 0.3) {
      gx = f.x - p.x;
      gy = (f.y - p.y) * 0.6;
      gz = f.z - p.z;
    }
    const l = Math.hypot(gx, gy, gz) || 1;
    f.heading += clamp(angleDelta(f.heading, Math.atan2(gx, gz)), -1, 1) * Math.min(1, dt * (3 + 6 * f.fear));
    // Slower than a dash, faster than careless swimming.
    const v = Math.min(l, 1) * (1.1 + 2.6 * f.fear);
    f.x += Math.sin(f.heading) * v * dt;
    f.y = Math.min(-0.8, f.y + (gy / l) * v * 0.6 * dt);
    f.z += Math.cos(f.heading) * v * dt;
    f.y = Math.max(f.y, floorAt(f.x, f.z) + 0.6);
  }

  // ---- Bites ------------------------------------------------------------------------------------

  private fight(dt: number): void {
    const p = this.player, q = this.predator;
    const was = q.state, hunted = this.hunted;
    const damage = q.update(dt, { x: p.x, y: p.y, z: p.z, visibility: this.visibility, safe: this.nestDistance < OCEAN.nestRadius * 2.2 || p.y > 0.3 });
    if (damage > 0) {
      const taken = Math.max(1, damage - this.stats.armor * 2);
      this.wound(taken);
      p.vy += Math.sin(q.pitch) * 4;
      p.x += Math.sin(q.heading) * 0.4;
      p.z += Math.cos(q.heading) * 0.4;
      pushOut(p, S.radius);
      const { spikes, poison, electro } = this.arms;
      // Whoever bites pays for it.
      const back = damage * EFFECTS.spikesReturn * spikes.reduce((m, s) => Math.max(m, s.power), 0) + EFFECTS.venom * poison + EFFECTS.zap * 0.5 * electro;
      if (back > 0) q.hurt(back);
    }
    if (q.state !== was) {
      if (q.state === 'alert') this.events.push({ kind: 'noticed' });
      if (q.state === 'warn') this.events.push({ kind: 'warn' });
    }
    if (hunted && q.state === 'roam') this.events.push({ kind: 'escaped' });

    this.aim();
    this.biteWait -= dt;
    if (this.input.bite && this.biteWait <= 0 && p.y <= 0) {
      this.biteWait = S.biteCooldown;
      let hit = false;
      const m = this.mouth();
      if (this.target?.kind === 'food') {
        const f = this.target.food;
        if (Math.hypot(f.x - m.x, f.y - m.y, f.z - m.z) < S.biteReach) {
          this.swallow(f);
          this.food = this.food.filter((x) => x !== f);
          hit = true;
        }
      } else if (this.target && Math.hypot(q.x - m.x, q.y - m.y, q.z - m.z) < S.biteReach + PREDATOR.size * 0.7) {
        q.hurt(this.stats.bite);
        this.health = Math.min(this.stats.health, this.health + this.stats.bite * EFFECTS.drain * this.arms.sucker);
        hit = true;
      }
      this.events.push({ kind: 'bite', hit });
    }
    if (q.beaten) {
      q.beaten = false;
      this.lineage.dna += PREDATOR.reward;
      this.events.push({ kind: 'beaten' });
    }
  }

  private wound(amount: number): void {
    if (!this.immortal) this.health -= amount;
    this.hurtAgo = 0;
    this.events.push({ kind: 'hurt', amount });
  }

  /** The nearest thing in front of the mouth, or the one the player has tapped. */
  private aim(): void {
    const p = this.player, m = this.mouth();
    const score = (x: number, y: number, z: number): number => {
      const d = Math.hypot(x - m.x, y - m.y, z - m.z);
      return d * (1 + Math.abs(angleDelta(p.heading, Math.atan2(x - p.x, z - p.z))) * 0.8);
    };
    const t = this.picked;
    if (t) {
      const at = t.kind === 'food' ? t.food : this.predator;
      if (Math.hypot(at.x - p.x, at.y - p.y, at.z - p.z) < 18 && (t.kind === 'predator' || this.food.includes(t.food))) {
        this.target = t;
        return;
      }
      this.picked = null;
    }
    let best: Target | null = null, near = 7;
    for (const food of this.food) {
      const s = score(food.x, food.y, food.z);
      if (s < near) { near = s; best = { kind: 'food', food }; }
    }
    const q = this.predator, s = score(q.x, q.y, q.z) - PREDATOR.size;
    if (s < near) best = { kind: 'predator' };
    this.target = best;
  }

  private die(): void {
    this.lineage.dna = Math.floor(this.lineage.dna * (1 - S.deathLoss));
    this.health = this.stats.health;
    this.stamina = S.stamina;
    this.hurtAgo = 99;
    this.toNest();
    this.predator.go('roam');
    this.refreshFood();
    this.events.push({ kind: 'death' });
  }
}

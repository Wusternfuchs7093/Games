import { CELL as C, CELL_DIET, CELL_FIGHT as F, CELL_FOOD, CELL_WORLD as W, type CellFood } from '../../config/cell';
import { EFFECTS, type PartKind } from '../../config/parts';
import { angleDelta, clamp, damp } from '../../core/math';
import { Rng } from '../../core/rng';
import { dietOf, lockedParts, unlock } from '../../genome/start';
import { computeStats, power, type Stats } from '../../genome/stats';
import type { Genome } from '../../genome/types';
import type { Lineage, StageModule, StageResult } from '../stage';
import { SPECIES, type Species } from './species';

export interface Bit { id: number; kind: CellFood; x: number; z: number; vx: number; vz: number; size: number; phase: number }
export interface Thing { id: number; x: number; z: number; r: number; phase: number }
export interface Shard extends Thing { part: PartKind }
export type CellMood = 'roam' | 'flee' | 'chase' | 'rest';
export interface Neighbour {
  id: number; species: Species; x: number; z: number; vx: number; vz: number; heading: number; turn: number;
  size: number; health: number; mood: CellMood; timer: number; goal: number; wait: number; prey: Neighbour | null;
}

export type CellEvent =
  | { kind: 'eat'; food: CellFood; dna: number; x: number; z: number }
  | { kind: 'refuse'; food: CellFood }
  | { kind: 'hit' | 'kill'; id: number; x: number; z: number; size: number }
  | { kind: 'hurt'; amount: number; x: number; z: number }
  | { kind: 'part'; part: PartKind; x: number; z: number }
  | { kind: 'grow'; size: number }
  | { kind: 'toxin'; x: number; z: number }
  | { kind: 'dash' | 'tired' | 'death' | 'grown' | 'met' | 'noticed' };

export interface CellSave { x: number; z: number; heading: number; health: number; progress: number; shards: number; time: number }

/** Rules of the cell stage, seen from above. Knows nothing about the screen. */
export class CellSim implements StageModule<CellSave> {
  lineage!: Lineage;
  stats!: Stats;
  readonly player = { x: 0, z: 0, vx: 0, vz: 0, heading: 0, turn: 0, speed: 0 };
  /** `to` is the point under the finger, `move` the keys. */
  readonly input: { to: { x: number; z: number } | null; move: { x: number; y: number }; dash: boolean } = { to: null, move: { x: 0, y: 0 }, dash: false };
  bits: Bit[] = [];
  toxins: Thing[] = [];
  murk: Thing[] = [];
  shards: Shard[] = [];
  cells: Neighbour[] = [];
  mate: { x: number; z: number; heading: number; met: boolean } | null = null;
  events: CellEvent[] = [];
  health = 1;
  stamina: number = C.stamina;
  progress = 0;
  time = 0;
  dash = 0;
  /** 0..1, how well murky water hides the player. */
  cover = 0;
  immortal = false;
  private given = 0;
  private biteWait = 0;
  private spikeWait = 0;
  private hurtAgo = 99;
  private refuseWait = 0;
  private ids = 1;
  private rng = new Rng(1);

  init(lineage: Lineage, saved?: CellSave, seed = Math.floor(Math.random() * 1e9)): void {
    this.lineage = lineage;
    this.rng = new Rng(seed);
    this.dressed();
    this.health = this.stats.health;
    if (saved) {
      Object.assign(this.player, { x: saved.x, z: saved.z, heading: saved.heading });
      this.health = clamp(saved.health, 1, this.stats.health);
      this.progress = saved.progress;
      this.given = saved.shards;
      this.time = saved.time;
    }
    this.populate(true);
  }

  serialize(): CellSave {
    const { x, z, heading } = this.player;
    return { x, z, heading, health: this.health, progress: this.progress, shards: this.given, time: this.time };
  }

  finish(): StageResult { return { lineage: this.lineage }; }
  dispose(): void { this.bits = []; this.cells = []; this.toxins = []; this.murk = []; this.shards = []; this.events = []; }

  /** Size class from 0. */
  get size(): number { return Math.min(C.sizes - 1, Math.floor(this.progress * C.sizes + 1e-9)); }
  /** Length unit of the current size class. */
  get unit(): number { return C.step ** this.size; }
  /** Scale of the player's body. */
  get scale(): number { return this.unit * (1 + C.swell * clamp(this.progress * C.sizes - this.size, 0, 1)); }
  get radius(): number { return C.radius * this.scale; }
  get hunted(): boolean { return this.cells.some((c) => c.mood === 'chase' && !c.prey); }
  get canEat(): Record<CellFood, number> {
    const d = dietOf(this.lineage.genome);
    // Without a mouth crumbs still soak through the skin.
    return d ? CELL_DIET[d] : { plant: 0.35, meat: 0.35 };
  }

  private has(kind: PartKind): number {
    return this.lineage.genome.parts.filter((p) => p.kind === kind).reduce((s, p) => s + power(p), 0);
  }

  private dressed(): void { this.stats = computeStats(this.lineage.genome, 'water'); }

  /** A child with a new body hatches at the same place. */
  evolve(genome: Genome, dna: number): void {
    this.lineage.genome = genome;
    this.lineage.dna = dna;
    this.lineage.generation++;
    this.dressed();
    this.health = this.stats.health;
    this.stamina = C.stamina;
    this.mate = null;
    this.scatter();
  }

  /** Dangerous cells lose the newborn. */
  private scatter(): void {
    const u = this.unit, p = this.player;
    this.cells = this.cells.filter((c) => c.species.habit !== 'hunter' || Math.hypot(c.x - p.x, c.z - p.z) > 5 * u);
    this.toxins = this.toxins.filter((c) => Math.hypot(c.x - p.x, c.z - p.z) > 2.5 * u);
  }

  callMate(): void {
    if (this.mate) return;
    const a = this.rng.range(0, 6.28), d = C.spawn * 0.75 * this.unit;
    this.mate = { x: this.player.x + Math.cos(a) * d, z: this.player.z + Math.sin(a) * d, heading: 0, met: false };
  }

  /** For the developer panel and for growing by food. */
  setProgress(v: number): void {
    const was = this.size, done = this.progress >= 1;
    this.progress = clamp(v, 0, 1);
    if (this.size !== was) {
      this.health = this.stats.health;
      this.events.push({ kind: 'grow', size: this.size });
      this.populate(false);
    }
    if (this.progress >= 1 && !done) this.events.push({ kind: 'grown' });
  }

  update(dt: number): void {
    this.time += dt;
    this.biteWait -= dt;
    this.spikeWait -= dt;
    this.refuseWait -= dt;
    this.hurtAgo += dt;
    this.movePlayer(dt);
    this.moveCells(dt);
    this.eat(dt);
    this.fight();
    this.hazards(dt);
    this.moveMate(dt);
    const p = this.player;
    const inMurk = this.murk.some((m) => Math.hypot(m.x - p.x, m.z - p.z) < m.r * 0.8);
    this.cover = damp(this.cover, inMurk ? 1 : 0, 4, dt);
    if (this.hurtAgo > C.regenDelay) this.health += C.regen * dt;
    if (this.hurtAgo > 3) this.health += EFFECTS.healPerSecond * this.has('healingSlime') * dt;
    this.health = Math.min(this.health, this.stats.health);
    this.populate(false);
    if (this.health <= 0) this.die();
    this.input.dash = false;
  }

  // ---- Player -----------------------------------------------------------------------------------

  private movePlayer(dt: number): void {
    const p = this.player, i = this.input, u = this.unit;
    let dx = i.move.x, dz = -i.move.y, want = Math.hypot(dx, dz);
    if (i.to) {
      dx = i.to.x - p.x;
      dz = i.to.z - p.z;
      const d = Math.hypot(dx, dz);
      want = clamp((d / u - 0.25) / 1.2, 0, 1);
    }
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    if (i.dash) {
      if (this.stamina >= C.dashCost) {
        this.stamina -= C.dashCost;
        this.dash = C.dashTime;
        this.events.push({ kind: 'dash' });
      } else this.events.push({ kind: 'tired' });
    }
    this.dash = Math.max(0, this.dash - dt);
    this.stamina = Math.min(C.stamina, this.stamina + C.staminaBack * dt);
    const top = this.stats.speed * C.speed * u;
    if (this.dash > 0) {
      if (want < 0.1) { dx = Math.sin(p.heading); dz = Math.cos(p.heading); }
      p.vx = dx * top * C.dashPower;
      p.vz = dz * top * C.dashPower;
    } else {
      p.vx = damp(p.vx, dx * top * want, C.agility, dt);
      p.vz = damp(p.vz, dz * top * want, C.agility, dt);
    }
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    p.speed = Math.hypot(p.vx, p.vz);
    const off = want > 0.05 || this.dash > 0 ? angleDelta(p.heading, Math.atan2(dx, dz)) : 0;
    const turn = clamp(off * 7, -1, 1) * (3.4 + this.stats.turn * 1.4) * Math.min(1, Math.abs(off) * 3);
    p.turn = damp(p.turn, turn, 14, dt);
    p.heading += p.turn * dt;
  }

  mouth(): { x: number; z: number } {
    const p = this.player, r = this.radius * 1.15;
    return { x: p.x + Math.sin(p.heading) * r, z: p.z + Math.cos(p.heading) * r };
  }

  private eat(dt: number): void {
    const u = this.unit, m = this.mouth(), can = this.canEat, reach = C.magnet * u;
    this.bits = this.bits.filter((b) => {
      b.vx = damp(b.vx, 0, 1.2, dt);
      b.vz = damp(b.vz, 0, 1.2, dt);
      const dx = m.x - b.x, dz = m.z - b.z, d = Math.hypot(dx, dz), good = can[b.kind];
      if (good && d < reach) {
        const pull = (1 - d / reach) * 26 * u * dt;
        b.vx += (dx / (d || 1)) * pull;
        b.vz += (dz / (d || 1)) * pull;
      }
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      if (d > this.radius * 0.75 + b.size * 0.3) return true;
      if (!good) {
        // It bounces off closed lips.
        b.vx -= (dx / (d || 1)) * 2.4 * u;
        b.vz -= (dz / (d || 1)) * 2.4 * u;
        if (this.refuseWait < 0) {
          this.refuseWait = 6;
          this.events.push({ kind: 'refuse', food: b.kind });
        }
        return true;
      }
      const def = CELL_FOOD[b.kind], dna = Math.max(1, Math.round(def.dna * good));
      this.lineage.dna += dna;
      this.lineage.deeds[b.kind === 'plant' ? 'plants' : 'meat']++;
      this.health = Math.min(this.stats.health, this.health + C.mealHeal);
      this.events.push({ kind: 'eat', food: b.kind, dna, x: b.x, z: b.z });
      this.setProgress(this.progress + def.grow * good);
      return false;
    });
  }

  private wound(amount: number, x: number, z: number): void {
    if (this.immortal) return;
    const p = this.player, d = Math.hypot(p.x - x, p.z - z) || 1, k = F.knock * this.unit;
    this.health -= amount;
    this.hurtAgo = 0;
    p.vx += ((p.x - x) / d) * k;
    p.vz += ((p.z - z) / d) * k;
    this.events.push({ kind: 'hurt', amount, x, z });
  }

  private die(): void {
    this.lineage.dna = Math.floor(this.lineage.dna * (1 - C.deathLoss));
    this.health = this.stats.health;
    this.stamina = C.stamina;
    this.hurtAgo = 99;
    for (const c of this.cells) if (c.mood === 'chase') Object.assign(c, { mood: 'rest', timer: F.rest, prey: null });
    this.scatter();
    this.player.vx = this.player.vz = 0;
    this.events.push({ kind: 'death' });
  }

  // ---- Neighbours -------------------------------------------------------------------------------

  private spawnCell(first: boolean): void {
    const r = this.rng, u = this.unit, roll = r.next();
    // Small prey, equals and giants of the next size class.
    const k = roll < 0.42 ? r.range(0.42, 0.6) : roll < 0.8 ? r.range(0.75, 1.12) : r.range(1.7, 2.1);
    // Newborns meet fewer teeth.
    const hunter = r.chance(k < 0.7 ? 0.08 : this.progress < 0.04 ? 0 : 0.42);
    // The rarest kind nearby comes first, so the water stays varied.
    const met = (s: Species) => this.cells.filter((c) => c.species === s).length;
    const kinds = SPECIES.filter((s) => (s.habit === 'hunter') === hunter), few = Math.min(...kinds.map(met));
    const list = kinds.filter((s) => met(s) === few);
    const at = this.spot(first);
    const size = k * u;
    this.cells.push({
      id: this.ids++, species: r.pick(list), ...at, vx: 0, vz: 0, heading: r.range(0, 6.28), turn: 0, size,
      health: F.health * (size / u) ** 1.4, mood: 'roam', timer: r.range(1, 3), goal: r.range(0, 6.28), wait: 0, prey: null,
    });
  }

  private moveCells(dt: number): void {
    const p = this.player, u = this.unit, calm = this.has('lightPattern') > 0;
    const bites = this.canEat.meat > 0;
    for (const c of this.cells) {
      const rel = c.size / this.scale, dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz);
      const hunter = c.species.habit === 'hunter';
      c.timer -= dt;
      c.wait -= dt;
      if (c.prey && !this.cells.includes(c.prey)) c.prey = null;
      if (c.mood !== 'chase' && c.mood !== 'rest' && hunter) {
        const see = F.notice * u * this.stats.visibility * (calm ? 0.6 : 1) * (1 - 0.8 * this.cover);
        if (d < see + c.size * 0.4 && rel > 0.72) {
          Object.assign(c, { mood: 'chase', timer: F.chase, prey: null });
          this.events.push({ kind: 'noticed' });
        } else if (c.timer < 0) {
          const prey = this.cells.find((q) => q.species.habit === 'grazer' && q.size < c.size * 0.8 && Math.hypot(q.x - c.x, q.z - c.z) < 4.5 * u);
          if (prey) Object.assign(c, { mood: 'chase', timer: F.chase, prey });
        }
      }
      if (!hunter && c.mood !== 'flee' && bites && !calm && d < 2.1 * u * (this.dash > 0 ? 1.5 : 1) && rel < 1.4 && c.species.habit === 'grazer') Object.assign(c, { mood: 'flee', timer: 1.3 });
      if (c.mood === 'chase' && !c.prey && this.cover > 0.7) c.timer = Math.min(c.timer, 0.4);
      if (c.timer < 0) {
        if (c.mood === 'chase') Object.assign(c, { mood: 'rest', timer: F.rest, prey: null });
        else Object.assign(c, { mood: 'roam', timer: this.rng.range(1.5, 4), goal: this.rng.range(0, 6.28) });
      }
      let go = c.goal, pace = 0.32;
      if (c.mood === 'flee') { go = Math.atan2(-dx, -dz); pace = 0.92; }
      if (c.mood === 'rest') pace = 0.2;
      if (c.mood === 'chase') {
        const q = c.prey ?? p;
        go = Math.atan2(q.x - c.x, q.z - c.z);
        // A little slower than a healthy player, so that running away works.
        pace = c.prey ? 0.95 : 0.88;
      }
      const top = 3.1 * u * pace * (c.size > u * 1.4 ? 0.9 : 1);
      const off = angleDelta(c.heading, go);
      c.turn = damp(c.turn, clamp(off * 4, -3, 3), 6, dt);
      c.heading += c.turn * dt;
      c.vx = damp(c.vx, Math.sin(c.heading) * top, 3, dt);
      c.vz = damp(c.vz, Math.cos(c.heading) * top, 3, dt);
      c.x += c.vx * dt;
      c.z += c.vz * dt;
      if (c.prey && Math.hypot(c.prey.x - c.x, c.prey.z - c.z) < (c.size + c.prey.size) * C.radius) {
        this.crumble(c.prey);
        Object.assign(c, { mood: 'rest', timer: F.rest, prey: null });
      }
    }
    // Bodies push each other apart.
    for (let i = 0; i < this.cells.length; i++) for (let j = i + 1; j < this.cells.length; j++) {
      const a = this.cells[i]!, b = this.cells[j]!, dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1, gap = (a.size + b.size) * C.radius - d;
      if (gap <= 0) continue;
      const w = b.size / (a.size + b.size), k = gap / d;
      a.x -= dx * k * w; a.z -= dz * k * w;
      b.x += dx * k * (1 - w); b.z += dz * k * (1 - w);
    }
  }

  /** A cell falls apart into pieces of food. */
  private crumble(c: Neighbour): void {
    this.cells = this.cells.filter((q) => q !== c);
    const n = clamp(Math.round(3 + 2.2 * (c.size / this.unit)), 3, 8);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.28 + this.rng.range(-0.4, 0.4), v = this.unit * this.rng.range(1, 2.4);
      this.bits.push({ id: this.ids++, kind: 'meat', x: c.x, z: c.z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, size: this.unit * this.rng.range(0.2, 0.32), phase: a });
    }
    this.events.push({ kind: 'kill', id: c.id, x: c.x, z: c.z, size: c.size });
  }

  private strike(c: Neighbour, damage: number): void {
    c.health -= damage;
    const p = this.player, d = Math.hypot(c.x - p.x, c.z - p.z) || 1, k = F.knock * this.unit;
    c.vx += ((c.x - p.x) / d) * k;
    c.vz += ((c.z - p.z) / d) * k;
    if (c.health <= 0) {
      this.lineage.deeds.wins++;
      this.crumble(c);
      return;
    }
    this.events.push({ kind: 'hit', id: c.id, x: (c.x + p.x) / 2, z: (c.z + p.z) / 2, size: c.size });
    if (c.species.habit === 'grazer') Object.assign(c, { mood: 'flee', timer: 2 });
    else if (c.species.habit === 'hunter') Object.assign(c, { mood: 'chase', timer: F.chase, prey: null });
  }

  private fight(): void {
    const p = this.player, spikes = this.has('spikes'), mouth = this.mouth(), eats = this.canEat.meat > 0;
    for (const c of [...this.cells]) {
      const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz) || 1, r = c.size * C.radius, touch = r + this.radius;
      const rel = c.size / this.scale;
      if (eats && this.biteWait <= 0 && Math.hypot(c.x - mouth.x, c.z - mouth.z) < r + 0.12 * this.unit) {
        this.biteWait = F.biteWait;
        this.strike(c, rel < F.swallow ? 1e9 : this.stats.bite * (this.dash > 0 ? 1.5 : 1));
        if (c.species.habit === 'spiky' && rel >= F.swallow) this.wound(F.spikes * 0.7, c.x, c.z);
        continue;
      }
      if (d >= touch) continue;
      if (spikes && this.spikeWait <= 0) {
        this.spikeWait = F.spikesWait;
        this.strike(c, F.spikes * spikes);
        if (c.health <= 0) continue;
      }
      if (c.species.habit === 'hunter' && c.mood === 'chase' && !c.prey && c.wait <= 0 && Math.abs(angleDelta(c.heading, Math.atan2(-dx, -dz))) < 1.1) {
        c.wait = F.foeBiteWait;
        this.wound(F.foeBite * clamp(rel, 0.8, 1.7), c.x, c.z);
        if (c.size > this.unit * 1.5) Object.assign(c, { mood: 'rest', timer: 1.6 });
      }
      const gap = (touch - d) / d, w = clamp(rel / (1 + rel), 0.1, 0.9);
      p.x -= dx * gap * w; p.z -= dz * gap * w;
      c.x += dx * gap * (1 - w); c.z += dz * gap * (1 - w);
    }
  }

  // ---- Everything that floats -------------------------------------------------------------------

  private hazards(dt: number): void {
    const p = this.player, near = (t: Thing) => Math.hypot(t.x - p.x, t.z - p.z) < t.r + this.radius;
    for (const t of [...this.toxins, ...this.murk, ...this.shards]) {
      t.x += Math.sin(this.time * 0.4 + t.phase) * 0.12 * this.unit * dt;
      t.z += Math.cos(this.time * 0.33 + t.phase) * 0.12 * this.unit * dt;
    }
    this.toxins = this.toxins.filter((t) => {
      if (!near(t)) return true;
      this.events.push({ kind: 'toxin', x: t.x, z: t.z });
      this.wound(W.toxinHurt, t.x, t.z);
      return false;
    });
    this.shards = this.shards.filter((s) => {
      if (!near(s)) return true;
      unlock(this.lineage, s.part);
      this.events.push({ kind: 'part', part: s.part, x: s.x, z: s.z });
      return false;
    });
  }

  private moveMate(dt: number): void {
    const m = this.mate, p = this.player;
    if (!m || m.met) return;
    const dx = p.x - m.x, dz = p.z - m.z, d = Math.hypot(dx, dz) || 1;
    m.heading += angleDelta(m.heading, Math.atan2(dx, dz)) * Math.min(1, dt * 6);
    const v = 3.4 * this.unit * Math.min(1, d / this.unit);
    m.x += (dx / d) * v * dt;
    m.z += (dz / d) * v * dt;
    if (d < this.radius * 2.2) {
      m.met = true;
      this.events.push({ kind: 'met' });
    }
  }

  private spot(first: boolean, near = 0.35): { x: number; z: number } {
    const a = this.rng.range(0, 6.28), u = this.unit;
    const d = (first ? this.rng.range(near, 1.3) : this.rng.range(1, 1.45)) * C.spawn * u;
    return { x: this.player.x + Math.cos(a) * d, z: this.player.z + Math.sin(a) * d };
  }

  /** Keeps the water around the player full. */
  private populate(first: boolean): void {
    const p = this.player, u = this.unit, r = this.rng;
    const here = (q: { x: number; z: number }) => Math.hypot(q.x - p.x, q.z - p.z) < C.despawn * u;
    const fresh = (q: { size: number }) => q.size > u * 0.09;
    this.bits = this.bits.filter((b) => here(b) && fresh(b));
    this.cells = this.cells.filter((c) => here(c) && c.size > u * 0.25);
    this.toxins = this.toxins.filter((t) => here(t) && t.r > u * 0.2);
    this.murk = this.murk.filter((t) => here(t) && t.r > u);
    this.shards = this.shards.filter((t) => Math.hypot(t.x - p.x, t.z - p.z) < C.despawn * 3 * u);
    const count = (k: CellFood) => this.bits.filter((b) => b.kind === k).length;
    // Plants grow in clumps.
    while (count('plant') < W.plants) {
      const at = this.spot(first, 0.12), n = r.int(3, 5);
      for (let i = 0; i < n; i++) this.bits.push({ id: this.ids++, kind: 'plant', x: at.x + r.range(-0.9, 0.9) * u, z: at.z + r.range(-0.9, 0.9) * u, vx: 0, vz: 0, size: u * r.range(0.2, 0.34), phase: r.range(0, 6.28) });
    }
    while (count('meat') < W.scraps) this.bits.push({ id: this.ids++, kind: 'meat', ...this.spot(first, 0.2), vx: 0, vz: 0, size: u * r.range(0.2, 0.3), phase: r.range(0, 6.28) });
    while (this.cells.length < W.cells) this.spawnCell(first);
    while (this.toxins.length < W.toxins) this.toxins.push({ id: this.ids++, ...this.spot(first, 0.6), r: u * r.range(0.35, 0.55), phase: r.range(0, 6.28) });
    while (this.murk.length < W.murk) this.murk.push({ id: this.ids++, ...this.spot(first, 0.5), r: u * r.range(1.8, 2.8), phase: r.range(0, 6.28) });
    const parts = lockedParts(this.lineage, true);
    if (!this.shards.length && parts.length && this.progress >= W.shardEvery * (this.given + 0.35)) {
      this.given++;
      this.shards.push({ id: this.ids++, ...this.spot(false), r: u * 0.45, phase: r.range(0, 6.28), part: r.pick(parts.slice(0, 3)) });
    }
  }
}

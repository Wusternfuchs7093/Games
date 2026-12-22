import { CELL as C, CELL_DIET, CELL_FIGHT as F, CELL_FOOD, CELL_LOOT as L, CELL_WORLD as W, type CellFood } from '../../config/cell';
import { EFFECTS, PARTS, type PartKind } from '../../config/parts';
import { angleDelta, clamp, damp } from '../../core/math';
import { Rng } from '../../core/rng';
import { dietOf, lockedParts, unlock } from '../../genome/start';
import { computeStats, mouthPower, type Stats } from '../../genome/stats';
import type { Genome } from '../../genome/types';
import type { Lineage, StageModule, StageResult } from '../stage';
import { growAlga, type Alga } from './algae';
import { armsOf, spikesAt, type Arms } from './arms';
import { SPECIES, type Species } from './species';

export interface Bit { id: number; kind: CellFood; x: number; z: number; vx: number; vz: number; size: number; phase: number }
export interface Thing { id: number; x: number; z: number; r: number; phase: number }
/** A body part that waits to be picked up. */
export interface Shard extends Thing { part: PartKind; from: 'cell' | 'alga' | 'remains' | 'stone'; age: number }
/** Poison in the water. */
export interface Cloud extends Thing { life: number; mine: boolean }
export type CellMood = 'roam' | 'flee' | 'chase' | 'stalk' | 'windup' | 'lunge' | 'dazed' | 'rest' | 'latched';
export interface Neighbour {
  id: number; species: Species; x: number; z: number; vx: number; vz: number; heading: number; turn: number;
  size: number; health: number; full: number; mood: CellMood; timer: number; goal: number; prey: Neighbour | null;
  /** Side on which a hunter circles. */
  side: number;
  /** A big one that surely drops `part`. */
  leader: boolean;
  /** Part that the player has not found yet. */
  part: PartKind | null;
  /** 0 seen, 1 invisible. */
  hide: number;
  venom: number;
  /** Seconds until spikes may hurt it again. */
  poke: number;
  puff: number;
}
/** What is in the mouth now. */
export interface Meal { food: CellFood; prey: Neighbour | null; t: number; total: number; bites: number; done: number; size: number; grow: number; dna: number; heal: number }

export type CellEvent =
  | { kind: 'chew' | 'drop'; food: CellFood; x: number; z: number }
  | { kind: 'eat'; food: CellFood; dna: number; x: number; z: number }
  | { kind: 'refuse'; food: CellFood }
  | { kind: 'hit'; id: number; x: number; z: number; size: number; damage: number; crit: boolean; combo: number; by: 'bite' | 'spikes' | 'ram' | 'zap' | 'venom' }
  | { kind: 'kill' | 'block'; id: number; x: number; z: number; size: number }
  | { kind: 'windup' | 'latched' | 'freed'; id: number }
  | { kind: 'hurt'; amount: number; x: number; z: number; how: 'bite' | 'spikes' | 'zap' | 'venom' | 'drain' | 'stone' }
  | { kind: 'zap'; x: number; z: number; r: number; mine: boolean }
  | { kind: 'loot'; part: PartKind; x: number; z: number }
  | { kind: 'part'; part: PartKind; x: number; z: number }
  | { kind: 'grow'; size: number }
  | { kind: 'toxin' | 'clash' | 'meteor' | 'impact'; x: number; z: number }
  | { kind: 'dash' | 'tired' | 'death' | 'grown' | 'met' };

export interface CellSave { x: number; z: number; heading: number; health: number; progress: number; shards: number; time: number }

const near = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** Rules of the cell stage, seen from above. Knows nothing about the screen. */
export class CellSim implements StageModule<CellSave> {
  lineage!: Lineage;
  stats!: Stats;
  arms!: Arms;
  readonly player = { x: 0, z: 0, vx: 0, vz: 0, heading: 0, turn: 0, speed: 0 };
  /** `to` is the point under the finger, `move` the keys. */
  readonly input: { to: { x: number; z: number } | null; move: { x: number; y: number }; dash: boolean; zap: boolean } = { to: null, move: { x: 0, y: 0 }, dash: false, zap: false };
  bits: Bit[] = [];
  algae: Alga[] = [];
  toxins: Thing[] = [];
  murk: Thing[] = [];
  clouds: Cloud[] = [];
  shards: Shard[] = [];
  cells: Neighbour[] = [];
  mate: { x: number; z: number; heading: number; met: boolean } | null = null;
  meteor: { x: number; z: number; t: number } | null = null;
  meal: Meal | null = null;
  /** The bitten cell while the teeth hold it. */
  grip: { id: number; t: number } | null = null;
  events: CellEvent[] = [];
  health = 1;
  stamina: number = C.stamina;
  progress = 0;
  time = 0;
  dash = 0;
  /** Readiness of the discharge, 0..1. */
  charge = 1;
  /** Seconds during which the body does not obey after a foreign discharge. */
  numb = 0;
  venom = 0;
  combo = 0;
  /** 0..1, how well murky water hides the player. */
  cover = 0;
  /** 0..1, how well a still chameleon is hidden. */
  hidden = 0;
  immortal = false;
  private stones = 0;
  private luck = 0;
  private comboLeft = 0;
  private biteWait = 0;
  private pokeWait = 0;
  private cloudWait = 0;
  private hurtAgo = 99;
  private refuseWait = 0;
  private freeze = 0;
  private still = 0;
  private shaken = 0;
  private sip = 0;
  private peace: number = C.peace;
  private leaderWait = 18;
  private remainsWait = 20;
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
      this.stones = saved.shards;
      this.time = saved.time;
    }
    this.populate(true);
  }

  serialize(): CellSave {
    const { x, z, heading } = this.player;
    return { x, z, heading, health: this.health, progress: this.progress, shards: this.stones, time: this.time };
  }

  finish(): StageResult { return { lineage: this.lineage }; }
  dispose(): void { this.bits = []; this.algae = []; this.cells = []; this.toxins = []; this.murk = []; this.clouds = []; this.shards = []; this.events = []; }

  /** Size class from 0. */
  get size(): number { return Math.min(C.sizes - 1, Math.floor(this.progress * C.sizes + 1e-9)); }
  /** Length unit of the current size class. */
  get unit(): number { return C.step ** this.size; }
  /** Scale of the player's body. */
  get scale(): number { return this.unit * (1 + C.swell * clamp(this.progress * C.sizes - this.size, 0, 1)); }
  get radius(): number { return C.radius * this.scale; }
  get hunted(): boolean { return this.cells.some((c) => c.mood === 'stalk' || c.mood === 'windup' || c.mood === 'lunge' || c.mood === 'latched'); }
  get dashCost(): number { return C.dashCost * (1 - EFFECTS.jetSaving * (this.arms.jet - 1)); }
  get canEat(): Record<CellFood, number> {
    const d = dietOf(this.lineage.genome);
    // Without a mouth crumbs still soak through the skin.
    if (!d) return { plant: 0.35, meat: 0.35 };
    const k = mouthPower(this.lineage.genome);
    return { plant: CELL_DIET[d].plant * k, meat: CELL_DIET[d].meat * k };
  }

  private dressed(): void {
    this.stats = computeStats(this.lineage.genome, 'water');
    this.arms = armsOf(this.lineage.genome);
  }

  /** A child with a new body hatches at the same place. */
  evolve(genome: Genome, dna: number): void {
    this.lineage.genome = genome;
    this.lineage.dna = dna;
    this.lineage.generation++;
    this.dressed();
    this.reborn();
    this.mate = null;
    for (const c of this.cells) c.part = this.carried(c.species);
  }

  private reborn(): void {
    this.health = this.stats.health;
    this.stamina = C.stamina;
    this.charge = 1;
    this.meal = this.grip = null;
    this.numb = this.venom = this.combo = this.dash = 0;
    this.hurtAgo = 99;
    this.peace = C.peace;
    this.player.vx = this.player.vz = 0;
    // Dangerous cells lose the newborn.
    const u = this.unit, p = this.player;
    for (const c of this.cells) if (c.mood !== 'roam' && c.mood !== 'flee') Object.assign(c, { mood: 'rest', timer: F.rest, prey: null });
    this.cells = this.cells.filter((c) => c.species.habit === 'grazer' || near(c, p) > 5 * u);
    this.toxins = this.toxins.filter((c) => near(c, p) > 2.5 * u);
    this.clouds = this.clouds.filter((c) => c.mine);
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
      this.meal = this.grip = null;
      this.events.push({ kind: 'grow', size: this.size });
      this.populate(false);
    }
    if (this.progress >= 1 && !done) this.events.push({ kind: 'grown' });
  }

  update(step: number): void {
    // A bite that lands stops the water for a blink.
    let dt = step;
    if (this.freeze > 0) { this.freeze -= step; dt *= 0.1; }
    this.time += dt;
    for (const k of ['biteWait', 'pokeWait', 'cloudWait', 'refuseWait', 'peace', 'numb', 'venom'] as const) this[k] = Math.max(0, this[k] - dt);
    this.hurtAgo += dt;
    this.comboLeft -= dt;
    if (this.comboLeft < 0) this.combo = 0;
    this.charge = Math.min(1, this.charge + dt / F.zapWait);
    if (this.grip && (this.grip.t -= dt) <= 0) this.tear();
    this.movePlayer(dt);
    this.moveCells(dt);
    this.eat(dt);
    this.fight(dt);
    this.floating(dt);
    this.moveMate(dt);
    this.sky(dt);
    const p = this.player, inMurk = this.murk.some((m) => near(m, p) < m.r * 0.8);
    this.cover = damp(this.cover, inMurk ? 1 : 0, 4, dt);
    this.still = p.speed < 0.35 * this.unit ? this.still + dt : 0;
    this.hidden = damp(this.hidden, this.arms.hide && this.still > 0.7 ? Math.min(1, 0.75 * this.arms.hide) : 0, 3, dt);
    if (this.venom > 0) this.wound(EFFECTS.venom * dt, p.x, p.z, 'venom');
    if (this.hurtAgo > C.regenDelay) this.health += C.regen * dt;
    if (this.hurtAgo > 3) this.health += EFFECTS.healPerSecond * this.arms.slime * dt;
    this.health = Math.min(this.health, this.stats.health);
    this.populate(false);
    if (this.health <= 0) this.die();
    this.input.dash = this.input.zap = false;
  }

  // ---- Player -----------------------------------------------------------------------------------

  private movePlayer(dt: number): void {
    const p = this.player, i = this.input, u = this.unit;
    let dx = i.move.x, dz = -i.move.y, want = Math.hypot(dx, dz);
    if (i.to) {
      dx = i.to.x - p.x;
      dz = i.to.z - p.z;
      want = clamp((Math.hypot(dx, dz) / u - 0.25) / 1.2, 0, 1);
    }
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    // Eating takes time, and a foreign discharge takes the strength away.
    if (this.meal) want *= 0.22;
    if (this.numb > 0) want *= 0.15;
    if (i.dash && this.arms.jet) {
      if (this.stamina >= this.dashCost && this.numb <= 0) {
        this.stamina -= this.dashCost;
        this.dash = C.dashTime;
        this.spit();
        this.loosen();
        this.events.push({ kind: 'dash' });
      } else this.events.push({ kind: 'tired' });
    }
    if (i.zap && this.arms.electro && this.charge >= 1) this.discharge();
    this.dash = Math.max(0, this.dash - dt);
    this.stamina = Math.min(C.stamina, this.stamina + C.staminaBack * dt);
    const top = this.stats.speed * C.speed * u, held = this.grip && this.cells.find((c) => c.id === this.grip!.id);
    if (held) {
      // Jaws hold: both hang together.
      p.vx = damp(p.vx, held.vx, 18, dt);
      p.vz = damp(p.vz, held.vz, 18, dt);
    } else if (this.dash > 0) {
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
    const off = (want > 0.05 || this.dash > 0) && !held ? angleDelta(p.heading, Math.atan2(dx, dz)) : 0;
    const turn = clamp(off * 7, -1, 1) * (3.4 + this.stats.turn * 1.4) * Math.min(1, Math.abs(off) * 3);
    p.turn = damp(p.turn, turn, 14, dt);
    p.heading += p.turn * dt;
  }

  mouth(): { x: number; z: number } {
    const p = this.player, r = this.radius * 1.15;
    return { x: p.x + Math.sin(p.heading) * r, z: p.z + Math.cos(p.heading) * r };
  }

  /** The electric organ hits everyone around. */
  private discharge(): void {
    const p = this.player, r = F.zapRange * 1.25 * this.unit + this.radius;
    this.charge = 0;
    this.events.push({ kind: 'zap', x: p.x, z: p.z, r, mine: true });
    this.loosen();
    for (const c of [...this.cells]) {
      if (near(c, p) > r + c.size * C.radius) continue;
      if (this.damage(c, EFFECTS.zap * this.arms.electro, 'zap')) continue;
      Object.assign(c, { mood: 'dazed', timer: F.zapStun, prey: null });
    }
  }

  // ---- Food -------------------------------------------------------------------------------------

  private refuse(food: CellFood): void {
    if (this.refuseWait > 0) return;
    this.refuseWait = 12;
    this.events.push({ kind: 'refuse', food });
  }

  private take(food: CellFood, size: number, prey: Neighbour | null = null): void {
    const d = CELL_FOOD[prey ? 'prey' : food], good = this.canEat[food];
    this.meal = { food, prey, t: 0, total: d.chew, bites: d.bites, done: 0, size, grow: d.grow * good, dna: Math.max(1, Math.round(d.dna * good)), heal: d.heal };
  }

  /** A hurt or hasty eater loses the food. */
  private spit(): void {
    const q = this.meal, m = this.mouth();
    if (!q) return;
    this.meal = null;
    if (q.prey) this.crumble(q.prey, false);
    else this.bits.push({ id: this.ids++, kind: q.food, x: m.x, z: m.z, vx: 0, vz: 0, size: q.size, phase: this.time });
    this.events.push({ kind: 'drop', food: q.food, x: m.x, z: m.z });
  }

  private eat(dt: number): void {
    const u = this.unit, m = this.mouth(), can = this.canEat, q = this.meal;
    for (const b of this.bits) {
      b.vx = damp(b.vx, 0, 1.6, dt);
      b.vz = damp(b.vz, 0, 1.6, dt);
      const d = near(b, m);
      // The mouth sucks in what is close, also from under the belly.
      if (!q && can[b.kind] && (d < 0.95 * u || near(b, this.player) < this.radius)) {
        b.vx += ((m.x - b.x) / (d || 1)) * 22 * u * dt;
        b.vz += ((m.z - b.z) / (d || 1)) * 22 * u * dt;
      }
      b.x += b.vx * dt;
      b.z += b.vz * dt;
    }
    if (q) {
      q.t += dt;
      // Every closing of the mouth takes a piece off.
      while (q.done < q.bites && q.t >= ((q.done + 0.6) / q.bites) * q.total) {
        q.done++;
        this.events.push({ kind: 'chew', food: q.food, x: m.x, z: m.z });
      }
      if (q.t < q.total) return;
      this.meal = null;
      this.lineage.dna += q.dna;
      this.lineage.deeds[q.food === 'plant' ? 'plants' : 'meat']++;
      this.health = Math.min(this.stats.health, this.health + q.heal);
      this.events.push({ kind: 'eat', food: q.food, dna: q.dna, x: m.x, z: m.z });
      if (q.prey) this.beaten(q.prey);
      this.setProgress(this.progress + q.grow);
      return;
    }
    if (this.grip || this.numb > 0) return;
    const reach = (size: number) => 0.2 * u + size * 0.55;
    const bit = this.bits.find((b) => near(b, m) < reach(b.size));
    if (bit) {
      if (can[bit.kind]) {
        this.bits.splice(this.bits.indexOf(bit), 1);
        return this.take(bit.kind, bit.size);
      }
      // It bounces off closed lips.
      const d = near(bit, m) || 1;
      bit.vx += ((bit.x - m.x) / d) * 1.4 * u;
      bit.vz += ((bit.z - m.z) / d) * 1.4 * u;
      this.refuse(bit.kind);
    }
    for (const a of this.algae) {
      const node = near(a, m) < 2.2 * a.u ? a.nodes.find((n) => !n.eaten && (near(n, m) < reach(n.size) || near(n, this.player) < this.radius * 0.9)) : undefined;
      if (!node) continue;
      if (!can.plant) return this.refuse('plant');
      node.eaten = true;
      return this.take('plant', node.size);
    }
  }

  // ---- Wounds -----------------------------------------------------------------------------------

  /** `x`, `z` is where the blow comes from. */
  private wound(amount: number, x: number, z: number, how: Extract<CellEvent, { kind: 'hurt' }>['how']): void {
    if (this.immortal) return;
    const p = this.player, slow = how === 'venom' || how === 'drain';
    if (!slow) {
      const side = Math.abs(angleDelta(p.heading, Math.atan2(x - p.x, z - p.z)));
      if (this.arms.shell && side > 1) amount *= 1 - (1 - F.shell) * Math.min(1, 0.7 * this.arms.shell);
      const d = Math.hypot(p.x - x, p.z - z) || 1, k = F.knock * this.unit;
      p.vx += ((p.x - x) / d) * k;
      p.vz += ((p.z - z) / d) * k;
      this.spit();
      this.grip = null;
      this.combo = 0;
      if (this.arms.poison && this.cloudWait <= 0) {
        this.cloudWait = 4;
        this.clouds.push({ id: this.ids++, x: p.x, z: p.z, r: 1.5 * this.unit, phase: this.time, life: F.cloudTime, mine: true });
      }
      this.events.push({ kind: 'hurt', amount, x, z, how });
    }
    this.health -= amount;
    this.hurtAgo = 0;
  }

  private die(): void {
    this.lineage.dna = Math.floor(this.lineage.dna * (1 - C.deathLoss));
    this.reborn();
    this.events.push({ kind: 'death' });
  }

  /** Takes health from a neighbour. True when it is over with it. */
  private damage(c: Neighbour, amount: number, by: Extract<CellEvent, { kind: 'hit' }>['by'], crit = false, combo = 0): boolean {
    c.health -= amount;
    c.hide = 0;
    const p = this.player;
    this.events.push({ kind: 'hit', id: c.id, x: (c.x * 2 + p.x) / 3, z: (c.z * 2 + p.z) / 3, size: c.size, damage: amount, crit, combo, by });
    if (c.health > 0) return false;
    this.crumble(c, true);
    this.beaten(c);
    return true;
  }

  /** A victory of the player: honour and perhaps a part. */
  private beaten(c: Neighbour): void {
    this.lineage.deeds.wins++;
    if (!c.part || this.lineage.unlocked.includes(c.part)) return;
    if (c.leader || this.rng.chance(L.kill + this.luck)) {
      this.luck = 0;
      this.loot(c.part, c.x, c.z, 'cell');
    } else this.luck += L.luck;
  }

  private loot(part: PartKind, x: number, z: number, from: Shard['from']): void {
    if (this.shards.some((s) => s.part === part)) return;
    this.shards.push({ id: this.ids++, x, z, r: this.unit * 0.45, phase: this.rng.range(0, 6.28), part, from, age: 0 });
    this.events.push({ kind: 'loot', part, x, z });
  }

  /** A cell falls apart into pieces of food. */
  private crumble(c: Neighbour, byPlayer: boolean): void {
    this.cells = this.cells.filter((q) => q !== c);
    if (this.grip?.id === c.id) this.grip = null;
    const n = clamp(Math.round(2 + 2 * (c.size / this.unit)), 2, 6);
    for (let i = 0; i < n; i++) this.chunk(c, (i / n) * 6.28 + this.rng.range(-0.4, 0.4));
    if (byPlayer) this.events.push({ kind: 'kill', id: c.id, x: c.x, z: c.z, size: c.size });
  }

  private chunk(at: { x: number; z: number }, angle: number): void {
    const v = this.unit * this.rng.range(1, 2.4);
    this.bits.push({ id: this.ids++, kind: 'meat', x: at.x, z: at.z, vx: Math.cos(angle) * v, vz: Math.sin(angle) * v, size: this.unit * this.rng.range(0.24, 0.34), phase: angle });
  }

  // ---- Fight ------------------------------------------------------------------------------------

  private fight(dt: number): void {
    const p = this.player, u = this.unit, mouth = this.mouth(), bites = this.canEat.meat > 0 && !this.meal && !this.grip && this.numb <= 0;
    for (const c of [...this.cells]) {
      c.poke -= dt;
      if (c.mood === 'latched') { this.cling(c, dt); continue; }
      const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz) || 1, r = c.size * C.radius, touch = r + this.radius, rel = c.size / this.scale;
      const mine = angleDelta(p.heading, Math.atan2(dx, dz)), its = angleDelta(c.heading, Math.atan2(-dx, -dz));
      if (bites && this.biteWait <= 0 && !this.grip && near(c, mouth) < r + 0.1 * u) {
        this.bite(c, rel, its);
        continue;
      }
      if (c.mood === 'lunge' && !c.prey && this.lungeHits(c)) continue;
      if (d >= touch) continue;
      // Spikes hurt where they grow.
      const sharp = spikesAt(this.arms, mine), ram = this.dash > 0 && !bites;
      if (c.poke <= 0 && (sharp || ram)) {
        c.poke = F.touchWait;
        this.push(c, F.knock);
        if (this.damage(c, EFFECTS.spikes * sharp + (ram ? F.ram : 0), sharp ? 'spikes' : 'ram')) continue;
        this.alarm(c);
      }
      const pain = spikesAt(c.species.arms, its);
      if (pain && this.pokeWait <= 0 && this.grip?.id !== c.id) {
        this.pokeWait = F.touchWait;
        this.wound(EFFECTS.spikes * pain * clamp(rel, 0.6, 1.5), c.x, c.z, 'spikes');
      }
      if (this.grip?.id === c.id) continue;
      const gap = (touch - d) / d, w = clamp(rel / (1 + rel), 0.1, 0.9);
      p.x -= dx * gap * w; p.z -= dz * gap * w;
      c.x += dx * gap * (1 - w); c.z += dz * gap * (1 - w);
    }
  }

  private push(c: Neighbour, k: number): void {
    const p = this.player, d = near(c, p) || 1;
    c.vx += ((c.x - p.x) / d) * k * this.unit;
    c.vz += ((c.z - p.z) / d) * k * this.unit;
  }

  /** What a neighbour does after a blow. */
  private alarm(c: Neighbour): void {
    if (c.mood === 'dazed') return;
    if (c.species.habit === 'grazer') Object.assign(c, { mood: 'flee', timer: 1.5 });
    else if (c.mood !== 'lunge') Object.assign(c, { mood: 'stalk', timer: 5, prey: null });
  }

  private bite(c: Neighbour, rel: number, its: number): void {
    const { arms } = c.species, sharp = spikesAt(arms, its), front = Math.abs(its) < 0.95;
    this.biteWait = F.biteWait;
    if (rel < F.swallow && !c.leader) {
      // Small ones go down whole, but spikes scratch the throat.
      this.cells = this.cells.filter((q) => q !== c);
      this.take('meat', c.size, c);
      if (sharp) this.wound(EFFECTS.spikes * 0.7, c.x, c.z, 'spikes');
      return;
    }
    if (arms.shell && !front && c.mood !== 'dazed') {
      // Teeth slide off the shell. The head is open.
      this.push(c, 1.5);
      this.player.vx *= -0.8;
      this.player.vz *= -0.8;
      this.damage(c, this.stats.bite * 0.15, 'bite');
      this.events.push({ kind: 'block', id: c.id, x: c.x, z: c.z, size: c.size });
      return this.alarm(c);
    }
    if (sharp && this.pokeWait <= 0) {
      this.pokeWait = F.touchWait;
      this.wound(EFFECTS.spikes * sharp, c.x, c.z, 'spikes');
    }
    const armed = c.species.habit === 'hunter' && (c.mood === 'stalk' || c.mood === 'windup' || c.mood === 'lunge');
    const clash = front && armed, crit = !clash && (c.mood === 'dazed' || c.mood === 'roam' || c.mood === 'rest' || Math.abs(its) > 1.9);
    const power = (F.biteBase + F.bitePower * this.stats.bite) * F.combo[this.combo]! * (crit ? F.crit : clash ? F.clash : 1);
    const combo = this.combo;
    this.combo = Math.min(F.combo.length - 1, this.combo + 1);
    this.comboLeft = F.comboTime;
    this.freeze = F.freeze * (crit ? 1.5 : 1);
    this.health = Math.min(this.stats.health, this.health + power * EFFECTS.drain * this.arms.sucker);
    if (arms.poison && !this.arms.poison) this.venom = F.venomTime;
    if (clash) {
      this.events.push({ kind: 'clash', x: c.x, z: c.z });
      this.wound(F.clashHurt, c.x, c.z, 'bite');
      this.push(c, F.knock);
    } else this.grip = { id: c.id, t: F.grip * (this.arms.sucker ? 1.6 : 1) };
    if (this.damage(c, power, 'bite', crit, combo)) return;
    if (this.arms.poison) c.venom = F.venomTime;
    if (!clash) c.vx = c.vz = 0;
    this.alarm(c);
  }

  /** The teeth let go and a piece comes off. */
  private tear(): void {
    const c = this.cells.find((q) => q.id === this.grip!.id), p = this.player;
    this.grip = null;
    if (!c) return;
    const a = Math.atan2(p.z - c.z, p.x - c.x);
    this.chunk({ x: c.x + Math.cos(a) * c.size * 0.4, z: c.z + Math.sin(a) * c.size * 0.4 }, a + this.rng.range(-0.8, 0.8));
    this.push(c, F.knock);
    const d = near(c, p) || 1;
    p.vx += ((p.x - c.x) / d) * 1.2 * this.unit;
    p.vz += ((p.z - c.z) / d) * 1.2 * this.unit;
  }

  private lungeHits(c: Neighbour): boolean {
    const p = this.player, r = c.size * C.radius, tip = { x: c.x + Math.sin(c.heading) * r, z: c.z + Math.cos(c.heading) * r };
    if (near(tip, p) > this.radius * 0.9 + 0.14 * c.size) return false;
    if (c.species.habit === 'leech') {
      Object.assign(c, { mood: 'latched', timer: F.leechTime, goal: angleDelta(p.heading, Math.atan2(c.x - p.x, c.z - p.z)) });
      this.shaken = 0;
      this.events.push({ kind: 'latched', id: c.id });
      return true;
    }
    this.wound(F.foeBite * clamp(c.size / this.scale, 0.8, 1.6), c.x, c.z, 'bite');
    // The bitten one can be sour too.
    if (this.arms.poison) c.venom = F.venomTime * this.arms.poison;
    Object.assign(c, { mood: 'rest', timer: F.rest });
    c.vx *= -0.3;
    c.vz *= -0.3;
    return true;
  }

  /** A leech rides on the player and drinks until it is thrown off by quick turns. */
  private cling(c: Neighbour, dt: number): void {
    const p = this.player, a = p.heading + c.goal, r = this.radius + c.size * C.radius * 0.7;
    c.x = p.x + Math.sin(a) * r;
    c.z = p.z + Math.cos(a) * r;
    c.vx = p.vx;
    c.vz = p.vz;
    c.heading = a + Math.PI;
    this.shaken += Math.abs(p.turn) * dt;
    this.wound(F.leechDrain * dt, c.x, c.z, 'drain');
    this.sip -= dt;
    if (this.sip < 0) { this.sip = 0.6; this.events.push({ kind: 'hurt', amount: F.leechDrain * 0.6, x: c.x, z: c.z, how: 'drain' }); }
    if (this.shaken > F.shakeOff || c.timer < 0) this.throwOff(c);
  }

  /** A dash or a discharge frees from leeches at once. */
  private loosen(): void { for (const c of this.cells) if (c.mood === 'latched') this.throwOff(c); }

  private throwOff(c: Neighbour): void {
    Object.assign(c, { mood: 'dazed', timer: F.dazed });
    this.push(c, F.knock * 1.4);
    this.events.push({ kind: 'freed', id: c.id });
  }

  // ---- Neighbours -------------------------------------------------------------------------------

  /** The part of this kind that the player still has to find. */
  private carried(s: Species): PartKind | null {
    const list = s.genome.parts.map((p) => p.kind).filter((k) => PARTS[k].cell && !this.lineage.unlocked.includes(k));
    // What makes the kind special goes first, its mouth last.
    return list.find((k) => PARTS[k].category !== 'mouth') ?? list[0] ?? null;
  }

  private spawnCell(first: boolean, leader?: Species): void {
    const r = this.rng, u = this.unit, roll = r.next(), young = this.progress < 0.04;
    // Small prey, equals and giants of the next size class.
    let k = roll < 0.34 ? r.range(0.42, 0.58) : roll < 0.84 ? r.range(0.75, 1.15) : r.range(1.7, 2.1);
    let species = leader;
    if (leader) k = 1.35;
    else {
      const hunter = r.chance(k < 0.7 ? 0.05 : young ? 0 : 0.34 + 0.04 * this.size);
      const met = (s: Species) => this.cells.filter((c) => c.species === s).length;
      const kinds = SPECIES.filter((s) => s.from <= this.size && (s.habit !== 'grazer') === hunter);
      // The rarest kind nearby comes first, so the water stays varied.
      const few = Math.min(...kinds.map(met));
      species = r.pick(kinds.filter((s) => met(s) === few));
    }
    const s = species!, size = k * u * (leader ? 1 + 0.5 * C.swell : 1), full = F.health * (size / u) ** 1.4 * (leader ? 1.25 : 1);
    this.cells.push({
      id: this.ids++, species: s, ...this.spot(first), vx: 0, vz: 0, heading: r.range(0, 6.28), turn: 0, size, health: full, full, mood: 'roam', timer: r.range(1, 3),
      goal: r.range(0, 6.28), prey: null, side: r.chance(0.5) ? 1 : -1, leader: !!leader, part: this.carried(s), hide: s.arms.hide ? 1 : 0, venom: 0, poke: 0, puff: 0,
    });
  }

  /** A big neighbour with a part that is still missing. Returns false when there is nothing to look for. */
  callLeader(first = false): boolean {
    const list = SPECIES.filter((s) => s.from <= this.size && this.carried(s));
    if (!list.length) return false;
    this.spawnCell(first, this.rng.pick(list));
    return true;
  }

  private moveCells(dt: number): void {
    const u = this.unit;
    for (const c of [...this.cells]) {
      // Somebody could eat it earlier in this step.
      if (!this.cells.includes(c)) continue;
      c.timer -= dt;
      if (c.venom > 0) {
        c.venom -= dt;
        c.health -= EFFECTS.venom * Math.max(1, this.arms.poison) * dt;
        if (c.health <= 0) { this.crumble(c, true); this.beaten(c); continue; }
      }
      if (c.mood === 'latched') continue;
      const { go, pace, spin } = this.think(c, dt), hold = this.grip?.id === c.id;
      const top = 3.1 * u * pace * (c.size > u * 1.4 && pace < 1.5 ? 0.9 : 1);
      const off = go === null ? 0 : angleDelta(c.heading, go);
      c.turn = c.mood === 'dazed' ? 5 * c.side * Math.min(1, c.timer) : damp(c.turn, clamp(off * 4, -spin, spin), 6, dt);
      c.heading += c.turn * dt;
      const grab = c.mood === 'lunge' ? 14 : hold ? 0.5 : 3;
      c.vx = damp(c.vx, hold ? 0 : Math.sin(c.heading) * top, grab, dt);
      c.vz = damp(c.vz, hold ? 0 : Math.cos(c.heading) * top, grab, dt);
      c.x += c.vx * dt;
      c.z += c.vz * dt;
      if (c.prey && near(c.prey, c) < (c.size + c.prey.size) * C.radius) {
        // Remains of this lunch are food for everybody.
        this.crumble(c.prey, false);
        Object.assign(c, { mood: 'rest', timer: F.rest * 1.5, prey: null });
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

  /** Behaviour of one neighbour: where to turn, how fast to swim and to turn. */
  private think(c: Neighbour, dt: number): { go: number | null; pace: number; spin: number } {
    const p = this.player, u = this.unit, { arms, habit } = c.species, dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), rel = c.size / this.scale;
    const toMe = Math.atan2(dx, dz), wild = habit !== 'grazer', calm = this.arms.light > 0;
    const set = (mood: CellMood, timer: number) => { c.mood = mood; c.timer = timer; };
    if (c.prey && !this.cells.includes(c.prey)) c.prey = null;
    c.hide = damp(c.hide, arms.hide && (c.mood === 'roam' || c.mood === 'stalk' || c.mood === 'flee') ? 1 : 0, 5, dt);

    if (c.mood === 'roam') {
      if (wild) {
        const see = F.notice * u * this.stats.visibility * (calm ? 0.65 : 1) * (1 - 0.8 * this.cover) * (1 - 0.85 * this.hidden) + c.size * 0.4;
        const busy = this.cells.filter((q) => q.mood === 'stalk' || q.mood === 'windup' || q.mood === 'lunge').length;
        if (this.peace <= 0 && d < see && rel > 0.72 && busy < (this.size < 1 ? 1 : this.size < 3 ? 2 : 3)) set('stalk', 6);
        else if (c.timer < 0 && habit === 'hunter') {
          c.prey = this.cells.find((q) => q.species.habit === 'grazer' && !q.leader && q.size < c.size * 0.8 && near(q, c) < 4.5 * u) ?? null;
          if (c.prey) set('chase', 5);
        }
      } else if (this.canEat.meat > 0 && !calm && d < 2.1 * u * (this.dash > 0 ? 1.5 : 1) * (1 - 0.7 * this.hidden) && rel < 1.4) set('flee', 1.2);
    }
    if (c.mood === 'stalk' && (this.cover > 0.7 || this.peace > 0 || d > 9 * u)) c.timer = Math.min(c.timer, 0.2);
    if (c.timer < 0) {
      if (c.mood === 'windup') {
        if (habit === 'zapper') { this.foeZap(c); set('rest', F.rest * 1.4); } else set('lunge', F.lunge);
      } else if (c.mood === 'lunge') set('dazed', F.dazed);
      else if (c.mood === 'chase' || c.mood === 'stalk') { c.prey = null; set('rest', F.rest); }
      // A plant eater runs out of breath, and then it can be caught.
      else if (c.mood === 'flee') set('rest', F.breath);
      else {
        set('roam', this.rng.range(1.5, 4));
        // Hunters keep around the player, others swim anywhere.
        c.goal = wild && d < 10 * u && this.rng.chance(0.6) ? toMe : this.rng.range(0, 6.28);
        // Plant eaters look for algae and pick them.
        const a = !wild && this.rng.chance(0.5) ? this.algae.find((q) => near(q, c) < 7 * u) : undefined;
        if (a) {
          c.goal = Math.atan2(a.x - c.x, a.z - c.z);
          const n = near(a, c) < 1.6 * a.u ? a.nodes.find((q) => !q.eaten) : undefined;
          if (n && !a.bud) n.eaten = true;
        }
      }
    }
    switch (c.mood) {
      case 'flee': {
        let pace = 0.84;
        c.puff -= dt;
        // Every one runs away in its own way.
        if (arms.jet && c.puff < -0.7) c.puff = 0.4;
        if (arms.jet && c.puff > 0) pace = 2.1;
        if (arms.poison && c.puff < 0) {
          c.puff = 0.75;
          this.clouds.push({ id: this.ids++, x: c.x - Math.sin(c.heading) * c.size * 0.5, z: c.z - Math.cos(c.heading) * c.size * 0.5, r: 0.85 * c.size, phase: this.time * 3, life: F.cloudTime, mine: false });
        }
        return { go: toMe + Math.PI, pace, spin: 3.4 };
      }
      case 'chase': return { go: c.prey ? Math.atan2(c.prey.x - c.x, c.prey.z - c.z) : c.heading, pace: 0.95, spin: 3 };
      case 'stalk': {
        const zap = habit === 'zapper', ring = (zap ? F.zapRange * 0.75 : F.ring) * u + c.size * 0.3, off = Math.abs(angleDelta(c.heading, toMe));
        if (d < ring * (zap ? 1 : 1.25) && (zap || off < 0.6) && c.timer < 5.3) {
          set('windup', zap ? F.zapTime : rel > 1.45 ? F.bigWindup : F.windup);
          this.events.push({ kind: 'windup', id: c.id });
        }
        // Closer to the prey it goes around instead of straight on.
        return { go: toMe + (d < ring * 1.7 && !zap ? c.side * 0.55 : 0), pace: d > ring * 1.7 ? 0.9 : 0.72, spin: 3.6 };
      }
      case 'windup': return { go: habit === 'zapper' || c.timer > F.locked ? toMe : null, pace: habit === 'zapper' ? 0.3 : -0.12, spin: 4.5 };
      case 'lunge': return { go: null, pace: F.lungeSpeed / 3.1, spin: 0 };
      case 'dazed': return { go: null, pace: 0.05, spin: 0 };
      case 'rest': return { go: toMe + Math.PI, pace: 0.4, spin: 2 };
      default: return { go: c.goal, pace: 0.32, spin: 3 };
    }
  }

  private foeZap(c: Neighbour): void {
    const r = F.zapRange * this.unit;
    this.events.push({ kind: 'zap', x: c.x, z: c.z, r, mine: false });
    if (near(c, this.player) > r + this.radius * 0.6) return;
    this.wound(F.foeBite * 0.8, c.x, c.z, 'zap');
    // The own electric organ protects against a foreign one.
    if (!this.arms.electro && !this.immortal) this.numb = F.numb;
  }

  // ---- Everything that floats -------------------------------------------------------------------

  private floating(dt: number): void {
    const p = this.player, u = this.unit, touches = (t: Thing) => near(t, p) < t.r + this.radius;
    for (const t of [...this.toxins, ...this.murk, ...this.shards]) {
      t.x += Math.sin(this.time * 0.4 + t.phase) * 0.12 * u * dt;
      t.z += Math.cos(this.time * 0.33 + t.phase) * 0.12 * u * dt;
    }
    for (const a of this.algae) a.drift(dt, this.time);
    this.algae = this.algae.filter((a) => {
      if (a.nodes.some((n) => !n.eaten)) return true;
      if (a.bud && !this.lineage.unlocked.includes(a.bud)) this.loot(a.bud, a.x, a.z, 'alga');
      return false;
    });
    this.toxins = this.toxins.filter((t) => {
      if (!touches(t) || this.arms.poison) return true;
      this.events.push({ kind: 'toxin', x: t.x, z: t.z });
      this.wound(W.toxinHurt, t.x, t.z, 'venom');
      this.venom = F.venomTime * 0.5;
      return false;
    });
    this.clouds = this.clouds.filter((q) => {
      q.life -= dt;
      if (q.mine) {
        for (const c of this.cells) if (!c.species.arms.poison && near(c, q) < q.r + c.size * 0.3) c.venom = Math.max(c.venom, 0.6);
      } else if (!this.arms.poison && near(q, p) < q.r * 0.9 + this.radius * 0.4) this.venom = Math.max(this.venom, 0.5);
      return q.life > 0;
    });
    this.shards = this.shards.filter((s) => {
      s.age += dt;
      // A part comes to its finder.
      const d = near(s, p);
      if (s.age > 0.8 && d < 2.6 * u) { s.x += ((p.x - s.x) / (d || 1)) * 2.4 * u * dt; s.z += ((p.z - s.z) / (d || 1)) * 2.4 * u * dt; }
      if (s.age < 0.8 || !touches(s)) return true;
      unlock(this.lineage, s.part);
      for (const c of this.cells) c.part = this.carried(c.species);
      for (const a of this.algae) if (a.bud === s.part) a.bud = null;
      this.events.push({ kind: 'part', part: s.part, x: s.x, z: s.z });
      return false;
    });
  }

  private missing(): PartKind[] {
    const here = new Set(this.shards.map((s) => s.part));
    return lockedParts(this.lineage, true).filter((k) => !here.has(k));
  }

  /** A stone from the sky, a rare event of the later sizes. */
  dropMeteor(): void {
    if (this.meteor) return;
    const a = this.rng.range(0, 6.28), d = 3.2 * this.unit;
    this.meteor = { x: this.player.x + Math.cos(a) * d, z: this.player.z + Math.sin(a) * d, t: W.meteorTime };
    this.events.push({ kind: 'meteor', x: this.meteor.x, z: this.meteor.z });
  }

  private sky(dt: number): void {
    const next = W.meteors[this.stones];
    if (!this.meteor && next !== undefined && this.progress >= next) { this.stones++; if (this.missing().length) this.dropMeteor(); }
    const m = this.meteor, u = this.unit;
    if (!m || (m.t -= dt) > 0) return;
    this.meteor = null;
    this.events.push({ kind: 'impact', x: m.x, z: m.z });
    const parts = this.missing();
    if (parts.length) this.loot(this.rng.pick(parts), m.x, m.z, 'stone');
    // The wave throws everyone aside.
    for (const c of [...this.cells, this.player]) {
      const d = near(c, m) || 1, k = 9 * u * Math.exp(-d / (2 * u));
      c.vx += ((c.x - m.x) / d) * k;
      c.vz += ((c.z - m.z) / d) * k;
    }
    for (const c of this.cells) if (near(c, m) < 4 * u && c.mood !== 'latched') Object.assign(c, { mood: 'dazed', timer: 1.5, prey: null });
    if (near(this.player, m) < 1.4 * u) this.wound(W.meteorHurt, m.x, m.z, 'stone');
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

  private spot(first: boolean, from = 0.35): { x: number; z: number } {
    const a = this.rng.range(0, 6.28), d = (first ? this.rng.range(from, 1.3) : this.rng.range(1.05, 1.45)) * C.spawn * this.unit;
    return { x: this.player.x + Math.cos(a) * d, z: this.player.z + Math.sin(a) * d };
  }

  /** Keeps the water around the player alive, but not crowded. */
  private populate(first: boolean): void {
    const p = this.player, u = this.unit, r = this.rng, diet = dietOf(this.lineage.genome) ?? 'both';
    const here = (q: { x: number; z: number }) => near(q, p) < C.despawn * u;
    this.bits = this.bits.filter((b) => here(b) && b.size > u * 0.09);
    this.cells = this.cells.filter((c) => (here(c) || (c.leader && near(c, p) < C.despawn * 1.6 * u)) && c.size > u * 0.25);
    this.algae = this.algae.filter((a) => here(a) && a.u > u * 0.5);
    this.toxins = this.toxins.filter((t) => here(t) && t.r > u * 0.2);
    this.murk = this.murk.filter((t) => here(t) && t.r > u);
    this.shards = this.shards.filter((t) => near(t, p) < C.despawn * 3 * u);
    const count = (k: CellFood) => this.bits.filter((b) => b.kind === k).length;
    const loose = (kind: CellFood, at = this.spot(first, 0.2)) => this.bits.push({ id: this.ids++, kind, ...at, vx: 0, vz: 0, size: u * r.range(0.24, 0.32), phase: r.range(0, 6.28) });
    if (count('meat') > W.maxMeat) this.bits.splice(this.bits.findIndex((b) => b.kind === 'meat'), 1);
    while (this.algae.filter((a) => a.u > u * 0.6).length < W.algae[diet]) {
      const parts = this.algae.some((a) => a.bud) || !r.chance(L.bud[diet]) ? [] : this.missing().filter((k) => SPECIES.some((s) => s.from <= this.size && s.genome.parts.some((q) => q.kind === k)));
      // The first cluster is close, so that nobody starts with an empty table.
      const at = this.algae.length || !first ? this.spot(first, 0.55) : this.spot(true, 0.3);
      this.algae.push(growAlga(this.ids++, r, at.x, at.z, u, parts.length ? r.pick(parts) : null));
    }
    while (count('plant') < W.crumbs) loose('plant');
    while (count('meat') < W.scraps) loose('meat');
    while (this.cells.length < W.cells) this.spawnCell(first);
    while (this.toxins.length < W.toxins) this.toxins.push({ id: this.ids++, ...this.spot(first, 0.6), r: u * r.range(0.35, 0.5), phase: r.range(0, 6.28) });
    while (this.murk.length < W.murk) this.murk.push({ id: this.ids++, ...this.spot(first, 0.5), r: u * r.range(1.8, 2.8), phase: r.range(0, 6.28) });
    if (this.time > this.leaderWait && this.progress > 0.05) {
      this.leaderWait = this.time + L.leader[diet];
      if (!this.cells.some((c) => c.leader)) this.callLeader();
    }
    if (this.time > this.remainsWait) {
      this.remainsWait = this.time + L.remainsEvery;
      const at = this.spot(false), parts = this.missing();
      for (let i = 0; i < 4; i++) loose('meat', { x: at.x + r.range(-0.6, 0.6) * u, z: at.z + r.range(-0.6, 0.6) * u });
      if (parts.length && r.chance(L.remains)) this.loot(r.pick(parts.slice(0, 4)), at.x, at.z, 'remains');
    }
  }
}

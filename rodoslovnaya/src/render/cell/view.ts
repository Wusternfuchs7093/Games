import {
  BufferAttribute, Color, CylinderGeometry, DirectionalLight, Group, HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial,
  PerspectiveCamera, Plane, Quaternion, Raycaster, Scene, SphereGeometry, Vector2, Vector3, type BufferGeometry, type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CELL, CELL_FIGHT as F, CELL_WORLD } from '../../config/cell';
import { EFFECTS, type PartKind } from '../../config/parts';
import { clamp, damp, smooth } from '../../core/math';
import { Rng } from '../../core/rng';
import { Spring } from '../../core/spring';
import type { CellEvent, CellSim, Neighbour } from '../../stages/cell/sim';
import { Creature, getClay, makeBreed, nightUniform, type Breed } from '../creature';
import { Particles } from '../ocean/particles';
import { disposeTree } from '../renderer';
import { partModel } from '../thumbs';
import { AIM, algaShell, CROWN, Discs, FLASH, GLOW, LIFE, meteorStone, MURK, pond, pondFloor, SHADE, STARS, TOXIN } from './materials';

/** Colours of the water for every size class: from a warm shallow pool to the open sea. */
const WATER: readonly [number, number, number][] = [
  [0x9a4f1c, 0xe39a3c, 0xffe2a0], [0x8a6a22, 0xd9b04a, 0xfff0b0], [0x2f7a5c, 0x86bd62, 0xe8ffb8], [0x146a78, 0x3fb39a, 0xc8ffe8], [0x0d4f80, 0x2a9cc0, 0xb8f4ff],
];
const PITCH = 1.12;
const flat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
const m4 = new Matrix4(), q4 = new Quaternion(), p3 = new Vector3(), s3 = new Vector3(), col = new Color(), UP = new Vector3(0, 1, 0);

function painted(g: BufferGeometry, hex: number, dark = 0.7): BufferGeometry {
  const c = new Color(hex), n = g.attributes.position!.count, out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const k = dark + (1 - dark) * smooth(-0.8, 0.8, g.attributes.normal!.getY(i)); out.set([c.r * k, c.g * k, c.b * k], i * 3); }
  g.setAttribute('color', new BufferAttribute(out, 3));
  return g;
}

/** A ragged piece of meat. */
function morsel(): BufferGeometry {
  const parts = [painted(new SphereGeometry(0.5, 9, 7).scale(1.1, 0.7, 0.8), 0xff7a6a), painted(new SphereGeometry(0.34, 8, 6).translate(0.36, 0.08, 0.24), 0xff9c86), painted(new SphereGeometry(0.22, 8, 6).translate(-0.4, 0.1, -0.22), 0xffd8c0)];
  return mergeGeometries(parts)!;
}

/** Green grains inside an algae ball. */
function chloroplasts(): BufferGeometry {
  const r = new Rng(12), parts: BufferGeometry[] = [painted(new SphereGeometry(0.17, 8, 6).translate(0.05, 0.1, -0.04), 0xf2ffb0)];
  for (let i = 0; i < 7; i++) {
    const a = i * 0.898, k = 0.3 + 0.05 * (i % 2);
    parts.push(painted(new SphereGeometry(0.15, 8, 6).scale(1.25, 0.6, 0.85).rotateY(r.range(0, 3)).translate(Math.cos(a) * k, r.range(-0.12, 0.16), Math.sin(a) * k), i % 3 ? 0x2f9c36 : 0x58c03c));
  }
  return mergeGeometries(parts)!;
}

/** Double strand of beads bent into a ring. */
function dnaRing(): BufferGeometry {
  const parts: BufferGeometry[] = [], n = 28, R = 1.55, r = 0.27, at = new Vector3(), other = new Vector3(), q = new Quaternion(), dir = new Vector3();
  const place = (a: number, w: number, out: Vector3) => out.set(Math.cos(a) * (R + r * Math.cos(w)), r * Math.sin(w), Math.sin(a) * (R + r * Math.cos(w)));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.2832, w = a * 4;
    place(a, w, at);
    place(a, w + Math.PI, other);
    parts.push(painted(new SphereGeometry(0.15, 8, 6).translate(at.x, at.y, at.z), 0xffd25a, 0.8), painted(new SphereGeometry(0.15, 8, 6).translate(other.x, other.y, other.z), 0x5ad8ff, 0.8));
    if (i % 2) continue;
    dir.copy(other).sub(at).normalize();
    q.setFromUnitVectors(UP, dir);
    const m = at.clone().add(other).multiplyScalar(0.5);
    parts.push(painted(new CylinderGeometry(0.05, 0.05, r * 1.8, 5).applyQuaternion(q).translate(m.x, m.y, m.z), 0xfff4d8, 0.9));
  }
  return mergeGeometries(parts.map((g) => g.index ? g.toNonIndexed() : g))!;
}

/** Model of a part that can be picked up. */
class Trophy {
  readonly root = new Group();
  private readonly model: Mesh;
  constructor(readonly kind: PartKind, geometry: BufferGeometry, ring: BufferGeometry, material: MeshLambertMaterial, readonly stone: Mesh | null) {
    this.model = new Mesh(geometry, getClay());
    this.root.add(this.model, new Mesh(ring, material));
    if (stone) { stone.scale.setScalar(0.95); stone.position.y = -1.3; this.root.add(stone); }
  }
  spin(t: number): void {
    this.model.rotation.set(0.5, t * 1.3, 0);
    this.root.children[1]!.rotation.set(0.32 * Math.sin(t * 0.8), -t * 0.7, 0.3 * Math.cos(t * 0.7));
  }
}
interface Flash { x: number; z: number; r: number; age: number; life: number; kind: number; color: number; phase: number }

interface Actor { creature: Creature; bite: number; hurt: number; seen: boolean }

/** Draws the cell stage: reads the simulation, never changes it. */
export class CellView {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(34, 1, 0.1, 2000);
  player!: Creature;
  private readonly floor = pondFloor();
  private readonly food: InstancedMesh;
  private readonly grains = new InstancedMesh(chloroplasts(), new MeshLambertMaterial({ vertexColors: true, emissive: 0x183010 }), 160);
  private readonly balls = algaShell(160);
  private readonly stems = new InstancedMesh(new CylinderGeometry(0.075, 0.075, 1, 7).rotateX(Math.PI / 2), new MeshLambertMaterial({ color: 0xa6dc62, emissive: 0x2a4a10 }), 160);
  private readonly shade = new Discs(28, SHADE, -2, false, true);
  private readonly aim = new Discs(10, AIM, -1, false, true);
  private readonly crown = new Discs(12, CROWN, -1, false, true);
  private readonly clouds = new Discs(24, MURK, 5);
  private readonly flashes = new Discs(24, FLASH, 6);
  private readonly stars = new Discs(12, STARS, 7);
  private readonly life = new Discs(16, LIFE, 8);
  private flashList: Flash[] = [];
  private readonly models = new Map<PartKind, BufferGeometry>();
  private readonly ring = dnaRing();
  private readonly beads = new MeshLambertMaterial({ vertexColors: true, emissive: 0x4a3820 });
  /** Models of parts by what holds them: a shard, an alga or a leader. */
  private readonly trophies = new Map<string, Trophy>();
  private readonly toxin = new Discs(16, TOXIN, 3);
  private readonly murk = new Discs(16, MURK, 5);
  private readonly glow = new Discs(40, GLOW, -1, true, true);
  private readonly cradle = meteorStone();
  private readonly bits = new Particles(this.scene, Infinity);
  private readonly breeds = new Map<string, Breed>();
  private readonly actors = new Map<number, Actor>();
  private mate: Creature | null = null;
  private readonly water = WATER[0]!.map((h) => new Color(h));
  private readonly was = new Vector2();
  private zoom = 1;
  private readonly pop = new Spring(1, 150, 11);
  /** Seconds of the birth scene left, and what it starts from. */
  private birth = 0;
  private fall = 0;
  private bite = 0;
  private hurt = 0;
  private happy = 0;
  private shake = 0;
  private bubble = 0;
  /** Big eyes see more water at once. */
  private sight = 1;
  private width = 1;
  private height = 1;
  private readonly ray = new Raycaster();

  constructor(private readonly renderer: WebGLRenderer, private readonly sim: CellSim) {
    const sun = new DirectionalLight(0xfff2d8, 2.3);
    sun.position.set(-4, 9, 3);
    this.scene.add(sun, new HemisphereLight(0xffffff, 0xc9a070, 1.7), this.floor);
    this.food = new InstancedMesh(morsel(), new MeshLambertMaterial({ vertexColors: true, emissive: 0x2a2018 }), 90);
    this.food.frustumCulled = false;
    this.scene.add(this.food);
    for (const d of [this.shade, this.aim, this.crown, this.clouds, this.flashes, this.stars, this.life, this.toxin, this.murk, this.glow]) this.scene.add(d.mesh);
    for (const m of [this.grains, this.stems]) m.frustumCulled = false;
    this.scene.add(this.grains, this.stems, this.balls);
    this.cradle.visible = false;
    this.scene.add(this.cradle);
    this.zoom = sim.unit;
    this.was.set(sim.player.x, sim.player.z);
    this.paintWater(1);
    this.dress();
  }

  dress(): void {
    this.player?.dispose();
    this.player = new Creature(this.sim.lineage.genome, 'water', { size: this.sim.scale });
    this.scene.add(this.player.root);
  }

  /** The first cell comes out of a fallen shard, the others out of an egg. */
  born(first: boolean): void {
    this.birth = first ? 4.2 : 1.1;
    this.fall = first ? 1 : 0;
    this.pop.value = 0.02;
    this.pop.target = 0;
    this.cradle.visible = first;
  }
  get hatching(): boolean { return this.birth > 0; }

  resize(w: number, h: number): void {
    this.width = w;
    this.height = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.bits.resize(h, this.camera.fov);
  }

  /** Point of the water under a finger. */
  pick(x: number, y: number): { x: number; z: number } {
    this.ray.setFromCamera(new Vector2((x / this.width) * 2 - 1, 1 - (y / this.height) * 2), this.camera);
    this.ray.ray.intersectPlane(new Plane(UP, 0), p3);
    return { x: p3.x, z: p3.z };
  }

  project(x: number, z: number): { x: number; y: number } {
    p3.set(x, 0, z).project(this.camera);
    return { x: (p3.x * 0.5 + 0.5) * this.width, y: (0.5 - p3.y * 0.5) * this.height };
  }

  private flash(kind: number, x: number, z: number, r: number, life: number, color: number): void {
    if (this.flashList.length < 24) this.flashList.push({ x, z, r, age: 0, life, kind, color, phase: Math.random() * 6 });
  }

  on(e: CellEvent): void {
    const u = this.sim.unit, me = this.sim.player, at = 'x' in e ? { x: e.x, y: 0.3 * u, z: e.z } : { x: me.x, y: 0.3 * u, z: me.z };
    const puff = (n: number, color: number, k = 1, kind: 0 | 1 = 0) => this.bits.burst(n, at, { kind, color, spread: 0.25 * u * k, speed: 2.4 * u * k, size: 0.17 * u, life: 0.7, rise: 0 });
    const a = 'id' in e ? this.actors.get(e.id) : undefined;
    switch (e.kind) {
      case 'chew':
        this.player.stretch.kick(-1.6);
        puff(7, e.food === 'plant' ? 0x9be04a : 0xff8a72, 0.6);
        break;
      case 'eat':
        this.player.face.gulp();
        this.player.stretch.kick(-3.4);
        this.happy = 0.8;
        puff(5, e.food === 'plant' ? 0xd8ff9a : 0xffc4b0, 0.7, 1);
        break;
      case 'drop': puff(5, 0xffffff, 0.8, 1); break;
      case 'dash':
        this.player.stretch.kick(5);
        this.flash(0, me.x, me.z, 1.4 * u, 0.45, 0xffffff);
        this.bits.burst(16, { x: me.x - Math.sin(me.heading) * this.sim.radius, y: 0, z: me.z - Math.cos(me.heading) * this.sim.radius }, { kind: 1, color: 0xffffff, spread: 0.2 * u, speed: 3 * u, size: 0.2 * u, life: 0.9, rise: 0 });
        break;
      case 'hit':
        if (e.by === 'bite') { this.bite = 0.22; this.player.stretch.kick(3); }
        if (a) { a.hurt = 0.5; a.creature.stretch.kick(e.crit ? -7 : -4.5); a.creature.face.startle(); }
        this.shake = Math.max(this.shake, e.crit ? 0.34 : 0.2);
        this.flash(2, e.x, e.z, (e.crit ? 1.35 : 0.85) * u, 0.26, e.by === 'zap' ? 0xbfefff : e.crit ? 0xfff0a0 : 0xffffff);
        puff(e.crit ? 14 : 8, 0xffa08a, e.crit ? 1.1 : 0.8);
        break;
      case 'kill': {
        const k = Math.max(0.6, e.size / u);
        this.flash(0, e.x, e.z, 2.2 * e.size, 0.5, 0xffe0c8);
        puff(22, 0xffa08a, 1.3 * k);
        puff(8, 0xffffff, k, 1);
        break;
      }
      case 'block': this.flash(2, e.x, e.z, 0.9 * u, 0.25, 0xd8e4ff); this.shake = 0.2; this.player.stretch.kick(-5); puff(6, 0xfff0c0, 0.7); break;
      case 'windup': if (a) a.creature.stretch.kick(-4); break;
      case 'clash': this.flash(2, e.x, e.z, 1.2 * u, 0.3, 0xffd0a0); this.shake = 0.4; this.player.stretch.kick(-7); break;
      case 'hurt':
        this.hurt = Math.max(this.hurt, e.how === 'drain' ? 0.25 : 0.7);
        if (e.how === 'drain') { puff(3, 0xff6a6a, 0.5); break; }
        this.shake = 0.42;
        this.player.stretch.kick(-6);
        this.player.face.startle();
        puff(8, 0xffc0b0, 0.9);
        break;
      case 'zap': this.flash(1, e.x, e.z, e.r, 0.5, e.mine ? 0xc8f4ff : 0xfff08a); this.flash(0, e.x, e.z, e.r * 1.1, 0.5, 0xffffff); this.shake = Math.max(this.shake, 0.3); break;
      case 'loot': this.flash(0, e.x, e.z, 2 * u, 0.7, 0xffe08a); puff(20, 0xffe08a, 1.3); break;
      case 'freed': puff(12, 0xffffff, 1, 1); break;
      case 'toxin': puff(20, 0xe88ad0, 1.2, 1); break;
      case 'part': puff(34, 0xffd070, 1.8); puff(16, 0x7ae0ff, 1.4); this.flash(0, e.x, e.z, 3 * u, 0.8, 0xffe08a); this.happy = 2; break;
      case 'impact':
        this.shake = 0.9;
        this.flash(0, e.x, e.z, 7 * u, 1.1, 0xfff0d0);
        this.flash(0, e.x, e.z, 4 * u, 0.8, 0xffb060);
        this.flash(2, e.x, e.z, 3 * u, 0.4, 0xffe0a0);
        puff(40, 0xffa050, 2.6);
        puff(24, 0xffffff, 2.4, 1);
        break;
      case 'grow': this.player.stretch.kick(-8); this.happy = 1.5; puff(30, 0xffffff, 2, 1); break;
      case 'met': this.happy = 3; puff(26, 0xff9ab8, 1.4); break;
      default: break;
    }
  }

  private paintWater(k: number): void {
    WATER[this.sim.size]!.forEach((h, i) => this.water[i]!.lerp(col.set(h), k));
    pond.uDeep.value.copy(this.water[0]!);
    pond.uWarm.value.copy(this.water[1]!);
    pond.uLight.value.copy(this.water[2]!);
  }

  private actor(c: Neighbour): Actor {
    let a = this.actors.get(c.id);
    if (!a) {
      let b = this.breeds.get(c.species.id);
      if (!b) this.breeds.set(c.species.id, b = makeBreed(c.species.genome, 'water'));
      a = { creature: new Creature(c.species.genome, 'water', { breed: b, size: c.size }), bite: 0, hurt: 0, seen: true };
      this.scene.add(a.creature.root);
      this.actors.set(c.id, a);
    }
    return a;
  }

  update(dt: number): void {
    const { sim, player: me } = this, p = sim.player, u = sim.unit;
    pond.uTime.value += dt;
    nightUniform.value = 0.18;
    this.paintWater(1 - Math.exp(-1.5 * dt));
    this.zoom = damp(this.zoom, u * (1 + 0.12 * (sim.scale / u - 1)), 2.2, dt);
    this.sight = damp(this.sight, Math.min(1.3, sim.stats.view / EFFECTS.baseView), 2, dt);
    for (const k of ['bite', 'hurt', 'happy', 'shake'] as const) this[k] = Math.max(0, this[k] - dt);
    this.updateBirth(dt);

    // Player.
    const { face, motion } = me, foe = sim.cells.find((c) => c.mood === 'windup' || c.mood === 'lunge') ?? sim.cells.find((c) => c.mood === 'stalk'), { meal } = sim;
    me.size = sim.scale * Math.max(0.01, this.pop.update(dt));
    const wave = sim.numb > 0 ? 0.25 * Math.sin(pond.uTime.value * 50) : 0;
    Object.assign(motion, { x: p.x, y: 0, z: p.z, heading: p.heading + wave, speed: (p.speed / sim.scale) * 0.8, turn: p.turn * 0.55 });
    face.mood = this.hurt > 0 ? 'hurt' : sim.dash > 0 || sim.grip ? 'strain' : meal || this.happy > 0 ? 'happy' : foe ? 'scared' : 'calm';
    // The jaw opens before every bite and closes on it.
    const beat = meal ? (meal.t / meal.total) * meal.bites - meal.done : 0;
    face.mouth = meal ? clamp(Math.abs(beat - 0.6) * 1.9, 0, 0.9) : sim.grip ? 0.12 : Math.max(this.bite > 0 ? 1 : 0, this.nearFood() * 0.8);
    face.look = this.lookAt(p, foe ?? this.nearest());
    me.stretch.target = clamp((p.speed / sim.scale) * 0.02, 0, 0.12) + (sim.dash > 0 ? 0.25 : 0);
    me.fade(1 - 0.72 * sim.hidden);
    me.update(dt);

    // Neighbours.
    for (const a of this.actors.values()) a.seen = false;
    const t = pond.uTime.value, n = { shade: 0, aim: 0, crown: 0, stars: 0, life: 0 }, feel = sim.arms.whiskers > 0 ? 0.55 : 0;
    const shade = (c: Creature, x: number, z: number, heading: number, alpha: number) => {
      if (n.shade >= 28) return;
      const len = c.body.shape.length;
      m4.compose(p3.set(x + 0.18 * c.size, -0.7 * c.size, z + 0.3 * c.size), q4.setFromAxisAngle(UP, heading).multiply(flat), s3.set(c.size * 1.9, c.size * (len * 1.2 + 1), 1));
      this.shade.mesh.setMatrixAt(n.shade, m4);
      this.shade.mesh.setColorAt(n.shade, col.copy(this.water[0]!).multiplyScalar(0.35));
      this.shade.setLook(n.shade++, 0, 0, 0, 0.75 * alpha);
    };
    shade(me, p.x, p.z, p.heading, 1);
    for (const c of sim.cells) {
      const a = this.actor(c), q = a.creature;
      a.seen = true;
      a.hurt = Math.max(0, a.hurt - dt);
      const d = Math.hypot(c.x - p.x, c.z - p.z), angry = c.mood === 'stalk' || c.mood === 'windup' || c.mood === 'lunge' || c.mood === 'chase', wind = c.mood === 'windup';
      // A newcomer grows from a dot, so nothing pops in.
      q.size = damp(q.size, c.size, 5, dt);
      const shiver = wind ? Math.sin(t * 70) * 0.05 * c.size : 0;
      Object.assign(q.motion, { x: c.x + shiver, y: 0, z: c.z, heading: c.heading, speed: Math.hypot(c.vx, c.vz) / c.size * 0.8, turn: c.turn * 0.5 });
      q.face.mood = a.hurt > 0 || c.mood === 'dazed' ? 'hurt' : angry ? 'angry' : c.mood === 'flee' ? 'scared' : c.mood === 'rest' || c.mood === 'latched' ? 'happy' : 'calm';
      q.face.mouth = wind ? 0.9 : c.mood === 'lunge' ? 1 : c.mood === 'latched' ? 0.5 + 0.4 * Math.sin(t * 9) : c.mood === 'chase' ? 0.5 : 0;
      q.face.look = angry || c.mood === 'flee' ? this.lookAt(c, c.prey ?? p) : null;
      q.stretch.target = wind ? -0.2 : c.mood === 'lunge' ? 0.3 : 0;
      const seen = Math.max(feel, 1 - 0.95 * c.hide, clamp(0.55 - d / (4 * u), 0, 0.4));
      if (c.species.arms.hide) q.fade(seen);
      q.update(dt);
      shade(q, c.x, c.z, c.heading, seen);
      if (wind && n.aim < 10) {
        const zap = c.species.habit === 'zapper', full = zap ? F.zapTime : c.size / sim.scale > 1.45 ? F.bigWindup : F.windup, r = zap ? F.zapRange * u : F.lungeSpeed * F.lunge * 0.85 * u + c.size * 0.5;
        m4.compose(p3.set(c.x, -0.35 * u, c.z), q4.setFromAxisAngle(UP, c.heading + Math.PI).multiply(flat), s3.set(r * 2, r * 2, 1));
        this.aim.mesh.setMatrixAt(n.aim, m4);
        this.aim.mesh.setColorAt(n.aim, col.set(zap ? 0xffe45c : 0xff4a38));
        this.aim.setLook(n.aim++, 0, zap ? 1 : 0, clamp(1 - c.timer / full, 0, 1), 0.9);
        if (zap && Math.random() < 0.5) this.bits.burst(1, { x: c.x, y: 0.4 * u, z: c.z }, { kind: 0, color: 0xfff08a, spread: 0.6 * u, speed: 2 * u, size: 0.12 * u, life: 0.3, rise: 0 });
      }
      if (c.leader && n.crown < 12) this.put(this.crown, n.crown++, c.x, -0.4 * c.size, c.z, c.size * 3.1, c.size * 3.1, 0xffd860, 0, 0, 0.9);
      const top = c.size * 0.95;
      if (c.mood === 'dazed' && n.stars < 12) this.put(this.stars, n.stars++, c.x + Math.sin(c.heading) * c.size * 0.4, 0.8 * c.size, c.z + Math.cos(c.heading) * c.size * 0.4, c.size * 1.25, c.size * 1.25, 0xffffff, 0, 0, Math.min(1, c.timer * 3));
      if (c.health < c.full && n.life < 16) this.put(this.life, n.life++, c.x, 0.5 * c.size, c.z - top, Math.max(0.9 * u, c.size * 0.95), 0.23 * u, 0x8ee05a, 0, Math.max(0, c.health / c.full), seen);
      if (c.venom > 0 && Math.random() < 0.15) this.bits.burst(1, { x: c.x, y: 0.3 * u, z: c.z }, { kind: 1, color: 0xb6f04a, spread: 0.4 * c.size, speed: 0.6 * u, size: 0.2 * u, life: 0.8, rise: 0 });
    }
    if (sim.venom > 0 && Math.random() < 0.25) this.bits.burst(1, { x: p.x, y: 0.3 * u, z: p.z }, { kind: 1, color: 0xb6f04a, spread: 0.4 * sim.scale, speed: 0.6 * u, size: 0.22 * u, life: 0.8, rise: 0 });
    // The one in the mouth wriggles and gets shorter with every bite.
    if (meal?.prey) {
      const a = this.actor(meal.prey), q = a.creature, m = sim.mouth(), left = 1 - meal.t / meal.total;
      a.seen = true;
      q.size = meal.prey.size * (0.25 + 0.6 * left);
      Object.assign(q.motion, { x: m.x, y: 0.05 * u, z: m.z, heading: p.heading + Math.PI + 0.5 * Math.sin(t * 26), speed: 5, turn: 4 * Math.sin(t * 26) });
      q.face.mood = 'hurt';
      q.update(dt);
    }
    for (const [id, a] of this.actors) if (!a.seen) { a.creature.dispose(); this.actors.delete(id); }
    this.updateMate(dt, shade);
    for (const k of ['shade', 'aim', 'crown', 'stars', 'life'] as const) this[k].done(n[k]);
    this.flashList = this.flashList.filter((f) => (f.age += dt) < f.life);
    this.flashList.forEach((f, i) => this.put(this.flashes, i, f.x, 0.2 * u, f.z, f.r * 2, f.r * 2, f.color, f.kind, f.age / f.life, 1, f.phase));
    this.flashes.done(this.flashList.length);
    this.updateThings();

    this.bubble -= dt * (0.5 + p.speed / u);
    if (this.bubble < 0) {
      this.bubble = 1.2;
      this.bits.burst(2, { x: p.x - Math.sin(p.heading) * sim.radius, y: 0, z: p.z - Math.cos(p.heading) * sim.radius }, { kind: 1, color: 0xffffff, spread: 0.2 * u, speed: 0.3 * u, size: 0.16 * u, life: 1.6, rise: 0 });
    }
    this.bits.update(dt);

    // Water moves with the player in size units, so growing never makes it jump.
    const dx = p.x - this.was.x, dz = p.z - this.was.y;
    this.was.set(p.x, p.z);
    pond.uDrift.value.x += dx / this.zoom;
    pond.uDrift.value.y -= dz / this.zoom;
    this.placeCamera();
  }

  private placeCamera(): void {
    const p = this.sim.player, close = this.birth > 0 ? 0.42 + 0.58 * smooth(0.9, 0, this.birth) : 1;
    const half = Math.tan((this.camera.fov * Math.PI) / 360);
    // Narrow screens look from higher up.
    const h = this.zoom * CELL.view * close * this.sight * Math.max(1, 1.15 / this.camera.aspect), d = h / 2 / half;
    const j = this.shake * this.shake * this.zoom, t = pond.uTime.value * 60;
    const lead = this.zoom * 0.25 * close;
    const x = p.x + (p.vx / this.sim.unit) * lead * 0.5 + Math.sin(t) * j, z = p.z + (p.vz / this.sim.unit) * lead * 0.5 + Math.cos(t * 1.3) * j;
    this.camera.near = d * 0.3;
    this.camera.far = d * 3;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(x, Math.sin(PITCH) * d, z + Math.cos(PITCH) * d);
    this.camera.lookAt(x, 0, z);
    this.camera.updateMatrixWorld();
    const span = 44;
    this.floor.position.set(p.x, -this.zoom * 3, p.z);
    this.floor.quaternion.copy(flat);
    this.floor.scale.setScalar(span * this.zoom);
    this.floor.material.uniforms.uSpan!.value = span;
  }

  render(): void { this.renderer.render(this.scene, this.camera); }

  private updateBirth(dt: number): void {
    if (this.birth <= 0) return;
    const before = this.birth, p = this.sim.player, u = this.sim.unit, c = this.cradle;
    this.birth -= dt;
    if (this.fall > 0) {
      // Falls for 1.8 s, lies shaking, then bursts.
      const t = 4.2 - this.birth, k = smooth(0, 1.8, t), shiver = t > 2.1 ? Math.sin(t * 60) * 0.05 * (t - 2.1) : 0;
      c.visible = this.birth > 1.1;
      c.position.set(p.x + (1 - k) * -4 * u + shiver * u, (1 - k) * 9 * u, p.z + (1 - k) * -3 * u);
      c.rotation.set((1 - k) * 5, (1 - k) * 4 + 0.6, 0);
      c.scale.setScalar(0.62 * u * (1 + Math.abs(shiver)));
      if (t < 1.8) this.bits.burst(1, c.position, { kind: 0, color: 0xffb060, spread: 0.3 * u, speed: 0.4 * u, size: 0.3 * u, life: 0.8, rise: 0 });
    }
    if (before > 1.1 && this.birth <= 1.1 || (this.fall === 0 && this.pop.target === 0)) {
      this.pop.target = 1;
      this.happy = 2;
      this.bits.burst(this.fall ? 40 : 22, { x: p.x, y: 0.3 * u, z: p.z }, { kind: 0, color: this.fall ? 0xffb060 : 0xffe8c0, spread: 0.3 * u, speed: 4 * u, size: 0.24 * u, life: 0.9, rise: 0 });
      this.bits.burst(14, { x: p.x, y: 0.3 * u, z: p.z }, { kind: 1, color: 0xffffff, spread: 0.3 * u, speed: 3 * u, size: 0.25 * u, life: 1.2, rise: 0 });
    }
    if (this.birth <= 0) { this.fall = 0; c.visible = false; }
  }

  private put(d: Discs, i: number, x: number, y: number, z: number, w: number, h: number, hex: number, squeeze: number, flash: number, alpha: number, phase = 0): void {
    m4.compose(p3.set(x, y, z), flat, s3.set(w, h, 1));
    d.mesh.setMatrixAt(i, m4);
    d.mesh.setColorAt(i, col.set(hex));
    d.setLook(i, phase, squeeze, flash, alpha);
  }

  private updateMate(dt: number, shade: (c: Creature, x: number, z: number, heading: number, alpha: number) => void): void {
    const { mate } = this.sim;
    if (!mate) {
      this.mate?.dispose();
      this.mate = null;
      return;
    }
    if (!this.mate) {
      this.mate = new Creature(this.sim.lineage.genome, 'water', { size: this.sim.scale * 0.95 });
      this.mate.face.mood = 'happy';
      this.scene.add(this.mate.root);
    }
    Object.assign(this.mate.motion, { x: mate.x, y: 0, z: mate.z, heading: mate.heading, speed: mate.met ? 0.2 : 2, turn: 0 });
    this.mate.face.look = this.lookAt(mate, this.sim.player);
    this.mate.update(dt);
    shade(this.mate, mate.x, mate.z, mate.heading, 1);
  }

  private updateThings(): void {
    const { sim } = this, t = pond.uTime.value, u = sim.unit, { meal } = sim, m = sim.mouth();
    let ball = 0, stem = 0, meat = 0, g = 0;
    const alga = (x: number, y: number, z: number, size: number, phase: number) => {
      if (ball >= 160) return;
      m4.compose(p3.set(x, y, z), q4.setFromAxisAngle(UP, phase), s3.setScalar(size));
      this.grains.setMatrixAt(ball, m4);
      m4.compose(p3, q4, s3.setScalar(size * 0.6));
      this.balls.setMatrixAt(ball++, m4);
    };
    const flesh = (x: number, y: number, z: number, size: number, phase: number) => {
      if (meat >= 90) return;
      m4.compose(p3.set(x, y, z), q4.setFromAxisAngle(UP, phase), s3.setScalar(size));
      this.food.setMatrixAt(meat++, m4);
    };
    for (const b of sim.bits) (b.kind === 'plant' ? alga : flesh)(b.x, Math.sin(t + b.phase) * 0.05 * u, b.z, b.size * (1.25 + 0.08 * Math.sin(t * 2.4 + b.phase)), b.phase + t * 0.25);
    // Every bite takes a visible part of the food.
    if (meal && !meal.prey) (meal.food === 'plant' ? alga : flesh)(m.x + Math.sin(t * 40) * 0.03 * u, 0.04 * u, m.z, meal.size * 1.3 * (1 - (meal.done / meal.bites) * 0.62), t * 2);
    for (const a of sim.algae) {
      a.nodes.forEach((q, i) => { if (!q.eaten) alga(q.x, 0.06 * u * Math.sin(t * 1.3 + i + a.id), q.z, q.size * 1.45 * (1 + 0.04 * Math.sin(t * 2 + i * 2)), a.turn + i); });
      for (const [i, j] of a.links) {
        const p = a.nodes[i]!, q = a.nodes[j]!;
        if (stem >= 160 || (p.eaten && q.eaten)) continue;
        // A stem without its ball is a short stump.
        const k0 = p.eaten ? 0.62 : 0, k1 = q.eaten ? 0.38 : 1, dx = q.x - p.x, dz = q.z - p.z, l = Math.hypot(dx, dz), mid = (k0 + k1) / 2;
        m4.compose(p3.set(p.x + dx * mid, 0, p.z + dz * mid), q4.setFromAxisAngle(UP, Math.atan2(dx, dz)), s3.set(a.u, a.u, l * (k1 - k0)));
        this.stems.setMatrixAt(stem++, m4);
      }
    }
    this.food.count = meat;
    this.grains.count = this.balls.count = ball;
    this.stems.count = stem;
    for (const q of [this.food, this.grains, this.balls, this.stems]) q.instanceMatrix.needsUpdate = true;

    const lay = (d: Discs, i: number, x: number, z: number, size: number, hex: number, phase: number, alpha: number) => this.put(d, i, x, d === this.glow ? -0.1 * size : 0, z, size, size, hex, 0, 0, alpha, phase);
    sim.toxins.slice(0, 16).forEach((q, i) => lay(this.toxin, i, q.x, q.z, q.r * 2.5, 0xffffff, q.phase, 1));
    this.toxin.done(Math.min(16, sim.toxins.length));
    const dim = this.water[0]!.getHex();
    sim.murk.slice(0, 16).forEach((q, i) => lay(this.murk, i, q.x, q.z, q.r * 2.3, dim, q.phase, 0.72 - 0.3 * sim.cover));
    this.murk.done(Math.min(16, sim.murk.length));
    sim.clouds.slice(0, 24).forEach((q, i) => lay(this.clouds, i, q.x, q.z, q.r * 2.6 * (1.2 - 0.2 * Math.min(1, q.life)), 0xa6dc3a, q.phase, 0.75 * Math.min(1, q.life)));
    this.clouds.done(Math.min(24, sim.clouds.length));

    // Models of the parts: free ones, ripening ones and those above the leaders.
    const live = new Set<string>();
    const show = (key: string, kind: PartKind, x: number, y: number, z: number, size: number, light: number, stone = false) => {
      live.add(key);
      let q = this.trophies.get(key);
      if (!q || q.kind !== kind) {
        q?.root.removeFromParent();
        if (!this.models.has(kind)) this.models.set(kind, partModel(kind));
        q = new Trophy(kind, this.models.get(kind)!, this.ring, this.beads, stone ? meteorStone() : null);
        this.trophies.set(key, q);
        this.scene.add(q.root);
      }
      q.root.position.set(x, y, z);
      q.root.scale.setScalar(size);
      q.spin(t + x);
      if (g < 38) lay(this.glow, g++, x, z, size * 7.5, 0xffc060, x, light);
    };
    for (const q of sim.shards) show(`s${q.id}`, q.part, q.x, (0.35 + 0.08 * Math.sin(t * 2 + q.phase)) * u, q.z, q.r * 1.25 * smooth(0, 0.5, q.age), 1, q.from === 'stone');
    for (const a of sim.algae) if (a.bud) show(`a${a.id}`, a.bud, a.x, 0.75 * a.u, a.z, a.u * 0.36, 0.7);
    for (const c of sim.cells) {
      if (!c.part) continue;
      if (c.leader) show(`c${c.id}`, c.part, c.x, 1.25 * c.size, c.z - 0.75 * c.size, 0.4 * c.size, 0.45);
    }
    for (const [key, q] of this.trophies) if (!live.has(key)) { q.root.removeFromParent(); if (q.stone) { q.stone.geometry.dispose(); (q.stone.material as MeshLambertMaterial).dispose(); } this.trophies.delete(key); }

    const c = this.cradle, fall = sim.meteor;
    if (fall) {
      const k = fall.t / CELL_WORLD.meteorTime;
      this.put(this.aim, this.aim.mesh.count, fall.x, -0.3 * u, fall.z, 2.8 * u, 2.8 * u, 0xffa040, 1, 1 - k, 1);
      this.aim.done(Math.min(10, this.aim.mesh.count + 1));
      c.visible = true;
      c.position.set(fall.x - 6 * k * u, 11 * k * u, fall.z - 4 * k * u);
      c.rotation.set(k * 9, k * 7, 0);
      c.scale.setScalar(0.5 * u);
      this.bits.burst(2, c.position, { kind: 0, color: Math.random() < 0.5 ? 0xffd890 : 0xff8a3a, spread: 0.35 * u, speed: 0.5 * u, size: 0.35 * u, life: 0.9, rise: 0 });
    } else if (this.birth <= 0) c.visible = false;
    if (c.visible) lay(this.glow, g++, c.position.x, c.position.z, 5 * u, 0xff9a4a, 0, 1);
    this.glow.done(g);
  }

  private nearest(): { x: number; z: number } | null {
    const p = this.sim.player, can = this.sim.canEat;
    let best = 3 * this.sim.unit, out: { x: number; z: number } | null = null;
    for (const b of this.sim.bits) if (can[b.kind]) { const d = Math.hypot(b.x - p.x, b.z - p.z); if (d < best) { best = d; out = b; } }
    if (can.plant) for (const a of this.sim.algae) for (const q of a.nodes) if (!q.eaten) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < best) { best = d; out = q; } }
    return out;
  }

  private nearFood(): number {
    const m = this.sim.mouth(), f = this.nearest();
    return f ? clamp(1.25 - Math.hypot(f.x - m.x, f.z - m.z) / this.sim.unit, 0, 1) : 0;
  }

  private lookAt(from: { x: number; z: number; heading: number }, to: { x: number; z: number } | null): Vector3 | null {
    if (!to) return null;
    const a = Math.atan2(to.x - from.x, to.z - from.z) - from.heading;
    return new Vector3(Math.sin(a), 0.25, Math.cos(a)).normalize();
  }

  dispose(): void {
    for (const a of this.actors.values()) a.creature.dispose();
    this.player.dispose();
    this.mate?.dispose();
    for (const b of this.breeds.values()) b.geometry.dispose();
    for (const q of [this.ring, this.beads, ...this.models.values()]) q.dispose();
    disposeTree(this.scene, new Set([getClay()]));
  }
}

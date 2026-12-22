import {
  BufferAttribute, Color, DirectionalLight, DodecahedronGeometry, Group, HemisphereLight, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial,
  MeshStandardMaterial, PerspectiveCamera, Plane, Quaternion, Raycaster, Scene, SphereGeometry, Vector2, Vector3, type BufferGeometry, type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CELL, type CellFood } from '../../config/cell';
import { clamp, damp, smooth } from '../../core/math';
import { Rng } from '../../core/rng';
import { Spring } from '../../core/spring';
import type { CellEvent, CellSim, Neighbour } from '../../stages/cell/sim';
import { Creature, getClay, makeBreed, nightUniform, type Breed } from '../creature';
import { Particles } from '../ocean/particles';
import { disposeTree } from '../renderer';
import { Discs, GLOW, JELLY_BACK, JELLY_FRONT, MURK, pond, pondFloor, TOXIN } from './materials';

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

/** A tuft of green clay beads, or a ragged piece of meat. */
function morsel(kind: CellFood): BufferGeometry {
  const r = new Rng(kind === 'plant' ? 3 : 8), parts: BufferGeometry[] = [];
  if (kind === 'plant') for (let i = 0; i < 5; i++) {
    const a = i * 1.257, k = i === 0 ? 0 : 0.42;
    parts.push(painted(new SphereGeometry(i === 0 ? 0.42 : 0.33, 9, 7).translate(Math.cos(a) * k, r.range(-0.1, 0.15), Math.sin(a) * k), i % 2 ? 0x7fd04a : 0xa8e85a));
  } else {
    parts.push(painted(new SphereGeometry(0.5, 9, 7).scale(1.1, 0.7, 0.8), 0xff7a6a), painted(new SphereGeometry(0.34, 8, 6).translate(0.36, 0.08, 0.24), 0xff9c86), painted(new SphereGeometry(0.22, 8, 6).translate(-0.4, 0.1, -0.22), 0xffd8c0));
  }
  return mergeGeometries(parts)!;
}

function shardStone(): Group {
  const g = new Group();
  const stone = new Mesh(new DodecahedronGeometry(1, 1).scale(1, 0.8, 1.15), new MeshStandardMaterial({ color: 0x33222e, roughness: 0.9, flatShading: true }));
  const heart = new Mesh(new IcosahedronGeometry(0.93, 0), new MeshStandardMaterial({ color: 0xffc06a, emissive: 0xff8a3a, emissiveIntensity: 1.3, flatShading: true }));
  heart.rotation.set(0.4, 0.7, 0.2);
  g.add(stone, heart);
  return g;
}

interface Actor { creature: Creature; bite: number; hurt: number; seen: boolean }

/** Draws the cell stage: reads the simulation, never changes it. */
export class CellView {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(34, 1, 0.1, 2000);
  player!: Creature;
  private readonly floor = pondFloor();
  private readonly food: Record<CellFood, InstancedMesh>;
  private readonly back = new Discs(24, JELLY_BACK, -2, false, true);
  private readonly front = new Discs(24, JELLY_FRONT, 4);
  private readonly toxin = new Discs(16, TOXIN, 3);
  private readonly murk = new Discs(16, MURK, 5);
  private readonly glow = new Discs(16, GLOW, -1, true, true);
  private readonly stones: Group[] = [];
  private readonly cradle = shardStone();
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
  private width = 1;
  private height = 1;
  private readonly ray = new Raycaster();

  constructor(private readonly renderer: WebGLRenderer, private readonly sim: CellSim) {
    const sun = new DirectionalLight(0xfff2d8, 2.3);
    sun.position.set(-4, 9, 3);
    this.scene.add(sun, new HemisphereLight(0xffffff, 0xc9a070, 1.7), this.floor);
    const material = new MeshLambertMaterial({ vertexColors: true, emissive: 0x2a2018 });
    const set = (k: CellFood) => { const m = new InstancedMesh(morsel(k), material, 90); m.frustumCulled = false; this.scene.add(m); return m; };
    this.food = { plant: set('plant'), meat: set('meat') };
    for (const d of [this.back, this.front, this.toxin, this.murk, this.glow]) this.scene.add(d.mesh);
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

  on(e: CellEvent): void {
    const u = this.sim.unit, at = 'x' in e ? { x: e.x, y: 0.3 * u, z: e.z } : { x: this.sim.player.x, y: 0.3 * u, z: this.sim.player.z };
    const puff = (n: number, color: number, k = 1, kind: 0 | 1 = 0) => this.bits.burst(n, at, { kind, color, spread: 0.25 * u * k, speed: 2.4 * u * k, size: 0.17 * u, life: 0.7, rise: 0 });
    switch (e.kind) {
      case 'eat':
        this.player.face.gulp();
        this.player.stretch.kick(-2.2);
        this.happy = 0.8;
        puff(6, e.food === 'plant' ? 0xc8ff7a : 0xffb09a, 0.7);
        break;
      case 'dash': this.player.stretch.kick(5); puff(8, 0xffffff, 1, 1); break;
      case 'hit': case 'kill': {
        this.bite = 0.25;
        this.player.stretch.kick(2.5);
        const a = this.actors.get(e.id);
        if (a) { a.hurt = 0.5; a.creature.stretch.kick(-4); a.creature.face.startle(); }
        puff(e.kind === 'kill' ? 22 : 9, 0xffa08a, e.kind === 'kill' ? 1.3 * Math.max(0.6, e.size / u) : 0.8);
        break;
      }
      case 'hurt': this.hurt = 0.7; this.shake = 0.4; this.player.stretch.kick(-6); this.player.face.startle(); break;
      case 'toxin': puff(20, 0xe88ad0, 1.2, 1); break;
      case 'part': puff(34, 0xffd070, 1.8); this.happy = 2; break;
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
    for (const k of ['bite', 'hurt', 'happy', 'shake'] as const) this[k] = Math.max(0, this[k] - dt);
    this.updateBirth(dt);

    // Player.
    const { face, motion } = me, foe = sim.cells.find((c) => c.mood === 'chase' && !c.prey);
    me.size = sim.scale * Math.max(0.01, this.pop.update(dt));
    Object.assign(motion, { x: p.x, y: 0, z: p.z, heading: p.heading, speed: (p.speed / sim.scale) * 0.8, turn: p.turn * 0.55 });
    face.mood = this.hurt > 0 ? 'hurt' : sim.dash > 0 ? 'strain' : this.happy > 0 ? 'happy' : foe ? 'scared' : 'calm';
    face.mouth = Math.max(this.bite > 0 ? 1 : 0, this.nearFood() * 0.8);
    face.look = this.lookAt(p, foe ?? this.nearest());
    me.stretch.target = clamp((p.speed / sim.scale) * 0.02, 0, 0.12) + (sim.dash > 0 ? 0.25 : 0);
    me.update(dt);

    // Neighbours.
    for (const a of this.actors.values()) a.seen = false;
    let n = 0;
    const jelly = (c: Creature, x: number, z: number, heading: number, size: number, tint: number, phase: number, flash: number, alpha: number) => {
      const len = c.body.shape.length, wide = 0.62 + len * 0.6;
      q4.setFromAxisAngle(UP, heading).multiply(flat);
      m4.compose(p3.set(x, 0, z), q4, s3.set(size * wide * 1.55, size * (len * 1.05 + 0.75) * 1.12, 1));
      for (const d of [this.back, this.front]) {
        m4.elements[13] = d === this.back ? -0.45 * size : 0;
        d.mesh.setMatrixAt(n, m4);
        d.mesh.setColorAt(n, col.set(tint).lerp(WHITE, 0.15));
        d.setLook(n, phase, 0, flash, alpha);
      }
      n++;
    };
    jelly(me, p.x, p.z, p.heading, me.size, sim.lineage.genome.skin.base, 0, this.hurt > 0.45 ? 0.5 : 0, 1 - 0.4 * sim.cover);
    for (const c of sim.cells) {
      const a = this.actor(c), q = a.creature;
      a.seen = true;
      a.hurt = Math.max(0, a.hurt - dt);
      const chasing = c.mood === 'chase', d = Math.hypot(c.x - p.x, c.z - p.z);
      // A newcomer grows from a dot, so nothing pops in.
      q.size = damp(q.size, c.size, 5, dt);
      Object.assign(q.motion, { x: c.x, y: 0, z: c.z, heading: c.heading, speed: Math.hypot(c.vx, c.vz) / c.size * 0.8, turn: c.turn * 0.5 });
      q.face.mood = a.hurt > 0 ? 'hurt' : chasing ? 'angry' : c.mood === 'flee' ? 'scared' : c.mood === 'rest' ? 'happy' : 'calm';
      q.face.mouth = chasing ? clamp(1.5 - (d - c.size) / (2 * u), 0.1, 1) : 0;
      q.face.look = chasing || c.mood === 'flee' ? this.lookAt(c, c.prey ?? p) : null;
      q.update(dt);
      if (n < 23) jelly(q, c.x, c.z, c.heading, q.size, c.species.genome.skin.base, c.id * 1.7, a.hurt > 0.3 ? 0.5 : 0, 1);
    }
    for (const [id, a] of this.actors) if (!a.seen) { a.creature.dispose(); this.actors.delete(id); }
    this.updateMate(dt, jelly);
    this.back.done(n);
    this.front.done(n);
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
    const h = this.zoom * CELL.view * close * Math.max(1, 1.15 / this.camera.aspect), d = h / 2 / half;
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
      if (t < 1.8) this.bits.burst(1, c.position, { kind: t % 0.1 < 0.05 ? 1 : 0, color: 0xffc27a, spread: 0.3 * u, speed: 0.4 * u, size: 0.3 * u, life: 0.8, rise: 0 });
    }
    if (before > 1.1 && this.birth <= 1.1 || (this.fall === 0 && this.pop.target === 0)) {
      this.pop.target = 1;
      this.happy = 2;
      this.bits.burst(this.fall ? 40 : 22, { x: p.x, y: 0.3 * u, z: p.z }, { kind: 0, color: this.fall ? 0xffb060 : 0xffe8c0, spread: 0.3 * u, speed: 4 * u, size: 0.24 * u, life: 0.9, rise: 0 });
      this.bits.burst(14, { x: p.x, y: 0.3 * u, z: p.z }, { kind: 1, color: 0xffffff, spread: 0.3 * u, speed: 3 * u, size: 0.25 * u, life: 1.2, rise: 0 });
    }
    if (this.birth <= 0) { this.fall = 0; c.visible = false; }
  }

  private updateMate(dt: number, jelly: (c: Creature, x: number, z: number, heading: number, size: number, tint: number, phase: number, flash: number, alpha: number) => void): void {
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
    jelly(this.mate, mate.x, mate.z, mate.heading, this.mate.size, this.sim.lineage.genome.skin.base, 5, 0, 1);
  }

  private updateThings(): void {
    const { sim } = this, t = pond.uTime.value, u = sim.unit;
    const n = { plant: 0, meat: 0 };
    for (const b of sim.bits) {
      const i = n[b.kind];
      if (i >= 90) continue;
      n[b.kind]++;
      const beat = 1 + 0.08 * Math.sin(t * 2.4 + b.phase);
      q4.setFromAxisAngle(UP, b.phase + t * 0.25);
      m4.compose(p3.set(b.x, Math.sin(t + b.phase) * 0.05 * u, b.z), q4, s3.setScalar(b.size * beat * 1.25));
      this.food[b.kind].setMatrixAt(i, m4);
    }
    for (const k of ['plant', 'meat'] as const) { this.food[k].count = n[k]; this.food[k].instanceMatrix.needsUpdate = true; }
    const lay = (d: Discs, i: number, x: number, z: number, size: number, hex: number, phase: number, alpha: number) => {
      m4.compose(p3.set(x, d === this.glow ? -0.1 * size : 0, z), flat, s3.set(size, size, 1));
      d.mesh.setMatrixAt(i, m4);
      d.mesh.setColorAt(i, col.set(hex));
      d.setLook(i, phase, 0, 0, alpha);
    };
    sim.toxins.slice(0, 16).forEach((q, i) => lay(this.toxin, i, q.x, q.z, q.r * 2.5, 0xffffff, q.phase, 1));
    this.toxin.done(Math.min(16, sim.toxins.length));
    const dim = this.water[0]!.getHex();
    sim.murk.slice(0, 16).forEach((q, i) => lay(this.murk, i, q.x, q.z, q.r * 2.3, dim, q.phase, 0.72 - 0.3 * sim.cover));
    this.murk.done(Math.min(16, sim.murk.length));
    let g = 0;
    for (const q of sim.shards) lay(this.glow, g++, q.x, q.z, q.r * 9, 0xffc060, q.phase, 1);
    if (this.cradle.visible) lay(this.glow, g++, this.cradle.position.x, this.cradle.position.z, 5 * u, 0xff9a4a, 0, 1);
    this.glow.done(g);
    while (this.stones.length < sim.shards.length) { const s = shardStone(); this.stones.push(s); this.scene.add(s); }
    this.stones.forEach((s, i) => {
      const q = sim.shards[i];
      s.visible = !!q;
      if (!q) return;
      s.position.set(q.x, 0, q.z);
      s.rotation.set(t * 0.5, t * 0.8, 0);
      s.scale.setScalar(q.r * 0.85);
    });
  }

  private nearest(): { x: number; z: number } | null {
    const p = this.sim.player, can = this.sim.canEat;
    let best = 3 * this.sim.unit, out = null;
    for (const b of this.sim.bits) if (can[b.kind]) { const d = Math.hypot(b.x - p.x, b.z - p.z); if (d < best) { best = d; out = b; } }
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
    disposeTree(this.scene, new Set([getClay()]));
  }
}
const WHITE = new Color(0xffffff);

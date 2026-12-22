import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, Fog, Group, HemisphereLight,
  Mesh, MeshLambertMaterial, PerspectiveCamera, PointLight, Quaternion, Scene, ShaderMaterial, SphereGeometry, Vector3, type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HUNTER } from '../../config/hunter';
import { FOOD, OCEAN, PREDATOR } from '../../config/ocean';
import type { Mood } from '../../config/face';
import { clamp, damp, smooth } from '../../core/math';
import { Rng } from '../../core/rng';
import { FollowCamera } from '../../stages/ocean/camera';
import type { OceanEvent, OceanSim } from '../../stages/ocean/sim';
import { floorAt } from '../../stages/ocean/terrain';
import { Creature, getClay, nightUniform } from '../creature';
import { disposeTree } from '../renderer';
import { Chunks } from './chunks';
import { FoodView } from './food';
import { sea } from './materials';
import { Particles } from './particles';
import { Water } from './water';

const v = new Vector3(), q = new Quaternion();
const FOOD_COLOR = { berry: 0xffd84a, plankton: 0xfff0d0, fish: 0xffb08a, crystal: 0x9af6ff } as const;

/** Clay bowl with eggs, home of the line. */
function nest(): Group {
  const r = new Rng(8), balls: BufferGeometry[] = [], g = new Group();
  const ball = (x: number, y: number, z: number, s: [number, number, number], hex: number) => {
    const b = new SphereGeometry(1, 14, 10).scale(...s).rotateY(r.range(0, 3)).translate(x, y, z), c = new Color(hex), n = b.attributes.position!.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const k = 0.72 + 0.28 * smooth(-0.6, 0.7, b.attributes.normal!.getY(i));
      col.set([c.r * k, c.g * k, c.b * k], i * 3);
    }
    b.setAttribute('color', new BufferAttribute(col, 3));
    balls.push(b);
  };
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * Math.PI * 2, d = 3 + r.range(-0.15, 0.15);
    ball(Math.sin(a) * d, r.range(0.05, 0.3), Math.cos(a) * d, [0.75, r.range(0.5, 0.75), 0.68], r.pick([0xd98a6a, 0xe3a778, 0xc97a78]));
  }
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4, d = 0.5 + i * 0.2;
    ball(Math.sin(a) * d, 0.42, Math.cos(a) * d, [0.36, 0.48, 0.36], r.pick([0xfff0cf, 0xffe0b0, 0xf7e9ff]));
  }
  const bowl = new Mesh(mergeGeometries(balls), new MeshLambertMaterial({ vertexColors: true, emissive: 0x3a2a1c }));
  bowl.receiveShadow = true;
  const beam = new Mesh(new CylinderGeometry(2.6, 3.1, 30, 20, 1, true).translate(0, 15, 0), new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, uniforms: { uTime: sea.uTime },
    vertexShader: 'varying vec2 vU; varying float vD, vE; void main() { vU = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); vE = abs(dot(normalize(p.xyz), normalize(normalMatrix * normal))); vD = -p.z; gl_Position = projectionMatrix * p; }',
    fragmentShader: `uniform float uTime; varying vec2 vU; varying float vD, vE;
      void main() {
        float a = pow(1.0 - vU.y, 1.6) * (0.75 + 0.25 * sin(vU.x * 37.0 + uTime * 0.7)) * 0.26 * vE * vE * smoothstep(70.0, 25.0, vD) * smoothstep(1.0, 7.0, vD);
        gl_FragColor = vec4(vec3(1.0, 0.82, 0.5) * a, 1.0);
      }`,
  }));
  beam.renderOrder = 3;
  g.add(bowl, beam);
  g.position.set(OCEAN.nest.x, floorAt(OCEAN.nest.x, OCEAN.nest.z), OCEAN.nest.z);
  return g;
}

/** Soap-like shell around a newborn fish. */
function shell(): Mesh<SphereGeometry, ShaderMaterial> {
  const m = new Mesh(new SphereGeometry(1, 28, 20), new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime: sea.uTime },
    vertexShader: `uniform float uTime; varying vec3 vN, vV;
      void main() {
        vec3 p = position * (1.0 + 0.035 * sin(position.y * 5.0 + uTime * 6.0) + 0.03 * sin(position.x * 6.0 - uTime * 5.0));
        vec4 q = modelViewMatrix * vec4(p, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-q.xyz); gl_Position = projectionMatrix * q;
      }`,
    fragmentShader: `varying vec3 vN, vV;
      void main() {
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
        float s = smoothstep(0.93, 0.98, dot(normalize(vN), normalize(vec3(-0.45, 0.6, 0.65))));
        gl_FragColor = vec4(mix(vec3(0.75, 1.0, 0.9), vec3(1.0, 0.97, 0.85), f), 0.12 + 0.75 * f + s * 0.8);
        #include <colorspace_fragment>
      }`,
  }));
  m.renderOrder = 6;
  return m;
}

/** Draws the ocean: reads the simulation, never changes it. */
export class OceanView {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(54, 1, 0.12, 700);
  readonly follow = new FollowCamera();
  player!: Creature;
  readonly hunter: Creature;
  private readonly fog = new Fog(0, 5, 60);
  private readonly sun = new DirectionalLight(0xfff4dc, 2);
  private readonly hemi = new HemisphereLight(0xffffff, 0xffffff, 1);
  private readonly lamp = new PointLight(0xffffff, 0, 26, 1.4);
  private readonly chunks = new Chunks(this.scene);
  private readonly water = new Water(this.scene);
  private readonly food = new FoodView(this.scene);
  private readonly bits = new Particles(this.scene);
  private readonly shell = shell();
  private readonly home = nest();
  private length = 2;
  private hatch = 0;
  private happy = 0;
  private hurt = 0;
  private shake = 0;
  private bubble = 0;
  private bite = 0;
  private hunterBite = 0;

  constructor(private readonly renderer: WebGLRenderer, private readonly sim: OceanSim) {
    this.scene.fog = this.fog;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -7;
    cam.right = cam.top = 7;
    cam.near = 1;
    cam.far = 46;
    cam.updateProjectionMatrix();
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.radius = 4;
    this.hunter = new Creature(HUNTER, 'water', { lod: true, size: PREDATOR.size });
    this.scene.add(this.sun, this.sun.target, this.hemi, this.lamp, this.hunter.root, this.home, this.shell);
    this.dress();
    // The nearest cells are ready before the first frame, the rest come one per frame.
    this.chunks.update(sim.player.x, sim.player.z, 6);
  }

  /** Builds the body of the player again after a change of generation. */
  dress(): void {
    this.player?.dispose();
    this.player = new Creature(this.sim.lineage.genome, 'water');
    this.length = this.player.body.shape.length;
    this.scene.add(this.player.root);
    this.lamp.color.set(this.sim.lineage.genome.skin.glow).lerp(new Color(0xffffff), 0.45);
    this.follow.snap(this.sim.player);
  }

  /** The fish leaves an egg. */
  born(): void {
    this.hatch = 1.7;
    this.follow.snap(this.sim.player);
    // Seen from the side at first.
    this.follow.yaw += 1.1;
  }

  get hatching(): boolean { return this.hatch > 0; }

  resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.bits.resize(h * this.renderer.getPixelRatio(), this.camera.fov);
  }

  on(e: OceanEvent): void {
    const p = this.sim.player, c = this.player;
    switch (e.kind) {
      case 'eat':
        this.food.swallow(e.food, e);
        c.face.gulp();
        c.stretch.kick(e.food === 'plankton' ? -1 : -2.6);
        this.happy = FOOD[e.food].dna > 2 ? 1.6 : 0.9;
        this.bits.burst(e.food === 'crystal' ? 26 : 9, e, { kind: 0, color: FOOD_COLOR[e.food], spread: 0.15, speed: 2.4, size: 0.14, life: 0.7 });
        this.bits.burst(3, e, { kind: 1, color: 0xe8fffb, spread: 0.2, speed: 0.8, size: 0.13, life: 1.3 });
        break;
      case 'dash':
        c.stretch.kick(5.5);
        this.bits.burst(16, p, { kind: 1, color: 0xe8fffb, spread: 0.6, speed: 1.6, size: 0.17, life: 1.4 });
        break;
      case 'tired': c.stretch.kick(-1.5); break;
      case 'bite':
        this.bite = 0.2;
        c.stretch.kick(2.4);
        if (e.hit && this.sim.target?.kind === 'predator') this.hunter.stretch.kick(-3);
        break;
      case 'hurt':
        this.hurt = 0.7;
        this.shake = 1;
        c.stretch.kick(-6);
        c.face.startle();
        this.bits.burst(18, p, { kind: 1, color: 0xe8fffb, spread: 0.5, speed: 3, size: 0.2, life: 1.2 });
        this.bits.burst(8, p, { kind: 0, color: 0xff8a6a, spread: 0.3, speed: 3, size: 0.18, life: 0.6 });
        break;
      case 'noticed': c.face.startle(); this.hunter.face.startle(); this.hunter.stretch.kick(-1.6); break;
      case 'warn': this.hunter.stretch.kick(-3.2); c.face.startle(); break;
      case 'splash':
        this.bits.burst(Math.round(10 + 26 * e.power), { x: e.x, y: 0.1, z: e.z }, { kind: 0, color: 0xf2fffd, spread: 0.7, speed: 5 * e.power + 1.5, size: 0.2, life: 0.8, rise: -3 });
        this.bits.burst(14, { x: e.x, y: -0.6, z: e.z }, { kind: 1, color: 0xe8fffb, spread: 0.8, speed: 1.5, size: 0.2, life: 1 });
        c.stretch.kick(-3);
        break;
      default: break;
    }
  }

  update(dt: number): void {
    const { sim } = this, p = sim.player;
    this.actPlayer(dt);
    this.actHunter(dt);
    this.food.update(sim.food, sim.time, dt, sim.mouth());

    if (this.hatch > 0) {
      const before = this.hatch;
      this.hatch -= dt;
      if (before > 0 && this.hatch <= 0) {
        this.bits.burst(46, p, { kind: 1, color: 0xf4fffb, spread: 1.5, speed: 2.6, size: 0.3, life: 1.9 });
        this.player.stretch.kick(4);
        this.happy = 1.5;
      }
      this.shell.scale.setScalar(this.length * 0.72 * Math.min(1, (1.7 - this.hatch) * 5) * (1 + 0.12 * smooth(0.35, 0, this.hatch)));
      this.shell.position.set(p.x, p.y, p.z);
    }
    this.shell.visible = this.hatch > 0;

    this.follow.update(dt, p, this.length, Math.hypot(sim.input.move.x, sim.input.move.y) > 0.15);
    const { position: c, aim } = this.follow;
    this.shake = Math.max(0, this.shake - dt * 2.4);
    const s = this.shake ** 2 * 0.22, t = sim.time * 47;
    this.camera.position.set(c.x, c.y, c.z);
    this.camera.lookAt(aim.x + s * Math.sin(t), aim.y + s * Math.cos(t * 1.3), aim.z);
    this.camera.updateMatrixWorld();
    // A fish pressed against the lens would hide everything.
    this.player.root.visible = this.follow.distance > this.length * 0.42;

    this.bits.update(dt);
    this.chunks.update(p.x, p.z, 1, sea.uFogFar.value + 8);
    this.water.update(dt, this.camera.position);
    this.light(p);
  }

  render(): void { this.renderer.render(this.scene, this.camera); }

  private light(p: { x: number; y: number; z: number }): void {
    const { tint } = this.water;
    this.hemi.color.copy(tint.sky);
    this.hemi.groundColor.copy(tint.ground);
    this.hemi.intensity = tint.fill;
    this.sun.intensity = tint.sun;
    this.fog.color.copy(sea.uFog.value);
    this.fog.far = sea.uFogFar.value;
    this.fog.near = this.fog.far * 0.08;
    nightUniform.value = sea.uDark.value * 0.9;
    this.lamp.intensity = sea.uDark.value * 34;
    this.lamp.position.set(p.x + Math.sin(this.sim.player.heading) * 1.4, p.y + 1.5, p.z + Math.cos(this.sim.player.heading) * 1.4);
    sea.uFish.value.set(p.x, p.y, p.z);
    // Whole steps of a shadow pixel keep the edge from crawling.
    const step = 14 / 1024 * 4, x = Math.round(p.x / step) * step, y = Math.round(p.y / step) * step, z = Math.round(p.z / step) * step;
    this.sun.target.position.set(x, y, z);
    this.sun.position.set(x + 6, y + 20, z + 5);
  }

  /** Direction from a creature to a point, as the creature sees it. */
  private toward(c: Creature, to: { x: number; y: number; z: number }): Vector3 {
    return v.set(to.x - c.motion.x, to.y - c.motion.y, to.z - c.motion.z).normalize().applyQuaternion(q.copy(c.root.quaternion).invert());
  }

  private actPlayer(dt: number): void {
    const { sim } = this, p = sim.player, c = this.player, f = c.face, hunter = sim.predator;
    Object.assign(c.motion, { x: p.x, y: p.y, z: p.z, heading: p.heading, speed: Math.hypot(p.speed, p.vy * 0.8), turn: p.turn, tilt: p.tilt });
    c.pitch = p.pitch;
    c.roll = damp(c.roll, clamp(p.turn * 0.24, -0.55, 0.55), 6, dt);
    this.happy = Math.max(0, this.happy - dt);
    this.hurt = Math.max(0, this.hurt - dt);
    this.bite = Math.max(0, this.bite - dt);

    const m = sim.mouth(), food = sim.target?.kind === 'food' ? sim.target.food : null;
    const near = food ? Math.hypot(food.x - m.x, food.y - m.y, food.z - m.z) : 99;
    const danger = Math.hypot(hunter.x - p.x, hunter.y - p.y, hunter.z - p.z);
    const afraid = (sim.hunted || hunter.state === 'alert') && danger < 34;
    let mood: Mood = 'calm';
    if (this.hatch > 0.45) mood = 'hurt';
    else if (this.hurt > 0) mood = 'hurt';
    else if (afraid) mood = 'scared';
    else if (sim.dash > 0) mood = 'strain';
    else if (this.happy > 0) mood = 'happy';
    else if (sim.depth > sim.limit) mood = 'strain';
    else if (near < 4.5) mood = 'focus';
    f.mood = mood;
    f.look = afraid ? this.toward(c, hunter).clone() : near < 7 ? this.toward(c, food!).clone() : null;
    f.mouth = this.bite > 0.1 ? 1 : this.hurt > 0 ? 0.6 : afraid ? 0.35 : near < 2.6 ? 1.1 - near / 2.6 : this.happy > 0 ? 0.12 : 0;
    // Fast bodies are long, a braking one becomes round.
    c.stretch.target = sim.dash > 0 ? 0.24 : clamp((p.speed / sim.stats.speed) * 0.05, 0, 0.06);
    c.update(dt);

    // Breath.
    this.bubble -= dt * (1 + p.speed * 0.4);
    if (this.bubble < 0 && p.y < -0.5) {
      this.bubble = 1.8 + 2 * Math.abs(Math.sin(sim.time * 3.7));
      this.bits.burst(sim.depth > sim.limit ? 5 : 2, m, { kind: 1, color: 0xe8fffb, spread: 0.1, speed: 0.3, size: 0.12, life: 2.4 });
    }
    if (sim.dash > 0) this.bits.burst(1, { x: p.x - Math.sin(p.heading) * this.length * 0.5, y: p.y, z: p.z - Math.cos(p.heading) * this.length * 0.5 }, { kind: 1, color: 0xe8fffb, spread: 0.3, speed: 0.4, size: 0.17, life: 1.1 });
  }

  private actHunter(dt: number): void {
    const h = this.sim.predator, p = this.sim.player, c = this.hunter, f = c.face;
    const d = Math.hypot(h.x - this.camera.position.x, h.y - this.camera.position.y, h.z - this.camera.position.z);
    c.root.visible = d < sea.uFogFar.value + 10;
    Object.assign(c.motion, { x: h.x, y: h.y, z: h.z, heading: h.heading, speed: h.speed / PREDATOR.size * 1.4, turn: h.turn, tilt: h.tilt });
    if (!c.root.visible) return;
    c.setFar(d > 30);
    c.pitch = h.pitch;
    c.roll = damp(c.roll, clamp(h.turn * 0.25, -0.5, 0.5), 5, dt);
    const s = h.state;
    f.mood = s === 'roam' ? 'calm' : s === 'alert' ? 'focus' : s === 'flee' ? 'scared' : s === 'rest' ? 'strain' : 'angry';
    f.look = s === 'roam' || s === 'flee' ? null : this.toward(c, p).clone();
    if (s === 'strike') this.hunterBite += dt;
    else this.hunterBite = 0;
    // Opens wide, then the jaws snap shut.
    f.mouth = s === 'warn' ? 0.45 + 0.35 * Math.min(1, h.time * 3) : s === 'strike' ? (this.hunterBite < 0.34 ? 1.2 : 0) : s === 'chase' ? 0.3 : s === 'rest' ? 0.2 + 0.2 * Math.sin(h.time * 7) : 0;
    c.stretch.target = s === 'warn' ? -0.2 : s === 'strike' ? 0.3 : 0;
    c.update(dt);
  }

  dispose(): void {
    this.player.dispose();
    this.hunter.dispose();
    this.chunks.dispose();
    disposeTree(this.scene, new Set([getClay()]));
    this.sun.dispose();
    this.renderer.renderLists.dispose();
  }
}

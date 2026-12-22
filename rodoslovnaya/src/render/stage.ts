import {
  BackSide, BufferAttribute, BufferGeometry, Color, ConeGeometry, DirectionalLight, DodecahedronGeometry, Fog,
  Group, HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PerspectiveCamera, Points, PointsMaterial, Quaternion, Scene, SphereGeometry, Vector3, type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { damp, lerp, smooth } from '../core/math';
import { noise3, Rng } from '../core/rng';
import type { Form } from '../genome/types';
import { getClay, nightUniform } from './creature';
import { disposeTree } from './renderer';

interface Mood { top: number; low: number; fog: number; sky: number; ground: number; sun: number; sunPower: number; fill: number }
const MOODS: Record<Form, { day: Mood; night: Mood }> = {
  water: {
    day: { top: 0x8fdcd0, low: 0x1f6f80, fog: 0x3f9ba0, sky: 0xc4f3ea, ground: 0x2b6674, sun: 0xfff3d6, sunPower: 2.5, fill: 1.7 },
    night: { top: 0x12364a, low: 0x04121f, fog: 0x0a2434, sky: 0x3a6f8a, ground: 0x0a1a28, sun: 0x9fc6e8, sunPower: 0.4, fill: 0.55 },
  },
  land: {
    day: { top: 0x86c5c4, low: 0xf3dcae, fog: 0xe9cf9f, sky: 0xfff2d8, ground: 0xa8763f, sun: 0xffedc8, sunPower: 2.7, fill: 1.5 },
    night: { top: 0x141a38, low: 0x3a3252, fog: 0x2a2746, sky: 0x5a62a0, ground: 0x241c30, sun: 0xb9c4f5, sunPower: 0.5, fill: 0.6 },
  },
};
const POND: { day: Mood; night: Mood } = {
  day: { top: 0xf2b45e, low: 0x9c5a24, fog: 0xd98f42, sky: 0xffe6b8, ground: 0x8a4a22, sun: 0xfff3d6, sunPower: 2.4, fill: 1.8 },
  night: MOODS.water.night,
};
const FLOOR_Y = { water: -1.9, land: 0 } as const;
const REACH = 34;

/** Renderer, light and a small piece of planet Omma for the editor and test runs. */
export class Stage {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(38, 1, 0.1, 80);
  form: Form = 'water';
  private readonly sun = new DirectionalLight(0xffffff, 2);
  private readonly hemi = new HemisphereLight(0xffffff, 0xffffff, 1);
  private readonly fog = new Fog(0xffffff, 9, 32);
  private readonly dome: Mesh<SphereGeometry, MeshBasicMaterial>;
  private readonly sets: Record<Form, Group>;
  private readonly motes: Points;
  private night = 0;
  private nightGoal = 0;
  private time = 0;

  /** In the pond of the cell stage there is no floor, only warm water. */
  constructor(readonly renderer: WebGLRenderer, private readonly pond = false) {
    this.scene.fog = this.fog;

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -3.5;
    cam.right = cam.top = 3.5;
    cam.near = 1;
    cam.far = 20;
    cam.updateProjectionMatrix();
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target, this.hemi);

    const dome = new SphereGeometry(60, 24, 16);
    dome.setAttribute('color', new BufferAttribute(new Float32Array(dome.attributes.position!.count * 3), 3));
    this.dome = new Mesh(dome, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false }));
    this.dome.renderOrder = -2;
    this.scene.add(this.dome);

    this.sets = { water: this.buildWater(), land: this.buildLand() };
    this.scene.add(this.sets.water, this.sets.land);
    this.motes = this.buildMotes();
    this.sets.water.add(this.motes);
    this.applyMood();
    this.setForm('water');
  }

  setForm(form: Form): void {
    this.form = form;
    this.sets.water.visible = form === 'water';
    this.sets.land.visible = form === 'land';
    this.applyMood();
  }

  setNight(on: boolean): void {
    this.nightGoal = on ? 1 : 0;
  }

  /** `lift` and `aside` move the picture up and to the right by this many pixels, away from the panels. */
  resize(width: number, height: number, lift = 0, aside = 0): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.setViewOffset(width, height, -aside, lift, width, height);
    this.camera.updateProjectionMatrix();
  }

  /** `focus` keeps light, shadow and scenery around the creature. */
  render(dt: number, focus: { x: number; y: number; z: number }): void {
    this.time += dt;
    if (Math.abs(this.night - this.nightGoal) > 0.002) {
      this.night = damp(this.night, this.nightGoal, 5, dt);
      this.applyMood();
    }
    this.sun.target.position.set(focus.x, focus.y, focus.z);
    this.sun.position.set(focus.x + 3.4, focus.y + 8, focus.z + 3.2);
    this.dome.position.copy(this.camera.position);
    this.motes.position.set(Math.round(focus.x / 6) * 6, 0.25 * Math.sin(this.time * 0.3), Math.round(focus.z / 6) * 6);
    this.motes.rotation.y = this.time * 0.01;
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    disposeTree(this.scene, new Set([getClay()]));
    this.sun.dispose();
  }

  private applyMood(): void {
    const { day, night } = this.pond && this.form === 'water' ? POND : MOODS[this.form], k = this.night;
    const c = (a: number, b: number) => new Color(a).lerp(new Color(b), k);
    nightUniform.value = k;
    this.fog.color.copy(c(day.fog, night.fog));
    this.hemi.color.copy(c(day.sky, night.sky));
    this.hemi.groundColor.copy(c(day.ground, night.ground));
    this.hemi.intensity = lerp(day.fill, night.fill, k);
    this.sun.color.copy(c(day.sun, night.sun));
    this.sun.intensity = lerp(day.sunPower, night.sunPower, k);
    const top = c(day.top, night.top), low = c(day.low, night.low), mid = this.fog.color;
    const pos = this.dome.geometry.attributes.position!, col = this.dome.geometry.attributes.color!;
    const t = new Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 60;
      if (this.form === 'land') t.copy(mid).lerp(top, smooth(0.02, 0.55, y));
      else t.copy(mid).lerp(y > 0 ? top : low, smooth(0, 0.8, Math.abs(y)));
      col.setXYZ(i, t.r, t.g, t.b);
    }
    col.needsUpdate = true;
  }

  private floor(a: number, b: number, y: number, bumps: number): Mesh {
    // Rings give the flat disc enough vertices for painted soil.
    const rings = 34, spokes = 64;
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const ca = new Color(a), cb = new Color(b), t = new Color();
    for (let i = 0; i <= rings; i++) for (let j = 0; j < spokes; j++) {
      const r = REACH * (i / rings) ** 1.5, q = (j / spokes) * Math.PI * 2;
      const x = Math.cos(q) * r, z = Math.sin(q) * r;
      const n = noise3(x * 0.5, 0, z * 0.5, 3) * 0.6 + noise3(x * 1.7, 0, z * 1.7, 4) * 0.4;
      pos.push(x, y + bumps * n * smooth(3, 9, r), z);
      t.copy(ca).lerp(cb, 0.5 + 0.5 * n);
      col.push(t.r, t.g, t.b);
      if (i < rings) {
        const k = (j + 1) % spokes, p = i * spokes;
        idx.push(p + j, p + k, p + spokes + j, p + k, p + spokes + k, p + spokes + j);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new Mesh(g, new MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    m.receiveShadow = true;
    return m;
  }

  private scatter(
    geo: BufferGeometry, color: number, count: number, seed: number, y: number,
    place: (r: Rng) => { s: [number, number, number]; tilt: number }, clear = 2.6,
  ): InstancedMesh {
    const r = new Rng(seed);
    const mesh = new InstancedMesh(geo, new MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: false }), count);
    const m = new Matrix4(), q = new Quaternion(), axis = new Vector3(), c = new Color();
    for (let i = 0; i < count; i++) {
      const a = r.range(0, Math.PI * 2), d = clear + (REACH * 0.75 - clear) * Math.sqrt(r.next());
      const { s, tilt } = place(r);
      axis.set(Math.cos(a * 3), 0, Math.sin(a * 5)).normalize();
      q.setFromAxisAngle(axis, r.range(-tilt, tilt));
      m.compose(new Vector3(Math.cos(a) * d, y, Math.sin(a) * d), q, new Vector3(...s));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.set(color).offsetHSL(r.range(-0.02, 0.02), r.range(-0.06, 0.06), r.range(-0.07, 0.07)));
    }
    return mesh;
  }

  private buildLand(): Group {
    const g = new Group();
    // A tuft of clay blades.
    const blades = Array.from({ length: 5 }, (_, i) => {
      const b = new ConeGeometry(0.045, 0.42 + 0.12 * ((i * 7) % 3), 5, 2);
      b.translate(0, 0.2, 0);
      b.rotateZ(0.3 * Math.sin(i * 2.4)).rotateX(0.3 * Math.cos(i * 2.4));
      return b.translate(0.07 * Math.sin(i * 2.4), 0, -0.07 * Math.cos(i * 2.4));
    });
    const blade = mergeGeometries(blades);
    g.add(
      this.floor(0xc98f4d, 0xe0b06a, 0, 0),
      this.scatter(blade, 0x3fb0a4, 420, 12, 0, (r) => ({ s: [r.range(0.7, 1.5), r.range(0.5, 1.5), r.range(0.7, 1.5)], tilt: 0.45 }), 2),
      this.scatter(new DodecahedronGeometry(0.2, 1), 0xb98a5c, 70, 13, 0, (r) => { const k = r.range(0.3, 1.6); return { s: [k * 1.3, k * 0.7, k], tilt: 0.4 }; }),
    );
    // The two moons of Omma.
    for (const [x, y, z, r, c] of [[-26, 21, -38, 3.4, 0xfff1d2], [-15, 27, -40, 1.5, 0xf3c9a4]] as const) {
      const moon = new Mesh(new SphereGeometry(r, 20, 14), new MeshBasicMaterial({ color: c, fog: false }));
      moon.position.set(x, y, z);
      g.add(moon);
    }
    return g;
  }

  private buildWater(): Group {
    const g = new Group();
    if (this.pond) return g;
    const weed = new ConeGeometry(0.09, 1.6, 5, 4);
    weed.translate(0, 0.75, 0);
    const p = weed.attributes.position!;
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + 0.13 * Math.sin(p.getY(i) * 3.1));
    weed.computeVertexNormals();
    g.add(
      this.floor(0x2f7f86, 0x74b3a0, FLOOR_Y.water, 0.5),
      this.scatter(weed, 0x2c8f78, 260, 21, FLOOR_Y.water - 0.1, (r) => { const k = r.range(0.5, 1.7); return { s: [k, k * r.range(0.8, 1.6), k], tilt: 0.25 }; }, 3.6),
      this.scatter(new SphereGeometry(0.4, 9, 7), 0xd98a6a, 60, 22, FLOOR_Y.water, (r) => { const k = r.range(0.4, 1.7); return { s: [k, k * r.range(0.6, 1.2), k], tilt: 0.3 }; }, 3),
    );
    return g;
  }

  private buildMotes(): Points {
    const r = new Rng(5), n = 260, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) pos.set([r.range(-11, 11), r.range(-1.7, 4), r.range(-11, 11)], i * 3);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    return new Points(g, new PointsMaterial({ color: 0xeafff4, size: 0.035, transparent: true, opacity: 0.6, depthWrite: false }));
  }
}

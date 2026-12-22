import { AmbientLight, Color, DirectionalLight, Mesh, PerspectiveCamera, Scene, Vector2, type WebGLRenderer } from 'three';
import { sculpt } from '../body/sculpt';
import { PART_LIST, type PartKind } from '../config/parts';
import type { Genome } from '../genome/types';
import { defaultGenome, makePart } from '../genome/genome';
import { Creature, getClay, toGeometry } from './creature';

const FULL: ReadonlySet<PartKind> = new Set(['lightPattern', 'healingSlime', 'chameleon', 'strongTail']);
/** Side from which a part looks best. */
const VIEW: Partial<Record<PartKind, [number, number, number]>> = {
  simpleMouth: [0.35, 0.05, 1], predatorJaw: [0.45, 0.15, 1], herbivoreMouth: [0.35, 0.05, 1],
  bigEyes: [0.9, 0.2, 0.9], ramHead: [0.5, 0.8, 0.8], tailFin: [1, 0.1, -0.25], flagellum: [1, 0.3, -0.2],
  strongTail: [1, 0.4, -0.7], whiskers: [0.3, 0.2, 1], fins: [0.5, 0.9, 0.3], gills: [1, 0.05, 0.1],
};

/** Picture of a whole creature for cards. */
export function drawPortrait(renderer: WebGLRenderer, genome: Genome, background: number, width = 300, height = 170): HTMLCanvasElement {
  const scene = new Scene();
  scene.background = new Color(background);
  const sun = new DirectionalLight(0xfff4e0, 2.7);
  sun.position.set(2, 5, 3);
  scene.add(new AmbientLight(0xffffff, 1.35), sun);
  const cam = new PerspectiveCamera(26, width / height, 0.05, 60);
  const old = renderer.getSize(new Vector2()), ratio = renderer.getPixelRatio(), c = new Creature(genome, 'water');
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  c.motion.heading = 0.95;
  c.face.mood = 'happy';
  for (let i = 0; i < 40; i++) c.update(1 / 30);
  scene.add(c.root);
  const d = (c.body.shape.length * 1.15 + 0.75) / Math.tan((26 * Math.PI) / 360) / Math.min(2, width / height) * 0.78;
  cam.position.set(0, d * 0.36, d);
  cam.lookAt(0, 0.02, 0);
  renderer.render(scene, cam);
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  out.getContext('2d')!.drawImage(renderer.domElement, 0, 0, width, height);
  c.dispose();
  renderer.setPixelRatio(ratio);
  renderer.setSize(old.x, old.y, false);
  return out;
}

/** Draws an icon of every part with the game renderer. Must run before the first normal frame. */
export function drawThumbs(renderer: WebGLRenderer, background: number, width = 176, size = 100): Map<PartKind, HTMLCanvasElement> {
  const scene = new Scene();
  scene.background = new Color(background);
  const sun = new DirectionalLight(0xfff4e0, 2.6);
  scene.add(new AmbientLight(0xffffff, 1.3), sun, sun.target);
  const cam = new PerspectiveCamera(28, width / size, 0.05, 40);
  const old = renderer.getSize(new Vector2()), ratio = renderer.getPixelRatio();
  renderer.setPixelRatio(1);
  renderer.setSize(width, size, false);
  const out = new Map<PartKind, HTMLCanvasElement>();
  for (const { kind } of PART_LIST) {
    const g = defaultGenome();
    g.skin.pattern = 'plain';
    g.parts = [];
    const part = makePart(g, kind);
    g.parts.push(part);
    const full = FULL.has(kind);
    const geo = toGeometry(sculpt(g, { form: 'water', detail: 'near', ...(full ? {} : { only: part.uid }) }));
    const mesh = new Mesh(geo, getClay());
    scene.add(mesh);
    geo.computeBoundingSphere();
    const s = geo.boundingSphere!;
    const v = VIEW[kind] ?? [0.9, 0.45, 0.7];
    const l = Math.hypot(...v), d = s.radius * (full ? 3 : 3.8);
    cam.position.set(s.center.x + (v[0] / l) * d, s.center.y + (v[1] / l) * d, s.center.z + (v[2] / l) * d);
    cam.lookAt(s.center);
    sun.position.copy(cam.position).add({ x: 1, y: 3, z: 0 });
    sun.target.position.copy(s.center);
    renderer.render(scene, cam);
    const c = document.createElement('canvas');
    c.width = width;
    c.height = size;
    c.getContext('2d')!.drawImage(renderer.domElement, 0, 0, width, size);
    out.set(kind, c);
    scene.remove(mesh);
    geo.dispose();
  }
  renderer.setPixelRatio(ratio);
  renderer.setSize(old.x, old.y, false);
  return out;
}

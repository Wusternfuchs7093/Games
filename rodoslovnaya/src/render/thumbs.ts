import { AmbientLight, Color, DirectionalLight, Mesh, PerspectiveCamera, Scene, Vector2, type BufferGeometry, type WebGLRenderer } from 'three';
import { sculpt } from '../body/sculpt';
import { PART_LIST, type PartKind } from '../config/parts';
import { CLAY } from '../config/skin';
import type { Genome } from '../genome/types';
import { defaultGenome, isPaired, makePart } from '../genome/genome';
import { Creature, getClay, toGeometry } from './creature';

const FULL: ReadonlySet<PartKind> = new Set(['lightPattern', 'healingSlime', 'chameleon', 'strongTail']);
/** Side from which a part looks best. */
const VIEW: Partial<Record<PartKind, [number, number, number]>> = {
  simpleMouth: [0.35, 0.05, 1], predatorJaw: [0.45, 0.15, 1], herbivoreMouth: [0.35, 0.05, 1],
  bigEyes: [0.9, 0.2, 0.9], ramHead: [0.5, 0.8, 0.8], tailFin: [1, 0.1, -0.25], flagellum: [1, 0.3, -0.2],
  strongTail: [1, 0.4, -0.7], whiskers: [0.3, 0.2, 1], fins: [0.5, 0.9, 0.3], gills: [1, 0.05, 0.1],
  jet: [1, 0.35, -0.5], electro: [1, 0.5, 0.35], poison: [1, 0.6, 0.3], sucker: [0.6, 0.3, 1], spikes: [1, 0.9, 0.25],
};

/** One part alone (or a small body that wears it), centred, with radius 1. */
export function partModel(kind: PartKind): BufferGeometry {
  const geo = portrayed(kind);
  geo.computeBoundingSphere();
  const { center, radius } = geo.boundingSphere!;
  return geo.translate(-center.x, -center.y, -center.z).scale(1 / radius, 1 / radius, 1 / radius);
}

/** Only the left one of two mirrored copies. */
function single(geo: BufferGeometry): BufferGeometry {
  const at = geo.attributes.position!, old = geo.index!, out: number[] = [];
  for (let i = 0; i < old.count; i += 3) {
    const t = [old.getX(i), old.getX(i + 1), old.getX(i + 2)];
    if (t.reduce((s, k) => s + at.getX(k), 0) > 0) out.push(...t);
  }
  const g = geo.clone().setIndex(out).toNonIndexed();
  geo.dispose();
  return g;
}

/** Picture or model of one part: a body wears it, but usually only the part is built. */
function portrayed(kind: PartKind): BufferGeometry {
  const { g, uid } = wearing(kind), full = FULL.has(kind), geo = toGeometry(sculpt(g, { form: 'water', detail: 'near', ...(full ? {} : { only: uid }) }));
  return !full && isPaired(g.parts[0]!) ? single(geo) : geo;
}

function wearing(kind: PartKind): { g: Genome; uid: number } {
  const g = defaultGenome(), part = makePart(g, kind);
  Object.assign(g.skin, { pattern: 'plain', base: CLAY[0], accent: CLAY[5] });
  g.parts = [part];
  return { g, uid: part.uid };
}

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
export function drawThumbs(renderer: WebGLRenderer, background: number, width = 136, size = 136): Map<PartKind, HTMLCanvasElement> {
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
    const full = FULL.has(kind), geo = portrayed(kind);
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

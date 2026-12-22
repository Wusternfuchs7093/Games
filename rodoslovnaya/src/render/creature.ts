import {
  Bone, BufferAttribute, BufferGeometry, Group, Matrix4, MeshStandardMaterial, Skeleton, Quaternion, SkinnedMesh, Sphere, Vector3,
} from 'three';
import { follow, makeRig, type Motion, type Rig } from '../body/motion';
import { Face } from '../body/face';
import { ACTING } from '../config/face';
import { Spring } from '../core/spring';
import { BONES, sculpt, type BodyData } from '../body/sculpt';
import type { Form, Genome } from '../genome/types';

/** Shared by all creatures: how strongly skin patterns shine, 0 in daylight and 1 at night. */
export const nightUniform = { value: 0 };

let clayMaterial: MeshStandardMaterial | null = null;

/** Matte clay with fine finger marks. One material serves every creature. */
export function getClay(): MeshStandardMaterial { return clayMaterial ??= makeClay(); }

function makeClay(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.58, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.uniforms['uNight'] = nightUniform;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aGlow;\nvarying vec3 vGlow;\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;\nvRest = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight;
        varying vec3 vGlow;
        varying vec3 vRest;
        float clayHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float clayNoise(vec3 x) {
          vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(clayHash(i), clayHash(i + vec3(1,0,0)), f.x), mix(clayHash(i + vec3(0,1,0)), clayHash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(clayHash(i + vec3(0,0,1)), clayHash(i + vec3(1,0,1)), f.x), mix(clayHash(i + vec3(0,1,1)), clayHash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          float near = 1.0 - smoothstep(6.0, 14.0, length(vViewPosition));
          if (near > 0.0) {
            float h = clayNoise(vRest * 7.0) * 0.009 + clayNoise(vRest * vec3(21.0, 18.0, 16.0)) * 0.0015;
            vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
            vec3 r1 = cross(dy, normal), r2 = cross(normal, dx);
            float det = dot(dx, r1);
            vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
            normal = normalize(abs(det) * normal - near * g);
          }
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vGlow * (0.12 + 0.95 * uNight);\n{ float rim = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 3.0); totalEmissiveRadiance += (diffuseColor.rgb * 0.55 + 0.08) * rim * (1.0 - 0.6 * uNight); }');
  };
  return m;
}

export function toGeometry(b: BodyData): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(b.position, 3));
  g.setAttribute('color', new BufferAttribute(b.color, 3));
  g.setAttribute('aGlow', new BufferAttribute(b.glow, 3));
  g.setAttribute('skinIndex', new BufferAttribute(b.skinIndex, 4));
  g.setAttribute('skinWeight', new BufferAttribute(b.skinWeight, 4));
  g.setIndex(new BufferAttribute(b.index, 1));
  g.computeVertexNormals();
  return g;
}

/** Built body that several creatures of one kind share. */
export interface Breed { body: BodyData; geometry: BufferGeometry }
export function makeBreed(genome: Genome, form: Form): Breed {
  const body = sculpt(genome, { form, detail: 'near' });
  return { body, geometry: toGeometry(body) };
}

/** A living creature on the scene: near and far meshes on one skeleton, one draw call at a time. */
export class Creature {
  readonly root = new Group();
  readonly body: BodyData;
  readonly rig: Rig;
  readonly face: Face;
  /** Positive is long and thin, negative is short and fat. */
  readonly stretch = new Spring(0, ACTING.stretchSpring[0], ACTING.stretchSpring[1]);
  readonly motion: Motion = { x: 0, y: 0, z: 0, heading: 0, speed: 0, turn: 0 };
  private readonly bones: Bone[] = [];
  private readonly skeleton: Skeleton;
  private readonly near: SkinnedMesh;
  private readonly far: SkinnedMesh | null;
  private veil: MeshStandardMaterial | null = null;
  /** Rotation of the whole body, for diving. */
  pitch = 0;
  roll = 0;
  /** Scale of the whole body. */
  size: number;

  constructor(genome: Genome, form: Form, private readonly options: { lod?: boolean; ground?: (x: number, z: number) => number; size?: number; breed?: Breed } = {}) {
    this.size = options.size ?? 1;
    this.body = options.breed?.body ?? sculpt(genome, { form, detail: 'near' });
    this.rig = makeRig(this.body, options.ground);
    this.face = new Face(this.body, genome.seed);
    const inverses: Matrix4[] = [];
    for (let i = 0; i < BONES.count; i++) {
      const b = new Bone(), r = this.body.rest[i]!;
      b.position.set(r[0], r[1], r[2]);
      this.bones.push(b);
      this.root.add(b);
      inverses.push(new Matrix4().makeTranslation(-r[0], -r[1], -r[2]));
    }
    this.skeleton = new Skeleton(this.bones, inverses);
    this.near = this.mesh(this.body, options.breed?.geometry);
    this.far = options.lod ? this.mesh(sculpt(genome, { form, detail: 'far' })) : null;
    if (this.far) this.far.visible = false;
  }

  private mesh(b: BodyData, ready?: BufferGeometry): SkinnedMesh {
    const m = new SkinnedMesh(ready ?? toGeometry(b), getClay());
    m.bind(this.skeleton, new Matrix4());
    m.castShadow = true;
    m.receiveShadow = true;
    // Bones move the body around, so a generous fixed sphere is used for culling.
    m.boundingSphere = new Sphere(new Vector3(0, 0.5, 0), b.shape.length + 1.5);
    this.root.add(m);
    return m;
  }

  /** 1 is solid, 0 is invisible. A fading body gets a material of its own. */
  fade(alpha: number): void {
    if (alpha > 0.97 && !this.veil) return;
    if (!this.veil) {
      this.veil = makeClay();
      this.veil.transparent = true;
      this.near.material = this.veil;
    }
    this.veil.opacity = alpha;
    this.near.castShadow = alpha > 0.5;
    this.near.visible = alpha > 0.02;
  }

  setFar(far: boolean): void {
    if (!this.far) return;
    this.far.visible = far;
    this.near.visible = !far;
  }

  update(dt: number): void {
    this.rig.update(dt, this.motion);
    this.face.update(dt, this.rig.pose);
    const { pos, rot, scale } = this.rig.pose;
    for (let i = 0; i < this.bones.length; i++) {
      this.bones[i]!.position.copy(pos[i]!);
      this.bones[i]!.quaternion.copy(rot[i]!);
      this.bones[i]!.scale.copy(scale[i]!);
    }
    const m = this.motion;
    this.root.position.set(m.x, m.y, m.z);
    this.root.rotation.set(-this.pitch, m.heading, this.roll, 'YXZ');
    const s = Math.max(-0.35, Math.min(0.45, this.stretch.update(dt))), k = this.size;
    this.root.scale.set(k * (1 - s * 0.55), k * (1 - s * 0.55), k * (1 + s));
  }

  /** World position of a point of the unposed body that sits at `t` along the spine. */
  toWorld(p: readonly number[], t: number, out: Vector3): Vector3 {
    follow(this.body, this.rig.pose, t, p, out, tmp);
    return out.applyMatrix4(this.root.matrixWorld);
  }

  dispose(): void {
    if (!this.options.breed) this.near.geometry.dispose();
    this.far?.geometry.dispose();
    this.skeleton.dispose();
    this.veil?.dispose();
    this.root.removeFromParent();
  }
}

const tmp = new Quaternion();

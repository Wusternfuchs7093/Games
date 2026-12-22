import { PCFShadowMap, SRGBColorSpace, WebGLRenderer, type Material, type Mesh, type Object3D } from 'three';

/** One renderer serves every screen of the game. */
export function createRenderer(): WebGLRenderer {
  const r = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  r.outputColorSpace = SRGBColorSpace;
  r.shadowMap.enabled = true;
  r.shadowMap.type = PCFShadowMap;
  return r;
}

/** Frees the memory of everything below an object. `keep` lists shared materials. */
export function disposeTree(root: Object3D, keep: ReadonlySet<Material> = new Set()): void {
  root.traverse((o) => {
    const m = o as Partial<Mesh>;
    m.geometry?.dispose();
    for (const q of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) if (!keep.has(q)) q.dispose();
  });
}

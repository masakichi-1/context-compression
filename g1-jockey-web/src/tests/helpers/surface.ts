/** Ray queries against a posed (skinned) mesh, for contact tests. */
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial, Raycaster, Vector3, type SkinnedMesh } from 'three';

/** A static mesh with the skinned mesh's current world-space vertex positions. */
export function bakePosed(m: SkinnedMesh): Mesh {
  m.updateMatrixWorld(true);
  m.skeleton.update();
  const src = m.geometry;
  const n = src.attributes.position!.count;
  const pos = new Float32Array(n * 3);
  const v = new Vector3();
  for (let i = 0; i < n; i++) {
    m.getVertexPosition(i, v);
    v.applyMatrix4(m.matrixWorld);
    pos.set([v.x, v.y, v.z], i * 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(src.index);
  g.computeBoundingSphere();
  return new Mesh(g, new MeshBasicMaterial({ side: DoubleSide }));
}

const rc = new Raycaster();
/** Distance along `dir` from `from` to the first surface hit, or Infinity. */
export function rayHit(mesh: Mesh, from: Vector3, dir: Vector3): number {
  rc.set(from, dir.clone().normalize());
  const h = rc.intersectObject(mesh, false)[0];
  return h ? h.distance : Infinity;
}

/** Half width (|z|) of the surface at (x, y), shooting from +z; 0 if no hit. */
export function halfWidth(mesh: Mesh, x: number, y: number, z0 = 2): number {
  const d = rayHit(mesh, new Vector3(x, y, z0), new Vector3(0, 0, -1));
  return Number.isFinite(d) ? z0 - d : 0;
}

/** Top (y) of the surface at (x, z), shooting down; -Infinity if no hit. */
export function topAt(mesh: Mesh, x: number, z: number, y0 = 4): number {
  const d = rayHit(mesh, new Vector3(x, y0, z), new Vector3(0, -1, 0));
  return Number.isFinite(d) ? y0 - d : -Infinity;
}

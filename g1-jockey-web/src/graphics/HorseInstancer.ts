import { Color, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, type BufferGeometry, type Material, type Object3D, type Scene } from 'three';
import type { HorseRig } from './HorseRenderer';

interface Slot {
  mesh: Mesh;
  batch: InstancedMesh;
  index: number;
}

const ZERO = new Matrix4().makeScale(0, 0, 0);

/**
 * Draws every rig's parts as instances (spec §9-5 インスタンシング): one draw
 * call per part geometry for the whole field instead of one per part per
 * horse. The rig hierarchies stay as they are for the animation maths and are
 * never drawn directly; each frame their world matrices are copied into the
 * instance buffers. Per-horse colours (coat, saddle cloth, silks) become
 * per-instance colours.
 */
export class HorseInstancer {
  readonly batches: InstancedMesh[] = [];
  private readonly slots: Slot[][];

  constructor(rigs: readonly HorseRig[], scene: Scene, shadows: boolean) {
    const byGeometry = new Map<BufferGeometry, { count: number; roughness: number }>(); // empty when production horses are used
    const meshesPerRig = rigs.map((rig) => {
      const list: Mesh[] = [];
      rig.root.traverse((o: Object3D) => {
        const m = o as Mesh;
        if (m.isMesh) list.push(m);
      });
      for (const m of list) {
        const e = byGeometry.get(m.geometry) ?? { count: 0, roughness: (m.material as MeshStandardMaterial).roughness ?? 0.6 };
        e.count++;
        byGeometry.set(m.geometry, e);
      }
      return list;
    });
    const batchOf = new Map<BufferGeometry, { batch: InstancedMesh; next: number }>();
    for (const [geo, { count, roughness }] of byGeometry) {
      const mat = new MeshStandardMaterial({ color: 0xffffff, roughness });
      const batch = new InstancedMesh(geo, mat, count);
      batch.castShadow = shadows;
      batch.receiveShadow = false;
      batch.frustumCulled = false; // instances move all over the course
      batch.name = 'horseParts';
      scene.add(batch);
      this.batches.push(batch);
      batchOf.set(geo, { batch, next: 0 });
    }
    const color = new Color();
    this.slots = meshesPerRig.map((list) =>
      list.map((mesh) => {
        const b = batchOf.get(mesh.geometry)!;
        const index = b.next++;
        color.copy((mesh.material as MeshStandardMaterial).color);
        b.batch.setColorAt(index, color);
        return { mesh, batch: b.batch, index };
      }),
    );
    for (const b of this.batches) if (b.instanceColor) b.instanceColor.needsUpdate = true;
  }

  /** Copy every rig's current pose into the instance buffers. */
  sync(rigs: readonly HorseRig[]): void {
    rigs.forEach((rig, r) => {
      rig.root.updateMatrixWorld(true);
      for (const s of this.slots[r]!) {
        s.batch.setMatrixAt(s.index, isShown(s.mesh, rig.root) ? s.mesh.matrixWorld : ZERO);
      }
    });
    for (const b of this.batches) b.instanceMatrix.needsUpdate = true;
  }

  get drawCalls(): number {
    return this.batches.length;
  }

  dispose(): void {
    for (const b of this.batches) {
      (b.material as Material).dispose();
      b.removeFromParent();
    }
  }
}

/** A part is shown if it and all its ancestors up to the rig root are visible (LOD hides detail groups). */
function isShown(o: Object3D, root: Object3D): boolean {
  for (let p: Object3D | null = o; p && p !== root; p = p.parent) if (!p.visible) return false;
  return root.visible;
}

import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Scene,
  Vector3,
} from 'three';
import type { GraphicsConfig } from '../config/GraphicsConfig';
import type { RaceCourse } from '../racing/RaceCourse';

/** Builds the static course scene from course data (spec §10): track, rails, poles, finish post, ground. */
export class SceneManager {
  readonly scene = new Scene();
  readonly course: Group;
  /** Number of track vertices (for tests / perf budget). */
  trackVertexCount = 0;

  constructor(readonly raceCourse: RaceCourse, private readonly cfg: GraphicsConfig) {
    this.course = new Group();
    this.course.name = 'course';
    this.scene.add(this.course);
    this.buildTrack();
    this.buildRails();
    this.buildPoles();
    this.buildGround();
  }

  private loopPoint(s: number, lane: number) {
    const L = this.raceCourse.geometry.length;
    const p = this.raceCourse.geometry.pose(s, lane, this.raceCourse.elevationAt(((s % L) + L) % L));
    return p;
  }

  private buildTrack(): void {
    const g = this.raceCourse.geometry;
    const step = this.cfg.courseStep;
    const n = Math.ceil(g.length / step);
    const pos = new Float32Array((n + 1) * 2 * 3);
    const idx: number[] = [];
    for (let k = 0; k <= n; k++) {
      const s = Math.min(g.length, k * step);
      const a = this.loopPoint(s, -0.5).position;
      const b = this.loopPoint(s, this.raceCourse.width + 0.5).position;
      pos.set([a.x, a.y + 0.01, a.z, b.x, b.y + 0.01, b.z], k * 6);
      if (k < n) {
        const i = k * 2;
        idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    // Make sure normals point up regardless of course direction.
    const nrm = geo.getAttribute('normal');
    let flip = 0;
    for (let i = 0; i < nrm.count; i++) flip += nrm.getY(i);
    if (flip < 0) {
      idx.reverse();
      geo.setIndex(idx);
      geo.computeVertexNormals();
    }
    this.trackVertexCount = pos.length / 3;
    const color = this.raceCourse.surface === 'turf' ? 0x4f8f3a : 0x9a7b55;
    const mesh = new Mesh(geo, new MeshStandardMaterial({ color, roughness: 0.95 }));
    mesh.receiveShadow = true;
    mesh.name = 'track';
    this.course.add(mesh);
  }

  private buildRails(): void {
    const g = this.raceCourse.geometry;
    const spacing = 4;
    const n = Math.ceil(g.length / spacing);
    const postGeo = new CylinderGeometry(0.05, 0.05, 1.0, 6);
    const railGeo = new BoxGeometry(1, 0.08, 0.08);
    const white = new MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.6 });
    const posts = new InstancedMesh(postGeo, white, n * 2);
    const rails = new InstancedMesh(railGeo, white, n * 2);
    posts.name = 'railPosts';
    rails.name = 'rails';
    const m = new Matrix4();
    const q = new Quaternion();
    const up = new Vector3(0, 1, 0);
    let k = 0;
    for (const lane of [-0.4, this.raceCourse.width + 0.4]) {
      for (let i = 0; i < n; i++) {
        const a = this.loopPoint(i * spacing, lane);
        const b = this.loopPoint((i + 1) * spacing, lane);
        posts.setMatrixAt(k, m.compose(new Vector3(a.position.x, a.position.y + 0.5, a.position.z), q.identity(), new Vector3(1, 1, 1)));
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const len = Math.hypot(dx, dz);
        q.setFromAxisAngle(up, Math.atan2(-dz, dx));
        rails.setMatrixAt(k, m.compose(new Vector3((a.position.x + b.position.x) / 2, (a.position.y + b.position.y) / 2 + 1.0, (a.position.z + b.position.z) / 2), q, new Vector3(len, 1, 1)));
        k++;
      }
    }
    posts.instanceMatrix.needsUpdate = true;
    rails.instanceMatrix.needsUpdate = true;
    this.course.add(posts, rails);
  }

  private buildPoles(): void {
    const rc = this.raceCourse;
    // ハロン棒 every 200 m back from the finish, on the inner rail.
    const count = Math.floor(rc.distance / 200);
    const poleGeo = new CylinderGeometry(0.08, 0.08, 2.4, 8);
    const poles = new InstancedMesh(poleGeo, new MeshStandardMaterial({ color: 0xd9452b }), Math.max(1, count));
    poles.name = 'furlongPoles';
    const m = new Matrix4();
    for (let i = 0; i < count; i++) {
      const p = rc.worldPose(rc.distance - (i + 1) * 200, -0.9).position;
      poles.setMatrixAt(i, m.makeTranslation(p.x, p.y + 1.2, p.z));
    }
    poles.instanceMatrix.needsUpdate = true;
    this.course.add(poles);
    // Finish post: tall pole + board on the inner rail.
    const f = rc.worldPose(rc.distance, -1.2);
    const post = new Mesh(new CylinderGeometry(0.15, 0.15, 6, 10), new MeshStandardMaterial({ color: 0xffffff }));
    post.position.set(f.position.x, f.position.y + 3, f.position.z);
    const board = new Mesh(new BoxGeometry(0.1, 1.2, 1.2), new MeshStandardMaterial({ color: 0xe23b3b }));
    board.position.set(f.position.x, f.position.y + 5.6, f.position.z);
    board.rotation.y = f.heading;
    post.name = 'finishPost';
    this.course.add(post, board);
  }

  private buildGround(): void {
    const g = this.raceCourse.geometry;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let s = 0; s < g.length; s += 20) {
      const p = g.pose(s, 0).position;
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
    const size = Math.max(maxX - minX, maxZ - minZ) + 1200;
    const ground = new Mesh(new PlaneGeometry(size, size), new MeshStandardMaterial({ color: 0x6f9a52, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set((minX + maxX) / 2, -0.05, (minZ + maxZ) / 2);
    ground.receiveShadow = true;
    ground.name = 'ground';
    this.course.add(ground);
  }

  dispose(): void {
    this.course.traverse((o) => {
      const m = o as Mesh;
      m.geometry?.dispose();
      const mat = m.material;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
  }
}

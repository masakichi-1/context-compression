import { BoxGeometry, Color, Group, Matrix4, Mesh, MeshStandardMaterial, Vector3, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { RaceCourse } from '../../racing/RaceCourse';
import { frameAt } from './Venue';

/**
 * 障害: the obstacles of a steeplechase, a green brush hurdle across the whole width of the track at each position of
 * `RaceCourse.jumpS`, with white posts at both ends. One merged mesh for the brush and one for the posts.
 */
export function buildObstacles(rc: RaceCourse): Group {
  const g = new Group();
  g.name = 'obstacles';
  if (rc.jumpS.length === 0) return g;
  const brush: BufferGeometry[] = [];
  const top: BufferGeometry[] = [];
  const posts: BufferGeometry[] = [];
  const W = rc.width + 0.6;
  for (const s of rc.jumpS) {
    const f = frameAt(rc, s, rc.width / 2);
    const basis = new Matrix4().makeBasis(f.fwd, f.up, f.out);
    const place = (geo: BufferGeometry, at: Vector3) => {
      const m = basis.clone();
      m.setPosition(at);
      geo.applyMatrix4(m);
      return geo;
    };
    const at = (fwd: number, up: number, out: number) => f.pos.clone().addScaledVector(f.fwd, fwd).addScaledVector(f.up, up).addScaledVector(f.out, out);
    // the brush body (about 1.2 m high, a metre deep) and a lighter top
    brush.push(place(new BoxGeometry(1.0, 1.0, W), at(0, 0.5, 0)));
    top.push(place(new BoxGeometry(0.9, 0.3, W - 0.1), at(0, 1.15, 0)));
    for (const e of [-W / 2, W / 2]) posts.push(place(new BoxGeometry(0.12, 1.5, 0.12), at(0, 0.75, e)));
  }
  const brushMat = new MeshStandardMaterial({ color: new Color('#2c5d27'), roughness: 1 });
  const topMat = new MeshStandardMaterial({ color: new Color('#4f8a3c'), roughness: 1 });
  const postMat = new MeshStandardMaterial({ color: new Color('#f1efe6'), roughness: 0.6 });
  for (const [geos, mat, name] of [[brush, brushMat, 'jumpBrush'], [top, topMat, 'jumpTop'], [posts, postMat, 'jumpPosts']] as const) {
    const m = new Mesh(mergeGeometries(geos), mat);
    m.name = name;
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

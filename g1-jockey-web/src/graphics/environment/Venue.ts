import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DIGIT_GLYPHS } from '../HorseModel';
import type { RaceCourse } from '../../racing/RaceCourse';
import type { VenueTextures } from './EnvAssets';
import { atSea, buildBigScreen, buildJudgeTower, buildLandmarks, buildPaddock, buildPonds, buildStands, buildSurroundings, treeMeshes, type VenueContext } from './Facilities';

/**
 * The racecourse around the track (Phase 8-4), built from course data: rails,
 * furlong poles with distance plates, the finish post, a grandstand with a
 * crowd along the home straight, the big screen, an inner course, trees and
 * distant hills. Static geometry is merged per material; repeated objects are
 * instanced, so the whole venue is a few dozen draw calls.
 */
export interface VenueOptions {
  /** 0..1: share of seats and apron that hold spectators (quality preset). */
  crowd: number;
  /** 0..1: share of the scenery trees drawn. */
  trees: number;
  /** Rail tube sampling step (m). */
  step: number;
  /** A JRA venue (Phase 9-5): its other courses' rails and its own facilities replace the generic ones. */
  venue?: VenueContext | null;
  /** The venue textures (Phase 10-D): photographic stands, spectators; null keeps the older procedural look. */
  textures?: VenueTextures | null;
}

/** Course frame at s and lane: position, forward, up, and the outward (lane +1) direction. */
export function frameAt(rc: RaceCourse, s: number, lane: number) {
  const L = rc.geometry.length;
  const ss = rc.geometry.open ? Math.max(0, Math.min(L, s)) : ((s % L) + L) % L;
  const el = rc.elevationAt(ss);
  const p = rc.geometry.pose(ss, lane, el);
  const q = rc.geometry.pose(ss, lane + 1, el).position;
  const pos = new Vector3(p.position.x, p.position.y, p.position.z);
  const out = new Vector3(q.x - p.position.x, 0, q.z - p.position.z).normalize();
  const fwd = new Vector3(Math.cos(p.heading), 0, -Math.sin(p.heading));
  return { pos, fwd, out, up: new Vector3(0, 1, 0) };
}

/** Rng for the scenery layout (deterministic). */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

const mat = (hex: string, rough: number, metal = 0, name = '') => {
  const m = new MeshStandardMaterial({ color: new Color(hex), roughness: rough, metalness: metal });
  m.name = name;
  return m;
};

/** A box spanning [f0,f1] along the course, [y0,y1] up and [o0,o1] outward from a course frame. */
function frameBox(fr: ReturnType<typeof frameAt>, f0: number, f1: number, y0: number, y1: number, o0: number, o1: number): BufferGeometry {
  const g = new BoxGeometry(Math.abs(f1 - f0), Math.abs(y1 - y0), Math.abs(o1 - o0));
  const z = new Vector3().crossVectors(fr.fwd, fr.up).normalize();
  const sgn = z.dot(fr.out) >= 0 ? 1 : -1;
  const m = new Matrix4().makeBasis(fr.fwd, fr.up, z);
  const c = fr.pos.clone().addScaledVector(fr.fwd, (f0 + f1) / 2).addScaledVector(fr.up, (y0 + y1) / 2).addScaledVector(z, (sgn * (o0 + o1)) / 2);
  m.setPosition(c);
  g.applyMatrix4(m);
  return g;
}

/** The venue objects, each named (rails, railPosts, furlongPoles, finishPost, grandstand, screen, trees, hills). */
export function buildVenue(rc: RaceCourse, opt: VenueOptions): Object3D[] {
  const v = opt.venue;
  const pocket = buildPocketRails(rc);
  if (!v) return [buildRailTubes(rc, opt.step), buildRailPosts(rc), ...(pocket ? [pocket] : []), buildFurlongPoles(rc), buildFinishPost(rc), buildGrandstand(rc, opt.crowd), buildScreen(rc), buildTrees(rc, opt.trees), buildHills(rc)];
  const ground = groundHeight(rc, v.others);
  const out: Object3D[] = [buildRailTubes(rc, opt.step, [-0.4, rc.width + 0.4]), buildRailPosts(rc, [-0.4, rc.width + 0.4]), ...(pocket ? [pocket] : []), buildFurlongPoles(rc), buildFinishPost(rc)];
  // the other courses' rails are open wherever the race's path crosses them (the horses start over them, or the track runs over them)
  const gapOfRace = pathGap(rc);
  for (const o of v.others) {
    const lanes = [-0.4, o.width + 0.4];
    const rails = buildRailTubes(o, opt.step * 1.5, lanes, gapOfRace);
    rails.name = `rails-${o.data.id}`;
    const posts = buildRailPosts(o, lanes, gapOfRace);
    posts.name = `railPosts-${o.data.id}`;
    out.push(rails, posts);
  }
  out.push(
    buildStands(v, opt.crowd, buildCrowd, opt.textures ?? null),
    buildBigScreen(v),
    buildJudgeTower(v),
    buildPaddock(v, ground),
    buildPonds(v, ground),
    buildLandmarks(v, ground),
    buildSurroundings(v, courseBounds(rc, v.others), ground),
    buildVenueTrees(rc, v, opt.trees),
  );
  return out;
}

// ---------------------------------------------------------------- rails

/** Lanes of the rails (m from the inner rail of the race track). */
export function railLanes(rc: RaceCourse): number[] {
  const lanes = [-0.4, rc.width + 0.4];
  const inner = innerCourse(rc);
  if (inner) lanes.push(inner.lane1 + 0.4, inner.lane0 - 0.4);
  return lanes;
}

/** The second (inner) course of the venue: dirt inside a turf course, turf inside a dirt course; null if the bends are too tight. */
export function innerCourse(rc: RaceCourse): { lane0: number; lane1: number; surface: 'turf' | 'dirt' } | null {
  let minR = Infinity;
  for (let s = 0; s < rc.geometry.length; s += 10) {
    const r = rc.geometry.sample(s).railRadius;
    if (r !== null) minR = Math.min(minR, r);
  }
  const lane1 = -9;
  const lane0 = lane1 - Math.min(20, rc.width);
  if (minR + lane0 < 40) return null;
  return { lane0, lane1, surface: rc.surface === 'turf' ? 'dirt' : 'turf' };
}

/**
 * Where a pocket (引き込み線) runs over the rails of the loop, the rails are open: the pocket's centre line,
 * sampled every 4 m, and the rail samples inside its strip (more than 1 m in from its edge) are left out.
 * Where the pocket runs along the track (its edge meets the rail) nothing is cut.
 */
function pocketGap(rc: RaceCourse): ((p: Vector3) => boolean) | null {
  if (!rc.chute) return null;
  const pts: Vector3[] = [];
  for (let q = 0; q <= rc.chute.pre; q += 4) pts.push(new Vector3(rc.worldPose(q, rc.width / 2).position.x, 0, rc.worldPose(q, rc.width / 2).position.z));
  const r2 = (rc.width / 2 - 1) ** 2;
  return (p) => pts.some((c) => (c.x - p.x) ** 2 + (c.z - p.z) ** 2 < r2);
}

/** `gap`: where the rails are left open (default: where the race's own pocket crosses this course; the venue's other courses take the race's pocket). */
/**
 * Where the race's path (the whole of it, from the gate to the goal) runs over the rails of another course of the
 * venue (a dirt track crossing a turf loop's rail, a pocket start over it), those rails are left open: the path's
 * centre line sampled every 4 m, and the rail samples inside the strip (more than 1 m in from its edge) left out.
 * A rail along the strip's edge (shared with the race's own) is kept.
 */
function pathGap(rc: RaceCourse): (p: Vector3) => boolean {
  const pts: Vector3[] = [];
  for (let q = 0; q <= rc.distance + 4; q += 4) {
    const w = rc.worldPose(q, rc.width / 2).position;
    pts.push(new Vector3(w.x, 0, w.z));
  }
  const r2 = (rc.width / 2 - 1) ** 2;
  return (p) => pts.some((c) => (c.x - p.x) ** 2 + (c.z - p.z) ** 2 < r2);
}

function buildRailTubes(rc: RaceCourse, step: number, lanes = railLanes(rc), gap: ((p: Vector3) => boolean) | null = pocketGap(rc)): Mesh {
  const L = rc.geometry.length;
  const n = Math.ceil(L / step);
  const ring = 8;
  const geos: BufferGeometry[] = [];
  const outer = rc.width + 0.4;
  for (const lane of lanes) {
    // top rail (round), and a lower rail on the outer side of the race track
    const rails: [number, number][] = [[1.0, 0.065]];
    if (lane === outer) rails.push([0.5, 0.04]);
    for (const [h, r] of rails) {
      // the rail in runs: a gap (a pocket crossing it) ends one run and the next starts after it
      let pos: number[] = [];
      let idx: number[] = [];
      let k0 = 0;
      const flush = () => {
        if (pos.length >= 2 * ring * 3) {
          const g = new BufferGeometry();
          g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
          g.setIndex(idx);
          g.computeVertexNormals();
          geos.push(g);
        }
        pos = [];
        idx = [];
        k0 = 0;
      };
      for (let k = 0; k <= n; k++) {
        const fr = frameAt(rc, Math.min(L, k * step), lane);
        if (gap?.(fr.pos)) {
          flush();
          continue;
        }
        for (let j = 0; j < ring; j++) {
          const a = (j / ring) * Math.PI * 2;
          const p = fr.pos.clone().addScaledVector(fr.up, h + r * Math.sin(a)).addScaledVector(fr.out, r * Math.cos(a));
          pos.push(p.x, p.y, p.z);
          if (k0 > 0) {
            const i0 = (k0 - 1) * ring + j;
            const i1 = (k0 - 1) * ring + ((j + 1) % ring);
            idx.push(i0, i1, i0 + ring, i1, i1 + ring, i0 + ring);
          }
        }
        k0++;
      }
      flush();
    }
  }
  const m = new Mesh(mergeGeometries(geos), mat('#f6f6f2', 0.45, 0, 'rail'));
  m.material.side = DoubleSide;
  m.castShadow = true;
  m.name = 'rails';
  return m;
}

/**
 * Rails along the two sides of a pocket where it runs outside the track (the part inside the loop's own
 * rails needs none): a top tube with posts every 2.5 m. The pocket's world path is sampled every 2 m;
 * whether a point lies outside the track is found from its nearest (s, lane) on the loop, searched
 * coarsely near the junction and only every 8 m (the answer changes slowly).
 */
function buildPocketRails(rc: RaceCourse): Mesh | null {
  const c = rc.chute;
  if (!c) return null;
  const L = rc.geometry.length;
  const outsideLoop = (x: number, z: number): boolean => {
    let best = Infinity;
    let bl = 0;
    for (let d = -c.pre - 160; d <= 20; d += 4) {
      const s = rc.geometry.wrap(c.joinS + d);
      for (let l = -45; l <= rc.width + 45; l += 3) {
        const q = rc.geometry.pose(s, l).position;
        const dd = (q.x - x) ** 2 + (q.z - z) ** 2;
        if (dd < best) {
          best = dd;
          bl = l;
        }
      }
    }
    void L;
    return bl < -1.5 || bl > rc.width + 1.5 || best > 25 * 25;
  };
  // the rest of the race path (on the loop, after the junction) must stay clear of the pocket's rails too
  const later: Vector3[] = [];
  for (let q = c.pre + 2; q <= rc.distance + 4; q += 4) {
    const w = rc.worldPose(q, rc.width / 2).position;
    later.push(new Vector3(w.x, 0, w.z));
  }
  const r2 = (rc.width / 2 - 1) ** 2;
  const onLaterPath = (p: Vector3) => later.some((x) => (x.x - p.x) ** 2 + (x.z - p.z) ** 2 < r2);
  const geos: BufferGeometry[] = [];
  const ring = 6;
  for (const lane of [-0.4, rc.width + 0.4]) {
    const keep: boolean[] = [];
    const pts: Vector3[] = [];
    for (let q = 0; q <= c.pre; q += 2) {
      const w = rc.worldPose(q, lane).position;
      pts.push(new Vector3(w.x, w.y, w.z));
    }
    // classify every 8 m, then hold the answer for the samples between
    let last = true;
    pts.forEach((p, i) => {
      if (i % 4 === 0) last = outsideLoop(p.x, p.z);
      keep.push(last && !onLaterPath(p));
    });
    // contiguous runs of kept samples become tubes; posts every ~2.5 m (every other sample)
    let run: Vector3[] = [];
    const flush = () => {
      if (run.length >= 2) {
        const path = new CatmullRomCurve3(run.map((p) => p.clone().setY(p.y + 1.0)));
        geos.push(new TubeGeometry(path, Math.max(2, run.length * 2), 0.065, ring, false));
        run.forEach((p, i) => {
          if (i % 2 === 0) geos.push(new CylinderGeometry(0.045, 0.045, 1.0, 6).translate(p.x, p.y + 0.5, p.z));
        });
      }
      run = [];
    };
    pts.forEach((p, i) => (keep[i] ? run.push(p) : flush()));
    flush();
  }
  if (!geos.length) return null;
  const m = new Mesh(mergeGeometries(geos), mat('#f6f6f2', 0.45, 0, 'rail'));
  m.name = 'pocketRails';
  m.castShadow = false;
  return m;
}

function buildRailPosts(rc: RaceCourse, lanes = railLanes(rc), gap: ((p: Vector3) => boolean) | null = pocketGap(rc)): InstancedMesh {
  const spacing = 2.5;
  const L = rc.geometry.length;
  const per = Math.floor(L / spacing);
  // J-shaped posts like the JRA rails' (Phase 10-D): a pipe down from the rail, its foot turning outwards,
  // and a clamp round the top rail. Six-sided and open: thousands of them.
  const post = new CylinderGeometry(0.04, 0.045, 0.94, 6, 1, true);
  post.translate(0, 0.47, 0);
  const foot = new CylinderGeometry(0.045, 0.045, 0.3, 6, 1, true);
  foot.rotateZ(-Math.PI / 2).translate(0.15, 0.045, 0); // along +x, which is turned to the outside of the track below
  const elbow = new CylinderGeometry(0.047, 0.047, 0.1, 6, 1, true).translate(0, 0.07, 0);
  const clamp = new CylinderGeometry(0.075, 0.075, 0.11, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0.99, 0);
  const geo = mergeGeometries([post, foot, elbow, clamp]);
  const posts = new InstancedMesh(geo, mat('#f2f2ee', 0.5, 0, 'railPost'), per * lanes.length);
  posts.name = 'railPosts';
  const m = new Matrix4();
  const q = new Quaternion();
  const one = new Vector3(1, 1, 1);
  let k = 0;
  for (const lane of lanes) {
    for (let i = 0; i < per; i++) {
      const fr = frameAt(rc, i * spacing, lane);
      if (gap?.(fr.pos)) continue;
      // +x of the post turns to the rail's outward direction (the inner rail's feet point into the infield as theirs do)
      q.setFromAxisAngle(fr.up, Math.atan2(-fr.out.z, fr.out.x));
      posts.setMatrixAt(k++, m.compose(fr.pos, q, one));
    }
  }
  posts.count = k;
  posts.instanceMatrix.needsUpdate = true;
  posts.castShadow = false; // thin lines in the shadow map, thousands of instances
  return posts;
}

// ---------------------------------------------------------------- poles, finish post

const GLYPH_GLSL = `int glyph(int d) {\n${DIGIT_GLYPHS.map((c, i) => `  if (d == ${i}) return ${c};`).join('\n')}\n  return 0;\n}
float digits(vec2 uv, int n) {
  int count = n >= 10 ? 2 : 1;
  float w = float(count * 4 - 1);
  vec2 g = vec2((uv.x - 0.5) * 7.0 + 0.5 * w, (0.5 - uv.y) * 7.0 + 2.5);
  if (g.x < 0.0 || g.y < 0.0 || g.x >= w || g.y >= 5.0) return 0.0;
  int col = int(g.x); int which = col / 4; int c = col - which * 4;
  if (c == 3) return 0.0;
  int d = count == 2 ? (which == 0 ? n / 10 : n - (n / 10) * 10) : n;
  return float((glyph(d) >> (int(g.y) * 3 + c)) & 1);
}`;

function buildFurlongPoles(rc: RaceCourse): Group {
  const g = new Group();
  g.name = 'furlongPoles';
  const count = Math.max(1, Math.floor(rc.distance / 200));
  // red and white bands
  const poleMat = mat('#ffffff', 0.5, 0, 'furlongPole');
  poleMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vH;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvH = position.y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vH;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mod(floor(vH / 0.3), 2.0) < 0.5 ? vec3(0.75, 0.05, 0.04) : vec3(0.92);');
  };
  poleMat.customProgramCacheKey = () => 'furlong-pole-v1';
  const poleGeo = new CylinderGeometry(0.06, 0.07, 2.4, 10);
  poleGeo.translate(0, 1.2, 0);
  const poles = new InstancedMesh(poleGeo, poleMat, count);
  // distance plates: remaining distance in hundreds of metres, readable from both sides
  const plateGeo = new BoxGeometry(0.05, 0.62, 0.62);
  const plateMat = mat('#ffffff', 0.4, 0, 'furlongPlate');
  const nums = new Float32Array(count);
  plateMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aNum;\nvarying float vNum;\nvarying vec3 vObjN;\nvarying vec2 vUvP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvNum = aNum;\nvObjN = normal;\nvUvP = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vNum; varying vec3 vObjN; varying vec2 vUvP;\n${GLYPH_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         if (abs(vObjN.x) > 0.5) {
           vec2 uv = vObjN.x > 0.0 ? vUvP : vec2(1.0 - vUvP.x, vUvP.y);
           float edge = step(0.06, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
           diffuseColor.rgb = edge < 0.5 ? vec3(0.7, 0.04, 0.03) : mix(vec3(0.93), vec3(0.7, 0.04, 0.03), digits(uv, int(vNum + 0.5)));
         }`,
      );
  };
  plateMat.customProgramCacheKey = () => 'furlong-plate-v1';
  const plates = new InstancedMesh(plateGeo, plateMat, count);
  const m = new Matrix4();
  const q = new Quaternion();
  for (let i = 0; i < count; i++) {
    const remaining = (i + 1) * 200;
    const fr = frameAt(rc, rc.loopS(rc.distance - remaining), -1.0);
    poles.setMatrixAt(i, m.makeTranslation(fr.pos.x, fr.pos.y, fr.pos.z));
    q.setFromUnitVectors(new Vector3(1, 0, 0), fr.fwd);
    const top = fr.pos.clone().addScaledVector(fr.up, 2.65);
    plates.setMatrixAt(i, m.compose(top, q, new Vector3(1, 1, 1)));
    nums[i] = remaining / 100;
  }
  plateGeo.setAttribute('aNum', new InstancedBufferAttribute(nums, 1));
  poles.instanceMatrix.needsUpdate = true;
  plates.instanceMatrix.needsUpdate = true;
  poles.castShadow = plates.castShadow = true;
  g.add(poles, plates);
  return g;
}

function buildFinishPost(rc: RaceCourse): Group {
  const g = new Group();
  g.name = 'finishPost';
  const fr = frameAt(rc, rc.loopS(rc.distance), -1.4);
  const white = mat('#f7f7f4', 0.4, 0, 'finishWhite');
  const post = new Mesh(new CylinderGeometry(0.11, 0.13, 5.2, 16), white);
  post.position.copy(fr.pos).addScaledVector(fr.up, 2.6);
  // the round goal board: red and white rings, facing across the track to the stands
  const discMat = mat('#ffffff', 0.35, 0, 'goalBoard');
  discMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vDisc;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvDisc = position.xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vDisc;')
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat r = length(vDisc) / 0.75;\ndiffuseColor.rgb = (r < 0.32 || (r > 0.62 && r < 0.86)) ? vec3(0.78, 0.04, 0.05) : vec3(0.95);');
  };
  discMat.customProgramCacheKey = () => 'goal-board-v1';
  const disc = new Mesh(new CylinderGeometry(0.75, 0.75, 0.06, 40), discMat);
  disc.position.copy(fr.pos).addScaledVector(fr.up, 5.0);
  disc.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), fr.out);
  // the matching post on the outer rail
  const fo = frameAt(rc, rc.loopS(rc.distance), rc.width + 1.2);
  const post2 = new Mesh(new CylinderGeometry(0.08, 0.1, 3.4, 12), white);
  post2.position.copy(fo.pos).addScaledVector(fo.up, 1.7);
  for (const m of [post, disc, post2]) m.castShadow = true;
  g.add(post, disc, post2);
  return g;
}

// ---------------------------------------------------------------- grandstand and crowd

/** Where the stand is: along the home straight, outside the outer rail, finish line about two thirds along it. */
export function standSpan(rc: RaceCourse): { s0: number; s1: number; lane: number } {
  const f = rc.loopS(rc.distance);
  return { s0: f - 170, s1: f + 70, lane: rc.width + 9 };
}

function buildGrandstand(rc: RaceCourse, crowdShare: number): Group {
  const g = new Group();
  g.name = 'grandstand';
  const { s0, s1, lane } = standSpan(rc);
  const step = 6;
  const parts: Record<'concrete' | 'seat' | 'glass' | 'roof' | 'steel', BufferGeometry[]> = { concrete: [], seat: [], glass: [], roof: [], steel: [] };
  const TIERS = 16;
  const DEPTH = 0.85;
  const RISE = 0.42;
  const seatsAt: { fr: ReturnType<typeof frameAt>; f: number; y: number; o: number }[] = [];
  const apron: { fr: ReturnType<typeof frameAt>; f: number; o: number }[] = [];
  const rand = rng(11);
  for (let s = s0; s < s1; s += step) {
    const fr = frameAt(rc, s, lane);
    const w0 = -0.02;
    const w1 = step + 0.02;
    parts.concrete.push(frameBox(fr, w0, w1, -0.2, 0.12, -9, 10)); // apron between rail and stand
    parts.concrete.push(frameBox(fr, w0, w1, 0, 1.2, 10, 10.5)); // front wall
    for (let i = 0; i < TIERS; i++) {
      const o0 = 10.5 + i * DEPTH;
      const y1 = 1.2 + (i + 1) * RISE;
      parts.concrete.push(frameBox(fr, w0, w1, 0, y1, o0, o0 + DEPTH));
      parts.seat.push(frameBox(fr, w0 + 0.15, w1 - 0.15, y1, y1 + 0.38, o0 + 0.45, o0 + 0.8));
      for (let f = 0.3; f < step; f += 0.62) if (rand() < 0.97) seatsAt.push({ fr, f, y: y1 + 0.32, o: o0 + 0.5 });
    }
    const back = 10.5 + TIERS * DEPTH;
    // the building behind the seats: glazed floors with slabs between
    parts.concrete.push(frameBox(fr, w0, w1, 0, 23.5, back, back + 13));
    for (let fl = 0; fl < 4; fl++) {
      const y = 8.2 + fl * 3.6;
      parts.glass.push(frameBox(fr, w0, w1, y, y + 2.9, back - 0.25, back));
      parts.concrete.push(frameBox(fr, w0, w1, y + 2.9, y + 3.6, back - 0.45, back));
    }
    // roof, tilted up towards the track, on steel columns
    parts.roof.push(frameBox(fr, w0, w1, 25.2, 25.8, 6, back + 13));
    if (Math.round((s - s0) / step) % 3 === 0) parts.steel.push(frameBox(fr, 0, 0.5, 0, 25.4, back - 0.3, back + 0.2));
    for (let f = 0.4; f < step; f += 0.75) for (let o = -7; o < 9.5; o += 0.9) if (rand() < 0.55 * crowdShare * (o > 2 ? 1 : 0.6)) apron.push({ fr, f: f + (rand() - 0.5) * 0.3, o: o + (rand() - 0.5) * 0.4 });
  }
  // end walls
  for (const s of [s0, s1]) {
    const fr = frameAt(rc, s, lane);
    parts.concrete.push(frameBox(fr, -0.4, 0.4, 0, 25.2, 10, 10.5 + TIERS * DEPTH + 13));
  }
  const mats = {
    concrete: mat('#cfccc4', 0.88, 0, 'standConcrete'),
    seat: mat('#2d6a52', 0.6, 0, 'standSeat'),
    glass: mat('#2f4352', 0.12, 0.6, 'standGlass'),
    roof: mat('#ecebe7', 0.55, 0.1, 'standRoof'),
    steel: mat('#8f969c', 0.35, 0.8, 'standSteel'),
  };
  for (const k of Object.keys(parts) as (keyof typeof parts)[]) {
    const m = new Mesh(mergeGeometries(parts[k]), mats[k]);
    m.name = `stand-${k}`;
    // the sun's shadow map only covers the field (±36 m round the horses): the stand would be
    // drawn into it every frame for nothing
    m.castShadow = false;
    m.receiveShadow = true;
    g.add(m);
  }
  g.add(buildCrowd(seatsAt.filter(() => rand() < 0.75 * crowdShare), apron, rand));
  return g;
}

/** Spectators: one instanced body and one instanced head mesh; shirts vary, everyone faces the track. */
function buildCrowd(seated: { fr: ReturnType<typeof frameAt>; f: number; y: number; o: number }[], standing: { fr: ReturnType<typeof frameAt>; f: number; o: number }[], rand: () => number): Group {
  const g = new Group();
  g.name = 'crowd';
  const n = seated.length + standing.length;
  // light: seen from tens of metres away, ~60 triangles a person
  const body = new CylinderGeometry(0.17, 0.2, 1, 6, 1, true);
  body.translate(0, 0.5, 0);
  const head = new SphereGeometry(0.11, 6, 4);
  const bodies = new InstancedMesh(body, mat('#ffffff', 0.85, 0, 'crowdBody'), n);
  const heads = new InstancedMesh(head, mat('#ffffff', 0.7, 0, 'crowdHead'), n);
  const SHIRTS = ['#e9e7e1', '#1f2a44', '#3b3b3b', '#8a2b2b', '#2c5e8c', '#d8c08a', '#5b6b3a', '#f1f1f1', '#b5523a', '#6c7a89', '#202020', '#c7c7c7'];
  const SKIN = ['#e0b896', '#c99a74', '#f0cfb0', '#a87a58'];
  const m = new Matrix4();
  const q = new Quaternion();
  const c = new Color();
  let k = 0;
  const place = (fr: ReturnType<typeof frameAt>, f: number, y: number, o: number, h: number) => {
    const z = new Vector3().crossVectors(fr.fwd, fr.up).normalize();
    const sgn = z.dot(fr.out) >= 0 ? 1 : -1;
    const p = fr.pos.clone().addScaledVector(fr.fwd, f).addScaledVector(fr.up, y).addScaledVector(z, sgn * o);
    q.setFromAxisAngle(fr.up, Math.atan2(-fr.out.x, -fr.out.z) + (rand() - 0.5) * 0.6);
    const w = 0.85 + rand() * 0.3;
    bodies.setMatrixAt(k, m.compose(p, q, new Vector3(w, h, w)));
    heads.setMatrixAt(k, m.compose(p.clone().addScaledVector(fr.up, h + 0.1), q, new Vector3(1, 1, 1)));
    bodies.setColorAt(k, c.set(SHIRTS[Math.floor(rand() * SHIRTS.length)]!));
    heads.setColorAt(k, c.set(SKIN[Math.floor(rand() * SKIN.length)]!));
    k++;
  };
  for (const s of seated) place(s.fr, s.f, s.y - 0.3, s.o, 0.78);
  for (const a of standing) place(a.fr, a.f, 0.12, a.o, 1.45 + rand() * 0.3);
  bodies.count = heads.count = k;
  bodies.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = true;
  g.add(bodies, heads);
  return g;
}

// ---------------------------------------------------------------- infield screen, trees, hills

function buildScreen(rc: RaceCourse): Group {
  const g = new Group();
  g.name = 'screen';
  const inner = innerCourse(rc);
  const lane = (inner ? inner.lane0 : -10) - 25;
  const fr = frameAt(rc, rc.loopS(rc.distance) - 60, lane);
  const parts = [frameBox(fr, -26, 26, 6, 18, -0.6, 0.6), frameBox(fr, -18, -16, 0, 6, -0.4, 0.4), frameBox(fr, 16, 18, 0, 6, -0.4, 0.4)];
  const frame = new Mesh(mergeGeometries(parts), mat('#3a3f45', 0.5, 0.4, 'screenFrame'));
  // the display, facing the stands (outward)
  const panel = new Mesh(new BoxGeometry(50, 11, 0.1), mat('#0e1a24', 0.18, 0.2, 'screenPanel'));
  const z = new Vector3().crossVectors(fr.fwd, fr.up).normalize();
  const sgn = z.dot(fr.out) >= 0 ? 1 : -1;
  panel.position.copy(fr.pos).addScaledVector(fr.up, 12).addScaledVector(z, sgn * 0.66);
  panel.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(fr.fwd, fr.up, z));
  (panel.material as MeshStandardMaterial).emissive = new Color('#1b3a52');
  (panel.material as MeshStandardMaterial).emissiveIntensity = 0.6;
  g.add(frame, panel);
  return g;
}

/** Course bounds (x/z) for placing the scenery. */
/** Points on the outer edge of everything the race runs on: the loop and the pocket it starts from. */
function* trackOutline(rc: RaceCourse, step: number): Generator<{ x: number; z: number }> {
  for (let s = 0; s < rc.geometry.length; s += step) yield rc.geometry.pose(s, rc.width).position;
  if (rc.chute) {
    for (let q = 0; q < rc.chute.pre; q += step) {
      yield rc.worldPose(q, rc.width).position;
      yield rc.worldPose(q, 0).position;
    }
  }
}

export function courseBounds(rc: RaceCourse, others: readonly RaceCourse[] = []): { cx: number; cz: number; r: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const pts = [...trackOutline(rc, 20)];
  for (const o of others) for (let t = 0; t < o.geometry.length; t += 20) pts.push(o.geometry.pose(t, o.width).position);
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  return { cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, r: Math.hypot(maxX - minX, maxZ - minZ) / 2 };
}

const groundCache = new WeakMap<RaceCourse, (x: number, z: number) => number>();

/**
 * Height of the ground (Phase 9: the official elevation profiles go below 0 m): near a track
 * it sits just under the nearest track point (the race course and the venue's other courses),
 * further out it blends to the mean height. The first call for a race course fixes it.
 */
export interface GroundFlat {
  x: number;
  z: number;
  fx: number;
  fz: number;
  ox: number;
  oz: number;
  rx: number;
  rz: number;
}

export function groundHeight(rc: RaceCourse, others: readonly RaceCourse[] = [], flats: readonly GroundFlat[] = []): (x: number, z: number) => number {
  const cached = groundCache.get(rc);
  if (cached) return cached;
  const pts: { x: number; z: number; h: number }[] = [];
  for (const c of [rc, ...others]) {
    for (let s = 0; s < c.geometry.length; s += 5) {
      const p = c.geometry.pose(s, c.width / 2, c.elevationAt(s)).position;
      pts.push({ x: p.x, z: p.z, h: p.y });
    }
  }
  if (rc.chute) {
    for (let q = 0; q < rc.chute.pre; q += 5) {
      const p = rc.worldPose(q, rc.width / 2).position;
      pts.push({ x: p.x, z: p.z, h: p.y });
    }
  }
  const mean = pts.reduce((t, p) => t + p.h, 0) / pts.length;
  const CELL = 40;
  const hash = new Map<string, typeof pts>();
  for (const p of pts) {
    const k = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
    let l = hash.get(k);
    if (!l) hash.set(k, (l = []));
    l.push(p);
  }
  const NEAR = 80;
  const FAR = 160;
  const BELOW = 0.25; // the ground mesh interpolates between ~10 m vertices: stay well under the track
  const base = (x: number, z: number) => {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let best = Infinity;
    const near: { d: number; h: number }[] = [];
    for (let i = -4; i <= 4; i++) {
      for (let j = -4; j <= 4; j++) {
        for (const p of hash.get(`${cx + i},${cz + j}`) ?? []) {
          const d = (p.x - x) ** 2 + (p.z - z) ** 2;
          if (d < best) best = d;
          if (d < 160 * 160) near.push({ d, h: p.h });
        }
      }
    }
    // where courses overlap (an inner and an outer loop on one straight, each with its own
    // estimated profile), stay under the lowest of them
    const reach = (Math.sqrt(best) + 12) ** 2;
    let h = mean;
    let found = false;
    for (const q of near) {
      if (q.d <= reach && (!found || q.h < h)) {
        h = q.h;
        found = true;
      }
    }
    const t = Math.min(1, Math.max(0, (Math.sqrt(best) - NEAR) / (FAR - NEAR)));
    const w = t * t * (3 - 2 * t);
    return (1 - w) * h + w * mean - BELOW;
  };
  // level ground under ponds (and a margin round them)
  const levels = flats.map((p) => base(p.x, p.z) - 0.6);
  const f = flats.length === 0 ? base : (x: number, z: number) => {
    let h = base(x, z);
    flats.forEach((p, i) => {
      const dx = x - p.x;
      const dz = z - p.z;
      const u = Math.hypot((dx * p.fx + dz * p.fz) / (p.rx + 8), (dx * p.ox + dz * p.oz) / (p.rz + 8));
      if (u < 1.6) {
        const t = Math.min(1, Math.max(0, (u - 1) / 0.6));
        const w = t * t * (3 - 2 * t);
        h = (1 - w) * levels[i]! + w * h;
      }
    });
    return h;
  };
  groundCache.set(rc, f);
  return f;
}

/** Trees of a JRA venue: a belt round everything, clumps in the infield, none on a course or at the stands. */
function buildVenueTrees(rc: RaceCourse, v: VenueContext, share: number): Group {
  const g = new Group();
  g.name = 'trees';
  const all = [rc, ...v.others];
  const b = courseBounds(rc, v.others);
  const rand = rng(7);
  const spots: Vector3[] = [];
  for (let i = 0; i < Math.round(520 * share); i++) {
    const a = rand() * Math.PI * 2;
    const r = b.r + 60 + rand() * 260;
    spots.push(new Vector3(b.cx + Math.cos(a) * r * 1.05, 0, b.cz + Math.sin(a) * r * 0.85));
  }
  // the infield: inside the innermost loop
  const loops = all.filter((c) => !c.geometry.open);
  const inner = loops.reduce((m, c) => (c.geometry.length < m.geometry.length ? c : m), loops[0]!);
  for (let i = 0; i < Math.round(160 * share); i++) {
    const fr = frameAt(inner, rand() * inner.geometry.length, -30 - rand() * 60);
    if (fr.pos.distanceTo(new Vector3(b.cx, 0, b.cz)) < b.r) spots.push(fr.pos.clone());
  }
  // keep clear of every course (and its pocket) and of the stands
  const clear: { x: number; z: number; r: number }[] = [];
  for (const c of all) {
    for (let t = 0; t < c.geometry.length; t += 8) {
      const p = c.geometry.pose(t, c.width / 2).position;
      clear.push({ x: p.x, z: p.z, r: c.width / 2 + 20 });
    }
  }
  if (rc.chute) for (let q = 0; q < rc.chute.pre; q += 8) {
    const p = rc.worldPose(q, rc.width / 2).position;
    clear.push({ x: p.x, z: p.z, r: rc.width / 2 + 20 });
  }
  for (const st of v.facilities.stands) {
    for (let a = st.from - 40; a <= st.to + 40; a += 10) {
      const p = frameAt(v.main, v.main.data.finishLine + a, v.main.width + 40).pos;
      clear.push({ x: p.x, z: p.z, r: 60 });
    }
  }
  const ok = spots.filter((p) => !clear.some((c) => (c.x - p.x) ** 2 + (c.z - p.z) ** 2 < c.r * c.r) && !atSea(v, b, p.x, p.z));
  const ground = groundHeight(rc, v.others);
  for (const p of ok) p.setY(ground(p.x, p.z));
  // conifers where the venue lies in mountains or by the sea (estimated from the venue's surroundings)
  const conifer = { mountains: 0.45, hills: 0.2, sea: 0.35, city: 0.05 }[v.facilities.surroundings] ?? 0.1;
  g.add(...treeMeshes(ok, rand, { conifer, detail: share < 0.5 ? 0 : 1 }));
  return g;
}

function buildTrees(rc: RaceCourse, share: number): Group {
  const g = new Group();
  g.name = 'trees';
  const b = courseBounds(rc);
  const rand = rng(7);
  const spots: Vector3[] = [];
  const stand = standSpan(rc);
  const sa = frameAt(rc, stand.s0, stand.lane).pos;
  const sb = frameAt(rc, stand.s1, stand.lane).pos;
  const nearStand = (p: Vector3) => {
    const ab = sb.clone().sub(sa);
    const t = Math.max(0, Math.min(1, p.clone().sub(sa).dot(ab) / ab.lengthSq()));
    return p.distanceTo(sa.clone().addScaledVector(ab, t)) < 70;
  };
  // a belt of trees round the outside of the venue, and clumps in the infield
  for (let i = 0; i < Math.round(520 * share); i++) {
    const a = rand() * Math.PI * 2;
    const r = b.r + 60 + rand() * 260;
    const p = new Vector3(b.cx + Math.cos(a) * r * 1.05, 0, b.cz + Math.sin(a) * r * 0.85);
    if (!nearStand(p)) spots.push(p);
  }
  const inner = innerCourse(rc);
  const keepIn = (inner ? inner.lane0 : -10) - 60;
  for (let i = 0; i < Math.round(160 * share); i++) {
    const s = rand() * rc.geometry.length;
    const fr = frameAt(rc, s, keepIn - rand() * 40);
    if (fr.pos.distanceTo(new Vector3(b.cx, 0, b.cz)) < b.r) spots.push(fr.pos.clone().setY(0));
  }
  const trunk = new CylinderGeometry(0.25, 0.35, 1, 6);
  trunk.translate(0, 0.5, 0);
  // a crown of several overlapping lumps, so trees are not balls
  // (low-poly lumps: trees are only ever seen from a distance; ~240 vertices a tree)
  const lumps = [
    [0, 0, 0, 1],
    [0.55, -0.15, 0.2, 0.72],
    [-0.45, -0.2, -0.35, 0.74],
    [0.1, 0.45, -0.1, 0.64],
  ].map(([x, y, z, r]) => new IcosahedronGeometry(r!, 0).translate(x!, y!, z!));
  const crown = mergeGeometries(lumps);
  const trunks = new InstancedMesh(trunk, mat('#4b3a2a', 0.9, 0, 'treeTrunk'), spots.length);
  const crowns = new InstancedMesh(crown, mat('#ffffff', 0.9, 0, 'treeCrown'), spots.length);
  const m = new Matrix4();
  const c = new Color();
  const q = new Quaternion();
  // no tree on the pocket the race starts from (e.g. a route over the other loop)
  if (rc.chute) {
    const path: { x: number; z: number }[] = [];
    for (let q = 0; q < rc.chute.pre; q += 10) path.push(rc.worldPose(q, rc.width / 2).position);
    const clear = rc.width / 2 + 25;
    for (let i = spots.length - 1; i >= 0; i--) {
      const p = spots[i]!;
      if (path.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < clear)) spots.splice(i, 1);
    }
  }
  const ground = groundHeight(rc);
  for (const p of spots) p.setY(ground(p.x, p.z));
  spots.forEach((p, i) => {
    const h = 6 + rand() * 9;
    const w = 3 + rand() * 3.5;
    trunks.setMatrixAt(i, m.compose(p, q.identity(), new Vector3(1, h * 0.45, 1)));
    q.setFromAxisAngle(new Vector3(0, 1, 0), rand() * 6.28);
    crowns.setMatrixAt(i, m.compose(p.clone().setY(p.y + h * 0.45 + w * 0.7), q, new Vector3(w, w * (0.9 + rand() * 0.5), w)));
    crowns.setColorAt(i, c.setHSL(0.24 + rand() * 0.08, 0.35 + rand() * 0.2, 0.17 + rand() * 0.1));
  });
  // far from the field and instanced (bounds cover every tree): no shadow pass
  crowns.castShadow = trunks.castShadow = false;
  g.add(trunks, crowns);
  return g;
}

function buildHills(rc: RaceCourse): Mesh {
  const b = courseBounds(rc);
  const seg = 160;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const rand = rng(3);
  const ph = [rand() * 6, rand() * 6, rand() * 6];
  const near = new Color('#4f6a4a');
  const far = new Color('#7d8fa3');
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const hgt = 40 + 55 * (0.5 + 0.5 * Math.sin(a * 3 + ph[0]!)) * (0.6 + 0.4 * Math.sin(a * 7 + ph[1]!)) + 18 * Math.sin(a * 17 + ph[2]!);
    for (const [r, y, c] of [[b.r + 1100, -5, near], [b.r + 1500, Math.max(10, hgt), far]] as const) {
      pos.push(b.cx + Math.cos(a) * r, y, b.cz + Math.sin(a) * r);
      col.push(c.r, c.g, c.b);
    }
    if (i < seg) {
      const k = i * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 1, side: DoubleSide });
  m.name = 'hills';
  const mesh = new Mesh(g, m);
  mesh.name = 'hills';
  return mesh;
}

export function disposeTree(o: Object3D): void {
  o.traverse((x) => {
    const m = x as Mesh;
    m.geometry?.dispose();
    const mt = m.material;
    if (Array.isArray(mt)) mt.forEach((y) => y.dispose());
    else mt?.dispose();
  });
}

import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CatmullRomCurve3,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  TubeGeometry,
  Vector3,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RaceCourse, type CourseData } from '../../racing/RaceCourse';
import type { VenueTextures } from './EnvAssets';
import { buildCrowdCards, buildStandStructures } from './Stands';

/**
 * Venue facilities (Phase 9-5), built from each venue's `facilities` data (estimated from the
 * official plans: where the stands stand along the home straight; heights and roof shapes from
 * public photographs, as stated in the data). Each venue's stands differ in number, length,
 * height, tiers, floors and roof, not only in colour.
 */
export interface StandSpec {
  name: string;
  /** Extent along the home straight, metres from the goal (positive: past the goal). */
  from: number;
  to: number;
  /** Height of the building (m) and number of seat tiers in front of it. */
  height: number;
  tiers: number;
  /** Glazed floors on the building's front. */
  floors: number;
  roof: 'cantilever' | 'flat' | 'hat' | 'arch' | 'none';
  /** Distance from the outer rail to the front of the stand (m). */
  setback?: number;
  /** Concrete / cladding tone. */
  tone?: string;
  seats?: string;
  /** Tint of the facade glass and of the roof's top (Phase 10-D; estimated from public photographs). */
  glass?: string;
  roofTone?: string;
  /** Window style of the front: balconies with seats ('balcony'), curtain glazing ('curtain'), strip windows in concrete ('strip'). */
  facade?: 'balcony' | 'curtain' | 'strip';
}

export interface FacilitySpec {
  /** The course (venue file key) whose home straight the stands face. */
  along: string;
  stands: StandSpec[];
  screen: { width: number; height: number; at: number; inward: number };
  ponds?: { at: number; inward: number; length: number; width: number }[];
  landmarks?: { type: 'bigTree'; name: string; at: number; inward: number }[];
  surroundings: 'city' | 'hills' | 'mountains' | 'sea';
  /** For 'sea': on which side of the course the sea lies ('back': beyond the back straight). */
  seaSide?: 'back' | 'home';
}

export interface VenueContext {
  /** The course the stands face (its home straight). */
  main: RaceCourse;
  /** The other courses of the venue (drawn with surfaces and rails). */
  others: RaceCourse[];
  /** The race's own course laid out like the others: things in the infield stand inside it as well (a dirt course runs inside the turf one at 中山). */
  own: RaceCourse;
  facilities: FacilitySpec;
}

export type Frame = { pos: Vector3; fwd: Vector3; out: Vector3; up: Vector3 };

/**
 * The venue around a race: the A (or only) course of every other part of the venue, and the
 * course the stands face. `race` is the race's course data (its own part is not drawn twice).
 */
export function venueContext(courses: readonly { key: string; variant: string; data: CourseData }[], facilities: FacilitySpec, race: CourseData): VenueContext {
  const base = courses.filter((c) => c.variant === 'A' || c.variant === '');
  const raceKey = courses.find((c) => c.data.id === race.id)?.key;
  const mk = (d: CourseData) => new RaceCourse(d, 1, 'good');
  const mainData = base.find((c) => c.key === facilities.along)?.data;
  if (!mainData) throw new Error(`venueContext: no course ${facilities.along}`);
  return {
    main: mk(mainData),
    others: base.filter((c) => c.key !== raceKey).map((c) => mk(c.data)),
    own: mk(base.find((c) => c.key === raceKey)?.data ?? race),
    facilities,
  };
}

const mat = (hex: string, rough: number, metal = 0, name = '') => {
  const m = new MeshStandardMaterial({ color: new Color(hex), roughness: rough, metalness: metal });
  m.name = name;
  return m;
};

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/** Frame on a course at loop coordinate s and lane (outward: lane +1). */
export function courseFrame(rc: RaceCourse, s: number, lane: number): Frame {
  const L = rc.geometry.length;
  const ss = rc.geometry.open ? Math.max(0, Math.min(L, s)) : ((s % L) + L) % L;
  const el = rc.elevationAt(ss);
  const p = rc.geometry.pose(ss, lane, el);
  const q = rc.geometry.pose(ss, lane + 1, el).position;
  return {
    pos: new Vector3(p.position.x, p.position.y, p.position.z),
    fwd: new Vector3(Math.cos(p.heading), 0, -Math.sin(p.heading)),
    out: new Vector3(q.x - p.position.x, 0, q.z - p.position.z).normalize(),
    up: new Vector3(0, 1, 0),
  };
}

/** A box spanning [f0,f1] forward, [y0,y1] up and [o0,o1] outward from a frame. */
export function frameBox(fr: Frame, f0: number, f1: number, y0: number, y1: number, o0: number, o1: number): BufferGeometry {
  const g = new BoxGeometry(Math.abs(f1 - f0), Math.abs(y1 - y0), Math.abs(o1 - o0));
  const m = new Matrix4().makeBasis(fr.fwd, fr.up, fr.out);
  m.setPosition(fr.pos.clone().addScaledVector(fr.fwd, (f0 + f1) / 2).addScaledVector(fr.up, (y0 + y1) / 2).addScaledVector(fr.out, (o0 + o1) / 2));
  // (fwd, up, out) is left-handed on one side of the track: mirror the (symmetric) box's depth
  // axis so the basis keeps its handedness and the faces their winding
  if (m.determinant() < 0) m.multiply(new Matrix4().makeScale(1, 1, -1));
  g.applyMatrix4(m);
  return g;
}

/** The stands along the main course's home straight, with spectators. */
export function buildStands(ctx: VenueContext, crowdShare: number, crowd: (seated: { fr: Frame; f: number; y: number; o: number }[], standing: { fr: Frame; f: number; o: number }[], rand: () => number) => Group, textures: VenueTextures | null = null): Group {
  if (textures) {
    // with the venue textures: photographic facade, roof truss, concrete and spectators (Stands.ts)
    const sb = buildStandStructures(ctx, textures, crowdShare);
    sb.group.add(buildCrowdCards(sb, textures, crowdShare, rng(23)));
    return sb.group;
  }
  const g = new Group();
  g.name = 'grandstand';
  const rc = ctx.main;
  const goal = rc.data.finishLine;
  const parts: Record<'concrete' | 'seat' | 'glass' | 'roof' | 'steel', BufferGeometry[]> = { concrete: [], seat: [], glass: [], roof: [], steel: [] };
  const seated: { fr: Frame; f: number; y: number; o: number }[] = [];
  const standing: { fr: Frame; f: number; o: number }[] = [];
  const rand = rng(11);
  const step = 6;
  const tones: { concrete: string; seat: string }[] = [];
  for (const st of ctx.facilities.stands) {
    tones.push({ concrete: st.tone ?? '#cfccc4', seat: st.seats ?? '#2d6a52' });
    const lane = rc.width + (st.setback ?? 12);
    const DEPTH = 0.85;
    // seats rise to about 40 % of the building's height
    const rise = (st.height * 0.4) / Math.max(1, st.tiers);
    const front = 1.4; // front wall
    const back = st.tiers * DEPTH;
    const bDepth = Math.max(12, st.height * 0.45);
    for (let a = st.from; a < st.to; a += step) {
      const fr = courseFrame(rc, goal + a, lane);
      const w0 = -0.02;
      const w1 = Math.min(step, st.to - a) + 0.02;
      parts.concrete.push(frameBox(fr, w0, w1, -0.2, 0.12, -(st.setback ?? 12) + 1, 0)); // apron to the rail
      parts.concrete.push(frameBox(fr, w0, w1, 0, front, 0, 0.5));
      for (let i = 0; i < st.tiers; i++) {
        const o0 = 0.5 + i * DEPTH;
        const y1 = front + (i + 1) * rise;
        parts.concrete.push(frameBox(fr, w0, w1, 0, y1, o0, o0 + DEPTH));
        parts.seat.push(frameBox(fr, w0 + 0.15, w1 - 0.15, y1, y1 + 0.38, o0 + 0.45, o0 + 0.8));
        for (let f = 0.3; f < w1; f += 0.62) if (rand() < 0.97) seated.push({ fr, f, y: y1 + 0.32, o: o0 + 0.5 });
      }
      const b0 = 0.5 + back;
      // the building: glazed floors on its front
      parts.concrete.push(frameBox(fr, w0, w1, 0, st.height, b0, b0 + bDepth));
      const top = st.height;
      const fh = Math.min(4.2, (top - (front + st.tiers * rise)) / Math.max(1, st.floors));
      for (let fl = 0; fl < st.floors; fl++) {
        const y = front + st.tiers * rise + 0.6 + fl * fh;
        if (y + fh > top - 0.5) break;
        parts.glass.push(frameBox(fr, w0, w1, y, y + fh * 0.72, b0 - 0.25, b0));
      }
      // roofs: the shapes differ between venues
      if (st.roof === 'cantilever') {
        // a sloping roof from the building's top out over the seats, on columns at the back
        const n = 6;
        for (let k = 0; k < n; k++) {
          const oA = b0 + bDepth - ((b0 + bDepth - 2) * k) / n;
          const oB = b0 + bDepth - ((b0 + bDepth - 2) * (k + 1)) / n;
          const yA = top + 1.5 - (2.5 * k) / n;
          parts.roof.push(frameBox(fr, w0, w1, yA, yA + 0.5, Math.min(oA, oB), Math.max(oA, oB)));
        }
        if (Math.round((a - st.from) / step) % 3 === 0) parts.steel.push(frameBox(fr, 0, 0.6, top, top + 1.6, b0 - 0.3, b0 + 0.3));
      } else if (st.roof === 'flat') {
        parts.roof.push(frameBox(fr, w0, w1, top, top + 0.8, b0 - 4, b0 + bDepth));
      } else if (st.roof === 'hat') {
        // a pitched roof over the building: two slopes up to a ridge (ツインハット)
        const span = bDepth + 6;
        const ridge = Math.max(6, span * 0.32);
        const n = 8;
        for (let k = 0; k < n; k++) {
          const t0 = k / n;
          const y = top + ridge * (1 - Math.abs(2 * (t0 + 0.5 / n) - 1));
          parts.roof.push(frameBox(fr, w0, w1, y, y + 0.7, b0 - 3 + span * t0, b0 - 3 + span * (t0 + 1 / n) + 0.3));
        }
      } else if (st.roof === 'arch') {
        // a curved roof over seats and building
        const span = b0 + bDepth;
        for (let k = 0; k < 8; k++) {
          const o0 = (span * k) / 8;
          const t = (k + 0.5) / 8;
          const y = top + 4 * Math.sin(Math.PI * t);
          parts.roof.push(frameBox(fr, w0, w1, y, y + 0.5, o0, o0 + span / 8 + 0.2));
        }
        if (Math.round((a - st.from) / step) % 4 === 0) parts.steel.push(frameBox(fr, 0, 0.5, 0, top + 2, 1.2, 1.7));
      }
      for (let f = 0.4; f < w1; f += 0.75) {
        for (let o = -(st.setback ?? 12) + 2; o < -0.5; o += 0.9) {
          if (rand() < 0.5 * crowdShare) standing.push({ fr, f: f + (rand() - 0.5) * 0.3, o: o + (rand() - 0.5) * 0.4 });
        }
      }
    }
    // end walls
    for (const a of [st.from, st.to]) {
      const fr = courseFrame(rc, goal + a, lane);
      parts.concrete.push(frameBox(fr, -0.4, 0.4, 0, st.height, 0, 0.5 + st.tiers * DEPTH + bDepth));
    }
  }
  const tone = tones[0] ?? { concrete: '#cfccc4', seat: '#2d6a52' };
  const mats = {
    concrete: mat(tone.concrete, 0.88, 0, 'standConcrete'),
    seat: mat(tone.seat, 0.6, 0, 'standSeat'),
    glass: mat('#2f4352', 0.12, 0.6, 'standGlass'),
    roof: mat('#ecebe7', 0.55, 0.1, 'standRoof'),
    steel: mat('#8f969c', 0.35, 0.8, 'standSteel'),
  };
  for (const k of Object.keys(parts) as (keyof typeof parts)[]) {
    if (!parts[k].length) continue;
    const m = new Mesh(mergeGeometries(parts[k]), mats[k]);
    m.name = `stand-${k}`;
    m.castShadow = false;
    m.receiveShadow = true;
    g.add(m);
  }
  g.add(crowd(seated.filter(() => rand() < 0.75 * crowdShare), standing, rand));
  return g;
}

/** Innermost lane of the venue at the main course's coordinate (inside every course). */
function innermostLane(ctx: VenueContext, s: number): number {
  const fr = courseFrame(ctx.main, s, 0);
  let lane = 0;
  for (const o of [...ctx.others, ctx.own]) {
    // how far inside the main rail the other course's rail is, near this point
    let best = Infinity;
    for (let t = 0; t < o.geometry.length; t += 10) {
      const p = o.geometry.pose(t, 0).position;
      const d = Math.hypot(p.x - fr.pos.x, p.z - fr.pos.z);
      if (d < best) best = d;
    }
    if (best < 120) lane = Math.min(lane, -best);
  }
  return lane;
}

/**
 * The big screen in the infield, facing the stands (Phase 10-D: on a steel truss like the venue's real
 * ones — chords, struts and four braced legs — with a display of dark pixels and a glow).
 */
export function buildBigScreen(ctx: VenueContext): Group {
  const g = new Group();
  g.name = 'screen';
  const sc = ctx.facilities.screen;
  const s = ctx.main.data.finishLine + sc.at;
  const fr = courseFrame(ctx.main, s, innermostLane(ctx, s) - sc.inward);
  const legH = 6;
  const W = sc.width;
  const H = sc.height;
  const steel: BufferGeometry[] = [];
  const b = (f0: number, f1: number, y0: number, y1: number, o0: number, o1: number) => steel.push(frameBox(fr, f0, f1, y0, y1, o0, o1));
  // chords (top and bottom of the frame), a strut every 4 m, and a walkway behind the top
  b(-W / 2 - 1, W / 2 + 1, legH, legH + 0.45, -1.4, -0.4);
  b(-W / 2 - 1, W / 2 + 1, legH + H + 1.6, legH + H + 2, -1.4, -0.4);
  b(-W / 2 - 1, W / 2 + 1, legH + H + 0.2, legH + H + 0.5, -1.4, -0.4);
  for (let f = -W / 2 - 1; f <= W / 2 + 1; f += 4) b(f - 0.12, f + 0.12, legH, legH + H + 2, -1.4, -0.4);
  // the legs: four columns each side with horizontal braces every 1.5 m
  for (const lf of [-W / 3, W / 3]) {
    for (const df of [-0.7, 0.7]) for (const dz of [-1.6, -0.5]) b(lf + df - 0.1, lf + df + 0.1, 0, legH, dz - 0.1, dz + 0.1);
    for (let y = 0.8; y < legH; y += 1.5) {
      b(lf - 0.8, lf + 0.8, y, y + 0.12, -1.7, -1.5);
      b(lf - 0.8, lf + 0.8, y, y + 0.12, -0.6, -0.4);
      b(lf - 0.8, lf - 0.6, y, y + 0.12, -1.7, -0.4);
      b(lf + 0.6, lf + 0.8, y, y + 0.12, -1.7, -0.4);
    }
  }
  const frame = new Mesh(mergeGeometries(steel), mat('#7d848a', 0.45, 0.6, 'screenFrame'));
  const panel = new Mesh(frameBox(fr, -W / 2, W / 2, legH + 0.5, legH + 0.5 + H, 0, 0.35), mat('#0e1a24', 0.18, 0.2, 'screenPanel'));
  const pm = panel.material as MeshStandardMaterial;
  pm.emissive = new Color('#1b3a52');
  pm.emissiveIntensity = 0.7;
  // a pixel grid and a soft glow from the middle, so the display reads as lit LEDs, not a black slab
  pm.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPx; varying vec3 vPn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPx = uv; vPn = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vPx; varying vec3 vPn;').replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
       vec2 g = fract(vPx * vec2(${Math.round(W * 4)}.0, ${Math.round(H * 4)}.0));
       float px = smoothstep(0.0, 0.18, min(g.x, g.y)) * 0.55 + 0.45;
       float glow = 1.0 - 0.55 * length(vPx - 0.5);
       totalEmissiveRadiance *= px * glow * (0.8 + 0.6 * vPx.y);`,
    );
  };
  pm.customProgramCacheKey = () => 'screen-led-v1';
  g.add(frame, panel);
  return g;
}

/**
 * The paddock behind the main stand (Phase 10-D, after the venue images of a paddock): an oval lawn with a
 * gravel walkway, a white rail on posts, a clump of trees in the middle and an entrance gate beside it.
 * Where it stands is estimated (behind the stand's middle); seen from the aerial and rear cameras.
 */
export function buildPaddock(ctx: VenueContext, ground: (x: number, z: number) => number): Group {
  const g = new Group();
  g.name = 'paddock';
  const rc = ctx.main;
  const st = ctx.facilities.stands.reduce((a, b) => (b.height > a.height ? b : a));
  const setback = st.setback ?? 12;
  const behind = 0.5 + st.tiers * 0.85 + Math.max(12, st.height * 0.45) + 58;
  const fr = courseFrame(rc, rc.data.finishLine + (st.from + st.to) / 2, rc.width + setback + behind);
  const cx = fr.pos.x;
  const cz = fr.pos.z;
  const y0 = ground(cx, cz) + 0.06;
  const ax = 34;
  const bz = 21;
  // the lawn and the walkway round it, as flat meshes in the stand's frame (long axis along the home straight)
  const toWorld = (u: number, v: number, y: number) => new Vector3(cx + fr.fwd.x * u + fr.out.x * v, y, cz + fr.fwd.z * u + fr.out.z * v);
  const ring = (rx: number, rz: number, n = 56) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * rx, Math.sin((i / n) * Math.PI * 2) * rz] as const);
  const flat = (outer: readonly (readonly [number, number])[], inner: readonly (readonly [number, number])[] | null, y: number): BufferGeometry => {
    const pos: number[] = [];
    const idx: number[] = [];
    const n = outer.length;
    outer.forEach(([u, v]) => pos.push(...toWorld(u, v, y).toArray()));
    if (inner) {
      inner.forEach(([u, v]) => pos.push(...toWorld(u, v, y).toArray()));
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        idx.push(i, n + i, j, j, n + i, n + j);
      }
    } else {
      pos.push(...toWorld(0, 0, y).toArray());
      for (let i = 0; i < n; i++) idx.push(n, i, (i + 1) % n);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    // all faces up (the winding depends on which way the frame is handed)
    const nrm = geo.getAttribute('normal');
    if (nrm.getY(0) < 0) {
      const ix = geo.getIndex()!;
      for (let i = 0; i < ix.count; i += 3) {
        const t = ix.getX(i + 1);
        ix.setX(i + 1, ix.getX(i + 2));
        ix.setX(i + 2, t);
      }
      geo.computeVertexNormals();
    }
    return geo;
  };
  const lawn = new Mesh(flat(ring(ax - 4, bz - 4), null, y0), mat('#5f8240', 0.95, 0, 'paddockLawn'));
  const walk = new Mesh(flat(ring(ax, bz), ring(ax - 4, bz - 4), y0 + 0.02), mat('#c2b393', 0.95, 0, 'paddockWalk'));
  lawn.receiveShadow = walk.receiveShadow = true;
  // a white rail (two tubes) on posts all round
  const rails: BufferGeometry[] = [];
  for (const [h, r] of [[1.05, 0.05], [0.55, 0.035]] as const) {
    const curve = ring(ax + 0.6, bz + 0.6, 48).map(([u, v]) => toWorld(u, v, y0 + h));
    const path = new CatmullRomCurve3(curve, true);
    rails.push(new TubeGeometry(path, 96, r, 6, true));
  }
  for (const [u, v] of ring(ax + 0.6, bz + 0.6, 48)) rails.push(new CylinderGeometry(0.05, 0.05, 1.1, 6).translate(0, 0.55, 0).translate(toWorld(u, v, y0).x, y0, toWorld(u, v, y0).z));
  const rail = new Mesh(mergeGeometries(rails), mat('#f4f4f0', 0.45, 0, 'paddockRail'));
  // trees in the middle
  const rand = rng(41);
  const spots: Vector3[] = [];
  for (let i = 0; i < 9; i++) {
    const a = rand() * Math.PI * 2;
    const r = rand() * 0.7;
    spots.push(toWorld(Math.cos(a) * (ax - 9) * r, Math.sin(a) * (bz - 9) * r, y0));
  }
  g.add(lawn, walk, rail, ...treeMeshes(spots, rand, { conifer: 0.1, detail: 0 }));
  // the entrance gate: two stone-faced pillars, a beam and a sign, on the walkway's long side facing the stand
  const gate: BufferGeometry[] = [];
  const gf = courseFrame(rc, rc.data.finishLine + (st.from + st.to) / 2 + 55, rc.width + setback + behind - 28);
  gf.pos.y = ground(gf.pos.x, gf.pos.z);
  for (const f of [-4.5, 4.5]) gate.push(frameBox(gf, f - 0.7, f + 0.7, 0, 5.4, -0.7, 0.7));
  gate.push(frameBox(gf, -5.6, 5.6, 5.4, 6.4, -0.9, 0.9));
  gate.push(frameBox(gf, -3.5, 3.5, 6.4, 7.6, -0.25, 0.25));
  const gateMesh = new Mesh(mergeGeometries(gate), mat('#d8d3c6', 0.8, 0, 'paddockGate'));
  gateMesh.castShadow = true;
  g.add(gateMesh);
  return g;
}

/** The judges' tower by the finish post (Phase 10-D, after the venue images): a steel lattice mast under a glazed cab with a small roof. */
export function buildJudgeTower(ctx: VenueContext): Group {
  const g = new Group();
  g.name = 'judgeTower';
  const rc = ctx.main;
  // inside every course (the dirt course of 中山 runs inside the turf one: a tower 4.5 m inside the turf rail stood on it)
  const fr = courseFrame(rc, rc.data.finishLine, innermostLane(ctx, rc.data.finishLine) - 4.5);
  const steel: BufferGeometry[] = [];
  const glass: BufferGeometry[] = [];
  const b = (f0: number, f1: number, y0: number, y1: number, o0: number, o1: number, to = steel) => to.push(frameBox(fr, f0, f1, y0, y1, o0, o1));
  b(-1.6, 1.6, 0, 0.25, -1.6, 1.6); // platform
  for (const f of [-1.1, 1.1]) for (const o of [-1.1, 1.1]) b(f - 0.1, f + 0.1, 0.25, 6.4, o - 0.1, o + 0.1);
  for (let y = 0.8; y < 6.2; y += 1.2) {
    b(-1.2, 1.2, y, y + 0.08, -1.2, -1.0);
    b(-1.2, 1.2, y, y + 0.08, 1.0, 1.2);
    b(-1.2, -1.0, y, y + 0.08, -1.2, 1.2);
    b(1.0, 1.2, y, y + 0.08, -1.2, 1.2);
  }
  b(-1.8, 1.8, 6.4, 6.6, -1.8, 1.8); // the cab's floor and rail
  b(-1.8, 1.8, 6.6, 7.6, 1.6, 1.8);
  b(-1.8, 1.8, 6.6, 7.6, -1.8, -1.6);
  b(-1.8, -1.6, 6.6, 7.6, -1.8, 1.8);
  b(1.6, 1.8, 6.6, 7.6, -1.8, 1.8);
  b(-2.0, 2.0, 8.4, 8.6, -2.0, 2.0); // roof
  b(-0.6, 0.6, 8.6, 8.9, -0.6, 0.6);
  // the glazing of the cab, facing the finish line across the track
  b(-1.7, 1.7, 7.6, 8.4, -1.7, 1.7, glass);
  const mesh = new Mesh(mergeGeometries(steel), mat('#aab0b5', 0.4, 0.5, 'judgeSteel'));
  const cab = new Mesh(mergeGeometries(glass), mat('#2d4358', 0.1, 0.7, 'judgeGlass'));
  mesh.castShadow = cab.castShadow = true;
  g.add(mesh, cab);
  return g;
}

export function pondShapes(ctx: VenueContext): { x: number; z: number; fx: number; fz: number; ox: number; oz: number; rx: number; rz: number }[] {
  return (ctx.facilities.ponds ?? []).map((p) => {
    const s = ctx.main.data.finishLine + p.at;
    const fr = courseFrame(ctx.main, s, innermostLane(ctx, s) - p.inward);
    return { x: fr.pos.x, z: fr.pos.z, fx: fr.fwd.x, fz: fr.fwd.z, ox: fr.out.x, oz: fr.out.z, rx: p.length / 2, rz: p.width / 2 };
  });
}

/** Infield ponds (Kyoto's lake and others): a water surface with a bank, on levelled ground. */
export function buildPonds(ctx: VenueContext, ground: (x: number, z: number) => number): Group {
  const g = new Group();
  g.name = 'ponds';
  const water = new MeshStandardMaterial({ color: new Color('#3d5d6e'), roughness: 0.08, metalness: 0.3 });
  water.name = 'pondWater';
  const bank = mat('#7d7461', 0.95, 0, 'pondBank');
  for (const p of ctx.facilities.ponds ?? []) {
    const s = ctx.main.data.finishLine + p.at;
    const fr = courseFrame(ctx.main, s, innermostLane(ctx, s) - p.inward);
    // an ellipse laid on the ground (the ground is a smooth field; the water follows it)
    const ellipse = (rx: number, rz: number, lift: number) => {
      const RINGS = 10;
      const SEG = 64;
      const pos: number[] = [];
      const idx: number[] = [];
      const right = fr.fwd;
      const side = fr.out;
      for (let r = 0; r <= RINGS; r++) {
        for (let k = 0; k < SEG; k++) {
          const a = (k / SEG) * Math.PI * 2;
          const x = fr.pos.x + right.x * Math.cos(a) * rx * (r / RINGS) + side.x * Math.sin(a) * rz * (r / RINGS);
          const z = fr.pos.z + right.z * Math.cos(a) * rx * (r / RINGS) + side.z * Math.sin(a) * rz * (r / RINGS);
          pos.push(x, ground(x, z) + lift, z);
          if (r < RINGS) {
            const i0 = r * SEG + k;
            const i1 = r * SEG + ((k + 1) % SEG);
            idx.push(i0, i0 + SEG, i1, i1, i0 + SEG, i1 + SEG);
          }
        }
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      // face up whichever way the frame turns
      const n = geo.getAttribute('normal');
      let up = 0;
      for (let i = 0; i < n.count; i++) up += n.getY(i);
      if (up < 0) {
        idx.reverse();
        geo.setIndex(idx);
        geo.computeVertexNormals();
      }
      return geo;
    };
    const mw = new Mesh(ellipse(p.length / 2, p.width / 2, 0.3), water);
    const mb = new Mesh(ellipse(p.length / 2 + 4, p.width / 2 + 4, 0.22), bank);
    mw.receiveShadow = mb.receiveShadow = true;
    g.add(mb, mw);
  }
  return g;
}

/** Landmarks: a big tree (東京の大ケヤキ). */
export function buildLandmarks(ctx: VenueContext, ground: (x: number, z: number) => number): Group {
  const g = new Group();
  g.name = 'landmarks';
  for (const l of ctx.facilities.landmarks ?? []) {
    const s = ctx.main.data.finishLine + l.at;
    const fr = courseFrame(ctx.main, s, innermostLane(ctx, s) - l.inward);
    const y = ground(fr.pos.x, fr.pos.z);
    const trunk = new Mesh(new CylinderGeometry(0.9, 1.4, 14, 10).translate(0, 7, 0), mat('#4b3a2a', 0.9, 0, 'bigTreeTrunk'));
    trunk.position.set(fr.pos.x, y, fr.pos.z);
    const lumps = [
      [0, 0, 0, 9],
      [6, -2, 3, 7],
      [-6, -1.5, -3, 7.5],
      [2, 4, -4, 6.5],
      [-3, 3, 5, 6],
    ].map(([x, yy, z, r]) => new IcosahedronGeometry(r!, 1).translate(x!, yy!, z!));
    const crown = new Mesh(mergeGeometries(lumps), mat('#3f5e2f', 0.9, 0, 'bigTreeCrown'));
    crown.position.set(fr.pos.x, y + 20, fr.pos.z);
    crown.name = l.name;
    g.add(trunk, crown);
  }
  return g;
}

/**
 * What lies around the venue: a city (blocks of buildings), hills, high mountains on one side,
 * or the sea beyond the back straight. Replaces the generic ring of hills.
 */
export function buildSurroundings(ctx: VenueContext, bounds: { cx: number; cz: number; r: number }, ground: (x: number, z: number) => number): Group {
  const g = new Group();
  g.name = 'surroundings';
  const kind = ctx.facilities.surroundings;
  const rand = rng(kind.length * 31 + Math.round(bounds.r));
  if (kind === 'city') {
    const geos: BufferGeometry[] = [];
    for (let i = 0; i < 260; i++) {
      const a = rand() * Math.PI * 2;
      const r = bounds.r + 450 + rand() * 900;
      const w = 20 + rand() * 50;
      const h = 8 + rand() * (rand() < 0.15 ? 70 : 25);
      const b = new BoxGeometry(w, h, 15 + rand() * 40);
      b.rotateY(rand() * Math.PI);
      b.translate(bounds.cx + Math.cos(a) * r, h / 2 - 2, bounds.cz + Math.sin(a) * r);
      geos.push(b);
    }
    const m = new Mesh(mergeGeometries(geos), mat('#a9aeb3', 0.9, 0, 'cityBlocks'));
    m.castShadow = false;
    g.add(m);
  }
  // a ring of hills; higher where the venue has mountains
  const seg = 160;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const near = new Color('#4f6a4a');
  const far = new Color(kind === 'mountains' ? '#6f7f93' : '#7d8fa3');
  const ph = [rand() * 6, rand() * 6, rand() * 6];
  // beyond the back straight (what the stands look out on): mountains rise there, the sea lies there
  const main = ctx.main;
  const backFr = courseFrame(main, main.data.finishLine + main.geometry.length / 2, 0);
  const away = ctx.facilities.seaSide === 'home' ? backFr.out.clone().negate() : backFr.out.clone();
  const peakDir = Math.atan2(backFr.out.z, backFr.out.x) + (rand() - 0.5) * 0.8;
  const seaDir = Math.atan2(away.z, away.x);
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    let hgt = 40 + 55 * (0.5 + 0.5 * Math.sin(a * 3 + ph[0]!)) * (0.6 + 0.4 * Math.sin(a * 7 + ph[1]!)) + 18 * Math.sin(a * 17 + ph[2]!);
    if (kind === 'mountains') hgt = hgt * 1.6 + 380 * Math.max(0, Math.cos(a - peakDir)) ** 3;
    if (kind === 'city') hgt *= 0.5;
    if (kind === 'sea') hgt *= 1 - 0.95 * Math.max(0, Math.cos(a - seaDir)) ** 0.5;
    for (const [r, y, c] of [[bounds.r + 1100, -5, near], [bounds.r + (kind === 'mountains' ? 1900 : 1500), Math.max(10, hgt), far]] as const) {
      pos.push(bounds.cx + Math.cos(a) * r, y, bounds.cz + Math.sin(a) * r);
      col.push(c.r, c.g, c.b);
    }
    if (i < seg) {
      const k = i * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const hills = new BufferGeometry();
  hills.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  hills.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  hills.setIndex(idx);
  hills.computeVertexNormals();
  const hm = new MeshStandardMaterial({ vertexColors: true, roughness: 1, side: DoubleSide });
  hm.name = 'hills';
  const hillMesh = new Mesh(hills, hm);
  hillMesh.name = 'hills';
  g.add(hillMesh);
  if (kind === 'sea') {
    // the sea beyond the back straight: from a little behind the course out to the hills
    const from = bounds.r + 120;
    const depth = 2200;
    const centre = new Vector3(bounds.cx, 0, bounds.cz).addScaledVector(away, from + depth / 2);
    const edge = new Vector3(bounds.cx, 0, bounds.cz).addScaledVector(away, from);
    const sea = new PlaneGeometry(5000, depth, 1, 1);
    sea.rotateX(-Math.PI / 2);
    sea.rotateY(-Math.atan2(away.z, away.x) + Math.PI / 2);
    sea.translate(centre.x, ground(edge.x, edge.z) + 0.4, centre.z);
    const water = new MeshStandardMaterial({ color: new Color('#2f5871'), roughness: 0.12, metalness: 0.25 });
    water.name = 'sea';
    const sm = new Mesh(sea, water);
    sm.name = 'sea';
    g.add(sm);
  }
  return g;
}

/** Is a ground point out on the sea (no trees there)? */
export function atSea(ctx: VenueContext, bounds: { cx: number; cz: number; r: number }, x: number, z: number): boolean {
  if (ctx.facilities.surroundings !== 'sea') return false;
  const backFr = courseFrame(ctx.main, ctx.main.data.finishLine + ctx.main.geometry.length / 2, 0);
  const away = ctx.facilities.seaSide === 'home' ? backFr.out.clone().negate() : backFr.out;
  return (x - bounds.cx) * away.x + (z - bounds.cz) * away.z > bounds.r + 100;
}

/** A mesh of lumps with the shared vertices welded and jittered by position, so the crown is round but not smooth like a ball. */
function organic(g: BufferGeometry, amount: number): BufferGeometry {
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const w = mergeVertices(g);
  const pos = w.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
    const j = 1 + amount * ((h - Math.floor(h)) - 0.5) * 2;
    pos.setXYZ(i, x * j, y * j, z * j);
  }
  w.computeVertexNormals();
  return w;
}

/** The foliage material: clumps of leaves from a hashed grid in the crown's own space, darker towards the underside. */
function foliageMaterial(name: string): MeshStandardMaterial {
  const m = mat('#ffffff', 0.92, 0, name);
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTp = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTp;\nfloat lh(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }').replace(
      '#include <color_fragment>',
      `#include <color_fragment>
       float lc = lh(floor(vTp * 5.0)) * 0.6 + lh(floor(vTp * 11.0)) * 0.4;
       diffuseColor.rgb *= (0.7 + 0.55 * lc) * mix(0.6, 1.12, clamp(vTp.y * 0.55 + 0.55, 0.0, 1.0));`,
    );
  };
  m.customProgramCacheKey = () => 'foliage-v1';
  return m;
}

/**
 * Instanced trees at the given spots (on the ground): broadleaf trees (a crown of seven jittered lumps)
 * and, for the share `conifer`, conifers (stacked cones, darker). Foliage is lit with leaf clumps in the shader.
 */
export function treeMeshes(spots: Vector3[], rand: () => number, opt: { conifer?: number; detail?: 0 | 1 } = {}): InstancedMesh[] {
  const detail = opt.detail ?? 1;
  const broad: Vector3[] = [];
  const cone: Vector3[] = [];
  for (const p of spots) (rand() < (opt.conifer ?? 0) ? cone : broad).push(p);
  const out: InstancedMesh[] = [];
  const m = new Matrix4();
  const c = new Color();
  const q = new Quaternion();
  const y = new Vector3(0, 1, 0);
  const trunk = new CylinderGeometry(0.25, 0.35, 1, 6);
  trunk.translate(0, 0.5, 0);
  const trunks = new InstancedMesh(trunk, mat('#4b3a2a', 0.9, 0, 'treeTrunk'), Math.max(1, broad.length));
  trunks.count = broad.length;
  if (broad.length) {
    const lumps = [
      [0, 0, 0, 1],
      [0.62, -0.18, 0.2, 0.72],
      [-0.55, -0.2, -0.35, 0.74],
      [0.1, 0.5, -0.1, 0.66],
      [-0.3, 0.1, 0.55, 0.6],
      [0.35, 0.15, -0.55, 0.58],
      [0.0, -0.35, 0.0, 0.8],
    ].map(([x, yy, z, r]) => new IcosahedronGeometry(r!, detail).translate(x!, yy!, z!));
    const crown = organic(mergeGeometries(lumps), 0.07);
    const crowns = new InstancedMesh(crown, foliageMaterial('treeCrown'), broad.length);
    broad.forEach((p, i) => {
      const h = 6 + rand() * 9;
      const w = 3 + rand() * 3.5;
      q.identity();
      trunks.setMatrixAt(i, m.compose(p, q, new Vector3(1, h * 0.45, 1)));
      q.setFromAxisAngle(y, rand() * 6.28);
      crowns.setMatrixAt(i, m.compose(p.clone().setY(p.y + h * 0.45 + w * 0.7), q, new Vector3(w, w * (0.9 + rand() * 0.5), w)));
      crowns.setColorAt(i, c.setHSL(0.22 + rand() * 0.09, 0.38 + rand() * 0.22, 0.2 + rand() * 0.11));
    });
    crowns.castShadow = false;
    out.push(crowns);
  }
  if (cone.length) {
    // four stacked cones, wide at the bottom
    const tiers = [
      [0, 0.0, 1.0, 1.5],
      [0, 0.8, 0.8, 1.4],
      [0, 1.55, 0.6, 1.3],
      [0, 2.25, 0.38, 1.2],
    ].map(([, yy, r, h]) => new CylinderGeometry(0.0, r!, h!, 9, 1).translate(0, yy! + h! / 2, 0));
    const tree = organic(mergeGeometries(tiers.map((t) => t.toNonIndexed())), 0.05);
    const cones = new InstancedMesh(tree, foliageMaterial('treeConifer'), cone.length);
    cone.forEach((p, i) => {
      const h = 7 + rand() * 9;
      const w = h * (0.32 + rand() * 0.08);
      q.setFromAxisAngle(y, rand() * 6.28);
      cones.setMatrixAt(i, m.compose(p.clone().setY(p.y + 0.8), q, new Vector3(w, h / 3.6, w)));
      cones.setColorAt(i, c.setHSL(0.34 + rand() * 0.07, 0.36 + rand() * 0.16, 0.13 + rand() * 0.07));
    });
    cones.castShadow = false;
    out.push(cones);
  }
  trunks.castShadow = false;
  return broad.length ? [trunks, ...out] : out;
}

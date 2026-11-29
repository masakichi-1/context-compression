import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
  type Texture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { STANDING_CELLS, type VenueTextures } from './EnvAssets';
import { courseFrame, frameBox, type Frame, type StandSpec, type VenueContext } from './Facilities';

/**
 * The stands of a JRA venue with the venue textures (Phase 10-D): glazed floors with balconies
 * (the facade of the user's stand image), a roof with its steel truss seen from underneath and a
 * thick fascia, concrete with a grain, aisle steps, floodlight masts, and the spectators as rows
 * of photographed people (Crowd below). The proportions still come from each venue's data
 * (StandSpec: length, height, tiers, floors, roof), so no two venues' stands are alike.
 */

/** A set of quads (one material): positions, uv in metres of the texture and flat normals. */
class Surf {
  private readonly pos: number[] = [];
  private readonly uv: number[] = [];
  private readonly idx: number[] = [];

  /** Corners p0..p3 in order round the quad; wound so the face looks towards `hint`. */
  quad(p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, uv: [number, number][], hint: Vector3): void {
    const n = new Vector3().subVectors(p1, p0).cross(new Vector3().subVectors(p3, p0));
    const base = this.pos.length / 3;
    [p0, p1, p2, p3].forEach((p, i) => {
      this.pos.push(p.x, p.y, p.z);
      this.uv.push(uv[i]![0], uv[i]![1]);
    });
    if (n.dot(hint) >= 0) this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else this.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }

  get empty(): boolean {
    return this.pos.length === 0;
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

const at = (fr: Frame, f: number, y: number, o: number) => fr.pos.clone().addScaledVector(fr.fwd, f).addScaledVector(fr.up, y).addScaledVector(fr.out, o);

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

const std = (hex: string, rough: number, metal: number, name: string, map?: Texture | null) => {
  const m = new MeshStandardMaterial({ color: new Color(hex), roughness: rough, metalness: metal, ...(map ? { map } : {}) });
  m.name = name;
  return m;
};

/** A material that wraps a texture on every face by its world position (stands are boxes at any heading). */
function triplanar(m: MeshStandardMaterial, tex: Texture, scale: number): MeshStandardMaterial {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTri = { value: tex };
    sh.uniforms.uTriScale = { value: scale };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTwp; varying vec3 vTwn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTwp = (modelMatrix * vec4(position, 1.0)).xyz; vTwn = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTwp; varying vec3 vTwn; uniform sampler2D uTri; uniform float uTriScale;')
      .replace(
        '#include <map_fragment>',
        `vec3 an = abs(normalize(vTwn)); an /= (an.x + an.y + an.z);
         vec3 tri = texture2D(uTri, vTwp.zy * uTriScale).rgb * an.x + texture2D(uTri, vTwp.xz * uTriScale).rgb * an.y + texture2D(uTri, vTwp.xy * uTriScale).rgb * an.z;
         diffuseColor.rgb *= tri * 1.7;`,
      );
  };
  m.customProgramCacheKey = () => 'stand-triplanar-v1';
  return m;
}

/** The roof's profile (o = outward from the rail line, y up), front edge first, as a polyline of its underside. */
function roofProfile(st: StandSpec, b0: number, bDepth: number, top: number): { pts: [number, number][]; thick: number } {
  switch (st.roof) {
    case 'cantilever':
      // from the building's top out over the seats, falling to the front
      return { pts: [[2, top - 1.0], [b0 * 0.45 + 1, top + 0.2], [b0 + bDepth, top + 1.6]], thick: 0.75 };
    case 'flat':
      return { pts: [[b0 - 4, top], [b0 + bDepth, top]], thick: 0.9 };
    case 'hat': {
      const span = bDepth + 6;
      const ridge = Math.max(6, span * 0.32);
      return { pts: [[b0 - 3, top], [b0 - 3 + span / 2, top + ridge], [b0 - 3 + span, top]], thick: 0.8 };
    }
    case 'arch': {
      const span = b0 + bDepth;
      const pts: [number, number][] = [];
      for (let k = 0; k <= 8; k++) pts.push([(span * k) / 8, top + 4 * Math.sin((Math.PI * k) / 8)]);
      return { pts, thick: 0.7 };
    }
    default:
      return { pts: [], thick: 0 };
  }
}

export interface StandBuild {
  group: Group;
  /** Spectator placements, for the crowd builder: seated rows (per tier segment) and standing on the apron. */
  seats: SeatRow[];
  apron: ApronSpot[];
}

export interface SeatRow {
  fr: Frame;
  /** Start along the frame (m), length (m), height of the seat surface (m) and distance out (m). */
  f: number;
  len: number;
  y: number;
  o: number;
  /** The facing of the stand's own tiers (up the slope): the row index counted from the front. */
  tier: number;
  tiers: number;
}
export interface ApronSpot {
  fr: Frame;
  f: number;
  o: number;
}

/** Builds the stands of the venue (everything but the spectators). */
export function buildStandStructures(ctx: VenueContext, tex: VenueTextures, crowdShare: number): StandBuild {
  const g = new Group();
  g.name = 'grandstand';
  const rc = ctx.main;
  const goal = rc.data.finishLine;
  const rand = rng(11);
  const step = 6;
  const parts: Record<'concrete' | 'seat' | 'aisle' | 'steel' | 'lamp', BufferGeometry[]> = { concrete: [], seat: [], aisle: [], steel: [], lamp: [] };
  // each stand has its own facade, glass and roof tints (the other parts are merged for the whole venue)
  const sets = ctx.facilities.stands.map(() => ({ floor: new Surf(), glass: new Surf(), roofTop: new Surf() }));
  const roofUnder = new Surf();
  const seats: SeatRow[] = [];
  const apron: ApronSpot[] = [];
  let tone = { concrete: '#cfccc4', seat: '#2d6a52', glass: '#ffffff', roof: '#ecebe7' };
  let first = true;
  for (const [si, st] of ctx.facilities.stands.entries()) {
    const set = sets[si]!;
    const floorSurf = set.floor;
    const glassSurf = set.glass;
    const roofTop = set.roofTop;
    if (first) tone = { concrete: st.tone ?? tone.concrete, seat: st.seats ?? tone.seat, glass: st.glass ?? tone.glass, roof: st.roofTone ?? tone.roof };
    first = false;
    const setback = st.setback ?? 12;
    const lane = rc.width + setback;
    const DEPTH = 0.85;
    const rise = (st.height * 0.4) / Math.max(1, st.tiers);
    const front = 1.4;
    const back = st.tiers * DEPTH;
    const bDepth = Math.max(12, st.height * 0.45);
    const b0 = 0.5 + back;
    const top = st.height;
    const seatTop = front + st.tiers * rise;
    const floors = Math.max(1, st.floors);
    const fh = Math.min(4.6, (top - seatTop - 0.6) / floors);
    const prof = roofProfile(st, b0, bDepth, top);
    const AISLE = 15; // an aisle of steps every 15 m
    for (let a = st.from; a < st.to; a += step) {
      const a2 = Math.min(st.to, a + step);
      const fr = courseFrame(rc, goal + a, lane);
      const fr2 = courseFrame(rc, goal + a2, lane);
      const w0 = -0.02;
      const w1 = a2 - a + 0.02;
      const side = fr.out;
      const toTrack = fr.out.clone().multiplyScalar(-1);
      // apron and front wall, the tiers (concrete steps with a seat strip each)
      parts.concrete.push(frameBox(fr, w0, w1, -0.2, 0.12, -setback + 1, 0));
      parts.concrete.push(frameBox(fr, w0, w1, 0, front, 0, 0.5));
      const aisleHere = Math.floor((a + 1000) / AISLE) !== Math.floor((a2 + 1000) / AISLE);
      const aisleF = aisleHere ? (Math.ceil((a + 1000) / AISLE) * AISLE - 1000 - a) : -1;
      for (let i = 0; i < st.tiers; i++) {
        const o0 = 0.5 + i * DEPTH;
        const y1 = front + (i + 1) * rise;
        parts.concrete.push(frameBox(fr, w0, w1, 0, y1, o0, o0 + DEPTH));
        parts.seat.push(frameBox(fr, w0 + 0.15, w1 - 0.15, y1, y1 + 0.38, o0 + 0.45, o0 + 0.8));
        if (aisleHere && aisleF > 0.8 && aisleF < w1 - 0.8) parts.aisle.push(frameBox(fr, aisleF - 0.7, aisleF + 0.7, y1, y1 + 0.42, o0, o0 + DEPTH));
        seats.push({ fr, f: 0, len: a2 - a, y: y1, o: o0 + 0.5, tier: i, tiers: st.tiers });
      }
      // the building behind the seats and its glazed floors: the facade photograph, floor by floor, with a
      // projecting slab and mullions between
      parts.concrete.push(frameBox(fr, w0, w1, 0, top, b0, b0 + bDepth));
      for (let fl = 0; fl < floors; fl++) {
        const y = seatTop + 0.6 + fl * fh;
        if (y + fh > top - 0.3) break;
        // the window style of this stand: balconies with seats, curtain glazing, or strip windows in concrete
        const style = st.facade ?? 'mixed';
        const useGlass = style === 'curtain' || style === 'strip' ? true : style === 'balcony' ? fl === floors - 1 && floors > 2 : fl > 0 && (fl % 2 === 1 || fl === floors - 1);
        const surf = useGlass ? glassSurf : floorSurf;
        const strip = style === 'strip';
        const texW = fh * (useGlass ? 5.15 : 4.97) * (strip ? 0.8 : 1);
        const gh = strip ? fh * 0.45 : fh - 0.55;
        const gy = strip ? y + fh * 0.18 : y;
        const o = b0 - 0.03;
        const u0 = a / texW;
        const u1 = a2 / texW;
        // (a strip window shows the middle of the glazed picture: its upper and lower frames are left out)
        const v0 = strip ? 0.28 : 0;
        const v1 = strip ? 0.7 : 1;
        surf.quad(at(fr, 0, gy, o), at(fr2, 0, gy, o), at(fr2, 0, gy + gh, o), at(fr, 0, gy + gh, o), [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], toTrack);
        // the slab above the glass, standing out a little
        parts.concrete.push(frameBox(fr, w0, w1, y + (strip ? fh * 0.78 : gh), y + fh, b0 - 0.5, b0));
        // mullion posts every 8 m
        if (Math.floor(a / 8) !== Math.floor(a2 / 8) || a === st.from) {
          const mf = a === st.from ? 0 : Math.ceil(a / 8) * 8 - a;
          parts.concrete.push(frameBox(fr, mf, mf + 0.35, gy, gy + gh, b0 - 0.35, b0));
        }
      }
      // the back of the building (seen from the paddock side and from the air): bands of windows in the wall
      for (let y = 3.5; y + 2.6 < top - 0.5; y += 4.2) {
        const o = b0 + bDepth + 0.03;
        glassSurf.quad(at(fr, 0, y, o), at(fr2, 0, y, o), at(fr2, 0, y + 2.2, o), at(fr, 0, y + 2.2, o), [[a / 17, 0.28], [a2 / 17, 0.28], [a2 / 17, 0.7], [a / 17, 0.7]], side);
      }
      // the roof: top, underside with the truss, and a thick front edge
      const P = prof.pts;
      for (let k = 0; k < P.length - 1; k++) {
        const [oA, yA] = P[k]!;
        const [oB, yB] = P[k + 1]!;
        const len = Math.hypot(oB - oA, yB - yA);
        const v0 = P.slice(0, k).reduce((s, q, j) => s + Math.hypot(P[j + 1]![0] - q[0], P[j + 1]![1] - q[1]), 0);
        const uA = a / 9;
        const uB = a2 / 9;
        roofUnder.quad(at(fr, 0, yA, oA), at(fr2, 0, yA, oA), at(fr2, 0, yB, oB), at(fr, 0, yB, oB), [[uA, v0 / 9], [uB, v0 / 9], [uB, (v0 + len) / 9], [uA, (v0 + len) / 9]], new Vector3(0, -1, 0));
        roofTop.quad(at(fr, 0, yA + prof.thick, oA), at(fr2, 0, yA + prof.thick, oA), at(fr2, 0, yB + prof.thick, oB), at(fr, 0, yB + prof.thick, oB), [[a / 6, v0 / 6], [a2 / 6, v0 / 6], [a2 / 6, (v0 + len) / 6], [a / 6, (v0 + len) / 6]], new Vector3(0, 1, 0));
      }
      if (P.length) {
        // front edge (towards the track) and the two ends
        const [o0, y0] = P[0]!;
        roofTop.quad(at(fr, 0, y0, o0), at(fr2, 0, y0, o0), at(fr2, 0, y0 + prof.thick, o0), at(fr, 0, y0 + prof.thick, o0), [[0, 0], [1, 0], [1, 1], [0, 1]], toTrack);
        const [oL, yL] = P[P.length - 1]!;
        roofTop.quad(at(fr, 0, yL, oL), at(fr2, 0, yL, oL), at(fr2, 0, yL + prof.thick, oL), at(fr, 0, yL + prof.thick, oL), [[0, 0], [1, 0], [1, 1], [0, 1]], side);
      }
      // floodlight masts along the roof's front edge every 42 m
      if (P.length && Math.floor(a / 42) !== Math.floor(a2 / 42)) {
        const mf = Math.ceil(a / 42) * 42 - a;
        const [oF, yF] = st.roof === 'flat' || st.roof === 'hat' ? [P[0]![0] + 1, P[0]![1] + prof.thick] : [P[0]![0] + 0.5, P[0]![1] + prof.thick];
        parts.steel.push(frameBox(fr, mf - 0.12, mf + 0.12, yF, yF + 7, oF - 0.12, oF + 0.12));
        parts.lamp.push(frameBox(fr, mf - 1.4, mf + 1.4, yF + 7, yF + 8.1, oF - 0.35, oF + 0.35));
      }
      // standing spectators on the apron in front of the stand
      for (let f = 0.4; f < w1; f += 0.75) {
        for (let o = -setback + 2; o < -0.5; o += 0.9) {
          if (rand() < 0.5 * Math.max(crowdShare, 0.5)) apron.push({ fr, f: f + (rand() - 0.5) * 0.3, o: o + (rand() - 0.5) * 0.4 });
        }
      }
    }
    // end walls
    for (const a of [st.from, st.to]) {
      const fr = courseFrame(rc, goal + a, lane);
      parts.concrete.push(frameBox(fr, -0.4, 0.4, 0, st.height, 0, 0.5 + st.tiers * DEPTH + bDepth));
      // the end of the building: bands of windows over the rear part (the seats are open at the sides)
      const dir = a === st.from ? -1 : 1;
      for (let y = seatTop + 0.8; y + 2.4 < st.height - 0.4; y += 4.2) {
        const f = dir * 0.42;
        glassSurf.quad(at(fr, f, y, b0), at(fr, f, y, b0 + bDepth), at(fr, f, y + 2.0, b0 + bDepth), at(fr, f, y + 2.0, b0), [[0, 0.28], [bDepth / 17, 0.28], [bDepth / 17, 0.7], [0, 0.7]], fr.fwd.clone().multiplyScalar(dir));
      }
    }
  }
  const concrete = triplanar(std(tone.concrete, 0.88, 0, 'standConcrete'), tex.concrete, 0.22);
  const mats = {
    concrete,
    seat: std(tone.seat, 0.6, 0, 'standSeat'),
    aisle: triplanar(std('#d9d6ce', 0.85, 0, 'standAisle'), tex.concrete, 0.3),
    steel: std('#8f969c', 0.35, 0.8, 'standSteel'),
    lamp: Object.assign(std('#f4f1e6', 0.4, 0, 'standLamp'), { emissive: new Color('#fff3d0'), emissiveIntensity: 0.9 }),
  };
  for (const k of Object.keys(parts) as (keyof typeof parts)[]) {
    if (!parts[k].length) continue;
    const m = new Mesh(mergeGeometries(parts[k]), mats[k]);
    m.name = `stand-${k}`;
    m.receiveShadow = k !== 'lamp';
    g.add(m);
  }
  const surfaces: [Surf, MeshStandardMaterial, string][] = [[roofUnder, std('#ffffff', 0.7, 0.2, 'standRoofUnder', tex.roofTruss), 'stand-roofUnder']];
  ctx.facilities.stands.forEach((st, si) => {
    const glass = st.glass ?? tone.glass;
    surfaces.push(
      [sets[si]!.floor, std(glass, 0.4, 0.1, 'standFacade', tex.facadeFloor), `stand-facade-${si}`],
      [sets[si]!.glass, std(glass, 0.35, 0.15, 'standGlass', tex.facadeGlass), `stand-glass-${si}`],
      [sets[si]!.roofTop, std(st.roofTone ?? tone.roof, 0.5, 0.25, 'standRoof', tex.roofTop), `stand-roof-${si}`],
    );
  });
  for (const [s, m, name] of surfaces) {
    if (s.empty) continue;
    m.side = DoubleSide;
    const mesh = new Mesh(s.geometry(), m);
    mesh.name = name;
    mesh.receiveShadow = true;
    g.add(mesh);
  }
  return { group: g, seats, apron };
}

// ---------------------------------------------------------------- spectators

/**
 * Spectators as cards: each seated card is one row of six people photographed (a strip of the crowd image)
 * that faces the track from its seat row, and each standing card one person. Which row of the image, whether
 * it is mirrored, which people are absent (empty seats) and a small tint are chosen per card, so the stands
 * never repeat and are not uniformly full. The per-card variation lives in instance attributes and one
 * material, so the whole crowd is two draw calls.
 */
export function buildCrowdCards(build: StandBuild, tex: VenueTextures, crowdShare: number, rand: () => number): Group {
  const g = new Group();
  g.name = 'crowd';
  // ---- seated rows
  const CARD_W = 3.9;
  const CARD_H = 0.95; // the photographed bust, stretched a little: the cards must cover the seat rows
  const rows: { m: Matrix4; v: number[]; c: Color }[] = [];
  // the low preset still fills most seats: a card is two triangles, so the crowd costs nearly nothing
  const low = crowdShare < 0.3;
  for (const r of build.seats) {
    // sparser at the front-most tiers' edges and in the highest rows: a stand is never full to the last seat
    const rowFill = Math.max(crowdShare, low ? 0.85 : 0) * (0.92 - 0.22 * Math.abs(r.tier / Math.max(1, r.tiers - 1) - 0.45));
    const n = Math.max(1, Math.round(r.len / CARD_W));
    for (let k = 0; k < n; k++) {
      const f = r.f + ((k + 0.5) * r.len) / n;
      const p = r.fr.pos.clone().addScaledVector(r.fr.fwd, f).addScaledVector(r.fr.up, r.y + 0.12 + CARD_H / 2).addScaledVector(r.fr.out, r.o);
      // the card's plane: along the stand, facing the track (so its own +z axis is the direction to the track)
      // (a mirrored basis only mirrors the picture: the card is double sided)
      const m = new Matrix4().makeBasis(r.fr.fwd, r.fr.up, r.fr.out.clone().multiplyScalar(-1));
      m.scale(new Vector3(r.len / n, CARD_H, 1));
      m.setPosition(p);
      const tone = 0.78 + 0.22 * rand();
      rows.push({ m, v: [Math.floor(rand() * 4), rand() < 0.5 ? 1 : -1, rand(), Math.max(0, Math.min(0.95, 1 - rowFill + (rand() - 0.5) * 0.25))], c: new Color(tone, tone, tone * (0.96 + 0.08 * rand())) });
    }
  }
  const geo = new PlaneGeometry(1, 1);
  const mat = new MeshLambertMaterial({ map: tex.crowdSeated, transparent: false, alphaTest: 0.5, side: DoubleSide });
  mat.name = 'crowdSeated';
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aCard; varying vec4 vCard;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvCard = aCard;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vCard; float ch(float x) { return fract(sin(x * 91.3458) * 47453.5453); }')
      .replace(
        '#include <map_fragment>',
        `float cu = vCard.y > 0.0 ? vMapUv.x : 1.0 - vMapUv.x;
         float who = floor(cu * 6.0);
         if (ch(vCard.z * 53.0 + who) < vCard.w) discard;
         vec2 cuv = vec2(cu, (vCard.x + mix(0.02, 0.98, vMapUv.y)) * 0.25);
         vec4 sampledDiffuseColor = texture2D(map, cuv);
         diffuseColor *= sampledDiffuseColor;
         if (diffuseColor.a < 0.5) discard;`,
      );
  };
  mat.customProgramCacheKey = () => 'crowd-seated-v1';
  const seated = new InstancedMesh(geo, mat, Math.max(1, rows.length));
  const attr = new Float32Array(rows.length * 4);
  rows.forEach((r, i) => {
    seated.setMatrixAt(i, r.m);
    seated.setColorAt(i, r.c);
    attr.set(r.v, i * 4);
  });
  geo.setAttribute('aCard', new InstancedBufferAttribute(attr, 4));
  seated.name = 'crowdSeated';
  seated.frustumCulled = false;
  seated.count = rows.length;
  seated.instanceMatrix.needsUpdate = true;
  g.add(seated);

  // ---- standing spectators on the apron
  const [aw, ah] = STANDING_CELLS.size;
  const people = build.apron;
  const sg = new PlaneGeometry(1, 1);
  sg.translate(0, 0.5, 0);
  const smat = new MeshLambertMaterial({ map: tex.crowdStanding, alphaTest: 0.5, side: DoubleSide });
  smat.name = 'crowdStanding';
  smat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aPerson; varying vec3 vPerson;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvPerson = aPerson;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPerson;')
      .replace(
        '#include <map_fragment>',
        `vec2 suv = vec2((vPerson.x + (vPerson.z > 0.0 ? vMapUv.x : 1.0 - vMapUv.x) * vPerson.y) / ${aw.toFixed(1)}, 0.014 + vMapUv.y * 0.986);
         vec4 sampledDiffuseColor = texture2D(map, suv);
         diffuseColor *= sampledDiffuseColor;
         if (diffuseColor.a < 0.5) discard;`,
      );
  };
  smat.customProgramCacheKey = () => 'crowd-standing-v1';
  const standing = new InstancedMesh(sg, smat, Math.max(1, people.length));
  const pattr = new Float32Array(people.length * 3);
  const up = new Vector3(0, 1, 0);
  void ah;
  people.forEach((p, i) => {
    const cell = Math.floor(rand() * STANDING_CELLS.cells.length);
    const [cx, cw] = STANDING_CELLS.cells[cell]!;
    const h = 1.62 + rand() * 0.3;
    const w = (h * cw) / 560;
    const pos = p.fr.pos.clone().addScaledVector(p.fr.fwd, p.f).addScaledVector(up, 0.12).addScaledVector(p.fr.out, p.o);
    const yaw = Math.atan2(-p.fr.out.x, -p.fr.out.z) + (rand() - 0.5) * 0.5;
    const m = new Matrix4().makeRotationY(yaw).scale(new Vector3(w, h, 1));
    m.setPosition(pos);
    standing.setMatrixAt(i, m);
    // clothes vary: brighter and tinted (the photographed three wear dark colours)
    const t = 1.15 + 0.7 * rand();
    standing.setColorAt(i, new Color(t * (0.85 + 0.3 * rand()), t * (0.85 + 0.3 * rand()), t * (0.85 + 0.3 * rand())));
    pattr.set([cx, cw, rand() < 0.5 ? 1 : -1], i * 3);
  });
  sg.setAttribute('aPerson', new InstancedBufferAttribute(pattr, 3));
  standing.name = 'crowdStanding';
  standing.frustumCulled = false;
  standing.count = people.length;
  standing.instanceMatrix.needsUpdate = true;
  g.add(standing);
  return g;
}

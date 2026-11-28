import { Bone, BufferGeometry, Float32BufferAttribute, Group, MeshStandardMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute } from 'three';
import { bakeAO } from './BakeAO';
import { chainWeights, loft, merge, refine, v3, type ChainSegment, type MeshData, type Section, type V3 } from './Loft';

/**
 * Original horse model, built in code (Phase 8-1). Author: this project.
 *
 * Conventions shared with the runtime (HorseModel.ts) and any replacement GLB:
 *  - metres, Y up, the horse faces +X, its left side is +Z, hooves on y = 0;
 *  - bone names below; legs are LF/RF/LH/RH with shoulder|hip → elbow|stifle
 *    → knee|hock → fetlock → hoof;
 *  - COLOR_0 holds masks, not colours: r = dark points (mane, tail, lower
 *    legs), g = hoof horn, b = dark skin (muzzle). The runtime material turns
 *    masks into a coat (鹿毛, 栗毛, 芦毛 …);
 *  - morph targets "muscle" and "bone" vary build; tack is a separate mesh
 *    ("horse_tack", masks r = saddle cloth, g = leather, b = white).
 */

export const HORSE_BONES: [name: string, parent: string | null, pos: V3][] = [
  ['root', null, [0, 0, 0]],
  ['pelvis', 'root', [-0.55, 1.3, 0]],
  ['spine1', 'pelvis', [-0.15, 1.32, 0]],
  ['spine2', 'spine1', [0.3, 1.36, 0]],
  ['withers', 'spine2', [0.62, 1.46, 0]],
  ['neck1', 'withers', [0.8, 1.64, 0]],
  ['neck2', 'neck1', [0.98, 1.86, 0]],
  ['head', 'neck2', [1.13, 2.03, 0]],
  ['earL', 'head', [1.1, 2.15, 0.065]],
  ['earR', 'head', [1.1, 2.15, -0.065]],
  ['bit', 'head', [1.47, 1.7, 0]],
  ['saddle', 'spine2', [0.18, 1.66, 0]],
  // stirrup tread centres: outside the barrel at the girth line (racing irons are short)
  ['stirrupL', 'saddle', [0.34, 1.4, 0.45]],
  ['stirrupR', 'saddle', [0.34, 1.4, -0.45]],
  // hand ends of the reins; the jockey animator moves them to the hands (rest: on the crest)
  ['reinL', 'withers', [0.8, 1.97, 0.075]],
  ['reinR', 'withers', [0.8, 1.97, -0.075]],
  ['tail1', 'pelvis', [-0.98, 1.36, 0]],
  ['tail2', 'tail1', [-1.1, 1.18, 0]],
  ['tail3', 'tail2', [-1.15, 0.95, 0]],
  ['tail4', 'tail3', [-1.18, 0.72, 0]],
];
const FORE: [string, V3][] = [['shoulder', [0.6, 1.28, 0.2]], ['elbow', [0.52, 0.98, 0.2]], ['knee', [0.56, 0.56, 0.2]], ['fetlock', [0.57, 0.2, 0.2]], ['hoof', [0.62, 0.08, 0.2]]];
const HIND: [string, V3][] = [['hip', [-0.62, 1.3, 0.21]], ['stifle', [-0.45, 0.96, 0.21]], ['hock', [-0.74, 0.57, 0.21]], ['fetlock', [-0.7, 0.2, 0.21]], ['hoof', [-0.66, 0.08, 0.21]]];
export const LEG_IDS = ['LF', 'RF', 'LH', 'RH'] as const;
for (const leg of LEG_IDS) {
  const fore = leg.endsWith('F');
  const side = leg.startsWith('L') ? 1 : -1;
  const joints = fore ? FORE : HIND;
  joints.forEach(([j, p], i) => {
    HORSE_BONES.push([`${leg}_${j}`, i === 0 ? (fore ? 'withers' : 'pelvis') : `${leg}_${joints[i - 1]![0]}`, [p[0], p[1], p[2] * side]]);
  });
}
for (const b of reinNodes()) HORSE_BONES.push(b);
export const legJointNames = (leg: string) => (leg.endsWith('F') ? FORE : HIND).map(([j]) => `${leg}_${j}`);

export interface BuildParams {
  /** 0..1 extra muscle (hindquarters, chest, forearm, gaskin). */
  muscle: number;
  /** 0..1 extra bone (thicker cannons and joints). */
  bone: number;
}

/**
 * Neck proportions (Phase 8-4): the parts are authored in a "design" space and
 * the neck is then lengthened to thoroughbred proportions (withers to poll
 * ~0.97 m) by moving everything ahead of the neck base forward and up along the
 * neck, from nothing at the base to NECK_GAIN at the poll (the head moves as a
 * whole). Bones and the neck/head parts go through the same warp, so the skin
 * weights stay consistent.
 */
const NECK_BASE: V3 = [0.6, 1.45, 0];
const POLL: V3 = [1.13, 2.03, 0];
const NECK_GAIN: V3 = [0.15, 0.08, 0];
export function neckWarp(p: V3): V3 {
  const ax = [POLL[0] - NECK_BASE[0], POLL[1] - NECK_BASE[1]];
  const L2 = ax[0]! * ax[0]! + ax[1]! * ax[1]!;
  const t = Math.max(0, Math.min(1, ((p[0] - NECK_BASE[0]) * ax[0]! + (p[1] - NECK_BASE[1]) * ax[1]!) / L2));
  const k = t * t * (3 - 2 * t);
  return [p[0] + NECK_GAIN[0] * k, p[1] + NECK_GAIN[1] * k, p[2]];
}
const WARPED_BONES = new Set(['neck1', 'neck2', 'head', 'earL', 'earR', 'bit', 'reinL', 'reinR', 'reinL1', 'reinL2', 'reinL3', 'reinR1', 'reinR2', 'reinR3']);
/** Bone positions in design space (what the parts are authored against). */
const POS = Object.fromEntries(HORSE_BONES.map(([n, , p]) => [n, p])) as Record<string, V3>;
/** Bone positions of the built model (bind pose, metres). */
export const HORSE_POS = Object.fromEntries(HORSE_BONES.map(([n, , p]) => [n, WARPED_BONES.has(n) ? neckWarp(p) : p])) as Record<string, V3>;

interface Part {
  data: MeshData;
  chain: ChainSegment[];
  /** Tack material id (TACK_MAT), written to the `_mat` attribute. */
  mat?: number;
  /** Goes through the neck warp (neck, mane, head, ears, bridle, reins). */
  warp?: boolean;
  /** Custom skin weights (e.g. reins blending linearly between two bones). */
  weights?: (anchor: V3) => { idx: [number, number, number, number]; w: [number, number, number, number] };
  /** Hair kept on an imported body (mane, forelock, tail). */
  hair?: boolean;
}

function seg(bones: string[], names: string[], from: V3, to: V3, bone: string): ChainSegment {
  void names;
  return { bone: bones.indexOf(bone), from, to };
}

/** Where the tail hair goes on an imported body: its dock is ahead of the loft body's (m). */
const TAIL_SHIFT: V3 = [0.14, 0.06, 0];

/** Geometry (positions, masks, topology) for given build params; topology is the same for every param set. */
/** Detail of the body mesh: 1 for the near model, lower for the distant LOD (ring segments, subdivisions). */
let DETAIL = 1;
const D = (n: number) => Math.max(6, Math.round(n * DETAIL));
const F = (k: number) => (DETAIL < 1 ? 1 : k);

export function horseParts(p: BuildParams, boneNames: string[]): { body: Part[]; tack: Part[] } {
  const m = 1 + 0.1 * p.muscle;
  const b = 1 + 0.18 * p.bone;
  const S = (x: number, y: number, w: number, h: number, n = 2.3, mask?: V3): Section => ({ c: [x, y, 0], w, h, n, ...(mask ? { mask } : {}) });
  // Body (Phase 8-4): side profile as top line / bottom line / half width along the body —
  // rounded hindquarters, the dip of the back, a deep girth, a tucked-up flank and the chest.
  // Rounder over the back than under the belly. The saddle area keeps its top line (tack, jockey).
  // [x, top, bottom, half width, muscle weight]
  const PROFILE: [number, number, number, number, number][] = [
    [-1.03, 1.45, 1.31, 0.05, 0],
    [-0.99, 1.53, 1.15, 0.17, 1],
    [-0.93, 1.585, 1.05, 0.255, 1],
    [-0.84, 1.606, 0.995, 0.305, 1],
    [-0.73, 1.612, 0.975, 0.335, 1],
    [-0.6, 1.603, 0.985, 0.335, 1],
    [-0.46, 1.592, 1.005, 0.315, 0.5],
    [-0.32, 1.584, 0.975, 0.33, 0],
    [-0.18, 1.579, 0.935, 0.35, 0],
    [0.0, 1.587, 0.9, 0.37, 0],
    [0.16, 1.589, 0.882, 0.378, 0],
    [0.3, 1.624, 0.872, 0.374, 0],
    [0.42, 1.698, 0.882, 0.358, 1],
    [0.54, 1.72, 0.915, 0.345, 1],
    [0.66, 1.6, 0.965, 0.33, 1],
    [0.78, 1.47, 1.045, 0.29, 1],
    [0.87, 1.38, 1.13, 0.21, 0.5],
    [0.92, 1.3, 1.2, 0.07, 0],
  ];
  const body = loft(
    refine(
      // the withers are narrow at the top (the spine), the hindquarters broad and round
      PROFILE.map(([x, top, bot, w, mw]) => ({ c: [x, (top + bot) / 2, 0] as V3, w: w * (1 + (m - 1) * mw), h: ((top - bot) / 2) * (1 + (m - 1) * mw * 0.4), n: x > 0.36 ? 1.8 : x > 0.2 ? 2.1 : 2.45, nb: 2.05 })),
      F(2),
    ),
    D(28),
    [0, 1, 0],
    { start: true, end: true },
  );
  const bodyChain = [
    seg(boneNames, [], [-1.05, 1.3, 0], POS.pelvis!, 'pelvis'),
    seg(boneNames, [], POS.pelvis!, POS.spine1!, 'pelvis'),
    seg(boneNames, [], POS.spine1!, POS.spine2!, 'spine1'),
    seg(boneNames, [], POS.spine2!, POS.withers!, 'spine2'),
    seg(boneNames, [], POS.withers!, [0.95, 1.33, 0], 'withers'),
  ];
  // Neck: deep where it meets the shoulders, arched crest, narrowing to a fine throat
  const neckS: Section[] = [
    { c: [0.6, 1.4, 0], w: 0.29 * m, h: 0.42, n: 2.3, nb: 1.9 },
    { c: [0.73, 1.575, 0], w: 0.225, h: 0.325, n: 2.3, nb: 1.85 },
    { c: [0.86, 1.75, 0], w: 0.172, h: 0.24, n: 2.3, nb: 1.8 },
    { c: [0.985, 1.895, 0], w: 0.135, h: 0.175, n: 2.3, nb: 1.8 },
    { c: [1.08, 1.995, 0], w: 0.115, h: 0.138, n: 2.3, nb: 1.9 },
    { c: [1.12, 2.03, 0], w: 0.112, h: 0.135, n: 2.3 },
  ];
  const neck = loft(refine(neckS, F(3)), D(20), [0, 1, 0], { end: true });
  const neckChain = [
    seg(boneNames, [], [0.58, 1.36, 0], POS.neck1!, 'withers'),
    seg(boneNames, [], POS.neck1!, POS.neck2!, 'neck1'),
    seg(boneNames, [], POS.neck2!, POS.head!, 'neck2'),
    seg(boneNames, [], POS.head!, [1.2, 2.1, 0], 'head'),
  ];
  // Mane: hair along the crest falling to the right side of the neck, and a forelock
  const crest = neckS.slice(0, 5).map((q) => [q.c[0], q.c[1] + q.h, 0] as V3);
  const mane = loft(
    refine(
      crest.slice(1).map((c, i) => ({ c: [c[0] - 0.01, c[1] - 0.035 - 0.01 * i, -0.045] as V3, w: 0.06 - 0.006 * i, h: 0.07 - 0.008 * i, n: 2.1, mask: [1, 0, 0] as V3 })),
      2,
    ),
    8,
    [0, 1, 0],
    { start: true, end: true },
  );
  const forelock = loft(
    [
      { c: [1.105, 2.165, 0], w: 0.03, h: 0.012, mask: [1, 0, 0] },
      { c: [1.16, 2.11, 0], w: 0.04, h: 0.012, mask: [1, 0, 0] },
      { c: [1.215, 2.045, 0], w: 0.03, h: 0.01, mask: [1, 0, 0] },
      { c: [1.24, 2.0, 0], w: 0.01, h: 0.005, mask: [1, 0, 0] },
    ],
    6,
    [-0.6, 0.8, 0],
    { start: true, end: true },
  );
  // Head: a wedge — broad forehead and round cheeks (jowl) tapering to a fine muzzle
  const head = loft(
    refine(
      [
        { c: [1.11, 2.035, 0], w: 0.116, h: 0.152, n: 2.2 },
        { c: [1.18, 1.962, 0], w: 0.124, h: 0.168, n: 2.3, nb: 2.0 },
        { c: [1.265, 1.882, 0], w: 0.106, h: 0.138, n: 2.4, nb: 2.0 },
        { c: [1.355, 1.792, 0], w: 0.084, h: 0.112, n: 2.4 },
        { c: [1.435, 1.712, 0], w: 0.071, h: 0.098, n: 2.3 },
        { c: [1.5, 1.645, 0], w: 0.074, h: 0.096, n: 2.1, mask: [0, 0, 0.6] },
        { c: [1.542, 1.6, 0], w: 0.07, h: 0.088, n: 2.0, mask: [0, 0, 1] },
        { c: [1.568, 1.572, 0], w: 0.055, h: 0.068, n: 2.0, mask: [0, 0, 1] },
        { c: [1.582, 1.556, 0], w: 0.03, h: 0.036, n: 2.0, mask: [0, 0, 1] },
      ] as Section[],
      F(3),
    ),
    D(18),
    [0, 1, 0],
    { start: true, end: true },
  );
  // lower lip / chin under the muzzle
  const chin = loft(
    [
      { c: [1.49, 1.585, 0], w: 0.035, h: 0.025, mask: [0, 0, 0.8] },
      { c: [1.53, 1.555, 0], w: 0.05, h: 0.035, mask: [0, 0, 1] },
      { c: [1.56, 1.54, 0], w: 0.035, h: 0.025, mask: [0, 0, 1] },
    ],
    10,
    [0, 1, 0],
    { start: true, end: true },
  );
  // eyes and nostrils
  const dot = (c: V3, r: number, mask: V3) => loft([{ c: [c[0] - r * 0.4, c[1], c[2]], w: r * 0.4, h: r * 0.4, mask }, { c, w: r, h: r, mask }, { c: [c[0] + r * 0.5, c[1], c[2]], w: r * 0.45, h: r * 0.45, mask }], 8, [0, 1, 0], { start: true, end: true });
  const eyes = [1, -1].map((sd) => dot([1.215, 1.985, 0.112 * sd], 0.019, [1, 0, 1]));
  const nostrils = [1, -1].map((sd) => dot([1.546, 1.632, 0.057 * sd], 0.014, [0.3, 0, 1]));
  const headChain = [seg(boneNames, [], [1.05, 2.1, 0], [1.6, 1.55, 0], 'head')];
  const ear = (side: number) =>
    loft(
      [
        // rooted inside the poll, pointing forward and up; narrow, flattened (cupped) and short
        { c: [1.095, 2.13, 0.06 * side], w: 0.026, h: 0.02, n: 2.2, mask: [0.15, 0, 0] },
        { c: [1.105, 2.18, 0.068 * side], w: 0.027, h: 0.016, n: 2.2, mask: [0.25, 0, 0] },
        { c: [1.118, 2.225, 0.077 * side], w: 0.021, h: 0.012, n: 2.2, mask: [0.45, 0, 0] },
        { c: [1.13, 2.265, 0.086 * side], w: 0.009, h: 0.006, mask: [0.7, 0, 0] },
        { c: [1.134, 2.28, 0.09 * side], w: 0.002, h: 0.002, mask: [0.8, 0, 0] },
      ],
      7,
      [1, 0, 0],
      { start: true, end: true },
    );
  // Tail: the dock from the top of the croup, then a full fall of hair
  const tail = loft(
    refine(
      [
        { c: [-0.99, 1.47, 0], w: 0.055, h: 0.05, mask: [1, 0, 0] },
        { c: [-1.08, 1.3, 0], w: 0.08, h: 0.065, mask: [1, 0, 0] },
        { c: [-1.14, 1.06, 0], w: 0.12, h: 0.075, mask: [1, 0, 0] },
        { c: [-1.18, 0.82, 0], w: 0.135, h: 0.08, mask: [1, 0, 0] },
        { c: [-1.21, 0.6, 0], w: 0.11, h: 0.065, mask: [1, 0, 0] },
        { c: [-1.225, 0.46, 0], w: 0.03, h: 0.02, mask: [1, 0, 0] },
      ],
      2,
    ),
    D(10),
    [1, 0, 0],
    { start: true, end: true },
  );
  const tailChain = ['tail1', 'tail2', 'tail3', 'tail4'].map((n, i, a) => seg(boneNames, [], POS[n]!, i < a.length - 1 ? POS[a[i + 1]!]! : [-1.2, 0.5, 0], n));

  const legs: Part[] = LEG_IDS.map((leg) => {
    const fore = leg.endsWith('F');
    const side = leg.startsWith('L') ? 1 : -1;
    const names = legJointNames(leg);
    const j = names.map((n) => POS[n]!);
    const z = j[0]![2];
    // the top of the limb sinks into the body, so no cap or rim shows where it joins the flank
    const top: V3 = [j[0]![0], j[0]![1] + 0.1, z * 0.45];
    // radii (half width, half depth) down the leg
    const r = fore
      ? // top, shoulder, elbow, forearm, knee, cannon, fetlock, pastern, hoof
        [[0.1 * m, 0.15 * m], [0.115 * m, 0.155 * m], [0.095 * m, 0.12 * m], [0.072 * m, 0.088 * m], [0.058 * b, 0.064 * b], [0.04 * b, 0.05 * b], [0.05 * b, 0.056 * b], [0.04 * b, 0.045], [0.055, 0.06]]
      : // top, hip, stifle, gaskin, hock, cannon, fetlock, pastern, hoof
        [[0.11 * m, 0.17 * m], [0.135 * m, 0.185 * m], [0.12 * m, 0.16 * m], [0.08 * m, 0.12 * m], [0.058 * b, 0.09 * b], [0.042 * b, 0.055 * b], [0.05 * b, 0.058 * b], [0.04 * b, 0.045], [0.056, 0.062]];
    const pts: V3[] = [top, j[0]!, j[1]!, v3.lerp(j[1]!, j[2]!, 0.5), j[2]!, v3.lerp(j[2]!, j[3]!, 0.5), j[3]!, v3.lerp(j[3]!, j[4]!, 0.6), j[4]!];
    const ground: V3 = [j[4]![0] + 0.03, 0.0, z];
    const sections: Section[] = pts.map((c, i) => {
      const pointsMask = c[1] < 0.62 ? Math.min(1, (0.62 - c[1]) / 0.12) : 0;
      return { c, w: r[i]![0]!, h: r[i]![1]!, n: 2.2, mask: [pointsMask, 0, 0] };
    });
    sections.push({ c: [ground[0], 0.05, z], w: 0.065, h: 0.07, mask: [1, 1, 0] });
    sections.push({ c: [ground[0], 0.0, z], w: 0.068, h: 0.075, mask: [1, 1, 0] });
    const data = loft(refine(sections, F(2)), D(12), [1, 0, 0], { start: true, end: true });
    const chain = names.map((n, i) => seg(boneNames, [], j[i]!, i < names.length - 1 ? j[i + 1]! : ground, n));
    chain.unshift(seg(boneNames, [], top, j[0]!, names[0]!));
    void side;
    return { data, chain };
  });

  return {
    body: [
      { data: body, chain: bodyChain },
      { data: neck, chain: neckChain, warp: true },
      { data: mane, chain: neckChain, warp: true, hair: true },
      { data: head, chain: headChain, warp: true },
      { data: forelock, chain: headChain, warp: true, hair: true },
      { data: chin, chain: headChain, warp: true },
      ...[...eyes, ...nostrils].map((data) => ({ data, chain: headChain, warp: true })),
      { data: ear(1), chain: [seg(boneNames, [], POS.earL!, [1.13, 2.28, 0.09], 'earL')], warp: true },
      { data: ear(-1), chain: [seg(boneNames, [], POS.earR!, [1.13, 2.28, -0.09], 'earR')], warp: true },
      { data: tail, chain: tailChain, hair: true },
      ...legs,
    ],
    tack: tackParts(boneNames, bodyChain, headChain),
  };
}

/** Tack material ids (attribute `_mat`), shaded by HorseModel.tackMaterial. */
export const TACK_MAT = { cloth: 0, blackLeather: 1, brownLeather: 2, elastic: 3, steel: 4, pad: 5, rubber: 6 } as const;

/** Top of the horse's back along the saddle area (design space, measured on the body mesh). */
const BACK_TOP: [number, number][] = [[-0.2, 1.578], [0, 1.587], [0.2, 1.589], [0.3, 1.624], [0.36, 1.661], [0.42, 1.698], [0.5, 1.749]];
function backTop(x: number): number {
  for (let i = 0; i < BACK_TOP.length - 1; i++) {
    const [x0, y0] = BACK_TOP[i]!;
    const [x1, y1] = BACK_TOP[i + 1]!;
    if (x <= x1 || i === BACK_TOP.length - 2) return y0 + ((y1 - y0) * (Math.min(Math.max(x, x0), x1) - x0)) / (x1 - x0);
  }
  return BACK_TOP[0]![1];
}

/** Rein ring on the bit and the rest end of each rein (design space); rein control nodes in between. */
function RING(side: number): V3 {
  return [1.455, 1.705, 0.083 * side];
}
/** Bit ring where the rein starts, bind space (side 1 = left). */
export function reinRing(side: number): V3 {
  return neckWarp(RING(side));
}

/**
 * Racing tack (Phase 8-4): number cloth with piping, white pad, saddle (seat,
 * pommel, cantle, flaps, knee rolls), white elastic girth with straps and
 * buckles, over-girth, stirrup leathers and irons, a bridle (crownpiece,
 * browband, cheekpieces, throatlatch, noseband, bit and rings) and reins with
 * rubber grips. Every part carries a material id; saddle parts follow the line
 * of the back so nothing sinks into the horse.
 */
function tackParts(boneNames: string[], bodyChain: ChainSegment[], headChain: ChainSegment[]): Part[] {
  const M = TACK_MAT;
  const bi = (n: string) => boneNames.indexOf(n);
  const out: Part[] = [];
  const P = (data: MeshData, mat: number, chain: ChainSegment[], extra: Partial<Part> = {}) => out.push({ data, chain, mat, ...extra });
  const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  // A sheet over the back whose top is `lift` above the back line. The section centres stay on
  // one horizontal line (only the height varies): a sloping centre line would tilt these tall
  // sections and shift their tops along the back.
  const CY = 1.2;
  const over = (x: number, lift: number, w: number, _h: number, span: [number, number]): Section => ({ c: [x, CY, 0], w, h: backTop(x) + lift - CY, n: 2.3, span });
  const SIDE_L: [number, number] = [0.62, 1.0];
  const SIDE_R: [number, number] = [Math.PI - 1.0, Math.PI - 0.62];

  // number cloth (鞍下ゼッケン), the pad on it
  // the cloth hangs well below the saddle; the number sits behind the flap
  P(loft([0, 1, 2, 3, 4].map((i) => ({ c: [[-0.2, -0.05, 0.15, 0.35, 0.5][i]!, 1.22, 0] as V3, w: [0.385, 0.396, 0.396, 0.396, 0.375][i]!, h: [0.372, 0.384, 0.385, 0.392, 0.39][i]!, n: 2.3, span: [0.15, Math.PI - 0.15] as [number, number] })), 14, [0, 1, 0]), M.cloth, bodyChain);
  P(loft([-0.08, 0.02, 0.15, 0.24, 0.3].map((x) => over(x, 0.024, 0.402, 0.404, [0.98, Math.PI - 0.98])), 10, [0, 1, 0]), M.pad, bodyChain);
  // seat with cantle (rear) and pommel (front)
  const seat: [number, number, number][] = [[-0.06, 0.06, 0.13], [-0.035, 0.083, 0.19], [0.01, 0.06, 0.21], [0.1, 0.048, 0.212], [0.2, 0.047, 0.212], [0.27, 0.058, 0.205], [0.31, 0.083, 0.185], [0.335, 0.078, 0.14], [0.35, 0.05, 0.08]];
  P(loft(refine(seat.map(([x, lift, w]) => over(x, lift, w, 0.43, [1.0, Math.PI - 1.0])), 2), 10, [0, 1, 0], {}), M.blackLeather, bodyChain);
  // flaps and knee rolls
  for (const [span, side] of [[SIDE_L, 1], [SIDE_R, -1]] as const) {
    P(loft([0.04, 0.14, 0.24, 0.32].map((x) => over(x, 0.03, 0.416, 0, span)), 6, [0, 1, 0]), M.blackLeather, bodyChain);
    const roll: Section[] = [];
    for (let k = 0; k <= 6; k++) {
      const a = 0.95 - (k / 6) * 0.33;
      const x = 0.315 + 0.03 * (k / 6);
      const h = backTop(x) + 0.03 - CY;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      roll.push({ c: [x, CY + h * Math.pow(sa, 2 / 2.3), side * (0.43 * Math.pow(ca, 2 / 2.3))], w: 0.02, h: 0.024 });
    }
    P(loft(roll, 8, [1, 0, 0], { start: true, end: true }), M.blackLeather, bodyChain);
  }
  // girth: white elastic under the belly and up the sides, straps and buckles under the flaps
  P(loft([0.43, 0.465, 0.5].map((x) => ({ c: [x, 1.225, 0] as V3, w: 0.374, h: 0.392, n: 2.3, span: [Math.PI - 0.32, 2 * Math.PI + 0.32] as [number, number] })), 28, [0, 1, 0]), M.elastic, bodyChain);
  for (const side of [1, -1]) {
    const strap: Section[] = [0, 1].map((k) => ({ c: [0.45 - 0.08 * k, 1.36 + 0.16 * k, side * (0.38 - 0.02 * k)] as V3, w: 0.02, h: 0.004, n: 4 }));
    P(loft(strap, 4, [0, 0, 1], { start: true, end: true }), M.brownLeather, bodyChain);
    P(loft([{ c: [0.452, 1.375, side * 0.383], w: 0.028, h: 0.008, n: 4 }, { c: [0.452, 1.41, side * 0.381], w: 0.028, h: 0.008, n: 4 }], 4, [0, 0, 1], { start: true, end: true }), M.steel, bodyChain);
  }
  // over-girth round the saddle and the belly
  P(loft([0.155, 0.19].map((x) => ({ c: [x, CY, 0] as V3, w: 0.43, h: backTop(x) + 0.052 - CY, n: 2.3, span: [0, 2 * Math.PI] as [number, number] })), 32, [0, 1, 0]), M.blackLeather, bodyChain);

  // stirrup leathers and irons (on the stirrup bones)
  for (const side of [1, -1]) {
    const S = side > 0 ? 'L' : 'R';
    const tread = POS[`stirrup${S}`]!;
    const top: V3 = [0.27, backTop(0.27) - 0.02, 0.215 * side];
    const ironTop: V3 = [tread[0], tread[1] + 0.1, tread[2]];
    const chain = [seg(boneNames, [], top, lerp(top, ironTop, 0.5), 'saddle'), seg(boneNames, [], lerp(top, ironTop, 0.5), ironTop, `stirrup${S}`)];
    P(loft([0, 0.25, 0.5, 0.75, 1].map((t) => ({ c: lerp(top, ironTop, t), w: 0.003, h: 0.016, n: 4 })), 6, [1, 0, 0], { start: true, end: true }), M.brownLeather, chain);
    const ring: Section[] = [];
    for (let k = 0; k <= 18; k++) {
      const a = -Math.PI / 2 + (k / 18) * Math.PI * 2;
      ring.push({ c: [tread[0], tread[1] + 0.05 + 0.05 * Math.sin(a), tread[2] + 0.055 * Math.cos(a)], w: 0.006, h: 0.006 });
    }
    const ironChain = [seg(boneNames, [], tread, ironTop, `stirrup${S}`)];
    P(loft(ring, 6, [1, 0, 0]), M.steel, ironChain);
    P(loft([{ c: [tread[0] - 0.026, tread[1] + 0.003, tread[2]], w: 0.056, h: 0.005, n: 4 }, { c: [tread[0] + 0.026, tread[1] + 0.003, tread[2]], w: 0.056, h: 0.005, n: 4 }], 8, [0, 1, 0], { start: true, end: true }), M.steel, ironChain);
  }

  // bridle (on the head bone, through the neck warp like the head)
  const strap = (pts: V3[], ref: V3, w = 0.013, h = 0.005) => loft(pts.map((c) => ({ c, w, h, n: 3 })), 6, ref, { start: true, end: true });
  const head = { chain: headChain, warp: true };
  for (const side of [1, -1]) {
    const z = (v: number) => v * side;
    // cheekpiece from the bit ring up the face to the crown behind the ears
    P(strap([[1.45, 1.74, z(0.087)], [1.4, 1.79, z(0.094)], [1.32, 1.865, z(0.107)], [1.24, 1.95, z(0.121)], [1.16, 2.025, z(0.128)], [1.115, 2.08, z(0.126)]], [0, 0, 1]), M.brownLeather, headChain, head);
    // bit ring
    const r: Section[] = [];
    const c = RING(side);
    for (let k = 0; k <= 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      r.push({ c: [c[0] + 0.03 * Math.cos(a), c[1] + 0.03 * Math.sin(a), c[2]], w: 0.0055, h: 0.0055 });
    }
    P(loft(r, 6, [0, 0, 1]), M.steel, headChain, head);
  }
  // crownpiece over the poll behind the ears, browband, throatlatch, noseband, mouthpiece
  P(strap([[1.115, 2.08, 0.126], [1.1, 2.135, 0.095], [1.088, 2.17, 0.045], [1.085, 2.18, 0], [1.088, 2.17, -0.045], [1.1, 2.135, -0.095], [1.115, 2.08, -0.126]], [1, 0, 0], 0.016), M.brownLeather, headChain, head);
  P(strap([[1.13, 2.075, 0.127], [1.165, 2.1, 0.09], [1.19, 2.11, 0], [1.165, 2.1, -0.09], [1.13, 2.075, -0.127]], [1, 0, 0], 0.012), M.brownLeather, headChain, head);
  P(strap([[1.112, 2.07, 0.127], [1.1, 1.98, 0.13], [1.085, 1.9, 0.09], [1.075, 1.875, 0], [1.085, 1.9, -0.09], [1.1, 1.98, -0.13], [1.112, 2.07, -0.127]], [1, 0, 0], 0.011), M.brownLeather, headChain, head);
  P(loft([{ c: [1.418, 1.742, 0], w: 0.091, h: 0.116, span: [0, Math.PI * 2] }, { c: [1.442, 1.718, 0], w: 0.091, h: 0.113, span: [0, Math.PI * 2] }], 18, [0, 1, 0]), M.brownLeather, headChain, head);
  P(loft([{ c: RING(-1), w: 0.006, h: 0.006 }, { c: RING(1), w: 0.006, h: 0.006 }], 6, [1, 0, 0]), M.steel, headChain, head);

  // reins: bit ring → three control nodes → the hand end, rubber grips at the hand end
  for (const side of [1, -1]) {
    const S = side > 0 ? 'L' : 'R';
    const ring = RING(side);
    const end = POS[`rein${S}`]!;
    const nodes = ['bit', `rein${S}1`, `rein${S}2`, `rein${S}3`, `rein${S}`].map(bi);
    const len2 = (end[0] - ring[0]) ** 2 + (end[1] - ring[1]) ** 2 + (end[2] - ring[2]) ** 2;
    const tOf = (a: V3) => Math.max(0, Math.min(1, ((a[0] - ring[0]) * (end[0] - ring[0]) + (a[1] - ring[1]) * (end[1] - ring[1]) + (a[2] - ring[2]) * (end[2] - ring[2])) / len2));
    const weights = (a: V3) => {
      const t = tOf(a) * 4;
      const k = Math.min(3, Math.floor(t));
      const f = t - k;
      return { idx: [nodes[k]!, nodes[k + 1]!, 0, 0] as [number, number, number, number], w: [1 - f, f, 0, 0] as [number, number, number, number] };
    };
    const sections = (t0: number, t1: number) => Array.from({ length: 9 }, (_, k) => ({ c: lerp(ring, end, t0 + ((t1 - t0) * k) / 8), w: 0.011, h: 0.0035, n: 4 }));
    P(loft(sections(0, 0.74), 6, [0, 1, 0], { start: true, end: true }), M.brownLeather, [], { warp: true, weights });
    P(loft(sections(0.74, 1).map((x) => ({ ...x, w: 0.013, h: 0.007 })), 6, [0, 1, 0], { start: true, end: true }), M.rubber, [], { warp: true, weights });
  }
  return out;
}

/** Rest positions of the rein control nodes (design space): evenly along the rein. */
function reinNodes(): [string, string, V3][] {
  const out: [string, string, V3][] = [];
  for (const [S, side] of [['L', 1], ['R', -1]] as const) {
    const ring = RING(side);
    const end: V3 = [0.8, 1.97, 0.075 * side];
    [0.25, 0.5, 0.75].forEach((t, i) => out.push([`rein${S}${i + 1}`, 'withers', [ring[0] + (end[0] - ring[0]) * t, ring[1] + (end[1] - ring[1]) * t, ring[2] + (end[2] - ring[2]) * t]]));
  }
  return out;
}

/** The part's mesh with the neck warp applied when it is flagged. */
function warped(part: Part): MeshData {
  if (!part.warp) return part.data;
  const pos = part.data.positions.slice();
  for (let i = 0; i < pos.length; i += 3) {
    const w = neckWarp([pos[i]!, pos[i + 1]!, pos[i + 2]!]);
    pos[i] = w[0];
    pos[i + 1] = w[1];
    pos[i + 2] = w[2];
  }
  // hair directions follow the warp (difference of two warped points)
  const dirs = part.data.dirs.slice();
  for (let i = 0; i < dirs.length; i += 3) {
    const p0: V3 = [part.data.positions[i]!, part.data.positions[i + 1]!, part.data.positions[i + 2]!];
    const p1: V3 = [p0[0] + 0.01 * dirs[i]!, p0[1] + 0.01 * dirs[i + 1]!, p0[2] + 0.01 * dirs[i + 2]!];
    const a = neckWarp(p0);
    const b = neckWarp(p1);
    const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
    dirs[i] = (b[0] - a[0]) / d;
    dirs[i + 1] = (b[1] - a[1]) / d;
    dirs[i + 2] = (b[2] - a[2]) / d;
  }
  return { ...part.data, positions: pos, dirs };
}

function toGeometry(parts: Part[], morphs: Record<string, Part[]>): BufferGeometry {
  let all: MeshData = { positions: [], indices: [], masks: [], skinAnchors: [], ringOf: [], dirs: [] };
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const mats: number[] = [];
  for (const part of parts) {
    for (const a of part.data.skinAnchors) {
      const w = part.weights ? part.weights(a) : chainWeights(a, part.chain);
      skinIndex.push(...w.idx);
      skinWeight.push(...w.w);
      mats.push(part.mat ?? 0);
    }
    all = merge(all, warped(part));
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(all.positions, 3));
  g.setAttribute('color', new Float32BufferAttribute(all.masks, 3));
  if (parts.some((p) => p.mat !== undefined)) g.setAttribute('_mat', new Float32BufferAttribute(mats, 1));
  else g.setAttribute('_hair', new Float32BufferAttribute(all.dirs, 3));
  g.setAttribute('skinIndex', new Uint16BufferAttribute(skinIndex, 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(skinWeight, 4));
  g.setIndex(all.indices);
  g.computeVertexNormals();
  const morphPos: Float32BufferAttribute[] = [];
  for (const [name, mparts] of Object.entries(morphs)) {
    const mp = mparts.flatMap((p) => warped(p).positions);
    if (mp.length !== all.positions.length) throw new Error(`morph ${name}: topology differs`);
    const delta = new Float32BufferAttribute(mp.map((v, i) => v - all.positions[i]!), 3);
    delta.name = name;
    morphPos.push(delta);
  }
  if (morphPos.length) {
    g.morphAttributes.position = morphPos;
    g.morphTargetsRelative = true;
  }
  return g;
}

/** Builds the horse: a Group with the skeleton, "horse_body" and "horse_tack" skinned meshes. */
/**
 * A body mesh made elsewhere and already fitted to this skeleton (Phase 10-D): positions in bind
 * space, skin indices into HORSE_BONES, masks (COLOR_0) and hair directions as the loft writes them.
 * scripts/retargetHorse.py makes one from a CC-BY horse (scripts/assets/horse_body.*).
 */
export interface ImportedBody {
  position: Float32Array;
  normal: Float32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  color: Float32Array;
  _hair: Float32Array;
  index: Uint32Array;
}

/** Geometry of an imported body, with "muscle" and "bone" morphs pushed along the normals. */
function importedGeometry(b: ImportedBody, dropBones: number[] = []): BufferGeometry {
  const g = new BufferGeometry();
  if (dropBones.length) {
    // leave out the triangles of these bones (the source's tail: the loft's hair tail replaces it)
    const drop = (v: number) => {
      let best = 0;
      for (let k = 1; k < 4; k++) if (b.skinWeight[v * 4 + k]! > b.skinWeight[v * 4 + best]!) best = k;
      return dropBones.includes(b.skinIndex[v * 4 + best]!) && b.position[v * 3]! < -0.78;
    };
    const kept: number[] = [];
    for (let t = 0; t < b.index.length; t += 3) {
      const [i, j, k] = [b.index[t]!, b.index[t + 1]!, b.index[t + 2]!];
      if (!(drop(i) && drop(j) && drop(k))) kept.push(i, j, k);
    }
    b = { ...b, index: Uint32Array.from(kept) };
  }
  for (const k of ['position', 'normal', 'color', '_hair', 'skinWeight'] as const) g.setAttribute(k, new Float32BufferAttribute(b[k], k === 'skinWeight' ? 4 : 3));
  g.setAttribute('skinIndex', new Uint16BufferAttribute(b.skinIndex, 4));
  g.setIndex(Array.from(b.index));
  const n = b.position.length / 3;
  const muscle = new Float32Array(n * 3);
  const bone = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const y = b.position[i * 3 + 1]!;
    // muscle: the body and the upper limbs; bone: the cannons and joints of the lower legs
    const km = 0.014 * Math.min(1, Math.max(0, (y - 0.6) / 0.25));
    const kb = 0.007 * Math.min(1, Math.max(0, (0.62 - y) / 0.1)) * (y > 0.12 ? 1 : 0);
    for (let k = 0; k < 3; k++) {
      muscle[i * 3 + k] = b.normal[i * 3 + k]! * km;
      bone[i * 3 + k] = b.normal[i * 3 + k]! * kb;
    }
  }
  const m = new Float32BufferAttribute(muscle, 3);
  m.name = 'muscle';
  const bo = new Float32BufferAttribute(bone, 3);
  bo.name = 'bone';
  g.morphAttributes.position = [m, bo];
  g.morphTargetsRelative = true;
  return g;
}

/** Concatenates geometries with the same attributes and morphs. */
function mergeGeos(gs: BufferGeometry[]): BufferGeometry {
  const out = new BufferGeometry();
  const names = Object.keys(gs[0]!.attributes);
  for (const k of names) {
    const a0 = gs[0]!.getAttribute(k);
    const total = gs.reduce((s, g) => s + g.getAttribute(k).array.length, 0);
    const arr = new (a0.array.constructor as Float32ArrayConstructor)(total);
    let o = 0;
    for (const g of gs) {
      arr.set(g.getAttribute(k).array as ArrayLike<number>, o);
      o += g.getAttribute(k).array.length;
    }
    out.setAttribute(k, k === 'skinIndex' ? new Uint16BufferAttribute(arr as unknown as Uint16Array, 4) : new Float32BufferAttribute(arr, a0.itemSize));
  }
  const idx: number[] = [];
  let base = 0;
  for (const g of gs) {
    for (const i of g.getIndex()!.array) idx.push(i + base);
    base += g.getAttribute('position').count;
  }
  out.setIndex(idx);
  const morphs: Float32BufferAttribute[] = [];
  for (let m = 0; m < (gs[0]!.morphAttributes.position?.length ?? 0); m++) {
    const total = gs.reduce((s, g) => s + g.morphAttributes.position![m]!.array.length, 0);
    const arr = new Float32Array(total);
    let o = 0;
    for (const g of gs) {
      arr.set(g.morphAttributes.position![m]!.array as ArrayLike<number>, o);
      o += g.morphAttributes.position![m]!.array.length;
    }
    const a = new Float32BufferAttribute(arr, 3);
    a.name = gs[0]!.morphAttributes.position![m]!.name;
    morphs.push(a);
  }
  if (morphs.length) {
    out.morphAttributes.position = morphs;
    out.morphTargetsRelative = true;
  }
  return out;
}

/**
 * Radial profile of a surface round an axis: the largest distance from the axis in bins of
 * position along it (s, 0..1) and angle round it, gaps filled from the neighbours.
 */
function radialProfile(pos: ArrayLike<number>, a: V3, b: V3, ns: number, nt: number, keep: (x: number, y: number, z: number) => boolean) {
  const ax = v3.sub(b, a);
  const L2 = v3.dot(ax, ax);
  const u = v3.norm(ax);
  const e1 = v3.norm(Math.abs(u[1]) < 0.9 ? v3.cross(u, [0, 1, 0]) : v3.cross(u, [1, 0, 0]));
  const e2 = v3.cross(u, e1);
  const r = new Float32Array(ns * nt).fill(-1);
  const coords = (p: V3) => {
    const d = v3.sub(p, a);
    const s = v3.dot(d, ax) / L2;
    const q = v3.sub(d, v3.mul(ax, s));
    return { s, t: Math.atan2(v3.dot(q, e2), v3.dot(q, e1)), r: Math.hypot(...q), q };
  };
  for (let i = 0; i < pos.length / 3; i++) {
    const p: V3 = [pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!];
    if (!keep(...p)) continue;
    const c = coords(p);
    if (c.s < 0 || c.s > 1) continue;
    const si = Math.min(ns - 1, Math.floor(c.s * ns));
    const ti = Math.min(nt - 1, Math.floor(((c.t + Math.PI) / (2 * Math.PI)) * nt));
    r[si * nt + ti] = Math.max(r[si * nt + ti]!, c.r);
  }
  for (let pass = 0; pass < 40 && r.some((v) => v < 0); pass++) {
    const nr = r.slice();
    for (let si = 0; si < ns; si++)
      for (let ti = 0; ti < nt; ti++) {
        if (r[si * nt + ti]! >= 0) continue;
        const nbs = [[si - 1, ti], [si + 1, ti], [si, ti - 1], [si, ti + 1]].filter(([x]) => x! >= 0 && x! < ns).map(([x, y]) => r[x! * nt + ((y! + nt) % nt)]!).filter((v) => v >= 0);
        if (nbs.length) nr[si * nt + ti] = nbs.reduce((p, q) => p + q, 0) / nbs.length;
      }
    r.set(nr);
  }
  const at = (s: number, t: number) => {
    const fs = Math.max(0, Math.min(ns - 1.001, s * ns - 0.5));
    const ft = (((t + Math.PI) / (2 * Math.PI)) * nt - 0.5 + nt) % nt;
    const s0 = Math.floor(fs);
    const t0 = Math.floor(ft);
    const ws = fs - s0;
    const wt = ft - t0;
    const g = (si: number, ti: number) => r[Math.min(ns - 1, si) * nt + (ti % nt)]!;
    return (1 - ws) * ((1 - wt) * g(s0, t0) + wt * g(s0, t0 + 1)) + ws * ((1 - wt) * g(s0 + 1, t0) + wt * g(s0 + 1, t0 + 1));
  };
  return { coords, at, a, ax };
}

/**
 * Moves tack made for the code-built body onto another body: round an axis, each point keeps its
 * height above the old surface and is set at that height above the new one.
 */
function wrapTack(tack: BufferGeometry, oldBody: BufferGeometry, newBody: BufferGeometry, a: V3, b: V3, select: (i: number) => boolean, region: (x: number, y: number, z: number) => boolean, clearance = 0.008, rigid?: (i: number) => string | null): void {
  const OLD = radialProfile(oldBody.getAttribute('position').array, a, b, 70, 72, region);
  const NEW = radialProfile(newBody.getAttribute('position').array, a, b, 70, 72, region);
  const pos = tack.getAttribute('position');
  // rigid pieces (rings, buckles) move as a whole by their mean displacement, so they keep their shape
  const groups = new Map<string, { idx: number[]; d: V3 }>();
  const before = new Float32Array(pos.array as ArrayLike<number>);
  for (let i = 0; i < pos.count; i++) {
    if (!select(i)) continue;
    const p: V3 = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const c = OLD.coords(p);
    if (c.s < 0 || c.s > 1 || c.r < 1e-6) continue;
    // the same height over the new surface, and never inside it
    const rn = NEW.at(c.s, c.t);
    const r = Math.max(c.r - OLD.at(c.s, c.t) + rn, rn + clearance);
    const q = v3.mul(c.q, r / c.r);
    const np = v3.add(v3.add(a, v3.mul(OLD.ax, c.s)), q);
    pos.setXYZ(i, np[0], np[1], np[2]);
    const key = rigid?.(i);
    if (key) {
      const g0 = groups.get(key) ?? { idx: [], d: [0, 0, 0] as V3 };
      g0.idx.push(i);
      g0.d = v3.add(g0.d, v3.sub(np, p));
      groups.set(key, g0);
    }
  }
  for (const { idx, d } of groups.values()) {
    const m = v3.mul(d, 1 / idx.length);
    for (const i of idx) pos.setXYZ(i, before[i * 3]! + m[0], before[i * 3 + 1]! + m[1], before[i * 3 + 2]! + m[2]);
  }
  pos.needsUpdate = true;
}

export function buildHorseModel(imported: ImportedBody | null = null, importedLod: ImportedBody | null = null): Group {
  const boneNames = HORSE_BONES.map(([n]) => n);
  const bones = new Map<string, Bone>();
  for (const [name, parent] of HORSE_BONES) {
    const bone = new Bone();
    bone.name = name;
    const pos = HORSE_POS[name]!;
    const pp = parent ? HORSE_POS[parent]! : ([0, 0, 0] as V3);
    bone.position.set(pos[0] - pp[0], pos[1] - pp[1], pos[2] - pp[2]);
    bones.set(name, bone);
    if (parent) bones.get(parent)!.add(bone);
  }
  const list = boneNames.map((n) => bones.get(n)!);
  const base = horseParts({ muscle: 0, bone: 0 }, boneNames);
  const muscle = horseParts({ muscle: 1, bone: 0 }, boneNames);
  const boneVar = horseParts({ muscle: 0, bone: 1 }, boneNames);
  const group = new Group();
  group.name = 'horse';
  group.add(bones.get('root')!);
  // Bind-pose inverses come from the bones' world matrices: compute them first.
  group.updateMatrixWorld(true);
  const skeleton = new Skeleton(list);
  const bodyGeo = toGeometry(base.body, { muscle: muscle.body, bone: boneVar.body });
  // distant LOD of the body: fewer rings, no subdivision, same skeleton and morphs
  DETAIL = 0.45;
  const lod = [horseParts({ muscle: 0, bone: 0 }, boneNames), horseParts({ muscle: 1, bone: 0 }, boneNames), horseParts({ muscle: 0, bone: 1 }, boneNames)];
  DETAIL = 1;
  const lodGeo = toGeometry(lod[0]!.body, { muscle: lod[1]!.body, bone: lod[2]!.body });
  // creases and hollows darker (baked ambient occlusion, bind pose)
  for (const g of [bodyGeo, lodGeo]) g.setAttribute('_ao', new Float32BufferAttribute(bakeAO(g), 1));
  let tackGeo = toGeometry(base.tack, { muscle: muscle.tack, bone: boneVar.tack });
  if (imported) {
    // the imported body, with the code-built mane, forelock and tail (the source horse has none);
    // the tail is moved onto the source's dock, which sits further forward than the loft's
    const hair = (parts: Part[]) => parts.filter((q) => q.hair);
    const hairGeo = toGeometry(hair(base.body), { muscle: hair(muscle.body), bone: hair(boneVar.body) });
    hairGeo.deleteAttribute('normal');
    const hp = hairGeo.getAttribute('position');
    for (let i = 0; i < hp.count; i++) if (hp.getX(i) < -0.9) hp.setXYZ(i, hp.getX(i) + TAIL_SHIFT[0], hp.getY(i) + TAIL_SHIFT[1], hp.getZ(i));
    const body = importedGeometry(imported, [boneNames.indexOf('tail1'), boneNames.indexOf('tail2')]);
    // mane and forelock onto the new crest and forehead, a little proud of the skin
    const hairBone = (i: number) => boneNames[hairGeo.getAttribute('skinIndex').getComponent(i, 0)]!;
    wrapTack(hairGeo, bodyGeo, body, [0.55, 1.42, 0], HORSE_POS.head!, (i) => hp.getX(i) > 0.5 && hp.getY(i) > 1.4 && hairBone(i) !== 'head', (x, y) => x > 0.45 && y > 1.3 && x < 1.35, 0.012);
    wrapTack(hairGeo, bodyGeo, body, [1.08, 2.13, 0], [1.68, 1.5, 0], (i) => hairBone(i) === 'head', (x, y, z) => y > 1.45 && x > 1.0 && !(y > HORSE_POS.head![1] - 0.03 && Math.abs(z) > 0.035), 0.006);
    hairGeo.computeVertexNormals();
    const newBody = mergeGeos([body, hairGeo]);
    newBody.setAttribute('_ao', new Float32BufferAttribute(bakeAO(newBody), 1));
    // tack made for the code-built body: onto the new barrel, and the bridle onto the new head
    const dominant = (i: number) => {
      const si = tackGeo.getAttribute('skinIndex');
      const sw = tackGeo.getAttribute('skinWeight');
      let best = 0;
      for (let k = 1; k < 4; k++) if (sw.getComponent(i, k) > sw.getComponent(i, best)) best = k;
      return boneNames[si.getComponent(i, best)]!;
    };
    const onBody = (i: number) => ['pelvis', 'spine1', 'spine2', 'withers'].includes(dominant(i));
    const onHead = (i: number) => dominant(i) === 'head';
    // (the cloth is coarse: it stands off a little more so the body never shows through between its rings)
    wrapTack(tackGeo, bodyGeo, body, [-0.55, 1.22, 0], [0.75, 1.22, 0], onBody, (x, y) => x > -0.6 && x < 0.8 && y > 0.75, 0.022);
    // the head without the ears (the new ears are larger: the crownpiece goes behind them, not over them)
    const skull = (x: number, y: number, z: number) => y > 1.45 && x > 1.0 && !(y > HORSE_POS.head![1] - 0.03 && Math.abs(z) > 0.035);
    // the axis runs through the middle of the skull from behind the poll, so the crownpiece is covered too
    const steel = (i: number) => (tackGeo.getAttribute('_mat').getX(i) === TACK_MAT.steel ? `steel${tackGeo.getAttribute('position').getZ(i) > 0.02 ? 'L' : tackGeo.getAttribute('position').getZ(i) < -0.02 ? 'R' : 'C'}` : null);
    wrapTack(tackGeo, bodyGeo, body, [1.08, 2.13, 0], [1.68, 1.5, 0], onHead, skull, 0.006, steel);
    tackGeo.computeVertexNormals();
    bodyGeo.copy(newBody);
    // the distant LOD: the clustered body (scripts/retargetHorse.py) with the same hair
    if (importedLod) {
      const lodBody = mergeGeos([importedGeometry(importedLod, [boneNames.indexOf('tail1'), boneNames.indexOf('tail2')]), hairGeo]);
      lodBody.setAttribute('_ao', new Float32BufferAttribute(bakeAO(lodBody), 1));
      lodGeo.copy(lodBody);
    } else lodGeo.copy(newBody);
  }
  for (const [name, geo, color] of [['horse_body', bodyGeo, 0x7a4426], ['horse_body_lod1', lodGeo, 0x7a4426], ['horse_tack', tackGeo, 0x333333]] as const) {
    const mat = new MeshStandardMaterial({ color, roughness: 0.6, vertexColors: true });
    mat.name = name === 'horse_tack' ? 'tack' : 'coat';
    const mesh = new SkinnedMesh(geo, mat);
    mesh.name = name;
    mesh.morphTargetDictionary = { muscle: 0, bone: 1 };
    mesh.morphTargetInfluences = [0, 0];
    mesh.bind(skeleton);
    group.add(mesh);
  }
  return group;
}

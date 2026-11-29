import { Bone, BufferGeometry, Color, Float32BufferAttribute, Group, MeshStandardMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute } from 'three';
import { chainWeights, loft, merge, refine, type ChainSegment, type MeshData, type Section, type V3 } from './Loft';

/**
 * Original jockey model, built in code (Phase 8-3). Author: this project.
 *
 * Conventions shared with the runtime (JockeyModel.ts, JockeyAnimator.ts) and
 * any replacement GLB:
 *  - metres, Y up, facing +X, left side +Z; bind pose standing upright on y = 0,
 *    arms angled forward (ARM);
 *  - bone names in JOCKEY_BONES (humanoid: hips → spine1 → spine2 → chest →
 *    neck → head; clavicle → upperArm → forearm → hand; thigh → shin → foot →
 *    toe; suffix _L / _R). "whip" is parented to the root: the animator puts it
 *    in whichever hand holds it;
 *  - one material. COLOR_0 is the albedo of fixed parts (skin, breeches, boots,
 *    gloves, goggles, whip); the float attribute `_region` marks the silks:
 *    0 fixed, 1 body, 2 sleeves, 3 cap, 4 cap button. The runtime material
 *    colours and patterns the silks from data (勝負服);
 *  - two meshes on the same skeleton: "jockey_body" and "jockey_lod1" (distant).
 */

export const JOCKEY_BONES: [name: string, parent: string | null, pos: V3][] = [
  ['root', null, [0, 0, 0]],
  ['hips', 'root', [0, 0.92, 0]],
  ['spine1', 'hips', [0, 1.02, 0]],
  ['spine2', 'spine1', [0, 1.13, 0]],
  ['chest', 'spine2', [0, 1.24, 0]],
  ['neck', 'chest', [0, 1.4, 0]],
  ['head', 'neck', [0.005, 1.47, 0]],
  ['whip', 'root', [0.4, 0.965, -0.245]],
];
// Arms rest angled forward (~40°): every riding pose has the hands forward on the reins, so
// a forward bind pose keeps the shoulder's rotation (and skin stretch) moderate.
const ARM: [string, V3][] = [
  ['clavicle', [0, 1.36, 0.04]],
  ['upperArm', [0, 1.35, 0.165]],
  ['forearm', [0.17, 1.13, 0.215]],
  ['hand', [0.36, 0.99, 0.24]],
];
const LEG: [string, V3][] = [
  ['thigh', [0, 0.89, 0.085]],
  ['shin', [0.01, 0.48, 0.09]],
  ['foot', [-0.01, 0.085, 0.09]],
  ['toe', [0.12, 0.025, 0.09]],
];
for (const [side, s] of [['L', 1], ['R', -1]] as const) {
  ARM.forEach(([n, p], i) => JOCKEY_BONES.push([`${n}_${side}`, i === 0 ? 'chest' : `${ARM[i - 1]![0]}_${side}`, [p[0], p[1], p[2] * s]]));
  LEG.forEach(([n, p], i) => JOCKEY_BONES.push([`${n}_${side}`, i === 0 ? 'hips' : `${LEG[i - 1]![0]}_${side}`, [p[0], p[1], p[2] * s]]));
}
export const JOCKEY_POS = Object.fromEntries(JOCKEY_BONES.map(([n, , p]) => [n, p])) as Record<string, V3>;
/** End points of the last bone of each limb (for lengths). */
export const HAND_END: V3 = [0.44, 0.94, 0.25];
export const TOE_END: V3 = [0.19, 0.02, 0.09];
export const WHIP_LENGTH = 0.62;

export const JOCKEY_REGION = { fixed: 0, body: 1, sleeves: 2, cap: 3, capButton: 4 } as const;

const srgb = (hex: string): V3 => {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
};
const SKIN = srgb('#d9a77f');
const BREECHES = srgb('#f1f0ea');
const BOOT = srgb('#151515');
const BOOT_TOP = srgb('#7a4a22');
const GLOVE = srgb('#ececec');
const GOGGLE = srgb('#1d2228');
const LIP = srgb('#a8635a');
const STRAP = srgb('#2a2a2a');
const WHIP = srgb('#1a1a1a');
const SILK = srgb('#ffffff');

interface Part {
  data: MeshData;
  chain: ChainSegment[];
  region: number;
  /** Joint blend width (fraction of a segment); wider for the hip, which flexes past 90° when riding. */
  blend?: number;
}

/** Geometry detail: LOD0 (near) or LOD1 (distant). */
interface Detail {
  ring: number;
  refine: number;
}

const mirror = (p: V3, s: number): V3 => [p[0], p[1], p[2] * s];

function parts(boneNames: string[], d: Detail): Part[] {
  const bone = (n: string) => {
    const i = boneNames.indexOf(n);
    if (i < 0) throw new Error(`jockey bone ${n} missing`);
    return i;
  };
  const seg = (b: string, from: V3, to: V3): ChainSegment => ({ bone: bone(b), from, to });
  const P = JOCKEY_POS;
  const ring = (n: number) => Math.max(5, Math.round(n * (d.ring / 14)));
  const ref = (s: Section[]) => (d.refine > 1 ? refine(s, d.refine) : s);
  // vertical sections (torso, head): w = half width (z), h = half depth (x)
  const V = (x: number, y: number, w: number, h: number, mask: V3, n = 2.3): Section => ({ c: [x, y, 0], w, h, n, mask });
  const out: Part[] = [];

  // --- torso: silks over the chest, breeches over the pelvis (silks tucked in) ---
  const spineChain = [
    seg('hips', [0, 0.86, 0], P.spine1!),
    seg('spine1', P.spine1!, P.spine2!),
    seg('spine2', P.spine2!, P.chest!),
    seg('chest', P.chest!, P.neck!),
    seg('neck', P.neck!, P.head!),
  ];
  out.push({
    region: JOCKEY_REGION.body,
    chain: spineChain,
    data: loft(
      ref([
        V(0, 0.95, 0.146, 0.106, SILK),
        V(0, 1.0, 0.143, 0.102, SILK),
        V(0, 1.05, 0.14, 0.1, SILK),
        V(0.004, 1.12, 0.152, 0.104, SILK),
        V(0.008, 1.21, 0.168, 0.11, SILK),
        V(0.006, 1.29, 0.178, 0.106, SILK),
        V(0, 1.35, 0.168, 0.094, SILK),
        V(0, 1.395, 0.11, 0.072, SILK),
        V(0.004, 1.425, 0.058, 0.056, SILK),
      ]),
      ring(16),
      [1, 0, 0],
      { start: true },
    ),
  });
  out.push({
    region: JOCKEY_REGION.fixed,
    chain: spineChain,
    data: loft(
      ref([V(0, 0.8, 0.1, 0.075, BREECHES), V(0, 0.85, 0.133, 0.094, BREECHES), V(0, 0.92, 0.138, 0.098, BREECHES), V(0, 0.99, 0.134, 0.097, BREECHES)]),
      ring(16),
      [1, 0, 0],
      { start: true },
    ),
  });

  for (const s of [1, -1]) {
    const S = s > 0 ? 'L' : 'R';
    const j = (n: string) => P[`${n}_${S}`]!;
    // --- leg: breeches to below the knee, then the boot over it ---
    const hipTop = mirror([0, 0.99, 0.075], s);
    const legChain = [seg('hips', hipTop, j('thigh')), seg(`thigh_${S}`, j('thigh'), j('shin')), seg(`shin_${S}`, j('shin'), j('foot')), seg(`foot_${S}`, j('foot'), j('toe'))];
    const T = (c: V3, w: number, h: number, mask: V3): Section => ({ c, w, h, n: 2.1, mask });
    const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    out.push({
      region: JOCKEY_REGION.fixed,
      chain: legChain,
      blend: 0.5,
      data: loft(
        ref([
          T(hipTop, 0.07, 0.075, BREECHES),
          T(j('thigh'), 0.08, 0.088, BREECHES),
          T(lerp(j('thigh'), j('shin'), 0.4), 0.072, 0.08, BREECHES),
          T(lerp(j('thigh'), j('shin'), 0.8), 0.056, 0.06, BREECHES),
          T(j('shin'), 0.05, 0.055, BREECHES),
          T(lerp(j('shin'), j('foot'), 0.25), 0.045, 0.049, BREECHES),
        ]),
        ring(12),
        [1, 0, 0],
        { start: true, end: true },
      ),
    });
    // boots end a few cm below the knee, clear of the crease when the knee bends
    const bootTop = lerp(j('shin'), j('foot'), 0.1);
    out.push({
      region: JOCKEY_REGION.fixed,
      chain: legChain,
      data: loft(
        ref([
          T(bootTop, 0.054, 0.059, BOOT_TOP),
          T(lerp(j('shin'), j('foot'), 0.18), 0.053, 0.058, BOOT_TOP),
          T(lerp(j('shin'), j('foot'), 0.185), 0.053, 0.058, BOOT),
          T(lerp(j('shin'), j('foot'), 0.3), 0.051, 0.058, BOOT),
          T(lerp(j('shin'), j('foot'), 0.7), 0.04, 0.045, BOOT),
          T(j('foot'), 0.036, 0.042, BOOT),
        ]),
        ring(12),
        [1, 0, 0],
        { start: true, end: true },
      ),
    });
    // foot: heel → ball → toe, horizontal
    const H = (c: V3, w: number, h: number): Section => ({ c, w, h, n: 2.4, mask: BOOT });
    out.push({
      region: JOCKEY_REGION.fixed,
      chain: [seg(`foot_${S}`, mirror([-0.06, 0.05, 0.09], s), j('toe')), seg(`toe_${S}`, j('toe'), mirror(TOE_END, s))],
      data: loft(
        ref([H(mirror([-0.065, 0.055, 0.09], s), 0.026, 0.03), H(mirror([-0.03, 0.05, 0.09], s), 0.036, 0.045), H(mirror([0.06, 0.04, 0.09], s), 0.04, 0.034), H(j('toe'), 0.042, 0.027), H(mirror([0.17, 0.022, 0.09], s), 0.03, 0.02), H(mirror(TOE_END, s), 0.012, 0.01)]),
        ring(10),
        [0, 1, 0],
        { start: true, end: true },
      ),
    });

    // --- arm: sleeve to the wrist, glove over the cuff ---
    const shoulderIn = mirror([0, 1.345, 0.11], s);
    const armChain = [seg(`clavicle_${S}`, j('clavicle'), j('upperArm')), seg(`upperArm_${S}`, j('upperArm'), j('forearm')), seg(`forearm_${S}`, j('forearm'), j('hand')), seg(`hand_${S}`, j('hand'), mirror(HAND_END, s))];
    out.push({
      region: JOCKEY_REGION.sleeves,
      chain: armChain,
      blend: 0.5,
      data: loft(
        ref([
          T(shoulderIn, 0.045, 0.05, SILK),
          T(lerp(shoulderIn, j('upperArm'), 0.6), 0.053, 0.056, SILK),
          T(j('upperArm'), 0.054, 0.056, SILK),
          T(lerp(j('upperArm'), j('forearm'), 0.5), 0.05, 0.05, SILK),
          T(j('forearm'), 0.043, 0.045, SILK),
          T(lerp(j('forearm'), j('hand'), 0.5), 0.042, 0.04, SILK),
          T(lerp(j('forearm'), j('hand'), 0.93), 0.034, 0.033, SILK),
        ]),
        ring(12),
        [1, 0, 0],
        { start: true, end: true },
      ),
    });
    // glove: a gripping fist
    out.push({
      region: JOCKEY_REGION.fixed,
      chain: armChain,
      data: loft(
        ref([
          T(lerp(j('forearm'), j('hand'), 0.86), 0.04, 0.038, GLOVE),
          T(lerp(j('forearm'), j('hand'), 0.97), 0.037, 0.035, GLOVE),
          T(j('hand'), 0.034, 0.03, GLOVE),
          T(lerp(j('hand'), mirror(HAND_END, s), 0.45), 0.03, 0.047, GLOVE),
          T(lerp(j('hand'), mirror(HAND_END, s), 0.85), 0.026, 0.042, GLOVE),
          T(mirror(HAND_END, s), 0.012, 0.02, GLOVE),
        ]),
        ring(10),
        [1, 0, 0],
        { start: true, end: true },
      ),
    });
    // fingers curled over the rein and a thumb along the index finger (the fist alone was a tube)
    {
      const base = lerp(j('hand'), mirror(HAND_END, s), 0.5);
      const at = (dx: number, dy: number, lat: number): V3 => [base[0] + dx, base[1] + dy, base[2] + lat * s];
      for (let f = 0; f < 4; f++) {
        const lat = (f - 1.5) * 0.0105;
        const len = 1 - 0.1 * Math.abs(f - 1.2);
        const pts: V3[] = [at(-0.005, 0.034, lat), at(0.02 * len, 0.042, lat), at(0.045 * len, 0.028, lat), at(0.05 * len, 0.006, lat), at(0.036 * len, -0.012, lat)];
        out.push({
          region: JOCKEY_REGION.fixed,
          chain: armChain,
          data: loft(pts.map((c, i) => ({ c, w: 0.0085 - i * 0.0006, h: 0.0085 - i * 0.0006, n: 2, mask: GLOVE })), 6, [0, 0, 1], { start: true, end: true }),
        });
      }
      const thumb: V3[] = [at(-0.035, 0.012, -0.031), at(-0.005, 0.03, -0.028), at(0.03, 0.038, -0.02), at(0.05, 0.034, -0.014)];
      out.push({
        region: JOCKEY_REGION.fixed,
        chain: armChain,
        data: loft(thumb.map((c, i) => ({ c, w: 0.0105 - i * 0.0012, h: 0.0105 - i * 0.0012, n: 2, mask: GLOVE })), 6, [0, 0, 1], { start: true, end: true }),
      });
    }
    // goggle lens
    out.push({
      region: JOCKEY_REGION.fixed,
      chain: [seg('head', [0.08, 1.52, 0.035 * s], [0.1, 1.53, 0.035 * s])],
      data: loft(
        [
          { c: [0.096, 1.528, 0.034 * s], w: 0.026, h: 0.017, n: 2.8, mask: GOGGLE },
          { c: [0.106, 1.528, 0.035 * s], w: 0.03, h: 0.02, n: 2.8, mask: GOGGLE },
          { c: [0.114, 1.528, 0.036 * s], w: 0.027, h: 0.018, n: 2.8, mask: GOGGLE },
        ],
        ring(10),
        [0, 1, 0],
        { start: true, end: true },
      ),
    });
  }

  // --- neck, head and face ---
  const headChain = [seg('neck', P.neck!, P.head!), seg('head', P.head!, [0.0, 1.66, 0])];
  out.push({
    region: JOCKEY_REGION.fixed,
    chain: headChain,
    data: loft(ref([V(0, 1.38, 0.05, 0.055, SKIN), V(0.005, 1.43, 0.047, 0.052, SKIN), V(0.01, 1.47, 0.05, 0.055, SKIN)]), ring(12), [1, 0, 0]),
  });
  out.push({
    region: JOCKEY_REGION.fixed,
    chain: headChain,
    data: loft(
      ref([
        V(0.035, 1.425, 0.035, 0.04, SKIN),
        V(0.028, 1.445, 0.058, 0.075, SKIN),
        V(0.018, 1.483, 0.071, 0.089, SKIN, 2.2),
        V(0.012, 1.52, 0.078, 0.096, SKIN),
        V(0.006, 1.56, 0.078, 0.097, SKIN),
        V(0, 1.6, 0.07, 0.088, SKIN),
        V(-0.004, 1.625, 0.048, 0.062, SKIN),
        V(-0.006, 1.64, 0.012, 0.015, SKIN),
      ]),
      ring(16),
      [1, 0, 0],
      { start: true, end: true },
    ),
  });
  // ears
  for (const side of [1, -1]) {
    out.push({
      region: JOCKEY_REGION.fixed,
      chain: headChain,
      data: loft(
        [
          { c: [0.0, 1.512, 0.075 * side], w: 0.004, h: 0.026, n: 2, mask: SKIN },
          { c: [-0.002, 1.514, 0.083 * side], w: 0.008, h: 0.03, n: 2, mask: SKIN },
          { c: [-0.004, 1.516, 0.088 * side], w: 0.003, h: 0.02, n: 2, mask: SKIN },
        ],
        ring(8),
        [0, 1, 0],
        { start: true, end: true },
      ),
    });
  }
  // nose
  out.push({
    region: JOCKEY_REGION.fixed,
    chain: headChain,
    data: loft(
      [
        { c: [0.09, 1.515, 0], w: 0.011, h: 0.014, mask: SKIN },
        { c: [0.104, 1.5, 0], w: 0.012, h: 0.012, mask: SKIN },
        { c: [0.11, 1.494, 0], w: 0.004, h: 0.004, mask: SKIN },
      ],
      ring(8),
      [0, 1, 0],
      { start: true, end: true },
    ),
  });
  // mouth: a closed lip line and a slightly fuller lower lip, on the face's front a little below the nose
  for (const [y, w, h, x] of [[1.466, 0.021, 0.0028, 0.0], [1.458, 0.017, 0.0032, 0.001]] as const) {
    out.push({
      region: JOCKEY_REGION.fixed,
      chain: headChain,
      data: loft(
        [
          { c: [0.092 + x, y, 0], w, h, mask: LIP },
          { c: [0.101 + x, y, 0], w, h, mask: LIP },
          { c: [0.1055 + x, y, 0], w: w * 0.8, h: h * 0.6, mask: LIP },
        ],
        ring(8),
        [0, 1, 0],
        { start: true, end: true },
      ),
    });
  }
  // goggles strap around the head
  out.push({
    region: JOCKEY_REGION.fixed,
    chain: headChain,
    data: loft([V(0.012, 1.519, 0.081, 0.1, STRAP), V(0.012, 1.533, 0.081, 0.1, STRAP)], ring(16), [1, 0, 0]),
  });
  // --- helmet with the silk cap cover, peak and button ---
  out.push({
    region: JOCKEY_REGION.cap,
    chain: headChain,
    data: loft(
      ref([
        V(0.012, 1.535, 0.09, 0.108, SILK),
        V(0.01, 1.565, 0.094, 0.112, SILK),
        V(0.005, 1.6, 0.088, 0.104, SILK),
        V(0, 1.632, 0.07, 0.084, SILK),
        V(-0.004, 1.655, 0.038, 0.046, SILK),
        V(-0.005, 1.664, 0.006, 0.007, SILK),
      ]),
      ring(16),
      [1, 0, 0],
      { start: true, end: true },
    ),
  });
  out.push({
    region: JOCKEY_REGION.cap,
    chain: headChain,
    data: loft(
      [
        { c: [0.1, 1.548, 0], w: 0.072, h: 0.007, n: 2.6, mask: SILK },
        { c: [0.125, 1.542, 0], w: 0.066, h: 0.006, n: 2.6, mask: SILK },
        { c: [0.148, 1.535, 0], w: 0.046, h: 0.004, n: 2.6, mask: SILK },
      ],
      ring(10),
      [0, 1, 0],
      { start: true, end: true },
    ),
  });
  out.push({
    region: JOCKEY_REGION.capButton,
    chain: headChain,
    data: loft(
      [
        { c: [-0.005, 1.658, 0], w: 0.004, h: 0.004, mask: SILK },
        { c: [-0.005, 1.668, 0], w: 0.017, h: 0.017, mask: SILK },
        { c: [-0.005, 1.68, 0], w: 0.012, h: 0.012, mask: SILK },
        { c: [-0.005, 1.686, 0], w: 0.002, h: 0.002, mask: SILK },
      ],
      ring(8),
      [1, 0, 0],
      { start: true, end: true },
    ),
  });

  // --- whip: shaft from the grip, leather popper at the end ---
  const g = JOCKEY_POS.whip!;
  const at = (t: number): V3 => [g[0], g[1] + 0.06 - t * (WHIP_LENGTH + 0.06), g[2]];
  out.push({
    region: JOCKEY_REGION.fixed,
    chain: [seg('whip', at(0), at(1))],
    data: loft(
      [
        { c: at(0), w: 0.01, h: 0.01, mask: WHIP },
        { c: at(0.12), w: 0.009, h: 0.009, mask: WHIP },
        { c: at(0.9), w: 0.005, h: 0.005, mask: WHIP },
        { c: at(0.905), w: 0.022, h: 0.003, mask: WHIP, n: 3 },
        { c: at(1), w: 0.02, h: 0.003, mask: WHIP, n: 3 },
      ],
      ring(6),
      [1, 0, 0],
      { start: true, end: true },
    ),
  });
  return out;
}

function toGeometry(ps: Part[]): BufferGeometry {
  let all: MeshData = { positions: [], indices: [], masks: [], skinAnchors: [], ringOf: [], dirs: [] };
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const region: number[] = [];
  for (const part of ps) {
    for (const a of part.data.skinAnchors) {
      const w = chainWeights(a, part.chain, part.blend ?? 0.3);
      skinIndex.push(...w.idx);
      skinWeight.push(...w.w);
      region.push(part.region);
    }
    all = merge(all, part.data);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(all.positions, 3));
  geo.setAttribute('color', new Float32BufferAttribute(all.masks, 3));
  geo.setAttribute('_region', new Float32BufferAttribute(region, 1));
  geo.setAttribute('skinIndex', new Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new Float32BufferAttribute(skinWeight, 4));
  geo.setIndex(all.indices);
  geo.computeVertexNormals();
  return geo;
}

/** Builds the jockey: a Group with the skeleton, "jockey_body" (near) and "jockey_lod1" (distant). */
export function buildJockeyModel(): Group {
  const boneNames = JOCKEY_BONES.map(([n]) => n);
  const bones = new Map<string, Bone>();
  for (const [name, parent, pos] of JOCKEY_BONES) {
    const b = new Bone();
    b.name = name;
    const pp = parent ? JOCKEY_POS[parent]! : ([0, 0, 0] as V3);
    b.position.set(pos[0] - pp[0], pos[1] - pp[1], pos[2] - pp[2]);
    bones.set(name, b);
    if (parent) bones.get(parent)!.add(b);
  }
  const group = new Group();
  group.name = 'jockey';
  group.add(bones.get('root')!);
  group.updateMatrixWorld(true);
  const skeleton = new Skeleton(boneNames.map((n) => bones.get(n)!));
  const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, vertexColors: true });
  mat.name = 'jockey';
  for (const [name, detail] of [['jockey_body', { ring: 14, refine: 3 }], ['jockey_lod1', { ring: 6, refine: 1 }]] as const) {
    const mesh = new SkinnedMesh(toGeometry(parts(boneNames, detail)), mat);
    mesh.name = name;
    mesh.bind(skeleton);
    group.add(mesh);
  }
  return group;
}

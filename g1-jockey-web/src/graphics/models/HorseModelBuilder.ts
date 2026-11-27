import { Bone, BufferGeometry, Float32BufferAttribute, Group, MeshStandardMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute } from 'three';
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
  ['earL', 'head', [1.1, 2.15, 0.07]],
  ['earR', 'head', [1.1, 2.15, -0.07]],
  ['bit', 'head', [1.47, 1.7, 0]],
  ['saddle', 'spine2', [0.18, 1.66, 0]],
  // stirrup tread centres: outside the barrel at the girth line (racing irons are short)
  ['stirrupL', 'saddle', [0.34, 1.4, 0.43]],
  ['stirrupR', 'saddle', [0.34, 1.4, -0.43]],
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
export const legJointNames = (leg: string) => (leg.endsWith('F') ? FORE : HIND).map(([j]) => `${leg}_${j}`);

export interface BuildParams {
  /** 0..1 extra muscle (hindquarters, chest, forearm, gaskin). */
  muscle: number;
  /** 0..1 extra bone (thicker cannons and joints). */
  bone: number;
}

export const HORSE_POS = Object.fromEntries(HORSE_BONES.map(([n, , p]) => [n, p])) as Record<string, V3>;
const POS = HORSE_POS;

interface Part {
  data: MeshData;
  chain: ChainSegment[];
  /** Custom skin weights (e.g. reins blending linearly between two bones). */
  weights?: (anchor: V3) => { idx: [number, number, number, number]; w: [number, number, number, number] };
}

function seg(bones: string[], names: string[], from: V3, to: V3, bone: string): ChainSegment {
  void names;
  return { bone: bones.indexOf(bone), from, to };
}

/** Geometry (positions, masks, topology) for given build params; topology is the same for every param set. */
export function horseParts(p: BuildParams, boneNames: string[]): { body: Part[]; tack: Part[] } {
  const m = 1 + 0.1 * p.muscle;
  const b = 1 + 0.18 * p.bone;
  const S = (x: number, y: number, w: number, h: number, n = 2.3, mask?: V3): Section => ({ c: [x, y, 0], w, h, n, ...(mask ? { mask } : {}) });
  // Body: rump → barrel → chest
  const body = loft(
    refine(
      [
        S(-0.99, 1.33, 0.05, 0.06),
        S(-0.93, 1.31, 0.27 * m, 0.27 * m),
        S(-0.84, 1.27, 0.36 * m, 0.34 * m),
        S(-0.6, 1.26, 0.38 * m, 0.36 * m),
        S(-0.3, 1.25, 0.36, 0.33),
        S(0.0, 1.22, 0.38, 0.37),
        S(0.3, 1.21, 0.38, 0.38),
        S(0.55, 1.23, 0.35 * m, 0.38),
        S(0.75, 1.27, 0.29 * m, 0.35),
        S(0.86, 1.31, 0.2, 0.24),
        S(0.9, 1.34, 0.08, 0.1),
      ],
      3,
    ),
    24,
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
  // Neck: base deep, tapering to the poll
  const neckS: Section[] = [
    S(0.58, 1.36, 0.27 * m, 0.4),
    S(0.74, 1.56, 0.22, 0.31),
    S(0.9, 1.77, 0.17, 0.23),
    S(1.03, 1.93, 0.14, 0.17),
    S(1.12, 2.03, 0.12, 0.14),
  ];
  const neck = loft(refine(neckS, 3), 18, [0, 1, 0], { end: true });
  const neckChain = [
    seg(boneNames, [], [0.58, 1.36, 0], POS.neck1!, 'withers'),
    seg(boneNames, [], POS.neck1!, POS.neck2!, 'neck1'),
    seg(boneNames, [], POS.neck2!, POS.head!, 'neck2'),
    seg(boneNames, [], POS.head!, [1.2, 2.1, 0], 'head'),
  ];
  // Mane along the crest
  const mane = loft(
    refine(
      [S(0.66, 1.79, 0.03, 0.05, 2, [1, 0, 0]), S(0.8, 1.9, 0.03, 0.06, 2, [1, 0, 0]), S(0.95, 2.04, 0.025, 0.05, 2, [1, 0, 0]), S(1.08, 2.15, 0.02, 0.04, 2, [1, 0, 0])],
      2,
    ),
    6,
    [0, 1, 0],
    { start: true, end: true },
  );
  // Head: poll → forehead → nose → muzzle
  const head = loft(
    refine(
      [
        S(1.11, 2.04, 0.12, 0.15),
        S(1.2, 1.97, 0.115, 0.15),
        S(1.3, 1.86, 0.095, 0.125),
        S(1.4, 1.76, 0.08, 0.105),
        S(1.48, 1.68, 0.075, 0.095, 2, [0, 0, 0.7]),
        S(1.54, 1.62, 0.07, 0.085, 2, [0, 0, 1]),
        S(1.565, 1.59, 0.05, 0.06, 2, [0, 0, 1]),
      ],
      3,
    ),
    16,
    [0, 1, 0],
    { start: true, end: true },
  );
  const headChain = [seg(boneNames, [], [1.05, 2.1, 0], [1.6, 1.55, 0], 'head')];
  const ear = (side: number) =>
    loft(
      [
        { c: [1.1, 2.15, 0.07 * side], w: 0.035, h: 0.025, mask: [0.2, 0, 0] },
        { c: [1.09, 2.22, 0.075 * side], w: 0.03, h: 0.02, mask: [0.4, 0, 0] },
        { c: [1.08, 2.3, 0.08 * side], w: 0.004, h: 0.004, mask: [0.7, 0, 0] },
      ],
      6,
      [1, 0, 0],
      { start: true, end: true },
    );
  // Tail: dock then hair
  const tail = loft(
    refine(
      [
        { c: [-1.0, 1.35, 0], w: 0.06, h: 0.05, mask: [1, 0, 0] },
        { c: [-1.1, 1.18, 0], w: 0.09, h: 0.06, mask: [1, 0, 0] },
        { c: [-1.15, 0.95, 0], w: 0.1, h: 0.06, mask: [1, 0, 0] },
        { c: [-1.18, 0.72, 0], w: 0.08, h: 0.05, mask: [1, 0, 0] },
        { c: [-1.2, 0.55, 0], w: 0.03, h: 0.02, mask: [1, 0, 0] },
      ],
      2,
    ),
    8,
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
    const top: V3 = [j[0]![0], j[0]![1] + 0.06, z * 0.7];
    // radii (half width, half depth) down the leg
    const r = fore
      ? // top, shoulder, elbow, forearm, knee, cannon, fetlock, pastern, hoof
        [[0.13 * m, 0.17 * m], [0.12 * m, 0.16 * m], [0.095 * m, 0.12 * m], [0.072 * m, 0.088 * m], [0.058 * b, 0.064 * b], [0.04 * b, 0.05 * b], [0.05 * b, 0.056 * b], [0.04 * b, 0.045], [0.055, 0.06]]
      : // top, hip, stifle, gaskin, hock, cannon, fetlock, pastern, hoof
        [[0.15 * m, 0.2 * m], [0.15 * m, 0.19 * m], [0.12 * m, 0.16 * m], [0.08 * m, 0.12 * m], [0.058 * b, 0.09 * b], [0.042 * b, 0.055 * b], [0.05 * b, 0.058 * b], [0.04 * b, 0.045], [0.056, 0.062]];
    const pts: V3[] = [top, j[0]!, j[1]!, v3.lerp(j[1]!, j[2]!, 0.5), j[2]!, v3.lerp(j[2]!, j[3]!, 0.5), j[3]!, v3.lerp(j[3]!, j[4]!, 0.6), j[4]!];
    const ground: V3 = [j[4]![0] + 0.03, 0.0, z];
    const sections: Section[] = pts.map((c, i) => {
      const pointsMask = c[1] < 0.62 ? Math.min(1, (0.62 - c[1]) / 0.12) : 0;
      return { c, w: r[i]![0]!, h: r[i]![1]!, n: 2.2, mask: [pointsMask, 0, 0] };
    });
    sections.push({ c: [ground[0], 0.05, z], w: 0.065, h: 0.07, mask: [1, 1, 0] });
    sections.push({ c: [ground[0], 0.0, z], w: 0.068, h: 0.075, mask: [1, 1, 0] });
    const data = loft(refine(sections, 2), 12, [1, 0, 0], { start: true, end: true });
    const chain = names.map((n, i) => seg(boneNames, [], j[i]!, i < names.length - 1 ? j[i + 1]! : ground, n));
    chain.unshift(seg(boneNames, [], top, j[0]!, names[0]!));
    void side;
    return { data, chain };
  });

  // --- tack (separate material) ---
  const T = (x: number, y: number, w: number, h: number, mask: V3, span: [number, number]): Section => ({ c: [x, y, 0], w, h, n: 2.3, mask, span });
  const cloth = loft(
    [T(-0.12, 1.23, 0.385, 0.365, [1, 0, 0], [0.45, Math.PI - 0.45]), T(0.1, 1.22, 0.39, 0.385, [1, 0, 0], [0.45, Math.PI - 0.45]), T(0.32, 1.21, 0.39, 0.39, [1, 0, 0], [0.45, Math.PI - 0.45]), T(0.5, 1.22, 0.37, 0.39, [1, 0, 0], [0.45, Math.PI - 0.45])],
    10,
    [0, 1, 0],
  );
  const saddle = loft(
    [T(-0.02, 1.22, 0.2, 0.43, [0, 1, 0], [0.9, Math.PI - 0.9]), T(0.14, 1.21, 0.2, 0.44, [0, 1, 0], [0.9, Math.PI - 0.9]), T(0.32, 1.21, 0.19, 0.44, [0, 1, 0], [0.9, Math.PI - 0.9])],
    6,
    [0, 1, 0],
  );
  const girth = loft([T(0.42, 1.22, 0.39, 0.395, [0, 0, 1], [0, Math.PI * 2]), T(0.48, 1.22, 0.385, 0.395, [0, 0, 1], [0, Math.PI * 2])], 24, [0, 1, 0]);
  const noseband = loft([{ c: [1.42, 1.74, 0], w: 0.09, h: 0.115, mask: [0, 1, 0], span: [0, Math.PI * 2] }, { c: [1.45, 1.71, 0], w: 0.09, h: 0.11, mask: [0, 1, 0], span: [0, Math.PI * 2] }], 14, [0, 1, 0]);
  const headpiece = loft([{ c: [1.12, 2.06, 0], w: 0.13, h: 0.16, mask: [0, 1, 0], span: [0, Math.PI * 2] }, { c: [1.15, 2.03, 0], w: 0.13, h: 0.16, mask: [0, 1, 0], span: [0, Math.PI * 2] }], 14, [0, 1, 0]);
  return {
    body: [
      { data: body, chain: bodyChain },
      { data: neck, chain: neckChain },
      { data: mane, chain: neckChain },
      { data: head, chain: headChain },
      { data: ear(1), chain: [seg(boneNames, [], POS.earL!, [1.08, 2.3, 0.08], 'earL')] },
      { data: ear(-1), chain: [seg(boneNames, [], POS.earR!, [1.08, 2.3, -0.08], 'earR')] },
      { data: tail, chain: tailChain },
      ...legs,
    ],
    tack: [
      { data: cloth, chain: bodyChain },
      { data: saddle, chain: bodyChain },
      { data: girth, chain: bodyChain },
      { data: noseband, chain: headChain },
      { data: headpiece, chain: headChain },
      ...stirrupsAndReins(boneNames),
    ],
  };
}

/** Stirrup leathers and irons (on the stirrup bones), reins from the bit rings to the rein bones. */
function stirrupsAndReins(boneNames: string[]): Part[] {
  const bi = (n: string) => boneNames.indexOf(n);
  const out: Part[] = [];
  const LEATHER: V3 = [0, 1, 0];
  const IRON: V3 = [0, 0, 0.75];
  const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  for (const side of [1, -1]) {
    const S = side > 0 ? 'L' : 'R';
    const tread = POS[`stirrup${S}`]!;
    const top: V3 = [0.27, 1.6, 0.2 * side];
    const ironTop: V3 = [tread[0], tread[1] + 0.1, tread[2]];
    const leatherChain = [seg(boneNames, [], top, lerp(top, ironTop, 0.5), 'saddle'), seg(boneNames, [], lerp(top, ironTop, 0.5), ironTop, `stirrup${S}`)];
    out.push({
      chain: leatherChain,
      data: loft(
        [0, 0.25, 0.5, 0.75, 1].map((t) => ({ c: lerp(top, ironTop, t), w: 0.003, h: 0.016, n: 4, mask: LEATHER })),
        6,
        [1, 0, 0],
        { start: true, end: true },
      ),
    });
    // iron: an arch across the horse's side (the foot goes through it front to back)
    const ring: Section[] = [];
    for (let k = 0; k <= 16; k++) {
      const a = -Math.PI / 2 + (k / 16) * Math.PI * 2;
      ring.push({ c: [tread[0], tread[1] + 0.05 + 0.05 * Math.sin(a), tread[2] + 0.055 * Math.cos(a)], w: 0.007, h: 0.007, mask: IRON });
    }
    out.push({ chain: [seg(boneNames, [], tread, ironTop, `stirrup${S}`)], data: loft(ring, 6, [1, 0, 0]) });
    out.push({
      chain: [seg(boneNames, [], tread, ironTop, `stirrup${S}`)],
      data: loft(
        [
          { c: [tread[0] - 0.025, tread[1] + 0.003, tread[2]], w: 0.056, h: 0.005, n: 4, mask: IRON },
          { c: [tread[0] + 0.025, tread[1] + 0.003, tread[2]], w: 0.056, h: 0.005, n: 4, mask: IRON },
        ],
        8,
        [0, 1, 0],
        { start: true, end: true },
      ),
    });
    // rein: bit ring → rein bone, weights blending linearly so it stays a taut line between them
    const ringPos: V3 = [1.455, 1.705, 0.078 * side];
    const end = POS[`rein${S}`]!;
    const len = Math.hypot(end[0] - ringPos[0], end[1] - ringPos[1], end[2] - ringPos[2]);
    out.push({
      chain: [],
      weights: (a) => {
        const t = Math.max(0, Math.min(1, ((ringPos[0] - a[0]) * (ringPos[0] - end[0]) + (ringPos[1] - a[1]) * (ringPos[1] - end[1]) + (ringPos[2] - a[2]) * (ringPos[2] - end[2])) / (len * len)));
        return { idx: [bi('bit'), bi(`rein${S}`), 0, 0], w: [1 - t, t, 0, 0] };
      },
      data: loft(
        Array.from({ length: 13 }, (_, k) => ({ c: lerp(ringPos, end, k / 12), w: 0.011, h: 0.0035, n: 4, mask: LEATHER })),
        6,
        [0, 1, 0],
        { start: true, end: true },
      ),
    });
  }
  return out;
}

function toGeometry(parts: Part[], morphs: Record<string, Part[]>): BufferGeometry {
  let all: MeshData = { positions: [], indices: [], masks: [], skinAnchors: [], ringOf: [] };
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  for (const part of parts) {
    for (const a of part.data.skinAnchors) {
      const w = part.weights ? part.weights(a) : chainWeights(a, part.chain);
      skinIndex.push(...w.idx);
      skinWeight.push(...w.w);
    }
    all = merge(all, part.data);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(all.positions, 3));
  g.setAttribute('color', new Float32BufferAttribute(all.masks, 3));
  g.setAttribute('skinIndex', new Uint16BufferAttribute(skinIndex, 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(skinWeight, 4));
  g.setIndex(all.indices);
  g.computeVertexNormals();
  const morphPos: Float32BufferAttribute[] = [];
  for (const [name, mparts] of Object.entries(morphs)) {
    const mp = mparts.flatMap((p) => p.data.positions);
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
export function buildHorseModel(): Group {
  const boneNames = HORSE_BONES.map(([n]) => n);
  const bones = new Map<string, Bone>();
  for (const [name, parent, pos] of HORSE_BONES) {
    const bone = new Bone();
    bone.name = name;
    const pp = parent ? HORSE_BONES.find(([n]) => n === parent)![2] : ([0, 0, 0] as V3);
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
  const tackGeo = toGeometry(base.tack, { muscle: muscle.tack, bone: boneVar.tack });
  for (const [name, geo, color] of [['horse_body', bodyGeo, 0x7a4426], ['horse_tack', tackGeo, 0x333333]] as const) {
    const mat = new MeshStandardMaterial({ color, roughness: 0.6, vertexColors: true });
    mat.name = name === 'horse_body' ? 'coat' : 'tack';
    const mesh = new SkinnedMesh(geo, mat);
    mesh.name = name;
    mesh.morphTargetDictionary = { muscle: 0, bone: 1 };
    mesh.morphTargetInfluences = [0, 0];
    mesh.bind(skeleton);
    group.add(mesh);
  }
  return group;
}

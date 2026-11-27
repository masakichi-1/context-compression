import { Color, MeshStandardMaterial, type Bone, type Group, type Object3D, type SkinnedMesh } from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { HorseData } from '../horse/HorseEntity';

/** Coats (毛色) as body / points (mane, tail, lower legs) / hoof colours. */
export interface CoatSpec {
  label: string;
  body: number;
  points: number;
  hoof: number;
  /** 0..1 dapple strength (芦毛). */
  dapple: number;
}

export const COATS: Record<string, CoatSpec> = {
  bay: { label: '鹿毛', body: 0x7b4424, points: 0x161210, hoof: 0x2a2622, dapple: 0 },
  'dark bay': { label: '黒鹿毛', body: 0x41251a, points: 0x121010, hoof: 0x242120, dapple: 0 },
  black: { label: '青鹿毛', body: 0x1d1714, points: 0x0d0b0a, hoof: 0x1d1b1a, dapple: 0 },
  chestnut: { label: '栗毛', body: 0x9a4f24, points: 0x8c4a22, hoof: 0x4a3a30, dapple: 0 },
  grey: { label: '芦毛', body: 0xb9b7b2, points: 0x6d6b68, hoof: 0x4a4644, dapple: 0.6 },
  white: { label: '白毛', body: 0xf1eee8, points: 0xe8e4dc, hoof: 0xc9b8a8, dapple: 0 },
};

export function coatOf(coat: string): CoatSpec {
  return COATS[coat] ?? COATS[({ 鹿毛: 'bay', 黒鹿毛: 'dark bay', 青鹿毛: 'black', 栗毛: 'chestnut', 芦毛: 'grey', 白毛: 'white' } as Record<string, string>)[coat] ?? 'bay']!;
}

/**
 * Coat material: COLOR_0 holds masks (r points, g hoof, b dark skin), turned
 * into colours in the shader; grey horses get object-space dapples.
 */
export function coatMaterial(spec: CoatSpec): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ roughness: 0.55, metalness: 0, vertexColors: true });
  mat.name = `coat-${spec.label}`;
  const u = {
    uBody: { value: new Color(spec.body) },
    uPoints: { value: new Color(spec.points) },
    uHoof: { value: new Color(spec.hoof) },
    uDapple: { value: spec.dapple },
  };
  mat.userData.uniforms = u;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uBody; uniform vec3 uPoints; uniform vec3 uHoof; uniform float uDapple; varying vec3 vObjPos;')
      .replace(
        '#include <color_fragment>',
        `vec3 coat = uBody;
         if (uDapple > 0.0) {
           float d = sin(vObjPos.x * 23.0) * sin(vObjPos.y * 21.0 + 1.3) * sin(vObjPos.z * 25.0 + 0.7);
           coat *= 1.0 - uDapple * 0.22 * smoothstep(0.15, 0.6, d);
         }
         vec3 c = mix(coat, uPoints, vColor.r);
         c = mix(c, uHoof, vColor.g);
         c = mix(c, vec3(0.09, 0.07, 0.07), vColor.b * 0.85);
         diffuseColor.rgb = c;`,
      );
  };
  mat.customProgramCacheKey = () => 'coat-masks-v1';
  return mat;
}

/** 3×5 bitmap digits for the saddle-cloth number (bit = row * 3 + col, row 0 at the top). */
export const DIGIT_GLYPHS = [31599, 29850, 29671, 31207, 18925, 31183, 31695, 9383, 31727, 31215];

/**
 * Tack material: masks r = saddle cloth (per-horse colour), g = leather,
 * b = white / steel. The cloth carries the horse number (ゼッケン) on both
 * sides, drawn in the shader in bind-pose coordinates; 0 = no number.
 */
export function tackMaterial(cloth: number, number = 0): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ roughness: 0.7, vertexColors: true });
  mat.name = 'tack';
  const u = { uCloth: { value: new Color(cloth) }, uNumber: { value: number } };
  mat.userData.uniforms = u;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 uCloth; uniform int uNumber; varying vec3 vObjPos;
int glyph(int d) {
  if (d == 0) return 31599;
  if (d == 1) return 29850;
  if (d == 2) return 29671;
  if (d == 3) return 31207;
  if (d == 4) return 18925;
  if (d == 5) return 31183;
  if (d == 6) return 31695;
  if (d == 7) return 9383;
  if (d == 8) return 31727;
  if (d == 9) return 31215;
  return 0;
}
// 1 inside a lit cell of the number, -1 outside the panel, 0 panel background
float numberInk(vec2 q) {
  // q: panel coordinates in metres, origin at the panel centre
  if (abs(q.x) > 0.085 || abs(q.y) > 0.05) return -1.0;
  int n = uNumber;
  int digits = n >= 10 ? 2 : 1;
  float cell = 0.014;
  float w = float(digits * 4 - 1) * cell;
  float cx = (q.x + 0.5 * w) / cell;
  float cy = (0.5 * 5.0 * cell - q.y) / cell;
  if (cx < 0.0 || cy < 0.0 || cy >= 5.0 || cx >= float(digits * 4 - 1)) return 0.0;
  int col = int(cx);
  int which = col / 4;
  int c = col - which * 4;
  if (c == 3) return 0.0;
  int d = digits == 2 ? (which == 0 ? n / 10 : n - (n / 10) * 10) : n;
  int bit = int(cy) * 3 + c;
  return float((glyph(d) >> bit) & 1);
}`)
      .replace(
        '#include <color_fragment>',
        `vec3 c = vec3(0.12, 0.08, 0.06) * vColor.g + uCloth * vColor.r + vec3(0.92) * vColor.b;
         c /= max(1.0, vColor.r + vColor.g + vColor.b);
         if (uNumber > 0 && vColor.r > 0.5 && abs(vObjPos.z) > 0.2) {
           // panel on the rear of the cloth; mirrored on the off side so it reads from either side
           float ink = numberInk(vec2((vObjPos.x + 0.02) * sign(vObjPos.z), vObjPos.y - 1.48));
           if (ink >= 0.0) c = mix(vec3(0.95), vec3(0.03), ink);
         }
         diffuseColor.rgb = c;`,
      );
  };
  mat.customProgramCacheKey = () => 'tack-masks-v2';
  return mat;
}

/** Individual build (spec 3-1: 体格・筋肉量・首の長さ・脚の太さ), derived from the horse's data — not just colour. */
export interface HorseBuild {
  /** Overall size multiplier. */
  size: number;
  /** Morph "muscle" 0..1 */
  muscle: number;
  /** Morph "bone" 0..1 */
  bone: number;
  /** Neck length multiplier on neck bone offsets. */
  neck: number;
  /** Leg length multiplier on lower-leg bone offsets. */
  leg: number;
}

export function buildOf(h: HorseData): HorseBuild {
  const a = h.abilities;
  const n = (v: number) => Math.min(1, Math.max(0, v / 100));
  const filly = h.sex === 'filly' || h.sex === 'mare';
  return {
    size: (filly ? 0.965 : 1.0) * (0.985 + 0.04 * n(a.power)),
    muscle: Math.min(1, 0.2 + 0.5 * n(a.power) + 0.4 * n(a.burst) - (filly ? 0.15 : 0)),
    bone: Math.min(1, 0.15 + 0.5 * n(a.power) + 0.3 * (1 - n(a.speed))),
    neck: 0.94 + 0.12 * n(a.strideAptitude),
    leg: 0.96 + 0.08 * n(a.strideAptitude) + 0.02 * n(a.speed),
  };
}

export interface HorseInstance {
  object: Group;
  body: SkinnedMesh;
  tack: SkinnedMesh;
  bones: Map<string, Bone>;
  coat: CoatSpec;
}

/** Creates one horse from the loaded template: own skeleton, shared geometry, own materials and build. */
export function instantiateHorse(template: Object3D, h: HorseData, clothColor: number, number = 0): HorseInstance {
  const object = cloneSkinned(template) as Group;
  const bones = new Map<string, Bone>();
  let body: SkinnedMesh | null = null;
  let tack: SkinnedMesh | null = null;
  object.traverse((o) => {
    if ((o as Bone).isBone) bones.set(o.name, o as Bone);
    if ((o as SkinnedMesh).isSkinnedMesh && o.name === 'horse_body') body = o as SkinnedMesh;
    if ((o as SkinnedMesh).isSkinnedMesh && o.name === 'horse_tack') tack = o as SkinnedMesh;
  });
  if (!body || !tack) throw new Error('horse model: missing horse_body / horse_tack meshes');
  const missing = ['root', 'pelvis', 'withers', 'neck1', 'neck2', 'head', 'saddle', 'bit', 'stirrupL', 'stirrupR', 'reinL', 'reinR', 'LF_shoulder', 'RH_hoof', 'tail1'].filter((n) => !bones.has(n));
  if (missing.length) throw new Error(`horse model: missing bones ${missing.join(', ')}`);
  const coat = coatOf(h.coat);
  const b = body as SkinnedMesh;
  const t = tack as SkinnedMesh;
  b.material = coatMaterial(coat);
  t.material = tackMaterial(clothColor, number);
  const build = buildOf(h);
  for (const m of [b, t]) {
    const dict = m.morphTargetDictionary ?? {};
    if (m.morphTargetInfluences) {
      if (dict.muscle !== undefined) m.morphTargetInfluences[dict.muscle] = build.muscle;
      if (dict.bone !== undefined) m.morphTargetInfluences[dict.bone] = build.bone;
    }
    m.frustumCulled = false;
  }
  object.scale.setScalar(build.size);
  for (const n of ['neck2', 'head']) bones.get(n)?.position.multiplyScalar(build.neck);
  for (const leg of ['LF', 'RF', 'LH', 'RH']) {
    for (const j of leg.endsWith('F') ? ['knee', 'fetlock'] : ['hock', 'fetlock']) bones.get(`${leg}_${j}`)?.position.multiplyScalar(build.leg);
  }
  // Keep the hooves on the ground after changing leg length: measure, then lift the body.
  object.updateMatrixWorld(true);
  const hoofY = Math.min(...['LF', 'RF', 'LH', 'RH'].map((l) => bones.get(`${l}_hoof`)!.getWorldPosition(bones.get('root')!.position.clone()).y));
  const lift = 0.08 * build.size - hoofY;
  bones.get('pelvis')!.position.y += lift / build.size;
  object.updateMatrixWorld(true);
  object.userData.build = build;
  /** Re-applied by HorseAnimator after the gait clips set the pelvis position. */
  object.userData.pelvisLift = lift / build.size;
  return { object, body: b, tack: t, bones, coat };
}

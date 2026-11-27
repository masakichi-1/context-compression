import { Color, MeshPhysicalMaterial, MeshStandardMaterial, Sphere, Vector3, Vector4, type Texture, type Bone, type Group, type Object3D, type SkinnedMesh } from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { HorseData } from '../horse/HorseEntity';
import { neckWarp } from './models/HorseModelBuilder';

/** Coats (毛色): body, points (lower legs), hair (mane, tail), hoof colours. */
export interface CoatSpec {
  label: string;
  body: number;
  points: number;
  /** Mane and tail; defaults to the points colour. */
  hair?: number;
  hoof: number;
  /** 0..1 dapple strength (芦毛). */
  dapple: number;
}

export const COATS: Record<string, CoatSpec> = {
  bay: { label: '鹿毛', body: 0x7b4424, points: 0x161210, hair: 0x121010, hoof: 0x2a2622, dapple: 0 },
  'dark bay': { label: '黒鹿毛', body: 0x41251a, points: 0x121010, hair: 0x0f0d0c, hoof: 0x242120, dapple: 0 },
  black: { label: '青鹿毛', body: 0x241a15, points: 0x0d0b0a, hair: 0x0b0a09, hoof: 0x1d1b1a, dapple: 0 },
  'jet black': { label: '青毛', body: 0x131212, points: 0x0c0c0c, hair: 0x0a0a0a, hoof: 0x1a1a1a, dapple: 0 },
  chestnut: { label: '栗毛', body: 0x9a4f24, points: 0x8a4520, hair: 0xa85a2a, hoof: 0x4a3a30, dapple: 0 },
  'liver chestnut': { label: '栃栗毛', body: 0x5c2d16, points: 0x522812, hair: 0xb4895a, hoof: 0x3c3029, dapple: 0 },
  grey: { label: '芦毛', body: 0xb9b7b2, points: 0x6d6b68, hair: 0x8a8884, hoof: 0x4a4644, dapple: 0.6 },
  white: { label: '白毛', body: 0xf1eee8, points: 0xe8e4dc, hoof: 0xc9b8a8, dapple: 0 },
};

const JA_COAT: Record<string, string> = { 鹿毛: 'bay', 黒鹿毛: 'dark bay', 青鹿毛: 'black', 青毛: 'jet black', 栗毛: 'chestnut', 栃栗毛: 'liver chestnut', 芦毛: 'grey', 白毛: 'white' };
export function coatOf(coat: string): CoatSpec {
  return COATS[coat] ?? COATS[JA_COAT[coat] ?? 'bay']!;
}

/** White markings (白斑) of a horse: socks per leg (LF, RF, LH, RH; height in m, 0 = none) and the face. */
export interface Markings {
  socks: [number, number, number, number];
  /** 0 none, 1 star (星), 2 stripe (流星), 3 blaze (大流星). */
  face: 0 | 1 | 2 | 3;
}

/** Markings follow from the horse's id, so each horse keeps its own and the field looks individual. */
export function markingsOf(id: string): Markings {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619) >>> 0;
  const r = () => ((h = (Math.imul(h ^ (h >>> 13), 1274126177) >>> 0)) / 4294967296);
  const socks = [0, 1, 2, 3].map((i) => (r() < (i >= 2 ? 0.3 : 0.2) ? 0.12 + r() * 0.3 : 0)) as Markings['socks'];
  const f = r();
  return { socks, face: f < 0.4 ? 0 : f < 0.62 ? 1 : f < 0.82 ? 2 : 3 };
}

/** Face line in bind space (forehead → top of the muzzle) for the face markings. */
const FACE_FROM = neckWarp([1.16, 2.12, 0]);
const FACE_TO = neckWarp([1.56, 1.66, 0]);

/**
 * Coat material (Phase 8-4): a satin sheen like groomed hair, the topline a
 * shade darker than the belly, masks (COLOR_0: r points, g hoof, b dark skin)
 * turned into the coat colours, separate mane/tail colour (栃栗毛's flaxen
 * hair), dapples for 芦毛 and white markings (socks, star / stripe / blaze).
 */
export function coatMaterial(spec: CoatSpec, marks: Markings = { socks: [0, 0, 0, 0], face: 0 }): MeshPhysicalMaterial {
  const mat = new MeshPhysicalMaterial({ roughness: 0.44, metalness: 0, vertexColors: true, sheen: 0.55, sheenRoughness: 0.45 });
  mat.sheenColor = new Color(spec.body).lerp(new Color(0xffffff), 0.35);
  mat.name = `coat-${spec.label}`;
  const u = {
    uBody: { value: new Color(spec.body) },
    uPoints: { value: new Color(spec.points) },
    uHair: { value: new Color(spec.hair ?? spec.points) },
    uHoof: { value: new Color(spec.hoof) },
    uDapple: { value: spec.dapple },
    uSocks: { value: new Vector4(...marks.socks) },
    uFace: { value: marks.face },
    uFaceFrom: { value: new Vector3(...FACE_FROM) },
    uFaceTo: { value: new Vector3(...FACE_TO) },
  };
  mat.userData.uniforms = u;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 _hair;\nattribute float _ao;\nvarying vec3 vObjPos;\nvarying vec3 vObjN;\nvarying vec3 vHair;\nvarying float vAO;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;\nvObjN = normal;\nvHair = _hair;\nvAO = _ao;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vHair;
varying float vAO;
float hh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hh(i), hh(i + vec2(1.0, 0.0)), u.x), mix(hh(i + vec2(0.0, 1.0)), hh(i + vec2(1.0, 1.0)), u.x), u.y);
}
// 毛並み: strands lying along the hair direction (the loft axis: back along the body, down the
// legs). Fine strands on the coat, coarse locks in the mane and tail; faded out where they would
// be smaller than a pixel so they never shimmer.
float hairStrands(vec3 p, vec3 n, vec3 dir, bool coarse, out float fade) {
  vec3 hd = dir - n * dot(dir, n);
  float l = length(hd);
  if (l < 1e-4) { fade = 0.0; return 0.5; }
  hd /= l;
  vec3 across = cross(n, hd);
  // fine coat: hairs ~1 mm across and ~2 cm long, each column of hairs staggered so they read as
  // short overlapping hairs rather than continuous lines; mane and tail: long locks
  float k = coarse ? 160.0 : 900.0;
  vec2 q = vec2(dot(p, across) * k, dot(p, hd) * (coarse ? 6.0 : 45.0));
  fade = 1.0 - smoothstep(0.35, 1.2, fwidth(q.x));
  float col = floor(q.x);
  float h = hnoise(vec2(q.x, q.y + 17.0 * hh(vec2(col, 3.1))));
  return coarse ? h * 0.7 + hnoise(q * vec2(0.37, 0.5) + 7.0) * 0.3 : h;
}
float hairH; float hairFade;
uniform vec3 uBody; uniform vec3 uPoints; uniform vec3 uHair; uniform vec3 uHoof; uniform float uDapple;
uniform vec4 uSocks; uniform float uFace; uniform vec3 uFaceFrom; uniform vec3 uFaceTo;
varying vec3 vObjPos; varying vec3 vObjN;
float whiteMark(vec3 p) {
  float w = 0.0;
  // socks: lower legs up to the marking's height
  if (p.y < 0.75) {
    int leg = (p.x > 0.0 ? 0 : 2) + (p.z > 0.0 ? 0 : 1);
    float hgt = leg == 0 ? uSocks.x : leg == 1 ? uSocks.y : leg == 2 ? uSocks.z : uSocks.w;
    w = max(w, 1.0 - smoothstep(hgt - 0.015, hgt + 0.015, p.y));
  }
  // face: along the line from the forehead to the muzzle, on the front of the face
  if (uFace > 0.5 && p.y > 1.45 && p.x > uFaceFrom.x - 0.06) {
    vec2 a = uFaceTo.xy - uFaceFrom.xy;
    float t = dot(p.xy - uFaceFrom.xy, a) / dot(a, a);
    vec2 front = normalize(vec2(-a.y, a.x));
    if (dot(normalize(vObjN).xy, front) > 0.15) {
      float half_ = uFace < 1.5 ? 0.0 : uFace < 2.5 ? 0.016 : 0.026 + 0.03 * clamp(t, 0.0, 1.0);
      float along = uFace < 1.5 ? step(abs(t - 0.13), 0.06) * step(abs(p.z), 0.03 - 0.4 * abs(t - 0.13)) : step(0.06, t) * step(t, 1.05) * step(abs(p.z), half_);
      w = max(w, along);
    }
  }
  return w;
}`,
      )
      .replace(
        '#include <color_fragment>',
        `vec3 coat = uBody;
         if (uDapple > 0.0) {
           float d = sin(vObjPos.x * 23.0) * sin(vObjPos.y * 21.0 + 1.3) * sin(vObjPos.z * 25.0 + 0.7);
           coat *= 1.0 - uDapple * 0.22 * smoothstep(0.15, 0.6, d);
         }
         // groomed coats are a shade darker along the topline than under the belly
         if (vObjPos.y > 0.8) coat *= mix(1.06, 0.9, smoothstep(1.1, 1.65, vObjPos.y));
         bool hair = vObjPos.x < -0.95 || (vObjPos.y > 1.45 && vObjPos.x > 0.55);
         bool coarse = hair && vColor.r > 0.9;
         hairH = hairStrands(vObjPos, normalize(vObjN), normalize(vHair), coarse, hairFade);
         // coat: a few percent per strand and softly in tufts; mane and tail: lock by lock
         float tuft = hnoise(vObjPos.xz * 9.0 + vObjPos.y * 5.0);
         coat *= 1.0 + (hairH - 0.5) * 0.05 * hairFade + (tuft - 0.5) * 0.05;
         vec3 c = mix(coat, (hair ? uHair : uPoints) * (1.0 + (hairH - 0.5) * (coarse ? 0.45 : 0.12) * hairFade), vColor.r);
         c = mix(c, vec3(0.93, 0.91, 0.88), whiteMark(vObjPos) * (1.0 - vColor.g));
         c = mix(c, uHoof, vColor.g);
         c = mix(c, vec3(0.09, 0.07, 0.07), vColor.b * 0.85);
         // baked occlusion (models without it read 0: treat as open)
         float ao = vAO > 0.0 ? mix(0.42, 1.0, smoothstep(0.1, 0.95, vAO)) : 1.0;
         diffuseColor.rgb = c * ao;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          // bump the shading normal with the strands (screen-space derivatives of the height)
          float hgt = hairH * hairFade * (vColor.r > 0.9 ? 0.0016 : 0.00035);
          vec3 sx = dFdx(-vViewPosition);
          vec3 sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal);
          vec3 r2 = cross(normal, sx);
          float det = dot(sx, r1);
          vec3 grad = sign(det) * (dFdx(hgt) * r1 + dFdy(hgt) * r2);
          normal = normalize(abs(det) * normal - grad);
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'coat-masks-v4';
  return mat;
}

/** 3×5 bitmap digits for the saddle-cloth number (bit = row * 3 + col, row 0 at the top). */
export const DIGIT_GLYPHS = [31599, 29850, 29671, 31207, 18925, 31183, 31695, 9383, 31727, 31215];

/**
 * Tack material (Phase 8-4): the `_mat` attribute picks the material of each
 * part (TACK_MAT): number cloth (per-horse colour, white piping, the horse
 * number on both sides), black and brown leather (with the CC0 leather texture
 * projected in object space when available), white elastic, steel (metallic),
 * the white pad and the rubber rein grips.
 */
export function tackMaterial(cloth: number, number = 0, leather: Texture | null = null): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ roughness: 0.7, metalness: 0, vertexColors: false });
  mat.name = 'tack';
  const u = { uCloth: { value: new Color(cloth) }, uNumber: { value: number }, uLeather: { value: leather } };
  mat.userData.uniforms = u;
  if (leather) mat.defines = { USE_LEATHER: '' };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _mat;\nvarying float vMat;\nvarying vec3 vObjPos;\nvarying vec3 vObjN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;\nvObjN = normal;\nvMat = _mat;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 uCloth; uniform int uNumber; uniform sampler2D uLeather; varying float vMat; varying vec3 vObjPos; varying vec3 vObjN;
int glyph(int d) {
${DIGIT_GLYPHS.map((c, i) => `  if (d == ${i}) return ${c};`).join('\n')}
  return 0;
}
// 1 inside a lit cell of the number, -1 outside the panel, 0 panel background
float numberInk(vec2 q) {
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
}
vec3 tackAlbedo; float tackRough; float tackMetal;
void tackSurface() {
  int id = int(vMat + 0.5);
  tackMetal = 0.0;
  if (id == 0) {
    tackAlbedo = uCloth; tackRough = 0.85;
    // white piping round the edge of the cloth
    if (vObjPos.x < -0.178 || vObjPos.x > 0.478 || vObjPos.y < 1.312) tackAlbedo = vec3(0.86);
    if (uNumber > 0 && abs(vObjPos.z) > 0.2) {
      float ink = numberInk(vec2((vObjPos.x + 0.075) * sign(vObjPos.z), vObjPos.y - 1.385));
      if (ink >= 0.0) tackAlbedo = mix(vec3(0.9), vec3(0.01), ink);
    }
  } else if (id == 1) { tackAlbedo = vec3(0.03, 0.026, 0.024); tackRough = 0.42; }
  else if (id == 2) { tackAlbedo = vec3(0.14, 0.072, 0.035); tackRough = 0.5; }
  else if (id == 3) { tackAlbedo = vec3(0.78, 0.77, 0.74); tackRough = 0.8; }
  else if (id == 4) { tackAlbedo = vec3(0.75, 0.76, 0.78); tackRough = 0.26; tackMetal = 1.0; }
  else if (id == 5) { tackAlbedo = vec3(0.82, 0.81, 0.78); tackRough = 0.95; }
  else { tackAlbedo = vec3(0.04, 0.1, 0.06); tackRough = 0.7; }
#ifdef USE_LEATHER
  if (id == 1 || id == 2) {
    // leather grain, projected on the three object axes
    vec3 w = abs(normalize(vObjN)); w /= (w.x + w.y + w.z);
    vec3 t = texture2D(uLeather, vObjPos.yz * 6.0).rgb * w.x + texture2D(uLeather, vObjPos.xz * 6.0).rgb * w.y + texture2D(uLeather, vObjPos.xy * 6.0).rgb * w.z;
    float L = dot(t, vec3(0.2126, 0.7152, 0.0722)) / 0.11;
    tackAlbedo *= clamp(L, 0.6, 1.4);
    tackRough = clamp(tackRough + (1.0 - L) * 0.15, 0.2, 0.9);
  }
#endif
}`)
      .replace('#include <color_fragment>', 'tackSurface();\ndiffuseColor.rgb = tackAlbedo;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = tackRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = tackMetal;');
  };
  mat.customProgramCacheKey = () => `tack-v3-${leather ? 1 : 0}`;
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
  /** Distant LOD of the body (same skeleton and material); null for models without one. */
  lod1: SkinnedMesh | null;
  tack: SkinnedMesh;
  bones: Map<string, Bone>;
  coat: CoatSpec;
}

/** Creates one horse from the loaded template: own skeleton, shared geometry, own materials and build. */
export function instantiateHorse(template: Object3D, h: HorseData, clothColor: number, number = 0, leather: Texture | null = null): HorseInstance {
  const object = cloneSkinned(template) as Group;
  const bones = new Map<string, Bone>();
  let body: SkinnedMesh | null = null;
  let tack: SkinnedMesh | null = null;
  let lod1: SkinnedMesh | null = null;
  object.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh && o.name === 'horse_body_lod1') lod1 = o as SkinnedMesh;
    if ((o as Bone).isBone) bones.set(o.name, o as Bone);
    if ((o as SkinnedMesh).isSkinnedMesh && o.name === 'horse_body') body = o as SkinnedMesh;
    if ((o as SkinnedMesh).isSkinnedMesh && o.name === 'horse_tack') tack = o as SkinnedMesh;
  });
  if (!body || !tack) throw new Error('horse model: missing horse_body / horse_tack meshes');
  const missing = ['root', 'pelvis', 'withers', 'neck1', 'neck2', 'head', 'saddle', 'bit', 'stirrupL', 'stirrupR', 'reinL', 'reinR', 'reinL1', 'reinL2', 'reinL3', 'reinR1', 'reinR2', 'reinR3', 'LF_shoulder', 'RH_hoof', 'tail1'].filter((n) => !bones.has(n));
  if (missing.length) throw new Error(`horse model: missing bones ${missing.join(', ')}`);
  const coat = coatOf(h.coat);
  const b = body as SkinnedMesh;
  const t = tack as SkinnedMesh;
  const l1 = lod1 as SkinnedMesh | null;
  b.material = coatMaterial(coat, markingsOf(h.id));
  if (l1) {
    l1.material = b.material;
    l1.visible = false;
  }
  t.material = tackMaterial(clothColor, number, leather);
  const build = buildOf(h);
  for (const m of [b, t, ...(l1 ? [l1] : [])]) {
    const dict = m.morphTargetDictionary ?? {};
    if (m.morphTargetInfluences) {
      if (dict.muscle !== undefined) m.morphTargetInfluences[dict.muscle] = build.muscle;
      if (dict.bone !== undefined) m.morphTargetInfluences[dict.bone] = build.bone;
    }
    // fixed bounds that hold every gait pose (three computes skinned bounds once, from one pose),
    // so horses off screen are culled
    m.boundingSphere = new Sphere(new Vector3(0.15, 1.1, 0), 2.1);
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
  return { object, body: b, lod1: l1, tack: t, bones, coat };
}

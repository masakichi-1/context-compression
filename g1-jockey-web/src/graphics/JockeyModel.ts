import { Color, MeshStandardMaterial, Sphere, Vector3, type Bone, type Group, type Object3D, type SkinnedMesh } from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { BODY_PATTERNS, CAP_PATTERNS, SLEEVE_PATTERNS, type JockeySilks } from '../jockey/Silks';
import { JOCKEY_BONES } from './models/JockeyModelBuilder';

/**
 * Jockey material: fixed parts take their albedo from COLOR_0; the silks
 * (`_region` 1 body, 2 sleeves, 3 cap, 4 cap button) are coloured and patterned
 * from 勝負服 data in the shader, in bind-pose (object) coordinates so the
 * pattern moves with the cloth. One program for every jockey; per-jockey
 * colours are uniforms.
 */
export function silksMaterial(s: JockeySilks): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ roughness: 0.7, metalness: 0, vertexColors: true });
  mat.name = 'jockey-silks';
  const u = {
    uBody: { value: new Color() },
    uBodyPat: { value: new Color() },
    uSleeve: { value: new Color() },
    uSleevePat: { value: new Color() },
    uCap: { value: new Color() },
    uCapPat: { value: new Color() },
    uBodyMode: { value: 0 },
    uSleeveMode: { value: 0 },
    uCapMode: { value: 0 },
  };
  mat.userData.uniforms = u;
  setSilks(mat, s);
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _region;\nvarying float vRegion;\nvarying vec3 vPat;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPat = position;\nvRegion = _region;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SILK_GLSL}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nif (vRegion > 0.5) diffuseColor.rgb = silkColor(vRegion, vPat);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (vRegion > 0.5) roughnessFactor = 0.38;');
  };
  mat.customProgramCacheKey = () => 'jockey-silks-v2';
  return mat;
}

/** Change the silks of a jockey material (no recompile). */
export function setSilks(mat: MeshStandardMaterial, s: JockeySilks): void {
  const u = mat.userData.uniforms as Record<string, { value: Color | number }>;
  (u.uBody!.value as Color).set(s.body);
  (u.uBodyPat!.value as Color).set(s.bodyPatternColor);
  (u.uSleeve!.value as Color).set(s.sleeves);
  (u.uSleevePat!.value as Color).set(s.sleevePatternColor);
  (u.uCap!.value as Color).set(s.cap);
  (u.uCapPat!.value as Color).set(s.capPatternColor);
  u.uBodyMode!.value = BODY_PATTERNS.indexOf(s.bodyPattern);
  u.uSleeveMode!.value = SLEEVE_PATTERNS.indexOf(s.sleevePattern);
  u.uCapMode!.value = CAP_PATTERNS.indexOf(s.capPattern);
  mat.userData.silks = s;
}

// Pattern ids follow the order of BODY_PATTERNS / SLEEVE_PATTERNS / CAP_PATTERNS.
const SILK_GLSL = /* glsl */ `
uniform vec3 uBody; uniform vec3 uBodyPat; uniform vec3 uSleeve; uniform vec3 uSleevePat; uniform vec3 uCap; uniform vec3 uCapPat;
uniform int uBodyMode; uniform int uSleeveMode; uniform int uCapMode;
varying float vRegion; varying vec3 vPat;
float tile2(vec2 q, float s, float r) { vec2 f = fract(q / s) - 0.5; return step(length(f), r); }
float diamond(vec2 q, float s) { vec2 f = abs(fract(q / s) - 0.5); return step(f.x + f.y, 0.25); }
float bodyPattern(int m, vec3 p) {
  float arc = atan(p.z, p.x) * 0.15;           // metres around the torso
  if (m == 1) return step(0.5, fract((p.y - 0.97) / 0.09));
  if (m == 2) return step(abs(p.y - 1.17), 0.05);
  if (m == 3) return step(0.5, fract(arc / 0.08));
  if (m == 4) return step(abs(p.y - 1.15 - 1.25 * p.z), 0.05);
  if (m == 5) return max(step(abs(p.y - 1.15 - 1.25 * p.z), 0.045), step(abs(p.y - 1.15 + 1.25 * p.z), 0.045));
  if (m == 6) return diamond(vec2(arc, p.y - 0.97), 0.13);
  if (m == 7) return step(0.5, fract((p.y + 0.9 * abs(p.z)) / 0.1));
  if (m == 8) return step(0.0, p.z * (p.y - 1.17));
  if (m == 9) return tile2(vec2(arc, p.y), 0.08, 0.24);
  if (m == 10) return step(abs(abs(p.z) - 0.085), 0.025);
  return 0.0;
}
float sleevePattern(int m, vec3 p) {
  // arm coordinates in the bind pose (arm from the shoulder, angled forward and down)
  float sz = p.z < 0.0 ? -1.0 : 1.0;
  vec3 d = normalize(vec3(0.7, -0.7, 0.146 * sz));
  vec3 r = p - vec3(0.0, 1.35, 0.165 * sz);
  float s = dot(r, d);                                  // along the arm
  vec3 q = r - d * s;
  float arc = atan(q.z * sz, dot(q, vec3(0.7071, 0.7071, 0.0))) * 0.045;  // around the arm
  if (m == 1) return step(0.5, fract(s / 0.07));
  if (m == 2) return step(0.5, fract(arc / 0.03));
  if (m == 3) return max(step(abs(s - 0.33), 0.022), step(abs(s - 0.4), 0.022));
  if (m == 4) return tile2(vec2(arc, s), 0.05, 0.22);
  if (m == 5) return diamond(vec2(arc, s), 0.07);
  return 0.0;
}
float capPattern(int m, vec3 p) {
  float arc = atan(p.z, p.x) * 0.09;
  if (m == 1) return step(0.5, fract((p.y - 1.53) / 0.036));
  if (m == 2) return step(0.0, p.x * p.z);
  if (m == 3) return tile2(vec2(arc, p.y), 0.045, 0.24);
  if (m == 4) return step(0.5, fract(atan(p.z, p.x) / 6.2831853 * 8.0));
  return 0.0;
}
vec3 silkColor(float region, vec3 p) {
  if (region < 1.5) return mix(uBody, uBodyPat, bodyPattern(uBodyMode, p));
  if (region < 2.5) return mix(uSleeve, uSleevePat, sleevePattern(uSleeveMode, p));
  if (region < 3.5) return mix(uCap, uCapPat, capPattern(uCapMode, p));
  return uCapPat;
}
`;

export interface JockeyInstance {
  object: Object3D;
  body: SkinnedMesh;
  lod1: SkinnedMesh;
  bones: Map<string, Bone>;
  material: MeshStandardMaterial;
}

/** A jockey of its own (skeleton + material) sharing the template's geometry. */
export function instantiateJockey(template: Group, silks: JockeySilks): JockeyInstance {
  const object = cloneSkinned(template);
  object.name = 'jockey';
  const body = object.getObjectByName('jockey_body') as SkinnedMesh | undefined;
  const lod1 = object.getObjectByName('jockey_lod1') as SkinnedMesh | undefined;
  if (!body?.isSkinnedMesh || !lod1?.isSkinnedMesh) throw new Error('jockey model: missing mesh jockey_body / jockey_lod1');
  if (!body.geometry.getAttribute('_region')) throw new Error('jockey model: missing _region attribute');
  const bones = new Map<string, Bone>();
  object.traverse((o) => {
    if ((o as Bone).isBone) bones.set(o.name, o as Bone);
  });
  for (const [n] of JOCKEY_BONES) if (!bones.has(n)) throw new Error(`jockey model: missing bone ${n}`);
  const material = silksMaterial(silks);
  body.material = material;
  lod1.material = material;
  lod1.visible = false;
  // Riding poses are far from the standing bind pose, and three computes a skinned
  // mesh's bounds once from whatever pose it has then: use fixed bounds that
  // hold every pose (jockey space: origin at the saddle, ±1.6 m covers the whip).
  for (const m of [body, lod1]) m.boundingSphere = new Sphere(new Vector3(0.2, 0.1, 0), 1.6);
  return { object, body, lod1, bones, material };
}

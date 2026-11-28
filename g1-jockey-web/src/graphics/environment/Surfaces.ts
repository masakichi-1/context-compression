import type { Going } from '../../core/Types';
import { BufferAttribute, BufferGeometry, Color, MeshStandardMaterial, Vector2, type Texture } from 'three';
import type { RaceCourse } from '../../racing/RaceCourse';
import type { EnvTextures } from './EnvAssets';

/**
 * Ground surfaces (Phase 8-4): turf, dirt and the grass around the course.
 * A CC0 photo texture gives the fine detail (its brightness and normal map, at
 * two scales so it does not visibly repeat); colour, mowing stripes, wear near
 * the rail and large-scale variation are computed in the shader so the turf
 * reads as a mown racecourse rather than a field.
 */
export type SurfaceKind = 'turf' | 'dirt' | 'ground';

const lin = (hex: string) => new Color(hex);

const PALETTE: Record<SurfaceKind, { dark: Color; light: Color; worn: Color; tile: number; normal: number; rough: number }> = {
  turf: { dark: lin('#1f3d14'), light: lin('#4c7a2a'), worn: lin('#7d7446'), tile: 2.6, normal: 1.1, rough: 0.92 },
  dirt: { dark: lin('#7a6346'), light: lin('#c2a882'), worn: lin('#6b553c'), tile: 2.2, normal: 1.0, rough: 0.98 },
  ground: { dark: lin('#2a4a1b'), light: lin('#5a7f33'), worn: lin('#6f6c42'), tile: 4.5, normal: 0.6, rough: 0.95 },
};

export function surfaceMaterial(kind: SurfaceKind, env: EnvTextures | null, detailLevel: 1 | 2 = 2): MeshStandardMaterial {
  const p = PALETTE[kind];
  const detail: Texture | null = env ? (kind === 'dirt' ? env.dirt : kind === 'turf' ? env.turf : env.ground) : null;
  const normal: Texture | null = env ? (kind === 'dirt' ? env.dirtNormal : kind === 'turf' ? env.turfNormal : null) : null;
  const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: p.rough, metalness: 0 });
  mat.name = `surface-${kind}`;
  if (normal && detailLevel === 2) {
    mat.normalMap = normal;
    mat.normalScale = new Vector2(p.normal, p.normal);
  }
  const u = {
    uDetail: { value: detail },
    uDark: { value: p.dark },
    uLight: { value: p.light },
    uWorn: { value: p.worn },
    uTile: { value: p.tile },
    uWet: { value: 0 },
  };
  mat.userData.uniforms = u;
  mat.defines = { ...(detail ? { USE_DETAIL: '' } : {}), ...(detailLevel === 2 ? { FULL_DETAIL: '' } : {}), [`SURFACE_${kind.toUpperCase()}`]: '' };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 track;\nvarying vec2 vTrack;\nvarying vec3 vWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTrack = track;\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SURFACE_GLSL}`)
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = surfaceColor(vWorld, vTrack) * (1.0 - uWet * WET_DARKEN);')
      // wet ground: darker and glossier (dirt with a sheen of water, turf a little)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= 1.0 - uWet * WET_GLOSS;');
  };
  mat.defines.WET_DARKEN = kind === 'dirt' ? '0.42' : kind === 'turf' ? '0.24' : '0.18';
  mat.defines.WET_GLOSS = kind === 'dirt' ? '0.62' : kind === 'turf' ? '0.35' : '0.2';
  mat.customProgramCacheKey = () => `surface-v3-${kind}-${detail ? 1 : 0}-${detailLevel}`;
  return mat;
}

const SURFACE_GLSL = /* glsl */ `
uniform sampler2D uDetail; uniform vec3 uDark; uniform vec3 uLight; uniform vec3 uWorn; uniform float uTile; uniform float uWet;
varying vec2 vTrack; varying vec3 vWorld;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec3 surfaceColor(vec3 w, vec2 tr) {
  float L = 0.5;
#ifdef USE_DETAIL
  vec3 a = texture2D(uDetail, w.xz / uTile).rgb;
#ifdef FULL_DETAIL
  vec3 b = texture2D(uDetail, w.xz / (uTile * 3.7) + 0.37).rgb;
  a = mix(a, b, 0.4);
#endif
  L = dot(a, vec3(0.2126, 0.7152, 0.0722));
  L = clamp(L / 0.2, 0.0, 2.2);           // ~1 on average for these photos (linear)
  L = smoothstep(0.15, 1.9, L);
#else
  L = 0.35 + 0.3 * vnoise(w.xz * 1.7) + 0.3 * vnoise(w.xz * 0.37);
#endif
  vec3 c = mix(uDark, uLight, L);
#ifdef FULL_DETAIL
  float big = 0.6 * vnoise(w.xz / 23.0) + 0.4 * vnoise(w.xz / 71.0);
  c *= 0.86 + 0.28 * big;
#endif
#ifdef SURFACE_TURF
  // mown lanes parallel to the rail, and wear on the inside where the field runs
  c *= mix(0.92, 1.08, step(0.5, fract(tr.y / 4.0)));
#ifdef FULL_DETAIL
  float wear = (1.0 - smoothstep(0.5, 7.0, tr.y)) * smoothstep(0.35, 0.75, vnoise(w.xz / 2.3));
  c = mix(c, uWorn, 0.45 * wear);
#endif
#endif
#ifdef SURFACE_DIRT
  // harrowed lines along the course, darker where the field runs
  c *= 0.94 + 0.06 * sin(tr.y * 6.2831853 / 0.45);
#ifdef FULL_DETAIL
  c = mix(c, uWorn, 0.35 * (1.0 - smoothstep(1.0, 9.0, tr.y)) * vnoise(w.xz / 1.3));
#endif
#endif
#ifdef SURFACE_GROUND
  // checkerboard mowing of the infield and the lawns
  vec2 q = floor(w.xz / 14.0);
  c *= mix(0.96, 1.04, mod(q.x + q.y, 2.0));
#endif
  return c;
}
`;

/**
 * A strip along the course between two lane offsets (m from the inner rail),
 * with the course coordinates (s, lane) as an attribute for the shader and a
 * world-space uv for the normal map. Two vertices across (the shading is per pixel).
 */
export function courseStrip(rc: RaceCourse, lane0: number, lane1: number, step: number, lift: number, tile: number): BufferGeometry {
  const g = rc.geometry;
  const n = Math.ceil(g.length / step);
  const pos = new Float32Array((n + 1) * 6);
  const tr = new Float32Array((n + 1) * 4);
  const uv = new Float32Array((n + 1) * 4);
  const idx: number[] = [];
  for (let k = 0; k <= n; k++) {
    const s = Math.min(g.length, k * step);
    const el = rc.elevationAt(s % g.length);
    const a = g.pose(s, lane0, el).position;
    const b = g.pose(s, lane1, el).position;
    pos.set([a.x, a.y + lift, a.z, b.x, b.y + lift, b.z], k * 6);
    tr.set([s, lane0, s, lane1], k * 4);
    uv.set([a.x / tile, a.z / tile, b.x / tile, b.z / tile], k * 4);
    if (k < n) {
      const i = k * 2;
      idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('track', new BufferAttribute(tr, 2));
  geo.setAttribute('uv', new BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal');
  let up = 0;
  for (let i = 0; i < nrm.count; i++) up += nrm.getY(i);
  if (up < 0) {
    idx.reverse();
    geo.setIndex(idx);
    geo.computeVertexNormals();
  }
  return geo;
}

/** Strip along the race path from progress p0 to p1 (a pocket before it joins the loop). */
export function pathStrip(rc: RaceCourse, p0: number, p1: number, lane0: number, lane1: number, step: number, lift: number, tile: number): BufferGeometry {
  const n = Math.max(1, Math.ceil((p1 - p0) / step));
  const pos = new Float32Array((n + 1) * 6);
  const tr = new Float32Array((n + 1) * 4);
  const uv = new Float32Array((n + 1) * 4);
  const idx: number[] = [];
  for (let k = 0; k <= n; k++) {
    const p = p0 + ((p1 - p0) * k) / n;
    const a = rc.worldPose(p, lane0).position;
    const b = rc.worldPose(p, lane1).position;
    pos.set([a.x, a.y + lift, a.z, b.x, b.y + lift, b.z], k * 6);
    tr.set([p - p1, lane0, p - p1, lane1], k * 4);
    uv.set([a.x / tile, a.z / tile, b.x / tile, b.z / tile], k * 4);
    if (k < n) {
      const i = k * 2;
      idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('track', new BufferAttribute(tr, 2));
  geo.setAttribute('uv', new BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal');
  let up = 0;
  for (let i = 0; i < nrm.count; i++) up += nrm.getY(i);
  if (up < 0) {
    idx.reverse();
    geo.setIndex(idx);
    geo.computeVertexNormals();
  }
  return geo;
}

/** How wet the ground looks for a going (良 dry … 不良 soaked). */
export const GOING_WETNESS: Record<Going, number> = { firm: 0, good: 0.35, yielding: 0.65, soft: 0.95 };

/** Set the wetness (0..1) of a surface material made by surfaceMaterial. */
export function setWetness(mat: MeshStandardMaterial, wet: number): void {
  const u = mat.userData.uniforms as { uWet?: { value: number } } | undefined;
  if (u?.uWet) u.uWet.value = wet;
}

export const SURFACE_TILE: Record<SurfaceKind, number> = { turf: PALETTE.turf.tile, dirt: PALETTE.dirt.tile, ground: PALETTE.ground.tile };

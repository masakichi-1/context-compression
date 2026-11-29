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

/** The tone the photographic tiles are multiplied by (linear): the colour of each surface at the venue. */
const TONE: Record<SurfaceKind, Color> = { turf: lin('#bccaa2'), dirt: lin('#cdb08e'), ground: lin('#aebd8f') };

export function surfaceMaterial(kind: SurfaceKind, env: EnvTextures | null, detailLevel: 1 | 2 = 2, edge: [number, number] | null = null): MeshStandardMaterial {
  const p = PALETTE[kind];
  const vt = env?.venue ?? null;
  const detail: Texture | null = env ? (kind === 'dirt' ? env.dirt : kind === 'turf' ? env.turf : env.ground) : null;
  const normal: Texture | null = vt ? (kind === 'dirt' ? vt.dirtNormal : kind === 'turf' ? vt.turfNormal : null) : env ? (kind === 'dirt' ? env.dirtNormal : kind === 'turf' ? env.turfNormal : null) : null;
  const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: p.rough, metalness: 0 });
  mat.name = `surface-${kind}`;
  if (normal && detailLevel === 2) {
    mat.normalMap = normal;
    mat.normalScale = new Vector2(p.normal, p.normal);
  }
  const u = {
    uDetail: { value: detail },
    uDark: { value: p.dark },
    uLight: { value: vt ? TONE[kind] : p.light },
    uWorn: { value: p.worn },
    uTile: { value: p.tile },
    uWet: { value: 0 },
    // the venue textures (turf / sand / lawn in three variants, raked lines), and where the strip's edges are
    uTA: { value: vt ? (kind === 'dirt' ? vt.dirtA : kind === 'turf' ? vt.turfA : vt.ground) : null },
    uTB: { value: vt ? (kind === 'dirt' ? vt.dirtB : kind === 'turf' ? vt.turfB : vt.turfB) : null },
    uTC: { value: vt ? (kind === 'turf' ? vt.turfC : kind === 'dirt' ? vt.dirtB : vt.turfC) : null },
    uRake: { value: vt?.rake ?? null },
    uEdge: { value: new Vector2(edge ? edge[0] : -1e4, edge ? edge[1] : 1e4) },
  };
  mat.userData.uniforms = u;
  mat.defines = { ...(detail ? { USE_DETAIL: '' } : {}), ...(vt ? { VENUE_TEX: '' } : {}), ...(detailLevel === 2 ? { FULL_DETAIL: '' } : {}), [`SURFACE_${kind.toUpperCase()}`]: '' };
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
  mat.customProgramCacheKey = () => `surface-v4-${kind}-${detail ? 1 : 0}-${vt ? 1 : 0}-${detailLevel}`;
  return mat;
}

const SURFACE_GLSL = /* glsl */ `
uniform sampler2D uDetail; uniform vec3 uDark; uniform vec3 uLight; uniform vec3 uWorn; uniform float uTile; uniform float uWet;
uniform sampler2D uTA; uniform sampler2D uTB; uniform sampler2D uTC; uniform sampler2D uRake; uniform vec2 uEdge;
varying vec2 vTrack; varying vec3 vWorld;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
}
#ifdef VENUE_TEX
// Photographic tiles (the user's images): three variants of each surface, each at its own scale and
// offset so they do not repeat together, mixed by large soft patches so the colour is never uniform.
vec3 surfaceColor(vec3 w, vec2 tr) {
  vec2 p = w.xz / uTile;
  vec3 a = texture2D(uTA, p).rgb;
#ifdef FULL_DETAIL
  vec3 b = texture2D(uTB, p * 0.83 + 0.31).rgb;
  vec3 d = texture2D(uTC, p * 1.13 + 0.7).rgb;
  float m1 = 0.65 * vnoise(w.xz / 13.0) + 0.35 * vnoise(w.xz / 4.1 + 3.0);
  float m2 = 0.6 * vnoise(w.xz / 37.0 + 9.0) + 0.4 * vnoise(w.xz / 11.0 + 21.0);
  vec3 c = mix(a, b, smoothstep(0.38, 0.72, m1) * 0.85);
  c = mix(c, d, smoothstep(0.45, 0.8, m2) * 0.6);
  // a second, larger sample of the first tile breaks the repeat further
  c = mix(c, texture2D(uTA, w.xz / (uTile * 3.9) + 0.53).rgb, 0.3);
  float big = 0.6 * vnoise(w.xz / 23.0) + 0.4 * vnoise(w.xz / 71.0);
  c *= 0.9 + 0.2 * big;
#else
  vec3 c = a;
#endif
  c *= uLight;   // tone: the venue colour of this surface (turf green, dirt brown) applied to the photograph
#ifdef SURFACE_TURF
  // mown lanes parallel to the rail, and wear on the inside where the field runs
  float lane = step(0.5, fract(tr.y / 4.0));
  c *= mix(0.9, 1.1, lane);
#ifdef FULL_DETAIL
  float wear = (1.0 - smoothstep(0.5, 6.5, tr.y)) * smoothstep(0.3, 0.7, vnoise(w.xz / 2.1));
  c = mix(c, uWorn, 0.4 * wear);
#endif
  // the strip's edges: a clipped, slightly darker border where the track meets the lawn
  float e = min(tr.y - uEdge.x, uEdge.y - tr.y);
  c *= 1.0 - 0.28 * (1.0 - smoothstep(0.0, 0.7, e));
#endif
#ifdef SURFACE_DIRT
  // raked lines along the course (grayscale tile, lines run with the course), darker where the field runs
  float rk = texture2D(uRake, vec2(tr.x / 3.2, tr.y / 2.4)).r;
  c *= 0.9 + 0.2 * rk;
#ifdef FULL_DETAIL
  c = mix(c, uWorn, 0.3 * (1.0 - smoothstep(1.0, 8.0, tr.y)) * vnoise(w.xz / 1.3));
#endif
  float e = min(tr.y - uEdge.x, uEdge.y - tr.y);
  c *= 1.0 - 0.18 * (1.0 - smoothstep(0.0, 0.8, e));
#endif
#ifdef SURFACE_GROUND
  vec2 q = floor(w.xz / 14.0);
  c *= mix(0.95, 1.05, mod(q.x + q.y, 2.0));
#endif
  return c;
}
#else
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
#endif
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

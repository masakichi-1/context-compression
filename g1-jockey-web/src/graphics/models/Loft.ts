/**
 * Geometry authoring helpers for the original (code-built) models:
 * lofting smooth surfaces through cross-sections, and skin weights from bone
 * chains. Used by the model build script; the game loads the resulting GLB.
 */
export type V3 = [number, number, number];

export interface Section {
  /** Centre of the cross-section. */
  c: V3;
  /** Half extent across (side axis). */
  w: number;
  /** Half extent "up" the section. */
  h: number;
  /** Superellipse exponent (2 = ellipse, larger = boxier). */
  n?: number;
  /** Exponent for the lower half when it differs (e.g. a rounder back over a narrower belly or throat). */
  nb?: number;
  /** Mask colour (COLOR_0) for this ring: r = points, g = hoof, b = dark skin. */
  mask?: V3;
  /** Optional angular span [a0, a1] in radians for open sheets (cloth, saddle); default full ring. */
  span?: [number, number];
}

export interface MeshData {
  positions: number[];
  indices: number[];
  masks: number[];
  /** Per-vertex point used for skin weighting (usually the section centre). */
  skinAnchors: V3[];
  /** Section index for each vertex (to compute morph variants with the same topology). */
  ringOf: number[];
  /** Direction of the loft axis at each vertex (bind space): the way the hair lies on a horse. */
  dirs: number[];
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const v3 = { sub, add, mul, dot, cross, norm, lerp: (a: V3, b: V3, t: number): V3 => add(a, mul(sub(b, a), t)) };

/**
 * Lofts rings of `segments` vertices through the sections. `ref` is the
 * reference "up" used to orient each ring: +Y for horizontal parts (body,
 * neck, head), +X (forward) for vertical parts (legs, tail).
 */
export function loft(sections: Section[], segments: number, ref: V3, caps: { start?: boolean; end?: boolean } = {}): MeshData {
  const out: MeshData = { positions: [], indices: [], masks: [], skinAnchors: [], ringOf: [], dirs: [] };
  const open = sections[0]!.span !== undefined;
  const ringSize = open ? segments + 1 : segments;
  sections.forEach((s, i) => {
    const prev = sections[Math.max(0, i - 1)]!.c;
    const next = sections[Math.min(sections.length - 1, i + 1)]!.c;
    const t = norm(sub(next, prev));
    let up = sub(ref, mul(t, dot(ref, t)));
    if (Math.hypot(...up) < 1e-6) up = [0, 0, 1];
    up = norm(up);
    const side = norm(cross(t, up));
    const n = s.n ?? 2;
    const [a0, a1] = s.span ?? [0, Math.PI * 2];
    for (let k = 0; k < ringSize; k++) {
      const a = a0 + ((a1 - a0) * k) / segments;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const ne = sa < 0 && s.nb !== undefined ? s.nb : n;
      const x = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / ne) * s.w;
      const y = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / ne) * s.h;
      const p = add(add(s.c, mul(side, x)), mul(up, y));
      out.positions.push(...p);
      out.masks.push(...(s.mask ?? [0, 0, 0]));
      out.skinAnchors.push(s.c);
      out.ringOf.push(i);
      out.dirs.push(...t);
    }
  });
  for (let i = 0; i < sections.length - 1; i++) {
    for (let k = 0; k < segments; k++) {
      const a = i * ringSize + k;
      const b = i * ringSize + (open ? k + 1 : (k + 1) % segments);
      const c = (i + 1) * ringSize + k;
      const d = (i + 1) * ringSize + (open ? k + 1 : (k + 1) % segments);
      out.indices.push(a, c, b, b, c, d);
    }
  }
  const cap = (ring: number, flip: boolean) => {
    const s = sections[ring]!;
    const centre = out.positions.length / 3;
    out.positions.push(...s.c);
    out.masks.push(...(s.mask ?? [0, 0, 0]));
    out.skinAnchors.push(s.c);
    out.ringOf.push(ring);
    const nb = sections[Math.min(sections.length - 1, ring + 1)]!.c;
    const pb = sections[Math.max(0, ring - 1)]!.c;
    out.dirs.push(...norm(sub(nb, pb)));
    for (let k = 0; k < segments; k++) {
      const a = ring * ringSize + k;
      const b = ring * ringSize + ((k + 1) % segments);
      if (flip) out.indices.push(centre, b, a);
      else out.indices.push(centre, a, b);
    }
  };
  if (!open && caps.start) cap(0, true);
  if (!open && caps.end) cap(sections.length - 1, false);
  return out;
}

/** Appends `b` into `a` (index offset applied). */
export function merge(a: MeshData, b: MeshData): MeshData {
  const off = a.positions.length / 3;
  const ringOff = a.ringOf.length ? Math.max(...a.ringOf) + 1 : 0;
  return {
    positions: [...a.positions, ...b.positions],
    indices: [...a.indices, ...b.indices.map((i) => i + off)],
    masks: [...a.masks, ...b.masks],
    skinAnchors: [...a.skinAnchors, ...b.skinAnchors],
    ringOf: [...a.ringOf, ...b.ringOf.map((r) => r + ringOff)],
    dirs: [...a.dirs, ...b.dirs],
  };
}

/** A bone chain segment for skin weighting: the bone index and the joints it spans (rest pose, model space). */
export interface ChainSegment {
  bone: number;
  from: V3;
  to: V3;
}

/**
 * Skin weights from a chain: nearest segment to the anchor, blended with the
 * neighbouring segment near each joint (smoothstep over `blend` of a segment)
 * so joints bend smoothly.
 */
export function chainWeights(p: V3, chain: ChainSegment[], blend = 0.3): { idx: [number, number, number, number]; w: [number, number, number, number] } {
  let best = 0;
  let bestD = Infinity;
  let bestT = 0;
  chain.forEach((s, i) => {
    const d = sub(s.to, s.from);
    const L2 = dot(d, d) || 1e-9;
    const t = Math.max(0, Math.min(1, dot(sub(p, s.from), d) / L2));
    const q = add(s.from, mul(d, t));
    const dist = Math.hypot(...sub(p, q));
    if (dist < bestD - 1e-9) {
      bestD = dist;
      best = i;
      bestT = t;
    }
  });
  const here = chain[best]!.bone;
  const smooth = (x: number) => x * x * (3 - 2 * x);
  if (bestT < blend && best > 0) {
    const k = 0.5 * smooth(1 - bestT / blend); // 0.5 at the joint, 0 at blend
    return { idx: [here, chain[best - 1]!.bone, 0, 0], w: [1 - k, k, 0, 0] };
  }
  if (bestT > 1 - blend && best < chain.length - 1) {
    const k = 0.5 * smooth((bestT - (1 - blend)) / blend);
    return { idx: [here, chain[best + 1]!.bone, 0, 0], w: [1 - k, k, 0, 0] };
  }
  return { idx: [here, 0, 0, 0], w: [1, 0, 0, 0] };
}

/** Smooth a section list by inserting Catmull–Rom interpolated sections. */
export function refine(s: Section[], k: number): Section[] {
  const out: Section[] = [];
  for (let i = 0; i < s.length - 1; i++) {
    const p0 = s[Math.max(0, i - 1)]!;
    const p1 = s[i]!;
    const p2 = s[i + 1]!;
    const p3 = s[Math.min(s.length - 1, i + 2)]!;
    for (let j = 0; j < k; j++) {
      const t = j / k;
      const cr = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
      out.push({
        ...p1,
        c: [0, 1, 2].map((q) => cr(p0.c[q]!, p1.c[q]!, p2.c[q]!, p3.c[q]!)) as V3,
        w: Math.max(0.004, cr(p0.w, p1.w, p2.w, p3.w)),
        h: Math.max(0.004, cr(p0.h, p1.h, p2.h, p3.h)),
        mask: (p1.mask && p2.mask ? [0, 1, 2].map((q) => p1.mask![q]! + (p2.mask![q]! - p1.mask![q]!) * t) : p1.mask) as V3 | undefined,
      });
    }
  }
  out.push(s[s.length - 1]!);
  return out;
}

import { TrackGeometry, type TrackDirection, type TrackSegment } from './TrackGeometry';

/**
 * Fits a course layout (Phase 9-1). A venue's shape is described by a function of a few
 * parameters (straight lengths, corner radii, spiral lengths …); the solver adjusts the
 * free ones (Newton's method, numeric Jacobian) so that the loop closes exactly (position
 * and heading) and the extra targets hold (e.g. the official lap distance). Data that is
 * official stays fixed; only the estimated parameters move.
 */
export interface LayoutProblem {
  build: (p: number[]) => TrackSegment[];
  direction: TrackDirection;
  /** Starting values of the parameters. */
  p0: number[];
  /** Indices of the parameters the solver may change (the rest stay as given). */
  free: number[];
  /** Extra residuals that must be 0 (e.g. lap - official lap); closure (x, y) is always included. */
  residuals?: (g: TrackGeometry, p: number[]) => number[];
  /** Include the heading closure as a residual (needed when the bend angles are free). */
  heading?: boolean;
}

export interface LayoutSolution {
  params: number[];
  segments: TrackSegment[];
  geometry: TrackGeometry;
  residual: number;
  iterations: number;
}

export function solveLayout(prob: LayoutProblem, maxIter = 60): LayoutSolution {
  const p = prob.p0.slice();
  const res = (q: number[]) => {
    const g = new TrackGeometry(prob.build(q), prob.direction);
    const r = [g.closure.dx, g.closure.dy, ...(prob.heading ? [g.closure.dHeading * 100] : []), ...(prob.residuals?.(g, q) ?? [])];
    return { g, r };
  };
  let cur = res(p);
  let it = 0;
  for (; it < maxIter; it++) {
    const norm = Math.hypot(...cur.r);
    if (norm < 1e-6) break;
    const n = cur.r.length;
    const m = prob.free.length;
    // numeric Jacobian
    const J: number[][] = Array.from({ length: n }, () => new Array(m).fill(0));
    prob.free.forEach((fi, j) => {
      const h = Math.max(1e-4, Math.abs(p[fi]!) * 1e-6);
      const q = p.slice();
      q[fi]! += h;
      let r2: number[];
      let hh = h;
      try {
        r2 = res(q).r;
      } catch {
        // at the edge of the valid range: differentiate the other way
        q[fi]! -= 2 * h;
        r2 = res(q).r;
        hh = -h;
      }
      for (let i = 0; i < n; i++) J[i]![j] = (r2[i]! - cur.r[i]!) / hh;
    });
    let delta: number[];
    if (n >= m) {
      // least squares step: (JᵀJ + λI) δ = −Jᵀr
      const A = Array.from({ length: m }, (_, a) => Array.from({ length: m }, (_, b) => J.reduce((s, row) => s + row[a]! * row[b]!, 0) + (a === b ? 1e-9 : 0)));
      const g = Array.from({ length: m }, (_, a) => -J.reduce((s, row, i) => s + row[a]! * cur.r[i]!, 0));
      delta = solveLinear(A, g);
    } else {
      // more free parameters than conditions: the smallest step, δ = −Jᵀ(JJᵀ)⁻¹r, so the
      // parameters stay as close as possible to the given (measured) values
      const A = Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => J[a]!.reduce((s, x, j) => s + x * J[b]![j]!, 0) + (a === b ? 1e-9 : 0)));
      const y = solveLinear(A, cur.r.map((x) => -x));
      delta = Array.from({ length: m }, (_, j) => J.reduce((s, row, i) => s + row[j]! * y[i]!, 0));
    }
    // damped: halve the step until the residual drops
    let step = 1;
    let accepted: { q: number[]; r: ReturnType<typeof res> } | null = null;
    for (let k = 0; k < 30 && !accepted; k++) {
      const q = p.slice();
      prob.free.forEach((fi, j) => (q[fi]! += step * delta[j]!));
      try {
        const next = res(q);
        if (Math.hypot(...next.r) < norm) accepted = { q, r: next };
      } catch {
        // invalid parameters (e.g. a negative length): shorten the step
      }
      step /= 2;
    }
    if (!accepted) break; // no step improves: stop where we are
    for (let i = 0; i < p.length; i++) p[i] = accepted.q[i]!;
    cur = accepted.r;
  }
  return { params: p, segments: prob.build(p), geometry: cur.g, residual: Math.hypot(...cur.r), iterations: it };
}

function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!)) piv = r;
    [M[c], M[piv]] = [M[piv]!, M[c]!];
    const d = M[c]![c]! || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / d;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  return M.map((row, i) => row[n]! / (row[i]! || 1e-12));
}

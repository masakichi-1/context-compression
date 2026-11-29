import type { Grass } from '../core/Types';
import type { CourseData } from './RaceCourse';
import { courseVariant, offsetSegments } from './CourseVariants';
import { solveLayout } from './LayoutSolver';
import { mod, TrackGeometry, type TrackDirection, type TrackSegment } from './TrackGeometry';

/**
 * JRA venues (Phase 9): a venue file (public/data/racecourses/<venue>.json) describes each
 * course's shape with ESTIMATED numbers read from the official figures, and points into the
 * OFFICIAL table (jra-official.json) for everything JRA publishes. This module turns both into
 * CourseData (A–D courses, inner/outer loops, dirt, the straight course, pockets and starts).
 *
 * Shape model. A course is a list of sections in racing order, starting with the home
 * straight at its start (the 4th-corner exit, s = 0). Each section starts where the official
 * 高低断面図 marks it (`from`, metres before the goal), so the lengths telescope to exactly the
 * official lap. A corner turns `turnDeg` (one corner per course omits it and takes the rest
 * of 360°). Corners next to a straight start/end with a clothoid of `spiral` metres; two
 * corners in a row are joined by a clothoid of `compound` metres. Given the lengths and
 * angles, the corner radii follow exactly (a small linear system per run of corners). The
 * split of turning between paired corners (`solve`) is then adjusted so the loop closes.
 */

export interface SectionSpec {
  name: string;
  kind: 'straight' | 'corner';
  /** Where the section starts: metres before the goal (read from the official profile). */
  from: number;
  turnDeg?: number;
}

export interface PocketSpec {
  id: string;
  /** Where the pocket meets the course: metres before the goal … */
  join?: number;
  /** … or at the start of this section of the course as fitted (e.g. 向正面: a straight's extension). */
  joinSection?: string;
  /** A straight pocket of this length … */
  length?: number;
  /** … or a route along another course of the venue (same goal line), from `fromBeforeGoal` on it to the junction. */
  route?: { course: string; fromBeforeGoal: number };
  /** The ground of the pocket when it is not the course's own (芝からの発走 on a dirt course). */
  surface?: 'turf' | 'dirt';
  note?: string;
}

export interface CourseSpec {
  key: string;
  name: string;
  surface: 'turf' | 'dirt';
  /** Turf: the grass (洋芝 at 札幌・函館; default 野芝). */
  grass?: Grass;
  /** Dotted paths into the venue's official data: per course variant (A–D) an object with lap/width (and straight). */
  official: { variants: Record<string, string>; straight?: string; elevation?: string; starts: string };
  /** Key of the elevation profile (profiles.json). */
  profile: string;
  /** Straight course (新潟 直線1000m): an open straight along another course's home straight. */
  straightCourse?: { along: string; length: number; postGoal: number };
  /** Starts on the home straight and the first corners of another course, then leaves it after `until`. */
  shareWith?: { course: string; until: string };
  /**
   * A course inside another one (dirt inside turf), goal on the same line: from its home
   * straight to the end of `until` it runs parallel to the other course, `gap` metres inside
   * (concentric corners); its remaining sections are fitted to the official lap and straight,
   * or (seed 'own') from its own marks with its back straight `gap` metres inside the other's.
   * If its outer edge would come closer than `clearance` (default 1 m) to the other's rail
   * anywhere, the gap grows until it does not (estimated).
   */
  inside?: {
    course: string;
    until: string;
    gap: number;
    clearance?: number;
    /** Starting values of the fitted sections: the outer course's, offset (default), or this course's own marks and angles. */
    seed?: 'outer' | 'own';
  };
  layout?: {
    spiral: number;
    compound: number;
    sections: SectionSpec[];
    /**
     * Cost of changing a corner's turning, in metres of moved boundary per degree (default 1).
     * Higher: the fit keeps the given split of turning (similar radii) and moves boundaries.
     */
    angleCost?: number;
    /** Pairs adjusted so the loop closes: two corners exchange turning; with a straight (or 'length') they move their boundary. */
    solve: ([string, string] | [string, string, 'length'])[];
  };
  pockets?: PocketSpec[];
  /** Official start distance → pocket id. */
  startPockets?: Record<string, string>;
}

export interface VenueSpec {
  id: string;
  name: string;
  direction: TrackDirection;
  courses: CourseSpec[];
  /** Stands, big screen, ponds, landmarks, surroundings (graphics/environment/Facilities). */
  facilities?: unknown;
}

export interface OfficialVenue {
  name: string;
  direction: TrackDirection;
  [k: string]: unknown;
}

export interface ProfileData {
  lap: number;
  distanceBeforeGoal_height: [number, number][];
}

export interface BuiltCourse {
  key: string;
  variant: string;
  data: CourseData;
  /** Corner radii (inner rail, m) after the fit, for checking and documentation. */
  corners: { name: string; turnDeg: number; minRadius: number; length: number }[];
}

function at(obj: unknown, path: string): unknown {
  let o: unknown = obj;
  for (const k of path.split('.')) {
    if (o === null || typeof o !== 'object' || !(k in (o as object))) throw new Error(`official data: no ${path}`);
    o = (o as Record<string, unknown>)[k];
  }
  return o;
}

const num = (obj: unknown, path: string): number => {
  const v = at(obj, path);
  if (typeof v !== 'number') throw new Error(`official data: ${path} is not a number`);
  return v;
};

const k = (r: number | null) => (r === null ? 0 : 1 / r);
const DEG = Math.PI / 180;

/** Segments from coordinate a to b of a segment list (base clothoids are cut into clothoids). */
export function sliceSegments(segments: readonly TrackSegment[], a: number, b: number): TrackSegment[] {
  const out: TrackSegment[] = [];
  let start = 0;
  for (const seg of segments) {
    if (seg.type === 'spiral' && seg.offset) throw new Error('sliceSegments: offset spirals are not supported');
    const len = seg.type === 'curve' ? seg.radius * seg.angleDeg * DEG : seg.length;
    const t0 = Math.max(0, a - start);
    const t1 = Math.min(len, b - start);
    if (t1 - t0 > 1e-6) {
      if (seg.type === 'straight') out.push({ type: 'straight', length: t1 - t0 });
      else if (seg.type === 'curve') out.push({ type: 'curve', radius: seg.radius, angleDeg: (t1 - t0) / seg.radius / DEG });
      else {
        const k0 = k(seg.fromRadius);
        const k1 = k(seg.toRadius);
        const kt = (t: number) => k0 + ((k1 - k0) * t) / len;
        const r = (kk: number) => (kk < 1e-9 ? null : 1 / kk);
        out.push({ type: 'spiral', length: t1 - t0, fromRadius: r(kt(t0)), toRadius: r(kt(t1)) });
      }
    }
    start += len;
    if (start >= b) break;
  }
  return out;
}

function curvatureAtEnd(segments: readonly TrackSegment[]): number {
  const s = segments[segments.length - 1]!;
  return s.type === 'straight' ? 0 : s.type === 'curve' ? 1 / s.radius : k(s.toRadius);
}

function turning(segments: readonly TrackSegment[]): number {
  return segments.reduce((t, s) => {
    if (s.type === 'curve') return t + s.angleDeg * DEG;
    if (s.type === 'spiral') return t + (s.length * (k(s.fromRadius) + k(s.toRadius))) / 2;
    return t;
  }, 0);
}

interface Section {
  name: string;
  kind: 'straight' | 'corner';
  length: number;
  turn: number; // rad
}

/**
 * Segments for a list of sections. Runs of corners: unknown curvatures k_i from the corner
 * lengths and turns (each corner owns its whole entry/exit clothoid next to a straight, and
 * half of a compound clothoid between corners).
 */
function sectionsToSegments(sections: Section[], spiral: number, compound: number, kStart: number): TrackSegment[] {
  const out: TrackSegment[] = [];
  let i = 0;
  let kb = kStart;
  while (i < sections.length) {
    const s = sections[i]!;
    if (s.kind === 'straight') {
      if (kb !== 0) throw new Error(`layout: straight ${s.name} after a curved junction`);
      out.push({ type: 'straight', length: s.length });
      i++;
      continue;
    }
    const run: Section[] = [];
    while (i < sections.length && sections[i]!.kind === 'corner') run.push(sections[i++]!);
    const n = run.length;
    const a = kb === 0 ? spiral : compound / 2; // entry clothoid
    const b = spiral; // exit to a straight (or the home straight after the last section)
    const t = compound;
    // θ_i = k_i·(arc_i + own clothoid parts) + neighbours' contributions; arc_i = L_i − entry_i − exit_i
    const A = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    const rhs = run.map((c) => c.turn);
    run.forEach((c, j) => {
      const entry = j === 0 ? a : t / 2;
      const exit = j === n - 1 ? b : t / 2;
      const arc = c.length - entry - exit;
      if (!(arc > 0)) throw new Error(`layout: corner ${c.name} is shorter than its clothoids`);
      let self = arc;
      if (j === 0) {
        self += a / 2;
        rhs[j]! -= (a * kb) / 2;
      } else {
        self += (3 * t) / 8;
        A[j]![j - 1]! += t / 8;
      }
      if (j === n - 1) self += b / 2;
      else {
        self += (3 * t) / 8;
        A[j]![j + 1]! += t / 8;
      }
      A[j]![j]! += self;
    });
    const ks = solve(A, rhs);
    ks.forEach((kk, j) => {
      if (!(kk > 0)) throw new Error(`layout: corner ${run[j]!.name} would need a negative radius`);
    });
    const R = ks.map((kk) => 1 / kk);
    if (a > 0) out.push({ type: 'spiral', length: a, fromRadius: kb === 0 ? null : 1 / kb, toRadius: R[0]! });
    run.forEach((c, j) => {
      const entry = j === 0 ? a : t / 2;
      const exit = j === n - 1 ? b : t / 2;
      const arc = c.length - entry - exit;
      out.push({ type: 'curve', radius: R[j]!, angleDeg: arc * ks[j]! / DEG });
      if (j < n - 1 && t > 0) out.push({ type: 'spiral', length: t, fromRadius: R[j]!, toRadius: R[j + 1]! });
    });
    if (b > 0) out.push({ type: 'spiral', length: b, fromRadius: R[n - 1]!, toRadius: null });
    kb = 0;
  }
  return out;
}

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / M[c]![c]!;
      for (let q = c; q <= n; q++) M[r]![q]! -= f * M[c]![q]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}

interface Base {
  spec: CourseSpec;
  segments: TrackSegment[];
  origin: { x: number; y: number; heading: number };
  lap: number;
  finish: number;
  open: boolean;
  corners: BuiltCourse['corners'];
  /** Fitted section lengths (after the shared prefix), in the order of the layout's sections. */
  sectionLengths: number[];
  /** Course coordinate where each own section starts, as fitted. */
  sectionStarts: Map<string, number>;
  prefixLength: number;
  /** Inside courses: the rail-to-rail gap used on the straights (estimated). */
  insideGap?: number;
}

/** Smallest distance from the inside course's outer edge to the outer course's rail (m). */
export function clearanceBetween(inner: TrackGeometry, edge: number, outer: TrackGeometry): number {
  const rail: { x: number; y: number }[] = [];
  for (let s = 0; s <= outer.length; s += 2) rail.push(outer.pose2D(Math.min(s, outer.length - 1e-6), 0));
  let min = Infinity;
  for (let s = 0; s < inner.length; s += 2) {
    const e = inner.pose2D(s, edge);
    for (let i = 0; i + 1 < rail.length; i++) {
      const a = rail[i]!;
      const b = rail[i + 1]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((e.x - a.x) * dx + (e.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(e.x - a.x - t * dx, e.y - a.y - t * dy);
      if (d < min) min = d;
    }
  }
  return min;
}

function clearance(inner: Base, outer: Base, edge: number, dir: TrackDirection): number {
  return clearanceBetween(
    new TrackGeometry(inner.segments, dir, { origin: inner.origin }),
    edge,
    new TrackGeometry(outer.segments, dir, { origin: outer.origin }),
  );
}

export function buildVenue(
  venue: VenueSpec,
  official: OfficialVenue,
  profiles: Record<string, ProfileData>,
): BuiltCourse[] {
  if (venue.direction !== official.direction) throw new Error(`${venue.id}: direction differs from the official data`);
  const sigma = venue.direction === 'left' ? 1 : -1;
  const bases = new Map<string, Base>();

  for (const spec of venue.courses) {
    const variants = Object.entries(spec.official.variants);
    const aPath = variants[0]![1];
    if (spec.straightCourse) {
      const along = bases.get(spec.straightCourse.along);
      if (!along) throw new Error(`${spec.key}: build ${spec.straightCourse.along} first`);
      const { length, postGoal } = spec.straightCourse;
      const g = new TrackGeometry(along.segments, venue.direction, { origin: along.origin });
      const goal = g.pose2D(along.finish, 0);
      bases.set(spec.key, {
        spec,
        segments: [{ type: 'straight', length: length + postGoal }],
        origin: { x: goal.x - Math.cos(goal.heading) * length, y: goal.y - Math.sin(goal.heading) * length, heading: goal.heading },
        lap: length + postGoal,
        finish: length,
        open: true,
        corners: [],
        sectionLengths: [],
        sectionStarts: new Map(),
        prefixLength: 0,
      });
      continue;
    }
    const fit = (insideGap: number): Base => {
      const lap = num(official, `${aPath}.lap`);
      const finish = num(official, spec.official.straight ?? `${aPath}.straight`);
      const layout = spec.layout;
      if (!layout) throw new Error(`${spec.key}: no layout`);

      // shared start (inner/outer loops): the other course's segments from its home-straight start
      let prefix: TrackSegment[] = [];
      let origin = { x: 0, y: 0, heading: 0 };
      const share = spec.shareWith ?? (spec.inside ? { course: spec.inside.course, until: spec.inside.until } : undefined);
      if (share) {
        const other = bases.get(share.course);
        if (!other) throw new Error(`${spec.key}: build ${share.course} first`);
        const until = other.spec.layout!.sections;
        const idx = until.findIndex((s) => s.name === share.until);
        if (idx < 0) throw new Error(`${spec.key}: no section ${share.until}`);
        // the end of that section on the other course as fitted
        const cut = other.prefixLength + other.sectionLengths.slice(0, idx + 1).reduce((t, l) => t + l, 0);
        prefix = sliceSegments(other.segments, 0, cut);
        if (prefix[0]?.type !== 'straight') throw new Error(`${spec.key}: shared course must start with its home straight`);
        // the goal is on one line: a longer home straight starts further back (a shorter one, further on)
        const extra = finish - other.finish;
        if (spec.shareWith && extra < -1e-6) throw new Error(`${spec.key}: home straight shorter than the shared course's`);
        if (!(prefix[0].length + extra > 0)) throw new Error(`${spec.key}: home straight does not fit`);
        prefix[0] = { type: 'straight', length: prefix[0].length + extra };
        const h = other.origin.heading;
        origin = { x: other.origin.x - Math.cos(h) * extra, y: other.origin.y - Math.sin(h) * extra, heading: h };
        if (spec.inside) {
          // parallel to the outer course, `insideGap` metres inside it (concentric corners)
          prefix = offsetSegments(prefix, -insideGap);
          origin = { x: origin.x - sigma * Math.sin(h) * insideGap, y: origin.y + sigma * Math.cos(h) * insideGap, heading: h };
        }
      }
      const prefixLen = prefix.length ? new TrackGeometry(prefix, venue.direction, { open: true }).length : 0;

      // sections and their lengths (telescoping between the official-figure marks)
      const specs = layout.sections;
      const froms = specs.map((s) => s.from);
      if (!spec.shareWith && !spec.inside) froms[0] = finish;
      else froms[0] = mod(finish - prefixLen, lap);
      const lengths = specs.map((_, i) => mod(froms[i]! - (i + 1 < specs.length ? froms[i + 1]! : finish), lap) || lap);
      const rest = specs.filter((s) => s.kind === 'corner' && s.turnDeg === undefined);
      if (rest.length !== 1) throw new Error(`${spec.key}: exactly one corner must omit turnDeg (it takes the rest of 360°)`);
      const preTurn = turning(prefix);
      const kStart = prefix.length ? curvatureAtEnd(prefix) : 0;
      const fixedTurn = specs.reduce((t, s) => t + (s.turnDeg ?? 0) * DEG, 0);
      const baseTurns = specs.map((s) => (s.kind === 'corner' ? (s.turnDeg === undefined ? 2 * Math.PI - preTurn - fixedTurn : s.turnDeg * DEG) : 0));
      if (spec.inside && (spec.inside.seed ?? 'outer') === 'outer') {
        // start from the outer course's matching sections, `insideGap` inside (a near-solution);
        // the last section takes the rest so the lap stays the official one
        const outer = bases.get(spec.inside.course)!;
        const oSecs = outer.spec.layout!.sections;
        specs.forEach((sec, i) => {
          const j = oSecs.findIndex((o) => o.name === sec.name);
          if (j < 0) return;
          const oc = outer.corners.find((c) => c.name === sec.name);
          lengths[i] = outer.sectionLengths[j]! - (oc ? (insideGap * oc.turnDeg * DEG) : 0);
          if (oc && sec.turnDeg !== undefined) baseTurns[i] = oc.turnDeg * DEG;
        });
        const r = specs.findIndex((x) => x.kind === 'corner' && x.turnDeg === undefined);
        baseTurns[r] = 2 * Math.PI - preTurn - baseTurns.reduce((t, x, i) => (i === r ? t : t + x), 0);
        const last = specs.length - 1;
        lengths[last] = lap - prefixLen - lengths.slice(0, last).reduce((t, l) => t + l, 0);
      }
      const pairIdx = layout.solve.map(
        ([p, q, how]) => [specs.findIndex((s) => s.name === p), specs.findIndex((s) => s.name === q), how === 'length'] as const,
      );
      for (const [p, q] of pairIdx) if (p < 0 || q < 0) throw new Error(`${spec.key}: unknown section in solve`);
      // a pair of corners exchanges turning; a pair with a straight moves their boundary (lap unchanged)
      const apply = (x: number[]) => {
        const turns = baseTurns.slice();
        const lens = lengths.slice();
        pairIdx.forEach(([p, q, byLength], j) => {
          if (!byLength && specs[p]!.kind === 'corner' && specs[q]!.kind === 'corner') {
            // in the smallest-change fit, 1° costs as much as `angleCost` metres of moved boundary
            const unit = 1 / (layout.angleCost ?? 1);
            turns[p]! += x[j]! * unit * DEG;
            turns[q]! -= x[j]! * unit * DEG;
          } else {
            lens[p]! += x[j]!;
            lens[q]! -= x[j]!;
          }
        });
        return { turns, lens };
      };

      const build = (x: number[]): TrackSegment[] => {
        const { turns, lens } = apply(x);
        const secs: Section[] = specs.map((s, i) => ({ name: s.name, kind: s.kind, length: lens[i]!, turn: turns[i]! }));
        return [...prefix, ...sectionsToSegments(secs, layout.spiral, layout.compound, kStart)];
      };
      // an inside course: the far end of its fitted bend keeps the same gap as the straights
      // an inside course fitted from its own marks keeps its back straight `gap` inside the other's
      let residuals: ((g: TrackGeometry, x: number[]) => number[]) | undefined;
      if (spec.inside?.seed === 'own') {
        const outer = bases.get(spec.inside.course)!;
        const go = new TrackGeometry(outer.segments, venue.direction, { origin: outer.origin });
        const oi = outer.spec.layout!.sections.findIndex((x) => x.name === '向正面');
        const bi = specs.findIndex((x) => x.name === '向正面');
        if (oi < 0 || bi < 0) throw new Error(`${spec.key}: both courses need a 向正面 section`);
        const ob = go.pose2D(outer.sectionStarts.get('向正面')! + outer.sectionLengths[oi]! / 2, 0);
        const c = Math.cos(origin.heading);
        const sn = Math.sin(origin.heading);
        residuals = (g, x) => {
          const lens = apply(x).lens;
          const q = g.pose2D(prefixLen + lens.slice(0, bi).reduce((t, l) => t + l, 0) + lens[bi]! / 2, 0);
          // g is built at the plane's origin: place it like the course before measuring
          const bx = origin.x + c * q.x - sn * q.y;
          const by = origin.y + sn * q.x + c * q.y;
          return [sigma * (-Math.sin(ob.heading) * (bx - ob.x) + Math.cos(ob.heading) * (by - ob.y)) - insideGap];
        };
      }
      const sol = solveLayout({ build, direction: venue.direction, p0: pairIdx.map(() => 0), free: pairIdx.map((_, j) => j), residuals });
      if (sol.residual > 0.01) throw new Error(`${venue.id} ${spec.key}: layout does not close (${sol.residual.toFixed(3)} m)`);
      const { turns, lens: fitted } = apply(sol.params);
      // smallest radius per corner, read back from the segments
      const g = new TrackGeometry(sol.segments, venue.direction);
      const corners = specs
        .map((s, i) => ({ s, i }))
        .filter(({ s }) => s.kind === 'corner')
        .map(({ s, i }) => {
          const start = prefixLen + fitted.slice(0, i).reduce((t, l) => t + l, 0);
          let minR = Infinity;
          for (let d = 0; d <= fitted[i]!; d += 2) {
            const r = g.sample(start + d).railRadius;
            if (r !== null) minR = Math.min(minR, r);
          }
          return { name: s.name, turnDeg: turns[i]! / DEG, minRadius: minR, length: fitted[i]! };
        });
      const sectionStarts = new Map<string, number>();
      specs.forEach((sec, i) => sectionStarts.set(sec.name, prefixLen + fitted.slice(0, i).reduce((t, l) => t + l, 0)));
      return { spec, segments: sol.segments, origin, lap, finish, open: false, corners, sectionLengths: fitted, sectionStarts, prefixLength: prefixLen };
    };
    if (!spec.inside) {
      bases.set(spec.key, fit(0));
      continue;
    }
    // inside course: from the estimated gap, move inwards until it is clear of the outer rail everywhere
    const outer = bases.get(spec.inside.course);
    if (!outer) throw new Error(`${spec.key}: build ${spec.inside.course} first`);
    // the outer edge of the racing (and drawn) width: the official narrowest width
    const edge = Math.min(...(at(official, `${aPath}.width`) as number[]));
    let placed: Base | null = null;
    for (let gap = spec.inside.gap; gap <= spec.inside.gap + 10 && !placed; gap += 0.25) {
      const b = fit(gap);
      if (clearance(b, outer, edge, venue.direction) >= (spec.inside.clearance ?? 1)) placed = { ...b, insideGap: gap };
    }
    if (!placed) throw new Error(`${venue.id} ${spec.key}: cannot keep it inside ${spec.inside.course}`);
    bases.set(spec.key, placed);
  }

  // second pass: profiles, pockets, variants
  const out: BuiltCourse[] = [];
  for (const base of bases.values()) {
    const { spec } = base;
    const prof = profiles[spec.profile];
    if (!prof) throw new Error(`${spec.key}: no elevation profile ${spec.profile}`);
    const L = base.lap;
    const elevation: { s: number; h: number }[] = [];
    for (const [d, h] of prof.distanceBeforeGoal_height) {
      if (base.open) {
        if (d <= base.finish) elevation.push({ s: base.finish - d, h });
      } else if (d < L - 1e-6) elevation.push({ s: mod(base.finish - d, L), h });
    }
    if (base.open) elevation.push({ s: L, h: elevation.find((p) => p.s === base.finish)?.h ?? 0 });
    elevation.sort((p, q) => p.s - q.s);

    const chutes: NonNullable<CourseData['chutes']> = (spec.pockets ?? []).map((p) => {
      let joinS: number;
      if (p.joinSection !== undefined) {
        const st = base.sectionStarts.get(p.joinSection);
        if (st === undefined) throw new Error(`${spec.key}: pocket ${p.id}: no section ${p.joinSection}`);
        joinS = st;
      } else if (p.join !== undefined) joinS = mod(base.finish - p.join, L);
      else throw new Error(`${spec.key}: pocket ${p.id} needs join or joinSection`);
      const joinBeforeGoal = mod(base.finish - joinS, L);
      if (p.route) {
        const other = bases.get(p.route.course);
        if (!other) throw new Error(`${spec.key}: no course ${p.route.course}`);
        // both courses share the goal line, so 'before the goal' means the same on either
        const from = mod(other.finish - p.route.fromBeforeGoal, other.lap);
        let to = mod(other.finish - joinBeforeGoal, other.lap);
        if (to <= from) to += other.lap;
        const segments =
          to <= other.lap
            ? sliceSegments(other.segments, from, to)
            : [...sliceSegments(other.segments, from, other.lap), ...sliceSegments(other.segments, 0, to - other.lap)];
        const op = profiles[other.spec.profile]!;
        const pts = op.distanceBeforeGoal_height
          .map(([d, h]) => ({ s: mod(other.finish - d - from, other.lap), h }))
          .filter((q) => q.s <= to - from + 1e-6)
          .sort((q, r) => q.s - r.s);
        return { id: p.id, joinS, segments, elevation: pts, ...(p.surface ? { surface: p.surface } : {}) };
      }
      if (!(p.length && p.length > 0)) throw new Error(`${spec.key}: pocket ${p.id} needs a length or a route`);
      return { id: p.id, joinS, segments: [{ type: 'straight' as const, length: p.length }], ...(p.surface ? { surface: p.surface } : {}) };
    });
    const starts = (at(official, spec.official.starts) as number[]).map((distance) => {
      const chute = spec.startPockets?.[String(distance)];
      return chute ? { distance, chute } : { distance };
    });

    const variants = Object.entries(spec.official.variants);
    const width = (path: string) => at(official, `${path}.width`) as [number, number];
    const [aName, aPath] = variants[0]!;
    const w = spec.straightCourse ? width(aPath) : width(aPath);
    const label = (v: string) => `${venueName(venue)} ${spec.name}${v ? ` ${v}コース` : ''}`;
    const a: CourseData = {
      id: [venue.id, spec.key, aName].filter(Boolean).join('-'),
      name: label(aName),
      dataStatus: 'content',
      surface: spec.surface,
      direction: venue.direction,
      width: Math.min(...w),
      widthRange: [Math.min(...w), Math.max(...w)],
      segments: base.segments,
      elevation,
      finishLine: base.finish,
      homeStraightLength: base.finish,
      origin: base.origin,
      ...(spec.grass ? { grass: spec.grass } : {}),
      ...(base.open ? { open: true } : {}),
      ...(chutes.length ? { chutes } : {}),
      starts,
    };
    out.push({ key: spec.key, variant: aName, data: a, corners: base.corners });
    for (const [v, path] of variants.slice(1)) {
      const o = (num(official, `${path}.lap`) - L) / (2 * Math.PI);
      const d = courseVariant(a, o, [venue.id, spec.key, v].join('-'), label(v));
      const wv = width(path);
      out.push({
        key: spec.key,
        variant: v,
        data: { ...d, width: Math.min(...wv), widthRange: [Math.min(...wv), Math.max(...wv)] },
        corners: base.corners,
      });
    }
  }
  return out;
}

function venueName(v: VenueSpec): string {
  return v.name;
}

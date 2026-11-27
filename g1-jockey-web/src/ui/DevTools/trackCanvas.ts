import type { RiderFeedback } from '../../controller/PlayerController';
import type { HorseRaceState } from '../../core/Types';
import type { RaceCourse } from '../../racing/RaceCourse';

/** 2D debug drawing of a course and horses (top-down). Reads state only. */
export interface Outline {
  inner: [number, number][];
  outer: [number, number][];
  finish: [[number, number], [number, number]];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export function buildOutline(course: RaceCourse): Outline {
  const g = course.geometry;
  const inner: [number, number][] = [];
  const outer: [number, number][] = [];
  for (let s = 0; s <= g.length; s += 4) {
    const a = g.pose(s, 0).position;
    const b = g.pose(s, course.width).position;
    inner.push([a.x, -a.z]);
    outer.push([b.x, -b.z]);
  }
  const fa = g.pose(course.data.finishLine, 0).position;
  const fb = g.pose(course.data.finishLine, course.width).position;
  const all = [...inner, ...outer];
  return {
    inner,
    outer,
    finish: [[fa.x, -fa.z], [fb.x, -fb.z]],
    minX: Math.min(...all.map((p) => p[0])),
    maxX: Math.max(...all.map((p) => p[0])),
    minY: Math.min(...all.map((p) => p[1])),
    maxY: Math.max(...all.map((p) => p[1])),
  };
}

export interface DrawOptions {
  highlight?: number;
  /** Show the rhythm dial for this rider. */
  fb?: RiderFeedback;
}

export function drawTrack(canvas: HTMLCanvasElement, o: Outline, horses: readonly HorseRaceState[], opt: DrawOptions = {}): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const cs = getComputedStyle(document.documentElement);
  const fg = cs.getPropertyValue('--fg').trim() || '#000';
  const muted = cs.getPropertyValue('--muted').trim() || '#666';
  const accent = cs.getPropertyValue('--accent').trim() || '#2a6';
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const pad = 50;
  const dialSpace = opt.fb ? 260 : 0;
  const scale = Math.min((W - 2 * pad - dialSpace) / (o.maxX - o.minX), (H - 2 * pad) / (o.maxY - o.minY));
  const tx = (p: [number, number]): [number, number] => [pad + (p[0] - o.minX) * scale, pad + (p[1] - o.minY) * scale];
  const line = (pts: [number, number][]) => {
    ctx.beginPath();
    pts.forEach((p, i) => {
      const [x, y] = tx(p);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  };
  ctx.lineWidth = 3;
  ctx.strokeStyle = muted;
  line(o.inner);
  line(o.outer);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 4;
  line(o.finish);
  horses.forEach((s, i) => {
    if (i === opt.highlight) return;
    const [hx, hy] = tx([s.position.x, -s.position.z]);
    ctx.fillStyle = muted;
    ctx.beginPath();
    ctx.arc(hx, hy, 8, 0, Math.PI * 2);
    ctx.fill();
  });
  if (opt.highlight !== undefined && horses[opt.highlight]) {
    const s = horses[opt.highlight]!;
    const [hx, hy] = tx([s.position.x, -s.position.z]);
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(hx, hy, 14, 0, Math.PI * 2);
    ctx.fill();
  }
  if (opt.fb) {
    // Rhythm dial: the dot travels once per stride; push when it reaches the top mark.
    const cx = W - 130;
    const cy = H / 2;
    const r = 90;
    ctx.strokeStyle = muted;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.fillRect(cx - 4, cy - r - 14, 8, 28);
    const a = opt.fb.stridePhase * Math.PI * 2 - Math.PI / 2;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(cx + r * Math.cos(a), cy + r * Math.sin(a), 14, 0, Math.PI * 2);
    ctx.fill();
  }
}

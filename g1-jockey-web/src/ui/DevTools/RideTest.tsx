import { useEffect, useRef, useState } from 'react';
import { DEFAULT_PHYSICS_CONFIG } from '../../config/PhysicsConfig';
import { InputMapper, type RiderButton } from '../../controller/InputMapper';
import { PlayerController, type RiderFeedback } from '../../controller/PlayerController';
import { GameEngine } from '../../core/GameEngine';
import { RandomGenerator } from '../../core/RandomGenerator';
import { SOLO_RACE_CONTEXT, type Going, type HorseRaceState } from '../../core/Types';
import type { DataRepository } from '../../data/DataRepository';
import { NORMAL_RACE_DAY } from '../../horse/HorseEntity';
import { HorsePhysics } from '../../physics/HorsePhysics';
import { RaceCourse } from '../../racing/RaceCourse';
import css from './RideTest.module.css';

interface Props {
  repo: DataRepository;
  horseId: string;
  courseId: string;
  distance: number;
  going: Going;
}

interface Hud {
  t: number;
  remaining: number;
  speed: number;
  fb: RiderFeedback;
  finished: number | null;
}

const BUTTONS: { b: RiderButton; label: string }[] = [
  { b: 'restrain', label: '抑える' },
  { b: 'push', label: '追う' },
  { b: 'stroke', label: 'リズム' },
  { b: 'showWhip', label: '見せムチ' },
  { b: 'reinIn', label: '← 内へ' },
  { b: 'reinOut', label: '外へ →' },
  { b: 'whipLeft', label: '左ムチ' },
  { b: 'whipRight', label: '右ムチ' },
];

const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

/**
 * 開発用 騎乗テスト (Phase 2): ride one horse alone, in real time.
 * The 2D canvas is a debug view that only READS the simulation state.
 * No opponents yet (Phase 3), no 3D (Phase 4).
 */
export function RideTest({ repo, horseId, courseId, distance, going }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapper = useRef(new InputMapper()).current;
  const [jockeyId, setJockeyId] = useState(repo.jockeys()[0]?.id ?? '');
  const [runId, setRunId] = useState(0);
  const [hud, setHud] = useState<Hud | null>(null);
  const [held, setHeld] = useState<ReadonlySet<RiderButton>>(new Set());

  useEffect(() => {
    if (runId === 0) return;
    const horse = repo.horse(horseId);
    const jockey = repo.jockey(jockeyId);
    const course = new RaceCourse(repo.course(courseId), distance, going);
    const physics = new HorsePhysics(horse, NORMAL_RACE_DAY, course, DEFAULT_PHYSICS_CONFIG);
    const ctrl = new PlayerController(horse, jockey, physics, new RandomGenerator(`ride-${runId}`));
    const state = physics.createInitialState(2);
    state.raceState = 'running';
    const outline = buildOutline(course);
    const engine = new GameEngine();
    let t = 0;
    let finished: number | null = null;
    mapper.releaseAll();

    engine.addSystem({
      simStep: (dt) => {
        if (finished !== null) return;
        const input = mapper.sample(dt);
        const remaining = distance - state.courseProgress;
        const before = state.courseProgress;
        const cmd = ctrl.command(state, input, SOLO_RACE_CONTEXT(t), Math.max(0, remaining / distance), dt);
        ctrl.observe(state, physics.step(state, cmd, dt), dt);
        t += dt;
        if (state.courseProgress >= distance) {
          finished = t - dt + (dt * (distance - before)) / (state.courseProgress - before);
          state.raceState = 'finished';
        }
      },
    });
    let lastHud = 0;
    engine.addRenderer({
      render: () => {
        const fb = ctrl.feedback(state);
        if (canvasRef.current) draw(canvasRef.current, outline, state, fb);
        const now = performance.now();
        if (now - lastHud > 66 || finished !== null) {
          lastHud = now;
          setHud({ t, remaining: Math.max(0, distance - state.courseProgress), speed: state.speed, fb, finished });
        }
      },
    });

    const down = (e: KeyboardEvent) => {
      if (mapper.keyDown(e.code)) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      if (mapper.keyUp(e.code)) e.preventDefault();
    };
    const blur = () => mapper.releaseAll();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    engine.start();
    return () => {
      engine.stop();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [runId, repo, horseId, courseId, distance, going, jockeyId, mapper]);

  const press = (b: RiderButton) => {
    mapper.press(b);
    setHeld((s) => new Set(s).add(b));
  };
  const release = (b: RiderButton) => {
    mapper.release(b);
    setHeld((s) => {
      const n = new Set(s);
      n.delete(b);
      return n;
    });
  };

  return (
    <section className={css.wrap} aria-label="騎乗テスト">
      <div className={css.row}>
        <label>
          騎手{' '}
          <select value={jockeyId} onChange={(e) => setJockeyId(e.target.value)}>
            {repo.jockeys().map((j) => (
              <option key={j.id} value={j.id}>{j.name}</option>
            ))}
          </select>
        </label>
        <button className={css.btn} style={{ padding: '8px 16px' }} onClick={() => setRunId((n) => n + 1)} data-testid="ride-start">
          {runId === 0 ? 'スタート' : 'やり直す'}
        </button>
        {hud?.finished != null && (
          <span className={css.result} data-testid="ride-result">ゴール {fmt(hud.finished)}</span>
        )}
      </div>
      <canvas ref={canvasRef} className={css.canvas} width={1440} height={900} />
      <div className={css.pad}>
        {BUTTONS.map(({ b, label }) => (
          <button
            key={b}
            className={css.btn}
            data-active={held.has(b)}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture?.(e.pointerId);
              press(b);
            }}
            onPointerUp={() => release(b)}
            onPointerCancel={() => release(b)}
            onContextMenu={(e) => e.preventDefault()}
          >
            {label}
          </button>
        ))}
      </div>
      {hud && <HudView hud={hud} />}
      <p className={css.keys}>
        キーボード: ↓/S 抑える ・ ↑/W 追う（自動で前傾）・ Space リズム（円の点が上に来た瞬間）・ R 見せムチ ・ Q/E 左右ムチ ・ ←→/A D 手綱 ・ Shift 前傾 / C 起こす
      </p>
    </section>
  );
}

function HudView({ hud }: { hud: Hud }) {
  const g = (label: string, value: string, bar?: number) => (
    <div className={css.gauge}>
      {label}
      <strong>{value}</strong>
      {bar !== undefined && (
        <div className={css.bar}>
          <span style={{ width: `${Math.round(Math.max(0, Math.min(1, bar)) * 100)}%` }} />
        </div>
      )}
    </div>
  );
  const { fb } = hud;
  return (
    <div className={css.hud} data-testid="ride-hud">
      {g('タイム', fmt(hud.t))}
      {g('残り', `${Math.ceil(hud.remaining)} m`)}
      {g('速度', `${(hud.speed * 3.6).toFixed(1)} km/h`)}
      {g('折り合い', fb.composureLabel, fb.composure)}
      {g('手応え', fb.handFeelLabel, fb.handFeel)}
      {g('リズム', `${Math.round(fb.rhythmSync * 100)}%`, fb.rhythmSync)}
      {g('集中', `${Math.round(fb.focus * 100)}%`, fb.focus)}
      {g('ムチ慣れ', `${Math.round(fb.whipHabituation * 100)}%`, fb.whipHabituation)}
    </div>
  );
}

interface Outline {
  inner: [number, number][];
  outer: [number, number][];
  finish: [[number, number], [number, number]];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function buildOutline(course: RaceCourse): Outline {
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

function draw(canvas: HTMLCanvasElement, o: Outline, s: HorseRaceState, fb: RiderFeedback): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const css = getComputedStyle(document.documentElement);
  const fg = css.getPropertyValue('--fg').trim() || '#000';
  const muted = css.getPropertyValue('--muted').trim() || '#666';
  const accent = css.getPropertyValue('--accent').trim() || '#2a6';
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const pad = 50;
  const dialSpace = 260; // keep the rhythm dial clear of the track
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
  const [hx, hy] = tx([s.position.x, -s.position.z]);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(hx, hy, 14, 0, Math.PI * 2);
  ctx.fill();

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
  const a = fb.stridePhase * Math.PI * 2 - Math.PI / 2;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(cx + r * Math.cos(a), cy + r * Math.sin(a), 14, 0, Math.PI * 2);
  ctx.fill();
}

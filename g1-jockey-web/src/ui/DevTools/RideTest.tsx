import { useEffect, useRef, useState } from 'react';
import { DEFAULT_PHYSICS_CONFIG } from '../../config/PhysicsConfig';
import { InputMapper, type RiderButton } from '../../controller/InputMapper';
import { PlayerController, type RiderFeedback } from '../../controller/PlayerController';
import { GameEngine } from '../../core/GameEngine';
import { RandomGenerator } from '../../core/RandomGenerator';
import { SOLO_RACE_CONTEXT, type Going } from '../../core/Types';
import type { DataRepository } from '../../data/DataRepository';
import { NORMAL_RACE_DAY } from '../../horse/HorseEntity';
import { HorsePhysics } from '../../physics/HorsePhysics';
import { RaceCourse } from '../../racing/RaceCourse';
import css from './RideTest.module.css';
import { buildOutline, drawTrack } from './trackCanvas';

interface Props {
  repo: DataRepository;
  horseId: string;
  courseId: string;
  distance: number;
  going: Going;
}

export interface Hud {
  t: number;
  remaining: number;
  speed: number;
  fb: RiderFeedback;
  finished: number | null;
}

export const BUTTONS: { b: RiderButton; label: string }[] = [
  { b: 'restrain', label: '抑える' },
  { b: 'push', label: '追う' },
  { b: 'stroke', label: 'リズム' },
  { b: 'showWhip', label: '見せムチ' },
  { b: 'reinIn', label: '← 内へ' },
  { b: 'reinOut', label: '外へ →' },
  { b: 'whipLeft', label: '左ムチ' },
  { b: 'whipRight', label: '右ムチ' },
];

export const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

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
        if (canvasRef.current) drawTrack(canvasRef.current, outline, [state], { highlight: 0, fb });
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

export function HudView({ hud }: { hud: Hud }) {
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

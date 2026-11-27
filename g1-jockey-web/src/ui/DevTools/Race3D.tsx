import { useEffect, useRef, useState } from 'react';
import { CAMERA_MODES, CAMERA_MODE_LABEL, type CameraModeId } from '../../camera/CameraModes';
import { GRAPHICS_PRESETS, type GraphicsQuality } from '../../config/GraphicsConfig';
import { InputMapper, type RiderButton } from '../../controller/InputMapper';
import { GameEngine } from '../../core/GameEngine';
import type { Going } from '../../core/Types';
import type { DataRepository } from '../../data/DataRepository';
import { Renderer3D } from '../../graphics/Renderer3D';
import { RaceManager, type RaceEntry } from '../../racing/RaceManager';
import { SnapshotBuffer } from '../../simulation/RaceSnapshot';
import css from './Race3D.module.css';
import { loadRaceModels, type RaceModels } from '../../graphics/models/modelLibrary';
import rcss from './RideTest.module.css';
import { BUTTONS, fmt } from './RideTest';

interface Props {
  repo: DataRepository;
  courseId: string;
  distance: number;
  going: Going;
}

interface Hud {
  t: number;
  rank: number;
  remaining: number;
  speed: number;
  composure: string;
  handFeel: string;
  fps: number;
  calls: number;
  finishedPlace: number | null;
}

/**
 * 開発用 3Dレース (Phase 4): the race rendered with Three.js from the
 * simulation. Placeholder procedural models (no production art yet).
 */
export function Race3D({ repo, courseId, distance, going }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapper = useRef(new InputMapper()).current;
  const rendererRef = useRef<Renderer3D | null>(null);
  const field = repo.horses().filter((h) => h.id.startsWith('sample-field-'));
  const aiJockeys = repo.jockeys().filter((j) => j.id.startsWith('sample-ai-'));
  const playerJockeys = repo.jockeys().filter((j) => !j.id.startsWith('sample-ai-'));
  const [pick, setPick] = useState(4);
  const [spectate, setSpectate] = useState(false);
  const [quality, setQuality] = useState<GraphicsQuality>('medium');
  const [camera, setCamera] = useState<CameraModeId>('rider');
  const [runId, setRunId] = useState(0);
  const [hud, setHud] = useState<Hud | null>(null);
  const [held, setHeld] = useState<ReadonlySet<RiderButton>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const modelsRef = useRef<RaceModels>({ horse: null, jockey: null, env: null });
  useEffect(() => {
    void loadRaceModels().then((m) => (modelsRef.current = m));
  }, []);

  useEffect(() => {
    if (runId === 0 || !canvasRef.current || field.length === 0) return;
    mapper.releaseAll();
    const entries: RaceEntry[] = field.map((horse, i) => ({ horse, jockey: aiJockeys[i % aiJockeys.length]! }));
    const me = spectate ? -1 : pick;
    if (me >= 0) entries[me] = { horse: field[me]!, jockey: playerJockeys[0]!, rider: (_v, dt) => mapper.sample(dt) };
    const race = new RaceManager({ course: repo.course(courseId), distance, going, seed: `3d-${runId}`, entries });
    const snaps = new SnapshotBuffer(race.states, (i) => race.riderVisual(i).phase);
    let renderer: Renderer3D;
    try {
      renderer = new Renderer3D(canvasRef.current, race, snaps, GRAPHICS_PRESETS[quality], Math.max(0, me), modelsRef.current.horse, modelsRef.current.jockey, modelsRef.current.env);
    } catch (e) {
      setError(`3D描画を初期化できません（WebGL非対応の可能性）: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    setError(null);
    renderer.view.setCameraMode(camera);
    rendererRef.current = renderer;
    const engine = new GameEngine();
    engine.addSystem(race);
    engine.addSystem(snaps);
    engine.addRenderer(renderer);
    let lastHud = 0;
    engine.addRenderer({
      render: () => {
        if (me < 0) {
          // spectating: follow the leader
          const lead = race.runners.reduce((a, b) => (b.state.courseProgress > a.state.courseProgress ? b : a));
          renderer.view.focus = lead.index;
        }
        const now = performance.now();
        if (now - lastHud < 100) return;
        lastHud = now;
        const f = renderer.view.focus;
        const r = race.runners[f]!;
        const fb = r.ctrl.feedback(r.state);
        setHud({
          t: race.elapsed,
          rank: race.rankOf(f),
          remaining: Math.max(0, distance - r.state.courseProgress),
          speed: r.state.speed,
          composure: fb.composureLabel,
          handFeel: fb.handFeelLabel,
          fps: renderer.fps,
          calls: renderer.drawCalls,
          finishedPlace: r.finished ? race.rankOf(f) : null,
        });
      },
    });
    const onResize = () => renderer.resize();
    const down = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (n >= 1 && n <= CAMERA_MODES.length) {
        const m = CAMERA_MODES[n - 1]!;
        renderer.view.setCameraMode(m);
        setCamera(m);
        return;
      }
      if (mapper.keyDown(e.code)) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      if (mapper.keyUp(e.code)) e.preventDefault();
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    engine.start();
    return () => {
      engine.stop();
      renderer.dispose();
      rendererRef.current = null;
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [runId]);

  const chooseCamera = (m: CameraModeId) => {
    setCamera(m);
    rendererRef.current?.view.setCameraMode(m);
  };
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
    <section className={rcss.wrap} aria-label="3Dレース">
      <div className={rcss.row}>
        <label>
          騎乗馬{' '}
          <select value={pick} onChange={(e) => setPick(Number(e.target.value))} disabled={spectate}>
            {field.map((h, i) => (
              <option key={h.id} value={i}>{`${i + 1}番 ${h.name}`}</option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={spectate} onChange={(e) => setSpectate(e.target.checked)} /> AIのみ（観戦）
        </label>
        <label>
          画質{' '}
          <select value={quality} onChange={(e) => setQuality(e.target.value as GraphicsQuality)} aria-label="画質">
            <option value="low">低</option>
            <option value="medium">中</option>
            <option value="high">高</option>
          </select>
        </label>
        <button className={rcss.btn} style={{ padding: '8px 16px' }} onClick={() => setRunId((n) => n + 1)} data-testid="race3d-start">
          {runId === 0 ? 'スタート' : 'やり直す'}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className={css.stage}>
        <canvas ref={canvasRef} className={css.canvas} data-testid="race3d-canvas" />
        {hud && (
          <>
            <div className={css.overlay} data-testid="race3d-hud">
              <span className={css.chip}>{hud.finishedPlace ? `${hud.finishedPlace}着` : `${hud.rank}番手`}</span>
              <span className={css.chip}>{fmt(hud.t)}</span>
              <span className={css.chip}>残り{Math.ceil(hud.remaining)}m</span>
              <span className={css.chip}>{(hud.speed * 3.6).toFixed(0)}km/h</span>
              <span className={css.chip}>折り合い {hud.composure}</span>
              <span className={css.chip}>手応え {hud.handFeel}</span>
            </div>
            <span className={`${css.chip} ${css.perf}`} data-testid="race3d-perf">{`${hud.fps.toFixed(0)} fps / ${hud.calls} draw`}</span>
          </>
        )}
      </div>
      <div className={css.cams} role="group" aria-label="カメラ">
        {CAMERA_MODES.map((m, i) => (
          <button key={m} className={rcss.btn} style={{ padding: '6px 10px' }} aria-pressed={camera === m} onClick={() => chooseCamera(m)}>
            {i + 1} {CAMERA_MODE_LABEL[m]}
          </button>
        ))}
      </div>
      {!spectate && (
        <div className={rcss.pad}>
          {BUTTONS.map(({ b, label }) => (
            <button
              key={b}
              className={rcss.btn}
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
      )}
      <p className={rcss.keys}>カメラ: 1〜7 キー。馬・騎手は仮の簡易モデル（本番の3Dモデルは未作成）。</p>
    </section>
  );
}

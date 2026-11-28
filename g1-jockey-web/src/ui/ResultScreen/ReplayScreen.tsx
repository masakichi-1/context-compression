import { useEffect, useRef, useState } from 'react';
import { CAMERA_MODES, CAMERA_MODE_LABEL, type CameraModeId } from '../../camera/CameraModes';
import { GRAPHICS_PRESETS } from '../../config/GraphicsConfig';
import { GameEngine } from '../../core/GameEngine';
import type { DataRepository } from '../../data/DataRepository';
import { Renderer3D } from '../../graphics/Renderer3D';
import type { RaceManager } from '../../racing/RaceManager';
import { buildReplay } from '../../simulation/RaceReplay';
import { SnapshotBuffer } from '../../simulation/RaceSnapshot';
import { useApp } from '../appStore';
import { loadRaceModels, type RaceModels } from '../../graphics/models/modelLibrary';
import type { Group } from 'three';
import css from '../RaceScreen/RaceScreen.module.css';

/**
 * Replay (spec §14): the race is re-simulated from its seed and the recorded
 * player inputs, so it is exactly the race that was run. Seeking runs the
 * simulation headless up to the target point, then plays on.
 */
export function ReplayScreen({ repo }: { repo: DataRepository }) {
  const { lastRace, settings, go } = useApp();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctlRef = useRef<{ seek: (toRemaining: number | null) => void; setSpeed: (s: number) => void; setCamera: (m: CameraModeId) => void } | null>(null);
  const [camera, setCamera] = useState<CameraModeId>('replay');
  const [speed, setSpeed] = useState(1);
  const [time, setTime] = useState(0);
  const [models, setModels] = useState<RaceModels | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void loadRaceModels().then((m) => live && setModels(m));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!lastRace || !canvasRef.current || models === undefined) return;
    const data = lastRace.replay;
    const focus = Math.max(0, data.spec.playerIndex);
    let race: RaceManager;
    let snaps: SnapshotBuffer;
    let engine: GameEngine;
    let renderer: Renderer3D | null = null;
    let lastUi = 0;
    const start = (toRemaining: number | null) => {
      engine?.stop();
      race = buildReplay(data, lastRace.repo ?? repo);
      snaps = new SnapshotBuffer(race.states, (i) => race.riderVisual(i).phase);
      engine = new GameEngine();
      engine.addSystem(race);
      engine.addSystem(snaps);
      if (toRemaining !== null) {
        // fast-forward headless until the leader has `toRemaining` metres to go
        while (!race.isFinished && Math.max(...race.states.map((s) => s.courseProgress)) < data.spec.distance - toRemaining) engine.runTicks(30);
      }
      if (!renderer) renderer = new Renderer3D(canvasRef.current!, race, snaps, GRAPHICS_PRESETS[settings.quality], focus, models.horse, models.jockey, models.env, lastRace?.venue ?? null);
      else renderer.setRace(race, snaps, focus);
      renderer.view.setCameraMode(camera);
      engine.addRenderer(renderer);
      engine.addRenderer({
        render: () => {
          const now = performance.now();
          if (now - lastUi > 200) {
            lastUi = now;
            setTime(race.elapsed);
          }
          if (race.isFinished) engine.stop();
        },
      });
      engine.clock.timeScale = speed;
      engine.start();
    };
    start(null);
    ctlRef.current = {
      seek: start,
      setSpeed: (s) => (engine.clock.timeScale = s),
      setCamera: (m) => renderer?.view.setCameraMode(m),
    };
    return () => {
      engine?.stop();
      renderer?.dispose();
      ctlRef.current = null;
    };
  }, [lastRace, models]);

  if (!lastRace) {
    return (
      <div className={css.screen}>
        <p style={{ padding: 16 }}>リプレイできるレースがありません。</p>
        <button onClick={() => go('title')}>タイトルへ</button>
      </div>
    );
  }
  return (
    <div className={css.screen}>
      <div className={css.bar}>
        <button onClick={() => go('result')} data-testid="replay-back">結果に戻る</button>
        <button onClick={() => ctlRef.current?.seek(null)}>最初から</button>
        <button onClick={() => ctlRef.current?.seek(600)} data-testid="replay-seek">残り600mから</button>
        <select
          value={speed}
          aria-label="再生速度"
          onChange={(e) => {
            const s = Number(e.target.value);
            setSpeed(s);
            ctlRef.current?.setSpeed(s);
          }}
        >
          {[0.5, 1, 2, 4].map((s) => (
            <option key={s} value={s}>×{s}</option>
          ))}
        </select>
        {CAMERA_MODES.map((m, i) => (
          <button
            key={m}
            aria-pressed={camera === m}
            onClick={() => {
              setCamera(m);
              ctlRef.current?.setCamera(m);
            }}
          >
            {i + 1} {CAMERA_MODE_LABEL[m]}
          </button>
        ))}
        <span data-testid="replay-time" style={{ fontVariantNumeric: 'tabular-nums' }}>リプレイ {time.toFixed(1)}秒</span>
      </div>
      <div className={css.stage}>
        <canvas ref={canvasRef} className={css.canvas} data-testid="replay-canvas" />
      </div>
      <div className={css.bottom} />
    </div>
  );
}

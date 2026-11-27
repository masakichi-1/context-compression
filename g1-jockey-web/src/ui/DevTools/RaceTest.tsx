import { useEffect, useRef, useState } from 'react';
import { InputMapper, type RiderButton } from '../../controller/InputMapper';
import type { RiderFeedback } from '../../controller/PlayerController';
import { GameEngine } from '../../core/GameEngine';
import type { Going } from '../../core/Types';
import type { DataRepository } from '../../data/DataRepository';
import { RaceManager, type RaceEntry } from '../../racing/RaceManager';
import type { RaceResult } from '../../racing/RaceResult';
import css from './RideTest.module.css';
import { BUTTONS, fmt } from './RideTest';
import { buildOutline, drawTrack } from './trackCanvas';

interface Props {
  repo: DataRepository;
  courseId: string;
  distance: number;
  going: Going;
}

interface RaceHud {
  t: number;
  rank: number;
  remaining: number;
  speed: number;
  blocked: boolean;
  fb: RiderFeedback | null;
}

const FIELD_PREFIX = 'sample-field-';
const AI_PREFIX = 'sample-ai-';

/**
 * 開発用 18頭レース (Phase 3): ride one horse among 17 AI jockeys, or watch.
 * 2D debug view only; the real race screen is Phase 5.
 */
export function RaceTest({ repo, courseId, distance, going }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapper = useRef(new InputMapper()).current;
  const field = repo.horses().filter((h) => h.id.startsWith(FIELD_PREFIX));
  const aiJockeys = repo.jockeys().filter((j) => j.id.startsWith(AI_PREFIX));
  const playerJockeys = repo.jockeys().filter((j) => !j.id.startsWith(AI_PREFIX));
  const [pick, setPick] = useState(0);
  const [jockeyId, setJockeyId] = useState(playerJockeys[0]?.id ?? '');
  const [spectate, setSpectate] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [runId, setRunId] = useState(0);
  const [hud, setHud] = useState<RaceHud | null>(null);
  const [result, setResult] = useState<RaceResult | null>(null);
  const [held, setHeld] = useState<ReadonlySet<RiderButton>>(new Set());
  const engineRef = useRef<GameEngine | null>(null);

  useEffect(() => {
    if (runId === 0 || field.length === 0) return;
    setResult(null);
    mapper.releaseAll();
    const entries: RaceEntry[] = field.map((horse, i) => ({ horse, jockey: aiJockeys[i % aiJockeys.length]! }));
    const me = spectate ? -1 : pick;
    if (me >= 0) entries[me] = { horse: field[me]!, jockey: repo.jockey(jockeyId), rider: (_v, dt) => mapper.sample(dt) };
    const race = new RaceManager({ course: repo.course(courseId), distance, going, seed: `dev-race-${runId}`, entries });
    const outline = buildOutline(race.course);
    const engine = new GameEngine();
    engine.clock.timeScale = speed;
    engineRef.current = engine;
    engine.addSystem(race);
    let lastHud = 0;
    let done = false;
    engine.addRenderer({
      render: () => {
        const focus = me >= 0 ? me : race.runners.reduce((a, b) => (b.state.courseProgress > a.state.courseProgress ? b : a)).index;
        const r = race.runners[focus]!;
        const fb = me >= 0 ? r.ctrl.feedback(r.state) : null;
        if (canvasRef.current) drawTrack(canvasRef.current, outline, race.states, { highlight: focus, ...(fb ? { fb } : {}) });
        const now = performance.now();
        if (now - lastHud > 80) {
          lastHud = now;
          setHud({ t: race.elapsed, rank: race.rankOf(focus), remaining: Math.max(0, distance - r.state.courseProgress), speed: r.state.speed, blocked: r.state.isBlocked, fb });
        }
        if (race.isFinished && !done) {
          done = true;
          setResult(race.result());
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
      engineRef.current = null;
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [runId]);

  useEffect(() => {
    if (engineRef.current) engineRef.current.clock.timeScale = speed;
  }, [speed]);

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

  if (field.length === 0) return <p>18頭レース用のサンプル馬データがありません。</p>;
  const myResult = result?.runners.find((x) => x.index === pick && !spectate);

  return (
    <section className={css.wrap} aria-label="18頭レース">
      <div className={css.row}>
        <label>
          騎乗馬{' '}
          <select value={pick} onChange={(e) => setPick(Number(e.target.value))} disabled={spectate}>
            {field.map((h, i) => (
              <option key={h.id} value={i}>{`${i + 1}番 ${h.name}（${styleJa(h.aptitudes.runningStyle)}）`}</option>
            ))}
          </select>
        </label>
        <label>
          騎手{' '}
          <select value={jockeyId} onChange={(e) => setJockeyId(e.target.value)} disabled={spectate}>
            {playerJockeys.map((j) => (
              <option key={j.id} value={j.id}>{j.name}</option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={spectate} onChange={(e) => setSpectate(e.target.checked)} /> AIのみ（観戦）
        </label>
        <label>
          速度{' '}
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            {[1, 2, 4].map((s) => (
              <option key={s} value={s}>×{s}</option>
            ))}
          </select>
        </label>
        <button className={css.btn} style={{ padding: '8px 16px' }} onClick={() => setRunId((n) => n + 1)} data-testid="race-start">
          {runId === 0 ? 'スタート' : 'やり直す'}
        </button>
      </div>
      <canvas ref={canvasRef} className={css.canvas} width={1440} height={900} />
      {!spectate && (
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
      )}
      {hud && (
        <div className={css.hud} data-testid="race-hud">
          <Gauge label="順位" value={`${hud.rank} 番手`} />
          <Gauge label="タイム" value={fmt(hud.t)} />
          <Gauge label="残り" value={`${Math.ceil(hud.remaining)} m`} />
          <Gauge label="速度" value={`${(hud.speed * 3.6).toFixed(1)} km/h`} />
          <Gauge label="進路" value={hud.blocked ? '塞がれている' : '開いている'} />
          {hud.fb && <Gauge label="折り合い" value={hud.fb.composureLabel} bar={hud.fb.composure} />}
          {hud.fb && <Gauge label="手応え" value={hud.fb.handFeelLabel} bar={hud.fb.handFeel} />}
          {hud.fb && <Gauge label="リズム" value={`${Math.round(hud.fb.rhythmSync * 100)}%`} bar={hud.fb.rhythmSync} />}
        </div>
      )}
      {result && (
        <div style={{ overflowX: 'auto' }}>
          {myResult && <p className={css.result} data-testid="race-my-place">あなたの馬: {myResult.place} 着</p>}
          <table data-testid="race-result" style={{ borderCollapse: 'collapse', fontSize: '0.8rem', fontVariantNumeric: 'tabular-nums' }}>
            <thead>
              <tr>
                {['着', '馬番', '馬名', '脚質', 'タイム', '着差', '上がり3F', '平均位置', '距離ロス'].map((h) => (
                  <th key={h} style={{ padding: '4px 8px', textAlign: 'left' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.runners.map((x) => (
                <tr key={x.index} style={x.external ? { fontWeight: 700 } : undefined}>
                  <td style={{ padding: '4px 8px' }}>{x.place}</td>
                  <td style={{ padding: '4px 8px' }}>{x.gate}</td>
                  <td style={{ padding: '4px 8px' }}>{x.horseName}</td>
                  <td style={{ padding: '4px 8px' }}>{styleJa(x.runningStyle)}</td>
                  <td style={{ padding: '4px 8px' }}>{fmt(x.time)}</td>
                  <td style={{ padding: '4px 8px' }}>{x.margin}</td>
                  <td style={{ padding: '4px 8px' }}>{x.last600.toFixed(1)}</td>
                  <td style={{ padding: '4px 8px' }}>{x.placeAt.join('-')}</td>
                  <td style={{ padding: '4px 8px' }}>{x.extraDistance.toFixed(0)} m</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Gauge({ label, value, bar }: { label: string; value: string; bar?: number }) {
  return (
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
}

function styleJa(s: string): string {
  return ({ front: '逃げ', stalker: '先行', midpack: '差し', closer: '追込' } as Record<string, string>)[s] ?? s;
}

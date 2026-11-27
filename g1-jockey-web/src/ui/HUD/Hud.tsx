import type { Ref } from 'react';
import type { DifficultyConfig } from '../../config/DifficultyConfig';
import css from './Hud.module.css';

export interface HudData {
  rank: number;
  fieldSize: number;
  remaining: number;
  time: number;
  /** Last completed 200 m split of the player's horse (s). */
  lap: number | null;
  speed: number;
  handFeel: number;
  handFeelLabel: string;
  composure: number;
  composureLabel: string;
  stamina: number;
  blocked: boolean;
  clearAhead: number;
  phase: number;
  rhythmSync: number;
  hint: string | null;
  finishedPlace: number | null;
}

const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

function Gauge({ label, value, text }: { label: string; value: number; text: string }) {
  const tone = value < 0.3 ? css.danger : value < 0.5 ? css.warn : '';
  return (
    <div className={css.gauge}>
      <span>{label}</span>
      <div className={`${css.bar} ${tone}`}>
        <span style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }} />
      </div>
      <span>{text}</span>
    </div>
  );
}

function RhythmDial({ phase, sync }: { phase: number; sync: number }) {
  const a = phase * Math.PI * 2 - Math.PI / 2;
  return (
    <svg width="78" height="78" viewBox="-40 -40 80 80" aria-label="リズム" role="img">
      <circle r="30" fill="rgba(10,14,12,0.55)" stroke="rgba(255,255,255,0.5)" strokeWidth="3" />
      <rect x="-2.5" y="-38" width="5" height="14" fill="#fff" />
      <circle cx={30 * Math.cos(a)} cy={30 * Math.sin(a)} r="7" fill="#7ee2a8" />
      <text y="5" textAnchor="middle" fontSize="13" fill="#fff">{Math.round(sync * 100)}</text>
    </svg>
  );
}

/** In-race HUD (spec §13): a separate layer over the 3D view, sized independently of it. */
export function Hud({ d, cfg, miniRef }: { d: HudData; cfg: DifficultyConfig; miniRef: Ref<HTMLCanvasElement> }) {
  const staminaText = cfg.staminaDisplay === 'exact' ? `${Math.round(d.stamina * 100)}%` : '';
  return (
    <div className={css.layer} data-testid="hud">
      <div className={css.topLeft}>
        <span className={`${css.chip} ${css.big}`}>{d.finishedPlace ? `${d.finishedPlace}着` : `${d.rank}/${d.fieldSize}番手`}</span>
        <span className={css.chip}>残り {Math.ceil(d.remaining)}m</span>
        <span className={css.chip}>{fmt(d.time)}</span>
        {d.lap !== null && <span className={css.chip}>ラップ {d.lap.toFixed(1)}</span>}
        <span className={css.chip}>{Math.round(d.speed * 3.6)} km/h</span>
        <span className={css.chip}>{d.blocked ? '進路: 塞がれている' : Number.isFinite(d.clearAhead) && d.clearAhead < 8 ? `前の馬まで ${d.clearAhead.toFixed(1)}m` : '進路: 開いている'}</span>
      </div>
      <div className={css.topRight}>
        <canvas ref={miniRef} className={css.mini} width={300} height={188} aria-label="コース位置" />
      </div>
      {cfg.showHints && d.hint && (
        <div className={css.hint}>
          <span className={css.hintText} data-testid="hud-hint">{d.hint}</span>
        </div>
      )}
      <div className={css.bottomLeft}>
        <Gauge label="手応え" value={d.handFeel} text={d.handFeelLabel} />
        <Gauge label="折り合い" value={d.composure} text={d.composureLabel} />
        {cfg.staminaDisplay === 'exact' && <Gauge label="スタミナ" value={d.stamina} text={staminaText} />}
        {cfg.staminaDisplay === 'coarse' && (
          <div className={css.gauge}>
            <span>スタミナ</span>
            <div className={css.blocks} aria-label={`スタミナ ${Math.ceil(d.stamina * 5)}/5`}>
              {[0, 1, 2, 3, 4].map((k) => (
                <i key={k} data-on={d.stamina > k / 5} />
              ))}
            </div>
            <span />
          </div>
        )}
      </div>
      {cfg.showRhythmDial && (
        <div className={css.bottomRight}>
          <RhythmDial phase={d.phase} sync={d.rhythmSync} />
        </div>
      )}
    </div>
  );
}

export function Banner({ text }: { text: string }) {
  return (
    <div className={css.banner}>
      <span className={css.bannerText} data-testid="banner">{text}</span>
    </div>
  );
}

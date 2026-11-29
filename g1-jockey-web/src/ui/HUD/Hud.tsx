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

/**
 * A circular meter (after G1 JOCKEY's 手応え dial): a ring that fills clockwise from the top, coloured by how good the
 * value is (green, amber below half, red below a third), the word for it in the middle and the name beneath.
 * `segments` draws the ring as separate arcs (the coarse stamina display).
 */
function Dial({ label, value, text, size, segments }: { label: string; value: number; text: string; size: 'big' | 'small'; segments?: number }) {
  const v = Math.max(0, Math.min(1, value));
  const R = 40;
  const C = 2 * Math.PI * R;
  const tone = v < 0.3 ? css.danger : v < 0.5 ? css.warn : '';
  const arcs = segments
    ? Array.from({ length: segments }, (_, k) => {
        const gap = 4;
        const len = C / segments - gap;
        return <circle key={k} className={css.dialArc} data-on={v > k / segments} cx="50" cy="50" r={R} strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-(k * C) / segments} />;
      })
    : [<circle key="v" className={css.dialArc} data-on cx="50" cy="50" r={R} strokeDasharray={`${C * v} ${C}`} />];
  return (
    <div className={`${css.dial} ${size === 'big' ? css.dialBig : ''} ${tone}`} role="meter" aria-label={`${label} ${text}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className={css.dialTrack} cx="50" cy="50" r={R} />
        <g transform="rotate(-90 50 50)">{arcs}</g>
      </svg>
      <span className={css.dialText}>{text}</span>
      <span className={css.dialLabel}>{label}</span>
    </div>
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
      <div className={css.dials}>
        <Dial label="手応え" value={d.handFeel} text={d.handFeelLabel} size="big" />
        <Dial label="折り合い" value={d.composure} text={d.composureLabel} size="small" />
        {cfg.staminaDisplay === 'exact' && <Dial label="スタミナ" value={d.stamina} text={staminaText} size="small" />}
        {cfg.staminaDisplay === 'coarse' && <Dial label="スタミナ" value={d.stamina} text={`${Math.ceil(d.stamina * 5)}/5`} size="small" segments={5} />}
      </div>
      {/* (no rhythm dial: the jockey times the strokes) */}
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

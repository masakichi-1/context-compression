import type { Ref } from 'react';
import type { DifficultyConfig } from '../../config/DifficultyConfig';
import css from './Hud.module.css';

export interface HudData {
  rank: number;
  fieldSize: number;
  remaining: number;
  time: number;
  /** Time of the player's horse over the first 5 furlongs (1800 m and more) or 3 furlongs (shorter races), once it has run them (s). */
  lap: number | null;
  /** 5 or 3: how many furlongs the lap covers. */
  lapFurlongs: number;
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
 * One dial (after G1 JOCKEY): the disc in the middle is 手応え, coloured by it (blue-green when the horse has plenty
 * left and is settled, through yellow to red when it is gone or the horse is running keenly), and 折り合い is the
 * same thing seen from the other side, so it has no dial of its own: a horse that is 掛かって shows the dial red
 * with 掛かり in it. The ring round it is the stamina: a ring of five arcs on the coarse display, a smooth one on
 * the exact display, none when it is hidden.
 */
function FeelDial({ feel, word, stamina, display }: { feel: number; word: string; stamina: number; display: DifficultyConfig['staminaDisplay'] }) {
  const v = Math.max(0, Math.min(1, feel));
  // hue from red (0°) through yellow to blue-green (160°)
  const hue = Math.round(160 * v);
  const R = 46;
  const C = 2 * Math.PI * R;
  const s = Math.max(0, Math.min(1, stamina));
  const arcs =
    display === 'coarse'
      ? Array.from({ length: 5 }, (_, k) => {
          const gap = 5;
          const len = C / 5 - gap;
          return <circle key={k} className={css.ringArc} data-on={s > k / 5} cx="50" cy="50" r={R} strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-(k * C) / 5} />;
        })
      : display === 'exact'
        ? [<circle key="v" className={css.ringArc} data-on cx="50" cy="50" r={R} strokeDasharray={`${C * s} ${C}`} />]
        : [];
  return (
    <div className={`${css.feel} ${v < 0.35 ? css.pulse : ''}`} role="meter" aria-label={`手応え ${word}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)} style={{ ['--feel' as string]: `hsl(${hue} 70% 46%)` }}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className={css.ringTrack} cx="50" cy="50" r={R} />
        <g transform="rotate(-90 50 50)">{arcs}</g>
      </svg>
      <div className={css.disc}>
        <span className={css.discWord}>{word}</span>
        <span className={css.discLabel}>手応え</span>
      </div>
      {display !== 'hidden' && <span className={css.ringLabel}>スタミナ{display === 'exact' ? ` ${Math.round(s * 100)}%` : ''}</span>}
    </div>
  );
}

/** In-race HUD (spec §13): a separate layer over the 3D view, sized independently of it. */
export function Hud({ d, cfg, miniRef }: { d: HudData; cfg: DifficultyConfig; miniRef: Ref<HTMLCanvasElement> }) {
  return (
    <div className={css.layer} data-testid="hud">
      <div className={css.topLeft}>
        <span className={`${css.chip} ${css.big}`}>{d.finishedPlace ? `${d.finishedPlace}着` : `${d.rank}/${d.fieldSize}番手`}</span>
        <span className={css.chip}>残り {Math.ceil(d.remaining)}m</span>
        <span className={css.chip}>{fmt(d.time)}</span>
        {d.lap !== null && <span className={css.chip}>前半{d.lapFurlongs}F {d.lap.toFixed(1)}</span>}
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
        {/* 折り合い is the same reading as 手応え: a keen horse (掛かっている) turns the dial red and says so */}
        <FeelDial feel={Math.min(d.handFeel, d.composure + 0.25)} word={d.composure < 0.45 ? '掛かり' : d.handFeelLabel} stamina={d.stamina} display={cfg.staminaDisplay} />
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

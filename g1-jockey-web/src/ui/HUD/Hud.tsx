import { useRef, type Ref } from 'react';
import type { DifficultyConfig } from '../../config/DifficultyConfig';
import { trendOf, trendScale, wobble } from './feelDial';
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
  /** How the horse answers and accelerates now, 0..1. */
  response: number;
  /** How unsettled the horse is (temper, 掛かり, balance), 0..1. */
  restless: number;
  blocked: boolean;
  clearAhead: number;
  phase: number;
  rhythmSync: number;
  hint: string | null;
  finishedPlace: number | null;
  /** 障害: metres to the next fence (null: none ahead; undefined: not a jump race). */
  jumpCue?: number | null;
}

const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

/**
 * One dial (after G1 JOCKEY), see feelDial.ts: the centre dot is the present 手応え (its colour; no words on the dial, the word is only for screen readers); the inner
 * circle shows how the horse answers and accelerates; the outer arc is the reserve (stamina: five arcs on the coarse
 * display, a smooth one on the exact display, none when hidden); the whole circle wobbles with the horse's temper and
 * unsteadiness, and swells or shrinks as the 手応え recovers or drains. (折り合い is the same reading as 手応え: a keen
 * horse turns the dot red and says 掛かり.)
 */
function FeelDial({ feel, word, stamina, response, restless, display }: { feel: number; word: string; stamina: number; response: number; restless: number; display: DifficultyConfig['staminaDisplay'] }) {
  const v = Math.max(0, Math.min(1, feel));
  // hue from red (0°) through yellow to blue-green (160°)
  const hue = Math.round(160 * v);
  const R = 46;
  const C = 2 * Math.PI * R;
  const s = Math.max(0, Math.min(1, stamina));
  const resp = Math.max(0, Math.min(1, response));
  // the change of 手応え: smoothed rate, swelling / shrinking the circle
  const trend = useRef({ feel: v, at: 0, ema: 0 });
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  if (trend.current.at === 0) trend.current = { feel: v, at: now, ema: 0 };
  else if (now - trend.current.at >= 60) {
    const dt = (now - trend.current.at) / 1000;
    trend.current = { ema: trendOf(trend.current.ema, trend.current.feel, v, dt), feel: v, at: now };
  }
  const scale = trendScale(trend.current.ema);
  const w = wobble(restless);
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
    <div
      className={css.feel}
      role="meter"
      aria-label={`手応え ${word}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v * 100)}
      style={{ ['--feel' as string]: `hsl(${hue} 70% 46%)`, ['--scale' as string]: scale.toFixed(3), ['--amp' as string]: `calc(var(--size) * ${w.amp.toFixed(4)})`, ['--period' as string]: `${w.period.toFixed(2)}s` }}
      data-wobble={w.amp > 0}
    >
      <div className={css.body}>
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle className={css.ringTrack} cx="50" cy="50" r={R} />
          <g transform="rotate(-90 50 50)">{arcs}</g>
          {/* inner circle: the answer and acceleration of the horse (brighter and thicker when it has plenty) */}
          <circle className={css.inner} data-testid="feel-inner" cx="50" cy="50" r="31" style={{ fillOpacity: 0.1 + 0.45 * resp, strokeWidth: 1.5 + 4.5 * resp }} />
        </svg>
        <div className={css.dot} data-testid="feel-dot" />
      </div>
      {display === 'exact' && <span className={css.ringLabel}>{Math.round(s * 100)}%</span>}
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
        <span className={css.chip} data-testid="hud-speed">時速 {Math.round(d.speed * 3.6)}km</span>
        {d.lap !== null && <span className={css.chip}>前半{d.lapFurlongs}F {d.lap.toFixed(1)}</span>}
        <span className={css.chip}>{d.blocked ? '進路: 塞がれている' : Number.isFinite(d.clearAhead) && d.clearAhead < 8 ? `前の馬まで ${d.clearAhead.toFixed(1)}m` : '進路: 開いている'}</span>
      </div>
      <div className={css.topRight}>
        <canvas ref={miniRef} className={css.mini} width={300} height={188} aria-label="コース位置" />
      </div>
      {d.jumpCue != null && d.jumpCue < 45 && (
        <div className={css.hint}>
          <span className={css.hintText} data-testid="hud-jump" style={d.jumpCue >= 2 && d.jumpCue <= 14 ? { color: '#ffd45e', fontWeight: 700 } : undefined}>
            {d.jumpCue >= 2 && d.jumpCue <= 14 ? '今！ 踏み切れ（Fキー／跳ぶボタン）' : `障害まで ${Math.max(0, Math.round(d.jumpCue))}m　早すぎ・遅すぎは落馬`}
          </span>
        </div>
      )}
      {cfg.showHints && d.jumpCue == null && d.hint && (
        <div className={css.hint}>
          <span className={css.hintText} data-testid="hud-hint">{d.hint}</span>
        </div>
      )}
      <div className={css.dials}>
        {/* 折り合い is the same reading as 手応え: a keen horse (掛かっている) turns the dial red and says so */}
        <FeelDial feel={Math.min(d.handFeel, d.composure + 0.25)} word={d.composure < 0.45 ? '掛かり' : d.handFeelLabel} stamina={d.stamina} response={d.response} restless={d.restless} display={cfg.staminaDisplay} />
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

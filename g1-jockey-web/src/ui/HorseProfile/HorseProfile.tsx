import { CHARACTERS, charactersOf } from '../../horse/HorseCharacter';
import { horseRating, type HorseData } from '../../horse/HorseEntity';
import { jumpGrade } from '../../horse/JumpGrade';
import { Chip, Meter, Stat, Steps } from '../ds';
import { STYLE_JA } from '../RaceScreen/raceData';
import css from './HorseProfile.module.css';

const SEX_JA: Record<string, string> = { colt: '牡', filly: '牝', gelding: 'セン', horse: '牡', mare: '牝' };
const STYLES = ['front', 'stalker', 'midpack', 'closer'] as const;
const AXIS_MIN = 1000;
const AXIS_MAX = 3600;

/** The 気性 as a word: below 35 calm, above 65 hot. */
export const temperLabel = (t: number) => (t < 35 ? '穏やか' : t > 65 ? '激しい' : '普通');

/** 戦績 and 血統 when the data has them (career horses: record; world horses: sire and dam). */
export interface HorseExtra {
  record?: { starts: number; wins: number; places: number; earnings: number };
  sire?: string | null;
  dam?: string | null;
}

/** A horse's profile: the name, the one number, six abilities, the distances it likes, its running style and temper, its characters. */
export function HorseProfile({ horse, extra }: { horse: HorseData; extra?: HorseExtra }) {
  const a = horse.abilities;
  const dmin = Math.max(AXIS_MIN, horse.aptitudes.distance.min);
  const dmax = Math.min(AXIS_MAX, horse.aptitudes.distance.max);
  const pos = (d: number) => `${((d - AXIS_MIN) / (AXIS_MAX - AXIS_MIN)) * 100}%`;
  const ids = charactersOf(horse);
  return (
    <div className={css.wrap} data-testid="horse-profile">
      <div className={css.top}>
        <div>
          <div className={css.name}>{horse.name}</div>
          <div className={css.meta}>
            {SEX_JA[horse.sex] ?? ''}{horse.age}歳 ・ {STYLE_JA[horse.aptitudes.runningStyle]}
          </div>
        </div>
        <Stat label="能力" count={horseRating(horse)} size="lg" tone="gold" />
      </div>
      <div className={css.tags}>
        {ids.map((id) => (
          <Chip key={id} tone="gold">
            {CHARACTERS[id].name}
          </Chip>
        ))}
      </div>
      <p className={css.meta} style={{ margin: 0 }}>{ids.map((id) => CHARACTERS[id].note).join('。')}</p>

      <div className={css.sec}>
        <span className={css.secTitle}>能力</span>
        <div className={css.metersGrid}>
          <Meter label="スピード" value={a.speed} labelWidth="6em" />
          <Meter label="加速" value={a.acceleration} labelWidth="6em" />
          <Meter label="持久力" value={a.endurance} labelWidth="6em" />
          <Meter label="瞬発力" value={a.burst} labelWidth="6em" />
          <Meter label="パワー" value={a.power} labelWidth="6em" />
          <Meter label="バランス" value={a.balance} labelWidth="6em" />
          {a.jumping !== undefined && <Meter label={`飛越 ${jumpGrade(a.jumping)}`} value={a.jumping} labelWidth="6em" />}
        </div>
      </div>

      <div className={css.sec}>
        <span className={css.secTitle}>距離適性</span>
        <div className={css.axis} aria-label={`距離適性 ${dmin}〜${dmax}m`}>
          <span className={css.axisTrack} />
          <span className={css.axisRange} style={{ left: pos(dmin), width: `calc(${pos(dmax)} - ${pos(dmin)})` }} />
          <div className={css.axisTicks}>
            {[1000, 1600, 2200, 2800, 3600].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
        </div>
        <span className={css.meta}>{dmin}〜{dmax}m</span>
      </div>

      <div className={css.sec}>
        <span className={css.secTitle}>脚質・気性</span>
        <Steps steps={STYLES.map((s) => STYLE_JA[s]!)} on={STYLES.indexOf(horse.aptitudes.runningStyle)} />
        <Meter label={`気性 ${temperLabel(a.temperament)}`} value={a.temperament} tone={a.temperament > 65 ? 'warn' : 'neutral'} labelWidth="7em" />
      </div>

      {extra?.record && (
        <div className={css.sec}>
          <span className={css.secTitle}>戦績</span>
          <div className={css.rec}>
            <Stat label="出走" value={extra.record.starts} unit="戦" />
            <Stat label="1着" value={extra.record.wins} unit="勝" tone="gold" />
            <Stat label="2–3着" value={extra.record.places} />
            <Stat label="獲得賞金" value={extra.record.earnings} unit="万円" />
          </div>
        </div>
      )}
      {extra && (extra.sire || extra.dam) && (
        <div className={css.sec}>
          <span className={css.secTitle}>血統</span>
          <dl className={css.pedigree}>
            <dt>父</dt>
            <dd>{extra.sire ?? '—'}</dd>
            <dt>母</dt>
            <dd>{extra.dam ?? '—'}</dd>
          </dl>
        </div>
      )}
    </div>
  );
}

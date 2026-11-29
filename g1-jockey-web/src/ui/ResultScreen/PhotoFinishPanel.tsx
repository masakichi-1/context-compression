import { photoFrame } from '../../racing/PhotoFinish';
import type { RunnerResult } from '../../racing/RaceResult';
import css from '../screens.module.css';

/** The photo finish panel of the result screen: the 判定写真 taken at the line, and the margin. */
export function PhotoFinishPanel({ runners, photoUrl }: { runners: readonly RunnerResult[]; photoUrl?: string | undefined }) {
  const frame = photoFrame(runners);
  const first = frame.entries[0];
  const second = frame.entries[1];
  return (
    <section className={css.panel} aria-label="写真判定" data-testid="photo-finish">
      <h2 className={css.h2}>写真判定</h2>
      {photoUrl && <img src={photoUrl} alt="判定写真（ゴールの瞬間）" style={{ width: '100%', height: 'auto', borderRadius: 6, display: 'block' }} />}
      {first && second && (
        <p className={css.note}>
          {first.gate}番が{frame.label}差で{second.gate}番に先着（鼻の差 {second.behind.toFixed(2)} m）
        </p>
      )}
    </section>
  );
}

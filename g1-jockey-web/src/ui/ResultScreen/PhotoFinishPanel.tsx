import { useEffect, useRef } from 'react';
import { photoFrame } from '../../racing/PhotoFinish';
import type { RunnerResult } from '../../racing/RaceResult';
import { H, W, drawPhoto } from './photoDraw';
import css from '../screens.module.css';

/** The photo finish panel of the result screen: the picture and the margin. */
export function PhotoFinishPanel({ runners }: { runners: readonly RunnerResult[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const frame = photoFrame(runners);
  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (g) drawPhoto(g, frame);
  });
  const first = frame.entries[0];
  const second = frame.entries[1];
  return (
    <section className={css.panel} aria-label="写真判定" data-testid="photo-finish">
      <h2 className={css.h2}>写真判定</h2>
      <canvas ref={ref} width={W} height={H} style={{ width: '100%', maxWidth: W, height: 'auto', borderRadius: 6 }} aria-label="判定写真" />
      {first && second && (
        <p className={css.note}>
          {first.gate}番が{frame.label}差で{second.gate}番に先着（鼻の差 {second.behind.toFixed(2)} m）
        </p>
      )}
    </section>
  );
}

import { useState } from 'react';
import type { InputMapper, RiderButton } from '../../controller/InputMapper';
import css from './RaceScreen.module.css';

/** The three ways to ride: 抑える (hold the horse back), 馬なり (leave it), 追う (ride it out). */
type Stance = 'restrain' | 'natural' | 'push';

const STANCES: { s: Stance; label: string; hint: string }[] = [
  { s: 'restrain', label: '抑える', hint: '折り合いをつける' },
  { s: 'natural', label: '馬なり', hint: '馬の気持ちに任せる' },
  { s: 'push', label: '追う', hint: '前へ促す' },
];

const BUTTON: Record<Exclude<Stance, 'natural'>, RiderButton> = { restrain: 'restrain', push: 'push' };

/**
 * On-screen riding controls (touch): one of three states stays selected until another is tapped, so a finger does
 * not have to stay down for hundreds of metres. The keyboard works at the same time (hold ↑ or ↓; let go for 馬なり).
 */
export function TouchPad({ mapper }: { mapper: InputMapper }) {
  const [stance, setStance] = useState<Stance>('natural');
  const choose = (next: Stance) => {
    mapper.release('restrain');
    mapper.release('push');
    if (next !== 'natural') mapper.press(BUTTON[next]);
    setStance(next);
  };
  return (
    <div className={css.pad} data-testid="touchpad" role="radiogroup" aria-label="騎乗">
      {STANCES.map(({ s, label, hint }) => (
        <button
          key={s}
          className={css.padBtn}
          role="radio"
          aria-checked={stance === s}
          data-active={stance === s}
          data-testid={`stance-${s}`}
          onPointerDown={(e) => {
            e.preventDefault();
            choose(s);
          }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <strong>{label}</strong>
          <small>{hint}</small>
        </button>
      ))}
    </div>
  );
}

export const KEY_GUIDE = '↑/W 追う ・ ↓/S 抑える ・ 何も押さない 馬なり ・ 1 騎手の後ろ / 2 騎手の目線 ・ P 一時停止';

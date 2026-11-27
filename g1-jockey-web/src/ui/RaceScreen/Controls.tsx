import { useState } from 'react';
import type { InputMapper, RiderButton } from '../../controller/InputMapper';
import css from './RaceScreen.module.css';

const PAD: { b: RiderButton; label: string }[] = [
  { b: 'restrain', label: '抑える' },
  { b: 'push', label: '追う' },
  { b: 'stroke', label: 'リズム' },
  { b: 'showWhip', label: '見せムチ' },
  { b: 'reinIn', label: '← 内' },
  { b: 'reinOut', label: '外 →' },
  { b: 'whipLeft', label: '左ムチ' },
  { b: 'whipRight', label: '右ムチ' },
];

/** On-screen riding controls (touch). Keyboard works at the same time. */
export function TouchPad({ mapper }: { mapper: InputMapper }) {
  const [held, setHeld] = useState<ReadonlySet<RiderButton>>(new Set());
  const set = (b: RiderButton, on: boolean) => {
    if (on) mapper.press(b);
    else mapper.release(b);
    setHeld((s) => {
      const n = new Set(s);
      if (on) n.add(b);
      else n.delete(b);
      return n;
    });
  };
  return (
    <div className={css.pad} data-testid="touchpad">
      {PAD.map(({ b, label }) => (
        <button
          key={b}
          className={css.padBtn}
          data-active={held.has(b)}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture?.(e.pointerId);
            set(b, true);
          }}
          onPointerUp={() => set(b, false)}
          onPointerCancel={() => set(b, false)}
          onContextMenu={(e) => e.preventDefault()}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export const KEY_GUIDE =
  '↓/S 抑える ・ ↑/W 追う ・ Space リズム ・ ←→ 手綱 ・ Q/E ムチ ・ R 見せムチ ・ Shift 前傾 / C 起こす ・ 1〜7 カメラ ・ P 一時停止';

import { useEffect, useRef, useState } from 'react';
import { loadControls } from '../../controller/ControlSettings';
import { TiltSteering, type TiltSide } from '../../controller/TiltInput';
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
export function TouchPad({ mapper, jump = false }: { mapper: InputMapper; jump?: boolean }) {
  const [stance, setStance] = useState<Stance>('natural');
  const choose = (next: Stance) => {
    mapper.release('restrain');
    mapper.release('push');
    if (next !== 'natural') mapper.press(BUTTON[next]);
    setStance(next);
  };

  // Tilting the phone (held sideways): to the right moves the horse right, to the left moves it left; level lets the jockey
  // find the way. The ← → buttons keep working; 追う / 馬なり / 抑える are the buttons only.
  const controls = useRef(loadControls()).current;
  const [tilt, setTilt] = useState(false);
  const [landscape, setLandscape] = useState(() => typeof matchMedia === 'function' && matchMedia('(orientation: landscape)').matches);
  const supported = typeof window !== 'undefined' && 'DeviceMotionEvent' in window && (typeof matchMedia !== 'function' || matchMedia('(pointer: coarse)').matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(orientation: landscape)');
    const on = () => setLandscape(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const steer = useRef(new TiltSteering(controls.tiltAngle, controls.tiltAngle * 0.57)).current;
  useEffect(() => {
    if (!tilt || !landscape) return;
    let last = performance.now();
    let first = true;
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null || a.y == null) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      // in landscape the screen's own axes are swapped against the device's: use the device's, the angle is the same
      if (first) {
        steer.calibrate(a.x, a.y);
        first = false;
      }
      let next = steer.update(a.x, a.y, dt);
      if (controls.tiltInvert) next = next === 'right' ? 'left' : next === 'left' ? 'right' : next;
      chooseIfChanged(next);
    };
    let current: TiltSide = 'center';
    const chooseIfChanged = (next: TiltSide) => {
      if (next === current) return;
      current = next;
      mapper.release('left');
      mapper.release('right');
      if (next !== 'center') mapper.press(next);
    };
    window.addEventListener('devicemotion', onMotion);
    return () => {
      window.removeEventListener('devicemotion', onMotion);
      mapper.release('left');
      mapper.release('right');
    };
  }, [tilt, landscape, steer, controls, mapper]);
  // 'start with the tilt on' (the motion permission of iOS still needs the button: see toggleTilt)
  useEffect(() => {
    const DME = (window as unknown as { DeviceMotionEvent?: { requestPermission?: unknown } }).DeviceMotionEvent;
    if (controls.tiltAuto && supported && DME && typeof DME.requestPermission !== 'function') setTilt(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggleTilt = async () => {
    if (tilt) return setTilt(false);
    const DME = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent;
    try {
      if (DME?.requestPermission && (await DME.requestPermission()) !== 'granted') return;
    } catch {
      return;
    }
    setTilt(true);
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
      <div className={css.steerRow}>
        {(['left', 'right'] as const).map((side) => (
          <button
            key={side}
            className={`${css.padBtn} ${css.steerBtn}`}
            data-testid={`steer-${side}`}
            onPointerDown={(e) => {
              e.preventDefault();
              mapper.press(side);
            }}
            onPointerUp={() => mapper.release(side)}
            onPointerCancel={() => mapper.release(side)}
            onPointerLeave={() => mapper.release(side)}
            onContextMenu={(e) => e.preventDefault()}
          >
            <strong>{side === 'left' ? '← 左' : '右 →'}</strong>
          </button>
        ))}
      </div>
      <button
        className={`${css.padBtn} ${css.whipBtn}`}
        data-testid="whip"
        data-nofx=""
        onPointerDown={(e) => {
          e.preventDefault();
          mapper.press('whip');
        }}
        onPointerUp={() => mapper.release('whip')}
        onPointerCancel={() => mapper.release('whip')}
        onPointerLeave={() => mapper.release('whip')}
        onContextMenu={(e) => e.preventDefault()}
      >
        <strong>ムチ</strong>
        <small>1回タップで1発</small>
      </button>
      {jump && (
        <button
          className={`${css.padBtn} ${css.whipBtn}`}
          data-testid="jump"
          data-nofx=""
          onPointerDown={(e) => {
            e.preventDefault();
            mapper.press('jump');
          }}
          onPointerUp={() => mapper.release('jump')}
          onPointerCancel={() => mapper.release('jump')}
          onContextMenu={(e) => e.preventDefault()}
        >
          <strong>跳ぶ</strong>
          <small>障害の手前でタップ</small>
        </button>
      )}
      {supported && landscape && (
        <button className={css.tiltBtn} aria-pressed={tilt} data-testid="tilt-toggle" onClick={toggleTilt}>
          {tilt ? '傾き操作 オン（右へ傾ける＝右へ／左へ＝左へ）' : '傾き操作 オフ'}
        </button>
      )}
    </div>
  );
}

export const KEY_GUIDE = '↑/W 追う ・ ↓/S 抑える ・ 何も押さない 馬なり ・ Space ムチ ・ F 障害を跳ぶ ・ ←/A 左 ・ →/D 右 ・ 1 騎手の後ろ / 2 騎手の目線 ・ 画面をスワイプ（ドラッグ）で左右・後ろを見る ・ P 一時停止';

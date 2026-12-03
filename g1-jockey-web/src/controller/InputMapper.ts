import type { RiderInput } from '../core/Types';

/** Logical buttons, independent of device (keyboard, touch, gamepad). */
export type RiderButton = 'restrain' | 'push' | 'stroke' | 'whip' | 'whipLeft' | 'whipRight' | 'showWhip' | 'reinIn' | 'reinOut' | 'left' | 'right' | 'crouch' | 'sitUp' | 'jump';

export const DEFAULT_KEYMAP: Record<string, RiderButton> = {
  ArrowDown: 'restrain',
  KeyS: 'restrain',
  ArrowUp: 'push',
  KeyW: 'push',
  Space: 'stroke',
  KeyQ: 'whipLeft',
  KeyE: 'whipRight',
  KeyR: 'showWhip',
  ArrowLeft: 'reinIn',
  KeyA: 'reinIn',
  ArrowRight: 'reinOut',
  KeyD: 'reinOut',
  ShiftLeft: 'crouch',
  KeyC: 'sitUp',
};

/**
 * The riding keys of the game: 抑える (↓ S), 追う (↑ W); nothing held is 馬なり; Space is the ムチ (one strike a press, the sides alternate); ← → (A D) move the horse to the left or right of the screen while held (the jockey finds the way when none is held). The jockey times the strokes.
 */
export const RIDING_KEYMAP: Record<string, RiderButton> = {
  ArrowDown: 'restrain',
  KeyS: 'restrain',
  ArrowUp: 'push',
  KeyW: 'push',
  Space: 'whip',
  KeyF: 'jump',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
};

/**
 * Maps held / pressed buttons to RiderInput each sim tick.
 * - Holding 抑え/追い ramps tension smoothly (rampRate per second), so a held
 *   key is a steady pull rather than a yank. Tapping repeatedly is jerky.
 * - Strokes and whips are edge-triggered: one press = one action.
 * The mapper is device-agnostic: UI code calls press()/release().
 */
export class InputMapper {
  private held = new Set<RiderButton>();
  private pressedEdges = new Set<RiderButton>();
  private restrain = 0;
  private push = 0;
  /** Which side of the screen the rail is on (left-handed courses: left), to turn ← → into inwards / outwards. */
  railOnLeft = true;
  /** The side of the next ムチ (the single whip button alternates). */
  private nextWhip: 'left' | 'right' = 'right';
  /** Steady restraint level reached when 抑え is held. */
  restrainHoldLevel = 0.55;

  constructor(
    private readonly keymap: Record<string, RiderButton> = DEFAULT_KEYMAP,
    private readonly rampRate = 1.5,
  ) {}

  press(b: RiderButton): void {
    if (!this.held.has(b)) this.pressedEdges.add(b);
    this.held.add(b);
  }

  release(b: RiderButton): void {
    this.held.delete(b);
  }

  /** Keyboard helper; returns true if the code is mapped (caller may preventDefault). */
  keyDown(code: string): boolean {
    const b = this.keymap[code];
    if (!b) return false;
    this.press(b);
    return true;
  }

  keyUp(code: string): boolean {
    const b = this.keymap[code];
    if (!b) return false;
    this.release(b);
    return true;
  }

  releaseAll(): void {
    this.held.clear();
  }

  private takeWhipSide(): 'left' | 'right' {
    const s = this.nextWhip;
    this.nextWhip = s === 'right' ? 'left' : 'right';
    return s;
  }

  /** Produce the input for one tick and consume edge-triggered presses. */
  sample(dt: number): RiderInput {
    const h = (b: RiderButton) => this.held.has(b);
    const edge = (b: RiderButton) => this.pressedEdges.has(b);
    const step = this.rampRate * dt;
    this.restrain = approach(this.restrain, h('restrain') ? this.restrainHoldLevel : 0, step);
    this.push = approach(this.push, h('push') ? 1 : 0, step * 2);
    const input: RiderInput = {
      restrain: this.restrain,
      push: this.push,
      pushStroke: edge('stroke'),
      whip: edge('whipLeft') ? 'left' : edge('whipRight') ? 'right' : edge('whip') ? this.takeWhipSide() : null,
      showWhip: edge('showWhip'),
      jump: edge('jump'),
      // ← → are the screen's sides: towards the rail is −, towards the outside +
      rein: (h('reinOut') ? 1 : 0) - (h('reinIn') ? 1 : 0) + ((h('right') ? 1 : 0) - (h('left') ? 1 : 0)) * (this.railOnLeft ? 1 : -1),
      // Explicit posture keys win; otherwise pushing implies a forward crouch (追う時は前傾).
      posture: h('crouch') ? 1 : h('sitUp') ? -1 : this.push > 0.5 ? 1 : 0,
    };
    this.pressedEdges.clear();
    return input;
  }
}

function approach(v: number, target: number, step: number): number {
  return v < target ? Math.min(target, v + step) : Math.max(target, v - step);
}

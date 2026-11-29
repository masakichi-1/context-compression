/** Which way the phone is tilted: to the left, level, or to the right. */
export type TiltSide = 'left' | 'center' | 'right';

/**
 * Moving sideways by tilting a phone held sideways (Phase 10-E): turn it like a steering wheel to the right
 * (clockwise) to move the horse to the right, to the left (anticlockwise) to move it left; near level asks for
 * nothing (the jockey finds the way). Works from the accelerometer's gravity reading in the device's
 * own x / y axes: the angle between that vector now and at the rest position is how far the phone has been turned,
 * whatever the sign convention of the platform (a flipped sign flips both vectors, not the angle between them).
 *
 *  - the rest position is learnt: while the phone is near rest it drifts slowly to where the hand holds it, and it is
 *    set at once with `calibrate`;
 *  - the answer changes only past a threshold (with hysteresis), and the reading is smoothed, so a shaking hand or a
 *    bumpy vehicle does not flip it.
 */
export class TiltSteering {
  private base: [number, number] | null = null;
  private smooth = 0;
  private side: TiltSide = 'center';
  /** Degrees from rest to switch to the left / right, and back to centre (smaller). */
  constructor(
    private readonly on = 14,
    private readonly off = 8,
    private readonly drift = 0.25,
  ) {}

  /** Make the present position the rest position. */
  calibrate(x: number, y: number): void {
    this.base = norm(x, y);
    this.smooth = 0;
    this.side = 'center';
  }

  /** The turn from rest (degrees, clockwise positive) after the latest reading, smoothed. */
  get angle(): number {
    return this.smooth;
  }

  /** Feed a gravity reading (m/s², device x and y) `dt` seconds after the last; returns the side it asks for. */
  update(x: number, y: number, dt: number): TiltSide {
    if (Math.hypot(x, y) < 2) return this.side; // lying flat: no direction to read
    if (!this.base) this.calibrate(x, y);
    const b = this.base!;
    const c = norm(x, y);
    // the vector turns anticlockwise when the phone turns clockwise
    const deg = (Math.atan2(b[0] * c[1] - b[1] * c[0], b[0] * c[0] + b[1] * c[1]) * 180) / Math.PI;
    const k = Math.min(1, dt * 8);
    this.smooth += (deg - this.smooth) * k;
    const a = this.smooth;
    if (this.side === 'center') {
      if (a > this.on) this.side = 'right';
      else if (a < -this.on) this.side = 'left';
    } else if (this.side === 'right' && a < this.off) this.side = 'center';
    else if (this.side === 'left' && a > -this.off) this.side = 'center';
    // near rest the rest position follows the hand slowly
    if (Math.abs(a) < this.off) {
      const m = Math.min(1, dt * this.drift);
      this.base = norm(b[0] * (1 - m) + c[0] * m, b[1] * (1 - m) + c[1] * m);
    }
    return this.side;
  }
}

function norm(x: number, y: number): [number, number] {
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
}

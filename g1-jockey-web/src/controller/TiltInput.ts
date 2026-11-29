/** The three ways to ride: 抑える (hold the horse back), 馬なり (leave it), 追う (ride it out). */
export type Stance = 'restrain' | 'natural' | 'push';

/**
 * Riding by tilting a phone held sideways (Phase 10-E): turn it like a steering wheel to the right (clockwise) to
 * 追う, to the left to 抑える; near level is 馬なり. Works from the accelerometer's gravity reading in the device's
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
  private stance: Stance = 'natural';
  /** Degrees from rest to switch to 追う / 抑える, and back to 馬なり (smaller). */
  constructor(
    private readonly on = 14,
    private readonly off = 8,
    private readonly drift = 0.25,
  ) {}

  /** Make the present position the rest position. */
  calibrate(x: number, y: number): void {
    this.base = norm(x, y);
    this.smooth = 0;
    this.stance = 'natural';
  }

  /** The turn from rest (degrees, clockwise positive) after the latest reading, smoothed. */
  get angle(): number {
    return this.smooth;
  }

  /** Feed a gravity reading (m/s², device x and y) `dt` seconds after the last; returns the stance it asks for. */
  update(x: number, y: number, dt: number): Stance {
    if (Math.hypot(x, y) < 2) return this.stance; // lying flat: no direction to read
    if (!this.base) this.calibrate(x, y);
    const b = this.base!;
    const c = norm(x, y);
    // the vector turns anticlockwise when the phone turns clockwise
    const deg = (Math.atan2(b[0] * c[1] - b[1] * c[0], b[0] * c[0] + b[1] * c[1]) * 180) / Math.PI;
    const k = Math.min(1, dt * 8);
    this.smooth += (deg - this.smooth) * k;
    const a = this.smooth;
    if (this.stance === 'natural') {
      if (a > this.on) this.stance = 'push';
      else if (a < -this.on) this.stance = 'restrain';
    } else if (this.stance === 'push' && a < this.off) this.stance = 'natural';
    else if (this.stance === 'restrain' && a > -this.off) this.stance = 'natural';
    // near rest the rest position follows the hand slowly
    if (Math.abs(a) < this.off) {
      const m = Math.min(1, dt * this.drift);
      this.base = norm(b[0] * (1 - m) + c[0] * m, b[1] * (1 - m) + c[1] * m);
    }
    return this.stance;
  }
}

function norm(x: number, y: number): [number, number] {
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
}

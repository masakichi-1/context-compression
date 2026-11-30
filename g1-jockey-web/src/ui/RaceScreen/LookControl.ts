/**
 * 見回し: swipe (or drag with the mouse) across the race picture to look left, right and behind; let go and the view
 * eases back to the front. The finger moving right looks right; a full width of the screen turns the head 180°
 * (so one swipe is enough to see what is behind). Up and down tilt the view a little. Pure, so it can be tested.
 */
export const DRAG_DEAD_ZONE = 8; // pixels before a touch counts as a swipe (a tap does not turn the head)
export const MAX_YAW = Math.PI; // all the way round: straight behind
export const MAX_PITCH = 0.45;
export const RECENTER_TAU = 0.28; // seconds for the view to come back

export class LookControl {
  yaw = 0;
  pitch = 0;
  private active = false;
  private moved = false;
  private x0 = 0;
  private y0 = 0;
  private yaw0 = 0;
  private pitch0 = 0;

  get dragging(): boolean {
    return this.active && this.moved;
  }

  down(x: number, y: number): void {
    this.active = true;
    this.moved = false;
    this.x0 = x;
    this.y0 = y;
    this.yaw0 = this.yaw;
    this.pitch0 = this.pitch;
  }

  /** Pointer moved to (x, y) on a picture `width` × `height` pixels. */
  move(x: number, y: number, width: number, height: number): void {
    if (!this.active) return;
    const dx = x - this.x0;
    const dy = y - this.y0;
    if (!this.moved && Math.hypot(dx, dy) < DRAG_DEAD_ZONE) return;
    this.moved = true;
    // a three.js camera turns to the left for a positive yaw: the finger going right turns it right
    this.yaw = clamp(this.yaw0 - (dx / Math.max(1, width)) * Math.PI, -MAX_YAW, MAX_YAW);
    this.pitch = clamp(this.pitch0 - (dy / Math.max(1, height)) * 0.9, -MAX_PITCH, MAX_PITCH);
  }

  up(): void {
    this.active = false;
    this.moved = false;
  }

  /** Per frame: while no finger is down the view comes back to the front. */
  update(dt: number): { yaw: number; pitch: number } {
    if (!this.active) {
      const k = 1 - Math.exp(-dt / RECENTER_TAU);
      this.yaw += (0 - this.yaw) * k;
      this.pitch += (0 - this.pitch) * k;
      if (Math.abs(this.yaw) < 1e-3) this.yaw = 0;
      if (Math.abs(this.pitch) < 1e-3) this.pitch = 0;
    }
    return { yaw: this.yaw, pitch: this.pitch };
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

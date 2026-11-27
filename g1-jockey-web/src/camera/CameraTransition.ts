import type { CameraPose, Vec3 } from './CameraModes';

/**
 * Blends camera poses so a mode switch never jumps (spec §9-4).
 * Also provides critically damped smoothing for following a moving target.
 */
export function smoothstep(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

const lerpV = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

export function blendPose(a: CameraPose, b: CameraPose, t: number): CameraPose {
  const k = smoothstep(t);
  return { position: lerpV(a.position, b.position, k), target: lerpV(a.target, b.target, k), fov: a.fov + (b.fov - a.fov) * k };
}

export class CameraTransition {
  private from: CameraPose | null = null;
  private elapsed = 0;

  constructor(readonly duration = 0.8) {}

  /** Start blending from the pose currently on screen. */
  begin(current: CameraPose): void {
    this.from = current;
    this.elapsed = 0;
  }

  get active(): boolean {
    return this.from !== null;
  }

  /** Returns the pose to show this frame given the new mode's desired pose. */
  update(desired: CameraPose, dt: number): CameraPose {
    if (!this.from) return desired;
    this.elapsed += dt;
    const t = this.elapsed / this.duration;
    if (t >= 1) {
      this.from = null;
      return desired;
    }
    return blendPose(this.from, desired, t);
  }
}

/** Exponential smoothing of a pose towards a target (frame-rate independent). */
export function followPose(current: CameraPose, desired: CameraPose, dt: number, tau: number): CameraPose {
  if (tau <= 0) return desired;
  const k = 1 - Math.exp(-dt / tau);
  return { position: lerpV(current.position, desired.position, k), target: lerpV(current.target, desired.target, k), fov: current.fov + (desired.fov - current.fov) * k };
}

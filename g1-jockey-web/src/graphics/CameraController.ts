import { PerspectiveCamera, Vector3 } from 'three';

const WORLD_UP = new Vector3(0, 1, 0);
import { poseFor, type CameraContext, type CameraModeId, type CameraPose } from '../camera/CameraModes';
import { CameraTransition, followPose } from '../camera/CameraTransition';

/** Follow smoothing time constant per mode (s); 0 = rigid. */
const FOLLOW_TAU: Record<CameraModeId, number> = {
  // rigid: these follow the jockey's head, already smoothed relative to the horse (world-space
  // smoothing would trail the camera behind a galloping horse by speed × tau)
  rider: 0,
  jockeyPov: 0,
  chase: 0.12,
  side: 0.15,
  overhead: 0.25,
  broadcast: 0.35,
  finish: 0,
  replay: 0.2,
};

/**
 * Drives a PerspectiveCamera from a camera mode (spec §9-4): follows the
 * mode's desired pose with smoothing and blends over 0.8 s when the mode
 * changes, so the view never jumps.
 */
export class CameraController {
  readonly camera: PerspectiveCamera;
  private _mode: CameraModeId;
  private smooth: CameraPose | null = null;
  private shown: CameraPose | null = null;
  private readonly transition = new CameraTransition(0.8);
  private modeTime = 0;
  /** 見回し: the head turned away from the front (yaw: to the left when positive; pitch: up), in radians. */
  private lookYaw = 0;
  private lookPitch = 0;

  constructor(aspect: number, mode: CameraModeId = 'rider') {
    this.camera = new PerspectiveCamera(55, aspect, 0.1, 3000);
    this._mode = mode;
  }

  get mode(): CameraModeId {
    return this._mode;
  }

  get currentPose(): CameraPose | null {
    return this.shown;
  }

  setMode(mode: CameraModeId): void {
    if (mode === this._mode) return;
    if (this.shown) this.transition.begin(this.shown);
    this._mode = mode;
    this.modeTime = 0;
    this.smooth = null;
  }

  setLook(yaw: number, pitch: number): void {
    this.lookYaw = yaw;
    this.lookPitch = pitch;
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  update(ctx: Omit<CameraContext, 'time'>, dt: number): CameraPose {
    this.modeTime += dt;
    const desired = poseFor(this._mode, { ...ctx, time: this.modeTime });
    this.smooth = this.smooth ? followPose(this.smooth, desired, dt, FOLLOW_TAU[this._mode]) : desired;
    const pose = this.transition.update(this.smooth, dt);
    this.shown = pose;
    const c = this.camera;
    c.position.set(pose.position.x, pose.position.y, pose.position.z);
    c.lookAt(pose.target.x, pose.target.y, pose.target.z);
    if (this.lookYaw !== 0 || this.lookPitch !== 0) {
      // turn the head about the world's vertical (the horizon stays level), then tilt it
      c.rotateOnWorldAxis(WORLD_UP, this.lookYaw);
      c.rotateX(this.lookPitch);
    }
    if (Math.abs(c.fov - pose.fov) > 1e-3) {
      c.fov = pose.fov;
      c.updateProjectionMatrix();
    }
    return pose;
  }
}

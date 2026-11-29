/**
 * Camera modes (spec §9-4). Pure functions from the tracked horse(s) to a
 * desired camera pose; CameraController smooths them and CameraTransition
 * blends between modes so the view never jumps.
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CameraPose {
  position: Vec3;
  target: Vec3;
  /** Vertical field of view (deg). */
  fov: number;
}

export interface TrackedHorse {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
}

export interface CameraContext {
  /** The horse the camera follows (player's or leader). */
  focus: TrackedHorse;
  /** Leader of the race (for broadcast framing). */
  leader: TrackedHorse;
  /** Centre of the leading group (for broadcast framing). */
  groupCentre: Vec3;
  /** Finish-line pose at the rail and its outward direction. */
  finish: { x: number; y: number; z: number; outward: Vec3; along: Vec3 };
  /** Course centre (infield) and horizontal extent, for the overhead view. */
  courseCentre: Vec3;
  /** Track outward unit vector at the focus horse (away from the rail). */
  outwardAtFocus: Vec3;
  /** Seconds since mode activation (replay cycling). */
  time: number;
  /** Bob of the focus horse's back (m), for the POV. */
  bob: number;
  /** The focus jockey's head (Phase 8-3), when a jockey model is shown: eye point and the horse's forward/up. */
  rider?: { eye: Vec3; head: Vec3; forward: Vec3; up: Vec3 };
  /** Where the TV camera is while the field passes the grandstand (a gantry under its roof), if it would block the usual position. */
  broadcastPoint?: Vec3;
}

export type CameraModeId = 'rider' | 'jockeyPov' | 'chase' | 'side' | 'overhead' | 'broadcast' | 'finish' | 'replay';

export const CAMERA_MODE_LABEL: Record<CameraModeId, string> = {
  rider: '騎手追従',
  jockeyPov: '騎手視点',
  chase: '背後',
  side: '横追跡',
  overhead: '上空',
  broadcast: '中継',
  finish: 'ゴール前',
  replay: 'リプレイ',
};

/** Key 1 = the standard view: third person behind the jockey. */
export const CAMERA_MODES: readonly CameraModeId[] = ['rider', 'jockeyPov', 'chase', 'side', 'overhead', 'broadcast', 'finish', 'replay'];

/** While the player rides: the jockey's own eyes and the view from behind the jockey. The other views are for the replay. */
export const RIDING_CAMERAS: readonly CameraModeId[] = ['rider', 'jockeyPov'];

export function forwardOf(heading: number): Vec3 {
  // world yaw = heading, forward = +X rotated about +Y
  return { x: Math.cos(heading), y: 0, z: -Math.sin(heading) };
}

const add = (a: Vec3, b: Vec3, k = 1): Vec3 => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });

export function chasePose(c: CameraContext): CameraPose {
  const f = forwardOf(c.focus.heading);
  const pos = add(add(c.focus, f, -9), { x: 0, y: 3.2, z: 0 });
  return { position: pos, target: add(add(c.focus, f, 6), { x: 0, y: 1.4, z: 0 }), fov: 55 };
}

/**
 * 騎手追従 (standard view): behind and above the jockey, looking past the
 * jockey's back over the horse's head, neck and ears down the track.
 */
export function riderPose(c: CameraContext): CameraPose {
  const f = forwardOf(c.focus.heading);
  const head = c.rider?.head ?? { x: c.focus.x - f.x * 0.1, y: c.focus.y + 2.3, z: c.focus.z - f.z * 0.1 };
  // high enough to see over the crouched jockey's helmet to the horse's ears
  // slightly to the outside of the track so the horse's neck shows beside the jockey
  const pos = add(add(add(head, f, -2.6), c.outwardAtFocus, 0.45), { x: 0, y: 1.45, z: 0 });
  const target = add(add(head, f, 7), { x: 0, y: -1.1, z: 0 });
  return { position: pos, target, fov: 60 };
}

export function sidePose(c: CameraContext): CameraPose {
  const pos = add(add(c.focus, c.outwardAtFocus, 16), { x: 0, y: 2.5, z: 0 });
  return { position: pos, target: add(c.focus, { x: 0, y: 1.3, z: 0 }), fov: 40 };
}

export function overheadPose(c: CameraContext): CameraPose {
  const f = forwardOf(c.focus.heading);
  return { position: add(add(c.focus, f, -12), { x: 0, y: 60, z: 0 }), target: add(c.focus, f, 8), fov: 50 };
}

export function broadcastPose(c: CameraContext): CameraPose {
  // A long-lens camera far outside the track, panning with the leading group.
  const out = c.outwardAtFocus;
  const pos = c.broadcastPoint ?? add(add(c.groupCentre, out, 120), { x: 0, y: 18, z: 0 });
  const dist = Math.hypot(pos.x - c.groupCentre.x, pos.z - c.groupCentre.z);
  // Frame roughly 36 m of track across the view (a long-lens TV shot of the leading group).
  const fov = Math.max(10, Math.min(35, (2 * Math.atan(18 / dist) * 180) / Math.PI));
  return { position: pos, target: add(c.groupCentre, { x: 0, y: 1.2, z: 0 }), fov };
}

export function finishPose(c: CameraContext): CameraPose {
  // Fixed head-on/side camera past the finish, outside the rail, looking back up the straight.
  const pos = add(add(add(c.finish, c.finish.outward, 12), c.finish.along, 25), { x: 0, y: 3, z: 0 });
  const target = add(add(c.finish, c.finish.along, -60), { x: 0, y: 1.2, z: 0 });
  return { position: pos, target, fov: 35 };
}

export function replayPose(c: CameraContext): CameraPose {
  // Cinematic: cycle through framings every 4 s.
  const cycle: ((c: CameraContext) => CameraPose)[] = [sidePose, chasePose, broadcastPose, overheadPose];
  return cycle[Math.floor(c.time / 4) % cycle.length]!(c);
}

export { jockeyPovPose } from './JockeyPOV';

import { jockeyPovPose } from './JockeyPOV';

export function poseFor(mode: CameraModeId, c: CameraContext): CameraPose {
  switch (mode) {
    case 'rider':
      return riderPose(c);
    case 'jockeyPov':
      return jockeyPovPose(c);
    case 'chase':
      return chasePose(c);
    case 'side':
      return sidePose(c);
    case 'overhead':
      return overheadPose(c);
    case 'broadcast':
      return broadcastPose(c);
    case 'finish':
      return finishPose(c);
    case 'replay':
      return replayPose(c);
  }
}

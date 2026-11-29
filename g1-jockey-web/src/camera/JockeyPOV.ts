import { forwardOf, type CameraContext, type CameraPose } from './CameraModes';

/** Lowest height of the 騎手視点 camera above the horse's ground point (m): clears the ears and the neck of the horse. */
export const MIN_EYE_ABOVE_GROUND = 2.65;

/** 騎手視点: from the jockey's eyes, looking down the track over the horse's head. */
export function jockeyPovPose(c: CameraContext): CameraPose {
  const f = forwardOf(c.focus.heading);
  if (c.rider) {
    // the jockey model's own eyes: the view moves with the rider's head
    const e = c.rider.eye;
    // In the deepest crouch the helmet drops below the horse's ears and the neck fills the view: the camera stays at
    // least this high above the ground (and a little forward), so the track ahead is seen over the neck.
    const y = Math.max(e.y, c.focus.y + MIN_EYE_ABOVE_GROUND);
    const lift = y - e.y;
    const pos = { x: e.x + f.x * (0.1 + 0.35 * Math.min(1, lift / 0.5)), y, z: e.z + f.z * (0.1 + 0.35 * Math.min(1, lift / 0.5)) };
    return { position: pos, target: { x: pos.x + f.x * 30, y: pos.y - 1.5, z: pos.z + f.z * 30 }, fov: 72 };
  }
  const eye = { x: c.focus.x + f.x * 0.2, y: c.focus.y + 2.45 + c.bob * 0.6, z: c.focus.z + f.z * 0.2 };
  return { position: eye, target: { x: eye.x + f.x * 30, y: eye.y - 1.5, z: eye.z + f.z * 30 }, fov: 70 };
}

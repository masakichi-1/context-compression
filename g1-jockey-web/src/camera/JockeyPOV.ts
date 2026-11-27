import { forwardOf, type CameraContext, type CameraPose } from './CameraModes';

/** 騎手視点: from the jockey's eyes, looking down the track over the horse's head. */
export function jockeyPovPose(c: CameraContext): CameraPose {
  const f = forwardOf(c.focus.heading);
  if (c.rider) {
    // the jockey model's own eyes: the view moves with the rider's head
    const e = c.rider.eye;
    return { position: e, target: { x: e.x + f.x * 30, y: e.y - 1.0, z: e.z + f.z * 30 }, fov: 72 };
  }
  const eye = { x: c.focus.x + f.x * 0.2, y: c.focus.y + 2.45 + c.bob * 0.6, z: c.focus.z + f.z * 0.2 };
  return { position: eye, target: { x: eye.x + f.x * 30, y: eye.y - 1.5, z: eye.z + f.z * 30 }, fov: 70 };
}

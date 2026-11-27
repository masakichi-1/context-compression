import { Color, DirectionalLight, Fog, HemisphereLight, type Scene } from 'three';
import type { GraphicsConfig } from '../config/GraphicsConfig';

/** Sky, fog, ambient and a sun whose shadow frustum follows the focus horse. */
export class LightingManager {
  readonly sun: DirectionalLight;
  readonly hemi: HemisphereLight;

  constructor(scene: Scene, cfg: GraphicsConfig) {
    scene.background = new Color(0xbcd8ee);
    scene.fog = new Fog(0xbcd8ee, 250, 1400);
    this.hemi = new HemisphereLight(0xe8f2ff, 0x5f7a45, 1.4);
    scene.add(this.hemi);
    this.sun = new DirectionalLight(0xfff4e0, 2.2);
    this.sun.position.set(80, 140, 60);
    this.sun.castShadow = cfg.shadows;
    if (cfg.shadows) {
      const cam = this.sun.shadow.camera;
      cam.left = cam.bottom = -40;
      cam.right = cam.top = 40;
      cam.near = 10;
      cam.far = 400;
      this.sun.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
      this.sun.shadow.bias = -0.0005;
    }
    scene.add(this.sun);
    scene.add(this.sun.target);
  }

  /** Keep the shadow frustum around the action. */
  follow(x: number, y: number, z: number): void {
    this.sun.position.set(x + 80, y + 140, z + 60);
    this.sun.target.position.set(x, y, z);
  }
}

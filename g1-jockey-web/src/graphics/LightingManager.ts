import { Color, DirectionalLight, Fog, HemisphereLight, LinearSRGBColorSpace, type Scene, type Texture } from 'three';
import type { GraphicsConfig } from '../config/GraphicsConfig';
import type { Weather } from '../core/Types';
import { SKY_HORIZON, SKY_SUN, type EnvTextures } from './environment/EnvAssets';

/**
 * Sky, fog, ambient and a sun whose shadow frustum follows the focus horse.
 * With the environment textures (Phase 8-4): the photographed sky as the
 * background, image-based lighting from its HDR (set by the renderer as a
 * PMREM), the sun placed where the sun is in that sky, and fog in the colour
 * of its horizon haze. Without them: a plain sky colour and hemisphere light.
 */
export class LightingManager {
  readonly sun: DirectionalLight;
  readonly hemi: HemisphereLight;
  private readonly sunOffset;

  constructor(
    private readonly scene: Scene,
    cfg: GraphicsConfig,
    env: EnvTextures | null = null,
  ) {
    const haze = new Color().setRGB(SKY_HORIZON[0], SKY_HORIZON[1], SKY_HORIZON[2], LinearSRGBColorSpace);
    if (env) {
      scene.background = env.sky;
      scene.fog = new Fog(haze, 350, 2600);
    } else {
      scene.background = new Color(0xbcd8ee);
      scene.fog = new Fog(0xbcd8ee, 250, 1400);
    }
    const fog = scene.fog as Fog;
    this.fogBase = fog.color.clone();
    this.fogNear = fog.near;
    this.fogFar = fog.far;
    // with image-based lighting the hemisphere only fills in; without it, it is the sky light
    this.hemi = new HemisphereLight(0xe8f2ff, 0x5f7a45, env && cfg.envLighting ? 0.35 : 1.3);
    scene.add(this.hemi);
    this.sun = new DirectionalLight(0xfff1dc, env ? 3.2 : 2.2);
    const d = 160;
    this.sunOffset = { x: SKY_SUN.x * d, y: SKY_SUN.y * d, z: SKY_SUN.z * d };
    this.sun.position.set(this.sunOffset.x, this.sunOffset.y, this.sunOffset.z);
    this.sun.castShadow = cfg.shadows;
    if (cfg.shadows) {
      const cam = this.sun.shadow.camera;
      cam.left = cam.bottom = -36;
      cam.right = cam.top = 36;
      cam.near = 20;
      cam.far = 360;
      this.sun.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.03;
      this.sun.shadow.radius = 3;
    }
    scene.add(this.sun);
    scene.add(this.sun.target);
    this.sunBase = this.sun.intensity;
    this.hemiBase = this.hemi.intensity;
  }

  private readonly fogBase: Color;
  private readonly fogNear: number;
  private readonly fogFar: number;
  private readonly sunBase: number;
  private readonly hemiBase: number;

  private weatherLight = 1;

  /** Image-based lighting (a PMREM made by the renderer from the HDR sky). */
  setEnvironment(tex: Texture | null): void {
    this.scene.environment = tex;
    this.scene.environmentIntensity = 0.9 * this.weatherLight;
  }

  /**
   * Weather (Phase 9-6): under cloud the sun is hidden (weak, so its shadows fade), the sky
   * and the image-based light dim, and the haze closes in; in rain more so, and greyer.
   */
  setWeather(w: Weather): void {
    const sun = w === 'sunny' ? 1 : w === 'cloudy' ? 0.35 : 0.18;
    this.sun.intensity = this.sunBase * sun;
    this.hemi.intensity = this.hemiBase * (w === 'sunny' ? 1 : 1.8);
    this.weatherLight = w === 'sunny' ? 1 : w === 'cloudy' ? 0.7 : 0.5;
    this.scene.environmentIntensity = 0.9 * this.weatherLight;
    this.scene.backgroundIntensity = w === 'sunny' ? 1 : w === 'cloudy' ? 0.72 : 0.5;
    const fog = this.scene.fog as Fog | null;
    if (fog) {
      const grey = new Color().setRGB(0.55, 0.58, 0.61, LinearSRGBColorSpace);
      fog.color.copy(this.fogBase).lerp(grey, w === 'sunny' ? 0 : w === 'cloudy' ? 0.5 : 0.85);
      fog.near = w === 'sunny' ? this.fogNear : w === 'cloudy' ? 220 : 80;
      fog.far = w === 'sunny' ? this.fogFar : w === 'cloudy' ? 1900 : 850;
    }
  }

  /** Keep the shadow frustum around the action. */
  follow(x: number, y: number, z: number): void {
    this.sun.position.set(x + this.sunOffset.x, y + this.sunOffset.y, z + this.sunOffset.z);
    this.sun.target.position.set(x, y, z);
  }
}

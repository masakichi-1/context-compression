import type { Group } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Loads and caches GLTF/GLB models (spec §1-1, §9-5 model sharing).
 * No production models ship yet: renderers fall back to the procedural rigs
 * in HorseRenderer / JockeyRenderer when `load` resolves to null.
 */
export class AssetManager {
  private readonly cache = new Map<string, Promise<Group | null>>();
  private readonly loader = new GLTFLoader();
  readonly missing = new Set<string>();

  constructor(private readonly baseUrl = 'assets/') {}

  /** Resolves to the model's scene (shared — clone before adding), or null if it is not available. */
  load(path: string): Promise<Group | null> {
    let p = this.cache.get(path);
    if (!p) {
      p = this.loader
        .loadAsync(this.baseUrl + path)
        .then((gltf) => {
          // keep the animation clips with the scene (models with gait clips)
          gltf.scene.userData.clips = gltf.animations;
          return gltf.scene as Group;
        })
        .catch((err: unknown) => {
          // Not an error we hide: it is recorded and reported, and callers use the fallback.
          this.missing.add(path);
          console.warn(`AssetManager: "${path}" unavailable, using procedural fallback`, err);
          return null;
        });
      this.cache.set(path, p);
    }
    return p;
  }
}

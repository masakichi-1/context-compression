import { EquirectangularReflectionMapping, LinearSRGBColorSpace, RepeatWrapping, SRGBColorSpace, TextureLoader, type DataTexture, type Texture } from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

/**
 * Textures of the environment and materials (Phase 8-4), all CC0 from Poly Haven
 * (public/assets/SOURCES.json, docs/ASSETS.md). Loaded in the browser; scenes built
 * without them (tests, a failed download) fall back to plain colours.
 */
export interface EnvTextures {
  turf: Texture;
  turfNormal: Texture;
  ground: Texture;
  dirt: Texture;
  dirtNormal: Texture;
  leather: Texture;
  leatherNormal: Texture;
  satinNormal: Texture;
  /** Sky background (LDR equirectangular). */
  sky: Texture;
  /** HDR sky for image-based lighting (turned into a PMREM by the renderer). */
  hdr: DataTexture;
}

/** Sun direction of the HDR sky (measured from its brightest pixel), world space, unit. */
export const SKY_SUN = { x: 0.553, y: 0.743, z: 0.377 } as const;
/** Haze colour at the horizon of the sky (linear RGB), for the fog. */
export const SKY_HORIZON = [0.453, 0.486, 0.593] as const;

export async function loadEnvTextures(base: string): Promise<EnvTextures | null> {
  const tl = new TextureLoader();
  const tex = async (file: string, color: boolean) => {
    const t = await tl.loadAsync(`${base}textures/${file}`);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.colorSpace = color ? SRGBColorSpace : LinearSRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  try {
    const [turf, turfNormal, ground, dirt, dirtNormal, leather, leatherNormal, satinNormal, sky, hdr] = await Promise.all([
      tex('turf_detail.jpg', true),
      tex('turf_normal.jpg', false),
      tex('ground_grass.jpg', true),
      tex('dirt.jpg', true),
      tex('dirt_normal.jpg', false),
      tex('leather.jpg', true),
      tex('leather_normal.jpg', false),
      tex('satin_normal.jpg', false),
      tl.loadAsync(`${base}env/sky_4k.jpg`),
      new HDRLoader().loadAsync(`${base}env/sky_1k.hdr`),
    ]);
    sky.mapping = EquirectangularReflectionMapping;
    sky.colorSpace = SRGBColorSpace;
    hdr.mapping = EquirectangularReflectionMapping;
    return { turf, turfNormal, ground, dirt, dirtNormal, leather, leatherNormal, satinNormal, sky, hdr };
  } catch (e) {
    console.warn('environment textures not loaded, using plain colours', e);
    return null;
  }
}

import { EquirectangularReflectionMapping, LinearSRGBColorSpace, RepeatWrapping, SRGBColorSpace, TextureLoader, type DataTexture, type Texture } from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

/**
 * Textures made from the user's batch04 venue images (Phase 10-D, scripts/buildVenueAssets.py): the
 * turf, sand and lawn of the ground, the stand's facade, roof and concrete, and the spectators.
 */
export interface VenueTextures {
  turfA: Texture;
  turfB: Texture;
  turfC: Texture;
  turfNormal: Texture;
  ground: Texture;
  dirtA: Texture;
  dirtB: Texture;
  dirtNormal: Texture;
  rake: Texture;
  facadeFloor: Texture;
  facadeGlass: Texture;
  roofTruss: Texture;
  roofTop: Texture;
  concrete: Texture;
  /** Four rows of six seated spectators (RGBA, background removed). */
  crowdSeated: Texture;
  /** Three standing spectators side by side (RGBA). */
  crowdStanding: Texture;
}

/**
 * Textures of the environment and materials (Phase 8-4), CC0 from Poly Haven, and (Phase 10-D) the
 * venue textures made from the user's own images (public/assets/SOURCES.json, docs/ASSETS.md). Loaded in
 * the browser; scenes built without them (tests, a failed download) fall back to plain colours.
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
  /** The venue textures (null if they did not load: the older procedural look is used). */
  venue: VenueTextures | null;
}

/** x position and width (px) of the three standing spectators in crowd_standing, and the atlas size. */
export const STANDING_CELLS = { size: [582, 576] as const, cells: [[8, 168], [184, 166], [358, 216]] as const };

async function loadVenueTextures(base: string): Promise<VenueTextures | null> {
  const tl = new TextureLoader();
  const tex = async (file: string, color: boolean, repeat = true) => {
    const t = await tl.loadAsync(`${base}venue/${file}`);
    if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
    t.colorSpace = color ? SRGBColorSpace : LinearSRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  try {
    const [turfA, turfB, turfC, turfNormal, ground, dirtA, dirtB, dirtNormal, rake, facadeFloor, facadeGlass, roofTruss, roofTop, concrete, crowdSeated, crowdStanding] = await Promise.all([
      tex('turf_a.jpg', true),
      tex('turf_b.jpg', true),
      tex('turf_c.jpg', true),
      tex('turf_n.jpg', false),
      tex('ground.jpg', true),
      tex('dirt_a.jpg', true),
      tex('dirt_b.jpg', true),
      tex('dirt_n.jpg', false),
      tex('rake.jpg', false),
      tex('facade_floor.jpg', true),
      tex('facade_glass.jpg', true),
      tex('roof_truss.jpg', true),
      tex('roof_top.jpg', true),
      tex('concrete.jpg', true),
      tex('crowd_seated.webp', true, false),
      tex('crowd_standing.webp', true, false),
    ]);
    return { turfA, turfB, turfC, turfNormal, ground, dirtA, dirtB, dirtNormal, rake, facadeFloor, facadeGlass, roofTruss, roofTop, concrete, crowdSeated, crowdStanding };
  } catch (e) {
    console.warn('venue textures not loaded, using the older procedural look', e);
    return null;
  }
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
    // the venue textures first: when they are there, the older turf / dirt / lawn photographs (about
    // 1.6 MB) are not needed and are not fetched; their slots hold the venue's tiles instead
    const venue = await loadVenueTextures(base);
    const old = venue
      ? null
      : await Promise.all([tex('turf_detail.jpg', true), tex('turf_normal.jpg', false), tex('ground_grass.jpg', true), tex('dirt.jpg', true), tex('dirt_normal.jpg', false)]);
    const [leather, leatherNormal, satinNormal, sky, hdr] = await Promise.all([
      tex('leather.jpg', true),
      tex('leather_normal.jpg', false),
      tex('satin_normal.jpg', false),
      tl.loadAsync(`${base}env/sky_4k.jpg`),
      new HDRLoader().loadAsync(`${base}env/sky_1k.hdr`),
    ]);
    sky.mapping = EquirectangularReflectionMapping;
    sky.colorSpace = SRGBColorSpace;
    hdr.mapping = EquirectangularReflectionMapping;
    const [turf, turfNormal, ground, dirt, dirtNormal] = old ?? [venue!.turfA, venue!.turfNormal, venue!.ground, venue!.dirtA, venue!.dirtNormal];
    return { turf, turfNormal, ground, dirt, dirtNormal, leather, leatherNormal, satinNormal, sky, hdr, venue };
  } catch (e) {
    console.warn('environment textures not loaded, using plain colours', e);
    return null;
  }
}

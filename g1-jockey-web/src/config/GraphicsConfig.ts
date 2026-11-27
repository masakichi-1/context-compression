/** Rendering quality presets (spec §9-5). */
export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface GraphicsConfig {
  quality: GraphicsQuality;
  /** Max device pixel ratio used by the renderer. */
  pixelRatioCap: number;
  shadows: boolean;
  shadowMapSize: number;
  /** Beyond this distance (m) from the camera, small parts (ears, tail, jockey arms) are hidden. */
  lodDetailDistance: number;
  /** Beyond this distance (m), leg animation is frozen in a mid-stride pose. */
  lodAnimationDistance: number;
  antialias: boolean;
  /** Course mesh sampling step (m). */
  courseStep: number;
  /** Share of grandstand seats and apron with spectators (0..1). */
  crowd: number;
  /** Share of scenery trees drawn (0..1). */
  trees: number;
  /** Image-based lighting from the HDR sky (costly per pixel); otherwise hemisphere light only. */
  envLighting: boolean;
  /** Ground shading detail: 2 = two texture scales + noise + normal map, 1 = one texture sample. */
  surfaceDetail: 1 | 2;
}

export const GRAPHICS_PRESETS: Record<GraphicsQuality, GraphicsConfig> = {
  low: { quality: 'low', pixelRatioCap: 1, shadows: false, shadowMapSize: 512, lodDetailDistance: 40, lodAnimationDistance: 120, antialias: false, courseStep: 8, crowd: 0.12, trees: 0.35, envLighting: false, surfaceDetail: 1 },
  medium: { quality: 'medium', pixelRatioCap: 1.5, shadows: true, shadowMapSize: 1024, lodDetailDistance: 70, lodAnimationDistance: 220, antialias: true, courseStep: 5, crowd: 0.7, trees: 0.8, envLighting: true, surfaceDetail: 2 },
  high: { quality: 'high', pixelRatioCap: 2, shadows: true, shadowMapSize: 2048, lodDetailDistance: 120, lodAnimationDistance: 400, antialias: true, courseStep: 3, crowd: 1, trees: 1, envLighting: true, surfaceDetail: 2 },
};

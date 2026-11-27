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
}

export const GRAPHICS_PRESETS: Record<GraphicsQuality, GraphicsConfig> = {
  low: { quality: 'low', pixelRatioCap: 1, shadows: false, shadowMapSize: 512, lodDetailDistance: 40, lodAnimationDistance: 120, antialias: false, courseStep: 8 },
  medium: { quality: 'medium', pixelRatioCap: 1.5, shadows: true, shadowMapSize: 1024, lodDetailDistance: 70, lodAnimationDistance: 220, antialias: true, courseStep: 5 },
  high: { quality: 'high', pixelRatioCap: 2, shadows: true, shadowMapSize: 2048, lodDetailDistance: 120, lodAnimationDistance: 400, antialias: true, courseStep: 3 },
};

import type { Group } from 'three';
import { AssetManager } from '../AssetManager';

/** The production models for races. A null model means it could not be loaded (recorded by AssetManager) → primitive fallback. */
export interface RaceModels {
  horse: Group | null;
  jockey: Group | null;
}

let models: Promise<RaceModels> | null = null;
let assets: AssetManager | null = null;

/** Loads the horse and jockey models once per page. */
export function loadRaceModels(): Promise<RaceModels> {
  assets ??= new AssetManager(`${import.meta.env.BASE_URL}assets/`);
  const a = assets;
  models ??= Promise.all([a.load('horses/horse.glb'), a.load('jockeys/jockey.glb')]).then(([horse, jockey]) => ({ horse, jockey }));
  return models;
}

import type { Group } from 'three';
import { AssetManager } from '../AssetManager';

let horse: Promise<Group | null> | null = null;
let assets: AssetManager | null = null;

/** The production horse model, loaded once per page (null if it cannot be loaded → primitive fallback). */
export function loadHorseModel(): Promise<Group | null> {
  assets ??= new AssetManager(`${import.meta.env.BASE_URL}assets/`);
  horse ??= assets.load('horses/horse.glb');
  return horse;
}

/**
 * Builds the project's original 3D models and writes them as GLB:
 *   public/assets/horses/horse.glb
 *   public/assets/jockeys/jockey.glb
 * Usage: npx vite-node scripts/buildModels.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { Scene } from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { buildHorseModel } from '../src/graphics/models/HorseModelBuilder';
import { horseGaitClips } from '../src/graphics/models/HorseGaits';
import { buildJockeyModel } from '../src/graphics/models/JockeyModelBuilder';
import { installFileReader } from './lib/nodeFileReader';

installFileReader();

async function exportGlb(path: string, scene: Scene, animations: import('three').AnimationClip[]) {
  const out = (await new GLTFExporter().parseAsync(scene, { binary: true, animations })) as ArrayBuffer;
  mkdirSync(path.slice(0, path.lastIndexOf('/')), { recursive: true });
  writeFileSync(path, Buffer.from(out));
  console.log(`wrote ${path} (${(out.byteLength / 1024).toFixed(0)} KB, ${animations.length} clips)`);
}

const horse = new Scene();
horse.add(buildHorseModel());
await exportGlb('public/assets/horses/horse.glb', horse, horseGaitClips());

const jockey = new Scene();
jockey.add(buildJockeyModel());
await exportGlb('public/assets/jockeys/jockey.glb', jockey, []);

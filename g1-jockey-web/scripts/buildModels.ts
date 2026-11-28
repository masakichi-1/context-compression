/**
 * Builds the project's original 3D models and writes them as GLB:
 *   public/assets/horses/horse.glb
 *   public/assets/jockeys/jockey.glb
 * Usage: npx vite-node scripts/buildModels.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Scene } from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { buildHorseModel, type ImportedBody } from '../src/graphics/models/HorseModelBuilder';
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

// the body fitted from a CC-BY horse (scripts/retargetHorse.py), if present
function importedBody(name = 'horse_body'): ImportedBody | null {
  if (!existsSync(`scripts/assets/${name}.json`)) return null;
  const meta = JSON.parse(readFileSync(`scripts/assets/${name}.json`, 'utf8')) as { layout: { name: string; offset: number; dtype: string; shape: number[] }[] };
  const bin = readFileSync(`scripts/assets/${name}.bin`);
  const buf = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength);
  const out: Record<string, ArrayBufferView> = {};
  for (const l of meta.layout) {
    const n = l.shape.reduce((a, b) => a * b, 1);
    const T = l.dtype === '<u2' || l.dtype === 'uint16' ? Uint16Array : l.dtype === '<u4' || l.dtype === 'uint32' ? Uint32Array : Float32Array;
    out[l.name] = new T(buf, l.offset, n);
  }
  return out as unknown as ImportedBody;
}

const horse = new Scene();
horse.add(buildHorseModel(importedBody(), importedBody('horse_body_lod')));
await exportGlb('public/assets/horses/horse.glb', horse, horseGaitClips());

const jockey = new Scene();
jockey.add(buildJockeyModel());
await exportGlb('public/assets/jockeys/jockey.glb', jockey, []);

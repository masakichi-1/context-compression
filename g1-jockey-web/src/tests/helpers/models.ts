import { readFileSync } from 'node:fs';
import type { Group } from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';

/** Loads a GLB from public/assets in Node (tests). */
export async function loadGlb(path: string): Promise<GLTF> {
  const buf = readFileSync(`public/assets/${path}`);
  return new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
}

export async function horseTemplate(): Promise<Group> {
  return (await loadGlb('horses/horse.glb')).scene as Group;
}

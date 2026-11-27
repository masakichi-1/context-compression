import { useEffect, useRef, useState } from 'react';
import { AmbientLight, Color, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer, type Object3D } from 'three';
import { AssetManager } from '../../graphics/AssetManager';
import { COATS, instantiateHorse } from '../../graphics/HorseModel';
import { HorseAnimator } from '../../graphics/HorseAnimator';
import type { DataRepository } from '../../data/DataRepository';

/**
 * 開発用 モデル確認 (Phase 8): the original horse model in all coats with
 * different builds, to inspect shape, coat, tack and (from 8-2) gaits.
 */
export function ModelViewer({ repo }: { repo: DataRepository }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState('読み込み中…');
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let stop = false;
    const gl = new WebGLRenderer({ canvas, antialias: true });
    gl.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    gl.shadowMap.enabled = true;
    const scene = new Scene();
    scene.background = new Color(0xbcd8ee);
    scene.add(new HemisphereLight(0xeaf3ff, 0x5a6a44, 1.2), new AmbientLight(0xffffff, 0.15));
    const sun = new DirectionalLight(0xfff2dd, 2.4);
    sun.position.set(6, 10, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12 });
    scene.add(sun);
    const ground = new Mesh(new PlaneGeometry(60, 60), new MeshStandardMaterial({ color: 0x5f8f44, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    const cam = new PerspectiveCamera(35, 1, 0.1, 200);
    const horses: Object3D[] = [];
    const anims: { a: HorseAnimator; speed: number; freq: number; fatigue: number; phase: number }[] = [];
    const GAITS = [0, 1.5, 4, 7, 16.5, 15.5];
    const sample = repo.horses().filter((h) => h.id.startsWith('sample-field-'));
    new AssetManager(`${import.meta.env.BASE_URL}assets/`)
      .load('horses/horse.glb')
      .then((tpl) => {
        const clips = (tpl?.userData.clips ?? []) as import('three').AnimationClip[];
        if (!tpl) {
          setStatus('horse.glb を読み込めませんでした');
          return;
        }
        Object.keys(COATS).forEach((coat, i) => {
          const h = sample[(i * 3) % sample.length]!;
          const inst = instantiateHorse(tpl, { ...h, coat }, [0xd83a34, 0x2f62c9, 0xf2d43a, 0x2e9d4b, 0xf08a24, 0xf7f7f7][i]!);
          const single = new URLSearchParams(location.search).get('one') !== null;
          if (single && i !== 0) return;
          inst.object.position.set(single ? 0 : ((i % 3) - 1) * 3.4, 0, single ? 0 : (Math.floor(i / 3) - 0.5) * 3.2);
          inst.object.traverse((o) => (o.castShadow = true));
          scene.add(inst.object);
          horses.push(inst.object);
          if (clips.length) {
            const speed = GAITS[i]!;
            anims.push({ a: new HorseAnimator(inst.object, clips, inst.bones), speed, freq: speed > 9 ? 2.35 : speed > 5 ? 1.9 : speed > 2 ? 1.45 : 0.9, fatigue: i === 5 ? 0.8 : 0, phase: 0 });
          }
        });
        setStatus(`表示中: ${Object.values(COATS).map((c) => c.label).join('・')}`);
      });
    const t0 = performance.now();
    const loop = () => {
      if (stop) return;
      const t = (performance.now() - t0) / 1000;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      gl.setSize(w, h, false);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
      const view = new URLSearchParams(location.search).get('view');
      const single = new URLSearchParams(location.search).get('one') !== null;
      const R = single ? 5.5 : 13;
      const a = view === 'side' ? Math.PI / 2 : view === 'front' ? 0.35 : 0.9 + t * 0.12;
      cam.position.set(Math.cos(a) * R, single ? 1.6 : 4, Math.sin(a) * R);
      cam.lookAt(0, single ? 1.1 : 0.9, 0);
      for (const h of anims) {
        h.phase = (h.phase + h.freq / 60) % 1;
        h.a.update({ gait: 'gallop', speed: h.speed, phase: h.phase, strideLength: h.speed / Math.max(0.5, h.freq), fatigue: h.fatigue, composure: 0.8, push: 0, sinceWhip: Infinity, accel: 0 });
      }
      gl.render(scene, cam);
      requestAnimationFrame(loop);
    };
    loop();
    return () => {
      stop = true;
      gl.dispose();
    };
  }, [repo]);
  return (
    <section>
      <p data-testid="model-status">{status}</p>
      <canvas ref={ref} data-testid="model-canvas" style={{ width: '100%', aspectRatio: '16 / 9', display: 'block', borderRadius: 10 }} />
    </section>
  );
}

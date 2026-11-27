import { useEffect, useRef, useState } from 'react';
import { ACESFilmicToneMapping, AmbientLight, Color, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, WebGLRenderer, type AnimationClip, type Group, type Texture } from 'three';
import { SKY_SUN, loadEnvTextures } from '../../graphics/environment/EnvAssets';
import { AssetManager } from '../../graphics/AssetManager';
import { COATS, instantiateHorse } from '../../graphics/HorseModel';
import { HorseAnimator } from '../../graphics/HorseAnimator';
import { JockeyAnimator, type RiderAnimInput } from '../../graphics/JockeyAnimator';
import { instantiateJockey } from '../../graphics/JockeyModel';
import { defaultSilks } from '../../jockey/Silks';
import type { DataRepository } from '../../data/DataRepository';
import { SceneShot } from './SceneShot';

/** Riding animations to inspect (?subject=rider&pose=…): horse speed and rider state. */
export const RIDER_POSES: Record<string, { label: string; speed: number; freq: number; input: Partial<RiderAnimInput> }> = {
  stand: { label: '静止', speed: 0, freq: 0.3, input: {} },
  walk: { label: '常歩', speed: 1.6, freq: 0.9, input: {} },
  canter: { label: '駈歩', speed: 7, freq: 1.9, input: {} },
  gallop: { label: '通常騎乗', speed: 16.5, freq: 2.35, input: {} },
  settle: { label: '折り合い', speed: 16, freq: 2.35, input: { restrain: 0.2, composure: 0.45 } },
  pull: { label: '手綱を引く', speed: 15, freq: 2.3, input: { restrain: 0.9, composure: 0.4 } },
  urge: { label: '促す', speed: 16.8, freq: 2.4, input: { push: 0.25 } },
  drive: { label: '追い', speed: 17.2, freq: 2.4, input: { push: 1, remaining: 500 } },
  finish: { label: 'ゴール前の追い込み', speed: 17.2, freq: 2.4, input: { push: 1, remaining: 80 } },
  whip: { label: 'ムチ', speed: 17, freq: 2.4, input: { push: 1, remaining: 300 } },
  show: { label: '見せムチ', speed: 17, freq: 2.4, input: { push: 0.6 } },
  tired: { label: '疲れた馬', speed: 14.5, freq: 2.2, input: { push: 1, fatigue: 0.9, remaining: 200 } },
  post: { label: 'ゴール後', speed: 9, freq: 2, input: { finished: true } },
  win: { label: '勝利', speed: 9, freq: 2, input: { finished: true, won: true } },
};

/**
 * 開発用 モデル確認 (Phase 8). URL parameters:
 *  - subject=horse (default): six coats and builds, gaits;
 *  - subject=jockey: standing jockeys in different 勝負服 (bind pose), &lod for the distant model;
 *  - subject=rider&pose=<RIDER_POSES key>: a jockey riding;
 *  - view=front|side|back|rear fixes the camera, one shows a single model.
 */
export function ModelViewer({ repo }: { repo: DataRepository }) {
  return new URLSearchParams(location.search).get('subject') === 'race' ? <SceneShot repo={repo} /> : <ModelStage repo={repo} />;
}

function ModelStage({ repo }: { repo: DataRepository }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState('読み込み中…');
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let stop = false;
    const params = new URLSearchParams(location.search);
    const subject = params.get('subject') ?? 'horse';
    const single = params.get('one') !== null;
    const gl = new WebGLRenderer({ canvas, antialias: true });
    gl.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = PCFSoftShadowMap;
    gl.toneMapping = ACESFilmicToneMapping;
    const scene = new Scene();
    scene.background = new Color(0xbcd8ee);
    const hemi = new HemisphereLight(0xeaf3ff, 0x5a6a44, 1.2);
    scene.add(hemi, new AmbientLight(0xffffff, 0.15));
    // the same sky, image-based light and sun as the races (Phase 8-4)
    const sun = new DirectionalLight(0xfff1dc, 2.4);
    sun.position.set(SKY_SUN.x * 12, SKY_SUN.y * 12, SKY_SUN.z * 12);
    let leather: Texture | null = null;
    const envReady = loadEnvTextures(`${import.meta.env.BASE_URL}assets/`).then((env) => {
      if (!env || stop) return;
      leather = env.leather;
      scene.background = env.sky;
      const pm = new PMREMGenerator(gl);
      scene.environment = pm.fromEquirectangular(env.hdr).texture;
      pm.dispose();
      hemi.intensity = 0.35;
      sun.intensity = 3.2;
    });
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12 });
    scene.add(sun);
    const ground = new Mesh(new PlaneGeometry(60, 60), new MeshStandardMaterial({ color: 0x3f6a2a, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    const cam = new PerspectiveCamera(35, 1, 0.1, 200);
    const assets = new AssetManager(`${import.meta.env.BASE_URL}assets/`);
    const sample = repo.horses().filter((h) => h.id.startsWith('sample-field-'));
    const ticks: ((t: number, dt: number) => void)[] = [];
    const shadows = (o: Group) => o.traverse((c) => (c.castShadow = true));

    if (subject === 'jockey') {
      void Promise.all([assets.load('jockeys/jockey.glb'), envReady]).then(([tpl]) => {
        if (!tpl) return setStatus('jockey.glb を読み込めませんでした');
        const ids = single ? ['silks-a'] : ['silks-a', 'silks-b', 'silks-c', 'silks-d', 'silks-e'];
        ids.forEach((id, i) => {
          const j = instantiateJockey(tpl, defaultSilks(id));
          j.object.position.set(0, 0, single ? 0 : (i - (ids.length - 1) / 2) * 0.75);
          if (params.get('lod') !== null) {
            j.body.visible = false;
            j.lod1.visible = true;
          }
          shadows(j.object as Group);
          scene.add(j.object);
        });
        setStatus(`表示中: 騎手 ${ids.length}人（基本姿勢）`);
      });
    } else if (subject === 'rider') {
      const key = params.get('pose') ?? 'gallop';
      const pose = RIDER_POSES[key] ?? RIDER_POSES.gallop!;
      void Promise.all([assets.load('horses/horse.glb'), assets.load('jockeys/jockey.glb'), envReady]).then(([ht, jt]) => {
        if (!ht || !jt) return setStatus('モデルを読み込めませんでした');
        const horse = instantiateHorse(ht, sample[4]!, 0xd83a34, 7, leather);
        shadows(horse.object);
        scene.add(horse.object);
        const ha = new HorseAnimator(horse.object, (ht.userData.clips ?? []) as AnimationClip[], horse.bones);
        const jockey = instantiateJockey(jt, defaultSilks(params.get('silks') ?? 'silks-a'));
        shadows(jockey.object as Group);
        const ja = new JockeyAnimator(horse, jockey);
        let phase = 0;
        const freeze = params.get('phase');
        const at = params.get('at') !== null ? Number(params.get('at')) : null;
        ticks.push((t, dt) => {
          phase = freeze !== null ? Number(freeze) : (phase + pose.freq * dt) % 1;
          const fatigue = pose.input.fatigue ?? 0;
          const gait = pose.speed < 0.3 ? 'stand' : pose.speed < 2.5 ? 'walk' : pose.speed < 6 ? 'canter' : 'gallop';
          ha.update({ gait, speed: pose.speed, phase, strideLength: pose.speed / Math.max(0.5, pose.freq), fatigue, composure: pose.input.composure ?? 1, push: pose.input.push ?? 0, sinceWhip: Infinity, accel: 0 });
          ja.update({
            gait,
            speed: pose.speed,
            phase,
            fatigue,
            composure: 1,
            push: 0,
            restrain: 0,
            posture: 0,
            sinceWhip: key === 'whip' ? (at ?? t % 1.2) : Infinity,
            whipSide: 'right',
            sinceShowWhip: key === 'show' ? (at ?? t % 1.4) : Infinity,
            accel: 0,
            lateralAccel: 0,
            finished: false,
            sinceFinish: at ?? ((key === 'post' || key === 'win') && freeze === null ? 0.5 + (t % 5) : 2.5),
            won: false,
            remaining: 1000,
            ...pose.input,
          });
        });
        setStatus(`表示中: 騎乗 ${pose.label}`);
      });
    } else {
      const GAITS = [0, 1.5, 4, 7, 16.5, 15.5];
      void Promise.all([assets.load('horses/horse.glb'), envReady]).then(([tpl]) => {
        if (!tpl) return setStatus('horse.glb を読み込めませんでした');
        const clips = (tpl.userData.clips ?? []) as AnimationClip[];
        Object.keys(COATS).forEach((coat, i) => {
          if (single && i !== 0) return;
          const h = sample[(i * 3) % sample.length]!;
          const inst = instantiateHorse(tpl, { ...h, coat }, [0xd83a34, 0x2f62c9, 0xf2d43a, 0x2e9d4b, 0xf08a24, 0xf7f7f7][i]!, i + 1, leather);
          inst.object.position.set(single ? 0 : ((i % 3) - 1) * 3.4, 0, single ? 0 : (Math.floor(i / 3) - 0.5) * 3.2);
          shadows(inst.object);
          scene.add(inst.object);
          if (!clips.length) return;
          const speed = GAITS[i]!;
          const freq = speed > 9 ? 2.35 : speed > 5 ? 1.9 : speed > 2 ? 1.45 : 0.9;
          const a = new HorseAnimator(inst.object, clips, inst.bones);
          let phase = 0;
          ticks.push((_t, dt) => {
            phase = (phase + freq * dt) % 1;
            a.update({ gait: 'gallop', speed, phase, strideLength: speed / Math.max(0.5, freq), fatigue: i === 5 ? 0.8 : 0, composure: 0.8, push: 0, sinceWhip: Infinity, accel: 0 });
          });
        });
        setStatus(`表示中: ${Object.values(COATS).map((c) => c.label).join('・')}`);
      });
    }

    const VIEWS: Record<string, number> = { front: 0.35, side: Math.PI / 2, back: Math.PI - 0.2, rear: Math.PI - 0.75, off: -Math.PI / 2 };
    const view = params.get('view');
    const t0 = performance.now();
    let last = t0;
    const loop = () => {
      if (stop) return;
      const now = performance.now();
      const t = (now - t0) / 1000;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      gl.setSize(w, h, false);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
      const a = view && view in VIEWS ? Number(params.get('angle') ?? VIEWS[view]!) : params.get('angle') !== null ? Number(params.get('angle')) : 0.9 + t * 0.12;
      const lookP = params.get('look')?.split(',').map(Number);
      if (subject === 'jockey') {
        const R = single ? 2.6 : 5;
        cam.position.set(Math.cos(a) * R, 1.1, Math.sin(a) * R);
        cam.lookAt(0, 0.85, 0);
      } else {
        const rider = subject === 'rider';
        const R = Number(params.get('dist') ?? (rider ? 4.2 : single ? 5.5 : 13));
        const L = lookP ?? (rider ? [0.3, 1.65, 0] : [0, single ? 1.1 : 0.9, 0]);
        const h = Number(params.get('cy') ?? (rider ? 2.0 : single ? 1.6 : 4));
        cam.position.set(L[0]! + Math.cos(a) * R, h, L[2]! + Math.sin(a) * R);
        cam.lookAt(L[0]!, L[1]!, L[2]!);
      }
      for (const tick of ticks) tick(t, dt);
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

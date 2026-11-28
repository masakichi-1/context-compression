import { useEffect, useRef, useState } from 'react';
import { Vector3 } from 'three';
import { CAMERA_MODES, type CameraModeId } from '../../camera/CameraModes';
import { GRAPHICS_PRESETS, type GraphicsQuality } from '../../config/GraphicsConfig';
import { GameEngine } from '../../core/GameEngine';
import type { DataRepository } from '../../data/DataRepository';
import { Renderer3D } from '../../graphics/Renderer3D';
import { frameAt } from '../../graphics/environment/Venue';
import { loadRaceModels } from '../../graphics/models/modelLibrary';
import { RaceManager, type RaceEntry } from '../../racing/RaceManager';
import { SnapshotBuffer } from '../../simulation/RaceSnapshot';
import { JraVenues } from '../../data/JraVenues';
import type { Going, Weather } from '../../core/Types';
import { venueContext, type FacilitySpec } from '../../graphics/environment/Facilities';

/**
 * 開発用 画面確認 (Phase 8-4): a real 18-horse race advanced to a given time and
 * frozen, seen from a race camera or a free camera placed relative to a horse —
 * the same framing before and after visual changes.
 *
 * URL: ?subject=race&t=<seconds>&cam=<camera mode|free>&focus=<index>&quality=low|medium|high
 *      &eye=f,u,l&look=f,u,l   (free camera: metres forward / up / left of the focus horse;
 *      with &base=finish: forward / up / outward from the finish line on the inner rail)
 *      &course=<course id>&distance=<m>   (&venue=<JRA venue id>: a course of that venue, Phase 9)
 *      &going=firm|good|yielding|soft &weather=sunny|cloudy|rain (Phase 9-6)
 */
export function SceneShot({ repo }: { repo: DataRepository }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState('読み込み中…');
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const p = new URLSearchParams(location.search);
    const t = Number(p.get('t') ?? 10);
    const cam = p.get('cam') ?? 'rider';
    const focus = Number(p.get('focus') ?? 4);
    const quality = (p.get('quality') ?? 'high') as GraphicsQuality;
    const vec = (s: string | null, d: [number, number, number]) => (s ? (s.split(',').map(Number) as [number, number, number]) : d);
    const eye = vec(p.get('eye'), [-6, 2.5, 4]);
    const look = vec(p.get('look'), [2, 1.2, 0]);
    let renderer: Renderer3D | null = null;
    let stop = false;
    const venueId = p.get('venue');
    const jraCourse = venueId
      ? JraVenues.load(`${import.meta.env.BASE_URL}data/`).then(async (v) => {
          const cs = await v.venue(venueId);
          const spec = await v.spec(venueId);
          const id = p.get('course');
          const c = (cs.find((b) => b.data.id === id) ?? cs[0]!).data;
          const venue = spec.facilities ? venueContext(cs, spec.facilities as FacilitySpec, c) : null;
          return { course: c, venue };
        })
      : Promise.resolve(null);
    void Promise.all([loadRaceModels(), jraCourse]).then(([models, jra]) => {
      if (stop) return;
      const field = repo.horses().filter((h) => h.id.startsWith('sample-field-'));
      const ai = repo.jockeys().filter((j) => j.id.startsWith('sample-ai-'));
      const entries: RaceEntry[] = field.map((horse, i) => ({ horse, jockey: ai[i % ai.length]! }));
      const courseId = p.get('course') ?? repo.courses()[0]!.id;
      const race = new RaceManager({ course: jra?.course ?? repo.course(courseId), distance: Number(p.get('distance') ?? 2000), going: (p.get('going') ?? 'good') as Going, ...(p.get('weather') ? { weather: p.get('weather') as Weather } : {}), seed: 'shot', entries });
      const snaps = new SnapshotBuffer(race.states, (i) => race.riderVisual(i).phase);
      const engine = new GameEngine();
      engine.addSystem(race);
      engine.addSystem(snaps);
      renderer = new Renderer3D(canvas, race, snaps, GRAPHICS_PRESETS[quality], focus, models.horse, models.jockey, models.env, jra?.venue ?? null);
      if ((CAMERA_MODES as readonly string[]).includes(cam)) renderer.view.setCameraMode(cam as CameraModeId);
      const ticks = Math.round(t * 60);
      // the last second frame by frame so the cameras settle as in the game
      engine.runTicks(Math.max(0, ticks - 60));
      for (let k = 0; k < Math.min(60, ticks); k++) {
        engine.runTicks(1);
        renderer.view.update(1, 1 / 60);
      }
      const view = renderer.view;
      // &hide=name,name: hide parts of the scene (finding what draws where)
      for (const name of (p.get('hide') ?? '').split(',').filter(Boolean)) {
        view.world.scene.traverse((o) => {
          if (o.name === name || o.name.startsWith(name + '-')) o.visible = false;
        });
      }
      // a still: draw a few frames (shadows/env settle), then stop so the page goes idle
      let frames = 0;
      const draw = () => {
        if (stop || !renderer || frames++ > 3) return;
        renderer.resize();
        view.update(1, 0);
        if (cam === 'free') {
          // relative to the focus horse (forward, up, left) or to the finish line (forward, up, outward)
          const s = view.lastSnapshots[focus]!;
          const fin = p.get('base') === 'finish' ? frameAt(race.course, race.course.loopS(race.course.distance), 0) : null;
          const o = fin ? fin.pos : new Vector3(s.x, s.y, s.z);
          const f = fin ? fin.fwd : new Vector3(Math.cos(s.heading), 0, -Math.sin(s.heading));
          const l = fin ? fin.out : new Vector3(-f.z, 0, f.x);
          const at = (v: [number, number, number]) => o.clone().addScaledVector(f, v[0]).add(new Vector3(0, v[1], 0)).addScaledVector(l, v[2]);
          const c = view.cameras.camera;
          c.position.copy(at(eye));
          c.lookAt(at(look));
          c.fov = Number(p.get('fov') ?? 45);
          // a high aerial view: a larger near plane keeps the depth precision (track vs ground)
          if (eye[1] > 100) c.near = eye[1] / 50;
          c.updateProjectionMatrix();
        }
        renderer.gl.render(view.world.scene, view.cameras.camera);
        if (frames > 3) setStatus(`表示中: ${t}秒 ${cam}`);
        requestAnimationFrame(draw);
      };
      draw();
    });
    return () => {
      stop = true;
      renderer?.dispose();
    };
  }, [repo]);
  return (
    <section>
      <p data-testid="model-status">{status}</p>
      <canvas ref={ref} data-testid="model-canvas" style={{ width: '100%', aspectRatio: '16 / 9', display: 'block', borderRadius: 10 }} />
    </section>
  );
}

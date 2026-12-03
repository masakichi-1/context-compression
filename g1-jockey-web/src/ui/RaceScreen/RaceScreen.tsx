import { useEffect, useRef, useState } from 'react';
import { FeedbackFx } from '../FeedbackFx';
import { feedback } from '../feedback';
import { Commentator, speak, type CommentarySnapshot } from './Commentary';
import { LookControl } from './LookControl';
import { Haptics } from './haptics';
import { loadControls } from '../../controller/ControlSettings';
import type { RideOutcome } from '../../career/CareerManager';
import { isPhotoFinish } from '../../racing/PhotoFinish';
import { restlessness } from '../HUD/feelDial';
import { lapFurlongs, lapTime } from '../../racing/LapFurlongs';
import { CAMERA_MODE_LABEL, RIDING_CAMERAS, type CameraModeId } from '../../camera/CameraModes';
import { DIFFICULTY_PRESETS } from '../../config/DifficultyConfig';
import { GRAPHICS_PRESETS } from '../../config/GraphicsConfig';
import { InputMapper, RIDING_KEYMAP } from '../../controller/InputMapper';
import { GameEngine } from '../../core/GameEngine';
import type { DataRepository } from '../../data/DataRepository';
import { handFeelLabel } from '../../horse/HandFeel';
import { evaluateRide, potentialTime } from '../../jockey/RidingEvaluation';
import { Renderer3D } from '../../graphics/Renderer3D';
import { AudioManager } from '../../audio/AudioManager';
import { loadRaceModels, type RaceModels } from '../../graphics/models/modelLibrary';
import type { Group } from 'three';
import { InputRecorder, RaceRecorder, buildRace } from '../../simulation/RaceReplay';
import { SnapshotBuffer } from '../../simulation/RaceSnapshot';
import { buildOutline, drawTrack } from '../DevTools/trackCanvas';
import { Banner, Hud, type HudData } from '../HUD/Hud';
import { hintFor } from '../HUD/hints';
import { urlQuality, urlSpeed, useApp } from '../appStore';
import { KEY_GUIDE, TouchPad } from './Controls';
import css from './RaceScreen.module.css';
import { specFromSettings } from './raceData';

const COUNTDOWN = 3;

/** The race (spec §13, Phase 5): 3D view, HUD layer, controls, countdown, finish, then results. */
export function RaceScreen({ repo }: { repo: DataRepository }) {
  const { settings, go, finishRace, raceRequest, career, touchCareer } = useApp();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const mapper = useRef(new InputMapper(RIDING_KEYMAP)).current;
  const engineRef = useRef<GameEngine | null>(null);
  const rendererRef = useRef<Renderer3D | null>(null);
  const [hud, setHud] = useState<HudData | null>(null);
  const [lookHint, setLookHint] = useState(false);
  const [caption, setCaption] = useState<{ text: string; id: number } | null>(null);
  const [banner, setBanner] = useState<string | null>(String(COUNTDOWN));
  const [camera, setCamera] = useState<CameraModeId>('rider');
  const [paused, setPaused] = useState(false);
  const audio = useRef(new AudioManager()).current;
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slowLoad, setSlowLoad] = useState(false);
  const [photoShow, setPhotoShow] = useState<string | null>(null);
  const cfg = DIFFICULTY_PRESETS[settings.difficulty];
  /** undefined = still loading; the parts that could not be loaded are null (primitive fallback). */
  const [models, setModels] = useState<RaceModels | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void loadRaceModels()
      .then((m) => live && setModels(m))
      .catch((e: unknown) => {
        if (!live) return;
        setError(`モデルを読み込めませんでした（簡易表示で続けます）: ${e instanceof Error ? e.message : String(e)}`);
        setModels({ horse: null, jockey: null, env: null });
      });
    // a slow connection: say so instead of showing nothing
    const slow = window.setTimeout(() => live && setSlowLoad(true), 15000);
    return () => {
      window.clearTimeout(slow);
      live = false;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || models === undefined) return;
    const req = raceRequest ?? { spec: specFromSettings(repo, settings, `race-${Date.now()}`), repo, mode: 'quick' as const };
    const raceRepo = req.repo;
    const spec = { ...req.spec, assist: true };
    const me = spec.playerIndex;
    const recorder = new InputRecorder();
    let race: ReturnType<typeof buildRace>;
    try {
      race = buildRace(spec, raceRepo, recorder.wrap((_v, dt) => mapper.sample(dt)));
    } catch (e) {
      setError(`レースを準備できませんでした: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    mapper.railOnLeft = race.course.data.direction === 'left';
    race.holdAtGate = true;
    const snaps = new SnapshotBuffer(race.states, (i) => race.riderVisual(i).phase);
    const telemetry = new RaceRecorder(race);
    let renderer: Renderer3D;
    try {
      renderer = new Renderer3D(canvas, race, snaps, GRAPHICS_PRESETS[urlQuality() ?? settings.quality], me, models.horse, models.jockey, models.env, req.venue ?? null);
    } catch (e) {
      setError(`3D描画を初期化できませんでした（WebGL が使えない可能性があります）: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    rendererRef.current = renderer;
    const outline = buildOutline(race.course);
    const engine = new GameEngine();
    engineRef.current = engine;
    const baseSpeed = urlSpeed();
    engine.clock.timeScale = baseSpeed;
    engine.addSystem(race);
    engine.addSystem(snaps);
    engine.addSystem(telemetry);
    engine.addRenderer(renderer);
    // 判定写真: taken the moment the winner's nose reaches the line (the tick it crosses in, interpolated to the crossing)
    let photoUrl: string | undefined;
    let photoTaken = false;
    engine.addSystem({
      simStep: (dt) => {
        if (photoTaken) return;
        const t0 = race.firstFinishTime;
        if (t0 === null) return;
        photoTaken = true;
        photoUrl = renderer.photoFinishShot(Math.min(1, Math.max(0, (t0 - (race.elapsed - dt)) / dt))) ?? undefined;
      },
    });

    // Countdown at the gate (real time), then release the field.
    let count = COUNTDOWN;
    const timer = window.setInterval(() => {
      count--;
      if (count > 0) setBanner(String(count));
      else {
        window.clearInterval(timer);
        setBanner('スタート');
        race.holdAtGate = false;
        audio.startBell();
        window.setTimeout(() => setBanner((b) => (b === 'スタート' ? null : b)), 800);
      }
    }, 1000 / baseSpeed);

    const splits: number[] = [];
    feedback.mode = loadControls().feedback;
    const haptics = new Haptics();
    const commentary = loadControls().commentary;
    const commentator = new Commentator();
    const names = spec.entries.map((e, i) => ({ no: i + 1, name: raceRepo.horse(e.horseId).name }));
    let captionId = 0;
    let captionTimer = 0;
    let lastCommentary = 0;
    // a one-time hint (kept for the visit) that the picture can be swiped
    try {
      if (sessionStorage.getItem('g1jw.lookHint') !== '1') {
        sessionStorage.setItem('g1jw.lookHint', '1');
        setLookHint(true);
        window.setTimeout(() => setLookHint(false), 7000);
      }
    } catch {
      /* no storage: no hint */
    }
    // 見回し: swipe the picture to look left, right and behind
    const look = new LookControl();
    let lastLookAt = performance.now();
    const lookDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      look.down(e.clientX, e.clientY);
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* a pointer that cannot be captured still works while it stays over the picture */
      }
    };
    const lookMove = (e: PointerEvent) => {
      const b = canvas.getBoundingClientRect();
      look.move(e.clientX, e.clientY, b.width, b.height);
    };
    const lookUp = () => look.up();
    canvas.addEventListener('pointerdown', lookDown);
    canvas.addEventListener('pointermove', lookMove);
    canvas.addEventListener('pointerup', lookUp);
    canvas.addEventListener('pointercancel', lookUp);
    canvas.addEventListener('lostpointercapture', lookUp);
    let lastHud = 0;
    let announced = false;
    let finishing = false;
    engine.addRenderer({
      render: () => {
        {
          const t = performance.now();
          const lk = look.update(Math.min(0.1, (t - lastLookAt) / 1000));
          lastLookAt = t;
          renderer.setLook(lk.yaw, lk.pitch);
        }
        const r = race.runners[me]!;
        const s = r.state;
        audio.frame({ phase: r.ctrl.rhythm.phase, speed: s.speed, remaining: race.setup.distance - s.courseProgress, finished: r.finished, dirt: spec.courseId.includes('dirt') });
        haptics.frame({ contacts: r.contactEvents, whipStrikes: r.ctrl.whip.strikes, finished: r.finished, started: !race.holdAtGate });
        while (s.courseProgress >= (splits.length + 1) * 200 && (splits.length + 1) * 200 <= race.setup.distance) splits.push(race.elapsed);
        if (r.finished && !announced) {
          announced = true;
          setBanner(race.hasFallen(me) ? '落馬！　競走中止' : `ゴール！ ${race.rankOf(me)}着`);
          engine.clock.timeScale = Math.max(4, baseSpeed); // let the rest of the field finish quickly
        }
        if (race.isFinished && !finishing) {
          finishing = true;
          engine.stop();
          const result = race.result();
          const samples = telemetry.samples[me]!;
          let evaluation: ReturnType<typeof evaluateRide>;
          let outcome: RideOutcome | undefined;
          if (req.mode === 'career' && career && req.raceId) {
            evaluation = career.evaluate(req.raceId, result, samples, true);
            outcome = career.applyPlayerRace(req.raceId, result, evaluation, false);
            touchCareer();
          } else {
            const mine = result.runners.find((x) => x.index === me)!;
            const horse = raceRepo.horse(spec.entries[me]!.horseId);
            const pot = potentialTime(horse, spec.entries[me]!.day, raceRepo.course(spec.courseId), spec.distance, spec.going);
            evaluation = evaluateRide(mine, samples, spec.distance, pot, true);
          }
          const photo = isPhotoFinish(result.runners);
          const toResult = () => {
            finishRace({
              replay: { spec, inputs: recorder.inputs },
              repo: raceRepo,
              result,
              playerTelemetry: samples,
              evaluation,
              ...(outcome ? { career: outcome } : {}),
              ...(req.title ? { title: req.title } : {}),
              ...(req.venue ? { venue: req.venue } : {}),
              ...(photoUrl ? { photoUrl } : {}),
            });
          };
          if (photo) {
            // a margin under アタマ差: the judges look at the photograph
            setBanner('写真判定…');
            if (photoUrl) setPhotoShow(photoUrl);
            window.setTimeout(toResult, 3500);
          } else if (result.inquired.length > 0) {
            // 審議: the stewards look at an interference, then confirm the order or move a horse down (降着)
            setBanner('審議');
            window.setTimeout(() => {
              setBanner(result.stewards.some((d) => d.penalty === 'disqualified') ? '失格あり' : result.stewards.length > 0 ? '降着あり' : '着順確定');
              window.setTimeout(toResult, 1600);
            }, 3000);
          } else toResult();
          return;
        }
        const now = performance.now();
        if (commentary !== 'off' && now - lastCommentary >= 120) {
          lastCommentary = now;
          const snapshot: CommentarySnapshot = {
            elapsed: race.elapsed,
            started: !race.holdAtGate,
            distance: race.setup.distance,
            runners: race.runners.map((x, i) => ({ no: names[i]!.no, name: names[i]!.name, progress: x.state.courseProgress, finished: x.finished && !race.hasFallen(i), fell: race.hasFallen(i) })),
            me,
          };
          const line = commentator.update(snapshot);
          if (line) {
            setCaption({ text: line.text, id: ++captionId });
            window.clearTimeout(captionTimer);
            captionTimer = window.setTimeout(() => setCaption(null), 4500);
            if (commentary === 'voice') speak(line.text, line.urgent);
          }
        }
        if (now - lastHud < 90) return;
        lastHud = now;
        if (miniRef.current) drawTrack(miniRef.current, outline, race.states, { highlight: me });
        const fb = r.ctrl.feedback(s);
        const p = race.packOf(me);
        const remaining = Math.max(0, race.setup.distance - s.courseProgress);
        setHud({
          rank: race.rankOf(me),
          fieldSize: race.runners.length,
          remaining,
          time: race.elapsed,
          lap: lapTime(race.setup.distance, splits),
          lapFurlongs: lapFurlongs(race.setup.distance),
          speed: s.speed,
          handFeel: fb.handFeel,
          handFeelLabel: handFeelLabel(fb.handFeel),
          composure: fb.composure,
          composureLabel: fb.composureLabel,
          stamina: s.stamina,
          response: r.ctrl.readiness,
          restless: restlessness({ composure: fb.composure, balance: s.balance, temperament: r.ctrl.temperament }),
          blocked: s.isBlocked,
          clearAhead: p.clearAhead,
          phase: fb.stridePhase,
          rhythmSync: fb.rhythmSync,
          hint: race.holdAtGate ? null : hintFor({ remaining, composure: fb.composure, handFeel: fb.handFeel, push: r.ctrl.pushing, rhythmSync: fb.rhythmSync, focus: fb.focus, blocked: s.isBlocked, hang: fb.hang, finished: r.finished }),
          finishedPlace: r.finished ? race.rankOf(me) : null,
          jumpCue: race.jumpAt.length > 0 ? race.jumpCue(me) : undefined,
        });
      },
    });

    const onResize = () => renderer.resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    ro?.observe(canvas);
    const down = (e: KeyboardEvent) => {
      if (e.code === 'KeyP') {
        togglePause();
        return;
      }
      const n = Number(e.key);
      if (n >= 1 && n <= RIDING_CAMERAS.length) {
        const m = RIDING_CAMERAS[n - 1]!;
        renderer.view.setCameraMode(m);
        setCamera(m);
        return;
      }
      if (mapper.keyDown(e.code)) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      if (mapper.keyUp(e.code)) e.preventDefault();
    };
    const blur = () => mapper.releaseAll();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    // The race is entered by a click, so audio may start now (autoplay rules).
    audio.start();
    engine.start();
    return () => {
      audio.dispose();
      window.clearInterval(timer);
      window.clearTimeout(captionTimer);
      canvas.removeEventListener('pointerdown', lookDown);
      canvas.removeEventListener('pointermove', lookMove);
      canvas.removeEventListener('pointerup', lookUp);
      canvas.removeEventListener('pointercancel', lookUp);
      canvas.removeEventListener('lostpointercapture', lookUp);
      try {
        window.speechSynthesis?.cancel();
      } catch {
        /* no speech */
      }
      engine.stop();
      renderer.dispose();
      ro?.disconnect();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      engineRef.current = null;
      rendererRef.current = null;
    };
    // The race is built once per mount from the settings at that time.
  }, [models]);

  function togglePause() {
    const e = engineRef.current;
    if (!e) return;
    setPaused((p) => {
      if (p) e.start();
      else e.stop();
      return !p;
    });
  }

  const chooseCamera = (m: CameraModeId) => {
    setCamera(m);
    rendererRef.current?.view.setCameraMode(m);
  };

  return (
    <div className={css.screen}>
      <div className={css.bar}>
        <button onClick={togglePause} data-testid="race-pause">{paused ? '再開' : '一時停止'}</button>
        <button
          aria-pressed={!muted}
          onClick={() => {
            audio.setMuted(!muted);
            setMuted(!muted);
          }}
        >
          {muted ? '音: オフ' : '音: オン'}
        </button>
        {raceRequest?.mode !== 'career' && <button onClick={() => go('setup')}>レースをやめる</button>}
        {raceRequest?.title && <span>{raceRequest.title}</span>}
        {RIDING_CAMERAS.map((m, i) => (
          <button key={m} aria-pressed={camera === m} onClick={() => chooseCamera(m)}>
            {i + 1} {CAMERA_MODE_LABEL[m]}
          </button>
        ))}
      </div>
      <div className={css.stage}>
        <canvas ref={canvasRef} className={css.canvas} data-testid="race-canvas" />
        <FeedbackFx />
        {hud && <Hud d={hud} cfg={cfg} miniRef={miniRef} />}
        {banner && <Banner text={banner} />}
        {lookHint && <p className={css.lookHint} role="status" data-testid="look-hint">画面を左右にスワイプすると、横や後ろが見られます</p>}
        {caption && (
          <p key={caption.id} className={css.caption} role="status" aria-live="polite" data-testid="commentary">
            {caption.text}
          </p>
        )}
        {raceRequest?.instruction && hud && hud.time < 8 && <Banner text={`調教師の指示: ${raceRequest.instruction}`} />}
        {paused && <Banner text="一時停止中" />}
        {photoShow && (
          <div className={css.photoOverlay} data-testid="photo-overlay">
            <img src={photoShow} alt="判定写真" />
          </div>
        )}
        {error && <Banner text={error} />}
        {models === undefined && !error && <Banner text={slowLoad ? '読み込みに時間がかかっています（通信が遅いかもしれません）…' : '読み込み中…'} />}
      </div>
      <div className={css.bottom}>
        <div className={css.touchOnly}>
          <TouchPad mapper={mapper} jump={raceRequest?.spec.jump === true} />
        </div>
        <p className={css.keys}>{KEY_GUIDE}</p>
      </div>
    </div>
  );
}

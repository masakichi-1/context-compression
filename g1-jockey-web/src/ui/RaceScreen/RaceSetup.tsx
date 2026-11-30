import { useEffect, useMemo, useState } from 'react';
import { TILT_ANGLES, loadControls, saveControls, type ControlSettings } from '../../controller/ControlSettings';
import { CHARACTERS, charactersOf } from '../../horse/HorseCharacter';
import { Button, Chip, GateNumber, Panel, ScreenHeader, frameOf } from '../ds';
import { HorseProfile } from '../HorseProfile/HorseProfile';
import local from './setup.module.css';
import { DIFFICULTY_LABEL, type Difficulty } from '../../config/DifficultyConfig';
import { GOING_LABEL_JA, WEATHER_LABEL_JA, type Going, type Weather } from '../../core/Types';
import type { DataRepository } from '../../data/DataRepository';
import { horseRating } from '../../horse/HorseEntity';
import { jraVenues, loadVenue, venueRace } from '../../data/jraStore';
import type { GraphicsQuality } from '../../config/GraphicsConfig';
import { RaceCourse, type CourseData } from '../../racing/RaceCourse';
import { TrackGeometry } from '../../racing/TrackGeometry';
import type { BuiltCourse } from '../../racing/VenueLayout';
import { useApp } from '../appStore';
import css from '../screens.module.css';
import { STYLE_JA, aiJockeys, fieldHorses, playerJockeys, specFromSettings } from './raceData';

const DISTANCES = [1000, 1200, 1400, 1600, 1800, 2000, 2400, 3000];
const GOINGS: Going[] = ['firm', 'good', 'yielding', 'soft'];
const WEATHERS: (Weather | 'auto')[] = ['auto', 'sunny', 'cloudy', 'rain'];

/** Course facts for the panel: official numbers from the data, the shape and heights estimated. */
function courseFacts(c: CourseData, distance: number) {
  const g = new TrackGeometry(c.segments, c.direction, { origin: c.origin, open: c.open });
  const hs = c.elevation.map((p) => p.h);
  const start = c.starts?.find((s) => s.distance === distance);
  return {
    lap: g.length,
    straight: c.homeStraightLength,
    elevation: Math.max(...hs) - Math.min(...hs),
    width: c.widthRange ?? [c.width, c.width],
    direction: c.open ? '直線' : c.direction === 'left' ? '左回り' : '右回り',
    grass: c.surface === 'dirt' ? 'ダート' : c.grass === 'yoshiba' ? '洋芝' : '野芝',
    pocket: Boolean(start?.chute),
    open: Boolean(c.open),
  };
}

/** A small plan of the venue (course plane seen from above): every course, the chosen one bold, start and goal. */
function VenuePlan({ courses, selected, distance }: { courses: BuiltCourse[]; selected: CourseData; distance: number }) {
  const drawn = useMemo(() => {
    const base = courses.filter((c) => c.variant === 'A' || c.variant === '' || c.data.id === selected.id);
    const lines = base.map((c) => {
      const rc = new RaceCourse(c.data, 1, 'good');
      const pts: [number, number][] = [];
      for (let s = 0; s <= rc.geometry.length; s += 8) {
        const p = rc.geometry.pose(Math.min(s, rc.geometry.length - 1e-6), 0).position;
        pts.push([p.x, p.z]);
      }
      return { id: c.data.id, surface: c.data.surface, pts };
    });
    let race: RaceCourse | null = null;
    try {
      race = new RaceCourse(selected, distance, 'good');
    } catch {
      race = null;
    }
    const path: [number, number][] = [];
    if (race) {
      for (let x = 0; x <= distance; x += 10) {
        const p = race.worldPose(Math.min(x, distance), 0).position;
        path.push([p.x, p.z]);
      }
    }
    const all = [...lines.flatMap((l) => l.pts), ...path];
    const xs = all.map((p) => p[0]);
    const zs = all.map((p) => p[1]);
    const box = { x0: Math.min(...xs) - 30, x1: Math.max(...xs) + 30, z0: Math.min(...zs) - 30, z1: Math.max(...zs) + 30 };
    return { lines, path, box };
  }, [courses, selected, distance]);
  const { box } = drawn;
  const d = (pts: [number, number][]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const start = drawn.path[0];
  const goal = drawn.path[drawn.path.length - 1];
  return (
    <svg className={css.plan} viewBox={`${box.x0} ${box.z0} ${box.x1 - box.x0} ${box.z1 - box.z0}`} role="img" aria-label="コースの平面図（推定）" data-testid="venue-plan">
      {drawn.lines.map((l) => (
        <path key={l.id} d={d(l.pts)} fill="none" stroke={l.surface === 'turf' ? '#5f9e4f' : '#b48a5a'} strokeWidth={l.id === selected.id ? 10 : 6} opacity={0.55} />
      ))}
      {drawn.path.length > 1 && <path d={d(drawn.path)} fill="none" stroke="#d23c2c" strokeWidth={7} strokeLinejoin="round" />}
      {start && <circle cx={start[0]} cy={start[1]} r={14} fill="#ffffff" stroke="#d23c2c" strokeWidth={5} />}
      {goal && <circle cx={goal[0]} cy={goal[1]} r={14} fill="#d23c2c" />}
    </svg>
  );
}

export function RaceSetup({ repo }: { repo: DataRepository }) {
  const { settings, setSettings, go, requestRace } = useApp();
  const [controls, setControls] = useState<ControlSettings>(loadControls);
  const updateControls = (patch: Partial<ControlSettings>) => {
    const next = { ...controls, ...patch };
    setControls(next);
    saveControls(next);
  };
  const horses = fieldHorses(repo);
  const jockeys = playerJockeys(repo);
  const [venues, setVenues] = useState<{ id: string; name: string }[]>([]);
  const [venueCourses, setVenueCourses] = useState<BuiltCourse[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void jraVenues()
      .then((v) => live && setVenues(v.index.venues))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, []);

  // the chosen venue's courses (built on first use: the layouts are fitted in the browser)
  useEffect(() => {
    let live = true;
    setVenueCourses(null);
    if (!settings.venueId) return;
    setBusy('競馬場を読み込み中…');
    void loadVenue(settings.venueId)
      .then((v) => {
        if (!live) return;
        setVenueCourses(v.courses);
        setBusy(null);
        // keep the chosen course and distance if they belong to this venue, else the first ones
        const c = v.courses.find((x) => x.data.id === settings.courseId) ?? v.courses[0]!;
        const starts = c.data.starts?.map((s) => s.distance) ?? [];
        setSettings({ courseId: c.data.id, distance: starts.includes(settings.distance) ? settings.distance : (starts[0] ?? settings.distance) });
      })
      .catch((e: unknown) => {
        if (!live) return;
        setBusy(null);
        setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.venueId]);

  const courseList: CourseData[] = settings.venueId ? (venueCourses ?? []).map((c) => c.data) : repo.courses();
  const course = courseList.find((c) => c.id === settings.courseId) ?? null;
  const distances = settings.venueId ? (course?.starts?.map((s) => s.distance) ?? []) : DISTANCES;
  const facts = course && settings.venueId ? courseFacts(course, settings.distance) : null;

  const start = async () => {
    setError(null);
    try {
      if (settings.venueId) {
        setBusy('レースを準備中…');
        const r = await venueRace(repo, settings.venueId, settings.courseId);
        requestRace({ spec: specFromSettings(r.repo, settings, `race-${Date.now()}`), repo: r.repo, mode: 'quick', venue: r.venue });
      } else {
        requestRace(null); // a quick race from these settings
      }
      setBusy(null);
      go('race');
    } catch (e) {
      setBusy(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const ai = aiJockeys(repo);
  const jockeyOf = (i: number) => (i === settings.horseIndex ? (jockeys.find((j) => j.id === settings.jockeyId)?.name ?? 'あなた') : (ai[i % Math.max(1, ai.length)]?.name ?? '—'));
  // 人気: the horses in order of ability (the rating), ties by number
  const popularity = [...horses.keys()].sort((x, y) => horseRating(horses[y]!) - horseRating(horses[x]!) || x - y);
  const popOf = (i: number) => popularity.indexOf(i) + 1;
  const picked = horses[Math.min(horses.length - 1, Math.max(0, settings.horseIndex))];

  return (
    <main className={css.page}>
      <ScreenHeader
        eyebrow="Race card"
        title="レース設定"
        sub="コースと条件を決めて、騎乗する馬を出馬表から選びます。"
        actions={<Button variant="ghost" onClick={() => go('title')}>戻る</Button>}
      />
      <Panel eyebrow="Conditions" title="条件" aria-label="条件" i={0}>
        <div className={css.formGrid}>
          <label className={css.field}>
            競馬場
            <select
              value={settings.venueId ?? ''}
              onChange={(e) => {
                const v = e.target.value || null;
                setSettings(v ? { venueId: v } : { venueId: null, courseId: repo.courses()[0]!.id, distance: 2000 });
              }}
              data-testid="setup-venue"
            >
              {venues.map((v) => (
                <option key={v.id} value={v.id}>{v.name}</option>
              ))}
              <option value="">サンプルコース</option>
            </select>
          </label>
          <label className={css.field}>
            コース
            <select value={settings.courseId} onChange={(e) => {
              const c = courseList.find((x) => x.id === e.target.value);
              const starts = c?.starts?.map((s) => s.distance) ?? [];
              setSettings({ courseId: e.target.value, ...(settings.venueId && starts.length && !starts.includes(settings.distance) ? { distance: starts[0]! } : {}) });
            }} data-testid="setup-course">
              {courseList.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <label className={css.field}>
            距離
            <select value={settings.distance} onChange={(e) => setSettings({ distance: Number(e.target.value) })} data-testid="setup-distance">
              {distances.map((d) => (
                <option key={d} value={d}>{d}m</option>
              ))}
            </select>
          </label>
          <label className={css.field}>
            馬場
            <select value={settings.going} onChange={(e) => setSettings({ going: e.target.value as Going })}>
              {GOINGS.map((g) => (
                <option key={g} value={g}>{GOING_LABEL_JA[g]}</option>
              ))}
            </select>
          </label>
          <label className={css.field}>
            天候
            <select value={settings.weather} onChange={(e) => setSettings({ weather: e.target.value as Weather | 'auto' })} data-testid="setup-weather">
              {WEATHERS.map((w) => (
                <option key={w} value={w}>{w === 'auto' ? '馬場に合わせる' : WEATHER_LABEL_JA[w]}</option>
              ))}
            </select>
          </label>
          <label className={css.field}>
            騎手
            <select value={settings.jockeyId} onChange={(e) => setSettings({ jockeyId: e.target.value })}>
              {jockeys.map((j) => (
                <option key={j.id} value={j.id}>{j.name}</option>
              ))}
            </select>
          </label>
          <label className={css.field}>
            難易度
            <select value={settings.difficulty} onChange={(e) => setSettings({ difficulty: e.target.value as Difficulty })} data-testid="setup-difficulty">
              {(Object.keys(DIFFICULTY_LABEL) as Difficulty[]).map((d) => (
                <option key={d} value={d}>{DIFFICULTY_LABEL[d]}</option>
              ))}
            </select>
          </label>
          <label className={css.field}>
            画質
            <select value={settings.quality} onChange={(e) => setSettings({ quality: e.target.value as GraphicsQuality })} data-testid="setup-quality">
              <option value="low">低</option>
              <option value="medium">中</option>
              <option value="high">高</option>
            </select>
          </label>
        </div>
      </Panel>
      {settings.venueId && course && facts && venueCourses && (
        <Panel eyebrow="Course" title="コース情報" aria-label="コース情報" data-testid="course-info" i={1}>
          <div className={css.courseInfo}>
            <VenuePlan courses={venueCourses} selected={course} distance={settings.distance} />
            <dl>
              <dt>コース</dt>
              <dd>{course.name}（{facts.direction}・{facts.grass}）</dd>
              {!facts.open && (
                <>
                  <dt>一周</dt>
                  <dd>{facts.lap.toFixed(1)}m</dd>
                </>
              )}
              <dt>直線</dt>
              <dd>{facts.straight.toFixed(1)}m</dd>
              <dt>高低差</dt>
              <dd>{facts.elevation.toFixed(1)}m</dd>
              <dt>幅員</dt>
              <dd>{facts.width[0] === facts.width[1] ? `${facts.width[0]}m` : `${facts.width[0]}〜${facts.width[1]}m`}</dd>
              <dt>発走</dt>
              <dd>{facts.pocket ? 'ポケット（引き込み線）から' : 'コース上から'}</dd>
            </dl>
            <p className={css.note}>
              一周・直線・幅員・発走距離は JRA 公式の値。コースの形・標高の推移・ポケット・施設は公式の図などからの推定です。赤い線がこの距離の道のり（○発走・●ゴール）。
            </p>
          </div>
        </Panel>
      )}
      <div className={local.cols}>
        <Panel eyebrow="Field" title="出馬表" aria-label="騎乗馬" i={2} actions={<Chip>{horses.length}頭立て</Chip>}>
          <div className={local.scroll}>
            <table className={local.field}>
              <thead>
                <tr>
                  <th>枠</th>
                  <th>番</th>
                  <th>馬名</th>
                  <th className={local.hideSm}>騎手</th>
                  <th>脚質</th>
                  <th>能力</th>
                  <th title="能力順（レーティングの高い順）">人気</th>
                  <th className={local.hideSm}>個性</th>
                </tr>
              </thead>
              <tbody>
                {horses.map((h, i) => (
                  <tr
                    key={h.id}
                    className={local.row}
                    style={{ ['--i' as string]: i } as React.CSSProperties}
                    role="button"
                    tabIndex={0}
                    aria-pressed={settings.horseIndex === i}
                    aria-label={`${i + 1}番 ${h.name}`}
                    onClick={() => setSettings({ horseIndex: i })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSettings({ horseIndex: i });
                      }
                    }}
                  >
                    <td><GateNumber n={frameOf(i + 1, horses.length)} frame={frameOf(i + 1, horses.length)} /></td>
                    <td className={local.num}>{i + 1}</td>
                    <td className={local.horse}>{h.name}</td>
                    <td className={local.hideSm}>{jockeyOf(i)}</td>
                    <td>{STYLE_JA[h.aptitudes.runningStyle]}</td>
                    <td className={local.num}>{horseRating(h)}</td>
                    <td className={local.pop}>{popOf(i)}</td>
                    <td className={local.hideSm}>
                      <span className={local.tags}>
                        {charactersOf(h).slice(0, 1).map((id) => (
                          <Chip key={id}>{CHARACTERS[id].name}</Chip>
                        ))}
                        {charactersOf(h).length > 1 && <Chip>+{charactersOf(h).length - 1}</Chip>}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        {picked && (
          <Panel eyebrow="Profile" title="騎乗馬" i={3} className={local.sticky}>
            <HorseProfile horse={picked} />
          </Panel>
        )}
      </div>
      {busy && <p role="status" className={local.status}>{busy}</p>}
      {error && <p role="alert">{error}</p>}
      <Panel eyebrow="Controls" title="スマホの傾き操作" i={4}>
        <div className={css.formGrid}>
          <label className={css.field}>
            感度（横画面で、右へ傾けると右へ／左へ傾けると左へ）
            <select value={controls.tiltAngle} onChange={(e) => updateControls({ tiltAngle: Number(e.target.value) })} data-testid="setup-tilt-angle">
              {TILT_ANGLES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className={css.field}>
            傾きの向き
            <select value={controls.tiltInvert ? 'inv' : 'std'} onChange={(e) => updateControls({ tiltInvert: e.target.value === 'inv' })} data-testid="setup-tilt-invert">
              <option value="std">標準（右へ傾けると右へ）</option>
              <option value="inv">逆（右へ傾けると左へ）</option>
            </select>
          </label>
          <label className={css.field}>
            傾き操作
            <select value={controls.tiltAuto ? 'on' : 'off'} onChange={(e) => updateControls({ tiltAuto: e.target.value === 'on' })} data-testid="setup-tilt-auto">
              <option value="off">レース中にボタンでオンにする</option>
              <option value="on">最初からオン（Android）</option>
            </select>
          </label>
        </div>
      </Panel>
      <div className={local.actions}>
        <Button variant="primary" size="lg" onClick={() => void start()} disabled={Boolean(busy) || (Boolean(settings.venueId) && !course)} data-testid="setup-start">
          出走する
        </Button>
        <Button variant="secondary" size="lg" onClick={() => go('title')}>戻る</Button>
      </div>
    </main>
  );
}

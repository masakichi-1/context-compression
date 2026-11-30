import { useEffect, useMemo, useState } from 'react';
import { FEEDBACK_MODES, type FeedbackMode } from '../feedback';
import { COMMENTARY_MODES, type CommentaryMode } from './Commentary';
import { TILT_ANGLES, loadControls, saveControls, type ControlSettings } from '../../controller/ControlSettings';
import { Button, Chip, GateNumber, Icon, Panel, ScreenHeader, frameOf } from '../ds';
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


/** One setting: its name, the control, and a line saying what it does. */
function Field({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <label className={css.field}>
      <span className={local.fieldName}>{label}</span>
      {children}
      <span className={local.hint}>{hint}</span>
    </label>
  );
}

const DIFFICULTY_HINT: Record<Difficulty, string> = {
  beginner: 'スタミナを%で表示し、騎乗のヒントも出ます。はじめての人向け。',
  standard: 'スタミナを%で表示し、騎乗のヒントも出ます。',
  expert: 'スタミナは5段階の目安だけ。ヒントも出ません。手応えの円で読みます。',
};

function seenHowto(): boolean {
  try {
    return localStorage.getItem('g1jw.seenHowto') === '1';
  } catch {
    return false;
  }
}

/** 遊び方: the three stances, the whip, steering and the 手応え dial, in a few lines. Open the first time. */
function HowTo() {
  const [open, setOpen] = useState(() => !seenHowto());
  return (
    <details
      className={local.howto}
      open={open}
      onToggle={(e) => {
        const o = (e.currentTarget as HTMLDetailsElement).open;
        setOpen(o);
        if (!o) {
          try {
            localStorage.setItem('g1jw.seenHowto', '1');
          } catch {
            /* no storage: it opens again next time */
          }
        }
      }}
      data-testid="setup-howto"
    >
      <summary>遊び方（レース中の操作）</summary>
      <div className={local.howtoGrid}>
        <div>
          <h3>姿勢の3つ</h3>
          <ul>
            <li><b>追う</b> 脚を使って加速します。スタミナを使います。</li>
            <li><b>馬なり</b> 馬の走るままに任せます。基本はこれ。</li>
            <li><b>抑える</b> 手綱を引いて脚をためます。折り合いを取るときに。</li>
          </ul>
        </div>
        <div>
          <h3>ムチと進路</h3>
          <ul>
            <li><b>ムチ</b> 押すと一発。最後の伸びに。使いすぎると馬が嫌がります。（スペースキー）</li>
            <li><b>← 左 / 右 →</b> 押している間だけ寄ります。離すと AI が進路を取ります。（矢印キー）</li>
            <li>スマホは横画面で傾けても左右に動けます。</li>
          </ul>
        </div>
        <div>
          <h3>手応えの円と数字</h3>
          <ul>
            <li><b>外側の円弧</b> 余力。減るほどスタミナが残っていません。</li>
            <li><b>内側の円</b> 馬の反応。大きいほどよく伸びます。</li>
            <li><b>円の揺れ</b> 馬が行きたがっています。「抑える」で静まります。</li>
            <li>勝つには、直線まで余力を残して、最後に使うことです。</li>
          </ul>
        </div>
      </div>
    </details>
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
       
        title="レース設定"
        sub="コースと条件を決めて、騎乗する馬を出馬表から選びます。"
        actions={<Button variant="ghost" onClick={() => go('title')}>戻る</Button>}
      />
      <HowTo />
      <Panel title="1　どこを走る？" aria-label="条件" i={0}>
        <div className={css.formGrid}>
          <Field label="競馬場" hint="JRA の10場から。サンプルは練習用の簡単なコース。">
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
          </Field>
          <Field label="コース" hint="芝かダートか、内回りか外回りか。">
            <select value={settings.courseId} onChange={(e) => {
              const c = courseList.find((x) => x.id === e.target.value);
              const starts = c?.starts?.map((s) => s.distance) ?? [];
              setSettings({ courseId: e.target.value, ...(settings.venueId && starts.length && !starts.includes(settings.distance) ? { distance: starts[0]! } : {}) });
            }} data-testid="setup-course">
              {courseList.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </Field>
          <Field label="距離" hint="短いほど先行有利。長いほどスタミナの配分が大事。">
            <select value={settings.distance} onChange={(e) => setSettings({ distance: Number(e.target.value) })} data-testid="setup-distance">
              {distances.map((d) => (
                <option key={d} value={d}>{d}m</option>
              ))}
            </select>
          </Field>
        </div>
      </Panel>
      <Panel tone="quiet" title="2　当日の状態" i={0}>
        <div className={css.formGrid}>
          <Field label="馬場" hint="重くなるほど時計がかかり、スタミナを使います。">
            <select value={settings.going} onChange={(e) => setSettings({ going: e.target.value as Going })}>
              {GOINGS.map((g) => (
                <option key={g} value={g}>{GOING_LABEL_JA[g]}</option>
              ))}
            </select>
          </Field>
          <Field label="天候" hint="雨は馬場を重くし、見通しも悪くなります。">
            <select value={settings.weather} onChange={(e) => setSettings({ weather: e.target.value as Weather | 'auto' })} data-testid="setup-weather">
              {WEATHERS.map((w) => (
                <option key={w} value={w}>{w === 'auto' ? '馬場に合わせる' : WEATHER_LABEL_JA[w]}</option>
              ))}
            </select>
          </Field>
        </div>
      </Panel>
      <Panel tone="quiet" title="3　あなたの設定" i={0}>
        <div className={css.formGrid}>
          <Field label="騎手" hint="あなたが乗る騎手。馬には下の出馬表で乗り替わります。">
            <select value={settings.jockeyId} onChange={(e) => setSettings({ jockeyId: e.target.value })}>
              {jockeys.map((j) => (
                <option key={j.id} value={j.id}>{j.name}</option>
              ))}
            </select>
          </Field>
          <Field label="難易度" hint={DIFFICULTY_HINT[settings.difficulty]}>
            <select value={settings.difficulty} onChange={(e) => setSettings({ difficulty: e.target.value as Difficulty })} data-testid="setup-difficulty">
              {(Object.keys(DIFFICULTY_LABEL) as Difficulty[]).map((d) => (
                <option key={d} value={d}>{DIFFICULTY_LABEL[d]}</option>
              ))}
            </select>
          </Field>
          <Field label="実況" hint="レース中に、先頭や直線の様子を一言ずつ伝えます。「声」は端末の読み上げ機能を使います。">
            <select value={controls.commentary} onChange={(e) => updateControls({ commentary: e.target.value as CommentaryMode })} data-testid="setup-commentary">
              {COMMENTARY_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="画質" hint="動きが重いときは「低」にします。">
            <select value={settings.quality} onChange={(e) => setSettings({ quality: e.target.value as GraphicsQuality })} data-testid="setup-quality">
              <option value="low">低</option>
              <option value="medium">中</option>
              <option value="high">高</option>
            </select>
          </Field>
        </div>
      </Panel>
      {settings.venueId && course && facts && venueCourses && (
        <Panel title="コース情報" aria-label="コース情報" data-testid="course-info" i={1}>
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
        <Panel tone="feature" title="出馬表" aria-label="騎乗馬" i={2} actions={<Chip>{horses.length}頭立て</Chip>}>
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        {picked && (
          <Panel tone="feature" title="騎乗馬" i={3} className={local.sticky}>
            <HorseProfile horse={picked} />
          </Panel>
        )}
      </div>
      {busy && <p role="status" className={local.status}>{busy}</p>}
      {error && <p role="alert">{error}</p>}
      <Panel tone="quiet" title="スマホの操作（あとから変えられます）" i={4}>
        <details className={local.adv}>
        <summary>傾き操作と効果音の設定を開く</summary>
        <div className={css.formGrid}>
          <label className={css.field}>
            感度（小さいほど少し傾けるだけで動きます）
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
            ボタンと出来事の画面演出・効果音（接触・ムチ・スタート・ゴール）
            <select value={controls.feedback} onChange={(e) => updateControls({ feedback: e.target.value as FeedbackMode })} data-testid="setup-feedback">
              {FEEDBACK_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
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
        </details>
      </Panel>
      <div className={local.actions}>
        <p className={local.summary} data-testid="setup-summary">
          <b>{picked?.name ?? '—'}</b> に乗って、{venues.find((v) => v.id === settings.venueId)?.name ?? 'サンプル'} {settings.distance}m を走ります。
        </p>
        <Button variant="primary" size="lg" onClick={() => void start()} disabled={Boolean(busy) || (Boolean(settings.venueId) && !course)} data-testid="setup-start">
          <Icon name="horseshoe" size={22} />
          出走する
        </Button>
        <Button variant="secondary" size="lg" onClick={() => go('title')}>戻る</Button>
      </div>
    </main>
  );
}

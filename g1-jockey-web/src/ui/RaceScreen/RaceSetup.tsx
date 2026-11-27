import { DIFFICULTY_LABEL, type Difficulty } from '../../config/DifficultyConfig';
import { GOING_LABEL_JA, type Going } from '../../core/Types';
import type { DataRepository } from '../../data/DataRepository';
import type { GraphicsQuality } from '../../config/GraphicsConfig';
import { useApp } from '../appStore';
import css from '../screens.module.css';
import { STYLE_JA, fieldHorses, playerJockeys } from './raceData';

const DISTANCES = [1000, 1200, 1400, 1600, 1800, 2000, 2400, 3000];
const GOINGS: Going[] = ['firm', 'good', 'yielding', 'soft'];

export function RaceSetup({ repo }: { repo: DataRepository }) {
  const { settings, setSettings, go, requestRace } = useApp();
  const horses = fieldHorses(repo);
  const jockeys = playerJockeys(repo);
  return (
    <main className={css.page}>
      <h1>レース設定</h1>
      <section className={`${css.panel} ${css.formGrid}`} aria-label="条件">
        <label className={css.field}>
          コース
          <select value={settings.courseId} onChange={(e) => setSettings({ courseId: e.target.value })}>
            {repo.courses().map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className={css.field}>
          距離
          <select value={settings.distance} onChange={(e) => setSettings({ distance: Number(e.target.value) })} data-testid="setup-distance">
            {DISTANCES.map((d) => (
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
      </section>
      <section aria-label="騎乗馬">
        <h2>騎乗馬</h2>
        <div className={css.horseList}>
          {horses.map((h, i) => (
            <button key={h.id} className={css.horseCard} aria-pressed={settings.horseIndex === i} onClick={() => setSettings({ horseIndex: i })}>
              <strong>{i + 1}番 {h.name}</strong>
              <small>
                {STYLE_JA[h.aptitudes.runningStyle]} ・ 気性 {h.abilities.temperament >= 65 ? '荒い' : h.abilities.temperament >= 40 ? '普通' : '穏やか'} ・
                スピード {h.abilities.speed} ・ 持久力 {h.abilities.endurance} ・ 瞬発力 {h.abilities.burst}
              </small>
            </button>
          ))}
        </div>
      </section>
      <div className={css.row}>
        <button
          className={css.primary}
          onClick={() => {
            requestRace(null); // a quick race from these settings
            go('race');
          }}
          data-testid="setup-start"
        >
          出走する
        </button>
        <button className={css.secondary} onClick={() => go('title')}>戻る</button>
      </div>
    </main>
  );
}

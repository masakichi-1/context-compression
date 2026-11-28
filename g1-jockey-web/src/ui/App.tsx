import { Suspense, lazy, useEffect, useState } from 'react';
import { DataRepository } from '../data/DataRepository';
import { useApp } from './appStore';
import { TitleScreen } from './TitleScreen/TitleScreen';
import { RaceSetup } from './RaceScreen/RaceSetup';
import { ResultScreen } from './ResultScreen/ResultScreen';
import { PhysicsLab } from './DevTools/PhysicsLab';
import { CareerScreen } from './CareerScreen/CareerScreen';
import { CareerStart } from './CareerScreen/CareerStart';
import { WorldScreen } from './WorldScreen/WorldScreen';
import css from './screens.module.css';

// Three.js is only downloaded for the 3D screens.
const RaceScreen = lazy(() => import('./RaceScreen/RaceScreen').then((m) => ({ default: m.RaceScreen })));
const ReplayScreen = lazy(() => import('./ResultScreen/ReplayScreen').then((m) => ({ default: m.ReplayScreen })));

export function App() {
  const screen = useApp((s) => s.screen);
  const go = useApp((s) => s.go);
  const [repo, setRepo] = useState<DataRepository | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    DataRepository.load(`${import.meta.env.BASE_URL}data/`)
      .then(setRepo)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  if (screen === 'dev') {
    return (
      <>
        <div style={{ padding: '8px 16px' }}>
          <button className={css.secondary} onClick={() => go('title')}>← タイトルへ</button>
        </div>
        <PhysicsLab />
      </>
    );
  }
  if (error) return <main className={css.page}><p role="alert">データ読み込みエラー: {error}</p></main>;
  if (!repo) return <main className={css.page}><p>読み込み中…</p></main>;
  const loading = <main className={css.page}><p>3D描画を読み込み中…</p></main>;
  switch (screen) {
    case 'title':
      return <TitleScreen />;
    case 'setup':
      return <RaceSetup repo={repo} />;
    case 'race':
      return <Suspense fallback={loading}><RaceScreen repo={repo} /></Suspense>;
    case 'result':
      return <ResultScreen repo={repo} />;
    case 'replay':
      return <Suspense fallback={loading}><ReplayScreen repo={repo} /></Suspense>;
    case 'careerStart':
      return <CareerStart repo={repo} />;
    case 'career':
      return <CareerScreen />;
    case 'world':
      return <WorldScreen />;
  }
}

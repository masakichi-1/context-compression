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
import shell from './shell.module.css';
import { Icon, ToastHost, type IconName } from './ds';

// Three.js is only downloaded for the 3D screens.
const RaceScreen = lazy(() => import('./RaceScreen/RaceScreen').then((m) => ({ default: m.RaceScreen })));
const ReplayScreen = lazy(() => import('./ResultScreen/ReplayScreen').then((m) => ({ default: m.ReplayScreen })));

/** The top bar of the screens that are not the race: the brand and where to go (the race itself has its own bar). */
function TopBar() {
  const screen = useApp((s) => s.screen);
  const go = useApp((s) => s.go);
  const career = useApp((s) => s.career);
  const items: { label: string; icon: IconName; to: () => void; on: boolean }[] = [
    { label: 'メニュー', icon: 'flag', to: () => go('title'), on: screen === 'title' },
    { label: 'レース', icon: 'horseshoe', to: () => go('setup'), on: screen === 'setup' || screen === 'result' },
    { label: 'キャリア', icon: 'trophy', to: () => go(career ? 'career' : 'careerStart'), on: screen === 'career' || screen === 'careerStart' },
    { label: '競馬の世界', icon: 'globe', to: () => go('world'), on: screen === 'world' },
  ];
  return (
    <header className={shell.bar}>
      <button className={shell.brand} onClick={() => go('title')} aria-label="メニューへ">
        <b>G1</b>Jockey
      </button>
      <nav className={shell.nav} aria-label="画面">
        {items.map((it) => (
          <button key={it.label} className={shell.link} aria-current={it.on ? 'page' : undefined} onClick={it.to}>
            <Icon name={it.icon} size={17} />
            {it.label}
          </button>
        ))}
      </nav>
    </header>
  );
}

const NO_BAR = new Set(['race', 'replay', 'dev']);

export function App() {
  return (
    <>
      <Screens />
      <ToastHost />
    </>
  );
}

function Screens() {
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
  const page = renderScreen(repo);
  return NO_BAR.has(screen) ? page : (
    <>
      <TopBar />
      {page}
    </>
  );

  function renderScreen(repo: DataRepository) {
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
}

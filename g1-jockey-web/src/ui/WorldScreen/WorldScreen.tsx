import { useEffect, useRef, useState } from 'react';
import { VENUE_JA } from '../../career/ProgramCalendar';
import { CENTER_LABEL } from '../../world/People';
import type { WorldMode, YearLog } from '../../world/World';
import type { WorldCommand, WorldRequest, WorldResponse, WorldView } from '../../world/worldWorker';
import { useApp } from '../appStore';
import { Button, Chip, Panel, ScreenHeader, Stat } from '../ds';
import css from '../screens.module.css';

const MODE_LABEL: Record<WorldMode, string> = { historical: '史実モード', if: 'IF モード' };
const CLASS_JA: [keyof YearLog['classes'], string][] = [
  ['newcomer', '未出走'], ['maiden', '未勝利'], ['win1', '1勝'], ['win2', '2勝'], ['win3', '3勝'], ['open', 'オープン'],
];

/**
 * The racing world year by year (Phase 10-C): every race of 2000–2026 run by the world simulation,
 * in historical mode (each GI to its real winner) or IF mode (nothing fixed). The two are separate
 * worlds and separate saves.
 */
export function WorldScreen() {
  const go = useApp((s) => s.go);
  const worker = useRef<Worker | null>(null);
  const [mode, setMode] = useState<WorldMode>('historical');
  const [view, setView] = useState<WorldView | null>(null);
  const [busy, setBusy] = useState<string | null>('保存された世界を探しています…');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [year, setYear] = useState<number | null>(null);

  useEffect(() => {
    const w = new Worker(new URL('../../world/worldWorker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e: MessageEvent<WorldResponse>) => {
      const m = e.data;
      if (m.type === 'progress') setBusy(m.text);
      else if (m.type === 'error') {
        setError(m.message);
        setBusy(null);
      } else if (m.type === 'none') {
        setView(null);
        setBusy(null);
      } else {
        setView(m.view);
        setSaved(m.saved);
        if (m.saved) setBusy(null);
        setYear(m.view.logs.at(-1)?.year ?? null);
      }
    };
    return () => w.terminate();
  }, []);

  const send = (r: WorldCommand) => {
    setError(null);
    setBusy('準備しています…');
    worker.current?.postMessage({ ...r, dataUrl: new URL(`${import.meta.env.BASE_URL}data/`, location.href).href } as WorldRequest);
  };
  useEffect(() => {
    if (worker.current) send({ type: 'load', mode });
  }, [mode]);

  const log = view?.logs.find((l) => l.year === year) ?? null;
  const person = (id: string) => view?.people[id];
  const who = (id: string) => {
    const p = person(id);
    return p ? `${p.name}（${CENTER_LABEL[p.center]}）` : id;
  };

  return (
    <main className={css.page}>
      <ScreenHeader
        eyebrow="World"
        title="競馬の世界 2000–2026"
        sub="2026 年の番組をひな形に、全クラスの全競走を毎年走らせる。騎手・調教師・一般馬は架空、GⅠ 勝ち馬だけが史実馬。史実モードでは GⅠ を実際の勝ち馬が勝ち、IF モードでは何も決まっていない。"
        actions={<Button variant="ghost" onClick={() => go('title')}>← タイトルへ</Button>}
      />
      <Panel eyebrow="Simulation" title="世界の設定" i={0}>
        <div className={css.row}>
          {(['historical', 'if'] as const).map((m) => (
            <Button key={m} variant={m === mode ? 'primary' : 'secondary'} aria-pressed={m === mode} disabled={!!busy} onClick={() => setMode(m)} data-testid={`world-mode-${m}`}>
              {MODE_LABEL[m]}
            </Button>
          ))}
        </div>
        <div className={css.row} style={{ marginTop: 8 }}>
          <Button variant={view ? 'secondary' : 'primary'} disabled={!!busy} onClick={() => send({ type: 'create', mode, seed: `w${Date.now().toString(36)}` })} data-testid="world-new">
            {view ? '作り直す' : '新しい世界を作る'}
          </Button>
          {view && view.year <= 2026 && (
            <>
              <Button variant="primary" disabled={!!busy} onClick={() => send({ type: 'run', years: 1 })} data-testid="world-run-1">
                {view.year}年を走らせる
              </Button>
              <Button disabled={!!busy} onClick={() => send({ type: 'run', years: 30, until: 2026 })} data-testid="world-run-all">
                2026年まで
              </Button>
            </>
          )}
        </div>
        <p className={css.note} data-testid="world-status" role="status">
          {busy ?? (view ? `${MODE_LABEL[view.mode]} ・ 現役 ${view.horses.toLocaleString()} 頭 ・ ${view.logs.length ? `${view.logs.at(-1)!.year}年まで` : 'まだ走らせていません'}${saved ? ' ・ 保存済み' : ''}` : 'このモードの世界はまだありません。')}
        </p>
        {error && <p role="alert">{error}</p>}
      </Panel>

      {view && view.logs.length > 0 && (
        <Panel eyebrow="Years" title="年を選ぶ" i={1}>
          <div className={css.row}>
            {view.logs.map((l) => (
              <Button key={l.year} size="sm" variant={l.year === year ? 'primary' : 'secondary'} onClick={() => setYear(l.year)}>
                {l.year}
              </Button>
            ))}
          </div>
        </Panel>
      )}

      {log && (
        <>
          <Panel eyebrow="Season" title={`${log.year}年`} aria-label="年のまとめ" i={2}>
            <div className={css.formGrid}>
              <Stat label="競走" value={log.races.toLocaleString()} size="lg" />
              <Stat label="平均頭数" value={(log.starts / log.races).toFixed(1)} unit="頭" size="lg" />
              <Stat label="除外のあった競走" value={log.oversubscribed} size="lg" />
              <Stat label="デビュー" value={log.debuts.toLocaleString()} unit="頭" size="lg" />
              <Stat label="引退" value={log.retired.toLocaleString()} unit="頭" size="lg" />
              {log.demoted > 0 && <Stat label="降級" value={log.demoted} unit="頭" size="lg" />}
            </div>
            <div className={css.row} style={{ marginTop: 14, gap: 8 }}>
              {CLASS_JA.map(([k, ja]) => (
                <Chip key={k}>
                  {ja} {log.classes[k].toLocaleString()}
                </Chip>
              ))}
            </div>
          </Panel>
          <Panel eyebrow="Grade 1" title="GⅠ" aria-label="GⅠ" i={3}>
            <div className={css.scroll}>
              <table className={css.table} data-testid="world-g1">
                <thead>
                  <tr><th>日付</th><th>競走</th><th>場・距離</th><th>1着</th><th>騎手</th><th>調教師</th><th>2着</th><th>3着</th></tr>
                </thead>
                <tbody>
                  {log.graded
                    .filter((g) => g.grade === 'G1' || g.grade === 'JG1')
                    .map((g) => (
                      <tr key={g.raceId}>
                        <td>{g.date.slice(5)}</td>
                        <td>{g.name}</td>
                        <td>{VENUE_JA[g.venue] ?? g.venue} {g.surface === 'turf' ? '芝' : g.surface === 'dirt' ? 'ダ' : '障'}{g.distance}</td>
                        <td>
                          <strong>{g.top[0]?.horseName}</strong>
                          {g.top[0]?.real ? ' ★' : ''}
                        </td>
                        <td>{g.top[0] ? who(g.top[0].jockeyId) : ''}</td>
                        <td>{g.top[0] && g.top[0].trainerId !== 'overseas' ? who(g.top[0].trainerId) : '海外'}</td>
                        <td>{g.top[1]?.horseName}{g.top[1]?.real ? ' ★' : ''}</td>
                        <td>{g.top[2]?.horseName}{g.top[2]?.real ? ' ★' : ''}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <p className={css.note}>★ 史実馬（2000〜2026 年の実在の GⅠ 勝ち馬）。騎手・調教師はすべて架空。</p>
          </Panel>
          <Panel eyebrow="Leading" title="リーディング" aria-label="リーディング" i={4}>
            <div className={css.formGrid}>
              <table className={css.table}>
                <thead><tr><th>騎手</th><th>勝</th><th>騎乗</th></tr></thead>
                <tbody>
                  {log.leaders.jockeys.map((j) => (
                    <tr key={j.id}><td>{who(j.id)}</td><td>{j.wins}</td><td>{j.rides}</td></tr>
                  ))}
                </tbody>
              </table>
              <table className={css.table}>
                <thead><tr><th>調教師</th><th>勝</th></tr></thead>
                <tbody>
                  {log.leaders.trainers.map((t) => (
                    <tr key={t.id}><td>{who(t.id)}</td><td>{t.wins}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </main>
  );
}

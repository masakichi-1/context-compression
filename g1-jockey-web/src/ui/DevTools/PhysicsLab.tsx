import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { GOING_LABEL_JA, type Going } from '../../core/Types';
import { DataRepository } from '../../data/DataRepository';
import { RidingPlans, runSolo, type SoloRunResult } from '../../simulation/SoloRun';
import { useLabStore, type LabPlan } from './labStore';
import css from './PhysicsLab.module.css';
import { RaceTest } from './RaceTest';
import { RideTest } from './RideTest';

// Three.js (~700 KB) is only downloaded when the 3D view is opened.
const Race3D = lazy(() => import('./Race3D').then((m) => ({ default: m.Race3D })));
const ModelViewer = lazy(() => import('./ModelViewer').then((m) => ({ default: m.ModelViewer })));

const GOINGS: Going[] = ['firm', 'good', 'yielding', 'soft'];
const DISTANCES = [1000, 1200, 1400, 1600, 1800, 2000, 2400, 2500, 3000, 3200];

const fmtTime = (t: number) =>
  Number.isFinite(t) ? `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}` : '—';

/**
 * 開発用 物理検証ビュー (Phase 1).
 * Runs one horse alone with scripted riding plans. Not the game: no opponents,
 * no player input, no 3D (those are Phases 2–5).
 */
export function PhysicsLab() {
  const [repo, setRepo] = useState<DataRepository | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'race3d' | 'race' | 'ride' | 'plans' | 'model'>('race3d');
  const st = useLabStore();

  useEffect(() => {
    DataRepository.load(`${import.meta.env.BASE_URL}data/`)
      .then(setRepo)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const results = useMemo(() => {
    if (!repo || tab !== 'plans') return null;
    const horse = repo.horse(st.horseId);
    const course = repo.course(st.courseId);
    return st.plans.map((p) => ({
      plan: p,
      result: runSolo({
        horse,
        course,
        distance: st.distance,
        going: st.going,
        plan: RidingPlans.holdThenKick(p.cruise, p.kickAt),
        sampleEvery: 60,
      }),
    }));
  }, [repo, tab, st.horseId, st.courseId, st.distance, st.going, st.plans]);

  return (
    <main className={css.page}>
      <h1 className={css.title}>G1 JOCKEY WEB</h1>
      <p className={css.sub}>開発用ビュー（Phase 4：3D描画）</p>
      <div className={css.notice} role="note">
        開発用ツールです。3Dの馬・騎手は図形を組み合わせた仮モデルです。本番のHUD・レース画面（Phase 5）、キャリア（Phase 6）は未実装です。
        馬・コース・騎手は開発用サンプルデータ（架空）です。
      </div>
      {error && <p className={css.error} role="alert">データ読み込みエラー: {error}</p>}
      {!repo && !error && <p>データ読み込み中…</p>}
      {repo && (
        <>
          <details className={css.settings} open={tab === 'plans' || undefined}>
            <summary>レース条件（馬・コース・距離・馬場）</summary>
          <div className={css.grid}>
            <label className={css.field}>
              馬
              <select value={st.horseId} onChange={(e) => st.set({ horseId: e.target.value })} data-testid="horse-select">
                {repo.horses().map((h) => (
                  <option key={h.id} value={h.id}>{h.name}</option>
                ))}
              </select>
            </label>
            <label className={css.field}>
              コース
              <select value={st.courseId} onChange={(e) => st.set({ courseId: e.target.value })}>
                {repo.courses().map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <label className={css.field}>
              距離
              <select value={st.distance} onChange={(e) => st.set({ distance: Number(e.target.value) })} data-testid="distance-select">
                {DISTANCES.map((d) => (
                  <option key={d} value={d}>{d}m</option>
                ))}
              </select>
            </label>
            <label className={css.field}>
              馬場
              <select value={st.going} onChange={(e) => st.set({ going: e.target.value as Going })}>
                {GOINGS.map((g) => (
                  <option key={g} value={g}>{GOING_LABEL_JA[g]}</option>
                ))}
              </select>
            </label>
          </div>
          </details>
          <div className={css.tabs} role="tablist">
            <button role="tab" aria-selected={tab === 'race3d'} className={css.btn} onClick={() => setTab('race3d')}>3Dレース</button>
            <button role="tab" aria-selected={tab === 'model'} className={css.btn} onClick={() => setTab('model')}>モデル確認</button>
            <button role="tab" aria-selected={tab === 'race'} className={css.btn} onClick={() => setTab('race')}>18頭レース（2D）</button>
            <button role="tab" aria-selected={tab === 'ride'} className={css.btn} onClick={() => setTab('ride')}>単走テスト</button>
            <button role="tab" aria-selected={tab === 'plans'} className={css.btn} onClick={() => setTab('plans')}>物理プラン比較（騎手なし）</button>
          </div>
          {tab === 'race3d' && (
            <Suspense fallback={<p>3D描画を読み込み中…</p>}>
              <Race3D repo={repo} courseId={st.courseId} distance={st.distance} going={st.going} />
            </Suspense>
          )}
          {tab === 'model' && (
            <Suspense fallback={<p>読み込み中…</p>}>
              <ModelViewer repo={repo} />
            </Suspense>
          )}
          {tab === 'race' && <RaceTest repo={repo} courseId={st.courseId} distance={st.distance} going={st.going} />}
          {tab === 'ride' && (
            <RideTest repo={repo} horseId={st.horseId} courseId={st.courseId} distance={st.distance} going={st.going} />
          )}
          {tab === 'plans' && results && <PlanTable results={results} distance={st.distance} />}
        </>
      )}
    </main>
  );
}

function PlanTable({ results, distance }: { results: { plan: LabPlan; result: SoloRunResult }[]; distance: number }) {
  const { updatePlan, addPlan, removePlan } = useLabStore();
  const bestTime = Math.min(...results.map((r) => r.result.finishTime));
  const lastSplit = (r: SoloRunResult, d: number) => {
    const s = r.splits.find((x) => x.distance === distance - d);
    return s ? r.finishTime - s.time : NaN;
  };
  return (
    <section className={css.panel} aria-label="騎乗プラン比較">
      <table className={css.table} data-testid="results-table">
        <thead>
          <tr>
            <th>騎乗プラン</th>
            <th>抑え（effort）</th>
            <th>仕掛け（残りm）</th>
            <th>走破タイム</th>
            <th>上がり3F</th>
            <th>ラスト1F</th>
            <th>最高速 m/s</th>
            <th>残スタミナ</th>
            <th>疲労</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {results.map(({ plan, result }, i) => (
            <tr key={plan.id}>
              <td>#{i + 1}</td>
              <td>
                <input
                  className={css.planInput}
                  type="number" min={0.5} max={1} step={0.01}
                  value={plan.cruise}
                  aria-label={`プラン${i + 1} 抑え`}
                  onChange={(e) => updatePlan(plan.id, { cruise: clampNum(e.target.valueAsNumber, 0.5, 1, plan.cruise) })}
                />
              </td>
              <td>
                <input
                  className={css.planInput}
                  type="number" min={0} max={distance} step={100}
                  value={plan.kickAt}
                  aria-label={`プラン${i + 1} 仕掛け`}
                  onChange={(e) => updatePlan(plan.id, { kickAt: clampNum(e.target.valueAsNumber, 0, 5000, plan.kickAt) })}
                />
              </td>
              <td className={result.finishTime === bestTime ? css.best : undefined}>{fmtTime(result.finishTime)}</td>
              <td>{lastSplit(result, 600).toFixed(1)}</td>
              <td>{lastSplit(result, 200).toFixed(1)}</td>
              <td>{result.maxSpeed.toFixed(2)}</td>
              <td>{(result.finalState.stamina * 100).toFixed(0)}%</td>
              <td>{(result.finalState.fatigue * 100).toFixed(0)}%</td>
              <td>
                <button className={css.btn} onClick={() => removePlan(plan.id)} aria-label={`プラン${i + 1} 削除`}>×</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        <button className={css.btn} onClick={addPlan}>＋ プラン追加</button>
      </p>
      <p style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
        effort 1.0 は「その時点で出せる最高速」。仕掛け地点で effort 1.0 に切り替えます。
      </p>
    </section>
  );
}

function clampNum(v: number, lo: number, hi: number, fallback: number): number {
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
}

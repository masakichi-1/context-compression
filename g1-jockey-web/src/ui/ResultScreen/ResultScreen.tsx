import type { DataRepository } from '../../data/DataRepository';
import { EVALUATION_LABEL } from '../../jockey/RidingEvaluation';
import { useApp } from '../appStore';
import { STYLE_JA } from '../RaceScreen/raceData';
import css from '../screens.module.css';

const fmt = (t: number) => (Number.isFinite(t) ? `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}` : '—');

/** Results and riding evaluation (spec §14). */
export function ResultScreen({ repo }: { repo: DataRepository }) {
  const { lastRace, go } = useApp();
  if (!lastRace) {
    return (
      <main className={css.page}>
        <p>まだレース結果がありません。</p>
        <button className={css.secondary} onClick={() => go('title')}>タイトルへ</button>
      </main>
    );
  }
  const { result, evaluation, replay } = lastRace;
  const me = result.runners.find((r) => r.external);
  const course = repo.course(replay.spec.courseId);
  return (
    <main className={css.page}>
      <h1>レース結果</h1>
      <p className={css.lead}>
        {course.name} {replay.spec.distance}m ・ 勝ちタイム {fmt(result.runners[0]!.time)} ・ 前半1000m {Number.isFinite(result.first1000) ? result.first1000.toFixed(1) : '—'}秒
      </p>
      {me && evaluation && (
        <section className={`${css.panel}`} aria-label="騎乗評価" data-testid="evaluation">
          <div className={css.row} style={{ alignItems: 'flex-end' }}>
            <div>
              <div className={css.note}>騎乗評価</div>
              <div className={css.grade} data-testid="eval-grade">{evaluation.grade}</div>
            </div>
            <div>
              <div style={{ fontSize: '1.4rem', fontWeight: 700 }} data-testid="my-place">
                {me.place}着 / {result.runners.length}頭
              </div>
              <div className={css.note}>総合 {evaluation.overall} 点（着順は評価に含めません）</div>
            </div>
          </div>
          <div style={{ display: 'grid', gap: 6, marginTop: 12 }}>
            {evaluation.items.map((it) => (
              <div key={it.key} className={css.evalItem}>
                <span>{EVALUATION_LABEL[it.key]}</span>
                <strong>{it.score}</strong>
                <div>
                  <div className={css.bar}>
                    <span style={{ width: `${it.score}%` }} />
                  </div>
                  <div className={css.note}>{it.comment}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      <section className={`${css.panel} ${css.scroll}`} aria-label="着順">
        <table className={css.table} data-testid="result-table">
          <thead>
            <tr>
              {['着', '馬番', '馬名', '脚質', 'タイム', '着差', '上がり3F', '通過', '距離ロス'].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.runners.map((x) => (
              <tr key={x.index} className={x.external ? css.me : undefined}>
                <td>{x.place}</td>
                <td>{x.gate}</td>
                <td>{x.horseName}{x.external ? '（あなた）' : ''}</td>
                <td>{STYLE_JA[x.runningStyle]}</td>
                <td>{fmt(x.time)}</td>
                <td>{x.margin}</td>
                <td>{Number.isFinite(x.last600) ? x.last600.toFixed(1) : '—'}</td>
                <td>{x.placeAt.join('-')}</td>
                <td>{x.extraDistance.toFixed(0)}m</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className={css.row}>
        <button className={css.primary} onClick={() => go('replay')} data-testid="to-replay">リプレイを見る</button>
        <button className={css.secondary} onClick={() => go('race')}>もう一度走る</button>
        <button className={css.secondary} onClick={() => go('setup')}>条件を変える</button>
        <button className={css.secondary} onClick={() => go('title')} data-testid="to-title">タイトルへ</button>
      </div>
    </main>
  );
}

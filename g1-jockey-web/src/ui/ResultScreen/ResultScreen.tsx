import type { DataRepository } from '../../data/DataRepository';
import { PhotoFinishPanel } from './PhotoFinishPanel';
import { isPhotoFinish } from '../../racing/PhotoFinish';
import { EVALUATION_LABEL } from '../../jockey/RidingEvaluation';
import type { RideOutcome } from '../../career/CareerManager';
import { ACHIEVEMENTS } from '../../career/AchievementManager';
import { useApp } from '../appStore';
import { STYLE_JA } from '../RaceScreen/raceData';
import css from '../screens.module.css';

const fmt = (t: number) => (Number.isFinite(t) ? `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}` : '—');

/** Results and riding evaluation (spec §14). */
export function ResultScreen({ repo }: { repo: DataRepository }) {
  const { lastRace, go, raceRequest } = useApp();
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
  const course = (lastRace.repo ?? repo).course(replay.spec.courseId);
  const isCareer = raceRequest?.mode === 'career';
  return (
    <main className={css.page}>
      <h1>レース結果</h1>
      {lastRace.title && <p className={css.lead}>{lastRace.title}</p>}
      {lastRace.career && <CareerOutcome o={lastRace.career} />}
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
      {(isPhotoFinish(result.runners) || new URLSearchParams(location.search).get('photo') === 'always') && <PhotoFinishPanel runners={result.runners} photoUrl={lastRace.photoUrl} />}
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
        {isCareer ? (
          <button className={css.primary} onClick={() => go('career')} data-testid="to-career">キャリアに戻る</button>
        ) : (
          <>
            <button className={css.secondary} onClick={() => go('race')}>もう一度走る</button>
            <button className={css.secondary} onClick={() => go('setup')}>条件を変える</button>
            <button className={css.secondary} onClick={() => go('title')} data-testid="to-title">タイトルへ</button>
          </>
        )}
      </div>
    </main>
  );
}

const SKILL_JA: Record<string, string> = { restraint: '抑え', pushing: '追い', whip: 'ムチ', balance: 'バランス', rhythm: 'リズム', perception: '察知' };

function CareerOutcome({ o }: { o: RideOutcome }) {
  const sign = (v: number) => (v > 0 ? `+${v}` : `${v}`);
  const grown = Object.keys(o.skillsAfter).filter((k) => o.skillsAfter[k as never] - o.skillsBefore[k as never] >= 0.01);
  return (
    <section className={css.panel} aria-label="キャリアへの影響" data-testid="career-outcome">
      <div className={css.row}>
        <span>調教師の信頼 <strong>{sign(o.trainerTrustDelta)}</strong></span>
        <span>馬主の信頼 <strong>{sign(o.ownerTrustDelta)}</strong></span>
        {o.instructionFollowed !== null && <span>指示: {o.instructionFollowed ? '守った' : '守れなかった'}</span>}
        {o.becameMainJockey && <strong>この馬の主戦騎手に指名された！</strong>}
        {o.lostMainJockey && <strong>主戦騎手を外された</strong>}
      </div>
      <p className={css.note}>
        技術の成長: {grown.map((k) => `${SKILL_JA[k]} ${o.skillsBefore[k as never] as number}→${(o.skillsAfter[k as never] as number).toFixed(1)}`).join(' ・ ') || 'なし'}
      </p>
      {o.newAchievements.length > 0 && <p>実績解除: {o.newAchievements.map((id) => ACHIEVEMENTS.find((a) => a.id === id)?.label ?? id).join('、')}</p>}
    </section>
  );
}

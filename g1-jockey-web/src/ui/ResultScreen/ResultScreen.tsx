import type { DataRepository } from '../../data/DataRepository';
import { PhotoFinishPanel } from './PhotoFinishPanel';
import { isPhotoFinish } from '../../racing/PhotoFinish';
import { EVALUATION_LABEL } from '../../jockey/RidingEvaluation';
import type { RideOutcome } from '../../career/CareerManager';
import { ACHIEVEMENTS } from '../../career/AchievementManager';
import { useApp } from '../appStore';
import { STYLE_JA } from '../RaceScreen/raceData';
import { Button, Chip, Icon, Meter, Panel, ScreenHeader, Stat, Trophy } from '../ds';
import { goalById } from '../../career/Goals';
import { RACE_CLASS_LABEL } from '../../career/CareerTypes';
import css from '../screens.module.css';
import local from './result.module.css';

const fmt = (t: number) => (Number.isFinite(t) ? `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}` : '—');

/** The way the race went: every horse's place at 1/4, 1/2, 3/4 and the line; the player's in gold. */
function RaceFlow({ runners, n }: { runners: { index: number; place: number; placeAt: number[]; external: boolean }[]; n: number }) {
  const W = 360;
  const H = 190;
  const padL = 26;
  const padR = 34;
  const padT = 16;
  const padB = 24;
  const xs = [0.25, 0.5, 0.75, 1].map((f) => padL + f * (W - padL - padR - 0) * 0.97);
  const y = (place: number) => padT + ((place - 1) / Math.max(1, n - 1)) * (H - padT - padB);
  const pts = (r: { place: number; placeAt: number[] }) => [...r.placeAt, r.place].map((p, k) => [xs[k]!, y(p)] as const);
  const line = (r: { place: number; placeAt: number[] }) => pts(r).map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
  const me = runners.find((r) => r.external);
  return (
    <svg className={local.flow} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="レース展開（通過順位）">
      {xs.map((x, k) => (
        <g key={k}>
          <line className={local.flowGrid} x1={x} x2={x} y1={padT - 6} y2={H - padB + 4} />
          <text className={local.flowText} x={x} y={H - 6} textAnchor="middle">{['1/4', '1/2', '3/4', 'GOAL'][k]}</text>
        </g>
      ))}
      {runners.filter((r) => !r.external).map((r) => (
        <polyline key={r.index} className={local.flowOther} points={line(r)} />
      ))}
      {me && (
        <>
          <polyline className={local.flowMe} points={line(me)} />
          {pts(me).map(([px, py], k) => (
            <g key={k}>
              <circle className={local.flowDot} cx={px} cy={py} r={5} />
              <text className={local.flowNum} x={px} y={py - 10} textAnchor="middle">{[...me.placeAt, me.place][k]}</text>
            </g>
          ))}
        </>
      )}
    </svg>
  );
}

/** Results and riding evaluation (spec §14): the place as a title card, the figures, the flow of the race, the ride, the table. */
export function ResultScreen({ repo }: { repo: DataRepository }) {
  const { lastRace, go, raceRequest } = useApp();
  if (!lastRace) {
    return (
      <main className={css.page}>
        <ScreenHeader title="レース結果" sub="まだレース結果がありません。" />
        <div><Button variant="secondary" onClick={() => go('title')}>タイトルへ</Button></div>
      </main>
    );
  }
  const { result, evaluation, replay } = lastRace;
  const me = result.runners.find((r) => r.external);
  const course = (lastRace.repo ?? repo).course(replay.spec.courseId);
  const isCareer = raceRequest?.mode === 'career';
  const n = result.runners.length;
  return (
    <main className={css.page}>
      <ScreenHeader
       
        title="レース結果"
        sub={
          <>
            {lastRace.title && <span>{lastRace.title} ・ </span>}
            {course.name} {replay.spec.distance}m ・ 勝ちタイム {fmt(result.runners[0]!.time)} ・ 前半1000m {Number.isFinite(result.first1000) ? result.first1000.toFixed(1) : '—'}秒
          </>
        }
      />
      {lastRace.career && <CareerOutcome o={lastRace.career} />}
      {me && (
        <Panel tone="feature" i={0} aria-label="あなたの結果">
          <div className={local.hero}>
            <div>
              <div className={local.placeWrap}>
                <Stat label="着順" count={me.place} size="xl" tone={me.place === 1 ? 'gold' : 'neutral'} unit="着" />
              </div>
              <div className={local.sub} data-testid="my-place">
                {me.place}着 / {n}頭
              </div>
            </div>
            <div className={local.tiles}>
              <Stat label="タイム" value={fmt(me.time)} size="lg" />
              <Stat label="着差" value={me.margin || '—'} size="lg" />
              <Stat label="上がり3F" value={Number.isFinite(me.last600) ? me.last600.toFixed(1) : '—'} size="lg" />
              <Stat label="距離ロス" value={me.extraDistance.toFixed(0)} unit="m" size="lg" tone={me.extraDistance > 25 ? 'warn' : 'neutral'} />
            </div>
          </div>
        </Panel>
      )}
      {result.accidents.length > 0 && (
        <Panel title="事故" i={0} aria-label="事故" data-testid="accidents">
          <ul className={local.stewardList}>
            {result.accidents.map((a) => {
              const jockey = (lastRace.repo ?? repo).jockeys().find((j) => j.id === a.jockeyId)?.name ?? '騎手';
              const mine = me?.index === a.index;
              return (
                <li key={a.index}>
                  <span>
                    {a.index + 1}番{a.horseName}が落馬、競走中止（騎手: {jockey}）
                  </span>
                  {a.fatal ? <Chip tone="bad">予後不良</Chip> : <Chip tone="warn">馬は無事</Chip>}
                  {a.injuryWeeks > 0 ? <Chip tone="bad">騎手は負傷（約{a.injuryWeeks}週間乗れません）</Chip> : <Chip tone="ok">騎手は軽傷で済みました</Chip>}
                  {mine && <Chip tone="warn">あなたの馬</Chip>}
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
      {result.inquired.length > 0 && (
        <Panel title="審議" i={0} aria-label="審議" data-testid="stewards">
          <ul className={local.stewardList}>
            {result.inquired.map((q) => {
              const d = result.stewards.find((x) => x.offender === q.offender && x.victim === q.victim);
              const mine = me && (me.index === q.offender || me.index === q.victim);
              return (
                <li key={`${q.offender}-${q.victim}`}>
                  <span>
                    {q.offender + 1}番{q.offenderName}が{q.victim + 1}番{q.victimName}の進路を妨害したか、審議（約{q.lostMeters.toFixed(1)}m）
                  </span>
                  {d && d.penalty === 'disqualified' && <Chip tone="bad">{q.offender + 1}番は失格（{d.from}着→最下位）　騎乗停止 {d.suspensionWeeks}週間</Chip>}
                  {d && d.penalty === 'demotion' && <Chip tone="bad">{q.offender + 1}番が{d.from}着から{d.to}着に降着</Chip>}
                  {!d && <Chip tone="ok">着順は変わらず</Chip>}
                  {mine && me.index === q.offender && d && <Chip tone="warn">あなたの馬が{d.penalty === 'disqualified' ? '失格' : '降着'}</Chip>}
                  {mine && me.index === q.victim && d && <Chip tone="ok">あなたの馬は繰り上がり</Chip>}
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
      {(isPhotoFinish(result.runners) || new URLSearchParams(location.search).get('photo') === 'always') && <PhotoFinishPanel runners={result.runners} photoUrl={lastRace.photoUrl} />}
      <div className={local.cols}>
        {me && (
          <Panel title="レース展開" i={1}>
            <RaceFlow runners={result.runners} n={n} />
            <p className={local.evalNote}>金の線があなたの馬。1/4・1/2・3/4地点とゴールの順位です。</p>
          </Panel>
        )}
        {me && evaluation && (
          <Panel title="騎乗評価" i={2} aria-label="騎乗評価" data-testid="evaluation">
            <div className={local.gradeRow}>
              <div className={css.grade} data-testid="eval-grade">{evaluation.grade}</div>
              <Stat label="総合" count={evaluation.overall} unit="点" size="lg" />
            </div>
            <div className={local.evalList}>
              {evaluation.items.map((it) => (
                <div key={it.key}>
                  <Meter label={EVALUATION_LABEL[it.key]} value={it.score} tone={it.score < 40 ? 'warn' : 'neutral'} labelWidth="7em" />
                  <p className={local.evalNote}>{it.comment}</p>
                </div>
              ))}
            </div>
            <p className={local.evalNote} style={{ marginTop: 12 }}>着順は評価に含めません。</p>
          </Panel>
        )}
      </div>
      <Panel title="着順" i={3} aria-label="着順">
        <table className={css.table} data-testid="result-table">
          <thead>
            <tr>
              {['着', '馬番', '馬名', '脚質', 'タイム', '着差', '上がり3F', '通過', '距離ロス'].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.runners.map((x, i) => (
              <tr key={x.index} className={`${local.row} ${x.external ? css.me : ''}`} style={{ ['--i' as string]: i } as React.CSSProperties}>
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
      </Panel>
      <div className={local.actions}>
        <Button variant={isCareer ? 'secondary' : 'primary'} size="lg" onClick={() => go('replay')} data-testid="to-replay"><Icon name="camera" size={20} />リプレイを見る</Button>
        {isCareer ? (
          <Button variant="primary" size="lg" onClick={() => go('career')} data-testid="to-career">キャリアに戻る</Button>
        ) : (
          <>
            <Button variant="secondary" size="lg" onClick={() => go('race')}>もう一度走る</Button>
            <Button variant="secondary" size="lg" onClick={() => go('setup')}>条件を変える</Button>
            <Button variant="ghost" size="lg" onClick={() => go('title')} data-testid="to-title">タイトルへ</Button>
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
    <Panel title="キャリアへの影響" i={0} aria-label="キャリアへの影響" data-testid="career-outcome">
      {(o.trophy || o.rankUp || o.goalsDone.length > 0) && (
        <div className={local.celebrate} data-testid="celebration">
          {o.trophy && (
            <div className={local.cup}>
              <Trophy kind={o.trophy.raceClass} size={104} shine />
              <div>
                <b className={local.cupName}>{o.trophy.raceName}</b>
                <span>{RACE_CLASS_LABEL[o.trophy.raceClass]} 優勝　トロフィーを手に入れました</span>
                <span>ごほうび: 調教師・馬主の信頼 +{o.gradedBonus}</span>
              </div>
            </div>
          )}
          {o.rankUp && <Chip tone="gold">ランクアップ！ {o.rankUp.from} → {o.rankUp.to}</Chip>}
          {o.goalsDone.map((id) => (
            <Chip key={id} tone="ok">目標達成: {goalById(id)?.label ?? id}</Chip>
          ))}
        </div>
      )}
      <div className={local.outcome}>
        <Stat label="調教師の信頼" value={sign(o.trainerTrustDelta)} size="lg" tone={o.trainerTrustDelta > 0 ? 'ok' : o.trainerTrustDelta < 0 ? 'bad' : 'neutral'} />
        <Stat label="馬主の信頼" value={sign(o.ownerTrustDelta)} size="lg" tone={o.ownerTrustDelta > 0 ? 'ok' : o.ownerTrustDelta < 0 ? 'bad' : 'neutral'} />
        {o.instructionFollowed !== null && <Chip tone={o.instructionFollowed ? 'ok' : 'warn'}>指示: {o.instructionFollowed ? '守った' : '守れなかった'}</Chip>}
        {o.becameMainJockey && <Chip tone="gold">この馬の主戦騎手に指名された！</Chip>}
        {o.lostMainJockey && <Chip tone="bad">主戦騎手を外された</Chip>}
        {o.fell && <Chip tone="bad">落馬 ・ 競走中止</Chip>}
        {o.fatal && <Chip tone="bad">予後不良（この馬は亡くなりました）</Chip>}
        {o.injuryWeeks > 0 && <Chip tone="bad">負傷 ・ {o.injuryWeeks}週間は乗れません</Chip>}
        {o.disqualified && <Chip tone="bad">失格 ・ 騎乗停止 {o.suspensionWeeks}週間（その間は依頼が来ません）</Chip>}
      </div>
      <p className={css.note}>
        技術の成長: {grown.map((k) => `${SKILL_JA[k]} ${o.skillsBefore[k as never] as number}→${(o.skillsAfter[k as never] as number).toFixed(1)}`).join(' ・ ') || 'なし'}
      </p>
      {o.newAchievements.length > 0 && <p>実績解除: {o.newAchievements.map((id) => ACHIEVEMENTS.find((a) => a.id === id)?.label ?? id).join('、')}</p>}
    </Panel>
  );
}

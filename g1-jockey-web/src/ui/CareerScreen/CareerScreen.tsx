import { useState } from 'react';
import { ACHIEVEMENTS } from '../../career/AchievementManager';
import { apprenticeAllowance, horseDataAt, horseRating, reputation } from '../../career/CareerProgression';
import { GROWTH_LABEL, INSTRUCTION_LABEL, OWNER_POLICY_LABEL, RACE_CLASS_LABEL, weekOfYear, yearOf } from '../../career/CareerTypes';
import { topRivals } from '../../career/RivalManager';
import { GOING_LABEL_JA } from '../../core/Types';
import { useApp } from '../appStore';
import { STYLE_JA } from '../RaceScreen/raceData';
import css from '../screens.module.css';
import { venueRace } from '../../data/jraStore';
import { autosave } from './careerSession';
import { SilksEditor, SilksPreview } from './SilksEditor';
import { silksOf } from '../../jockey/Silks';

const SKILL_JA: Record<string, string> = { restraint: '抑え', pushing: '追い', whip: 'ムチ', balance: 'バランス', rhythm: 'リズム', perception: '察知' };

/** Career dashboard (spec §12, §13 CareerScreen). */
export function CareerScreen() {
  const { career: cm, careerRev, saveStatus, touchCareer, go, requestRace } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editSilks, setEditSilks] = useState(false);
  void careerRev; // re-render trigger
  if (!cm) {
    return (
      <main className={css.page}>
        <p>キャリアが読み込まれていません。</p>
        <button className={css.secondary} onClick={() => go('careerStart')}>キャリアモードへ</button>
      </main>
    );
  }
  const s = cm.state;
  const p = cm.player;
  const rep = reputation(p, s.week);
  const allowance = apprenticeAllowance(p);
  const pending = cm.pendingRides();
  const open = s.offers.filter((o) => o.status === 'open');
  const courseName = (id: string) => (id.includes('dirt') ? 'ダート' : '芝');
  // real programme races (Phase 10-C): venue, race number and the class as printed that year
  const raceLabel = (r: (typeof s.races)[number]) => (r.label ? `${r.date ?? ''} ${r.label}` : RACE_CLASS_LABEL[r.raceClass]);
  const save = async () => touchCareer(await autosave(cm));
  const act = async (label: string, f: () => void | Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await f();
      await save();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <main className={css.page}>
      <div className={css.row} style={{ justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0 }} data-testid="career-week">
          {s.startYear ? `${s.startYear + yearOf(s.week) - 1}年` : `第${yearOf(s.week)}年`} {weekOfYear(s.week)}週
        </h1>
        <span className={css.note} data-testid="save-status">{saveStatus ?? ''}</span>
      </div>
      <section className={css.panel} aria-label="騎手">
        <div className={css.row} style={{ alignItems: 'center' }}>
          <SilksPreview s={silksOf(p)} size={56} />
          <strong>{p.name}</strong>
          {!editSilks && (
            <button className={css.secondary} onClick={() => setEditSilks(true)} data-testid="silks-edit">
              勝負服を変更
            </button>
          )}
        </div>
        {editSilks && (
          <SilksEditor
            initial={silksOf(p)}
            busy={busy !== null}
            onCancel={() => setEditSilks(false)}
            onSave={(silks) =>
              void act('勝負服', () => {
                cm.setPlayerSilks(silks);
                setEditSilks(false);
              })
            }
          />
        )}
        {allowance > 0 && <span className={css.note}>（減量 {allowance}kg）</span>}
        <div className={css.row}>
          <span data-testid="career-record">{p.record.rides}戦 {p.record.wins}勝</span>
          <span>重賞 {p.record.gradedWins}勝</span>
          <span>GⅠ {p.record.g1Wins}勝</span>
          <span>評判 {rep.toFixed(1)}</span>
          <span>獲得賞金 {p.record.earnings}万円</span>
        </div>
        <div style={{ display: 'grid', gap: 4, marginTop: 8 }}>
          {Object.entries(p.skills).map(([k, v]) => (
            <div key={k} className={css.evalItem}>
              <span>{SKILL_JA[k]}</span>
              <strong>{v.toFixed(1)}</strong>
              <div className={css.bar}>
                <span style={{ width: `${v}%` }} />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className={css.panel} aria-label="騎乗依頼">
        <h2 style={{ marginTop: 0 }}>今週の騎乗依頼</h2>
        {s.offers.length === 0 && <p className={css.note}>今週の依頼はありません。</p>}
        <div style={{ display: 'grid', gap: 8 }}>
          {s.offers.map((o) => {
            const r = cm.race(o.raceId);
            const h = cm.horse(o.horseId);
            const d = horseDataAt(h, s.week);
            const i = r.horseIds.indexOf(o.horseId);
            const ranked = [...r.horseIds].sort((a, b) => horseRating(cm.horse(b), s.week) - horseRating(cm.horse(a), s.week));
            const trainer = s.trainers.find((t) => t.id === h.trainerId)!;
            const owner = s.owners.find((w) => w.id === h.ownerId)!;
            return (
              <div key={o.raceId} className={css.horseCard} data-testid="offer">
                <strong>
                  {r.name}（{raceLabel(r)}） {courseName(r.courseId)}{r.distance}m {GOING_LABEL_JA[r.going]}
                </strong>
                <small>
                  {d.name}（{STYLE_JA[d.aptitudes.runningStyle]}・{d.age}歳・{GROWTH_LABEL[h.growth]}） ・ 実力 {ranked.indexOf(o.horseId) + 1}/{r.horseIds.length}番手 ・ {h.record.starts}戦{h.record.wins}勝
                  {h.mainJockeyId === s.playerId ? ' ・ 主戦' : ''}
                </small>
                <small>
                  {trainer.name}{trainer.id === s.homeTrainerId ? '（所属）' : ''} 信頼{Math.round(s.trust.trainers[trainer.id] ?? 0)} ・ {owner.name}（{OWNER_POLICY_LABEL[owner.policy]}）信頼{Math.round(s.trust.owners[owner.id] ?? 0)} ・ 指示: {INSTRUCTION_LABEL[r.instructions[i]!]}
                </small>
                <div className={css.row} style={{ marginTop: 6 }}>
                  {o.status === 'open' && (
                    <>
                      <button className={css.primary} disabled={!!busy} onClick={() => act('accept', () => cm.respond(o.raceId, true))} data-testid="offer-accept">受ける</button>
                      <button className={css.secondary} disabled={!!busy} onClick={() => act('decline', () => cm.respond(o.raceId, false))}>断る</button>
                    </>
                  )}
                  {o.status === 'declined' && <span className={css.note}>断った</span>}
                  {o.status === 'accepted' && s.done.includes(o.raceId) && <span className={css.note}>騎乗済み</span>}
                  {o.status === 'accepted' && !s.done.includes(o.raceId) && (
                    <>
                      <button
                        className={css.primary}
                        disabled={!!busy}
                        data-testid="ride-live"
                        onClick={() =>
                          void act('live', async () => {
                            // a race on a JRA venue brings its stands, screen and surroundings
                            const v = r.venueId ? await venueRace(cm.repository(), r.venueId, r.courseId) : null;
                            requestRace({
                              spec: cm.raceSpec(o.raceId),
                              repo: v?.repo ?? cm.repository(),
                              mode: 'career',
                              raceId: o.raceId,
                              instruction: INSTRUCTION_LABEL[r.instructions[i]!],
                              title: `${r.name}（${r.label ?? RACE_CLASS_LABEL[r.raceClass]}） ${d.name}`,
                              venue: v?.venue ?? null,
                            });
                            go('race');
                          })
                        }
                      >
                        騎乗する
                      </button>
                      <button className={css.secondary} disabled={!!busy} data-testid="ride-auto" onClick={() => act('auto', () => void cm.autoRide(o.raceId))}>
                        {busy === 'auto' ? 'おまかせ騎乗中…' : 'おまかせ'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className={css.row} style={{ marginTop: 12 }}>
          <button
            className={css.primary}
            disabled={!!busy || pending.length > 0}
            data-testid="next-week"
            onClick={() => act('next', () => cm.advanceWeek())}
            title={pending.length > 0 ? '受けた騎乗を先に済ませてください' : ''}
          >
            {open.length > 0 ? '残りの依頼を断って次の週へ' : '次の週へ'}
          </button>
          {pending.length > 0 && <span className={css.note}>受けた騎乗があと{pending.length}鞍あります</span>}
        </div>
      </section>

      <div className={css.formGrid}>
        <section className={css.panel} aria-label="信頼">
          <h3 style={{ marginTop: 0 }}>調教師・馬主の信頼</h3>
          {[...s.trainers].sort((a, b) => (s.trust.trainers[b.id] ?? 0) - (s.trust.trainers[a.id] ?? 0)).slice(0, 4).map((t) => (
            <div key={t.id} className={css.note}>{t.name}{t.id === s.homeTrainerId ? '（所属）' : ''}: {Math.round(s.trust.trainers[t.id] ?? 0)}</div>
          ))}
          {[...s.owners].sort((a, b) => (s.trust.owners[b.id] ?? 0) - (s.trust.owners[a.id] ?? 0)).slice(0, 4).map((o) => (
            <div key={o.id} className={css.note}>{o.name}: {Math.round(s.trust.owners[o.id] ?? 0)}</div>
          ))}
        </section>
        <section className={css.panel} aria-label="主戦・ライバル">
          <h3 style={{ marginTop: 0 }}>主戦騎手を務める馬</h3>
          {s.horses.filter((h) => h.mainJockeyId === s.playerId && !h.retired).map((h) => (
            <div key={h.data.id} className={css.note}>{h.data.name}（{RACE_CLASS_LABEL[h.horseClass]}） {h.record.starts}戦{h.record.wins}勝</div>
          ))}
          {!s.horses.some((h) => h.mainJockeyId === s.playerId) && <div className={css.note}>まだありません</div>}
          <h3>ライバル</h3>
          {topRivals(s).map((r) => (
            <div key={r.id} className={css.note}>{r.name}: 通算{r.wins}勝 ・ 対戦 {r.behind}勝{r.ahead}敗</div>
          ))}
        </section>
        <section className={css.panel} aria-label="予定・実績">
          <h3 style={{ marginTop: 0 }}>今後の重賞</h3>
          {s.races.length > 0 &&
            (() => {
              return cm.ctx.calendar.upcomingGraded(s.week, 4).map((g) => (
                <div key={g.week} className={css.note}>{weekOfYear(g.week)}週: {g.name}（{RACE_CLASS_LABEL[g.raceClass]}）</div>
              ));
            })()}
          <h3>実績</h3>
          <div className={css.note} data-testid="achievements">
            {s.achievements.map((a) => ACHIEVEMENTS.find((x) => x.id === a.id)?.label ?? a.id).join('、') || 'まだありません'}
          </div>
        </section>
      </div>

      <section className={`${css.panel} ${css.scroll}`} aria-label="騎乗履歴">
        <h3 style={{ marginTop: 0 }}>最近の騎乗</h3>
        <table className={css.table}>
          <thead>
            <tr>{['週', 'レース', '馬', '着順', '評価', '調教師', '馬主', '指示'].map((h) => <th key={h}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {s.history.slice(-8).reverse().map((h) => (
              <tr key={h.raceId}>
                <td>{yearOf(h.week)}年{weekOfYear(h.week)}週</td>
                <td>{h.raceName}</td>
                <td>{h.horseName}</td>
                <td>{h.place}/{h.fieldSize}</td>
                <td>{h.evaluation ?? '—'}{h.auto ? '（おまかせ）' : ''}</td>
                <td>{h.trainerTrustDelta > 0 ? '+' : ''}{h.trainerTrustDelta}</td>
                <td>{h.ownerTrustDelta > 0 ? '+' : ''}{h.ownerTrustDelta}</td>
                <td>{h.instructionFollowed === null ? '—' : h.instructionFollowed ? '○' : '×'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {error && <p role="alert">{error}</p>}
      <div className={css.row}>
        <button className={css.secondary} onClick={() => act('save', () => undefined)} data-testid="career-save">保存</button>
        <button className={css.secondary} onClick={() => go('title')}>タイトルへ</button>
      </div>
    </main>
  );
}

import { useState } from 'react';
import { ACHIEVEMENTS } from '../../career/AchievementManager';
import { jumpGrade } from '../../horse/JumpGrade';
import { apprenticeAllowance, horseDataAt, horseRating, reputation } from '../../career/CareerProgression';
import { TRAINER_STYLE, GROWTH_LABEL, INSTRUCTION_LABEL, OWNER_POLICY_LABEL, RACE_CLASS_LABEL, weekOfYear, yearOf } from '../../career/CareerTypes';
import { topRivals } from '../../career/RivalManager';
import { GOING_LABEL_JA } from '../../core/Types';
import { useApp } from '../appStore';
import { STYLE_JA } from '../RaceScreen/raceData';
import { Button, Chip, Meter, Panel, ScreenHeader, Stat, Tabs } from '../ds';
import { GoalsTab, TrophyShelf } from './GoalsTab';
import { LeadingTab } from './LeadingTab';
import { WeekGrid, cellKey, raceNoOf } from './WeekGrid';
import { playerStanding } from '../../career/Leading';
import { RANKS, rankIndex } from '../../career/Goals';
import { regularMounts } from '../../career/Mounts';
import { SUGGESTION_GROUP, SUGGESTION_LABEL, weeksSinceAsked, type SuggestionResult } from '../../career/Suggestions';
import type { SuggestionKind } from '../../career/CareerTypes';
import { CENTER_LABEL } from '../../career/CareerTypes';
import css from '../screens.module.css';
import local from './career.module.css';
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
  const [skipNote, setSkipNote] = useState<string | null>(null);
  const [editSilks, setEditSilks] = useState(false);
  const [tab, setTab] = useState<'offers' | 'mounts' | 'goals' | 'more'>('offers');
  // 「その他」の中身: the less-used views sit behind one tab so the screen opens on this week's offers
  const [more, setMore] = useState<'leading' | 'trophy' | 'stable' | 'record' | 'plan'>('leading');
  const view = tab === 'more' ? more : tab;
  // the cell of the week grid shown in detail (reset when the week changes)
  // 進言: the horse being talked about, the chosen request and the answer
  const [sug, setSug] = useState<{ horseId: string; kind: SuggestionKind; result: SuggestionResult | null } | null>(null);
  const [picked, setPicked] = useState<{ week: number; key: string } | null>(null);
  void careerRev; // re-render trigger
  if (!cm) {
    return (
      <main className={css.page}>
        <ScreenHeader title="キャリア" sub="キャリアが読み込まれていません。" />
        <div><Button variant="primary" onClick={() => go('careerStart')}>キャリアモードへ</Button></div>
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

  /** 治るまでスキップ: the weeks go by one at a time (the screen stays alive and says where it is), then the career is saved. */
  const skipOut = async () => {
    setBusy('skip');
    setError(null);
    try {
      const total = cm.weeksOut();
      let n = 0;
      while (cm.weeksOut() > 0 && n < 120 && cm.pendingRides().length === 0) {
        cm.advanceWeek();
        n++;
        setSkipNote(`療養中… ${Math.min(n, total)} / ${total}週`);
        touchCareer();
        await new Promise((r) => setTimeout(r, 0));
      }
      await save();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSkipNote(null);
      setBusy(null);
    }
  };

  const upcoming = s.races.length > 0 ? cm.ctx.calendar.upcomingGraded(s.week, 4) : [];
  const mounts = regularMounts(s);
  const home = s.trainers.find((t) => t.id === s.homeTrainerId);
  const achieved = s.achievements.map((a) => ACHIEVEMENTS.find((x) => x.id === a.id)?.label ?? a.id);

  // 週の依頼表: the whole week's meetings; 依頼あり where the player has an offer
  const program = cm.ctx.calendar.weekProgram?.(s.week) ?? null;
  const keyOf = (r: (typeof s.races)[number]): string | null => {
    const n = raceNoOf(r);
    return r.date && r.venueId && n ? cellKey(r.date, r.venueId, n) : null;
  };
  const offeredKeys = new Set(s.offers.filter((o) => o.status !== 'declined').map((o) => keyOf(cm.race(o.raceId))).filter((k): k is string => k !== null));
  const firstOffered = s.offers.map((o) => keyOf(cm.race(o.raceId))).find((k): k is string => k !== null) ?? null;
  const selKey = picked && picked.week === s.week ? picked.key : firstOffered;
  const gridOn = program !== null && program.length > 0;
  const shownOffers = gridOn ? s.offers.filter((o) => keyOf(cm.race(o.raceId)) === selKey) : s.offers;

  /** What the connections have agreed to for a horse after a 進言, in words. */
  const planText = (h: ReturnType<typeof cm.horse>): string => {
    const p = h.plan;
    if (!p) return '';
    const out: string[] = [];
    if (p.restUntil !== undefined && p.restUntil > s.week) out.push(`休養中（あと${p.restUntil - s.week}週）`);
    if (p.graded) out.push('次は重賞に挑戦');
    if (p.distance) out.push(p.distance === 'shorter' ? '次は距離を短く' : '次は距離を延ばす');
    if (p.tactic) out.push(`次の作戦: ${INSTRUCTION_LABEL[p.tactic]}`);
    return out.length ? `進言の結果: ${out.join(' ・ ')}` : '';
  };

  const offerCards = (
    <div className={local.offers}>
      {s.offers.length === 0 && <p className={css.note}>今週の依頼はありません。</p>}
      {s.offers.length > 0 && gridOn && shownOffers.length === 0 && <p className={css.note}>このレースの依頼はありません。金色のレースを選ぶと、依頼の内容が出ます。</p>}
      {shownOffers.map((o, oi) => {
        const r = cm.race(o.raceId);
        const h = cm.horse(o.horseId);
        const d = horseDataAt(h, s.week);
        const i = r.horseIds.indexOf(o.horseId);
        const ranked = [...r.horseIds].sort((a, b) => horseRating(cm.horse(b), s.week) - horseRating(cm.horse(a), s.week));
        const trainer = s.trainers.find((t) => t.id === h.trainerId)!;
        const owner = s.owners.find((w) => w.id === h.ownerId)!;
        return (
          <div key={o.raceId} className={local.offer} style={{ ['--i' as string]: oi } as React.CSSProperties} data-testid="offer">
            <div>
              <div className={local.offerTitle}>
                {r.name}（{raceLabel(r)}）
              </div>
              <div className={local.offerTags}>
                <Chip tone="gold">{courseName(r.courseId)}{r.distance}m</Chip>
                <Chip>{GOING_LABEL_JA[r.going]}</Chip>
                <Chip>指示: {INSTRUCTION_LABEL[r.instructions[i]!]}</Chip>
                {r.jump && <Chip tone="gold">障害・飛越 {jumpGrade(d.abilities.jumping)}</Chip>}
                {h.mainJockeyId === s.playerId && <Chip tone="ok">主戦</Chip>}
                {h.mainJockeyId !== s.playerId && h.playerRides >= 2 && <Chip tone="gold">お手馬</Chip>}
              </div>
              <div className={local.offerMeta}>
                <strong>{d.name}</strong>（{STYLE_JA[d.aptitudes.runningStyle]}・{d.age}歳・{GROWTH_LABEL[h.growth]}） ・ 実力 {ranked.indexOf(o.horseId) + 1}/{r.horseIds.length}番手 ・ {h.record.starts}戦{h.record.wins}勝
                <br />
                {trainer.name}{trainer.style ? `（${TRAINER_STYLE[trainer.style].label}）` : ''}{trainer.center ? `・${CENTER_LABEL[trainer.center]}` : ''}{trainer.id === s.homeTrainerId ? '・師匠' : ''} 信頼{Math.round(s.trust.trainers[trainer.id] ?? 0)} ・ {owner.name}{owner.crest ? `（冠名「${owner.crest}」）` : ''}（{OWNER_POLICY_LABEL[owner.policy]}）信頼{Math.round(s.trust.owners[owner.id] ?? 0)}
              </div>
            </div>
            <div className={local.offerActions}>
              {o.status === 'open' && (
                <>
                  <Button variant="primary" disabled={!!busy} onClick={() => act('accept', () => cm.respond(o.raceId, true))} data-testid="offer-accept">受ける</Button>
                  <Button disabled={!!busy} onClick={() => act('decline', () => cm.respond(o.raceId, false))}>断る</Button>
                </>
              )}
              {o.status === 'declined' && <Chip>断った</Chip>}
              {o.status === 'accepted' && s.done.includes(o.raceId) && <Chip tone="ok">騎乗済み</Chip>}
              {o.status === 'accepted' && !s.done.includes(o.raceId) && (
                <>
                  <Button
                    variant="primary"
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
                  </Button>
                  <Button disabled={!!busy} data-testid="ride-auto" onClick={() => act('auto', () => void cm.autoRide(o.raceId))}>
                    {busy === 'auto' ? 'おまかせ騎乗中…' : 'おまかせ'}
                  </Button>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <main className={css.page}>
      <ScreenHeader
       
        title={`${s.startYear ? `${s.startYear + yearOf(s.week) - 1}年` : `第${yearOf(s.week)}年`} ${weekOfYear(s.week)}週`}
        titleTestId="career-week"
        sub={<span data-testid="save-status">{saveStatus ?? ''}</span>}
        actions={
          <Button
            variant="primary"
            size="lg"
            disabled={!!busy || pending.length > 0}
            data-testid="next-week"
            onClick={() => act('next', () => cm.advanceWeek())}
            title={pending.length > 0 ? '受けた騎乗を先に済ませてください' : ''}
          >
            {open.length > 0 ? '残りの依頼を断って次の週へ' : '次の週へ'}
          </Button>
        }
      />
      <Panel tone="feature" aria-label="騎手" i={0}>
        <div className={local.who}>
          <SilksPreview s={silksOf(p)} size={64} />
          <div>
            <div className={local.name}>{p.name}</div>
            {allowance > 0 && <Chip tone="gold">減量 {allowance}kg</Chip>}
            {home && <Chip>{home.center ? `${CENTER_LABEL[home.center]}・` : ''}{home.name}所属</Chip>}
          </div>
          {!editSilks && (
            <Button size="sm" onClick={() => setEditSilks(true)} data-testid="silks-edit">
              勝負服を変更
            </Button>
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
        <div className={local.stats}>
          <Stat label="ランク" value={RANKS[rankIndex(p.record)]!.label} size="lg" tone="gold" />
          <Stat label="リーディング" value={`${playerStanding(s).rank}位`} size="lg" />
          <Stat label="通算" value={<span data-testid="career-record">{p.record.rides}戦 {p.record.wins}勝</span>} size="lg" />
          <Stat label="重賞" value={p.record.gradedWins} unit="勝" size="lg" />
          <Stat label="GI" value={p.record.g1Wins} unit="勝" size="lg" tone="gold" />
          <Stat label="評判" value={rep.toFixed(1)} size="lg" />
          <Stat label="獲得賞金" value={p.record.earnings} unit="万円" size="lg" />
        </div>
        <div className={local.skills}>
          {Object.entries(p.skills).map(([k, v]) => (
            <Meter key={k} label={SKILL_JA[k]!} value={v} digits={1} labelWidth="5em" />
          ))}
        </div>
      </Panel>

      {(s.suspensions?.[s.playerId] ?? 0) > s.week && (
        <p className={local.suspended} role="status" data-testid="suspended">
          騎乗停止中です（あと{cm.weeksOut()}週）。その間は依頼が来ません。{' '}
          <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => void skipOut()} data-testid="skip-suspension">
            終わるまでスキップ
          </Button>
        </p>
      )}
      {(s.injured?.[s.playerId] ?? 0) > s.week && (
        <p className={local.suspended} role="status" data-testid="injured">
          落馬の負傷で療養中です（あと{cm.weeksOut()}週）。その間は依頼が来ません。{' '}
          <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => void skipOut()} data-testid="skip-injury">
            治るまでスキップ
          </Button>
        </p>
      )}
      {skipNote && <p className={local.intro} role="status" data-testid="skip-note">{skipNote}</p>}
      {(s.introductions ?? []).filter((d) => d.week === s.week).map((d) => (
        <p key={d.trainerId} className={local.intro} role="status" data-testid="intro-banner">
          <b>{s.trainers.find((t) => t.id === d.trainerId)?.name}</b> があなたに注目しています。今週から依頼が来るようになりました。
        </p>
      ))}
      <Panel i={1}>
        <Tabs
          label="キャリア"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'offers', label: `今週の依頼${open.length ? `（${open.length}）` : ''}` },
            { id: 'mounts', label: `お手馬（${mounts.length}）` },
            { id: 'goals', label: '目標・ランク' },
            { id: 'more', label: 'その他' },
          ]}
        >
          {tab === 'more' && (
            <div className={local.moreNav} role="group" aria-label="その他の表示">
              {([['leading', 'リーディング'], ['trophy', 'トロフィー'], ['stable', '厩舎・信頼'], ['record', '戦績'], ['plan', '重賞・実績']] as const).map(([id, label]) => (
                <button key={id} type="button" className={`${local.moreBtn} ${more === id ? local.moreOn : ''}`} aria-pressed={more === id} onClick={() => setMore(id)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {view === 'offers' && (
            <section aria-label="騎乗依頼">
              {s.history.length === 0 && (
                <ol className={local.firstSteps} data-testid="first-steps">
                  <li>金色のレース（依頼あり）を選んで<b>「受ける」</b></li>
                  <li><b>「騎乗する」</b>でレースへ</li>
                  <li>終わったら<b>「次の週へ」</b>（ページ上のボタン）</li>
                </ol>
              )}
              {gridOn && <WeekGrid program={program!} offered={offeredKeys} selected={selKey} onSelect={(key) => setPicked({ week: s.week, key })} here={cm.playerVenues()} canChoose={s.done.length === 0 && !busy} onChoose={(date, v) => act('venue', () => { cm.chooseVenue(date, v); setPicked(null); })} />}
              {offerCards}
              {pending.length > 0 && (
                <div className={local.after}>
                  <span className={css.note}>受けた騎乗があと{pending.length}鞍あります</span>
                </div>
              )}
            </section>
          )}
          {view === 'leading' && <LeadingTab s={s} />}
          {view === 'mounts' && (
            <section aria-label="お手馬" data-testid="mounts">
              {mounts.length === 0 ? (
                <p className={css.note}>まだお手馬はいません。同じ馬に2回以上乗るか、馬主に主戦として指名されると、ここに並びます。</p>
              ) : (
                <ul className={local.mounts}>
                  {mounts.map((m) => (
                    <li key={m.horseId} className={m.retired ? local.retired : ''}>
                      <div className={local.mountHead}>
                        <b>{m.name}</b>
                        {m.main && <Chip tone="ok">主戦</Chip>}
                        {m.retired && (m.fatal ? <Chip tone="bad">予後不良</Chip> : <Chip>引退</Chip>)}
                        <Chip>{RACE_CLASS_LABEL[m.horseClass] ?? m.horseClass}</Chip>
                      </div>
                      <div className={local.mountRec}>
                        <span><b>{m.rides}</b>戦 <b>{m.wins}</b>勝</span>
                        <span>3着内 {m.places}</span>
                        <span>最高 {m.best ? `${m.best}着` : '—'}</span>
                      </div>
                      <div className={css.note}>
                        {m.trainerName}{m.style ? `（${TRAINER_STYLE[m.style].label}）` : ''}{m.center ? ` ・ ${CENTER_LABEL[m.center]}` : ''}
                        {m.next ? <> ・ 今週: <b>{m.next}</b></> : ''}
                      </div>
                      {planText(cm.horse(m.horseId)) && <div className={local.planNote}>{planText(cm.horse(m.horseId))}</div>}
                      {m.main && !m.retired && (
                        <div className={local.suggest}>
                          {sug?.horseId !== m.horseId ? (
                            <Button size="sm" variant="secondary" onClick={() => setSug({ horseId: m.horseId, kind: 'rest', result: null })} data-testid="suggest-open">
                              進言する
                            </Button>
                          ) : (
                            <fieldset className={local.suggestBox} data-testid="suggest-box">
                              <legend>調教師・馬主に何を伝える？</legend>
                              {SUGGESTION_GROUP.map((g) => (
                                <div key={g.label} className={local.suggestGroup}>
                                  <span className={css.note}>{g.label}</span>
                                  {g.kinds.map((k) => (
                                    <label key={k} className={local.suggestOpt}>
                                      <input type="radio" name={`sug-${m.horseId}`} checked={sug.kind === k} onChange={() => setSug({ horseId: m.horseId, kind: k, result: null })} />
                                      {SUGGESTION_LABEL[k]}
                                    </label>
                                  ))}
                                </div>
                              ))}
                              {weeksSinceAsked(s, m.horseId) < 1 && <p className={css.note}>今週はもう進言しています。続けて頼むと、しつこいと思われます。</p>}
                              <div className={local.after}>
                                <Button
                                  size="sm"
                                  variant="primary"
                                  disabled={!!busy}
                                  data-testid="suggest-send"
                                  onClick={() => act('suggest', () => void setSug({ horseId: m.horseId, kind: sug.kind, result: cm.suggest(m.horseId, sug.kind) }))}
                                >
                                  進言する
                                </Button>
                                <Button size="sm" variant="ghost" onClick={() => setSug(null)}>閉じる</Button>
                              </div>
                              {sug.result && (
                                <div className={local.answer} data-testid="suggest-answer" data-accepted={sug.result.accepted ? 'yes' : 'no'}>
                                  <Chip tone={sug.result.accepted ? 'ok' : 'bad'}>{sug.result.accepted ? '聞き入れられた' : '断られた'}</Chip>
                                  <p>{sug.result.message}</p>
                                  <ul className={local.reasons}>
                                    {sug.result.reasons.filter((r) => Math.abs(r.value) >= 1).sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).map((r) => (
                                      <li key={r.text} className={r.value > 0 ? local.pro : local.con}>
                                        <span>{r.text}</span>
                                        <b>{r.value > 0 ? '+' : ''}{Math.round(r.value)}</b>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </fieldset>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {view === 'goals' && (
            <GoalsTab s={s} onPin={(ids) => act('goals', () => void (s.pinnedGoals = ids))} />
          )}
          {view === 'trophy' && <TrophyShelf s={s} />}
          {view === 'stable' && (
            <div className={local.cols}>
              <section aria-label="信頼">
                <h3 className={local.h3}>知り合った調教師　{s.knownTrainers ? `${s.knownTrainers.filter((id) => !s.trainers.find((t) => t.id === id)?.retired).length} / ${s.trainers.filter((t) => !t.retired).length}` : `${s.trainers.filter((t) => !t.retired).length} / ${s.trainers.filter((t) => !t.retired).length}`}</h3>
                <ul className={local.list}>
                  {[...s.trainers].filter((t) => !t.retired && (!s.knownTrainers || s.knownTrainers.includes(t.id))).sort((a, b) => (s.trust.trainers[b.id] ?? 0) - (s.trust.trainers[a.id] ?? 0)).slice(0, 5).map((t) => (
                    <li key={t.id}>
                      <span>{t.name}{t.style ? `（${TRAINER_STYLE[t.style].label}）` : ''}{t.center ? `・${CENTER_LABEL[t.center]}` : ''}{t.id === s.homeTrainerId ? '・師匠' : ''}</span>
                      <b>{Math.round(s.trust.trainers[t.id] ?? 0)}</b>
                    </li>
                  ))}
                </ul>
                {s.knownTrainers && s.knownTrainers.filter((id) => !s.trainers.find((t) => t.id === id)?.retired).length < s.trainers.filter((t) => !t.retired).length && (
                  <p className={css.note}>まだ知らない調教師が{s.trainers.filter((t) => !t.retired).length - s.knownTrainers.filter((id) => !s.trainers.find((t) => t.id === id)?.retired).length}人います。勝って名前を上げると、向こうから依頼が来るようになります。</p>
                )}
                <h3 className={local.h3} style={{ marginTop: 18 }}>馬主の信頼</h3>
                <ul className={local.list}>
                  {[...s.owners].sort((a, b) => (s.trust.owners[b.id] ?? 0) - (s.trust.owners[a.id] ?? 0)).slice(0, 5).map((o) => (
                    <li key={o.id}>
                      <span>{o.name}</span>
                      <b>{Math.round(s.trust.owners[o.id] ?? 0)}</b>
                    </li>
                  ))}
                </ul>
              </section>
              <section aria-label="主戦・ライバル">
                <h3 className={local.h3}>主戦騎手を務める馬</h3>
                <ul className={local.list}>
                  {s.horses.filter((h) => h.mainJockeyId === s.playerId && !h.retired).map((h) => (
                    <li key={h.data.id}>
                      <span>{h.data.name}（{RACE_CLASS_LABEL[h.horseClass]}）</span>
                      <b>{h.record.starts}戦{h.record.wins}勝</b>
                    </li>
                  ))}
                  {!s.horses.some((h) => h.mainJockeyId === s.playerId) && <li><span className={css.note}>まだありません</span></li>}
                </ul>
                <h3 className={local.h3} style={{ marginTop: 18 }}>ライバル</h3>
                <ul className={local.list}>
                  {topRivals(s).map((r) => (
                    <li key={r.id}>
                      <span>{r.name}　通算{r.wins}勝</span>
                      <b>対戦 {r.behind}勝{r.ahead}敗</b>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          )}
          {view === 'record' && (
            <section aria-label="騎乗履歴" className={css.scroll}>
              {s.history.length === 0 && <p className={css.note}>まだ騎乗していません。</p>}
              {s.history.length > 0 && (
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
              )}
            </section>
          )}
          {view === 'plan' && (
            <div className={local.cols}>
              <section aria-label="予定">
                <h3 className={local.h3}>今後の重賞</h3>
                <ul className={local.list}>
                  {upcoming.map((g) => (
                    <li key={g.week}>
                      <span>{g.name}</span>
                      <b>{weekOfYear(g.week)}週 ・ {RACE_CLASS_LABEL[g.raceClass]}</b>
                    </li>
                  ))}
                  {upcoming.length === 0 && <li><span className={css.note}>予定はありません</span></li>}
                </ul>
              </section>
            </div>
          )}
        </Tabs>
      </Panel>

      <Panel tone="quiet" title="実績" i={2}>
        <div className={local.chips} style={{ marginTop: 0 }} data-testid="achievements">
          {achieved.length === 0 && <span className={css.note}>まだありません</span>}
          {achieved.map((a) => (
            <Chip key={a} tone="gold">{a}</Chip>
          ))}
        </div>
      </Panel>
      {error && <p role="alert">{error}</p>}
      <div className={local.foot}>
        <Button onClick={() => act('save', () => undefined)} data-testid="career-save">保存</Button>
        <Button variant="ghost" onClick={() => go('title')}>タイトルへ</Button>
      </div>
    </main>
  );
}

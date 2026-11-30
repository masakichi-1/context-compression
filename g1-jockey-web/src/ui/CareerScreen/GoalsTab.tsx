import { useState } from 'react';
import { GOALS, G1_SLOTS, RANKS, activeGoals, g1Won, goalDone, rankIndex, trophies, type GoalDef } from '../../career/Goals';
import { RACE_CLASS_LABEL, weekOfYear, yearOf, type CareerState } from '../../career/CareerTypes';
import { Button, Meter, Trophy } from '../ds';
import css from '../screens.module.css';
import local from './career.module.css';

const TIER_JA = { 1: 'まずは', 2: 'つぎは', 3: 'いつかは' } as const;

/** 騎手ランクと目標: where the player stands, the next step, and the goals (pinned or suggested). */
export function GoalsTab({ s, onPin }: { s: CareerState; onPin: (ids: string[] | undefined) => void }) {
  const p = s.jockeys.find((j) => j.id === s.playerId)!;
  const at = rankIndex(p.record);
  const next = RANKS[at + 1];
  const active = activeGoals(s);
  const [picking, setPicking] = useState(false);
  const pinned = new Set(s.pinnedGoals ?? []);
  const toggle = (g: GoalDef) => {
    const cur = new Set(pinned);
    if (cur.has(g.id)) cur.delete(g.id);
    else cur.add(g.id);
    onPin(cur.size ? [...cur] : undefined);
  };
  return (
    <div data-testid="goals-tab">
      <div className={local.rankLine}>
        <div>
          <div className={local.rankName} data-testid="rank-name">{RANKS[at]!.label}</div>
          <div className={css.note}>{next ? `次のランク「${next.label}」: ${next.need}` : '最高のランクです。'}</div>
        </div>
        <ol className={local.ladder} aria-label="ランクの段階">
          {RANKS.map((r, i) => (
            <li key={r.label} className={i <= at ? local.on : ''} title={`${r.label}: ${r.need}`} aria-current={i === at ? 'step' : undefined} />
          ))}
        </ol>
      </div>

      <h3 className={local.h3}>{pinned.size ? 'あなたの目標' : 'いまの目標（おすすめ）'}</h3>
      <ul className={local.goalList}>
        {active.map((g) => {
          const pr = g.progress(s);
          return (
            <li key={g.id}>
              <div className={local.goalHead}>
                <b>{g.label}</b>
                <span className={css.note}>{g.desc}</span>
              </div>
              <Meter label={`${pr.cur} / ${pr.target}`} value={pr.cur} max={pr.target} tone={pr.cur >= pr.target ? 'ok' : 'neutral'} labelWidth="5em" />
            </li>
          );
        })}
        {active.length === 0 && <li><span className={css.note}>すべての目標を達成しました。</span></li>}
      </ul>
      <div className={local.after}>
        <Button size="sm" variant="secondary" onClick={() => setPicking((v) => !v)} data-testid="goal-pick">{picking ? '閉じる' : '目標を自分で選ぶ'}</Button>
        {pinned.size > 0 && <Button size="sm" variant="ghost" onClick={() => onPin(undefined)}>おすすめに戻す</Button>}
      </div>

      {picking && (
        <div data-testid="goal-picker">
          {([1, 2, 3] as const).map((t) => (
            <section key={t}>
              <h3 className={local.h3}>{TIER_JA[t]}</h3>
              <ul className={local.goalList}>
                {GOALS.filter((g) => g.tier === t).map((g) => {
                  const done = goalDone(g, s);
                  return (
                    <li key={g.id}>
                      <label className={local.pick}>
                        <input type="checkbox" checked={pinned.has(g.id)} onChange={() => toggle(g)} />
                        <span>
                          <b>{g.label}</b> {done && <span className={local.done}>達成</span>}
                          <br />
                          <span className={css.note}>{g.desc}</span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

/** トロフィー棚: every graded win as a cup, and the GI cups not yet won as outlines. */
export function TrophyShelf({ s }: { s: CareerState }) {
  const all = trophies(s);
  const won = g1Won(s);
  const g1 = all.filter((t) => t.raceClass === 'g1');
  const other = all.filter((t) => t.raceClass !== 'g1');
  const when = (w: number) => `${yearOf(w)}年目${weekOfYear(w)}週`;
  return (
    <div data-testid="trophy-shelf">
      <h3 className={local.h3}>GⅠ　{won.size} / {G1_SLOTS.length}</h3>
      <ul className={local.shelf}>
        {G1_SLOTS.map((g) => {
          const t = g1.find((x) => x.code === g.code);
          return (
            <li key={g.code} className={t ? local.have : local.lack} data-testid={t ? 'trophy-g1' : undefined}>
              <Trophy kind={t ? 'g1' : 'empty'} size={64} />
              <b>{g.name}</b>
              <span>{t ? `${t.horseName}（${when(t.week)}）` : 'まだ'}</span>
            </li>
          );
        })}
      </ul>
      {g1.length > won.size && <p className={css.note}>同じレースを複数回勝った分は、最初の1つを飾っています。</p>}
      <h3 className={local.h3}>GⅡ・GⅢ　{other.length}</h3>
      {other.length === 0 ? (
        <p className={css.note}>重賞を勝つと、ここにトロフィーが並びます。</p>
      ) : (
        <ul className={local.shelf}>
          {other.map((t, i) => (
            <li key={`${t.raceName}-${t.week}-${i}`} className={local.have} data-testid="trophy-other">
              <Trophy kind={t.raceClass === 'g2' ? 'g2' : 'g3'} size={52} />
              <b>{t.raceName}</b>
              <span>{RACE_CLASS_LABEL[t.raceClass]} ・ {t.horseName}（{when(t.week)}）</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import type { CareerState } from '../../career/CareerTypes';
import { playerStanding, seasonOf, standings } from '../../career/Leading';
import { Chip } from '../ds';
import css from '../screens.module.css';
import local from './career.module.css';

const TOP = 15;
const STAFF_LABEL = { 'jockey-retire': '騎手の引退', 'trainer-retire': '調教師の引退', 'jockey-debut': '新しい騎手', 'trainer-debut': '新しい調教師' } as const;

/** リーディング: the running season's ranking of every jockey by wins, and the seasons gone by. */
export function LeadingTab({ s }: { s: CareerState }) {
  const rows = standings(s);
  const me = playerStanding(s);
  const shown = rows.slice(0, TOP);
  const label = (season: number) => (s.startYear ? `${s.startYear + season}年` : `${season + 1}年目`);
  const history = [...(s.leadingHistory ?? [])].reverse();
  const recent = [...(s.staffLog ?? [])].filter((e) => e.week > s.week - 52).reverse().slice(0, 30);
  return (
    <div data-testid="leading-tab">
      <div className={local.rankLine}>
        <div>
          <div className={local.rankName} data-testid="leading-rank">
            {me.rank}位
          </div>
          <div className={css.note}>
            {label(seasonOf(s.week))}のリーディング（{rows.length}人中）　{me.wins}勝 ・ 重賞{me.graded}勝
          </div>
        </div>
      </div>
      <div className={css.scroll}>
        <table className={css.table}>
          <thead>
            <tr>
              {['順位', '騎手', '勝利', '重賞', '騎乗', '獲得賞金'].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.jockeyId} className={r.isPlayer ? local.meRow : ''}>
                <td>{r.rank}</td>
                <td>{r.name}{r.isPlayer && <> <Chip tone="gold">あなた</Chip></>}</td>
                <td>{r.wins}</td>
                <td>{r.graded}</td>
                <td>{r.rides}</td>
                <td>{r.earnings.toLocaleString('ja-JP')}万円</td>
              </tr>
            ))}
            {me.rank > TOP && (
              <>
                <tr><td colSpan={6} className={css.note}>…</td></tr>
                <tr className={local.meRow}>
                  <td>{me.rank}</td>
                  <td>{me.name} <Chip tone="gold">あなた</Chip></td>
                  <td>{me.wins}</td>
                  <td>{me.graded}</td>
                  <td>{me.rides}</td>
                  <td>{me.earnings.toLocaleString('ja-JP')}万円</td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>
      <h3 className={local.h3} style={{ marginTop: 22 }}>この1年の引退とデビュー</h3>
      {recent.length === 0 ? (
        <p className={css.note}>引退した騎手・調教師と、新しく入った騎手・調教師が、ここに並びます。</p>
      ) : (
        <ul className={local.list} data-testid="staff-log">
          {recent.map((e, i) => (
            <li key={`${e.week}-${e.name}-${i}`}>
              <span>{STAFF_LABEL[e.kind]}　<b>{e.name}</b></span>
              <b>{e.age}歳</b>
            </li>
          ))}
        </ul>
      )}
      <h3 className={local.h3} style={{ marginTop: 22 }}>過去のリーディングジョッキー</h3>
      {history.length === 0 ? (
        <p className={css.note}>最初の1年が終わると、ここに並びます。</p>
      ) : (
        <ul className={local.list}>
          {history.map((h) => (
            <li key={h.season}>
              <span>{label(h.season)}　<b>{h.name}</b>（{h.wins}勝）</span>
              <b>あなた {h.playerRank}位（{h.playerWins}勝）</b>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

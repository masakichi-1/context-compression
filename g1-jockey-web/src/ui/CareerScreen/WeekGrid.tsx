import { VENUE_JA, type GridRace } from '../../career/ProgramCalendar';
import type { CareerRace } from '../../career/CareerTypes';
import local from './career.module.css';

/** The race number of a career race (older saves keep it only in the label, e.g. 京都3R). */
export const raceNoOf = (r: Pick<CareerRace, 'raceNo' | 'label'>): number | null => r.raceNo ?? (r.label ? Number(/(\d+)R/.exec(r.label)?.[1]) || null : null);
export const cellKey = (date: string, venueId: string, raceNo: number): string => `${date}|${venueId}|${raceNo}`;

const DAY_JA = ['日', '月', '火', '水', '木', '金', '土'];
const dayLabel = (date: string): string => {
  const d = new Date(`${date}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${DAY_JA[d.getUTCDay()]}）`;
};

/**
 * 週の依頼表: the week's meetings as a grid — a block for each day, a column for each course, a row for each race
 * (1R–12R) — with the class of the race in the cell. A cell is 依頼あり (gold) where the player has an offer, 依頼なし
 * (dark) elsewhere. Pressing a cell selects it, for the details below.
 */
export function WeekGrid({
  program,
  offered,
  selected,
  onSelect,
  here,
  canChoose,
  onChoose,
}: {
  program: GridRace[];
  offered: Set<string>;
  selected: string | null;
  onSelect: (key: string) => void;
  /** The course the player is at on each date. */
  here: Record<string, string>;
  /** Whether the course may still be changed (before the first ride of the week). */
  canChoose: boolean;
  onChoose: (date: string, venueId: string) => void;
}) {
  const days = [...new Set(program.map((r) => r.date))].sort();
  return (
    <div className={local.grid} data-testid="week-grid">
      {days.map((date) => {
        const rs = program.filter((r) => r.date === date);
        const venues = [...new Set(rs.map((r) => r.venueId))].sort();
        const rows = Math.max(...rs.map((r) => r.raceNo));
        return (
          <section key={date} className={local.gridDay} aria-label={dayLabel(date)}>
            <h3 className={local.gridHead}>{dayLabel(date)}</h3>
            <div className={local.gridCols} style={{ gridTemplateColumns: `1.6em repeat(${venues.length}, minmax(0, 1fr))` }}>
              <span />
              {venues.map((v) => {
                const mine = here[date] === v;
                return (
                  <button
                    key={v}
                    type="button"
                    className={`${local.gridVenue} ${local.gridVenueBtn} ${mine ? local.gridHere : ''}`}
                    disabled={mine || !canChoose}
                    aria-pressed={mine}
                    title={mine ? 'この日のあなたの競馬場' : canChoose ? `${VENUE_JA[v] ?? v}で乗る（今週の依頼は作り直されます）` : '今週は騎乗を始めたので変えられません'}
                    onClick={() => onChoose(date, v)}
                    data-testid={mine ? 'venue-here' : 'venue-choose'}
                  >
                    {VENUE_JA[v] ?? v}
                    {mine && <small>いる競馬場</small>}
                  </button>
                );
              })}
              {Array.from({ length: rows }, (_, i) => i + 1).flatMap((no) => [
                <span key={`n${no}`} className={local.gridNo}>{no}R</span>,
                ...venues.map((v) => {
                  const race = rs.find((r) => r.venueId === v && r.raceNo === no);
                  const key = cellKey(date, v, no);
                  if (!race) return <span key={key} className={local.gridEmpty} />;
                  const on = offered.has(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      className={`${local.cell} ${on ? local.cellOn : ''} ${selected === key ? local.cellSel : ''}`}
                      aria-pressed={selected === key}
                      aria-label={`${VENUE_JA[v] ?? v}${no}R ${race.short} ${on ? '依頼あり' : '依頼なし'}`}
                      data-offer={on ? 'yes' : 'no'}
                      onClick={() => onSelect(key)}
                    >
                      {race.short}
                    </button>
                  );
                }),
              ])}
            </div>
          </section>
        );
      })}
      <p className={local.gridNote}>各日、乗れるのは1つの競馬場だけです。競馬場の名前を押すと、その日にいる競馬場を変えられます（今週の最初の騎乗の前まで。依頼は作り直されます）。</p>
      <p className={local.gridLegend}>
        <span className={`${local.cell} ${local.cellOn} ${local.legendCell}`}>依頼あり</span>
        <span className={`${local.cell} ${local.legendCell}`}>依頼なし</span>
      </p>
    </div>
  );
}

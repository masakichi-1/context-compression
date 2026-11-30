/**
 * 審議と降着: after a race the stewards look at the interference (進路妨害) — a horse that moved over onto another and
 * checked it. When the horse that was hampered would have beaten the offender without it (the ground it lost is at
 * least the margin between them), the offender is placed just behind it: 降着. Pure, so it can be tested.
 */
export interface Incident {
  offender: number;
  victim: number;
  /** Ground the victim lost to the interference (m). */
  lostMeters: number;
}

/** Ground lost (m) at which an interference is so serious that the offender is disqualified (失格), whatever the margin. */
export const DISQUALIFY_LOSS = 6;
/** Riding suspension (騎乗停止, in weeks) for a disqualification: 2, or 4 for a very serious one. */
export function suspensionWeeks(lostMeters: number): number {
  return lostMeters >= 10 ? 4 : 2;
}

export interface Demotion {
  /** 降着 (moved down behind the horse hampered) or 失格 (placed last and excluded), with the suspension that goes with 失格. */
  penalty: 'demotion' | 'disqualified';
  suspensionWeeks: number;
  offender: number;
  victim: number;
  /** Places before and after (1-based). */
  from: number;
  to: number;
  lostMeters: number;
  /** The margin between the two at the line (m). */
  gapMeters: number;
}

/** Less than this much lost ground is a racing incident, not an interference. */
export const MIN_LOSS_METERS = 1.5;

/**
 * `order` is the finishing order (first first): each entry's horse index and its margin behind the horse in front
 * (m; 0 for the winner). Returns the new order of horse indices and the demotions made.
 */
export function stewardsInquiry(order: { index: number; gapBehindPrev: number }[], incidents: Incident[]): { order: number[]; demotions: Demotion[]; inquired: Incident[] } {
  const original = order.map((o) => o.index);
  const startPos = new Map(original.map((idx, i) => [idx, i]));
  const gapFrom = (a: number, b: number): number => {
    // margin between the horse at original position a (ahead) and b (behind)
    let g = 0;
    for (let k = a + 1; k <= b; k++) g += order[k]!.gapBehindPrev;
    return g;
  };
  // sum the incidents of each pair
  const pairs = new Map<string, Incident>();
  for (const inc of incidents) {
    const key = `${inc.offender}>${inc.victim}`;
    const p = pairs.get(key);
    if (p) p.lostMeters += inc.lostMeters;
    else pairs.set(key, { ...inc });
  }
  const list = [...pairs.values()].filter((p) => p.lostMeters >= MIN_LOSS_METERS).sort((a, b) => b.lostMeters - a.lostMeters);
  const cur = [...original];
  const demotions: Demotion[] = [];
  const done = new Set<number>();
  for (const p of list) {
    if (done.has(p.offender)) continue;
    const so = startPos.get(p.offender);
    const sv = startPos.get(p.victim);
    if (so === undefined || sv === undefined || so >= sv) continue; // the victim finished ahead anyway
    const gap = gapFrom(so, sv);
    if (p.lostMeters >= DISQUALIFY_LOSS) {
      // 失格: the offender is taken out of the order and placed last
      const from = cur.indexOf(p.offender);
      cur.splice(from, 1);
      cur.push(p.offender);
      done.add(p.offender);
      demotions.push({ penalty: 'disqualified', suspensionWeeks: suspensionWeeks(p.lostMeters), offender: p.offender, victim: p.victim, from: from + 1, to: cur.length, lostMeters: p.lostMeters, gapMeters: gap });
      continue;
    }
    if (gap > p.lostMeters) continue; // it would not have changed the order
    const from = cur.indexOf(p.offender);
    const vi = cur.indexOf(p.victim);
    if (from < 0 || vi < 0 || from > vi) continue;
    cur.splice(from, 1);
    cur.splice(cur.indexOf(p.victim) + 1, 0, p.offender);
    done.add(p.offender);
    demotions.push({ penalty: 'demotion', suspensionWeeks: 0, offender: p.offender, victim: p.victim, from: from + 1, to: cur.indexOf(p.offender) + 1, lostMeters: p.lostMeters, gapMeters: gap });
  }
  return { order: cur, demotions, inquired: list };
}

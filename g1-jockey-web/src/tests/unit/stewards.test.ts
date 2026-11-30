import { describe, expect, it } from 'vitest';
import { DISQUALIFY_LOSS, MIN_LOSS_METERS, stewardsInquiry, suspensionWeeks } from '../../racing/Stewards';

// finishing order 0,1,2,3,4 with these margins behind the horse in front (m)
const order = [
  { index: 0, gapBehindPrev: 0 },
  { index: 1, gapBehindPrev: 1.2 },
  { index: 2, gapBehindPrev: 0.5 },
  { index: 3, gapBehindPrev: 6 },
  { index: 4, gapBehindPrev: 3 },
];

describe('審議と降着 (Phase 10-G)', () => {
  it('moves an offender down behind the horse it hampered when the lost ground exceeds the margin', () => {
    // horse 0 (1st) hampered horse 2 (3rd), who lost 4 m; the margin between them is 1.2 + 0.5 = 1.7 m
    const r = stewardsInquiry(order, [{ offender: 0, victim: 2, lostMeters: 4 }]);
    expect(r.order).toEqual([1, 2, 0, 3, 4]);
    expect(r.demotions).toHaveLength(1);
    expect(r.demotions[0]).toMatchObject({ offender: 0, victim: 2, from: 1, to: 3 });
    expect(r.demotions[0]!.gapMeters).toBeCloseTo(1.7, 5);
  });

  it('leaves the order alone when the hampered horse could not have caught the offender, or finished ahead anyway', () => {
    // victim 3 lost 2 m but is 7.7 m behind horse 0: no change
    expect(stewardsInquiry(order, [{ offender: 0, victim: 3, lostMeters: 2 }]).order).toEqual([0, 1, 2, 3, 4]);
    // the offender finished behind its victim
    expect(stewardsInquiry(order, [{ offender: 3, victim: 1, lostMeters: 9 }]).order).toEqual([0, 1, 2, 3, 4]);
  });

  it('ignores a trifle (a racing incident), but still reports it as looked at when it is large enough to inquire', () => {
    expect(stewardsInquiry(order, [{ offender: 0, victim: 1, lostMeters: MIN_LOSS_METERS - 0.1 }]).inquired).toHaveLength(0);
    const r = stewardsInquiry(order, [{ offender: 0, victim: 4, lostMeters: MIN_LOSS_METERS + 0.1 }]);
    expect(r.inquired).toHaveLength(1);
    expect(r.demotions).toHaveLength(0);
  });

  it('adds up the incidents of a pair, and demotes each offender once', () => {
    const r = stewardsInquiry(order, [
      { offender: 0, victim: 1, lostMeters: 1 },
      { offender: 0, victim: 1, lostMeters: 1 },
      { offender: 0, victim: 2, lostMeters: 3 },
    ]);
    expect(r.demotions.filter((d) => d.offender === 0)).toHaveLength(1);
    expect([...r.order].sort()).toEqual([0, 1, 2, 3, 4]);
  });

  it('disqualifies a serious offender (placed last, whatever the margin) with a riding suspension; a lesser one is only moved down', () => {
    // horse 0 won by 9 m (so the margin alone would not move it) but cut across horse 3 and cost it a lot
    const wide = [
      { index: 0, gapBehindPrev: 0 },
      { index: 1, gapBehindPrev: 9 },
      { index: 2, gapBehindPrev: 2 },
      { index: 3, gapBehindPrev: 2 },
    ];
    const r = stewardsInquiry(wide, [{ offender: 0, victim: 3, lostMeters: DISQUALIFY_LOSS + 1 }]);
    expect(r.order).toEqual([1, 2, 3, 0]);
    expect(r.demotions[0]).toMatchObject({ penalty: 'disqualified', offender: 0, from: 1, to: 4, suspensionWeeks: 2 });
    const lesser = stewardsInquiry(wide, [{ offender: 0, victim: 3, lostMeters: DISQUALIFY_LOSS - 2 }]);
    expect(lesser.demotions).toHaveLength(0); // 13 m behind: it would not have changed the order
    expect(suspensionWeeks(DISQUALIFY_LOSS)).toBe(2);
    expect(suspensionWeeks(12)).toBe(4);
  });
});

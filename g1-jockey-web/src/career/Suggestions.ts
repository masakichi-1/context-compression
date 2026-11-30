import { RandomGenerator } from '../core/RandomGenerator';
import { horseRating, reputation } from './CareerProgression';
import { OWNER_POLICY_LABEL, type CareerHorse, type CareerState, type Instruction, type SuggestionKind } from './CareerTypes';

/**
 * 進言: the player, as a horse's 主戦騎手, asks its connections for something — a rest, a different distance, a graded
 * race, a different way of running. The trainer and owner may say no. The answer is a sum of reasons, each shown to the
 * player: how far each trusts the jockey, the jockey's name and skill, how long they have ridden the horse together,
 * the trainer's character, the owner's policy, the state of the horse (tired? how good? how it has been running?),
 * whether it fits the horse (its distance range, its style, its temper) and whether the jockey has been asking too much.
 */
export const SUGGESTION_LABEL: Record<SuggestionKind, string> = {
  rest: '休ませたい',
  shorter: '距離を短くしたい',
  longer: '距離を延ばしたい',
  graded: '重賞に挑戦させたい',
  front: '前目で運びたい',
  settle: '折り合い重視で運びたい',
  closer: '後ろから脚を溜めたい',
};
export const SUGGESTION_GROUP: { label: string; kinds: SuggestionKind[] }[] = [
  { label: '調整', kinds: ['rest'] },
  { label: '次のレース', kinds: ['shorter', 'longer', 'graded'] },
  { label: '作戦', kinds: ['front', 'settle', 'closer'] },
];

export interface Reason {
  /** What was weighed, in words. */
  text: string;
  /** Plus for, minus against. */
  value: number;
}
export interface SuggestionResult {
  kind: SuggestionKind;
  accepted: boolean;
  /** Sum of the reasons plus a little chance. */
  score: number;
  reasons: Reason[];
  /** The answer, in the trainer's words. */
  message: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const COOLDOWN_WEEKS = 3;

/** The weeks since the player last asked about this horse (any kind), or Infinity. */
export function weeksSinceAsked(s: CareerState, horseId: string): number {
  const last = [...(s.suggestions ?? [])].reverse().find((r) => r.horseId === horseId);
  return last ? s.week - last.week : Infinity;
}

export const lastDistanceOf = (s: CareerState, h: CareerHorse): number | null => [...s.history].reverse().find((r) => r.horseId === h.data.id && r.distance)?.distance ?? null;

const TACTIC_FIT: Record<Instruction, string[]> = { front: ['front', 'stalker'], settle: ['stalker', 'midpack', 'front', 'closer'], closer: ['closer', 'midpack'], free: [] };

export function evaluateSuggestion(s: CareerState, h: CareerHorse, kind: SuggestionKind): SuggestionResult {
  const trainer = s.trainers.find((t) => t.id === h.trainerId)!;
  const owner = s.owners.find((o) => o.id === h.ownerId)!;
  const me = s.jockeys.find((j) => j.id === s.playerId)!;
  const reasons: Reason[] = [];
  const add = (text: string, value: number) => reasons.push({ text, value: Math.round(value * 10) / 10 });

  add('最初は聞き入れにくい', -10);
  const tt = s.trust.trainers[trainer.id] ?? 30;
  const ot = s.trust.owners[owner.id] ?? 30;
  add(tt >= 55 ? '調教師があなたを信頼している' : tt < 35 ? '調教師の信頼がまだ足りない' : '調教師との信頼は普通', (tt - 30) * 0.35);
  add(ot >= 55 ? '馬主があなたを信頼している' : ot < 35 ? '馬主の信頼がまだ足りない' : '馬主との信頼は普通', (ot - 30) * 0.25);
  const rep = reputation(me, s.week);
  add(rep >= 30 ? '騎手としての名前と実績がある' : rep < 5 ? '騎手としてはまだ無名' : '騎手としての評判は普通', clamp(rep / 10, -3, 8));
  add(h.playerRides >= 3 ? 'この馬に何度も乗っている' : '乗った回数が少ない', Math.min(6, h.playerRides * 1.2));
  const styleBonus = trainer.style === 'mentor' ? 4 : trainer.style === 'closed' ? -6 : -1;
  add(trainer.style === 'mentor' ? '調教師は若手の意見を聞いてくれる人' : trainer.style === 'closed' ? '調教師は新人の口出しを嫌う' : '調教師は実績を重んじる', styleBonus);
  const strict = (trainer.strictness - 0.5) * 10 * (kind === 'front' || kind === 'settle' || kind === 'closer' ? 2 : 1);
  add(strict > 1 ? '調教師は自分の作戦にこだわる' : strict < -1 ? '調教師は柔軟に聞いてくれる' : '調教師のこだわりは普通', -strict);

  // asking too often
  const since = weeksSinceAsked(s, h.data.id);
  if (since < 1) add('今週すでに進言した', -25);
  else if (since < COOLDOWN_WEEKS) add('進言したばかりで、しつこいと思われる', -12);

  const recent = s.history.filter((r) => r.horseId === h.data.id).slice(-3);
  const recentWin = recent.some((r) => r.place <= 3);
  const rating = horseRating(h, s.week);
  const reasonsKind = (): void => {
    switch (kind) {
      case 'rest': {
        if (h.fatigue > 0.6) add('馬は疲れがたまっている', 15);
        else if (h.fatigue > 0.4) add('馬に少し疲れがある', 8);
        else if (h.fatigue < 0.2) add('馬は元気で、休ませる理由がない', -12);
        if (owner.policy === 'results' && recentWin) add('馬主は結果重視で、成績が良いうちは走らせたい', -8);
        if (owner.policy === 'loyal') add('馬主は人を信じて任せてくれる', 3);
        if (h.condition < 0.4) add('馬の調子が落ちている', 6);
        break;
      }
      case 'graded': {
        if (h.horseClass !== 'open') {
          add('まだオープンクラスに上がっていない', -60);
          break;
        }
        add(rating >= 62 ? '馬の力は重賞でも通用しそう' : rating >= 55 ? '重賞では厳しいかもしれない' : '重賞には力が足りない', (rating - 58) * 0.9);
        if (owner.policy === 'bigName') add('馬主は大きなレースに出したい', 8);
        if (h.fatigue > 0.5) add('馬に疲れが残っている', -8);
        break;
      }
      case 'shorter':
      case 'longer': {
        const last = lastDistanceOf(s, h);
        const mid = (h.data.aptitudes.distance.min + h.data.aptitudes.distance.max) / 2;
        const ref = last ?? mid;
        const lo = h.data.aptitudes.distance.min;
        const hi = h.data.aptitudes.distance.max;
        if (kind === 'shorter') {
          const fits = lo < ref - 200;
          add(fits ? '馬の適性距離は、もっと短いところにありそう' : '馬の適性距離を考えると、短くする意味が薄い', fits ? 10 : -8);
        } else {
          const fits = hi > ref + 200;
          add(fits ? '馬の適性距離は、もっと長いところにありそう' : '馬の適性距離を考えると、延ばすのは無理がある', fits ? 10 : -8);
        }
        if (h.data.characters?.includes('keen') && kind === 'longer') add('折り合いに不安がある馬で、距離延長は怖い', -6);
        break;
      }
      default: {
        const style = h.data.aptitudes.runningStyle;
        const fit = TACTIC_FIT[kind as Instruction].includes(style);
        add(fit ? 'その作戦は馬の脚質に合っている' : 'その作戦は馬の脚質に合わない', fit ? 8 : -10);
        if (kind === 'settle') add(h.peak.temperament >= 65 ? '気性が難しく、折り合いは大事' : '折り合いに困る馬ではない', h.peak.temperament >= 65 ? 10 : -2);
        if (recentWin) add('最近の成績が悪くなく、今のやり方を変えたくない', -6);
        else add('最近の成績が良くなく、変える余地がある', 5);
      }
    }
  };
  reasonsKind();

  const rng = new RandomGenerator(`${s.seed}:suggest:${h.data.id}:${s.week}:${kind}:${(s.suggestions ?? []).length}`);
  const noise = rng.gaussian(0, 5);
  const score = reasons.reduce((a, r) => a + r.value, 0) + noise;
  const accepted = score >= 0;
  const top = [...reasons].filter((r) => (accepted ? r.value > 0 : r.value < 0)).sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  const why = top[0]?.text ?? (accepted ? 'それもそうだな' : '今回は見送ろう');
  const policy = OWNER_POLICY_LABEL[owner.policy];
  const message = accepted
    ? `${trainer.name}「${SUGGESTION_LABEL[kind]}、か。${why}。分かった、そうしよう。」`
    : `${trainer.name}「${SUGGESTION_LABEL[kind]}、か。${why}。今回は見送らせてほしい。」（${owner.name}は${policy}）`;
  return { kind, accepted, score: Math.round(score * 10) / 10, reasons, message };
}

/** What an accepted suggestion does to the horse's plan. */
export function applyPlan(s: CareerState, h: CareerHorse, kind: SuggestionKind): void {
  const plan = (h.plan = { ...(h.plan ?? { week: s.week }), week: s.week });
  switch (kind) {
    case 'rest':
      plan.restUntil = s.week + 3;
      h.fatigue = Math.max(0, h.fatigue - 0.25);
      break;
    case 'shorter':
    case 'longer':
      plan.distance = kind;
      break;
    case 'graded':
      plan.graded = true;
      break;
    default:
      plan.tactic = kind;
  }
}

/** Clears the parts of a plan that have been carried out or have gone stale (call after the horse has raced and each week). */
export function settlePlan(s: CareerState, h: CareerHorse, ran: { graded: boolean } | null): void {
  const p = h.plan;
  if (!p) return;
  if (ran) {
    delete p.tactic;
    delete p.distance;
    if (ran.graded) delete p.graded;
  }
  if (p.restUntil !== undefined && p.restUntil <= s.week) delete p.restUntil;
  if (s.week - p.week > 8) {
    delete p.distance;
    delete p.graded;
    delete p.tactic;
  }
  if (!p.restUntil && !p.distance && !p.graded && !p.tactic) delete h.plan;
}

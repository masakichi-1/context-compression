/**
 * 実況: the play-by-play announcer. It reads the field (who is where) and says one line at a time at the moments a
 * racecourse announcer would: the start, the first to the front, the halfway point, 残り800 / 直線 / 残り200, a
 * change of the lead, your own horse moving up, the finish. Pure (no DOM), so it can be tested; the screen shows the
 * line as a caption and, if asked, speaks it.
 */
export type CommentaryMode = 'text' | 'voice' | 'off';
export const COMMENTARY_MODES: { value: CommentaryMode; label: string }[] = [
  { value: 'text', label: '字幕' },
  { value: 'voice', label: '字幕と声（端末の読み上げ）' },
  { value: 'off', label: 'なし' },
];

export interface CommentaryRunner {
  /** Number on the saddle cloth (1-based). */
  no: number;
  name: string;
  /** Metres run along the course. */
  progress: number;
  finished: boolean;
  /** 落馬: came down and is out of the race. */
  fell?: boolean;
}
export interface CommentarySnapshot {
  elapsed: number;
  /** The gate has opened. */
  started: boolean;
  distance: number;
  runners: CommentaryRunner[];
  /** Index (into runners) of the player's horse. */
  me: number;
}
export interface Line {
  text: string;
  /** Spoken straight away even right after another line (start, finish). */
  urgent: boolean;
}

const LENGTH = 2.4; // metres in one 馬身
const MIN_GAP = 2.4; // seconds between ordinary lines

const lengthsText = (m: number): string => {
  const l = m / LENGTH;
  if (l < 0.1) return 'ハナ差';
  if (l < 0.3) return 'アタマ差';
  if (l < 0.6) return 'クビ差';
  if (l < 1.5) return `${l < 1.05 ? '1' : '1と1/2'}馬身`;
  if (l < 10) return `${Math.round(l)}馬身`;
  return '大差';
};

export class Commentator {
  private fired = new Set<string>();
  private last = -Infinity;
  private leader = -1;
  private myBest = Infinity;
  private myRank = 0;
  private myAt = -Infinity;
  private lastLead = -Infinity;

  update(s: CommentarySnapshot): Line | null {
    if (!s.started || s.runners.length === 0) return null;
    const t = s.elapsed;
    const order = s.runners.map((r, i) => ({ r, i })).filter((x) => !x.r.fell).sort((a, b) => b.r.progress - a.r.progress);
    if (order.length === 0) return null;
    const a = order[0]!;
    const b = order[1];
    const c = order[2];
    const remaining = Math.max(0, s.distance - a.r.progress);
    const label = (x: CommentaryRunner) => `${x.no}番${x.name}`;
    const rank = Math.max(1, order.findIndex((x) => x.i === s.me) + 1);
    const me = s.runners[s.me]!;
    const ready = t - this.last >= MIN_GAP;
    const say = (key: string, text: string, urgent = false): Line | null => {
      if (key && this.fired.has(key)) return null;
      if (!urgent && !ready) return null;
      if (key) this.fired.add(key);
      this.last = t;
      return { text, urgent };
    };

    // 落馬: a horse that came down is announced at once
    for (const [i, r] of s.runners.entries()) {
      if (!r.fell || this.fired.has(`fell-${i}`)) continue;
      this.fired.add(`fell-${i}`);
      this.last = t;
      return { text: i === s.me ? `あなたの${label(r)}が落馬！競走を中止しました。` : `${label(r)}が落馬！競走を中止しました。`, urgent: true };
    }
    // the finish: the winner, then the player's own horse
    if (a.r.finished) {
      const won = say('win', `${label(a.r)}、ゴールイン！${b ? ` ${lengthsText(a.r.progress - b.r.progress > 0 ? Math.min(a.r.progress - b.r.progress, 40) : 0.1)}の差で${label(b.r)}` : ''}${c ? `、続いて${label(c.r)}` : ''}。`, true);
      if (won) return won;
    }
    if (me.fell) return null; // no more to say to a rider who is down
    if (me.finished && !this.fired.has('me-finish')) {
      const l = say('me-finish', `あなたの${label(me)}は${rank}着でゴール。`, true);
      if (l) return l;
    }
    if (a.r.finished) return null;

    // the start
    const l0 = say('start', '各馬、一斉にスタートしました！', true);
    if (l0) return l0;
    if (a.r.progress >= 60 && !this.fired.has('late')) {
      const sorted = [...s.runners].sort((x, y) => x.progress - y.progress);
      const med = sorted[Math.floor(sorted.length / 2)]!.progress;
      const slow = sorted[0]!;
      this.fired.add('late');
      if (med - slow.progress >= 14 && ready) {
        this.last = t;
        return { text: `${label(slow)}は出遅れました。`, urgent: false };
      }
    }
    if (a.r.progress >= 220 && s.distance >= 1000) {
      const l = say('front', `先手を取ったのは${label(a.r)}。${b ? `${label(b.r)}が続きます。` : ''}`);
      if (l) return l;
    }
    // the lead changes hands (early on the order is still settling, so it is followed silently)
    if (a.r.progress <= 300 || this.leader < 0) this.leader = a.i;
    else if (a.i !== this.leader && remaining > 60 && ready && t - this.lastLead >= 4 && a.r.progress - s.runners[this.leader]!.progress > 1) {
      this.leader = a.i;
      this.lastLead = t;
      this.last = t;
      return { text: `${label(a.r)}が先頭に立ちました！`, urgent: false };
    }

    if (s.distance >= 1400 && a.r.progress >= s.distance / 2) {
      const l = say('half', `中間点を通過。先頭は${label(a.r)}、${b ? `${lengthsText(a.r.progress - b.r.progress)}離して${label(b.r)}。` : ''}`);
      if (l) return l;
    }
    if (s.distance >= 1800 && remaining <= 800) {
      const l = say('r800', `残り800を切りました。先頭は${label(a.r)}。`);
      if (l) return l;
    }
    if (remaining <= 420) {
      const l = say('straight', `各馬、直線に向きます！ 先頭は${label(a.r)}${b ? `、${label(b.r)}が並びかける` : ''}！`);
      if (l) return l;
    }
    if (remaining <= 200) {
      const gap = b ? a.r.progress - b.r.progress : 99;
      const l = say('r200', gap < 3.6 && b ? `残り200！ ${label(a.r)}と${label(b.r)}の競り合い！` : `残り200！ ${label(a.r)}が抜け出した、リードは${b ? lengthsText(gap) : '大きい'}！`);
      if (l) return l;
    }

    // your own horse
    if (remaining > 150 && a.r.progress > 400 && ready && t - this.myAt >= 7) {
      if (rank <= 3 && this.myBest > 3) {
        this.myBest = rank;
        this.myRank = rank;
        this.myAt = t;
        this.last = t;
        return { text: `あなたの${label(me)}、${rank}番手に上がってきた！`, urgent: false };
      }
      if (this.myRank && rank >= this.myRank + 3) {
        this.myRank = rank;
        this.myAt = t;
        this.last = t;
        return { text: `${label(me)}は${rank}番手、少し後ろに下がりました。`, urgent: false };
      }
      if (rank <= this.myRank - 2 && rank > 3) {
        this.myRank = rank;
        this.myAt = t;
        this.last = t;
        return { text: `${label(me)}、${rank}番手まで押し上げます！`, urgent: false };
      }
      if (!this.myRank) this.myRank = rank;
    }
    return null;
  }
}

/** Reads a line aloud with the device's own voice (Web Speech). Does nothing where there is none. */
export function speak(text: string, urgent: boolean): void {
  try {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return;
    if (urgent || synth.speaking) synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP';
    u.rate = 1.2;
    synth.speak(u);
  } catch {
    /* no voice: the caption is still shown */
  }
}

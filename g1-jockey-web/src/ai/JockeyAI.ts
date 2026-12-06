import { characterEffect } from '../horse/HorseCharacter';
import type { RiderFeedback } from '../controller/PlayerController';
import type { RandomGenerator } from '../core/RandomGenerator';
import { NEUTRAL_RIDER_INPUT, type HorseRaceState, type RiderInput } from '../core/Types';
import { normalizeAbility } from '../horse/HorseAttributes';
import type { HorseData } from '../horse/HorseEntity';
import type { JockeyData } from '../jockey/JockeyEntity';
import { skillN } from '../jockey/JockeySkills';
import type { PackInfo } from '../racing/PackFormation';
import { combineDecision, type Decision } from './DecisionEngine';
import { planPath } from './PathPlanner';
import { perceive } from './PerceptionSystem';
import { personalityOf, type Personality } from './PersonalityModel';
import { TacticalPlanner } from './TacticalPlanner';

/** Everything an AI jockey may look at when deciding (no other riders' inputs). */
export interface AIView {
  index: number;
  states: readonly HorseRaceState[];
  active: readonly boolean[];
  pack: PackInfo;
  rank: number;
  fieldSize: number;
  remaining: number;
  distance: number;
  curvatureAhead: number;
  /** The sharpest bend in the next ~160 m (1/m): a wide horse takes back in time to get in before it. */
  bendAhead?: number;
  minLane: number;
  maxLane: number;
  bodyLength: number;
  bodyWidth: number;
  /** 千直: the field heads for the outer rail (1) or not (0). */
  outerBias?: number;
  fb: RiderFeedback;
}

/**
 * AI jockey (spec §7). Decides at aiHz (perception → tactics → path →
 * decision) and executes the decision every sim tick as a RiderInput,
 * which goes through the same PlayerController as the player's input.
 */
export class JockeyAI {
  readonly personality: Personality;
  readonly tactics: TacticalPlanner;
  private decision: Decision | null = null;
  private readonly rhythmN: number;
  private readonly perceptionN: number;
  private readonly hangSkill: number;
  private prevPhase = 0;
  private strokeTarget = 0;
  private lastWhip = -Infinity;
  private lastShow = -Infinity;
  private t = 0;
  kickStartRemaining: number | null = null;
  /** A front-runner goes for the lead out of the gate rather than taking back. */
  private readonly front: boolean;

  constructor(
    horse: HorseData,
    jockey: JockeyData,
    private readonly rng: RandomGenerator,
    /** Judged even-pace speed for this horse and distance (m/s), see evenPaceSpeed. */
    evenPace = NaN,
    /** The tempo of this race (1 = even pace): the front-runners set it, the others follow part of the way. */
    tempo = 1,
  ) {
    this.personality = personalityOf(jockey);
    this.front = horse.aptitudes.runningStyle === 'front';
    const a = horse.abilities;
    this.rhythmN = skillN(jockey.skills.rhythm);
    this.perceptionN = skillN(jockey.skills.perception);
    this.hangSkill = 1 + 0.6 * skillN(jockey.skills.restraint);
    // A horse with a known character is ridden to it: the drive starts earlier or later, the pace is pressed or not.
    const ch = horse.characters?.length ? characterEffect(horse.characters) : null;
    const jitter = rng.gaussian(0, 60 * (1.2 - this.perceptionN)) + (ch?.kick ?? 0);
    const paceIntent = Math.min(1, Math.max(0, this.personality.aggression + rng.gaussian(0, 0.25) + 0.3 * (ch?.pace ?? 0)));
    // Pace judgement: true even pace ± judgement error, pushed faster by intent to force it.
    const style = horse.aptitudes.runningStyle;
    const tempoFactor = 1 + (tempo - 1) * (style === 'front' ? 1.8 : 1.3);
    const leadPace = evenPace * tempoFactor * (1 + 0.05 * (paceIntent - 0.5) + rng.gaussian(0, 0.02 * (1.2 - this.perceptionN)));
    this.tactics = new TacticalPlanner(
      horse.aptitudes.runningStyle,
      this.personality,
      normalizeAbility(a.temperament),
      normalizeAbility(a.endurance),
      normalizeAbility(a.burst),
      jitter,
      paceIntent,
      leadPace,
    );
    this.resampleStroke();
  }

  get current(): Decision | null {
    return this.decision;
  }

  plan(v: AIView): void {
    const me = v.states[v.index]!;
    const rankNoise = this.rng.gaussian(0, 0.04 * (1 - this.perceptionN));
    const rankFraction = Math.min(1, Math.max(0, (v.rank - 1) / Math.max(1, v.fieldSize - 1) + rankNoise));
    // the gap to the nearest horse ahead (any lane): how the field is strung out
    let gap = Infinity;
    for (let j = 0; j < v.states.length; j++) {
      if (j === v.index || !v.active[j]) continue;
      const d = v.states[j]!.courseProgress - me.courseProgress;
      // (only a horse in this horse's own path: one a lane over can be run up alongside — a field packs two and three abreast)
      if (d > 0.5 && d < gap && Math.abs(v.states[j]!.lane - me.lane) < v.bodyWidth * 1.5) gap = d;
    }
    const t = this.tactics.decide({ gapAhead: gap, remaining: v.remaining, distance: v.distance, rankFraction, speed: me.speed, isLeading: v.rank === 1, clearAhead: v.pack.clearAhead, fb: v.fb, isBlocked: v.pack.isBlocked });
    if (t.phase === 'kick' && this.kickStartRemaining === null) this.kickStartRemaining = v.remaining;
    const others = perceive(v.index, v.states, v.active, this.perceptionN, this.rng);
    const path = planPath(
      {
        lane: me.lane,
        speed: me.speed,
        minLane: v.minLane,
        maxLane: v.maxLane,
        curvatureAhead: v.curvatureAhead,
        wantProgress: t.wantProgress,
        remaining: v.remaining,
        others,
        bodyLength: v.bodyLength,
        bodyWidth: v.bodyWidth,
        ...(v.outerBias ? { outerBias: v.outerBias } : {}),
        ...(t.phase === 'break' ? { early: true } : {}),
      },
      this.personality,
      this.decision?.targetLane ?? null,
    );
    // 入れてもらう: a horse out wide with the horses on its inside level with it eases a little, so that the gap opens and it can
    // tuck in behind them (a field is not run side by side across the track)
    // (only with a bend coming: on a long straight there is no ground to save, and dropping back costs the position)
    if (t.phase !== 'kick' && v.rank > 1 && Math.max(Math.abs(v.curvatureAhead), v.bendAhead ?? 0) > 0.002 && me.lane - v.minLane > 2.5 && path.target <= me.lane + 0.1 && !(t.phase === 'break' && this.front) && v.fb.composure > 0.6) {
      const wall = others.some((o) => o.ds > -v.bodyLength * 0.6 && o.ds < v.bodyLength * 2.5 && o.dd < -v.bodyWidth * 0.4 && o.dd > -v.bodyWidth * 3.2);
      if (wall) t.restrain = Math.min(0.7, Math.max(t.restrain, 0.25));
    }
    this.decision = combineDecision(t, path.target);
  }

  input(dt: number, state: Readonly<HorseRaceState>, fb: RiderFeedback): RiderInput {
    this.t += dt;
    const d = this.decision;
    if (!d) return { ...NEUTRAL_RIDER_INPUT };
    const input: RiderInput = { ...NEUTRAL_RIDER_INPUT, restrain: d.restrain, push: d.push, posture: d.phase === 'kick' ? 1 : 0 };
    // Strokes on the stride beat, with a skill-dependent timing error.
    if (d.push > 0 && this.strokeOnBeat(fb)) input.pushStroke = true;
    this.prevPhase = fb.stridePhase;
    if (d.whipEvery !== null && this.t - this.lastWhip >= d.whipEvery) {
      input.whip = 'right';
      this.lastWhip = this.t;
    }
    if (fb.focus < 0.7 && this.t - this.lastShow > 2) {
      input.showWhip = true;
      this.lastShow = this.t;
    }
    const laneError = d.targetLane - state.lane;
    input.rein = Math.max(-1, Math.min(1, 0.8 * laneError - fb.hang * this.hangSkill));
    return input;
  }

  /**
   * True the tick the stride crosses this jockey's (skill-dependent, slightly off) beat. The player's rider uses it
   * too: the player decides how hard to push, the jockey's own timing makes the strokes.
   */
  strokeOnBeat(fb: RiderFeedback): boolean {
    const crossed =
      this.prevPhase <= fb.stridePhase
        ? this.prevPhase < this.strokeTarget && fb.stridePhase >= this.strokeTarget
        : this.prevPhase < this.strokeTarget || fb.stridePhase >= this.strokeTarget;
    if (crossed) this.resampleStroke();
    return crossed;
  }

  /** The route the jockey would take (the lane to steer to) and nothing else, for a rider who does not steer. */
  steer(state: Readonly<HorseRaceState>, fb: RiderFeedback): number {
    const d = this.decision;
    if (!d) return 0;
    return Math.max(-1, Math.min(1, 0.8 * (d.targetLane - state.lane) - fb.hang * this.hangSkill));
  }

  private resampleStroke(): void {
    const e = this.rng.gaussian(0, 0.22 * (1 - this.rhythmN));
    this.strokeTarget = ((e % 1) + 1) % 1;
  }
}

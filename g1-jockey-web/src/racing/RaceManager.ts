import { DEFAULT_JUMPING } from '../horse/JumpGrade';
import { jumpProgress } from './Jumps';
import { stewardsInquiry, type Incident } from './Stewards';
import { FALL_APPROACH, FALL_CHANCE, FALL_MIN_SPEED, FALL_OFFENDER_SHARE, rollOutcome, type AccidentOutcome } from './Accidents';
import { raceDayMotivation } from '../horse/HorseCharacter';
import { JockeyAI, type AIView } from '../ai/JockeyAI';
import { evenPaceSpeed } from '../ai/TacticalPlanner';
import { DEFAULT_PHYSICS_CONFIG, type PhysicsConfig } from '../config/PhysicsConfig';
import { DEFAULT_RACE_CONFIG, type RaceConfig } from '../config/RaceConfig';
import { DEFAULT_RIDING_CONFIG, type RidingConfig } from '../config/RidingConfig';
import { PlayerController, type RiderFeedback } from '../controller/PlayerController';
import { GameEngine, type SimulationSystem } from '../core/GameEngine';
import { RandomGenerator } from '../core/RandomGenerator';
import { NEUTRAL_RIDER_INPUT, type Going, type HorseRaceState, type RaceContext, type RiderInput, type Weather } from '../core/Types';
import { NORMAL_RACE_DAY, type HorseData, type HorseRaceDay } from '../horse/HorseEntity';
import type { JockeyData } from '../jockey/JockeyEntity';
import { ContactModel } from '../physics/ContactModel';
import { draftingSaving } from '../physics/DraftingModel';
import { HorsePhysics } from '../physics/HorsePhysics';
import { FinishJudge } from './FinishJudge';
import { OvertakingSystem } from './OvertakingSystem';
import { computePack, type PackInfo } from './PackFormation';
import { RaceCourse, type CourseData } from './RaceCourse';
import type { RaceResult, RunnerResult } from './RaceResult';

/** What an external rider (player, test script) sees each tick. */
export interface RunnerView {
  index: number;
  state: Readonly<HorseRaceState>;
  fb: RiderFeedback;
  rank: number;
  fieldSize: number;
  remaining: number;
  pack: PackInfo;
}

export type ExternalRider = (view: RunnerView, dt: number) => RiderInput;

/** Adapts a solo RiderScript (scripted rider, tests) into an ExternalRider for a race. */
export function riderFromScript(script: (state: Readonly<HorseRaceState>, remaining: number, t: number, fb: RiderFeedback) => RiderInput): ExternalRider {
  let t = 0;
  return (view, dt) => {
    t += dt;
    return script(view.state, view.remaining, t, view.fb);
  };
}

export interface RaceEntry {
  horse: HorseData;
  jockey: JockeyData;
  day?: HorseRaceDay;
  /** Omit for an AI jockey. */
  rider?: ExternalRider;
}

export interface RaceSetup {
  /** Force the tempo of the race (1 = even pace); by default it comes from the front-runners and the draw. */
  tempo?: number;
  /**
   * The external rider only chooses how hard to ride (抑える / 馬なり / 追う): the horse is steered, the strokes are
   * timed and the whip is used by the jockey (as an AI jockey would), from the jockey's skills. Off by default:
   * scripted riders and tests keep full control.
   */
  assistPlayer?: boolean;
  course: CourseData;
  distance: number;
  going: Going;
  /** 天候 (Phase 9-6, visual): default from the going. */
  weather?: Weather;
  entries: RaceEntry[];
  seed: number | string;
  physics?: PhysicsConfig;
  riding?: RidingConfig;
  race?: RaceConfig;
}

interface Runner {
  index: number;
  entry: RaceEntry;
  physics: HorsePhysics;
  ctrl: PlayerController;
  state: HorseRaceState;
  ai: JockeyAI | null;
  /** For an external rider with `assistPlayer`: the jockey's own route-finding and stroke timing (the rider chooses 追う / 馬なり / 抑える and when to use the whip). */
  assist: JockeyAI | null;
  finished: boolean;
  blockedTicks: number;
  laneSum: number;
  ticks: number;
  kakariSum: number;
  placeAt: number[];
  travelledAtFinish: number;
  t600: number;
  behindAtHalf: number;
  /** Contact events (a contact starting after a tick without one). */
  contactEvents: number;
  inContact: boolean;
  /** 落馬 (競走中止): the horse came down in this race, at this tick (for the order among those who did). */
  fellTick: number | null;
  /** Speed at the moment the horse came down (for the slide in the picture). */
  fellSpeed: number;
  /** 障害: index of the next obstacle to meet, and seconds since the last take-off. */
  nextJump: number;
  /** 障害: course progress at the rider's last take-off request. */
  jumpTap: number | null;
  /** After a fence the horse is held to the speed it landed with for a moment (it has to gather itself). */
  jumpCap: number;
  jumpCapEnd: number;
  jumpT: number | null;
}

/** 障害: seconds in the air, height of the arc (m), speed lost at each obstacle (fraction, for an average horse), and the chance of coming down at one. */
export const JUMP_AIRTIME = 0.9;
export const JUMP_HEIGHT = 1.0;
export /** 障害: a request for the take-off counts from this far before the fence (metres). */
const JUMP_CUE_RANGE = 45;
/** … and the chance of coming down when the rider does not ask in time at all. */
const JUMP_MISS_FALL = 0.4;
const JUMP_SPEED_LOSS = 0.12;
export const JUMP_FALL_CHANCE = 0.0002;

/** Ground lost (m) to the horse hampered, per contact tick, at 1 m/s of lateral closing speed. */
export const FAULT_LOSS_PER_CONTACT = 0.5;

/**
 * Runs a race of up to 18 horses (spec §7, §8). Each tick: pack relations →
 * rider inputs (AI or external) → PlayerController commands with blocking
 * limits and drafting → simultaneous physics step → contact resolution →
 * finish judging. AI jockeys plan at aiHz via `aiStep`.
 */
export interface RiderVisual {
  phase: number;
  push: number;
  posture: number;
  restrain: number;
  whipStrikes: number;
  whipSide: 'left' | 'right';
  showWhips: number;
}

export class RaceManager implements SimulationSystem {
  readonly course: RaceCourse;
  readonly runners: Runner[];
  readonly states: HorseRaceState[];
  readonly cfg: RaceConfig;
  readonly contact: ContactModel;
  readonly judge: FinishJudge;
  readonly overtaking: OvertakingSystem;
  private readonly minLane: number;
  private readonly maxLane: number;
  private pack: PackInfo[] = [];
  private ranks: number[] = [];
  elapsed = 0;
  private tick = 0;
  /** How fast the field goes off (1 = even pace), set by the front-runners and the draw. */
  readonly tempo: number;
  /** While true the field stands in the gate and nothing moves (pre-race countdown). */
  holdAtGate = false;
  private readonly leaderSplits: { distance: number; time: number }[] = [];
  private nextLeaderSplit = 200;
  private readonly checkpoints: number[];

  constructor(readonly setup: RaceSetup) {
    if (setup.entries.length < 1 || setup.entries.length > 18) throw new Error(`RaceManager: 1..18 entries required (got ${setup.entries.length})`);
    const phys = setup.physics ?? DEFAULT_PHYSICS_CONFIG;
    this.cfg = setup.race ?? DEFAULT_RACE_CONFIG;
    this.course = new RaceCourse(setup.course, setup.distance, setup.going);
    this.minLane = phys.railClearance;
    this.maxLane = this.course.width - phys.railClearance;
    const rng = new RandomGenerator(setup.seed);
    // ペース: the front-runners set the tempo of the race (1 = even pace; above is a fast first half): fast with many of them, slow with none
    const fronts = setup.entries.filter((e) => e.horse.aptitudes.runningStyle === 'front').length;
    this.tempo = setup.tempo ?? Math.min(1.035, Math.max(0.965, 1 + rng.fork('tempo').gaussian(0, 0.017) + 0.006 * (Math.min(fronts, 5) - 2)));
    const ids = new Set<string>();
    this.runners = setup.entries.map((entry, index) => {
      if (ids.has(entry.horse.id)) throw new Error(`RaceManager: duplicate horse ${entry.horse.id}`);
      ids.add(entry.horse.id);
      // the willingness of a horse with a character is drawn per race (unless the entry fixes it)
      let day = entry.day ?? NORMAL_RACE_DAY;
      if (entry.horse.characters?.length && day.motivation === NORMAL_RACE_DAY.motivation) {
        day = { ...day, motivation: raceDayMotivation(entry.horse.characters, new RandomGenerator(`motivation:${setup.seed}:${entry.horse.id}`)) };
      }
      const physics = new HorsePhysics(entry.horse, day, this.course, phys);
      const ctrl = new PlayerController(entry.horse, entry.jockey, physics, rng.fork(`ctrl-${index}`), setup.riding ?? DEFAULT_RIDING_CONFIG);
      const lane = Math.min(this.maxLane, this.cfg.firstGateLane + index * this.cfg.gateSpacing);
      const state = physics.createInitialState(lane);
      state.raceState = 'running';
      return {
        index,
        entry,
        physics,
        ctrl,
        state,
        ai: entry.rider
          ? null
          : new JockeyAI(entry.horse, entry.jockey, rng.fork(`ai-${index}`), evenPaceSpeed(physics.stamina, physics.profile, setup.distance), this.tempo),
        assist: entry.rider && setup.assistPlayer ? new JockeyAI(entry.horse, entry.jockey, rng.fork(`assist-${index}`), evenPaceSpeed(physics.stamina, physics.profile, setup.distance), this.tempo) : null,
        finished: false,
        blockedTicks: 0,
        laneSum: 0,
        ticks: 0,
        kakariSum: 0,
        placeAt: [],
        travelledAtFinish: NaN,
        t600: NaN,
        behindAtHalf: NaN,
        contactEvents: 0,
        inContact: false,
        fellTick: null,
        fellSpeed: 0,
        nextJump: 0,
        jumpTap: null,
        jumpCap: Infinity,
        jumpCapEnd: -1,
        jumpT: null,
      };
    });
    this.states = this.runners.map((r) => r.state);
    this.contact = new ContactModel(this.cfg);
    this.judge = new FinishJudge(setup.distance);
    this.overtaking = new OvertakingSystem(this.runners.length);
    this.checkpoints = [0.25, 0.5, 0.75].map((f) => f * setup.distance);
    this.jumpAt = this.course.jumpS.length > 0 ? jumpProgress(this.course.jumpS, this.course.startLoopS, this.course.geometry.length, setup.distance) : [];
    this.refreshRelations();
  }

  /** 障害: race progress (m) of each obstacle; empty for a flat race. */
  readonly jumpAt: number[];

  /** Time (s) the first horse crossed the line, or null before that. */
  get firstFinishTime(): number | null {
    return this.judge.count > 0 ? this.judge.ordered()[0]!.time : null;
  }

  get isFinished(): boolean {
    return this.runners.every((r) => r.finished);
  }

  private active(): boolean[] {
    return this.runners.map((r) => !r.finished);
  }

  private refreshRelations(): void {
    this.pack = computePack(this.states, this.active(), this.course.width, this.cfg, this.minLane);
    const order = [...this.runners].sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.finished && b.finished) return 0;
      return b.state.courseProgress - a.state.courseProgress;
    });
    this.ranks = new Array(this.runners.length);
    const finishedOrder = this.judge.ordered().map((r) => r.index);
    let place = 1;
    for (const idx of finishedOrder) this.ranks[idx] = place++;
    for (const r of order) if (!r.finished) this.ranks[r.index] = place++;
  }

  /** What the rider is doing, for animation (read-only view of the controller). */
  riderVisual(index: number): RiderVisual {
    const c = this.runners[index]!.ctrl;
    return { phase: c.rhythm.phase, push: c.pushing, posture: c.posture, restrain: c.restraining, whipStrikes: c.whip.strikes, whipSide: c.whip.lastSide, showWhips: c.whip.shows };
  }

  rankOf(index: number): number {
    return this.ranks[index]!;
  }

  packOf(index: number): PackInfo {
    return this.pack[index]!;
  }

  private context(r: Runner): RaceContext {
    const p = this.pack[r.index]!;
    const remaining = this.setup.distance - r.state.courseProgress;
    return {
      duel: p.alongside > 0 && remaining < 600 && !r.finished,
      elapsed: this.elapsed,
      isLeading: this.ranks[r.index] === 1 + this.judge.count,
      gapBehind: p.gapBehindAny,
      pacePressure: Math.min(1, p.alongside * this.cfg.alongsidePressure + (p.isBlocked ? this.cfg.boxedPressure : 0)),
      hasCover: p.clearAhead < this.cfg.coverRange,
    };
  }

  aiStep(_dt: number): void {
    if (this.holdAtGate) return;
    const active = this.active();
    for (const r of this.runners) {
      const planner = r.ai ?? r.assist;
      if (!planner || r.finished) continue;
      const remaining = this.setup.distance - r.state.courseProgress;
      const view: AIView = {
        index: r.index,
        states: this.states,
        active,
        pack: this.pack[r.index]!,
        rank: this.ranks[r.index]! - this.judge.count,
        fieldSize: this.runners.length - this.judge.count,
        remaining,
        distance: this.setup.distance,
        curvatureAhead: this.course.sample(r.state.courseProgress + 40, 0).curvature,
        bendAhead: Math.max(...[60, 110, 160].map((d) => Math.abs(this.course.sample(r.state.courseProgress + d, 0).curvature))),
        minLane: this.minLane,
        maxLane: this.maxLane,
        bodyLength: this.cfg.bodyLength,
        bodyWidth: this.cfg.bodyWidth,
        ...(this.straightCourse ? { outerBias: 1 } : {}),
        fb: r.ctrl.feedback(r.state),
      };
      planner.plan(view);
    }
  }

  simStep(dt: number): void {
    if (this.isFinished || this.holdAtGate) return;
    const d = this.setup.distance;
    const before = this.states.map((s) => s.courseProgress);
    const cmds = this.runners.map((r) => {
      const remaining = d - r.state.courseProgress;
      if (r.finished) {
        return r.ctrl.command(r.state, { ...NEUTRAL_RIDER_INPUT, restrain: 0.6 }, this.context(r), 0, dt);
      }
      const fb = r.ctrl.feedback(r.state);
      const p = this.pack[r.index]!;
      let input = r.ai
        ? r.ai.input(dt, r.state, fb)
        : r.entry.rider!({ index: r.index, state: r.state, fb, rank: this.ranks[r.index]!, fieldSize: this.runners.length, remaining, pack: p }, dt);
      if (input.jump && (this.jumpCue(r.index) ?? Infinity) < JUMP_CUE_RANGE) r.jumpTap = r.state.courseProgress;
      if (r.assist) {
        // the rider chose how hard to ride, when to use the whip and, while a side is held, where to go; the jockey finds the way otherwise and times the strokes
        const own = Math.abs(input.rein) > 0.05 ? Math.max(-1, Math.min(1, input.rein)) : null;
        input = { ...input, rein: own ?? r.assist.steer(r.state, fb), pushStroke: input.push > 0.3 && r.assist.strokeOnBeat(fb), posture: input.push > 0.5 ? 1 : 0, showWhip: false };
      }
      const cmd = r.ctrl.command(r.state, input, this.context(r), Math.max(0, remaining / d), dt);
      const leader = p.aheadIndex >= 0 ? this.states[p.aheadIndex] : undefined;
      cmd.speedLimit = this.contact.blockingSpeedLimit(r.state, leader, p.clearAhead);
      if (r.jumpCapEnd > this.elapsed) cmd.speedLimit = Math.min(cmd.speedLimit ?? Infinity, r.jumpCap);
      cmd.metabolicMultiplier = (cmd.metabolicMultiplier ?? 1) * (1 - draftingSaving(p.clearAhead, r.state.speed, this.cfg));
      return cmd;
    });
    for (const r of this.runners) {
      const diag = r.physics.step(r.state, cmds[r.index]!, dt);
      r.ctrl.observe(r.state, diag, dt);
    }
    // 障害: a runner that reaches an obstacle takes off; in the air it is lifted, and it comes down a second later
    if (this.jumpAt.length > 0) {
      for (const r of this.runners) {
        if (r.finished) continue;
        while (r.nextJump < this.jumpAt.length && r.state.courseProgress >= this.jumpAt[r.nextJump]!) this.takeOff(r);
        if (r.jumpT !== null) {
          r.jumpT += dt;
          const ph = r.jumpT / JUMP_AIRTIME;
          if (ph >= 1) {
            r.jumpT = null;
            r.state.jumpH = 0;
          } else r.state.jumpH = JUMP_HEIGHT * Math.sin(Math.PI * ph);
        }
      }
    }
    this.elapsed += dt;
    this.tick++;
    const touched = this.contact.resolve(this.states, this.active(), this.minLane, this.maxLane, (o, v, approach) => this.noteFault(o, v, approach));
    for (const r of this.runners) {
      if (touched[r.index] && !r.inContact) r.contactEvents++;
      r.inContact = touched[r.index]!;
    }

    for (const r of this.runners) {
      if (r.finished) continue;
      const s = r.state;
      r.ticks++;
      r.laneSum += s.lane;
      r.kakariSum += 1 - s.composure;
      for (let k = r.placeAt.length; k < this.checkpoints.length && s.courseProgress >= this.checkpoints[k]!; k++) {
        r.placeAt.push(this.ranks[r.index]!);
        if (k === 1) r.behindAtHalf = Math.max(...this.states.map((x) => x.courseProgress)) - s.courseProgress;
      }
      if (Number.isNaN(r.t600) && s.courseProgress >= d - 600) {
        const b = before[r.index]!;
        r.t600 = this.elapsed - dt + (dt * (d - 600 - b)) / Math.max(1e-9, s.courseProgress - b);
      }
      if (this.judge.check(r.index, before[r.index]!, s.courseProgress, this.elapsed, dt, s.speed)) {
        r.finished = true;
        s.raceState = 'finished';
        r.travelledAtFinish = s.distanceTravelled;
      }
    }
    const leaderProgress = Math.max(...this.states.map((s) => s.courseProgress));
    while (leaderProgress >= this.nextLeaderSplit && this.nextLeaderSplit <= d) {
      this.leaderSplits.push({ distance: this.nextLeaderSplit, time: this.elapsed });
      this.nextLeaderSplit += 200;
    }
    this.refreshRelations();
    for (const r of this.runners) {
      const p = this.pack[r.index]!;
      r.state.isBlocked = !r.finished && p.isBlocked;
      r.state.isOvertaking = !r.finished && p.isOvertaking;
      if (r.state.isBlocked) r.blockedTicks++;
    }
    if (this.tick % 60 === 0) this.overtaking.sample(this.ranks);
  }

  /** 千直 and other straight courses: no bend at all, the field gathers along the outer rail. */
  private get straightCourse(): boolean {
    const seg = this.course.data.segments;
    return seg.length > 0 && seg.every((s) => s.type === 'straight');
  }

  /** Excessive contact that could bring a horse down this race (for calibration and tests). */
  severeFaultTicks = 0;
  private fallRng: RandomGenerator | null = null;
  /** Outcomes of the falls, by horse index. */
  readonly accidents = new Map<number, AccidentOutcome>();

  /** 障害: take-off at an obstacle: a little speed lost (more by a clumsy horse), and a small chance of coming down. */
  private takeOff(r: Runner): void {
    const at = this.jumpAt[r.nextJump]!;
    r.nextJump++;
    r.jumpT = 0;
    const ab = r.entry.horse.abilities;
    // 飛越 (the horse's jumping) counts as much as its balance and handling together
    const skill = Math.min(1, Math.max(0, ((ab.balance + ab.handling) / 200 + (ab.jumping ?? DEFAULT_JUMPING) / 100) / 2));
    const rng = (this.fallRng ??= new RandomGenerator(`fall:${this.setup.seed}`));
    // 踏み切り: how well the take-off was timed, 0..1. A rider who asks 2–12 m before the fence gets it right; asking too early or too late,
    // or not at all, leaves it to the horse. The other riders (the jockeys) time it by their skill.
    let q: number;
    if (r.ai) q = Math.min(1, 0.45 + 0.4 * skill + 0.25 * rng.next());
    else {
      const d = r.jumpTap === null ? Infinity : at - r.jumpTap;
      q = d >= 2 && d <= 12 ? 1 : d > 12 && d < 30 ? 1 - (d - 12) / 18 : d >= 0 && d < 2 ? 0.8 : 0.3 + 0.2 * skill;
      r.jumpTap = null;
      // too early or too late (or none): the horse is put at the fence wrongly and comes down
      const fall = d > 22 ? 1 : d > 12 ? (d - 12) / 10 * 0.6 : d === Infinity ? JUMP_MISS_FALL : d < 2 ? 0.3 : 0;
      if (fall > 0 && rng.chance(fall)) {
        this.bringDown(r);
        return;
      }
    }
    r.state.speed *= 1 - JUMP_SPEED_LOSS * (1.5 - skill) * (1.7 - 1.6 * q);
    r.jumpCap = r.state.speed;
    r.jumpCapEnd = this.elapsed + JUMP_AIRTIME + 1.5;
    const tired = 1 - r.state.stamina;
    if (rng.chance(JUMP_FALL_CHANCE * (1.6 - skill) * (2.2 - 1.8 * q) * (1 + 2.5 * tired * tired))) this.bringDown(r);
  }

  /** 障害: the distance to the next fence for the HUD cue (null when the horse has none ahead or is in the air). */
  jumpCue(index: number): number | null {
    const r = this.runners[index]!;
    const at = this.jumpAt[r.nextJump];
    return at === undefined || r.finished || r.jumpT !== null ? null : at - r.state.courseProgress;
  }

  /** Whether the horse of this index came down. */
  hasFallen(index: number): boolean {
    return this.runners[index]!.fellTick !== null;
  }

  /** For the picture of a fall: seconds since the horse came down and the speed it had, or null. */
  fallInfo(index: number): { t: number; speed: number } | null {
    const r = this.runners[index]!;
    return r.fellTick === null ? null : { t: (this.tick - r.fellTick) / 60, speed: r.fellSpeed };
  }

  private bringDown(r: Runner): void {
    if (r.finished) return;
    r.fellTick = this.tick;
    r.fellSpeed = r.state.speed;
    r.finished = true;
    r.state.raceState = 'finished';
    r.state.speed = 0;
    r.travelledAtFinish = NaN;
    this.accidents.set(r.index, rollOutcome((this.fallRng ??= new RandomGenerator(`fall:${this.setup.seed}`)).fork(`outcome-${r.index}`)));
  }

  /** Interference seen this race, by offender and victim (see Stewards.ts). */
  private readonly faults = new Map<string, Incident>();
  private noteFault(offender: number, victim: number, approach: number): void {
    const v = this.runners[victim]!;
    if (approach >= FALL_APPROACH && v.state.speed >= FALL_MIN_SPEED && !v.finished) {
      this.severeFaultTicks++;
      const rng = (this.fallRng ??= new RandomGenerator(`fall:${this.setup.seed}`));
      const scale = Math.min(2.5, approach - FALL_APPROACH + 1);
      if (rng.chance(FALL_CHANCE * scale)) {
        this.bringDown(v);
        const o = this.runners[offender]!;
        if (!o.finished && rng.chance(FALL_OFFENDER_SHARE)) this.bringDown(o);
      }
    }
    const key = `${offender}>${victim}`;
    const f = this.faults.get(key) ?? { offender, victim, lostMeters: 0 };
    // ground lost: about a metre for a firm cut-in, in proportion to how hard the horse moved over
    f.lostMeters += FAULT_LOSS_PER_CONTACT * Math.min(2, approach);
    this.faults.set(key, f);
  }

  result(): RaceResult {
    const ordered = this.judge.ordered();
    // 審議: a horse that hampered another and finished ahead of it may be moved down behind it
    const inquiry = stewardsInquiry(
      ordered.map((o) => ({ index: o.index, gapBehindPrev: o.lengthsBehindPrev * 2.4 })),
      [...this.faults.values()],
    );
    const reorder = inquiry.demotions.length > 0;
    const finalOrder = reorder ? inquiry.order.map((idx) => ordered.find((o) => o.index === idx)!) : ordered;
    const byIndex = new Map(finalOrder.map((o, i) => [o.index, { ...o, place: i + 1 }]));
    // 落馬・競走中止: the horses that came down are placed after those who finished, the first to fall last
    const fallen = this.runners.filter((r) => r.fellTick !== null).sort((a, b) => b.fellTick! - a.fellTick!);
    const fallenPlace = new Map(fallen.map((r, i) => [r.index, finalOrder.length + 1 + i]));
    const dt = 1 / 60;
    const runners: RunnerResult[] = this.runners.map((r) => {
      const f = byIndex.get(r.index);
      return {
        place: f?.place ?? fallenPlace.get(r.index) ?? this.ranks[r.index]!,
        index: r.index,
        gate: r.index + 1,
        horseId: r.entry.horse.id,
        horseName: r.entry.horse.name,
        jockeyId: r.entry.jockey.id,
        runningStyle: r.entry.horse.aptitudes.runningStyle,
        time: f?.time ?? NaN,
        margin: r.fellTick !== null ? '競走中止' : inquiry.demotions.some((x) => x.offender === r.index) ? (inquiry.demotions.find((x) => x.offender === r.index)!.penalty === 'disqualified' ? '失格' : '降着') : f?.margin ?? '',
        ...(inquiry.demotions.some((x) => x.offender === r.index && x.penalty === 'disqualified') ? { disqualified: true } : {}),
        marginLengths: f?.lengthsBehindPrev ?? 0,
        meanLane: r.laneSum / Math.max(1, r.ticks),
        placeAt: [...r.placeAt],
        blockedSeconds: r.blockedTicks * dt,
        contacts: r.contactEvents,
        overtakes: this.overtaking.overtakes[r.index]!,
        meanKakari: r.kakariSum / Math.max(1, r.ticks),
        finalStamina: r.state.stamina,
        extraDistance: r.travelledAtFinish - this.setup.distance,
        last600: (f?.time ?? NaN) - r.t600,
        behindAtHalf: r.behindAtHalf,
        kickAt: r.ai?.kickStartRemaining ?? null,
        external: !r.ai,
        ...(r.fellTick !== null ? { fell: true } : {}),
      };
    });
    runners.sort((a, b) => a.place - b.place);
    const at1000 = this.leaderSplits.find((s) => s.distance === 1000);
    return {
      finished: this.isFinished,
      simulatedSeconds: this.elapsed,
      runners,
      leaderSplits: [...this.leaderSplits],
      first1000: at1000?.time ?? NaN,
      totalContacts: this.contact.contacts,
      accidents: [...this.accidents.entries()].map(([index, o]) => ({ index, horseName: this.runners[index]!.entry.horse.name, jockeyId: this.runners[index]!.entry.jockey.id, horseId: this.runners[index]!.entry.horse.id, ...o })),
      inquired: inquiry.inquired.map((i) => ({ offender: i.offender, victim: i.victim, offenderName: this.runners[i.offender]!.entry.horse.name, victimName: this.runners[i.victim]!.entry.horse.name, lostMeters: i.lostMeters })),
      stewards: inquiry.demotions.map((d) => ({ ...d, offenderName: this.runners[d.offender]!.entry.horse.name, victimName: this.runners[d.victim]!.entry.horse.name })),
    };
  }

  /** Headless run through the GameEngine fixed-step loop (same path as real time). */
  static run(setup: RaceSetup, maxSeconds = 600): RaceResult {
    const race = new RaceManager(setup);
    const engine = new GameEngine();
    engine.addSystem(race);
    const maxTicks = maxSeconds * engine.config.performance.simulationHz;
    while (!race.isFinished && engine.tick < maxTicks) engine.runTicks(60);
    return race.result();
  }
}

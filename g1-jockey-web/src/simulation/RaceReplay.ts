import type { SimulationSystem } from '../core/GameEngine';
import { NEUTRAL_RIDER_INPUT, type Going, type RiderInput, type Weather } from '../core/Types';
import type { DataRepository } from '../data/DataRepository';
import type { HorseRaceDay } from '../horse/HorseEntity';
import { RaceManager, type ExternalRider, type RaceEntry } from '../racing/RaceManager';

/** One telemetry sample of one horse (spec §14 記録項目). */
export interface TelemetrySample {
  t: number;
  progress: number;
  lane: number;
  speed: number;
  stamina: number;
  composure: number;
  handFeel: number;
  rank: number;
  blocked: boolean;
  effort: number;
  rhythmSync: number;
  whipStrikes: number;
  push: number;
}

/**
 * Records every horse at a fixed rate for post-race analysis and charts:
 * position, speed, stamina, composure, rank, blocking, rhythm, whip use.
 * Read-only on the race. Register after the RaceManager.
 */
export class RaceRecorder implements SimulationSystem {
  readonly samples: TelemetrySample[][];
  private ticks = 0;
  private readonly done = new Set<number>();

  constructor(
    private readonly race: RaceManager,
    private readonly everyTicks = 6,
  ) {
    this.samples = race.runners.map(() => []);
  }

  simStep(): void {
    if (this.race.holdAtGate) return;
    if (this.ticks++ % this.everyTicks !== 0) return;
    for (const r of this.race.runners) {
      if (this.done.has(r.index)) continue;
      if (r.finished) this.done.add(r.index); // one last sample past the line
      const s = r.state;
      const fb = r.ctrl.feedback(s);
      this.samples[r.index]!.push({
        t: this.race.elapsed,
        progress: s.courseProgress,
        lane: s.lane,
        speed: s.speed,
        stamina: s.stamina,
        composure: s.composure,
        handFeel: fb.handFeel,
        rank: this.race.rankOf(r.index),
        blocked: s.isBlocked,
        effort: s.currentEffort,
        rhythmSync: fb.rhythmSync,
        whipStrikes: r.ctrl.whip.strikes,
        push: r.ctrl.pushing,
      });
    }
  }
}

/** Serializable description of a race (no functions), enough to re-create it exactly. */
export interface RaceSpec {
  courseId: string;
  distance: number;
  going: Going;
  /** 天候 (Phase 9-6); default from the going. */
  weather?: Weather;
  seed: string;
  entries: { horseId: string; jockeyId: string; day?: HorseRaceDay }[];
  /** Index of the player's horse, or −1 when spectating. */
  playerIndex: number;
  /**
   * The game's riding: the player only chooses 抑える / 馬なり / 追う and the jockey steers, times strokes and whips.
   * Saved with the spec so that a replay rides the same way. Scripted riders (tests) leave it off.
   */
  assist?: boolean;
  /** 障害: run as a steeplechase (obstacles on the straights of the course). */
  jump?: boolean;
}

/** A recorded race: its spec plus the player's input on every simulation tick. */
export interface ReplayData {
  spec: RaceSpec;
  inputs: RiderInput[];
}

/** Wraps a live rider and records what it sends, tick by tick. */
export class InputRecorder {
  readonly inputs: RiderInput[] = [];

  wrap(rider: ExternalRider): ExternalRider {
    return (view, dt) => {
      const input = rider(view, dt);
      this.inputs.push({ ...input });
      return input;
    };
  }
}

/** Plays back recorded inputs (neutral once they run out, e.g. after the line). */
export function playbackRider(inputs: readonly RiderInput[]): ExternalRider {
  let i = 0;
  return () => ({ ...(inputs[i++] ?? NEUTRAL_RIDER_INPUT) });
}

/** Builds a RaceManager for a spec; the player's rider is supplied by the caller (live or playback). */
export function buildRace(spec: RaceSpec, repo: DataRepository, playerRider?: ExternalRider): RaceManager {
  const entries: RaceEntry[] = spec.entries.map((e, i) => ({
    horse: repo.horse(e.horseId),
    jockey: repo.jockey(e.jockeyId),
    ...(e.day ? { day: e.day } : {}),
    ...(i === spec.playerIndex && playerRider ? { rider: playerRider } : {}),
  }));
  if (spec.playerIndex >= 0 && !playerRider) throw new Error('buildRace: the player horse needs a rider');
  return new RaceManager({ course: spec.jump ? { ...repo.course(spec.courseId), jump: true } : repo.course(spec.courseId), distance: spec.distance, going: spec.going, ...(spec.weather ? { weather: spec.weather } : {}), seed: spec.seed, entries, ...(spec.playerIndex >= 0 && spec.assist ? { assistPlayer: true } : {}) });
}

/** Re-creates a recorded race for replay (spec §14): same seed + same inputs ⇒ same race. */
export function buildReplay(data: ReplayData, repo: DataRepository): RaceManager {
  return buildRace(data.spec, repo, data.spec.playerIndex >= 0 ? playbackRider(data.inputs) : undefined);
}

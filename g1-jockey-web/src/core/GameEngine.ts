import { EventBus } from './EventBus';
import { FixedTimeStep } from './FixedTimeStep';
import { GameClock, type TimeSource } from './GameClock';
import { createGameConfig, type GameConfig } from './GameConfig';

export interface EngineEvents extends Record<string, unknown> {
  'engine:simStep': { tick: number; dt: number };
  'engine:aiStep': { tick: number; dt: number };
  'engine:frame': { alpha: number; steps: number; droppedTime: number };
}

/** Anything advanced by the fixed-step simulation loop. */
export interface SimulationSystem {
  /** Called at simulationHz with a fixed dt. */
  simStep(dt: number, tick: number): void;
  /** Called at aiHz (every N sim ticks, before simStep of that tick). */
  aiStep?(dt: number, tick: number): void;
}

/** Anything drawn once per animation frame; reads sim state only. */
export interface FrameRenderer {
  render(alpha: number): void;
}

/**
 * Orchestrates clock → fixed step → systems → renderers.
 * Holds no game logic itself, and renderers never feed back into simulation.
 */
export class GameEngine {
  readonly config: GameConfig;
  readonly events = new EventBus<EngineEvents>();
  readonly clock: GameClock;
  private readonly fixed: FixedTimeStep;
  private readonly aiDivider: number;
  private systems: SimulationSystem[] = [];
  private renderers: FrameRenderer[] = [];
  private tickCount = 0;
  private rafHandle: number | null = null;

  constructor(config: Partial<GameConfig> = {}, timeSource?: TimeSource) {
    this.config = createGameConfig(config);
    this.clock = new GameClock(timeSource);
    const p = this.config.performance;
    this.fixed = new FixedTimeStep(p.simulationHz, p.maxSimStepsPerFrame);
    this.aiDivider = p.simulationHz / p.aiHz;
  }

  get tick(): number {
    return this.tickCount;
  }

  addSystem(system: SimulationSystem): void {
    this.systems.push(system);
  }

  addRenderer(renderer: FrameRenderer): void {
    this.renderers.push(renderer);
  }

  /** Advance one frame by an explicit real-time delta (seconds). Usable headless. */
  frame(realDt: number): void {
    const result = this.fixed.advance(realDt, (dt) => this.stepOnce(dt));
    for (const r of this.renderers) r.render(result.alpha);
    this.events.emit('engine:frame', result);
  }

  /** Run exactly n fixed simulation ticks with no rendering (tests, batch sim). */
  runTicks(n: number): void {
    for (let i = 0; i < n; i++) this.stepOnce(this.fixed.step);
  }

  private stepOnce(dt: number): void {
    const tick = this.tickCount;
    if (tick % this.aiDivider === 0) {
      const aiDt = dt * this.aiDivider;
      for (const s of this.systems) s.aiStep?.(aiDt, tick);
      this.events.emit('engine:aiStep', { tick, dt: aiDt });
    }
    for (const s of this.systems) s.simStep(dt, tick);
    this.events.emit('engine:simStep', { tick, dt });
    this.tickCount++;
  }

  /** Browser main loop. */
  start(): void {
    if (this.rafHandle !== null) return;
    if (typeof requestAnimationFrame === 'undefined') throw new Error('GameEngine.start requires requestAnimationFrame');
    this.clock.resume();
    const loop = () => {
      this.frame(this.clock.tick());
      this.rafHandle = requestAnimationFrame(loop);
    };
    this.rafHandle = requestAnimationFrame(loop);
  }

  stop(): void {
    if (this.rafHandle !== null) cancelAnimationFrame(this.rafHandle);
    this.rafHandle = null;
    this.clock.pause();
  }
}

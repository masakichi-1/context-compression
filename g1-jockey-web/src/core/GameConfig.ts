import { DEFAULT_PERFORMANCE_CONFIG, type PerformanceConfig } from '../config/PerformanceConfig';
import { DEFAULT_PHYSICS_CONFIG, type PhysicsConfig } from '../config/PhysicsConfig';

export interface GameConfig {
  performance: PerformanceConfig;
  physics: PhysicsConfig;
}

export function createGameConfig(overrides: Partial<GameConfig> = {}): GameConfig {
  const cfg: GameConfig = {
    performance: { ...DEFAULT_PERFORMANCE_CONFIG, ...overrides.performance },
    physics: { ...DEFAULT_PHYSICS_CONFIG, ...overrides.physics },
  };
  validateGameConfig(cfg);
  return cfg;
}

export function validateGameConfig(cfg: GameConfig): void {
  const p = cfg.performance;
  if (p.simulationHz <= 0 || p.aiHz <= 0 || p.hudHz <= 0) throw new Error('GameConfig: rates must be > 0');
  if (p.simulationHz % p.aiHz !== 0) {
    throw new Error(`GameConfig: aiHz (${p.aiHz}) must divide simulationHz (${p.simulationHz})`);
  }
}

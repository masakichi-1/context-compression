/** Update rates (spec §3-1). */
export interface PerformanceConfig {
  simulationHz: number;
  maxSimStepsPerFrame: number;
  /** AI decision rate; must divide simulationHz. */
  aiHz: number;
  hudHz: number;
}

export const DEFAULT_PERFORMANCE_CONFIG: PerformanceConfig = {
  simulationHz: 60,
  maxSimStepsPerFrame: 8,
  aiHz: 15,
  hudHz: 15,
};

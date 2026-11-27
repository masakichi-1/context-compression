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
  // Catch-up budget when frames are slow. A tick costs ~0.05 ms (18 horses), so 32 ticks
  // (~1.6 ms) cannot cause a spiral of death, and the race keeps real time down to ~2 fps
  // instead of turning into slow motion on a weak GPU (was 8: slow motion below 7.5 fps).
  maxSimStepsPerFrame: 32,
  aiHz: 15,
  hudHz: 15,
};

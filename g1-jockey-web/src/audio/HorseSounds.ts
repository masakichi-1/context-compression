/** A short percussive thump for one hoof strike (synthesised; no audio files needed). */
export function playHoof(ctx: AudioContext, dest: AudioNode, gain: number, surfaceDirt: boolean): void {
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(surfaceDirt ? 95 : 70, t);
  osc.frequency.exponentialRampToValueAtTime(40, t + 0.08);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
  osc.connect(g).connect(dest);
  osc.start(t);
  osc.stop(t + 0.12);
}

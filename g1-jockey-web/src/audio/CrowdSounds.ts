/** Crowd: looping filtered noise whose gain follows the race. */
export class CrowdSounds {
  private readonly gain: GainNode;
  private readonly src: AudioBufferSourceNode;

  constructor(ctx: AudioContext, dest: AudioNode) {
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = 0.97 * last + 0.03 * (Math.random() * 2 - 1); // brownish noise (visual-free randomness, not game state)
      data[i] = last * 6;
    }
    this.src = ctx.createBufferSource();
    this.src.buffer = buf;
    this.src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    filter.Q.value = 0.6;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.src.connect(filter).connect(this.gain).connect(dest);
    this.src.start();
  }

  setLevel(level: number, ctx: AudioContext): void {
    this.gain.gain.setTargetAtTime(level * 0.35, ctx.currentTime, 0.3);
  }

  stop(): void {
    this.src.stop();
  }
}
